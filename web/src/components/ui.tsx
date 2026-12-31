import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { BotLang, PlayerInfo } from '@core';

const PATHS = {
  home: 'M3 11.5 12 4l9 7.5M5.5 10v10h13V10M10 20v-6h4v6',
  trophy: 'M8 4h8v6a4 4 0 0 1-8 0V4ZM8 6H4c0 3 1.5 5 4.2 5M16 6h4c0 3-1.5 5-4.2 5M12 14v4M8 20h8',
  versus: 'M3 7l3.5 10L10 7M20 8.5C19 7 14.5 6.6 14.5 9.5S20 12 20 14.7 15 17.5 14 15.5',
  bot: 'M5 9h14v10H5zM12 9V5M12 5h.01M9 13.5v1.5M15 13.5v1.5M2.5 12.5v3M21.5 12.5v3',
  history: 'M4 12a8 8 0 1 0 2.6-5.9L4 8.5M4 4v4.5h4.5M12 8v4.5l3 1.8',
  play: 'M7 4.5v15l12-7.5z', pause: 'M8 5v14M16 5v14',
  next: 'M6 5v14l9-7zM18 5v14', prev: 'M18 5v14l-9-7zM6 5v14',
  close: 'M6 6l12 12M18 6 6 18', check: 'M4.5 12.5 10 18 20 7',
  copy: 'M9 9h11v11H9zM5 15H4V4h11v1', download: 'M12 4v11M7 11l5 5 5-5M4 20h16', upload: 'M12 16V5M7 9l5-5 5 5M4 20h16',
  target: 'M12 5a7 7 0 1 0 0 14 7 7 0 0 0 0-14ZM12 2v5M12 17v5M2 12h5M17 12h5', shield: 'M12 3l7.5 3v6c0 4.5-3 7.5-7.5 9-4.5-1.5-7.5-4.5-7.5-9V6z',
  up: 'M6 15l6-6 6 6', down: 'M6 9l6 6 6-6', left: 'M15 6l-6 6 6 6', right: 'M9 6l6 6-6 6',
  swap: 'M5 8h14l-3.5-3.5M19 16H5l3.5 3.5', plus: 'M12 5v14M5 12h14', eye: 'M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12ZM12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5Z',
  crown: 'M4 18h16l1-10-5 4-4-7-4 7-5-4z', person: 'M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8ZM4.5 20c.8-4 3.8-6 7.5-6s6.7 2 7.5 6',
  link: 'M10 14a4 4 0 0 0 6 .4l3-3a4 4 0 0 0-5.7-5.7L12 7M14 10a4 4 0 0 0-6-.4l-3 3a4 4 0 0 0 5.7 5.7L12 17', trash: 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13',
} as const;
export type IconName = keyof typeof PATHS;
export const Icon = ({ name, size = 20, className = '' }: { name: IconName; size?: number; className?: string }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} className={`shrink-0 ${className}`} fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={PATHS[name]} /></svg>
);

const LANGS: Record<BotLang, [string, string]> = {
  python: ['Python', '#ffd34d'], rust: ['Rust', '#ff9a5c'], go: ['Go', '#5bd6f0'], js: ['JavaScript', '#f7df4c'], ts: ['TypeScript', '#6fb1ff'],
  llm: ['LLM API', '#c394ff'], other: ['HTTP', '#9fb0c5'], human: ['Human', '#ff9db0'],
};
export const LANG_OPTIONS = (Object.keys(LANGS) as BotLang[]).filter(l => l !== 'human').map(l => [l, LANGS[l][0]] as const);
export const LangBadge = ({ p }: { p: PlayerInfo }) => (
  <span className="chip"><i className="size-2 rounded-[2px]" style={{ background: LANGS[p.lang]?.[1] ?? '#9fb0c5' }} />{LANGS[p.lang]?.[0] ?? 'HTTP'}</span>
);
export const EngineBadge = ({ p }: { p: PlayerInfo }) => <span className="chip">{p.engine}</span>;

function hash(s: string): number { let h = 7; for (let i = 0; i < s.length; i++) h = (Math.imul(h, 31) + s.charCodeAt(i)) >>> 0; return h; }

