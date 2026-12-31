import { useStore, type Session } from '../store';
import { BluffStage } from './BluffStage';
import { GridStage } from './GridStage';
import { Playback, ReplayTools } from './Playback';
import { fmt, Icon, MODE_NAME } from './ui';

export function MatchHeader({ session, className = '' }: { session: Session; className?: string }) {
  const { players, replay, mode, seed } = session;
  return <div className={`flex min-w-0 items-center gap-2 border-b border-line px-3 py-2.5 ${className}`}>
    <span className="size-2.5 shrink-0 rounded-full" style={{ background: replay ? '#8093aa' : '#ff6b81', boxShadow: replay ? 'none' : '0 0 10px #ff6b81' }} />
    <h2 className="min-w-0 flex-1 truncate text-base">{replay ? 'Replay' : 'Live'}: {players.a.name} vs {players.b.name}</h2>
    <span className="chip">{MODE_NAME[mode]}</span><span className="chip hidden font-mono sm:inline-flex" title="Seed">{seed}</span></div>;
}

export function MatchView({ session, cursor }: { session: Session; cursor: number }) {
  const { set, go, view } = useStore();
  const { replay: r, players } = session;
  const over = r && cursor >= session.frames.length - 1;
  if (!session.frames.length) return <div className="grid min-h-72 flex-1 place-items-center p-6 text-center text-dim">Sending match_init to both sides</div>;
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {session.mode === 'grid_duel' ? <GridStage session={session} cursor={cursor} /> : <BluffStage session={session} cursor={cursor} />}
      {over && <div className="pop flex flex-wrap items-center justify-between gap-3 border-t border-line bg-[#0a111b] px-3 py-2.5" role="status">
        <div><div className="font-display text-lg font-semibold" style={{ color: r.result.winner ? `var(--${r.result.winner})` : undefined }}>{r.result.winner ? `${players[r.result.winner].name} ${players[r.result.winner].lang === 'human' ? 'win' : 'wins'}` : 'Draw'}</div>
          <div className="num text-sm text-dim">{fmt(r.result.score.a)} : {fmt(r.result.score.b)}, decided by {r.result.reason.toLowerCase()}</div></div>
        <div className="flex flex-wrap gap-2"><button className="btn btn-sm" onClick={() => set({ launchOpen: { mode: session.mode, a: players.a.id, b: players.b.id } })}><Icon name="target" size={16} />Rematch</button>
          {view === 'arena' ? <ReplayTools session={session} /> : <button className="btn btn-sm" onClick={() => go('arena')}>Open in arena</button>}</div></div>}
      <Playback session={session} cursor={cursor} keys />
    </div>
  );
}
