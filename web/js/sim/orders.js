// Приказы: разбор команд игрока/ИИ, исполнение очереди приказов юнита, поведение без приказа
// (охрана позиции, преследование, ответный огонь, отход), раскладка строя.
import { UNITS } from '../data/units.js';
import { walkable, canSee, notifyError } from './common.js';
import { setGoal, clearGoal, retarget } from './movement.js';
import { canAttack, rangeAgainst, rangeTo, validTarget, scanTargets } from './combat.js';
import { cmdProduce } from './production.js';
import { cmdBuild, cmdSell, cmdUpgrade, orderBuild, orderAssist } from './construction.js';
import { cmdLoad, cmdUnload, orderBoard, orderUnload } from './transport.js';
import { cmdLaunch } from './strategic.js';

const LEASH = 200;          // как далеко юнит без приказа преследует цель от своей позиции

// ====================== Команды ======================
export function handleCommand(game, pid, cmd) {
  if (!cmd || !game.players[pid]) return false;
  switch (cmd.type) {
    case 'move': return cmdMove(game, pid, cmd);
    case 'attack': return cmdAttack(game, pid, cmd);
    case 'stop': return cmdStop(game, pid, cmd);
    case 'patrol': return cmdPatrol(game, pid, cmd);
    case 'guard': return cmdGuard(game, pid, cmd);
    case 'build': return cmdBuild(game, pid, cmd);
    case 'unplan': return cmdUnplan(game, pid, cmd);
    case 'assist': return cmdAssist(game, pid, cmd);
    case 'produce': return cmdProduce(game, pid, cmd);
    case 'repeat': { const f = game.get(cmd.id); if (!f || f.owner !== pid || !f.def.builds) return false; f.repeat = !!cmd.on; return true; }
    case 'upgrade': return cmdUpgrade(game, pid, cmd);
    case 'rally': { const f = game.get(cmd.id); if (!f || f.owner !== pid || !f.def.isBuilding) return false; f.rally = cmd.x == null ? null : { x: cmd.x, y: cmd.y }; return true; }
    case 'load': return cmdLoad(game, pid, cmd);
    case 'unload': return cmdUnload(game, pid, cmd);
    case 'sell': return cmdSell(game, pid, cmd);
    case 'launch': return cmdLaunch(game, pid, cmd);
    default: return false;
  }
}

function ownUnits(game, pid, ids) {
  const out = [];
  for (const id of ids || []) {
    const e = game.get(id);
    if (e && e.owner === pid && !e.def.isBuilding && e.carriedBy == null) out.push(e);
  }
  return out;
}

function giveOrder(e, o, queue) {
  if (queue && e.orders.length) { e.orders.push(o); return; }
  e.orders.length = 0;
  e.orders.push(o);
  e.mv = null;
  e.forceTarget = null;
  e.workTarget = null;
}

function cmdMove(game, pid, cmd) {
  // здания: move = точка сбора
  let any = false;
  for (const id of cmd.ids || []) {
    const b = game.get(id);
    if (b && b.owner === pid && b.def.isBuilding && b.def.builds) { b.rally = { x: cmd.x, y: cmd.y }; any = true; }
  }
  const units = ownUnits(game, pid, cmd.ids);
  if (!units.length) return any;
  const slots = formation(game, units, cmd.x, cmd.y);
  for (let i = 0; i < units.length; i++) {
    const s = slots[i];
    giveOrder(units[i], { type: 'move', x: s.x, y: s.y, attackMove: !!cmd.attackMove }, cmd.queue);
  }
  return true;
}

function cmdAttack(game, pid, cmd) {
  const t = game.get(cmd.target);
  if (!t) return false;
  let any = false;
  for (const id of cmd.ids || []) {
    const e = game.get(id);
    if (!e || e.owner !== pid || e.carriedBy != null) continue;
    if (!canAttack(e, t)) continue;
    if (e.def.isBuilding) { e.forceTarget = t.id; any = true; continue; }
    giveOrder(e, { type: 'attack', target: t.id }, cmd.queue);
    any = true;
  }
  return any;
}

function cmdStop(game, pid, cmd) {
  let any = false;
  for (const id of cmd.ids || []) {
    const e = game.get(id);
    if (!e || e.owner !== pid) continue;
    e.orders.length = 0;
    e.mv = null; e.forceTarget = null; e.target = null; e.workTarget = null;
    e.home = { x: e.x, y: e.y };
    e.circle = { x: e.x, y: e.y };
    any = true;
  }
  return any;
}

