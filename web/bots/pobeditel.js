// ПОБЕДИТЕЛЬ — бот для Steel Front (Bot API v1). Рабочая версия.
const BOT_NAME = 'Победитель';
const DEBUG = false;
const P = { hz: 12, t2: 95, art: 0.4, ig1: 5, iInc: 70, bmMin: 3, a2: 95, trG: 1, bi: 6, airMin: 1, airT: 200, airInc: 75, airMax: 10, airOpen: 0, dr: 90, atk: 0.55, wave: 4, open: 0, hi: 0.8, lo: 0.15, ft: 100, fl: 12, em: 1.3, sat: 0.75, be: 5, bt: 50, b1: 5, b2: 6, b3: 8, b4: 10, f2: 60, f3: 95, nb: 8, share: 0.35, up: 60, upT: 90, resv: 14, e1: 500 };

// ------------------------------------------------------------------ состояние матча
let A = null, U = null;
let T = 0, CR = 0, INC = 0, ME = null;
let HOME = null, W = 0, H = 0, LAND = true;
let foe = null;                         // {id, x, y} — основной соперник (старт)
let my = [], myU = [], myB = [], ready = [], sites = [], builders = [], fighters = [], hq = null;
let foes = [], foeU = [], foeB = [], known = [];
const mem = new Map();                  // память о юнитах врага
const job = new Map();                  // строитель -> задача
const claims = new Map();               // poolId -> {b, until}
let lastMacro = -9, lastSlow = -9, lastPlan = -9;
const cnt = {};                         // счётчик своих типов (включая очереди)
let underAttack = null;                 // {x,y,t}
let enemyAir = -999, enemySea = -999;
const sq = { raid: new Set(), state: 'gather', since: 0 };
const S = {};                           // прочее состояние

// ------------------------------------------------------------------ утилиты
const hyp = Math.hypot;
const D = (a, b) => hyp(a.x - b.x, a.y - b.y);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const def = (t) => U[t];
const LAYERBIT = { sub: 'sub', sea: 'sea', ground: 'ground', air: 'air' };
const _dps = new Map();
function dps(a, b) { const k = a + '|' + b; let v = _dps.get(k); if (v === undefined) { v = A.dpsVs(a, b) || 0; _dps.set(k, v); } return v; }
const _rng = new Map();
/** Дальность типа a по слою layer (0 — не может). */
function rng(a, layer) {
  const k = a + '|' + layer; let v = _rng.get(k);
  if (v === undefined) { v = 0; for (const w of U[a].weapons) if (w.targets.includes(layer) && w.range > v) v = w.range; _rng.set(k, v); }
  return v;
}
function minRng(a) { let m = 0; for (const w of U[a].weapons) if ((w.minRange || 0) > m) m = w.minRange; return m; }
const half = (d) => (d.isBuilding ? Math.max(d.footprint[0], d.footprint[1]) * 10 * 0.75 : d.radius * 0.6);
/** Эффективная дистанция от точки до цели (как в движке). */
function eff(x, y, e) { return hyp(e.x - x, e.y - y) - half(U[e.type]); }
function centroid(l) { let x = 0, y = 0; for (const u of l) { x += u.x; y += u.y; } return { x: x / l.length, y: y / l.length }; }
function toward(a, b, d) { const l = Math.max(1, D(a, b)); return { x: a.x + (b.x - a.x) * d / l, y: a.y + (b.y - a.y) * d / l }; }
function dbg(...a) { if (DEBUG) A.log(T.toFixed(1), ...a); }
const isEx = (t) => t.startsWith('extractor');
const isAA = (t) => t === 'aa_vehicle' || t.startsWith('turret_aa') || t === 'interceptor';

// ------------------------------------------------------------------ приказы с дедупликацией
const lastOrd = new Map();
function ordMove(u, x, y, tol = 24, am = false) {
  const o = u.orders[0];
  if (o && o.type === 'move' && !!o.attackMove === am && hyp(o.x - x, o.y - y) < tol) return;
  if (!o && hyp(u.x - x, u.y - y) < Math.max(12, tol * 0.6)) return;
  if (am) A.attackMove(u.id, x, y); else A.move(u.id, x, y);
}
function ordAttack(u, e) {
  const o = u.orders[0];
  if (u.type === 'heavy_gunship') { const d = eff(u.x, u.y, e); if (d > 205) { const p = toward(e, u, 170 + half(U[e.type])); if (d < 300) { ordMove(u, p.x, p.y, 20); return; } } }
  if (o && o.type === 'attack' && o.target === e.id) return;
  A.attack(u.id, e.id);
}

// ------------------------------------------------------------------ восприятие
function sense(api) {
  A = api; T = api.time; ME = api.me; CR = ME.credits; INC = ME.income;
  my = api.my(); myU = []; myB = []; ready = []; sites = []; builders = []; fighters = []; hq = null;
  for (const k in cnt) cnt[k] = 0;
  for (const v of my) {
    cnt[v.type] = (cnt[v.type] || 0) + 1;
    if (v.isBuilding) { myB.push(v); if (v.built >= 1) { ready.push(v); if (v.type === 'hq') hq = v; } else sites.push(v); for (const q of v.queue) cnt['q_' + q.type] = (cnt['q_' + q.type] || 0) + 1; }
    else if (v.carriedBy == null) { myU.push(v); if (U[v.type].canBuild) builders.push(v); else if (U[v.type].armed) fighters.push(v); }
  }
  foes = api.enemies(); foeU = []; foeB = [];
  for (const e of foes) {
    if (e.isBuilding) foeB.push(e); else {
      foeU.push(e);
      mem.set(e.id, { id: e.id, type: e.type, owner: e.owner, x: e.x, y: e.y, hp: e.hp, layer: e.layer, vx: e.vx, vy: e.vy, seen: T, gone: false });
      if (e.layer === 'air' && U[e.type].armed) enemyAir = T;
      if (e.layer === 'sea' || e.layer === 'sub') enemySea = T;
    }
  }
  for (const ev of api.events) {
    if (ev.type === 'enemyDestroyed') mem.delete(ev.id);
    else if (ev.type === 'damaged' && ev.attackerX != null) {
      const d = U[ev.unitType];
      if (d.isBuilding || d.canBuild) underAttack = { x: ev.x, y: ev.y, ax: ev.attackerX, ay: ev.attackerY, t: T, type: ev.attackerType };
    }
  }
  for (const [id, r] of mem) {
    if (r.seen === T) continue;
    if (T - r.seen > 150) { mem.delete(id); continue; }
    if (!r.gone && api.isVisible(r.x, r.y)) r.gone = true;
  }
  known = api.knownEnemyBuildings();
  const ep = api.enemyPlayers();
  if (ep.length) {
    let b = null, bs = Infinity;
    for (const p of ep) { const s = D(p.start, HOME) - (foe && foe.id === p.id ? 300 : 0); if (s < bs) { bs = s; b = p; } }
    if (!foe || foe.id !== b.id) foe = { id: b.id, x: b.start.x, y: b.start.y };
  }
}
/** Враги (видимые + память не старше age), вооружённые, способные стрелять по слою layer. */
function threats(layer, age = 8) {
  const out = [];
  for (const r of mem.values()) if (!r.gone && T - r.seen <= age && rng(r.type, layer) > 0) out.push(r);
  for (const r of known) if (r.built >= 1 && rng(r.type, layer) > 0) out.push(r);
  return out;
}

// ------------------------------------------------------------------ оценка боя (Ланчестер)
function power(listA, listB) { // отношение сил A к B: >1 — A сильнее
  if (!listB.length) return 99; if (!listA.length) return 0;
  const agg = (l) => { const m = {}; let hp = 0; for (const u of l) { const x = (m[u.type] ||= { n: 0, hp: 0 }); x.n++; x.hp += u.hp; hp += u.hp; } return { m, hp }; };
  const a = agg(listA), b = agg(listB);
  const side = (p, q) => { let s = 0; for (const t in p.m) { let d = 0; for (const r in q.m) d += dps(t, r) * q.m[r].hp / q.hp; s += d * p.m[t].n * (U[t].speed && minRng(t) ? 0.7 : 1); } return s; };
  const da = side(a, b), db = side(b, a);
  if (db <= 0) return 99;
  return (da * a.hp) / (db * b.hp);
}

