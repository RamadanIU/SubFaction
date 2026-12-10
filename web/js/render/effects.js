// Визуальные эффекты и снаряды: пул частиц (взрывы, огонь, дым, искры, обломки, брызги),
// воронки, трассеры, ракеты с дымным следом, баллистика с тенью, торпеды, лазеры.
// Владелец: «Симуляция». Только рендер (DOM/canvas), на симуляцию не влияет.

const TAU = Math.PI * 2;
const MAX_P = 1400;
const MAX_CRATERS = 90;

// ---- пул частиц (структура массивов не нужна — объекты переиспользуются) ----
const pool = [];
const live = [];
let lastFxId = 0, lastGame = null, lastT = 0, frameDt = 1 / 60;
let craters = [];
let nukes = [];   // ядерные вспышки: {x, y, R, t0}
export let quality = 1; // 0.5 — экономный режим (меньше частиц)
export function setEffectsQuality(q) { quality = q; }

function P(kind, x, y, vx, vy, life, size, grow = 0, z = 0, vz = 0) {
  if (live.length >= MAX_P * quality) return null;
  if (quality < 1 && kind !== 'flash' && kind !== 'shock' && Math.random() > quality + 0.2) return null;
  const p = pool.pop() || {};
  p.kind = kind; p.x = x; p.y = y; p.vx = vx; p.vy = vy; p.life = life; p.max = life;
  p.size = size; p.grow = grow; p.z = z; p.vz = vz; p.rot = Math.random() * TAU; p.vr = (Math.random() - 0.5) * 6;
  p.c = 0;
  live.push(p);
  return p;
}
function setc(p, c) { if (p) p.c = c; }
const rnd = (a, b) => a + Math.random() * (b - a);

// ---- спавн по типам эффектов из симуляции ----
export function spawnExplosion(x, y, s = 1, opts = {}) {
  const water = opts.water;
  P('flash', x, y, 0, 0, 0.18 + 0.05 * s, 14 * s, 30 * s);
  P('shock', x, y, 0, 0, 0.35 + 0.1 * s, 4 * s, 110 * s);
  const nf = Math.min(18, 5 + s * 7) | 0;
  for (let i = 0; i < nf; i++) {
    const a = Math.random() * TAU, v = rnd(10, 55) * Math.sqrt(s);
    P('fire', x + Math.cos(a) * 3 * s, y + Math.sin(a) * 3 * s, Math.cos(a) * v, Math.sin(a) * v, rnd(0.3, 0.7) + 0.1 * s, rnd(4, 8) * Math.sqrt(s), 10 * s);
  }
  const ns = Math.min(14, 3 + s * 5) | 0;
  for (let i = 0; i < ns; i++) {
    const a = Math.random() * TAU, v = rnd(5, 25) * Math.sqrt(s);
    P(water ? 'spray' : 'smoke', x + rnd(-4, 4) * s, y + rnd(-4, 4) * s, Math.cos(a) * v + 4, Math.sin(a) * v - 3, rnd(1.2, 2.4) * (water ? 0.6 : 1) + 0.3 * s, rnd(3, 6) * Math.sqrt(s), 6 * Math.sqrt(s));
  }
  const nk = Math.min(16, 4 + s * 6) | 0;
  for (let i = 0; i < nk; i++) {
    const a = Math.random() * TAU, v = rnd(40, 130) * Math.sqrt(s);
    P('spark', x, y, Math.cos(a) * v, Math.sin(a) * v, rnd(0.2, 0.55), rnd(0.8, 1.6));
  }
  if (opts.big) {
    for (let i = 0; i < 6; i++) {
      const a = Math.random() * TAU, v = rnd(15, 45);
      P('fire', x + rnd(-10, 10) * s, y + rnd(-10, 10) * s, Math.cos(a) * v, Math.sin(a) * v, rnd(0.8, 1.4), rnd(8, 14) * s, 14);
    }
  }
}