// Патруль по маршруту: cmd.points = [{x,y}, ...] (или одна точка x,y). Юнит обходит по кругу:
// своя позиция (или конец предыдущего приказа в очереди) → точки маршрута → снова к началу. Строй сохраняется.
function cmdPatrol(game, pid, cmd) {
  const units = ownUnits(game, pid, cmd.ids);
  if (!units.length) return false;
  let pts = Array.isArray(cmd.points) ? cmd.points.filter((p) => p && Number.isFinite(p.x) && Number.isFinite(p.y)).slice(0, 32) : [];
  if (!pts.length && Number.isFinite(cmd.x) && Number.isFinite(cmd.y)) pts = [{ x: cmd.x, y: cmd.y }];
  if (!pts.length) return false;
  const first = pts[0];
  const slots = formation(game, units, first.x, first.y);
  units.forEach((e, i) => {
    const ox = slots[i].x - first.x, oy = slots[i].y - first.y;
    let sx = e.x, sy = e.y;
    if (cmd.queue && e.orders.length) {
      const last = e.orders[e.orders.length - 1];
      if (Number.isFinite(last.x) && Number.isFinite(last.y)) { sx = last.x; sy = last.y; }
    }
    const route = [{ x: sx, y: sy }];
    for (let k = 0; k < pts.length; k++) route.push(k === 0 ? { x: slots[i].x, y: slots[i].y } : snapSlot(game, e, pts[k].x + ox, pts[k].y + oy));
    giveOrder(e, { type: 'patrol', x: route[1].x, y: route[1].y, pts: route, i: 1 }, cmd.queue);
  });
  return true;
}

function cmdGuard(game, pid, cmd) {
  const t = game.get(cmd.target);
  if (!t || game.areEnemies(pid, t.owner)) return false;
  let any = false;
  for (const e of ownUnits(game, pid, cmd.ids)) {
    if (e === t) continue;
    giveOrder(e, { type: 'guard', target: t.id }, cmd.queue);
    any = true;
  }
  return any;
}

// Убрать из очереди строителей ещё не начатую постройку {unit, x, y} (план строительства, «↶» в интерфейсе).
function cmdUnplan(game, pid, cmd) {
  let any = false;
  for (const e of ownUnits(game, pid, cmd.ids)) {
    for (let i = e.orders.length - 1; i >= 0; i--) {
      const o = e.orders[i];
      if (o.type !== 'build' || o.unit !== cmd.unit) continue;
      if (Math.abs(o.x - cmd.x) > 2 || Math.abs(o.y - cmd.y) > 2) continue;
      if (o.siteId && game.get(o.siteId)) continue; // каркас уже стоит — это уже не план
      e.orders.splice(i, 1);
      if (i === 0) { e.mv = null; e.workTarget = null; e.stalled = false; }
      any = true;
      break;
    }
  }
  return any;
}

function cmdAssist(game, pid, cmd) {
  const t = game.get(cmd.target);
  if (!t || game.areEnemies(pid, t.owner)) return false;
  let any = false;
  for (const e of ownUnits(game, pid, cmd.ids)) {
    if (e === t) continue;
    if (e.def.canBuild || (e.def.repairRate && !t.def.isBuilding)) {
      giveOrder(e, { type: 'assist', target: t.id }, cmd.queue);
      any = true;
    } else {
      // боевые юниты: assist = охрана
      giveOrder(e, { type: 'guard', target: t.id }, cmd.queue);
      any = true;
    }
  }
  return any;
}

