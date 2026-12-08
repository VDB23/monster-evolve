/* Monster Evolve.io — shared game rules. Runs in the browser (offline mode) and on the Node server (online mode). */
(function (root) {
'use strict';
const WORLD = 4200;
const TIERS = [
  {n:'Slime',r:18,xp:0,h:110,s:80,l:58},
  {n:'Beetle',r:24,xp:50,h:48,s:95,l:55},
  {n:'Frog',r:31,xp:140,h:165,s:70,l:46},
  {n:'Wolf',r:39,xp:300,h:265,s:50,l:62},
  {n:'Shark',r:48,xp:560,h:208,s:80,l:58},
  {n:'Dragon',r:58,xp:950,h:2,s:80,l:58},
  {n:'Kraken',r:70,xp:1550,h:318,s:70,l:64},
  {n:'Titan',r:84,xp:2450,h:36,s:100,l:54},
  {n:'Cosmic God',r:100,xp:3800,h:0,s:90,l:66,rainbow:1}
];
const BOT_NAMES = ['Chompy','Blobert','Snacc','Gobbler','Tralalero','Bombardiro','Skibidi','Munchkin','Nom Nom','Grubby','Zorp','Fang','Slurp','Big Mac','Noodle','Mr. Teeth','Crunchy','Yeti','Gloop','Dino','Bitey','Turbo','Pickle','Sushi','Biscuit','Gremlin','Wobble','Spike','Lil Kraken','Mega Bug','Toothless','Jelly','Pudding','Rex','Squid Kid','Gnasher','Hungry','Rocco','Bubbles','Kaiju'];
const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
function tierOf(xp) { let t = 0; for (let i = 0; i < TIERS.length; i++) if (xp >= TIERS[i].xp) t = i; return t; }
function radiusOf(xp) { const t = tierOf(xp), a = TIERS[t], b = TIERS[t + 1]; if (!b) return a.r + Math.min(50, (xp - a.xp) / 120); const p = (xp - a.xp) / (b.xp - a.xp); return a.r + (b.r - a.r) * p * 0.6; }
function canEat(a, b) { return a.alive && b.alive && b.inv <= 0 && a.r > b.r * 1.12; }
function dashBase(e) { return e.human ? 2.6 - 0.3 * ((e.up && e.up.dash) || 0) : 2.8; }
function speedOf(e) { let s = 235 * (1 - 0.05 * e.tier); if (e.human) s *= 1 + 0.05 * ((e.up && e.up.spd) || 0); else s *= 0.9 + 0.08 * e.skill; if (e.dash > 0) s *= 2.3; return s; }
function magnetOf(e) { return e.human ? 12 + 15 * ((e.up && e.up.mag) || 0) : 0; }
function cleanUp(u) { u = u || {}; const f = k => clamp(Math.floor(+u[k] || 0), 0, 5); return { spd: f('spd'), mag: f('mag'), dash: f('dash'), start: f('start') }; }

class World {
  constructor(o) {
    o = o || {};
    this.ents = []; this.orbs = []; this.nid = 1; this.events = []; this.orbChanged = new Set();
    this.respawns = []; this.botTarget = o.bots || 30;
    for (let i = 0; i < (o.orbs || 1250); i++) this.orbs.push(this.makeOrb());
    for (let i = 0; i < this.botTarget; i++) this.spawnBot();
  }
  makeOrb() { const g = Math.random() < 0.025; return { x: rand(30, WORLD - 30) | 0, y: rand(30, WORLD - 30) | 0, v: g ? 12 : (Math.random() < 0.2 ? 3 : 1), gold: g, h: Math.floor(rand(0, 360)), r: g ? 9 : rand(4, 6.5) }; }
  topHumanXp() { let m = 0; for (const e of this.ents) if (e.human && e.alive && e.xp > m) m = e.xp; return m; }
  botCount() { let n = 0; for (const e of this.ents) if (!e.human && e.alive) n++; return n; }
  botXp() { const px = this.topHumanXp(), r = Math.random(); if (r < 0.5) return rand(0, 45); if (r < 0.82) return rand(40, Math.max(260, px * 0.9)); return Math.min(4200, rand(Math.max(60, px * 0.9), px * 1.6 + 220)); }
  newEnt(name, xp, human, up) {
    const e = { id: this.nid++, name, xp, human: !!human, up: up || {}, x: WORLD / 2, y: WORLD / 2, vx: 0, vy: 0, ang: rand(0, 6.28),
      tier: tierOf(xp), r: radiusOf(xp), dash: 0, dashCd: human ? 0 : rand(0, 2), alive: true, kills: 0, inv: human ? 2.5 : 0, chomp: 0, age: 0,
      skill: rand(0.55, 1), in: { dx: 0, dy: 0, m: 0 }, wantDash: false, revives: 0, killer: '', ai: { t: 0, mode: 'orb', tgt: null, tx: WORLD / 2, ty: WORLD / 2 } };
    this.place(e, human ? 900 : 700); this.ents.push(e); return e;
  }
  place(e, minD) {
    for (let k = 0; k < 50; k++) {
      const x = rand(150, WORLD - 150), y = rand(150, WORLD - 150); let ok = true;
      for (const o of this.ents) { if (o === e || !o.alive) continue; const d = Math.hypot(o.x - x, o.y - y);
        if ((o.human && d < minD) || (e.human && o.r >= e.r && d < minD)) { ok = false; break; } }
      if (ok || k === 49) { e.x = x; e.y = y; return; }
    }
  }
  spawnBot() { return this.newEnt(BOT_NAMES[Math.floor(Math.random() * BOT_NAMES.length)], this.botXp(), false); }
  addHuman(name, up, startXp) { return this.newEnt(name, startXp || 0, true, up); }
  remove(e) { e.alive = false; this.ents = this.ents.filter(x => x !== e); }
  revive(e) { e.alive = true; e.inv = 3; e.vx = e.vy = 0; e.dashCd = 0; e.age = 0; e.revives++; if (!this.ents.includes(e)) this.ents.push(e); this.place(e, 700); }
  doDash(e) { if (e.dashCd > 0 || !e.alive) return false; e.dash = 0.32; e.dashCd = dashBase(e); return true; }
  addXp(e, v) { const old = e.tier; e.xp += v; e.r = radiusOf(e.xp); const nt = tierOf(e.xp); if (nt > old) { e.tier = nt; this.events.push({ k: 'evo', e }); } }
  kill(a, b) {
    b.alive = false; b.killer = a.name; a.kills++; a.chomp = 1;
    const gain = Math.round(b.xp * 0.6 + 15);
    this.events.push({ k: 'kill', a, b, gain });
    this.addXp(a, gain);
    if (!b.human) this.respawns.push(rand(1.5, 3.5));
  }
  botThink(b) {
    let threat = null, td = 1e9, prey = null, pd = 1e9;
    for (const o of this.ents) { if (o === b || !o.alive) continue; const d = Math.hypot(o.x - b.x, o.y - b.y);
      if (canEat(o, b) && d < 330 + o.r * 1.5 && d < td) { td = d; threat = o; }
      else if (canEat(b, o) && d < 380 + b.r && d < pd) { pd = d; prey = o; } }
    if (prey && prey.human && (prey.age < 8 || (prey.tier <= 1 && Math.random() < 0.5))) prey = null;
    if (threat && (!prey || td < pd * 1.3)) { b.ai.mode = 'flee'; b.ai.tgt = threat; }
    else if (prey) { b.ai.mode = 'chase'; b.ai.tgt = prey; }
    else { let best = null, bs = -1; for (let i = 0; i < this.orbs.length; i += 2) { const o = this.orbs[i]; const d = Math.abs(o.x - b.x) + Math.abs(o.y - b.y); if (d > 600) continue; const sc = o.v / (d + 40); if (sc > bs) { bs = sc; best = o; } }
      b.ai.mode = 'orb'; if (best) { b.ai.tx = best.x; b.ai.ty = best.y; } else { b.ai.tx = rand(200, WORLD - 200); b.ai.ty = rand(200, WORLD - 200); } }
  }
  botDir(b) {
    let dx = 0, dy = 0; const m = b.ai.mode, t = b.ai.tgt;
    if (m === 'flee' && t && t.alive) { dx = b.x - t.x; dy = b.y - t.y; if (Math.hypot(dx, dy) < t.r + b.r + 70 && Math.random() < b.skill * 0.06) this.doDash(b); }
    else if (m === 'chase' && t && t.alive) { dx = t.x + t.vx * 0.25 - b.x; dy = t.y + t.vy * 0.25 - b.y; if (Math.hypot(dx, dy) < b.r + t.r + 90 && Math.random() < b.skill * 0.05) this.doDash(b); }
    else { dx = b.ai.tx - b.x; dy = b.ai.ty - b.y; if (Math.hypot(dx, dy) < 10) b.ai.t = 0; }
    const m2 = 180; if (b.x < m2) dx += (m2 - b.x) * 3; if (b.x > WORLD - m2) dx -= (b.x - WORLD + m2) * 3; if (b.y < m2) dy += (m2 - b.y) * 3; if (b.y > WORLD - m2) dy -= (b.y - WORLD + m2) * 3;
    const L = Math.hypot(dx, dy) || 1; return [dx / L, dy / L, 1];
  }
  step(dt) {
    for (let i = this.respawns.length - 1; i >= 0; i--) { this.respawns[i] -= dt; if (this.respawns[i] <= 0) { this.respawns.splice(i, 1); this.ents = this.ents.filter(e => e.alive || e.human); if (this.botCount() < this.botTarget) this.spawnBot(); } }
    if (this.botCount() + this.respawns.length < this.botTarget) this.respawns.push(rand(0.5, 2));
    for (const e of this.ents) {
      if (!e.alive) continue;
      e.age += dt; let d;
      if (e.human) { if (e.wantDash) { this.doDash(e); e.wantDash = false; } d = [e.in.dx, e.in.dy, e.in.m]; }
      else { e.ai.t -= dt; if (e.ai.t <= 0) { this.botThink(e); e.ai.t = rand(0.25, 0.55) / e.skill; } d = this.botDir(e); }
      const sp = speedOf(e) * d[2], k = Math.min(1, dt * (e.dash > 0 ? 14 : 7));
      e.vx += (d[0] * sp - e.vx) * k; e.vy += (d[1] * sp - e.vy) * k;
      e.x = clamp(e.x + e.vx * dt, e.r * 0.5, WORLD - e.r * 0.5); e.y = clamp(e.y + e.vy * dt, e.r * 0.5, WORLD - e.r * 0.5);
      if (Math.hypot(e.vx, e.vy) > 20) { const ta = Math.atan2(e.vy, e.vx); let da = ta - e.ang; while (da > Math.PI) da -= 6.283; while (da < -Math.PI) da += 6.283; e.ang += da * Math.min(1, dt * 10); }
      if (e.dash > 0) e.dash -= dt; if (e.dashCd > 0) e.dashCd -= dt; if (e.inv > 0) e.inv -= dt; if (e.chomp > 0) e.chomp = Math.max(0, e.chomp - dt * 4);
      const reach = e.r + magnetOf(e);
      for (let i = 0; i < this.orbs.length; i++) { const o = this.orbs[i]; const ox = o.x - e.x, oy = o.y - e.y; if (ox > reach || ox < -reach || oy > reach || oy < -reach) continue;
        if (ox * ox + oy * oy < reach * reach) { this.orbs[i] = this.makeOrb(); this.orbChanged.add(i); this.addXp(e, o.v); e.chomp = Math.max(e.chomp, 0.5); this.events.push({ k: 'orb', i, o, e }); } }
    }
    const E = this.ents;
    for (let i = 0; i < E.length; i++) { const a = E[i]; if (!a.alive) continue; for (let j = i + 1; j < E.length; j++) { const b = E[j]; if (!b.alive || !a.alive) continue;
      const d = Math.hypot(a.x - b.x, a.y - b.y); if (d > a.r + b.r) continue;
      if (canEat(a, b) && d < a.r - b.r * 0.35) this.kill(a, b); else if (canEat(b, a) && d < b.r - a.r * 0.35) this.kill(b, a); } }
  }
}
const api = { WORLD, TIERS, BOT_NAMES, rand, clamp, tierOf, radiusOf, canEat, dashBase, speedOf, magnetOf, cleanUp, World };
if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Shared = api;
})(typeof window !== 'undefined' ? window : globalThis);
