// «Непобедимый»: боевая математика. Без DOM.
// Урон считается так же, как в симуляции (sim/damage.js): max(25% урона, урон×бонус − броня цели),
// с учётом слоёв (кто кого может бить), залпов (count) и бонуса по зданиям.
// Исход боя оценивается по «квадратичному закону»: сила группы = (её урон в секунду по врагу) × (её прочность,
// которую враг способен поразить). Отношение сил > 1 — побеждаем, и тем увереннее, чем больше.
import { UNITS } from '../../data/units.js';

const LAYER_BIT = { sub: 1, sea: 2, ground: 4, air: 8 };
const _pair = new Map();
const KN = (typeof process !== 'undefined' && process.env?.INV_KN) ? Object.fromEntries(process.env.INV_KN.split(',').map((kv) => { const [k, v] = kv.split('='); return [k, v === undefined ? 1 : +v]; })) : {};   // кеш dps атакующего типа по типу цели

/** Урон одного попадания оружия w по цели с описанием tdef. */
export function hitDamage(w, tdef) {
  let dmg = w.damage;
  if (w.bonus?.building && tdef.isBuilding) dmg *= w.bonus.building;
  return Math.max(dmg * 0.25, dmg - (tdef.armor || 0)) * (w.count || 1);
}

/** Урон в секунду типа adef по типу tdef (0 — не может бить). Кешируется. */
export function dpsVs(adef, tdef) {
  const k = adef.key + '>' + tdef.key;
  let v = _pair.get(k);
  if (v !== undefined) return v;
  v = 0;
  const bit = LAYER_BIT[tdef.layer] || 4;
  for (const w of adef.weapons || []) {
    if (!(w._mask & bit)) continue;
    let d = hitDamage(w, tdef) / Math.max(0.05, w.reload);
    const indirect = w.minRange || w.projectile === 'artillery' || w.ballistic;
    if (indirect && !tdef.isBuilding && tdef.move !== 'none') {
      // навесной огонь по технике: снаряд летит секунды — движущаяся цель уходит из-под накрытия,
      // а вплотную (мёртвая зона) орудие беспомощно
      d *= KN.indirect ?? 0.5;
    } else if (w.splash) d *= 1 + Math.min(0.8, w.splash / 40);   // площадь: по группе/зданиям бьёт сразу нескольких
    v += d;
  }
  _pair.set(k, v);
  return v;
}

/** Дальность оружия adef по типу tdef (0 — не может). */
export function rangeVs(adef, tdef) {
  const bit = LAYER_BIT[tdef.layer] || 4;
  let r = 0;
  for (const w of adef.weapons || []) if ((w._mask & bit) && w.range > r) r = w.range;
  return r;
}

/** Сводка группы: [{def, hp, n}] — по типам. Принимает сущности или записи памяти {def,hp}. */
export function summarize(list, hpMul = 1) {
  const m = new Map();
  for (const e of list) {
    const def = e.def || UNITS[e.type];
    if (!def) continue;
    if (def.isBuilding && (e.built ?? 1) < 1) continue;
    let s = m.get(def.key);
    if (!s) { s = { def, hp: 0, n: 0 }; m.set(def.key, s); }
    s.hp += Math.max(1, e.hp ?? def.hp) * hpMul; s.n++;
  }
  return [...m.values()];
}

/**
 * Отношение сил A к B (по сводкам summarize). healA/healB — лечение в секунду (ремонт), продлевает жизнь.
 * Возвращает {ratio, aDps, bDps, aHp, bHp, tA, tB}: tA — за сколько секунд A уничтожит B, tB — наоборот.
 */
export function battle(A, B, healA = 0, healB = 0) {
  let aHp = 0, bHp = 0, aHpHit = 0, bHpHit = 0;
  for (const a of A) aHp += a.hp;
  for (const b of B) bHp += b.hp;
  // урон A по B: средний по составу B, взвешенный по прочности (по чему стреляем — то и прочность)
  let aDps = 0;
  if (bHp > 0) for (const a of A) {
    if (a.def.isBuilding && !a.def.weapons?.length) continue;
    let d = 0;
    for (const b of B) d += dpsVs(a.def, b.def) * (b.hp / bHp);
    aDps += d * a.n;
  }
  let bDps = 0;
  if (aHp > 0) for (const b of B) {
    let d = 0;
    for (const a of A) d += dpsVs(b.def, a.def) * (a.hp / aHp);
    bDps += d * b.n;
  }
  // прочность, которую противник способен поразить
  for (const a of A) if (B.some((b) => dpsVs(b.def, a.def) > 0)) aHpHit += a.hp;
  for (const b of B) if (A.some((a) => dpsVs(a.def, b.def) > 0)) bHpHit += b.hp;
  const tA = aDps > 0 ? bHpHit / Math.max(0.01, aDps - healB * 0.5) : Infinity;     // время A на уничтожение B
  const tB = bDps > 0 ? aHpHit / Math.max(0.01, bDps - healA * 0.5) : Infinity;
  const sa = aDps * (aHpHit + healA * 20), sb = bDps * (bHpHit + healB * 20);
  let ratio;
  if (bHp <= 0) ratio = aHp > 0 ? 99 : 1;             // у цели никого
  else if (sb <= 0) ratio = sa > 0 ? 99 : 1;
  else ratio = Math.min(99, sa / sb);
  if (tA < Infinity && tB === Infinity) ratio = 99;
  return { ratio, aDps, bDps, aHp, bHp, tA, tB };
}

/** Удобная обёртка: отношение сил списков сущностей. */
export function ratioOf(listA, listB, healA = 0, healB = 0) {
  return battle(summarize(listA), summarize(listB), healA, healB).ratio;
}

/** Угроза, которую сущность-враг e представляет для группы сводки mine (урон в секунду). */
export function threatTo(edef, mine) {
  let hp = 0; for (const a of mine) hp += a.hp;
  if (hp <= 0) return 0;
  let d = 0;
  for (const a of mine) d += dpsVs(edef, a.def) * (a.hp / hp);
  return d;
}

export const isTurret = (def) => def.isBuilding && def.weapons?.length > 0 && !def.isHQ;
export const isGroundTurret = (def) => isTurret(def) && def.weapons.some((w) => w._mask & 4);
export const isAATurret = (def) => isTurret(def) && def.weapons.some((w) => w._mask & 8);
