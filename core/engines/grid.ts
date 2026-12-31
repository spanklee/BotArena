import type { Dir, GameEvent, GridAction, GridConfig, GridObservation, MatchResult, Pickup, Pos, Side } from '../protocol';
import { SIDES, other } from '../protocol';
import type { GameEngine, Validation } from '../engine';
import { clone, isObject, nextRandom, Rng } from '../util';

export const DIRS: readonly Dir[] = ['N', 'E', 'S', 'W'];
export const DELTA: Record<Dir, Pos> = { N: [0, -1], E: [1, 0], S: [0, 1], W: [-1, 0] };

export const GRID_DEFAULTS: GridConfig = {
  size: 13, max_turns: 60, hp: 100, start_energy: 60, max_energy: 100, energy_regen: 4, wait_energy: 8,
  boost_cost: 12, strike_cost: 18, strike_damage: 18, strike_range: 4, shield_cost: 8, shield_factor: 0.25,
  hazard_damage: 8, collision_damage: 6, pickup_every: 6, pickup_energy: 30, pickup_repair: 20, capture_max: 20,
};

export interface GridUnit { pos: Pos; hp: number; energy: number; shielded: boolean }
export interface GridState {
  turn: number;
  config: GridConfig;
  map: string[];
  owner: string[];
  units: Record<Side, GridUnit>;
  pickups: Pickup[];
  next_pickup_id: number;
  rng: number;
}

export const samePos = (p: Pos, q: Pos): boolean => p[0] === q[0] && p[1] === q[1];
export const cellAt = (rows: readonly string[], [x, y]: Pos): string => rows[y]?.[x] ?? '#';
const setCell = (rows: string[], [x, y]: Pos, c: string): void => {
  rows[y] = rows[y]!.slice(0, x) + c + rows[y]!.slice(x + 1);
};
export const stepPos = ([x, y]: Pos, d: Dir, n = 1): Pos => [x + DELTA[d][0] * n, y + DELTA[d][1] * n];

export function countOwned(owner: readonly string[], side: Side): number {
  let n = 0;
  for (const row of owner) for (const c of row) if (c === side) n++;
  return n;
}

/**
 * Pockets sealed off by `side`: connected regions of floor `side` does not own,
 * no larger than `max`, that the rival is not standing in.
 */
export function sealedCells(map: readonly string[], owner: readonly string[], side: Side, rival: Pos, max: number): Pos[] {
  const n = map.length;
  const seen = new Uint8Array(n * n);
  const out: Pos[] = [];
  const stack: number[] = [];
  for (let start = 0; start < n * n; start++) {
    if (seen[start]) continue;
    const sx = start % n, sy = (start / n) | 0;
    if (map[sy]![sx] === '#' || owner[sy]![sx] === side) { seen[start] = 1; continue; }
    const region: Pos[] = [];
    let hasRival = false;
    seen[start] = 1; stack.push(start);
    while (stack.length) {
      const i = stack.pop()!;
      const x = i % n, y = (i / n) | 0;
      region.push([x, y]);
      if (x === rival[0] && y === rival[1]) hasRival = true;
      for (const [dx, dy] of [[0, -1], [1, 0], [0, 1], [-1, 0]] as const) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= n || ny >= n) continue;
        const j = ny * n + nx;
        if (seen[j] || map[ny]![nx] === '#' || owner[ny]![nx] === side) continue;
        seen[j] = 1; stack.push(j);
      }
    }
    if (!hasRival && region.length <= max) out.push(...region);
  }
  return out;
}

/** Cells a strike from `from` passes through before a wall or its range stops it. */
export function beam(map: readonly string[], from: Pos, dir: Dir, range: number): Pos[] {
  const cells: Pos[] = [];
  for (let i = 1; i <= range; i++) {
    const p = stepPos(from, dir, i);
    if (cellAt(map, p) === '#') break;
    cells.push(p);
  }
  return cells;
}

