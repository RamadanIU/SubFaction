// Headless-матчи ИИ против ИИ. Владелец: «ИИ».
//
// Один матч:   node tests/ai-test.mjs --map two_shores --seed 3 --ais hard,easy [--max 30] [--log 60] [--verbose]
// Набор:       node tests/ai-test.mjs --suite [quick|full] [--jobs 4]
//
// Логирует каждые --log секунд игрового времени: кредиты, доход, здания/юниты по типам, состояние стратегии.
// Проверяет: нет исключений ИИ, развитие (экстракторы, заводы, армия, T2), атаки, конец игры, простой
// строителей при деньгах, бесконечное накопление денег, время update() ИИ.
import { Game } from '../js/core/game.js';
import { MAP_LIST } from '../js/world/maps.js';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import os from 'node:os';

const args = process.argv.slice(2);
const arg = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? (args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : true) : d; };

function runMatch({ map, seed, ais, max = 30, log = 0, verbose = false }) {
  let aiErrors = 0;
  const origErr = console.error;
  console.error = (...a) => { if (String(a[0]).includes('[AI]')) { aiErrors++; if (aiErrors <= 3) origErr(...a); } else origErr(...a); };
  const players = ais.map((d, i) => ({ name: `${d}#${i}`, ai: d }));
  const g = new Game({ mapId: map, seed, players });
  // замер update() каждого ИИ
  for (const ai of g.ais) {
    const orig = ai.update.bind(ai);
    ai._ms = 0; ai._n = 0; ai._max = 0;
    ai.update = (dt) => { const t0 = performance.now(); orig(dt); const ms = performance.now() - t0; ai._ms += ms; ai._n++; if (ms > ai._max) ai._max = ms; };
  }
  const st = g.players.map(() => ({ maxExt: 0, maxFact: 0, maxArmy: 0, t2At: null, expAt: null, richTime: 0, idleBuilderMoney: 0, peakCredits: 0, defeatedAt: null, unitsBuilt: 0 }));
  g.on('playerDefeated', (p) => { st[p.id].defeatedAt = g.time; });
  const maxTicks = max * 60 * 30;
  const t0 = performance.now();
  let simMs = 0;
  let nextLog = log;
  while (!g.over && g.tick < maxTicks) {
    g.step();
    if (g.tick % 30 === 0) {
      // раз в секунду — статистика
      const counts = g.players.map(() => ({}));
      const idleB = g.players.map(() => 0);
      for (const e of g.list) {
        if (e.dead || e.owner < 0) continue;
        const c = counts[e.owner];
        if (e.def.isBuilding && e.built < 1) continue;
        c[e.type] = (c[e.type] || 0) + 1;
        if (e.def.canBuild && !e.orders.length) idleB[e.owner]++;
      }
      for (const p of g.players) {
        if (p.defeated) continue;
        const c = counts[p.id], s = st[p.id];
        const ext = (c.extractor || 0) + (c.extractor_t2 || 0);
        const fact = ['land_factory', 'land_factory_t2', 'air_factory', 'air_factory_t2', 'shipyard', 'shipyard_t2', 'exp_factory'].reduce((a, k) => a + (c[k] || 0), 0);
        let army = 0; for (const k in c) { const d = g.map && g.entities && null; }
        for (const e of g.list) if (e.owner === p.id && !e.dead && !e.def.isBuilding && e.def.weapons.length && !e.def.canBuild) army++;
        s.maxExt = Math.max(s.maxExt, ext); s.maxFact = Math.max(s.maxFact, fact); s.maxArmy = Math.max(s.maxArmy, army);
        if (s.t2At == null && (c.land_factory_t2 || c.air_factory_t2 || c.shipyard_t2)) s.t2At = Math.round(g.time);
        if (s.expAt == null && (c.exp_tank || c.exp_hover || c.exp_airship)) s.expAt = Math.round(g.time);
        if (p.credits > 5000 && (g.sim?.unitCounts?.[p.id] ?? 0) < (g.cfg.unitCap || 250) * 0.9) s.richTime++;
        if (idleB[p.id] && p.credits > 800) s.idleBuilderMoney++;
        s.peakCredits = Math.max(s.peakCredits, Math.round(p.credits));
      }
      if (log && g.time >= nextLog) {
        nextLog += log;
        const line = [`t=${fmtT(g.time)}`];
        for (const p of g.players) {
          const ai = g.ais.find((a) => a.pid === p.id);
          if (p.defeated) { line.push(`  P${p.id}(${p.difficulty}) DEFEATED`); continue; }
          const c = counts[p.id];
          const d = ai?.describe?.() || {};
          const short = Object.entries(c).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${abbr(k)}${v}`).join(' ');
          line.push(`  P${p.id}(${p.difficulty}) cr=${Math.round(p.credits)} inc=${p.income.toFixed(0)} [${d.state}|main ${d.main} w${d.wave} def${d.def} raid${d.raid} air${d.air} navy${d.navy} thr${d.threat} drop${d.drops}] ${short}`);
        }
        console.log(line.join('\n'));
      }
    }
  }
  const wall = performance.now() - t0;
  console.error = origErr;
  const perf = g.ais.map((a) => ({ pid: a.pid, avg: a._ms / Math.max(1, a._n), max: a._max, strat: a.perf.strat, tact: a.perf.tact }));
  for (const p of g.players) st[p.id].unitsBuilt = p.stats.unitsBuilt;
  // если игра не закончилась — что осталось у каждого (для отладки зависаний)
  const leftovers = g.over ? null : g.players.filter((p) => !p.defeated).map((p) => {
    const ents = g.list.filter((e) => !e.dead && e.owner === p.id && (e.def.isBuilding || e.def.canBuild));
    return { id: p.id, n: ents.length, sample: ents.slice(0, 8).map((e) => `${e.type}@${e.x | 0},${e.y | 0}`) };
  });
  return {
    leftovers,
    map, seed, ais, time: Math.round(g.time), over: g.over, winnerTeam: g.winnerTeam,
    winner: g.winnerTeam == null ? null : g.players.filter((p) => p.team === g.winnerTeam).map((p) => `${p.difficulty}#${p.id}`).join('+'),
    aiErrors, wallMs: Math.round(wall), ticks: g.tick,
    players: g.players.map((p) => ({ id: p.id, diff: p.difficulty, defeated: p.defeated, ...st[p.id], attacks: g.ais.find((a) => a.pid === p.id)?.military?.attacks ?? 0, drops: g.ais.find((a) => a.pid === p.id)?.military?.drops ?? 0, earned: Math.round(p.stats.earned), kills: p.stats.kills })),
    perf,
  };
}

function fmtT(t) { const m = Math.floor(t / 60), s = Math.floor(t % 60); return `${m}:${String(s).padStart(2, '0')}`; }
const AB = { extractor: 'ex', extractor_t2: 'EX', builder: 'b', light_tank: 'lt', heavy_tank: 'HT', artillery: 'art', mlrs: 'MLRS', aa_vehicle: 'aa', hover_tank: 'hv', heavy_hover: 'HV', scout_buggy: 'sc',
  land_factory: 'LF', land_factory_t2: 'LF2', air_factory: 'AF', air_factory_t2: 'AF2', shipyard: 'SY', shipyard_t2: 'SY2', turret_gun: 'tg', turret_gun_t2: 'TG', turret_aa: 'taa',
  gunship: 'gs', heavy_gunship: 'HGS', interceptor: 'int', bomber: 'bmb', air_scout: 'asc', frigate: 'frg', gunboat: 'gb', submarine: 'sub', battleship: 'BB', missile_cruiser: 'CR',
  amph_builder: 'ab', combat_engineer: 'ce', repair_bay: 'rep', radar: 'rad', hq: 'HQ', exp_factory: 'XF', exp_tank: 'XT', exp_hover: 'XH', exp_airship: 'XA', fabricator: 'fab', turret_naval: 'tn', turret_artillery: 'tart', sea_transport: 'st', air_transport: 'at', apc: 'apc' };
const abbr = (k) => AB[k] || k;

// ------------------------------------------------------------------ проверки
function check(r) {
  const issues = [];
  if (r.aiErrors) issues.push(`исключения ИИ: ${r.aiErrors}`);
  for (const p of r.players) {
    const tag = `P${p.id}(${p.diff})`;
    if (p.maxExt < 3 && !(p.defeatedAt && p.defeatedAt < 400)) issues.push(`${tag}: мало экстракторов (${p.maxExt})`);
    if (p.maxFact < 1) issues.push(`${tag}: нет заводов`);
    if (p.maxArmy < 5 && !(p.defeatedAt && p.defeatedAt < 400)) issues.push(`${tag}: нет армии`);
    if (p.diff !== 'easy' && p.t2At == null && r.time > 900 && !(p.defeatedAt && p.defeatedAt < 900)) issues.push(`${tag}: не перешёл на T2`);
    if (p.attacks === 0 && r.time > 900 && !(p.defeatedAt && p.defeatedAt < 900)) issues.push(`${tag}: не атаковал`);
    if (p.richTime > 240) issues.push(`${tag}: копит деньги (>5000 кр. ${p.richTime} с)`);
    if (p.idleBuilderMoney > 240) issues.push(`${tag}: простаивающие строители при деньгах ${p.idleBuilderMoney} с`);
  }
  if (!r.over) issues.push('игра не закончилась');
  for (const pf of r.perf) if (pf.avg > 1) issues.push(`P${pf.pid}: update() в среднем ${pf.avg.toFixed(3)} мс`);
  return issues;
}

// ------------------------------------------------------------------ набор матчей
function suite(kind) {
  const two = MAP_LIST.filter((m) => m.id !== 'random').map((m) => m.id);
  const M = [];
  if (kind === 'quick') {
    for (const map of two) M.push({ map, seed: 11, ais: ['hard', 'easy'] });
    M.push({ map: 'four_corners', seed: 5, ais: ['hard', 'normal', 'easy', 'brutal'] });
    M.push({ map: 'archipelago', seed: 5, ais: ['hard', 'normal'] });
    M.push({ map: 'eight_winds', seed: 5, ais: ['hard', 'normal', 'brutal', 'easy', 'hard', 'normal', 'brutal', 'hard'], max: 60 });
    return M;
  }
  for (const map of two) {
    M.push({ map, seed: 1, ais: ['hard', 'easy'] });
    M.push({ map, seed: 2, ais: ['easy', 'hard'] });
    M.push({ map, seed: 3, ais: ['normal', 'normal'] });
    M.push({ map, seed: 4, ais: ['brutal', 'hard'] });
    M.push({ map, seed: 5, ais: ['hard', 'brutal'] });
    M.push({ map, seed: 6, ais: ['normal', 'easy'] });
    M.push({ map, seed: 7, ais: ['normal', 'hard'] });
  }
  M.push({ map: 'random', seed: 77, ais: ['hard', 'normal'] });
  M.push({ map: 'random', seed: 78, ais: ['normal', 'easy'] });
  M.push({ map: 'four_corners', seed: 7, ais: ['hard', 'normal', 'easy', 'brutal'] });
  M.push({ map: 'crater', seed: 8, ais: ['brutal', 'easy', 'normal', 'hard'] });
  M.push({ map: 'archipelago', seed: 9, ais: ['hard', 'easy', 'normal', 'brutal'] });
  M.push({ map: 'eight_winds', seed: 9, ais: ['brutal', 'easy', 'normal', 'hard', 'brutal', 'easy', 'normal', 'hard'], max: 60 });
  return M;
}

async function runSuite(kind, jobs) {
  const list = suite(kind);
  const self = fileURLToPath(import.meta.url);
  const results = [];
  let idx = 0;
  const t0 = Date.now();
  await new Promise((resolve) => {
    let running = 0;
    const next = () => {
      if (idx >= list.length && running === 0) return resolve();
      while (running < jobs && idx < list.length) {
        const cfg = list[idx++];
        running++;
        const ch = spawn(process.execPath, [self, '--json', JSON.stringify(cfg)], { stdio: ['ignore', 'pipe', 'inherit'] });
        let out = '';
        ch.stdout.on('data', (d) => { out += d; });
        ch.on('close', () => {
          running--;
          try {
            const r = JSON.parse(out.trim().split('\n').pop());
            results.push(r);
            const iss = check(r);
            if (r.leftovers) iss.push('осталось: ' + r.leftovers.map((l) => `P${l.id} ${l.n} [${l.sample.join(' ')}]`).join(' | '));
            console.log(`${pad(r.map, 13)} seed${pad(r.seed, 3)} ${pad(r.ais.join(','), 28)} -> ${pad(r.winner ?? (r.over ? 'ничья' : 'нет'), 10)} ${fmtT(r.time)}  wall ${(r.wallMs / 1000).toFixed(0)}s  ai ${r.perf.map((p) => p.avg.toFixed(3)).join('/')}ms ${iss.length ? '\n    ! ' + iss.join('\n    ! ') : ''}`);
          } catch (e) { console.log('FAIL', JSON.stringify(cfg), out.slice(-500)); }
          next();
        });
      }
    };
    next();
  });
  // сводка
  console.log(`\nВсего матчей: ${results.length}, время ${((Date.now() - t0) / 1000).toFixed(0)} с`);
  const pairs = {};
  for (const r of results) {
    if (r.ais.length !== 2) continue;
    const [a, b] = r.ais;
    if (a === b) continue;
    const key = [a, b].sort().join(' vs ');
    pairs[key] ??= {};
    const w = r.winner ? r.winner.split('#')[0] : 'none';
    pairs[key][w] = (pairs[key][w] || 0) + 1;
  }
  console.log('Итоги пар:', JSON.stringify(pairs));
  const perf = results.flatMap((r) => r.perf);
  console.log(`update() ИИ: среднее ${(perf.reduce((a, p) => a + p.avg, 0) / perf.length).toFixed(3)} мс, худший тик ${Math.max(...perf.map((p) => p.max)).toFixed(1)} мс`);
  const times = results.filter((r) => r.over).map((r) => r.time);
  console.log(`Длительность законченных игр: ${times.length}/${results.length}, медиана ${fmtT(times.sort((a, b) => a - b)[times.length >> 1] || 0)}`);
  const bad = results.reduce((a, r) => a + check(r).length, 0);
  console.log(`Замечаний: ${bad}`);
}
const pad = (s, n) => String(s).padEnd(n);

// ------------------------------------------------------------------ main
if (arg('json')) {
  const cfg = JSON.parse(arg('json'));
  const r = runMatch(cfg);
  process.stdout.write(JSON.stringify(r) + '\n');
} else if (arg('suite')) {
  const kind = arg('suite') === true ? 'full' : arg('suite');
  await runSuite(kind, +arg('jobs', Math.max(1, os.cpus().length)));
} else {
  const cfg = { map: arg('map', 'two_shores'), seed: +arg('seed', 1), ais: String(arg('ais', 'hard,easy')).split(','), max: +arg('max', 30), log: +arg('log', 60), verbose: !!arg('verbose') };
  const r = runMatch(cfg);
  console.log(JSON.stringify({ ...r, players: undefined }, null, 0));
  for (const p of r.players) console.log(JSON.stringify(p));
  const iss = check(r);
  console.log(iss.length ? 'Замечания:\n  ' + iss.join('\n  ') : 'Замечаний нет');
}
