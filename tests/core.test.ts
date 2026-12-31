import { describe, expect, it } from 'vitest';
import {
  bluffEngine, BUILTIN_BOTS, BuiltinAdapter, cellAt, computeLadder, createTournament, decideSeries, diffJson, expectedScore, framesOf, gridEngine, MODES, parseReplay,
  recordOf, runMatch, runTournament, sealedCells, seedOrder, stateHash, updateElo, verifyReplay, type BluffState, type BotAdapter, type GridAction, type GridState, type StateMessage,
} from '../core';

const bot = (i: number, seed = 'x') => new BuiltinAdapter(BUILTIN_BOTS[i]!, seed);
const fake = (act: (m: StateMessage) => unknown, timeout_ms = 40): BotAdapter => ({
  info: { id: 'fake', name: 'FAKE', lang: 'other', engine: 'test' }, timeout_ms, act: async m => ({ reply: await act(m) }),
});
const never = () => new Promise(() => {});

/** Open floor, units placed by hand. */
function board(a: [number, number], b: [number, number]): GridState {
  const s = gridEngine.init('t', gridEngine.defaults);
  s.map = s.map.map(() => '.'.repeat(13)); s.owner = s.owner.map(() => '.'.repeat(13));
  s.units.a.pos = a; s.units.b.pos = b;
  return s;
}
const go = (s: GridState, a: GridAction, b: GridAction) => gridEngine.step(s, { a, b });

describe('referee', () => {
  it.each(MODES)('%s: same seed and bots give an identical, verifiable replay', async mode => {
    const run = () => runMatch({ mode, seed: 'det', match_id: 'm', created_at: 'now', players: { a: bot(0), b: bot(4) } });
    const [x, y] = [await run(), await run()];
    expect(x.turns.map(t => t.hash)).toEqual(y.turns.map(t => t.hash));
    expect(verifyReplay(parseReplay(JSON.stringify(x)))).toEqual({ ok: true, turns: x.turns.length });
    expect(framesOf(x)).toHaveLength(x.turns.length + 1);
  });

  it('detects a tampered action, event or result', async () => {
    const r = await runMatch({ mode: 'bluff_duel', seed: 't', players: { a: bot(1), b: bot(6) } });
    const edit = (f: (c: typeof r) => void) => { const c = structuredClone(r); f(c); return verifyReplay(c).ok; };
    expect(edit(() => {})).toBe(true);
    expect(edit(c => { Object.values(c.turns[0]!.moves)[0]!.action = { type: 'OFFER', give: 1, claim: 1, raise: 0 }; })).toBe(false);
    expect(edit(c => { c.turns[0]!.events[0]!.give = 99; })).toBe(false);
    expect(edit(c => { c.result.winner = c.result.winner === 'a' ? 'b' : 'a'; })).toBe(false);
    expect(edit(c => { c.turns.pop(); })).toBe(false);
  });

  it('turns silence into faults and then a forfeit', async () => {
    const r = await runMatch({ mode: 'grid_duel', seed: 's', players: { a: fake(never), b: bot(5) } });
    expect(r.result).toMatchObject({ winner: 'b', reason: 'FORFEIT' });
    expect(r.turns).toHaveLength(3);
    expect(r.turns[0]!.moves.a).toMatchObject({ action: { type: 'WAIT' }, fault: { code: 'TIMEOUT' } });
    expect(verifyReplay(r).ok).toBe(true);
  });

  it.each([
    ['no action', {}, 'MALFORMED_REPLY'], ['text', 'hi', 'MALFORMED_REPLY'], ['null', null, 'MALFORMED_REPLY'],
    ['unknown type', { action: { type: 'WIN' } }, 'ILLEGAL_ACTION'], ['bad dir', { action: { type: 'MOVE', dir: 'UP' } }, 'ILLEGAL_ACTION'],
    ['prototype key', { action: { type: 'MOVE', dir: '__proto__' } }, 'ILLEGAL_ACTION'],
  ])('rejects %s', async (_n, reply, code) => {
    const r = await runMatch({ mode: 'grid_duel', seed: 's', players: { a: fake(() => reply), b: bot(5) } });
    expect(r.turns[0]!.moves.a!.fault!.code).toBe(code);
  });

  it('forfeits a bot that is down at match_init', async () => {
    const down: BotAdapter = { ...fake(never), start: async () => { throw new Error('connection refused'); } };
    const r = await runMatch({ mode: 'grid_duel', seed: 's', players: { a: bot(0), b: down } });
    expect(r.result).toMatchObject({ winner: 'a', reason: 'FORFEIT' });
    expect(verifyReplay(r).ok).toBe(true);
  });

  it('a bot cannot change the game by mutating its observation', async () => {
    const cheat = fake(m => { const s = m.state as any; s.self.hp = 9999; s.opponent.hp = 0; s.owner.fill('aaaaaaaaaaaaa'); return { action: { type: 'WAIT' } }; }, 1000);
    const r = await runMatch({ mode: 'grid_duel', seed: 's', players: { a: cheat, b: bot(5) } });
    expect(verifyReplay(r).ok).toBe(true);
    expect(r.result.winner).toBe('b');
  });
});