function spawnDebris(x, y, s = 1) {
  const n = Math.min(14, 4 + s * 5) | 0;
  for (let i = 0; i < n; i++) {
    const a = Math.random() * TAU, v = rnd(30, 110) * Math.sqrt(s);
    const p = P('debris', x, y, Math.cos(a) * v, Math.sin(a) * v, rnd(0.6, 1.3), rnd(1.2, 2.8) * Math.sqrt(s), 0, 0, rnd(40, 120));
    if (p) p.c = Math.random() < 0.3 ? 1 : 0;
  }
}

function spawnSplash(x, y, s = 1) {
  setc(P('shock', x, y, 0, 0, 0.6, 3 * s, 50 * s), 1);
  for (let i = 0; i < 12 * s; i++) {
    const a = Math.random() * TAU, v = rnd(10, 60) * s;
    P('spray', x, y, Math.cos(a) * v, Math.sin(a) * v, rnd(0.4, 1.0), rnd(2, 4) * s, 6 * s);
  }
}

function spawnHit(x, y, s = 0.6, laser = false) {
  setc(P('flash', x, y, 0, 0, 0.09, 6 * s, 20 * s), laser ? 1 : 0);
  for (let i = 0; i < 5; i++) {
    const a = Math.random() * TAU, v = rnd(40, 110);
    setc(P('spark', x, y, Math.cos(a) * v, Math.sin(a) * v, rnd(0.1, 0.3), 1), laser ? 1 : 0);
  }
  if (!laser) P('smoke', x, y, rnd(-5, 5), rnd(-5, 5), 0.8, 3, 8);
}

function spawnFlak(x, y, s = 1) {
  P('flash', x, y, 0, 0, 0.1, 6 * s, 18);
  P('flak', x, y, rnd(-4, 4), rnd(-4, 4), rnd(0.7, 1.1), 4 * s, 9);
  for (let i = 0; i < 4; i++) { const a = Math.random() * TAU; P('spark', x, y, Math.cos(a) * 80, Math.sin(a) * 80, 0.15, 0.9); }
}

export function emitSmoke(x, y, s = 1, dark = true) {
  P(dark ? 'smoke' : 'steam', x + rnd(-3, 3) * s, y + rnd(-3, 3) * s, rnd(2, 8), rnd(-10, -4), rnd(1.4, 2.4), rnd(3, 5) * s, 7 * s);
}
export function emitFire(x, y, s = 1) {
  P('fire', x + rnd(-4, 4) * s, y + rnd(-4, 4) * s, rnd(-6, 6), rnd(-14, -4), rnd(0.3, 0.6), rnd(3, 6) * s, 4);
}
export function emitSpark(x, y, color = 0) {
  const a = Math.random() * TAU, v = rnd(20, 70);
  const p = P('spark', x, y, Math.cos(a) * v, Math.sin(a) * v, rnd(0.15, 0.35), 0.9);
  if (p) p.c = color;
}
export function emitTrail(x, y, s = 1) { P('trail', x, y, rnd(-2, 2), rnd(-2, 2), rnd(0.4, 0.8), 1.3 * s, 5 * s); }
export function emitWake(x, y, s = 1) { P('foam', x, y, rnd(-2, 2), rnd(-2, 2), rnd(0.7, 1.2), 1.1 * s, 2.5 * s); }
export function emitDust(x, y, s = 1) { P('dust', x, y, rnd(-6, 6), rnd(-6, 6), rnd(0.6, 1.0), 2.5 * s, 8 * s); }

function addCrater(x, y, s) {
  if (craters.length >= MAX_CRATERS) craters.shift();
  craters.push({ x, y, r: 7 * s + 3, rot: Math.random() * TAU, t: performance.now() / 1000 });
}

