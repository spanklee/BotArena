import { useEffect, useMemo, useRef, useState } from 'react';
import { liveBluffProbability, ROLE_TEXT, styleTag, type BluffAction, type BluffObservation, type BluffState, type GameEvent, type Side } from '@core';
import { canSee } from '../hooks';
import { useStore, type Session } from '../store';
import { Countdown } from './GridStage';
import { Avatar, EngineBadge, fmt, Icon, ms, useMedia } from './ui';

const HEX = { a: '#34d995', b: '#ffb02e' } as const;

function VsCard({ session, side, cursor, compact }: { session: Session; side: Side; cursor: number; compact: boolean }) {
  const reveal = useStore(s => s.reveal);
  const s = session.frames[cursor]!.state as BluffState, p = session.players[side];
  const seen = canSee(session, side, reveal), active = !s.over && s.active === side;
  const rows: [string, string][] = [['Capital', fmt(s.capital[side])], ['Reserve', s.over ? '-' : seen ? String(s.reserves[side]) : 'hidden'], ['Role', seen ? s.roles[side] : 'hidden'], ['Style', styleTag(s, s.config, side)]];
  return (
    <div className="relative min-w-0 overflow-hidden rounded-xl border bg-[#0d1520]" style={{ borderColor: HEX[side], boxShadow: `0 0 ${active ? 34 : 14}px color-mix(in srgb, ${HEX[side]} ${active ? 38 : 14}%, transparent)` }}>
      <div className="gridbg relative flex justify-center pt-2" style={{ backgroundColor: `color-mix(in srgb, ${HEX[side]} 9%, #0d1520)` }}>
        <Avatar p={p} color={HEX[side]} size={compact ? 74 : 104} bust flip={side === 'b'} />
        {active && <span className="chip absolute right-2 top-2" style={{ color: HEX[side], borderColor: HEX[side] }}>To act</span>}
      </div>
      <div className="p-2.5 sm:p-3">
        <div className="truncate font-display text-[15px] font-semibold sm:text-base">{p.name}</div>
        <div className="mb-1.5 mt-0.5"><EngineBadge p={p} /></div>
        <dl className="num grid gap-0.5 text-[13px]">{rows.map(([k, v]) => <div key={k} className="flex justify-between gap-2"><dt className="text-dim">{k}</dt><dd className={`text-right ${v === 'hidden' ? 'text-faint' : ''}`}>{v}</dd></div>)}</dl>
      </div>
    </div>
  );
}

function Gauge({ value, side }: { value: number | null; side: Side }) {
  const r = 32, c = 2 * Math.PI * r, v = value ?? 0;
  return (
    <div className="text-center">
      <svg viewBox="0 0 80 80" className="mx-auto size-[72px] sm:size-20" role="img" aria-label={value === null ? 'No claim yet' : `Bluff probability ${Math.round(v * 100)} percent`}>
        <circle cx="40" cy="40" r={r} fill="none" stroke="#223044" strokeWidth="7" />
        <circle cx="40" cy="40" r={r} fill="none" stroke={HEX[side]} strokeWidth="7" strokeLinecap="round" strokeDasharray={`${v * c} ${c}`} transform="rotate(-90 40 40)" style={{ transition: 'stroke-dasharray .4s' }} opacity={value === null ? 0 : 1} />
        <text x="40" y="46" textAnchor="middle" fill="#e8eef6" fontFamily="Chakra Petch" fontWeight="600" fontSize="19">{value === null ? '-' : `${Math.round(v * 100)}%`}</text>
      </svg>
      <div className="text-[13px] leading-tight text-dim">{value === null ? 'No claim' : v < 0.33 ? 'Credible' : v < 0.55 ? 'Uncertain' : 'Bluff risk'}</div>
    </div>
  );
}

const OUTCOME: Record<string, string> = { ROUND_DEAL: 'Deal. Pot split.', ROUND_BLUFF_CAUGHT: 'Bluff caught.', ROUND_FALSE_CALL: 'The claim held up.', ROUND_DEADLOCK: 'Deadlock. 30% of the pot burned.' };

function describe(a: BluffAction): string {
  if (a.type === 'ACCEPT') return 'ACCEPT';
  if (a.type === 'CALL_BLUFF') return 'CALL BLUFF';
  return `${a.type}: ${a.give}% for you, claims ${a.claim}${a.raise ? `, raises ${a.raise}` : ''}`;
}

