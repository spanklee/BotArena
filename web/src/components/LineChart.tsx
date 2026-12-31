import { useEffect, useRef, useState } from 'react';

export interface Series { name: string; color: string; values: (number | null)[] }

/** Two-series line chart with crosshair, tooltip and a marker at the playhead. */
export function LineChart({ title, series, cursor, format, height = 120, onPick }: { title: string; series: Series[]; cursor?: number; format(n: number): string; height?: number; onPick?(i: number): void }) {
  const box = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(300);
  const [hover, setHover] = useState<number | null>(null);
  useEffect(() => { const ro = new ResizeObserver(e => setW(Math.max(160, e[0]!.contentRect.width))); ro.observe(box.current!); return () => ro.disconnect(); }, []);
  const n = Math.max(1, ...series.map(s => s.values.length));
  const max = Math.max(1e-6, ...series.flatMap(s => s.values.map(v => v ?? 0))) * 1.1;
  const L = 48, R = 6, T = 6, B = 6, x = (i: number) => L + (n < 2 ? 0 : (i / (n - 1)) * (w - L - R)), y = (v: number) => T + (1 - v / max) * (height - T - B);
  const path = (vs: (number | null)[]) => { let d = ''; vs.forEach((v, i) => { if (v !== null) d += `${d ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`; }); return d; };
  const at = hover ?? cursor;
  const index = (clientX: number, el: Element) => { const b = el.getBoundingClientRect(); return Math.min(n - 1, Math.max(0, Math.round(((clientX - b.left - L) / (w - L - R)) * (n - 1)))); };
  return (
    <figure className="m-0" ref={box}>
      <figcaption className="mb-1 flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
        <span className="text-dim">{title}</span>
        <span className="flex gap-3">{series.map(s => <span key={s.name} className="flex items-center gap-1.5 text-[13px] text-dim"><i className="h-0.5 w-3 rounded" style={{ background: s.color }} />{s.name}{at !== undefined && s.values[at] != null && <b className="num font-medium text-ink">{format(s.values[at]!)}</b>}</span>)}</span>
      </figcaption>
      <svg width={w} height={height} role="img" aria-label={title} className={`block touch-pan-y ${onPick ? 'cursor-pointer' : ''}`}
        onPointerMove={e => setHover(index(e.clientX, e.currentTarget))} onPointerLeave={() => setHover(null)} onClick={e => onPick?.(index(e.clientX, e.currentTarget))}>
        {[0, max / 2.2, max / 1.1].map(v => <g key={v}><line x1={L} x2={w - R} y1={y(v)} y2={y(v)} stroke="#223044" /><text x={L - 6} y={y(v) + 4} textAnchor="end" fontSize="11" fill="#8093aa" fontFamily="JetBrains Mono, monospace">{format(v)}</text></g>)}
        {series.map(s => <path key={s.name} d={path(s.values)} fill="none" stroke={s.color} strokeWidth="2" strokeLinejoin="round" />)}
        {at !== undefined && at < n && <g><line x1={x(at)} x2={x(at)} y1={T} y2={height - B} stroke="#9fb0c5" strokeOpacity={hover === null ? 0.35 : 0.8} />
          {series.map(s => s.values[at] != null && <circle key={s.name} cx={x(at)} cy={y(s.values[at]!)} r="4" fill={s.color} stroke="#0f1722" strokeWidth="2" />)}</g>}
      </svg>
    </figure>
  );
}
