// Проверка Bot API: каждая функция вызывается и возвращает данные ожидаемой формы, туман войны соблюдается,
// ошибки бота не роняют игру, документация BOT_API.md актуальна. Владелец: «Боты».
//   node tests/bot-api-test.mjs
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { Game } from '../js/core/game.js';
import { compileBot, validateBot } from '../js/bots/runner.js';
import { listBots, getBot, saveBot, exportBots, importBots } from '../js/bots/store.js';
import { canSee } from '../js/sim/common.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
let fails = 0;
const ok = (cond, msg) => { if (!cond) { fails++; console.error('FAIL:', msg); } else console.log('ok  ', msg); };

// ---------- компиляция: все поддерживаемые формы
ok(validateBot('return { update(api) {} };').ok, 'форма return {update}');
ok(validateBot('export default { update(api) {} };').ok, 'форма export default');
ok(validateBot('function update(api) {}').ok, 'форма функций верхнего уровня');
ok(validateBot('return function (api) {};').ok, 'форма return function');
ok(!validateBot('return { init() {} };').ok, 'без update — ошибка');
ok(!validateBot('return {').ok, 'синтаксическая ошибка распознаётся');
ok(validateBot('const BOT_NAME = "X"; function update(){}').name === 'X', 'BOT_NAME читается');
ok(compileBot('return { update(){ return typeof window + typeof document + typeof fetch + typeof globalThis; } };')().update() === 'undefinedundefinedundefinedundefined', 'глобальные объекты затенены');

// ---------- экспорт и импорт всех ботов одним файлом
{
  const mem = new Map(); let quota = Infinity;
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: (k) => mem.get(k) ?? null,
    setItem: (k, v) => { if (v.length > quota) throw new Error('QuotaExceededError'); mem.set(k, v); },
  } });
  const names = () => listBots().map((b) => b.name).join('|');
  const throws = (text) => { try { importBots(text); return null; } catch (err) { return err.message; } };
  const A = 'function update(api) { /* «Ёж» \u2028 <b> \\ */ }\n', B = 'return { update() {} };';
  saveBot({ name: 'А', code: A }); saveBot({ name: 'Б', code: B }); saveBot({ name: 'Битый', code: 'return {' });
  const before = listBots(), file = exportBots();
  let r = importBots(file);
  ok(r.added === 0 && r.skipped === 3 && names() === 'А|Б|Битый', 'импорт: повторный импорт ничего не дублирует');
  mem.clear();
  r = importBots('\uFEFF' + file);
  const after = listBots();
  ok(r.added === 3 && r.bad === 0 && before.every((b, i) => ['name', 'code', 'created', 'updated'].every((k) => b[k] === after[i][k])), 'импорт: в пустом браузере боты восстановлены полностью');
  ok(new Set(after.map((b) => b.id)).size === 3, 'импорт: id уникальны');
  saveBot({ id: after[0].id, name: 'А', code: B });
  r = importBots(file);
  ok(r.added === 1 && r.skipped === 2 && getBot(after[0].id).code === B && names() === 'А|Б|Битый|А (2)', 'импорт: изменённый бот не перезаписан, версия из файла — «А (2)»');
  r = importBots(file);
  ok(r.added === 0 && names() === 'А|Б|Битый|А (2)', 'импорт: «А (2)» повторно не добавляется');
  r = importBots(JSON.stringify({ format: 'steelfront-bots', version: 1, bots: [null, { name: 'x' }, { name: 'y', code: ' ' }, { code: A, created: 'x', updated: 1e300 }] }));
  ok(r.added === 1 && r.bad === 3 && !isNaN(new Date(listBots().at(-1).updated)), 'импорт: повреждённые записи пропущены, остальные добавлены');
  const snap = mem.get('steelfront.bots.v1');
  ok(['', 'return {}', '[]', '{}', 'null', '{"format":"steelfront-bots"}'].every((t) => /не файл экспорта/.test(throws(t))), 'импорт: чужой файл отклонён');
  ok(/более новой версии/.test(throws('{"format":"steelfront-bots","version":99,"bots":[]}')), 'импорт: файл более новой версии отклонён');
  quota = snap.length;
  ok(/переполнено/.test(throws(JSON.stringify({ format: 'steelfront-bots', version: 1, bots: [{ name: 'Большой', code: '//' + 'x'.repeat(5000) }] }))) && mem.get('steelfront.bots.v1') === snap, 'импорт: при переполнении хранилища список не меняется');
  delete globalThis.localStorage;
}

