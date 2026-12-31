/** localStorage that never throws: private mode or a full disk is not fatal. */
const PREFIX = 'botarena:v1:';
export function load<T>(key: string, fallback: T): T {
  try { const s = localStorage.getItem(PREFIX + key); return s ? JSON.parse(s) as T : fallback; } catch { return fallback; }
}
export function save(key: string, value: unknown): boolean {
  try { localStorage.setItem(PREFIX + key, JSON.stringify(value)); return true; } catch { return false; }
}
