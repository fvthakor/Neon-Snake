// Neon Snake game server: serves the game, runs online rooms (2 players, room codes) and keeps
// accounts, profiles, saved progress, leaderboards and the daily tournament in SQLite.
// Start it in this folder:   node server.js        (port 8080, or set PORT)
// Database: DB_PATH / SQLITE_PATH (default ./neon-snake.db).
// Friends on the same Wi-Fi open  http://<this PC's address>:8080  and join with the room code.
'use strict';
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto'), os = require('os');
const { DatabaseSync } = require('node:sqlite');

const PORT = +process.env.PORT || 8080;
const ROOT = __dirname;
const DB_PATH = process.env.DB_PATH || process.env.SQLITE_PATH || path.join(ROOT, 'neon-snake.db');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.json': 'application/json',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg' };

// ---------- SQLite (default) ----------
// users:    id(lower-case name), name, salt, hash, created, skin, stats JSON, prize, notes JSON, state_json, state_at
// sessions: token, user_id, exp (ms epoch)       (expired rows cleaned on access)
// tours:    id('YYYY-MM-DD'), paid, entries JSON { name: { score, at } }
let db;
const STATS0 = () => ({ games: 0, foods: 0, time: 0, best: { easy: 0, medium: 0, hard: 0 }, wins: 0, losses: 0, draws: 0, coopBest: 0, tourWins: 0, tourPlayed: 0 });
const rowToUser = r => {
  if (!r) return null;
  return { _id: r.id, name: r.name, salt: r.salt, hash: r.hash, created: r.created, skin: r.skin, stats: JSON.parse(r.stats), prize: r.prize || 0, notes: JSON.parse(r.notes || '[]'), state: r.state_json ? { json: r.state_json, at: r.state_at || 0 } : null };
};
function openDb() {
  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
  db = new DatabaseSync(DB_PATH);
  db.exec(`PRAGMA journal_mode=WAL;
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, salt TEXT NOT NULL, hash TEXT NOT NULL,
      created INTEGER NOT NULL, skin TEXT NOT NULL, stats TEXT NOT NULL,
      prize INTEGER NOT NULL DEFAULT 0, notes TEXT NOT NULL DEFAULT '[]',
      state_json TEXT, state_at INTEGER
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY, user_id TEXT NOT NULL, exp INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS sessions_exp ON sessions(exp);
    CREATE TABLE IF NOT EXISTS sessions_user ON sessions(user_id);
    CREATE TABLE IF NOT EXISTS tours (
      id TEXT PRIMARY KEY, paid INTEGER NOT NULL DEFAULT 0, entries TEXT NOT NULL DEFAULT '{}'
    );`);
}
const dbGet = (sql, ...a) => db.prepare(sql).get(...a);
const dbAll = (sql, ...a) => db.prepare(sql).all(...a);
const dbRun = (sql, ...a) => db.prepare(sql).run(...a);
function cleanExpiredSessions() { dbRun('DELETE FROM sessions WHERE exp < ?', Date.now()); }

// ---------- accounts ----------
const NAME_RE = /^[A-Za-z0-9_]{3,16}$/;
const SESSION_MS = 30 * 24 * 3600 * 1000;
const STATE_MAX = 300 * 1024;   // one player's saved progress
const hashPw = (pw, salt) => crypto.scryptSync(pw, salt, 64).toString('hex');
async function userOf(token) {
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return null;
  cleanExpiredSessions();
  const S = dbGet('SELECT token, user_id, exp FROM sessions WHERE token = ?', token);
  if (!S || S.exp < Date.now()) return null;
  return rowToUser(dbGet('SELECT * FROM users WHERE id = ?', S.user_id));
}
const pubUser = u => ({ name: u.name, skin: u.skin, joined: u.created, stats: u.stats });
const tries = new Map();   // ip -> { n, t }: slows down password guessing
function tooMany(ip) {
  const now = Date.now(), T = tries.get(ip) || { n: 0, t: now };
  if (now - T.t > 60000) { T.n = 0; T.t = now; }
  T.n++; tries.set(ip, T); return T.n > 10;
}
async function newSession(u) {
  const token = crypto.randomBytes(32).toString('hex');
  dbRun('INSERT INTO sessions(token, user_id, exp) VALUES(?,?,?)', token, u._id, Date.now() + SESSION_MS);
  return token;
}
// progress from the page: an object of string values (the game's own save keys)
function cleanState(d) {
  if (!d || typeof d !== 'object' || Array.isArray(d)) return null;
  const e = Object.entries(d);
  if (e.length > 200 || e.some(([k, v]) => typeof v !== 'string' || k.length > 40)) return null;
  const json = JSON.stringify(d); return json.length > STATE_MAX ? null : json;
}

