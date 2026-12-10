// Стратегическое оружие: ядерные ракеты (шахта nuke_silo) и противоракетная оборона (шахта antinuke).
// Без DOM. Ракеты живут в game.projectiles (рисует render/effects.js), но обновляются здесь (p.strategic).
//
// Поля сущности-шахты: ammo — ракет в шахте (0..def.ammoCap); launchReady — время, когда можно снова пускать.
// Снаряд ядерной ракеты: {kind:'nuke', strategic:true, x, y, z, sx, sy, tx, ty, t, dur, h, ang, owner, team,
//   claimed (id шахты ПРО, выпустившей перехватчик) | 0, nid (номер), dead}
// Снаряд перехватчика: {kind:'interceptor', strategic:true, x, y, z, ang, speed, target (снаряд nuke), owner, team, dead}
// События: game.emit('nukeLaunched', p, silo), ('nukeIntercepted', p, interceptor), ('nukeDetonated', p)
import { UNITS } from '../data/units.js';
import { addEffect, notifyPlayer, notifyError } from './common.js';
import { dealDamage } from './damage.js';

export const NUKE = {
  radius: 340,          // px — радиус поражения
  core: 190,            // px — зона полного уничтожения
  coreDamage: 60000,    // урон в эпицентре (уничтожает всё, включая экспериментальную технику и ЦК)
  edgeDamage: 1800,     // урон на краю радиуса
  speed: 290,           // px/с — средняя скорость по карте
  boost: 2.4,           // с — вертикальный старт
  cooldown: 4,          // с — между пусками из одной шахты
};
export const INTERCEPTOR = { speed: 1150, accel: 1600, detect: 900 }; // detect — запас к радиусу прикрытия

/** Есть ли у сущности стратегическая шахта и сколько в ней места. */
export function ammoRoom(f) {
  const cap = f.def.ammoCap || 0;
  let q = 0;
  for (const it of f.queue) if (UNITS[it.type]?.isAmmo) q++;
  return cap - (f.ammo || 0) - q;
}

export function cmdLaunch(game, pid, cmd) {
  const s = game.get(cmd.id);
  if (!s || s.owner !== pid || s.def.launcher !== 'nuke') return false;
  if (s.built < 1) { notifyError(game, pid, 'Шахта ещё не достроена'); return false; }
  if (!(s.ammo > 0)) { notifyError(game, pid, 'В шахте нет ракет'); return false; }
  if (game.time < (s.launchReady || 0)) { notifyError(game, pid, 'Шахта готовится к следующему пуску'); return false; }
  if (!Number.isFinite(cmd.x) || !Number.isFinite(cmd.y)) return false;
  const map = game.map;
  const tx = Math.max(0, Math.min(map.width, cmd.x)), ty = Math.max(0, Math.min(map.height, cmd.y));
  s.ammo--;
  s.launchReady = game.time + NUKE.cooldown;
  s.lastLaunch = game.time;
  const S = game.sim;
  const dist = Math.hypot(tx - s.x, ty - s.y);
  const p = {
    kind: 'nuke', strategic: true, nid: ++S.nukeId,
    x: s.x, y: s.y, z: 0, sx: s.x, sy: s.y, tx, ty, ang: Math.atan2(ty - s.y, tx - s.x),
    t: 0, dur: NUKE.boost + Math.max(4, dist / NUKE.speed), h: 260 + dist * 0.18,
    owner: s.owner, team: s.team, src: s, claimed: 0, dead: false, speed: NUKE.speed,
  };
  game.projectiles.push(p);
  addEffect(game, 'smoke', s.x, s.y, 2.5);
  addEffect(game, 'explosion', s.x, s.y, 0.9, { launch: true });
  game.emit('nukeLaunched', p, s);
  notifyPlayer(game, pid, 'Ядерная ракета запущена', 'info', { x: tx, y: ty });
  for (const pl of game.players) {
    if (pl.id === pid || pl.defeated || !game.areEnemies(pid, pl.id)) continue;
    notifyPlayer(game, pl.id, 'Внимание! Пуск ядерной ракеты!', 'attack', { x: tx, y: ty });
  }
  return true;
}

