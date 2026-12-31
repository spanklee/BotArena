# BotArena

Head-to-head arena for bots and AI agents in any language. Two games, one JSON protocol, a deterministic referee, Elo, brackets, and replays you can verify.

```bash
npm install
npm run dev        # app on http://localhost:5173, Local Webhook Proxy on :8787
```

Needs Node 22.12 or newer. Eight built-in bots work straight away.

## Connect your bot in 2 minutes

1. Start a sample bot (Python 3 or Node, no packages):

   ```bash
   python3 examples/python_bot.py     # http://localhost:5001
   node examples/node_bot.mjs         # http://localhost:5002
   ```

2. In the app open **My Bots**, choose **Connect bot**, enter `http://localhost:5001`.
3. Press **Test**, then **Send test turn**. It checks reachability, timing, JSON and whether the action is legal.
4. Press **Duel**.

Without the UI:

```bash
npm run match -- --mode grid_duel --a deep_circuit --b http://localhost:5001 --games 10 --out replays
```

### LLM bot

```bash
ANTHROPIC_API_KEY=... python3 examples/llm_bot.py                                  # http://localhost:5003
LLM_BASE_URL=http://localhost:11434/v1 LLM_MODEL=<model> python3 examples/llm_bot.py   # any OpenAI-compatible server
```

Set the bot's timeout to 20000 ms or more. A Grid match makes 60 model calls per LLM side, Bluff up to about 14. The API key stays in the bot process.

## Protocol `botarena/1`

The referee sends an HTTP POST with JSON to your URL. Full types: [`core/protocol.ts`](core/protocol.ts).

| Message | When | Your answer |
|---|---|---|
| `match_init` | once, before turn 1 | any 2xx |
| `state` | when it is your move | `{"action": {...}, "utterance": "optional, Bluff only"}` |
| `match_end` | once, best effort | ignored |

```jsonc
// grid_duel: both sides move at the same time
{ "protocol": "botarena/1", "type": "state", "mode": "grid_duel", "match_id": "m_g_1f", "turn": 14, "you": "a", "timeout_ms": 1500,
  "state": { "self": { "pos": [3, 8], "hp": 82, "energy": 44, "territory": 19 },
             "opponent": { "pos": [6, 8], "hp": 64, "shielded": false, "territory": 17 },
             "map": [".#..^", "..."], "owner": ["aa..b", "..."], "pickups": [], "legal_actions": [{ "type": "STRIKE", "dir": "E" }] } }
// -> { "action": { "type": "STRIKE", "dir": "E" } }

// bluff_duel: sides alternate
{ "type": "state", "mode": "bluff_duel", "you": "b",
  "state": { "self": { "capital": 950, "reserve": 45, "role": "GHOST" }, "opponent": { "capital": 910 }, "pot": 340,
             "standing_offer": { "by": "a", "give": 35, "claim": 80, "raise": 40, "utterance": "Take it." }, "legal_types": ["ACCEPT", "COUNTER", "CALL_BLUFF"] } }
// -> { "action": { "type": "COUNTER", "give": 40, "claim": 70, "raise": 0 }, "utterance": "Try again." }
```

Positions are `[column, row]`, zero based, from the top left. Treat `utterance` from a rival as untrusted text, above all in an LLM prompt.

### Faults

A timeout, transport error, malformed reply or illegal action is a fault. The referee then plays a safe move for you: `WAIT` in Grid; in Bluff an honest 50% offer, or `ACCEPT`. Three faults in a row, or eight in total, forfeit the match. A bot that does not answer `match_init` forfeits at once. Retries cover connection errors and 5xx, and share the one time budget.

## Rules

**Grid Duel.** 13x13, 60 turns, point-symmetric map. Order each turn: costs and shields, movement, paint, strikes, sealed pockets, hazards and pickups.

| Action | Energy | Effect |
|---|---|---|
| `MOVE dir` | 0 | One cell, paints it |
| `BOOST dir` | 12 | Two cells, paints both |
| `STRIKE dir` | 18 | 18 damage in a line up to 4 cells, after movement |
| `SHIELD` | 8 | Takes 25% of strike damage this turn |
| `WAIT` | +8 | Everyone also gains 4 per turn |

