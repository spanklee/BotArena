import { useEffect, useState } from 'react';
import { DIRS, DELTA, leadEstimate, type Dir, type GridAction, type GridObservation, type GridState, type Pos, type Side } from '@core';
import { scoresAt } from '../hooks';
import { useStore, type Session } from '../store';
import { GridCanvas } from './GridCanvas';
import { Avatar, fmt, Icon, LangBadge, ms, Seg } from './ui';

const actionText = (a?: GridAction) => (!a ? 'READY' : 'dir' in a ? `${a.type} ${a.dir}` : a.type);

function Bar({ value, max, color, label }: { value: number; max: number; color: string; label: string }) {
  return <div className="h-2 overflow-hidden rounded-full bg-[#0a111b]" role="meter" aria-label={label} aria-valuenow={value} aria-valuemin={0} aria-valuemax={max}><div className="h-full rounded-full transition-[width] duration-300" style={{ width: `${Math.max(0, (value / max) * 100)}%`, background: color, boxShadow: `0 0 10px ${color}` }} /></div>;
}

function UnitCard({ session, side, cursor }: { session: Session; side: Side; cursor: number }) {
  const s = session.frames[cursor]!.state as GridState, u = s.units[side], p = session.players[side];
  const move = session.frames[cursor]!.record?.moves[side];
  const color = `var(--${side})`, right = side === 'b';
  const energy = !(session.human && !session.replay && session.human !== side);
  return (
    <div className="panel min-w-0 p-2.5 sm:p-3" style={{ borderColor: `color-mix(in srgb, ${color} 55%, transparent)`, boxShadow: `0 0 22px color-mix(in srgb, ${color} 14%, transparent)` }}>
      <div className={`flex items-center gap-2.5 ${right ? 'flex-row-reverse text-right' : ''}`}>
        <div className="shrink-0 overflow-hidden rounded-lg border border-line bg-[#0a111b]"><Avatar p={p} color={side === 'a' ? '#2fd6ee' : '#b678ff'} size={44} flip={right} /></div>
        <div className="min-w-0 flex-1"><div className="truncate font-display text-[15px] font-semibold leading-tight">{p.name}</div>
          <div className="num font-display text-lg leading-tight" style={{ color }}>{fmt(scoresAt(session, cursor)[side])}<span className="ml-1 font-sans text-[13px] text-dim">pts</span></div></div>
        <span className="hidden 2xl:block"><LangBadge p={p} /></span>
      </div>
      <div className="mt-2 grid gap-1.5">
        <Bar value={u.hp} max={s.config.hp} color={color} label={`${p.name} HP`} />
        <div className="num flex justify-between gap-2 text-[13px] text-dim"><span>HP <b className="font-medium text-ink">{u.hp}</b></span><span>EN <b className="font-medium text-ink">{energy ? u.energy : '??'}</b></span></div>
        <div className="num flex justify-between gap-2 text-[13px] text-dim"><span className={`truncate ${move?.fault ? 'text-rose' : ''}`}>{move?.fault ? move.fault.code : actionText(move?.action as GridAction)}</span>{move && p.lang !== 'human' && <span className="whitespace-nowrap">{ms(move.latency_ms)}</span>}</div>
      </div>
    </div>
  );
}

export function Countdown({ deadline }: { deadline: number }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 500); return () => clearInterval(t); }, []);
  const s = Math.max(0, Math.ceil((deadline - now) / 1000));
  return <span className={`num font-display ${s <= 10 ? 'text-rose' : ''}`} role="timer">{Math.floor(s / 60)}:{String(s % 60).padStart(2, '0')}</span>;
}

type Verb = 'MOVE' | 'BOOST' | 'STRIKE';

function Controls({ obs, verb, setVerb, act }: { obs: GridObservation | null; verb: Verb; setVerb(v: Verb): void; act(a: GridAction): void }) {
  const legal = (a: GridAction) => !!obs?.legal_actions.some(l => l.type === a.type && ('dir' in l ? l.dir : 0) === ('dir' in a ? a.dir : 0));
  const pad: Record<Dir, string> = { N: 'col-start-2 row-start-1', W: 'col-start-1 row-start-2', S: 'col-start-2 row-start-2', E: 'col-start-3 row-start-2' };
  const icon = { N: 'up', E: 'right', S: 'down', W: 'left' } as const;
  return (
    <div className="border-t border-line p-3">
      <div className="mx-auto grid max-w-xl grid-cols-[1fr_auto] items-center gap-x-3 gap-y-2">
        <div className="contents sm:grid sm:gap-2">
          <div className="col-span-2"><Seg<Verb> label="Action" value={verb} onChange={setVerb} options={[['MOVE', 'Move'], ['BOOST', 'Boost 12 EN'], ['STRIKE', 'Strike 18 EN']]} /></div>
          <div className="grid gap-2 sm:grid-cols-2"><button className="btn" disabled={!legal({ type: 'SHIELD' })} onClick={() => act({ type: 'SHIELD' })}><Icon name="shield" size={18} />Shield 8 EN</button><button className="btn" disabled={!obs} onClick={() => act({ type: 'WAIT' })}>Wait +8 EN</button></div>
          <p className="hidden text-sm text-faint sm:block">Tap the board, or use arrow keys. Shift boosts, Alt strikes, Space waits, Q shields.</p>
        </div>
        <div className="mx-auto grid grid-cols-3 gap-1.5">{DIRS.map(d => <button key={d} className={`btn size-13 p-0 ${pad[d]}`} disabled={!legal({ type: verb, dir: d })} onClick={() => act({ type: verb, dir: d })} aria-label={`${verb} ${d}`}><Icon name={icon[d]} /></button>)}</div>
      </div>
    </div>
  );
}

