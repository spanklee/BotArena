import { useRef, useState } from 'react';
import { parseReplay, verifyReplay, type GameMode } from '@core';
import { Avatar, Empty, fmt, Icon, MODE_NAME, Seg } from '../components/ui';
import { useStore } from '../store';

export function Replays() {
  const { records, own, openRecord, openReplay, set, clearLocal } = useStore();
  const [mode, setMode] = useState<GameMode | 'all'>('all'), [mine, setMine] = useState<'all' | 'own'>('all'), [q, setQ] = useState(''), [limit, setLimit] = useState(40), [sure, setSure] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const list = (mine === 'own' ? own : records).filter(r => (mode === 'all' || r.mode === mode) && `${r.a.name} ${r.b.name} ${r.id}`.toLowerCase().includes(q.toLowerCase())).reverse();
  const load = async (f?: File) => {
    if (!f) return;
    try { const r = parseReplay(await f.text()); const v = verifyReplay(r); openReplay(r); set({ notice: v.ok ? { text: `Imported and verified, ${v.turns} turns.` } : { text: `Imported, but not verified: ${v.error}`, bad: true } }); }
    catch (e) { set({ notice: { text: `Could not read that file: ${(e as Error).message}`, bad: true } }); }
  };
  return (
    <div className="mx-auto grid max-w-5xl gap-4" onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); void load(e.dataTransfer.files[0]); }}>
      <div className="flex flex-wrap items-end justify-between gap-3"><div><h1 className="text-2xl">Replays</h1><p className="text-dim">{fmt(records.length)} matches. Season 0 was played by the built-in bots and ships with the app.</p></div>
        <div className="flex gap-2"><input ref={file} type="file" accept=".json,application/json" className="hidden" onChange={e => { void load(e.target.files?.[0]); e.target.value = ''; }} /><button className="btn btn-sm" onClick={() => file.current?.click()}><Icon name="upload" size={16} />Import replay.json</button>
          {own.length > 0 && <button className={`btn btn-sm ${sure ? 'border-rose text-rose' : ''}`} onBlur={() => setSure(false)} onClick={() => { if (sure) { clearLocal(); setSure(false); } else setSure(true); }}><Icon name="trash" size={16} />{sure ? 'Delete my matches?' : 'Clear mine'}</button>}</div></div>
      <div className="grid gap-2 sm:grid-cols-[1fr_auto_auto]"><input className="field" placeholder="Search by bot or match id" aria-label="Search" value={q} onChange={e => setQ(e.target.value)} />
        <Seg<GameMode | 'all'> label="Mode" value={mode} onChange={setMode} options={[['all', 'All'], ['grid_duel', 'Grid'], ['bluff_duel', 'Bluff']]} /><Seg<'all' | 'own'> label="Source" value={mine} onChange={setMine} options={[['all', 'Everything'], ['own', 'Played here']]} /></div>
      {list.length === 0 ? <Empty>{mine === 'own' && !q ? 'You have not played a match here yet. Launch a duel and it shows up in this list.' : 'No match fits these filters.'}</Empty> :
        <ul className="grid gap-2">{list.slice(0, limit).map(r => { const [ca, cb] = r.mode === 'grid_duel' ? ['#2fd6ee', '#b678ff'] : ['#34d995', '#ffb02e']; return <li key={r.id}><button onClick={() => openRecord(r.id)} className="panel grid w-full grid-cols-[1fr_auto_1fr] items-center gap-x-3 px-3 py-2.5 text-left hover:border-cyan sm:grid-cols-[1fr_auto_1fr_11rem]">
          <span className={`flex min-w-0 items-center gap-2 ${r.winner === 'a' ? 'font-semibold' : 'text-dim'}`}><Avatar p={r.a} color={ca} size={30} /><span className="truncate">{r.a.name}</span></span>
          <span className="num font-display whitespace-nowrap">{fmt(r.score.a)} : {fmt(r.score.b)}</span>
          <span className={`flex min-w-0 flex-row-reverse items-center gap-2 text-right ${r.winner === 'b' ? 'font-semibold' : 'text-dim'}`}><Avatar p={r.b} color={cb} size={30} flip /><span className="truncate">{r.b.name}</span></span>
          <span className="col-span-3 mt-1 text-sm text-faint sm:col-span-1 sm:mt-0 sm:text-right">{MODE_NAME[r.mode]}, {r.reason.toLowerCase()}{r.rated ? '' : ', unrated'}</span></button></li>; })}</ul>}
      {list.length > limit && <button className="btn" onClick={() => setLimit(limit + 60)}>Show more</button>}
    </div>
  );
}
