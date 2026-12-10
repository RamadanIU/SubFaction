// Снаряды: самонаводящиеся (пули, снаряды, ракеты, торпеды, зенитные), баллистические
// (артиллерия, бомбы, ракеты РСЗО) и мгновенные лучи (лазер).
//
// Формат снаряда в game.projectiles (читает render/sprites.js):
// { kind, x, y, z (высота 0..), sx, sy (старт), tx, ty (точка цели), ang, speed, t, dur,
//   ballistic, h (макс. высота дуги), owner, team, life (лазер), dead }
import { dealDamage, isWater } from './damage.js';
import { addEffect } from './common.js';

const _hits = [];

export function spawnProjectile(game, src, w, target, mx, my, ang, k = 0) {
  const kind = w.projectile || 'bullet';
  const rng = game.rng;
  const p = {
    kind, x: mx, y: my, z: 0, sx: mx, sy: my, tx: target.x, ty: target.y, ang,
    speed: w.projSpeed || 500, t: 0, dur: 0, ballistic: false, h: 0,
    owner: src.owner, team: src.team, src, tid: target.id, w,
    dmg: w.damage, splash: w.splash || 0, mask: w._mask, dead: false, life: 0,
    air: !!src.def._air,
  };
  if (kind === 'laser') {
    p.life = 0.16;
    p.tx = target.x; p.ty = target.y;
    dealDamage(game, target, w.damage, src, w);
    addEffect(game, 'hit', target.x, target.y, 0.6, { laser: true });
    game.projectiles.push(p);
    return p;
  }
  const isBallistic = kind === 'artillery' || kind === 'bomb' || (kind === 'missile' && w.ballistic);
  if (isBallistic) {
    let ax = target.x, ay = target.y;
    if (kind === 'bomb') {
      // бомба падает вперёд по ходу самолёта
      ax = mx + src.vx * 0.35; ay = my + src.vy * 0.35;
      p.dur = 0.55;
    }
    const spread = (w.spread || 0) + (kind === 'bomb' ? 6 : 0);
    if (spread > 0) {
      const a = rng.next() * Math.PI * 2, r = spread * Math.sqrt(rng.next());
      ax += Math.cos(a) * r; ay += Math.sin(a) * r;
    }
    p.tx = ax; p.ty = ay;
    const dist = Math.hypot(ax - mx, ay - my);
    if (kind !== 'bomb') p.dur = Math.max(0.35, dist / p.speed) + k * 0.12;
    p.h = kind === 'bomb' ? 0 : dist * (kind === 'artillery' ? 0.32 : 0.22);
    p.ballistic = true;
    if (kind === 'bomb') p.z = 30;
    p.delay = kind === 'missile' ? k * 0.12 : 0; // залп РСЗО — с интервалом
  } else {
    p.homing = true;
    if (kind === 'missile') { p.speed *= 0.55; p.maxSpeed = w.projSpeed; p.ang = ang + (k - (w.count - 1) / 2) * 0.25; }
    p.life = (w.range * 1.8) / (w.projSpeed || 500) + 1.2;
  }
  game.projectiles.push(p);
  return p;
}

export function updateProjectiles(game, dt) {
  const arr = game.projectiles;
  for (let i = 0; i < arr.length; i++) {
    const p = arr[i];
    if (p.dead || p.strategic) continue;   // ядерные ракеты и перехватчики — sim/strategic.js
    if (p.kind === 'laser') { p.life -= dt; if (p.life <= 0) p.dead = true; continue; }
    if (p.ballistic) updateBallistic(game, p, dt);
    else updateHoming(game, p, dt);
  }
  // удаление мёртвых (swap-remove)
  let n = arr.length;
  for (let i = 0; i < n;) {
    if (arr[i].dead) { arr[i] = arr[n - 1]; n--; } else i++;
  }
  arr.length = n;
}