// ====================== Строй ======================
/** Точки назначения для группы: сетка, развёрнутая по направлению движения. */
export function formation(game, units, x, y) {
  const n = units.length;
  if (n === 1) return [snapSlot(game, units[0], x, y)];
  let cx = 0, cy = 0, rsum = 0;
  for (const u of units) { cx += u.x; cy += u.y; rsum += u.def.radius; }
  cx /= n; cy /= n;
  const spacing = Math.max(18, Math.min(80, (rsum / n) * 2.6));
  let dir = Math.atan2(y - cy, x - cx);
  if (Math.hypot(x - cx, y - cy) < 20) dir = 0;
  const fx = Math.cos(dir), fy = Math.sin(dir), rx = -fy, ry = fx;
  const cols = Math.ceil(Math.sqrt(n * 1.6));
  const rows = Math.ceil(n / cols);
  const slots = [];
  for (let r = 0; r < rows; r++) {
    const inRow = Math.min(cols, n - r * cols);
    for (let c = 0; c < inRow; c++) {
      const lat = (c - (inRow - 1) / 2) * spacing;
      const back = (r - (rows - 1) / 2) * spacing;
      slots.push({ x: x + rx * lat - fx * back, y: y + ry * lat - fy * back });
    }
  }
  // жадное назначение: ближайший свободный юнит к слоту
  const out = new Array(n);
  const free = units.map((u, i) => i);
  for (const s of slots) {
    let bi = 0, bd = Infinity;
    for (let k = 0; k < free.length; k++) {
      const u = units[free[k]];
      const d = (u.x - s.x) ** 2 + (u.y - s.y) ** 2;
      if (d < bd) { bd = d; bi = k; }
    }
    const ui = free.splice(bi, 1)[0];
    out[ui] = snapSlot(game, units[ui], s.x, s.y);
  }
  return out;
}

function snapSlot(game, u, x, y) {
  const map = game.map;
  x = Math.max(4, Math.min(map.width - 4, x));
  y = Math.max(4, Math.min(map.height - 4, y));
  if (u.def._air || walkable(map, u.def.move, x, y)) return { x, y };
  const np = game.pathfinder?.nearestPassable?.(u.def.move, x, y);
  return np ? { x: np.x, y: np.y } : { x, y };
}

// ====================== Исполнение приказов ======================
export function processOrders(game, e, dt) {
  const o = e.orders[0];
  if (!o) { idle(game, e, dt); return; }
  let done = false;
  switch (o.type) {
    case 'move': done = orderMove(game, e, o, dt); break;
    case 'attack': done = orderAttack(game, e, o, dt); break;
    case 'patrol': done = orderPatrol(game, e, o, dt); break;
    case 'guard': done = orderGuard(game, e, o, dt); break;
    case 'build': done = e.def.canBuild ? orderBuild(game, e, o, dt) : true; break;
    case 'assist': done = orderAssist(game, e, o, dt); break;
    case 'board': done = orderBoard(game, e, o, dt); break;
    case 'unload': done = orderUnload(game, e, o, dt); break;
    default: done = true;
  }
  if (done && e.orders[0] === o) {
    e.orders.shift();
    e.forceTarget = null;
    e.workTarget = null;
    if (o.auto && o.leash && e.retaliateFrom && !e.orders.length) {
      // ответное преследование завершено — возвращаемся на позицию
      e.home = e.retaliateFrom;
      e.retaliateFrom = null;
      if (!e.def._plane) setGoal(e, e.home.x, e.home.y, 10);
      return;
    }
    if (!e.orders.length) {
      e.home = { x: e.x, y: e.y };
      if (!e.mv) e.circle = e.circle || { x: e.x, y: e.y };
    }
  }
}

/** Вступить в бой по ходу attackMove/патруля. true — идёт бой (движение к точке приостановлено). */
function engageOnTheWay(game, e, o) {
  if (!e.def.weapons.length) return false;
  const t = e.target ? game.get(e.target) : null;
  if (!t || !validTarget(game, e, t)) { o.engaging = false; return false; }
  const r = rangeAgainst(e, t);
  if (!r) return false;
  o.engaging = true;
  if (o.mvObj && e.mv === o.mvObj) e.mv = null;   // путь к точке сохраняем отдельно
  if (e.def._plane) { retarget(e, t.x, t.y, 0); e.mv.pass = true; return true; }
  if (rangeTo(e, t) > r * 0.92) retarget(e, t.x, t.y, r * 0.85);
  else clearGoal(e);
  return true;
}

/** Продолжить движение по сохранённому пути (после боя). */
function resumeMove(e, mv) {
  if (!mv || mv.arrived || mv.failed) return;
  if (mv.path && mv.path.length > 1) {
    let bi = mv.pi, bd = Infinity;
    for (let i = mv.pi; i < mv.path.length; i++) {
      const p = mv.path[i];
      const d = (p.x - e.x) ** 2 + (p.y - e.y) ** 2;
      if (d < bd) { bd = d; bi = i; }
    }
    mv.pi = bi;
  }
  mv.checkT = 0; mv.lastD = Infinity; mv.fails = 0;
  e.mv = mv;
}

