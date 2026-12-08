// Транспорты: посадка (load), высадка (unload), учёт вместимости.
import { walkable, notifyError } from './common.js';
import { setGoal, clearGoal, retarget } from './movement.js';

export function canCarry(t, u) {
  const tr = t.def.transport;
  if (!tr || u === t || u.def.isBuilding || u.def.transport) return false;
  return tr.accepts.includes(u.def.move);
}

/** Сколько мест занято или зарезервировано идущими на посадку. */
function usedSlots(game, t) {
  let n = t.cargo.length;
  for (const id of t.boarding || []) { const u = game.get(id); if (u && u.orders[0]?.type === 'board' && u.orders[0].target === t.id) n++; }
  return n;
}

export function cmdLoad(game, pid, cmd) {
  const t = game.get(cmd.target);
  if (!t || t.owner !== pid || !t.def.transport || t.built < 1) return false;
  t.boarding = (t.boarding || []).filter((id) => { const u = game.get(id); return u && u.orders[0]?.type === 'board' && u.orders[0].target === t.id; });
  let free = t.def.transport.capacity - usedSlots(game, t);
  let any = false;
  for (const id of cmd.ids || []) {
    const u = game.get(id);
    if (!u || u.owner !== pid || u.carriedBy != null || !canCarry(t, u)) continue;
    if (free <= 0) { notifyError(game, pid, 'Транспорт заполнен'); break; }
    u.orders.length = 0;
    u.orders.push({ type: 'board', target: t.id });
    u.mv = null; u.forceTarget = null;
    t.boarding.push(u.id);
    free--; any = true;
  }
  return any;
}

/** Приказ юнита «сесть в транспорт». true — завершён. */
export function orderBoard(game, u, o, dt) {
  const t = game.get(o.target);
  if (!t || t.cargo.length >= t.def.transport.capacity || !canCarry(t, u)) return true;
  const d = Math.hypot(t.x - u.x, t.y - u.y);
  const reach = u.def.radius + t.def.radius + (t.def.move === 'sea' ? 34 : t.def._air ? 18 : 10);
  if (d <= reach) {
    board(game, u, t);
    return true;
  }
  if (t.def.move === 'sea' && !walkable(game.map, u.def.move, t.x, t.y)) {
    // корабль у берега: идём к ближайшей к нему суше
    if (!u.mv || Math.hypot(u.mv.x - t.x, u.mv.y - t.y) > 60) {
      const np = game.pathfinder?.nearestPassable?.(u.def.move, t.x, t.y) || { x: t.x, y: t.y };
      setGoal(u, np.x, np.y, 6);
    }
  } else retarget(u, t.x, t.y, reach * 0.6);
  if (u.lastArrived?.failed && !u.mv) { o.fails = (o.fails || 0) + 1; if (o.fails > 3) return true; }
  return false;
}

export function board(game, u, t) {
  u.carriedBy = t.id;
  u.x = t.x; u.y = t.y;
  u.orders.length = 0; u.mv = null; u.target = null; u.forceTarget = null; u.spd = 0;
  t.cargo.push(u.id);
  if (t.boarding) { const i = t.boarding.indexOf(u.id); if (i >= 0) t.boarding.splice(i, 1); }
}

export function cmdUnload(game, pid, cmd) {
  const t = game.get(cmd.id);
  if (!t || t.owner !== pid || !t.def.transport) return false;
  if (!t.cargo.length) { notifyError(game, pid, 'Транспорт пуст'); return false; }
  const o = { type: 'unload', x: cmd.x ?? t.x, y: cmd.y ?? t.y };
  if (cmd.queue) t.orders.push(o);
  else { t.orders.length = 0; t.orders.push(o); t.mv = null; }
  return true;
}

/** Приказ транспорта «высадить в точке». true — завершён. */
export function orderUnload(game, t, o, dt) {
  if (!t.cargo.length) return true;
  const d = Math.hypot(o.x - t.x, o.y - t.y);
  const air = t.def._air, sea = t.def.move === 'sea';
  const near = air ? 16 : sea ? 70 : 30;
  if (!o.reached) {
    if (d <= near) o.reached = true;
    else if (!t.mv) {
      if (o.started) o.reached = true; // прибыли в ближайшую достижимую точку (или путь не найден)
      else {
        let gx = o.x, gy = o.y;
        if (!air && !walkable(game.map, t.def.move, gx, gy)) {
          const np = game.pathfinder?.nearestPassable?.(t.def.move, gx, gy);
          if (np) { gx = np.x; gy = np.y; }
        }
        setGoal(t, gx, gy, air ? 6 : sea ? 20 : 10);
        o.started = true;
      }
    }
    if (!o.reached) return false;
  }
  clearGoal(t);
  if (air) { t.vx *= 0.5; t.vy *= 0.5; }
  dropCargo(game, t);
  return t.cargo.length === 0 || (o.tries = (o.tries || 0) + 1) > 30;
}

/** Высадить весь груз на ближайшие проходимые клетки. */
export function dropCargo(game, t) {
  const used = [];
  const left = [];
  for (const id of t.cargo) {
    const u = game.entities.get(id);
    if (!u || u.dead) continue;
    const spot = findSpot(game, t, u, used);
    if (!spot) { left.push(id); continue; }
    used.push(spot);
    u.carriedBy = null;
    u.x = spot.x; u.y = spot.y;
    u.angle = t.angle; u.spd = 0; u.mv = null; u.orders.length = 0;
    u.home = { x: spot.x, y: spot.y };
    game.spatial.insert(u);
  }
  t.cargo = left;
}

function findSpot(game, t, u, used) {
  const map = game.map, move = u.def.move;
  const r = u.def.radius;
  for (let ring = 0; ring < 9; ring++) {
    const rad = ring === 0 ? 0 : t.def.radius * 0.5 + ring * (r * 2 + 2);
    const n = ring === 0 ? 1 : Math.max(6, Math.floor((2 * Math.PI * rad) / (r * 2 + 2)));
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2 + t.angle + Math.PI;
      const x = t.x + Math.cos(a) * rad, y = t.y + Math.sin(a) * rad;
      if (!walkable(map, move, x, y)) continue;
      let ok = true;
      for (const s of used) if (Math.hypot(s.x - x, s.y - y) < r * 2) { ok = false; break; }
      if (ok) return { x, y };
    }
  }
  return null;
}