function Dialogue({ session, cursor }: { session: Session; cursor: number }) {
  const box = useRef<HTMLOListElement>(null);
  const items = useMemo(() => session.frames.slice(1, cursor + 1).flatMap(f => {
    const rec = f.record!, side: Side = rec.moves.a ? 'a' : 'b', m = rec.moves[side]!;
    const round = rec.events.find(e => e.type.startsWith('ROUND_'));
    const call = rec.events.find(e => e.type === 'CALL_BLUFF');
    return [{ key: `m${f.index}`, side, m, round: null as GameEvent | null, call: undefined as GameEvent | undefined, state: f.state as BluffState }, ...(round ? [{ key: `r${f.index}`, side, m, round, call, state: f.state as BluffState }] : [])];
  }), [session.frames, cursor]);
  useEffect(() => { const b = box.current; if (b) b.scrollTop = b.scrollHeight; }, [items.length]);
  const first = session.frames[0]!.state as BluffState;
  return (
    <ol ref={box} aria-label="Dialogue" className="absolute inset-0 space-y-3 overflow-y-auto px-3 py-3" tabIndex={0}>
      <li className="text-center text-sm text-dim">Round 1. {session.players[first.opener].name} opens.</li>
      {items.map(({ key, side, m, round, call, state }) => round ? (() => {
        const rec = state.history.find(h => h.round === round.round)!, w = rec.winner;
        return <li key={key} className="pop rounded-lg border border-line bg-[#0a111b] px-3 py-2 text-center text-sm">
          <div className="font-medium">{OUTCOME[round.type]}{w ? ` ${session.players[w].name} takes ${fmt(rec.pot)}.` : ''}</div>
          <div className="num text-dim">Reserves {rec.reserves.a} and {rec.reserves.b}{call ? `, claim was ${call.claim}` : ''}. <span style={{ color: HEX.a }}>{rec.delta.a >= 0 ? '+' : ''}{rec.delta.a}</span> / <span style={{ color: HEX.b }}>{rec.delta.b >= 0 ? '+' : ''}{rec.delta.b}</span></div>
          {!state.over && <div className="mt-1 text-dim">Round {state.round}. {session.players[state.opener].name} opens.</div>}
        </li>;
      })() : (
        <li key={key} className={`pop flex items-start gap-2 ${side === 'b' ? 'flex-row-reverse text-right' : ''}`}>
          <span className="shrink-0 overflow-hidden rounded-full border" style={{ borderColor: HEX[side] }}><Avatar p={session.players[side]} color={HEX[side]} size={34} flip={side === 'b'} /></span>
          <div className="max-w-[80%]">
            {m.utterance && <div className="mb-1 rounded-xl border px-3 py-2 text-left leading-snug [overflow-wrap:anywhere]" style={{ borderColor: `color-mix(in srgb, ${HEX[side]} 55%, transparent)`, background: `color-mix(in srgb, ${HEX[side]} 13%, #0d1520)` }}>{m.utterance}</div>}
            <div className="num text-[13px]" style={{ color: HEX[side] }}>{describe(m.action as BluffAction)}{session.players[side].lang !== 'human' && <span className="text-faint"> {ms(m.latency_ms)}</span>}</div>
            {m.fault && <div className="text-[13px] text-rose">{m.fault.code}: {m.fault.message}</div>}
          </div>
        </li>))}
    </ol>
  );
}

function Slider({ label, value, max, onChange, hint, color }: { label: string; value: number; max: number; onChange(n: number): void; hint: string; color: string }) {
  return <label className="grid grid-cols-[4.5rem_1fr_3.5rem] items-center gap-2 text-sm"><span>{label}</span><input type="range" min={0} max={max} step={max > 100 ? 5 : 1} value={Math.min(value, max)} style={{ '--range': color } as React.CSSProperties} onChange={e => onChange(Number(e.target.value))} /><span className="num text-right font-medium">{Math.min(value, max)}{hint}</span></label>;
}

