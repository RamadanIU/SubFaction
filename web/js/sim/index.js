// Симуляция Steel Front: точка входа. Владелец: «Симуляция». Без DOM.
//
// Поля, которые читает интерфейс (формат стабилен):
//   orders[i]     — {type:'move'|'attack'|'patrol'|'guard'|'build'|'assist'|'board'|'unload', x?, y?, target? (id), unit? (build)}
//                   + служебные поля симуляции (не трогать)
//   queue[i]      — {type, progress 0..1, paid} (заводы); repeat — bool; stalled — производство/стройка/улучшение стоит
//   upgrading     — {to, progress 0..1, paid} | null; rally — {x,y} | null; cargo — id груза; carriedBy — id транспорта
//   built         — 0..1; detected — видна ли скрытная сущность команде локального игрока
// notify: game.emit('notify', pid, text, kind, {x,y}?) — 5-й аргумент: место события (если есть)
//
// Поля сущности, которые добавляет симуляция (initEntity):
//   mv            — текущая цель движения {x,y,r,path,pi,failed,arrived,pass} | null
//   spd           — текущая скорость (скаляр, px/с)
//   alt           — высота авиации 0..1 (взлёт с завода), для тени
//   home          — позиция охраны {x,y} (юнит без приказа преследует недалеко и возвращается)
//   circle        — центр кружения самолёта {x,y}
//   forceTarget   — id цели приказа attack
//   wt[]          — id цели по каждому оружию; _ws[] — служебные оценки
//   scanAt        — тик следующего поиска целей
//   lastFire[]    — время последнего выстрела по оружию (для вспышек); lastFireAny
//   faceAngle     — желаемый курс корпуса стоящего юнита (фиксированное оружие)
//   revealed      — битовая маска команд, видящих скрытную сущность
//   repeat        — повтор очереди завода; stalled — производство/стройка стоит (нет денег/лимит)
//   upgrading     — {to, progress 0..1, paid} во время улучшения здания
//   invested      — вложено кредитов (для продажи: возврат 50%)
//   moveDist      — пройденный путь (анимация гусениц); turning — разворачивается
//   workTarget, workAt — кого строит/чинит строитель и когда (для луча/искр в рендере)
//   poolId        — месторождение экстрактора
//   boarding[]    — id юнитов, идущих на посадку (транспорт)
//   lastArrived   — последняя завершённая цель движения (служебное)
//   sold          — здание продано (для эффектов)
//   ammo          — ракет в стратегической шахте (def.ammoCap); launchReady, lastLaunch — см. sim/strategic.js
import { TILE } from '../core/constants.js';
import { UNITS } from '../data/units.js';
import { footprintRect, teamBit, canSee, requirementsMet, unitCost, addEffect } from './common.js';
import { updateMovement, resetMoveBudget, setGoal } from './movement.js';
import { updateCombat } from './combat.js';
import { updateProjectiles } from './projectiles.js';
import { onDestroyed } from './damage.js';
import { updateFactory, canProduce, getFactoriesFor, exitPoint } from './production.js';
import { upgradeStep, finishConstruction, canConstruct, findBuildSpot, canPlaceAt, snapPlacement, findPool } from './construction.js';
import { processOrders, handleCommand as handleCmd, checkLeash, formation } from './orders.js';
import { updateEconomy } from './economy.js';
import { updateStrategic, ammoRoom, nukesInFlight, NUKE } from './strategic.js';

export { ammoRoom, nukesInFlight, NUKE };
export { canProduce, getFactoriesFor, canConstruct, findBuildSpot, canPlaceAt, snapPlacement, findPool, unitCost, requirementsMet, formation, exitPoint };

export function initSim(game) {
  game.sim = {
    pathBudget: 0,
    fxId: 0,
    unitCounts: game.players.map(() => 0),
    buildingCounts: game.players.map(() => ({})),
    lastAttackNotify: [],
    capNotify: [],
    moneyNotify: [],
    readyNotify: [],
    nukeId: 0,
  };
  game.on('destroyed', (e, killer) => onDestroyed(game, e, killer));
}