/** Point-symmetric map: neither side ever starts with a better half. */
function buildMap(rng: Rng, n: number): string[] {
  const starts: Pos[] = [[1, n - 2], [n - 2, 1]];
  for (;;) {
    const rows = Array.from({ length: n }, () => '.'.repeat(n));
    const put = (p: Pos, c: string) => {
      const q: Pos = [n - 1 - p[0], n - 1 - p[1]];
      for (const s of starts) for (const t of [p, q]) if (Math.abs(s[0] - t[0]) + Math.abs(s[1] - t[1]) < 3) return;
      if (cellAt(rows, p) !== '.') return;
      setCell(rows, p, c); setCell(rows, q, c);
    };
    for (let i = 0; i < 6; i++) {
      const horizontal = rng.next() < 0.5, len = 2 + rng.int(2);
      const x = rng.int(n), y = rng.int(n);
      for (let k = 0; k < len; k++) {
        const p: Pos = horizontal ? [x + k, y] : [x, y + k];
        if (p[0] < n && p[1] < n) put(p, '#');
      }
    }
    for (let i = 0; i < 3; i++) put([rng.int(n), rng.int(n)], '^');
    // Every floor cell must be reachable, otherwise try the next layout.
    const total = rows.join('').replaceAll('#', '').length;
    const seen = new Set<string>([starts[0]!.join()]);
    const queue: Pos[] = [starts[0]!];
    while (queue.length) {
      const p = queue.pop()!;
      for (const d of DIRS) {
        const q = stepPos(p, d);
        if (cellAt(rows, q) !== '#' && !seen.has(q.join())) { seen.add(q.join()); queue.push(q); }
      }
    }
    if (seen.size === total) return rows;
  }
}

function legalReason(state: GridState, side: Side, a: GridAction): string | null {
  const u = state.units[side], c = state.config;
  switch (a.type) {
    case 'WAIT': return null;
    case 'SHIELD': return u.energy >= c.shield_cost ? null : `SHIELD needs ${c.shield_cost} energy, you have ${u.energy}`;
    case 'STRIKE': return u.energy >= c.strike_cost ? null : `STRIKE needs ${c.strike_cost} energy, you have ${u.energy}`;
    case 'BOOST':
      if (u.energy < c.boost_cost) return `BOOST needs ${c.boost_cost} energy, you have ${u.energy}`;
      if (cellAt(state.map, stepPos(u.pos, a.dir)) === '#' || cellAt(state.map, stepPos(u.pos, a.dir, 2)) === '#') return `BOOST ${a.dir} is blocked`;
      return null;
    case 'MOVE': return cellAt(state.map, stepPos(u.pos, a.dir)) === '#' ? `MOVE ${a.dir} is blocked` : null;
  }
}

export function legalGridActions(state: GridState, side: Side): GridAction[] {
  const all: GridAction[] = [
    ...DIRS.map(dir => ({ type: 'MOVE' as const, dir })),
    ...DIRS.map(dir => ({ type: 'BOOST' as const, dir })),
    ...DIRS.map(dir => ({ type: 'STRIKE' as const, dir })),
    { type: 'SHIELD' }, { type: 'WAIT' },
  ];
  return all.filter(a => legalReason(state, side, a) === null);
}

const scoreOf = (s: GridState, side: Side): number =>
  countOwned(s.owner, side) * 10 + Math.max(0, s.units[side].hp) * 3;

