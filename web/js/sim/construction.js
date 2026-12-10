// Строительство: размещение каркаса, постепенная оплата, помощь (assist), ремонт, продажа, улучшение.
import { TILE } from '../core/constants.js';
import { UNITS } from '../data/units.js';
import { requirementsMet, walkable, notifyError, notifyPlayer, edgeDist, addEffect, footprintRect } from './common.js';
import { setGoal, clearGoal, retarget } from './movement.js';

/** Может ли игрок pid строить здание unitKey (требования + наличие строителя с таким умением). */
export function canConstruct(game, pid, unitKey) {
  const def = UNITS[unitKey];
  if (!def || !def.isBuilding) return false;
  if (!requirementsMet(game, pid, def)) return false;
  for (const e of game.list) {
    if (!e.dead && e.owner === pid && e.def.canBuild && e.def.constructs?.includes(unitKey)) return true;
  }
  return false;
}

/** Найти месторождение рядом с точкой (свободное). */
export function findPool(game, x, y, maxD = TILE * 2.5, freeOnly = true) {
  let best = null, bd = maxD;
  for (const p of game.map.pools) {
    if (freeOnly && p.extractor) { const ex = game.get(p.extractor); if (ex) continue; p.extractor = null; }
    const d = Math.hypot(p.x - x, p.y - y);
    if (d < bd) { bd = d; best = p; }
  }
  return best;
}

/** Нормализовать точку постройки (снап по сетке/месторождению). */
export function snapPlacement(game, def, x, y) {
  if (def.placement === 'pool') {
    const p = findPool(game, x, y, TILE * 3, false);
    if (p) return game.map.snapBuilding(def, p.x, p.y);
  }
  return game.map.snapBuilding(def, x, y);
}

/** Можно ли поставить здание (местность, занятость, месторождение). */
export function canPlaceAt(game, def, x, y) {
  const map = game.map;
  if (!map.canPlace(def, x, y)) return false;
  if (def.placement === 'pool') {
    const p = findPool(game, x, y, TILE * 1.5, true);
    if (!p) return false;
  }
  return true;
}

/** Поиск свободного места для здания рядом с точкой (для ИИ). */
export function findBuildSpot(game, pid, unitKey, nx, ny, maxR = 600) {
  const def = UNITS[unitKey];
  if (!def) return null;
  if (def.placement === 'pool') {
    let best = null, bd = maxR;
    for (const p of game.map.pools) {
      if (p.extractor && game.get(p.extractor)) continue;
      const d = Math.hypot(p.x - nx, p.y - ny);
      if (d >= bd) continue;
      const s = game.map.snapBuilding(def, p.x, p.y);
      if (!canPlaceAt(game, def, s.x, s.y)) continue;
      bd = d; best = s;
    }
    return best;
  }
  const step = TILE * Math.max(1, Math.ceil((def.footprint[0] + 1) / 2));
  for (let r = 0; r <= maxR; r += step) {
    const n = r === 0 ? 1 : Math.ceil((2 * Math.PI * r) / step);
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2;
      const s = game.map.snapBuilding(def, nx + Math.cos(a) * r, ny + Math.sin(a) * r);
      if (!canPlaceAt(game, def, s.x, s.y)) continue;
      // зазор вокруг здания, чтобы не замуровать проезды (кроме турелей)
      if (def.footprint[0] >= 3 && !hasClearance(game, def, s.x, s.y)) continue;
      return s;
    }
  }
  return null;
}

function hasClearance(game, def, x, y) {
  const map = game.map;
  const r = footprintRect(map, def, x, y);
  for (let ty = r.ty - 1; ty <= r.ty + r.fh; ty++) for (let tx = r.tx - 1; tx <= r.tx + r.fw; tx++) {
    if (tx < 0 || ty < 0 || tx >= map.w || ty >= map.h) continue;
    if (map.occupied[ty * map.w + tx]) return false;
  }
  return true;
}

/** Расстояние от точки до прямоугольника здания def с центром (x,y). */
function rectDist(def, cx, cy, x, y) {
  const hw = def.footprint[0] * TILE / 2, hh = def.footprint[1] * TILE / 2;
  const dx = Math.max(0, Math.abs(x - cx) - hw), dy = Math.max(0, Math.abs(y - cy) - hh);
  return Math.hypot(dx, dy);
}

