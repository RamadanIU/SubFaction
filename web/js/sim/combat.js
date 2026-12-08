// Бой: поиск целей (троттлинг, spatial hash), приоритеты, повороты башен, перезарядка, выстрелы.
import { normAngle, turnToward } from '../core/util.js';
import { canSee, halfSize } from './common.js';
import { spawnProjectile } from './projectiles.js';

const SCAN_TICKS = 9;     // период пересканирования целей (тиков)
const _cand = [];

/** Может ли оружие w поразить цель t (по слою). */
export function weaponCanHit(w, t) { return (w._mask & t.def._layerBit) !== 0; }

/** Может ли сущность e в принципе поразить t каким-либо оружием. */
export function canAttack(e, t) { return (e.def._mask & t.def._layerBit) !== 0; }

/** Эффективная дистанция до цели (учёт размеров). */
export function rangeTo(e, t) {
  const d = Math.hypot(t.x - e.x, t.y - e.y);
  return d - (t.def.isBuilding ? halfSize(t.def) * 0.75 : t.def.radius * 0.6);
}

export function inWeaponRange(e, w, t, slack = 0) {
  const d = rangeTo(e, t);
  if (d > w.range + slack) return false;
  if (w.minRange && Math.hypot(t.x - e.x, t.y - e.y) < w.minRange) return false;
  return true;
}

/** Максимальная дальность оружия e по цели t (0 — не может). */
export function rangeAgainst(e, t) {
  let r = 0;
  for (const w of e.def.weapons) if (weaponCanHit(w, t) && w.range > r) r = w.range;
  return r;
}

export function validTarget(game, e, t) {
  return t && !t.dead && t.carriedBy == null && game.areEnemies(e.owner, t.owner) && canSee(game, e.team, t);
}

/** Радиус поиска целей. */
function acquireRadius(e) {
  const d = e.def;
  if (d.isBuilding) return d._maxRange;
  if (d._plane) return Math.max(d._maxRange, 320);
  return d._maxRange + (e.orders.length && !e.orders[0].attackMove && e.orders[0].type === 'move' ? 0 : 110);
}

function scoreTarget(e, t, d, range) {
  const td = t.def;
  let s = d / Math.max(range, 1);
  if (!td.weapons.length) s += 0.6;                       // безоружные — позже
  if (td.isBuilding && !td.weapons.length) s += 0.3;
  if (td.weapons.length && (td._mask & e.def._layerBit)) s -= 0.25; // кто может ответить — опаснее
  if (t.id === e.target) s -= 0.2;                        // не дёргаемся между целями
  if (t.built < 1) s += 0.2;
  if (td.canBuild) s -= 0.1;
  return s;
}

/** Пересканировать цели: основная (e.target) и по каждому оружию (e.wt[i]). */
export function scanTargets(game, e) {
  const d = e.def;
  const R = acquireRadius(e);
  _cand.length = 0;
  const team = e.team, owner = e.owner, mask = d._mask;
  game.spatial.query(e.x, e.y, R, null, _cand);
  let best = null, bestS = Infinity;
  const nW = d.weapons.length;
  for (let i = 0; i < nW; i++) { e._ws[i] = Infinity; e.wt[i] = 0; }
  const prefB = d.weapons.some((w) => w.bonus?.building);
  for (let k = 0; k < _cand.length; k++) {
    const t = _cand[k];
    if (t.dead || t.carriedBy != null || !(t.def._layerBit & mask)) continue;
    if (!game.areEnemies(owner, t.owner)) continue;
    if (!canSee(game, team, t)) continue;
    const dist = Math.hypot(t.x - e.x, t.y - e.y);
    let s = scoreTarget(e, t, dist, d._maxRange);
    if (prefB && t.def.isBuilding) s -= 0.35;
    if (s < bestS) { bestS = s; best = t; }
    for (let i = 0; i < nW; i++) {
      const w = d.weapons[i];
      if (!(w._mask & t.def._layerBit)) continue;
      if (!inWeaponRange(e, w, t)) continue;
      let ws = scoreTarget(e, t, dist, w.range);
      if (w.bonus?.building && t.def.isBuilding) ws -= 0.35;
      if (ws < e._ws[i]) { e._ws[i] = ws; e.wt[i] = t.id; }
    }
  }
  e.target = best ? best.id : null;
}

/** Обновить оружие: цели, башни, перезарядка, выстрелы. */
export function updateCombat(game, e, dt) {
  const d = e.def;
  const nW = d.weapons.length;
  if (!nW) return;
  for (let i = 0; i < nW; i++) if (e.cooldowns[i] > 0) e.cooldowns[i] -= dt;
  if (e.built < 1) return;

  let forced = e.forceTarget ? game.get(e.forceTarget) : null;
  if (forced && !validTarget(game, e, forced)) forced = null;

  if (game.tick >= e.scanAt) {
    scanTargets(game, e);
    e.scanAt = game.tick + SCAN_TICKS + (e.id % 4);
  }
  e.faceAngle = null;
  let anyAim = false;
  for (let i = 0; i < nW; i++) {
    const w = d.weapons[i];
    let t = null;
    if (forced && weaponCanHit(w, forced) && inWeaponRange(e, w, forced)) t = forced;
    else if (e.wt[i]) {
      t = game.get(e.wt[i]);
      if (!t || !validTarget(game, e, t) || !inWeaponRange(e, w, t, 10)) {
        t = null; e.wt[i] = 0;
        e.scanAt = Math.min(e.scanAt, game.tick + 3);
      }
    }
    // точка крепления оружия
    const ca = Math.cos(e.angle), sa = Math.sin(e.angle);
    const ox = w.offset ? w.offset[0] * ca - w.offset[1] * sa : 0;
    const oy = w.offset ? w.offset[0] * sa + w.offset[1] * ca : 0;
    const bx = e.x + ox, by = e.y + oy;
    if (!t) {
      // башня возвращается к курсу
      if (w.turret && !d.isBuilding) e.turrets[i] = turnToward(e.turrets[i], e.angle, (d.turretRate || 3) * dt * 0.5);
      else if (!w.turret) e.turrets[i] = e.angle;
      continue;
    }
    const aim = Math.atan2(t.y - by, t.x - bx);
    let ready;
    if (w.turret) {
      e.turrets[i] = turnToward(e.turrets[i], aim, (d.turretRate || 3) * dt);
      ready = Math.abs(normAngle(aim - e.turrets[i])) < 0.12;
    } else {
      e.turrets[i] = e.angle;
      ready = Math.abs(normAngle(aim - e.angle)) < (w.arc ?? 0.2);
      if (!e.mv && !d._plane) { e.faceAngle = aim; anyAim = true; }
    }
    if (ready && e.cooldowns[i] <= 0) fire(game, e, i, w, t, bx, by, w.turret ? e.turrets[i] : e.angle);
  }
  if (!anyAim && forced && !e.mv && !d._plane && !d.isBuilding) {
    // повернуться к цели приказа, если оружие фиксированное
    if (d.weapons.some((w) => !w.turret)) e.faceAngle = Math.atan2(forced.y - e.y, forced.x - e.x);
  }
}

function fire(game, e, i, w, t, bx, by, ang) {
  const barrel = w.barrel ?? e.def.radius * 0.8;
  const mx = bx + Math.cos(ang) * barrel, my = by + Math.sin(ang) * barrel;
  const n = w.count || 1;
  for (let k = 0; k < n; k++) spawnProjectile(game, e, w, t, mx, my, ang, k);
  e.cooldowns[i] = w.reload;
  e.lastFire[i] = game.time;
  e.lastFireAny = game.time;
  game.emit('fire', e, i);
}