// ------------------------------------------------------------------ карта опасности и Дейкстра (сетка 40 px)
const CELL = 40;
let GW = 0, GH = 0;
const passG = {};                       // move -> Uint8Array
function buildPass(move) {
  const g = new Uint8Array(GW * GH);
  for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) {
    let n = 0;
    for (let k = 0; k < 4; k++) if (move === 'air' || A.passable(move, x * CELL + 10 + (k & 1) * 20, y * CELL + 10 + (k >> 1) * 20)) n++;
    g[y * GW + x] = n >= 3 ? 1 : 0;
  }
  passG[move] = g; passG[move + '_t'] = T;
}
function getPass(move) { if (!passG[move] || T - passG[move + '_t'] > 12) buildPass(move); return passG[move]; }
function dangerGrid(refType, thr, pad = 18) {
  const g = new Float32Array(GW * GH), layer = U[refType].layer;
  for (const e of thr) {
    const d = dps(e.type, refType); if (d <= 0) continue;
    const r = rng(e.type, layer) + pad + (U[e.type].isBuilding ? 0 : 45);
    const x0 = Math.max(0, Math.floor((e.x - r) / CELL)), x1 = Math.min(GW - 1, Math.floor((e.x + r) / CELL));
    const y0 = Math.max(0, Math.floor((e.y - r) / CELL)), y1 = Math.min(GH - 1, Math.floor((e.y + r) / CELL));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (hyp((x + 0.5) * CELL - e.x, (y + 0.5) * CELL - e.y) <= r) g[y * GW + x] += d;
  }
  return g;
}
const HEAP_K = [], HEAP_V = [];
function dijkstra(move, sx, sy, dang, w, R = 0) { // w — цена единицы опасности (в клетках на DPS); R>0 — старт из всех проходимых клеток в радиусе R
  const n = GW * GH, pass = getPass(move), dist = new Float32Array(n).fill(Infinity), par = new Int32Array(n).fill(-1);
  let s = clamp(Math.floor(sy / CELL), 0, GH - 1) * GW + clamp(Math.floor(sx / CELL), 0, GW - 1);
  HEAP_K.length = 0; HEAP_V.length = 0;
  const push = (k, v) => { let i = HEAP_K.length; HEAP_K.push(k); HEAP_V.push(v); while (i > 0) { const p = (i - 1) >> 1; if (HEAP_K[p] <= k) break; HEAP_K[i] = HEAP_K[p]; HEAP_V[i] = HEAP_V[p]; i = p; } HEAP_K[i] = k; HEAP_V[i] = v; };
  let any = 0;
  if (R > 0) { const cx = s % GW, cy = (s / GW) | 0, q = Math.ceil(R / CELL); for (let dy = -q; dy <= q; dy++) for (let dx = -q; dx <= q; dx++) { const x = cx + dx, y = cy + dy; if (x < 0 || y < 0 || x >= GW || y >= GH) continue; const i = y * GW + x, e = Math.sqrt(dx * dx + dy * dy); if (!pass[i] || e * CELL > R) continue; dist[i] = e * 1.05; push(dist[i], i); any++; } }
  if (!any) {
    if (!pass[s]) { let b = -1, bd = 1e9; const cx = s % GW, cy = (s / GW) | 0; for (let dy = -6; dy <= 6; dy++) for (let dx = -6; dx <= 6; dx++) { const x = cx + dx, y = cy + dy; if (x < 0 || y < 0 || x >= GW || y >= GH || !pass[y * GW + x]) continue; const q = dx * dx + dy * dy; if (q < bd) { bd = q; b = y * GW + x; } } if (b >= 0) s = b; }
    dist[s] = 0; push(0, s);
  }
  while (HEAP_K.length) {
    const k0 = HEAP_K[0], c = HEAP_V[0], lk = HEAP_K.pop(), lv = HEAP_V.pop(), m = HEAP_K.length;
    if (m) { let i = 0; for (;;) { let l = 2 * i + 1; if (l >= m) break; if (l + 1 < m && HEAP_K[l + 1] < HEAP_K[l]) l++; if (HEAP_K[l] >= lk) break; HEAP_K[i] = HEAP_K[l]; HEAP_V[i] = HEAP_V[l]; i = l; } HEAP_K[i] = lk; HEAP_V[i] = lv; }
    if (k0 > dist[c] + 1e-4) continue;
    const cx = c % GW, cy = (c / GW) | 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue;
      const x = cx + dx, y = cy + dy; if (x < 0 || y < 0 || x >= GW || y >= GH) continue;
      const i = y * GW + x; if (!pass[i]) continue;
      if (dx && dy && (!pass[cy * GW + x] || !pass[y * GW + cx])) continue;
      const nd = k0 + (dx && dy ? 1.414 : 1) * (1 + dang[i] * w);
      if (nd < dist[i] - 1e-4) { dist[i] = nd; par[i] = c; push(nd, i); }
    }
  }
  return { dist, par, s };
}
function pathTo(f, cell) { const p = []; let c = cell, g = 4000; while (c >= 0 && g-- > 0) { p.push(c); if (c === f.s) break; c = f.par[c]; } p.reverse(); return p; }
const cellX = (c) => ((c % GW) + 0.5) * CELL, cellY = (c) => (((c / GW) | 0) + 0.5) * CELL;
/** Упростить путь: точки, где меняется направление. */
function waypoints(p) {
  const out = []; for (let i = 1; i < p.length; i++) { const a = p[i - 1], b = p[i], c = p[i + 1]; if (c === undefined || (b - a) !== (c - b)) out.push({ x: cellX(b), y: cellY(b) }); }
  return out;
}

