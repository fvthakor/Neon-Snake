// Shadow Snake: a dark copy of you that learns how you play.
//
//  · It rises at random moments, after omens: footprints, cold grey food, a heartbeat, a flickering map.
//    Sometimes the omens come and nothing rises.
//  · It rises where you last died, and remembers you across runs (brain.js): every meeting it reads
//    your turns better and changes form: Echo → Hunter → Mimic → Wraith → Nemesis (config.js).
//  · If it catches you it swallows your coins (or tail, or a power-up) and keeps them. Trick it into a
//    wall or saw to get them back ×2 and tear out a page of the Shadow Journal (journal.js).
//  · It learns your tricks: lure it into the same kind of obstacle twice and it stops falling for it.
//  · Rarely it comes calm and offers a Pact (pact.js), or, later, the Mirror: it flees and you hunt it.
//
// Plug-in: everything comes through `G` (game context) and `bus` (events). Remove the install call
// and the game runs as before.

import { SHADOW_CFG, formAt } from './config.js';
import { createBrain, DIRS } from './brain.js';
import { createLook, UI } from './look.js';
import { createJournal } from './journal.js';
import { createPact } from './pact.js';

export { SHADOW_CFG };

const OMEN_LINES = ['Something stirs behind you…', 'The food has gone cold…', 'You hear a heartbeat that is not yours…', 'Footprints. Not yours.'];

