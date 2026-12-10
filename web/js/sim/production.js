// Производство юнитов заводами: очередь, постепенная оплата, лимит, выход у завода, rally, repeat.
import { TILE } from '../core/constants.js';
import { UNITS } from '../data/units.js';
import { requirementsMet, walkable, notifyError, notifyPlayer } from './common.js';
import { setGoal } from './movement.js';

export const MAX_QUEUE = 40;

/** Может ли завод factory производить unitKey (без учёта денег). */
export function canProduce(game, factory, unitKey) {
  if (!factory || factory.dead || factory.built < 1) return false;
  const def = UNITS[unitKey];
  if (!def || def.isBuilding) return false;
  if (!factory.def.builds || !factory.def.builds.includes(unitKey)) return false;
  return requirementsMet(game, factory.owner, def);
}

/** Все достроенные здания игрока, способные произвести unitKey. */
export function getFactoriesFor(game, pid, unitKey) {
  const out = [];
  for (const e of game.list) {
    if (e.dead || e.owner !== pid || !e.def.isBuilding || e.built < 1) continue;
    if (e.def.builds && e.def.builds.includes(unitKey)) out.push(e);
  }
  return out;
}

export function cmdProduce(game, pid, cmd) {
  const f = game.get(cmd.id);
  if (!f || f.owner !== pid || !f.def.builds) return false;
  const key = cmd.unit;
  const count = cmd.count == null ? 1 : (cmd.count | 0);
  if (count < 0) {
    let n = -count, ok = false;
    for (let i = f.queue.length - 1; i >= 0 && n > 0; i--) {
      if (f.queue[i].type !== key) continue;
      const it = f.queue[i];
      if (it.paid > 0) game.earn(pid, it.paid), game.players[pid].stats.earned -= it.paid, game.players[pid].stats.spent -= it.paid;
      f.queue.splice(i, 1); n--; ok = true;
    }
    return ok;
  }
  if (count === 0) return false;
  if (!canProduce(game, f, key)) {
    if (f.built < 1) notifyError(game, pid, 'Здание ещё не достроено');
    else notifyError(game, pid, 'Недоступно для производства');
    return false;
  }
  if (f.queue.length >= MAX_QUEUE) { notifyError(game, pid, 'Очередь переполнена'); return false; }
  let add = Math.min(count, MAX_QUEUE - f.queue.length);
  if (UNITS[key].isAmmo) {
    // шахта: не больше вместимости (готовые + в очереди)
    let have = f.ammo || 0;
    for (const it of f.queue) if (UNITS[it.type]?.isAmmo) have++;
    const room = (f.def.ammoCap || 0) - have;
    if (room <= 0) { notifyError(game, pid, 'Шахта заполнена'); return false; }
    add = Math.min(add, room);
  }
  for (let i = 0; i < add; i++) f.queue.push({ type: key, progress: 0, paid: 0 });
  if (game.players[pid].credits < 1) notifyError(game, pid, 'Недостаточно кредитов');
  return true;
}

