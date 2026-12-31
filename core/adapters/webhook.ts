import type { MatchEndMessage, MatchInitMessage, PlayerInfo, RefereeMessage, StateMessage } from '../protocol';
import { BotError, type ActResult, type BotAdapter } from './types';

export interface WebhookSpec {
  url: string;
  timeout_ms: number;
  /** Extra attempts after a connection error or 5xx, inside the same time budget. */
  retries: number;
  /** Signs each body as `X-BotArena-Signature: sha256=<hmac>`. */
  secret?: string;
}

export type SendResult =
  | { ok: true; status: number; latency_ms: number; attempts: number; body: unknown }
  | { ok: false; code: 'TIMEOUT' | 'TRANSPORT_ERROR' | 'MALFORMED_REPLY'; status?: number; latency_ms: number; attempts: number; error: string };

/** Direct HTTP on the server, or the Local Webhook Proxy from a browser. */
export type WebhookTransport = (spec: WebhookSpec, message: RefereeMessage, signal?: AbortSignal) => Promise<SendResult>;

export class WebhookAdapter implements BotAdapter {
  readonly timeout_ms: number;
  readonly grace_ms = 400;
  constructor(readonly info: PlayerInfo, private spec: WebhookSpec, private send: WebhookTransport) {
    this.timeout_ms = spec.timeout_ms;
  }
  async start(msg: MatchInitMessage, signal: AbortSignal): Promise<void> {
    const r = await this.send({ ...this.spec, timeout_ms: Math.max(this.spec.timeout_ms, 3000) }, msg, signal);
    // A 2xx with an empty or non-JSON body still means "ready".
    if (!r.ok && r.code !== 'MALFORMED_REPLY') throw new BotError(r.code, r.error, r.latency_ms, r.attempts);
  }
  async act(msg: StateMessage, signal: AbortSignal): Promise<ActResult> {
    const r = await this.send(this.spec, msg, signal);
    if (!r.ok) throw new BotError(r.code, r.error, r.latency_ms, r.attempts);
    return { reply: r.body, latency_ms: r.latency_ms, attempts: r.attempts };
  }
  async end(msg: MatchEndMessage): Promise<void> { await this.send({ ...this.spec, retries: 0 }, msg); }
}

/** Browser side transport: every call goes through the Local Webhook Proxy. */
export function proxyTransport(base: string, fetchImpl: typeof fetch = (...a) => fetch(...a)): WebhookTransport {
  return async (spec, message, signal) => {
    const t0 = performance.now();
    const fail = (error: string): SendResult => ({ ok: false, code: 'TRANSPORT_ERROR', latency_ms: performance.now() - t0, attempts: 0, error });
    try {
      const res = await fetchImpl(`${base}/proxy`, {
        method: 'POST', signal,
        headers: { 'content-type': 'application/json', 'x-botarena-proxy': '1' },
        body: JSON.stringify({ ...spec, message }),
      });
      const body = await res.json().catch(() => null) as SendResult | { error?: string } | null;
      if (!res.ok || !body || !('ok' in body)) return fail(`Local Webhook Proxy: ${(body as { error?: string } | null)?.error ?? `HTTP ${res.status}`}`);
      return body;
    } catch (e) {
      return fail(signal?.aborted ? 'aborted' : `Local Webhook Proxy is not reachable (${(e as Error).message})`);
    }
  };
}
