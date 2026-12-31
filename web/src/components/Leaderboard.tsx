import { useMemo, useState } from 'react';
import type { GameMode, LadderRow } from '@core';
import { useLadder } from '../hooks';
import { useStore } from '../store';
import { Avatar, EngineBadge, fmt, Icon, LangBadge, ms, Seg, Spark } from './ui';

type Key = 'elo' | 'win_rate' | 'games' | 'streak' | 'p50_ms' | 'name';
const COLS: [Key, string][] = [['elo', 'Elo'], ['win_rate', 'Win rate'], ['games', 'W / L / D'], ['streak', 'Streak'], ['p50_ms', 'p50 latency']];
const rankColor = (r: number) => ['#ffcf5a', '#bcd4ec', '#c394ff'][r - 1] ?? '#8093aa';
const pct = (n: number) => `${(n * 100).toFixed(1)}%`;
const streak = (n: number) => (n > 0 ? `W${n}` : n < 0 ? `L${-n}` : '-');

function useStatus() {
  const { session, busy } = useStore();
  return (r: LadderRow): [string, string] => {
    if (session && !session.replay && [session.players.a.id, session.players.b.id].includes(r.player.id)) return ['In match', '#ff6b81'];
    return busy ? ['Queued', '#ffb02e'] : ['Idle', '#8093aa'];
  };
}

export function Leaderboard({ cards }: { cards: boolean }) {
  const [mode, setMode] = useState<GameMode | 'all'>('all');
  const [sort, setSort] = useState<{ key: Key; dir: 1 | -1 }>({ key: 'elo', dir: -1 });
  const ladder = useLadder(mode === 'all' ? undefined : mode);
  const setLaunch = useStore(s => s.set);
  const status = useStatus();
  const rows = useMemo(() => {
    const ranked = ladder.map((r, i) => ({ ...r, rank: i + 1 }));
    return sort.key === 'elo' && sort.dir === -1 ? ranked : ranked.sort((x, y) => (sort.key === 'name' ? x.player.name.localeCompare(y.player.name) : x[sort.key] - y[sort.key]) * sort.dir || x.rank - y.rank);
  }, [ladder, sort]);
  const head = (key: Key, text: string) => <th key={key} aria-sort={sort.key === key ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'} className="px-2.5 py-1 font-medium">
    <button className="flex min-h-9 items-center gap-1 whitespace-nowrap hover:text-ink" onClick={() => setSort(s => ({ key, dir: s.key === key ? (-s.dir as 1 | -1) : key === 'name' || key === 'p50_ms' ? 1 : -1 }))}>{text}<Icon name={sort.key === key && sort.dir === 1 ? 'up' : 'down'} size={13} className={sort.key === key ? 'text-cyan' : 'opacity-30'} /></button></th>;
  return (
    <section aria-label="Elo leaderboard">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><h2 className="text-lg">Elo leaderboard</h2>
        <Seg<GameMode | 'all'> label="Mode" value={mode} onChange={setMode} options={[['all', 'All'], ['grid_duel', 'Grid'], ['bluff_duel', 'Bluff']]} /></div>
      {cards ? <ol className="grid gap-2.5">{rows.map(r => <li key={r.player.id}><button className="panel grid w-full grid-cols-[auto_1fr_auto] items-center gap-3 p-3 text-left" onClick={() => setLaunch({ launchOpen: { a: r.player.id } })} aria-label={`Challenge ${r.player.name}`}>
          <span className="num grid size-12 place-items-center rounded-lg border-2 font-display text-lg font-semibold" style={{ color: rankColor(r.rank), borderColor: `${rankColor(r.rank)}99`, background: `${rankColor(r.rank)}14` }}>#{r.rank}</span>
          <span className="min-w-0"><span className="flex items-center gap-1.5"><b className="truncate font-display font-semibold">{r.player.name}</b>{r.rank === 1 && <Icon name="crown" size={17} className="text-[#ffcf5a]" />}</span>
            <span className="num block text-sm text-dim">Elo <b className="font-semibold text-ink">{fmt(r.elo)}</b></span><span className="mt-1 flex flex-wrap gap-1.5"><LangBadge p={r.player} /><EngineBadge p={r.player} /></span></span>
          <span className="text-right"><Spark values={r.elo_history} color={rankColor(r.rank)} /><span className="num block text-sm font-medium">{pct(r.win_rate)}</span><span className="num block text-[13px] text-dim">{r.wins}W {r.losses}L</span></span>
        </button></li>)}</ol>
        : <div className="panel overflow-x-auto"><table className="num w-full text-left text-[15px]">
          <thead className="border-b border-line text-sm text-dim"><tr><th className="px-2.5 font-medium">Rank</th>{head('name', 'Bot')}<th className="px-2.5 font-medium">Language / engine</th>{COLS.map(([k, t]) => head(k, t))}<th className="px-2.5 font-medium">Elo trend</th><th className="px-2.5 font-medium">Status</th></tr></thead>
          <tbody>{rows.map(r => { const [st, c] = status(r); return <tr key={r.player.id} className="border-t border-line/60 hover:bg-[#1a263699]">
            <td className="px-2.5 py-2 font-display font-semibold" style={{ color: rankColor(r.rank) }}>#{r.rank}</td>
            <td className="px-2.5"><button className="flex min-h-9 items-center gap-2 font-medium hover:text-cyan" onClick={() => setLaunch({ launchOpen: { a: r.player.id } })} title={`Challenge ${r.player.name}`}><Avatar p={r.player} color={rankColor(r.rank)} size={26} />{r.player.name}</button></td>
            <td className="px-2.5"><span className="flex gap-1.5"><LangBadge p={r.player} /><EngineBadge p={r.player} /></span></td>
            <td className="whitespace-nowrap px-2.5 font-semibold">{fmt(r.elo)} <span className={`text-sm font-normal ${r.last_delta >= 0 ? 'text-mint' : 'text-rose'}`}>{r.last_delta >= 0 ? '+' : ''}{Math.round(r.last_delta)}</span></td>
            <td className="px-2.5">{pct(r.win_rate)}</td><td className="whitespace-nowrap px-2.5">{r.wins} / {r.losses} / {r.draws}</td><td className="px-2.5">{streak(r.streak)}</td><td className="whitespace-nowrap px-2.5">{ms(r.p50_ms)}</td>
            <td className="px-2.5"><Spark values={r.elo_history} color={rankColor(r.rank)} w={96} h={24} /></td>
            <td className="px-2.5"><span className="chip" style={{ color: c, borderColor: `${c}66` }}>{st}</span></td></tr>; })}</tbody></table></div>}
    </section>
  );
}
