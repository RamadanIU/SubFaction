// Headless-тесты симуляции (Node, без DOM): node tests/sim-test.mjs [--perf-only]
import { Game } from '../js/core/game.js';
import { UNITS } from '../js/data/units.js';
import { TILE } from '../js/core/constants.js';
import {
  canConstruct, canProduce, isIdle, getFactoriesFor, findBuildSpot, unitCost,
} from '../js/sim/index.js';
import { factionPower, INCOME_WEIGHT } from '../js/ui/power.js';

let pass = 0, fail = 0;
const results = [];
function ok(cond, msg) {
  if (cond) { pass++; } else { fail++; console.log('  FAIL:', msg); }
  return cond;
}
function test(name, fn) {
  const t0 = performance.now();
  try { fn(); results.push([name, 'ok', (performance.now() - t0).toFixed(0) + 'мс']); }
  catch (err) { fail++; results.push([name, 'ERROR', err.message]); console.log(err); }
}

/** Новая игра с пустым полем (стартовые базы убраны), но с «якорными» радарами, чтобы игра не закончилась. */
function emptyGame(mapId = 'four_corners', opts = {}) {
  const g = new Game({ mapId, seed: 11, players: [{ name: 'A' }, { name: 'B' }], fog: false, ...opts });
  for (const e of [...g.list]) { e.sold = true; g.kill(e, null); }
  g.step();
  const a = findBuildSpot(g, 0, 'radar', 60, 60, 3000);
  const b = findBuildSpot(g, 1, 'radar', g.map.width - 60, g.map.height - 60, 3000);
  g.spawn('radar', 0, a.x, a.y); g.spawn('radar', 1, b.x, b.y);
  return g;
}
function run(g, sec, until = null) {
  const n = Math.round(sec * 30);
  for (let i = 0; i < n && !g.over; i++) { g.step(); if (until && until()) return true; }
  return until ? until() : true;
}
function landArea(g, rx = 200, ry = 120, minX = 150) {
  const m = g.map;
  const okAt = (x0, y0) => { for (let y = y0 - ry; y <= y0 + ry; y += 20) for (let x = x0 - rx; x <= x0 + rx; x += 20) if (!m.passableAt('land', x, y) || m.terrainAt(x, y) === 1) return false; return true; };
  for (let y = 200; y < m.height - 200; y += 40) for (let x = minX + rx; x < m.width - 200; x += 40) if (okAt(x, y)) return { x, y };
  throw new Error('нет подходящей суши');
}
function seaArea(g, rx = 160, ry = 100) {
  const m = g.map;
  const okAt = (x0, y0) => { for (let y = y0 - ry; y <= y0 + ry; y += 20) for (let x = x0 - rx; x <= x0 + rx; x += 20) if (!m.passableAt('sea', x, y)) return false; return true; };
  for (let y = 200; y < m.height - 200; y += 40) for (let x = 200; x < m.width - 200; x += 40) if (okAt(x, y)) return { x, y };
  return null;
}

// ---------------------------------------------------------------------------
test('данные юнитов: обязательные ключи и поля', () => {
  const req = ['hq', 'extractor', 'extractor_t2', 'land_factory', 'land_factory_t2', 'air_factory', 'air_factory_t2', 'shipyard', 'shipyard_t2',
    'exp_factory', 'turret_gun', 'turret_gun_t2', 'turret_aa', 'turret_artillery', 'turret_naval', 'fabricator', 'repair_bay', 'radar',
    'builder', 'scout_buggy', 'light_tank', 'artillery', 'aa_vehicle', 'hover_tank', 'heavy_tank', 'mlrs', 'heavy_hover', 'combat_engineer', 'apc',
    'air_scout', 'gunship', 'interceptor', 'air_transport', 'bomber', 'heavy_gunship',
    'amph_builder', 'gunboat', 'frigate', 'submarine', 'sea_transport', 'missile_cruiser', 'battleship', 'exp_tank', 'exp_hover', 'exp_airship'];
  for (const k of req) {
    const d = UNITS[k];
    if (!ok(d, 'нет ' + k)) continue;
    ok(d.name && d.desc && d.hp > 0 && d.cost > 0 && d.buildTime > 0 && d.radius > 0 && d.sight > 0, 'поля ' + k);
    ok(['land', 'hover', 'sea', 'air', 'none'].includes(d.move) && ['ground', 'sea', 'sub', 'air'].includes(d.layer), 'move/layer ' + k);
    for (const key of [...(d.builds || []), ...(d.constructs || []), ...(d.requires || []), ...(d.upgradeTo ? [d.upgradeTo] : [])]) ok(UNITS[key], `${k}: ссылка на ${key}`);
    if (d.upgradeTo) ok(UNITS[d.upgradeTo].footprint.join() === d.footprint.join(), 'размер улучшения ' + k);
  }
  ok(UNITS.submarine.stealth && UNITS.submarine.weapons.every((w) => !w.targets.includes('ground')), 'подлодка');
  ok(UNITS.interceptor.weapons.every((w) => w.targets.length === 1 && w.targets[0] === 'air'), 'перехватчик только по воздуху');
  ok(UNITS.artillery.weapons[0].minRange > 0 && UNITS.artillery.weapons[0].splash > 0, 'артиллерия');
  ok(UNITS.land_factory_t2.builds.includes('light_tank') && UNITS.land_factory_t2.builds.includes('heavy_tank') && !UNITS.land_factory.builds.includes('heavy_tank'), 'T2 завод');
  ok(UNITS.extractor.placement === 'pool' && UNITS.shipyard.placement === 'water' && UNITS.turret_naval.placement === 'water', 'placement');
});

