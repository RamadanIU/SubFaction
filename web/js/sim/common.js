// Общие помощники симуляции (без DOM).
import { TILE } from '../core/constants.js';
import { UNITS, LAYER_BITS } from '../data/units.js';

export { LAYER_BITS };
export const SURFACE = 0, SUB = 1, AIR = 2; // «плоскости» для расталкивания

export function plane(def) {
  if (def._air) return AIR;
  if (def.layer === 'sub') return SUB;
  return SURFACE;
}

export const teamBit = (team) => 1 << ((team | 0) & 31);

/** Видна ли сущность e команде team (туман + скрытность подлодок). */
export function canSee(game, team, e) {
  if (e.team === team) return true;
  if (e.carriedBy != null) return false;
  if (e.def.stealth && !(e.revealed & teamBit(team))) return false;
  if (game.isVisible(team, e.x, e.y)) return true;
  const r = (e.def.radius || 0) * 0.75; // крупные цели видны и краем
  if (r >= 12) return game.isVisible(team, e.x - r, e.y) || game.isVisible(team, e.x + r, e.y) || game.isVisible(team, e.x, e.y - r) || game.isVisible(team, e.x, e.y + r);
  return false;
}

export function isEnemy(game, a, b) {
  return game.areEnemies(a.owner, b.owner);
}

export function notifyPlayer(game, pid, text, kind = 'info', at = null) {
  game.emit('notify', pid, text, kind, at);
}

/** Уведомление об ошибке — только живому игроку. */
export function notifyError(game, pid, text) {
  const p = game.players[pid];
  if (p && !p.isAI) game.emit('notify', pid, text, 'error');
}

export function footprintRect(map, def, x, y) {
  if (typeof map.footprintOrigin === 'function') {
    const o = map.footprintOrigin(def, x, y);
    if (o && o.tx != null) return { tx: o.tx, ty: o.ty, fw: o.fw ?? def.footprint[0], fh: o.fh ?? def.footprint[1] };
  }
  const fw = def.footprint?.[0] || 1, fh = def.footprint?.[1] || 1;
  return { tx: Math.round(x / TILE - fw / 2), ty: Math.round(y / TILE - fh / 2), fw, fh };
}

/** Тайл занят зданием? */
export function occupiedAt(map, x, y) {
  const tx = Math.floor(x / TILE), ty = Math.floor(y / TILE);
  if (tx < 0 || ty < 0 || tx >= map.w || ty >= map.h) return true;
  return map.occupied ? map.occupied[ty * map.w + tx] !== 0 : false;
}

/** Можно ли юниту с классом move стоять в точке (местность + здания). */
export function walkable(map, move, x, y) {
  if (move === 'air') return x >= 0 && y >= 0 && x < map.width && y < map.height;
  if (!map.passableAt(move, x, y)) return false;
  return !occupiedAt(map, x, y);
}

/** Есть ли у игрока хотя бы одно достроенное здание из списка. */
export function hasAnyBuilding(game, pid, keys) {
  const S = game.sim;
  for (const k of keys) if ((S.buildingCounts[pid]?.[k] || 0) > 0) return true;
  return false;
}

export function requirementsMet(game, pid, def) {
  if (!def?.requires?.length) return true;
  return hasAnyBuilding(game, pid, def.requires);
}

export function unitCost(key) { return UNITS[key]?.cost ?? 0; }

export function halfSize(def) {
  if (def.isBuilding) return Math.max(def.footprint[0], def.footprint[1]) * TILE / 2;
  return def.radius || 8;
}

/** Расстояние от точки до края сущности (для зданий — до прямоугольника). */
export function edgeDist(e, x, y) {
  const d = e.def;
  if (d.isBuilding) {
    const hw = d.footprint[0] * TILE / 2, hh = d.footprint[1] * TILE / 2;
    const dx = Math.max(0, Math.abs(x - e.x) - hw), dy = Math.max(0, Math.abs(y - e.y) - hh);
    return Math.sqrt(dx * dx + dy * dy);
  }
  return Math.max(0, Math.hypot(x - e.x, y - e.y) - (d.radius || 0));
}

/** Добавить визуальный эффект (рисует render/effects.js). Без случайности — детерминизм. */
export function addEffect(game, type, x, y, size = 1, extra = null) {
  const S = game.sim;
  if (game.effects.length > 600) return;
  const fx = { id: ++S.fxId, type, x, y, size, t0: game.time, life: FX_LIFE[type] ?? 1 };
  if (extra) Object.assign(fx, extra);
  game.effects.push(fx);
}
const FX_LIFE = { explosion: 1.2, hit: 0.3, smoke: 2, muzzle: 0.15, splash: 1, debris: 1.5, build: 0.6, sell: 0.8, spark: 0.4, flak: 0.5, crater: 30, nuke: 9 };
