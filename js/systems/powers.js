// Power-ups: Shield (survive one crash), Slow-mo (longer steps), Magnet (pulls food, gold and coins in).
// One power-up can lie on the board at a time; it appears every few foods and vanishes after 9 seconds.
// Add a power: one entry in POWERS + an icon branch in powerTexture + its effect in take()/tick().
//
//   const power = createPowers({ THREE, scene, wx, wz, freeCell, shock, burst, popup, toast, addTrauma,
//                                get sfx(), dir: () => dir, pullItems: () => [food, bonus, coinItem],
//                                canPullTo: (item, x, y) => true if that cell is free for the item,
//                                onTake: kind => {} });
//   live state: power.pw (pickup on board or null) · power.shield · power.slow · power.magnet (seconds left)
//   power.reset() · power.spawn(kind?) · power.take(kind, x, y) · power.at(x, y) · power.onStep(head, eaten)
//   power.drop(kind) · power.active() · power.tick(dt) · power.hudTags() · power.drawRings(hp, girth, now, playing) · power.drawPickup(now, show)
export const POWERS = {
  shield: { label: 'Shield', color: 0x29c8ff, css: '#29c8ff' },
  slow:   { label: 'Slow-mo', color: 0xb46bff, css: '#b46bff', secs: 6 },
  magnet: { label: 'Magnet', color: 0xff9a2a, css: '#ff9a2a', secs: 8 },
};
export const POWER_RULES = { life: 9, blinkAt: 2.5, everyFoods: 4, atFood: 2, magnetReach: 7, magnetSpeed: 2 };

// flat icon drawn on a canvas: coloured coin with a white symbol
function powerTexture(THREE, kind) {
  const cv = document.createElement('canvas'); cv.width = cv.height = 128;
  const g = cv.getContext('2d'), P = POWERS[kind];
  g.fillStyle = P.css; g.beginPath(); g.arc(64, 64, 60, 0, Math.PI * 2); g.fill();
  g.fillStyle = g.strokeStyle = '#fff'; g.lineCap = g.lineJoin = 'round';
  if (kind === 'shield') {
    g.beginPath(); g.moveTo(64, 24); g.lineTo(96, 36); g.quadraticCurveTo(96, 86, 64, 104); g.quadraticCurveTo(32, 86, 32, 36); g.closePath(); g.fill();
    g.fillStyle = P.css; g.beginPath(); g.moveTo(64, 40); g.lineTo(82, 47); g.quadraticCurveTo(82, 78, 64, 89); g.closePath(); g.fill();
  } else if (kind === 'slow') {
    g.lineWidth = 9; g.beginPath(); g.arc(64, 66, 36, 0, Math.PI * 2); g.stroke();
    g.beginPath(); g.moveTo(64, 66); g.lineTo(64, 42); g.moveTo(64, 66); g.lineTo(81, 76); g.stroke();
    g.fillRect(54, 18, 20, 9);
  } else {
    g.lineWidth = 20; g.lineCap = 'butt'; g.beginPath(); g.arc(64, 56, 26, Math.PI, 0, true); g.stroke();
    g.beginPath(); g.moveTo(38, 56); g.lineTo(38, 76); g.moveTo(90, 56); g.lineTo(90, 76); g.stroke();
    g.fillStyle = '#7a3a00'; g.fillRect(28, 80, 20, 16); g.fillRect(80, 80, 20, 16);
    g.fillStyle = '#fff'; g.fillRect(28, 80, 20, 5); g.fillRect(80, 80, 20, 5);
  }
  const tx = new THREE.CanvasTexture(cv); tx.colorSpace = THREE.SRGBColorSpace; tx.anisotropy = 4; return tx;
}