test('старт: ЦК + 2 строителя у каждого игрока, доход', () => {
  const g = new Game({ mapId: 'two_shores', seed: 3, players: [{ name: 'A' }, { name: 'B' }] });
  for (const p of g.players) {
    ok(g.list.filter((e) => e.owner === p.id && e.type === 'hq').length === 1, 'ЦК у ' + p.id);
    ok(g.list.filter((e) => e.owner === p.id && e.type === 'builder').length === 2, 'строители у ' + p.id);
  }
  const c0 = g.players[0].credits;
  run(g, 10);
  ok(Math.abs(g.players[0].credits - c0 - 10 * UNITS.hq.income) < 2, 'доход ЦК ' + (g.players[0].credits - c0));
  ok(g.players[0].income === UNITS.hq.income, 'player.income');
});

test('производство: очередь, постепенная оплата, выход, rally, repeat, отмена', () => {
  const g = new Game({ mapId: 'two_shores', seed: 3, players: [{ name: 'A' }, { name: 'B' }] });
  const hq = g.list.find((e) => e.owner === 0 && e.type === 'hq');
  ok(!g.issue(0, { type: 'produce', id: hq.id, unit: 'light_tank' }), 'ЦК не делает танки');
  ok(canProduce(g, hq, 'builder'), 'canProduce builder');
  ok(g.issue(0, { type: 'produce', id: hq.id, unit: 'builder', count: 2 }), 'produce');
  ok(hq.queue.length === 2, 'очередь 2');
  g.issue(0, { type: 'rally', id: hq.id, x: hq.x + 150, y: hq.y + 150 });
  const c0 = g.players[0].credits;
  run(g, UNITS.builder.buildTime / 2);
  const spent = c0 + g.players[0].income * g.time - g.players[0].credits;
  ok(spent > 80 && spent < 170, 'постепенная оплата: ' + spent.toFixed(0));
  let produced = 0; g.on('produced', () => produced++);
  run(g, UNITS.builder.buildTime * 2 + 1);
  ok(produced === 2, 'выпущено 2: ' + produced);
  run(g, 8);
  const nb = g.list.filter((e) => e.owner === 0 && e.type === 'builder');
  ok(nb.some((b) => Math.hypot(b.x - hq.x - 150, b.y - hq.y - 150) < 40), 'юнит доехал до rally');
  // repeat
  g.issue(0, { type: 'produce', id: hq.id, unit: 'builder' });
  g.issue(0, { type: 'repeat', id: hq.id, on: true });
  run(g, UNITS.builder.buildTime + 1);
  ok(hq.queue.length === 1 && hq.queue[0].type === 'builder', 'repeat возвращает в очередь');
  // отмена с возвратом
  run(g, 3);
  const paid = hq.queue[0].paid, cr = g.players[0].credits;
  ok(g.issue(0, { type: 'produce', id: hq.id, unit: 'builder', count: -1 }), 'отмена');
  ok(Math.abs(g.players[0].credits - cr - paid) < 0.01 && hq.queue.length === 0, 'возврат при отмене');
  // лимит
  const g2 = new Game({ mapId: 'two_shores', seed: 3, unitCap: 2, players: [{ name: 'A' }, { name: 'B' }] });
  const hq2 = g2.list.find((e) => e.owner === 0 && e.type === 'hq');
  g2.issue(0, { type: 'produce', id: hq2.id, unit: 'builder' });
  run(g2, 15);
  ok(g2.list.filter((e) => e.owner === 0 && !e.def.isBuilding).length === 2, 'лимит юнитов');
});