describe('hidden information', () => {
  it('never sends the seed, RNG state, rival energy, reserve or role', async () => {
    for (const mode of MODES) {
      const seen: any[] = [];
      const spy = (i: number): BotAdapter => { const inner = bot(i); return { info: inner.info, timeout_ms: 1000, start: async m => { seen.push(structuredClone(m)); await inner.start(m); }, act: m => { seen.push(structuredClone(m)); return inner.act(m); } }; };
      const seed = 'TOP-SECRET-SEED';
      const r = await runMatch({ mode, seed, players: { a: spy(0), b: spy(6) } });
      const text = JSON.stringify(seen);
      expect(text).not.toContain(seed);
      expect(text).not.toContain('"rng"');
      expect(text).not.toContain('"roles"');
      const frames = framesOf(r);
      for (const m of seen.filter(x => x.type === 'state')) {
        const real = frames[m.turn - 1]!.state;
        if (mode === 'grid_duel') expect(Object.keys(m.state.opponent).sort()).toEqual(['hp', 'pos', 'shielded', 'territory']);
        else {
          expect(m.state.self.reserve).toBe(real.reserves[m.you]);
          expect(m.state.opponent).toEqual({ capital: real.capital[m.you === 'a' ? 'b' : 'a'] });
          // Reserves appear in history only for finished rounds.
          expect(m.state.history).toHaveLength(m.state.round - 1);
        }
      }
    }
  });
  it('spectator view hides live reserves and roles', () => {
    const v = bluffEngine.spectate(bluffEngine.init('q', bluffEngine.defaults)) as object;
    for (const k of ['reserves', 'roles', 'rng']) expect(v).not.toHaveProperty(k);
  });
});

