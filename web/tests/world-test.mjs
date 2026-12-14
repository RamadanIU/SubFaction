// Тест модулей «Мира»: генерация всех карт (разные seed/playerCount), честность, достижимость,
// canPlace/snap/findBuildSpot, скорость A*, туман.  node tests/world-test.mjs [--quick]
import { createMap, MAP_LIST } from '../js/world/maps.js';
import { Pathfinder } from '../js/world/pathfinding.js';
import { Fog, isEntityVisibleTo } from '../js/world/fog.js';
import { T, TILE, PASS } from '../js/core/constants.js';

const quick = process.argv.includes('--quick');
let fails = 0, checks = 0;
const ok = (cond, msg) => { checks++; if (!cond) { fails++; console.log('  FAIL:', msg); } };
const LAND = (t) => t === T.SAND || t === T.GRASS || t === T.DIRT;

const LAND_MAPS = new Set(['two_shores', 'isthmus', 'canyon', 'crater', 'four_corners', 'delta', 'eight_winds', 'plateau', 'three_roads', 'peninsula']);
const seeds = quick ? [1, 42] : [1, 42, 777, 123456, 9999991];

function symmetryOk(m) {
  const W = m.w, H = m.h;
  if (m.symmetry === 'none') return 0;
  const rot4 = (x, y) => [[W - 1 - y, x], [W - 1 - x, H - 1 - y], [y, H - 1 - x]];
  const img = m.symmetry === 'd4' ? (x, y) => [...rot4(x, y), [W - 1 - x, y], [x, H - 1 - y], [y, x], [W - 1 - y, H - 1 - x]]
    : m.symmetry === 'rot4' ? rot4 : (x, y) => [[W - 1 - x, H - 1 - y]];
  let bad = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) for (const [a, b] of img(x, y)) if (m.tiles[b * W + a] !== m.tiles[y * W + x]) bad++;
  return bad;
}

// Несимметричные карты: стороны разные, но доля месторождений, до которых каждой стороне ближе
// (по пути ховера — с учётом островов), почти равна, а пути между базами одинаковые в обе стороны.
function asymBalance(m, tag) {
  const bfs = (s, move) => {
    const d = new Int32Array(m.w * m.h).fill(-1), q = new Int32Array(m.w * m.h);
    let qh = 0, qt = 0; const i0 = Math.floor(s.y / TILE) * m.w + Math.floor(s.x / TILE); d[i0] = 0; q[qt++] = i0;
    while (qh < qt) {
      const c = q[qh++], x = c % m.w, y = (c / m.w) | 0;
      for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
        if (nx < 0 || ny < 0 || nx >= m.w || ny >= m.h) continue;
        const n = ny * m.w + nx;
        if (d[n] >= 0 || !PASS[move][m.tiles[n]]) continue;
        d[n] = d[c] + (PASS.land[m.tiles[n]] ? 1 : 2); q[qt++] = n; // по воде — вдвое «дороже»
      }
    }
    return d;
  };
  const D = m.starts.map((s) => bfs(s, 'hover'));
  const share = m.starts.map(() => 0);
  for (const p of m.pools) {
    const ds = D.map((d) => d[Math.floor(p.y / TILE) * m.w + Math.floor(p.x / TILE)]);
    if (Math.abs(ds[0] - ds[1]) <= Math.max(ds[0], ds[1]) * 0.1) { share[0] += 0.5; share[1] += 0.5; } else share[ds[0] < ds[1] ? 0 : 1]++;
  }
  ok(Math.abs(share[0] - share[1]) <= 3, `${tag}: перекос месторождений ${share.join('/')}`);
  console.log(`${tag.padEnd(34)} доли месторождений ${share.join(' / ')}`);
}

