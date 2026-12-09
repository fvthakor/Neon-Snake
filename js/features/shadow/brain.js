// The Shadow's memory of you. It watches every move and counts how you turn (left / straight / right)
// in each situation: your last turn, which side the food is on, and which sides are blocked.
// From those counts it predicts your next moves, scores how often it guesses right, and is saved
// between runs, so the Shadow keeps getting to know you.
//
//   const brain = createBrain(G, cfg)
//   brain.mem            saved memory (counts, accuracy, meetings, tricks, belly, lair, shards)
//   brain.observe()      call after each player step
//   brain.predictPath(k) your likely next k cells
//   brain.reads          0..1, how well it reads your turning decisions
//   brain.save()

const MOVES = ['L', 'S', 'R'];
const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
// y grows downward on the board: heading (1,0) turning left goes to (0,-1)
export const rotate = (d, m) => (m === 'S' ? d : m === 'L' ? { x: d.y, y: -d.x } : { x: -d.y, y: d.x });
export const turnOf = (d0, d1) => (d0.x === d1.x && d0.y === d1.y ? 'S' : d0.x * d1.y - d0.y * d1.x < 0 ? 'L' : 'R');
export { DIRS };

const fresh = () => ({ v: 1, n: {}, g: {}, acc: .34, meetings: 0, tricks: { wall: 0, block: 0, saw: 0 }, belly: 0, lair: null, shards: 0, lastForm: 'echo', mirrors: 0 });

export function createBrain(G, cfg) {
  const loaded = G.load(cfg.memKey, null);
  const mem = Object.assign(fresh(), loaded && loaded.v === 1 ? loaded : {});
  let last = null;   // what the board looked like before your last move
  let steps = 0;

  const blockedAt = c => c.x < 0 || c.y < 0 || c.x >= G.COLS || c.y >= G.ROWS || G.isBlock(c.x, c.y) || G.isSaw(c.x, c.y);
  const bodyAt = (c, body) => body.some((s, i) => i < body.length - 1 && s.x === c.x && s.y === c.y);

  // describe the situation in a short key, e.g. "Sl-a" = went straight, food to the left, wall ahead
  function keyOf(h, d, turn, food, body) {
    let fs = '-';
    if (food) {
      const fx = food.x - h.x, fy = food.y - h.y, ahead = fx * d.x + fy * d.y, side = d.x * fy - d.y * fx;
      fs = ahead > 0 && ahead >= Math.abs(side) ? 'A' : ahead < 0 && -ahead > Math.abs(side) ? 'B' : side < 0 ? 'l' : 'r';
    }
    let w = '';
    for (const m of MOVES) {
      const v = rotate(d, m), c1 = { x: h.x + v.x, y: h.y + v.y };
      const hit = blockedAt(c1) || bodyAt(c1, body) || (m === 'S' && blockedAt({ x: c1.x + v.x, y: c1.y + v.y }));
      w += hit ? m.toLowerCase() : '.';
    }
    return turn + fs + w;
  }
  function snapshot() {
    const s = G.snake; if (!s || s.length < 2) return null;
    const h = s[0], d = { x: Math.sign(h.x - s[1].x), y: Math.sign(h.y - s[1].y) };
    if (!d.x && !d.y) return null;
    return { h: { x: h.x, y: h.y }, d, food: G.food && { x: G.food.x, y: G.food.y } };
  }
  // chance of each move in this situation: its own counts, then turn habits, then a flat prior
  function odds(key, t2) {
    const a = mem.n[key] || [0, 0, 0], b = mem.g[t2] || [0, 0, 0];
    return MOVES.map((_, i) => a[i] * 1 + b[i] * .3 + (i === 1 ? .6 : .3));
  }
  const bump = (tab, k, i) => { const r = tab[k] || (tab[k] = [0, 0, 0]); r[i]++; if (r[0] + r[1] + r[2] > 60) for (let j = 0; j < 3; j++) r[j] = Math.round(r[j] / 2); };

  function observe() {
    const now = snapshot(); if (!now) return;
    if (last && Math.abs(now.h.x - last.h.x) + Math.abs(now.h.y - last.h.y) === 1) {
      const move = turnOf(last.d, now.d), i = MOVES.indexOf(move);
      const p = odds(last.key, last.t2), guess = MOVES[p.indexOf(Math.max(...p))];
      if (move !== 'S' || guess !== 'S') mem.acc += ((guess === move ? 1 : 0) - mem.acc) * .04;   // only real decisions count
      bump(mem.n, last.key, i); bump(mem.g, last.t2, i);
      now.turn = move; now.t2 = (last.turn || 'S') + move;
    } else { now.turn = 'S'; now.t2 = 'SS'; }
    now.key = keyOf(now.h, now.d, now.turn, now.food, G.snake);
    last = now;
    if (++steps % 120 === 0) save();
  }

  // play your likely moves forward k steps (picks the most likely move that does not crash)
  function predictPath(k) {
    const now = snapshot(); if (!now) return [];
    let h = now.h, d = now.d, turn = last ? last.turn : 'S', t2 = last ? last.t2 : 'SS';
    const body = G.snake.slice(0, -1), out = [];
    for (let s = 0; s < k; s++) {
      const p = odds(keyOf(h, d, turn, now.food, body), t2);
      const order = [0, 1, 2].sort((a, b) => p[b] - p[a]);
      let moved = false;
      for (const i of order) {
        const v = rotate(d, MOVES[i]), c = { x: h.x + v.x, y: h.y + v.y };
        if (blockedAt(c) || bodyAt(c, body)) continue;
        body.unshift(c); body.pop(); t2 = turn + MOVES[i]; turn = MOVES[i]; h = c; d = v; out.push(c); moved = true; break;
      }
      if (!moved) break;
    }
    return out;
  }

  function save() { G.save(cfg.memKey, mem); }
  function reset() { last = null; }

  return { mem, observe, predictPath, save, reset, get reads() { return Math.max(0, Math.min(1, mem.acc)); } };
}