/** Точка подъезда к зданию (ближайшая к строителю проходимая точка у периметра). */
function approachPoint(game, e, def, cx, cy) {
  const hw = def.footprint[0] * TILE / 2, hh = def.footprint[1] * TILE / 2;
  const off = e.def.radius + Math.min(14, e.def.buildRange * 0.4);
  // ближайшая точка периметра
  let px = Math.max(cx - hw, Math.min(cx + hw, e.x));
  let py = Math.max(cy - hh, Math.min(cy + hh, e.y));
  const dx = px - cx, dy = py - cy;
  if (Math.abs(dx) / hw > Math.abs(dy) / hh) px = cx + Math.sign(dx || 1) * (hw + off);
  else py = cy + Math.sign(dy || 1) * (hh + off);
  if (walkable(game.map, e.def.move, px, py)) return { x: px, y: py };
  // перебор точек вокруг
  let best = null, bd = Infinity;
  for (let k = 0; k < 24; k++) {
    const a = (k / 24) * Math.PI * 2;
    const cxx = Math.cos(a), cyy = Math.sin(a);
    const s = Math.min((hw + off) / Math.max(1e-6, Math.abs(cxx)), (hh + off) / Math.max(1e-6, Math.abs(cyy)));
    const qx = cx + cxx * s, qy = cy + cyy * s;
    if (!walkable(game.map, e.def.move, qx, qy)) continue;
    const d = Math.hypot(qx - e.x, qy - e.y);
    if (d < bd) { bd = d; best = { x: qx, y: qy }; }
  }
  if (best) return best;
  return game.pathfinder?.nearestPassable?.(e.def.move, cx, cy + hh + off) || { x: cx, y: cy + hh + off };
}

export function cmdBuild(game, pid, cmd) {
  const def = UNITS[cmd.unit];
  if (!def || !def.isBuilding) return false;
  const builders = (cmd.ids || []).map((id) => game.get(id))
    .filter((e) => e && e.owner === pid && e.def.canBuild && e.def.constructs?.includes(cmd.unit) && e.carriedBy == null);
  if (!builders.length) return false;
  if (!requirementsMet(game, pid, def)) { notifyError(game, pid, 'Не выполнены требования для постройки'); return false; }
  const s = snapPlacement(game, def, cmd.x, cmd.y);
  // существующий каркас того же типа — помогаем
  const existing = siteAt(game, pid, cmd.unit, s.x, s.y);
  if (!existing && !canPlaceAt(game, def, s.x, s.y)) { notifyError(game, pid, 'Здесь строить нельзя'); return false; }
  if (!existing && game.players[pid].credits < 1) notifyError(game, pid, 'Недостаточно кредитов');
  for (const b of builders) {
    const o = existing ? { type: 'assist', target: existing.id } : { type: 'build', unit: cmd.unit, x: s.x, y: s.y, siteId: null };
    if (cmd.queue) b.orders.push(o);
    else { b.orders.length = 0; b.orders.push(o); b.mv = null; b.forceTarget = null; }
  }
  return true;
}

function siteAt(game, pid, type, x, y) {
  for (const e of game.query(x, y, 4)) {
    if (e.owner === pid && e.type === type && e.built < 1 && Math.abs(e.x - x) < 2 && Math.abs(e.y - y) < 2) return e;
  }
  return null;
}

/** Обработка приказа build для строителя. true — приказ завершён. */
export function orderBuild(game, e, o, dt) {
  const def = UNITS[o.unit];
  let site = o.siteId ? game.get(o.siteId) : null;
  if (o.siteId && !site) return true;                    // каркас уничтожен/продан
  if (site && site.built >= 1) { e.workTarget = null; return true; }
  const dist = rectDist(def, o.x, o.y, e.x, e.y);
  if (dist > e.def.buildRange) {
    if (!e.mv) {
      if ((o.tries || 0) >= 4) { notifyError(game, e.owner, 'Строитель не может добраться до места постройки'); return true; }
      o.tries = (o.tries || 0) + 1;
      const ap = approachPoint(game, e, def, o.x, o.y);
      setGoal(e, ap.x, ap.y, 4);
    }
    return false;
  }
  clearGoal(e);
  e.faceAngle = Math.atan2(o.y - e.y, o.x - e.x);
  if (!site) {
    // кто-то уже поставил здесь каркас?
    site = siteAt(game, e.owner, o.unit, o.x, o.y);
    if (!site) {
      if (!canPlaceAt(game, def, o.x, o.y)) { notifyError(game, e.owner, 'Место постройки занято'); return true; }
      if (!requirementsMet(game, e.owner, def)) { notifyError(game, e.owner, 'Не выполнены требования для постройки'); return true; }
      if (game.players[e.owner].credits <= 0) { e.stalled = true; return false; } // ждём денег, место не занимаем
      site = game.spawn(o.unit, e.owner, o.x, o.y, { built: 0 });
      addEffect(game, 'build', site.x, site.y, site.def.radius / 20);
    }
    o.siteId = site.id;
  }
  constructStep(game, e, site, dt);
  return site.built >= 1;
}