/** Robot busts drawn from the bot id: head, visor, crest and jaw vary. */
export function Avatar({ p, color, size = 48, bust = false, flip = false }: { p: PlayerInfo; color: string; size?: number; bust?: boolean; flip?: boolean }) {
  const h = hash(p.id + p.name);
  const head = h % 4, visor = (h >>> 3) % 4, crest = (h >>> 6) % 4, jaw = (h >>> 9) % 3;
  const id = `av${h}${color.replace(/\W/g, '')}`;
  const heads = ['M30 30q20-16 40 0l4 26-8 22H34l-8-22z', 'M28 26h44l4 14-4 34-10 8H38l-10-8-4-34z', 'M50 18c17 0 25 12 25 28 0 18-11 36-25 36S25 64 25 46c0-16 8-28 25-28z', 'M34 22h32l12 18-6 30-14 12H42L28 70l-6-30z'];
  const crests = ['M50 20V7M50 7h.1', 'M31 28 20 8l19 13M69 28 80 8 61 21', 'M46 20h8l2-13H44z', 'M26 40l-10-9v22l9 6M74 40l10-9v22l-9 6'];
  return (
    <svg viewBox={bust ? '0 0 100 118' : '12 0 76 92'} width={size} height={bust ? size * 1.18 : size} role="img" aria-label={`${p.name} avatar`} style={flip ? { transform: 'scaleX(-1)' } : undefined}>
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="1" y2="1"><stop stopColor="#7e8ea4" /><stop offset=".5" stopColor="#38475b" /><stop offset="1" stopColor="#141d29" /></linearGradient>
        <radialGradient id={`${id}g`}><stop stopColor={color} stopOpacity=".5" /><stop offset="1" stopColor={color} stopOpacity="0" /></radialGradient>
      </defs>
      <circle cx="50" cy="50" r="50" fill={`url(#${id}g)`} />
      {bust && <><path d="M41 78h18v14H41z" fill="#1c2735" stroke={color} strokeOpacity=".5" /><path d="M4 118c2-20 18-27 36-29l10 6 10-6c18 2 34 9 36 29z" fill={`url(#${id})`} stroke={color} strokeOpacity=".7" /><path d="M50 97v21M30 95l6 23M70 95l-6 23" stroke={color} strokeOpacity=".4" fill="none" /></>}
      {p.lang === 'human'
        ? <><path d="M50 20c13 0 21 9 21 23S62 74 50 74 29 57 29 43s8-23 21-23z" fill={`url(#${id})`} stroke={color} strokeWidth="1.6" /><path d="M27 42c0-30 46-30 46 0M24 42h7v14h-7zM69 42h7v14h-7z" fill="#141d29" stroke={color} strokeWidth="1.8" /><path d="M40 46h5M55 46h5M43 61q7 5 14 0" stroke={color} strokeWidth="2.6" strokeLinecap="round" fill="none" /></>
        : <>
          <path d={crests[crest]} fill={crest === 2 ? `url(#${id})` : 'none'} stroke={color} strokeWidth="2.4" strokeLinejoin="round" strokeLinecap="round" />
          <path d={heads[head]} fill={`url(#${id})`} stroke={color} strokeWidth="1.6" strokeLinejoin="round" />
          <path d="M50 24v12M34 34l8 4M66 34l-8 4" stroke="#fff" strokeOpacity=".2" fill="none" />
          <g fill={color} stroke={color} style={{ filter: `drop-shadow(0 0 3px ${color})` }}>
            {visor === 0 && <path d="M31 46h38l-3 8H34z" stroke="none" />}
            {visor === 1 && <><path d="m32 44 14 5-2 6-11-3zM68 44l-14 5 2 6 11-3z" stroke="none" /></>}
            {visor === 2 && <><circle cx="40" cy="49" r="5" /><circle cx="60" cy="49" r="5" /></>}
            {visor === 3 && <><path d="M31 50h38" strokeWidth="3" /><circle cx="50" cy="50" r="5.5" /></>}
          </g>
          <path d={['M42 68h16M44 73h12', 'M40 66l4 6h12l4-6', 'M44 65v9M50 65v9M56 65v9'][jaw]} stroke={color} strokeOpacity=".65" strokeWidth="1.8" fill="none" strokeLinecap="round" />
        </>}
    </svg>
  );
}