// ---------- daily tournament: same map and speed for everyone, best score of the day counts ----------
const MAP_KEYS = ['open', 'arena', 'pillars', 'corridors', 'rooms'];
const PRIZES = [300, 200, 100], PRIZE_ALL = 20;
const dayKey = (d = new Date()) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
function tourInfo(id = dayKey()) {
  let h = 2166136261; for (const c of 'tour' + id) h = Math.imul(h ^ c.charCodeAt(0), 16777619); h >>>= 0;
  const end = new Date(); end.setHours(24, 0, 0, 0);
  return { id, map: MAP_KEYS[h % MAP_KEYS.length], diff: 'medium', endsIn: end - Date.now() };
}
const ranking = T => Object.entries((T && T.entries) || {}).sort((a, b) => b[1].score - a[1].score || a[1].at - b[1].at);
async function payTours() {   // finished days: top 3 win coins, everyone who played gets a little
  const open = dbAll('SELECT id, entries FROM tours WHERE id < ? AND paid = 0', dayKey());
  for (const row of open) {
    const r = dbRun('UPDATE tours SET paid = 1 WHERE id = ? AND paid = 0', row.id);
    if (!r.changes) continue;   // another request paid it already
    const T = { _id: row.id, entries: JSON.parse(row.entries || '{}') };
    for (const [i, [k]] of ranking(T).entries()) {
      const c = PRIZES[i] || PRIZE_ALL;
      const u = rowToUser(dbGet('SELECT * FROM users WHERE id = ?', k));
      if (!u) continue;
      const stats = { ...u.stats, tourPlayed: (u.stats.tourPlayed || 0) + 1, tourWins: (u.stats.tourWins || 0) + (i === 0 ? 1 : 0) };
      const notes = [...(u.notes || []), `Tournament ${row.id}: place ${i + 1} - +${c} coins`];
      dbRun('UPDATE users SET prize = prize + ?, stats = ?, notes = ? WHERE id = ?', c, JSON.stringify(stats), JSON.stringify(notes), k);
    }
  }
}
async function namesOf(keys) {
  if (!keys.length) return {};
  const ph = keys.map(() => '?').join(',');
  const us = dbAll(`SELECT id, name, skin FROM users WHERE id IN (${ph})`, ...keys);
  return Object.fromEntries(us.map(u => [u.id, u]));
}

