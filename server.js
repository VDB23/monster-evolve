/* Monster Evolve.io — online game server. Zero dependencies: needs only Node.js 18+.
   Run:  node server.js        (PORT env var sets the port, default 8080)
   Serves the game at http://host:PORT/ and the multiplayer socket at ws(s)://host:PORT/ws */
'use strict';
const http = require('http'), crypto = require('crypto'), fs = require('fs'), path = require('path');
const S = require('./shared.js');

const PORT = +process.env.PORT || 8080;
const MAX_HUMANS = 16;          // real players per room
const ROOM_SIZE = 30;           // bots fill the room up to this many monsters
const TICK = 1 / 30, SEND_EVERY = 2; // simulate at 30 Hz, send snapshots at 15 Hz
const HAT_IDS = ['party','flower','cap','bow','horns','tophat','halo','crown'];
function cleanSkin(s) { s = String(s || '').slice(0, 20); const [h, t] = s.split('|'); return (HAT_IDS.includes(h) ? h : '') + (t === 'r' ? '|r' : ''); }
const BAD = ['fuck','shit','bitch','nigg','fag','cunt','dick','pussy','whore','slut','rape','nazi','hitler','porn','sex'];

function cleanName(n) {
  n = String(n || '').normalize('NFKC').replace(/[^\p{L}\p{N} _.\-!?]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 14);
  const low = n.toLowerCase().replace(/[^a-z]/g, '');
  if (!n || BAD.some(b => low.includes(b))) return 'Monster' + Math.floor(Math.random() * 900 + 100);
  return n;
}

/* ---------- minimal WebSocket (RFC 6455) ---------- */
class Conn {
  constructor(sock) {
    this.sock = sock; this.buf = Buffer.alloc(0); this.open = true; this.last = Date.now();
    sock.on('data', d => this.onData(d)); sock.on('close', () => this.close()); sock.on('error', () => this.close());
  }
  onData(d) {
    this.buf = Buffer.concat([this.buf, d]);
    if (this.buf.length > 65536) return this.close();
    while (this.buf.length >= 2) {
      const op = this.buf[0] & 15, masked = this.buf[1] & 128; let len = this.buf[1] & 127, off = 2;
      if (len === 126) { if (this.buf.length < 4) return; len = this.buf.readUInt16BE(2); off = 4; }
      else if (len === 127) return this.close();
      if (!masked) return this.close();
      if (this.buf.length < off + 4 + len) return;
      const mask = this.buf.subarray(off, off + 4), data = Buffer.alloc(len);
      for (let i = 0; i < len; i++) data[i] = this.buf[off + 4 + i] ^ mask[i & 3];
      this.buf = this.buf.subarray(off + 4 + len);
      this.last = Date.now();
      if (op === 8) return this.close();
      if (op === 9) { this.frame(10, data); continue; }
      if (op === 1 && this.onMessage) { try { this.onMessage(JSON.parse(data.toString('utf8'))); } catch (e) {} }
    }
  }
  frame(op, payload) {
    if (!this.open) return; const len = payload.length; let h;
    if (len < 126) h = Buffer.from([128 | op, len]);
    else if (len < 65536) { h = Buffer.alloc(4); h[0] = 128 | op; h[1] = 126; h.writeUInt16BE(len, 2); }
    else { h = Buffer.alloc(10); h[0] = 128 | op; h[1] = 127; h.writeBigUInt64BE(BigInt(len), 2); }
    try { this.sock.write(Buffer.concat([h, payload])); } catch (e) { this.close(); }
  }
  send(o) { this.frame(1, Buffer.from(JSON.stringify(o))); }
  busy() { return this.sock.writableLength > 512 * 1024; }
  close() { if (!this.open) return; this.open = false; try { this.sock.destroy(); } catch (e) {} if (this.onClose) this.onClose(); }
}

/* ---------- rooms ---------- */
const rooms = new Map();
function newRoomId() { let id; do { id = crypto.randomBytes(3).toString('hex'); } while (rooms.has(id)); return id; }
class Room {
  constructor(id, priv) { this.id = id; this.priv = !!priv; this.world = new S.World({ bots: ROOM_SIZE }); this.clients = new Set(); this.tick = 0; this.kills = []; this.emptySince = Date.now(); }
  step(dt) {
    const w = this.world;
    w.botTarget = Math.max(8, ROOM_SIZE - this.clients.size);
    w.events.length = 0; w.step(dt);
    for (const ev of w.events) if (ev.k === 'kill') {
      this.kills.push([ev.a.id, ev.b.id]);
      if (ev.b.human) for (const c of this.clients) if (c.ent === ev.b) c.conn.send({ t: 'dead', by: ev.a.name });
    }
    if (++this.tick % SEND_EVERY === 0) this.broadcast();
  }
  broadcast() {
    const w = this.world;
    const ents = [], live = w.ents.filter(e => e.alive);
    for (const e of live) ents.push([e.id, Math.round(e.x), Math.round(e.y), Math.floor(e.xp), Math.round(e.ang * 100), (e.dash > 0 ? 1 : 0) | (e.inv > 0 ? 2 : 0) | (e.chomp > 0.3 ? 4 : 0) | (e.human ? 8 : 0)]);
    const orbs = []; for (const i of w.orbChanged) { const o = w.orbs[i]; orbs.push([i, o.x, o.y, o.v, o.h, o.gold ? 1 : 0]); }
    w.orbChanged.clear();
    const kills = this.kills; this.kills = [];
    for (const c of this.clients) {
      if (!c.conn.open || c.conn.busy()) continue;
      const names = []; for (const e of live) if (!c.known.has(e.id)) { c.known.add(e.id); if (e.skin == null) e.skin = Math.random() < 0.35 ? HAT_IDS[Math.floor(Math.random() * HAT_IDS.length)] : ''; names.push([e.id, e.name, e.skin]); }
      const me = c.ent ? [Math.floor(c.ent.xp), c.ent.kills, Math.round(c.ent.dashCd * 10), c.ent.alive ? 1 : 0] : null;
      c.conn.send({ t: 's', e: ents, o: orbs, k: kills, n: names, me, hc: this.clients.size });
    }
  }
}
function findRoom(wanted, fresh) {
  if (wanted && rooms.has(wanted) && rooms.get(wanted).clients.size < MAX_HUMANS) return rooms.get(wanted);
  if (fresh) { const r = new Room(newRoomId(), true); rooms.set(r.id, r); return r; } // Instant Multiplayer: new private room
  let best = null; for (const r of rooms.values()) if (!r.priv && r.clients.size < MAX_HUMANS && (!best || r.clients.size > best.clients.size)) best = r;
  if (best) return best;
  const r = new Room(newRoomId()); rooms.set(r.id, r); return r;
}