const KEY: Record<string, Dir> = { ArrowUp: 'N', w: 'N', ArrowRight: 'E', d: 'E', ArrowDown: 'S', s: 'S', ArrowLeft: 'W', a: 'W' };

export function GridStage({ session, cursor }: { session: Session; cursor: number }) {
  const submit = useStore(s => s.submit);
  const [verb, setVerb] = useState<Verb>('MOVE');
  const state = session.frames[cursor]!.state as GridState;
  const obs = (session.prompt?.msg.state as GridObservation | undefined) ?? null;
  const playing = !!session.human && !session.replay;
  const act = (action: GridAction) => submit({ action });
  useEffect(() => {
    if (!obs) return;
    const f = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || document.querySelector('dialog[open]') || (e.target as HTMLElement).closest?.('input,select,textarea,[role=tab]')) return;
      const dir = KEY[e.key] ?? KEY[e.key.toLowerCase()];
      let a: GridAction | null = dir ? { type: e.shiftKey ? 'BOOST' : e.altKey ? 'STRIKE' : verb, dir } : null;
      if (e.key === ' ') { if ((e.target as HTMLElement).closest?.('button')) return; a = { type: 'WAIT' }; }
      if (e.key.toLowerCase() === 'q') a = { type: 'SHIELD' };
      if (!a) return;
      e.preventDefault();
      const x = a;
      if (obs.legal_actions.some(l => JSON.stringify(l) === JSON.stringify(x))) act(x);
    };
    addEventListener('keydown', f); return () => removeEventListener('keydown', f);
  });
  // Tapping a cell acts towards it along the longer axis.
  const onCell = playing && obs ? (p: Pos) => {
    const [dx, dy] = [p[0] - obs.self.pos[0], p[1] - obs.self.pos[1]];
    if (!dx && !dy) return;
    const dir = DIRS.find(d => (Math.abs(dx) > Math.abs(dy) ? DELTA[d][0] === Math.sign(dx) : DELTA[d][1] === Math.sign(dy) && DELTA[d][0] === 0))!;
    const a: GridAction = { type: verb, dir };
    if (obs.legal_actions.some(l => JSON.stringify(l) === JSON.stringify(a))) act(a);
  } : undefined;

  const sc = scoresAt(session, cursor);
  const lead = leadEstimate(sc.a, sc.b, (state.turn - 1) / state.config.max_turns, 260);
  const turn = <div className="text-center"><div className="font-display text-lg leading-tight num">{Math.min(state.turn - 1, state.config.max_turns)}<span className="text-dim">/{state.config.max_turns}</span></div><div className="text-[13px] text-dim">turn</div>{session.prompt && <Countdown deadline={session.prompt.deadline} />}</div>;
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 p-2 sm:p-3"><UnitCard session={session} side="a" cursor={cursor} />{turn}<UnitCard session={session} side="b" cursor={cursor} /></div>
      <div className="relative aspect-[1/0.89] min-h-0 w-full flex-1 sm:aspect-auto sm:min-h-[440px]">
        <GridCanvas frames={session.frames} cursor={cursor} onCell={onCell} />
      </div>
      <div className={`px-3 pb-3 sm:px-4 ${playing ? 'max-lg:hidden' : ''}`}>
        <div className="flex h-1.5 overflow-hidden rounded-full"><div className="transition-[width] duration-300" style={{ width: `${lead * 100}%`, background: 'var(--a)' }} /><div className="flex-1" style={{ background: 'var(--b)' }} /></div>
        <div className="num mt-1 flex justify-between text-[13px] text-dim"><span>{Math.round(lead * 100)}%</span><span>Lead estimate, telemetry only</span><span>{100 - Math.round(lead * 100)}%</span></div></div>
      {playing && <Controls obs={obs} verb={verb} setVerb={setVerb} act={act} />}
    </div>
  );
}