/** Движение к точке (с боем по пути для attackMove). true — завершено. */
function moveLeg(game, e, o, x, y, r) {
  if (o.attackMove !== false && o.fight && engageOnTheWay(game, e, o)) { o.paused = true; return false; }
  if (!o.mvObj) { e.mv = null; o.mvObj = setGoal(e, x, y, r); return false; }
  if (o.paused) { o.paused = false; if (e.mv !== o.mvObj) resumeMove(e, o.mvObj); }
  const mv = o.mvObj;
  if (mv.arrived || mv.failed) return true;
  if (e.mv !== mv) resumeMove(e, mv);
  return !e.mv;
}

function orderMove(game, e, o, dt) {
  o.fight = !!o.attackMove;
  return moveLeg(game, e, o, o.x, o.y, o.r ?? Math.max(6, e.def.radius * 0.6));
}

function orderAttack(game, e, o, dt) {
  const t = game.get(o.target);
  if (!t || !game.areEnemies(e.owner, t.owner) || t.carriedBy != null) return true;
  if (!canSee(game, e.team, t)) {
    // цель скрылась — дойти до последней известной точки
    if (!o.lost) { o.lost = true; setGoal(e, o.lx ?? t.x, o.ly ?? t.y, 30); }
    return !e.mv;
  }
  o.lost = false; o.lx = t.x; o.ly = t.y;
  e.forceTarget = t.id;
  const r = rangeAgainst(e, t);
  if (!r) return true;
  const d = e.def;
  if (d._plane) {
    // заход над целью (бомбардировщик) или преследование (перехватчик)
    retarget(e, t.x, t.y, 0);
    e.mv.pass = true;
    return false;
  }
  const dist = Math.hypot(t.x - e.x, t.y - e.y);
  const minR = Math.max(0, ...d.weapons.filter((w) => w._mask & t.def._layerBit).map((w) => w.minRange || 0));
  if (minR && dist < minR + 10) {
    // слишком близко для артиллерии — отъехать
    const a = Math.atan2(e.y - t.y, e.x - t.x);
    setGoal(e, e.x + Math.cos(a) * (minR - dist + 50), e.y + Math.sin(a) * (minR - dist + 50), 10);
    return false;
  }
  if (rangeTo(e, t) > r * 0.92) retarget(e, t.x, t.y, Math.max(8, r * 0.8));
  else if (e.mv && !e.mv.away) clearGoal(e);
  return false;
}

function orderPatrol(game, e, o, dt) {
  o.fight = true;
  if (!o.pts) o.pts = [{ x: o.ax ?? e.x, y: o.ay ?? e.y }, { x: o.x, y: o.y }]; // старый формат (одна точка)
  const n = o.pts.length;
  if (n < 2) return true;
  if (!(o.i >= 0 && o.i < n)) o.i = 1;
  const p = o.pts[o.i];
  if (moveLeg(game, e, o, p.x, p.y, 12)) {
    // точка недостижима (mv.failed) — всё равно идём к следующей, но не зацикливаемся в один тик
    o.i = (o.i + 1) % n; o.mvObj = null;
    o.x = o.pts[o.i].x; o.y = o.pts[o.i].y;
  }
  return false;
}

function orderGuard(game, e, o, dt) {
  const t = game.get(o.target);
  if (!t || game.areEnemies(e.owner, t.owner)) return true;
  // охраняемого атакуют — бьём атакующего
  if (t.lastAttacker && game.time - t.lastDamagedAt < 3) {
    const a = game.get(t.lastAttacker);
    if (a && validTarget(game, e, a) && canAttack(e, a) && Math.hypot(a.x - t.x, a.y - t.y) < LEASH + rangeAgainst(e, a)) {
      e.forceTarget = a.id;
      const r = rangeAgainst(e, a);
      if (e.def._plane) { retarget(e, a.x, a.y, 0); e.mv.pass = true; }
      else if (rangeTo(e, a) > r * 0.92) retarget(e, a.x, a.y, r * 0.8);
      else clearGoal(e);
      return false;
    }
  }
  e.forceTarget = null;
  if (engageOnTheWay(game, e, o)) {
    const tt = game.get(e.target);
    if (tt && Math.hypot(tt.x - t.x, tt.y - t.y) < LEASH + e.def._maxRange) return false;
  }
  const follow = (t.def.isBuilding ? t.def.radius : t.def.radius) + e.def.radius + 24;
  const d = Math.hypot(t.x - e.x, t.y - e.y);
  if (d > follow + 30) retarget(e, t.x, t.y, follow);
  else if (e.mv && d <= follow && !e.def._plane) clearGoal(e);
  if (e.def._plane && !e.mv) e.circle = { x: t.x, y: t.y };
  return false;
}