// ------------------------------------------------------------------ ЭКОНОМИКА
function burn() { // текущий расход кр./с при полной скорости
  let s = 0;
  for (const b of builders) { const o = b.orders[0]; if (b.workTarget) { const t = A.get(b.workTarget); if (t && t.mine) { const d = U[t.type]; if (t.built < 1) s += d.cost / d.buildTime * U[b.type].buildRate; else if (t.upgrading) s += d.upgradeCost / d.upgradeTime * 0.5; } } else if (o && o.type === 'build') s += 12; }
  for (const v of ready) { if (v.upgrading) s += U[v.type].upgradeCost / U[v.type].upgradeTime; else if (v.queue.length) { const q = U[v.queue[0].type]; s += q.cost / q.buildTime * (U[v.type].buildPower || 1); } }
  return s;
}
function firstFactorySpot(type) {
  const d = U[type], fw = d.footprint[0] * 10, fh = d.footprint[1] * 10;
  let best = null, bs = Infinity;
  for (let dy = -160; dy <= 180; dy += 20) for (let dx = -200; dx <= 200; dx += 20) {
    const p = A.snap(type, HOME.x + dx, HOME.y + dy);
    if (Math.abs(p.x - HOME.x) < fw + 60 && Math.abs(p.y - HOME.y) < fh + 60) continue; // зазор 1 клетка от ЦК
    if (!A.canPlace(type, p.x, p.y)) continue;
    // зазор вокруг и месторождения
    let ok = true; for (const q of A.map.poolsXY) if (Math.abs(q.x - p.x) < fw + 42 && Math.abs(q.y - p.y) < fh + 42) { ok = false; break; }
    if (!ok) continue;
    let s = 0;
    for (const b of builders) { const rx = Math.max(0, Math.abs(b.x - p.x) - fw), ry = Math.max(0, Math.abs(b.y - p.y) - fh); s += Math.max(0, hyp(rx, ry) - 36); }
    s += 0.12 * D(p, foe || HOME) * 0.2;
    if (Math.abs(p.x - HOME.x) < fw + 20 && p.y > HOME.y) s += 60; // не запирать ворота ЦК
    if (s < bs) { bs = s; best = p; }
  }
  return best || A.findBuildSpot(type, HOME.x, HOME.y, 500, { margin: 1 });
}
function spotNear(type, x, y, maxR = 500, margin = 1, extra = null) {
  const res = []; for (const j of job.values()) if (j.kind === 'build' && !isEx(j.type)) res.push(j);
  return A.findBuildSpot(type, x, y, maxR, { margin, filter: (px, py) => { for (const r of res) if (Math.abs(r.x - px) < 100 && Math.abs(r.y - py) < 100) return false; return !extra || extra(px, py); } });
}
function danger(x, y, layer = 'ground', pad = 60, age = 6) { // DPS угроз в точке по строителю
  let s = 0; for (const e of S.thr) { const r = rng(e.type, layer); if (r && hyp(e.x - x, e.y - y) < r + pad) s += dps(e.type, 'builder'); } return s;
}
function freePools(b) {
  const out = [];
  for (const p of S.pools) {
    if (p.state === 'mine' || p.state === 'ally' || p.state === 'enemy') continue;
    const c = claims.get(p.id); if (c && c.b !== b.id && T < c.until) continue;
    if (!A.canPlace('extractor', p.x, p.y)) continue;
    if (!A.reachable(b.move, b.x, b.y, p.x, p.y)) continue;
    if (danger(p.x, p.y) > 4) continue;
    out.push(p);
  }
  return out;
}
function setJob(b, j) { job.set(b.id, j); }
// ------------------------------------------------------------------ БЮДЖЕТ
// Сумма начатых трат ограничена тем, что реально оплатить за ближайшие P.hz секунд; деньги делятся между армией и экономикой по доле S.share.
const BG = { a: 0, e: 0, t: 0, free: 0 };
const made = {};
function remaining() {
  let c = 0; const seen = new Set(), work = new Set(); for (const b of builders) if (b.workTarget) work.add(b.workTarget);
  for (const s of sites) if (work.has(s.id)) c += U[s.type].cost * (1 - s.built);
  for (const j of job.values()) if (j.kind === 'build') { const key = j.type + Math.round(j.x) + ',' + Math.round(j.y); if (seen.has(key)) continue; seen.add(key); if (!myB.some((s) => D(s, j) < 8)) c += U[j.type].cost; }
  for (const v of ready) { if (v.upgrading) c += U[v.type].upgradeCost * (1 - (v.upgrading.progress || 0)); for (const q of v.queue) if (U[q.type]) c += U[q.type].cost * (1 - (q.progress || 0)); }
  return c;
}
const canStart = (cost, k = 0.6) => BG.free >= cost * k;
function spend(cat, cost) { BG[cat] += cost; BG.free -= cost; }
function order(f, type, cat = 'a') { if (!A.produce(f.id, type)) return false; spend(cat, U[type].cost); made[type] = (made[type] || 0) + 1; cnt['q_' + type] = (cnt['q_' + type] || 0) + 1; return true; }
function share() { // доля дохода, идущая в армию
  const mine = valOf(fighters); let foeV = 0; for (const r of mem.values()) if (U[r.type].armed) foeV += U[r.type].cost * r.hp / U[r.type].hp;
  S.foeV = foeV; S.myV = mine; S.need = Math.max(foeV * P.em, (T - P.ft) * P.fl);
  if (LAND && !P.airOpen ? (made.scout_buggy || 0) < P.nb && T < 95 : (made.gunship || 0) < P.ig1 && T < 150) return 1;
  if (mine < S.need) return P.hi;
  const freeP = S.pools.filter((p) => p.state === 'free' || p.state === 'unknown').length, t1 = cnt.extractor || 0;
  if (!LAND) return INC < P.iInc ? P.lo : INC < 110 ? 0.5 : 0.75;
  if ((freeP <= 2 && t1 <= 2) || INC > 170) return P.sat;
  return INC < 100 ? P.lo : 0.45;
}
const planned = (type) => { let n = cnt[type] || 0; const seen = new Set(); for (const j of job.values()) if (j.kind === 'build' && j.type === type) { const k = Math.round(j.x) + ',' + Math.round(j.y); if (seen.has(k) || myB.some((s) => D(s, j) < 8)) continue; seen.add(k); n++; } return n; };
function prep() { // подготовка к решениям этого такта
  S.pools = A.pools(); S.thr = threats('ground', 10);
  for (const [id, c] of claims) if (T > c.until) claims.delete(id);
  const ids = new Set(builders.map((b) => b.id)); for (const b of my) if (b.carriedBy != null) ids.add(b.id); for (const id of job.keys()) if (!ids.has(id)) job.delete(id);
  const k = Math.exp(-(T - BG.t) / 70); BG.a *= k; BG.e *= k; BG.t = T; BG.free = CR + INC * P.hz - remaining(); S.share = share();
  S.armyFirst = BG.a / (BG.a + BG.e + 1) < S.share; S.homeB = builders.filter((b) => A.reachable(b.move, b.x, b.y, HOME.x, HOME.y + 70));
  const aaV = [...mem.values()].filter((r) => U[r.type].armed && rng(r.type, 'air') > 0 && r.type !== 'interceptor').reduce((q, r) => q + U[r.type].cost, 0) + known.filter((q) => rng(q.type, 'air') > 0).reduce((q, r) => q + U[r.type].cost, 0);
  S.aaV = aaV; S.airOK = aaV < 700 + (cnt.gunship || 0) * 200;
  // желаемое число заводов
  S.nF = planned('land_factory') + planned('land_factory_t2'); S.nA = planned('air_factory') + planned('air_factory_t2');
  const cap = S.share * INC + Math.max(0, CR - 500) / 25, tot = clamp(Math.ceil(cap / 25), 1, 14);
  if (LAND) { const wa = T > P.airT && INC >= P.airInc && S.airOK ? Math.max(1, Math.round(tot * 0.35)) : 0; S.wA = wa; S.wF = Math.max(1, tot - wa); } else { S.wA = tot; S.wF = 0; }
}
function economy() { // true — есть неудовлетворённое желание
  let wish = false;
  const nEx = (cnt.extractor || 0) + (cnt.extractor_t2 || 0) + (cnt.extractor_t3 || 0), free = S.pools.filter((p) => p.state === 'free' || p.state === 'unknown').length, nb = builders.length + (cnt.q_builder || 0);
  let wantB = T < P.bt ? P.be : INC < 45 ? P.b1 : INC < 75 ? P.b2 : INC < 120 ? P.b3 : P.b4; wantB = Math.min(wantB, 3 + Math.ceil(free / 2) + (INC > 80 ? 2 : 0));
  const keep = CR > 1500 ? 4 : INC > 60 ? 3 : 2; S.keep = keep; if (!LAND) wantB = T < 12 ? 3 : T < 45 ? 5 : P.bi;
  if (hq && hq.queue.length === 0) {
    if (nb < wantB || (T > 60 && S.homeB.length + (cnt.q_builder || 0) < keep && nb < 24)) { if (canStart(250, 0.5)) order(hq, 'builder', 'e'); else wish = true; }
    else if (!(cnt.recon_drone || 0) && T > P.dr && INC > 40 && T - (S.droneT || -99) > 40 && canStart(160)) { S.droneT = T; order(hq, 'recon_drone'); }
  }
  if (!S.opened) {
    S.opened = true; const FT = LAND && !P.airOpen ? 'land_factory' : 'air_factory', p = firstFactorySpot(FT);
    if (p) {
      S.fact = p; const ex = (b) => { const l = S.pools.filter((q) => !claims.has(q.id)).sort((a, c) => D(a, b) - D(c, b)); const q = l[0]; if (q && A.build(b.id, 'extractor', q.x, q.y)) { claims.set(q.id, { b: b.id, until: T + 45 }); setJob(b, { kind: 'build', type: 'extractor', x: q.x, y: q.y, t: T }); spend('e', 500); } };
      const fac = (l) => { A.build(l.map((b) => b.id), FT, p.x, p.y); for (const b of l) setJob(b, { kind: 'build', type: FT, x: p.x, y: p.y, t: T }); spend('a', U[FT].cost); };
      if (P.open === 0) fac(builders); else if (P.open === 1) { const l = builders.slice().sort((a, b) => D(a, p) - D(b, p)); fac([l[0]]); for (const b of l.slice(1)) ex(b); } else for (const b of builders) ex(b);
      return false;
    }
  }
  // --- строители
  const facWish = (S.nF < S.wF && (nEx >= 4 || !S.nF)) ? 'land_factory' : S.nA < S.wA && nEx >= (LAND ? 6 : 3) ? 'air_factory' : null;
  let facDone = !facWish || T - (S.facAt || -99) < (CR > 2000 ? 2 : 6);
  for (const b of builders) {
    const j = job.get(b.id), o = b.orders[0]; if (j && j.kind === 'ferry') continue;
    if (danger(b.x, b.y, 'ground', 30) > 10) {
      const n = S.thr.filter((e) => D(e, b) < rng(e.type, 'ground') + 60 && !U[e.type].isBuilding);
      if (n.length) { const c = centroid(n), near = fighters.filter((f) => D(f, b) < 260); if (power(near, n) < 1.2) { const safe = D(b, HOME) > 140 ? HOME : toward(c, HOME, D(c, HOME) + 120); ordMove(b, safe.x, safe.y, 60); job.delete(b.id); continue; } }
    }
    if (o && !o.auto && o.type !== 'move') continue;
    job.delete(b.id); const home = S.homeB.includes(b);
    // недостроенное рядом
    let site = null, sd = 800; for (const s of sites) { const w = builders.filter((q) => q.id !== b.id && q.workTarget === s.id).length, fac = s.type.includes('factory'); if (w >= (fac && (T < 45 || CR > 700) ? 4 : 1)) continue; const d = D(s, b) * (fac ? 0.6 : 1); if (d < sd && danger(s.x, s.y) < 5 && A.reachable(b.move, b.x, b.y, s.x, s.y + 40)) { sd = d; site = s; } }
    if (site && (builders.some((q) => q.workTarget === site.id) || canStart(U[site.type].cost * (1 - site.built), 0.5))) { A.assist(b.id, site.id); setJob(b, { kind: 'assist', id: site.id }); if (!builders.some((q) => q.workTarget === site.id)) spend(site.type.includes('factory') ? 'a' : 'e', U[site.type].cost * (1 - site.built)); continue; }
    if (!facDone && (home || !S.homeB.length)) {
      if (canStart(U[facWish].cost, 0.6)) {
        const back = facWish === 'air_factory', c = home ? toward(HOME, foe || HOME, back ? -60 : 130) : b, p = spotNear(facWish, c.x, c.y, home ? 520 : 300);
        if (p && A.build(b.id, facWish, p.x, p.y)) { setJob(b, { kind: 'build', type: facWish, x: p.x, y: p.y, t: T }); spend('a', U[facWish].cost); S.facAt = T; facDone = true; continue; }
      } else S.aWish = true;
    }
    const fp = freePools(b); let best = null, bs = Infinity;
    for (const p of fp) { const dh = D(p, HOME), de = foe ? D(p, foe) : 1e9; if (de < dh * 0.85 && T < 400) continue; const q = D(b, p) + dh * 0.45 + (de < dh * 1.1 ? 250 : 0); if (q < bs) { bs = q; best = p; } }
    if (best) {
      if (!canStart(500, 0.6)) { wish = true; if (D(b, best) > 75) { const q = toward(best, b, 55); ordMove(b, q.x, q.y, 30); } continue; }
      if (A.build(b.id, 'extractor', best.x, best.y)) { claims.set(best.id, { b: b.id, until: T + D(b, best) / 35 + 40 }); setJob(b, { kind: 'build', type: 'extractor', x: best.x, y: best.y, t: T }); spend('e', 500); continue; }
    }
    const dm = ready.find((v) => v.hpFrac < 0.95 && D(v, b) < 700 && A.reachable(b.move, b.x, b.y, v.x, v.y + 40)); if (dm) { A.assist(b.id, dm.id); continue; }
    const hu = myU.find((v) => v.id !== b.id && v.hpFrac < 0.8 && D(v, b) < 260 && !U[v.type].canBuild && !v.moving); if (hu) { A.assist(b.id, hu.id); continue; }
    if (home && D(b, HOME) > 260 && !o) ordMove(b, HOME.x + 60, HOME.y + 90, 60);
  }
  // --- улучшение экстракторов
  const upN = ready.filter((v) => v.upgrading && isEx(v.type)).length;
  if (T > P.upT && nEx >= 4 && upN < 1 + Math.floor(INC / 40)) {
    let best = null, bs = 1e9; for (const v of ready) if (v.type === 'extractor' && !v.upgrading) { const q = D(v, HOME) + (danger(v.x, v.y) > 4 ? 5000 : 0); if (q < bs) { bs = q; best = v; } }
    if (best) { if (canStart(800, 0.6)) { if (A.upgrade(best.id)) spend('e', 800); } else wish = true; }
  }
  return wish;
}

