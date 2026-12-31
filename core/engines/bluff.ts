import type { BluffAction, BluffConfig, BluffObservation, BluffRole, GameEvent, MatchResult, Offer, PublicOffer, RoundOutcome, RoundRecord, Side } from '../protocol';
import { SIDES, other } from '../protocol';
import type { GameEngine, Validation } from '../engine';
import { clone, isObject, nextRandom, Rng } from '../util';

export const BLUFF_DEFAULTS: BluffConfig = {
  rounds: 7, start_capital: 1000, ante: 50, bank_seed: 200, max_raise: 150, max_exchanges: 4,
  reserve_min: 10, reserve_max: 100, reserve_step: 5, bluff_tolerance: 5, ghost_tolerance: 15,
  penalty: 100, enforcer_multiplier: 1.5, financier_bonus: 0.15, deadlock_burn: 0.3,
};

export const ROLES: readonly BluffRole[] = ['FINANCIER', 'ENFORCER', 'GHOST'];
export const ROLE_TEXT: Record<BluffRole, string> = {
  FINANCIER: 'Deals pay you a 15% bank bonus.',
  ENFORCER: 'Penalties you collect are 1.5x.',
  GHOST: 'You may overclaim by 15 before it counts as a bluff.',
};

export interface BluffState {
  turn: number;
  config: BluffConfig;
  round: number;
  opener: Side;
  active: Side;
  exchange: number;
  pot: number;
  capital: Record<Side, number>;
  capital_at_round_start: Record<Side, number>;
  /** Hidden from the rival until the round is over. */
  reserves: Record<Side, number>;
  /** Hidden from the rival for the whole match. */
  roles: Record<Side, BluffRole>;
  offers: PublicOffer[];
  history: RoundRecord[];
  over: boolean;
  rng: number;
}

function drawReserves(rng: number, c: BluffConfig): { reserves: Record<Side, number>; rng: number } {
  const steps = Math.floor((c.reserve_max - c.reserve_min) / c.reserve_step) + 1;
  const r1 = nextRandom(rng), r2 = nextRandom(r1.state);
  const v = (r: number) => c.reserve_min + Math.floor(r * steps) * c.reserve_step;
  return { reserves: { a: v(r1.value), b: v(r2.value) }, rng: r2.state };
}

const toleranceOf = (s: BluffState, side: Side): number =>
  s.roles[side] === 'GHOST' ? s.config.ghost_tolerance : s.config.bluff_tolerance;

const standing = (s: BluffState): PublicOffer | null => s.offers.at(-1) ?? null;
const maxRaise = (s: BluffState, side: Side): number => Math.min(s.config.max_raise, Math.max(0, Math.floor(s.capital[side])));

function legalTypes(s: BluffState): BluffAction['type'][] {
  if (!standing(s)) return ['OFFER'];
  return ['ACCEPT', 'COUNTER', 'CALL_BLUFF'];
}

/** Take antes and the bank seed, then deal hidden reserves. */
function openRound(s: BluffState): void {
  const c = s.config;
  s.capital_at_round_start = { ...s.capital };
  s.pot = c.bank_seed;
  for (const x of SIDES) { const ante = Math.min(c.ante, s.capital[x]); s.capital[x] -= ante; s.pot += ante; }
  const d = drawReserves(s.rng, c);
  s.reserves = d.reserves; s.rng = d.rng;
  s.offers = []; s.exchange = 1; s.active = s.opener;
}

function pay(s: BluffState, from: Side, to: Side, amount: number): number {
  const paid = Math.min(amount, s.capital[from]);
  s.capital[from] -= paid; s.capital[to] += paid;
  return paid;
}

function closeRound(s: BluffState, outcome: RoundOutcome, winner: Side | null, events: GameEvent[]): void {
  const rec: RoundRecord = {
    round: s.round, opener: s.opener, outcome, winner, pot: s.pot, reserves: { ...s.reserves }, offers: s.offers,
    delta: { a: s.capital.a - s.capital_at_round_start.a, b: s.capital.b - s.capital_at_round_start.b },
  };
  s.history.push(rec);
  events.push({ type: `ROUND_${outcome}`, round: s.round, winner, pot: s.pot, delta_a: rec.delta.a, delta_b: rec.delta.b });
  s.pot = 0;
  if (s.round >= s.config.rounds || s.capital.a <= 0 || s.capital.b <= 0) { s.over = true; s.offers = []; return; }
  s.round++;
  s.opener = other(s.opener);
  openRound(s);
}

const intIn = (v: unknown, lo: number, hi: number): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi;