// ====================== Без приказа ======================
function idle(game, e, dt) {
  const d = e.def;
  if (!e.home) e.home = { x: e.x, y: e.y };
  if (d.canBuild && ((game.tick + e.id) % 30) === 0) { if (autoRepair(game, e)) return; }

  // ответный огонь / отход при обстреле
  const hurt = e.lastAttacker && game.time - e.lastDamagedAt < 0.5;
  if (hurt && game.time >= (e.reactUntil || 0)) {
    const a = game.get(e.lastAttacker);
    e.reactUntil = game.time + 2;
    if (a && d.weapons.length && canAttack(e, a) && validTarget(game, e, a)) {
      // можем ответить: если цель вне досягаемости — идём на сближение (с увеличенным поводком)
      if (rangeTo(e, a) > rangeAgainst(e, a)) {
        e.orders.push({ type: 'attack', target: a.id, auto: true, leash: true });
        e.retaliateFrom = { x: e.x, y: e.y };
        return;
      }
    } else if (a && d.speed > 0) {
      // ответить нечем — отходим от атакующего
      const ang = Math.atan2(e.y - a.y, e.x - a.x);
      const dist = 140;
      let tx = e.x + Math.cos(ang) * dist, ty = e.y + Math.sin(ang) * dist;
      if (!d._air && !walkable(game.map, d.move, tx, ty)) {
        const np = game.pathfinder?.nearestPassable?.(d.move, tx, ty);
        if (np) { tx = np.x; ty = np.y; }
      }
      setGoal(e, tx, ty, 10);
      e.home = { x: tx, y: ty };
      if (d._plane) e.circle = { x: tx, y: ty };
      return;
    }
  }

  // охрана позиции: преследуем цель недалеко от дома и возвращаемся
  if (d.weapons.length && d.speed > 0) {
    const t = e.target ? game.get(e.target) : null;
    if (t && validTarget(game, e, t)) {
      const r = rangeAgainst(e, t);
      const homeD = Math.hypot(t.x - e.home.x, t.y - e.home.y);
      if (r && homeD < r + LEASH) {
        if (d._plane) { retarget(e, t.x, t.y, 0); e.mv.pass = true; return; }
        if (rangeTo(e, t) > r * 0.95) retarget(e, t.x, t.y, r * 0.85);
        else if (e.mv) clearGoal(e);
        return;
      }
    }
  }
  if (d._plane) {
    if (e.mv && e.mv.pass) clearGoal(e);
    return;
  }
  if (!e.mv && d.speed > 0) {
    const hd = Math.hypot(e.x - e.home.x, e.y - e.home.y);
    if (hd > 40) setGoal(e, e.home.x, e.home.y, 10);
  }
}

/** Строители без приказа чинят повреждённые свои здания/юниты поблизости. */
function autoRepair(game, e) {
  const list = game.query(e.x, e.y, 140, (o) => o !== e && o.owner === e.owner && !o.dead && o.carriedBy == null &&
    (o.def.isBuilding ? (o.built >= 1 && o.hp < o.def.hp * 0.98) : (e.def.repairRate >= 20 && o.hp < o.def.hp * 0.9 && !o.def._air)));
  if (!list.length) return false;
  let best = list[0];
  for (const o of list) if (o.hp / o.def.hp < best.hp / best.def.hp) best = o;
  e.orders.push({ type: 'assist', target: best.id, auto: true });
  return true;
}

/** Ответное преследование (auto attack) не должно уводить далеко от дома. */
export function checkLeash(game, e) {
  const o = e.orders[0];
  if (!o || !o.leash || !e.retaliateFrom) return;
  const d = Math.hypot(e.x - e.retaliateFrom.x, e.y - e.retaliateFrom.y);
  if (d > LEASH * 2.5) {
    e.orders.shift();
    e.forceTarget = null;
    setGoal(e, e.retaliateFrom.x, e.retaliateFrom.y, 10);
    e.home = e.retaliateFrom;
  }
}

export { scanTargets };