// ------------------------------------------------------------------ ПАРОМ: строители на чужие острова
const FY = { st: 'idle', crew: [], t: 0, pool: null };
const poolLand = (b, p) => A.reachable('land', b.x, b.y, p.x, p.y);
function ferryPools(from) { // свободные месторождения, куда не дойти от дома, сгруппированные по островам
  const out = []; for (const p of S.pools) { if (p.state === 'mine' || p.state === 'ally' || p.state === 'enemy') continue; const c = claims.get(p.id); if (c && T < c.until) continue; if (!A.canPlace('extractor', p.x, p.y) || danger(p.x, p.y, 'ground', 120) > 4) continue; out.push(p); }
  return out;
}
function ferry() {
  const tr = my.find((v) => v.type === 'air_transport' && !v.isBuilding); FY.tr = tr ? tr.id : null; if (!tr) { FY.st = 'idle'; FY.crew = []; return; }
  FY.crew = FY.crew.filter((id) => A.get(id));
  const crewV = FY.crew.map((id) => A.get(id));
  if (FY.st === 'idle') {
    const ps = ferryPools(tr); if (!ps.length) { if (tr.idle) ordMove(tr, HOME.x + 60, HOME.y + 120, 80); return; }
    // строители без дела, с наибольшей пользой рядом
    const spare = new Set((S.homeB || []).slice(0, Math.max(0, (S.homeB || []).length - S.keep)).map((b) => b.id)), hset = new Set((S.homeB || []).map((b) => b.id));
    const c = builders.filter((b) => { if (hset.has(b.id) && !spare.has(b.id)) return false; const o = b.orders[0]; return (!o || o.auto || o.type === 'move' || o.type === 'assist') && !(job.get(b.id) || {}).hold && !freePools(b).length; }).sort((p, q) => D(p, tr) - D(q, tr));
    if (!c.length) { if (tr.idle) ordMove(tr, HOME.x + 60, HOME.y + 120, 80); return; }
    const near = c.filter((b) => D(b, c[0]) < 500).slice(0, 4); FY.crew = near.map((b) => b.id); for (const b of near) setJob(b, { kind: 'ferry' });
    A.load(FY.crew, tr.id); const m = centroid(near); A.move(tr.id, m.x, m.y); FY.st = 'load'; FY.t = T; return;
  }
  if (FY.st === 'load') {
    const out = crewV.filter((v) => v.carriedBy !== tr.id);
    if (!out.length && crewV.length || (T - FY.t > 9 && tr.cargo.length)) { for (const v of out) { job.delete(v.id); } FY.crew = tr.cargo.slice(); FY.st = 'pick'; }
    else if (T - FY.t > 16) { for (const v of crewV) job.delete(v.id); FY.crew = []; FY.st = 'idle'; }
    else if (T - (FY.t2 || 0) > 2) { FY.t2 = T; A.load(out.map((v) => v.id), tr.id); }
    return;
  }
  if (FY.st === 'pick') {
    const ps = ferryPools(tr); if (!ps.length || !tr.cargo.length) { if (tr.cargo.length) A.unload(tr.id, HOME.x + 70, HOME.y + 130); for (const id of FY.crew) job.delete(id); FY.crew = []; FY.st = 'idle'; return; }
    let best = null, bs = -1e9; for (const p of ps) { const mates = ps.filter((q) => D(p, q) < 420).length; const de = foe ? D(p, foe) : 1e9, dh = D(p, HOME); const s = Math.min(mates, 4) * 500 - D(p, tr) * 0.9 - (de < dh ? (dh - de) * 1.2 : 0); if (s > bs) { bs = s; best = p; } }
    FY.pool = { id: best.id, x: best.x, y: best.y }; claims.set(best.id, { b: -1, until: T + 60 }); const c = toward(best, { x: W / 2, y: H / 2 }, 46); const q = A.nearestPassable('land', c.x, c.y, 6) || c; FY.drop = { x: q.x, y: q.y }; A.unload(tr.id, q.x, q.y); FY.st = 'fly'; FY.t = T; return;
  }
  if (FY.st === 'fly') {
    if (tr.cargo.length) { if (T - FY.t > 60) { FY.st = 'pick'; } else if (!tr.orders.length) A.unload(tr.id, FY.drop.x, FY.drop.y); return; }
    // высадились: первый строит здесь, остальные — на соседние точки того же острова или обратно на борт
    claims.delete(FY.pool.id); const crew = FY.crew.map((id) => A.get(id)).filter((v) => v && v.carriedBy == null); const ps = ferryPools(tr).filter((p) => D(p, FY.pool) < 520); const back = [];
    crew.forEach((b, k) => { const l = ps.filter((p) => !claims.has(p.id) && poolLand(b, p)).sort((p, q) => D(p, b) - D(q, b)); const p = l[0]; if (p && A.build(b.id, 'extractor', p.x, p.y)) { claims.set(p.id, { b: b.id, until: T + 60 }); setJob(b, { kind: 'build', type: 'extractor', x: p.x, y: p.y, t: T }); } else back.push(b); });
    if (back.length && ferryPools(tr).length) { FY.crew = back.map((b) => b.id); for (const b of back) setJob(b, { kind: 'ferry' }); A.load(FY.crew, tr.id); FY.st = 'load'; FY.t = T; } else { for (const b of back) job.delete(b.id); FY.crew = []; FY.st = 'idle'; }
  }
}

// ------------------------------------------------------------------ ПРОИЗВОДСТВО
function production() { // true — не хватило денег на желаемое
  let wish = false; const armed = [...mem.values()].filter((r) => U[r.type].armed);
  const have = (t) => (cnt[t] || 0) + (cnt['q_' + t] || 0), slot = (f) => !f.upgrading && (!f.queue.length || (f.queue.length === 1 && f.queue[0].progress > 0.8));
  const foeAir = armed.filter((r) => r.layer === 'air'), airV = foeAir.filter((r) => rng(r.type, 'ground') > 0).reduce((q, r) => q + U[r.type].cost, 0), eInt = foeAir.filter((r) => r.type === 'interceptor').length;
  // ---------- авиация
  const AF = ready.filter((f) => f.type.startsWith('air_factory')), nA2 = AF.filter((f) => f.type === 'air_factory_t2' || f.upgrading).length;
  const wantA2 = !LAND ? (INC >= P.a2 && AF.length >= 2 ? 1 : 0) + (INC >= 140 ? 1 : 0) + (INC >= 180 ? 2 : 0) + (INC >= 260 ? 4 : 0) : (INC >= 130 && AF.length ? 1 : 0) + (INC >= 200 ? 1 : 0);
  if (nA2 < wantA2 && !AF.some((f) => f.upgrading)) { const f = AF.filter((q) => q.type === 'air_factory').sort((p, q) => p.queue.length - q.queue.length)[0]; if (f && canStart(1600, 0.6)) { for (const q of f.queue) A.cancel(f.id, q.type); if (A.upgrade(f.id)) { f.upgrading = { progress: 0 }; spend('a', 1600); } } }
  const wantI = Math.min(10, Math.ceil(airV / 700) + Math.ceil(eInt * 1.3)), offP = S.pools.filter((p) => (p.state === 'free' || p.state === 'unknown') && !A.reachable('land', HOME.x, HOME.y + 60, p.x, p.y)).length;
  const wantTr = offP >= 2 && !have('air_transport') && T - (S.trT || -99) > 45 && ((made.gunship || 0) >= P.trG || LAND);
  let trDone = !wantTr;
  for (const f of AF) if (slot(f)) {
    const ni = have('interceptor'), ng = have('gunship'), nb = have('bomber'), nh = have('heavy_gunship'); let t = null, cat = 'a';
    if (!trDone) { t = 'air_transport'; cat = 'e'; } else if (ni < wantI) t = 'interceptor';
    else if (f.type === 'air_factory_t2' && (!LAND || S.airOK || INC > 150)) t = nb <= nh * 2 ? 'bomber' : 'heavy_gunship';
    else if (((S.airOK ?? true) && ng < P.airMax) || (!LAND && ng < 24)) t = 'gunship';
    if (!t) continue; if (!canStart(U[t].cost, 0.5)) { wish = true; continue; }
    if (order(f, t, cat) && t === 'air_transport') { trDone = true; S.trT = T; }
  }
  // ---------- земля
  const F = ready.filter((f) => f.type.startsWith('land_factory')), nT2 = F.filter((f) => f.type === 'land_factory_t2' || f.upgrading).length;
  const wantT2 = LAND ? (INC >= P.t2 && F.length >= 2 && S.myV > S.need * 0.8 ? 1 : 0) + (INC >= 150 ? 1 : 0) + (INC >= 200 ? 2 : 0) : 0;
  if (nT2 < wantT2 && !F.some((f) => f.upgrading)) { const f = F.filter((q) => q.type === 'land_factory').sort((p, q) => p.queue.length - q.queue.length)[0]; if (f && canStart(1400, 0.6)) { for (const q of f.queue) A.cancel(f.id, q.type); if (A.upgrade(f.id)) { f.upgrading = { progress: 0 }; spend('a', 1400); } } }
  for (const f of F) if (slot(f)) {
    const lt = have('light_tank'), ht = have('heavy_tank'), ar = have('artillery'), za = have('aa_vehicle'); let t = f.type === 'land_factory_t2' ? 'heavy_tank' : 'light_tank';
    if ((made.scout_buggy || 0) < P.nb && T < 200) t = 'scout_buggy';
    else if (airV + eInt > 0 && za < Math.ceil(airV / 700) + 1) t = 'aa_vehicle';
    else if (lt + ht * 3 >= 4 && ar < (lt + ht * 3) * P.art) t = 'artillery';
    if (!canStart(U[t].cost, 0.5)) { wish = true; continue; }
    order(f, t);
  }
  return wish;
}