function consumeEffects(game) {
  if (game !== lastGame) { lastGame = game; lastFxId = 0; craters = []; nukes = []; live.length = 0; }
  let maxId = lastFxId;
  for (const f of game.effects) {
    if (f.id <= lastFxId) continue;
    if (f.id > maxId) maxId = f.id;
    switch (f.type) {
      case 'explosion': spawnExplosion(f.x, f.y, f.size, f); break;
      case 'debris': spawnDebris(f.x, f.y, f.size); break;
      case 'splash': spawnSplash(f.x, f.y, f.size); break;
      case 'hit': spawnHit(f.x, f.y, f.size, f.laser); break;
      case 'flak': spawnFlak(f.x, f.y, f.size); break;
      case 'spark': for (let i = 0; i < 3; i++) emitSpark(f.x + rnd(-4, 4), f.y + rnd(-4, 4), 0); break;
      case 'crater': if (!isWaterAt(game, f.x, f.y)) addCrater(f.x, f.y, f.size); break;
      case 'build': for (let i = 0; i < 10; i++) emitDust(f.x + rnd(-14, 14) * f.size, f.y + rnd(-14, 14) * f.size, f.size); break;
      case 'sell': for (let i = 0; i < 14; i++) emitDust(f.x + rnd(-16, 16) * f.size, f.y + rnd(-16, 16) * f.size, f.size * 1.4); break;
      case 'smoke': emitSmoke(f.x, f.y, f.size); break;
      case 'nuke': spawnNuke(f.x, f.y, f.radius || 340); break;
      default: break;
    }
  }
  lastFxId = maxId;
}

function spawnNuke(x, y, R) {
  nukes.push({ x, y, R, t0: performance.now() / 1000 });
  P('flash', x, y, 0, 0, 0.9, R * 0.6, R * 1.2);
  for (let k = 0; k < 3; k++) { const s = P('shock', x, y, 0, 0, 1.2 + k * 0.5, 10, R * (1.2 - k * 0.25)); setc(s, k === 1 ? 1 : 0); }
  for (let i = 0; i < 70; i++) {
    const a = Math.random() * TAU, v = rnd(30, 260);
    P('fire', x + Math.cos(a) * rnd(0, R * 0.25), y + Math.sin(a) * rnd(0, R * 0.25), Math.cos(a) * v, Math.sin(a) * v, rnd(1.2, 3.2), rnd(14, 34), 22);
  }
  for (let i = 0; i < 60; i++) {
    const a = Math.random() * TAU, v = rnd(20, 160);
    P('smoke', x + Math.cos(a) * rnd(0, R * 0.5), y + Math.sin(a) * rnd(0, R * 0.5), Math.cos(a) * v, Math.sin(a) * v, rnd(4, 8), rnd(16, 36), 16);
  }
  for (let i = 0; i < 60; i++) {
    const a = Math.random() * TAU, v = rnd(200, 520);
    P('spark', x, y, Math.cos(a) * v, Math.sin(a) * v, rnd(0.5, 1.4), rnd(1.5, 3));
  }
  for (let i = 0; i < 24; i++) spawnDebris(x + rnd(-R, R) * 0.6, y + rnd(-R, R) * 0.6, 1.6);
  for (let i = 0; i < 10; i++) addCrater(x + rnd(-R, R) * 0.55, y + rnd(-R, R) * 0.55, rnd(2, 4));
  addCrater(x, y, R / 10);
}

