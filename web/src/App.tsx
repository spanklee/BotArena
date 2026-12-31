import { useEffect } from 'react';
import { LaunchModal } from './components/LaunchModal';
import { Icon, useMedia, type IconName } from './components/ui';
import { usePlayback } from './hooks';
import { useStore, type ViewName } from './store';
import { Arena } from './views/Arena';
import { Dashboard } from './views/Dashboard';
import { MyBots } from './views/MyBots';
import { Replays } from './views/Replays';
import { Tournaments } from './views/Tournaments';

const NAV: [ViewName, string, IconName][] = [['dashboard', 'Dashboard', 'home'], ['tournaments', 'Tournaments', 'trophy'], ['arena', 'VS Arena', 'versus'], ['bots', 'My Bots', 'bot'], ['replays', 'Replays', 'history']];

function Logo() {
  return <a href="#dashboard" className="flex items-center gap-2.5 font-display text-lg font-semibold tracking-wide">
    <svg viewBox="0 0 40 40" width="34" height="34" aria-hidden="true"><defs><linearGradient id="lg" x1="0" x2="1" y1="0" y2="1"><stop stopColor="#2fd6ee" /><stop offset="1" stopColor="#b678ff" /></linearGradient></defs><path d="M9 3h22l6 6v22l-6 6H9l-6-6V9z" fill="#101a27" stroke="url(#lg)" strokeWidth="2" /><path d="M10 16h20l-2 12H12z" fill="none" stroke="url(#lg)" strokeWidth="2.4" strokeLinejoin="round" /><path d="M15 21h3M22 21h3M20 16v-5" stroke="#e8eef6" strokeWidth="2.6" strokeLinecap="round" /></svg>BotArena</a>;
}

export function App() {
  const { view, session, records, busy, proxy, notice, launchOpen, set, go } = useStore();
  const desktop = useMedia('(min-width: 1024px)');
  usePlayback();
  useEffect(() => { document.title = `${NAV.find(n => n[0] === view)![1]} | BotArena`; }, [view]);
  useEffect(() => { if (!notice) return; const t = setTimeout(() => set({ notice: null }), notice.bad ? 9000 : 5000); return () => clearTimeout(t); }, [notice]);
  const live = !!session && !session.replay;
  const inMatch = view === 'arena' && !!session;
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="sticky top-0 z-20 border-b border-line bg-[#0b121cee] pt-[env(safe-area-inset-top)] backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-[1560px] items-center gap-4 px-3 sm:px-5"><Logo />
          <nav aria-label="Main" className="hidden flex-1 self-stretch lg:flex">{NAV.map(([v, t, i]) => <button key={v} onClick={() => go(v)} aria-current={view === v ? 'page' : undefined} className={`flex items-center gap-2 border-b-2 px-4 font-medium ${view === v ? 'border-cyan text-ink' : 'border-transparent text-dim hover:text-ink'}`}><Icon name={i} size={18} />{t}{v === 'arena' && live && <i className="size-2 rounded-full bg-rose" />}</button>)}</nav>
          <div className="ml-auto flex items-center gap-2 text-sm">{busy ? <span className="chip border-amber/50 text-amber" role="status">{busy}</span> : <span className="chip num hidden min-[420px]:inline-flex">{records.length} matches</span>}
            {proxy === 'online' && <span className="chip hidden sm:inline-flex"><i className="size-2 rounded-full bg-mint" />Proxy online</span>}<button className="btn btn-sm btn-primary" onClick={() => set({ launchOpen: {} })}><Icon name="target" size={17} /><span className="hidden sm:inline">Launch duel</span><span className="sm:hidden">Duel</span></button></div></div>
      </header>
      <main className={`mx-auto w-full max-w-[1560px] flex-1 px-3 pt-4 sm:px-5 ${inMatch ? 'max-lg:px-2 max-lg:pt-2' : ''} pb-[calc(6rem+env(safe-area-inset-bottom))] lg:pb-8`}>
        {view === 'dashboard' && <Dashboard desktop={desktop} />}{view === 'tournaments' && <Tournaments />}{view === 'arena' && <Arena desktop={desktop} />}{view === 'bots' && <MyBots />}{view === 'replays' && <Replays />}
      </main>
      <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-[#0e1622f2] pb-[env(safe-area-inset-bottom)] backdrop-blur-md lg:hidden"><div className="mx-auto grid h-16 max-w-lg grid-cols-5">{NAV.map(([v, t, i]) => <button key={v} onClick={() => go(v)} aria-current={view === v ? 'page' : undefined} className={`relative flex flex-col items-center justify-center gap-0.5 text-[13px] ${view === v ? 'bg-cyan/10 text-cyan shadow-[inset_0_2px_0_#2fd6ee]' : 'text-dim'}`}><Icon name={i} size={22} />{t}{v === 'arena' && live && <i className="absolute right-1/4 top-2 size-2 rounded-full bg-rose" />}</button>)}</div></nav>
      {notice && <div role={notice.bad ? 'alert' : 'status'} className={`pop fixed inset-x-3 bottom-20 z-30 mx-auto flex max-w-xl items-start gap-3 rounded-xl border px-4 py-3 shadow-xl lg:bottom-6 ${notice.bad ? 'border-rose/60 bg-[#2a1620]' : 'border-mint/50 bg-[#10261f]'}`}><span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{notice.text}</span><button className="-m-1 p-1 text-dim hover:text-ink" onClick={() => set({ notice: null })} aria-label="Dismiss"><Icon name="close" size={18} /></button></div>}
      {launchOpen && <LaunchModal key={JSON.stringify(launchOpen)} />}
    </div>
  );
}
