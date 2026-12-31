import { useEffect, useRef } from 'react';
import { beam, cellAt, type Frame, type GridState, type Pos, type Side } from '@core';
import { reducedMotion } from '../store';

const COLOR: Record<Side, string> = { a: '#2fd6ee', b: '#b678ff' };
const RGB: Record<Side, string> = { a: '47,214,238', b: '182,120,255' };
const K = 0.2, W0 = 1 / (1 + K), RATIO = 0.86;

interface Props { frames: Frame[]; cursor: number; onCell?: (p: Pos) => void }

/** Board drawn with a true perspective projection, so rows stay straight. */
export function GridCanvas({ frames, cursor, onCell }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  const geo = useRef({ cx: 0, top: 0, W: 1, H: 1, n: 13 });
  const last = useRef<{ cursor: number; first: Frame | undefined }>({ cursor: -1, first: undefined });

  useEffect(() => {
    const canvas = ref.current!, ctx = canvas.getContext('2d')!;
    const frame = frames[cursor];
    if (!frame) return;
    const s = frame.state as GridState;
    const forward = last.current.first === frames[0] && last.current.cursor === cursor - 1;
    last.current = { cursor, first: frames[0] };
    const animate = forward && !reducedMotion();
    const prev = animate ? (frames[cursor - 1]!.state as GridState) : s;
    const n = s.map.length;
    const start = performance.now();
    let raf = 0;

    const draw = (now: number) => {
      const age = animate ? now - start : 1e4;
      const box = canvas.parentElement!.getBoundingClientRect();
      const cw = Math.max(200, box.width), ch = Math.max(200, box.height), dpr = Math.min(2, devicePixelRatio || 1);
      if (canvas.width !== Math.round(cw * dpr) || canvas.height !== Math.round(ch * dpr)) { canvas.width = Math.round(cw * dpr); canvas.height = Math.round(ch * dpr); }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, cw, ch);
      const W = Math.min(cw - 34, (ch - 40) / RATIO), H = W * RATIO;
      const cx = cw / 2 + 5, top = Math.max(18, (ch - H) / 2 + 4);
      geo.current = { cx, top, W, H, n };
      const px = (u: number, v: number): [number, number] => { const w = 1 / (1 + K * (1 - v / n)); return [cx + (u / n - 0.5) * W * w, top + (H * (w - W0)) / (1 - W0)]; };
      const unit = (v: number) => (W / n) / (1 + K * (1 - v / n));
      const quad = (x: number, y: number, inset = 0) => { ctx.beginPath(); for (const [u, v] of [[x + inset, y + inset], [x + 1 - inset, y + inset], [x + 1 - inset, y + 1 - inset], [x + inset, y + 1 - inset]] as const) ctx.lineTo(...px(u, v)); ctx.closePath(); };

      // Floor, ground colour and freshly taken cells.
      ctx.beginPath(); for (const [u, v] of [[0, 0], [n, 0], [n, n], [0, n]] as const) ctx.lineTo(...px(u, v)); ctx.closePath();
      ctx.fillStyle = '#0a121d'; ctx.fill();
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
        const o = s.owner[y]![x] as Side | '.';
        if (o !== '.') {
          const fresh = animate && prev.owner[y]![x] !== o ? Math.max(0, 1 - age / 550) : 0;
          quad(x, y); ctx.fillStyle = `rgba(${RGB[o]},${0.2 + fresh * 0.5})`; ctx.fill();
        }
        if (s.map[y]![x] === '^') {
          ctx.save(); quad(x, y, 0.06); ctx.clip(); ctx.strokeStyle = '#ffb02ecc'; ctx.lineWidth = unit(y) * 0.1;
          for (let k = -1; k < 2; k += 0.34) { ctx.beginPath(); ctx.moveTo(...px(x + k, y + 1)); ctx.lineTo(...px(x + k + 1, y)); ctx.stroke(); }
          ctx.restore(); quad(x, y, 0.06); ctx.strokeStyle = '#ffb02e88'; ctx.lineWidth = 1; ctx.stroke();
        }
      }
      ctx.strokeStyle = 'rgba(120,150,185,.17)'; ctx.lineWidth = 1; ctx.beginPath();
      for (let i = 0; i <= n; i++) { ctx.moveTo(...px(i, 0)); ctx.lineTo(...px(i, n)); ctx.moveTo(...px(0, i)); ctx.lineTo(...px(n, i)); }
      ctx.stroke();

      // Borders between one owner's ground and everything else.
      for (const side of ['a', 'b'] as const) {
        ctx.beginPath();
        for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (s.owner[y]![x] === side) {
          const edge = (dx: number, dy: number, p: readonly [number, number], q: readonly [number, number]) => { if (s.owner[y + dy]?.[x + dx] !== side) { ctx.moveTo(...px(...p)); ctx.lineTo(...px(...q)); } };
          edge(0, -1, [x, y], [x + 1, y]); edge(0, 1, [x, y + 1], [x + 1, y + 1]); edge(-1, 0, [x, y], [x, y + 1]); edge(1, 0, [x + 1, y], [x + 1, y + 1]);
        }
        ctx.save(); ctx.strokeStyle = COLOR[side]; ctx.lineWidth = 1.6; ctx.shadowColor = COLOR[side]; ctx.shadowBlur = 8; ctx.stroke(); ctx.restore();
      }

      // Axis labels use the protocol's zero-based coordinates.
      ctx.fillStyle = '#8093aa'; ctx.font = '11px "JetBrains Mono", monospace'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      for (let i = 0; i < n; i++) { const t = px(i + 0.5, 0); ctx.fillText(String(i), t[0], t[1] - 9); const l = px(0, i + 0.5); ctx.fillText(String(i), l[0] - 11, l[1]); }

      // Trails of the last ten positions.
      const move = Math.min(1, age / 240), ease = 1 - (1 - move) ** 3;
      const at = (side: Side): Pos => { const p = prev.units[side].pos, q = s.units[side].pos; return [p[0] + (q[0] - p[0]) * ease, p[1] + (q[1] - p[1]) * ease]; };
      for (const side of ['a', 'b'] as const) {
        const pts: Pos[] = [];
        for (let i = Math.max(0, cursor - 9); i < cursor; i++) pts.push((frames[i]!.state as GridState).units[side].pos);
        pts.push(at(side));
        ctx.save(); ctx.strokeStyle = COLOR[side]; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.shadowColor = COLOR[side]; ctx.shadowBlur = 8;
        for (let i = 1; i < pts.length; i++) {
          const p = pts[i - 1]!, q = pts[i]!;
          ctx.globalAlpha = 0.75 * (i / pts.length) ** 1.4; ctx.lineWidth = unit(q[1]) * 0.1;
          ctx.beginPath(); ctx.moveTo(...px(p[0] + 0.5, p[1] + 0.5)); ctx.lineTo(...px(q[0] + 0.5, q[1] + 0.5)); ctx.stroke();
        }
        ctx.restore();
      }

      // Strike beams linger, then fade. On a paused frame they stay visible.
      const rec = frame.record;
      const fx = animate ? Math.max(0.3, 1 - Math.max(0, age - 200) / 500) : 0.75;
      if (rec) for (const side of ['a', 'b'] as const) {
        const act = rec.moves[side]?.action;
        if (act?.type !== 'STRIKE' || age < 90) continue;
        const from = s.units[side].pos, cells = beam(s.map, from, act.dir, s.config.strike_range);
        const hit = rec.events.some(e => e.type === 'STRIKE_HIT' && e.side === side);
        const foe = s.units[side === 'a' ? 'b' : 'a'].pos;
        const end = hit ? foe : cells.at(-1);
        if (!end) continue;
        const p = px(from[0] + 0.5, from[1] + 0.5), q = px(end[0] + 0.5, end[1] + 0.5);
        ctx.save(); ctx.globalAlpha = fx; ctx.lineCap = 'round'; ctx.shadowColor = COLOR[side]; ctx.shadowBlur = 18;
        for (const [c, w] of [[COLOR[side], 0.26], ['#fff', 0.09]] as const) { ctx.strokeStyle = c; ctx.lineWidth = unit(from[1]) * w; ctx.beginPath(); ctx.moveTo(...p); ctx.lineTo(...q); ctx.stroke(); }
        if (hit) { ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; for (let k = 0; k < 8; k++) { const r = unit(foe[1]), a = (k * Math.PI) / 4; ctx.beginPath(); ctx.moveTo(q[0] + Math.cos(a) * r * 0.5, q[1] + Math.sin(a) * r * 0.5); ctx.lineTo(q[0] + Math.cos(a) * r * 0.8, q[1] + Math.sin(a) * r * 0.8); ctx.stroke(); } }
        ctx.restore();
      }

      // Everything standing up is painted back to front.
      const units = (['a', 'b'] as const).map(side => ({ side, p: at(side) }));
      for (let y = 0; y < n; y++) {
        for (let x = 0; x < n; x++) if (s.map[y]![x] === '#') {
          const lift = unit(y) * 0.34, c = [px(x + 0.04, y + 0.04), px(x + 0.96, y + 0.04), px(x + 0.96, y + 0.96), px(x + 0.04, y + 0.96)];
          ctx.fillStyle = '#1c2838'; ctx.beginPath(); ctx.moveTo(...c[3]!); ctx.lineTo(...c[2]!); ctx.lineTo(c[2]![0], c[2]![1] - lift); ctx.lineTo(c[3]![0], c[3]![1] - lift); ctx.fill();
          ctx.beginPath(); for (const q of c) ctx.lineTo(q[0], q[1] - lift); ctx.closePath(); ctx.fillStyle = '#44566d'; ctx.fill(); ctx.strokeStyle = '#6d829c'; ctx.lineWidth = 1; ctx.stroke();
        }
        for (const k of s.pickups) if (k.pos[1] === y) {
          const [x0, y0] = px(k.pos[0] + 0.5, y + 0.5), r = unit(y) * 0.27, c = k.kind === 'energy' ? '#ffd34d' : '#34d995';
          ctx.save(); ctx.shadowColor = c; ctx.shadowBlur = 10; ctx.strokeStyle = c; ctx.fillStyle = '#0a121d'; ctx.lineWidth = 1.6;
          ctx.beginPath(); ctx.roundRect(x0 - r, y0 - r, r * 2, r * 2, r * 0.4); ctx.fill(); ctx.stroke(); ctx.fillStyle = c; ctx.beginPath();
          if (k.kind === 'energy') for (const [a, b] of [[0.15, -0.7], [-0.5, 0.15], [-0.05, 0.15], [-0.15, 0.7], [0.5, -0.15], [0.05, -0.15]] as const) ctx.lineTo(x0 + a * r, y0 + b * r);
          else { ctx.rect(x0 - r * 0.55, y0 - r * 0.17, r * 1.1, r * 0.34); ctx.rect(x0 - r * 0.17, y0 - r * 0.55, r * 0.34, r * 1.1); }
          ctx.fill(); ctx.restore();
        }
        for (const { side, p } of units) if (Math.round(p[1]) === y) {
          const [x0, y0] = px(p[0] + 0.5, p[1] + 0.5), r = unit(p[1]) * 0.44, u = s.units[side], c = COLOR[side];
          ctx.save(); ctx.shadowColor = c; ctx.shadowBlur = 16; ctx.strokeStyle = c; ctx.lineWidth = 2;
          ctx.fillStyle = `rgba(${RGB[side]},.25)`; ctx.beginPath(); ctx.ellipse(x0, y0 + r * 0.25, r, r * 0.62, 0, 0, 7); ctx.fill(); ctx.stroke();
          ctx.fillStyle = '#e8eef6'; ctx.beginPath(); ctx.roundRect(x0 - r * 0.55, y0 - r * 0.95, r * 1.1, r * 1.05, r * 0.32); ctx.fill();
          ctx.shadowBlur = 4; ctx.fillStyle = '#0c1521'; ctx.beginPath(); ctx.roundRect(x0 - r * 0.4, y0 - r * 0.68, r * 0.8, r * 0.36, r * 0.1); ctx.fill();
          ctx.fillStyle = c; ctx.fillRect(x0 - r * 0.28, y0 - r * 0.57, r * 0.18, r * 0.14); ctx.fillRect(x0 + r * 0.1, y0 - r * 0.57, r * 0.18, r * 0.14);
          ctx.beginPath(); ctx.moveTo(x0, y0 - r * 0.95); ctx.lineTo(x0, y0 - r * 1.25); ctx.stroke();
          if (u.shielded) { ctx.globalAlpha = 0.9; ctx.lineWidth = 2; ctx.fillStyle = `rgba(${RGB[side]},.16)`; ctx.beginPath(); for (let k = 0; k < 6; k++) ctx.lineTo(x0 + Math.cos((k * Math.PI) / 3) * r * 1.45, y0 - r * 0.2 + Math.sin((k * Math.PI) / 3) * r * 1.35); ctx.closePath(); ctx.fill(); ctx.stroke(); }
          ctx.restore();
          const before = (frames[cursor - 1]?.state as GridState | undefined)?.units[side].hp;
          const lost = before === undefined ? 0 : before - u.hp;
          if (lost && (animate ? age < 900 : true)) {
            ctx.save(); ctx.globalAlpha = animate ? Math.min(1, (900 - age) / 300) : 1; ctx.font = `600 ${Math.max(14, r * 1.1)}px "Chakra Petch", sans-serif`; ctx.lineWidth = 4; ctx.strokeStyle = '#080c14'; ctx.fillStyle = lost > 0 ? '#ff8b9c' : '#5cecb0';
            const ty = y0 - r * 1.75 - (animate ? Math.min(1, age / 500) * 8 : 0), text = lost > 0 ? `-${lost}` : `+${-lost}`;
            ctx.strokeText(text, x0, ty); ctx.fillText(text, x0, ty); ctx.restore();
          }
        }
      }
      if (age < 950) raf = requestAnimationFrame(draw);
    };
    draw(performance.now());
    const ro = new ResizeObserver(() => { cancelAnimationFrame(raf); raf = requestAnimationFrame(draw); });
    ro.observe(canvas.parentElement!);
    return () => { cancelAnimationFrame(raf); ro.disconnect(); };
  }, [frames, cursor]);

  const s = frames[cursor]?.state as GridState | undefined;
  return <canvas ref={ref} role="img"
    aria-label={s ? `Grid after turn ${s.turn - 1}. Side A at ${s.units.a.pos.join(', ')} with ${s.units.a.hp} HP, side B at ${s.units.b.pos.join(', ')} with ${s.units.b.hp} HP.` : 'Grid'}
    className={`absolute inset-0 size-full ${onCell ? 'cursor-crosshair' : ''}`}
    onClick={onCell && s ? e => {
      const g = geo.current, b = e.currentTarget.getBoundingClientRect();
      const w = W0 + ((e.clientY - b.top - g.top) / g.H) * (1 - W0), v = (1 - (1 / w - 1) / K) * g.n, u = ((e.clientX - b.left - g.cx) / (g.W * w) + 0.5) * g.n;
      const p: Pos = [Math.floor(u), Math.floor(v)];
      if (p[0] >= 0 && p[1] >= 0 && p[0] < g.n && p[1] < g.n && cellAt(s.map, p)) onCell(p);
    } : undefined} />;
}