/** Огненный шар, ударная волна и «гриб» ядерного взрыва (поверх частиц). */
function drawNukes(ctx) {
  if (!nukes.length) return;
  const now = performance.now() / 1000;
  nukes = nukes.filter((n) => now - n.t0 < 10);
  for (const n of nukes) {
    const a = now - n.t0, R = n.R;
    if (a < 2.2) {
      const r = R * (0.2 + 1.5 * Math.min(1, a / 1.6));
      ctx.globalAlpha = 0.55 * (1 - a / 2.2);
      ctx.strokeStyle = '#fff3d6'; ctx.lineWidth = 6 + 10 * (1 - a / 2.2);
      ctx.beginPath(); ctx.arc(n.x, n.y, r, 0, TAU); ctx.stroke();
      ctx.globalAlpha = 0.18 * (1 - a / 2.2);
      ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(n.x, n.y, r, 0, TAU); ctx.fill();
    }
    if (a > 0.6) {
      const k = Math.min(1, (a - 0.6) / 3), fade = a > 6 ? Math.max(0, 1 - (a - 6) / 4) : 1;
      ctx.globalAlpha = 0.55 * k * fade;
      blob(ctx, soft('#3b3430'), n.x + a * 4, n.y - a * 6, R * (0.35 + 0.45 * k));
      ctx.globalAlpha = 0.35 * k * fade;
      blob(ctx, soft('#6b5b4f'), n.x + a * 6, n.y - a * 9, R * (0.25 + 0.3 * k));
    }
  }
  ctx.globalCompositeOperation = 'lighter';
  for (const n of nukes) {
    const a = now - n.t0, R = n.R;
    if (a < 0.35) { ctx.globalAlpha = 1 - a / 0.35; blob(ctx, soft('#ffffff', 0.2), n.x, n.y, R * 2.2); }
    if (a < 5) {
      const f = 1 - a / 5;
      ctx.globalAlpha = 0.9 * f;
      blob(ctx, soft(a < 1.2 ? '#fff1c4' : '#ffb347', 0.15), n.x, n.y, R * (0.35 + 0.35 * Math.min(1, a / 0.8)));
      ctx.globalAlpha = 0.6 * f;
      blob(ctx, soft('#ff5a1f'), n.x, n.y, R * (0.6 + 0.5 * Math.min(1, a / 1.2)));
    }
  }
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
}

function isWaterAt(game, x, y) { const t = game.map.terrainAt(x, y); return t === 0 || t === 1; }

// ---- кадр ----
export function frameTick() {
  const now = performance.now() / 1000;
  frameDt = lastT ? Math.min(0.1, Math.max(0, now - lastT)) : 1 / 60;
  lastT = now;
  return frameDt;
}
export function getFrameDt() { return frameDt; }

function updateParticles(dt) {
  for (let i = 0; i < live.length;) {
    const p = live[i];
    p.life -= dt;
    if (p.life <= 0) { live[i] = live[live.length - 1]; live.pop(); pool.push(p); continue; }
    p.x += p.vx * dt; p.y += p.vy * dt;
    const drag = p.kind === 'spark' ? 2.5 : p.kind === 'debris' ? 1.2 : 2.2;
    p.vx -= p.vx * drag * dt; p.vy -= p.vy * drag * dt;
    if (p.kind === 'smoke' || p.kind === 'steam' || p.kind === 'trail') { p.vx += 5 * dt; p.vy -= 3 * dt; } // ветер
    if (p.kind === 'debris') { p.z += p.vz * dt; p.vz -= 260 * dt; if (p.z < 0) { p.z = 0; p.vz *= -0.3; p.vx *= 0.5; p.vy *= 0.5; } p.rot += p.vr * dt; }
    p.size += p.grow * dt;
    i++;
  }
}

