#!/usr/bin/env python3
"""BotArena webhook bot in plain Python 3, no packages needed.

    python3 examples/python_bot.py            # http://localhost:5001
    PORT=5005 python3 examples/python_bot.py

Edit play_grid() and play_bluff(). Everything else is plumbing.
"""
import hashlib
import hmac
import json
import os
import random
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

SECRET = os.environ.get("BOTARENA_SECRET", "")
DELTA = {"N": (0, -1), "E": (1, 0), "S": (0, 1), "W": (-1, 0)}


def play_grid(state: dict) -> dict:
    """Shoot when lined up, otherwise walk towards ground we do not own."""
    me, foe, side = state["self"], state["opponent"], state["you"]
    x, y = me["pos"]
    legal = state["legal_actions"]

    def cell(rows, cx, cy):
        return rows[cy][cx] if 0 <= cy < len(rows) and 0 <= cx < len(rows) else "#"

    for action in legal:
        if action["type"] == "STRIKE":
            dx, dy = DELTA[action["dir"]]
            for step in range(1, 5):
                tx, ty = x + dx * step, y + dy * step
                if cell(state["map"], tx, ty) == "#":
                    break
                if [tx, ty] == foe["pos"]:
                    return action

    def value(action):
        dx, dy = DELTA[action["dir"]]
        # Look down the line: unowned cells are good, near ones count more.
        score = random.random() * 0.3
        for step in range(1, 6):
            tx, ty = x + dx * step, y + dy * step
            tile = cell(state["map"], tx, ty)
            if tile == "#":
                break
            if tile == "^" and step == 1:
                score -= 5
            if cell(state["owner"], tx, ty) != side:
                score += 2 / step
            if any(p["pos"] == [tx, ty] for p in state["pickups"]):
                score += 2 / step
        return score

    moves = [a for a in legal if a["type"] == "MOVE"]
    return max(moves, key=value) if moves else {"type": "WAIT"}


def play_bluff(state: dict) -> tuple[dict, str]:
    """Honest player: takes fair deals, calls claims that look too good."""
    reserve = state["self"]["reserve"]
    offer = state["standing_offer"]
    mine = {"give": max(25, 60 - reserve // 3), "claim": reserve, "raise": 0}
    if offer is None:
        return {"type": "OFFER", **mine}, f"I hold {reserve}. That is the truth."
    if offer["give"] >= 45 - reserve // 5:
        return {"type": "ACCEPT"}, "Good enough for me."
    if offer["claim"] >= 90 and random.random() < 0.5:
        return {"type": "CALL_BLUFF"}, "Nobody is that lucky."
    return {"type": "COUNTER", **mine}, "Too thin. Here is my number."


class Handler(BaseHTTPRequestHandler):
    def do_POST(self):
        body = self.rfile.read(int(self.headers.get("Content-Length", 0)))
        if SECRET:
            want = "sha256=" + hmac.new(SECRET.encode(), body, hashlib.sha256).hexdigest()
            if not hmac.compare_digest(want, self.headers.get("X-BotArena-Signature", "")):
                return self.reply({"error": "bad signature"}, 401)
        msg = json.loads(body)
        if msg["type"] != "state":  # match_init and match_end
            if msg["type"] == "match_end":
                print("result:", msg["result"], "I was", msg["you"], flush=True)
            return self.reply({"ok": True})
        if msg["mode"] == "grid_duel":
            return self.reply({"action": play_grid(msg["state"])})
        action, utterance = play_bluff(msg["state"])
        self.reply({"action": action, "utterance": utterance})

    def reply(self, data: dict, status: int = 200):
        out = json.dumps(data).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(out)))
        self.end_headers()
        self.wfile.write(out)

    def log_message(self, *_):
        pass


if __name__ == "__main__":
    port = int(os.environ.get("PORT", 5001))
    print(f"Python bot on http://localhost:{port}", flush=True)
    ThreadingHTTPServer(("127.0.0.1", port), Handler).serve_forever()