/** Обновление стратегических ракет (вызывается из updateSim до updateProjectiles). */
export function updateStrategic(game, dt) {
  const arr = game.projectiles;
  let anyNuke = false;
  for (let i = 0; i < arr.length; i++) {
    const p = arr[i];
    if (p.dead || !p.strategic) continue;
    if (p.kind === 'nuke') { anyNuke = true; updateNuke(game, p, dt); }
    else if (p.kind === 'interceptor') updateInterceptor(game, p, dt);
  }
  if (anyNuke && game.tick % 3 === 0) assignInterceptors(game);
}

function updateNuke(game, p, dt) {
  p.t += dt;
  const px = p.x, py = p.y;
  if (p.t < NUKE.boost) {
    // вертикальный старт из шахты: набор высоты почти на месте
    const k = p.t / NUKE.boost;
    p.z = 60 * k * k;
    p.x = p.sx; p.y = p.sy;
    return;
  }
  const u = Math.min(1, (p.t - NUKE.boost) / (p.dur - NUKE.boost));
  // плавный разгон и падение в конце
  const e = u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;
  p.x = p.sx + (p.tx - p.sx) * e;
  p.y = p.sy + (p.ty - p.sy) * e;
  p.z = 60 * (1 - u) + 4 * p.h * u * (1 - u);
  if (p.x !== px || p.y !== py) p.ang = Math.atan2(p.y - py, p.x - px);
  p.u = u;
  if (u >= 1) detonate(game, p);
}

/** Сколько ещё лететь ракете (с). */
function timeLeft(p) { return Math.max(0, p.dur - p.t); }

function assignInterceptors(game) {
  const arr = game.projectiles;
  for (const p of arr) {
    if (p.dead || p.kind !== 'nuke' || p.claimed) continue;
    if (p.t < NUKE.boost * 0.6) continue;
    let best = null, bd = Infinity;
    for (const s of game.list) {
      if (s.dead || s.def.launcher !== 'antinuke' || s.built < 1 || !(s.ammo > 0)) continue;
      if (!game.areEnemies(s.owner, p.owner)) continue;
      const R = s.def.interceptRange || 1200;
      // прикрываем район шахты: цель ракеты в радиусе, сама ракета подлетает
      const dTarget = Math.hypot(p.tx - s.x, p.ty - s.y);
      if (dTarget > R) continue;
      const dMissile = Math.hypot(p.x - s.x, p.y - s.y);
      if (dMissile > R + INTERCEPTOR.detect && timeLeft(p) > 4.5) continue;
      if (game.time < (s.launchReady || 0)) continue;
      if (dMissile < bd) { bd = dMissile; best = s; }
    }
    if (!best) continue;
    best.ammo--;
    best.launchReady = game.time + 0.6;
    best.lastLaunch = game.time;
    p.claimed = best.id;
    const ip = {
      kind: 'interceptor', strategic: true, x: best.x, y: best.y, z: 0, sx: best.x, sy: best.y,
      ang: -Math.PI / 2, speed: 120, t: 0, target: p, owner: best.owner, team: best.team, src: best, dead: false,
    };
    game.projectiles.push(ip);
    addEffect(game, 'smoke', best.x, best.y, 1.2);
    notifyPlayer(game, best.owner, 'ПРО: пуск перехватчика', 'info', { x: best.x, y: best.y });
  }
}