// ------------------------------------------------------------------ РЕЙД
const raidPlan = { t: -9, tgt: null, path: null, cell: -1 }, airPlan = { t: -9, tgt: null, path: null, cell: -1 };
function raidValue(e, n, type) { // {v: ценность, k: время убийства}
  const d = U[e.type], ds = dps(type, e.type) * n; if (ds <= 0) return null;
  const k = e.hp / ds; let v = 0;
  if (d.canBuild) v = T < 300 ? 650 : 400;
  else if (e.isBuilding) {
    const inv = d.cost * (e.built < 1 ? e.built : 1);
    if (e.built < 1) v = inv + 150; else if (d.income && !d.isHQ) v = d.cost * 0.8 + d.income * 25; else if (e.type === 'hq') v = 1500; else v = d.cost * 0.7;
  } else v = d.cost * (d.armed ? 1 : 0.7);
  if (type !== 'scout_buggy' && !e.isBuilding && d.armed) { if (D(e, HOME) < 900 || myB.some((b) => D(b, e) < 260)) v *= 1.6; else if (MA.mc && D(e, MA.mc) < 700) v *= 1.4; }
  return { v, k };
}
/** Отряд налётчиков: ищет самую выгодную цель с учётом пути и опасности, бьёт сосредоточенно. */
function squadRaid(P0, R, type, layer) {
  const home = R.filter((u) => u.hpFrac < (layer === 'air' ? 0.4 : 0)); // раненые вертолёты — домой на ремонт
  if (home.length) { for (const u of home) ordMove(u, HOME.x + 70, HOME.y + 110, 60); R = R.filter((u) => !home.includes(u)); }
  if (!R.length) return;
  const thr = threats(layer, layer === 'air' ? 25 : 5), sp = U[type].speed;
  const lead = R.reduce((a, b) => (D(a, foe) < D(b, foe) ? a : b));
  const grp = R.filter((u) => D(u, lead) < 280), rest = R.filter((u) => D(u, lead) >= 280);
  const c = centroid(grp);
  const armedNear = foes.filter((e) => U[e.type].armed && (!e.isBuilding || layer === 'air') && (e.built ?? 1) >= 1 && rng(e.type, layer) > 0 && D(e, c) < (layer === 'air' ? rng(e.type, 'air') + 140 : 420));
  const pw = power(grp, armedNear);
  if (T - P0.t > 0.6 || !P0.tgt || !A.get(P0.tgt.id)) {
    P0.t = T;
    const dang = dangerGrid(type, thr, layer === 'air' ? 30 : 12);
    const f = dijkstra(U[type].move, lead.x, lead.y, dang, 0.25);
    let best = null, bs = -Infinity, bc = -1;
    const cand = foes.slice(); const vis = new Set(foes.map((e) => e.id));
    for (const k of known) if (!vis.has(k.id)) cand.push({ ...k, isBuilding: true, layer: U[k.type].layer });
    if (layer === 'air') for (const m of mem.values()) if (!vis.has(m.id) && !m.gone && T - m.seen < 12 && isLong(m.type)) cand.push(m);
    const r0 = U[type].maxRange;
    for (const e of cand) {
      const rv = raidValue(e, grp.length, type); if (!rv) continue;
      if (U[e.type].armed && !e.isBuilding && rng(e.type, layer) > 0 && pw < 1.3) continue;
      const R0 = r0 * 0.86 + half(U[e.type]), cr = Math.ceil(R0 / CELL), ex = Math.floor(e.x / CELL), ey = Math.floor(e.y / CELL);
      let bcell = -1, bcost = Infinity;
      for (let dy = -cr; dy <= cr; dy++) for (let dx = -cr; dx <= cr; dx++) {
        const x = ex + dx, y = ey + dy; if (x < 0 || y < 0 || x >= GW || y >= GH) continue; const i = y * GW + x; if (!(f.dist[i] < Infinity)) continue;
        const dd = hyp((x + 0.5) * CELL - e.x, (y + 0.5) * CELL - e.y); if (dd > R0) continue;
        const cst = f.dist[i] * CELL / 100 + dang[i] * Math.min(rv.k, 20) * 0.02;
        if (cst < bcost) { bcost = cst; bcell = i; }
      }
      if (bcell < 0) continue;
      const travel = f.dist[bcell] * CELL / sp, loss = dang[bcell] * rv.k * (U[type].cost / U[type].hp);
      const s = (rv.v - loss) / (4 + travel + rv.k) + (P0.tgt && P0.tgt.id === e.id ? 6 : 0);
      if (s > bs) { bs = s; best = e; bc = bcell; }
    }
    if (best && bs > 1) { P0.tgt = { id: best.id, type: best.type, x: best.x, y: best.y }; P0.cell = bc; P0.path = waypoints(pathTo(f, bc)); P0.seek = null; }
    else {
      P0.tgt = null; let g = null, gs = Infinity;
      const pts = [{ x: foe.x, y: foe.y, w: -600 }]; for (const p of A.pools()) if (p.state !== 'mine' && D(p, foe) < D(p, HOME) + 300) pts.push({ x: p.x, y: p.y, w: 0 });
      for (const p of pts) { const i = clamp(Math.floor(p.y / CELL), 0, GH - 1) * GW + clamp(Math.floor(p.x / CELL), 0, GW - 1); const last = S['v' + i] || -999; if (A.isVisible(p.x, p.y)) { S['v' + i] = T; continue; } const dst = Math.min(f.dist[i], 1e6); const s = dst * CELL + p.w - Math.min(900, (T - last) * 8) + dang[i] * 60; if (s < gs) { gs = s; g = { x: p.x, y: p.y, i }; } }
      P0.seek = g; P0.path = g ? waypoints(pathTo(f, g.i)) : null;
    }
  }
  const tg = P0.tgt ? (A.get(P0.tgt.id) || P0.tgt) : null;
  const go = (u, path, fin) => {
    if (!path || !path.length) { ordMove(u, fin.x, fin.y, 30); return; }
    let bi = 0, bd = 1e9; for (let i = 0; i < path.length; i++) { const d = D(u, path[i]); if (d < bd) { bd = d; bi = i; } } if (bd < 70 && bi < path.length - 1) bi++;
    ordMove(u, path[bi].x, path[bi].y, 26);
  };
  const alloc = {};
  for (const u of grp) {
    if (armedNear.length && pw >= 1.3) { let b = null, bs2 = 1e9; for (const e of armedNear) { const s = eff(u.x, u.y, e) + e.hp * 0.35; if (s < bs2) { bs2 = s; b = e; } } if (b && eff(u.x, u.y, b) < 260) { ordAttack(u, b); continue; } }
    if (armedNear.length && pw < 0.8) { const ec = centroid(armedNear); if (D(u, ec) < 330 + (layer === 'air' ? 60 : 0)) { const p = toward(ec, u, D(ec, u) + 200); ordMove(u, clamp(p.x, 20, W - 20), clamp(p.y, 20, H - 20), 60); continue; } }
    if (tg) {
      if (eff(u.x, u.y, tg) <= U[type].maxRange * 0.9 && A.get(tg.id)) {
        alloc[tg.id] = (alloc[tg.id] || 0) + dps(type, tg.type) * 1.2;
        if (alloc[tg.id] > tg.hp + dps(type, tg.type) * 1.2 && layer === 'air') { let b = null, bs2 = 0; for (const e of foes) { if (e.id === tg.id || eff(u.x, u.y, e) > U[type].maxRange * 0.92) continue; const rv = raidValue(e, 1, type); if (rv && rv.v / (rv.k + 1) > bs2) { bs2 = rv.v / (rv.k + 1); b = e; } } if (b) { ordAttack(u, b); continue; } }
        ordAttack(u, tg);
      } else { const fin = { x: cellX(P0.cell), y: cellY(P0.cell) }; if (D(u, fin) < 45 && A.get(tg.id)) ordAttack(u, tg); else go(u, P0.path, fin); }
    } else if (P0.seek) go(u, P0.path, P0.seek);
  }
  for (const u of rest) ordMove(u, lead.x, lead.y, 120);
}
function raid() {
  const R = fighters.filter((u) => u.type === 'scout_buggy'); if (!R.length || !foe) return;
  if (!S.raidGo) { if (R.length >= 3 || T > 60) S.raidGo = T; }
  // угрозы дому — в первую очередь
  const intr = foeU.filter((e) => U[e.type].armed && e.layer === 'ground' && (D(e, HOME) < 520 || myB.some((b) => D(b, e) < 260)));
  if (intr.length) { const nearR = R.filter((u) => D(u, HOME) < 900), all = fighters.filter((u) => D(u, HOME) < 900); if (nearR.length && power(all.concat(hq ? [hq] : []), intr) > 0.8) { for (const u of R) { let b = null, bs = 1e9; for (const e of intr) { const s = D(u, e) + e.hp * 0.3; if (s < bs) { bs = s; b = e; } } if (b && (D(u, HOME) < 1100)) ordAttack(u, b); } return; } }
  if (!S.raidGo) { const g = toward(HOME, foe, 150); for (const u of R) ordMove(u, g.x, g.y, 50); return; }
  squadRaid(raidPlan, R, 'scout_buggy', 'ground');
}
const BP = { t: -9, go: false, tgt: null };
function bombers(B) {
  if (!BP.go && B.length >= P.bmMin) BP.go = true; if (BP.go && B.length < 2) BP.go = false;
  const near = foeU.filter((e) => D(e, HOME) < 900 && dps('bomber', e.type) > 0);
  const aa = threats('air', 30);
  if (!BP.go && !near.length) { for (const u of B) ordMove(u, HOME.x - 60, HOME.y - 60, 120); return; }
  const c = centroid(B);
  if (T - BP.t > 1 || !BP.tgt || !(A.get(BP.tgt.id) || known.some((k) => k.id === BP.tgt.id))) {
    BP.t = T; let best = null, bs = -1e9; const vis = new Set(foes.map((e) => e.id)), cand = foes.slice(); for (const k of known) if (!vis.has(k.id)) cand.push({ ...k, isBuilding: true, layer: U[k.type].layer });
    for (const e of cand) {
      if (dps('bomber', e.type) <= 0 || (!e.isBuilding && hyp(e.vx || 0, e.vy || 0) > 40)) continue; const d = U[e.type];
      let v = d.cost * (e.built < 1 ? 0.4 : 1); if (rng(e.type, 'air') > 0) v *= 2.2; else if (e.type.includes('factory')) v *= 1.6; else if (d.canBuild) v = 700; else if (e.type === 'hq') v *= 1.1; if (!BP.go && D(e, HOME) > 1000) continue;
      let loss = 0; for (const a of aa) { const r = rng(a.type, 'air'); const dd = D(a, e); if (dd < r + 80) loss += dps(a.type, 'bomber') * (a.id === e.id ? 0.6 : 1); }
      const k = e.hp / (46 * B.length) + 4, tr = D(e, c) / 140, clump = foes.reduce((q, z) => q + (z.id !== e.id && D(z, e) < 70 ? U[z.type].cost * 0.35 : 0), 0);
      const s = (v + clump - loss * (k + 3) * 1.46) / (k + tr + 3) * (BP.tgt && BP.tgt.id === e.id ? 1.3 : 1); if (s > bs) { bs = s; best = e; }
    }
    BP.tgt = best && bs > 0 ? { id: best.id, x: best.x, y: best.y } : null;
  }
  for (const u of B) { if (u.hpFrac < 0.3) { ordMove(u, HOME.x - 60, HOME.y - 60, 120); continue; } if (!BP.tgt) { ordMove(u, HOME.x - 60, HOME.y - 60, 120); continue; } if (A.get(BP.tgt.id)) ordAttack(u, BP.tgt); else ordMove(u, BP.tgt.x, BP.tgt.y, 40); }
}
function air() {
  const G = fighters.filter((u) => u.type === 'gunship' || u.type === 'heavy_gunship'), I = fighters.filter((u) => u.type === 'interceptor'); if (!foe) return;
  if (G.length) {
    if (!S.airGo) { if (G.length >= P.airMin) S.airGo = T; else { const near = foeU.filter((e) => D(e, HOME) < 800 && dps('gunship', e.type) > 0); if (near.length) squadRaid(airPlan, G, 'gunship', 'air'); else for (const u of G) ordMove(u, HOME.x + 80, HOME.y - 40, 90); } }
    if (S.airGo) squadRaid(airPlan, G, 'gunship', 'air');
  }
  const B = fighters.filter((u) => u.type === 'bomber');
  if (B.length) bombers(B);
  if (I.length) { // перехватчики: бить авиацию врага там, где нет зениток
    const aa = threats('air', 30).filter((e) => e.type !== 'interceptor'), tg = foeU.filter((e) => e.layer === 'air' && !aa.some((a) => D(a, e) < rng(a.type, 'air') + 60));
    for (const u of I) { let b = null, bs = 1e9; for (const e of tg) { const s = D(u, e) - (U[e.type].armed ? 400 : 0) - (D(e, HOME) < 900 ? 300 : 0); if (s < bs) { bs = s; b = e; } } if (b) ordAttack(u, b); else { const g = MA.state === 'attack' && MA.mc ? MA.mc : HOME; ordMove(u, g.x, g.y, 200); } }
  }
}