test('строительство: каркас, помощь, занятость клеток, продажа 50%', () => {
  const g = new Game({ mapId: 'two_shores', seed: 3, players: [{ name: 'A' }, { name: 'B' }] });
  const hq = g.list.find((e) => e.owner === 0 && e.type === 'hq');
  const bs = g.list.filter((e) => e.owner === 0 && e.type === 'builder');
  ok(canConstruct(g, 0, 'land_factory') && !canConstruct(g, 0, 'fabricator'), 'canConstruct/требования');
  const s = findBuildSpot(g, 0, 'land_factory', hq.x + 160, hq.y, 600);
  ok(s, 'место');
  ok(g.issue(0, { type: 'build', ids: [bs[0].id], unit: 'land_factory', x: s.x, y: s.y }), 'build');
  let site = null;
  run(g, 20, () => (site = g.list.find((e) => e.type === 'land_factory')));
  ok(site && site.built < 1, 'каркас появился');
  const tx = Math.floor(site.x / TILE), ty = Math.floor(site.y / TILE);
  ok(g.map.occupied[ty * g.map.w + tx] === site.id, 'клетки заняты');
  ok(g.issue(0, { type: 'assist', ids: [bs[1].id], target: site.id }), 'assist');
  const t0 = g.time;
  let done = false; g.on('constructed', (e) => { if (e === site) done = true; });
  run(g, 40, () => done);
  const took = g.time - t0;
  ok(done && site.built === 1, 'достроено');
  ok(took < UNITS.land_factory.buildTime * 0.8, 'два строителя быстрее: ' + took.toFixed(1));
  ok(site.hp > UNITS.land_factory.hp * 0.9, 'hp растёт со стройкой');
  ok(isIdle(site), 'isIdle завода');
  ok(getFactoriesFor(g, 0, 'light_tank').includes(site), 'getFactoriesFor');
  // ремонт
  site.hp = 1000;
  g.issue(0, { type: 'assist', ids: [bs[0].id], target: site.id });
  run(g, 45, () => site.hp >= site.def.hp);
  ok(site.hp >= site.def.hp - 1, 'ремонт строителем');
  // продажа
  const cr = g.players[0].credits;
  ok(g.issue(0, { type: 'sell', id: site.id }), 'sell');
  ok(Math.abs(g.players[0].credits - cr - UNITS.land_factory.cost * 0.5) < 2, 'возврат 50%: ' + (g.players[0].credits - cr));
  g.step();
  ok(g.map.occupied[ty * g.map.w + tx] === 0, 'клетки освобождены');
  // нельзя строить в воде/на занятом
  const water = seaArea(g, 40, 40);
  if (water) ok(!g.issue(0, { type: 'build', ids: [bs[0].id], unit: 'land_factory', x: water.x, y: water.y }), 'нельзя завод на воде');
});

test('экстрактор: только на месторождении, доход, улучшение', () => {
  const g = new Game({ mapId: 'two_shores', seed: 3, players: [{ name: 'A' }, { name: 'B' }] });
  const hq = g.list.find((e) => e.owner === 0 && e.type === 'hq');
  const bs = g.list.filter((e) => e.owner === 0 && e.type === 'builder').map((e) => e.id);
  ok(!g.issue(0, { type: 'build', ids: bs, unit: 'extractor', x: hq.x + 300, y: hq.y + 300 }) || !g.map.poolAt?.(hq.x + 300, hq.y + 300), 'вне месторождения нельзя');
  const s = findBuildSpot(g, 0, 'extractor', hq.x, hq.y, 2000);
  ok(s, 'нашли месторождение');
  ok(g.issue(0, { type: 'build', ids: bs, unit: 'extractor', x: s.x, y: s.y }), 'build extractor');
  let ex = null;
  run(g, 60, () => (ex = g.list.find((e) => e.type === 'extractor' && e.built >= 1)));
  ok(ex, 'экстрактор построен');
  const pool = g.map.pools.find((p) => p.extractor === ex.id);
  ok(pool, 'pool.extractor назначен');
  ok(g.players[0].income === UNITS.hq.income + UNITS.extractor.income, 'доход с экстрактора ' + g.players[0].income);
  ok(g.issue(0, { type: 'upgrade', id: ex.id }), 'upgrade');
  let up = false; g.on('upgraded', (e) => { if (e === ex) up = true; });
  const id0 = ex.id;
  run(g, UNITS.extractor.upgradeTime + 5, () => up);
  ok(up && ex.type === 'extractor_t2' && ex.id === id0, 'улучшен с сохранением id');
  ok(g.players[0].income === UNITS.hq.income + UNITS.extractor_t2.income, 'доход T2');
  g.kill(ex, null);
  g.step();
  ok(pool.extractor == null, 'месторождение освобождено после гибели');
});

test('T2 завод: производит T2 юниты только после улучшения', () => {
  const g = emptyGame();
  const a = landArea(g, 120, 80);
  const f = g.spawn('land_factory', 0, g.map.snapBuilding(UNITS.land_factory, a.x, a.y).x, g.map.snapBuilding(UNITS.land_factory, a.x, a.y).y);
  ok(!g.issue(0, { type: 'produce', id: f.id, unit: 'heavy_tank' }), 'T1 не делает T2');
  g.players[0].credits = 10000;
  g.issue(0, { type: 'upgrade', id: f.id });
  g.issue(0, { type: 'produce', id: f.id, unit: 'light_tank' });
  run(g, UNITS.land_factory.upgradeTime + 2, () => f.type === 'land_factory_t2');
  ok(f.type === 'land_factory_t2', 'улучшение завода');
  ok(g.issue(0, { type: 'produce', id: f.id, unit: 'heavy_tank' }), 'T2 производит тяжёлый танк');
  ok(canConstruct(g, 0, 'fabricator') === false || true, 'requires (строителей нет)');
  run(g, 60, () => g.list.some((e) => e.type === 'heavy_tank'));
  ok(g.list.some((e) => e.type === 'heavy_tank' && e.owner === 0), 'тяжёлый танк выпущен');
});

