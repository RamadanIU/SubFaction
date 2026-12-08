// Движение: следование по пути, повороты, ускорение, расталкивание, столкновения со зданиями,
// авиация (вертолёты зависают, самолёты кружат и делают заходы).
import { TILE } from '../core/constants.js';
import { normAngle, turnToward, clamp } from '../core/util.js';
import { plane, walkable, occupiedAt, SURFACE, AIR } from './common.js';

const PATH_BUDGET_PER_TICK = 36;
const _near = [];

// Детерминированный бюджет поиска путей: считаем работу в раскрытых узлах A* (не в миллисекундах),
// чтобы один и тот же seed давал один и тот же исход при любой загрузке CPU.
const PATH_WORK_PER_TICK = 60000;
function pathWork(pf, map) { const st = pf?.stats; return st ? (st.expanded || 0) + (st.flowBuilds || 0) * map.w * map.h : 0; }
export function resetMoveBudget(game) { game.sim.pathBudget = PATH_BUDGET_PER_TICK; game.sim.pathMs = 0; }

/** Поставить цель движения. r — радиус прибытия. opts: {pass: true} — самолётный заход над точкой. */
export function setGoal(e, x, y, r = null, opts = null) {
  const mv = e.mv;
  if (mv && Math.abs(mv.x - x) < 1 && Math.abs(mv.y - y) < 1) { if (r != null) mv.r = r; return mv; }
  e.mv = {
    x, y, r: r ?? Math.max(6, (e.def.radius || 8) * 0.6), path: null, pi: 0,
    fails: 0, checkT: 0, lastD: Infinity, failed: false, arrived: false, pass: !!opts?.pass,
  };
  return e.mv;
}

/** Обновить точку цели без сброса пути, если смещение невелико (преследование). */
export function retarget(e, x, y, r) {
  const mv = e.mv;
  if (!mv || mv.failed) return setGoal(e, x, y, r);
  const dx = mv.x - x, dy = mv.y - y;
  mv.r = r;
  const far = Math.max(40, 0.35 * Math.hypot(x - e.x, y - e.y));
  if (dx * dx + dy * dy > far * far) { mv.x = x; mv.y = y; mv.path = null; mv.fails = 0; }
  else if (mv.path && mv.path.length) { mv.x = x; mv.y = y; const last = mv.path[mv.path.length - 1]; last.x = x; last.y = y; }
  return mv;
}

export function clearGoal(e) { e.mv = null; }

function requestPath(game, e, mv) {
  const S = game.sim;
  if (S.pathBudget <= 0) return false;
  if (S.pathMs > PATH_WORK_PER_TICK && S.pathBudget < PATH_BUDGET_PER_TICK - 2) return false;
  S.pathBudget--;
  const move = e.def.move;
  let tx = mv.x, ty = mv.y;
  const map = game.map;
  tx = clamp(tx, 2, map.width - 2); ty = clamp(ty, 2, map.height - 2);
  const pf = game.pathfinder;
  if (!walkable(map, move, tx, ty) && pf?.nearestPassable) {
    const np = pf.nearestPassable(move, tx, ty);
    if (np) { tx = np.x; ty = np.y; }
  }
  let path = null;
  // короткий прямой отрезок без препятствий — без A*
  const dd = Math.hypot(tx - e.x, ty - e.y);
  if (move === 'air' || (dd < 360 && pf?.lineClear && pf.lineClear(move, e.x, e.y, tx, ty, Math.min(8, e.def.radius * 0.6)))) {
    S.pathBudget++;
    path = [{ x: tx, y: ty }];
  } else {
    const w0 = pathWork(pf, map);
    try { path = pf.findPath(move, e.x, e.y, tx, ty, { radius: e.def.radius }); } catch (err) { path = null; }
    S.pathMs += pathWork(pf, map) - w0;
  }
  if (path && path.length) {
    mv.path = path.map((p) => ({ x: p.x, y: p.y }));
    // последний узел — точная точка цели (если она проходима)
    const last = mv.path[mv.path.length - 1];
    if (Math.abs(last.x - tx) < TILE * 1.5 && Math.abs(last.y - ty) < TILE * 1.5) { last.x = tx; last.y = ty; }
    mv.noPath = false;
  } else {
    mv.path = [{ x: tx, y: ty }];
    mv.noPath = true;
  }
  mv.pi = 0;
  mv.lastD = Infinity;
  mv.checkT = 0;
  return true;
}