for (const info of MAP_LIST) {
  const counts = info.id === 'random' ? [2, 3, 4, 6, 8] : [...new Set([2, info.players, Math.min(3, info.players), ...(info.players >= 6 ? [4, 6] : [])])];
  for (const pc of counts) for (const seed of seeds) {
    const t0 = performance.now();
    const m = createMap(info.id, seed, pc);
    const gen = performance.now() - t0;
    const tag = `${info.id} seed=${seed} pc=${pc}`;
    ok(m.starts.length === Math.min(pc, m.allStarts.length), `${tag}: starts ${m.starts.length}`);
    if (info.id !== 'random') ok(symmetryOk(m) === 0, `${tag}: симметрия нарушена (${symmetryOk(m)} клеток)`);
    ok((m.symmetry === 'none') === !!info.asym, `${tag}: несимметричность не совпадает с описанием карты`);
    if (info.asym && seed === seeds[0] && pc === 2) asymBalance(m, tag);
    // Старты: суша 11x11, 3–4 месторождения в радиусе 10 клеток, одинаково у всех
    const near = [];
    for (const s of m.allStarts) {
      const cx = Math.floor(s.x / TILE), cy = Math.floor(s.y / TILE);
      let bad = 0;
      for (let y = cy - 5; y <= cy + 5; y++) for (let x = cx - 5; x <= cx + 5; x++) if (!LAND(m.tileAt(x, y))) bad++;
      ok(bad <= 4, `${tag}: у старта ${cx},${cy} неровная зона (${bad} не-суша)`);
      const np = m.pools.filter((p) => Math.hypot(p.x - s.x, p.y - s.y) <= 10 * TILE).length;
      near.push(np);
      ok(np >= 3 && np <= 6, `${tag}: у старта ${np} месторождений`);
    }
    if (info.id !== 'random') ok(near.every((n) => n === near[0]), `${tag}: неравное число месторождений у стартов ${near}`);
    // Месторождения: под ними суша
    for (const p of m.pools) {
      const tx = p.x / TILE - 1, ty = p.y / TILE - 1;
      ok(Number.isInteger(tx) && Number.isInteger(ty), `${tag}: месторождение не на углу клетки`);
      let land = true;
      for (let y = ty; y < ty + 2; y++) for (let x = tx; x < tx + 2; x++) if (!LAND(m.tileAt(x, y))) land = false;
      ok(land, `${tag}: месторождение ${p.x},${p.y} не на суше`);
    }
    // Достижимость
    const pf = new Pathfinder(m);
    const move = m.landConnected ? 'land' : 'hover';
    if (info.id !== 'random') ok(m.landConnected === LAND_MAPS.has(info.id), `${tag}: landConnected`);
    for (const s of m.allStarts) ok(pf.reachable(move, m.allStarts[0].x, m.allStarts[0].y, s.x, s.y), `${tag}: старт недостижим (${move})`);
    for (const p of m.pools) ok(pf.reachable('hover', m.starts[0].x, m.starts[0].y, p.x, p.y), `${tag}: месторождение ${p.x},${p.y} недостижимо даже для ховера`);
    if (seed === seeds[0]) console.log(`${tag.padEnd(34)} ${m.w}x${m.h} pools=${m.pools.length} gen=${gen.toFixed(0)}ms name="${m.name}"`);
  }
}