describe('grid rules', () => {
  it('builds point-symmetric maps', () => {
    for (let i = 0; i < 40; i++) {
      const { map } = gridEngine.init(`m${i}`, gridEngine.defaults);
      for (let y = 0; y < 13; y++) for (let x = 0; x < 13; x++) expect(cellAt(map, [x, y])).toBe(cellAt(map, [12 - x, 12 - y]));
    }
  });
  it('is side-neutral: mirrored play gives mirrored results', () => {
    let s = board([1, 11], [11, 1]);
    const flip = { N: 'S', S: 'N', E: 'W', W: 'E' } as const;
    for (const dir of ['N', 'N', 'E', 'E', 'S', 'W'] as const) s = go(s, { type: 'MOVE', dir }, { type: 'MOVE', dir: flip[dir] }).state;
    expect(gridEngine.score(s).a).toBe(gridEngine.score(s).b);
  });
  it('strikes after movement, stops at walls, and shields absorb 75%', () => {
    const strike: GridAction = { type: 'STRIKE', dir: 'E' }, wait: GridAction = { type: 'WAIT' };
    expect(go(board([2, 5], [5, 5]), strike, wait).state.units.b.hp).toBe(82);
    expect(go(board([2, 5], [5, 5]), strike, { type: 'MOVE', dir: 'N' }).state.units.b.hp).toBe(100);
    expect(go(board([2, 5], [5, 5]), strike, { type: 'SHIELD' }).state.units.b.hp).toBe(95);
    const walled = board([2, 5], [5, 5]); walled.map[5] = '....#........';
    expect(go(walled, strike, wait).state.units.b.hp).toBe(100);
    expect(go(board([0, 5], [5, 5]), strike, wait).state.units.b.hp).toBe(100);
  });
  it('bounces units that contest a cell, swap, or ram', () => {
    const E: GridAction = { type: 'MOVE', dir: 'E' }, W: GridAction = { type: 'MOVE', dir: 'W' };
    for (const [b, x, y] of [[[7, 5], E, W], [[6, 5], E, W], [[6, 5], { type: 'BOOST', dir: 'E' }, { type: 'WAIT' }]] as [[number, number], GridAction, GridAction][]) {
      const { state } = go(board([5, 5], b), x, y);
      expect([state.units.a.pos, state.units.b.pos, state.units.a.hp, state.units.b.hp]).toEqual([[5, 5], b, 94, 94]);
    }
  });
  it('captures sealed pockets, unless the rival is inside', () => {
    const map = Array(5).fill('.....'), owner = ['..a..', 'aaa..', '.....', '.....', '.....'];
    expect(sealedCells(map, owner, 'a', [4, 4], 20)).toEqual([[0, 0], [1, 0]]);
    expect(sealedCells(map, owner, 'a', [0, 0], 1)).toEqual([]);
  });
  it('refuses moves into walls and unaffordable actions', () => {
    const s = board([0, 0], [5, 5]); s.units.a.energy = 5;
    for (const a of [{ type: 'MOVE', dir: 'N' }, { type: 'BOOST', dir: 'E' }, { type: 'STRIKE', dir: 'E' }, { type: 'SHIELD' }]) expect(gridEngine.validate(s, 'a', a).ok).toBe(false);
  });
});

describe('bluff rules', () => {
  const setup = (over: Partial<BluffState> = {}): BluffState => ({ ...bluffEngine.init('b', bluffEngine.defaults), opener: 'a', active: 'a', reserves: { a: 40, b: 80 }, roles: { a: 'ENFORCER', b: 'ENFORCER' }, ...over });
  const offer = (s: BluffState, claim: number) => bluffEngine.step(s, { a: { type: 'OFFER', give: 40, claim, raise: 20 } }).state;
  it('splits an accepted deal', () => {
    const s = bluffEngine.step(offer(setup(), 40), { b: { type: 'ACCEPT' } }).state;
    // pot = 200 bank + 100 antes + 20 raise = 320; the next round then takes 50 each.
    expect(s.history[0]).toMatchObject({ outcome: 'DEAL', pot: 320, delta: { a: -70 + 192, b: -50 + 128 } });
  });
  it('judges a called claim only by the real reserve', () => {
    const honest = bluffEngine.step(offer(setup(), 45), { b: { type: 'CALL_BLUFF' } }).state.history[0]!;
    const lie = bluffEngine.step(offer(setup(), 46), { b: { type: 'CALL_BLUFF' } }).state.history[0]!;
    expect([honest.outcome, honest.winner, lie.outcome, lie.winner]).toEqual(['FALSE_CALL', 'a', 'BLUFF_CAUGHT', 'b']);
    const ghost = bluffEngine.step(offer(setup({ roles: { a: 'GHOST', b: 'ENFORCER' } }), 55), { b: { type: 'CALL_BLUFF' } }).state.history[0]!;
    expect(ghost.outcome).toBe('FALSE_CALL');
  });
  it('deadlocks after the last counter: 30% burns, higher reserve wins', () => {
    let s = offer(setup(), 40);
    for (const side of ['b', 'a', 'b'] as const) s = bluffEngine.step(s, { [side]: { type: 'COUNTER', give: 50, claim: 10, raise: 0 } }).state;
    expect(s.history[0]).toMatchObject({ outcome: 'DEADLOCK', winner: 'b', delta: { a: -70, b: -50 + 224 } });
  });
  it('rejects out-of-range offers and moves out of turn', () => {
    const s = setup();
    for (const a of [{ type: 'ACCEPT' }, { type: 'OFFER', give: 101, claim: 1 }, { type: 'OFFER', give: 1.5, claim: 1 }, { type: 'OFFER', give: 1, claim: 1, raise: 151 }, { type: 'OFFER', give: 1, claim: 1, raise: -1 }])
      expect(bluffEngine.validate(s, 'a', a).ok).toBe(false);
  });
  it('capital never goes negative, whatever random bots do', async () => {
    for (let i = 0; i < 40; i++) {
      const r = await runMatch({ mode: 'bluff_duel', seed: `n${i}`, players: { a: bot(3, `a${i}`), b: bot(3, `b${i}`) } });
      for (const f of framesOf(r)) expect(Math.min(f.state.capital.a, f.state.capital.b)).toBeGreaterThanOrEqual(0);
    }
  });
});