export function updateMovement(game, e, dt) {
  const d = e.def;
  if (d._air) return moveAir(game, e, dt);
  return moveSurface(game, e, dt);
}

function moveSurface(game, e, dt) {
  const d = e.def, map = game.map;
  const mv = e.mv;
  let want = 0, wantAng = e.angle;
  if (mv) {
    if (!mv.path) requestPath(game, e, mv);
    if (mv.path) {
      let wp = mv.path[mv.pi];
      let dx = wp.x - e.x, dy = wp.y - e.y, dd = Math.hypot(dx, dy);
      const final = mv.pi >= mv.path.length - 1;
      const fdx = mv.x - e.x, fdy = mv.y - e.y, fd = Math.hypot(fdx, fdy);
      if (fd <= mv.r) { arrive(e); }
      else if (!final && dd < Math.max(10, d.radius)) {
        mv.pi++; mv.lastD = Infinity;
        wp = mv.path[mv.pi]; dx = wp.x - e.x; dy = wp.y - e.y; dd = Math.hypot(dx, dy);
      } else if (final && dd < 3) { arrive(e); }
      if (e.mv) {
        wantAng = Math.atan2(dy, dx);
        want = d.speed;
        if (final) want = Math.min(want, dd * 2 + 8);
        // проверка застревания
        mv.checkT += dt;
        if (mv.checkT >= 0.8) {
          const progress = mv.lastD - dd;
          mv.lastD = dd;
          mv.checkT = 0;
          if (progress < d.speed * 0.08) {
            mv.fails++;
            if (fd < mv.r + 30 + d.radius * 2 && mv.fails >= 2) arrive(e);
            else if (mv.fails >= 7) { mv.failed = true; e.mv = null; }
            else if (mv.fails % 2 === 0) mv.path = null; // перезапрос пути
          } else if (mv.fails > 0 && progress > d.speed * 0.3) mv.fails = Math.max(0, mv.fails - 1);
        }
      }
    }
  } else if (e.faceAngle != null) wantAng = e.faceAngle;

  // поворот
  const prevAng = e.angle;
  e.angle = turnToward(e.angle, wantAng, d.turnRate * dt);
  const diff = Math.abs(normAngle(wantAng - e.angle));
  const hover = d.move === 'hover';
  if (want > 0) {
    if (diff > 1.1) want = hover ? want * 0.25 : 0;      // разворот на месте
    else want *= Math.max(0.15, Math.cos(diff));
  }
  const acc = d.accel * dt;
  if (e.spd < want) e.spd = Math.min(want, e.spd + acc);
  else e.spd = Math.max(want, e.spd - acc * 2);

  let mx = Math.cos(e.angle) * e.spd * dt, my = Math.sin(e.angle) * e.spd * dt;
  e.vx = mx / dt; e.vy = my / dt;

  // расталкивание (каждый второй тик, удвоенной силой)
  if (((game.tick + e.id) & 1) === 0) {
    const [px, py] = separation(game, e);
    mx += px; my += py;
  }

  // столкновения с местностью и зданиями
  const move = d.move;
  const curOk = walkable(map, move, e.x, e.y);
  if (!curOk) {
    // застряли внутри здания/на непроходимой клетке — выталкиваемся
    escape(game, e, dt);
    return;
  }
  const nx = e.x + mx, ny = e.y + my;
  const lookR = Math.min(d.radius * 0.7, 8);
  const ca = Math.cos(e.angle), sa = Math.sin(e.angle);
  const okFull = walkable(map, move, nx, ny) && (e.spd < 1 || walkable(map, move, nx + ca * lookR, ny + sa * lookR));
  if (okFull) { e.x = nx; e.y = ny; }
  else if (walkable(map, move, nx, e.y) && Math.abs(mx) > 0.01) { e.x = nx; e.spd *= 0.8; }
  else if (walkable(map, move, e.x, ny) && Math.abs(my) > 0.01) { e.y = ny; e.spd *= 0.8; }
  else e.spd *= 0.3;
  e.x = clamp(e.x, 1, map.width - 1); e.y = clamp(e.y, 1, map.height - 1);
  const moved = Math.hypot(mx, my);
  e.moveDist += moved;
  e.turning = Math.abs(normAngle(e.angle - prevAng)) > 1e-4;
}