function updateBallistic(game, p, dt) {
  if (p.delay > 0) { p.delay -= dt; p.hidden = true; return; }
  p.hidden = false;
  p.t += dt;
  const u = Math.min(1, p.t / p.dur);
  const px = p.x, py = p.y;
  p.x = p.sx + (p.tx - p.sx) * u;
  p.y = p.sy + (p.ty - p.sy) * u;
  if (p.kind === 'bomb') p.z = 30 * (1 - u * u);
  else p.z = 4 * p.h * u * (1 - u);
  p.ang = Math.atan2(p.y - py, p.x - px) || p.ang;
  if (u >= 1) impact(game, p, null);
}

function updateHoming(game, p, dt) {
  p.t += dt;
  const tg = game.get(p.tid);
  if (tg && tg.carriedBy == null) { p.tx = tg.x; p.ty = tg.y; }
  else p.tid = null;
  const dx = p.tx - p.x, dy = p.ty - p.y;
  const d = Math.hypot(dx, dy);
  if (p.kind === 'missile') {
    p.speed = Math.min(p.maxSpeed, p.speed + p.maxSpeed * 1.8 * dt);
    const want = Math.atan2(dy, dx);
    let da = want - p.ang;
    while (da > Math.PI) da -= Math.PI * 2;
    while (da < -Math.PI) da += Math.PI * 2;
    const turn = 7 * dt;
    p.ang += Math.max(-turn, Math.min(turn, da));
    const step = p.speed * dt;
    if (d <= step + 4) { p.x = p.tx; p.y = p.ty; impact(game, p, tg); return; }
    p.x += Math.cos(p.ang) * step; p.y += Math.sin(p.ang) * step;
  } else {
    const step = p.speed * dt;
    p.ang = Math.atan2(dy, dx);
    if (d <= step + 2) { p.x = p.tx; p.y = p.ty; impact(game, p, tg); return; }
    p.x += (dx / d) * step; p.y += (dy / d) * step;
  }
  if (p.t > p.life) { impact(game, p, null); }
}

function impact(game, p, target) {
  p.dead = true;
  const kind = p.kind;
  if (p.splash > 0) {
    splashDamage(game, p);
  } else if (target && !target.dead) {
    dealDamage(game, target, p.dmg, p.src, p.w);
  }
  // визуальные эффекты
  const water = isWater(game, p.x, p.y);
  if (kind === 'flak') addEffect(game, 'flak', p.x, p.y, 0.6 + p.splash / 30);
  else if (kind === 'torpedo') addEffect(game, 'splash', p.x, p.y, 0.9);
  else if (p.splash > 0) {
    const big = p.dmg >= 80 ? 1.2 : 0.8;
    if (water && !(target && target.def.isBuilding)) addEffect(game, 'splash', p.x, p.y, big);
    else { addEffect(game, 'explosion', p.x, p.y, big * (p.splash / 40)); if (p.kind !== 'missile' || p.dmg > 60) addEffect(game, 'crater', p.x, p.y, 0.5 * big); }
  } else if (kind === 'missile') addEffect(game, 'explosion', p.x, p.y, 0.45, { air: !!target?.def._air });
  else if (kind === 'shell') addEffect(game, target ? 'hit' : (water ? 'splash' : 'hit'), p.x, p.y, target ? 0.8 : 0.4);
  else addEffect(game, 'spark', p.x, p.y, 0.4);
}

function splashDamage(game, p) {
  const R = p.splash;
  _hits.length = 0;
  game.spatial.query(p.x, p.y, R, null, _hits);
  for (let i = 0; i < _hits.length; i++) {
    const t = _hits[i];
    if (t.dead || t.carriedBy != null) continue;
    if (!(t.def._layerBit & p.mask)) continue;
    if (!game.areEnemies(p.owner, t.owner)) continue;
    if (t.def._air && !(p.mask & 8)) continue;
    const dd = Math.hypot(t.x - p.x, t.y - p.y) - (t.def.radius || 0) * 0.5;
    const f = dd <= 0 ? 1 : Math.max(0.25, 1 - 0.75 * (dd / R));
    dealDamage(game, t, p.dmg * f, p.src, p.w);
  }
}