describe('elo, series, diff', () => {
  it('matches the standard formula', () => {
    expect(expectedScore(1600, 1200)).toBeCloseTo(0.909, 3);
    expect(updateElo(1500, 1500, 1, 20)).toEqual([1510, 1490]);
  });
  it('ignores unrated games and tracks streaks', async () => {
    const r = recordOf(await runMatch({ mode: 'grid_duel', seed: 'z', players: { a: bot(4), b: bot(3) } }));
    expect(computeLadder([r, r, { ...r, rated: false }])[0]).toMatchObject({ player: { name: 'DEEP_CIRCUIT' }, wins: 2, streak: 2 });
  });
  it('keeps the top two seeds apart until the final', () => expect(seedOrder(8)).toEqual([0, 7, 3, 4, 1, 6, 2, 5]));
  it('settles a drawn series by score, then seed', () => {
    const g = (a: number, b: number) => ({ match_id: '', first: 0 as const, winner: null, score: [a, b] as [number, number] });
    const p = { round: 0, index: 0, players: [null, null] as [null, null], winner: null };
    expect(decideSeries({ ...p, games: [g(1, 2), g(1, 1), g(1, 1)] }, 3)).toBe(1);
    expect(decideSeries({ ...p, games: [g(1, 1), g(1, 1), g(1, 1)] }, 3)).toBe(0);
  });
  it('plays a full bracket', async () => {
    const t = createTournament({ id: 't', name: 't', mode: 'bluff_duel', seed: 'q', best_of: 3, entrants: BUILTIN_BOTS.slice(0, 4).map(b => b.info) });
    await runTournament(t, (a, b, seed) => runMatch({ mode: 'bluff_duel', seed, players: { a: bot(BUILTIN_BOTS.findIndex(x => x.info.id === a.id)), b: bot(BUILTIN_BOTS.findIndex(x => x.info.id === b.id)) } }));
    expect(t.champion).not.toBeNull();
  });
  it('reports changed paths', () => expect(diffJson({ a: [1, 2], b: 1 }, { a: [1, 3], c: 2 })).toEqual([
    { path: 'a[1]', op: 'change', from: 2, to: 3 }, { path: 'b', op: 'remove', from: 1 }, { path: 'c', op: 'add', to: 2 }]));
  it('hash ignores key order', () => expect(stateHash({ a: 1, b: 2 })).toBe(stateHash({ b: 2, a: 1 })));
});
