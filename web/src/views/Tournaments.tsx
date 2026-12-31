import { useState } from 'react';
import { BUILTIN_BOTS, type GameMode } from '@core';
import { Bracket } from '../components/Bracket';
import { Avatar, Icon, MODE_NAME, Seg } from '../components/ui';
import { useLadder } from '../hooks';
import { useStore } from '../store';

export function Tournaments() {
  const { tournaments, bots, busy, playTournament } = useStore();
  const [mode, setMode] = useState<GameMode>('grid_duel'), [size, setSize] = useState<4 | 8>(8), [best, setBest] = useState<1 | 3 | 5>(3);
  const [shown, setShown] = useState<string | null>(null);
  const ladder = useLadder(mode);
  const rank = (id: string) => { const i = ladder.findIndex(r => r.player.id === id); return i < 0 ? 99 : i; };
  // Your bots always get a place, then the ladder fills the bracket.
  const all = [...bots.map(b => ({ id: b.id, name: b.name, mine: true })), ...BUILTIN_BOTS.map(b => ({ id: b.info.id, name: b.info.name, mine: false }))].sort((x, y) => Number(y.mine) - Number(x.mine) || rank(x.id) - rank(y.id));
  const [off, setOff] = useState<string[]>([]);
  const picked = all.filter(x => !off.includes(x.id)).slice(0, size);
  const t = tournaments.find(x => x.id === shown) ?? tournaments[0]!;
  return (
    <div className="grid items-start gap-5 lg:grid-cols-[20rem_minmax(0,1fr)]">
      <section className="panel grid gap-4 p-4"><h1 className="text-xl">New bracket</h1>
        <Seg<GameMode> label="Mode" value={mode} onChange={setMode} options={[['grid_duel', 'Grid'], ['bluff_duel', 'Bluff']]} />
        <div className="grid grid-cols-2 gap-3"><div><span className="label mb-1 block">Bots</span><Seg<4 | 8> label="Bots" value={size} onChange={setSize} options={[[4, '4'], [8, '8']]} /></div><div><span className="label mb-1 block">Best of</span><Seg<1 | 3 | 5> label="Best of" value={best} onChange={setBest} options={[[1, '1'], [3, '3'], [5, '5']]} /></div></div>
        <fieldset><legend className="label mb-1">Entrants, {picked.length} of {size}</legend><div className="flex flex-wrap gap-1.5">{all.map(x => { const on = picked.some(p => p.id === x.id); return <button key={x.id} type="button" aria-pressed={on} onClick={() => setOff(on ? [...off, x.id] : off.filter(i => i !== x.id))} className={`chip min-h-9 ${on ? 'border-cyan/60 text-ink' : 'opacity-60'}`}>{on && <Icon name="check" size={13} className="text-cyan" />}{x.name}</button>; })}</div></fieldset>
        <button className="btn btn-primary" disabled={!!busy || picked.length !== size} onClick={() => { setShown(null); void playTournament({ mode, best_of: best, entrants: [...picked].sort((x, y) => rank(x.id) - rank(y.id)).map(p => p.id) }); }}><Icon name="trophy" />{busy ?? 'Run bracket'}</button>
        <p className="text-sm text-faint">Games 1 and 2 of a tie use the same seed with sides swapped, so a lucky deal cancels out.</p>
      </section>
      <div className="grid min-w-0 gap-5">
        <section className="panel min-w-0 overflow-hidden"><div className="flex flex-wrap items-center justify-between gap-3 border-b border-line p-4"><div><h2 className="text-xl">{t.name}</h2><p className="text-sm text-dim">{MODE_NAME[t.mode]}, best of {t.best_of}. Select a tie to watch its last game.</p></div>
          {t.champion ? <div className="flex items-center gap-2"><Avatar p={t.champion} color="#ffcf5a" size={44} /><div><div className="flex items-center gap-1 text-sm text-dim"><Icon name="crown" size={15} className="text-[#ffcf5a]" />Champion</div><b className="font-display">{t.champion.name}</b></div></div> : <span className="chip border-rose/60 text-rose">Running</span>}</div>
          <Bracket t={t} /></section>
        <section><h2 className="mb-2 text-lg">All brackets</h2><ul className="grid gap-2 sm:grid-cols-2">{tournaments.map(x => <li key={x.id}><button onClick={() => { setShown(x.id); scrollTo(0, 0); }} aria-current={x.id === t.id} className={`panel flex min-h-14 w-full items-center justify-between gap-3 px-4 py-2 text-left hover:border-cyan ${x.id === t.id ? 'border-cyan/60' : ''}`}><span><b className="font-medium">{x.name}</b><span className="block text-sm text-dim">{MODE_NAME[x.mode]}, {x.entrants.length} bots</span></span><span className="text-sm">{x.champion?.name ?? 'Running'}</span></button></li>)}</ul></section>
      </div>
    </div>
  );
}