export function updateFactory(game, f, dt) {
  if (f.built < 1 || !f.queue.length) { f.stalled = false; return; }
  if (f.upgrading) { f.stalled = true; return; }   // во время улучшения производство на паузе
  const S = game.sim;
  const item = f.queue[0];
  const def = UNITS[item.type];
  if (!def) { f.queue.shift(); return; }
  const ammo = !!def.isAmmo;
  if (ammo && (f.ammo || 0) >= (f.def.ammoCap || 0)) {
    // шахта полна — снимаем лишнее с возвратом оплаченного
    const it = f.queue.shift();
    if (it.paid > 0) game.earn(f.owner, it.paid);
    f.stalled = false;
    return;
  }
  if (!ammo && S.unitCounts[f.owner] >= game.cfg.unitCap) {
    f.stalled = true;
    const p = game.players[f.owner];
    if (!p.isAI && game.time - (S.capNotify[f.owner] || -99) > 20) {
      S.capNotify[f.owner] = game.time;
      notifyPlayer(game, f.owner, 'Достигнут лимит юнитов', 'error', { x: f.x, y: f.y });
    }
    return;
  }
  const rate = (f.def.buildPower || 1) * dt / Math.max(0.1, def.buildTime);
  const dp = Math.min(rate, 1 - item.progress);
  const cost = def.cost * dp;
  if (cost > 0 && !game.spend(f.owner, cost)) {
    f.stalled = true;
    const p = game.players[f.owner];
    if (!p.isAI && game.time - (S.moneyNotify[f.owner] || -99) > 20) {
      S.moneyNotify[f.owner] = game.time;
      notifyPlayer(game, f.owner, 'Недостаточно кредитов', 'error', { x: f.x, y: f.y });
    }
    return;
  }
  f.stalled = false;
  item.paid += cost;
  item.progress += dp;
  if (item.progress >= 1 - 1e-9) {
    f.queue.shift();
    if (ammo) {
      f.ammo = (f.ammo || 0) + 1;
      game.players[f.owner].stats.unitsBuilt++;
      game.emit('ammoReady', f, item.type);
      if (!game.players[f.owner].isAI) notifyPlayer(game, f.owner, `${def.name} готова (${f.ammo}/${f.def.ammoCap})`, 'done', { x: f.x, y: f.y });
      let have = f.ammo;
      for (const it of f.queue) if (UNITS[it.type]?.isAmmo) have++;
      if (f.repeat && have < (f.def.ammoCap || 0)) f.queue.push({ type: item.type, progress: 0, paid: 0 });
      return;
    }
    const u = spawnProduced(game, f, item.type);
    if (u) {
      S.unitCounts[f.owner]++;
      game.players[f.owner].stats.unitsBuilt++;
      game.emit('produced', u, f);
      const pl = game.players[f.owner];
      if (!pl.isAI && (def.category === 'experimental' || game.time - (S.readyNotify[f.owner] || -99) > 6)) {
        S.readyNotify[f.owner] = game.time;
        notifyPlayer(game, f.owner, `Юнит готов: ${def.name}`, 'done', { x: u.x, y: u.y });
      }
    }
    if (f.repeat) f.queue.push({ type: item.type, progress: 0, paid: 0 });
  }
}

/** Точка выхода у здания для юнита класса move. */
export function exitPoint(game, b, def, towards = null) {
  const map = game.map;
  const hw = b.def.footprint[0] * TILE / 2, hh = b.def.footprint[1] * TILE / 2;
  const r = def.radius + 4;
  if (def._air) return { x: b.x, y: b.y };
  // кандидаты по периметру; сначала «ворота» снизу
  const cands = [];
  const N = 24;
  for (let ring = 0; ring < 4; ring++) {
    const off = r + ring * 16;
    cands.push({ x: b.x, y: b.y + hh + off, pri: ring * 10 });
    for (let k = 0; k < N; k++) {
      const a = (k / N) * Math.PI * 2;
      const cx = Math.cos(a), cy = Math.sin(a);
      const s = Math.min((hw + off) / Math.max(1e-6, Math.abs(cx)), (hh + off) / Math.max(1e-6, Math.abs(cy)));
      cands.push({ x: b.x + cx * s, y: b.y + cy * s, pri: ring * 10 + 1 + (towards ? Math.hypot(b.x + cx * s - towards.x, b.y + cy * s - towards.y) / 200 : Math.abs(a - Math.PI / 2)) });
    }
  }
  cands.sort((a, c) => a.pri - c.pri);
  for (const c of cands) if (walkable(map, def.move, c.x, c.y)) return c;
  const np = game.pathfinder?.nearestPassable?.(def.move, b.x, b.y + hh + r);
  return np || { x: b.x, y: b.y + hh + r };
}

export function spawnProduced(game, f, type) {
  const def = UNITS[type];
  const pt = exitPoint(game, f, def, f.rally);
  const ang = def._air ? -Math.PI / 2 : Math.atan2(pt.y - f.y, pt.x - f.x);
  const u = game.spawn(type, f.owner, pt.x, pt.y, { angle: ang, alt: def._air ? 0.05 : undefined });
  u.spd = 0;
  if (f.rally) {
    u.orders.push({ type: 'move', x: f.rally.x, y: f.rally.y });
  } else {
    // отъехать от ворот, чтобы не загораживать выход
    const dx = pt.x - f.x, dy = pt.y - f.y, l = Math.hypot(dx, dy) || 1;
    const dist = def._air ? 50 : 26 + def.radius;
    let tx = pt.x + (dx / l) * dist, ty = pt.y + (dy / l) * dist;
    if (def._air) { tx = f.x + ((u.id * 37) % 60) - 30; ty = f.y + f.def.footprint[1] * TILE / 2 + 30; }
    if (!walkable(game.map, def.move, tx, ty)) { tx = pt.x; ty = pt.y; }
    setGoal(u, tx, ty);
    u.home = { x: tx, y: ty };
  }
  return u;
}
