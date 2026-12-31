import { spawn, type ChildProcess } from 'node:child_process';
import { createServer, request, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BUILTIN_BOTS, BuiltinAdapter, MODES, proxyTransport, runMatch, statsOf, verifyReplay, WebhookAdapter, type RefereeMessage } from '../core';
import { createApp } from '../server/app';

const listen = (s: Server) => new Promise<string>(r => s.listen(0, '127.0.0.1', () => r(`http://127.0.0.1:${(s.address() as AddressInfo).port}`)));
const app = createApp({ allowedOrigins: ['https://arena.example'] });
let base = '', stub = '', hits = 0, lastSig: string | undefined;
const kids: ChildProcess[] = [];

const stubServer = createServer((req, res) => {
  hits++;
  lastSig = req.headers['x-botarena-signature'] as string | undefined;
  const path = req.url!;
  if (path === '/slow') { setTimeout(() => res.end('{}'), 2000); return; }
  if (path === '/flaky') { if (hits % 2) { res.writeHead(503).end('busy'); return; } res.end('{"action":{"type":"WAIT"}}'); return; }
  if (path === '/text') { res.end('hello'); return; }
  if (path === '/redirect') { res.writeHead(302, { location: '/flaky' }).end(); return; }
  if (path === '/huge') { res.end(`"${'x'.repeat(100_000)}"`); return; }
  res.writeHead(404).end();
});
const message = { protocol: 'botarena/1', type: 'state', match_id: 'm', mode: 'grid_duel', turn: 1, you: 'a', timeout_ms: 300, state: {} } as unknown as RefereeMessage;
const send = (path: string, extra = {}) => { hits = 0; return proxyTransport(base)({ url: stub + path, timeout_ms: 300, retries: 0, ...extra }, message); };

async function startBot(cmd: string, args: string[], port: number) {
  kids.push(spawn(cmd, args, { env: { ...process.env, PORT: String(port), BOTARENA_SECRET: 's3cret' }, stdio: 'ignore' }));
  for (let i = 0; i < 80; i++) { try { await fetch(`http://127.0.0.1:${port}`); return `http://127.0.0.1:${port}`; } catch { await new Promise(r => setTimeout(r, 50)); } }
  throw new Error(`${cmd} did not start`);
}

beforeAll(async () => { base = await listen(app); stub = await listen(stubServer); });
afterAll(() => { app.close(); stubServer.closeAllConnections(); stubServer.close(); kids.forEach(k => k.kill()); });

describe('Local Webhook Proxy', () => {
  it('retries 5xx inside the budget and signs the body', async () => {
    expect(await send('/flaky', { retries: 1, secret: 'k' })).toMatchObject({ ok: true, attempts: 2 });
    expect(lastSig).toMatch(/^sha256=[0-9a-f]{64}$/);
  });
  it('cuts slow bots off at the timeout, retries included', async () => {
    const t = Date.now();
    expect(await send('/slow', { retries: 5 })).toMatchObject({ ok: false, code: 'TIMEOUT' });
    expect(Date.now() - t).toBeLessThan(900);
  });
  it.each([['/text', 'MALFORMED_REPLY'], ['/redirect', 'TRANSPORT_ERROR'], ['/huge', 'TRANSPORT_ERROR'], ['/404', 'TRANSPORT_ERROR']])('%s -> %s', async (p, code) => {
    expect(await send(p)).toMatchObject({ ok: false, code });
  });
  it.each(['file:///etc/passwd', 'http://169.254.169.254/latest', 'http://user:pw@localhost/', 'nope'])('refuses %s', async url => {
    expect(await proxyTransport(base)({ url, timeout_ms: 300, retries: 0 }, message)).toMatchObject({ ok: false, attempts: 0 });
  });

  const raw = (headers: Record<string, string>, method = 'POST') => new Promise<{ status: number; headers: Record<string, unknown> }>((ok, no) => {
    const u = new URL(base);
    const r = request({ host: u.hostname, port: u.port, path: '/proxy', method, headers: { 'content-type': 'application/json', ...headers } }, res => { res.resume(); ok({ status: res.statusCode!, headers: res.headers }); });
    r.on('error', no); r.end(method === 'POST' ? '{}' : undefined);
  });
  it('blocks foreign origins, rebound hosts and requests without the header', async () => {
    const h = { 'x-botarena-proxy': '1' };
    expect((await raw({ ...h, origin: 'https://evil.example' })).status).toBe(403);
    expect((await raw({ ...h, host: 'evil.example' })).status).toBe(403);
    expect((await raw({ origin: 'http://localhost:5173' })).status).toBe(403);
    expect((await raw({ ...h, origin: 'http://localhost:5173' })).status).toBe(400);
    expect((await raw({ origin: 'https://arena.example' }, 'OPTIONS'))).toMatchObject({ status: 204, headers: { 'access-control-allow-origin': 'https://arena.example' } });
  });
});

describe('example bots play full matches through the proxy', () => {
  it.each([['python3', ['examples/python_bot.py'], 5951], ['node', ['examples/node_bot.mjs'], 5952]] as const)('%s %s', async (cmd, args, port) => {
    const url = await startBot(cmd, [...args], port);
    for (const mode of MODES) {
      const r = await runMatch({ mode, seed: `ex-${mode}`, players: {
        a: new WebhookAdapter({ id: 'w', name: 'W', lang: 'other', engine: 'HTTP' }, { url, timeout_ms: 1500, retries: 1, secret: 's3cret' }, proxyTransport(base)),
        b: new BuiltinAdapter(BUILTIN_BOTS[1]!, 'z') } });
      expect(statsOf(r, 'a')).toMatchObject({ faults: 0 });
      expect(r.result.reason).not.toBe('FORFEIT');
      expect(verifyReplay(r).ok).toBe(true);
    }
  }, 30_000);

  it('a down bot forfeits with a clear reason', async () => {
    const r = await runMatch({ mode: 'grid_duel', seed: 'd', players: {
      a: new WebhookAdapter({ id: 'w', name: 'W', lang: 'other', engine: 'HTTP' }, { url: 'http://127.0.0.1:9', timeout_ms: 300, retries: 0 }, proxyTransport(base)),
      b: new BuiltinAdapter(BUILTIN_BOTS[1]!, 'z') } });
    expect(r.result).toMatchObject({ winner: 'b', reason: 'FORFEIT' });
    expect(r.result.detail).toContain('match_init');
  });
});
