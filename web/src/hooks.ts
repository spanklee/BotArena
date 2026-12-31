import { useEffect, useMemo } from 'react';
import { bluffEngine, computeLadder, getEngine, gridEngine, type GameMode, type LadderRow, type Side } from '@core';
import { useStore, type Session } from './store';

export function useLadder(mode?: GameMode): LadderRow[] {
  const records = useStore(s => s.records);
  return useMemo(() => computeLadder(records, mode), [records, mode]);
}

/** Moves the cursor along recorded frames; also follows a live match. */
export function usePlayback(): void {
  const { session, cursor, playing, speed, set } = useStore();
  const n = session?.frames.length ?? 0;
  const human = !!session?.human && !session.replay;
  const finished = !!session?.replay;
  useEffect(() => {
    if (!playing || !session || human) return;
    if (cursor >= n - 1) { if (finished) set({ playing: false }); return; }
    const t = setTimeout(() => set({ cursor: cursor + 1 }), (session.mode === 'grid_duel' ? 520 : 1700) / speed);
    return () => clearTimeout(t);
  }, [playing, cursor, n, speed, human, finished, session?.key, session?.mode, set]);
}

/**
 * The state the viewer may show. While a person is playing it is exactly what
 * their side is sent, otherwise hidden values need the Reveal switch.
 */
export function visibleState(session: Session, index: number, reveal: boolean): unknown {
  const state = session.frames[index]?.state;
  if (!state) return null;
  const engine = getEngine(session.mode);
  if (session.human && !session.replay) return engine.observe(state, session.human);
  if (!reveal) return engine.spectate(state);
  const { config: _config, rng: _rng, ...rest } = state;
  return rest;
}

export const canSee = (session: Session, side: Side, reveal: boolean): boolean =>
  session.human && !session.replay ? session.human === side : reveal;

export function scoresAt(session: Session, index: number): Record<Side, number> {
  const state = session.frames[index]?.state;
  return !state ? { a: 0, b: 0 } : session.mode === 'grid_duel' ? gridEngine.score(state) : bluffEngine.score(state);
}
