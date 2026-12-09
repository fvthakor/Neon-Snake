// Everything you see and hear of the Shadow: its bodies (two, for the Nemesis split), stolen coins glowing
// inside it, footprints before it rises, the screen mood and its sounds.

export const EYES = { hunt: 0xff2448, calm: 0x4ad8ff, prey: 0xffd23a };
export const UI = { ink: '#c9a6ff', map: '#8a5ac8', fx: 0x8a4aff, smoke: 0x3a1a5a, gold: 0xffc83a };

export function createLook(G) {
  const { THREE } = G;

  // ---------- bodies: reused snake views, see-through, glowing eyes ----------
  function makeBody() {
    const view = G.makeView();
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, transparent: true, opacity: .82, roughness: .35, emissive: 0x2a0838, emissiveIntensity: .7 });
    const eyeMat = new THREE.MeshBasicMaterial({ color: EYES.hunt });
    view.mesh.material = mat;
    view.hmat.emissive = new THREE.Color(0x1a0628); view.hmat.transparent = true;
    for (const e of view.head.userData.eyes) e.children[0].material = eyeMat;
    view.head.userData.real.traverse(o => { if (o.isMesh && o.material === G.eyeMatReal) o.material = eyeMat; });
    const B = { view, mat, eyeMat, opacity: .82, smokeT: 0 };
    B.hide = () => { view.mesh.visible = view.head.visible = false; };
    B.hide();
    return B;
  }
  const bodies = [makeBody(), makeBody()];
  function paint(B, form) {
    const c = form.col;
    B.view.C.A.setHex(c.a); B.view.C.B.setHex(c.b); B.view.C.BELLY.setHex(c.belly); B.view.hmat.color.setHex(c.head);
    B.opacity = form.opacity;
  }

  // draws one shade: body between steps, head, eyes, smoke
  function draw(B, s, t, now, dt) {
    const a = B.opacity * s.fade; B.mat.opacity = a; B.view.hmat.opacity = Math.min(1, a + .1);
    B.view.mesh.visible = B.view.head.visible = true;
    const gr = B.view.girth * (G.is3d() ? 1.22 : 1);
    const hp = G.buildBody(B.view.B, s.body, s.prev, s.leaving || s.role === 'calm' ? 1 : t, now, gr, s.steps + 100, B.view.K, B.view.C);
    if (!hp) return null;
    const b0 = s.body[0], b1 = s.body[1] || b0;
    if (b0.x !== b1.x || b0.y !== b1.y) B.view.yaw = G.angLerp(B.view.yaw, Math.atan2(b0.x - b1.x, b0.y - b1.y), Math.min(1, dt * 16));
    B.view.head.scale.setScalar(.6 * gr / .23);
    B.view.head.position.set(hp.x, G.is3d() ? gr * .53 : .21, hp.z); B.view.head.rotation.y = B.view.yaw;
    G.headLook(B.view.head, G.is3d());
    const eye = s.role === 'prey' ? EYES.prey : s.role === 'calm' || s.role === 'ally' ? EYES.calm : EYES.hunt;
    B.eyeMat.color.setHex(eye).multiplyScalar(.75 + .25 * Math.sin(now * .01));
    if ((B.smokeT -= dt) <= 0 && !s.leaving) {
      B.smokeT = .12; const tl = s.body[s.body.length - 1];
      G.burst(G.wx(tl.x), .25, G.wz(tl.y), 2, .8, UI.smoke, 1);
    }
    return hp;
  }

  // ---------- stolen coins: little gold lights inside the body ----------
  const gold = new THREE.InstancedMesh(new THREE.SphereGeometry(.1, 10, 8), new THREE.MeshBasicMaterial({ color: UI.gold, transparent: true, depthTest: false }), 10);
  gold.count = 0; gold.renderOrder = 5; G.scene.add(gold);
  const m4 = new THREE.Matrix4(), v3 = new THREE.Vector3(), q = new THREE.Quaternion(), sc = new THREE.Vector3();
  function drawGold(s, coins, t, now) {
    const n = s ? Math.min(10, Math.ceil(coins / 4), s.body.length - 1) : 0; gold.count = n;
    for (let i = 0; i < n; i++) {
      const c = s.body[i + 1], p = s.prev[i + 1] || c, k = s.leaving || s.role === 'calm' ? 1 : t;
      v3.set(G.wx(p.x + (c.x - p.x) * k), G.is3d() ? .28 : .3, G.wz(p.y + (c.y - p.y) * k));
      sc.setScalar(.8 + .3 * Math.sin(now * .008 + i)); m4.compose(v3, q, sc); gold.setMatrixAt(i, m4);
    }
    gold.material.opacity = s ? s.fade : 0;
    gold.instanceMatrix.needsUpdate = true;
  }

  // ---------- footprints: dark marks leading to where it will rise ----------
  const prints = new THREE.InstancedMesh(new THREE.CircleGeometry(.16, 14).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x14061f, transparent: true, opacity: 0, depthWrite: false }), 12);
  prints.count = 0; prints.renderOrder = 1; G.scene.add(prints);
  let printCells = [];
  function setPrints(cells) { printCells = cells; }
  function drawPrints(now, show) {
    const n = show ? printCells.length : 0; prints.count = n;
    for (let i = 0; i < n; i++) {
      const c = printCells[i], side = i % 2 ? .14 : -.14;
      v3.set(G.wx(c.x) + (c.dx ? 0 : side), .02, G.wz(c.y) + (c.dx ? side : 0)); sc.set(1, 1, 1.5); m4.compose(v3, q, sc); prints.setMatrixAt(i, m4);
    }
    prints.material.opacity = .45 + .25 * Math.sin(now * .006);
    prints.instanceMatrix.needsUpdate = true;
  }

  // ---------- screen mood ----------
  const vig = document.createElement('div'); vig.id = 'shadowVig'; document.body.appendChild(vig);
  const style = document.createElement('style');
  style.textContent = `#shadowVig{position:fixed;inset:0;pointer-events:none;z-index:1;opacity:0;transition:opacity .8s;background:radial-gradient(ellipse at center,transparent 52%,rgba(36,0,58,.6))}
    body.shadow-on #shadowVig{opacity:1}
    body.shadow-warn #shadowVig{animation:shWarn .45s ease-in-out infinite alternate}
    body.shadow-calm #shadowVig{opacity:1;background:radial-gradient(ellipse at center,transparent 55%,rgba(0,60,90,.5))}
    body.shadow-mirror #shadowVig{opacity:1;background:radial-gradient(ellipse at center,transparent 50%,rgba(120,90,0,.5))}
    @keyframes shWarn{from{opacity:.1}to{opacity:.75}}
    @media (prefers-reduced-motion:reduce){body.shadow-warn #shadowVig{animation:none;opacity:.5}}`;
  document.head.appendChild(style);
  const MOODS = ['shadow-on', 'shadow-warn', 'shadow-calm', 'shadow-mirror'];
  const mood = m => { for (const k of MOODS) document.body.classList.toggle(k, k === (m && 'shadow-' + m)); };

  // ---------- sounds ----------
  const sfx = {
    warn() { G.tone(70, 1.3, 'sawtooth', .06, 52); G.tone(140, 1.1, 'sine', .04, 104, .25); },
    beat() { G.tone(58, .12, 'sine', .16, 40); G.tone(52, .14, 'sine', .12, 36, .16); },
    rise() { G.noise(.4, .18); G.tone(240, .7, 'triangle', .12, 80); G.tone(360, .6, 'sine', .07, 110, .12); },
    evolve() { G.tone(110, 1.2, 'sawtooth', .08, 55); G.tone(220, 1, 'triangle', .08, 440, .3); G.noise(.6, .12); },
    caught() { G.tone(620, .14, 'square', .09, 220); G.tone(300, .45, 'sawtooth', .1, 55, .1); },
    tricked() { G.noise(.3, .25); G.tone(200, .1, 'square', .1, 900); G.tone(900, .35, 'triangle', .12, 1800, .1); },
    leave() { G.tone(300, .5, 'sine', .05, 120); },
    calm() { G.tone(330, .8, 'sine', .06, 440); G.tone(495, .8, 'sine', .04, 660, .2); },
    page() { G.tone(660, .2, 'triangle', .06, 990); G.tone(990, .4, 'sine', .05, 1320, .15); },
    phase() { G.tone(800, .3, 'sine', .07, 200); G.noise(.2, .1); },
  };

  return { bodies, paint, draw, drawGold, setPrints, drawPrints, mood, sfx };
}