export function initEntity(game, e, opts = {}) {
  const d = e.def;
  e.mv = null;
  e.spd = 0;
  e.alt = d._air ? (opts.alt ?? 1) : 0;
  e.home = null;
  e.circle = null;
  e.forceTarget = null;
  e.wt = d.weapons.map(() => 0);
  e._ws = d.weapons.map(() => Infinity);
  e.scanAt = game.tick + (e.id % 9);
  e.lastFire = d.weapons.map(() => -99);
  e.lastFireAny = -99;
  e.faceAngle = null;
  e.revealed = 0;
  e.repeat = false;
  e.stalled = false;
  e.upgrading = null;
  e.moveDist = 0;
  e.turning = false;
  e.workTarget = null;
  e.workAt = -99;
  e.lastArrived = null;
  e.invested = 0;
  const S = game.sim;
  if (d.isBuilding) {
    e.angle = 0;
    if (d.ammoCap) { e.ammo = 0; e.launchReady = 0; e.lastLaunch = -99; }
    if (e.built < 1) e.hp = Math.max(1, d.hp * Math.max(0.02, e.built));
    else { e.invested = d.cost; e._done = true; }
    const map = game.map;
    map.setOccupied(d, e.x, e.y, e.id);
    const r = footprintRect(map, d, e.x, e.y);
    try { game.pathfinder?.onMapChanged?.(r.tx, r.ty, r.fw, r.fh); } catch (err) { /* заглушка */ }
    if (d.placement === 'pool') {
      let best = null, bd = TILE * 2;
      for (const p of map.pools) {
        const dd = Math.hypot(p.x - e.x, p.y - e.y);
        if (dd < bd && (!p.extractor || !game.get(p.extractor))) { bd = dd; best = p; }
      }
      if (best) { best.extractor = e.id; e.poolId = best.id; }
    }
    if (e.built >= 1 && S) {
      const bc = S.buildingCounts[e.owner] || (S.buildingCounts[e.owner] = {});
      bc[e.type] = (bc[e.type] || 0) + 1;
    }
  } else {
    e.home = { x: e.x, y: e.y };
    e.circle = { x: e.x, y: e.y };
    if (d._plane) e.spd = d.speed * 0.5;
  }
}

export function setupStart(game) {
  for (const p of game.players) {
    if (!p.start) continue;
    const s = game.map.snapBuilding(UNITS.hq, p.start.x, p.start.y);
    const hq = game.spawn('hq', p.id, s.x, s.y, { built: 1 });
    const bdef = UNITS.builder;
    for (let i = 0; i < 2; i++) {
      const pt = exitPoint(game, hq, bdef);
      const b = game.spawn('builder', p.id, pt.x + (i ? 24 : -24), pt.y + 6, { angle: Math.PI / 2 });
      b.home = { x: b.x, y: b.y };
    }
  }
}

export function updateSim(game, dt) {
  const S = game.sim;
  resetMoveBudget(game);
  recount(game);

  const list = game.list;
  const n = list.length;
  for (let i = 0; i < n; i++) {
    const e = list[i];
    if (e.dead) continue;
    if (e.carriedBy != null) {
      const t = game.entities.get(e.carriedBy);
      if (t && !t.dead) { e.x = t.x; e.y = t.y; }
      continue;
    }
    if (e.def.isBuilding) updateBuilding(game, e, dt);
    else updateUnit(game, e, dt);
  }
  updateStrategic(game, dt);
  updateProjectiles(game, dt);
  updateEconomy(game, dt);
  if (game.tick % 10 === 0) updateStealth(game);
  if (game.tick % 15 === 0) pruneEffects(game);
}

function recount(game) {
  const S = game.sim;
  const uc = S.unitCounts, bc = S.buildingCounts;
  for (let i = 0; i < uc.length; i++) { uc[i] = 0; bc[i] = {}; }
  for (const e of game.list) {
    if (e.dead || !game.players[e.owner]) continue;
    if (e.def.isBuilding) { if (e.built >= 1) bc[e.owner][e.type] = (bc[e.owner][e.type] || 0) + 1; }
    else uc[e.owner]++;
  }
}

function updateUnit(game, e, dt) {
  checkLeash(game, e);
  processOrders(game, e, dt);
  updateCombat(game, e, dt);
  updateMovement(game, e, dt);
}

function updateBuilding(game, e, dt) {
  const d = e.def;
  if (e.built < 1) return;
  if (d.weapons.length) updateCombat(game, e, dt);
  if (e.upgrading) upgradeStep(game, e, dt);
  if (d.builds) updateFactory(game, e, dt);
  if (d.repairRate && ((game.tick + e.id) % 15) === 0) repairNearby(game, e, 0.5);
}

