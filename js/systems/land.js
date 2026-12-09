// 3D lands: Meadow, Desert, Swamp, Snow (3D view only; 'neon' and 2D keep the glowing grid).
// Ground is a lit material with canvas-painted tileable textures + world-space patches, walls become rocks,
// props are instanced meshes around the board. Add a land: one entry in LANDS + LAND_PROPS (+ a branch in makeLandTex).
//
//   const land = createLand({ THREE, scene, renderer, opts, MAXB, wx, wz, is3d, changed,
//                             get COLS(), get ROWS(), get blocks() });
//   land.landOn() -> current land config or false · land.applyLand(L) · land.buildLand() · land.syncRocks()
//   land.setLand(key) sets opts.land and calls ctx.changed(key) so the host re-applies the view
export function createLand(ctx) {
  const { THREE, scene, renderer, opts } = ctx;

  // ---------- 3D land: real ground, rock walls and plants (3D view only; 2D keeps the neon grid) ----------
  // Everything is made in code: ground textures are painted on canvases from tileable noise, props are small
  // instanced meshes. Tall props never stand between the camera (south) and the board.
  const LANDS = {
    meadow: { label: 'Meadow', fog: 0xb4cdc4, sun: 0xfff0d2, sunI: 2.5, hemiS: 0xd2e8ff, hemiG: 0x40562a, hemiI: 1.0, amb: .42,
              rock: 0x8a8a80, cap: 0x5d8a36, capAmt: .6, line: 0x22361a, bump: 2.4, patch: 0x5c4a30, patchAmt: .75, patchRough: .95 },
    desert: { label: 'Desert', fog: 0xe8d2a6, sun: 0xffe4b8, sunI: 2.7, hemiS: 0xfff2d8, hemiG: 0x8a6030, hemiI: 1.0, amb: .42,
              rock: 0xb06a40, cap: 0xd9a066, capAmt: .45, line: 0x7a5530, bump: 2.2, patch: 0xb07c4a, patchAmt: .55, patchRough: .95 },
    swamp:  { label: 'Swamp', fog: 0x627262, sun: 0xe4ebcc, sunI: 2.0, hemiS: 0xaec4a4, hemiG: 0x1e2a18, hemiI: 1.1, amb: .5,
              rock: 0x5a5646, cap: 0x4e7a2c, capAmt: .75, line: 0x101a0c, bump: 2.0, patch: 0x2c4234, patchAmt: .85, patchRough: .3 },
    snow:   { label: 'Snow', fog: 0xd6e2ee, sun: 0xffffff, sunI: 2.0, hemiS: 0xe2eeff, hemiG: 0x7c8ca4, hemiI: 1.0, amb: .45,
              rock: 0x6c7380, cap: 0xf2f6ff, capAmt: .85, line: 0x6a7a92, bump: 1.6, gridAmt: .4, patch: 0xaab8d6, patchAmt: .5, patchRough: .55 },
  };
  const LAND_NAMES = { meadow: 'Meadow', desert: 'Desert', swamp: 'Swamp', snow: 'Snow', neon: 'Neon grid' };
  if (!LAND_NAMES[opts.land]) opts.land = 'meadow';
  const landOn = () => ctx.is3d() && LANDS[opts.land];

  // tileable value noise: the lattice wraps every `per` cells, so a texture repeats without seams
  function tnoise(per, seed) {
    const v = new Float32Array(per * per); let s = seed * 7919 % 233280 + 1;
    for (let i = 0; i < v.length; i++) { s = (s * 9301 + 49297) % 233280; v[i] = s / 233280; }
    const at = (i, j) => v[((j % per + per) % per) * per + ((i % per + per) % per)];
    return (x, y) => {
      x *= per; y *= per; const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
      const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
      return (at(xi, yi) * (1 - sx) + at(xi + 1, yi) * sx) * (1 - sy) + (at(xi, yi + 1) * (1 - sx) + at(xi + 1, yi + 1) * sx) * sy;
    };
  }
  function tfbm(oct, base, seed) {
    const ns = []; for (let o = 0; o < oct; o++) ns.push(tnoise(base << o, seed + o * 31));
    return (x, y) => { let t = 0, a = .5, n = 0; for (const f of ns) { t += f(x, y) * a; n += a; a *= .5; } return t / n; };
  }
  const landTex = {};
  function makeLandTex(kind) {
    if (landTex[kind]) return landTex[kind];
    const N = 512, mk = () => { const c = document.createElement('canvas'); c.width = c.height = N; return c; };
    const cc = mk(), hc = mk(), rc = mk(), cg = cc.getContext('2d'), hg = hc.getContext('2d'), rg = rc.getContext('2d');
    const C = cg.createImageData(N, N), H = hg.createImageData(N, N), R = rg.createImageData(N, N);
    const n1 = tfbm(4, 4, 1), n2 = tfbm(3, 8, 7), n3 = tfbm(2, 2, 13), fine = tnoise(128, 21);
    const mixc = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
    const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const u = x / N, v = y / N, a = n1(u, v), b = n2(u, v), c = n3(u, v), f = fine(u, v);
      let col, h, r = 235;
      if (kind === 'meadow') {
        col = mixc([52, 78, 30], [92, 118, 42], a);
        col = mixc(col, [118, 128, 56], sm(.6, .78, b) * .35);         // dry, yellower grass
        h = a * .5 + f * .5;
      } else if (kind === 'desert') {
        const rip = Math.sin((v * 22 + a * 3.2) * Math.PI * 2) * .5 + .5;   // wind ripples, 22 whole waves: still tiles
        col = mixc([196, 152, 96], [228, 194, 138], a * .6 + rip * .4);
        h = rip * .7 + f * .3; r = 248;
      } else if (kind === 'swamp') {
        col = mixc([58, 52, 34], [74, 88, 40], a);
        col = mixc(col, [50, 86, 32], sm(.55, .7, b) * .7);            // moss
        h = a * .6 + f * .4; r = 235;
      } else {
        col = mixc([200, 212, 230], [244, 248, 255], a);
        h = a * .7 + b * .3; r = 160 + a * 70;
      }
      const k = (y * N + x) * 4, sh = .9 + f * .2;
      C.data[k] = col[0] * sh; C.data[k + 1] = col[1] * sh; C.data[k + 2] = col[2] * sh; C.data[k + 3] = 255;
      H.data[k] = H.data[k + 1] = H.data[k + 2] = h * 255; H.data[k + 3] = 255;
      R.data[k] = R.data[k + 1] = R.data[k + 2] = r; R.data[k + 3] = 255;
    }
    cg.putImageData(C, 0, 0); hg.putImageData(H, 0, 0); rg.putImageData(R, 0, 0);
    // small details on top, drawn 9 times (wrapped) so the tile stays seamless
    let sd = 7; const rnd = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
    const wrap = fn => { for (const dx of [-N, 0, N]) for (const dy of [-N, 0, N]) fn(dx, dy); };
    if (kind === 'meadow' || kind === 'swamp') {
      const n = kind === 'meadow' ? 2600 : 900;
      for (let i = 0; i < n; i++) {
        const x = rnd() * N, y = rnd() * N, len = 5 + rnd() * 9, ang = -Math.PI / 2 + (rnd() - .5) * 1.5, g = rnd();
        const col = kind === 'meadow' ? `rgb(${62 + g * 66 | 0},${92 + g * 64 | 0},${28 + g * 26 | 0})` : `rgb(${48 + g * 38 | 0},${76 + g * 48 | 0},${30 + g * 20 | 0})`;
        const ex = Math.cos(ang) * len, ey = Math.sin(ang) * len;
        wrap((dx, dy) => {
          cg.strokeStyle = col; cg.lineWidth = 1.3; cg.beginPath(); cg.moveTo(x + dx, y + dy); cg.lineTo(x + dx + ex, y + dy + ey); cg.stroke();
          hg.strokeStyle = 'rgba(255,255,255,.5)'; hg.lineWidth = 1.3; hg.beginPath(); hg.moveTo(x + dx, y + dy); hg.lineTo(x + dx + ex, y + dy + ey); hg.stroke();
        });
      }
    }
    const pebbles = { meadow: 50, desert: 150, swamp: 40, snow: 30 }[kind];
    for (let i = 0; i < pebbles; i++) {
      const x = rnd() * N, y = rnd() * N, r = 1.5 + rnd() * 3.5, g = rnd(), rot = rnd() * 3;
      const col = kind === 'snow' ? `rgb(${112 + g * 40 | 0},${118 + g * 40 | 0},${132 + g * 40 | 0})` : kind === 'desert' ? `rgb(${150 + g * 40 | 0},${98 + g * 30 | 0},${60 + g * 20 | 0})` : `rgb(${104 + g * 50 | 0},${100 + g * 45 | 0},${90 + g * 40 | 0})`;
      wrap((dx, dy) => {
        cg.fillStyle = col; cg.beginPath(); cg.ellipse(x + dx, y + dy, r, r * .72, rot, 0, 7); cg.fill();
        hg.fillStyle = '#fff'; hg.beginPath(); hg.ellipse(x + dx, y + dy, r, r * .72, rot, 0, 7); hg.fill();
      });
    }
    if (kind === 'snow') for (let i = 0; i < 500; i++) {   // sparkles: bright, glossy specks
      const x = rnd() * N | 0, y = rnd() * N | 0;
      cg.fillStyle = '#fff'; cg.fillRect(x, y, 1, 1); rg.fillStyle = '#202020'; rg.fillRect(x, y, 1, 1);
    }
    const tex = (c, srgb) => {
      const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(100, 100);   // 4 world cells per tile
      t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy()); if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t;
    };
    return landTex[kind] = { map: tex(cc, true), bump: tex(hc), rough: tex(rc) };
  }

  // ground: standard lit material (takes the sun's shadows) + large-scale tint, faint grid and a groove at the board edge
  const landU = { uHalf: { value: new THREE.Vector2(ctx.COLS / 2, ctx.ROWS / 2) }, uDanger: { value: 0 }, uGrid: { value: .25 }, uLine: { value: new THREE.Color() },
    uPatch: { value: new THREE.Color() }, uPatchAmt: { value: 0 }, uPatchRough: { value: 1 } };
  const landMat = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0 });
  landMat.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, landU);
    sh.vertexShader = 'varying vec3 vLW;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vLW = (modelMatrix * vec4(transformed, 1.)).xyz;');
    sh.fragmentShader = `varying vec3 vLW; uniform vec2 uHalf; uniform float uDanger, uGrid, uPatchAmt, uPatchRough; uniform vec3 uLine, uPatch; float landPatch;
      float lh(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float ln(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
        return mix(mix(lh(i), lh(i + vec2(1., 0.)), f.x), mix(lh(i + vec2(0., 1.)), lh(i + vec2(1., 1.)), f.x), f.y); }
  ` + sh.fragmentShader
      .replace('#include <map_fragment>', `#include <map_fragment>
      {
        vec2 p = vLW.xz;
        float m = ln(p * .09) * .6 + ln(p * .31) * .4;            // big soft patches hide the texture repeat
        diffuseColor.rgb *= mix(.78, 1.16, m);
        // world-space patches (bare earth, darker sand, still water, blue snow hollows): they never repeat
        landPatch = smoothstep(.6, .7, ln(p * .17 + 3.1) * .65 + ln(p * .55) * .35) * uPatchAmt;
        diffuseColor.rgb = mix(diffuseColor.rgb, uPatch * mix(.85, 1.1, ln(p * 2.3)), landPatch);
        vec2 g = abs(fract(p - .5) - .5) / fwidth(p);
        float line = 1. - min(min(g.x, g.y), 1.);
        vec2 e = uHalf - abs(p);
        float d = -min(e.x, e.y), outside = step(0., d);
        diffuseColor.rgb = mix(diffuseColor.rgb, uLine, line * uGrid * (1. - outside));
        diffuseColor.rgb *= 1. - .4 * smoothstep(.55, 0., abs(d - .2));   // groove along the board edge
        diffuseColor.rgb *= mix(1., .84, outside);
      }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n  roughnessFactor = mix(roughnessFactor, uPatchRough, landPatch);')
      .replace('#include <dithering_fragment>', '#include <dithering_fragment>\n  gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(1., .25, .2), uDanger * .35);');
  };
  const landFloor = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), landMat);
  landFloor.rotation.x = -Math.PI / 2; landFloor.receiveShadow = true; landFloor.visible = false; scene.add(landFloor);
  const landFog = new THREE.Fog(0xffffff, 30, 80);

  // ---- prop geometry (built once). Vertex colours carry shading; instance colours tint them ----
  const hash3 = (x, y, z, s) => { const v = Math.sin(x * 12.9898 + y * 78.233 + z * 37.719 + s) * 43758.5453; return v - Math.floor(v); };
  function rockGeo(seed, w, h, rough) {   // lumpy stone: subdivided box pulled toward a sphere, then jittered
    const g = new THREE.BoxGeometry(1, 1, 1, 4, 3, 4), p = g.attributes.position, v = new THREE.Vector3(), n = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i); n.copy(v).normalize().multiplyScalar(.62); v.lerp(n, .45);
      const j = 1 + (hash3(Math.round(v.x * 40), Math.round(v.y * 40), Math.round(v.z * 40), seed) - .5) * rough;
      p.setXYZ(i, v.x * w * j, (v.y + .5) * h * j, v.z * w * j);
    }
    g.computeVertexNormals(); return g;
  }
  function blobGeo(seed, r, sy, lift) {
    const g = new THREE.IcosahedronGeometry(r, 1), p = g.attributes.position, v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i); const j = 1 + (hash3(Math.round(v.x * 30), Math.round(v.y * 30), Math.round(v.z * 30), seed) - .5) * .35;
      p.setXYZ(i, v.x * j, v.y * j * sy + lift, v.z * j);
    }
    g.computeVertexNormals(); return g;
  }
  function paint(g, fn) {   // fn(x, y, z, normalY) -> THREE.Color (linear)
    const p = g.attributes.position, n = g.attributes.normal, a = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) { const c = fn(p.getX(i), p.getY(i), p.getZ(i), n.getY(i)); a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
    g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g;
  }
  const pc = new THREE.Color(), pc2 = new THREE.Color();
  const solid = (g, hex, shade = .25) => paint(g, (x, y) => pc.setHex(hex).multiplyScalar(1 - shade + shade * Math.min(1, Math.max(0, y))));
  function mergeGeo(list) {
    const parts = list.map(g => g.index ? g.toNonIndexed() : g); let n = 0;
    for (const g of parts) n += g.attributes.position.count;
    const P = new Float32Array(n * 3), N = new Float32Array(n * 3), C = new Float32Array(n * 3); let o = 0;
    for (const g of parts) { P.set(g.attributes.position.array, o * 3); N.set(g.attributes.normal.array, o * 3); C.set(g.attributes.color.array, o * 3); o += g.attributes.position.count; }
    const m = new THREE.BufferGeometry();
    m.setAttribute('position', new THREE.BufferAttribute(P, 3)); m.setAttribute('normal', new THREE.BufferAttribute(N, 3)); m.setAttribute('color', new THREE.BufferAttribute(C, 3));
    return m;
  }
  function tuftGeo(blades, lean, seed) {   // a clump of grass blades: dark at the root, light at the tip
    const P = [], C = []; let s = seed; const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < blades; i++) {
      const a = r() * 6.283, d = r() * .2, w = .03 + r() * .03, h = .55 + r() * .45, la = a + (r() - .5), l = lean * (.4 + r());
      const bx = Math.cos(a) * d, bz = Math.sin(a) * d, px = -Math.sin(a) * w, pz = Math.cos(a) * w;
      P.push(bx - px, 0, bz - pz, bx + px, 0, bz + pz, bx + Math.cos(la) * l, h, bz + Math.sin(la) * l);
      C.push(.32, .32, .32, .32, .32, .32, 1, 1, 1);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
    g.computeVertexNormals(); return g;
  }
  const GEO = {};
  const geo = (k, make) => GEO[k] || (GEO[k] = make());
  const GEOS = {
    wall: () => geo('wall', () => rockGeo(1, .96, .9, .16)),
    edge: () => geo('edge', () => rockGeo(3, 1, .7, .3)),
    rock: () => geo('rock', () => rockGeo(5, 1, .75, .32)),
    tuft: () => geo('tuft', () => tuftGeo(9, .25, 11)),
    reed: () => geo('reed', () => tuftGeo(12, .08, 17)),
    bush: () => geo('bush', () => paint(blobGeo(2, .7, .75, .45), (x, y) => pc.setRGB(1, 1, 1).multiplyScalar(.55 + .45 * Math.min(1, y)))),
    lump: () => geo('lump', () => solid(blobGeo(4, .6, .45, .12), 0xf2f6ff, .15)),
    tree: () => geo('tree', () => mergeGeo([
      solid(new THREE.CylinderGeometry(.1, .15, 1.1, 6).translate(0, .55, 0), 0x5a3e24, .3),
      paint(blobGeo(6, .75, .85, 1.55), (x, y) => pc.setHex(0x4c7a2a).multiplyScalar(.6 + .4 * Math.min(1, (y - 1) / 1.1))),
    ])),
    pine: () => geo('pine', () => mergeGeo([
      solid(new THREE.CylinderGeometry(.08, .12, .6, 6).translate(0, .3, 0), 0x4e3620, .2),
      ...[[.8, .5], [.62, .95], [.42, 1.35]].map(([r, y]) => paint(new THREE.ConeGeometry(r, .9, 8).translate(0, y + .45, 0),
        (x, yy, z, ny) => opts.land === 'snow' && ny > .25 ? pc.setHex(0xeef3fa) : pc.setHex(0x2c5634).multiplyScalar(.7 + .3 * ((yy - y) / .9)))),
    ])),
    cactus: () => geo('cactus', () => mergeGeo([
      solid(new THREE.CylinderGeometry(.15, .17, 1.3, 8).translate(0, .65, 0), 0x4c8a3a, .35),
      solid(new THREE.SphereGeometry(.15, 8, 4, 0, 6.3, 0, 1.6).translate(0, 1.3, 0), 0x4c8a3a, 0),
      solid(new THREE.CylinderGeometry(.09, .09, .3, 6).rotateZ(Math.PI / 2).translate(.25, .55, 0), 0x4c8a3a, 0),
      solid(new THREE.CylinderGeometry(.09, .09, .45, 6).translate(.38, .76, 0), 0x4c8a3a, .2),
      solid(new THREE.CylinderGeometry(.08, .08, .26, 6).rotateZ(Math.PI / 2).translate(-.22, .78, 0), 0x4c8a3a, 0),
      solid(new THREE.CylinderGeometry(.08, .08, .32, 6).translate(-.34, .94, 0), 0x4c8a3a, .2),
    ])),
    stump: () => geo('stump', () => paint(new THREE.CylinderGeometry(.26, .34, .45, 9).translate(0, .22, 0),
      (x, y, z, ny) => ny > .9 ? pc.setHex(0x8a7050) : pc.setHex(0x4a3a28))),
  };
  const bladeMat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  const propMat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  const rockMat = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: .95 });
  // rock colour for this land: varied stone, with moss / sand / snow on the upward faces
  function paintRocks(L) {
    for (const k of ['wall', 'edge', 'rock']) {
      const g = GEOS[k]();
      paint(g, (x, y, z, ny) => {
        const v = .82 + hash3(Math.round(x * 9), Math.round(y * 9), Math.round(z * 9), 7) * .3;
        pc.setHex(L.rock).multiplyScalar(v * (.75 + .25 * Math.min(1, y / .8)));
        return pc.lerp(pc2.setHex(L.cap), Math.max(0, Math.min(1, (ny - .45) / .3)) * L.capAmt);
      });
    }
    GEO.pine = null;   // pine needles get snow on the snow land
  }
  // props per land: where = board (count per cell) or out (count around it); h = height at scale 1, used to keep
  // tall things from blocking the view; col = two colours to pick between
  const LAND_PROPS = {
    meadow: [
      { g: 'tuft', where: 'board', n: .14, s: [.22, .34], h: .9, col: [0x4c7a26, 0x6c9434] },
      { g: 'tuft', where: 'out', n: 700, s: [.45, .9], h: .9, col: [0x4a7624, 0x7a9a3a] },
      { g: 'bush', where: 'out', n: 70, s: [.5, 1.1], h: 1.1, col: [0x3f6c26, 0x5a8a30] },
      { g: 'tree', where: 'out', n: 45, s: [.9, 1.6], h: 2.4, min: 2, col: [0xffffff, 0xdcdcdc] },
      { g: 'rock', where: 'out', n: 45, s: [.3, .9], h: .8, col: [0xffffff, 0xcfcfcf] },
    ],
    desert: [
      { g: 'rock', where: 'board', n: .05, s: [.1, .17], h: .8, col: [0xffffff, 0xd8d8d8] },
      { g: 'rock', where: 'out', n: 90, s: [.35, 1.4], h: .8, col: [0xffffff, 0xc8c8c8] },
      { g: 'cactus', where: 'out', n: 30, s: [.8, 1.4], h: 1.5, min: 1.5, col: [0xffffff, 0xd0e0c8] },
      { g: 'tuft', where: 'out', n: 160, s: [.35, .7], h: .9, col: [0xa08a4a, 0x8a7038] },
    ],
    swamp: [
      { g: 'reed', where: 'board', n: .1, s: [.22, .32], h: 1, col: [0x3a5a24, 0x4a6a2a] },
      { g: 'reed', where: 'out', n: 520, s: [.6, 1.3], sy: 1.6, h: 1.6, col: [0x3a5a24, 0x5a7030] },
      { g: 'bush', where: 'out', n: 50, s: [.5, 1], h: 1, col: [0x2f4a22, 0x40602a] },
      { g: 'stump', where: 'out', n: 24, s: [.7, 1.2], h: .5, col: [0xffffff, 0xcccccc] },
      { g: 'rock', where: 'out', n: 35, s: [.3, .8], h: .8, col: [0xffffff, 0xcccccc] },
    ],
    snow: [
      { g: 'lump', where: 'board', n: .05, s: [.14, .24], h: .4, col: [0xffffff, 0xeef2f8] },
      { g: 'pine', where: 'out', n: 60, s: [.9, 1.7], h: 2.3, min: 2, col: [0xffffff, 0xdde4dd] },
      { g: 'rock', where: 'out', n: 45, s: [.35, 1], h: .8, col: [0xffffff, 0xd8dce4] },
      { g: 'lump', where: 'out', n: 80, s: [.5, 1.2], h: .5, col: [0xffffff, 0xe8eef8] },
    ],
  };
  const landProps = new THREE.Group(); landProps.visible = false; scene.add(landProps);
  let landKey = '', landPainted = '';
  function buildLand(force) {
    const L = landOn(); landProps.visible = !!L; if (!L) return;
    const low = opts.quality === 'low', key = opts.land + ctx.COLS + 'x' + ctx.ROWS + low;
    if (key === landKey && !force) return; landKey = key;
    for (const m of [...landProps.children]) { landProps.remove(m); m.dispose(); }
    let sd = (ctx.COLS * 73 + ctx.ROWS * 131 + opts.land.charCodeAt(0) * 977) % 2147483646 + 1;
    const r = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
    const hx = ctx.COLS / 2, hz = ctx.ROWS / 2, R = 30, M = new THREE.Matrix4(), Q = new THREE.Quaternion(), S = new THREE.Vector3(), V = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0), col = new THREE.Color(), col2 = new THREE.Color();
    const add = (gk, mat, list) => {
      const mesh = new THREE.InstancedMesh(GEOS[gk](), mat, Math.max(1, list.length));
      list.forEach(([x, z, sc, sy, c], i) => { Q.setFromAxisAngle(Y, r() * 6.283); M.compose(V.set(x, 0, z), Q, S.set(sc, sc * sy, sc)); mesh.setMatrixAt(i, M); mesh.setColorAt(i, c); });
      mesh.count = list.length; landProps.add(mesh);
    };
    for (const p of LAND_PROPS[opts.land]) {
      if (low && p.where === 'board') continue;
      const n = Math.round((p.where === 'board' ? p.n * ctx.COLS * ctx.ROWS : p.n) * (low ? .5 : 1)), list = [];
      for (let t = 0; list.length < n && t < n * 25; t++) {
        const sc = p.s[0] + r() * (p.s[1] - p.s[0]);
        let x, z;
        if (p.where === 'board') { x = (r() - .5) * ctx.COLS; z = (r() - .5) * ctx.ROWS; }
        else {
          x = (r() * 2 - 1) * (hx + R); z = (r() * 2 - 1) * (hz + R);
          const out = Math.max(Math.abs(x) - hx, Math.abs(z) - hz);
          if (out < .7 + (p.min || 0) + (z > hz ? p.h * sc * 1.1 : 0)) continue;   // nothing tall between camera and board
        }
        list.push([x, z, sc, (p.sy || 1) * (.85 + r() * .3), col.setHex(p.col[0]).lerp(col2.setHex(p.col[1]), r()).clone()]);
      }
      add(p.g, p.g === 'tuft' || p.g === 'reed' ? bladeMat : propMat, list);
    }
    // a line of small stones marks the board edge
    const edge = [];
    for (let a = -hx; a <= hx; a += .55) for (const zz of [-hz - .45, hz + .45]) edge.push([a + (r() - .5) * .2, zz + (r() - .5) * .15, .22 + r() * .14, .8 + r() * .5, col.setScalar(.85 + r() * .2).clone()]);
    for (let a = -hz; a <= hz; a += .55) for (const xx of [-hx - .45, hx + .45]) edge.push([xx + (r() - .5) * .15, a + (r() - .5) * .2, .22 + r() * .14, .8 + r() * .5, col.setScalar(.85 + r() * .2).clone()]);
    add('edge', rockMat, edge);
  }
  function applyLand(L) {
    const T = makeLandTex(opts.land);
    if (landMat.map !== T.map) { landMat.map = T.map; landMat.bumpMap = T.bump; landMat.roughnessMap = T.rough; landMat.needsUpdate = true; }
    landMat.bumpScale = L.bump;
    landU.uLine.value.setHex(L.line); landU.uPatch.value.setHex(L.patch); landU.uPatchAmt.value = L.patchAmt; landU.uPatchRough.value = L.patchRough; landU.uGrid.value = opts.grid ? .28 * (L.gridAmt || 1) : 0;
    if (landPainted !== opts.land) { landPainted = opts.land; paintRocks(L); buildLand(true); }
    else buildLand();
  }
  // rock walls in place of the neon boxes
  const rockMesh = new THREE.InstancedMesh(GEOS.wall(), rockMat, ctx.MAXB);
  rockMesh.count = 0; rockMesh.visible = false; scene.add(rockMesh);
  function syncRocks() {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), v = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0);
    ctx.blocks.forEach((b, i) => {
      const h = hash3(b.x, b.y, 0, 3);
      q.setFromAxisAngle(Y, (h * 4 | 0) * Math.PI / 2 + (h - .5) * .2);
      m.compose(v.set(ctx.wx(b.x), 0, ctx.wz(b.y)), q, sc.set(1 + h * .08, .85 + hash3(b.y, b.x, 1, 5) * .35, 1 + h * .08)); rockMesh.setMatrixAt(i, m);
    });
    rockMesh.count = ctx.blocks.length; rockMesh.instanceMatrix.needsUpdate = true;
  }
  function setLand(k) {
    if (!LAND_NAMES[k] || k === opts.land) return;
    opts.land = k; ctx.changed(k);
  }

  return { LANDS, LAND_NAMES, LAND_PROPS, landOn, applyLand, buildLand, syncRocks, setLand, makeLandTex,
    landFloor, landProps, landFog, landU, rockMesh, rockMat, landMat };
}
