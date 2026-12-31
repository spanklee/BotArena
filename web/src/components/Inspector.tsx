import { useMemo, useState, type KeyboardEvent } from 'react';
import { diffJson, getEngine, percentile, SIDES, type GameEvent, type Side } from '@core';
import { canSee, scoresAt, visibleState } from '../hooks';
import { useStore, type Session } from '../store';
import { CopyButton, fmt, ms } from './ui';
import { Json, pretty } from './Json';
import { LineChart } from './LineChart';

const CHART = { grid_duel: { a: '#0ea5c4', b: '#b05cf5' }, bluff_duel: { a: '#12a970', b: '#c98500' } } as const;
const TABS = ['State', 'Diff', 'Protocol', 'Logs', 'Latency'] as const;
type Tab = (typeof TABS)[number];

export function eventText(e: GameEvent, name: (s: Side) => string): string {
  const { type, side, ...rest } = e;
  const who = side ? `${name(side)} ` : '';
  const extra = Object.entries(rest).filter(([, v]) => v !== null && v !== undefined).map(([k, v]) => `${k}=${k === 'target' || k === 'winner' ? name(v as Side) : String(v)}`).join(' ');
  return `${who}${type}${extra ? ` ${extra}` : ''}`;
}

export function Inspector({ session, cursor, strip = false }: { session: Session; cursor: number; strip?: boolean }) {
  const { reveal, set } = useStore();
  const [tab, setTab] = useState<Tab>('State');
  const { mode, frames, players } = session;
  const frame = frames[cursor], rec = frame?.record;
  const name = (s: Side) => players[s].name;
  const live = !!session.human && !session.replay;

  const state = useMemo(() => visibleState(session, cursor, reveal), [session, cursor, reveal]);
  const diff = useMemo(() => (tab === 'Diff' && cursor > 0 ? diffJson(visibleState(session, cursor - 1, reveal), state) : []), [tab, session, cursor, reveal, state]);

  const latency = useMemo(() => SIDES.map(s => ({ side: s, values: frames.slice(1).map(f => f.record?.moves[s]?.latency_ms ?? null) })), [frames]);
  const lat = (h: number) => <LineChart title="Move latency per turn" height={h} cursor={cursor ? cursor - 1 : undefined} format={n => ms(n)} onPick={live ? undefined : i => set({ cursor: i + 1, playing: false })}
    series={latency.filter(l => players[l.side].lang !== 'human').map(l => ({ name: name(l.side), color: CHART[mode][l.side], values: l.values }))} />;
  const score = (h: number) => <LineChart title={mode === 'grid_duel' ? 'Score per turn' : 'Capital per turn'} height={h} cursor={cursor} format={fmt} onPick={live ? undefined : i => set({ cursor: i, playing: false })}
    series={SIDES.map(s => ({ name: name(s), color: CHART[mode][s], values: frames.map((_, i) => scoresAt(session, i)[s]) }))} />;

  const keys = (e: KeyboardEvent) => { const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0; if (!d) return; e.stopPropagation(); const t = TABS[(TABS.indexOf(tab) + d + TABS.length) % TABS.length]!; setTab(t); document.getElementById(`insp-${t}`)?.focus(); };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center border-b border-line pr-2">
        <div role="tablist" aria-label="Inspector" className="noscroll flex flex-1 overflow-x-auto" onKeyDown={keys}>
          {TABS.map(t => <button key={t} id={`insp-${t}`} role="tab" aria-selected={tab === t} tabIndex={tab === t ? 0 : -1} className="tab" onClick={() => setTab(t)}>{t}</button>)}
        </div>
      </div>
      <div role="tabpanel" aria-labelledby={`insp-${tab}`} tabIndex={0} className="min-h-0 flex-1 overflow-y-auto p-3">
        {tab === 'State' && <>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            {live ? <span className="text-sm text-dim">Exactly what your side is sent.</span>
              : <label className="flex min-h-9 items-center gap-2 text-sm text-dim"><input type="checkbox" className="size-4 accent-cyan" checked={reveal} onChange={e => set({ reveal: e.target.checked })} />Reveal hidden values</label>}
            <CopyButton text={pretty(state)} label="Copy JSON" />
          </div><Json value={state} /></>}
        {tab === 'Diff' && (cursor === 0 ? <p className="text-dim">Start position. Step forward to see what each turn changed.</p>
          : <><p className="mb-2 text-sm text-dim">Turn {cursor}: {diff.length} changed {diff.length === 1 ? 'path' : 'paths'}{live || reveal ? '' : ', hidden values left out'}</p>
            <ul className="space-y-1.5 font-mono text-[12.5px]">{diff.map(d => <li key={d.path} className="rounded-md bg-[#0a111b] px-2 py-1.5 [overflow-wrap:anywhere]">
              <span className="text-dim">{d.path}</span>
              {d.op !== 'add' && <div className="text-[#ff9db0]">- {pretty(d.from)}</div>}{d.op !== 'remove' && <div className="text-[#6fe3b4]">+ {pretty(d.to)}</div>}</li>)}</ul></>)}
        {tab === 'Protocol' && (!rec ? <p className="text-dim">No message yet. Step to turn 1.</p> : <div className="space-y-4">{SIDES.map(s => {
          const m = rec.moves[s];
          if (!m) return null;
          const visible = canSee(session, s, reveal);
          return <section key={s}>
            <h3 className="mb-1 flex flex-wrap items-center gap-2 text-sm"><i className="size-2 rounded-full" style={{ background: `var(--${s})` }} />{name(s)}<span className="chip num">{ms(m.latency_ms)}</span>{m.attempts > 1 && <span className="chip">{m.attempts} attempts</span>}
              {m.fault && <span className="chip border-rose/50 text-rose">{m.fault.code}</span>}</h3>
            {m.fault && <p className="mb-1 text-sm text-rose">{m.fault.message}. The referee played {m.action.type} instead.</p>}
            <div className="rounded-lg border border-line bg-[#0a111b] p-2"><Json value={{ action: m.action, ...(m.utterance ? { utterance: m.utterance } : {}) }} /></div>
            <details className="mt-1"><summary className="min-h-9 py-1.5 text-sm text-dim hover:text-ink">State message sent to this side</summary>
              {visible ? <div className="rounded-lg border border-line bg-[#0a111b] p-2"><Json value={{ protocol: 'botarena/1', type: 'state', mode, turn: rec.turn, you: s, timeout_ms: players[s].timeout_ms, state: getEngine(mode).observe(frames[cursor - 1]!.state, s) }} /></div>
                : <p className="text-sm text-faint">{live ? 'Shown after the match, so you cannot peek at your rival.' : 'Contains hidden values. Turn on Reveal in the State tab.'}</p>}</details>
          </section>;
        })}</div>)}
        {tab === 'Logs' && <ol className="space-y-0.5 font-mono text-[12.5px]">
          {frames.slice(1, cursor + 1).reverse().map(f => {
            const faults = SIDES.flatMap(s => (f.record!.moves[s]?.fault ? [`${name(s)} ${f.record!.moves[s]!.fault!.code}: ${f.record!.moves[s]!.fault!.message}`] : []));
            const lines = f.record!.events.map(e => eventText(e, name));
            return lines.length + faults.length ? <li key={f.index} className="flex gap-2"><span className="num w-8 shrink-0 text-right text-faint">{f.index}</span><span className="[overflow-wrap:anywhere]">{faults.map(t => <span key={t} className="block text-rose">{t}</span>)}{lines.map((t, i) => <span key={i} className="block text-dim">{t}</span>)}</span></li> : null;
          })}{cursor === 0 && <li className="font-sans text-base text-dim">Events appear here as the match runs.</li>}</ol>}
        {tab === 'Latency' && <div className="space-y-4">
          <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="text-dim"><tr>{['Side', 'p50', 'p95', 'Max', 'Limit', 'Faults'].map(h => <th key={h} className="py-1 pr-3 font-medium">{h}</th>)}</tr></thead>
            <tbody className="num">{SIDES.map(s => { const l = latency.find(x => x.side === s)!.values.filter(v => v !== null); return <tr key={s} className="border-t border-line"><td className="py-2 pr-3"><i className="mr-1.5 inline-block size-2 rounded-full" style={{ background: `var(--${s})` }} />{name(s)}</td><td className="pr-3">{ms(percentile(l, 50))}</td><td className="pr-3">{ms(percentile(l, 95))}</td><td className="pr-3">{ms(l.length ? Math.max(...l) : 0)}</td><td className="pr-3">{fmt(players[s].timeout_ms)} ms</td><td>{frames.filter(f => f.record?.moves[s]?.fault).length}</td></tr>; })}</tbody></table></div>
          {lat(130)}{score(130)}</div>}
      </div>
      {strip && tab !== 'Latency' && <div className="grid gap-4 border-t border-line p-3 xl:grid-cols-2">{lat(84)}{score(84)}</div>}
    </div>
  );
}
