import type { Action, FaultCode, GameConfig, GameEvent, GameMode, Json, MatchResult, PlayerInfo, Side } from './protocol';
import { PROTOCOL, SIDES, other } from './protocol';
import { getEngine } from './engines';
import { canonical, isObject, percentile, stateHash } from './util';

export const REPLAY_FORMAT = 'botarena/replay@1' as const;

export interface MoveRecord {
  /** Action the referee applied. After a fault this is the engine fallback. */
  action: Action;
  utterance?: string;
  latency_ms: number;
  attempts: number;
  fault?: { code: FaultCode; message: string };
}

export interface TurnRecord {
  turn: number;
  moves: Partial<Record<Side, MoveRecord>>;
  events: GameEvent[];
  /** Hash of the full state after this turn. */
  hash: string;
}

export interface FaultPolicy { max_consecutive: number; max_total: number }
export const FAULT_POLICY: FaultPolicy = { max_consecutive: 3, max_total: 8 };

export interface Replay {
  format: typeof REPLAY_FORMAT;
  protocol: typeof PROTOCOL;
  engine_version: string;
  match_id: string;
  mode: GameMode;
  seed: string;
  config: GameConfig;
  players: Record<Side, PlayerInfo & { timeout_ms: number }>;
  fault_policy: FaultPolicy;
  created_at: string;
  rated: boolean;
  initial_hash: string;
  turns: TurnRecord[];
  result: MatchResult;
}

/** Tracks faults the same way live and during verification. */
export class FaultCounter {
  private run = { a: 0, b: 0 };
  readonly total = { a: 0, b: 0 };
  constructor(private policy: FaultPolicy) {}
  record(moves: TurnRecord['moves']): void {
    for (const s of SIDES) {
      const m = moves[s];
      if (!m) continue;
      if (m.fault) { this.run[s]++; this.total[s]++; } else this.run[s] = 0;
    }
  }
  out(s: Side): boolean { return this.run[s] >= this.policy.max_consecutive || this.total[s] >= this.policy.max_total; }
  /** Forfeit result, or null while both sides are in good standing. */
  verdict(score: Record<Side, number>): MatchResult | null {
    const lost = SIDES.filter(s => this.out(s));
    if (!lost.length) return null;
    if (lost.length === 2) return { winner: null, reason: 'DRAW', score, detail: 'both sides forfeited' };
    return { winner: other(lost[0]!), reason: 'FORFEIT', score, detail: `${this.total[lost[0]!]} faults` };
  }
}

export interface Frame { index: number; state: any; record: TurnRecord | null }

/** Rebuild every state from seed + actions. Frame 0 is the start position. */
export function framesOf(replay: Pick<Replay, 'mode' | 'seed' | 'config' | 'turns'>): Frame[] {
  const engine = getEngine(replay.mode);
  let state = engine.init(replay.seed, replay.config);
  const frames: Frame[] = [{ index: 0, state, record: null }];
  for (const [i, record] of replay.turns.entries()) {
    state = advance(replay.mode, state, record.moves).state;
    frames.push({ index: i + 1, state, record });
  }
  return frames;
}

export function advance(mode: GameMode, state: unknown, moves: TurnRecord['moves']) {
  return getEngine(mode).step(state,
    { a: moves.a?.action, b: moves.b?.action } as never,
    { a: moves.a?.utterance, b: moves.b?.utterance } as never);
}

export interface Verification { ok: boolean; turns: number; error?: string }