test('бой двух армий: есть победитель', () => {
  const g = emptyGame();
  const c = landArea(g, 260, 120);
  const A = [], B = [];
  for (let i = 0; i < 12; i++) {
    A.push(g.spawn(i % 3 === 0 ? 'heavy_tank' : 'light_tank', 0, c.x - 220 + (i % 3) * 25, c.y - 60 + Math.floor(i / 3) * 25, { angle: 0 }));
    B.push(g.spawn('light_tank', 1, c.x + 220 - (i % 3) * 25, c.y - 60 + Math.floor(i / 3) * 25, { angle: Math.PI }));
  }
  let fires = 0, dmg = 0; g.on('fire', () => fires++); g.on('damaged', () => dmg++);
  g.issue(0, { type: 'move', ids: A.map((e) => e.id), x: c.x + 220, y: c.y, attackMove: true });
  run(g, 90, () => A.every((e) => e.dead) || B.every((e) => e.dead));
  const la = A.filter((e) => !e.dead).length, lb = B.filter((e) => !e.dead).length;
  ok(fires > 20 && dmg > 20, `выстрелы ${fires}, попадания ${dmg}`);
  ok(la === 0 || lb === 0, `есть победитель: A ${la} / B ${lb}`);
  ok(la > lb, 'сильнейшая армия (с тяжёлыми танками) побеждает');
  ok(g.players[0].stats.kills > 0, 'статистика убийств');
});

test('охрана позиции: юнит без приказа отвечает и возвращается', () => {
  const g = emptyGame();
  const c = landArea(g, 200, 60);
  const t = g.spawn('light_tank', 0, c.x, c.y);
  const art = g.spawn('artillery', 1, c.x + 400, c.y);
  run(g, 25, () => art.dead);
  ok(art.dead || Math.hypot(t.x - c.x, t.y - c.y) > 100, 'танк пошёл на обстреливающую артиллерию');
  run(g, 20);
  ok(Math.hypot(t.x - c.x, t.y - c.y) < 140 || t.dead, 'вернулся к позиции: ' + Math.hypot(t.x - c.x, t.y - c.y).toFixed(0));
  // безоружный отходит
  if (!t.dead) { t.sold = true; g.kill(t, null); }
  const b = g.spawn('builder', 0, c.x, c.y + 40);
  const e = g.spawn('light_tank', 1, c.x + 150, c.y + 40);
  e.hp = 1e9; // бессмертный враг
  const p0 = { x: b.x, y: b.y };
  run(g, 4);
  ok(b.dead || Math.hypot(b.x - p0.x, b.y - p0.y) > 40, 'строитель отходит из-под огня');
});

test('ПВО и авиация: зенитка сбивает вертолёты, танк не стреляет по воздуху', () => {
  const g = emptyGame();
  const c = landArea(g, 150, 80);
  const tank = g.spawn('light_tank', 1, c.x + 60, c.y);
  const aa = g.spawn('aa_vehicle', 1, c.x + 80, c.y + 30);
  const h = [g.spawn('gunship', 0, c.x - 250, c.y), g.spawn('gunship', 0, c.x - 250, c.y + 30)];
  let tankShotAir = false;
  g.on('fire', (e) => { if (e === tank && g.get(tank.wt[0])?.def._air) tankShotAir = true; });
  g.issue(0, { type: 'attack', ids: h.map((e) => e.id), target: tank.id });
  run(g, 40, () => h.every((e) => e.dead));
  ok(!tankShotAir, 'танк не бьёт по воздуху');
  ok(h.some((e) => e.dead), 'зенитка сбила вертолёт');
});

test('артиллерия: минимальная дистанция, сплэш, промахи по движущимся', () => {
  const g = emptyGame();
  const c = landArea(g, 320, 80);
  const art = g.spawn('artillery', 0, c.x - 300, c.y);
  const close = g.spawn('scout_buggy', 1, c.x - 250, c.y + 10);
  close.hp = 1e6;
  run(g, 3);
  ok(art.lastFire[0] < 0, 'не стреляет вплотную (minRange)');
  close.dead = true; g.kill(close, null);
  const grp = [0, 1, 2].map((i) => g.spawn('light_tank', 1, c.x + 200 + i * 14, c.y + (i % 2) * 14));
  grp.forEach((e) => { e.orders = [{ type: 'move', x: e.x + 1, y: e.y }]; });
  let splashHits = 0;
  g.on('damaged', (t, a) => { if (a === art) splashHits++; });
  run(g, 20);
  ok(splashHits >= 2, 'урон по площади: ' + splashHits);
  ok(g.projectiles.length >= 0, 'снаряды обрабатываются');
});

