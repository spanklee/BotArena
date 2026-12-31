import type { BluffConfig, BluffObservation, GridConfig, GridObservation, MatchInitMessage, StateMessage } from '../protocol';
import type { BuiltinBot } from '../bots';
import { Rng, clone } from '../util';
import type { ActResult, BotAdapter } from './types';

/** Runs a sample bot in process. It gets the same JSON a webhook bot gets. */
export class BuiltinAdapter implements BotAdapter {
  readonly info;
  private rng: Rng;
  private config!: GridConfig | BluffConfig;
  constructor(private bot: BuiltinBot, rngSeed: string, readonly timeout_ms = 2000) {
    this.info = bot.info;
    this.rng = new Rng(`${bot.info.id}:${rngSeed}`);
  }
  async start(msg: MatchInitMessage): Promise<void> { this.config = clone(msg.config); }
  async act(msg: StateMessage): Promise<ActResult> {
    const reply = msg.mode === 'grid_duel'
      ? { action: this.bot.grid(msg.state as GridObservation, this.rng, this.config as GridConfig) }
      : this.bot.bluff(msg.state as BluffObservation, this.rng, this.config as BluffConfig);
    return { reply };
  }
}