/** Re-simulate a replay and check every hash plus the final result. */
export function verifyReplay(r: Replay): Verification {
  const engine = getEngine(r.mode);
  if (r.engine_version !== engine.version) return { ok: false, turns: 0, error: `recorded on ${r.engine_version}, this build runs ${engine.version}` };
  let state = engine.init(r.seed, r.config);
  if (stateHash(state) !== r.initial_hash) return { ok: false, turns: 0, error: 'initial state differs' };
  const faults = new FaultCounter(r.fault_policy);
  let verdict: MatchResult | null = null;
  for (const [i, t] of r.turns.entries()) {
    if (verdict) return { ok: false, turns: i, error: `turns continue after the match ended at turn ${i}` };
    const pending = engine.pending(state);
    const moved = SIDES.filter(s => t.moves[s]);
    if (pending.join() !== moved.join()) return { ok: false, turns: i, error: `turn ${t.turn}: wrong side moved` };
    for (const s of pending) {
      const v = engine.validate(state, s, t.moves[s]!.action);
      if (!v.ok) return { ok: false, turns: i, error: `turn ${t.turn}: illegal action by ${s}, ${v.reason}` };
    }
    const next = advance(r.mode, state, t.moves);
    if (stateHash(next.state) !== t.hash) return { ok: false, turns: i, error: `turn ${t.turn}: state hash differs` };
    if (canonical(next.events) !== canonical(t.events)) return { ok: false, turns: i, error: `turn ${t.turn}: events differ` };
    state = next.state;
    faults.record(t.moves);
    verdict = engine.result(state) ?? faults.verdict(engine.score(state));
  }
  // A bot that never answered match_init forfeits with zero turns.
  if (!r.turns.length && r.result.reason === 'FORFEIT') return { ok: true, turns: 0 };
  if (!verdict) return { ok: false, turns: r.turns.length, error: 'replay ends before the match does' };
  if (canonical({ ...verdict, detail: 0 }) !== canonical({ ...r.result, detail: 0 })) return { ok: false, turns: r.turns.length, error: 'recorded result differs' };
  return { ok: true, turns: r.turns.length };
}

/** Shape check for imported files; verifyReplay does the deep check. */
export function parseReplay(text: string): Replay {
  const v: unknown = JSON.parse(text);
  if (!isObject(v) || v.format !== REPLAY_FORMAT) throw new Error(`not a ${REPLAY_FORMAT} file`);
  if (v.mode !== 'grid_duel' && v.mode !== 'bluff_duel') throw new Error('unknown mode');
  if (!Array.isArray(v.turns) || !isObject(v.players) || !isObject(v.players.a) || !isObject(v.players.b)
    || !isObject(v.result) || !isObject(v.config) || typeof v.seed !== 'string' || typeof v.match_id !== 'string' || !isObject(v.fault_policy))
    throw new Error('replay is missing required fields');
  const size = v.config.size;
  if (v.turns.length > 2000 || (v.mode === 'grid_duel' && (!Number.isInteger(size) || (size as number) < 7 || (size as number) > 31))) throw new Error('replay is out of bounds');
  return v as unknown as Replay;
}

export interface MatchStats { p50: number; p95: number; max: number; faults: number; moves: number }
export function statsOf(replay: Pick<Replay, 'turns'>, side: Side): MatchStats {
  const moves = replay.turns.flatMap(t => t.moves[side] ?? []);
  const l = moves.map(m => m.latency_ms);
  return { p50: percentile(l, 50), p95: percentile(l, 95), max: l.length ? Math.max(...l) : 0, faults: moves.filter(m => m.fault).length, moves: moves.length };
}

export interface DiffEntry { path: string; op: 'add' | 'remove' | 'change'; from?: Json; to?: Json }

/** Structural JSON diff between two states, one entry per changed leaf. */
export function diffJson(a: unknown, b: unknown, path = ''): DiffEntry[] {
  if (Object.is(a, b)) return [];
  const bothArr = Array.isArray(a) && Array.isArray(b);
  if (bothArr || (isObject(a) && isObject(b))) {
    const x = a as Record<string, unknown>, y = b as Record<string, unknown>;
    return [...new Set([...Object.keys(x), ...Object.keys(y)])].flatMap(k => {
      const p = bothArr ? `${path}[${k}]` : path ? `${path}.${k}` : k;
      if (!(k in x)) return [{ path: p, op: 'add' as const, to: y[k] as Json }];
      if (!(k in y)) return [{ path: p, op: 'remove' as const, from: x[k] as Json }];
      return diffJson(x[k], y[k], p);
    });
  }
  return [{ path, op: 'change', from: a as Json, to: b as Json }];
}
