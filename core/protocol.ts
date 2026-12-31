/**
 * BotArena wire protocol, version `botarena/1`.
 *
 * Everything a bot sends or receives is described here. The protocol is plain
 * JSON, so a bot can be written in any language that can answer an HTTP POST.
 *
 *   referee -> bot   match_init   once, before turn 1   (any 2xx body is fine)
 *   referee -> bot   state        when it is your move  -> reply with BotReply
 *   referee -> bot   match_end    once, best effort     (reply ignored)
 */
export const PROTOCOL = 'botarena/1' as const;

export type Side = 'a' | 'b';
export const SIDES: readonly Side[] = ['a', 'b'];
export const other = (s: Side): Side => (s === 'a' ? 'b' : 'a');

export type GameMode = 'grid_duel' | 'bluff_duel';
export const MODES: readonly GameMode[] = ['grid_duel', 'bluff_duel'];

/** Any JSON value. Bot output is `Json` until the referee has validated it. */
export type Json = null | boolean | number | string | Json[] | { [k: string]: Json };

/* ------------------------------------------------------------------ Grid */

export type Dir = 'N' | 'E' | 'S' | 'W';
/** [column, row], zero based, origin top-left. */
export type Pos = [number, number];

export type GridAction =
  | { type: 'MOVE'; dir: Dir }
  | { type: 'BOOST'; dir: Dir }
  | { type: 'STRIKE'; dir: Dir }
  | { type: 'SHIELD' }
  | { type: 'WAIT' };

export interface GridConfig {
  size: number;
  max_turns: number;
  hp: number;
  start_energy: number;
  max_energy: number;
  energy_regen: number;
  wait_energy: number;
  boost_cost: number;
  strike_cost: number;
  strike_damage: number;
  strike_range: number;
  shield_cost: number;
  /** Fraction of strike damage that still lands on a shielded unit. */
  shield_factor: number;
  hazard_damage: number;
  collision_damage: number;
  pickup_every: number;
  pickup_energy: number;
  pickup_repair: number;
  /** Largest pocket (in cells) that is captured when you seal it off. */
  capture_max: number;
}

export interface Pickup { id: number; kind: 'energy' | 'repair'; pos: Pos }

/** What one side is told. The rival's energy is hidden. */
export interface GridObservation {
  turn: number;
  max_turns: number;
  you: Side;
  self: { pos: Pos; hp: number; energy: number; territory: number };
  opponent: { pos: Pos; hp: number; shielded: boolean; territory: number };
  /** Rows of `.` floor, `#` wall, `^` hazard. */
  map: string[];
  /** Rows of `.` neutral, `a`, `b`. */
  owner: string[];
  pickups: Pickup[];
  legal_actions: GridAction[];
}

/* ----------------------------------------------------------------- Bluff */

export type BluffRole = 'FINANCIER' | 'ENFORCER' | 'GHOST';

export interface Offer {
  /** Percent of the pot you give the opponent if they accept, 0..100. */
  give: number;
  /** The reserve you claim to hold, 0..100. May be a lie. */
  claim: number;
  /** Credits you add to the pot now. */
  raise: number;
}

export type BluffAction =
  | ({ type: 'OFFER' } & Offer)
  | ({ type: 'COUNTER' } & Offer)
  | { type: 'ACCEPT' }
  | { type: 'CALL_BLUFF' };

export interface BluffConfig {
  rounds: number;
  start_capital: number;
  ante: number;
  bank_seed: number;
  max_raise: number;
  max_exchanges: number;
  reserve_min: number;
  reserve_max: number;
  reserve_step: number;
  /** A claim is a bluff when claim > reserve + tolerance. */
  bluff_tolerance: number;
  ghost_tolerance: number;
  penalty: number;
  enforcer_multiplier: number;
  financier_bonus: number;
  /** Fraction of the pot burned when nobody agrees. */
  deadlock_burn: number;
}

export type RoundOutcome = 'DEAL' | 'BLUFF_CAUGHT' | 'FALSE_CALL' | 'DEADLOCK';

export interface PublicOffer extends Offer { by: Side; utterance?: string }

/** Fully public once a round is over: both reserves are revealed. */
export interface RoundRecord {
  round: number;
  opener: Side;
  outcome: RoundOutcome;
  winner: Side | null;
  pot: number;
  reserves: Record<Side, number>;
  offers: PublicOffer[];
  delta: Record<Side, number>;
}

export interface BluffObservation {
  turn: number;
  round: number;
  rounds: number;
  exchange: number;
  max_exchanges: number;
  you: Side;
  self: { capital: number; reserve: number; role: BluffRole };
  opponent: { capital: number };
  pot: number;
  /** Offer waiting for your answer, or null when you open the round. */
  standing_offer: PublicOffer | null;
  offers: PublicOffer[];
  history: RoundRecord[];
  legal_types: BluffAction['type'][];
  max_raise: number;
}

/* -------------------------------------------------------------- Messages */

export type Action = GridAction | BluffAction;
export type Observation = GridObservation | BluffObservation;
export type GameConfig = GridConfig | BluffConfig;

export type BotLang = 'python' | 'rust' | 'go' | 'js' | 'ts' | 'llm' | 'other' | 'human';

export interface PlayerInfo { id: string; name: string; lang: BotLang; engine: string }

interface Envelope { protocol: typeof PROTOCOL; match_id: string; mode: GameMode }

export interface MatchInitMessage extends Envelope {
  type: 'match_init';
  you: Side;
  opponent: { name: string };
  timeout_ms: number;
  config: GameConfig;
}
export interface StateMessage extends Envelope {
  type: 'state';
  turn: number;
  you: Side;
  timeout_ms: number;
  state: Observation;
}
export interface MatchEndMessage extends Envelope {
  type: 'match_end';
  you: Side;
  result: MatchResult;
}
export type RefereeMessage = MatchInitMessage | StateMessage | MatchEndMessage;

/** What a bot returns for a `state` message. */
export interface BotReply { action: Action; utterance?: string }

/* --------------------------------------------------------------- Results */

export type ResultReason =
  | 'ELIMINATION' | 'SCORE' | 'BANKRUPTCY' | 'CAPITAL' | 'FORFEIT' | 'DRAW';

export interface MatchResult {
  winner: Side | null;
  reason: ResultReason;
  score: Record<Side, number>;
  detail?: string;
}

export type FaultCode = 'TIMEOUT' | 'TRANSPORT_ERROR' | 'MALFORMED_REPLY' | 'ILLEGAL_ACTION';

export interface GameEvent {
  type: string;
  side?: Side;
  [k: string]: Json | undefined;
}
