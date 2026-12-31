import { useEffect, useMemo } from 'react';
import { verifyReplay } from '@core';
import { useStore, type Session } from '../store';
import { CopyButton, Icon } from './ui';

const NOTABLE = new Set(['STRIKE_HIT', 'ENCLOSURE', 'COLLISION', 'CALL_BLUFF', 'ROUND_DEAL', 'ROUND_DEADLOCK']);

export function Playback({ session, cursor, keys = false }: { session: Session; cursor: number; keys?: boolean }) {
  const { playing, speed, set } = useStore();
  const last = session.frames.length - 1;
  const live = !!session.human && !session.replay;
  const jump = (i: number) => set({ cursor: Math.min(last, Math.max(0, i)), playing: false });
  const toggle = () => (playing ? set({ playing: false }) : set({ playing: true, ...(cursor >= last && session.replay ? { cursor: 0 } : {}) }));
  useEffect(() => {
    if (!keys || live) return;
    const f = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || document.querySelector('dialog[open]') || (e.target as HTMLElement).closest?.('input,select,textarea,button,summary,[role=tab]')) return;
      if (e.key === ' ') toggle(); else if (e.key === 'ArrowRight') jump(cursor + 1); else if (e.key === 'ArrowLeft') jump(cursor - 1); else return;
      e.preventDefault();
    };
    addEventListener('keydown', f); return () => removeEventListener('keydown', f);
  });
  const marks = useMemo(() => session.frames.flatMap(f => {
    const r = f.record; if (!r) return [];
    if (Object.values(r.moves).some(m => m?.fault)) return [{ i: f.index, c: '#ff6b81' }];
    const e = r.events.find(x => NOTABLE.has(x.type)); return e ? [{ i: f.index, c: e.side ? `var(--${e.side})` : '#9fb0c5' }] : [];
  }), [session.frames]);
  if (live) return null;
  return (
    <div className="flex items-center gap-1.5 border-t border-line p-2 sm:gap-2 sm:px-3">
      <button className="btn btn-sm px-2.5" onClick={() => jump(cursor - 1)} disabled={cursor === 0} aria-label="Previous turn"><Icon name="prev" size={18} /></button>
      <button className="btn btn-sm btn-primary px-3" onClick={toggle} aria-label={playing ? 'Pause' : 'Play'}><Icon name={playing ? 'pause' : 'play'} size={18} /></button>
      <button className="btn btn-sm px-2.5" onClick={() => jump(cursor + 1)} disabled={cursor >= last} aria-label="Next turn"><Icon name="next" size={18} /></button>
      <div className="relative min-w-0 flex-1">
        <div className="pointer-events-none absolute inset-x-2 top-0 h-1.5">{marks.map(m => <i key={m.i} className="absolute h-1.5 w-0.5" style={{ left: `${(m.i / Math.max(1, last)) * 100}%`, background: m.c, opacity: 0.8 }} />)}</div>
        <input type="range" className="block w-full pt-1.5" min={0} max={Math.max(0, last)} value={cursor} onChange={e => jump(Number(e.target.value))} aria-label="Turn" />
      </div>
      <span className="num w-14 text-center text-sm text-dim">{cursor}/{Math.max(0, last)}</span>
      <button className="btn btn-sm w-12 px-0" onClick={() => set({ speed: speed >= 4 ? 0.5 : speed * 2 })} aria-label={`Speed ${speed}x, change`}>{speed}x</button>
    </div>
  );
}

export function ReplayTools({ session }: { session: Session }) {
  const set = useStore(s => s.set);
  const r = session.replay;
  if (!r) return null;
  const text = () => JSON.stringify(r, null, 1);
  return <div className="flex flex-wrap gap-2">
    <button className="btn btn-sm" onClick={() => { const v = verifyReplay(r); set({ notice: v.ok ? { text: `Verified: ${v.turns} turns re-simulated from the seed, every state hash matches.` } : { text: `Not verified: ${v.error}`, bad: true } }); }}><Icon name="shield" size={16} />Verify</button>
    {__SINGLE__ ? <CopyButton text={text()} label="Copy replay.json" />
      : <button className="btn btn-sm" onClick={() => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text()], { type: 'application/json' })); a.download = `${r.match_id}.replay.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }}><Icon name="download" size={16} />replay.json</button>}
  </div>;
}
