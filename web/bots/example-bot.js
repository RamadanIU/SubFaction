// Пример бота для Steel Front («Штурмовик»). Документация: BOT_API.md.
// Код выполняется как тело функции: верните объект { init, update, onEvent } (или объявите эти функции).
// Стратегия: быстрые экстракторы → танковый завод → армия волнами с контр-составом → T2 → давление.

const BOT_NAME = 'Штурмовик (пример)';

function init(api) {
  const m = api.memory;
  const hq = api.hq();
  m.home = hq ? { x: hq.x, y: hq.y } : api.me.start;
  m.claims = {};          // poolId -> время, до которого месторождение «занято» нашим строителем
  m.wave = 0;
  m.state = 'gather';     // gather | attack
  m.enemyAir = 0;         // сколько вражеской авиации видели недавно
  m.alarm = null;         // {x, y, t} — нападение на базу
  // ближайший вражеский старт — первая цель
  const foes = api.enemyPlayers();
  foes.sort((a, b) => api.dist(a.start, m.home) - api.dist(b.start, m.home));
  m.target = foes[0] ? { ...foes[0].start } : { x: api.map.width / 2, y: api.map.height / 2 };
  m.land = api.reachable('land', m.home.x, m.home.y + 60, m.target.x, m.target.y + 60);
  // точка сбора — на трети пути к врагу
  m.rally = api.nearestPassable(m.land ? 'land' : 'hover',
    m.home.x + (m.target.x - m.home.x) * 0.25, m.home.y + (m.target.y - m.home.y) * 0.25) || m.home;
}

function onEvent(ev, api) {
  const m = api.memory;
  if (ev.type === 'damaged' && ev.attackerX != null && api.dist(ev, m.home) < 900) {
    const d = api.units[ev.unitType];
    if (d.isBuilding || d.canBuild) m.alarm = { x: ev.attackerX, y: ev.attackerY, t: api.time };
  }
}

function update(api) {
  const m = api.memory;
  for (const e of api.enemyUnits()) if (api.units[e.type].isAir && api.units[e.type].armed) m.enemyAir = api.time;
  economy(api, m);
  tech(api, m);
  production(api, m);
  army(api, m);
}

// ---------------------------------------------------------------- экономика и стройка
function economy(api, m) {
  const builders = api.builders();
  const hq = api.hq();
  const wantBuilders = Math.min(7, 3 + Math.floor(api.time / 90));
  if (hq && builders.length + hq.queue.length < wantBuilders && hq.queue.length < 1) api.produce(hq, 'builder');

  for (const b of builders) {
    if (!b.idle) continue;
    if (tryExtractor(api, m, b)) continue;
    if (tryBase(api, m, b)) continue;
    // помочь достроить каркас
    const site = api.myBuildings((v) => v.built < 1)[0];
    if (site) { api.assist(b, site); continue; }
    // помочь заводу с улучшением
    const up = api.myReady((v) => v.upgrading)[0];
    if (up) api.assist(b, up);
  }
}

function tryExtractor(api, m, b) {
  if (api.me.credits < 120) return false;
  let best = null, bd = Infinity;
  for (const p of api.pools()) {
    if (p.state === 'mine' || p.state === 'ally' || p.state === 'enemy') continue;
    if ((m.claims[p.id] || 0) > api.time) continue;
    if (!api.reachable(b.move, b.x, b.y, p.x, p.y)) continue;
    const d = api.dist(b, p) + api.dist(p, m.home) * 0.5;
    if (d < bd && d < 4200) { bd = d; best = p; }
  }
  if (!best || !api.canPlace('extractor', best.x, best.y)) return false;
  if (!api.build(b, 'extractor', best.x, best.y)) return false;
  m.claims[best.id] = api.time + 60;
  return true;
}

function tryBase(api, m, b) {
  const inc = api.me.income, cr = api.me.credits;
  const need = (t, n) => api.count(t).total < n;
  const plan = [];
  const factory = m.land ? 'land_factory' : 'air_factory';
  if (need('land_factory', 1) && need('land_factory_t2', 1)) plan.push('land_factory');
  if (!m.land && need('air_factory', 1) && need('air_factory_t2', 1)) plan.push('air_factory');
  if (inc >= 30 && need('turret_gun', 2)) plan.push('turret_gun');
  // заводов столько, чтобы тратить доход: один завод тратит ~20–30 кр./с
  const nf = api.count(factory).total + api.count(factory + '_t2').total;
  if (inc >= 40 && nf < Math.min(12, 1 + Math.floor(inc / 40)) && cr > 600) plan.push(factory);
  if (inc >= 40 && api.time - m.enemyAir < 120 && need('turret_aa', 2)) plan.push('turret_aa');
  if (inc >= 50 && need('repair_bay', 1)) plan.push('repair_bay');
  if (inc >= 55 && need('air_factory', 1) && need('air_factory_t2', 1)) plan.push('air_factory');
  if (inc >= 70 && api.requirementsMet('fabricator') && need('fabricator', 2) && cr > 3000) plan.push('fabricator');
  for (const t of plan) {
    if (!api.canConstruct(t)) continue;
    const spot = api.findBuildSpot(t, m.home.x + (m.rally.x - m.home.x) * 0.2, m.home.y + (m.rally.y - m.home.y) * 0.2, 700, { margin: 1 });
    if (spot && api.build(b, t, spot.x, spot.y)) return true;
  }
  return false;
}