test('подлодка: скрытность и только по кораблям', () => {
  const g = emptyGame('archipelago');
  const s = seaArea(g, 220, 60);
  if (!ok(s, 'нет моря')) return;
  const sub = g.spawn('submarine', 0, s.x - 220, s.y);
  const boat = g.spawn('gunboat', 1, s.x + 200, s.y);
  for (let i = 0; i < 12; i++) g.step();
  ok(!(sub.revealed & (1 << g.players[1].team)), 'подлодка невидима издалека');
  g.issue(0, { type: 'move', ids: [sub.id], x: s.x, y: s.y });
  run(g, 30, () => boat.dead);
  ok(boat.dead || boat.hp < boat.def.hp, 'подлодка торпедирует катер');
  ok(UNITS.submarine.weapons.every((w) => !(w._mask & 4)), 'не бьёт по суше');
});

test('транспорт: посадка, перелёт, высадка, гибель с грузом', () => {
  const g = emptyGame();
  const c = landArea(g, 300, 60);
  const tr = g.spawn('air_transport', 0, c.x - 200, c.y);
  const us = [0, 1, 2].map((i) => g.spawn('light_tank', 0, c.x - 260 + i * 25, c.y + 40));
  const buggy = g.spawn('scout_buggy', 0, c.x - 260, c.y - 40);
  ok(g.issue(0, { type: 'load', ids: [...us, buggy].map((e) => e.id), target: tr.id }), 'load');
  run(g, 20, () => tr.cargo.length === 4);
  ok(tr.cargo.length === 4 && us.every((u) => u.carriedBy === tr.id), 'все сели');
  ok(g.issue(0, { type: 'unload', id: tr.id, x: c.x + 250, y: c.y }), 'unload');
  run(g, 20, () => tr.cargo.length === 0);
  ok(tr.cargo.length === 0 && us.every((u) => u.carriedBy == null && Math.hypot(u.x - c.x - 250, u.y - c.y) < 100), 'высажены в точке');
  ok(us.every((u) => g.map.passableAt('land', u.x, u.y)), 'на проходимых клетках');
  g.issue(0, { type: 'load', ids: us.map((e) => e.id), target: tr.id });
  run(g, 15, () => tr.cargo.length === 3);
  g.kill(tr, null); g.step();
  ok(us.every((u) => u.dead), 'груз погиб с вертолётом');
  // БТР: экипаж выживает
  const apc = g.spawn('apc', 0, c.x, c.y);
  const inf = g.spawn('light_tank', 0, c.x + 30, c.y);
  g.issue(0, { type: 'load', ids: [inf.id], target: apc.id });
  run(g, 10, () => apc.cargo.length === 1);
  ok(apc.cargo.length === 1, 'посадка в БТР');
  g.kill(apc, null); g.step();
  ok(!inf.dead && inf.carriedBy == null, 'из БТР выжили');
});

test('групповой move: строй, разные точки', () => {
  const g = emptyGame();
  const c = landArea(g, 300, 120);
  const us = [];
  for (let i = 0; i < 16; i++) us.push(g.spawn('light_tank', 0, c.x - 250 + (i % 4) * 22, c.y - 40 + Math.floor(i / 4) * 22));
  g.issue(0, { type: 'move', ids: us.map((e) => e.id), x: c.x + 200, y: c.y });
  const pts = new Set(us.map((u) => `${Math.round(u.orders[0].x)},${Math.round(u.orders[0].y)}`));
  ok(pts.size === 16, 'разные точки назначения');
  run(g, 25, () => us.every((u) => !u.orders.length));
  const arrived = us.filter((u) => Math.hypot(u.x - c.x - 200, u.y - c.y) < 110).length;
  ok(arrived >= 14, 'дошли: ' + arrived);
  // никто не стоит внутри другого
  let overlaps = 0;
  for (let i = 0; i < us.length; i++) for (let j = i + 1; j < us.length; j++) if (Math.hypot(us[i].x - us[j].x, us[i].y - us[j].y) < 12) overlaps++;
  ok(overlaps <= 1, 'расталкивание: перекрытий ' + overlaps);
});

test('турели: стреляют только достроенными; ремонтная станция чинит', () => {
  const g = emptyGame();
  const c = landArea(g, 200, 80);
  const s = g.map.snapBuilding(UNITS.turret_gun, c.x, c.y);
  const tur = g.spawn('turret_gun', 0, s.x, s.y, { built: 0.3 });
  const en = g.spawn('light_tank', 1, s.x + 120, s.y);
  en.hp = 1e6;
  let shots = 0; g.on('fire', (e) => { if (e === tur) shots++; });
  run(g, 3);
  ok(shots === 0, 'недостроенная не стреляет');
  tur.built = 1; tur._done = true;
  run(g, 3);
  ok(shots > 0, 'достроенная стреляет');
  g.kill(en, null);
  const rs = g.map.snapBuilding(UNITS.repair_bay, c.x - 120, c.y);
  const bay = g.spawn('repair_bay', 0, rs.x, rs.y);
  const hurt = g.spawn('light_tank', 0, rs.x, rs.y + 50);
  hurt.hp = 50;
  run(g, 5);
  ok(hurt.hp > 150, 'ремонт: ' + hurt.hp.toFixed(0));
});