// ---------- JSON API ----------
function readBody(req, limit) {
  return new Promise((ok, bad) => {
    let n = 0; const parts = [];
    req.on('data', d => { n += d.length; if (n > limit) { bad(new Error('Too big')); req.destroy(); } else parts.push(d); });
    req.on('end', () => { try { ok(parts.length ? JSON.parse(Buffer.concat(parts).toString('utf8')) : {}); } catch { bad(new Error('Bad JSON')); } });
    req.on('error', bad);
  });
}
const json = (res, code, o) => { res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(o)); };
const intIn = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
async function api(req, res, p) {
  if (!db) return json(res, 503, { error: 'Database is not available.' });
  const ip = req.socket.remoteAddress || '';
  const token = (req.headers.authorization || '').replace(/^Bearer /, '');
  const me = await userOf(token);
  const route = req.method + ' ' + p;
  const need = () => { if (!me) { json(res, 401, { error: 'Please sign in' }); return false; } return true; };
  const body = req.method === 'POST' || req.method === 'PUT' ? await readBody(req, STATE_MAX + 64 * 1024) : {};
  switch (route) {
    case 'POST /api/register': {
      if (tooMany(ip)) return json(res, 429, { error: 'Too many tries. Wait a minute.' });
      const name = String(body.name || ''), pw = String(body.password || '');
      if (!NAME_RE.test(name)) return json(res, 400, { error: 'Name: 3-16 letters, numbers or _' });
      if (pw.length < 6 || pw.length > 64) return json(res, 400, { error: 'Password: 6 to 64 characters' });
      const salt = crypto.randomBytes(16).toString('hex');
      const state = body.state ? cleanState(body.state) : null;   // a guest's progress moves into the new account
      const u = { _id: name.toLowerCase(), name, salt, hash: hashPw(pw, salt), created: Date.now(), skin: /^[a-z]{1,12}$/.test(body.skin) ? body.skin : 'classic',
        stats: STATS0(), prize: 0, notes: [], state: state ? { json: state, at: Date.now() } : null };
      try { dbRun('INSERT INTO users(id,name,salt,hash,created,skin,stats,prize,notes,state_json,state_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)', u._id, u.name, u.salt, u.hash, u.created, u.skin, JSON.stringify(u.stats), u.prize, JSON.stringify(u.notes), u.state ? u.state.json : null, u.state ? u.state.at : null); } catch (e) { if (String(e.message||'').includes('UNIQUE')) return json(res, 409, { error: 'That name is taken' }); throw e; }
      return json(res, 200, { token: await newSession(u), me: pubUser(u) });
    }
    case 'POST /api/login': {
      if (tooMany(ip)) return json(res, 429, { error: 'Too many tries. Wait a minute.' });
      const u = rowToUser(dbGet('SELECT * FROM users WHERE id = ?', String(body.name || '').toLowerCase())), pw = String(body.password || '').slice(0, 64);
      const ok = u && crypto.timingSafeEqual(Buffer.from(hashPw(pw, u.salt), 'hex'), Buffer.from(u.hash, 'hex'));
      if (!ok) return json(res, 401, { error: 'Wrong name or password' });
      return json(res, 200, { token: await newSession(u), me: pubUser(u) });
    }
    case 'POST /api/logout': { if (token) dbRun('DELETE FROM sessions WHERE token = ?', token); return json(res, 200, {}); }
    case 'GET /api/me': {
      if (!need()) return;
      await payTours();
      const u = rowToUser(dbGet('SELECT * FROM users WHERE id = ?', me._id));
      const prize = u.prize || 0, notes = u.notes || [];
      dbRun('UPDATE users SET prize = 0, notes = ? WHERE id = ?', '[]', me._id);
      return json(res, 200, { me: pubUser(u), prize, notes });
    }
    case 'POST /api/profile': {
      if (!need()) return;
      const skin = /^[a-z]{1,12}$/.test(body.skin) ? body.skin : me.skin;
      if (skin !== me.skin) dbRun('UPDATE users SET skin = ? WHERE id = ?', skin, me._id);
      return json(res, 200, { me: pubUser({ ...me, skin }) });
    }
    case 'GET /api/state': {   // everything the game remembers for this player
      if (!need()) return;
      return json(res, 200, { me: pubUser(me), data: me.state ? JSON.parse(me.state.json) : null, at: me.state ? me.state.at : 0 });
    }
    case 'PUT /api/state': {
      if (!need()) return;
      const state = cleanState(body.data); if (!state) return json(res, 400, { error: 'Bad save data' });
      const at = Date.now(); dbRun('UPDATE users SET state_json = ?, state_at = ? WHERE id = ?', state, at, me._id);
      return json(res, 200, { at });
    }
    case 'POST /api/score': {
      if (!need()) return;
      const { diff, map, score, foods = 0, time = 0, tour } = body;
      if (!['easy', 'medium', 'hard'].includes(diff) || !MAP_KEYS.includes(map) || !intIn(score, 0, 1e6) || !intIn(foods, 0, 1e5) || !intIn(time, 0, 86400))
        return json(res, 400, { error: 'Bad score' });
      const newBest = score > me.stats.best[diff];
      const stats = { ...me.stats, games: (me.stats.games||0)+1, foods: (me.stats.foods||0)+foods, time: (me.stats.time||0)+time, best: { ...me.stats.best, [diff]: Math.max(me.stats.best[diff]||0, score) } };
      dbRun('UPDATE users SET stats = ? WHERE id = ?', JSON.stringify(stats), me._id);
      let tr = null;
      const T0 = tourInfo();
      if (tour && tour === T0.id && map === T0.map && diff === T0.diff) {
        dbRun('INSERT OR IGNORE INTO tours(id, paid, entries) VALUES(?,0,?)', T0.id, '{}');
        const row = dbGet('SELECT entries FROM tours WHERE id = ?', T0.id);
        const entries = JSON.parse(row.entries || '{}');
        const prev = entries[me._id];
        if (!prev || score > prev.score) { entries[me._id] = { score, at: Date.now() }; dbRun('UPDATE tours SET entries = ? WHERE id = ?', JSON.stringify(entries), T0.id); }
        const R = ranking({ entries });
        const mine = R.find(([n]) => n === me._id);
        tr = { rank: R.findIndex(([n]) => n === me._id) + 1, of: R.length, best: mine ? mine[1].score : score };
      }
      return json(res, 200, { newBest, tour: tr });
    }
    case 'GET /api/tour': {
      await payTours();
      const info = tourInfo();
      const row = dbGet('SELECT entries FROM tours WHERE id = ?', info.id);
      const T = row ? { _id: info.id, entries: JSON.parse(row.entries || '{}') } : { _id: info.id, entries: {} };
      const R = ranking(T).slice(0, 50), y = new Date(); y.setDate(y.getDate() - 1);
      const yrow = dbGet('SELECT entries FROM tours WHERE id = ?', dayKey(y));
      const L = ranking(yrow ? { entries: JSON.parse(yrow.entries || '{}') } : null).slice(0, 3);
      const N = await namesOf([...R, ...L].map(([k]) => k));
      const list = R.map(([k, e]) => ({ name: N[k] ? N[k].name : k, skin: N[k] ? N[k].skin : 'classic', score: e.score }));
      const last = L.map(([k, e]) => ({ name: N[k] ? N[k].name : k, score: e.score }));
      const mine = me && T.entries[me._id];
      return json(res, 200, { ...info, prizes: PRIZES, prizeAll: PRIZE_ALL, list, last, me: mine ? mine.score : null, players: Object.keys(T.entries || {}).length });
    }
  }
  if (req.method === 'GET' && p === '/api/board') {
    const b = new URL(req.url, 'http://x').searchParams.get('b');
    const field = { easy: ['best','easy'], medium: ['best','medium'], hard: ['best','hard'], wins: ['wins'], coop: ['coopBest'] }[b];
    if (!field) return json(res, 400, { error: 'Unknown board' });
    const rows = dbAll('SELECT name, skin, stats FROM users');
    const list = rows.map(r => { const stats = JSON.parse(r.stats || '{}'); const v = field.reduce((o,k)=> (o||{})[k], stats) || 0; return { name: r.name, skin: r.skin, v }; })
      .filter(x => x.v > 0).sort((a,b)=> b.v - a.v).slice(0, 50);
    return json(res, 200, { list });
  }
  if (req.method === 'GET' && p.startsWith('/api/user/')) {
    const u = rowToUser(dbGet('SELECT * FROM users WHERE id = ?', p.slice(10).toLowerCase()));
    return u ? json(res, 200, { user: pubUser(u) }) : json(res, 404, { error: 'No such player' });
  }
  json(res, 404, { error: 'Not found' });
}

