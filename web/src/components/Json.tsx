import { useMemo } from 'react';

/** Pretty JSON that keeps short arrays and objects on one line. */
export function pretty(v: unknown, width = 64, depth = 0): string {
  const flat = JSON.stringify(v);
  if (flat === undefined) return 'null';
  if (v === null || typeof v !== 'object') return flat;
  const spaced = Array.isArray(v) ? `[${v.map(x => pretty(x, Infinity)).join(', ')}]` : `{ ${Object.entries(v).filter(([, x]) => x !== undefined).map(([k, x]) => `${JSON.stringify(k)}: ${pretty(x, Infinity)}`).join(', ')} }`;
  const count = Object.keys(v).length;
  if (count === 0) return Array.isArray(v) ? '[]' : '{}';
  if (width === Infinity || spaced.length + depth * 2 <= width) return spaced;
  const pad = '  '.repeat(depth + 1), end = '  '.repeat(depth);
  const rows = Array.isArray(v) ? v.map(x => pad + pretty(x, width, depth + 1)) : Object.entries(v).filter(([, x]) => x !== undefined).map(([k, x]) => `${pad}${JSON.stringify(k)}: ${pretty(x, width, depth + 1)}`);
  return Array.isArray(v) ? `[\n${rows.join(',\n')}\n${end}]` : `{\n${rows.join(',\n')}\n${end}}`;
}

const TOKEN = /("(?:\\.|[^"\\])*")(\s*:)?|(-?\d+(?:\.\d+)?(?:e[+-]?\d+)?)|(true|false|null)/gi;

export function Json({ value, className = '' }: { value: unknown; className?: string }) {
  const parts = useMemo(() => {
    const text = pretty(value), out: React.ReactNode[] = [];
    let i = 0, k = 0;
    for (const m of text.matchAll(TOKEN)) {
      if (m.index > i) out.push(text.slice(i, m.index));
      const color = m[2] ? '#8fdcf0' : m[1] ? '#ffc27a' : m[3] ? '#c9a6ff' : '#ff9db0';
      out.push(<span key={k++} style={{ color }}>{m[1] ?? m[3] ?? m[4]}</span>, m[2] ?? '');
      i = m.index + m[0].length;
    }
    out.push(text.slice(i));
    return out;
  }, [value]);
  return <pre className={`m-0 whitespace-pre-wrap font-mono text-[12.5px] leading-[1.55] text-dim [overflow-wrap:anywhere] ${className}`}>{parts}</pre>;
}