function updateInterceptor(game, ip, dt) {
  ip.t += dt;
  const n = ip.target;
  if (!n || n.dead) {
    // цель исчезла — самоликвидация
    ip.dead = true;
    addEffect(game, 'explosion', ip.x, ip.y, 0.6, { air: true });
    return;
  }
  ip.speed = Math.min(INTERCEPTOR.speed, ip.speed + INTERCEPTOR.accel * dt);
  const dx = n.x - ip.x, dy = n.y - ip.y;
  const d = Math.hypot(dx, dy);
  const want = Math.atan2(dy, dx);
  let da = want - ip.ang;
  while (da > Math.PI) da -= Math.PI * 2;
  while (da < -Math.PI) da += Math.PI * 2;
  const turn = (ip.t < 0.5 ? 3 : 9) * dt;
  ip.ang += Math.max(-turn, Math.min(turn, da));
  ip.z += (n.z - ip.z) * Math.min(1, dt * 3);
  const step = ip.speed * dt;
  if (d <= step + 10) {
    ip.dead = true;
    n.dead = true;
    n.intercepted = true;
    addEffect(game, 'explosion', n.x, n.y, 2.4, { air: true, big: true });
    addEffect(game, 'flak', n.x, n.y, 2.2);
    game.emit('nukeIntercepted', n, ip);
    notifyPlayer(game, ip.owner, 'ПРО: ядерная ракета сбита!', 'done', { x: n.x, y: n.y });
    notifyPlayer(game, n.owner, 'Ядерная ракета сбита ПРО противника', 'error', { x: n.x, y: n.y });
    return;
  }
  ip.x += Math.cos(ip.ang) * step;
  ip.y += Math.sin(ip.ang) * step;
}

const _victims = [];
/** Ядерный взрыв: уничтожает всё (включая свои войска) в радиусе. */
export function detonate(game, p) {
  p.dead = true;
  const x = p.tx, y = p.ty;
  const R = NUKE.radius, C = NUKE.core;
  _victims.length = 0;
  for (const e of game.query(x, y, R)) if (!e.dead && e.carriedBy == null) _victims.push(e);
  const src = p.src && !p.src.dead ? p.src : null;
  for (const t of _victims) {
    if (t.dead) continue;
    const d = Math.max(0, Math.hypot(t.x - x, t.y - y) - (t.def.radius || 0) * 0.5);
    let dmg;
    if (d <= C) dmg = NUKE.coreDamage;
    else { const f = Math.min(1, (d - C) / (R - C)); dmg = NUKE.edgeDamage + (NUKE.coreDamage * 0.25 - NUKE.edgeDamage) * (1 - f) * (1 - f); }
    // броня почти не помогает
    dealDamage(game, t, dmg + (t.def.armor || 0) * 0.75, src || fakeSource(p), null);
  }
  addEffect(game, 'nuke', x, y, 1, { life: 9, radius: R });
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2 + p.nid;
    addEffect(game, 'crater', x + Math.cos(a) * R * 0.35, y + Math.sin(a) * R * 0.35, 2.4);
  }
  addEffect(game, 'crater', x, y, 7);
  game.emit('nukeDetonated', p);
  for (const pl of game.players) {
    if (pl.defeated) continue;
    const mine = _victims.some((v) => v.owner === pl.id);
    if (mine) notifyPlayer(game, pl.id, pl.id === p.owner ? 'Ядерный удар нанесён' : 'Ядерный удар по нашим позициям!', pl.id === p.owner ? 'done' : 'attack', { x, y });
    else if (pl.id === p.owner) notifyPlayer(game, pl.id, 'Ядерный удар нанесён', 'done', { x, y });
  }
}

// Шахта могла погибнуть, пока ракета летела: урон всё равно засчитываем её владельцу.
function fakeSource(p) {
  return { id: -1, owner: p.owner, team: p.team, dead: true, kills: 0, def: UNITS.nuke_silo };
}

/** Число ракет в полёте у игрока (для ИИ/интерфейса). */
export function nukesInFlight(game, pid = null) {
  let n = 0;
  for (const p of game.projectiles) if (!p.dead && p.kind === 'nuke' && (pid == null || p.owner === pid)) n++;
  return n;
}
