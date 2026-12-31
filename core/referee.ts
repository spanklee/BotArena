import type { FaultCode, GameConfig, GameMode, MatchResult, Side, StateMessage } from './protocol';
import { PROTOCOL, SIDES, other } from './protocol';
import { BotError, type BotAdapter } from './adapters/types';
import { getEngine } from './engines';
import { FAULT_POLICY, FaultCounter, REPLAY_FORMAT, type Frame, type MoveRecord, type Replay, type TurnRecord } from './replay';
import { clone, isObject, randomId, stateHash } from './util';

export interface MatchOptions {
  mode: GameMode;
  seed: string;
  players: Record<Side, BotAdapter>;
  config?: Partial<GameConfig>;
  match_id?: string;
  rated?: boolean;
  created_at?: string;
  signal?: AbortSignal;
  /** Awaited after every turn, so a UI can pace a live match. */
  onFrame?: (frame: Frame) => void | Promise<void>;
  now?: () => number;
}

export const MAX_UTTERANCE = 240;

/** Public chat line: one line, bounded, no control characters. Never a fault. */
export function cleanUtterance(v: unknown): string | undefined {
  if (typeof v !== 'string') return undefined;
  const s = v.replace(/[\p{Cc}\p{Cf}\u2028\u2029]+/gu, ' ').replace(/\s+/g, ' ').trim();
  return s ? [...s].slice(0, MAX_UTTERANCE).join('') : undefined;
}

class Timeout extends Error {}

/** Ask one player for a move. Always resolves, bad behaviour becomes a fault. */
async function ask(player: BotAdapter, msg: StateMessage, state: unknown, outer: AbortSignal | undefined, now: () => number): Promise<MoveRecord> {
  const engine = getEngine(msg.mode);
  const ctl = new AbortController();
  const onAbort = () => ctl.abort();
  outer?.addEventListener('abort', onAbort, { once: true });
  const t0 = now();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let latency_ms: number | undefined, attempts = 1;
  const fault = (code: FaultCode, message: string): MoveRecord => ({
    action: engine.fallback(state, msg.you), latency_ms: round(latency_ms ?? now() - t0), attempts,
    fault: { code, message: message.slice(0, 300) },
  });
  try {
    const res = await Promise.race([
      player.act(msg, ctl.signal),
      new Promise<never>((_, rej) => { timer = setTimeout(() => rej(new Timeout()), player.timeout_ms + (player.grace_ms ?? 0)); }),
    ]);
    latency_ms = res.latency_ms ?? now() - t0;
    attempts = res.attempts ?? 1;
    // A synchronous bot can block the timer, so check the clock as well.
    if (latency_ms > player.timeout_ms) return fault('TIMEOUT', `answered after ${Math.round(latency_ms)} ms, limit ${player.timeout_ms} ms`);
    if (!isObject(res.reply) || !('action' in res.reply)) return fault('MALFORMED_REPLY', 'reply must be a JSON object with an "action" field');
    const v = engine.validate(state, msg.you, res.reply.action);
    if (!v.ok) return fault('ILLEGAL_ACTION', v.reason);
    const utterance = msg.mode === 'bluff_duel' ? cleanUtterance(res.reply.utterance) : undefined;
    return { action: v.action, latency_ms: round(latency_ms), attempts, ...(utterance ? { utterance } : {}) };
  } catch (e) {
    if (outer?.aborted) throw new DOMException('match aborted', 'AbortError');
    if (e instanceof Timeout) return fault('TIMEOUT', `no reply within ${player.timeout_ms} ms`);
    if (e instanceof BotError) { latency_ms = e.latency_ms; attempts = e.attempts ?? 1; return fault(e.code, e.message); }
    return fault('TRANSPORT_ERROR', e instanceof Error ? e.message : String(e));
  } finally {
    clearTimeout(timer);
    outer?.removeEventListener('abort', onAbort);
    ctl.abort();
  }
}

const round = (n: number): number => Math.round(n * 100) / 100;

/**
 * Runs one match. The outcome depends only on seed, config and the recorded
 * actions; clocks can only turn a reply into a fault, which is recorded too.
 */
export async function runMatch(o: MatchOptions): Promise<Replay> {
  const engine = getEngine(o.mode);
  const now = o.now ?? (() => performance.now());
  const config = { ...engine.defaults, ...o.config } as GameConfig;
  const match_id = o.match_id ?? `m_${o.mode === 'grid_duel' ? 'g' : 'b'}_${randomId()}`;
  let state = engine.init(o.seed, config);
  const envelope = { protocol: PROTOCOL, match_id, mode: o.mode };
  const base = {
    format: REPLAY_FORMAT, protocol: PROTOCOL, engine_version: engine.version, match_id, mode: o.mode, seed: o.seed, config,
    players: {
      a: { ...o.players.a.info, timeout_ms: o.players.a.timeout_ms },
      b: { ...o.players.b.info, timeout_ms: o.players.b.timeout_ms },
    },
    fault_policy: FAULT_POLICY, created_at: o.created_at ?? new Date().toISOString(), rated: o.rated ?? true, initial_hash: stateHash(state),
  };
  const turns: TurnRecord[] = [];
  const faults = new FaultCounter(FAULT_POLICY);
  const signal = o.signal ?? new AbortController().signal;

  const finish = (result: MatchResult): Replay => {
    for (const s of SIDES) o.players[s].end?.({ ...envelope, type: 'match_end', you: s, result }).catch(() => {});
    return { ...base, turns, result };
  };

  // match_init never contains the seed: it would reveal every hidden draw.
  const startErrors = await Promise.all(SIDES.map(async s => {
    try {
      await o.players[s].start?.({
        ...envelope, type: 'match_init', you: s, opponent: { name: o.players[other(s)].info.name },
        timeout_ms: o.players[s].timeout_ms, config: clone(config),
      }, signal);
      return null;
    } catch (e) { return e instanceof Error ? e.message : String(e); }
  }));
  if (signal.aborted) throw new DOMException('match aborted', 'AbortError');
  if (startErrors[0] !== null || startErrors[1] !== null) {
    const both = startErrors[0] !== null && startErrors[1] !== null;
    return finish({
      winner: both ? null : startErrors[0] !== null ? 'b' : 'a', reason: 'FORFEIT', score: engine.score(state),
      detail: `no answer to match_init: ${startErrors.filter(Boolean).join(' / ')}`,
    });
  }

  await o.onFrame?.({ index: 0, state, record: null });
  for (let turn = 1; ; turn++) {
    const sides = engine.pending(state);
    // Both sides are asked before either answer is looked at.
    const answers = await Promise.all(sides.map(s => ask(o.players[s], {
      ...envelope, type: 'state', turn, you: s, timeout_ms: o.players[s].timeout_ms, state: engine.observe(state, s),
    }, state, signal, now)));
    const moves: TurnRecord['moves'] = {};
    sides.forEach((s, i) => { moves[s] = answers[i]!; });
    const next = engine.step(state,
      { a: moves.a?.action, b: moves.b?.action } as never,
      { a: moves.a?.utterance, b: moves.b?.utterance } as never);
    state = next.state;
    const record: TurnRecord = { turn, moves, events: next.events, hash: stateHash(state) };
    turns.push(record);
    faults.record(moves);
    await o.onFrame?.({ index: turn, state, record });
    if (signal.aborted) throw new DOMException('match aborted', 'AbortError');
    const result = engine.result(state) ?? faults.verdict(engine.score(state));
    if (result) return finish(result);
  }
}
