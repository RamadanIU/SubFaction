// Урон, броня, гибель, уведомления об атаке, очистка после уничтожения.
import { TILE } from '../core/constants.js';
import { addEffect, footprintRect, notifyPlayer, walkable } from './common.js';

const ATTACK_NOTIFY_BASE = 15;   // с, троттлинг «База атакована»
const ATTACK_NOTIFY_UNITS = 25;  // с, троттлинг «Войска под огнём»

/** Нанести урон t. attacker — сущность (может быть уже мёртвой) или null. w — оружие (для бонусов). */
export function dealDamage(game, t, amount, attacker, w = null) {
  if (!t || t.dead || t.carriedBy != null) return 0;
  let dmg = amount;
  if (w?.bonus?.building && t.def.isBuilding) dmg *= w.bonus.building;
  dmg = Math.max(dmg * 0.25, dmg - (t.def.armor || 0));
  t.hp -= dmg;
  t.lastDamagedAt = game.time;
  if (attacker) t.lastAttacker = attacker.id;
  game.emit('damaged', t, attacker, dmg);
  if (attacker && attacker.owner !== t.owner) attackNotify(game, t);
  if (t.hp <= 0) {
    if (attacker) {
      attacker.kills = (attacker.kills || 0) + 1;
      const ap = game.players[attacker.owner];
      if (ap && game.areEnemies(attacker.owner, t.owner)) ap.stats.kills++;
    }
    game.kill(t, attacker || null);
  }
  return dmg;
}

function attackNotify(game, t) {
  const S = game.sim;
  const pid = t.owner;
  if (!game.players[pid]) return;
  const isBase = t.def.isBuilding || t.def.canBuild;
  const key = isBase ? 'base' : 'units';
  const last = S.lastAttackNotify[pid] || (S.lastAttackNotify[pid] = { base: -999, units: -999 });
  const gap = isBase ? ATTACK_NOTIFY_BASE : ATTACK_NOTIFY_UNITS;
  if (game.time - last[key] < gap) return;
  // не беспокоим про войска, если недавно было сообщение о базе
  if (!isBase && game.time - last.base < gap) return;
  last[key] = game.time;
  game.emit('notify', pid, isBase ? 'База атакована!' : 'Войска под огнём', 'attack', { x: t.x, y: t.y });
}

/** Обработчик события destroyed — вызывается для любой гибели (включая продажу и поражение). */
export function onDestroyed(game, e, killer) {
  const S = game.sim;
  const d = e.def;
  const p = game.players[e.owner];
  if (!d.isBuilding && p && !e.sold) p.stats.unitsLost++;

  // груз транспорта
  if (e.cargo && e.cargo.length) {
    const eject = d.move === 'land'; // из БТР экипаж выживает
    for (const id of e.cargo) {
      const u = game.entities.get(id);
      if (!u || u.dead) continue;
      u.carriedBy = null;
      if (eject && walkable(game.map, u.def.move, e.x, e.y)) {
        u.x = e.x + ((id * 37) % 21) - 10; u.y = e.y + ((id * 53) % 21) - 10;
        u.hp = Math.max(1, u.hp * 0.5);
        u.orders = []; u.mv = null;
      } else game.kill(u, killer);
    }
    e.cargo.length = 0;
  }

  if (d.isBuilding) {
    // освободить клетки, месторождение
    const map = game.map;
    const r = footprintRect(map, d, e.x, e.y);
    // снимаем занятость только если клетки всё ещё наши
    for (let ty = r.ty; ty < r.ty + r.fh; ty++) for (let tx = r.tx; tx < r.tx + r.fw; tx++) {
      if (tx < 0 || ty < 0 || tx >= map.w || ty >= map.h) continue;
      if (map.occupied[ty * map.w + tx] === e.id) map.occupied[ty * map.w + tx] = 0;
    }
    try { game.pathfinder?.onMapChanged?.(r.tx, r.ty, r.fw, r.fh); } catch (err) { /* заглушка */ }
    if (e.poolId != null) {
      const pool = map.pools.find((pl) => pl.id === e.poolId);
      if (pool && pool.extractor === e.id) pool.extractor = null;
    }
    if (e.sold) addEffect(game, 'sell', e.x, e.y, d.radius / 20);
    else if (game.time > 0) {
      const sz = Math.max(d.footprint[0], d.footprint[1]) * TILE / 40;
      addEffect(game, 'explosion', e.x, e.y, 1.6 * sz, { big: true });
      addEffect(game, 'debris', e.x, e.y, sz);
      addEffect(game, 'crater', e.x, e.y, sz * 1.3);
    }
    if (p && !e.sold && e.built >= 1 && game.time > 0) notifyPlayer(game, e.owner, `Потеряно здание: ${d.name}`, 'attack', { x: e.x, y: e.y });
  } else if (e.carriedBy == null && game.time > 0) {
    const sz = (d.radius || 10) / 12;
    const water = isWater(game, e.x, e.y);
    if (d._air) {
      addEffect(game, 'explosion', e.x, e.y, sz * 1.1, { air: true });
      addEffect(game, 'debris', e.x + 10, e.y + 14, sz * 0.8, { fall: true });
    } else if (water && !d._air && d.move !== 'land') {
      addEffect(game, 'explosion', e.x, e.y, sz, { water: true });
      addEffect(game, 'splash', e.x, e.y, sz * 1.2);
    } else {
      addEffect(game, 'explosion', e.x, e.y, sz);
      addEffect(game, 'debris', e.x, e.y, sz * 0.7);
      if (d.radius >= 11) addEffect(game, 'crater', e.x, e.y, sz * 0.8);
    }
  }
  // транспорт, к которому шёл юнит, — не важно; сбрасываем ссылки
  e.mv = null;
}

export function isWater(game, x, y) {
  const t = game.map.terrainAt(x, y);
  return t === 0 || t === 1;
}