function onClient(conn) {
  const c = { conn, room: null, ent: null, known: new Set(), lastIn: 0 };
  conn.onMessage = m => {
    if (!m || typeof m !== 'object') return;
    if (m.t === 'join') {
      if (!c.room) { c.room = findRoom(typeof m.room === 'string' ? m.room.slice(0, 12) : '', !!m.fresh); c.room.clients.add(c);
        const w = c.room.world; conn.send({ t: 'welcome', room: c.room.id, orbs: w.orbs.map(o => [o.x, o.y, o.v, o.h, o.gold ? 1 : 0]) }); }
      const w = c.room.world; if (c.ent) w.remove(c.ent);
      const up = S.cleanUp(m.up);
      c.ent = w.addHuman(cleanName(m.name), up, 50 * up.start); c.ent.skin = cleanSkin(m.skin);
      conn.send({ t: 'you', id: c.ent.id, name: c.ent.name });
    } else if (!c.ent) return;
    else if (m.t === 'in') {
      let dx = +m.dx || 0, dy = +m.dy || 0; const L = Math.hypot(dx, dy);
      if (L > 0) { dx /= L; dy /= L; } c.ent.in = { dx, dy, m: L > 0 ? S.clamp(+m.m || 0, 0, 1) : 0 };
    } else if (m.t === 'dash') c.ent.wantDash = true;
    else if (m.t === 'revive') { if (!c.ent.alive && c.ent.revives < 1) { c.room.world.revive(c.ent); conn.send({ t: 'rev' }); } }
    else if (m.t === 'ping') conn.send({ t: 'pong', c: m.c });
    else if (m.t === 'debug' && process.env.MEVO_DEBUG === '1') { if (m.xp != null) { c.ent.xp = +m.xp; c.ent.r = S.radiusOf(c.ent.xp); c.ent.tier = S.tierOf(c.ent.xp); } if (m.x != null) { c.ent.x = +m.x; c.ent.y = +m.y; } c.ent.inv = 0; c.ent.age = 99; }
  };
  conn.onClose = () => { if (c.room) { if (c.ent) c.room.world.remove(c.ent); c.room.clients.delete(c); if (!c.room.clients.size) c.room.emptySince = Date.now(); } };
}

/* ---------- main loop ---------- */
let lastT = Date.now(), acc = 0;
setInterval(() => {
  const now = Date.now(); acc += Math.min(0.25, (now - lastT) / 1000); lastT = now;
  while (acc >= TICK) { acc -= TICK; for (const r of rooms.values()) r.step(TICK); }
  for (const [id, r] of rooms) {
    for (const c of r.clients) if (now - c.conn.last > 20000) c.conn.close();
    if (!r.clients.size && now - r.emptySince > 30000) rooms.delete(id);
  }
}, 1000 / 60);

/* ---------- HTTP + upgrade ---------- */
const FILES = { '/': ['index.html', 'text/html; charset=utf-8'], '/index.html': ['index.html', 'text/html; charset=utf-8'], '/shared.js': ['shared.js', 'application/javascript; charset=utf-8'] };
const server = http.createServer((req, res) => {
  const url = req.url.split('?')[0];
  if (url === '/health') { res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
    let players = 0; for (const r of rooms.values()) players += r.clients.size;
    return res.end(JSON.stringify({ ok: true, rooms: rooms.size, players })); }
  const f = FILES[url];
  if (!f) { res.writeHead(404); return res.end('Not found'); }
  fs.readFile(path.join(__dirname, f[0]), (err, data) => { if (err) { res.writeHead(500); return res.end(); } res.writeHead(200, { 'Content-Type': f[1] }); res.end(data); });
});
server.on('upgrade', (req, sock) => {
  const key = req.headers['sec-websocket-key'];
  if (!req.url.startsWith('/ws') || !key) return sock.destroy();
  const acc = crypto.createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  sock.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + acc + '\r\n\r\n');
  sock.setNoDelay(true);
  onClient(new Conn(sock));
});
server.listen(PORT, () => console.log('Monster Evolve.io server on port ' + PORT));