// ---------- полный прогон API внутри матча
const probe = `
function init(api) { api.memory.calls = 0; api.memory.errors = []; }
function update(api) {
  const m = api.memory; m.calls++;
  const chk = (c, n) => { if (!c) m.errors.push(n + ' @' + api.tick); };
  chk(typeof api.time === 'number' && typeof api.tick === 'number', 'time/tick');
  const me = api.me; chk(me.id === 0 && typeof me.credits === 'number' && me.start && me.unitCap > 0, 'me');
  chk(api.players().length === 2 && api.enemyPlayers().length === 1, 'players');
  chk(api.rules.TILE === 20 && api.rules.nuke.radius > 0, 'rules');
  chk(api.units.light_tank.cost > 0 && api.def('hq').isHQ && api.units.gunship.isAir && api.units.extractor.producedBy.length === 0, 'units');
  chk(api.dpsVs('light_tank', 'heavy_tank') > 0 && api.dpsVs('light_tank', 'gunship') === 0, 'dpsVs');
  chk(api.timeToKill('light_tank', 'builder') > 0 && api.timeToKill('aa_vehicle', 'light_tank') === Infinity, 'timeToKill');
  chk(api.hitDamage(api.units.light_tank.weapons[0], 'heavy_tank') === 18, 'hitDamage 24-6');
  chk(api.map.width === api.map.w * 20 && api.map.starts.length >= 2, 'map');
  chk(typeof api.terrain(me.start.x, me.start.y) === 'string' && api.terrain(-50, -50) === null, 'terrain');
  chk(api.passable('air', 10, 10) === true, 'passable');
  chk(api.reachable('land', me.start.x, me.start.y + 80, me.start.x + 40, me.start.y + 80), 'reachable');
  const pools = api.pools(); chk(pools.length > 0 && pools.every((p) => ['mine','ally','enemy','free','unknown'].includes(p.state)), 'pools');
  const hq = api.hq(); chk(!!hq && hq.mine && hq.isBuilding && Array.isArray(hq.queue), 'hq');
  chk(api.my().length >= 3 && api.myBuildings().length >= 1 && api.builders().length >= 1, 'my*');
  chk(api.count('hq').ready === 1, 'count');
  chk(api.get(hq.id).id === hq.id, 'get');
  chk(api.near(hq.x, hq.y, 300, 'mine').length >= 1, 'near');
  chk(api.canConstruct('land_factory') && !api.canConstruct('fabricator'), 'canConstruct');
  chk(api.canProduce(hq.id, 'builder') && !api.canProduce(hq.id, 'light_tank'), 'canProduce');
  chk(api.requirementsMet('extractor') && !api.requirementsMet('nuke_silo'), 'requirementsMet');
  const spot = api.findBuildSpot('land_factory', hq.x, hq.y + 200, 600); chk(spot && api.canPlace('land_factory', spot.x, spot.y), 'findBuildSpot/canPlace');
  chk(api.random() >= 0 && api.random() < 1, 'random');
  for (const e of api.enemies()) chk(e.enemy && e.orders === undefined, 'enemy view hides orders');
  if (m.calls === 1) {
    const b = api.builders();
    const p = pools.filter((q) => q.state !== 'mine').sort((a, c) => api.dist(a, hq) - api.dist(c, hq))[0];
    chk(api.build(b[0], 'extractor', p.x, p.y), 'build extractor');
    chk(api.build(b[1], 'land_factory', spot.x, spot.y), 'build factory');
    chk(api.produce(hq, 'builder', 2), 'produce');
    chk(api.cancel(hq, 'builder', 1), 'cancel');
    chk(api.setRepeat(hq, false), 'setRepeat');
    chk(api.rally(hq, hq.x, hq.y + 150), 'rally');
    chk(!api.upgrade(hq), 'upgrade hq -> false');
    chk(!api.build(b[0], 'extractor_t2', p.x, p.y), 'build t2 directly -> false');
    chk(api.count('extractor').planned === 1, 'count planned');
  }
  if (m.calls === 400) {
    const f = api.myReady('land_factory')[0];
    chk(!!f, 'factory built');
    if (f) { chk(api.produce(f, 'light_tank', 3), 'produce tanks'); }
    const ex = api.myReady('extractor')[0];
    chk(!!ex && api.upgrade(ex) && !api.upgrade(ex), 'upgrade once');
    chk(ex && api.cancelUpgrade(ex), 'cancelUpgrade');
  }
  if (m.calls === 900) {
    const tanks = api.myUnits('light_tank');
    chk(tanks.length >= 1, 'tanks produced');
    if (tanks.length) {
      chk(api.move(tanks, hq.x + 100, hq.y + 250), 'move');
      chk(api.attackMove(tanks, hq.x + 120, hq.y + 260, { queue: true }), 'attackMove queue');
      chk(api.patrol(tanks, [{ x: hq.x, y: hq.y + 300 }, { x: hq.x + 100, y: hq.y + 300 }]), 'patrol');
      chk(api.guard(tanks, hq), 'guard');
      chk(api.stop(tanks), 'stop');
    }
    const path = api.findPath('land', hq.x, hq.y + 100, hq.x + 300, hq.y + 300);
    chk(path === null || Array.isArray(path), 'findPath');
    chk(api.pathLength('air', 0, 0, 30, 40) === 50, 'pathLength air');
    chk(api.knownEnemyBuildings().every((r) => r.seenAt != null), 'knownEnemyBuildings');
    chk(api.nukesInFlight().length === 0, 'nukesInFlight');
  }
  for (const ev of api.events) chk(typeof ev.type === 'string' && typeof ev.time === 'number', 'event shape');
}
return { init, update };`;

