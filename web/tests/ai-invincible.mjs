// Испытательный стенд ИИ «Непобедимый» (invincible). Владелец: «ИИ».
//
// Фора по доходу задаётся ТОЛЬКО здесь, в тестовой среде: суффикс @k у ИИ — множитель дохода игрока
// (поле симуляции player.incomeMult). Пример: invincible@0.5 зарабатывает вдвое меньше обычного.
// В самой игре множитель не используется — «Непобедимый» получает ресурсы наравне со всеми.
//
// Один матч:  node tests/ai-invincible.mjs --map canyon --seed 3 --ais invincible@0.5,brutal [--log 60] [--max 40]
// Серия:      node tests/ai-invincible.mjs --suite handicap [--jobs 4] [--seeds 3]
//             наборы: handicap (×0.5 против безумного), equal (×1), ffa (все против всех), hard (×0.5 против сложного)
import { Game } from '../js/core/game.js';
import { MAP_LIST } from '../js/world/maps.js';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import os from 'node:os';

const args = process.argv.slice(2);
const arg = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? (args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : true) : d; };

function parseAis(list) {
  return list.map((s) => { const [d, m] = String(s).split('@'); return { diff: d, mult: m ? +m : 1 }; });
}

export function runMatch({ map, seed, ais, max = 45, log = 0 }) {
  let aiErrors = 0;
  const origErr = console.error;
  console.error = (...a) => { if (String(a[0]).includes('[AI]')) { aiErrors++; if (aiErrors <= 3) origErr(...a); } else origErr(...a); };
  const spec = parseAis(ais);
  const g = new Game({ mapId: map, seed, players: spec.map((s, i) => ({ name: `${s.diff}#${i}`, ai: s.diff })) });
  spec.forEach((s, i) => { if (s.mult !== 1) g.players[i].incomeMult = s.mult; });
  const st = g.players.map(() => ({ maxExt: 0, maxArmy: 0, defeatedAt: null, extAt: {}, turretsAtExt: 0, extTotal: 0 }));
  g.on('playerDefeated', (p) => { st[p.id].defeatedAt = Math.round(g.time); });
  const maxTicks = max * 60 * 30;
  const t0 = performance.now();
  let nextLog = log;
  const ms = g.ais.map(() => ({ sum: 0, n: 0, max: 0 }));
  g.ais.forEach((ai, k) => {
    const orig = ai.update.bind(ai);
    ai.update = (dt) => { const a = performance.now(); orig(dt); const d = performance.now() - a; ms[k].sum += d; ms[k].n++; if (d > ms[k].max) ms[k].max = d; };
  });
  while (!g.over && g.tick < maxTicks) {
    g.step();
    if (g.tick % 30 !== 0) continue;
    const counts = g.players.map(() => ({}));
    let army = g.players.map(() => 0);
    for (const e of g.list) {
      if (e.dead || e.owner < 0) continue;
      if (e.def.isBuilding && e.built < 1) continue;
      counts[e.owner][e.type] = (counts[e.owner][e.type] || 0) + 1;
      if (!e.def.isBuilding && e.def.weapons.length && !e.def.canBuild) army[e.owner]++;
    }
    for (const p of g.players) {
      if (p.defeated) continue;
      const c = counts[p.id];
      st[p.id].maxExt = Math.max(st[p.id].maxExt, (c.extractor || 0) + (c.extractor_t2 || 0) + (c.extractor_t3 || 0));
      st[p.id].maxArmy = Math.max(st[p.id].maxArmy, army[p.id]);
    }
    // раз в минуту: доля экстракторов, прикрытых турелями (земля и ПВО в радиусе 260)
    if (g.tick % 1800 === 0) {
      for (const p of g.players) {
        if (p.defeated) continue;
        for (const e of g.list) {
          if (e.dead || e.owner !== p.id || e.def.placement !== 'pool' || e.built < 1) continue;
          st[p.id].extTotal++;
          const near = g.query(e.x, e.y, 260, (o) => o.owner === p.id && o.def.isBuilding && o.built >= 1 && o.def.weapons.length);
          const gnd = near.some((o) => o.def.weapons.some((w) => w.targets.includes('ground')));
          const air = near.some((o) => o.def.weapons.some((w) => w.targets.includes('air')));
          if (gnd && air) st[p.id].turretsAtExt++;
        }
      }
    }
    if (log && g.time >= nextLog) {
      nextLog += log;
      const line = [`t=${fmtT(g.time)}`];
      for (const p of g.players) {
        if (p.defeated) { line.push(`  P${p.id}(${p.difficulty}) РАЗГРОМЛЕН`); continue; }
        const ai = g.ais.find((a) => a.pid === p.id);
        const d = ai?.describe?.() || {};
        const short = Object.entries(counts[p.id]).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k}:${v}`).join(' ');
        line.push(`  P${p.id}(${p.difficulty}${p.incomeMult ? '×' + p.incomeMult : ''}) cr=${Math.round(p.credits)} inc=${p.income.toFixed(0)} army=${army[p.id]} ${JSON.stringify(d)}\n      ${short}`);
      }
      console.log(line.join('\n'));
    }
  }
  console.error = origErr;
  return {
    map, seed, ais, time: Math.round(g.time), over: g.over,
    winner: g.winnerTeam == null ? null : g.players.filter((p) => p.team === g.winnerTeam).map((p) => `${p.difficulty}#${p.id}`).join('+'),
    aiErrors, wallMs: Math.round(performance.now() - t0),
    players: g.players.map((p) => ({ id: p.id, diff: p.difficulty, mult: p.incomeMult ?? 1, defeated: p.defeated, earned: Math.round(p.stats.earned), kills: p.stats.kills, lost: p.stats.unitsLost, built: p.stats.unitsBuilt,
      maxExt: st[p.id].maxExt, maxArmy: st[p.id].maxArmy, defeatedAt: st[p.id].defeatedAt, extCovered: st[p.id].extTotal ? +(st[p.id].turretsAtExt / st[p.id].extTotal).toFixed(2) : null })),
    perf: ms.map((m) => ({ avg: +(m.sum / Math.max(1, m.n)).toFixed(3), max: +m.max.toFixed(1) })),
  };
}

function fmtT(t) { const m = Math.floor(t / 60), s = Math.floor(t % 60); return `${m}:${String(s).padStart(2, '0')}`; }
const pad = (s, n) => String(s).padEnd(n);

function suite(kind, seeds) {
  const maps = MAP_LIST.filter((m) => m.id !== 'random').map((m) => m.id);
  const S = Array.from({ length: seeds }, (_, i) => 101 + i * 17);
  const M = [];
  const add = (ais, list = maps) => { for (const map of list) for (const seed of S) M.push({ map, seed, ais }); };
  if (kind === 'handicap') { add(['invincible@0.5', 'brutal']); add(['brutal', 'invincible@0.5']); }
  else if (kind === 'hard') { add(['invincible@0.5', 'hard']); add(['hard', 'invincible@0.5']); }
  else if (kind === 'equal') { add(['invincible', 'brutal']); add(['brutal', 'invincible']); }
  else if (kind === 'ffa') {
    for (const seed of S) {
      M.push({ map: 'four_corners', seed, ais: ['invincible', 'brutal', 'brutal', 'brutal'] });
      M.push({ map: 'crater', seed, ais: ['brutal', 'invincible', 'brutal', 'hard'] });
      M.push({ map: 'archipelago', seed, ais: ['brutal', 'brutal', 'invincible', 'brutal'] });
      M.push({ map: 'delta', seed, ais: ['brutal', 'hard', 'brutal', 'invincible', 'brutal', 'normal'] });
    }
  } else if (kind === 'ffa-handicap') {
    for (const seed of S) {
      M.push({ map: 'four_corners', seed, ais: ['invincible@0.5', 'brutal', 'brutal', 'brutal'] });
      M.push({ map: 'crater', seed, ais: ['brutal', 'invincible@0.5', 'brutal', 'brutal'] });
    }
  } else if (kind === 'base') { add(['brutal@0.5', 'brutal']); }
  else if (kind === 'pair') { const pr = String(process.env.INV_PAIR || 'invincible,brutal').split(','); add(pr); add([pr[1], pr[0]]); }
  else if (kind === 'random') { for (let i = 0; i < seeds * 2; i++) M.push({ map: 'random', seed: 500 + i, ais: i % 2 ? ['invincible@0.5', 'brutal'] : ['brutal', 'invincible@0.5'] }); }
  return M;
}

async function runSuite(kind, jobs, seeds, max) {
  const list = suite(kind, seeds);
  const self = fileURLToPath(import.meta.url);
  const results = [];
  let idx = 0;
  const t0 = Date.now();
  await new Promise((resolve) => {
    let running = 0;
    const next = () => {
      if (idx >= list.length && running === 0) return resolve();
      while (running < jobs && idx < list.length) {
        const cfg = { ...list[idx++], max };
        running++;
        const ch = spawn(process.execPath, [self, '--json', JSON.stringify(cfg)], { stdio: ['ignore', 'pipe', 'inherit'] });
        let out = '';
        ch.stdout.on('data', (d) => { out += d; });
        ch.on('close', () => {
          running--;
          try {
            const r = JSON.parse(out.trim().split('\n').pop());
            results.push(r);
            const inv = r.players.find((p) => p.diff === 'invincible');
            const info = r.players.map((p) => `${p.diff}${p.mult !== 1 ? '×' + p.mult : ''}: ext${p.maxExt} earned${(p.earned / 1000).toFixed(0)}k K${p.kills}/L${p.lost}${p.extCovered != null ? ' cov' + p.extCovered : ''}`).join(' | ');
            const won = r.winner && r.winner.startsWith('invincible') ? 'ПОБЕДА ' : (r.over ? 'поражение' : 'не доиграно');
            console.log(`${pad(r.map, 13)} s${pad(r.seed, 4)} ${pad(r.ais.join(','), 34)} ${pad(inv ? won : r.winner, 11)} ${fmtT(r.time)}  ${info}${r.aiErrors ? '  ОШИБКИ ИИ: ' + r.aiErrors : ''}`);
          } catch (e) { console.log('FAIL', JSON.stringify(cfg), out.slice(-400)); }
          next();
        });
      }
    };
    next();
  });
  const withInv = results.filter((r) => r.players.some((p) => p.diff === 'invincible'));
  const wins = withInv.filter((r) => r.winner && r.winner.startsWith('invincible')).length;
  const unfinished = withInv.filter((r) => !r.over).length;
  const errs = results.reduce((a, r) => a + r.aiErrors, 0);
  const perf = results.flatMap((r) => r.perf);
  console.log(`\nНабор ${kind}: матчей ${results.length}, побед «Непобедимого» ${wins}/${withInv.length}, не доиграно ${unfinished}, ошибок ИИ ${errs}, время ${((Date.now() - t0) / 1000).toFixed(0)} с`);
  if (perf.length) console.log(`update() ИИ: среднее ${(perf.reduce((a, p) => a + p.avg, 0) / perf.length).toFixed(3)} мс, худший тик ${Math.max(...perf.map((p) => p.max)).toFixed(1)} мс`);
  const cov = withInv.map((r) => r.players.find((p) => p.diff === 'invincible').extCovered).filter((x) => x != null);
  if (cov.length) console.log(`Экстракторы «Непобедимого» под защитой земли и ПВО: в среднем ${(cov.reduce((a, b) => a + b, 0) / cov.length * 100).toFixed(0)}% проверок`);
  return { wins, total: withInv.length };
}

if (arg('json')) {
  const r = runMatch(JSON.parse(arg('json')));
  process.stdout.write(JSON.stringify(r) + '\n');
} else if (arg('suite')) {
  await runSuite(arg('suite'), +arg('jobs', Math.max(1, os.cpus().length)), +arg('seeds', 2), +arg('max', 45));
} else {
  const r = runMatch({ map: arg('map', 'two_shores'), seed: +arg('seed', 1), ais: String(arg('ais', 'invincible@0.5,brutal')).split(','), max: +arg('max', 45), log: +arg('log', 60) });
  console.log(JSON.stringify({ ...r, players: undefined }));
  for (const p of r.players) console.log(JSON.stringify(p));
}