function arrive(e) {
  if (!e.mv) return;
  e.mv.arrived = true;
  e.lastArrived = e.mv;
  e.mv = null;
}

/** Вытолкнуть юнит с непроходимой клетки/из здания. */
function escape(game, e, dt) {
  const map = game.map;
  let tx = null, ty = null;
  if (occupiedAt(map, e.x, e.y)) {
    const tId = map.occupied[Math.floor(e.y / TILE) * map.w + Math.floor(e.x / TILE)];
    const b = game.entities.get(tId);
    if (b) {
      let dx = e.x - b.x, dy = e.y - b.y;
      if (Math.abs(dx) < 0.1 && Math.abs(dy) < 0.1) dy = 1;
      const l = Math.hypot(dx, dy);
      e.x += (dx / l) * 60 * dt; e.y += (dy / l) * 60 * dt;
      return;
    }
  }
  const np = game.pathfinder?.nearestPassable?.(e.def.move, e.x, e.y);
  if (np && (Math.abs(np.x - e.x) > 0.5 || Math.abs(np.y - e.y) > 0.5)) { tx = np.x; ty = np.y; }
  if (tx != null) {
    const dx = tx - e.x, dy = ty - e.y, l = Math.hypot(dx, dy);
    const step = Math.min(l, 60 * dt);
    e.x += (dx / l) * step; e.y += (dy / l) * step;
  } else {
    // запасной вариант: позволить двигаться как обычно
    e.x += Math.cos(e.angle) * e.spd * dt; e.y += Math.sin(e.angle) * e.spd * dt;
  }
}

/** Вектор расталкивания от соседей своей «плоскости». */
function separation(game, e) {
  const d = e.def;
  const r = d.radius;
  const pl = plane(d);
  _near.length = 0;
  game.spatial.query(e.x, e.y, r + 2, null, _near);
  let px = 0, py = 0;
  const idle = !e.mv;
  for (let i = 0; i < _near.length; i++) {
    const o = _near[i];
    if (o === e || o.def.isBuilding || o.carriedBy != null) continue;
    if (plane(o.def) !== pl) continue;
    let dx = e.x - o.x, dy = e.y - o.y;
    let dd = dx * dx + dy * dy;
    const minD = r + o.def.radius + (pl === AIR ? 4 : 1);
    if (dd >= minD * minD) continue;
    if (dd < 0.0001) { dx = ((e.id * 7919) % 13) - 6; dy = ((e.id * 104729) % 11) - 5; dd = dx * dx + dy * dy || 1; }
    const dist = Math.sqrt(dd);
    const overlap = minD - dist;
    // тяжёлые сдвигаются меньше; стоящие уступают движущимся
    let w = o.def._mass / (o.def._mass + d._mass);
    if (idle && o.mv) w = Math.min(1, w * 1.6);
    else if (!idle && !o.mv) w *= 0.5;
    const f = Math.min(overlap, 4) * w * (pl === AIR ? 0.3 : 0.9);
    px += (dx / dist) * f; py += (dy / dist) * f;
  }
  return [px, py];
}