/** Воронки — рисуются под сущностями (вызывается из drawEntity в начале кадра). */
export function drawCraters(ctx) {
  if (!craters.length) return;
  const now = performance.now() / 1000;
  for (const c of craters) {
    const age = now - c.t;
    const a = Math.max(0, 1 - age / 90);
    if (a <= 0) continue;
    const g = ctx.createRadialGradient(c.x, c.y, 0, c.x, c.y, c.r);
    g.addColorStop(0, `rgba(18,14,10,${0.55 * a})`);
    g.addColorStop(0.55, `rgba(35,28,20,${0.4 * a})`);
    g.addColorStop(1, 'rgba(40,32,24,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.ellipse(c.x, c.y, c.r, c.r * 0.85, c.rot, 0, TAU); ctx.fill();
  }
  if (craters.length && now - craters[0].t > 90) craters = craters.filter((c) => now - c.t < 90);
}

// ---- мягкие спрайты частиц (радиальный градиент, тонированные заранее) ----
const SOFT = {};
function soft(col, hard = 0.0) {
  let c = SOFT[col + hard];
  if (c) return c;
  c = typeof document !== 'undefined' ? document.createElement('canvas') : new OffscreenCanvas(64, 64);
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  const [r, gg, b] = [parseInt(col.slice(1, 3), 16), parseInt(col.slice(3, 5), 16), parseInt(col.slice(5, 7), 16)];
  gr.addColorStop(0, `rgba(${r},${gg},${b},1)`);
  gr.addColorStop(0.35 + hard, `rgba(${r},${gg},${b},0.75)`);
  gr.addColorStop(1, `rgba(${r},${gg},${b},0)`);
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  SOFT[col + hard] = c;
  return c;
}
function blob(ctx, img, x, y, r) { ctx.drawImage(img, x - r, y - r, r * 2, r * 2); }

export function drawEffectsImpl(ctx, game) {
  const q = game.quality;
  quality = q === 'low' ? 0.3 : q === 'medium' ? 0.65 : 1;
  consumeEffects(game);
  updateParticles(frameDt);
  // обычные (дым, обломки, брызги)
  for (let i = 0; i < live.length; i++) {
    const p = live[i];
    const k = p.kind;
    const f = p.life / p.max;
    if (k === 'smoke') {
      ctx.globalAlpha = 0.42 * Math.min(1, f * 1.6);
      blob(ctx, soft(f > 0.7 ? '#2e2a26' : '#4d4a46'), p.x, p.y, p.size * 1.5);
    } else if (k === 'steam' || k === 'trail' || k === 'dust' || k === 'flak') {
      ctx.globalAlpha = k === 'trail' ? 0.45 * f : k === 'steam' ? 0.3 * f : k === 'dust' ? 0.4 * f : 0.6 * f;
      blob(ctx, soft(k === 'trail' ? '#d8d5d0' : k === 'steam' ? '#e8eaee' : k === 'flak' ? '#2c2a27' : '#a89a80'), p.x, p.y, p.size * 1.5);
    } else if (k === 'spray' || k === 'foam') {
      ctx.globalAlpha = (k === 'foam' ? 0.3 : 0.65) * f;
      blob(ctx, soft('#f2f8ff', 0.2), p.x, p.y, p.size * 1.4);
    } else if (k === 'debris') {
      ctx.globalAlpha = Math.min(1, f * 2);
      ctx.fillStyle = p.c ? '#7c6f5a' : '#2a2724';
      ctx.save(); ctx.translate(p.x, p.y - p.z * 0.3); ctx.rotate(p.rot);
      ctx.fillRect(-p.size, -p.size * 0.6, p.size * 2, p.size * 1.2); ctx.restore();
    } else if (k === 'shock') {
      ctx.globalAlpha = 0.3 * f;
      ctx.strokeStyle = p.c ? '#e0f2fe' : '#fde68a';
      ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, TAU); ctx.stroke();
    }
  }
  // светящиеся (аддитивно)
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < live.length; i++) {
    const p = live[i];
    const k = p.kind;
    const f = p.life / p.max;
    if (k === 'fire') {
      ctx.globalAlpha = 0.75 * f;
      blob(ctx, soft(f > 0.6 ? '#ffd27a' : f > 0.3 ? '#ff8a2a' : '#b8321a', 0.15), p.x, p.y, p.size * (0.8 + 0.5 * f));
    } else if (k === 'flash') {
      ctx.globalAlpha = Math.min(1, f * 1.4);
      blob(ctx, soft(p.c ? '#bfefff' : '#fff1c4', 0.1), p.x, p.y, p.size);
      blob(ctx, soft(p.c ? '#58c8ff' : '#ff9a3a'), p.x, p.y, p.size * 1.6);
    } else if (k === 'spark') {
      ctx.globalAlpha = f;
      ctx.strokeStyle = p.c ? '#a5f3fc' : '#ffe08a';
      ctx.lineWidth = p.size;
      ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x - p.vx * 0.03, p.y - p.vy * 0.03); ctx.stroke();
    }
  }
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
  drawNukes(ctx);
}