// ------------------------------------------------------------------ СИМУЛЯТОР БОЯ
const _tid = {}, _tlist = []; let _dt = [], _isB = [], _hs = [], _sp = [], _rg = [], _bal = [], _val = [];
function tid(t) {
  let i = _tid[t]; if (i !== undefined) return i;
  i = _tid[t] = _tlist.length; _tlist.push(t); const d = U[t];
  _isB[i] = d.isBuilding ? 1 : 0; _hs[i] = half(d); _sp[i] = d.isBuilding ? 0 : d.speed; _val[i] = d.cost / d.hp;
  _bal[i] = minRng(t) > 0 ? 1 : 0;
  for (const row of _dt) row.length = _tlist.length;
  _dt[i] = []; _rg[i] = [];
  for (let j = 0; j < _tlist.length; j++) { for (const [p, q] of [[i, j], [j, i]]) { const x = _tlist[p], y = _tlist[q]; let v = dps(x, y); if (_bal[p] && !U[y].isBuilding) v *= 0.55; _dt[p][q] = v; _rg[p][q] = rng(x, U[y].layer); } }
  return i;
}
/** Быстрый прогон боя: A и B — списки {type,x,y,hp}. Возвращает стоимость потерь обеих сторон. ax,ay — сдвиг стороны A. */
function simFight(As, Bs, ax = 0, ay = 0, maxT = 30, mobOnly = false) {
  const na = As.length, n = na + Bs.length; if (n > 160) { const k = Math.ceil(n / 160); As = As.filter((_, i) => i % k === 0); Bs = Bs.filter((_, i) => i % k === 0); return simFight(As, Bs, ax, ay, maxT, mobOnly); }
  const X = new Float32Array(n), Y = new Float32Array(n), HP = new Float32Array(n), H0 = new Float32Array(n), dm = new Float32Array(n), K = new Int16Array(n), tg = new Int16Array(n).fill(-1);
  for (let i = 0; i < n; i++) { const u = i < na ? As[i] : Bs[i - na]; X[i] = u.x + (i < na ? ax : 0); Y[i] = u.y + (i < na ? ay : 0); HP[i] = H0[i] = u.hp; K[i] = tid(u.type); }
  let la = na, lb = n - na, t = 0; const dt = 0.6; if (mobOnly) { lb = 0; for (let i = na; i < n; i++) if (!_isB[K[i]]) lb++; }
  for (let st = 0; t < maxT && la > 0 && lb > 0; st++, t += dt) {
    let acted = false;
    for (let i = 0; i < n; i++) {
      if (HP[i] <= 0) continue; const ki = K[i], lo = i < na ? na : 0, hi = i < na ? n : na;
      let j = tg[i];
      if (j < 0 || HP[j] <= 0 || (st + i) % 5 === 0) {
        j = -1; let bd = 1e9; const row = _dt[ki], rr = _rg[ki];
        for (let q = lo; q < hi; q++) { if (HP[q] <= 0) continue; const kq = K[q]; if (row[kq] <= 0) continue; const dx = X[q] - X[i], dy = Y[q] - Y[i]; let d = Math.sqrt(dx * dx + dy * dy) - _hs[kq]; if (d < rr[kq]) d = d * 0.3 + HP[q] * 0.12 - (_dt[kq][ki] > 0 ? 40 : 0); else if (_isB[kq]) d += _dt[kq][ki] <= 0 ? 250 : mobOnly ? 200 : 0; if (d < bd) { bd = d; j = q; } }
        tg[i] = j;
      }
      if (j < 0) continue;
      const kj = K[j], dx = X[j] - X[i], dy = Y[j] - Y[i], dd = Math.sqrt(dx * dx + dy * dy), r = _rg[ki][kj];
      if (dd - _hs[kj] <= r) { dm[j] += _dt[ki][kj] * dt; acted = true; }
      else if (_sp[ki] > 0) { const s = Math.min(_sp[ki] * dt, dd - _hs[kj] - r + 6) / dd; X[i] += dx * s; Y[i] += dy * s; acted = true; }
    }
    for (let i = 0; i < n; i++) if (dm[i] > 0) { if (HP[i] > 0) { HP[i] -= dm[i]; if (HP[i] <= 0) { if (i < na) la--; else if (!mobOnly || !_isB[K[i]]) lb--; } } dm[i] = 0; }
    if (!acted) break;
  }
  let a0 = 0, a1 = 0, b0 = 0, b1 = 0;
  for (let i = 0; i < n; i++) { const v = _val[K[i]]; if (i < na) { a0 += H0[i] * v; a1 += Math.max(0, HP[i]) * v; } else { b0 += H0[i] * v; b1 += Math.max(0, HP[i]) * v; } }
  return { a0, a1, b0, b1, lossA: a0 - a1, lossB: b0 - b1, t, la, lb };
}

