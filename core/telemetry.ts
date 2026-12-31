/**
 * Read-only analytics for the UI. Nothing in this file is imported by the
 * referee or an engine, so an estimate can never influence a result.
 */
import type { BluffConfig, PublicOffer, RoundRecord, Side } from './protocol';
import type { BluffState } from './engines/bluff';
import { clamp } from './util';

type Belief = Pick<BluffConfig, 'reserve_min' | 'reserve_max' | 'reserve_step' | 'bluff_tolerance'>;

/** Share of offers in finished rounds where `side` claimed more than it held. */
export function shownBluffRate(history: readonly RoundRecord[], side: Side, tolerance: number): { bluffs: number; offers: number } {
  const xs = history.flatMap(r => r.offers.filter(o => o.by === side).map(o => o.claim > r.reserves[side] + tolerance));
  return { bluffs: xs.filter(Boolean).length, offers: xs.length };
}

/**
 * Estimated chance that a claim is a bluff, from public information only:
 * how rare such a reserve is, shifted by how often this side has been caught.
 */
export function bluffProbability(claim: number, by: Side, history: readonly RoundRecord[], c: Belief): number {
  let below = 0, total = 0;
  for (let r = c.reserve_min; r <= c.reserve_max; r += c.reserve_step) { total++; if (claim > r + c.bluff_tolerance) below++; }
  const prior = clamp(below / total, 0.02, 0.98);
  const { bluffs, offers } = shownBluffRate(history, by, c.bluff_tolerance);
  const rate = (bluffs + 0.75) / (offers + 2.5);
  // A big claim is rarer, but an honest player really does hold it: damp the prior.
  const odds = Math.sqrt(prior / (1 - prior)) * (rate / (1 - rate));
  return odds / (1 + odds);
}

export function liveBluffProbability(s: Pick<BluffState, 'offers' | 'history'>, c: Belief, side: Side): number | null {
  const last = [...s.offers].reverse().find((o: PublicOffer) => o.by === side);
  return last ? bluffProbability(last.claim, side, s.history, c) : null;
}

export function styleTag(s: Pick<BluffState, 'history'>, c: Belief, side: Side): string {
  const mine = s.history.flatMap(r => r.offers.filter(o => o.by === side));
  if (mine.length < 2) return 'UNREAD';
  const { bluffs, offers } = shownBluffRate(s.history, side, c.bluff_tolerance);
  const rate = bluffs / offers;
  const give = mine.reduce((n, o) => n + o.give, 0) / mine.length;
  return `${give < 38 ? 'AGGRESSIVE' : give > 48 ? 'GENEROUS' : 'MEASURED'} / ${rate > 0.5 ? 'DECEPTIVE' : rate > 0.2 ? 'SHIFTY' : 'STRAIGHT'}`;
}

/** Logistic read of the score gap, sharper as the match runs out. */
export function leadEstimate(scoreA: number, scoreB: number, progress: number, scale: number): number {
  return 1 / (1 + Math.exp((-(scoreA - scoreB) / scale) * (0.6 + 2.4 * clamp(progress, 0, 1))));
}