export function installShadow(G, bus, cfg = SHADOW_CFG) {
  const brain = createBrain(G, cfg), mem = brain.mem;
  const look = createLook(G), pact = createPact();
  const journal = createJournal(G, brain, {
    onComplete() { look.sfx.evolve(); G.toast('The Journal is complete · the Shadow skin is yours · the Mirror is open'); G.checkSkins?.(); },
  });

  let hist = [], shades = [], timer = 0, omen = null, mode = null, modeT = 0, forced = null, curMood = null;
  let form = formAt(mem.meetings), said = {};
  const rnd = ([a, b]) => a + Math.random() * (b - a);

  // ---------- board helpers ----------
  const same = (a, b) => a.x === b.x && a.y === b.y;
  const dist = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
  const inside = c => c.x >= 0 && c.y >= 0 && c.x < G.COLS && c.y < G.ROWS;
  const kindAt = c => (!inside(c) ? 'wall' : G.isBlock(c.x, c.y) ? 'block' : G.isSaw(c.x, c.y) ? 'saw' : null);
  const onPlayer = c => G.snake.some(s => same(s, c));
  const live = () => shades.filter(s => !s.leaving);
  const hostile = s => s.role === 'echo' || s.role === 'hunter' || s.role === 'blocker';
  const onShade = (c, me) => shades.some(s => !s.leaving && s.body.some((b, i) => !(s === me && i === s.body.length - 1) && same(b, c)));

  // shortest path; returns the first step toward the nearest goal cell
  function bfs(from, isGoal, pass, limit = 900) {
    const W = G.COLS, key = c => c.x + c.y * W, par = new Map([[key(from), null]]), q = [{ x: from.x, y: from.y, d: 0 }];
    for (let i = 0; i < q.length && i < limit; i++) {
      const c = q[i];
      if (c.d > 0 && isGoal(c)) {
        let k = c; while (par.get(key(k)) && par.get(key(k)).d > 0) k = par.get(key(k));
        return { first: { x: k.x, y: k.y }, dist: c.d };
      }
      for (const [dx, dy] of DIRS) {
        const n = { x: c.x + dx, y: c.y + dy, d: c.d + 1 };
        if (!inside(n) || par.has(key(n)) || (!pass(n) && !isGoal(n))) continue;
        par.set(key(n), c); q.push(n);
      }
    }
    return null;
  }
  // straight-line step toward a cell (bigger axis first); avoid(c) = true skips that cell
  function toward(from, to, s, avoid) {
    const dx = to.x - from.x, dy = to.y - from.y;
    const moves = (Math.abs(dx) >= Math.abs(dy) ? [[Math.sign(dx), 0], [0, Math.sign(dy)]] : [[0, Math.sign(dy)], [Math.sign(dx), 0]]).filter(([x, y]) => x || y);
    for (const [x, y] of moves) {
      const c = { x: from.x + x, y: from.y + y };
      if (s.body[1] && same(c, s.body[1])) continue;
      if (!avoid || !avoid(c)) return c;
    }
    return null;
  }
  function wander(s, pass, near) {
    let best = null, bs = 1e9;
    for (const [dx, dy] of DIRS) {
      const c = { x: s.body[0].x + dx, y: s.body[0].y + dy };
      if (!pass(c) || (s.body[1] && same(c, s.body[1]))) continue;
      const sc = (near ? dist(c, near) : 0) + Math.random(); if (sc < bs) { bs = sc; best = c; }
    }
    return best;
  }
  // charges are reckless, except into obstacles it has learned to fear
  function learned(c) {
    const k = kindAt(c); if (!k || form.rank < 1 || mem.tricks[k] < 2) return false;
    if (!said[k]) { said[k] = 1; G.toast('It remembers the ' + k + '… it will not fall for that again'); }
    return true;
  }
  const room = (c, s) => { let n = 0; bfs(c, () => ++n > 24, x => !kindAt(x) && !onPlayer(x) && !onShade(x, s), 60); return n; };

  // ---------- how each role moves ----------
  function choose(s) {
    const hd = s.body[0], ph = G.snake[0], d = dist(hd, ph);
    const safe = c => !kindAt(c) && !onShade(c, s);
    if (s.role === 'ally') {   // pact: hunts saws, otherwise keeps near your tail
      const pass = c => safe(c) && !onPlayer(c);
      const r = bfs(hd, c => G.isSaw(c.x, c.y), pass); if (r) return r.first;
      const tl = G.snake[G.snake.length - 1], r2 = bfs(hd, c => dist(c, tl) === 1 && !onPlayer(c), pass);
      return r2 ? r2.first : wander(s, pass);
    }
    if (s.role === 'prey') {   // mirror: run from you, toward open space
      let best = null, bs = -1e9;
      for (const [dx, dy] of DIRS) {
        const c = { x: hd.x + dx, y: hd.y + dy };
        if (kindAt(c) || onShade(c, s) || onPlayer(c)) continue;
        const sc = dist(c, ph) * 2 + room(c, s) * .6 + Math.random() * .5; if (sc > bs) { bs = sc; best = c; }
      }
      return best;
    }
    if (s.role === 'echo') {   // replays your trail, skipping ahead more each meeting
      const lunge = mem.meetings >= 1 ? Math.min(5, 1 + mem.meetings) : 0;
      if (lunge && d <= lunge) { const c = toward(hd, ph, s, learned); if (c) return c; }
      const look = Math.min(12, 2 + mem.meetings * 3);
      for (let i = Math.min(hist.length - 1, s.ptr + look); i >= s.ptr; i--)
        if (dist(hist[i], hd) === 1 && !onShade(hist[i], s)) { s.ptr = i + 1; return hist[i]; }
      return (s.ptr < hist.length && toward(hd, hist[s.ptr], s, c => !!kindAt(c))) || wander(s, safe);
    }
    // hunter and blocker: aim where your habits say you will be
    if (s.role === 'hunter' && d <= 3 + form.rank) { const c = toward(hd, ph, s, learned); if (c) return c; }
    const food = G.food;
    if (food && (s.magnet > 0 || (form.rank >= 3 && s.role === 'hunter' && dist(hd, food) + 1 < dist(ph, food)))) {
      const r = bfs(hd, c => same(c, food), safe);
      if (r) { if (!s.racing) { s.racing = 1; G.popup(hd.x, hd.y, 'IT RACES YOU TO THE FOOD', UI.ink, 1); } return r.first; }
    }
    s.racing = 0;
    const K = s.role === 'blocker' ? 9 : Math.max(2, Math.min(3 + Math.round(brain.reads * 7), Math.round(d / 2)));
    const path = brain.predictPath(K), target = path[Math.min(path.length, K) - 1] || ph;
    if (s.role === 'blocker' && same(hd, target)) return wander(s, safe, target);
    const r = bfs(hd, c => same(c, target) || (s.role === 'hunter' && onPlayer(c)), safe);
    return r ? r.first : toward(hd, ph, s, c => !!kindAt(c)) || wander(s, safe);
  }

  function stepShade(s) {
    if (s.leaving || s.role === 'calm' || !shades.includes(s)) return;
    const hd = s.body[0];
    if (hostile(s) && onPlayer(hd)) return caught();
    let next = choose(s);
    if (!next) { if (s.role === 'prey') destroyed(s, null, hd); return; }
    if (s.role === 'ally' && G.isSaw(next.x, next.y)) {
      G.removeSaw(next.x, next.y); G.burst(G.wx(next.x), .4, G.wz(next.y), 30, 4, 0x4ad8ff, 4);
      G.popup(next.x, next.y, 'SAW DESTROYED', '#4ad8ff', 1.1); G.addTrauma(.2);
    } else {
      const k = kindAt(next);
      if (k) {
        if (s.phase > 0 && k === 'block') {   // wraith: walks through one rock
          s.phase--; look.sfx.phase(); G.popup(next.x, next.y, 'IT WALKED THROUGH THE WALL', UI.ink, 1);
        } else if (s.phase > 0 && k === 'wall') {   // wraith at the edge: slides along it instead
          s.phase--; look.sfx.phase(); next = wander(s, c => !kindAt(c) && !onShade(c, s));
          G.popup(hd.x, hd.y, 'IT SLID ALONG THE WALL', UI.ink, 1); if (!next) return;
        } else if (s.shield) {
          s.shield = false; G.popup(hd.x, hd.y, 'ITS SHIELD BROKE', UI.ink, 1.1); G.burst(G.wx(hd.x), .4, G.wz(hd.y), 20, 3, 0x29c8ff, 3); return;
        } else return destroyed(s, k, next);
      }
    }
    s.prev = s.body.map(c => ({ ...c }));
    s.body.unshift({ x: next.x, y: next.y }); s.body.pop(); s.steps++;
    const f = G.food;
    if (f && hostile(s) && same(next, f)) {   // it eats your food and grows
      G.stealFood(); s.body.push({ ...s.body[s.body.length - 1] }); s.prev.push({ ...s.prev[s.prev.length - 1] });
      G.popup(next.x, next.y, 'IT ATE YOUR FOOD', UI.ink, 1.1); G.burst(G.wx(next.x), .3, G.wz(next.y), 16, 3, UI.fx, 3);
    }
    if (hostile(s) && onPlayer(next)) return caught();
    if (s.role === 'prey' && onPlayer(next)) return mirrorWin(s, next);
  }

  // ---------- outcomes ----------
  function caught() {
    const h = G.snake[0];
    if (G.shieldOn) {
      G.shieldOn = false; G.popup(h.x, h.y, 'SHIELD BANISHED IT', UI.ink, 1.3); look.sfx.tricked();
      G.burst(G.wx(h.x), .4, G.wz(h.y), 40, 5, UI.fx, 5); return end('banished');
    }
    const stolePow = form.rank >= 2 ? G.stealPower() : null;
    const steal = Math.min(G.runCoins, 5 + Math.min(10, mem.meetings) * 2), cut = Math.min(G.snake.length - 3, 2 + Math.min(4, form.rank));
    if (steal > 0 && G.takeCoins(steal)) { mem.belly += steal; G.popup(h.x, h.y, steal + ' COINS SWALLOWED', '#ffc83a', 1.3); }
    else if (cut > 0) { G.cutTail(cut); G.popup(h.x, h.y, 'TAIL TAKEN · -' + cut, UI.ink, 1.3); }
    else { G.addScore(-50); G.popup(h.x, h.y, '-50', UI.ink, 1.3); }
    if (stolePow) G.later(() => G.popup(h.x, h.y, 'IT STOLE YOUR ' + stolePow.toUpperCase(), UI.ink, 1.2), 500);
    look.sfx.caught(); G.addTrauma(.6); G.flash(.35); G.buzz([30, 40, 30]);
    G.toast(mem.belly ? 'The Shadow caught you · it now holds ' + mem.belly + ' of your coins' : 'The Shadow caught you');
    end('caught');
  }
  function smoke(s) { s.body.forEach((c, k) => G.later(() => G.burst(G.wx(c.x), .3, G.wz(c.y), 6, 3, UI.smoke, 3), k * 30)); }
  function drop(s) { shades = shades.filter(x => x !== s); s.B.hide(); }
  function destroyed(s, kind, cell) {
    const h = cell && inside(cell) ? cell : s.body[0];
    G.burst(G.wx(h.x), .4, G.wz(h.y), 50, 5, UI.fx, 5); G.shock(G.wx(h.x), G.wz(h.y), UI.fx); smoke(s); drop(s);
    if (s.role === 'prey') return mirrorWin(s, h);
    if (kind && mem.tricks[kind] != null) mem.tricks[kind]++;
    G.award(100 + Math.min(20, mem.meetings) * 20, h.x, h.y, UI.ink, 1.4, 'SHADOW TRICKED'); G.addCoins(5, h.x, h.y);
    look.sfx.tricked(); G.addTrauma(.35);
    journal.addShard(1, h.x, h.y);
    if (live().some(hostile)) { G.toast('One half is gone · the other still hunts'); return brain.save(); }
    if (mem.belly) {
      const n = mem.belly; mem.belly = 0; G.addCoins(n * 2, h.x, h.y);
      G.later(() => G.popup(h.x, h.y, 'YOUR ' + n + ' COINS ×2', '#ffc83a', 1.3), 450); G.toast('You won back ' + n * 2 + ' coins from the Shadow');
    } else G.toast('You tricked the Shadow');
    end('tricked');
  }
  function mirrorWin(s, at) {
    drop(s); const h = at || s.body[0], n = 15 + mem.belly * 3; mem.belly = 0; mem.mirrors++;
    G.burst(G.wx(h.x), .4, G.wz(h.y), 60, 6, 0xffd23a, 5); G.shock(G.wx(h.x), G.wz(h.y), 0xffd23a);
    G.award(300, h.x, h.y, '#ffd23a', 1.5, 'SHADOW HUNTED'); G.addCoins(n, h.x, h.y);
    look.sfx.tricked(); G.addTrauma(.4); G.toast('You hunted the Shadow · +' + n + ' coins');
    journal.addShard(1, h.x, h.y); end('mirror');
  }
  function end(why) {
    for (const s of shades) s.leaving = true;
    mode = null; pact.close();
    timer = rnd(why === 'tricked' || why === 'mirror' ? cfg.trickedGap : cfg.gap);
    brain.save();
  }
  function timeout() {
    look.sfx.leave();
    if (mode === 'hunt') G.toast(mem.belly ? 'The Shadow sinks away · carrying ' + mem.belly + ' of your coins' : 'The Shadow sinks away… for now');
    else if (mode === 'ally') G.toast('The pact ends · it fades back into the dark');
    else if (mode === 'mirror') G.toast('It slipped away · next time');
    end('timeout');
  }

  // ---------- rising ----------
  // a straight body with its head on `at`, tail pointing away from you
  function lineFrom(at, len) {
    const ph = G.snake[0];
    const dirs = DIRS.slice().sort((a, b) => dist({ x: at.x + b[0], y: at.y + b[1] }, ph) - dist({ x: at.x + a[0], y: at.y + a[1] }, ph));
    for (const [dx, dy] of dirs) {
      const body = [];
      for (let k = 0; k < len; k++) { const c = { x: at.x + dx * k, y: at.y + dy * k }; if (kindAt(c) || onPlayer(c) || onShade(c)) break; body.push(c); }
      if (body.length === len) return body;
    }
    return null;
  }
  // where it rises: where you last died if that is far enough from you, otherwise a far free spot
  function pickLair(len, minD = 7) {
    const ph = G.snake[0], tries = [];
    if (mem.lair && inside(mem.lair)) tries.push(mem.lair);
    for (let i = 0; i < 60; i++) tries.push({ x: Math.random() * G.COLS | 0, y: Math.random() * G.ROWS | 0 });
    for (const c of tries) { if (dist(c, ph) < minD) continue; const body = lineFrom(c, len); if (body) return body; }
    for (const c of tries) { if (dist(c, ph) < 4) continue; const body = lineFrom(c, len); if (body) return body; }
    return null;
  }
  function nearestTrail(c) {
    let bi = 0, bd = 1e9; const end = hist.length - G.snake.length - 2;
    for (let i = 0; i < end; i++) { const dd = dist(hist[i], c); if (dd < bd) { bd = dd; bi = i; } }
    return bi;
  }
  function makeShade(B, role, body) {
    look.paint(B, form); B.view.girth = G.girthFor(body.length);
    return { B, body, prev: body.map(c => ({ ...c })), role, steps: 0, fade: 1, leaving: false, ptr: nearestTrail(body[0]), phase: form.rank >= 3 ? 1 : 0, shield: false, magnet: 0, haste: 0, tick: 0 };
  }
  function startOmen() {
    const body = pickLair(cfg.len); if (!body) { timer = 2; return; }
    omen = { body, fake: !forced && Math.random() < cfg.falseAlarm, beat: .2 };
    const h = body[0], ph = G.snake[0], sx = Math.sign(ph.x - h.x), sy = Math.sign(ph.y - h.y), cells = [];
    const dx = Math.abs(ph.x - h.x) >= Math.abs(ph.y - h.y) ? sx : 0, dy = dx ? 0 : sy;
    for (let k = 0; k < 6; k++) { const c = { x: h.x + dx * k, y: h.y + dy * k, dx }; if (inside(c)) cells.push(c); }
    look.setPrints(cells); G.foodTint(0x6a6a78); look.sfx.warn();
    G.toast(OMEN_LINES[Math.random() * OMEN_LINES.length | 0]);
  }
  function stopOmen() { omen = null; look.setPrints([]); G.foodTint(null); }

  function rise(o) {
    const before = mem.lastForm; form = formAt(mem.meetings);
    let m = forced || 'hunt'; forced = null;
    if (m === 'hunt') {
      const mirrorP = journal.complete ? cfg.mirrorAfterJournal : mem.meetings >= cfg.mirrorFrom ? cfg.mirrorChance : 0;
      if (Math.random() < mirrorP) m = 'mirror';
      else if (mem.meetings >= cfg.pactFrom && Math.random() < cfg.pactChance && G.coinBal >= cfg.pactCost) m = 'pact';
    }
    mem.meetings++;
    const nem = m === 'hunt' && form.id === 'nemesis', len = nem ? 5 : cfg.len;
    const b1 = (o && o.body.length === len && dist(o.body[0], G.snake[0]) >= 4 && lineFrom(o.body[0], len)) || pickLair(len);
    if (!b1) { timer = 2; mem.meetings--; return; }
    const role = m === 'mirror' ? 'prey' : m === 'pact' ? 'calm' : form.rank === 0 ? 'echo' : 'hunter';
    shades = [makeShade(look.bodies[0], role, b1)];
    if (nem) { const b2 = pickLair(len, 5); if (b2) shades.push(makeShade(look.bodies[1], 'blocker', b2)); }
    mode = m; modeT = m === 'mirror' ? cfg.mirrorSecs : m === 'pact' ? 99 : cfg.life;
    for (const s of shades) { const h = s.body[0]; G.burst(G.wx(h.x), .4, G.wz(h.y), 40, 4, m === 'mirror' ? 0xffd23a : UI.fx, 4); G.shock(G.wx(h.x), G.wz(h.y), UI.fx); }
    const h = b1[0]; G.addTrauma(.3);
    if (form.id !== before && m === 'hunt') {   // it evolved
      mem.lastForm = form.id; look.sfx.evolve(); G.flash(.25);
      G.popup(h.x, h.y, 'IT EVOLVED · ' + form.name.toUpperCase(), '#ff2448', 1.5);
      G.toast('The Shadow evolved into the ' + form.name + ' · ' + form.power);
    } else look.sfx.rise();
    if (m === 'mirror') {
      G.popup(h.x, h.y, 'MIRROR · HUNT IT', '#ffd23a', 1.5); G.toast('The mirror turns · the Shadow flees · catch it!');
    } else if (m === 'pact') {
      look.sfx.calm(); G.popup(h.x, h.y, 'IT WAITS', '#4ad8ff', 1.3);
      pact.offer(`The Shadow is calm. It offers a <b>pact</b>: give <b>${cfg.pactCost} coins</b> and it hunts the saws for you for ${cfg.pactSecs}s.`, 7, answer);
    } else {
      if (form.id === before) {
        G.popup(h.x, h.y, form.name.toUpperCase(), UI.ink, 1.3);
        G.toast(mem.meetings === 1 ? 'A Shadow Snake rises · it copies your every move' : 'The ' + form.name + ' rises · it reads ' + Math.round(brain.reads * 100) + '% of your turns');
      }
      if (mem.belly) G.later(() => G.toast('It still carries ' + mem.belly + ' of your coins · trick it to win them back ×2'), 1600);
    }
    brain.save();
  }
  function answer(yes) {
    const s = shades[0]; if (mode !== 'pact' || !s) return;
    if (yes && G.takeCoins(cfg.pactCost)) {
      s.role = 'ally'; mode = 'ally'; modeT = cfg.pactSecs; look.sfx.calm();
      G.toast('Pact sealed · it hunts the saws for you');
      if (Math.random() < cfg.betray) s.betrayAt = rnd([3, 7]);
    } else if (Math.random() < .3) {
      s.role = form.rank === 0 ? 'echo' : 'hunter'; mode = 'hunt'; modeT = cfg.life; look.sfx.warn();
      G.toast(yes ? 'Not enough coins · it takes offence' : 'It did not like that answer');
    } else { G.toast('The Shadow sinks back into the dark'); look.sfx.leave(); end('refused'); }
  }
  function betray(s) {
    s.betrayAt = null; s.role = 'hunter'; mode = 'hunt'; modeT = cfg.life;
    look.sfx.warn(); G.flash(.3); G.addTrauma(.4); G.popup(s.body[0].x, s.body[0].y, 'IT LIED', '#ff2448', 1.5); G.toast('The pact was a lie');
  }

  // ---------- hooks ----------
  function clear() {
    for (const s of shades) s.B.hide(); shades = []; mode = null; pact.close(); stopOmen(); forced = null;
  }
  bus.on('newGame', () => {
    hist = G.snake.slice().reverse().map(c => ({ x: c.x, y: c.y }));   // oldest first
    clear(); brain.reset(); said = {}; form = formAt(mem.meetings); timer = rnd(cfg.first);
  });
  bus.on('died', h => { if (h) mem.lair = { x: h.x, y: h.y }; clear(); brain.save(); });
  bus.on('power', kind => {   // the Mimic copies power-ups you take near it
    if (mode !== 'hunt' || form.rank < 2) return;
    for (const s of live()) {
      if (!hostile(s) || dist(s.body[0], G.snake[0]) > 9) continue;
      if (kind === 'shield') s.shield = true; else if (kind === 'magnet') s.magnet = 8; else if (kind === 'slow') s.haste = 6;
      G.popup(s.body[0].x, s.body[0].y, 'IT COPIED YOUR ' + kind.toUpperCase(), UI.ink, 1.1);
    }
  });
  bus.on('step', h => {
    hist.push({ x: h.x, y: h.y });
    if (hist.length > cfg.histMax) { hist.shift(); for (const s of shades) s.ptr = Math.max(0, s.ptr - 1); }
    brain.observe();
    for (const s of live()) if (s.role === 'prey' && s.body.some(b => same(b, h))) mirrorWin(s, h);
    for (const s of live()) {
      if (s.role === 'prey' && ++s.tick % 4 === 0) continue;   // it tires: you can catch up
      stepShade(s);
      const every = s.haste > 0 ? 2 : s.role === 'hunter' && mem.meetings >= 5 ? Math.max(4, 10 - (mem.meetings >> 1)) : 0;
      if (every && s.steps % every === 0) stepShade(s);
    }
  });
  bus.on('tick', dt => {
    if (mode) {
      modeT -= dt;
      for (const s of live()) {
        if (s.betrayAt != null && (s.betrayAt -= dt) <= 0) betray(s);
        if (s.magnet > 0) s.magnet -= dt; if (s.haste > 0) s.haste -= dt;
      }
      if (modeT <= 0) timeout();
      return;
    }
    if (shades.length) return;   // still fading out
    timer -= dt;
    if (!omen && timer <= cfg.warn) startOmen();
    if (omen && (omen.beat -= dt) <= 0) { look.sfx.beat(); omen.beat = Math.max(.35, timer / cfg.warn * .9); }
    if (omen && timer <= 0) {
      const o = omen; stopOmen();
      if (o.fake) { G.toast('…nothing. Not yet.'); timer = rnd(cfg.gap) * .5; } else rise(o);
    }
  });
  bus.on('frame', (dt, now, t, on) => {
    const want = !on ? null : omen ? 'warn' : mode === 'hunt' ? 'on' : mode === 'pact' || mode === 'ally' ? 'calm' : mode === 'mirror' ? 'mirror' : null;
    if (want !== curMood) { curMood = want; look.mood(want); }
    look.drawPrints(now, on && !!omen);
    for (const s of shades.slice()) if (s.leaving && (s.fade -= dt * 1.5) <= 0) drop(s);
    if (!on) { for (const B of look.bodies) B.hide(); look.drawGold(null, 0, t, now); return; }
    for (const B of look.bodies) if (!shades.some(s => s.B === B)) B.hide();
    for (const s of shades) look.draw(s.B, s, t, now, dt);
    const carrier = shades.find(s => hostile(s) || s.role === 'prey');
    look.drawGold(mem.belly && carrier ? carrier : null, mem.belly, t, now);
  });
  bus.on('minimap', M => {
    if (omen) {   // static on the map
      M.g.fillStyle = 'rgba(60,20,90,.5)';
      for (let i = 0; i < 14; i++) M.g.fillRect(M.X(Math.random() * G.COLS | 0), M.Y(Math.random() * G.ROWS | 0), M.cell * 2, M.cell);
    }
    for (const s of shades) if (!s.leaving) M.snake(s.body, s.role === 'prey' ? '#a8892a' : s.role === 'ally' || s.role === 'calm' ? '#2a7a9a' : UI.map, s.role === 'prey' ? '#ffd23a' : '#ff2448');
  });
  bus.on('hudTags', () => {
    if (omen) return 'Something stirs…';
    if (mode === 'hunt') return form.name + ' · ' + Math.ceil(modeT) + 's · reads you ' + Math.round(brain.reads * 100) + '%';
    if (mode === 'pact') return 'The Shadow waits';
    if (mode === 'ally') return 'Pact · ' + Math.ceil(modeT) + 's';
    if (mode === 'mirror') return 'MIRROR · catch it · ' + Math.ceil(modeT) + 's';
    return '';
  });

  // handle for debugging and future features
  return {
    cfg, brain, mem, journal,
    get shades() { return shades; }, get mode() { return mode; }, get timer() { return timer; }, get form() { return form; },
    summonNow(kind = 'hunt') { if (mode) return; forced = kind; stopOmen(); timer = .01; },
  };
}