export function Spark({ values, color, w = 84, h = 28 }: { values: number[]; color: string; w?: number; h?: number }) {
  const xs = values.length > 40 ? values.slice(-40) : values;
  if (xs.length < 2) return <svg width={w} height={h} aria-hidden="true" />;
  const lo = Math.min(...xs), hi = Math.max(...xs);
  const pt = xs.map((v, i) => [3 + (i / (xs.length - 1)) * (w - 8), h - 4 - ((v - lo) / (hi - lo || 1)) * (h - 9)] as const);
  const d = pt.map(p => p.map(n => n.toFixed(1)).join()).join(' L');
  const end = pt.at(-1)!;
  return (
    <svg width={w} height={h} role="img" aria-label={`Elo from ${xs[0]} to ${xs.at(-1)}`} className="shrink-0">
      <path d={`M${d} L${end[0]},${h} L3,${h}Z`} fill={color} opacity=".12" /><path d={`M${d}`} fill="none" stroke={color} strokeWidth="1.8" strokeLinejoin="round" /><circle cx={end[0]} cy={end[1]} r="2.6" fill={color} />
    </svg>
  );
}

export function Modal({ title, onClose, children, wide = false }: { title: string; onClose(): void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = ref.current; if (d && !d.open) d.showModal(); }, []);
  return (
    <dialog ref={ref} onClose={onClose} onMouseDown={e => { if (e.target === ref.current) ref.current?.close(); }} aria-label={title}
      className={`m-auto max-h-[92dvh] w-[calc(100%-1.5rem)] overflow-y-auto rounded-2xl border border-line bg-[#0e1622] p-0 text-ink shadow-2xl ${wide ? 'max-w-3xl' : 'max-w-lg'}`}>
      <div className="p-4 sm:p-6">
        <div className="mb-4 flex items-center justify-between gap-3"><h2 className="text-xl">{title}</h2>
          <button className="btn btn-sm -mr-2 border-transparent bg-transparent px-2" onClick={() => ref.current?.close()} aria-label="Close"><Icon name="close" /></button></div>
        {children}
      </div>
    </dialog>
  );
}

export function Seg<T extends string | number>({ value, options, onChange, label }: { value: T; options: readonly (readonly [T, string])[]; onChange(v: T): void; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex rounded-lg border border-line bg-[#0a111b] p-1">
      {options.map(([v, text]) => <button key={v} type="button" role="radio" aria-checked={v === value} onClick={() => onChange(v)}
        className={`min-h-9 flex-1 whitespace-nowrap rounded-md px-3 text-sm font-medium transition-colors ${v === value ? 'bg-[#25374d] text-ink' : 'text-dim hover:text-ink'}`}>{text}</button>)}
    </div>
  );
}

export function CopyButton({ text, label = 'Copy' }: { text: string; label?: string }) {
  const [state, setState] = useState<'idle' | 'done' | 'fail'>('idle');
  useEffect(() => { if (state === 'idle') return; const t = setTimeout(() => setState('idle'), 1600); return () => clearTimeout(t); }, [state]);
  return <button type="button" className="btn btn-sm" onClick={() => (navigator.clipboard?.writeText(text) ?? Promise.reject()).then(() => setState('done'), () => setState('fail'))}>
    <Icon name={state === 'done' ? 'check' : 'copy'} size={16} />{state === 'done' ? 'Copied' : state === 'fail' ? 'Copy blocked' : label}</button>;
}

export const Empty = ({ children }: { children: ReactNode }) => <p className="rounded-xl border border-dashed border-line px-4 py-8 text-center text-dim">{children}</p>;

export function useMedia(q: string): boolean {
  const [m, setM] = useState(() => matchMedia(q).matches);
  useEffect(() => { const l = matchMedia(q); const f = () => setM(l.matches); f(); l.addEventListener('change', f); return () => l.removeEventListener('change', f); }, [q]);
  return m;
}
export const fmt = (n: number): string => Math.round(n).toLocaleString('en-US');
export const ms = (n: number): string => (n >= 100 ? `${Math.round(n)} ms` : n >= 10 ? `${n.toFixed(0)} ms` : n >= 1 ? `${n.toFixed(1)} ms` : n === 0 ? '0 ms' : n < 0.1 ? '<0.1 ms' : `${n.toFixed(1)} ms`);
export const MODE_NAME = { grid_duel: 'Grid Duel', bluff_duel: 'Bluff Duel' } as const;
