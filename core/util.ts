/** Deterministic helpers shared by both engines. No Math.random, no Date. */

/** 32-bit string hash used to turn any seed string into RNG state. */
export function hash32(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13;
  return h >>> 0;
}

/** cyrb53: 53-bit hash, plenty for detecting a replay that does not match. */
export function digest(text: string): string {
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(16).padStart(14, '0');
}

/** JSON with sorted keys, so equal states always hash equally. */
export function canonical(v: unknown): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v) ?? 'null';
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  const o = v as Record<string, unknown>;
  return `{${Object.keys(o).filter(k => o[k] !== undefined).sort()
    .map(k => `${JSON.stringify(k)}:${canonical(o[k])}`).join(',')}}`;
}

export const stateHash = (state: unknown): string => digest(canonical(state));

/** mulberry32 step. State is a plain number, so it lives inside game state. */
export function nextRandom(state: number): { value: number; state: number } {
  const s = (state + 0x6d2b79f5) >>> 0;
  let t = s;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return { value: ((t ^ (t >>> 14)) >>> 0) / 4294967296, state: s };
}

export class Rng {
  private s: number;
  constructor(seed: string | number) { this.s = typeof seed === 'number' ? seed >>> 0 : hash32(seed); }
  get state(): number { return this.s; }
  next(): number { const r = nextRandom(this.s); this.s = r.state; return r.value; }
  int(maxExclusive: number): number { return Math.floor(this.next() * maxExclusive); }
  pick<T>(xs: readonly T[]): T { return xs[this.int(xs.length)]!; }
}

export const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));
export const clone = <T>(v: T): T => structuredClone(v);
export const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

export function percentile(xs: readonly number[], p: number): number {
  if (!xs.length) return 0;
  const s = [...xs].sort((x, y) => x - y);
  return s[Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1))]!;
}

/** Short random id. `crypto.randomUUID` is missing on plain-HTTP pages. */
export const randomId = (): string => [...crypto.getRandomValues(new Uint8Array(4))].map(b => b.toString(16).padStart(2, '0')).join('');