// ---------- static files (only this folder, no dotfiles, not the server itself) ----------
const server = http.createServer((req, res) => {
  let p;
  try { p = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { res.writeHead(400); return res.end(); }
  if (p.startsWith('/api/')) return api(req, res, p).catch(e => { if (!res.headersSent) json(res, 400, { error: e.message || 'Error' }); });
  if (p === '/') p = '/index.html';
  const file = path.join(ROOT, path.normalize(p));
  const base = path.basename(file);
  if (!file.startsWith(ROOT + path.sep) || base.startsWith('.') || base === 'server.js' || /^package(-lock)?\.json$/.test(base) || p.includes('/.') || p.split('/').includes('node_modules')) { res.writeHead(404); return res.end('Not found'); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(data);
  });
});

// ---------- minimal WebSocket (RFC 6455, text frames) ----------
let nextId = 1;
class Conn {
  constructor(sock) {
    this.sock = sock; this.id = nextId++; this.buf = Buffer.alloc(0); this.parts = []; this.room = null; this.name = 'Player'; this.skin = 'classic';
    this.msgs = 0; this.msgT = Date.now();
    sock.on('data', d => this.data(d));
    sock.on('close', () => leave(this));
    sock.on('error', () => {});
  }
  data(d) {
    this.buf = Buffer.concat([this.buf, d]);
    if (this.buf.length > 1 << 20) return this.sock.destroy();
    for (;;) {
      const b = this.buf; if (b.length < 2) return;
      const fin = b[0] & 0x80, op = b[0] & 0x0f, masked = b[1] & 0x80;
      let len = b[1] & 0x7f, o = 2;
      if (len === 126) { if (b.length < 4) return; len = b.readUInt16BE(2); o = 4; }
      else if (len === 127) { if (b.length < 10) return; len = Number(b.readBigUInt64BE(2)); o = 10; }
      if (!masked || len > 256 * 1024) return this.sock.destroy();   // clients must mask; messages are small
      if (b.length < o + 4 + len) return;
      const mask = b.subarray(o, o + 4), pl = Buffer.from(b.subarray(o + 4, o + 4 + len));
      for (let i = 0; i < pl.length; i++) pl[i] ^= mask[i & 3];
      this.buf = b.subarray(o + 4 + len);
      if (op === 8) { this.frame(8, Buffer.alloc(0)); this.sock.end(); return; }
      if (op === 9) { this.frame(10, pl); continue; }
      if (op === 10) continue;
      if (op === 1 || op === 0) {
        this.parts.push(pl);
        if (fin) {
          const text = Buffer.concat(this.parts).toString('utf8'); this.parts = [];
          // simple flood guard: at most 60 messages a second
          const now = Date.now(); if (now - this.msgT > 1000) { this.msgT = now; this.msgs = 0; }
          if (++this.msgs > 60) continue;
          let m; try { m = JSON.parse(text); } catch { continue; }
          if (m && typeof m === 'object') onMessage(this, m);
        }
      }
    }
  }
  frame(op, pl) {
    if (this.sock.destroyed) return;
    const n = pl.length; let h;
    if (n < 126) h = Buffer.from([0x80 | op, n]);
    else if (n < 65536) { h = Buffer.alloc(4); h[0] = 0x80 | op; h[1] = 126; h.writeUInt16BE(n, 2); }
    else { h = Buffer.alloc(10); h[0] = 0x80 | op; h[1] = 127; h.writeBigUInt64BE(BigInt(n), 2); }
    this.sock.write(Buffer.concat([h, pl]));
  }
  send(o) { this.frame(1, Buffer.from(JSON.stringify(o))); }
}
server.on('upgrade', (req, sock) => {
  let p = ''; try { p = new URL(req.url, 'http://x').pathname; } catch {}
  const key = req.headers['sec-websocket-key'];
  if (p !== '/ws' || !key || String(req.headers.upgrade).toLowerCase() !== 'websocket') return sock.destroy();
  const accept = crypto.createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  sock.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + accept + '\r\n\r\n');
  sock.setNoDelay(true);
  new Conn(sock);
});

