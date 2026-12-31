/**
 * Plays "Season 0": a real double round robin between the built-in bots in both
 * modes, then a bracket per mode. The app ships the output so its ladder shows
 * real referee results on first launch. Re-run after changing rules or bots.
 */
import { writeFile } from 'node:fs/promises';
import { BUILTIN_BOTS, BuiltinAdapter, builtinById, computeLadder, createTournament, MODES, recordOf, runMatch, runTournament, verifyReplay, type GameMode, type MatchRecord, type PlayerInfo, type Replay, type Tournament } from '../core';

let n = 0;
const records: MatchRecord[] = [];
const replays = new Map<string, Replay>();
async function play(mode: GameMode, a: PlayerInfo, b: PlayerInfo, seed: string): Promise<Replay> {
  const r = await runMatch({
    mode, seed, match_id: `s0_${String(++n).padStart(3, '0')}`, created_at: new Date(Date.UTC(2026, 11, 28) + n * 60_000).toISOString(),
    players: { a: new BuiltinAdapter(builtinById(a.id)!, `${seed}:a`), b: new BuiltinAdapter(builtinById(b.id)!, `${seed}:b`) },
  });
  const v = verifyReplay(r);
  if (!v.ok) throw new Error(`${r.match_id}: ${v.error}`);
  records.push(recordOf(r)); replays.set(r.match_id, r);
  return r;
}
const bots = BUILTIN_BOTS.map(b => b.info);
const pairs = bots.flatMap((a, i) => bots.slice(i + 1).map(b => [a, b] as const));
for (const mode of MODES) for (const [i, [a, b]] of pairs.entries()) { await play(mode, a, b, `s0-${mode}-${i}`); await play(mode, b, a, `s0-${mode}-${i}`); }

const tournaments: Tournament[] = [];
for (const mode of MODES) {
  const entrants = computeLadder(records, mode).map(r => r.player);
  tournaments.push(await runTournament(createTournament({ id: `s0-${mode}`, name: `Season 0 ${mode === 'grid_duel' ? 'Grid' : 'Bluff'} Cup`, mode, seed: `s0-cup-${mode}`, best_of: 3, entrants }), (a, b, s) => play(mode, a, b, s)));
}
// Built-in bots are deterministic, so the app rebuilds any replay from its seed.
await writeFile('web/src/seed/season0.json', JSON.stringify({ records, tournaments }));
for (const mode of MODES) { console.log(mode); console.table(computeLadder(records, mode).map(r => ({ bot: r.player.name, elo: Math.round(r.elo), W: r.wins, L: r.losses, D: r.draws, ms: +r.p50_ms.toFixed(2) }))); }
const by = (m: GameMode, k: 'reason' | 'turns') => records.filter(r => r.mode === m).reduce<Record<string, number>>((o, r) => { const x = String(r[k]); o[x] = (o[x] ?? 0) + 1; return o; }, {});
const ev: Record<string, number> = {}; for (const r of replays.values()) for (const t of r.turns) for (const e of t.events) ev[e.type] = (ev[e.type] ?? 0) + 1;
console.log(ev);
console.log(by('grid_duel', 'reason'), by('bluff_duel', 'reason'), tournaments.map(t => t.champion?.name));
