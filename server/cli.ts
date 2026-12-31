import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { computeLadder, recordOf, type MatchRecord } from '../core/elo';
import type { GameMode, Side } from '../core/protocol';
import { parseReplay, verifyReplay } from '../core/replay';
import { percentile, randomId } from '../core/util';
import { playSpecs, type PlayerSpec } from './players';

const HELP = `Headless referee

  npm run match -- --mode grid_duel --a neon_fang --b http://localhost:5001 --games 10
  npm run match -- --verify replays/<file>.json

  --mode     grid_duel | bluff_duel         (default grid_duel)
  --a, --b   built-in id or webhook URL
  --games    number of games, sides swap on every second game  (default 1)
  --seed     base seed, same seed = same boards
  --timeout  ms per move for webhooks       (default 1500)
  --retries  retries inside the timeout     (default 1)
  --out      folder for replay.json files
  --verify   re-simulate a replay and check every state hash`;

const { values: v } = parseArgs({ options: {
  mode: { type: 'string', default: 'grid_duel' }, a: { type: 'string' }, b: { type: 'string' }, games: { type: 'string', default: '1' },
  seed: { type: 'string' }, timeout: { type: 'string', default: '1500' }, retries: { type: 'string', default: '1' }, out: { type: 'string' },
  verify: { type: 'string' }, help: { type: 'boolean' },
} });

const fail = (m: string): never => { console.error(m); process.exit(1); };

if (v.verify) {
  const r = verifyReplay(parseReplay(await readFile(v.verify, 'utf8')));
  console.log(r.ok ? `VERIFIED ${r.turns} turns re-simulated, all hashes match` : `MISMATCH ${r.error}`);
  process.exit(r.ok ? 0 : 1);
}
if (v.help || !v.a || !v.b) { console.log(HELP); process.exit(v.help ? 0 : 1); }
if (v.mode !== 'grid_duel' && v.mode !== 'bluff_duel') fail('--mode must be grid_duel or bluff_duel');
const mode = v.mode as GameMode;
const games = Number(v.games);
if (!Number.isInteger(games) || games < 1) fail('--games must be a positive integer');
const spec = (s: string): PlayerSpec => /^https?:\/\//.test(s) ? { url: s, timeout_ms: Number(v.timeout), retries: Number(v.retries) } : { bot: s };
const first = spec(v.a!), second = spec(v.b!);
const base = v.seed ?? randomId();
const records: MatchRecord[] = [];
const latency: Record<string, number[]> = {};
if (v.out) await mkdir(v.out, { recursive: true });

for (let i = 0; i < games; i++) {
  const swap = i % 2 === 1;
  const r = await playSpecs(mode, `${base}-${i >> 1}`, swap ? { a: second, b: first } : { a: first, b: second }).catch((e: Error) => fail(e.message));
  records.push(recordOf(r));
  for (const s of ['a', 'b'] as Side[]) (latency[r.players[s].name] ??= []).push(...r.turns.flatMap(t => t.moves[s]?.latency_ms ?? []));
  const w = r.result.winner;
  console.log(`#${i + 1} ${r.players.a.name} ${r.result.score.a} : ${r.result.score.b} ${r.players.b.name}  ->  ${w ? r.players[w].name : 'draw'} (${r.result.reason}${r.result.detail ? `, ${r.result.detail}` : ''}), ${r.turns.length} turns`);
  if (v.out) await writeFile(join(v.out, `${r.match_id}.json`), JSON.stringify(r, null, 1));
}
console.table(computeLadder(records).map(x => ({
  bot: x.player.name, elo: Math.round(x.elo), W: x.wins, L: x.losses, D: x.draws, 'win %': Math.round(x.win_rate * 1000) / 10,
  'p50 ms': percentile(latency[x.player.name] ?? [], 50), 'p95 ms': percentile(latency[x.player.name] ?? [], 95), faults: x.faults,
})));