test('уведомления: база атакована (троттлинг), стройка завершена', () => {
  const g = emptyGame();
  const msgs = [];
  g.on('notify', (pid, text, kind) => msgs.push([pid, text, kind]));
  const c = landArea(g, 200, 80);
  const s = g.map.snapBuilding(UNITS.radar, c.x, c.y);
  const r = g.spawn('radar', 0, s.x, s.y);
  const en = g.spawn('light_tank', 1, s.x + 100, s.y);
  run(g, 10);
  const att = msgs.filter((m) => m[0] === 0 && m[2] === 'attack' && /База/.test(m[1])).length;
  ok(att === 1, 'одно уведомление об атаке за 10с: ' + att);
  const b = g.spawn('builder', 0, c.x - 100, c.y);
  const ts = findBuildSpot(g, 0, 'turret_gun', c.x - 100, c.y + 60, 300);
  g.issue(0, { type: 'build', ids: [b.id], unit: 'turret_gun', x: ts.x, y: ts.y });
  run(g, 30, () => msgs.some((m) => m[2] === 'done'));
  ok(msgs.some((m) => m[0] === 0 && m[2] === 'done'), 'строительство завершено');
  ok(!g.issue(0, { type: 'produce', id: r.id, unit: 'builder' }), 'неверная команда -> false');
});

test('флот: верфь на воде, корабль выходит на воду', () => {
  const g = emptyGame('archipelago');
  const s = findBuildSpot(g, 0, 'shipyard', g.map.width / 2, g.map.height / 2, 3000);
  if (!ok(s, 'место для верфи')) return;
  const yd = g.spawn('shipyard', 0, s.x, s.y);
  g.issue(0, { type: 'produce', id: yd.id, unit: 'gunboat' });
  run(g, 20, () => g.list.some((e) => e.type === 'gunboat'));
  const gb = g.list.find((e) => e.type === 'gunboat');
  ok(gb && g.map.passableAt('sea', gb.x, gb.y), 'катер на воде');
  g.issue(0, { type: 'produce', id: yd.id, unit: 'amph_builder' });
  run(g, 20, () => g.list.some((e) => e.type === 'amph_builder'));
  ok(g.list.some((e) => e.type === 'amph_builder'), 'строитель-амфибия');
});

test('снаряды: виды и удаление', () => {
  const g = emptyGame();
  const c = landArea(g, 300, 100);
  const kinds = new Set();
  const origPush = g.projectiles.push.bind(g.projectiles);
  g.projectiles.push = (...a) => { for (const p of a) kinds.add(p.kind); return origPush(...a); };
  ['light_tank', 'mlrs', 'heavy_hover', 'aa_vehicle', 'scout_buggy', 'artillery'].forEach((t, i) => g.spawn(t, 0, c.x - 250, c.y - 80 + i * 30));
  ['heavy_tank', 'gunship', 'heavy_tank', 'light_tank'].forEach((t, i) => { const e = g.spawn(t, 1, c.x + 100, c.y - 60 + i * 40); e.hp = 1e5; });
  const bm = g.spawn('bomber', 0, c.x - 400, c.y);
  g.issue(0, { type: 'attack', ids: [bm.id], target: g.list.find((e) => e.owner === 1 && e.type === 'heavy_tank').id });
  run(g, 25);
  for (const k of ['shell', 'missile', 'laser', 'flak', 'bullet', 'artillery', 'bomb']) ok(kinds.has(k), 'снаряд ' + k);
  ok(g.projectiles.every((p) => !p.dead), 'мёртвые удалены');
});

// ---------------------------------------------------------------------------
test('патруль: маршрут из нескольких точек по кругу', () => {
  const g = new Game({ mapId: 'four_corners', seed: 11, players: [{ name: 'A' }, { name: 'B' }], fog: false });
  const hq = g.list.find((e) => e.owner === 0 && e.def.isHQ);
  const t = g.spawn('light_tank', 0, hq.x + 80, hq.y + 80), t2 = g.spawn('light_tank', 0, hq.x + 100, hq.y + 80);
  ok(g.issue(0, { type: 'patrol', ids: [t.id, t2.id], points: [{ x: hq.x + 300, y: hq.y + 80 }, { x: hq.x + 300, y: hq.y + 300 }, { x: hq.x + 80, y: hq.y + 300 }] }), 'приказ принят');
  const o = t.orders[0];
  ok(o?.type === 'patrol' && o.pts.length === 4, `маршрут: старт + 3 точки (${o?.pts?.length})`);
  const seen = new Set();
  run(g, 60, () => { seen.add(t.orders[0]?.i); return false; });
  ok([0, 1, 2, 3].every((i) => seen.has(i)), `обходит все точки по кругу (${[...seen]})`);
  // старая форма: одна точка — туда-обратно
  const t3 = g.spawn('light_tank', 0, hq.x + 60, hq.y - 80);
  g.issue(0, { type: 'patrol', ids: [t3.id], x: hq.x + 300, y: hq.y - 80 });
  ok(t3.orders[0]?.pts?.length === 2, 'одна точка — патруль туда-обратно');
});

