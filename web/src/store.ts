import { create } from 'zustand';
import {
  builtinById, BUILTIN_BOTS, BuiltinAdapter, createTournament, framesOf, HumanAdapter, proxyTransport, randomId, recordOf, runMatch, runTournament, WebhookAdapter,
  type BotAdapter, type BotLang, type BotReply, type Frame, type GameMode, type MatchRecord, type PlayerInfo, type Replay, type Side, type StateMessage, type Tournament,
} from '@core';
import season0 from './seed/season0.json';
import { load, save } from './storage';

export interface WebhookBot { id: string; name: string; lang: BotLang; url: string; timeout_ms: number; retries: number; secret: string }

export type ViewName = 'dashboard' | 'tournaments' | 'arena' | 'bots' | 'replays';
export const VIEWS: readonly ViewName[] = ['dashboard', 'tournaments', 'arena', 'bots', 'replays'];

export interface Session {
  key: number;
  mode: GameMode;
  players: Record<Side, PlayerInfo & { timeout_ms: number }>;
  seed: string;
  frames: Frame[];
  /** Set once the referee has finished. */
  replay: Replay | null;
  human: Side | null;
  prompt: { msg: StateMessage; deadline: number } | null;
}

const SEED = season0 as unknown as { records: MatchRecord[]; tournaments: Tournament[] };
const MAX_REPLAYS = 30, MAX_RECORDS = 1000;
const HUMAN_TIMEOUT = 120_000;

const local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname) || /^(192\.168|10)\./.test(location.hostname);
/** The proxy only answers pages it trusts, so a hosted app has to be allowed. */
export const proxyCommand = local ? 'npm run proxy' : `BOTARENA_ALLOWED_ORIGINS=${location.origin} npm run proxy`;
const defaultProxy = local && !__SINGLE__ ? '' : 'http://localhost:8787';

interface State {
  view: ViewName;
  bots: WebhookBot[];
  own: MatchRecord[];
  records: MatchRecord[];
  replays: Record<string, Replay>;
  tournaments: Tournament[];
  session: Session | null;
  cursor: number;
  playing: boolean;
  speed: number;
  reveal: boolean;
  launchOpen: { mode?: GameMode; a?: string; b?: string } | null;
  proxy: 'unknown' | 'online' | 'offline';
  proxyBase: string;
  busy: string | null;
  notice: { text: string; bad?: boolean } | null;
  go(view: ViewName): void;
  set(p: Partial<Pick<State, 'cursor' | 'playing' | 'speed' | 'reveal' | 'launchOpen' | 'notice'>>): void;
  checkProxy(base?: string): Promise<boolean>;
  saveBot(b: WebhookBot): void;
  removeBot(id: string): void;
  launch(o: { mode: GameMode; a: string; b: string; seed?: string }): Promise<string | null>;
  submit(r: BotReply): void;
  leave(): void;
  openReplay(r: Replay, o?: { at?: number; playing?: boolean; stay?: boolean }): void;
  openRecord(id: string, o?: { at?: number; playing?: boolean; stay?: boolean }): Promise<void>;
  playTournament(o: { mode: GameMode; entrants: string[]; best_of: number }): Promise<void>;
  benchmark(id: string, mode: GameMode, games: number, onDone: (r: Replay) => void): Promise<void>;
  clearLocal(): void;
}

let abort: AbortController | null = null;
let job: AbortController | null = null;
let human: HumanAdapter | null = null;
let sessionKey = 0;
const rebuilt = new Map<string, Replay>();
const pause = (ms = 0) => new Promise<void>(r => setTimeout(r, ms));
export const newSeed = randomId;
export const reducedMotion = (): boolean => matchMedia('(prefers-reduced-motion: reduce)').matches;

export function infoOf(id: string, bots: WebhookBot[]): PlayerInfo | undefined {
  if (id === 'human') return { id, name: 'YOU', lang: 'human', engine: 'Human-in-the-loop' };
  const w = bots.find(b => b.id === id);
  return w ? { id: w.id, name: w.name, lang: w.lang, engine: 'HTTP webhook' } : builtinById(id)?.info;
}

const hashView = (): ViewName => { const h = location.hash.slice(1) as ViewName; return VIEWS.includes(h) ? h : 'dashboard'; };

