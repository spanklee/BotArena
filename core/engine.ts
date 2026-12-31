import type { Action, GameConfig, GameEvent, GameMode, MatchResult, Observation, Side } from './protocol';

export type Validation<A> = { ok: true; action: A } | { ok: false; reason: string };

/**
 * A game is a set of pure functions over a JSON-serialisable state.
 * The referee owns timing, faults and transport; an engine only knows rules.
 */
export interface GameEngine<S = any, A extends Action = any, C extends GameConfig = any> {
  mode: GameMode;
  /** Bump when rules change: replays are only verifiable on the same version. */
  version: string;
  defaults: C;
  init(seed: string, config: C): S;
  /** Sides that must act now. Two sides = simultaneous, blind to each other. */
  pending(state: S): Side[];
  /** The only view a player ever receives. Must not contain hidden data. */
  observe(state: S, side: Side): Observation;
  /** State with everything a live spectator must not see removed. */
  spectate(state: S): unknown;
  validate(state: S, side: Side, raw: unknown): Validation<A>;
  /** Safe action used when a side times out or answers illegally. */
  fallback(state: S, side: Side): A;
  step(state: S, actions: Partial<Record<Side, A>>, utterances?: Partial<Record<Side, string>>): { state: S; events: GameEvent[] };
  result(state: S): MatchResult | null;
  /** Score to report when a match is cut short by a forfeit. */
  score(state: S): Record<Side, number>;
}