// ---- снаряды ----
export function drawProjectilesImpl(ctx, game) {
  const arr = game.projectiles;
  const team = game.players[game.localPlayer]?.team;
  const dt = frameDt;
  // тени баллистики
  ctx.fillStyle = 'rgba(0,0,0,0.3)';
  for (let i = 0; i < arr.length; i++) {
    const p = arr[i];
    if (p.dead || p.hidden || !p.ballistic) continue;
    const s = p.kind === 'bomb' ? 2.2 : 1.6;
    ctx.beginPath(); ctx.ellipse(p.x + p.z * 0.25 + 1, p.y + p.z * 0.35 + 1, s, s * 0.7, 0, 0, TAU); ctx.fill();
  }
  for (let i = 0; i < arr.length; i++) {
    const p = arr[i];
    if (p.dead || p.hidden) continue;
    if (p.kind === 'nuke') { drawNukeMissile(ctx, p, team, dt); continue; }      // стратегические ракеты видны всем
    if (p.kind === 'interceptor') { drawInterceptor(ctx, p, dt); continue; }
    if (team != null && p.team !== team && !game.isVisible(team, p.x, p.y)) continue;
    const ca = Math.cos(p.ang), sa = Math.sin(p.ang);
    switch (p.kind) {
      case 'bullet': {
        ctx.globalCompositeOperation = 'lighter';
        ctx.strokeStyle = 'rgba(255,225,140,0.9)'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(p.x - ca * 7, p.y - sa * 7); ctx.lineTo(p.x, p.y); ctx.stroke();
        ctx.globalCompositeOperation = 'source-over';
        break;
      }
      case 'shell': {
        ctx.globalCompositeOperation = 'lighter';
        ctx.strokeStyle = 'rgba(255,170,60,0.55)'; ctx.lineWidth = 2.4;
        ctx.beginPath(); ctx.moveTo(p.x - ca * 12, p.y - sa * 12); ctx.lineTo(p.x, p.y); ctx.stroke();
        ctx.strokeStyle = 'rgba(255,245,200,1)'; ctx.lineWidth = 1.1;
        ctx.beginPath(); ctx.moveTo(p.x - ca * 5, p.y - sa * 5); ctx.lineTo(p.x, p.y); ctx.stroke();
        ctx.globalCompositeOperation = 'source-over';
        break;
      }
      case 'flak': {
        ctx.globalCompositeOperation = 'lighter';
        ctx.fillStyle = 'rgba(255,230,150,0.95)';
        ctx.beginPath(); ctx.arc(p.x, p.y, 1.2, 0, TAU); ctx.fill();
        ctx.strokeStyle = 'rgba(255,200,90,0.5)'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(p.x - ca * 6, p.y - sa * 6); ctx.lineTo(p.x, p.y); ctx.stroke();
        ctx.globalCompositeOperation = 'source-over';
        break;
      }
      case 'missile': {
        const sc = p.ballistic ? 1 + p.z / 200 : 1;
        { const n = Math.min(3, Math.round(dt * 70)); for (let q = 0; q < n; q++) emitTrail(p.x - ca * (4 + q * 3) * sc, p.y - sa * (4 + q * 3) * sc, sc); }
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.ang); ctx.scale(sc, sc);
        ctx.fillStyle = '#e5e7eb'; ctx.fillRect(-4, -0.9, 6, 1.8);
        ctx.fillStyle = '#6b7280'; ctx.fillRect(1.5, -0.9, 1, 1.8);
        ctx.fillStyle = '#9ca3af'; ctx.fillRect(-4, -1.8, 1.4, 3.6);
        ctx.globalCompositeOperation = 'lighter';
        const fl = 3 + Math.random() * 3;
        const g = ctx.createLinearGradient(-4 - fl, 0, -4, 0);
        g.addColorStop(0, 'rgba(255,90,20,0)'); g.addColorStop(1, 'rgba(255,220,120,1)');
        ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(-4, -1); ctx.lineTo(-4 - fl, 0); ctx.lineTo(-4, 1); ctx.fill();
        ctx.globalCompositeOperation = 'source-over';
        ctx.restore();
        break;
      }
      case 'artillery': {
        const sc = 1 + p.z / 140;
        ctx.globalCompositeOperation = 'lighter';
        ctx.strokeStyle = 'rgba(255,190,90,0.35)'; ctx.lineWidth = 2 * sc;
        ctx.beginPath(); ctx.moveTo(p.x - ca * 8, p.y - sa * 8); ctx.lineTo(p.x, p.y); ctx.stroke();
        ctx.globalCompositeOperation = 'source-over';
        ctx.fillStyle = '#2b2a28';
        ctx.beginPath(); ctx.ellipse(p.x, p.y, 2.2 * sc, 1.3 * sc, p.ang, 0, TAU); ctx.fill();
        ctx.fillStyle = 'rgba(255,220,160,0.8)';
        ctx.beginPath(); ctx.arc(p.x - ca * 1.5 * sc, p.y - sa * 1.5 * sc, 0.8 * sc, 0, TAU); ctx.fill();
        break;
      }
      case 'bomb': {
        const sc = 0.8 + p.z / 40;
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.ang); ctx.scale(sc, sc);
        ctx.fillStyle = '#3f3f3a'; ctx.beginPath(); ctx.ellipse(0, 0, 3.2, 1.3, 0, 0, TAU); ctx.fill();
        ctx.fillStyle = '#5f5f57'; ctx.fillRect(-4, -1.8, 1.2, 3.6);
        ctx.restore();
        break;
      }
      case 'torpedo': {
        if (Math.random() < dt * 30) emitWake(p.x - ca * 5, p.y - sa * 5, 0.8);
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.ang);
        ctx.fillStyle = 'rgba(15,25,35,0.75)'; ctx.beginPath(); ctx.ellipse(0, 0, 4.5, 1.1, 0, 0, TAU); ctx.fill();
        ctx.strokeStyle = 'rgba(230,245,255,0.45)'; ctx.lineWidth = 0.8;
        ctx.beginPath(); ctx.moveTo(-5, 0); ctx.lineTo(-14, 0); ctx.stroke();
        ctx.restore();
        break;
      }
      case 'laser': {
        const f = Math.max(0, p.life / 0.16);
        let sx = p.sx, sy = p.sy;
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = f;
        ctx.strokeStyle = 'rgba(255,60,60,0.35)'; ctx.lineWidth = 4;
        ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(p.tx, p.ty); ctx.stroke();
        ctx.strokeStyle = 'rgba(255,140,120,0.9)'; ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(p.tx, p.ty); ctx.stroke();
        ctx.strokeStyle = 'rgba(255,255,255,1)'; ctx.lineWidth = 0.6;
        ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(p.tx, p.ty); ctx.stroke();
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = 'source-over';
        break;
      }
      default: {
        ctx.fillStyle = '#fff'; ctx.fillRect(p.x - 1, p.y - 1, 2, 2);
      }
    }
  }
}