// ------------------------------------------------------------------ АРМИЯ
const RAID = new Set(['scout_buggy']);
const AIRU = new Set(['gunship', 'heavy_gunship', 'bomber', 'interceptor']);
const isLong = (t) => rng(t, 'ground') >= 400;
const MA = { state: 'gather', since: 0, obj: null, fld: null, fldT: -99, main: new Set(), evalT: -9, ok: 0, home: null, homeT: -99, siege: false, wave: new Set(), last: -999 };
const valOf = (l) => { let s = 0; for (const u of l) s += U[u.type].cost * (u.hp / U[u.type].hp); return s; };
function objective(F) { // что ломать следующим
  const c = centroid(F), slow = 36; let best = null, bs = -1e9; const tot = {};
  const stat = known.filter((k) => k.built >= 1 && rng(k.type, 'ground') > 0);
  for (const k of known) {
    const d = U[k.type]; let w = d.cost; if (k.type.includes('factory')) w *= 1.5; else if (k.type === 'hq') w *= 1.1; else if (isEx(k.type)) w *= 1.2; if (d.armed && k.type !== 'hq') w *= 0.8;
    let kd = 0; const tr = D(k, c) / slow; let def = 0; for (const s of stat) if (D(s, k) < 330) def += U[s.type].cost;
    const s = (w + 150) / (tr + 25 + def * 0.012) * (MA.obj && MA.obj.id === k.id ? 1.25 : 1); if (s > bs) { bs = s; best = k; }
  }
  if (best) return { id: best.id, type: best.type, x: best.x, y: best.y };
  if (!A.isExplored(foe.x, foe.y) || !S.foeSeen) { if (A.isVisible(foe.x, foe.y)) S.foeSeen = true; return { x: foe.x, y: foe.y }; }
  let g = null, gs = 1e18; for (const p of A.pools()) { if (p.state === 'mine' || A.isVisible(p.x, p.y)) { S['pv' + p.id] = T; continue; } const s = D(p, c) - (T - (S['pv' + p.id] || -500)) * 12; if (s < gs) { gs = s; g = p; } }
  return g ? { x: g.x, y: g.y } : { x: foe.x, y: foe.y };
}
function follow(fld, x, y, k, stop) { // точка в k клетках дальше по полю направлений
  let c = clamp(Math.floor(y / CELL), 0, GH - 1) * GW + clamp(Math.floor(x / CELL), 0, GW - 1);
  if (!(fld.dist[c] < Infinity)) { let b = -1, bd = 1e9; const cx = c % GW, cy = (c / GW) | 0; for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) { const X = cx + dx, Y = cy + dy; if (X < 0 || Y < 0 || X >= GW || Y >= GH) continue; const i = Y * GW + X; if (fld.dist[i] < Infinity) { const q = dx * dx + dy * dy; if (q < bd) { bd = q; b = i; } } } if (b < 0) return null; c = b; }
  let n = 0; while (k-- > 0) { const p = fld.par[c]; if (p < 0) break; if (stop && stop[p] > 0) break; c = p; n++; }
  return { x: cellX(c), y: cellY(c), n, c };
}
const fdist = (fld, u) => { const c = clamp(Math.floor(u.y / CELL), 0, GH - 1) * GW + clamp(Math.floor(u.x / CELL), 0, GW - 1); let v = fld.dist[c]; if (!(v < Infinity)) { const f = follow(fld, u.x, u.y, 0); v = f ? fld.dist[f.c] : Infinity; } return v * CELL; };
function rallyPoint() {
  if (S.rally && T - S.rallyT < 15) return S.rally;
  S.rallyT = T; let p = null; if (LAND && foe) { const f = dijkstra('land', foe.x, foe.y, new Float32Array(GW * GH), 0, 260); p = follow(f, HOME.x, HOME.y + 80, 11); }
  return S.rally = p || toward(HOME, foe || HOME, 260);
}
const isStat = (k) => k.built >= 1 && rng(k.type, 'ground') > 0;
/** Решение группы о бое с ближайшими врагами. st — состояние группы {eng, bad, simT}. */
function judge(st, G, near, stats, cover) {
  if (T - (st.simT || 0) < 0.5 && st.sim && near.length) return st.eng;
  st.simT = T; if (!near.length) { st.eng = false; st.bad = 0; st.sim = null; return false; }
  const r = simFight(cover && cover.length ? G.concat(cover) : G, near.concat(stats), 0, 0, 30, true); st.sim = r;
  const good = st.eng ? r.lossB > r.lossA * 0.7 && r.a1 > r.a0 * 0.12 : r.lossB > r.lossA * 1.1 && r.a1 > r.a0 * 0.3;
  if (good) { st.eng = true; st.bad = 0; st.engT = T; } else if (++st.bad >= (st.eng ? 4 : 1)) st.eng = false;
  return st.eng;
}
function clusters(l, R) { const out = []; for (const e of l) { let c = out.find((q) => q.some((z) => D(z, e) < R)); if (c) c.push(e); else out.push([e]); } return out; }
const DEF = {}; // состояния оборонительных боёв
function defend(F, mainAway) {
  const used = new Set();
  const intr = [...mem.values()].filter((r) => T - r.seen < 4 && !r.gone && U[r.type].armed && r.layer !== 'sub' && (myB.some((b) => D(b, r) < Math.max(300, rng(r.type, 'ground') + 60)) || builders.some((b) => D(b, r) < 280)));
  if (!intr.length) return used;
  const cl = clusters(intr, 420).sort((p, q) => D(centroid(p), HOME) - D(centroid(q), HOME));
  for (const C of cl) {
    const c = centroid(C), cv = valOf(C), dh = D(c, HOME);
    const av = F.filter((u) => !used.has(u.id) && C.some((e) => dps(u.type, e.type) > 0) && D(u, c) < 1500 && (!mainAway.has(u.id) || D(u, c) < 800 || (dh < 800 && cv > 2200)));
    if (!av.length) continue;
    av.sort((p, q) => D(p, c) - D(q, c)); const use = []; let v = 0; for (const u of av) { use.push(u); v += U[u.type].cost; if (v > cv * 2.2 + 500 && use.length >= 3) break; }
    const cover = ready.filter((b) => rng(b.type, C[0].layer) > 0 && D(b, c) < rng(b.type, C[0].layer) + 120);
    const key = Math.round(c.x / 500) + ':' + Math.round(c.y / 500), st = (DEF[key] ||= { bad: 0 });
    const near = [...mem.values()].filter((r) => T - r.seen < 6 && !r.gone && U[r.type].armed && D(r, c) < 700);
    if (judge(st, use, near, [], cover) || dh < 380) { fight(use, foeU.filter((e) => D(e, c) < 760), true, used, null); for (const u of use) used.add(u.id); }
    else { const rp = rallyPoint(); for (const u of use) { const p = D(u, c) < 700 ? HOME : rp; ordMove(u, p.x, p.y + 60, 90); used.add(u.id); } }
  }
  return used;
}
function army() {
  const F = fighters.filter((u) => !RAID.has(u.type) && !AIRU.has(u.type)); if (!F.length || !foe) return;
  const ids = new Set(F.map((u) => u.id)); for (const s of [MA.main, MA.wave]) for (const id of s) if (!ids.has(id)) s.delete(id);
  const rp = rallyPoint(); if (A.isVisible(foe.x, foe.y)) S.foeLook = T;
  const stat = known.filter(isStat);
  const mobAll = [...mem.values()].filter((r) => U[r.type].armed && rng(r.type, 'ground') > 0), mob = mobAll.filter((r) => T - r.seen < 75 && !r.gone);
  const used = defend(F, MA.state === 'attack' ? MA.main : new Set());
  const nearOf = (G, c, R) => mob.filter((r) => T - r.seen < 6 && r.layer !== 'air' && (D(r, c) < R || G.some((u) => D(u, r) < rng(r.type, 'ground') + 110)));
  if (MA.state === 'gather') {
    const G = F.filter((u) => !used.has(u.id)); if (!G.length) return;
    const c = centroid(G), near = nearOf(G, c, 700);
    if (near.length) {
      const eng = judge(MA.gst ||= { bad: 0 }, G, near, stat.filter((s) => D(s, c) < 1000), ready.filter((b) => rng(b.type, 'ground') > 0 && D(b, c) < 420));
      if (eng) { fight(G, foes.filter((e) => D(e, c) < 900), true, null, null); return; }
      if (near.some((e) => G.some((u) => D(u, e) < rng(e.type, 'ground') + 100))) { for (const u of G) ordMove(u, HOME.x + (u.id % 5 - 2) * 40, HOME.y + 90 + (u.id % 3) * 30, 70); return; }
    }
    if (T - MA.evalT > 1) {
      MA.evalT = T; const Q = G.filter((u) => D(u, rp) < 480), v = valOf(Q);
      if (v >= 900) {
        const obj = objective(Q), qc = centroid(Q), arty = Q.filter((u) => isLong(u.type)).length, ns = stat.filter((s) => D(s, obj) < 420), dir = toward(obj, qc, 430);
        const B = mobAll.concat(arty >= 4 ? ns.filter((_, i) => i % 2 === 0) : ns);
        const r = simFight(Q, B.map((e) => ({ type: e.type, hp: U[e.type].isBuilding ? e.hp : U[e.type].hp, x: obj.x + clamp(e.x - obj.x, -220, 220), y: obj.y + clamp(e.y - obj.y, -220, 220) })), dir.x - qc.x, dir.y - qc.y);
        S.dec = [Math.round(v), Math.round(r.b0), +(r.a1 / r.a0).toFixed(2), r.lb];
        const intel = T - (S.foeLook || -999) < 60 || v > (T - 60) * 22;
        if (intel && r.lb === 0 && r.a1 > r.a0 * P.atk || ME.unitCount > ME.unitCap * 0.85) { MA.state = 'attack'; MA.since = T; MA.obj = obj; MA.main = new Set(Q.map((u) => u.id)); MA.fldT = -99; MA.st = { bad: 0 }; }
      }
    }
    for (const u of G) ordMove(u, rp.x, rp.y, 130, true);
    return;
  }
  // ===== атака
  const mainU = F.filter((u) => MA.main.has(u.id) && !used.has(u.id)), waveU = F.filter((u) => MA.wave.has(u.id) && !used.has(u.id)), res = F.filter((u) => !MA.main.has(u.id) && !MA.wave.has(u.id) && !used.has(u.id));
  if (!mainU.length) { if (!F.some((u) => MA.main.has(u.id))) { MA.state = 'gather'; MA.since = T; MA.wave.clear(); } return; }
  const mc = MA.mc = centroid(mainU);
  if (res.length) {
    if (D(mc, rp) < 600) for (const u of res) MA.wave.add(u.id);
    else { const G = res.filter((u) => D(u, rp) < 260); if (G.length >= P.wave && (!waveU.length || waveU.every((u) => D(u, rp) > 500)) && valOf(G) > Math.min(2500, valOf(mainU) * 0.2)) for (const u of G) MA.wave.add(u.id); for (const u of res) if (!MA.wave.has(u.id)) ordMove(u, rp.x, rp.y, 110, true); }
  }
  if (!MA.obj || (MA.obj.id && !known.some((k) => k.id === MA.obj.id)) || (!MA.obj.id && (known.length || A.isVisible(MA.obj.x, MA.obj.y))) || T - (MA.objT || 0) > 8) { const o = objective(mainU); MA.objT = T; if (!MA.obj || o.id !== MA.obj.id || D(o, MA.obj) > 40) { MA.obj = o; MA.fldT = -99; } }
  if (T - MA.fldT > 2.5) { MA.fldT = T; MA.dang = dangerGrid('light_tank', stat, 26); MA.fld = dijkstra('land', MA.obj.x, MA.obj.y, MA.dang, 0.12, 240); }
  const obj = MA.obj, fld = MA.fld, dang = MA.dang;
  // --- волны подкреплений
  const wv = []; for (const u of waveU) { if (D(u, mc) < 380) { MA.wave.delete(u.id); MA.main.add(u.id); continue; } wv.push({ u, d: fdist(fld, u) }); }
  if (wv.length) {
    const WU = wv.map((q) => q.u), wc = centroid(WU), wn = nearOf(WU, wc, 420); let eng = false;
    if (wn.length) { eng = judge(MA.wst ||= { bad: 0 }, WU, wn, stat.filter((s) => D(s, wc) < 700), null); if (eng) fight(WU, foes.filter((e) => D(e, wc) < 700), true, null, null); }
    if (!eng) { wv.sort((a, b) => a.d - b.d); const back = wv[Math.floor(wv.length * 0.8)].d; for (const { u, d } of wv) { if (d < back - 150) { if (u.orders.length && u.orders[0].type === 'move') A.stop(u.id); continue; } const p = D(u, mc) < 600 ? mc : (follow(fld, u.x, u.y, 8, dang) || mc); ordMove(u, p.x, p.y, 70, true); } }
  }
  // --- бой основной группы
  const st = (MA.st ||= { bad: 0 }), near = nearOf(mainU, mc, 620), statN = stat.filter((s) => D(s, mc) < 900 || mainU.some((u) => D(u, s) < rng(s.type, 'ground') + 60));
  const eng = judge(st, mainU, near, statN, null);
  if (T - (MA.simT || 0) > 0.6) {
    MA.simT = T; const loc = stat.filter((s) => D(s, obj) < 300 || mainU.some((u) => D(u, s) < rng(s.type, 'ground') + 100));
    const r = MA.full = simFight(mainU, near.concat(loc)); MA.assault = r.b0 > 0 ? r.a1 > r.a0 * (MA.assault ? 0.45 : 0.62) && r.lossB > r.lossA * (MA.assault ? 0.9 : 1.4) : true;
  }
  if (near.length && eng) { const acted = new Set(); fight(mainU, foes.filter((e) => D(e, mc) < 900), true, acted, MA.assault ? null : null, near); return; }
  if (near.length && near.some((e) => mainU.some((u) => D(u, e) < rng(e.type, 'ground') + 80))) { // бой невыгоден — отойти
    const hf = dijkstraHome(); let far = 0; for (const u of mainU) { const p = follow(hf, u.x, u.y, 7) || rp; if (D(u, rp) > 350) far++; ordMove(u, p.x, p.y, 50); }
    MA.wd = (MA.wd || 0) + 1; if (far < mainU.length * 0.4) { MA.state = 'gather'; MA.since = T; MA.main.clear(); MA.wave.clear(); }
    return;
  }
  if (valOf(mainU) < 700 && known.some(isStat)) { MA.state = 'gather'; MA.main.clear(); MA.wave.clear(); return; }
  const tg = foes.filter((e) => mainU.some((u) => eff(u.x, u.y, e) < rng(u.type, e.layer) + 60));
  const ds = mainU.map((u) => ({ u, d: fdist(fld, u) })).sort((a, b) => a.d - b.d);
  const ref = ds[Math.min(ds.length - 1, Math.floor(ds.length * 0.6))].d, front = ds[Math.floor(ds.length * 0.15)].d, acted = new Set();
  if (tg.length) fight(mainU, tg, false, acted, MA.assault ? null : dang);
  for (const { u, d } of ds) {
    if (acted.has(u.id)) continue;
    if (isLong(u.type)) {
      if (D(u, obj) < rng(u.type, 'ground') * 0.9 && d < front + 40) { if (u.orders.length && u.orders[0].type === 'move') A.stop(u.id); continue; }
      if (d < front + 70 && !MA.assault) { if (u.orders.length && u.orders[0].type === 'move') A.stop(u.id); continue; }
      const p = follow(fld, u.x, u.y, 6, dang); if (p) ordMove(u, p.x, p.y, 40); continue;
    }
    if (d < ref - 170) { if (u.orders.length && u.orders[0].type === 'move') A.stop(u.id); continue; }
    const p = follow(fld, u.x, u.y, 6, MA.assault ? null : dang); if (p && p.n) ordMove(u, p.x, p.y, 40);
    else if (MA.assault) ordMove(u, obj.x, obj.y, 60, true);
    else if (dang[clamp(Math.floor(u.y / CELL), 0, GH - 1) * GW + clamp(Math.floor(u.x / CELL), 0, GW - 1)] > 0) { const q = follow(dijkstraHome(), u.x, u.y, 3); if (q) ordMove(u, q.x, q.y, 30); }
  }
}
function dijkstraHome() { if (T - MA.homeT > 6) { MA.homeT = T; const rp = rallyPoint(); MA.home = dijkstra('land', rp.x, rp.y, MA.dang || new Float32Array(GW * GH), 0.12); } return MA.home; }
/** Бой: распределение целей. acted — кому выдан приказ; dang — сетка опасности, в которую нельзя заходить (null — можно). */
function fight(F, E, home, acted, dang) {
  const alloc = {}, inD = (x, y) => dang && dang[clamp(Math.floor(y / CELL), 0, GH - 1) * GW + clamp(Math.floor(x / CELL), 0, GW - 1)] > 0;
  for (const u of F) {
    let best = null, bs = 0; const long = isLong(u.type), mr = minRng(u.type), uD = inD(u.x, u.y);
    for (const e of E) {
      const dp = dps(u.type, e.type); if (dp <= 0) continue; const r = rng(u.type, e.layer);
      const d = eff(u.x, u.y, e), need = Math.max(0, d - r * 0.95);
      if (need > (long ? 90 : home ? 700 : 240)) continue;
      if (need > 0 && dang) { const q = toward(e, u, r * 0.85 + half(U[e.type])); if (inD(q.x, q.y)) continue; }
      const ed = U[e.type], th = ed.armed && rng(e.type, u.layer) > 0 ? dps(e.type, u.type) : ed.armed ? 5 : 0;
      let v = (th * (e.isBuilding && !long ? 0.8 : 1) + (ed.canBuild ? 14 : e.isBuilding ? (e.type.includes('factory') ? 7 : e.type === 'hq' ? 5 : isEx(e.type) ? 5 : 3) : 4)) * dp / (e.hp + 60);
      v /= 1 + need / 45;
      if (long) { if (mr && D(u, e) < mr + 5) v *= 0.1; if (!e.isBuilding) v *= hyp(e.vx || 0, e.vy || 0) > 12 ? 0.35 : 1.3; else if (ed.armed && e.type !== 'hq') v *= 1.8; }
      if ((alloc[e.id] || 0) > e.hp) v *= 0.2;
      if (u.orders[0] && u.orders[0].target === e.id) v *= 1.3;
      if (v > bs) { bs = v; best = e; }
    }
    if (best) { alloc[best.id] = (alloc[best.id] || 0) + dps(u.type, best.type) * (long ? 4.2 : 2.5); ordAttack(u, best); if (acted) acted.add(u.id); }
    else if (home && E.length) { const e = E[0]; ordMove(u, e.x, e.y, 80, true); }
  }
}