export const useStore = create<State>()((set, get) => {
  const own0 = load<MatchRecord[]>('records', []);

  const adapter = (id: string, side: Side, seed: string): BotAdapter => {
    const b = builtinById(id);
    if (b) return new BuiltinAdapter(b, `${seed}:${side}`);
    const w = get().bots.find(x => x.id === id);
    if (!w) throw new Error('That bot no longer exists.');
    return new WebhookAdapter(infoOf(id, get().bots)!, { url: w.url, timeout_ms: w.timeout_ms, retries: w.retries, secret: w.secret || undefined }, proxyTransport(get().proxyBase));
  };

  const keep = (r: Replay) => {
    const own = [...get().own, recordOf(r)].slice(-MAX_RECORDS);
    // Newest first; drop old full replays until the browser accepts the rest.
    let entries = [[r.match_id, r] as const, ...Object.entries(get().replays)].slice(0, MAX_REPLAYS);
    while (entries.length > 1 && !save('replays', Object.fromEntries(entries))) entries = entries.slice(0, Math.ceil(entries.length / 2));
    save('records', own);
    set({ own, records: [...SEED.records, ...own], replays: Object.fromEntries(entries) });
  };

  const needsProxy = (ids: string[]) => ids.some(id => id.startsWith('webhook:'));
  const PROXY_HELP = __SINGLE__
    ? 'This hosted demo cannot call your computer. Run the project locally to connect webhook bots.'
    : `Local Webhook Proxy is offline. Start it with: ${proxyCommand}`;

  /** Background games share one slot; starting another replaces it. */
  const background = async (label: string, run: (play: (mode: GameMode, a: string, b: string, seed: string) => Promise<Replay>) => Promise<void>) => {
    job?.abort();
    const me = job = new AbortController();
    set({ busy: label, notice: null });
    try {
      await run(async (mode, a, b, seed) => {
        await pause();
        const r = await runMatch({ mode, seed, signal: me.signal, players: { a: adapter(a, 'a', seed), b: adapter(b, 'b', seed) } });
        keep(r);
        return r;
      });
    } catch (e) {
      if (!me.signal.aborted) set({ notice: { text: (e as Error).message, bad: true } });
    } finally { if (job === me) { job = null; set({ busy: null }); } }
  };

  addEventListener('hashchange', () => set({ view: hashView() }));

  return {
    view: hashView(),
    bots: load<WebhookBot[]>('bots', []),
    own: own0, records: [...SEED.records, ...own0],
    replays: load<Record<string, Replay>>('replays', {}),
    tournaments: [...load<Tournament[]>('tournaments', []), ...SEED.tournaments],
    session: null, cursor: 0, playing: false, speed: 1, reveal: false, launchOpen: null,
    proxy: 'unknown', proxyBase: load('proxy', defaultProxy), busy: null, notice: null,

    go(view) { if (hashView() !== view) location.hash = view; set({ view }); scrollTo(0, 0); },
    set: p => set(p),

    async checkProxy(base) {
      if (base !== undefined) { set({ proxyBase: base.replace(/\/+$/, '') }); save('proxy', get().proxyBase); }
      let ok = false;
      if (!__SINGLE__) try {
        const r = await fetch(`${get().proxyBase}/health`, { signal: AbortSignal.timeout(2500) });
        ok = r.ok && (await r.json()).service === 'botarena-proxy';
      } catch { /* offline */ }
      set({ proxy: ok ? 'online' : 'offline' });
      return ok;
    },

    saveBot(b) { const bots = [...get().bots.filter(x => x.id !== b.id), b]; save('bots', bots); set({ bots }); },
    removeBot(id) { const bots = get().bots.filter(x => x.id !== id); save('bots', bots); set({ bots }); },

    async launch({ mode, a, b, seed = newSeed() }) {
      if (needsProxy([a, b]) && !(await get().checkProxy())) return PROXY_HELP;
      abort?.abort();
      const ctl = abort = new AbortController();
      const key = ++sessionKey;
      const side: Side | null = a === 'human' ? 'a' : b === 'human' ? 'b' : null;
      const mine = () => get().session?.key === key;
      const patch = (p: Partial<Session>) => { if (mine()) set({ session: { ...get().session!, ...p } }); };
      human = side ? new HumanAdapter(HUMAN_TIMEOUT, (msg, deadline) => patch({ prompt: msg ? { msg, deadline } : null })) : null;
      let players: Record<Side, BotAdapter>;
      try { players = { a: a === 'human' ? human! : adapter(a, 'a', seed), b: b === 'human' ? human! : adapter(b, 'b', seed) }; }
      catch (e) { return (e as Error).message; }
      set({
        session: { key, mode, seed, frames: [], replay: null, human: side, prompt: null, players: { a: { ...players.a.info, timeout_ms: players.a.timeout_ms }, b: { ...players.b.info, timeout_ms: players.b.timeout_ms } } },
        cursor: 0, playing: true, reveal: false, launchOpen: null, notice: null,
      });
      get().go('arena');
      runMatch({
        mode, seed, players, rated: !side && a !== b, signal: ctl.signal,
        onFrame: async f => {
          if (!mine()) return;
          patch({ frames: [...get().session!.frames, f] });
          // A human reacts to the newest state; spectators watch at their own speed.
          if (side) { set({ cursor: f.index }); if (f.index) await pause(mode === 'bluff_duel' ? 900 : 220); }
        },
      }).then(r => {
        keep(r);
        patch({ replay: r, prompt: null, ...(r.turns.length ? {} : { frames: framesOf(r) }) });
        if (mine() && r.result.reason === 'FORFEIT') set({ notice: { text: `${r.players[r.result.winner === 'a' ? 'b' : 'a'].name} forfeited: ${r.result.detail}`, bad: true } });
      }, (e: Error) => { if (e.name !== 'AbortError') set({ notice: { text: e.message, bad: true } }); });
      return null;
    },
    submit: r => human?.submit(r),
    leave() { abort?.abort(); abort = null; set({ session: null, playing: false }); },

    openReplay(r, o = {}) {
      abort?.abort();
      const frames = framesOf(r);
      set({
        session: { key: ++sessionKey, mode: r.mode, seed: r.seed, players: r.players, frames, replay: r, human: null, prompt: null },
        cursor: Math.min(o.at ?? 0, frames.length - 1), playing: o.playing ?? !reducedMotion(), reveal: false, notice: null,
      });
      if (!o.stay) get().go('arena');
    },
    async openRecord(id, o) {
      const saved = get().replays[id] ?? rebuilt.get(id);
      if (saved) { get().openReplay(saved, o); return; }
      const m = get().records.find(r => r.id === id);
      if (!m || !builtinById(m.a.id) || !builtinById(m.b.id)) { set({ notice: { text: 'This replay is no longer stored in your browser.', bad: true } }); return; }
      // Built-in bots are deterministic: same seed, same match.
      const key = sessionKey;
      const r = await runMatch({ mode: m.mode, seed: m.seed, match_id: m.id, created_at: m.at, players: { a: adapter(m.a.id, 'a', m.seed), b: adapter(m.b.id, 'b', m.seed) } });
      rebuilt.set(id, r);
      if (sessionKey === key) get().openReplay(r, o);
    },

    async playTournament({ mode, entrants, best_of }) {
      if (needsProxy(entrants) && !(await get().checkProxy())) { set({ notice: { text: PROXY_HELP, bad: true } }); return; }
      const id = `t_${newSeed()}`;
      const mineCount = get().tournaments.filter(t => t.id.startsWith('t_')).length;
      const t = createTournament({ id, name: `${mode === 'grid_duel' ? 'Grid' : 'Bluff'} Cup ${mineCount + 1}`, mode, seed: id, best_of, entrants: entrants.map(e => infoOf(e, get().bots)!) });
      const put = (x: Tournament) => {
        const tournaments = [structuredClone(x), ...get().tournaments.filter(y => y.id !== id)];
        set({ tournaments });
        if (x.champion) save('tournaments', tournaments.filter(y => y.id.startsWith('t_') && y.champion).slice(0, 10));
      };
      put(t);
      await background('Bracket running', play => runTournament(t, (a, b, seed) => play(mode, a.id, b.id, seed), async x => { put(x); await pause(reducedMotion() ? 0 : 120); }).then(() => {}));
      if (!t.champion) set({ tournaments: get().tournaments.filter(y => y.id !== id) });
    },

    async benchmark(id, mode, games, onDone) {
      if (needsProxy([id]) && !(await get().checkProxy())) { set({ notice: { text: PROXY_HELP, bad: true } }); return; }
      await background('Benchmark running', async play => {
        for (const foe of BUILTIN_BOTS) {
          if (foe.info.id === id) continue;
          let seed = '';
          for (let i = 0; i < games; i++) {
            if (i % 2 === 0) seed = newSeed();
            onDone(await (i % 2 ? play(mode, foe.info.id, id, seed) : play(mode, id, foe.info.id, seed)));
          }
        }
      });
    },

    clearLocal() {
      save('records', []); save('replays', {}); save('tournaments', []);
      set({ own: [], records: SEED.records, replays: {}, tournaments: SEED.tournaments });
    },
  };
});