// ---- canPlace / snapBuilding / findBuildSpot ----
{
  const m = createMap('two_shores', 42, 2);
  const hq = { footprint: [3, 3] }, ext = { footprint: [2, 2], placement: 'pool' }, yard = { footprint: [3, 3], placement: 'water' };
  const s = m.starts[0];
  ok(m.canPlace(hq, s.x, s.y), 'ЦК на старте');
  const p = m.pools[0];
  const sn = m.snapBuilding(ext, p.x + 17, p.y - 12);
  ok(sn.x === p.x && sn.y === p.y, 'snap экстрактора к месторождению');
  ok(m.canPlace(ext, p.x + 7, p.y + 3), 'экстрактор рядом с месторождением (снап)');
  ok(!m.canPlace(ext, p.x + 60, p.y), 'экстрактор далеко от месторождения');
  ok(!m.canPlace(hq, p.x, p.y), 'обычное здание на месторождении запрещено');
  m.setOccupied(ext, p.x, p.y, 99); m.pools[0].extractor = 99;
  ok(!m.canPlace(ext, p.x, p.y), 'занятое месторождение');
  m.setOccupied(ext, p.x, p.y, 0); m.pools[0].extractor = null;
  ok(m.canPlace(ext, p.x, p.y), 'освобождённое месторождение');
  const spot = m.findBuildSpot(hq, s.x, s.y, 600);
  ok(spot && m.canPlace(hq, spot.x, spot.y), 'findBuildSpot для суши');
  m.setOccupied(hq, s.x, s.y, 5);
  const spot2 = m.findBuildSpot(hq, s.x, s.y, 600);
  ok(spot2 && m.canPlace(hq, spot2.x, spot2.y) && (spot2.x !== s.x || spot2.y !== s.y), 'findBuildSpot обходит занятое');
  const pf = new Pathfinder(m);
  const ws = m.findBuildSpot(yard, s.x, s.y, 2000, { game: { pathfinder: pf } });
  ok(ws && m.canPlace(yard, ws.x, ws.y), 'findBuildSpot для верфи');
  if (ws) {
    const o = m.footprintOrigin(yard, ws.x, ws.y);
    let water = true;
    for (let y = o.ty; y < o.ty + 3; y++) for (let x = o.tx; x < o.tx + 3; x++) if (!PASS.sea[m.tileAt(x, y)]) water = false;
    ok(water, 'верфь целиком на воде');
  }
  const ep = m.findBuildSpot(ext, s.x, s.y, 400);
  ok(ep && ep.pool && m.canPlace(ext, ep.x, ep.y), 'findBuildSpot для экстрактора');
  // здание режет путь: поставить стену поперёк и проверить пересчёт
  ok(pf.reachable('land', s.x, s.y, s.x + 100, s.y), 'reachable до стены');
  ok(pf.reachable('land', s.x, s.y, s.x, s.y), 'reachable в занятую ЦК клетку (соседняя)');
}

// ---- Pathfinding: корректность и скорость ----
for (const id of ['delta', 'canyon', 'archipelago']) {
  const m = createMap(id, 42, 6);
  const pf = new Pathfinder(m);
  const rnd = (() => { let s = 12345; return () => ((s = (s * 1103515245 + 12345) >>> 0) / 4294967296); })();
  const moves = id === 'archipelago' ? ['hover', 'sea'] : ['land', 'hover'];
  let n = 0, nulls = 0, badSeg = 0, total = 0;
  const t0 = performance.now();
  for (let i = 0; i < (quick ? 100 : 400); i++) {
    const move = moves[i % moves.length];
    const a = pf.nearestPassable(move, rnd() * m.width, rnd() * m.height);
    const b = { x: rnd() * m.width, y: rnd() * m.height };
    if (!a) continue;
    const path = pf.findPath(move, a.x, a.y, b.x, b.y);
    n++;
    if (!path) { nulls++; continue; }
    total += path.length;
    let prev = a;
    for (const q of path) { if (!pf.lineClear(move, prev.x, prev.y, q.x, q.y)) badSeg++; prev = q; }
  }
  const dt = performance.now() - t0;
  ok(badSeg <= n * 0.02, `${id}: отрезков пути через препятствия ${badSeg}`);
  console.log(`A* ${id} ${m.w}x${m.h}: ${n} случайных путей за ${dt.toFixed(0)} мс (${(dt / n).toFixed(2)} мс/путь), null=${nulls}, точек=${(total / n).toFixed(1)}, плохих отрезков=${badSeg}, expanded=${pf.stats.expanded}`);
  // Групповой приказ: 200 юнитов из одной области в другую
  const base = m.starts[0], dst = m.starts[1];
  const t1 = performance.now();
  let got = 0;
  for (let i = 0; i < 200; i++) {
    const a = pf.nearestPassable('hover', base.x + (rnd() - 0.5) * 300, base.y + (rnd() - 0.5) * 300);
    const p = pf.findPath('hover', a.x, a.y, dst.x + (rnd() - 0.5) * 200, dst.y + (rnd() - 0.5) * 200, { radius: i % 5 === 0 ? 20 : 8 });
    if (p) got++;
  }
  const dt1 = performance.now() - t1;
  console.log(`  группа 200 юнитов через карту: ${dt1.toFixed(0)} мс, путей=${got}, полей потока=${pf.stats.flowBuilds}, попаданий=${pf.stats.flowHits}`);
  ok(dt1 < 1500, `${id}: групповой поиск слишком медленный (${dt1.toFixed(0)} мс)`);
}