// ---------------------------------------------------------------- улучшения
function tech(api, m) {
  const cr = api.me.credits, inc = api.me.income;
  const lf = api.myReady('land_factory')[0];
  const t2n = api.myReady('land_factory_t2').length;
  if (lf && !lf.upgrading && inc >= 36 && cr > 900 && (t2n === 0 || cr > 2500)) api.upgrade(lf);
  // экстракторы — самая выгодная инвестиция: +6 кр./с за 800 (окупается за ~2 мин), T3: +10 кр./с за 2600
  const upgrading = api.myReady((v) => v.upgrading && v.type.startsWith('extractor')).length;
  if (upgrading < 2 + Math.floor(inc / 60) && cr > 400) {
    const t3ok = api.requirementsMet('extractor_t3') && inc >= 110;
    const ex = api.myReady((v) => !v.upgrading && (v.type === 'extractor' || (t3ok && v.type === 'extractor_t2')))
      .sort((a, b) => (a.type === 'extractor' ? 0 : 1) - (b.type === 'extractor' ? 0 : 1) || api.dist(a, m.home) - api.dist(b, m.home))[0];
    if (ex) api.upgrade(ex);
  }
}

// ---------------------------------------------------------------- производство
function production(api, m) {
  const enemyAirRecent = api.time - m.enemyAir < 90;
  const saving = api.me.credits < 200 && api.myReady((v) => v.upgrading).length > 0 && !(m.alarm && api.time - m.alarm.t < 20);
  for (const f of api.factories()) {
    if (f.type === 'hq' || f.upgrading || f.queue.length >= (saving ? 1 : 2)) continue;
    const t2 = f.type.endsWith('_t2');
    let pick;
    if (f.type.startsWith('land_factory')) {
      const r = api.random();
      if (!m.land) pick = t2 && r < 0.4 ? 'heavy_hover' : 'hover_tank';
      else if (enemyAirRecent && r < 0.22) pick = 'aa_vehicle';
      else if (t2) pick = r < 0.55 ? 'heavy_tank' : r < 0.8 ? 'mlrs' : 'light_tank';
      else pick = r < 0.75 ? 'light_tank' : 'artillery';
    } else if (f.type.startsWith('air_factory')) {
      pick = enemyAirRecent && api.random() < 0.5 ? 'interceptor' : (f.type.endsWith('_t2') ? 'heavy_gunship' : 'gunship');
    } else continue;
    if (api.canProduce(f.id, pick)) api.produce(f, pick, 1);
    if (!f.rally) api.rally(f, m.rally.x, m.rally.y);
  }
}

// ---------------------------------------------------------------- армия
function army(api, m) {
  const units = api.army().filter((u) => u.type !== 'recon_drone');
  if (!units.length) return;
  // оборона базы
  if (m.alarm && api.time - m.alarm.t < 8) {
    const defenders = units.filter((u) => api.dist(u, m.home) < 1500);
    if (defenders.length) api.attackMove(defenders, m.alarm.x, m.alarm.y);
    return;
  }
  // подбитые — на ремонт к базе
  const bay = api.myReady('repair_bay')[0];
  for (const u of units) if (bay && u.hpFrac < 0.3 && !u.isAir && api.dist(u, bay) > 150) api.move(u, bay.x, bay.y);

  const fit = units.filter((u) => u.hpFrac >= 0.3 || !bay);
  const waveSize = 8 + m.wave * 3;
  if (m.state === 'gather') {
    const idle = fit.filter((u) => u.idle && api.dist(u, m.rally) > 200);
    if (idle.length) api.move(idle, m.rally.x, m.rally.y);
    if (fit.length >= Math.min(waveSize, 30) || api.me.unitCount >= api.me.unitCap - 5) { m.state = 'attack'; m.wave++; }
  }
  if (m.state === 'attack') {
    const tgt = pickTarget(api, m);
    const attackers = fit.filter((u) => u.idle || api.tick % 90 < api.interval);
    if (attackers.length) api.attackMove(attackers, tgt.x, tgt.y);
    if (fit.length < 4) m.state = 'gather';
  }
}

function pickTarget(api, m) {
  // ближайшее к нашей армии известное здание врага, иначе — его старт
  const known = api.knownEnemyBuildings();
  if (known.length) {
    known.sort((a, b) => api.dist(a, m.rally) - api.dist(b, m.rally));
    return known[0];
  }
  const foes = api.enemyPlayers();
  if (foes.length) {
    foes.sort((a, b) => api.dist(a.start, m.home) - api.dist(b.start, m.home));
    if (api.isVisible(foes[0].start.x, foes[0].start.y) && !known.length) {
      // старт разведан и пуст — ищем по карте: первая неразведанная точка
      for (const s of api.map.starts) if (!api.isExplored(s.x, s.y)) return s;
    }
    return foes[0].start;
  }
  return m.target;
}

return { init, update, onEvent, name: BOT_NAME };
