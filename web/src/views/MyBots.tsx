import { useEffect, useState } from 'react';
import { BUILTIN_BOTS, getEngine, PROTOCOL, proxyTransport, statsOf, type BotLang, type GameMode, type Replay, type SendResult, type StateMessage } from '@core';
import { Json } from '../components/Json';
import { BotSelect } from '../components/LaunchModal';
import { Avatar, CopyButton, Empty, fmt, Icon, LANG_OPTIONS, LangBadge, Modal, ms, Seg } from '../components/ui';
import { infoOf, newSeed, proxyCommand, useStore, type WebhookBot } from '../store';

const PY = `from http.server import BaseHTTPRequestHandler, HTTPServer
import json, random

class Bot(BaseHTTPRequestHandler):
    def do_POST(self):
        msg = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        reply = {"ok": True}                      # match_init, match_end
        if msg["type"] == "state":
            s = msg["state"]
            if msg["mode"] == "grid_duel":
                reply = {"action": random.choice(s["legal_actions"])}
            elif s["standing_offer"]:
                reply = {"action": {"type": "ACCEPT"}}
            else:
                reply = {"action": {"type": "OFFER", "give": 45,
                                    "claim": s["self"]["reserve"], "raise": 0},
                         "utterance": "Fair split?"}
        out = json.dumps(reply).encode()
        self.send_response(200)
        self.send_header("Content-Length", str(len(out)))
        self.end_headers()
        self.wfile.write(out)

HTTPServer(("127.0.0.1", 5001), Bot).serve_forever()`;
const JS = `import { createServer } from 'node:http';

createServer(async (req, res) => {
  let body = '';
  for await (const chunk of req) body += chunk;
  const msg = JSON.parse(body);
  let reply = { ok: true };                       // match_init, match_end
  if (msg.type === 'state') {
    const s = msg.state;
    if (msg.mode === 'grid_duel')
      reply = { action: s.legal_actions[Math.floor(Math.random() * s.legal_actions.length)] };
    else if (s.standing_offer)
      reply = { action: { type: 'ACCEPT' } };
    else
      reply = { action: { type: 'OFFER', give: 45, claim: s.self.reserve, raise: 0 },
                utterance: 'Fair split?' };
  }
  res.setHeader('content-type', 'application/json');
  res.end(JSON.stringify(reply));
}).listen(5001, '127.0.0.1');`;

const blank = (): WebhookBot => ({ id: `webhook:${newSeed()}`, name: '', lang: 'python', url: 'http://localhost:5001', timeout_ms: 1500, retries: 1, secret: '' });

