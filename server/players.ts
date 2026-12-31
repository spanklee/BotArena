import type { BotAdapter } from '../core/adapters/types';
import type { BotLang, GameMode, Side } from '../core/protocol';
import { BuiltinAdapter } from '../core/adapters/builtin';
import { WebhookAdapter } from '../core/adapters/webhook';
import { BUILTIN_BOTS } from '../core/bots';
import { runMatch } from '../core/referee';
import type { Replay } from '../core/replay';
import { sendWebhook } from './send';

export interface PlayerSpec { bot?: string; url?: string; name?: string; lang?: BotLang; timeout_ms?: number; retries?: number; secret?: string }

/** `builtin:neon_fang`, `neon_fang`, or an http(s) URL. */
export function makePlayer(spec: PlayerSpec, rngSeed: string): BotAdapter {
  if (spec.url) {
    const name = spec.name ?? new URL(spec.url).host;
    return new WebhookAdapter({ id: `webhook:${name}`, name, lang: spec.lang ?? 'other', engine: 'HTTP webhook' },
      { url: spec.url, timeout_ms: spec.timeout_ms ?? 1500, retries: spec.retries ?? 1, secret: spec.secret }, sendWebhook);
  }
  const bot = BUILTIN_BOTS.find(b => b.info.id === spec.bot || b.info.id === `builtin:${spec.bot?.toLowerCase()}`);
  if (!bot) throw new Error(`unknown bot ${JSON.stringify(spec.bot)}. Built in: ${BUILTIN_BOTS.map(b => b.info.id).join(', ')}`);
  return new BuiltinAdapter(bot, rngSeed);
}

export const playSpecs = (mode: GameMode, seed: string, specs: Record<Side, PlayerSpec>, signal?: AbortSignal): Promise<Replay> =>
  runMatch({ mode, seed, signal, players: { a: makePlayer(specs.a, `${seed}:a`), b: makePlayer(specs.b, `${seed}:b`) } });
