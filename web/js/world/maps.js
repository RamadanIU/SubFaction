// Список карт и фабрика createMap(mapId, seed, playerCount). Владелец: «Мир». Без DOM.
import { GameMap } from './map.js';
import { TILE } from '../core/constants.js';
import { RNG } from '../core/util.js';
import { generate, GENERATORS } from './mapgen.js';

export const MAP_LIST = [
  { id: 'two_shores', name: 'Два берега', desc: 'Извилистая река делит долину пополам. Броды, песчаный перешеек и остров в центре.', players: 2, minPlayers: 2, size: 'M', theme: 'temperate' },
  { id: 'isthmus', name: 'Перешеек', desc: 'Два материка связаны узкой полосой суши. По бокам — море и островки.', players: 2, minPlayers: 2, size: 'S', theme: 'coast' },
  { id: 'canyon', name: 'Каньон', desc: 'Пустынные хребты с узкими перевалами. Оазис и богатый центральный проход.', players: 2, minPlayers: 2, size: 'M', theme: 'desert' },
  { id: 'crater', name: 'Кратер', desc: 'Кольцевой хребет вулканического кратера с четырьмя проходами. Внутри — богатые месторождения.', players: 4, minPlayers: 2, size: 'M', theme: 'volcanic' },
  { id: 'four_corners', name: 'Четыре угла', desc: 'Симметричная равнина на четверых: центральное озеро, ручьи с бродами, холмы.', players: 4, minPlayers: 2, size: 'L', theme: 'temperate' },
  { id: 'archipelago', name: 'Архипелаг', desc: 'Тропические острова. Без флота, авиации или ховеров к врагу не добраться.', players: 4, minPlayers: 2, size: 'L', theme: 'tropical' },
  { id: 'delta', name: 'Дельта', desc: 'Огромная равнина с рекой, рукавами дельты, заливами и островами. До шести игроков.', players: 6, minPlayers: 2, size: 'XL', theme: 'delta' },
  { id: 'eight_winds', name: 'Восемь ветров', desc: 'Восемь баз по кругу. Соседей разделяют то реки с бродами, то хребты с перевалом; в центре — озеро с богатым островом.', players: 8, minPlayers: 2, size: 'XL', theme: 'temperate' },
  { id: 'plateau', name: 'Плато', desc: 'Несимметричная. Синие — крепость на плато: один пандус, тайная долина и узкое ущелье. Красные — открытая равнина с богатыми копями рядом.', players: 2, minPlayers: 2, size: 'M', theme: 'desert', asym: true },
  { id: 'three_roads', name: 'Три дороги', desc: 'Несимметричная. Ущелье на севере, коса через озеро в центре и южная равнина с копями. У каждой стороны свой короткий путь и своё слабое место.', players: 2, minPlayers: 2, size: 'M', theme: 'temperate', asym: true },
  { id: 'peninsula', name: 'Полуостров', desc: 'Несимметричная. Синие — на полуострове за узким перешейком, их запасные копи на островах. Красные — на материке: копей на суше больше, но берег открыт для флота.', players: 2, minPlayers: 2, size: 'M', theme: 'coast', asym: true },
  { id: 'random', name: 'Случайная', desc: 'Карта генерируется по зерну: тип местности, вода и горы — каждый раз новые.', players: 8, minPlayers: 2, size: '?', theme: 'random' },
];

const THEMES = {
  two_shores: 'temperate', isthmus: 'coast', canyon: 'desert', crater: 'volcanic',
  four_corners: 'temperate', archipelago: 'tropical', delta: 'delta', eight_winds: 'temperate', plateau: 'desert', three_roads: 'temperate', peninsula: 'coast', wilds: 'temperate',
};
const SIZE_OF = { two_shores: 'M', isthmus: 'S', canyon: 'M', crater: 'M', four_corners: 'L', archipelago: 'L', delta: 'XL', eight_winds: 'XL' };

