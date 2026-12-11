// Headless-матчи пользовательских ботов (без браузера). Владелец: «Боты».
//
//   node tests/bot-test.mjs --bot bots/example-bot.js --vs normal --map two_shores --seed 1 --max 30 --log 60
//   node tests/bot-test.mjs --bot my-bot.js --vs other-bot.js          # бот против бота
//   node tests/bot-test.mjs --bot my-bot.js --vs hard --maps all --seeds 1,2,3   # серия
//
// --vs: easy|normal|hard|brutal|invincible или путь к файлу бота. --max — минут игрового времени.
// Печатает победителя, время, доход, армию, ошибки бота и время его update().
import { readFileSync } from 'node:fs';
import { Game } from '../js/core/game.js';
import { MAP_LIST } from '../js/world/maps.js';
import { validateBot } from '../js/bots/runner.js';

const args = process.argv.slice(2);
const arg = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? (args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : true) : d; };
const LEVELS = ['easy', 'normal', 'hard', 'brutal', 'invincible'];

function side(spec, i) {
  if (LEVELS.includes(spec)) return { name: `${spec}#${i}`, ai: spec };
  const code = readFileSync(spec, 'utf8');
  const v = validateBot(code);
  if (!v.ok) { console.error(`Ошибка в боте ${spec}: ${v.error}`); process.exit(2); }
  return { name: `${v.name || spec}#${i}`, ai: 'bot', bot: { name: v.name || spec, code } };
}

function runMatch(map, seed, specs, maxMin, logEvery, quiet) {
  const players = specs.map((s, i) => ({ ...side(s, i), team: i }));
  const g = new Game({ mapId: map, seed, players, localPlayer: -1 });
  const maxTicks = maxMin * 60 * 30;
  let nextLog = logEvery || Infinity;
  const t0 = performance.now();
  while (!g.over && g.tick < maxTicks) {
    g.step();
    if (g.time >= nextLog) { nextLog += logEvery; if (!quiet) log(g); }
  }
  const ms = performance.now() - t0;
  const res = {
    map: g.map.id, seed, time: +g.time.toFixed(0), over: g.over, winnerTeam: g.winnerTeam,
    winner: g.winnerTeam != null ? g.players.find((p) => p.team === g.winnerTeam)?.name : (g.over ? 'ничья' : 'нет (время)'),
    score: g.players.map((p) => ({ name: p.name, defeated: p.defeated, income: +p.income.toFixed(1), earned: Math.round(p.stats.earned), kills: p.stats.kills, lost: p.stats.unitsLost, value: armyValue(g, p.id) })),
    bots: g.ais.filter((a) => a.isBot).map((a) => a.describe()),
    realSec: +(ms / 1000).toFixed(1),
  };
  return res;
}

function armyValue(g, pid) {
  let v = 0;
  for (const e of g.list) if (!e.dead && e.owner === pid && !e.def.isBuilding) v += e.def.cost;
  return v;
}

function log(g) {
  const parts = g.players.map((p) => {
    const c = {};
    for (const e of g.list) if (!e.dead && e.owner === p.id && (!e.def.isBuilding || e.built >= 1)) c[e.type] = (c[e.type] || 0) + 1;
    const top = Object.entries(c).sort((a, b) => b[1] - a[1]).slice(0, 7).map(([k, n]) => `${k}:${n}`).join(' ');
    return `${p.name}${p.defeated ? '✕' : ''} кр=${Math.round(p.credits)} доход=${p.income.toFixed(0)} | ${top}`;
  });
  console.log(`t=${Math.round(g.time)}s  ` + parts.join('  ||  '));
}

const bot = arg('bot');
if (!bot || bot === true) { console.log('Использование: node tests/bot-test.mjs --bot <файл.js> [--vs normal|<файл.js>] [--map two_shores|--maps all] [--seed 1|--seeds 1,2] [--max 30] [--log 60]'); process.exit(1); }
const vs = arg('vs', 'normal');
const maps = arg('maps') ? (arg('maps') === 'all' ? MAP_LIST.filter((m) => m.id !== 'random').map((m) => m.id) : String(arg('maps')).split(',')) : [arg('map', 'two_shores')];
const seeds = String(arg('seeds', arg('seed', 1))).split(',').map(Number);
const maxMin = +arg('max', 30);
const logEvery = +arg('log', 0);
let wins = 0, total = 0;
for (const map of maps) for (const seed of seeds) {
  const r = runMatch(map, seed, [bot, vs], maxMin, logEvery, maps.length * seeds.length > 1);
  total++;
  if (r.winnerTeam === 0) wins++;
  console.log(JSON.stringify(r));
}
if (total > 1) console.log(`Итого: бот победил ${wins} из ${total}`);