/** Один тик вклада строителя в каркас. */
export function constructStep(game, b, site, dt) {
  const def = site.def;
  const rate = (b.def.buildRate || 1) * dt / Math.max(0.1, def.buildTime);
  const dp = Math.min(rate, 1 - site.built);
  const cost = def.cost * dp;
  b.workTarget = site.id; b.workAt = game.time;
  if (cost > 0 && !game.spend(site.owner, cost)) { b.stalled = true; return false; }
  b.stalled = false;
  site.built += dp;
  site.invested += cost;
  site.hp = Math.min(def.hp, site.hp + def.hp * dp * 0.98);
  if (site.built >= 1 - 1e-6) finishConstruction(game, site);
  return true;
}

export function finishConstruction(game, site) {
  if (site.built >= 1 && site._done) return;
  site.built = 1;
  site._done = true;
  const S = game.sim;
  const bc = S.buildingCounts[site.owner] || (S.buildingCounts[site.owner] = {});
  bc[site.type] = (bc[site.type] || 0) + 1;
  game.emit('constructed', site);
  notifyPlayer(game, site.owner, `Строительство завершено: ${site.def.name}`, 'done', { x: site.x, y: site.y });
}

/** Приказ assist: помочь достроить, ускорить улучшение или отремонтировать. */
export function orderAssist(game, e, o, dt) {
  let t = game.get(o.target);
  if (!t || game.areEnemies(e.owner, t.owner)) return true;
  // помощь другому строителю — переключаемся на его каркас
  if (!t.def.isBuilding && t.def.canBuild && t.orders[0]?.type === 'build') {
    const so = t.orders[0];
    if (so.siteId && game.get(so.siteId)) t = game.get(so.siteId);
    else {
      // каркаса ещё нет — идём вместе к месту
      if (rectDist(UNITS[so.unit], so.x, so.y, e.x, e.y) > e.def.buildRange) setGoal(e, so.x, so.y + UNITS[so.unit].footprint[1] * TILE / 2 + 14, 20);
      else clearGoal(e);
      return false;
    }
  }
  const needBuild = t.built < 1;
  const needUp = !!t.upgrading;
  const needRepair = !needBuild && t.hp < t.def.hp - 0.01;
  if (!needBuild && !needUp && !needRepair) { e.workTarget = null; return true; }
  if (t.carriedBy != null) return true;
  const dist = edgeDist(t, e.x, e.y);
  const reach = e.def.buildRange + (t.def.isBuilding ? 0 : 6);
  if (dist > reach) {
    if (t.def.isBuilding) {
      if (!e.mv) {
        if ((o.tries || 0) >= 4) return true;
        o.tries = (o.tries || 0) + 1;
        const ap = approachPoint(game, e, t.def, t.x, t.y);
        setGoal(e, ap.x, ap.y, 4);
      }
    } else retarget(e, t.x, t.y, reach * 0.7 + t.def.radius);
    return false;
  }
  clearGoal(e);
  e.faceAngle = Math.atan2(t.y - e.y, t.x - e.x);
  if (needBuild) constructStep(game, e, t, dt);
  else if (needUp) upgradeStep(game, t, dt, (e.def.buildRate || 1) * 0.5, e);
  else repairStep(game, e, t, dt);
  return false;
}

export function repairStep(game, b, t, dt) {
  const base = Math.max(b.def.repairRate || 10, (t.def.hp / Math.max(1, t.def.buildTime)) * 0.5 * (b.def.buildRate || 1));
  t.hp = Math.min(t.def.hp, t.hp + base * dt);
  b.workTarget = t.id; b.workAt = game.time;
}