function repairNearby(game, b, period) {
  const d = b.def;
  const list = game.query(b.x, b.y, d.repairRadius, (o) => o.owner === b.owner && !o.def.isBuilding && o.carriedBy == null && o.hp < o.def.hp);
  let n = 0;
  for (const u of list) {
    if (n >= 6) break;
    if (u.def._plane) continue;
    u.hp = Math.min(u.def.hp, u.hp + d.repairRate * period);
    n++;
    if ((game.tick + u.id) % 2 === 0) addEffect(game, 'spark', u.x, u.y, 0.4);
  }
  if (n) { b.workAt = game.time; b.workTarget = list[0].id; }
}

const _det = [];
function updateStealth(game) {
  for (const e of game.list) {
    if (e.dead || !e.def.stealth) continue;
    let mask = 0;
    if (game.time - e.lastFireAny < 1.5) mask = ~0;     // выстрел выдаёт позицию
    else {
      _det.length = 0;
      game.spatial.query(e.x, e.y, 420, null, _det);
      for (const o of _det) {
        if (o.dead || o.team === e.team || o.carriedBy != null || (o.def.isBuilding && o.built < 1)) continue;
        const r = o.def.detect || 120; // базовая дальность обнаружения, как в world/fog.js
        if (Math.hypot(o.x - e.x, o.y - e.y) <= r + e.def.radius) mask |= teamBit(o.team);
      }
    }
    e.revealed = mask;
    // для рендера: видна ли подлодка локальной команде
    const lt = game.players[game.localPlayer]?.team;
    e.detected = lt == null ? true : !!(mask & teamBit(lt)) || e.team === lt;
  }
}

function pruneEffects(game) {
  const arr = game.effects;
  let n = arr.length;
  for (let i = 0; i < n;) {
    const f = arr[i];
    if (game.time - f.t0 > f.life) { arr[i] = arr[n - 1]; n--; } else i++;
  }
  arr.length = n;
}

export function handleCommand(game, pid, cmd) {
  try { return handleCmd(game, pid, cmd); }
  catch (err) { console.error('[sim] command failed', cmd, err); return false; }
}

// ====================== Помощники для ИИ и интерфейса ======================
/** Юнит/здание ничем не занят. */
export function isIdle(e) {
  if (!e || e.dead) return false;
  if (e.def.isBuilding) return !e.queue.length && !e.upgrading && e.built >= 1;
  return e.orders.length === 0 && e.carriedBy == null;
}

/** Видна ли сущность команде (туман + скрытность). Удобно рендеру и ИИ. */
export function isEntityVisible(game, team, e) { return canSee(game, team, e); }

/** Свободные места в транспорте. */
export function transportFree(e) { return e.def.transport ? e.def.transport.capacity - e.cargo.length : 0; }

/** Список юнитов, которые может производить здание (с учётом требований). */
export function producibleBy(game, factory) {
  return (factory.def.builds || []).filter((k) => canProduce(game, factory, k));
}

/** Список зданий, которые может строить юнит-строитель (с учётом требований). */
export function constructibleBy(game, builder) {
  return (builder.def.constructs || []).filter((k) => requirementsMet(game, builder.owner, UNITS[k]));
}

/** Прогресс текущего производства завода 0..1 (или null). */
export function productionProgress(factory) { return factory.queue.length ? factory.queue[0].progress : null; }

/** Количество достроенных зданий типа key у игрока. */
export function buildingCount(game, pid, key) { return game.sim.buildingCounts[pid]?.[key] || 0; }

/** Число юнитов игрока (быстро, пересчитывается каждый тик). */
export function unitCountFast(game, pid) { return game.sim.unitCounts[pid] || 0; }

/** Сила юнита для оценки армий ИИ: примерная «боевая ценность». */
export function combatValue(e) {
  const d = e.def;
  if (!d.weapons.length) return 0;
  let dps = 0;
  for (const w of d.weapons) dps += (w.damage * (w.count || 1)) / w.reload;
  return Math.sqrt(dps * d.hp) * (e.hp / d.hp);
}

/** Цели оружия, против которых силён юнит: {ground, sea, sub, air}. */
export function targetLayers(def) {
  const m = def._mask || 0;
  return { sub: !!(m & 1), sea: !!(m & 2), ground: !!(m & 4), air: !!(m & 8) };
}

export { setGoal };