// ---------- rooms ----------
const rooms = new Map();
const CODE_ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ';   // no I or O: easy to read out loud
const newCode = () => { for (;;) { let c = ''; for (let i = 0; i < 4; i++) c += CODE_ABC[crypto.randomInt(CODE_ABC.length)]; if (!rooms.has(c)) return c; } };
const cleanName = n => String(n || '').replace(/[^\p{L}\p{N} _.-]/gu, '').trim().slice(0, 12) || 'Player';
const cleanSkin = s => /^[a-z]{1,12}$/.test(String(s)) ? String(s) : 'classic';
const int = (v, lo, hi, d) => Number.isInteger(v) && v >= lo && v <= hi ? v : d;
const lanAddrs = () => Object.values(os.networkInterfaces()).flat().filter(a => a && a.family === 'IPv4' && !a.internal).map(a => `http://${a.address}:${PORT}`);

const FOODS = [['apple', 10, 0, 3], ['plum', 20, 1, 1]];   // kind, points, extra growth, weight
const pickFood = () => { const w = FOODS.reduce((a, f) => a + f[3], 0); let r = Math.random() * w; for (const f of FOODS) if ((r -= f[3]) < 0) return f; return FOODS[0]; };
const MAX_PLAYERS = 2;
const accountName = c => c.user ? c.userName : null;