export const gridEngine: GameEngine<GridState, GridAction, GridConfig> = {
  mode: 'grid_duel',
  version: 'grid-1.0',
  defaults: GRID_DEFAULTS,

  init(seed, config) {
    const rng = new Rng(`grid:${seed}`);
    const n = config.size;
    const map = buildMap(rng, n);
    const owner = Array.from({ length: n }, () => '.'.repeat(n));
    const a: Pos = [1, n - 2], b: Pos = [n - 2, 1];
    setCell(owner, a, 'a'); setCell(owner, b, 'b');
    const unit = (pos: Pos): GridUnit => ({ pos, hp: config.hp, energy: config.start_energy, shielded: false });
    return { turn: 1, config, map, owner, units: { a: unit(a), b: unit(b) }, pickups: [], next_pickup_id: 1, rng: rng.state };
  },

  pending: () => ['a', 'b'],

  observe(s, side): GridObservation {
    const me = s.units[side], foe = s.units[other(side)];
    return clone({
      turn: s.turn, max_turns: s.config.max_turns, you: side,
      self: { pos: me.pos, hp: me.hp, energy: me.energy, territory: countOwned(s.owner, side) },
      opponent: { pos: foe.pos, hp: foe.hp, shielded: foe.shielded, territory: countOwned(s.owner, other(side)) },
      map: s.map, owner: s.owner, pickups: s.pickups, legal_actions: legalGridActions(s, side),
    });
  },

  spectate(s) {
    // Spectators see both energies; RNG state would reveal future pickups.
    const { rng: _rng, config: _config, ...rest } = s;
    return clone(rest);
  },

  validate(s, side, raw): Validation<GridAction> {
    if (!isObject(raw) || typeof raw.type !== 'string') return { ok: false, reason: 'action must be an object with a string "type"' };
    const type = raw.type;
    let action: GridAction;
    if (type === 'WAIT' || type === 'SHIELD') action = { type };
    else if (type === 'MOVE' || type === 'BOOST' || type === 'STRIKE') {
      if (!DIRS.includes(raw.dir as Dir)) return { ok: false, reason: `${type} needs "dir" to be one of N, E, S, W` };
      action = { type, dir: raw.dir as Dir };
    } else return { ok: false, reason: `unknown action type ${JSON.stringify(type.slice(0, 40))}` };
    const reason = legalReason(s, side, action);
    return reason ? { ok: false, reason } : { ok: true, action };
  },

  fallback: () => ({ type: 'WAIT' }),

  step(prev, actions) {
    const s = clone(prev);
    const c = s.config;
    const events: GameEvent[] = [];
    const act: Record<Side, GridAction> = { a: actions.a ?? { type: 'WAIT' }, b: actions.b ?? { type: 'WAIT' } };
    const from: Record<Side, Pos> = { a: prev.units.a.pos, b: prev.units.b.pos };

    // 1. Costs and shields.
    for (const side of SIDES) {
      const u = s.units[side], t = act[side].type;
      u.shielded = t === 'SHIELD';
      u.energy -= t === 'BOOST' ? c.boost_cost : t === 'STRIKE' ? c.strike_cost : t === 'SHIELD' ? c.shield_cost : 0;
      if (t === 'WAIT') u.energy = Math.min(c.max_energy, u.energy + c.wait_energy);
    }

    // 2. Simultaneous movement. Contesting a cell (or swapping) bounces both.
    const path = (side: Side): Pos[] => {
      const x = act[side];
      return x.type === 'MOVE' ? [stepPos(from[side], x.dir)]
        : x.type === 'BOOST' ? [stepPos(from[side], x.dir), stepPos(from[side], x.dir, 2)] : [];
    };
    const paths = { a: path('a'), b: path('b') };
    const end = (side: Side): Pos => paths[side].at(-1) ?? from[side];
    const crossed = SIDES.every(x => paths[x].some(p => samePos(p, from[other(x)])));
    // Boosting through a rival who stays put is a collision too.
    const rammed = SIDES.some(x => !paths[other(x)].length && paths[x].some(p => samePos(p, from[other(x)])));
    if (samePos(end('a'), end('b')) || crossed || rammed) {
      paths.a = []; paths.b = [];
      for (const side of SIDES) s.units[side].hp -= c.collision_damage;
      events.push({ type: 'COLLISION', damage: c.collision_damage });
    }
    for (const side of SIDES) s.units[side].pos = end(side);

    // 3. Paint. A cell crossed by both in the same turn keeps its owner.
    const painted = { a: [...paths.a, s.units.a.pos], b: [...paths.b, s.units.b.pos] };
    for (const side of SIDES) for (const p of painted[side])
      if (!painted[other(side)].some(q => samePos(p, q))) setCell(s.owner, p, side);

    // 4. Strikes resolve after movement, so a unit can dodge.
    const damage = { a: 0, b: 0 };
    for (const side of SIDES) {
      const x = act[side];
      if (x.type !== 'STRIKE') continue;
      const foe = s.units[other(side)];
      const hit = beam(s.map, s.units[side].pos, x.dir, c.strike_range).some(p => samePos(p, foe.pos));
      const dmg = hit ? Math.round(c.strike_damage * (foe.shielded ? c.shield_factor : 1)) : 0;
      damage[other(side)] += dmg;
      events.push(hit
        ? { type: 'STRIKE_HIT', side, dir: x.dir, target: other(side), damage: dmg, shielded: foe.shielded }
        : { type: 'STRIKE_MISS', side, dir: x.dir });
    }
    for (const side of SIDES) s.units[side].hp -= damage[side];

    // 5. Sealed pockets, both sides measured on the same board.
    const sealed = {
      a: sealedCells(s.map, s.owner, 'a', s.units.b.pos, c.capture_max),
      b: sealedCells(s.map, s.owner, 'b', s.units.a.pos, c.capture_max),
    };
    for (const side of SIDES) {
      const cells = sealed[side].filter(p => !sealed[other(side)].some(q => samePos(p, q)));
      for (const p of cells) setCell(s.owner, p, side);
      if (cells.length) events.push({ type: 'ENCLOSURE', side, cells: cells.length });
    }

    // 6. Hazards and pickups.
    for (const side of SIDES) {
      const u = s.units[side];
      if (cellAt(s.map, u.pos) === '^') { u.hp -= c.hazard_damage; events.push({ type: 'HAZARD', side, damage: c.hazard_damage }); }
      const got = s.pickups.find(p => samePos(p.pos, u.pos));
      if (got) {
        s.pickups = s.pickups.filter(p => p !== got);
        if (got.kind === 'energy') u.energy = Math.min(c.max_energy, u.energy + c.pickup_energy);
        else u.hp = Math.min(c.hp, u.hp + c.pickup_repair);
        events.push({ type: 'PICKUP', side, kind: got.kind });
      }
      u.energy = Math.min(c.max_energy, u.energy + c.energy_regen);
    }

    // 7. Mirrored pickup spawns.
    if (s.turn % c.pickup_every === 0 && s.pickups.length < 6) {
      const n = c.size;
      for (let tries = 0; tries < 30; tries++) {
        const r1 = nextRandom(s.rng), r2 = nextRandom(r1.state), r3 = nextRandom(r2.state);
        s.rng = r3.state;
        const p: Pos = [Math.floor(r1.value * n), Math.floor(r2.value * n)];
        const q: Pos = [n - 1 - p[0], n - 1 - p[1]];
        const free = (x: Pos) => cellAt(s.map, x) === '.' && SIDES.every(k => !samePos(s.units[k].pos, x)) && !s.pickups.some(k => samePos(k.pos, x));
        if (samePos(p, q) || !free(p) || !free(q)) continue;
        const kind = r3.value < 0.6 ? 'energy' as const : 'repair' as const;
        for (const pos of [p, q]) s.pickups.push({ id: s.next_pickup_id++, kind, pos });
        events.push({ type: 'SPAWN', kind });
        break;
      }
    }
    for (const side of SIDES) s.units[side].hp = Math.max(0, s.units[side].hp);
    s.turn++;
    return { state: s, events };
  },

  score: s => ({ a: scoreOf(s, 'a'), b: scoreOf(s, 'b') }),

  result(s): MatchResult | null {
    const dead = SIDES.filter(x => s.units[x].hp <= 0);
    const score = { a: scoreOf(s, 'a'), b: scoreOf(s, 'b') };
    if (dead.length === 1) return { winner: other(dead[0]!), reason: 'ELIMINATION', score };
    if (dead.length === 2 || s.turn > s.config.max_turns) {
      if (score.a === score.b) return { winner: null, reason: 'DRAW', score };
      return { winner: score.a > score.b ? 'a' : 'b', reason: 'SCORE', score };
    }
    return null;
  },
};