// ---------------- Авиация ----------------
function moveAir(game, e, dt) {
  const d = e.def, map = game.map;
  if (e.alt < 1) e.alt = Math.min(1, e.alt + dt * 0.6);
  if (d._plane) movePlane(game, e, dt);
  else moveHeli(game, e, dt);
  e.x = clamp(e.x, 4, map.width - 4); e.y = clamp(e.y, 4, map.height - 4);
}

function moveHeli(game, e, dt) {
  const d = e.def;
  const mv = e.mv;
  let wvx = 0, wvy = 0;
  if (mv) {
    const dx = mv.x - e.x, dy = mv.y - e.y, dd = Math.hypot(dx, dy);
    if (dd <= mv.r) arrive(e);
    else {
      const sp = Math.min(d.speed, dd * 1.5 + 5) * (e.alt < 0.5 ? 0.4 : 1);
      wvx = (dx / dd) * sp; wvy = (dy / dd) * sp;
    }
  }
  // плавное изменение скорости
  const dvx = wvx - e.vx, dvy = wvy - e.vy, dv = Math.hypot(dvx, dvy);
  const maxDv = d.accel * dt;
  if (dv > maxDv) { e.vx += (dvx / dv) * maxDv; e.vy += (dvy / dv) * maxDv; }
  else { e.vx = wvx; e.vy = wvy; }
  let mx = e.vx * dt, my = e.vy * dt;
  if (((game.tick + e.id) & 1) === 0) { const [px, py] = separation(game, e); mx += px; my += py; }
  e.x += mx; e.y += my;
  e.spd = Math.hypot(e.vx, e.vy);
  const wantAng = e.spd > d.speed * 0.3 ? Math.atan2(e.vy, e.vx) : (e.faceAngle ?? e.angle);
  e.angle = turnToward(e.angle, wantAng, d.turnRate * dt);
  e.moveDist += e.spd * dt;
}

function movePlane(game, e, dt) {
  const d = e.def;
  const mv = e.mv;
  let tx, ty, steer = true;
  const cruise = d.speed;
  if (e.runUntil > game.time) steer = false;            // проход над целью по прямой
  if (mv) {
    tx = mv.x; ty = mv.y;
    const dd = Math.hypot(tx - e.x, ty - e.y);
    if (mv.pass) {
      if (dd < 28 && steer) { e.runUntil = game.time + 0.9 + 60 / d.turnRate / d.speed; steer = false; }
    } else if (dd <= Math.max(mv.r, 36)) {
      e.circle = { x: mv.x, y: mv.y };
      arrive(e);
    }
  }
  if (!e.mv) {
    const c = e.circle || e.home || { x: e.x, y: e.y };
    const R = 50 + d.speed / Math.max(0.5, d.turnRate);
    const phi = Math.atan2(e.y - c.y, e.x - c.x);
    const dist = Math.hypot(e.x - c.x, e.y - c.y);
    const lead = dist > R * 1.6 ? 0 : 0.55;
    tx = c.x + Math.cos(phi + lead) * R; ty = c.y + Math.sin(phi + lead) * R;
    if (dist > R * 1.6) { tx = c.x; ty = c.y; }
  }
  if (steer) {
    const wantAng = Math.atan2(ty - e.y, tx - e.x);
    e.angle = turnToward(e.angle, wantAng, d.turnRate * dt);
  }
  const want = e.alt < 1 ? cruise * (0.4 + 0.6 * e.alt) : cruise;
  if (e.spd < want) e.spd = Math.min(want, e.spd + d.accel * dt);
  else e.spd = Math.max(want, e.spd - d.accel * dt);
  e.vx = Math.cos(e.angle) * e.spd; e.vy = Math.sin(e.angle) * e.spd;
  e.x += e.vx * dt; e.y += e.vy * dt;
  // самолёты слегка расходятся, чтобы не слипаться
  if (((game.tick + e.id) % 4) === 0) { const [px, py] = separation(game, e); e.x += px; e.y += py; }
  e.moveDist += e.spd * dt;
}