// ---------------- Продажа ----------------
export function cmdSell(game, pid, cmd) {
  const e = game.get(cmd.id);
  if (!e || e.owner !== pid || !e.def.isBuilding) return false;
  let refund = Math.floor(0.5 * (e.invested || 0) + 0.5 * (e.upgrading?.paid || 0));
  // ракеты в шахте возвращаются за полцены
  const ammoKey = e.def.builds?.find((k) => UNITS[k]?.isAmmo);
  if (ammoKey && e.ammo > 0) refund += Math.floor(0.5 * e.ammo * UNITS[ammoKey].cost);
  if (refund > 0) game.earn(pid, refund);
  // очередь завода: вернуть оплаченное
  for (const it of e.queue) if (it.paid > 0) game.earn(pid, it.paid);
  e.queue.length = 0;
  e.sold = true;
  game.kill(e, null);
  notifyPlayer(game, pid, `Здание продано: +${refund} кр.`, 'info', { x: e.x, y: e.y });
  return true;
}

// ---------------- Улучшение ----------------
export function cmdUpgrade(game, pid, cmd) {
  const e = game.get(cmd.id);
  if (!e || e.owner !== pid || !e.def.upgradeTo) return false;
  if (e.built < 1) { notifyError(game, pid, 'Здание ещё не достроено'); return false; }
  if (e.upgrading) {
    // повторная команда — отмена с возвратом оплаченного
    if (e.upgrading.paid > 0) game.earn(pid, e.upgrading.paid);
    e.upgrading = null;
    return true;
  }
  const to = UNITS[e.def.upgradeTo];
  if (!to) return false;
  if (!requirementsMet(game, pid, to)) { notifyError(game, pid, 'Не выполнены требования для улучшения'); return false; }
  if (game.players[pid].credits < 1) notifyError(game, pid, 'Недостаточно кредитов');
  e.upgrading = { to: e.def.upgradeTo, progress: 0, paid: 0 };
  return true;
}

/** Шаг улучшения; mult — скорость (1 = штатно, плюс вклад строителей). */
export function upgradeStep(game, e, dt, mult = 1, helper = null) {
  const u = e.upgrading;
  if (!u) return;
  const time = e.def.upgradeTime || 30, cost = e.def.upgradeCost || 0;
  const dp = Math.min(dt * mult / time, 1 - u.progress);
  const c = cost * dp;
  if (helper) { helper.workTarget = e.id; helper.workAt = game.time; }
  if (c > 0 && !game.spend(e.owner, c)) { e.stalled = true; return; }
  u.progress += dp; u.paid += c;
  if (u.progress >= 1 - 1e-9) applyUpgrade(game, e);
}

export function applyUpgrade(game, e) {
  const u = e.upgrading;
  const nd = UNITS[u.to];
  const old = e.def;
  const frac = e.hp / old.hp;
  const S = game.sim;
  const bc = S.buildingCounts[e.owner] || (S.buildingCounts[e.owner] = {});
  bc[e.type] = Math.max(0, (bc[e.type] || 1) - 1);
  bc[u.to] = (bc[u.to] || 0) + 1;
  e.type = u.to;
  e.def = nd;
  e.hp = Math.max(1, frac * nd.hp);
  e.invested = (e.invested || 0) + u.paid;
  const nW = nd.weapons.length;
  while (e.turrets.length < nW) e.turrets.push(e.turrets[0] ?? e.angle);
  e.turrets.length = nW;
  while (e.cooldowns.length < nW) e.cooldowns.push(0);
  e.cooldowns.length = nW;
  e.lastFire = new Array(nW).fill(-99);
  e.wt = new Array(nW).fill(0); e._ws = new Array(nW).fill(Infinity);
  e.upgrading = null;
  // занятость клеток (если размер изменился)
  if (old.footprint[0] !== nd.footprint[0] || old.footprint[1] !== nd.footprint[1]) {
    game.map.setOccupied(old, e.x, e.y, 0);
    game.map.setOccupied(nd, e.x, e.y, e.id);
    const r = footprintRect(game.map, nd, e.x, e.y);
    try { game.pathfinder?.onMapChanged?.(r.tx - 1, r.ty - 1, r.fw + 2, r.fh + 2); } catch (err) { /* */ }
  }
  addEffect(game, 'build', e.x, e.y, nd.radius / 20);
  game.emit('upgraded', e);
  notifyPlayer(game, e.owner, `Улучшение завершено: ${nd.name}`, 'done', { x: e.x, y: e.y });
}