export const bluffEngine: GameEngine<BluffState, BluffAction, BluffConfig> = {
  mode: 'bluff_duel',
  version: 'bluff-1.0',
  defaults: BLUFF_DEFAULTS,

  init(seed, config) {
    const rng = new Rng(`bluff:${seed}`);
    const roles = { a: rng.pick(ROLES), b: rng.pick(ROLES) };
    const opener: Side = rng.next() < 0.5 ? 'a' : 'b';
    const s: BluffState = {
      turn: 1, config, round: 1, opener, active: opener, exchange: 1, pot: 0,
      capital: { a: config.start_capital, b: config.start_capital },
      capital_at_round_start: { a: config.start_capital, b: config.start_capital },
      reserves: { a: 0, b: 0 }, roles, offers: [], history: [], over: false, rng: rng.state,
    };
    openRound(s);
    return s;
  },

  pending: s => (s.over ? [] : [s.active]),

  observe(s, side): BluffObservation {
    return clone({
      turn: s.turn, round: s.round, rounds: s.config.rounds, exchange: s.exchange, max_exchanges: s.config.max_exchanges,
      you: side,
      self: { capital: s.capital[side], reserve: s.reserves[side], role: s.roles[side] },
      opponent: { capital: s.capital[other(side)] },
      pot: s.pot, standing_offer: standing(s), offers: s.offers, history: s.history,
      legal_types: legalTypes(s), max_raise: maxRaise(s, side),
    });
  },

  spectate(s) {
    const { rng: _rng, reserves: _reserves, roles: _roles, config: _config, ...rest } = s;
    return clone(rest);
  },

  validate(s, side, raw): Validation<BluffAction> {
    if (!isObject(raw) || typeof raw.type !== 'string') return { ok: false, reason: 'action must be an object with a string "type"' };
    const legal = legalTypes(s);
    const type = raw.type as BluffAction['type'];
    if (!legal.includes(type)) return { ok: false, reason: `${JSON.stringify(raw.type.slice(0, 40))} is not allowed now, expected one of ${legal.join(', ')}` };
    if (type === 'ACCEPT' || type === 'CALL_BLUFF') return { ok: true, action: { type } };
    const cap = maxRaise(s, side);
    const raise = raw.raise ?? 0;
    if (!intIn(raw.give, 0, 100)) return { ok: false, reason: '"give" must be an integer 0..100' };
    if (!intIn(raw.claim, 0, 100)) return { ok: false, reason: '"claim" must be an integer 0..100' };
    if (!intIn(raise, 0, cap)) return { ok: false, reason: `"raise" must be an integer 0..${cap}` };
    return { ok: true, action: { type, give: raw.give, claim: raw.claim, raise } };
  },

  /** Silent players never bluff: an honest even split, or accept. */
  fallback(s, side) {
    return standing(s) ? { type: 'ACCEPT' } : { type: 'OFFER', give: 50, claim: s.reserves[side], raise: 0 };
  },

  step(prev, actions, utterances = {}) {
    const s = clone(prev);
    const c = s.config, side = s.active, foe = other(side);
    const events: GameEvent[] = [];
    const action = actions[side] ?? this.fallback(s, side);
    s.turn++;

    if (action.type === 'OFFER' || action.type === 'COUNTER') {
      const o: Offer = { give: action.give, claim: action.claim, raise: action.raise };
      s.capital[side] -= o.raise; s.pot += o.raise;
      const text = utterances[side];
      s.offers.push(text ? { by: side, ...o, utterance: text } : { by: side, ...o });
      events.push({ type: action.type, side, give: o.give, claim: o.claim, raise: o.raise });
      if (s.exchange >= c.max_exchanges) {
        // Nobody agreed: part of the pot burns, the stronger reserve takes the rest.
        const rest = s.pot - Math.round(s.pot * c.deadlock_burn);
        const { a, b } = s.reserves;
        if (a === b) { const half = Math.floor(rest / 2); s.capital.a += half; s.capital.b += half; }
        else s.capital[a > b ? 'a' : 'b'] += rest;
        closeRound(s, 'DEADLOCK', a === b ? null : a > b ? 'a' : 'b', events);
        return { state: s, events };
      }
      s.exchange++;
      s.active = foe;
      return { state: s, events };
    }

    const offer = standing(s)!;
    if (action.type === 'ACCEPT') {
      events.push({ type: 'ACCEPT', side });
      const mine = Math.round((s.pot * offer.give) / 100);
      const share: Record<Side, number> = { a: 0, b: 0 };
      share[side] = mine; share[foe] = s.pot - mine;
      for (const x of SIDES) s.capital[x] += share[x] + (s.roles[x] === 'FINANCIER' ? Math.round(share[x] * c.financier_bonus) : 0);
      closeRound(s, 'DEAL', null, events);
      return { state: s, events };
    }

    const bluffing = offer.claim > s.reserves[foe] + toleranceOf(s, foe);
    const winner = bluffing ? side : foe, loser = other(winner);
    s.capital[winner] += s.pot;
    const paid = pay(s, loser, winner, Math.round(c.penalty * (s.roles[winner] === 'ENFORCER' ? c.enforcer_multiplier : 1)));
    events.push({ type: 'CALL_BLUFF', side, claim: offer.claim, reserve: s.reserves[foe], bluff: bluffing, penalty: paid });
    closeRound(s, bluffing ? 'BLUFF_CAUGHT' : 'FALSE_CALL', winner, events);
    return { state: s, events };
  },

  score: s => ({ a: s.capital.a, b: s.capital.b }),

  result(s): MatchResult | null {
    if (!s.over) return null;
    const score = { a: s.capital.a, b: s.capital.b };
    const broke = SIDES.filter(x => s.capital[x] <= 0);
    if (score.a === score.b) return { winner: null, reason: 'DRAW', score };
    return { winner: score.a > score.b ? 'a' : 'b', reason: broke.length ? 'BANKRUPTCY' : 'CAPITAL', score };
  },
};
