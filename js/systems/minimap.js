// Minimap: the whole board in the bottom-right corner, shown in the 3D Close view, so food, power-ups,
// coins and saws out of camera view are never lost. Symbols per item, countdown rings, active-power badges.
// Feature modules can draw on it through bus event 'minimap' (see js/core/events.js).
//
//   const minimap = createMinimap({ THREE, bus, SKINS, POWERS, FOODS, insets, mpSkin, read: () => ({ ...live game values }) });
//   minimap.draw(k, dt, ox, oz)   // every frame; k = follow-camera blend 0..1, ox/oz = camera shake offset
export function createMinimap(ctx) {
  const { THREE, bus, SKINS, POWERS, FOODS, insets, mpSkin } = ctx;
  const canvas = document.createElement('canvas'); canvas.id = 'miniMap'; canvas.setAttribute('aria-hidden', 'true'); document.body.appendChild(canvas);
  const style = document.createElement('style');
  style.textContent = `#miniMap{position:fixed;top:auto;left:auto;width:auto;height:auto;right:calc(12px + env(safe-area-inset-right));bottom:calc(12px + env(safe-area-inset-bottom));z-index:2;pointer-events:none;border-radius:10px;background:rgba(4,10,6,.78);border:1px solid rgba(92,242,31,.35);box-shadow:0 4px 18px rgba(0,0,0,.45);opacity:0;transition:opacity .3s}
    #miniMap.on{opacity:1}`;
  document.head.appendChild(style);

  // minimap (3D Close only): whole board in the bottom-right corner, so food, power-ups, coins and saws
  // out of camera view are never lost. The light box shows what the camera can see.
  const mm = { el: canvas, g: null, cw: 0, ch: 0, dpr: 1, cell: 0, on: false, t: 0 };
  const mmRay = new THREE.Vector3();
  const mmCol = K => '#' + (K.head ?? 0x5cf21f).toString(16).padStart(6, '0');
  // minimap symbols, drawn at (cx, cy) with radius r
  function mmIcon(g, kind, cx, cy, r, col) {
    const circ = (c, rr = r) => { g.fillStyle = c; g.beginPath(); g.arc(cx, cy, rr, 0, 7); g.fill(); };
    g.lineCap = g.lineJoin = 'round';
    if (kind === 'coin') {
      circ('#b8860b'); circ('#ffc21a', r * .82);
      g.fillStyle = '#5a3a00'; g.font = `900 ${Math.round(r * 1.45)}px system-ui,sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText('$', cx, cy + r * .06);
    } else if (kind === 'magnet') {
      circ(POWERS.magnet.css);
      g.strokeStyle = '#fff'; g.lineWidth = r * .34; g.lineCap = 'butt';
      g.beginPath(); g.moveTo(cx - r * .42, cy - r * .5); g.lineTo(cx - r * .42, cy); g.arc(cx, cy, r * .42, Math.PI, 0, true); g.lineTo(cx + r * .42, cy - r * .5); g.stroke();
      g.fillStyle = '#d42a2a'; g.fillRect(cx - r * .59, cy - r * .62, r * .34, r * .26); g.fillRect(cx + r * .25, cy - r * .62, r * .34, r * .26);
    } else if (kind === 'shield') {
      circ(POWERS.shield.css); g.fillStyle = '#fff';
      g.beginPath(); g.moveTo(cx, cy - r * .6); g.lineTo(cx + r * .48, cy - r * .38); g.quadraticCurveTo(cx + r * .45, cy + r * .35, cx, cy + r * .62);
      g.quadraticCurveTo(cx - r * .45, cy + r * .35, cx - r * .48, cy - r * .38); g.closePath(); g.fill();
    } else if (kind === 'slow') {
      circ(POWERS.slow.css); g.strokeStyle = '#fff'; g.lineWidth = Math.max(1, r * .16);
      g.beginPath(); g.arc(cx, cy, r * .55, 0, 7); g.stroke();
      g.beginPath(); g.moveTo(cx, cy - r * .36); g.lineTo(cx, cy); g.lineTo(cx + r * .28, cy + r * .14); g.stroke();
    } else if (kind === 'gem') {
      g.fillStyle = '#ffc21a'; g.strokeStyle = '#fff'; g.lineWidth = Math.max(1, r * .14);
      g.beginPath(); g.moveTo(cx, cy - r); g.lineTo(cx + r * .8, cy - r * .15); g.lineTo(cx, cy + r); g.lineTo(cx - r * .8, cy - r * .15); g.closePath(); g.fill(); g.stroke();
      g.beginPath(); g.moveTo(cx - r * .8, cy - r * .15); g.lineTo(cx + r * .8, cy - r * .15); g.stroke();
    } else if (kind === 'food') {
      circ(col, r * .85);
      g.fillStyle = '#3fcf2a'; g.beginPath(); g.ellipse(cx + r * .3, cy - r * .78, r * .38, r * .18, -.6, 0, 7); g.fill();
      g.fillStyle = 'rgba(255,255,255,.7)'; g.beginPath(); g.arc(cx - r * .3, cy - r * .28, r * .2, 0, 7); g.fill();
    } else if (kind === 'saw') {
      g.fillStyle = '#c9d3dc'; g.beginPath();
      for (let i = 0; i < 16; i++) { const a = i / 16 * Math.PI * 2 + performance.now() / 300, rr = i % 2 ? r * .62 : r; g.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr); }
      g.closePath(); g.fill(); circ('#e8202a', r * .3);
    }
  }
  // countdown ring around a pickup: full when it appears, empty when it is about to vanish
  function mmRing(g, cx, cy, r, frac) {
    const low = frac < .25;
    if (low && Math.floor(performance.now() / 180) % 2) return;
    g.strokeStyle = low ? '#ff5a5a' : 'rgba(255,255,255,.85)'; g.lineWidth = 1.6; g.lineCap = 'round';
    g.beginPath(); g.arc(cx, cy, r + 2.2, -Math.PI / 2, -Math.PI / 2 + Math.max(0, Math.min(1, frac)) * Math.PI * 2); g.stroke();
  }
  function miniMap(k, dt, ox = 0, oz = 0) {
    const el = mm.el;
    const { state, COLS, ROWS, camera, persp, blocks, saws, food, foodKind, coinItem, bonus, pw, snake, skin, mp, shieldOn, slowMoT, magnetT } = ctx.read();
    const want = k > .5 && (state === 'play' || state === 'paused' || state === 'resuming' || state === 'dying' || state === 'mp');
    if (want !== mm.on) { mm.on = want; el.classList.toggle('on', want); }
    if (!want) return;
    if ((mm.t += dt) < 1 / 30) return; mm.t = 0;   // 30 fps is plenty for a map
    // active power-ups get a strip of badges (symbol + seconds left) above the board
    const act = state === 'mp' ? [] : [shieldOn && ['shield', 'ON'], slowMoT > 0 && ['slow', Math.ceil(slowMoT) + 's'], magnetT > 0 && ['magnet', Math.ceil(magnetT) + 's']].filter(Boolean);
    const hdr = act.length ? 22 : 0;
    // size: about 30% of the short side, shaped like the board; above the touch pad, left of it in landscape
    const I = insets(), small = Math.min(innerWidth, innerHeight);
    const cell = Math.max(4, Math.min(9, Math.floor(small * (small < 500 ? .36 : .26) / Math.max(COLS, ROWS))));
    const cw = COLS * cell + 8, ch = ROWS * cell + 8 + hdr, dpr = Math.min(devicePixelRatio || 1, 2);
    if (cw !== mm.cw || ch !== mm.ch || dpr !== mm.dpr) {
      mm.cw = cw; mm.ch = ch; mm.dpr = dpr; mm.cell = cell;
      el.width = cw * dpr; el.height = ch * dpr; el.style.width = cw + 'px'; el.style.height = ch + 'px';
      mm.g = el.getContext('2d');
    }
    el.style.bottom = `calc(${(I.bottom ? I.bottom : 0) + 12}px + env(safe-area-inset-bottom))`;
    el.style.right = `calc(${I.right + 12}px + env(safe-area-inset-right))`;
    const g = mm.g; g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, cw, ch);
    const T = 4 + hdr, X = x => 4 + x * cell, Y = y => T + y * cell, c2 = cell / 2;
    const CX = x => X(x) + c2, CY = y => Y(y) + c2, R = Math.max(6, cell * 1.2);
    // badges
    if (hdr) {
      let bx = 6; g.font = '800 11px system-ui,sans-serif'; g.textAlign = 'left'; g.textBaseline = 'middle';
      const low = { slow: slowMoT, magnet: magnetT };
      for (const [kind, txt] of act) {
        mmIcon(g, kind, bx + 7, 12, 7);
        const warn = low[kind] !== undefined && low[kind] < 2 && Math.floor(performance.now() / 180) % 2;
        g.fillStyle = warn ? '#ff5a5a' : '#e9ffe0'; g.fillText(txt, bx + 17, 12.5);
        bx += 22 + g.measureText(txt).width + 6;
      }
    }
    // board
    g.fillStyle = 'rgba(92,242,31,.06)'; g.fillRect(4, T, COLS * cell, ROWS * cell);
    g.save(); g.beginPath(); g.rect(4, T, COLS * cell, ROWS * cell); g.clip();
    // camera view: where the 4 screen corners hit the floor
    if (camera === persp) {
      g.beginPath();
      [[-1, 1], [1, 1], [1, -1], [-1, -1]].forEach(([nx, ny], i) => {
        mmRay.set(nx, ny, .5).unproject(persp).sub(persp.position);
        const t = mmRay.y < -1e-4 ? -persp.position.y / mmRay.y : 200;
        const px = 4 + (persp.position.x + mmRay.x * t - ox + COLS / 2) * cell, py = T + (persp.position.z + mmRay.z * t - oz + ROWS / 2) * cell;
        i ? g.lineTo(px, py) : g.moveTo(px, py);
      });
      g.closePath(); g.fillStyle = 'rgba(233,255,224,.08)'; g.fill(); g.strokeStyle = 'rgba(233,255,224,.35)'; g.lineWidth = 1; g.stroke();
    }
    // walls
    g.fillStyle = 'rgba(190,205,190,.75)';
    for (const b of blocks) g.fillRect(X(b.x), Y(b.y), cell, cell);
    // snake bodies
    const snakes = state === 'mp' && mp.snakes ? mp.snakes.map((S, i) => S.alive && { body: S.body, col: mmCol(SKINS[mpSkin(i)]), me: S.id === mp.myId }).filter(Boolean)
      : snake ? [{ body: snake, col: mmCol(skin), me: true }] : [];
    for (const S of snakes) {
      g.fillStyle = S.col; g.globalAlpha = S.me ? 1 : .8;
      for (let i = S.body.length - 1; i > 0; i--) g.fillRect(X(S.body[i].x) + 1, Y(S.body[i].y) + 1, cell - 2, cell - 2);
    }
    g.globalAlpha = 1;
    // hazards and pickups, each with its own symbol
    for (const w of saws) mmIcon(g, 'saw', CX(w.x), CY(w.y), R * .85);
    if (food) mmIcon(g, 'food', CX(food.x), CY(food.y), R, '#' + new THREE.Color(FOODS[foodKind].c[0]).getHexString());
    if (coinItem) { mmIcon(g, 'coin', CX(coinItem.x), CY(coinItem.y), R * .9); mmRing(g, CX(coinItem.x), CY(coinItem.y), R * .9, coinItem.t / 8); }
    if (bonus) { mmIcon(g, 'gem', CX(bonus.x), CY(bonus.y), R); if (bonus.t != null) mmRing(g, CX(bonus.x), CY(bonus.y), R, bonus.t / 7); }
    if (pw) { mmIcon(g, pw.kind, CX(pw.x), CY(pw.y), R); mmRing(g, CX(pw.x), CY(pw.y), R, pw.t / 9); }
    // features can draw on the map too (e.g. the Shadow Snake)
    bus.emit('minimap', { g, X, Y, CX, CY, cell, c2, snake(body, col, headCol) {
      g.fillStyle = col; g.globalAlpha = .85;
      for (let i = body.length - 1; i > 0; i--) g.fillRect(X(body[i].x) + 1, Y(body[i].y) + 1, cell - 2, cell - 2);
      g.globalAlpha = 1; g.fillStyle = headCol; g.beginPath(); g.arc(CX(body[0].x), CY(body[0].y), c2 * 1.15, 0, 7); g.fill();
    } });
    // heads on top: yours is white with a ring
    for (const S of snakes) {
      if (!S.body.length) continue;
      const hx = CX(S.body[0].x), hy = CY(S.body[0].y);
      g.fillStyle = S.me ? '#fff' : S.col; g.beginPath(); g.arc(hx, hy, c2 * 1.15, 0, 7); g.fill();
      if (S.me) { g.strokeStyle = S.col; g.lineWidth = 1.5; g.stroke(); }
    }
    g.restore();
  }

  return { draw: miniMap, el: canvas };
}
