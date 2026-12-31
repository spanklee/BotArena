import type { FaultCode, MatchEndMessage, MatchInitMessage, PlayerInfo, StateMessage } from '../protocol';

export interface ActResult {
  /** Untrusted reply. The referee validates it. */
  reply: unknown;
  /** Set when the transport can time the bot better than the referee can. */
  latency_ms?: number;
  attempts?: number;
}

/** How the referee talks to a player, whatever that player is. */
export interface BotAdapter {
  info: PlayerInfo;
  timeout_ms: number;
  /** Extra wall time for transport overhead that is not the bot's fault. */
  grace_ms?: number;
  start?(msg: MatchInitMessage, signal: AbortSignal): Promise<void>;
  act(msg: StateMessage, signal: AbortSignal): Promise<ActResult>;
  end?(msg: MatchEndMessage): Promise<void>;
}

export class BotError extends Error {
  constructor(readonly code: FaultCode, message: string, readonly latency_ms?: number, readonly attempts?: number) {
    super(message);
  }
}