function onMessage(c, m) {
  switch (m.t) {
    case 'auth': { userOf(String(m.token || '')).then(u => { c.user = u ? u._id : null; c.userName = u ? u.name : null; }).catch(() => {}); break; }
    case 'list': {   // open public rooms waiting for a player
      c.send({ t: 'rooms', list: [...rooms.values()].filter(r => r.pub && r.state === 'lobby' && r.players.length < MAX_PLAYERS)
        .slice(0, 30).map(r => ({ code: r.code, host: r.players[0].name, guest: !r.players[0].user, skin: r.players[0].skin, mode: r.mode, map: r.map, diff: r.diff.label })) });
      break;
    }
    case 'create': {
      if (c.room) leave(c);
      const C = int(m.C, 10, 80, 24), R = int(m.R, 12, 40, 16);
      const walls = Array.isArray(m.walls) ? m.walls.slice(0, 600).filter(w => Array.isArray(w) && int(w[0], 0, C - 1, -1) >= 0 && int(w[1], 0, R - 1, -1) >= 0) : [];
      const d = m.diff || {};
      const room = {
        code: newCode(), players: [], state: 'lobby', mode: m.mode === 'coop' ? 'coop' : 'versus', C, R, walls,
        wallSet: new Set(walls.map(w => w[0] + ',' + w[1])), map: String(m.map || 'Open').slice(0, 20),
        diff: { label: String(d.label || 'Easy').slice(0, 12), base: int(d.base, 60, 400, 250), min: int(d.min, 50, 400, 175), dec: int(d.dec, 0, 30, 6) },
        snakes: [], timer: null, timers: [], pub: m.pub !== false,
      };
      rooms.set(room.code, room);
      c.name = accountName(c) || cleanName(m.name); c.skin = cleanSkin(m.skin);
      room.players.push(c); c.room = room; sendRoom(room);
      break;
    }
    case 'join': {
      const room = rooms.get(String(m.code || '').toUpperCase());
      if (!room) return c.send({ t: 'err', msg: 'No room with that code' });
      if (room.players.includes(c)) return sendRoom(room);
      if (room.players.length >= MAX_PLAYERS) return c.send({ t: 'err', msg: 'That room is full' });
      if (room.state !== 'lobby') return c.send({ t: 'err', msg: 'That game has already started' });
      if (c.room) leave(c);
      c.name = accountName(c) || cleanName(m.name); c.skin = cleanSkin(m.skin);
      room.players.push(c); c.room = room; sendRoom(room);
      break;
    }
    case 'set': {   // host changes the mode in the lobby
      const room = c.room; if (!room || room.players[0] !== c || room.state !== 'lobby') return;
      if (m.mode === 'coop' || m.mode === 'versus') room.mode = m.mode;
      sendRoom(room); break;
    }
    case 'start': {
      const room = c.room; if (!room || room.players[0] !== c || room.state !== 'lobby') return;
      if (room.players.length < 2) return c.send({ t: 'err', msg: 'Waiting for a second player' });
      startGame(room); break;
    }
    case 'dir': {
      const room = c.room; if (!room || room.state !== 'play') return;
      const s = room.snakes.find(s => s.id === c.id); if (!s || !s.alive) return;
      const x = m.x | 0, y = m.y | 0;
      if (Math.abs(x) + Math.abs(y) !== 1) return;
      const last = s.q.length ? s.q[s.q.length - 1] : s.d;
      if ((x === -last.x && y === -last.y) || (x === last.x && y === last.y) || s.q.length >= 3) return;
      s.q.push({ x, y }); break;
    }
    case 'leave': leave(c); break;
  }
}
function sendRoom(room) {
  const addrs = lanAddrs();
  for (const p of room.players) p.send({
    t: 'room', code: room.code, myId: p.id, host: room.players[0] === p, mode: room.mode, map: room.map, diff: room.diff.label, state: room.state,
    C: room.C, R: room.R, walls: room.walls, players: room.players.map(q => ({ id: q.id, name: q.name, skin: q.skin, guest: !q.user })), addrs,
  });
}
function broadcast(room, o) { for (const p of room.players) p.send(o); }
function stopTimers(room) { clearTimeout(room.timer); room.timer = null; room.timers.forEach(clearTimeout); room.timers = []; }
function leave(c) {
  const room = c.room; if (!room) return;
  c.room = null; room.players = room.players.filter(p => p !== c);
  if (!room.players.length) { stopTimers(room); rooms.delete(room.code); return; }
  if (room.state !== 'lobby') {
    const s = room.snakes.find(s => s.id === c.id); if (s) { s.alive = false; s.gone = true; s.respawnAt = 0; }
    endGame(room, c.name + ' left the game');
  } else sendRoom(room);
}