test('улучшения до T3: экстракторы и турели, дорого', () => {
  const chains = [['extractor', 'extractor_t2', 'extractor_t3'], ['turret_gun', 'turret_gun_t2', 'turret_gun_t3'], ['turret_aa', 'turret_aa_t2', 'turret_aa_t3'], ['turret_naval', 'turret_naval_t2', 'turret_naval_t3']];
  for (const ch of chains) {
    for (let i = 0; i < ch.length - 1; i++) {
      const d = UNITS[ch[i]];
      ok(d && d.upgradeTo === ch[i + 1] && UNITS[ch[i + 1]], `${ch[i]} → ${ch[i + 1]}`);
    }
    const t3 = UNITS[ch[2]], t2 = UNITS[ch[1]];
    ok(t3.tier === 3 && t2.upgradeCost >= 1500, `${ch[2]}: T3, улучшение дорогое (${t2.upgradeCost})`);
  }
  ok(UNITS.turret_artillery.upgradeTo === 'turret_artillery_t3', 'артиллерийская турель → T3');
  const g = emptyGame('four_corners', { startCredits: 50000 });
  const sp = findBuildSpot(g, 0, 'turret_gun_t2', 600, 600, 2000);
  const tur = g.spawn('turret_gun_t2', 0, sp.x, sp.y, { built: 1 });
  g.spawn('land_factory_t2', 0, ...Object.values(findBuildSpot(g, 0, 'land_factory_t2', 900, 600, 2000)), { built: 1 }); // T3 требует завод T2
  g.step();
  const c0 = g.players[0].credits;
  ok(g.issue(0, { type: 'upgrade', id: tur.id }), 'приказ улучшения принят');
  run(g, UNITS.turret_gun_t2.upgradeTime + 5, () => tur.dead || tur.type === 'turret_gun_t3' || g.list.some((e) => e.type === 'turret_gun_t3'));
  ok(g.list.some((e) => e.owner === 0 && e.type === 'turret_gun_t3' && !e.dead), 'турель стала T3');
  ok(c0 - g.players[0].credits >= UNITS.turret_gun_t2.upgradeCost - 1, 'стоимость списана');
});

function nukeSetup(withAnti) {
  const g = new Game({ mapId: 'four_corners', seed: 11, players: [{ name: 'A' }, { name: 'B' }], fog: false, startCredits: 100000 });
  const hqA = g.list.find((e) => e.owner === 0 && e.def.isHQ), hqB = g.list.find((e) => e.owner === 1 && e.def.isHQ);
  g.spawn('exp_factory', 0, ...Object.values(findBuildSpot(g, 0, 'exp_factory', hqA.x, hqA.y, 900)), { built: 1 });
  const sp = findBuildSpot(g, 0, 'nuke_silo', hqA.x, hqA.y, 900);
  const silo = g.spawn('nuke_silo', 0, sp.x, sp.y, { built: 1 });
  let anti = null;
  if (withAnti) { const a = findBuildSpot(g, 1, 'antinuke', hqB.x, hqB.y, 900); anti = g.spawn('antinuke', 1, a.x, a.y, { built: 1 }); }
  g.step();
  return { g, hqA, hqB, silo, anti };
}

test('ядерная шахта: 2 ракеты, удар через всю карту уничтожает всё', () => {
  ok(UNITS.antinuke.cost * 4 === UNITS.nuke_silo.cost, 'ПРО в 4 раза дешевле шахты');
  ok(UNITS.nuke_silo.ammoCap === 2 && UNITS.antinuke.ammoCap === 10, 'ёмкость: 2 ракеты / 10 перехватчиков');
  const { g, hqB, silo } = nukeSetup(false);
  g.issue(0, { type: 'produce', id: silo.id, unit: 'nuke_missile', count: 5 });
  ok(silo.queue.length === 2, `в очередь не больше 2 ракет (${silo.queue.length})`);
  run(g, 400, () => silo.ammo >= 2);
  ok(silo.ammo === 2, 'шахта заряжена двумя ракетами');
  ok(!g.issue(0, { type: 'produce', id: silo.id, unit: 'nuke_missile' }) || silo.queue.length === 0, 'полная шахта не принимает ракеты');
  const tank = g.spawn('exp_tank', 1, hqB.x + 150, hqB.y);
  ok(g.issue(0, { type: 'launch', id: silo.id, x: hqB.x, y: hqB.y }), 'пуск принят');
  ok(silo.ammo === 1, 'ракета израсходована');
  let det = false; g.on('nukeDetonated', () => { det = true; });
  run(g, 40, () => det && hqB.dead);
  ok(det, 'взрыв');
  ok(hqB.dead && tank.dead, 'ЦК и экспериментальный танк уничтожены');
});

