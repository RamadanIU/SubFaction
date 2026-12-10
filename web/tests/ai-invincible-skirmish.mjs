// Стенд стычек: равные по стоимости армии ставятся друг против друга, дохода нет; каждой армией управляет свой ИИ.
// Меряет качество тактики и микроконтроля: сколько стоимости армии осталось у каждой стороны.
// node tests/ai-invincible-skirmish.mjs [--a invincible] [--b brutal] [--comp mix] [--n 8]
import { Game } from '../js/core/game.js';
import { UNITS } from '../js/data/units.js';

const args = process.argv.slice(2);
const arg = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const COMPS = {
  lt: ['light_tank', 'light_tank', 'light_tank', 'light_tank'],
  mix: ['light_tank', 'light_tank', 'light_tank', 'artillery', 'light_tank', 'aa_vehicle'],
  heavy: ['heavy_tank', 'light_tank', 'mlrs', 'heavy_tank', 'artillery'],
  hover: ['hover_tank', 'hover_tank', 'light_tank'],
};

export function skirmish({ a = 'invincible', b = 'brutal', comp = 'mix', n = 8, seed = 1, map = 'four_corners', dist = +arg('dist', 380), time = 70 }) {
  const g = new Game({ mapId: map, seed, players: [{ name: 'A', ai: a }, { name: 'B', ai: b }], startCredits: 0 });
  for (const p of g.players) p.incomeMult = 0;
  // каждой стороне — армия у середины линии между базами (внутри «своей» половины)
  const s0 = g.players[0].start, s1 = g.players[1].start;
  const mx = (s0.x + s1.x) / 2, my = (s0.y + s1.y) / 2;
  const l = Math.hypot(s1.x - s0.x, s1.y - s0.y);
  const ux = (s1.x - s0.x) / l, uy = (s1.y - s0.y) / l;
  const list = COMPS[comp];
  const ids = [[], []];
  for (let side = 0; side < 2; side++) {
    const sg = side ? 1 : -1;
    for (let i = 0; i < n * list.length / 4; i++) {
      const type = list[i % list.length];
      const row = Math.floor(i / 6), col = (i % 6) - 2.5;
      let x = mx + ux * sg * (dist / 2 + row * 30) - uy * col * 32, y = my + uy * sg * (dist / 2 + row * 30) + ux * col * 32;
      const np = g.pathfinder.nearestPassable('land', x, y, 20); if (np) { x = np.x; y = np.y; }
      const e = g.spawn(type, side, x, y);
      ids[side].push(e.id);
    }
  }
  const value = (side) => ids[side].reduce((s, id) => { const e = g.get(id); return s + (e ? e.def.cost * e.hp / e.def.hp : 0); }, 0);
  const v0 = [value(0), value(1)];
  const T = time * 30;
  for (let i = 0; i < T && !g.over; i++) g.step();
  const v1 = [value(0), value(1)];
  return { a, b, comp, start: v0.map(Math.round), end: v1.map(Math.round) };
}

const r = [];
const a = arg('a', 'invincible'), b = arg('b', 'brutal'), n = +arg('n', 8);
for (const comp of (arg('comp', 'lt,mix,heavy,hover')).split(',')) {
  for (const seed of [1, 2, 3]) {
    for (const swap of [false, true]) {
      const res = skirmish({ a: swap ? b : a, b: swap ? a : b, comp, n, seed, map: ['four_corners', 'two_shores', 'canyon'][seed - 1] });
      const ea = swap ? res.end[1] : res.end[0], eb = swap ? res.end[0] : res.end[1];
      r.push({ comp, seed, swap, ea, eb });
      console.log(`${comp.padEnd(6)} seed${seed} ${swap ? 'B-сторона' : 'A-сторона'}: ${a} осталось ${ea}  |  ${b} осталось ${eb}`);
    }
  }
}
const sa = r.reduce((s, x) => s + x.ea, 0), sb = r.reduce((s, x) => s + x.eb, 0);
console.log(`ИТОГ: ${a} ${sa}  vs  ${b} ${sb}  (побед ${r.filter((x) => x.ea > x.eb).length}/${r.length})`);
