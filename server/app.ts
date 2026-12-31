import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { readFile } from 'node:fs/promises';
import { networkInterfaces } from 'node:os';
import { extname, join, resolve, sep } from 'node:path';
import type { WebhookSpec } from '../core/adapters/webhook';
import type { RefereeMessage } from '../core/protocol';
import { isObject, randomId } from '../core/util';
import { playSpecs, type PlayerSpec } from './players';
import { sendWebhook } from './send';

export interface AppOptions { serve?: string; allowedOrigins?: string[]; allowedHosts?: string[]; log?: (line: string) => void }

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.woff2': 'font/woff2', '.woff': 'font/woff', '.webmanifest': 'application/manifest+json',
};
const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]']);

class HttpError extends Error { constructor(readonly status: number, message: string) { super(message); } }

async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req as AsyncIterable<Buffer>) { size += c.length; if (size > 512 * 1024) throw new HttpError(413, 'request too large'); chunks.push(c); }
  let v: unknown;
  try { v = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { throw new HttpError(400, 'body is not JSON'); }
  if (!isObject(v)) throw new HttpError(400, 'body must be a JSON object');
  return v;
}

const num = (v: unknown, lo: number, hi: number, dflt: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : dflt;

const hostname = (host: string): string => host.replace(/:\d+$/, '');

export function createApp(o: AppOptions = {}): Server {
  const log = o.log ?? (() => {});
  const localIps = Object.values(networkInterfaces()).flatMap(x => x ?? []).map(x => x.address);

  // The proxy can reach localhost, so a random website must never be able to
  // drive it: check Host (DNS rebinding), Origin, and require a custom header.
  const hostOk = (host: string) => { const h = hostname(host); return LOOPBACK.has(h) || localIps.includes(h) || !!o.allowedHosts?.includes(h); };
  const originOk = (origin: string | undefined, host: string) => {
    if (!origin) return true;
    if (o.allowedOrigins?.includes(origin)) return true;
    try { const u = new URL(origin); return LOOPBACK.has(u.hostname) || u.host === host; } catch { return false; }
  };

  const json = (res: ServerResponse, status: number, body: unknown) => {
    res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    res.end(JSON.stringify(body));
  };

  const handleStatic = async (path: string, res: ServerResponse) => {
    const root = resolve(o.serve!);
    let decoded: string;
    try { decoded = decodeURIComponent(path); } catch { throw new HttpError(400, 'bad path'); }
    const file = resolve(join(root, decoded === '/' ? 'index.html' : decoded));
    if (file !== root && !file.startsWith(root + sep)) throw new HttpError(404, 'not found');
    try {
      const data = await readFile(file);
      res.writeHead(200, { 'content-type': MIME[extname(file)] ?? 'application/octet-stream', 'cache-control': path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache' });
      res.end(data);
    } catch { throw new HttpError(404, 'not found, run "npm run build" first'); }
  };

  return createServer(async (req, res) => {
    const host = req.headers.host ?? '';
    const origin = req.headers.origin;
    const path = new URL(req.url ?? '/', 'http://x').pathname;
    try {
      if (!hostOk(host)) throw new HttpError(403, `host ${host} is not allowed`);
      const api = path === '/proxy' || path === '/health' || path.startsWith('/api/');
      if (api) {
        if (!originOk(origin, host)) throw new HttpError(403, `origin ${origin} is not allowed, add it to BOTARENA_ALLOWED_ORIGINS`);
        if (origin) {
          res.setHeader('access-control-allow-origin', origin);
          res.setHeader('vary', 'origin');
          res.setHeader('access-control-allow-headers', 'content-type, x-botarena-proxy');
          res.setHeader('access-control-allow-private-network', 'true');
        }
        if (req.method === 'OPTIONS') { res.writeHead(204).end(); return; }
        if (path === '/health') { json(res, 200, { ok: true, service: 'botarena-proxy', version: 1 }); return; }
        if (req.method !== 'POST') throw new HttpError(405, 'use POST');
        if (req.headers['x-botarena-proxy'] !== '1') throw new HttpError(403, 'missing X-BotArena-Proxy: 1 header');

        // Stop talking to the bot as soon as the browser goes away.
        const gone = new AbortController();
        res.on('close', () => { if (!res.writableEnded) gone.abort(); });

        if (path === '/proxy') {
          const b = await readJson(req);
          if (typeof b.url !== 'string' || !isObject(b.message)) throw new HttpError(400, 'expected { url, timeout_ms, retries, message }');
          const spec: WebhookSpec = { url: b.url, timeout_ms: num(b.timeout_ms, 50, 120_000, 1500), retries: num(b.retries, 0, 5, 0), secret: typeof b.secret === 'string' && b.secret ? b.secret : undefined };
          const message = b.message as unknown as RefereeMessage;
          const r = await sendWebhook(spec, message, gone.signal);
          log(`${r.ok ? 'OK  ' : 'FAIL'} ${String(message.type).padEnd(10)} ${spec.url} ${Math.round(r.latency_ms)}ms${r.ok ? '' : ` ${r.code}: ${r.error}`}`);
          json(res, 200, r);
          return;
        }
        if (path === '/api/matches') {
          const b = await readJson(req);
          if (b.mode !== 'grid_duel' && b.mode !== 'bluff_duel') throw new HttpError(400, 'mode must be grid_duel or bluff_duel');
          if (!isObject(b.a) || !isObject(b.b)) throw new HttpError(400, 'a and b must be { bot } or { url }');
          let match;
          try { match = playSpecs(b.mode, typeof b.seed === 'string' ? b.seed : randomId(), { a: b.a as PlayerSpec, b: b.b as PlayerSpec }, gone.signal); }
          catch (e) { throw new HttpError(400, (e as Error).message); }
          json(res, 200, await match);
          return;
        }
        throw new HttpError(404, 'not found');
      }
      if (o.serve && (req.method === 'GET' || req.method === 'HEAD')) { await handleStatic(path, res); return; }
      throw new HttpError(404, 'BotArena Local Webhook Proxy is running. Endpoints: /health, /proxy, /api/matches');
    } catch (e) {
      if (res.headersSent || res.destroyed) return;
      const status = e instanceof HttpError ? e.status : 500;
      if (status === 500) log(`ERROR ${path} ${(e as Error).stack}`);
      json(res, status, { error: e instanceof HttpError ? e.message : 'internal error' });
    }
  });
}
