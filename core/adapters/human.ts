import type { BotReply, PlayerInfo, StateMessage } from '../protocol';
import type { ActResult, BotAdapter } from './types';

/** Bridges UI input to the referee. The UI calls `submit` when a move is chosen. */
export class HumanAdapter implements BotAdapter {
  readonly info: PlayerInfo = { id: 'human', name: 'YOU', lang: 'human', engine: 'Human-in-the-loop' };
  private resolve: ((r: ActResult) => void) | null = null;
  constructor(readonly timeout_ms: number, private onTurn: (msg: StateMessage | null, deadline: number) => void) {}
  act(msg: StateMessage, signal: AbortSignal): Promise<ActResult> {
    return new Promise((resolve, reject) => {
      const done = () => { this.resolve = null; this.onTurn(null, 0); };
      this.resolve = r => { done(); resolve(r); };
      signal.addEventListener('abort', () => { done(); reject(new Error('aborted')); }, { once: true });
      this.onTurn(msg, Date.now() + this.timeout_ms);
    });
  }
  submit(reply: BotReply): void { this.resolve?.({ reply }); }
}
