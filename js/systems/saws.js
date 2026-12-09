// Saws: spinning blades that patrol back and forth along a row or column and bounce off anything in the way.
// They move a little slower than the snake. Each has a pulsing red warning ring on the ground.
//
//   const saw = createSaws({ THREE, scene, wx, wz, isBlock, occupied, head, period, get COLS(), get ROWS() });
//     occupied(x, y) -> true if the snake or a pickup is on that cell (saws bounce off them)
//     head() -> the snake's head cell (new saws keep away from it), period() -> ms per saw step
//   saw.reset(n) · saw.add() · saw.isSaw(x, y) · saw.list · saw.update(dtMs) · saw.draw(dt, now, show, spinning)
//   saw.setDark(on): dark gunmetal blade for bright ground (snow)
export const SAW_COLOR = 0xc9d3dc;   // steel blade, red hub: reads as danger, never as food
const SAW_DARK = 0x343b48;

export function createSaws(ctx, { max = 8 } = {}) {
  const { THREE, scene } = ctx;
  let list = [], acc = 0;   // [{x, y, dx, dy, px, py}]

  // ---------- look: a pool of blade models, reused as saws come and go ----------
  const bladeMat = new THREE.MeshBasicMaterial({ color: SAW_COLOR });
  const ringMat = new THREE.MeshBasicMaterial({ color: 0xff2d2d, transparent: true, opacity: .6, depthWrite: false });
  const ringGeo = new THREE.RingGeometry(.44, .54, 32).rotateX(-Math.PI / 2);
  const pool = Array.from({ length: max }, () => {
    const g = new THREE.Group(); g.visible = false; scene.add(g);
    const spin = new THREE.Group(); g.add(spin); g.userData.spin = spin;
    const hubMat = new THREE.MeshBasicMaterial({ color: 0xff2d2d });
    const ring = new THREE.Mesh(ringGeo, ringMat); ring.position.y = .015; ring.renderOrder = 1; g.add(ring);
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(.3, .3, .14, 24), bladeMat); disc.position.y = .2; spin.add(disc);
    for (let i = 0; i < 8; i++) {   // teeth
      const a = i / 8 * Math.PI * 2, t = new THREE.Mesh(new THREE.ConeGeometry(.09, .2, 3), bladeMat);
      t.rotation.z = -Math.PI / 2; t.rotation.y = -a; t.position.set(Math.cos(a) * .36, .2, Math.sin(a) * .36); spin.add(t);
    }
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(.11, .11, .16, 16), hubMat); hub.position.y = .22; spin.add(hub);
    const slot = new THREE.Mesh(new THREE.BoxGeometry(.4, .17, .06), hubMat); slot.position.y = .22; spin.add(slot);
    return g;
  });

  // ---------- rules ----------
  const isSaw = (x, y) => list.some(w => w.x === x && w.y === y);
  // a saw may enter a cell only if it is on the board (below the top 2 rows) and empty
  const free = (x, y) => !(x < 0 || y < 2 || x >= ctx.COLS || y >= ctx.ROWS || ctx.isBlock(x, y) || isSaw(x, y) || ctx.occupied(x, y));
  function add() {
    const h = ctx.head();
    for (let tries = 0; tries < 300; tries++) {
      const x = Math.random() * ctx.COLS | 0, y = 2 + (Math.random() * (ctx.ROWS - 2) | 0);
      if (!free(x, y) || Math.abs(x - h.x) + Math.abs(y - h.y) < 7 || Math.abs(x - h.x) <= 1) continue;   // never near the start lane
      const [dx, dy] = Math.random() < .5 ? [1, 0] : [0, 1];
      let room = 0; for (const s of [1, -1]) for (let k = 1; k <= 2; k++) if (free(x + dx * s * k, y + dy * s * k)) room++;
      if (room < 3) continue;   // needs space to patrol
      list.push({ x, y, dx, dy, px: x, py: y }); return true;
    }
    return false;
  }
  function step() {
    for (const w of list) {
      w.px = w.x; w.py = w.y;
      if (!free(w.x + w.dx, w.y + w.dy)) { w.dx = -w.dx; w.dy = -w.dy; }   // bounce
      if (free(w.x + w.dx, w.y + w.dy)) { w.x += w.dx; w.y += w.dy; }
    }
  }
  function reset(n = 0) { list = []; acc = 0; for (let i = 0; i < n; i++) add(); }
  function update(dtMs) { acc += dtMs; while (acc >= ctx.period()) { acc -= ctx.period(); step(); } }
  function draw(dt, now, show, spinning) {
    const st = Math.min(1, acc / ctx.period()), se = st * st * (3 - 2 * st);   // eased slide between cells
    pool.forEach((g, i) => {
      const w = list[i]; g.visible = show && !!w; if (!g.visible) return;
      g.position.set(ctx.wx(w.px + (w.x - w.px) * se), 0, ctx.wz(w.py + (w.y - w.py) * se));
      if (spinning) g.userData.spin.rotation.y -= dt * 9;
    });
    ringMat.opacity = .45 + .3 * Math.sin(now * .008);   // pulses so saws stand out on any ground
  }
  const setDark = on => bladeMat.color.setHex(on ? SAW_DARK : SAW_COLOR);

  return { get list() { return list; }, reset, add, step, update, draw, isSaw, setDark, pool };
}
