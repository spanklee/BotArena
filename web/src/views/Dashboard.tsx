import { useEffect } from 'react';
import { Bracket } from '../components/Bracket';
import { Inspector } from '../components/Inspector';
import { Leaderboard } from '../components/Leaderboard';
import { MatchHeader, MatchView } from '../components/MatchView';
import { Icon } from '../components/ui';
import { useStore } from '../store';

function LaunchCard() {
  const set = useStore(s => s.set);
  return <section className="neon p-4">
    <h2 className="mb-3 text-lg">Challenge a bot, head to head</h2>
    <button className="btn btn-primary min-h-13 w-full text-lg" onClick={() => set({ launchOpen: {} })}><Icon name="target" />Launch duel</button>
    <div className="mt-2 grid grid-cols-2 gap-2"><button className="btn btn-sm min-h-11 px-2" onClick={() => set({ launchOpen: { mode: 'grid_duel', a: 'human' } })}><Icon name="person" size={17} />Play Grid</button>
      <button className="btn btn-sm min-h-11 px-2" onClick={() => set({ launchOpen: { mode: 'bluff_duel', a: 'human' } })}><Icon name="person" size={17} />Play Bluff</button></div>
  </section>;
}

export function Dashboard({ desktop }: { desktop: boolean }) {
  const { session, cursor, tournaments, openRecord, go } = useStore();
  const t = tournaments[0]!;
  const featured = tournaments.find(x => x.champion && x.mode === 'grid_duel') ?? t;
  useEffect(() => {
    if (!desktop || session) return;
    const game = featured.rounds.at(-1)?.[0]?.games.at(-1);
    if (game) void openRecord(game.match_id, { stay: true, at: 18 });
  }, [desktop]);
  const bracket = <section><div className="mb-3 flex items-center justify-between"><h2 className="text-lg">{t.name}</h2><button className="min-h-9 text-sm text-dim underline underline-offset-4 hover:text-ink" onClick={() => go('tournaments')}>Full bracket</button></div>
    <div className="panel"><Bracket t={t} from={Math.max(0, t.rounds.length - 2)} /></div></section>;
  if (!desktop) return <div className="grid grid-cols-1 gap-6">{bracket}<LaunchCard /><Leaderboard cards /></div>;
  return (
    <div className="grid grid-cols-1 gap-5">
      <div className="grid gap-4 lg:grid-cols-2" data-mode={session?.mode}>
        <section className="panel flex min-h-[740px] flex-col overflow-hidden" aria-label="Match viewer">{session ? <><MatchHeader session={session} /><MatchView session={session} cursor={cursor} /></> : <p className="m-auto text-dim">Rebuilding the last final from its seed</p>}</section>
        <section className="panel relative min-h-[740px] overflow-hidden" aria-label="State inspector"><div className="absolute inset-0">{session && session.frames.length > 0 && <Inspector session={session} cursor={cursor} strip />}</div></section>
      </div>
      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_22rem]"><Leaderboard cards={false} /><div className="grid gap-5 lg:grid-cols-2 xl:grid-cols-1"><LaunchCard />{bracket}</div></div>
    </div>
  );
}
