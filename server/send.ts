import { createHmac } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import type { RefereeMessage } from '../core/protocol';
import type { SendResult, WebhookSpec, WebhookTransport } from '../core/adapters/webhook';

const MAX_REPLY = 64 * 1024;

/** Link-local covers cloud metadata endpoints, which no bot ever runs on. */
const forbidden = (ip: string): boolean => /^169\.254\./.test(ip) || /^fe[89ab]/i.test(ip) || /^::ffff:169\.254\./i.test(ip) || /^::ffff:a9fe:/i.test(ip);

export async function checkUrl(raw: string): Promise<string | null> {
  let u: URL;
  try { u = new URL(raw); } catch { return 'invalid URL'; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return 'only http and https webhooks are supported';
  if (u.username || u.password) return 'credentials in the URL are not supported, use the signing secret';
  const host = u.hostname.replace(/^\[|\]$/g, '');
  const ips = isIP(host) ? [host] : await lookup(host, { all: true }).then(r => r.map(x => x.address), () => []);
  return ips.some(forbidden) ? 'link-local addresses are blocked' : null;
}

async function readLimited(res: Response): Promise<string> {
  if (!res.body) return '';
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const c of res.body as unknown as AsyncIterable<Uint8Array>) {
    size += c.length;
    if (size > MAX_REPLY) throw new Error(`reply is larger than ${MAX_REPLY / 1024} KB`);
    chunks.push(c);
  }
  return Buffer.concat(chunks).toString('utf8');
}

const reason = (e: unknown): string => {
  const err = e as Error & { cause?: { code?: string } };
  return err.cause?.code === 'ECONNREFUSED' ? 'connection refused, is the bot running?' : err.cause?.code ?? err.message;
};

/**
 * POSTs one referee message to a bot. All attempts share one time budget, so
 * retrying never buys a bot extra thinking time.
 */
export const sendWebhook: WebhookTransport = async (spec: WebhookSpec, message: RefereeMessage, outer?: AbortSignal): Promise<SendResult> => {
  const bad = await checkUrl(spec.url);
  const t0 = performance.now();
  const ms = () => Math.round((performance.now() - t0) * 100) / 100;
  if (bad) return { ok: false, code: 'TRANSPORT_ERROR', latency_ms: 0, attempts: 0, error: bad };
  const body = JSON.stringify(message);
  const headers: Record<string, string> = { 'content-type': 'application/json', 'user-agent': 'BotArena/1', 'x-botarena-match': message.match_id, 'x-botarena-type': message.type };
  if (spec.secret) headers['x-botarena-signature'] = `sha256=${createHmac('sha256', spec.secret).update(body).digest('hex')}`;
  const budget = AbortSignal.timeout(spec.timeout_ms);
  const signal = outer ? AbortSignal.any([budget, outer]) : budget;
  let attempts = 0, last = 'no attempt made', status: number | undefined;
  while (attempts <= spec.retries) {
    attempts++;
    try {
      const res = await fetch(spec.url, { method: 'POST', headers, body, signal, redirect: 'manual' });
      status = res.status;
      const text = await readLimited(res);
      if (res.ok) {
        try { return { ok: true, status, latency_ms: ms(), attempts, body: JSON.parse(text) }; }
        catch { return { ok: false, code: 'MALFORMED_REPLY', status, latency_ms: ms(), attempts, error: `reply is not JSON: ${text.slice(0, 120) || '(empty)'}` }; }
      }
      last = `HTTP ${status}${text ? `: ${text.slice(0, 120)}` : ''}`;
      if (status < 500) break; // The bot understood and refused, retrying will not help.
    } catch (e) {
      if (budget.aborted) return { ok: false, code: 'TIMEOUT', latency_ms: ms(), attempts, error: `no reply within ${spec.timeout_ms} ms` };
      if (outer?.aborted) return { ok: false, code: 'TRANSPORT_ERROR', latency_ms: ms(), attempts, error: 'aborted' };
      last = reason(e);
    }
    if (attempts <= spec.retries) await new Promise(r => setTimeout(r, 50 * attempts));
  }
  return { ok: false, code: 'TRANSPORT_ERROR', status, latency_ms: ms(), attempts, error: last };
};