function Editor({ bot, onClose }: { bot: WebhookBot; onClose(): void }) {
  const save = useStore(s => s.saveBot);
  const [b, setB] = useState(bot), [error, setError] = useState('');
  const field = (k: keyof WebhookBot, label: string, props: React.InputHTMLAttributes<HTMLInputElement>, hint?: string) => <div><label className="label mb-1 block" htmlFor={`f-${k}`}>{label}</label><input id={`f-${k}`} className="field" value={b[k]} onChange={e => setB({ ...b, [k]: props.type === 'number' ? Number(e.target.value) : e.target.value })} {...props} />{hint && <p className="mt-1 text-sm text-faint">{hint}</p>}</div>;
  return <Modal title={bot.name ? `Edit ${bot.name}` : 'Connect a webhook bot'} onClose={onClose}><form className="grid gap-4" onSubmit={e => {
    e.preventDefault();
    let u: URL; try { u = new URL(b.url); } catch { setError('Enter a full URL, for example http://localhost:5001'); return; }
    if (!/^https?:$/.test(u.protocol)) { setError('The URL must start with http:// or https://'); return; }
    save({ ...b, name: b.name.trim(), url: u.href }); onClose();
  }}>
    {field('name', 'Name', { required: true, maxLength: 24, placeholder: 'MY_BOT' })}
    <div><label className="label mb-1 block" htmlFor="f-lang">Language</label><select id="f-lang" className="field" value={b.lang} onChange={e => setB({ ...b, lang: e.target.value as BotLang })}>{LANG_OPTIONS.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></div>
    {field('url', 'Webhook URL', { required: true, inputMode: 'url', spellCheck: false })}
    <div className="grid grid-cols-2 gap-3">{field('timeout_ms', 'Timeout per move, ms', { type: 'number', min: 50, max: 120000, required: true }, 'LLM bots: 20000 or more')}{field('retries', 'Retries', { type: 'number', min: 0, max: 5, required: true }, 'Within the same timeout')}</div>
    {field('secret', 'Signing secret (optional)', { type: 'password', autoComplete: 'off' }, 'Signs each request with HMAC-SHA256. Stored in this browser only. Use a throwaway value, not an API key.')}
    {error && <p role="alert" className="text-sm text-rose">{error}</p>}
    <button className="btn btn-primary">Save bot</button></form></Modal>;
}

interface Check { label: string; ok: boolean | null; detail: string }

function Tester({ bot }: { bot: WebhookBot }) {
  const { proxyBase, checkProxy } = useStore();
  const [mode, setMode] = useState<GameMode>('grid_duel'), [busy, setBusy] = useState(false);
  const [out, setOut] = useState<{ request: StateMessage; response: SendResult | null; checks: Check[] } | null>(null);
  const run = async () => {
    setBusy(true);
    const engine = getEngine(mode), state = engine.init(newSeed(), engine.defaults), you = engine.pending(state)[0]!;
    const env = { protocol: PROTOCOL, match_id: `test_${newSeed()}`, mode };
    const request: StateMessage = { ...env, type: 'state', turn: 1, you, timeout_ms: bot.timeout_ms, state: engine.observe(state, you) };
    const up = await checkProxy();
    const checks: Check[] = [{ label: 'Local Webhook Proxy', ok: up, detail: up ? 'online' : __SINGLE__ ? 'not available in the hosted demo, run the project locally' : `offline, start it with: ${proxyCommand}` }];
    let response: SendResult | null = null;
    if (up) {
      const send = proxyTransport(proxyBase), spec = { url: bot.url, timeout_ms: bot.timeout_ms, retries: bot.retries, secret: bot.secret || undefined };
      const init = await send(spec, { ...env, type: 'match_init', you, opponent: { name: 'TESTER' }, timeout_ms: bot.timeout_ms, config: engine.defaults });
      const ready = init.ok || init.code === 'MALFORMED_REPLY';
      checks.push({ label: 'Answers match_init', ok: ready, detail: init.ok ? ms(init.latency_ms) : ready ? 'accepted, body was not JSON' : `${init.code}: ${init.error}` });
      if (ready) {
        response = await send(spec, request);
        checks.push({ label: 'Returns JSON in time', ok: response.ok, detail: response.ok ? `${ms(response.latency_ms)} of ${fmt(bot.timeout_ms)} ms, ${response.attempts} ${response.attempts === 1 ? 'attempt' : 'attempts'}` : `${response.code}: ${response.error}` });
        if (response.ok) {
          const body = response.body as { action?: unknown } | null;
          const v = body && typeof body === 'object' && 'action' in body ? engine.validate(state, you, body.action) : { ok: false as const, reason: 'reply has no "action" field' };
          checks.push({ label: 'Legal action', ok: v.ok, detail: v.ok ? JSON.stringify(v.action) : v.reason });
        }
      }
    }
    setOut({ request, response, checks }); setBusy(false);
  };
  return <section className="panel grid gap-3 p-4"><div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-lg">Webhook tester</h2><Seg<GameMode> label="Mode" value={mode} onChange={m => { setMode(m); setOut(null); }} options={[['grid_duel', 'Grid'], ['bluff_duel', 'Bluff']]} /></div>
    <p className="text-dim">Sends one match_init and one real first-turn state to {bot.name}, then checks the answer with the referee's own validator.</p>
    <button className="btn btn-primary justify-self-start" disabled={busy} onClick={run}>{busy ? 'Testing' : 'Send test turn'}</button>
    {out && <><ul className="grid gap-1.5">{out.checks.map(c => <li key={c.label} className="flex items-start gap-2 rounded-lg bg-[#0a111b] px-3 py-2"><Icon name={c.ok ? 'check' : 'close'} size={18} className={`mt-0.5 ${c.ok ? 'text-mint' : 'text-rose'}`} /><span className="min-w-0 [overflow-wrap:anywhere]"><b className="font-medium">{c.label}</b> <span className="text-dim">{c.detail}</span></span></li>)}</ul>
      <div className="grid gap-3 md:grid-cols-2">{([['Request', out.request], ['Response', out.response]] as const).map(([t, v]) => <div key={t} className="min-w-0"><h3 className="label mb-1 font-sans">{t}</h3><div className="max-h-80 overflow-y-auto rounded-lg border border-line bg-[#0a111b] p-3" tabIndex={0}>{v ? <Json value={v} /> : <span className="text-faint">No response</span>}</div></div>)}</div></>}
  </section>;
}

function Benchmark() {
  const { bots, busy, benchmark } = useStore();
  const [id, setId] = useState(bots[0]?.id ?? 'builtin:oracle_9'), [mode, setMode] = useState<GameMode>('grid_duel'), [games, setGames] = useState<2 | 6 | 10>(2);
  const [rows, setRows] = useState<{ foe: string; w: number; l: number; d: number; diff: number; p50: number[]; p95: number[]; faults: number }[]>([]);
  const add = (r: Replay) => setRows(old => {
    const side = r.players.a.id === id ? 'a' : 'b', foe = r.players[side === 'a' ? 'b' : 'a'].name, st = statsOf(r, side);
    const prev = old.find(x => x.foe === foe) ?? { foe, w: 0, l: 0, d: 0, diff: 0, p50: [], p95: [], faults: 0 };
    const won = r.result.winner;
    const next = { ...prev, w: prev.w + Number(won === side), l: prev.l + Number(won !== null && won !== side), d: prev.d + Number(won === null), diff: prev.diff + r.result.score[side] - r.result.score[side === 'a' ? 'b' : 'a'], p50: [...prev.p50, st.p50], p95: [...prev.p95, st.p95], faults: prev.faults + st.faults };
    return old.some(x => x.foe === foe) ? old.map(x => (x.foe === foe ? next : x)) : [...old, next];
  });
  const sum = rows.reduce((o, r) => ({ w: o.w + r.w, l: o.l + r.l, d: o.d + r.d }), { w: 0, l: 0, d: 0 }), total = sum.w + sum.l + sum.d;
  const avg = (x: number[]) => x.reduce((n, v) => n + v, 0) / Math.max(1, x.length);
  return <section className="panel grid gap-3 p-4"><h2 className="text-lg">Benchmark</h2><p className="text-dim">Plays one bot against every built-in bot, both sides of each seed. Results count for Elo.</p>
    <div className="grid gap-3 sm:grid-cols-[1fr_auto_auto_auto] sm:items-end"><div><label className="label mb-1 block" htmlFor="bench">Bot</label><BotSelect id="bench" value={id} onChange={v => { setId(v); setRows([]); }} /></div>
      <Seg<GameMode> label="Mode" value={mode} onChange={m => { setMode(m); setRows([]); }} options={[['grid_duel', 'Grid'], ['bluff_duel', 'Bluff']]} /><Seg<2 | 6 | 10> label="Games per rival" value={games} onChange={setGames} options={[[2, '2 games'], [6, '6'], [10, '10']]} />
      <button className="btn btn-primary" disabled={!!busy} onClick={() => { setRows([]); void benchmark(id, mode, games, add); }}>{busy ?? 'Run'}</button></div>
    {rows.length > 0 && <div className="overflow-x-auto" tabIndex={0}><table className="num w-full min-w-[34rem] text-left text-[15px]"><thead className="text-sm text-dim"><tr>{['Rival', 'W / L / D', 'Avg margin', 'p50', 'p95', 'Faults'].map(h => <th key={h} className="px-2 py-1 font-medium">{h}</th>)}</tr></thead>
      <tbody>{rows.map(r => <tr key={r.foe} className="border-t border-line"><td className="px-2 py-2">{r.foe}</td><td className="px-2">{r.w} / {r.l} / {r.d}</td><td className="px-2">{r.diff > 0 ? '+' : ''}{fmt(r.diff / (r.w + r.l + r.d))}</td><td className="px-2">{ms(avg(r.p50))}</td><td className="px-2">{ms(avg(r.p95))}</td><td className="px-2">{r.faults}</td></tr>)}</tbody>
      <tfoot><tr className="border-t border-line font-semibold"><td className="px-2 py-2">Total</td><td className="px-2">{sum.w} / {sum.l} / {sum.d}</td><td className="px-2" colSpan={4}>{total ? `${(((sum.w + sum.d / 2) / total) * 100).toFixed(1)}% win rate` : ''}</td></tr></tfoot></table></div>}
  </section>;
}

export function MyBots() {
  const { bots, removeBot, proxy, proxyBase, checkProxy, set } = useStore();
  const [edit, setEdit] = useState<WebhookBot | null>(null), [test, setTest] = useState<string | null>(bots[0]?.id ?? null), [lang, setLang] = useState<'py' | 'js'>('py'), [base, setBase] = useState(proxyBase), [sure, setSure] = useState<string | null>(null);
  useEffect(() => { void checkProxy(); }, []);
  const tested = bots.find(b => b.id === test) ?? bots[0];
  return (
    <div className="grid items-start gap-5 lg:grid-cols-2">
      <div className="grid min-w-0 gap-5">
        <section><div className="mb-3 flex items-center justify-between gap-3"><h1 className="text-2xl">My bots</h1><button className="btn btn-sm" onClick={() => setEdit(blank())}><Icon name="plus" size={16} />Connect bot</button></div>
          {bots.length === 0 ? <Empty>No webhook bots yet. Start the sample on the right, then connect http://localhost:5001.</Empty>
            : <ul className="grid gap-2.5">{bots.map(b => <li key={b.id} className="panel p-3"><div className="flex items-center gap-3"><Avatar p={infoOf(b.id, bots)!} color="#2fd6ee" size={46} /><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><b className="font-display font-semibold">{b.name}</b><LangBadge p={infoOf(b.id, bots)!} /></div><div className="truncate font-mono text-xs text-dim">{b.url}</div><div className="num text-sm text-faint">{fmt(b.timeout_ms)} ms limit, {b.retries} {b.retries === 1 ? 'retry' : 'retries'}{b.secret ? ', signed' : ''}</div></div></div>
              <div className="mt-3 flex flex-wrap gap-2"><button className="btn btn-sm btn-primary" onClick={() => set({ launchOpen: { a: b.id } })}>Duel</button><button className="btn btn-sm" aria-pressed={tested?.id === b.id} onClick={() => setTest(b.id)}>Test</button><button className="btn btn-sm" onClick={() => setEdit(b)}>Edit</button>
                <button className={`btn btn-sm ${sure === b.id ? 'border-rose text-rose' : ''}`} onBlur={() => setSure(null)} onClick={() => { if (sure === b.id) removeBot(b.id); else setSure(b.id); }}>{sure === b.id ? 'Remove it?' : 'Remove'}</button></div></li>)}</ul>}</section>
        <section className="panel grid gap-3 p-4"><div className="flex items-center justify-between gap-2"><h2 className="text-lg">Local Webhook Proxy</h2><span className="chip" role="status"><i className="size-2 rounded-full" style={{ background: proxy === 'online' ? '#34d995' : proxy === 'offline' ? '#ff6b81' : '#8093aa' }} />{proxy === 'online' ? 'Online' : proxy === 'offline' ? 'Offline' : 'Checking'}</span></div>
          <p className="text-dim">Browsers cannot call a bot on your machine directly. This small local server forwards each turn, enforces the timeout and measures latency next to your bot.</p>
          {__SINGLE__ ? <p className="text-sm text-amber">This hosted demo cannot reach your computer. Run the project locally to use webhook bots. Everything else works here.</p>
            : <><code className="block overflow-x-auto rounded-lg border border-line bg-[#0a111b] px-3 py-2.5 font-mono text-sm">{proxyCommand}</code>
              <form className="flex gap-2" onSubmit={e => { e.preventDefault(); void checkProxy(base); }}><input className="field" aria-label="Proxy address" value={base} placeholder="Same address as this page" onChange={e => setBase(e.target.value)} /><button className="btn">Check</button></form></>}</section>
        <section><h2 className="mb-2 text-lg">Built-in rivals</h2><ul className="grid gap-2 sm:grid-cols-2">{BUILTIN_BOTS.map(b => <li key={b.info.id}><button className="panel flex w-full items-start gap-3 p-3 text-left hover:border-cyan" onClick={() => set({ launchOpen: { a: 'human', b: b.info.id } })}><Avatar p={b.info} color="#9fb0c5" size={38} /><span className="min-w-0"><b className="font-display font-semibold">{b.info.name}</b><span className="block text-sm leading-snug text-dim">{b.blurb}</span></span></button></li>)}</ul></section>
      </div>
      <div className="grid min-w-0 gap-5">
        <section className="panel min-w-0 overflow-hidden"><div className="flex flex-wrap items-center justify-between gap-2 border-b border-line p-3"><h2 className="text-lg">A complete bot</h2><div className="flex gap-2"><Seg<'py' | 'js'> label="Language" value={lang} onChange={setLang} options={[['py', 'Python'], ['js', 'Node']]} /><CopyButton text={lang === 'py' ? PY : JS} /></div></div>
          <pre className="m-0 max-h-96 overflow-auto p-4 font-mono text-[12.5px] leading-relaxed text-[#c9d6e6]" tabIndex={0}>{lang === 'py' ? PY : JS}</pre></section>
        {tested && <Tester key={tested.id} bot={tested} />}
        <Benchmark />
      </div>
      {edit && <Editor bot={edit} onClose={() => setEdit(null)} />}
    </div>
  );
}
