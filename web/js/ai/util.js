// Вспомогательные функции ИИ: оценка силы, геометрия. Без DOM.
import { UNITS } from '../data/units.js';

// Биты слоёв, как в data/units.js: sub 1, sea 2, ground 4, air 8. Индексы 0..3.
export const L_SUB = 0, L_SEA = 1, L_GROUND = 2, L_AIR = 3;
const LAYER_INDEX = { sub: L_SUB, sea: L_SEA, ground: L_GROUND, air: L_AIR };

const _stats = new Map();
/**
 * Боевые характеристики типа (кешируются):
 * dps[4] — урон в секунду по слоям, ehp — «эффективная» прочность, layer — индекс слоя,
 * arty — дальнобойная навесная (держать позади), aa — может бить авиацию, surface — по наземным/кораблям.
 */
export function stats(def) {
  let s = _stats.get(def.key);
  if (s) return s;
  const dps = [0, 0, 0, 0];
  let maxRange = 0, minRange = 0;
  for (const w of def.weapons || []) {
    const v = (w.damage * (w.count || 1)) / Math.max(0.05, w.reload);
    for (const t of w.targets || []) { const i = LAYER_INDEX[t]; if (i != null) dps[i] += v; }
    maxRange = Math.max(maxRange, w.range);
    if (w.minRange) minRange = Math.max(minRange, w.minRange);
  }
  const ehp = def.hp * (1 + (def.armor || 0) / 12);
  s = {
    dps, ehp, layer: LAYER_INDEX[def.layer] ?? L_GROUND,
    armed: dps[0] + dps[1] + dps[2] + dps[3] > 0,
    arty: minRange > 0 && maxRange >= 450,
    aa: dps[L_AIR] > 0,
    surface: dps[L_GROUND] > 0 || dps[L_SEA] > 0,
    maxRange, minRange,
    power: Math.sqrt(Math.max(dps[0], dps[1], dps[2], dps[3]) * ehp),
  };
  _stats.set(def.key, s);
  return s;
}

/** Профиль группы противника: доля «прочности» по слоям (для учёта, кто кого может бить). */
export function layerProfile(list) {
  const f = [0, 0, 0, 0];
  let tot = 0;
  for (const e of list) {
    const def = e.def || UNITS[e.type];
    if (!def) continue;
    const s = stats(def);
    const h = s.ehp * ((e.hp ?? def.hp) / def.hp);
    f[s.layer] += h; tot += h;
  }
  if (tot <= 0) return [0.1, 0.2, 0.6, 0.1];
  for (let i = 0; i < 4; i++) f[i] /= tot;
  return f;
}

/** Сила группы a против группы с профилем слоёв prof (сумма sqrt(dps_eff * ehp)). */
export function strengthVs(list, prof) {
  let p = 0;
  for (const e of list) {
    const def = e.def || UNITS[e.type];
    if (!def) continue;
    const s = stats(def);
    if (!s.armed) continue;
    const d = s.dps[0] * prof[0] + s.dps[1] * prof[1] + s.dps[2] * prof[2] + s.dps[3] * prof[3];
    if (d <= 0) { p += Math.sqrt(s.ehp) * 0.5; continue; } // хотя бы «впитывает» урон
    p += Math.sqrt(d * s.ehp * ((e.hp ?? def.hp) / def.hp));
  }
  return p;
}

/** Грубая сила без учёта слоёв. */
export function rawPower(list) {
  let p = 0;
  for (const e of list) {
    const def = e.def || UNITS[e.type];
    if (!def) continue;
    const s = stats(def);
    if (!s.armed) continue;
    p += s.power * ((e.hp ?? def.hp) / def.hp);
  }
  return p;
}

export function d2(ax, ay, bx, by) { const dx = bx - ax, dy = by - ay; return dx * dx + dy * dy; }
export function dist(ax, ay, bx, by) { return Math.sqrt(d2(ax, ay, bx, by)); }

export function centroid(list) {
  let x = 0, y = 0, n = 0;
  for (const e of list) { x += e.x; y += e.y; n++; }
  return n ? { x: x / n, y: y / n } : null;
}

/** Медианный центр (устойчив к отставшим). */
export function medianCenter(list) {
  if (!list.length) return null;
  const xs = list.map((e) => e.x).sort((a, b) => a - b);
  const ys = list.map((e) => e.y).sort((a, b) => a - b);
  const m = list.length >> 1;
  return { x: xs[m], y: ys[m] };
}

export function clampToMap(map, x, y, pad = 30) {
  return { x: Math.max(pad, Math.min(map.width - pad, x)), y: Math.max(pad, Math.min(map.height - pad, y)) };
}

/** Детерминированный ГПСЧ ИИ (не трогает game.rng, чтобы не сбивать симуляцию). */
export class AIRandom {
  constructor(seed) { this.s = (seed >>> 0) || 1; }
  next() {
    let t = (this.s += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  range(a, b) { return a + (b - a) * this.next(); }
  pick(arr) { return arr[Math.floor(this.next() * arr.length)]; }
}

export function isCombatDef(def) {
  return !def.isBuilding && (def.weapons?.length > 0) && !def.canBuild && !def.transport;
}
