import type { GameMode, PlayerInfo, Side } from './protocol';
import { SIDES, other } from './protocol';
import { statsOf, type Replay } from './replay';

export const START_ELO = 1500;
export const K_PROVISIONAL = 40;
export const K_ESTABLISHED = 20;
export const PROVISIONAL_GAMES = 20;

export const expectedScore = (ra: number, rb: number): number => 1 / (1 + 10 ** ((rb - ra) / 400));
export const kFactor = (games: number): number => (games < PROVISIONAL_GAMES ? K_PROVISIONAL : K_ESTABLISHED);

/** New ratings after one game. `scoreA` is 1 win, 0.5 draw, 0 loss. */
export function updateElo(ra: number, rb: number, scoreA: 0 | 0.5 | 1, ka = K_ESTABLISHED, kb = ka): [number, number] {
  const ea = expectedScore(ra, rb);
  return [ra + ka * (scoreA - ea), rb + kb * (1 - scoreA - (1 - ea))];
}

/** Compact line kept for every match; the full replay may be discarded. */
export interface MatchRecord {
  id: string;
  mode: GameMode;
  seed: string;
  at: string;
  rated: boolean;
  a: PlayerInfo;
  b: PlayerInfo;
  winner: Side | null;
  reason: string;
  score: Record<Side, number>;
  turns: number;
  p50: Record<Side, number>;
  faults: Record<Side, number>;
}

export function recordOf(r: Replay): MatchRecord {
  const st = { a: statsOf(r, 'a'), b: statsOf(r, 'b') };
  const info = ({ id, name, lang, engine }: PlayerInfo): PlayerInfo => ({ id, name, lang, engine });
  return {
    id: r.match_id, mode: r.mode, seed: r.seed, at: r.created_at, rated: r.rated, a: info(r.players.a), b: info(r.players.b),
    winner: r.result.winner, reason: r.result.reason, score: r.result.score, turns: r.turns.length,
    p50: { a: st.a.p50, b: st.b.p50 }, faults: { a: st.a.faults, b: st.b.faults },
  };
}

export interface LadderRow {
  player: PlayerInfo;
  elo: number;
  last_delta: number;
  wins: number; losses: number; draws: number; games: number;
  win_rate: number;
  /** Positive = winning streak, negative = losing streak. */
  streak: number;
  elo_history: number[];
  p50_ms: number;
  faults: number;
}

/** The ladder is a pure fold over rated matches, so it can always be rebuilt. */
export function computeLadder(records: readonly MatchRecord[], mode?: GameMode): LadderRow[] {
  const rows = new Map<string, LadderRow & { lat: number }>();
  const get = (p: PlayerInfo) => {
    let r = rows.get(p.id);
    if (!r) rows.set(p.id, r = { player: p, elo: START_ELO, last_delta: 0, wins: 0, losses: 0, draws: 0, games: 0, win_rate: 0, streak: 0, elo_history: [START_ELO], p50_ms: 0, faults: 0, lat: 0 });
    r.player = p;
    return r;
  };
  for (const m of records) {
    if (!m.rated || m.a.id === m.b.id || (mode && m.mode !== mode)) continue;
    const row = { a: get(m.a), b: get(m.b) };
    const sa = m.winner === 'a' ? 1 : m.winner === 'b' ? 0 : 0.5;
    const [na, nb] = updateElo(row.a.elo, row.b.elo, sa, kFactor(row.a.games), kFactor(row.b.games));
    const next = { a: na, b: nb };
    for (const s of SIDES) {
      const r = row[s];
      r.last_delta = next[s] - r.elo; r.elo = next[s]; r.games++;
      r.elo_history.push(Math.round(r.elo));
      if (m.winner === s) { r.wins++; r.streak = r.streak > 0 ? r.streak + 1 : 1; }
      else if (m.winner === other(s)) { r.losses++; r.streak = r.streak < 0 ? r.streak - 1 : -1; }
      else { r.draws++; r.streak = 0; }
      r.win_rate = (r.wins + r.draws / 2) / r.games;
      r.lat += m.p50[s]; r.p50_ms = r.lat / r.games; r.faults += m.faults[s];
    }
  }
  return [...rows.values()].map(({ lat: _lat, ...r }) => r).sort((x, y) => y.elo - x.elo || x.player.name.localeCompare(y.player.name));
}