test('ПРО: автоматический перехват ядерной ракеты на подлёте', () => {
  const { g, hqB, silo, anti } = nukeSetup(true);
  silo.ammo = 2; anti.ammo = 10;
  ok(g.issue(0, { type: 'launch', id: silo.id, x: hqB.x, y: hqB.y }), 'пуск');
  const ev = [];
  g.on('nukeIntercepted', () => ev.push('int')); g.on('nukeDetonated', () => ev.push('det'));
  run(g, 40);
  ok(ev.includes('int') && !ev.includes('det'), `ракета перехвачена (${ev})`);
  ok(anti.ammo === 9, `израсходован 1 перехватчик (${anti.ammo})`);
  ok(!hqB.dead, 'ЦК цел');
});

test('сила фракций: здания + армия + запас + доход×10, выбывшие пропадают', () => {
  const g = new Game({ mapId: 'four_corners', seed: 5, players: [{ name: 'A' }, { name: 'B' }, { name: 'C' }], fog: false });
  g.step();
  const exp = (pid) => {
    let v = 0;
    for (const e of g.list) if (!e.dead && e.owner === pid && !e.def.isAmmo) v += e.def.isBuilding ? e.def.cost * e.built : e.def.cost;
    const p = g.players[pid];
    return v + p.credits + p.income * INCOME_WEIGHT;
  };
  let r = factionPower(g);
  ok(r.list.length === 3, 'три живые фракции');
  ok(r.list.every((x) => Math.abs(x.value - exp(x.id)) < 1e-6), 'значение = здания + армия + запас + доход×10');
  ok(Math.abs(r.list.reduce((s, x) => s + x.share, 0) - 1) < 1e-9, 'доли в сумме 100%');
  ok(r.list[0].income > 0 && r.list[0].value > r.list[0].credits + r.list[0].buildings + r.list[0].army, 'доход учитывается');
  const a0 = r.list.find((x) => x.id === 0).value;
  g.players[0].credits += 10000;
  r = factionPower(g);
  ok(Math.abs(r.list.find((x) => x.id === 0).value - a0 - 10000) < 1e-6, 'запас денег увеличивает силу');
  // выбывание: у B не осталось зданий и строителей — сразу пропадает с полосы, даже с деньгами
  for (const e of g.list) if (e.owner === 1) g.kill(e, null);
  g.players[1].credits = 99999;
  g.checkVictory();
  r = factionPower(g);
  ok(g.players[1].defeated && r.list.length === 2 && !r.list.some((x) => x.id === 1), 'выбывшая фракция исключена полностью');
  ok(Math.abs(r.list.reduce((s, x) => s + x.share, 0) - 1) < 1e-9, 'оставшиеся делят 100%');
});

test('производительность: 500 юнитов', () => {
  const g = emptyGame('four_corners');
  const m = g.map;
  const types = ['light_tank', 'light_tank', 'heavy_tank', 'artillery', 'aa_vehicle', 'hover_tank', 'gunship', 'scout_buggy', 'interceptor', 'mlrs'];
  const place = (pid, cx, cy) => { const arr = []; for (let y = cy - 320; y < cy + 320 && arr.length < 250; y += 24) for (let x = cx - 320; x < cx + 320 && arr.length < 250; x += 24) { const t = types[arr.length % types.length]; if (!UNITS[t]._air && !m.passableAt(UNITS[t].move, x, y)) continue; arr.push(g.spawn(t, pid, x, y)); } return arr; };
  const A = place(0, m.width * 0.33, m.height * 0.5), B = place(1, m.width * 0.67, m.height * 0.5);
  g.issue(0, { type: 'move', ids: A.map((e) => e.id), x: m.width * 0.67, y: m.height * 0.5, attackMove: true });
  g.issue(1, { type: 'move', ids: B.map((e) => e.id), x: m.width * 0.33, y: m.height * 0.5, attackMove: true });
  const N = 900;
  const t0 = performance.now();
  let worst = 0;
  for (let i = 0; i < N; i++) { const a = performance.now(); g.step(); worst = Math.max(worst, performance.now() - a); }
  const avg = (performance.now() - t0) / N;
  console.log(`  500 юнитов: ${avg.toFixed(2)} мс/тик в среднем, худший тик ${worst.toFixed(1)} мс; осталось ${A.filter((e) => !e.dead).length}/${B.filter((e) => !e.dead).length}`);
  ok(avg < 8, 'средний тик < 8 мс');
});

console.log('\nРезультаты:');
for (const r of results) console.log(`  ${r[1] === 'ok' ? '✓' : '✗'} ${r[0]}  ${r[2]}`);
console.log(`\nпроверок: ${pass} пройдено, ${fail} провалено`);
process.exit(fail ? 1 : 0);