// ---- стратегические ракеты ----
function drawNukeMissile(ctx, p, team, dt) {
  const now = performance.now() / 1000;
  // метка цели: пульсирующий круг поражения и обратный отсчёт
  const left = Math.max(0, p.dur - p.t);
  const R = 340;
  const enemy = team != null && p.team !== team;
  const col = enemy ? '255,70,50' : '255,170,60';
  const pulse = 0.5 + 0.5 * Math.sin(now * 9);
  ctx.save();
  ctx.globalAlpha = 0.10 + 0.06 * pulse;
  ctx.fillStyle = `rgb(${col})`; ctx.beginPath(); ctx.arc(p.tx, p.ty, R, 0, TAU); ctx.fill();
  ctx.globalAlpha = 0.55 + 0.35 * pulse;
  ctx.strokeStyle = `rgb(${col})`; ctx.lineWidth = 4; ctx.setLineDash([22, 14]); ctx.lineDashOffset = now * 60;
  ctx.beginPath(); ctx.arc(p.tx, p.ty, R, 0, TAU); ctx.stroke();
  ctx.setLineDash([]);
  ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(p.tx, p.ty, R * 0.56, 0, TAU); ctx.stroke();
  ctx.globalAlpha = 1;
  ctx.font = '800 34px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.lineWidth = 6; ctx.strokeStyle = 'rgba(0,0,0,0.75)';
  const txt = '☢ ' + left.toFixed(1);
  ctx.strokeText(txt, p.tx, p.ty); ctx.fillStyle = `rgb(${col})`; ctx.fillText(txt, p.tx, p.ty);
  ctx.restore();
  // тень на земле
  const sc = 1 + p.z / 260;
  ctx.fillStyle = 'rgba(0,0,0,0.3)';
  ctx.beginPath(); ctx.ellipse(p.x + p.z * 0.3, p.y + p.z * 0.45, 9 * sc, 3.5 * sc, p.ang, 0, TAU); ctx.fill();
  // след
  const launch = p.t < 2.4;
  const ang = launch ? -Math.PI / 2 : p.ang;
  const ca = Math.cos(ang), sa = Math.sin(ang);
  const n = Math.min(4, Math.round(dt * 90) + 1);
  for (let q = 0; q < n; q++) emitTrail(p.x - ca * (12 + q * 5) * sc + rnd(-2, 2), p.y - sa * (12 + q * 5) * sc + rnd(-2, 2), 2.2 * sc);
  ctx.save(); ctx.translate(p.x, p.y - (launch ? p.z * 0.4 : 0)); ctx.rotate(ang);
  ctx.scale(sc, sc);
  ctx.fillStyle = '#ecebe5'; ctx.beginPath(); ctx.ellipse(0, 0, 13, 3.4, 0, 0, TAU); ctx.fill();
  ctx.fillStyle = '#3c3f3a'; ctx.beginPath(); ctx.ellipse(9, 0, 5, 3.1, 0, 0, TAU); ctx.fill();
  ctx.fillStyle = '#8b8f86'; ctx.fillRect(-13, -5.5, 4, 11);
  ctx.fillStyle = '#f2c21b'; ctx.beginPath(); ctx.arc(-1, 0, 2.1, 0, TAU); ctx.fill();
  ctx.globalCompositeOperation = 'lighter';
  const fl = 10 + Math.random() * 10;
  const g = ctx.createLinearGradient(-13 - fl, 0, -13, 0);
  g.addColorStop(0, 'rgba(255,90,20,0)'); g.addColorStop(1, 'rgba(255,230,150,1)');
  ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(-13, -3); ctx.lineTo(-13 - fl, 0); ctx.lineTo(-13, 3); ctx.fill();
  ctx.globalCompositeOperation = 'source-over';
  ctx.restore();
}

function drawInterceptor(ctx, p, dt) {
  const ca = Math.cos(p.ang), sa = Math.sin(p.ang);
  const sc = 1 + p.z / 300;
  const n = Math.min(3, Math.round(dt * 80) + 1);
  for (let q = 0; q < n; q++) emitTrail(p.x - ca * (6 + q * 4), p.y - sa * (6 + q * 4), 1.4 * sc);
  ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.ang); ctx.scale(sc, sc);
  ctx.fillStyle = '#d6dbe0'; ctx.fillRect(-7, -1.5, 11, 3);
  ctx.fillStyle = '#2f6fd6'; ctx.fillRect(2, -1.5, 3, 3);
  ctx.globalCompositeOperation = 'lighter';
  ctx.fillStyle = 'rgba(150,210,255,0.95)'; ctx.beginPath(); ctx.moveTo(-7, -1.2); ctx.lineTo(-15 - Math.random() * 6, 0); ctx.lineTo(-7, 1.2); ctx.fill();
  ctx.globalCompositeOperation = 'source-over';
  ctx.restore();
}