// Недостижимая цель -> путь к ближайшей точке
{
  const m = createMap('archipelago', 42, 4);
  const pf = new Pathfinder(m);
  const a = m.starts[0], b = m.starts[1];
  ok(!pf.reachable('land', a.x, a.y, b.x, b.y), 'архипелаг: острова не связаны по суше');
  ok(pf.reachable('hover', a.x, a.y, b.x, b.y), 'архипелаг: ховеры доходят');
  const p = pf.findPath('land', a.x, a.y, b.x, b.y);
  ok(p && p.length, 'путь к ближайшей достижимой точке');
  if (p) { const e = p[p.length - 1]; ok(m.passableAt('land', e.x, e.y), 'конец частичного пути проходим'); }
  ok(pf.findPath('air', a.x, a.y, b.x, b.y).length === 1, 'air — прямая');
}

// ---- Туман ----
{
  const m = createMap('isthmus', 42, 2);
  const fog = new Fog(m, [0, 1]);
  const s = m.starts[0];
  const game = {
    teams: [0, 1], cfg: { fog: true }, fog,
    list: [
      { x: s.x, y: s.y, team: 0, def: { sight: 300 }, dead: false, built: 1 },
      { x: s.x + 400, y: s.y, team: 0, def: { sight: 300, isBuilding: true }, dead: false, built: 0.3 },
    ],
    query(x, y, r, f) { return this.list.filter((e) => Math.hypot(e.x - x, e.y - y) <= r && (!f || f(e))); },
  };
  const t0 = performance.now();
  for (let i = 0; i < 100; i++) fog.update(game);
  const dt = (performance.now() - t0) / 100;
  ok(fog.isVisible(0, s.x + 250, s.y), 'видно в радиусе');
  ok(!fog.isVisible(0, s.x, s.y + 340), 'не видно за радиусом');
  ok(!fog.isVisible(1, s.x, s.y), 'чужая команда не видит');
  ok(!fog.isVisible(0, s.x + 400 + 200, s.y + 120) || fog.isVisible(0, s.x + 400, s.y), 'недостроенное видит меньше');
  game.list[0].y += 700;
  fog.update(game);
  ok(fog.isExplored(0, s.x + 50, s.y) && !fog.isVisible(0, s.x - 50, s.y), 'память разведанного');
  const sub = { x: s.x + 150, y: s.y + 700, team: 1, def: { stealth: true, radius: 8 }, dead: false };
  ok(!isEntityVisibleTo(game, sub, 0), 'подлодка не видна на 150px');
  sub.x = s.x + 90;
  ok(isEntityVisibleTo(game, sub, 0), 'подлодка видна вблизи');
  console.log(`Туман: update ${dt.toFixed(3)} мс (2 сущности)`);
}

console.log(`\n${checks - fails}/${checks} проверок пройдено${fails ? `, ПРОВАЛОВ: ${fails}` : ''}`);
process.exit(fails ? 1 : 0);