const g = new Game({ mapId: 'two_shores', seed: 7, players: [{ name: 'probe', ai: 'bot', bot: { name: 'probe', code: probe } }, { name: 'n', ai: 'normal' }], localPlayer: -1 });
const bot = g.ais[0];
let fogLeak = 0;
const types = new Set();
for (let i = 0; i < 6000 && !g.over; i++) {
  g.step();
  if (i % 60 === 0) {
    // честность: каждый враг в снимке бота действительно виден его команде
    bot.api._cache = null;
    for (const v of bot.api.enemies()) { const e = g.get(v.id); if (!e || !canSee(g, 0, e)) fogLeak++; }
  }
}
// события: накопленные типы
g.on('produced', () => {});
const m = bot.api.memory;
ok(bot.errors === 0, `бот без исключений (errors=${bot.errors} ${bot.lastError || ''})`);
ok(m.calls >= 900, `update вызывался (${m.calls} раз)`);
ok(m.errors.length === 0, 'все проверки API внутри матча: ' + (m.errors.slice(0, 8).join('; ') || 'чисто'));
ok(fogLeak === 0, 'враги видны боту только сквозь туман своей команды');

// ---------- события доходят
{
  const evs = [];
  const code = 'function update(api){ for (const e of api.events) api.memory.t = (api.memory.t||[]).concat(e.type); } return {update, onEvent(ev, api){ api.memory.n = (api.memory.n||0)+1; }};';
  const g2 = new Game({ mapId: 'isthmus', seed: 3, players: [{ name: 'b', ai: 'bot', bot: { name: 'b', code } }, { name: 'h', ai: 'hard' }], localPlayer: -1 });
  for (let i = 0; i < 30 * 600 && !g2.over; i++) g2.step();
  const t = new Set(g2.ais[0].api.memory.t || []);
  for (const need of ['lost', 'damaged']) ok(t.has(need), `событие ${need} доставлено`);
  ok((g2.ais[0].api.memory.n || 0) === (g2.ais[0].api.memory.t || []).length, 'onEvent вызван для каждого события');
  evs.push(...t);
}

// ---------- бот с ошибками не ломает игру
{
  const g3 = new Game({ mapId: 'isthmus', seed: 1, players: [{ name: 'bad', ai: 'bot', bot: { name: 'bad', code: 'return { update(api) { throw new Error("boom"); } };' } }, { name: 'e', ai: 'easy' }], localPlayer: -1 });
  const orig = console.error; console.error = () => {};
  for (let i = 0; i < 600; i++) g3.step();
  console.error = orig;
  ok(g3.ais[0].errors > 10 && g3.tick === 600, 'исключения бота перехватываются, игра идёт');
  const g4 = new Game({ mapId: 'isthmus', seed: 1, players: [{ name: 'syn', ai: 'bot', bot: { name: 'syn', code: 'return {' } }, { name: 'e', ai: 'easy' }], localPlayer: -1 });
  for (let i = 0; i < 60; i++) g4.step();
  ok(g4.ais[0].lastError && g4.ais[0].bot === null, 'синтаксическая ошибка: бот не запускается, игра идёт');
}

// ---------- детерминизм: одинаковое зерно — одинаковый исход
{
  const code = readFileSync(join(ROOT, 'bots/example-bot.js'), 'utf8');
  const run = () => { const gg = new Game({ mapId: 'isthmus', seed: 5, players: [{ name: 'a', ai: 'bot', bot: { name: 'a', code } }, { name: 'b', ai: 'easy' }], localPlayer: -1 }); for (let i = 0; i < 30 * 240; i++) gg.step(); return gg.players.map((p) => Math.round(p.stats.earned) + ':' + p.stats.unitsBuilt).join('|'); };
  const a = run(), b = run();
  ok(a === b, `детерминизм (${a})`);
}

// ---------- документация актуальна
try { execFileSync(process.execPath, [join(ROOT, 'tools/gen-bot-docs.mjs'), '--check'], { stdio: 'pipe' }); ok(true, 'BOT_API.md актуален'); }
catch { ok(false, 'BOT_API.md устарел — запустите node tools/gen-bot-docs.mjs'); }

console.log(fails ? `\n${fails} проверок не прошло` : '\nВсе проверки пройдены');
process.exit(fails ? 1 : 0);