export function createPowers(ctx, rules = POWER_RULES) {
  const { THREE, scene, wx, wz } = ctx;
  const S = { pw: null, shield: false, slow: 0, magnet: 0, lastAt: 0 };

  // ---------- look ----------
  const tex = Object.fromEntries(Object.keys(POWERS).map(k => [k, powerTexture(THREE, k)]));
  const pick = new THREE.Group(); pick.visible = false; scene.add(pick);   // the pickup on the board
  const icon = new THREE.Mesh(new THREE.PlaneGeometry(.86, .86), new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false }));
  icon.rotation.x = -Math.PI / 2; icon.position.y = .3; pick.add(icon);
  const pickRing = new THREE.Mesh(new THREE.TorusGeometry(.52, .03, 10, 64), new THREE.MeshBasicMaterial({ transparent: true }));
  pickRing.rotation.x = Math.PI / 2; pickRing.position.y = .03; pick.add(pickRing);
  // shield bubble and magnet field drawn around the head
  const shieldRing = new THREE.Mesh(new THREE.TorusGeometry(.56, .045, 10, 48), new THREE.MeshBasicMaterial({ color: POWERS.shield.color, transparent: true }));
  shieldRing.rotation.x = Math.PI / 2; shieldRing.visible = false; scene.add(shieldRing);
  const magnetRing = new THREE.Mesh(new THREE.RingGeometry(1.0, 1.06, 64), new THREE.MeshBasicMaterial({ color: POWERS.magnet.color, transparent: true, opacity: .35, depthWrite: false }));
  magnetRing.rotation.x = -Math.PI / 2; magnetRing.visible = false; scene.add(magnetRing);

  // ---------- rules ----------
  function reset() { S.pw = null; S.shield = false; S.slow = 0; S.magnet = 0; S.lastAt = 0; }
  const at = (x, y) => !!S.pw && S.pw.x === x && S.pw.y === y;
  function spawn(kind) {
    const keys = Object.keys(POWERS);
    kind = kind || keys[Math.random() * keys.length | 0];
    if (kind === 'shield' && S.shield) kind = Math.random() < .5 ? 'slow' : 'magnet';   // no second shield while one is up
    S.pw = { ...ctx.freeCell(), kind, t: rules.life };
    icon.material.map = tex[kind]; icon.material.needsUpdate = true;
    pickRing.material.color.setHex(POWERS[kind].color);
    ctx.shock(wx(S.pw.x), wz(S.pw.y), POWERS[kind].color);
  }
  function take(kind, x, y) {
    const P = POWERS[kind], sfx = ctx.sfx;
    if (kind === 'shield') { S.shield = true; sfx.shieldUp(); }
    if (kind === 'slow') { S.slow = P.secs; sfx.slowmo(); }
    if (kind === 'magnet') { S.magnet = P.secs; sfx.magnet(); }
    ctx.toast(P.label + (P.secs ? ' · ' + P.secs + 's' : ' · survive one crash'));
    ctx.popup(wx(x), wz(y), P.label.toUpperCase(), P.css, 1.2);
    ctx.burst(wx(x), .4, wz(y), 30, 4, P.color); ctx.shock(wx(x), wz(y), P.color); ctx.addTrauma(.25);
  }
  // magnet: an item within reach slides one cell toward the cell right in front of the head
  function pullToward(item, h) {
    const d0 = ctx.dir(), tx = h.x + d0.x, ty = h.y + d0.y, dx = tx - item.x, dy = ty - item.y, d = Math.abs(dx) + Math.abs(dy);
    if (d === 0 || d > rules.magnetReach) return;
    // line up sideways first (so the snake can't slide past), then along the snake's path
    const moves = d0.x ? [[0, Math.sign(dy)], [Math.sign(dx), 0]] : [[Math.sign(dx), 0], [0, Math.sign(dy)]];
    for (const [mx, my] of moves) {
      if (!mx && !my) continue;
      const nx = item.x + mx, ny = item.y + my;
      if (!ctx.canPullTo(item, nx, ny) || at(nx, ny)) continue;
      item.x = nx; item.y = ny; return;
    }
  }
  // after the snake moved: pick up, maybe drop a new power-up, magnet pulls
  function onStep(h, eaten) {
    if (at(h.x, h.y)) { const k = S.pw.kind; S.pw = null; take(k, h.x, h.y); ctx.onTake?.(k); }
    if (!S.pw && eaten > 0 && eaten % rules.everyFoods === rules.atFood && S.lastAt !== eaten) { S.lastAt = eaten; spawn(); }
    if (S.magnet > 0) for (let k = 0; k < rules.magnetSpeed; k++) for (const it of ctx.pullItems()) if (it) pullToward(it, h);
  }
  function tick(dt) {
    const sfx = ctx.sfx;
    if (S.slow > 0 && (S.slow -= dt) <= 0) { sfx.powerEnd(); ctx.toast('Slow-mo over'); }
    if (S.magnet > 0 && (S.magnet -= dt) <= 0) { sfx.powerEnd(); ctx.toast('Magnet over'); }
    if (S.pw && (S.pw.t -= dt) <= 0) { ctx.burst(wx(S.pw.x), .3, wz(S.pw.y), 12, 2, POWERS[S.pw.kind].color); S.pw = null; }
  }
  // remove an active power (e.g. stolen by an enemy)
  function drop(kind) { if (kind === 'shield') S.shield = false; else if (kind === 'slow') S.slow = 0; else if (kind === 'magnet') S.magnet = 0; }
  const active = () => (S.shield ? 'shield' : S.magnet > 0 ? 'magnet' : S.slow > 0 ? 'slow' : null);
  const hudTags = () => [S.shield && 'Shield', S.slow > 0 && 'Slow-mo ' + Math.ceil(S.slow) + 's', S.magnet > 0 && 'Magnet ' + Math.ceil(S.magnet) + 's'];

  // ---------- drawing ----------
  function drawRings(hp, girth, now, playing) {
    shieldRing.visible = S.shield && playing;
    if (shieldRing.visible) { shieldRing.position.set(hp.x, .3, hp.z); shieldRing.scale.setScalar(Math.max(1, girth / .23) * (1 + .08 * Math.sin(now * .008))); shieldRing.material.opacity = .65 + .3 * Math.sin(now * .008); }
    magnetRing.visible = S.magnet > 0 && playing;
    if (magnetRing.visible) { const k = (now / 700) % 1; magnetRing.position.set(hp.x, .02, hp.z); magnetRing.scale.setScalar(5.5 - k * 4.5); magnetRing.material.opacity = (S.magnet < 2 && Math.floor(now / 150) % 2 ? .1 : .35) * k; }
  }
  function drawPickup(now, show) {
    pick.visible = !!S.pw && show;
    if (!S.pw) return;
    pick.position.set(wx(S.pw.x), Math.sin(now * .005) * .05, wz(S.pw.y));
    icon.scale.setScalar(.9 + .08 * Math.sin(now * .006));
    pickRing.scale.setScalar(1 + ((now / 800) % 1) * .5);
    const blink = S.pw.t < rules.blinkAt && Math.floor(now / 120) % 2; icon.material.opacity = blink ? .25 : 1; pickRing.material.opacity = blink ? .2 : .9;
  }

  return {
    get pw() { return S.pw; }, get shield() { return S.shield; }, set shield(v) { S.shield = v; },
    get slow() { return S.slow; }, get magnet() { return S.magnet; },
    reset, spawn, take, at, onStep, tick, hudTags, drawRings, drawPickup, rules, drop, active,
  };
}
