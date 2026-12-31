import type { Dir, GridAction, GridConfig, GridObservation, Pos } from '../protocol';
import { other } from '../protocol';
import { beam, cellAt, countOwned, DIRS, samePos, sealedCells, stepPos } from '../engines/grid';
import type { Rng } from '../util';

export interface GridStyle {
  /** Value of damage dealt vs. ground taken. */
  aggression: number;
  /** Fear of standing in the rival's line of fire. */
  caution: number;
  /** Pull towards neutral or enemy ground. */
  expand: number;
  /** Pull towards pickups. */
  greed: number;
  /** Moves looked ahead for ground capture, 1 = none. */
  depth: number;
  noise: number;
}

/** BFS distances over floor cells, walls block. */
function distances(map: readonly string[], from: Pos): number[][] {
  const n = map.length;
  const d = Array.from({ length: n }, () => Array<number>(n).fill(Infinity));
  d[from[1]]![from[0]] = 0;
  const q: Pos[] = [from];
  for (let i = 0; i < q.length; i++) {
    const p = q[i]!;
    for (const dir of DIRS) {
      const t = stepPos(p, dir);
      if (cellAt(map, t) === '#' || d[t[1]]![t[0]]! < Infinity) continue;
      d[t[1]]![t[0]] = d[p[1]]![p[0]]! + 1;
      q.push(t);
    }
  }
  return d;
}

const lineOf = (map: readonly string[], from: Pos, to: Pos, range: number): Dir | null =>
  DIRS.find(d => beam(map, from, d, range).some(p => samePos(p, to))) ?? null;

const paint = (owner: readonly string[], p: Pos, side: string): string[] => {
  const o = [...owner];
  o[p[1]] = o[p[1]]!.slice(0, p[0]) + side + o[p[1]]!.slice(p[0] + 1);
  return o;
};

/** Ground gained by the best walk of `depth` more steps, pockets included. */
function bestWalk(obs: GridObservation, owner: string[], pos: Pos, depth: number, max: number): number {
  if (depth === 0) return countOwned(owner, obs.you) + sealedCells(obs.map, owner, obs.you, obs.opponent.pos, max).length;
  let best = 0;
  for (const d of DIRS) {
    const p = stepPos(pos, d);
    const c = cellAt(obs.map, p);
    if (c === '#') continue;
    best = Math.max(best, bestWalk(obs, paint(owner, p, obs.you), p, depth - 1, max) - (c === '^' ? 1.5 : 0));
  }
  return best;
}

export function playGrid(obs: GridObservation, rng: Rng, cfg: GridConfig, st: GridStyle): GridAction {
  const me = obs.self, foe = obs.opponent;
  const owned = countOwned(obs.owner, obs.you);
  const late = obs.turn / obs.max_turns;
  const danger = (p: Pos) => (lineOf(obs.map, p, foe.pos, cfg.strike_range) ? 1 : 0);
  const free = DIRS.filter(d => cellAt(obs.map, stepPos(foe.pos, d)) !== '#').length;
  const value = (a: GridAction): number => {
    let v = rng.next() * st.noise;
    if (a.type === 'STRIKE') {
      if (!beam(obs.map, me.pos, a.dir, cfg.strike_range).some(p => samePos(p, foe.pos))) return v - 50;
      const dodge = free / 7;
      return v + st.aggression * cfg.strike_damage * 0.55 * (1 - dodge) + (foe.hp <= cfg.strike_damage ? 12 : 0);
    }
    if (a.type === 'SHIELD') return v + danger(me.pos) * st.caution * 3 - 2.5 + (me.hp < 35 ? 1.5 * st.caution * danger(me.pos) : 0);
    if (a.type === 'WAIT') return v - 3 + (me.energy < cfg.strike_cost ? st.aggression * 0.8 : 0);

    const mid = stepPos(me.pos, a.dir);
    const end = a.type === 'BOOST' ? stepPos(me.pos, a.dir, 2) : mid;
    let owner = paint(obs.owner, mid, obs.you);
    if (a.type === 'BOOST') owner = paint(owner, end, obs.you);
    const gained = st.depth > 1
      ? (bestWalk(obs, owner, end, st.depth - 1, cfg.capture_max) - owned) / st.depth * 1.6
      : countOwned(owner, obs.you) - owned + sealedCells(obs.map, owner, obs.you, foe.pos, cfg.capture_max).length;
    v += gained * (1.4 + st.expand * 0.6);
    // Overwriting rival ground swings the score twice.
    for (const p of a.type === 'BOOST' ? [mid, end] : [end]) if (cellAt(obs.owner, p) === other(obs.you)) v += 0.8 * st.expand;
    if (a.type === 'BOOST') v -= 1.4 - (me.energy > 80 ? 0.9 : 0);
    if (cellAt(obs.map, end) === '^') v -= 5;
    if (samePos(end, foe.pos) || (a.type === 'BOOST' && samePos(mid, foe.pos))) v -= me.hp > foe.hp ? 1.5 : 4;
    v -= danger(end) * st.caution * (me.hp < 40 ? 2.4 : 1.1);
    if (me.energy >= cfg.strike_cost) v += danger(end) * st.aggression * 1.3;

    const d = distances(obs.map, end);
    const at = (p: Pos) => d[p[1]]![p[0]]!;
    let nearest = 12;
    obs.owner.forEach((row, y) => { for (let x = 0; x < row.length; x++) if (row[x] !== obs.you && obs.map[y]![x] !== '#') nearest = Math.min(nearest, at([x, y])); });
    v -= nearest * 0.5 * st.expand;
    for (const p of obs.pickups) {
      const need = p.kind === 'repair' ? (cfg.hp - me.hp) / 40 : (cfg.max_energy - me.energy) / 60;
      v += (st.greed * need * 3) / (1 + at(p.pos));
    }
    v -= Math.min(12, at(foe.pos)) * 0.16 * st.aggression * (0.6 + late);
    return v;
  };
  let best = obs.legal_actions[0]!, bestV = -Infinity;
  for (const a of obs.legal_actions) { const v = value(a); if (v > bestV) { bestV = v; best = a; } }
  return best;
}