// ------------------------------------------------------------------ РАЗВЕДКА
const scoutPlan = new Map();
function scout() {
  const R = myU.filter((u) => u.type === 'recon_drone' || u.type === 'air_scout'); if (!R.length || !foe) return;
  for (const id of scoutPlan.keys()) if (!R.some((u) => u.id === id)) scoutPlan.delete(id);
  const thr = threats('air', 40);
  R.forEach((u, k) => {
    let p = scoutPlan.get(u.id);
    if (p && T - p.t < 2.5 && D(u, p) > 60) return;
    const dang = dangerGrid('recon_drone', thr, 40); const f = dijkstra('air', u.x, u.y, dang, 1.5);
    const pts = []; for (const e of A.enemyPlayers()) pts.push({ x: e.start.x, y: e.start.y, w: 1.6 });
    for (const q of S.pools || []) if (q.state !== 'mine' && q.state !== 'ally') pts.push({ x: q.x, y: q.y, w: foe && D(q, foe) < D(q, HOME) ? 1 : 0.5 });
    if (MA.state === 'attack' && MA.obj) pts.push({ x: MA.obj.x, y: MA.obj.y, w: 3 });
    let g = null, gs = -1e9;
    for (const q of pts) {
      const c = clamp(Math.floor(q.y / CELL), 0, GH - 1) * GW + clamp(Math.floor(q.x / CELL), 0, GW - 1), key = 'sc' + c;
      if (A.isVisible(q.x, q.y)) S[key] = T; const age = Math.min(150, T - (S[key] ?? -60));
      // если точка под зенитками — смотрим с безопасного края
      let cell = c; if (dang[c] > 0) { let b = -1, bd = 1e9; const cx = c % GW, cy = (c / GW) | 0; for (let dy = -9; dy <= 9; dy++) for (let dx = -9; dx <= 9; dx++) { const x = cx + dx, y = cy + dy; if (x < 0 || y < 0 || x >= GW || y >= GH || dang[y * GW + x] > 0) continue; const d = dx * dx + dy * dy; if (d < bd) { bd = d; b = y * GW + x; } } if (b < 0) continue; cell = b; }
      const s = age * q.w * (k && scoutPlan.size > 1 && [...scoutPlan.values()].some((o) => o.id !== u.id && D(o, q) < 300) ? 0.3 : 1) - f.dist[cell] * CELL / 115 * 1.1; if (s > gs) { gs = s; g = { x: cellX(cell), y: cellY(cell), c: cell }; }
    }
    if (!g) return; const w = waypoints(pathTo(f, g.c)); const q = w.find((z) => D(z, u) > 50) || g;
    scoutPlan.set(u.id, { id: u.id, t: T, x: q.x, y: q.y }); ordMove(u, q.x, q.y, 20);
  });
}

// ------------------------------------------------------------------ цикл
function macro() {
  prep(); S.aWish = false;
  if (!S.opened) { economy(); return; }
  if (S.armyFirst) { if (production() && CR < 400) S.eHold = true; else { S.eHold = false; economy(); } if (S.eHold) builderSafety(); }
  else if (!economy() || CR > 400) production();
  ferry();
}
function builderSafety() { for (const b of builders) { const j = job.get(b.id); if (j && j.kind === 'ferry') continue; if (danger(b.x, b.y, 'ground', 30) > 10) { const n = S.thr.filter((e) => D(e, b) < rng(e.type, 'ground') + 60 && !U[e.type].isBuilding); if (n.length && power(fighters.filter((f) => D(f, b) < 260), n) < 1.2) { const c = centroid(n), safe = D(b, HOME) > 140 ? HOME : toward(c, HOME, D(c, HOME) + 120); ordMove(b, safe.x, safe.y, 60); job.delete(b.id); } } } }
function init(api) {
  api.setInterval(6); A = api; U = api.units;
  const h = api.hq(); HOME = h ? { x: h.x, y: h.y } : { ...api.me.start };
  W = api.map.width; H = api.map.height; GW = Math.ceil(W / CELL); GH = Math.ceil(H / CELL);
  const ep = api.enemyPlayers(); if (ep.length) { const e = ep.reduce((a, b) => (D(a.start, HOME) < D(b.start, HOME) ? a : b)); foe = { id: e.id, x: e.start.x, y: e.start.y }; LAND = api.reachable('land', HOME.x, HOME.y + 60, foe.x, foe.y + 60); }
}
function update(api) {
  sense(api);
  if (T - lastMacro >= 0.4 || T < 1) { lastMacro = T; macro(); }
  raid(); air(); army(); scout();
}
return { init, update, name: BOT_NAME };
