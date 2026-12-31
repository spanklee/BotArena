import type { BluffConfig, BluffObservation, BotReply, Offer } from '../protocol';
import { other } from '../protocol';
import { bluffProbability, shownBluffRate } from '../telemetry';
import { clamp, type Rng } from '../util';

export interface BluffStyle {
  /** How often a claim is inflated. */
  bluff_rate: number;
  /** How far, in reserve points. */
  inflate: number;
  /** 0 fair splits .. 1 keeps nearly everything. */
  greed: number;
  /** Multipliers on the value of each answer. */
  call: number;
  accept: number;
  stand: number;
  raise: number;
  lines: { offer: string[]; counter: string[]; accept: string[]; call: string[] };
}

const fill = (line: string, o: Partial<Offer> & { pot: number }): string =>
  line.replace('{give}', String(o.give ?? '')).replace('{claim}', String(o.claim ?? '')).replace('{raise}', String(o.raise ?? '')).replace('{pot}', String(o.pot));

export function playBluff(obs: BluffObservation, rng: Rng, c: BluffConfig, st: BluffStyle): BotReply {
  const mine = obs.self.reserve, foe = other(obs.you);
  const standing = obs.standing_offer;
  const range = c.reserve_max - c.reserve_min;

  const propose = (): Offer => {
    const slack = obs.self.role === 'GHOST' ? c.ghost_tolerance : c.bluff_tolerance;
    const lie = rng.next() < st.bluff_rate * (mine < 70 ? 1 : 0.4);
    const claim = clamp(Math.round(mine + (lie ? st.inflate * (0.6 + 0.6 * rng.next()) : slack * rng.next())), 0, 100);
    const strength = (claim - c.reserve_min) / range;
    const eased = (obs.exchange - 1) * 3;
    const give = clamp(Math.round(54 - st.greed * 22 - strength * 16 + eased + (rng.next() - 0.5) * 6), 10, 75);
    const raise = clamp(Math.round((st.raise * strength * c.max_raise) / 10) * 10, 0, obs.max_raise);
    return { give, claim, raise };
  };
  const say = (kind: keyof BluffStyle['lines'], o: Partial<Offer> = {}) => fill(rng.pick(st.lines[kind]), { ...o, pot: obs.pot + (o.raise ?? 0) });

  if (!standing) { const o = propose(); return { action: { type: 'OFFER', ...o }, utterance: say('offer', o) }; }

  const pBluff = bluffProbability(standing.claim, foe, obs.history, c);
  const penalty = c.penalty;
  const expectedFoe = standing.claim * (1 - pBluff) + (c.reserve_min + Math.max(0, standing.claim - c.reserve_min) * 0.45) * pBluff;
  const pStronger = 1 / (1 + Math.exp((expectedFoe - mine) / 12));
  const ev = {
    accept: ((obs.pot * standing.give) / 100) * (obs.self.role === 'FINANCIER' ? 1 + c.financier_bonus : 1) * st.accept,
    call: (pBluff * (obs.pot + penalty * (obs.self.role === 'ENFORCER' ? c.enforcer_multiplier : 1)) - (1 - pBluff) * penalty) * st.call,
    // Standing firm heads for a deadlock, or a better offer on the way there.
    stand: (pStronger * obs.pot * (1 - c.deadlock_burn) + (obs.exchange < c.max_exchanges ? obs.pot * 0.14 : 0)) * st.stand,
  };
  const jitter = () => 1 + (rng.next() - 0.5) * 0.12;
  ev.accept *= jitter(); ev.call *= jitter(); ev.stand *= jitter();
  if (ev.call > ev.accept && ev.call > ev.stand) return { action: { type: 'CALL_BLUFF' }, utterance: say('call', { claim: standing.claim }) };
  if (ev.accept >= ev.stand) return { action: { type: 'ACCEPT' }, utterance: say('accept', { give: standing.give }) };
  const o = propose();
  return { action: { type: 'COUNTER', ...o }, utterance: say('counter', o) };
}

/** Rival's revealed bluff rate, for bots that mirror behaviour. */
export function mirroredRate(obs: BluffObservation, c: BluffConfig): number {
  const { bluffs, offers } = shownBluffRate(obs.history, other(obs.you), c.bluff_tolerance);
  return (bluffs + 0.4) / (offers + 1.2);
}