// Выбор подмножества стартов: максимизируем минимальное попарное расстояние, предпочитаем объединения орбит симметрии.
function chooseStarts(starts, orbits, k) {
  const n = starts.length;
  if (k >= n) return orderStarts(starts.map((_, i) => i), starts);
  const orbitOf = new Int32Array(n);
  orbits.forEach((o, oi) => o.forEach((i) => { orbitOf[i] = oi; }));
  const d = (a, b) => Math.hypot(starts[a].x - starts[b].x, starts[a].y - starts[b].y);
  let best = null, bestScore = -Infinity;
  const combo = [];
  const rec = (from) => {
    if (combo.length === k) {
      let mn = Infinity, sum = 0;
      for (let i = 0; i < k; i++) for (let j = i + 1; j < k; j++) { const dd = d(combo[i], combo[j]); mn = Math.min(mn, dd); sum += dd; }
      // объединение целых орбит => честная симметрия
      const cnt = new Map();
      for (const i of combo) cnt.set(orbitOf[i], (cnt.get(orbitOf[i]) || 0) + 1);
      let whole = true;
      for (const [oi, c] of cnt) if (c !== orbits[oi].length) whole = false;
      // rot4 при 2 игроках — диагональная пара ок (это часть орбиты, но симметрична под rot180)
      const score = mn + sum * 1e-4 + (whole ? 1e6 : 0) + (k === 2 && isOpposite(combo) ? 1e6 : 0);
      if (score > bestScore) { bestScore = score; best = combo.slice(); }
      return;
    }
    for (let i = from; i < n; i++) { combo.push(i); rec(i + 1); combo.pop(); }
  };
  const W = Math.max(...starts.map((s) => s.x)) + Math.min(...starts.map((s) => s.x));
  const H = Math.max(...starts.map((s) => s.y)) + Math.min(...starts.map((s) => s.y));
  function isOpposite([a, b]) { return Math.abs(starts[a].x + starts[b].x - W) < 1 && Math.abs(starts[a].y + starts[b].y - H) < 1; }
  rec(0);
  return orderStarts(best, starts);
}
// Порядок: первые двое — максимально далеко друг от друга, далее — жадно самые далёкие.
function orderStarts(idx, starts) {
  if (idx.length <= 1) return idx;
  const d = (a, b) => Math.hypot(starts[a].x - starts[b].x, starts[a].y - starts[b].y);
  let bi = 0, bj = 1, bd = -1;
  for (let i = 0; i < idx.length; i++) for (let j = i + 1; j < idx.length; j++) { const dd = d(idx[i], idx[j]); if (dd > bd + 1e-6) { bd = dd; bi = i; bj = j; } }
  const out = [idx[bi], idx[bj]];
  const rest = idx.filter((_, i) => i !== bi && i !== bj);
  while (rest.length) {
    let best = 0, bv = -1;
    rest.forEach((r, i) => { const v = Math.min(...out.map((o) => d(o, r))); if (v > bv + 1e-6) { bv = v; best = i; } });
    out.push(rest.splice(best, 1)[0]);
  }
  return out;
}

const MAX_PLAYERS = { two_shores: 2, isthmus: 2, canyon: 2, crater: 4, four_corners: 4, archipelago: 4, delta: 6, eight_winds: 8 };

/** createMap(mapId, seed, playerCount) -> GameMap. Неизвестный id -> первая карта. */
export function createMap(mapId, seed = 1, playerCount = 2) {
  seed = (seed >>> 0) || 1;
  playerCount = Math.max(1, playerCount | 0 || 2);
  let kind = mapId;
  let name, desc;
  let size;
  if (mapId === 'random') {
    const rng = new RNG(seed ^ 0xa5a5a5);
    const fitting = Object.keys(MAX_PLAYERS).filter((k) => MAX_PLAYERS[k] >= playerCount);
    if (rng.next() < 0.4 || !fitting.length) kind = 'wilds';
    else kind = fitting[Math.floor(rng.next() * fitting.length)];
    seed = (seed * 747796405 + 2891336453) >>> 0;
    const base = MAP_LIST.find((m) => m.id === kind);
    name = 'Случайная: ' + (base ? base.name : 'Дикие земли');
    desc = base ? base.desc : 'Случайный рельеф: материки, озёра и горные гряды.';
    size = SIZE_OF[kind] || (playerCount > 4 ? 'XL' : playerCount > 2 ? 'L' : 'M');
  } else if (!GENERATORS[mapId] || mapId === 'wilds') {
    if (mapId !== 'wilds') kind = MAP_LIST[0].id;
  }
  const info = MAP_LIST.find((m) => m.id === kind);
  name ??= info ? info.name : 'Дикие земли';
  desc ??= info ? info.desc : '';
  size ??= info ? info.size : 'M';

  const g = generate(kind, seed, playerCount);
  let theme = THEMES[kind] || 'temperate';
  if (kind === 'wilds') theme = ['temperate', 'coast', 'desert', 'volcanic', 'temperate'][new RNG(seed ^ 0x77).int(0, 4)];
  const allStarts = g.starts.map((s) => ({ x: s.u * TILE, y: s.v * TILE }));
  const order = chooseStarts(allStarts, g.startOrbits, Math.min(playerCount, allStarts.length));
  const starts = order.map((i) => allStarts[i]);
  const pools = g.pools.map((p) => ({ x: p.u * TILE, y: p.v * TILE }));
  return new GameMap({
    id: mapId === 'random' ? 'random' : kind, name, desc, size, w: g.w, h: g.h, tiles: g.tiles,
    starts, allStarts, pools, theme, elev: g.e, seed, symmetry: g.sym, kind,
    landConnected: GENERATORS[kind].move === 'land',
  });
}
