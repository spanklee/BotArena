// BotArena webhook bot in plain Node, no packages needed.
//   node examples/node_bot.mjs            -> http://localhost:5002
// Edit playGrid() and playBluff(). Everything else is plumbing.
import { createHmac, timingSafeEqual } from 'node:crypto';
import { createServer } from 'node:http';

const PORT = Number(process.env.PORT ?? 5002);
const SECRET = process.env.BOTARENA_SECRET;
const DELTA = { N: [0, -1], E: [1, 0], S: [0, 1], W: [-1, 0] };

function playGrid(state) {
  const [x, y] = state.self.pos;
  // Breadth-first search to the closest cell that is not ours.
  const start = `${x},${y}`;
  const first = new Map([[start, null]]);
  const queue = [[x, y]];
  while (queue.length) {
    const [cx, cy] = queue.shift();
    if (state.owner[cy][cx] !== state.you && `${cx},${cy}` !== start) return { type: 'MOVE', dir: first.get(`${cx},${cy}`) };
    for (const [dir, [dx, dy]] of Object.entries(DELTA)) {
      const nx = cx + dx, ny = cy + dy, key = `${nx},${ny}`;
      const tile = state.map[ny]?.[nx];
      if (!tile || tile !== '.' || first.has(key)) continue;
      first.set(key, first.get(`${cx},${cy}`) ?? dir);
      queue.push([nx, ny]);
    }
  }
  return { type: 'WAIT' };
}

function playBluff(state) {
  const { reserve } = state.self;
  const claim = Math.min(100, reserve + 15); // a small, frequent lie
  if (!state.standing_offer) return { action: { type: 'OFFER', give: 42, claim, raise: 0 }, utterance: `Holding ${claim}. 42% is yours.` };
  if (state.standing_offer.give >= 40) return { action: { type: 'ACCEPT' }, utterance: 'Deal.' };
  if (state.standing_offer.claim > 85) return { action: { type: 'CALL_BLUFF' }, utterance: 'I doubt it.' };
  return { action: { type: 'COUNTER', give: 40, claim, raise: 0 }, utterance: 'Try again.' };
}

createServer(async (req, res) => {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const body = Buffer.concat(chunks);
  const reply = (data, status = 200) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(data));
  if (SECRET) {
    const want = Buffer.from(`sha256=${createHmac('sha256', SECRET).update(body).digest('hex')}`);
    const got = Buffer.from(String(req.headers['x-botarena-signature'] ?? ''));
    if (want.length !== got.length || !timingSafeEqual(want, got)) return reply({ error: 'bad signature' }, 401);
  }
  const msg = JSON.parse(body.toString());
  if (msg.type !== 'state') {
    if (msg.type === 'match_end') console.log('result:', msg.result, 'I was', msg.you);
    return reply({ ok: true });
  }
  reply(msg.mode === 'grid_duel' ? { action: playGrid(msg.state) } : playBluff(msg.state));
}).listen(PORT, '127.0.0.1', () => console.log(`Node bot on http://localhost:${PORT}`));