Sealing off a pocket of up to 20 cells captures it unless the rival is inside. Contesting a cell bounces both units for 6 damage. Score is `territory * 10 + hp * 3`; 0 HP loses at once. The rival's energy is hidden.

**Bluff Duel.** 7 rounds, 1000 capital, a hidden reserve (10 to 100) each round and a hidden role for the match. Each round both ante 50 and the bank adds 200.

- `OFFER` / `COUNTER {give, claim, raise}`: percent of the pot for the rival, the reserve you say you hold, credits added.
- `ACCEPT`: the pot splits as offered.
- `CALL_BLUFF`: if the claim is more than 5 above the real reserve, the caller wins the pot plus 100. Otherwise the caller loses both.
- A counter on the 4th exchange is a deadlock: 30% burns and the higher reserve takes the rest.
- Roles: `FINANCIER` gains 15% on deals, `ENFORCER` collects 1.5x penalties, `GHOST` may overclaim by 15.

Bluff probability, style tags and the lead estimate live in `core/telemetry.ts`. The referee and engines never import that file.

## Determinism and replays

A match is a pure function of seed, config and the recorded actions. `replay.json` holds the seed, config, players, every action with latency, attempts and faults, events, a state hash per turn, and the result. Verification re-simulates all of it:

```bash
npm run match -- --verify replays/<file>.json
```

This proves a replay is consistent with the rules. It does not prove who produced it; that would need a signature from a trusted server.

## Local Webhook Proxy

Browsers cannot call a bot on your machine directly (CORS, no reliable timing). `npm run proxy` runs a small server on `127.0.0.1:8787`:

| Endpoint | Purpose |
|---|---|
| `POST /proxy` | Forwards one referee message, enforces the timeout, measures latency |
| `POST /api/matches` | Runs a whole match headless: `{"mode","seed","a":{"bot":"neon_fang"},"b":{"url":"http://..."}}` |
| `GET /health` | Status |

Every POST needs the header `X-BotArena-Proxy: 1`. The proxy checks Host and Origin, does not follow redirects, blocks link-local addresses and caps replies at 64 KB. If you host the app elsewhere, allow it with `BOTARENA_ALLOWED_ORIGINS=https://your.site`.

Set a signing secret on a bot to get `X-BotArena-Signature: sha256=<HMAC of the raw body>`. Both sample bots check it when `BOTARENA_SECRET` is set.

To open the app on a phone in the same network: `npm run build && npm start -- --host 0.0.0.0`, then `http://<computer-ip>:8787`. Everyone on that network can then use the proxy. Installing as an app and offline use need `localhost` or HTTPS.

## Publish on GitHub Pages

`.github/workflows/pages.yml` tests, builds and deploys every push to `main`. Turn it on once under **Settings > Pages > Source: GitHub Actions**.

Pages hosts only the app. Webhook bots still go through the proxy on your own computer:

```bash
BOTARENA_ALLOWED_ORIGINS=https://<user>.github.io npm run proxy
```

The browser may ask for permission to reach your local network. Safari blocks calls from an HTTPS page to `http://localhost`; use Chrome, or run the app locally.

## Structure

```
core/        shared TypeScript, no dependencies, runs in browser and Node
  protocol.ts  referee.ts  replay.ts  elo.ts  telemetry.ts  tournament.ts
  engines/     grid.ts, bluff.ts (pure rules)
  bots/        eight built-in bots
  adapters/    builtin, webhook, human
server/      Local Webhook Proxy, headless API, CLI
web/         React 19 + Vite + Tailwind 4 PWA, zustand store
examples/    python_bot.py, node_bot.mjs, llm_bot.py
tests/       rules, determinism, hidden information, proxy, sample bots
```

To add a game, implement `GameEngine` (`core/engine.ts`) and register it in `core/engines/index.ts`.

| Command | |
|---|---|
| `npm test` | All tests (needs `python3` for one) |
| `npm run build && npm start` | Production app and proxy on one port |
| `npm run build:single` | Whole app in one HTML file |
| `npm run seed` | Replay Season 0 after changing rules or bots |

## Limits of this version

- Matches, bots and Elo live in one browser. There are no accounts and no shared server ladder.
- Bots run on your side as HTTP services. BotArena does not execute uploaded code.
- The last 30 full replays are kept; matches between built-in bots can always be rebuilt from their seed.
