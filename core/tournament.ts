import type { GameMode, PlayerInfo, Side } from './protocol';
import type { Replay } from './replay';

export interface SeriesGame { match_id: string; /** Slot that played side `a`. */ first: 0 | 1; winner: 0 | 1 | null; score: [number, number] }
export interface Pairing { round: number; index: number; players: [PlayerInfo | null, PlayerInfo | null]; games: SeriesGame[]; winner: 0 | 1 | null }
export interface Tournament { id: string; name: string; mode: GameMode; seed: string; best_of: number; entrants: PlayerInfo[]; rounds: Pairing[][]; champion: PlayerInfo | null }

/** Standard bracket order so seeds 1 and 2 can only meet in the final. */
export function seedOrder(n: number): number[] {
  let order = [0];
  while (order.length < n) { const m = order.length * 2; order = order.flatMap(s => [s, m - 1 - s]); }
  return order;
}

export function createTournament(o: Pick<Tournament, 'id' | 'name' | 'mode' | 'seed' | 'best_of' | 'entrants'>): Tournament {
  const n = o.entrants.length;
  if (n < 2 || (n & (n - 1)) !== 0) throw new Error('a bracket needs 2, 4, 8 or 16 entrants');
  const order = seedOrder(n);
  const rounds: Pairing[][] = [];
  for (let size = n / 2, r = 0; size >= 1; size /= 2, r++)
    rounds.push(Array.from({ length: size }, (_, index) => ({
      round: r, index, games: [], winner: null,
      players: r === 0 ? [o.entrants[order[index * 2]!]!, o.entrants[order[index * 2 + 1]!]!] : [null, null],
    })));
  return { ...o, rounds, champion: null };
}

/** Games come in pairs on the same seed with sides swapped, so luck cancels. */
export const gameSetup = (t: Pick<Tournament, 'seed'>, p: Pick<Pairing, 'round' | 'index'>, game: number): { seed: string; first: 0 | 1 } =>
  ({ seed: `${t.seed}/r${p.round}m${p.index}s${game >> 1}`, first: (game % 2) as 0 | 1 });

export function addGame(p: Pairing, first: 0 | 1, r: Replay): SeriesGame {
  const slot = (s: Side): 0 | 1 => (s === 'a' ? first : ((1 - first) as 0 | 1));
  const g: SeriesGame = {
    match_id: r.match_id, first, winner: r.result.winner ? slot(r.result.winner) : null,
    score: first === 0 ? [r.result.score.a, r.result.score.b] : [r.result.score.b, r.result.score.a],
  };
  p.games.push(g);
  return g;
}

/** Winner once decided: most wins, then total score, then the higher seed. */
export function decideSeries(p: Pairing, best_of: number): 0 | 1 | null {
  const w = [0, 1].map(i => p.games.filter(g => g.winner === i).length) as [number, number];
  const need = Math.floor(best_of / 2) + 1;
  if (w[0] >= need) return 0;
  if (w[1] >= need) return 1;
  if (p.games.length < best_of) return null;
  if (w[0] !== w[1]) return w[0] > w[1] ? 0 : 1;
  const sum = [0, 1].map(i => p.games.reduce((n, g) => n + g.score[i]!, 0)) as [number, number];
  return sum[1] > sum[0] ? 1 : 0;
}

/** Plays every pairing in order. `play` runs one game and returns its replay. */
export async function runTournament(t: Tournament, play: (a: PlayerInfo, b: PlayerInfo, seed: string) => Promise<Replay>, onUpdate?: (t: Tournament) => void | Promise<void>): Promise<Tournament> {
  for (const [r, round] of t.rounds.entries()) for (const p of round) {
    while (p.winner === null) {
      const { seed, first } = gameSetup(t, p, p.games.length);
      addGame(p, first, await play(p.players[first]!, p.players[1 - first]!, seed));
      p.winner = decideSeries(p, t.best_of);
      if (p.winner !== null) {
        const w = p.players[p.winner]!;
        const next = t.rounds[r + 1]?.[p.index >> 1];
        if (next) next.players[p.index % 2] = w; else t.champion = w;
      }
      await onUpdate?.(t);
    }
  }
  return t;
}
