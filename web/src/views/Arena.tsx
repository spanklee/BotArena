import { useState } from 'react';
import { Inspector } from '../components/Inspector';
import { MatchHeader, MatchView } from '../components/MatchView';
import { Icon } from '../components/ui';
import { pretty } from '../components/Json';
import { useStore } from '../store';

export function Arena({ desktop }: { desktop: boolean }) {
  const { session, cursor, set, leave } = useStore();
  const [open, setOpen] = useState(false);
  if (!session) return (
    <div className="mx-auto grid max-w-3xl gap-4 py-4">
      <div><h1 className="text-2xl">Arena</h1><p className="text-dim">Pick a game, then two bots, or take a side yourself.</p></div>
      <div className="grid gap-4 sm:grid-cols-2">{([['grid_duel', 'Grid Duel', 'Paint ground, seal pockets, strike in straight lines. 60 simultaneous turns.', '#2fd6ee', '#b678ff'], ['bluff_duel', 'Bluff Duel', 'Hidden reserves, public claims. Offer, counter, accept or call the bluff. 7 rounds.', '#34d995', '#ffb02e']] as const).map(([m, title, text, a, b]) =>
        <section key={m} className="panel overflow-hidden">
          <svg viewBox="0 0 320 130" className="block w-full" aria-hidden="true">{m === 'grid_duel'
            ? <g>{Array.from({ length: 5 }, (_, y) => Array.from({ length: 10 }, (_, x) => <rect key={`${x}-${y}`} x={x * 32 + 1.5} y={y * 26 + 1.5} width="29" height="23" rx="3" fill={(x < 4 && y > 1) || (x < 2) ? a : (x > 6 && y < 3) || x > 8 ? b : '#8093aa'} opacity={(x < 4 && y > 1) || x < 2 || (x > 6 && y < 3) || x > 8 ? 0.28 : 0.08} />))}<path d="M112 90H240" stroke={a} strokeWidth="4" strokeLinecap="round" /><circle cx="112" cy="90" r="11" fill={a} /><circle cx="250" cy="90" r="11" fill={b} /></g>
            : <g fill="none" strokeWidth="2"><rect x="24" y="16" width="150" height="38" rx="10" stroke={a} fill={`${a}1a`} /><path d="M40 30h90M40 41h60" stroke={a} opacity=".6" /><rect x="146" y="72" width="150" height="38" rx="10" stroke={b} fill={`${b}1a`} /><path d="M162 86h110M162 97h50" stroke={b} opacity=".6" /><circle cx="236" cy="36" r="18" stroke="#223044" strokeWidth="5" /><path d="M236 18a18 18 0 0 1 12 31" stroke={b} strokeWidth="5" /><circle cx="84" cy="92" r="18" stroke="#223044" strokeWidth="5" /><path d="M84 74a18 18 0 0 1 17 12" stroke={a} strokeWidth="5" /></g>}</svg>
          <div className="grid gap-3 p-4"><h2 className="text-lg">{title}</h2><p className="text-dim">{text}</p><div className="grid grid-cols-2 gap-2"><button className="btn btn-primary px-2" onClick={() => set({ launchOpen: { mode: m, a: 'human' } })}>Play it</button><button className="btn px-2" onClick={() => set({ launchOpen: { mode: m } })}>Bot vs bot</button></div></div></section>)}</div>
    </div>
  );
  const ready = session.frames.length > 0;
  const last = session.frames[cursor]?.record;
  return (
    <div data-mode={session.mode} className="grid gap-3 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] lg:gap-4">
      <div className="flex items-center justify-between gap-2 lg:col-span-2"><button className="btn btn-sm" onClick={leave}><Icon name="left" size={16} />{session.replay ? 'Close' : 'Leave'}</button><span className="flex min-w-0 items-center gap-2 lg:hidden"><i className={`size-2 shrink-0 rounded-full ${session.replay ? 'bg-faint' : 'bg-rose'}`} /><b className="truncate font-display text-[15px] font-semibold">{session.players.a.name} vs {session.players.b.name}</b></span><button className="btn btn-sm max-lg:hidden" onClick={() => set({ launchOpen: { mode: session.mode } })}><Icon name="target" size={16} />New duel</button></div>
      <section className="panel flex min-w-0 flex-col overflow-hidden lg:min-h-[max(740px,calc(100dvh-10rem))]" aria-label="Match"><MatchHeader session={session} className="max-lg:hidden" /><MatchView session={session} cursor={cursor} /></section>
      {desktop ? <section className="panel relative min-h-[600px] min-w-0 overflow-hidden" aria-label="State inspector"><div className="absolute inset-0">{ready && <Inspector session={session} cursor={cursor} strip />}</div></section>
        : <section className="panel min-w-0 overflow-hidden" aria-label="JSON drawer">
          <button className="flex min-h-12 w-full items-center gap-2 px-3 text-left" aria-expanded={open} onClick={() => setOpen(!open)}><span className="shrink-0 font-display font-semibold">JSON feed</span>
            <code className="min-w-0 flex-1 truncate font-mono text-xs text-dim">{last ? pretty({ turn: last.turn, ...Object.fromEntries(Object.entries(last.moves).map(([s, m]) => [s, m!.action])) }, Infinity) : ''}</code><Icon name={open ? 'down' : 'up'} size={18} className="text-dim" /></button>
          {open && ready && <div className="h-[60dvh] border-t border-line"><Inspector session={session} cursor={cursor} /></div>}</section>}
    </div>
  );
}
