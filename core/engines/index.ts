import type { GameMode } from '../protocol';
import type { GameEngine } from '../engine';
import { gridEngine } from './grid';
import { bluffEngine } from './bluff';

const engines: Record<GameMode, GameEngine> = { grid_duel: gridEngine, bluff_duel: bluffEngine };
/** Add a third game by implementing GameEngine and registering it here. */
export const getEngine = (mode: GameMode): GameEngine => engines[mode];