function Controls({ session }: { session: Session }) {
  const submit = useStore(s => s.submit);
  const obs = (session.prompt?.msg.state as BluffObservation | undefined) ?? null;
  const lastObs = useRef<BluffObservation | null>(null);
  if (obs) lastObs.current = obs;
  const o = lastObs.current;
  const [give, setGive] = useState(45), [claim, setClaim] = useState(50), [raise, setRaise] = useState(0), [text, setText] = useState('');
  const reserve = o?.self.reserve;
  // Start each round from the truth; lying should be a choice.
  useEffect(() => { if (reserve !== undefined) { setClaim(reserve); setRaise(0); } }, [reserve, o?.round]);
  if (!o) return <p className="border-t border-line p-4 text-center text-dim">Waiting for your rival to open.</p>;
  const send = (action: BluffAction) => { submit({ action, ...(text.trim() ? { utterance: text.trim() } : {}) }); setText(''); };
  const kind = o.standing_offer ? 'COUNTER' : 'OFFER';
  const last = o.exchange >= o.max_exchanges;
  const slack = o.self.role === 'GHOST' ? 15 : 5;
  const color = HEX[o.you];
  return (
    <div className="grid gap-2 border-t border-line p-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm"><span>Your reserve <b className="num font-display text-lg" style={{ color }}>{o.self.reserve}</b> <span className="text-dim">{o.self.role}. {ROLE_TEXT[o.self.role]}</span></span>{session.prompt ? <Countdown deadline={session.prompt.deadline} /> : <span className="text-dim">Rival is thinking</span>}</div>
      <div className="grid gap-x-6 md:grid-cols-3"><Slider label="They get" value={give} max={100} onChange={setGive} hint="%" color={color} /><Slider label="You claim" value={claim} max={100} onChange={setClaim} hint="" color={color} /><Slider label="Raise" value={raise} max={o.max_raise} onChange={setRaise} hint="" color={color} /></div>
      <p className={`text-sm ${claim > o.self.reserve + slack ? 'text-amber' : 'text-dim'}`}>{claim > o.self.reserve + slack ? 'This claim is a bluff. If called, you lose the pot and a penalty.' : 'This claim would survive a call.'}{last ? ' A counter now ends the round in a deadlock.' : ''}</p>
      <input className="field" value={text} maxLength={240} onChange={e => setText(e.target.value)} placeholder="Say something (optional)" aria-label="Message" />
      <div className={`grid gap-2 ${o.standing_offer ? 'grid-cols-3' : ''}`}>
        {o.standing_offer && <button className="btn px-2" disabled={!obs} onClick={() => send({ type: 'CALL_BLUFF' })}>Call bluff</button>}
        <button className="btn px-2" disabled={!obs} style={{ borderColor: color }} onClick={() => send({ type: kind, give, claim, raise: Math.min(raise, o.max_raise) })}>{kind === 'OFFER' ? 'Make offer' : 'Counter'}</button>
        {o.standing_offer && <button className="btn px-2 font-semibold" disabled={!obs} style={{ background: color, borderColor: color, color: '#06130d' }} onClick={() => send({ type: 'ACCEPT' })}>Accept {o.standing_offer.give}%</button>}
      </div>
    </div>
  );
}

export function BluffStage({ session, cursor }: { session: Session; cursor: number }) {
  const s = session.frames[cursor]!.state as BluffState, c = s.config;
  const playing = !!session.human && !session.replay;
  const compact = useMedia('(max-width: 639px)') || playing;
  const offer = s.offers.at(-1);
  const prob = { a: liveBluffProbability(s, c, 'a'), b: liveBluffProbability(s, c, 'b') };
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 p-3">
        <VsCard session={session} side="a" cursor={cursor} compact={compact} />
        <div className="text-center"><div className="grid size-12 place-items-center rounded-full border-2 border-amber/80 bg-[#1a1509] font-display text-lg font-semibold italic text-amber shadow-[0_0_24px_#ffb02e55] sm:size-16 sm:text-2xl">VS</div>
          <div className="num mt-2 font-display text-lg leading-tight">{s.round}<span className="text-dim">/{c.rounds}</span></div><div className="text-[13px] text-dim">round</div></div>
        <VsCard session={session} side="b" cursor={cursor} compact={compact} />
      </div>
      <div className="relative shrink-0 grow basis-56 border-y border-line bg-[#0a111b80] sm:basis-72"><Dialogue session={session} cursor={cursor} /></div>
      <div className="grid grid-cols-[1fr_minmax(0,1.7fr)_1fr] items-center gap-2 p-3">
        <Gauge value={prob.a} side="a" />
        <div className="rounded-xl border border-amber/60 bg-[linear-gradient(100deg,#0f2a20,#2b2110)] px-2 py-2 text-center shadow-[0_0_24px_#ffb02e22]">
          <div className="text-[13px] text-dim">{s.over ? 'Match over' : 'Pot'}</div>
          <div className="num font-display text-2xl font-semibold leading-tight text-[#ffd98a] sm:text-3xl">{s.over ? <Icon name="check" size={28} className="mx-auto" /> : fmt(s.pot)}</div>
          <div className="num text-[13px] text-dim">{s.over ? 'All rounds settled' : offer ? `Offer: ${Math.round((s.pot * offer.give) / 100)} of ${s.pot}` : `Exchange ${s.exchange}/${c.max_exchanges}`}</div>
        </div>
        <Gauge value={prob.b} side="b" />
        <p className="col-span-3 text-center text-[13px] text-faint">Bluff probability is estimated from public claims. It never affects the result.</p>
      </div>
      {playing && <Controls session={session} />}
    </div>
  );
}