// ---------- the match: the server moves every snake, so both players see the same game ----------
const key = (x, y) => x + ',' + y;
function occupied(room, x, y) {
  if (room.wallSet.has(key(x, y))) return true;
  if (room.food && room.food.x === x && room.food.y === y) return true;
  if (room.gold && room.gold.x === x && room.gold.y === y) return true;
  return room.snakes.some(s => s.alive && s.body.some(b => b.x === x && b.y === y));
}
function freeCell(room) {
  for (let i = 0; i < 3000; i++) {
    const x = Math.random() * room.C | 0, y = 2 + (Math.random() * (room.R - 2) | 0);   // rows 0-1 sit under the HUD
    if (!occupied(room, x, y)) return { x, y };
  }
  return null;
}
function spawnFood(room) { const p = freeCell(room); const f = pickFood(); room.food = p && { ...p, k: f[0], pts: f[1], extra: f[2] }; }
// start lanes: the map layouts keep the middle three columns clear around the start
function startBody(room, i) { const cx = room.C >> 1, cy = (room.R >> 1) + 3, x = cx + (i ? 1 : -1); return [0, 1, 2].map(k => ({ x, y: cy + k })); }
function spawnSpot(room, s) {
  const lane = startBody(room, s.i), ok = cells => cells.every(p => p.x >= 0 && p.y >= 2 && p.x < room.C && p.y < room.R && !occupied(room, p.x, p.y));
  if (ok([...lane, { x: lane[0].x, y: lane[0].y - 1 }])) return lane;
  for (let t = 0; t < 2000; t++) {
    const x = Math.random() * room.C | 0, y = 3 + (Math.random() * (room.R - 5) | 0);
    const body = [0, 1, 2].map(k => ({ x, y: y + k }));
    if (ok([...body, { x, y: y - 1 }, { x, y: y - 2 }])) return body;
  }
  return null;
}
function startGame(room) {
  stopTimers(room);
  room.state = 'count'; room.eaten = 0; room.stepMs = room.diff.base; room.lives = room.mode === 'coop' ? 3 : 0; room.gold = null; room.food = null; room.tickN = 0;
  room.snakes = room.players.map((p, i) => ({ id: p.id, user: p.user || null, i, name: p.name, skin: p.skin, body: startBody(room, i), d: { x: 0, y: -1 }, q: [], pend: 0, alive: true, sc: 0, respawnAt: 0, resp: false }));
  spawnFood(room);
  sendRoom(room);
  broadcast(room, { t: 'go', mode: room.mode, snakes: room.snakes.map(s => ({ id: s.id, name: s.name, skin: s.skin })) });
  sendTick(room, []);
  [3, 2, 1].forEach((n, k) => room.timers.push(setTimeout(() => broadcast(room, { t: 'count', n }), k * 800)));
  room.timers.push(setTimeout(() => { broadcast(room, { t: 'count', n: 0 }); room.state = 'play'; room.timer = setTimeout(() => tick(room), room.stepMs); }, 2400));
}
function sendTick(room, ev) {
  const g = room.gold;
  broadcast(room, {
    t: 'tick', n: room.tickN, ms: room.stepMs, ev, lv: room.lives, mode: room.mode,
    s: room.snakes.map(s => ({ id: s.id, b: s.body.flatMap(p => [p.x, p.y]), d: [s.d.x, s.d.y], a: s.alive, sc: s.sc, r: s.resp, w: !s.alive && s.respawnAt > 0 })),
    f: room.food && { x: room.food.x, y: room.food.y, k: room.food.k }, g: g && { x: g.x, y: g.y, t: Math.max(0, (g.until - Date.now()) / 1000) },
  });
  for (const s of room.snakes) s.resp = false;
}
function kill(room, s, ev) {
  s.alive = false; ev.push({ e: 'die', id: s.id });
  if (room.mode === 'coop' && room.lives > 0) { room.lives--; s.respawnAt = Date.now() + 2000; } else s.respawnAt = 0;
}
function tick(room) {
  if (room.state !== 'play') return;
  room.tickN++;
  const S = room.snakes, ev = [], now = Date.now(), versus = room.mode === 'versus';
  // co-op: a snake that crashed comes back after 2 seconds while the team has lives
  for (const s of S) if (!s.alive && s.respawnAt && now >= s.respawnAt && !s.gone) {
    const body = spawnSpot(room, s);
    if (body) { Object.assign(s, { body, d: { x: 0, y: -1 }, q: [], pend: 0, alive: true, respawnAt: 0, resp: true }); ev.push({ e: 'resp', id: s.id }); }
  }
  const moving = S.filter(s => s.alive && !s.resp);
  for (const s of moving) { if (s.q.length) s.d = s.q.shift(); s.nh = { x: s.body[0].x + s.d.x, y: s.body[0].y + s.d.y }; }
  // eating
  let ate = false;
  for (const s of moving) {
    const h = s.nh; s.grow = s.pend > 0; if (s.pend > 0) s.pend--;
    if (room.food && h.x === room.food.x && h.y === room.food.y) {
      const f = room.food; room.food = null; ate = true; room.eaten++;
      s.sc += f.pts; s.grow = true; s.pend += f.extra; ev.push({ e: 'eat', id: s.id, x: h.x, y: h.y, k: f.k, p: f.pts });
    }
    if (room.gold && h.x === room.gold.x && h.y === room.gold.y) {
      const quick = Math.floor(Math.max(0, room.gold.until - now) / 100);   // faster = more, like single player
      room.gold = null; s.sc += 50 + quick; s.grow = true; ev.push({ e: 'eat', id: s.id, x: h.x, y: h.y, k: 'gold', p: 50 + quick });
    }
  }
  for (const s of moving) { s.body.unshift(s.nh); if (!s.grow) s.body.pop(); }
  // crashes: walls, edges, yourself and (versus) the other snake; two heads meeting = both out
  const dead = new Set();
  for (const s of moving) {
    const h = s.body[0];
    if (h.x < 0 || h.y < 0 || h.x >= room.C || h.y >= room.R || room.wallSet.has(key(h.x, h.y))) { dead.add(s); continue; }
    for (let k = 1; k < s.body.length; k++) if (s.body[k].x === h.x && s.body[k].y === h.y) { dead.add(s); break; }
    if (dead.has(s) || !versus) continue;
    for (const o of S) if (o !== s && (o.alive || dead.has(o)) && o.body.some(b => b.x === h.x && b.y === h.y)) { dead.add(s); break; }
  }
  for (const s of dead) kill(room, s, ev);
  if (!room.food) spawnFood(room);
  if (ate && room.eaten % 5 === 0 && !room.gold) { const p = freeCell(room); if (p) room.gold = { ...p, until: now + 7000 }; }
  if (room.gold && now >= room.gold.until) room.gold = null;
  room.stepMs = Math.max(room.diff.min, Math.round(room.diff.base - room.eaten * room.diff.dec / 2));   // shared speed-up
  sendTick(room, ev);
  // round over?
  const alive = S.filter(s => s.alive);
  if (versus && alive.length <= 1) return room.timers.push(setTimeout(() => endGame(room), 1300));
  if (!versus && !alive.length && !S.some(s => s.respawnAt && !s.gone)) return room.timers.push(setTimeout(() => endGame(room), 1300));
  room.timer = setTimeout(() => tick(room), room.stepMs);
}
function endGame(room, why = '') {
  if (room.state === 'lobby') return;
  stopTimers(room); room.state = 'lobby';
  const S = room.snakes, alive = S.filter(s => s.alive && !s.gone);
  let win = -1;
  if (room.mode === 'versus') {
    if (alive.length === 1) win = alive[0].id;
    else { const top = Math.max(...S.map(s => s.sc)); const best = S.filter(s => s.sc === top); if (best.length === 1) win = best[0].id; }
  }
  const team = S.reduce((a, s) => a + s.sc, 0);
  for (const s of S) {
    if (!s.user || !db) continue;
    try {
      const u = rowToUser(dbGet('SELECT * FROM users WHERE id = ?', s.user)); if (!u) continue;
      const stats = { ...u.stats };
      if (room.mode === 'versus') { const k = win === -1 ? 'draws' : win === s.id ? 'wins' : 'losses'; stats[k] = (stats[k] || 0) + 1; }
      else { stats.coopBest = Math.max(stats.coopBest || 0, team); }
      dbRun('UPDATE users SET stats = ? WHERE id = ?', JSON.stringify(stats), s.user);
    } catch (e) { console.error('Could not save result:', e.message); }
  }
  broadcast(room, { t: 'over', mode: room.mode, win, why, team: S.reduce((a, s) => a + s.sc, 0), sc: S.map(s => ({ id: s.id, name: s.name, skin: s.skin, sc: s.sc, len: s.body.length })) });
  sendRoom(room);
}

try { openDb(); console.log(`  Database:       ${DB_PATH}`); }
catch (e) { console.error(`  Database could not be opened at ${DB_PATH}: ${e.message}`); }
server.listen(PORT, '0.0.0.0', () => {
  console.log(`Neon Snake server running`);
  console.log(`  This PC:        http://localhost:${PORT}`);
  for (const a of lanAddrs()) console.log(`  Same Wi-Fi:     ${a}`);
});
