// ПОБЕДИТЕЛЬ 2 — бот для Steel Front (Bot API v1). Пользуется только открытым api.
// Сам выбирает план под карту и число соперников: в дуэли — ранняя осада пушечными турелями, на островах — флот и
// строители-амфибии, в бою на многих — синтезаторы, гаубицы с танками, больше зениток и бомбардировщиков; ракеты
// строит, только когда армия не слабее вражеской и у цели нет ПРО.
const BOT_NAME = 'Победитель 2';
const DEBUG = false;
const P = { ap: 1, apT: 600, apI: 220, apS: 0.4, apK: 0.12, zaL: 48, nkR: 1, nkA: 1, nkC: 0.15, sw: 1, swN: 4, cv: 1, cvE: 260, cvR: 1000, cvN: 4, cvC: 380, hoB: 1, at: 1, fz: 1, fzD: 420, fzA: 16, sh: 1.2, dh: 2, ho: 1, hoI: 62, hoT: 170, ho2: 0, hoR: 70, hoF: 75, hoU: 0, ea: 0.2, eaT: 270, eaI: 100, eb: 1, ec: 30, hg: 1, hgA: 3500, hgF: 0.35, hgN: 1400, hgR: 2600, hgS: 8, hgK: 1.3, hgH: 14, hgQ: 2, iu: 1, iuQ: 1200, iuM: 9, iuH: 2.5, iqN: 900, iqG: 3500, iq: 1, iqT: 190, iqS: 0.55, iqA: 2600, iqI: 260, iqK: 0.1, iqC: 200, ioZ: 0.8, ioC: 1, ioJ: 7, ioY: 700, ioT: 16, ioL: 1.3, ioA: 300, ioU: 95, ioW: 1, ioS: 0.12, ioE: 300, ioN: 0.5, ioF1: 1100, ioF2: 2600, ioK: 500, io: 1, ioR: 1500, ioH: 1300, ioV: 450, ioM: 16, ioG: 70, ig: 1, isT: 14, isW: 700, isQ: 1700, isUp: 55, isB: 1100, isl: 1, isY: 30, isS: 2, isA: 4, isU: 70, isF: 2900, isI: 2.2, thr: 1, rc: 1, rcR: 1300, rcW: 3500, zaN: 1, zaQ: 0.6, a2N: 1, rpN: 3, lfG: 0.8, hu: 1.2, huT: 90, ai1: 1, aiV: 1500, aiL: 16, oe: 1, oeK: 6, oeA: 0.4, oeB: 25, hiE: 0.85, hiG: 0.55, nkG: 0.75, fl3: 0, fcT: 330, fcC: 3000, bxL: 240, bxN: 7, bx: 1, bxF: 450, bxT: 60, ch: 1, chU: 900, chF: 1100, co: 1, coT: 999, coF: 999, coP: 1400, rd: 1, rdT: 130, rdI: 50, fs: 1, fsP: 150, fsH: 50, fsB: 1, fbL: 1, fo: 1, foT: 210, foI: 60, foM: 14, foA: 7, foB: 1500, aa1: 1, lgA: 1.5, nd: 30, ndT: 420, ndC: 0.6, nk: 1, nkI: 360, nkS: 160, nkM: 8, nkV: 6500, nkF: 3, anI: 260, anT: 700, ffl: 10, fft: 70, lgLo: 0.15, fl2: 1, flT: 1.1, flE: 33, fab: 1, fabK: 0.35, fabN: 40, fabI: 130, fabD: 700, lgT: 90, lgS: 0.35, t2I: 70, t3L: 220, ffN: 0.5, ffP: 0, ffA: 1, ffM: 75, hzL: 22, ffT: 4, t3: 0, t3I: 200, t3N: 2, t2f: 0.6, t2w: 999, ml: 0, cov: 270, hw: 0.4, cv2: 1, grp: 0, grpT: 45, wA: 10, pl: 99, plT: 90, plS: 2, lone: 0.5, hl: 0.85, iL: 10, zaK: 450, zaS: 1300, zaM: 26, ld: 1, ldL: 4500, ldT: 22, ldI: 0, sH: 5, sF: 3, bz: 1, gn: 1, gnB: 1, dr2: 1, sq: 1, sqV: 6000, sqM: 8000, sqN: 5, clF: 0.4, kf: 1, rb: 8, rsq: 3, rbL: 2300, uf: 1, c6: 0, g1: 0, g2: 1, g3: 1, g4: 0, g5: 0, g6: 1, g7: 1, mvB: 12, wvB: 0.3, objM: 0.02, airK: 1.2, cl: 1, mobR: 1300, rlF: 0.22, c5: 12, pxL: 4500, flee: 1, fl1: 16, bmE: 16, bmT: 200, facB: 10, nbB: 4, upF: 1, emB: 1.0, upK: 40, c0: 5, c1: 5, c2: 6, c3: 8, c4: 10, dropL: 4500, dR: 1000, gT: 3, drop: 1, dN: 4, iA1: 60, naa: 1, rate: 1.6, t0: 4, tI: 15, tv: 1.2, rsT: 320, enV: 1200, enI: 45, en: 2, facA: 4, eta: 16, pxE: 25, px: 2, pxT: 0, pxN: 5, px2: 1, facE: 5, hT: 2, wF: 12, wH: 11, wB: 26, wE: 8, wT: 16, amb: 1, asl: 0.8, coh: 0.7, mv: 900, sp: 44, airS: 0.5, sKeep: 0.55, ambV: 4500, lg: 0, hz: 16, t2: 95, art: 1, artL: 3, ig1: 5, iInc: 70, bmMin: 3, a2: 95, trG: 1, bi: 6, airMin: 1, airT: 150, airInc: 140, airMax: 10, airOpen: 0, dr: 90, atk: 0.55, wave: 4, open: 0, hi: 0.8, hiB: 0.6, lo: 0.15, ft: 100, fl: 8, em: 1.3, sat: 0.75, be: 3, bt: 60, b1: 4, b2: 6, b3: 8, b4: 10, f2: 60, f3: 95, nb: 8, share: 0.35, up: 60, upT: 90, resv: 14, e1: 500 };
/** Правила, проверенные только на островах, на суше выключены. */
const RULES = { isl: { io: 1, ig: 1, thr: 1, rc: 1, zaN: 1, a2N: 1, rpN: 3, hu: 1.2, ai1: 1, oe: 1, hiG: 0.55, nkG: 0.75 }, land: { io: 0, ig: 0, thr: 0, rc: 0, zaN: 0, a2N: 0, rpN: 0, hu: 0, ai1: 0, oe: 0, hiG: 0, nkG: 0 } };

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
    if (ev.type === 'lost' && ev.killerId != null && U[ev.unitType].canBuild && !U[ev.unitType].isBuilding) SB.dead.push({ x: ev.x, y: ev.y, t: T });
    if (ev.type === 'lost' && ev.killerId != null && (U[ev.unitType].isBuilding || U[ev.unitType].canBuild)) S.hurt = (S.hurt || 0) + U[ev.unitType].cost;
    if (P.at && ev.type === 'damaged' && ev.attackerId != null && ev.attackerX != null && LG() && LAND && U[ev.attackerType] && !U[ev.attackerType].isBuilding) { const r = mem.get(ev.attackerId); if (!r || r.seen < T) mem.set(ev.attackerId, { id: ev.attackerId, type: ev.attackerType, owner: ev.attackerOwner, x: ev.attackerX, y: ev.attackerY, hp: r ? r.hp : U[ev.attackerType].hp, layer: U[ev.attackerType].layer, vx: 0, vy: 0, seen: T, gone: false }); } // стрелявший из темноты
    if (ev.type === 'nukeLaunched' && ev.enemy) S.nukeSeen = true;
    if (ev.type === 'nukeIntercepted' && ev.mine) { let b = null, bd = 1e9; for (const k of api.knownEnemyBuildings()) { const d = hyp(k.x - ev.tx, k.y - ev.ty); if (d < bd) { bd = d; b = k.owner; } } (NK.hit ||= []).push({ x: ev.tx, y: ev.ty, t: T, o: b }); }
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
    S.nFoe = ep.length; if (!foe || foe.id !== b.id) setFoe(b);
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
    if (k0 > dist[c] + (k0 < 2048 ? 1e-4 : k0 * 2.4e-7)) continue; // dist — одинарной точности: на больших значениях допуск растёт
    const cx = c % GW, cy = (c / GW) | 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue;
      const x = cx + dx, y = cy + dy; if (x < 0 || y < 0 || x >= GW || y >= GH) continue;
      const i = y * GW + x; if (!pass[i]) continue;
      if (dx && dy && (!pass[cy * GW + x] || !pass[y * GW + cx])) continue;
      const nd = k0 + (dx && dy ? 1.414 : 1) * (1 + dang[i] * w);
      if (nd < dist[i] - (nd < 2048 ? 1e-4 : nd * 2.4e-7)) { dist[i] = nd; par[i] = c; push(nd, i); }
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

const GB = (g) => LAND && (!S.px || (g === 1 && S.len > 3000) || g >= 2); // включена ли настройка «длинной игры»
// ------------------------------------------------------------------ ЭКОНОМИКА
function burn() { // текущий расход кр./с при полной скорости (без передовой бригады)
  let s = 0, e = 0; const add = (v, eco) => { s += v; if (eco) e += v; };
  for (const b of builders) { if (PX.ids.has(b.id) && S.siege) continue; const o = b.orders[0]; if (b.workTarget) { const t = A.get(b.workTarget); if (t && t.mine) { const d = U[t.type]; if (t.built < 1) add(d.cost / d.buildTime * U[b.type].buildRate, isEx(t.type) || (P.fl3 && t.type === 'fabricator')); else if (t.upgrading) add(d.upgradeCost / d.upgradeTime * 0.5, isEx(t.type)); } } else if (o && o.type === 'build') add(12, isEx(o.unit || '') || (P.fl3 && o.unit === 'fabricator')); }
  for (const v of ready) { if (v.upgrading) add(U[v.type].upgradeCost / U[v.type].upgradeTime, isEx(v.type)); else if (v.queue.length) { const q = U[v.queue[0].type]; add(q.cost / q.buildTime * (U[v.type].buildPower || 1), !!q.canBuild); } }
  BG.be = e; return s;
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
    if (danger(p.x, p.y) > 4 || !calm(p) || !calmWay(b, p) || !raidWay(b, p)) continue; if (P.co && LG() && !(P.io && ISL()) && T < 420 && D(p, HOME) > Math.max(P.coP, P.ch ? 1000 + CR * 0.6 : 0)) continue;
    out.push(p);
  }
  return out;
}
function setJob(b, j) { job.set(b.id, j); }
function homePt() { // проходимая точка у ЦК, связанная с большинством ближних месторождений
  if (S.hp && T - S.hpT < 6) return S.hp; S.hpT = T; let best = null, bs = -1; const mv = 'land', pl = A.map.poolsXY.filter((p) => D(p, HOME) < 700);
  for (let r = 70; r <= 150; r += 40) for (let k = 0; k < 12; k++) { const x = HOME.x + Math.cos(k * Math.PI / 6) * r, y = HOME.y + Math.sin(k * Math.PI / 6) * r; if (!A.passable(mv, x, y)) continue; let n = 0; for (const p of pl) if (A.reachable(mv, x, y, p.x, p.y)) n++; if (n > bs) { bs = n; best = { x, y }; } }
  return S.hp = best || { x: HOME.x, y: HOME.y + 70 };
}
const atHome = (b) => { const h = homePt(); return A.reachable(b.move, b.x, b.y, h.x, h.y); };
/** Строителя можно занять новым делом? */
function isFree(b, urgent) { const o = b.orders[0], j = job.get(b.id); if (j && (j.kind === 'ferry' || j.kind === 'px' || j.kind === 'core' || j.kind === 'conv')) return false; if (!o || o.auto || o.type === 'move' || o.type === 'board' || o.type === 'load') return true; if (urgent && o.type === 'assist' && j && j.kind === 'fix') return true; return false; }
// ------------------------------------------------------------------ БЮДЖЕТ
// Сумма начатых трат ограничена тем, что реально оплатить за ближайшие P.hz секунд; деньги делятся между армией и экономикой по доле S.share.
const BG = { a: 0, e: 0, t: 0, free: 0, burn: 0, be: 0 };
const made = {};
/** Из долгой траты в счёт идёт только то, что будет оплачено за ближайшие секунды. */
const dueSoon = (c, full) => (LG() && full >= 1500 ? Math.min(c, RT(full) * P.hzL * 1.4) : c);
function remaining() {
  let c = 0; const seen = new Set(), work = new Set(); for (const b of builders) if (b.workTarget) work.add(b.workTarget);
  for (const s of sites) if (work.has(s.id)) c += dueSoon(U[s.type].cost * (1 - s.built), U[s.type].cost);
  for (const j of job.values()) if (j.kind === 'build') { const key = j.type + Math.round(j.x) + ',' + Math.round(j.y); if (seen.has(key)) continue; seen.add(key); if (!myB.some((s) => D(s, j) < 8)) c += dueSoon(U[j.type].cost, U[j.type].cost); }
  for (const v of ready) { if (v.upgrading) c += dueSoon(U[v.type].upgradeCost * (1 - (v.upgrading.progress || 0)), U[v.type].upgradeCost); for (const q of v.queue) if (U[q.type]) c += dueSoon(U[q.type].cost * (1 - (q.progress || 0)), U[q.type].cost); }
  return c;
}
const RATE = { 400: 25, 12000: 67, 4500: 50, 3000: 40, 6000: 45, 1500: 40, 3200: 53, 2600: 43, 250: 21, 500: 25, 800: 32, 900: 26, 1100: 28, 1400: 35, 1600: 36, 350: 23, 120: 20, 450: 25, 750: 29, 950: 32 };
const canStart = (cost, k = 0.6, pri = false) => !BG.lock && BG.free - (pri ? 0 : S.resv || 0) - (S.pxResv || 0) >= cost * k && (pri === 2 || !P.rate || !S.siege || BG.burn + (RATE[cost] || cost / 20) <= INC * P.rate + Math.max(0, CR - 60) / 8);
const RT = (cost) => RATE[cost] || cost / 26;
/** Хватит ли потока денег (кр./с) ещё на одну трату. Движок платит старым постройкам раньше новых заводов, поэтому экономику держим в её доле. */
function flow(cat, cost) {
  if (!P.fl2 || !LG() || T < P.lgT) return true; const r = RT(cost), sl = Math.max(0, CR - 250) / 10;
  if (P.fl3) { const eS = Math.max(cost > 1000 ? 0 : P.flE, INC * (1 - S.share)); if (cat === 'e') return BG.be + r * 0.6 <= eS * P.flT + sl * 0.5; return BG.burn - BG.be + r * 0.6 <= (S.eW ? INC - eS : Math.max(INC - eS, INC - BG.be)) * P.flT + sl * 0.5; } if (BG.burn + r > INC * P.flT + sl + (BG.burn < 1 ? 99 : 0)) return false;
  return cat !== 'e' || BG.be + r <= Math.max(P.flE, INC * (1 - S.share)) + sl * (P.eb && LAND && T < 300 ? P.eb : 0.5);
}
function spend(cat, cost) { if (cat === 'e') BG.be += RT(cost); BG[cat] += cost; BG.free -= cost; BG.burn += RATE[cost] || cost / 20; }
function order(f, type, cat = 'a') { if (!A.produce(f.id, type)) return false; spend(cat, U[type].cost); made[type] = (made[type] || 0) + 1; cnt['q_' + type] = (cnt['q_' + type] || 0) + 1; return true; }
function share() { // доля дохода, идущая в армию
  const mine = valOf(fighters); S.turV = 0; for (const t of ready) if (isTG(t.type)) S.turV += U[t.type].cost * t.hpFrac; let foeV = 0; for (const r of mem.values()) if (U[r.type].armed) foeV += U[r.type].cost * r.hp / U[r.type].hp;
  if (S.ffa && P.ffN) foeV = ffaThreat();
  if (P.hu && LG()) { S.hurt = (S.hurt || 0) * Math.exp(-(T - (S.hurtT || T)) / P.huT); S.hurtT = T; }
  S.foeV = foeV; S.myV = mine; S.need = Math.min(S.hurt || 0, 6000 + INC * 20) * P.hu * (LG() ? 1 : 0) + Math.max(foeV * (GB(P.g2) ? P.emB : P.em), S.ffa ? (T - P.fft) * P.ffl + (LG() ? Math.max(0, Math.min(T, 1100) - P.ndT) * P.nd * clamp(INC / 200, 0.4, 1.3) : 0) : (T - P.ft) * P.fl);
  if (P.io && ISL() && T < P.ioE && (T < 200 || (S.airGap || 0) < 1500 && (S.foeV < 3500 || !S.hurt || S.hurt < 1500))) { S.short = mine < 600; S.gap = 1; return P.ioS; }
  if (LAND && P.facE > 0 && !S.nF) return P.lo; if (LAND && !P.airOpen ? (made.scout_buggy || 0) < (S.px ? P.nb : P.nbB) && T < 95 : (made.gunship || 0) < P.ig1 && T < 150) return 1;
  S.short = mine + (LG() ? S.turV * P.ndC : 0) < S.need; S.gap = (mine + S.turV * P.ndC) / Math.max(1, S.need);
  if (P.iq && ISL() && T > P.lgT) return S.short ? (INC < P.iqI ? P.iqS : P.hiB) : INC < 100 ? P.lgLo : INC < 400 ? P.lgS : 0.55;
  if (P.ea && LG() && LAND && T > P.lgT && T < P.eaT && INC < P.eaI) { const nr = mobG(25).filter((e) => e.type !== 'scout_buggy' && D(e, HOME) < 1300).reduce((q, e) => q + U[e.type].cost, 0); if (nr <= (mine + S.turV * 0.6) * 0.8 + 200) return P.ea; }
  if (LG() && T > P.lgT) return S.short ? (S.gap < P.hiG && T > 200 ? P.hiE : P.hiB) : INC < 100 ? P.lgLo : INC < 400 ? P.lgS : INC < 700 ? 0.55 : 0.8;
  if (mine < S.need) return GB(P.g2) ? P.hiB : P.hi;
  const freeP = S.pools.filter((p) => p.state === 'free' || p.state === 'unknown').length, t1 = cnt.extractor || 0;
  if (!LAND) return INC < P.iInc ? P.lo : INC < 110 ? 0.5 : 0.75;
  if ((freeP <= 2 && t1 <= 2) || INC > 170) return P.sat;
  return INC < 100 ? P.lo : 0.45;
}
/** Большая игра: много врагов — быстрой победы не будет, решают экономика и технологии. */
/** «Зажатость»: свободным строителям некуда идти — база растёт внутрь (улучшения, синтезаторы). */
const BOX = () => P.bx && LG() && S.box > 0 && T - S.box > 3 && (T > P.bxL || (cnt.extractor || 0) + (cnt.extractor_t2 || 0) + (cnt.extractor_t3 || 0) <= P.bxN);
/** Острова в бою на многих: сперва своя экономика и лодки, а не десант. */
const ISL = () => !!P.isl && !!S.ffa && !LAND;
const LG = () => !!P.fab && !!S.ffa;
/** Строители — всегда в первую очередь: без них нет ни добычи, ни ремонта. */
function crew() {
  if (!LG() || T < P.lgT) return; let nb = builders.length + (cnt.q_builder || 0); for (const v of my) if (v.carriedBy != null && U[v.type].canBuild) nb++;
  let want = clamp(Math.round(4 + INC / 30), 5, 14); if (P.fsB) { SB.dead = SB.dead.filter((q) => T - q.t < 90); const n = SB.dead.filter((q) => T - q.t < 60).length; if (n >= 3) want = Math.min(want, Math.max(4, want - n)); if (nb >= 2) { const q = homePt(), E = menace(q, 180); if (E.length && !backed(q, E, 0.9)) return; } } if (nb >= want || T - (S.crT || -9) < 2.5) return;
  const q = hq && !hq.queue.length ? hq : !hq || nb < want * 0.5 ? ready.find((f) => f.type.startsWith('land_factory') && !f.upgrading && !f.queue.length) : null; if (q) { S.crT = T; order(q, 'builder', 'e'); }
}
// ------------------------------------------------------------------ СТРАТЕГИЧЕСКОЕ ОРУЖИЕ: ПРО, цех, шахты, залпы
const NK = { danger: false, t: -99, cut: 0, shots: [] };
/** Крепость вокруг ядра базы: место для турели, которое прикроет больше всего ещё не прикрытого добра. */
function fortSpot(type) {
  const air = type === 'turret_aa', R = air ? 290 : 205, same = (t) => (air ? t.startsWith('turret_aa') : isTG(t)), tur = myB.filter((q) => same(q.type)).map((q) => ({ x: q.x, y: q.y })).concat([...job.values()].filter((j) => j.kind === 'build' && same(j.type)));
  const V = []; for (const v of myB) { if (U[v.type].armed && v.type !== 'hq') continue; const d = D(v, HOME); if (d > 950) continue; let c = 0; for (const t of tur) if (D(t, v) < R) c++; V.push({ x: v.x, y: v.y, w: U[v.type].cost * (d < 600 ? 1 : 0.6) / (1 + c * (air ? 1.6 : 0.9)) }); } if (!V.length) return null;
  const E = A.enemyPlayers().map((p) => p.start).sort((p, q) => D(p, HOME) - D(q, HOME)).slice(0, 3); V.sort((p, q) => q.w - p.w); let best = null, bs = -1e9;
  for (const v of V.slice(0, 9)) for (let k = 0; k < 10; k++) for (const r of [80, 125]) { const p = A.snap(type, v.x + Math.cos(k * 0.6283) * r, v.y + Math.sin(k * 0.6283) * r); if (p.x < 40 || p.y < 40 || p.x > W - 40 || p.y > H - 40) continue;
    let q = 0; for (const z of V) if (D(z, p) < R) q += z.w; let nt = 0; for (const t of tur) { const d = D(t, p); if (d < 58) nt += 2; else if (d < 170) nt -= 0.35; } q *= 1 - 0.18 * nt; if (air && P.ioC && ISL()) { let m = 0; for (const t of tur) if (D(t, p) < 230) m++; q = (q + 900) * (1 + 0.35 * Math.min(m, 6)) * (D(p, HOME) < 420 ? 1.3 : 1) * (nt >= 2 ? 0.5 : 1); } if (E.length) { let f = 0; for (const e of E) f += clamp((D(e, HOME) - D(e, p)) / 300, -1, 1); q *= 1 + (air ? 0 : 0.18) * f / E.length; }
    if (q <= bs || A.map.poolsXY.some((z) => Math.abs(z.x - p.x) < 45 && Math.abs(z.y - p.y) < 45) || !A.canPlace(type, p.x, p.y) || danger(p.x, p.y) > 8) continue; bs = q; best = p; }
  return best;
}
/** Прикрыт ли соперник o от ракет: видели его ПРО или он уже сбивал наши. */
const nkShield = (o) => known.some((k) => k.type === 'antinuke' && k.owner == o) || (NK.hit || []).some((h) => h.o == o && T - h.t < 400);
/** Есть ли у кого-то из врагов ценная база без ПРО. */
function nkOpen() { const v = {}; for (const k of known) v[k.owner] = (v[k.owner] || 0) + U[k.type].cost; if (S.mainE != null && nkShield(S.mainE) && (v[S.mainE] || 0) > 9000) return false; return Object.keys(v).some((o) => v[o] > 9000 && !nkShield(o)); }
/** Каких турелей не хватает крепости. */
function fortWish() {
  if (!P.fo || T < P.foT || !LAND && T < 300 && !(ISL() && S.eAir > 0)) return null; const n = (f) => myB.filter((q) => f(q.type) && D(q, HOME) < 1050).length + [...job.values()].filter((j) => j.kind === 'build' && f(j.type) && D(j, HOME) < 1050 && !myB.some((q) => D(q, j) < 8)).length;
  const k = clamp(INC / 170, 0.35, 1.4), g = LAND ? Math.min(P.foM, 1 + Math.floor((T - P.foT) / P.foI * k)) : ISL() ? Math.min(5, 1 + Math.floor((T - 300) / 120)) : 1, a = Math.min(ISL() ? P.ioT : P.foA, Math.ceil((ISL() ? (S.airNeed || 0) * P.ioZ / 400 : (S.eAir || 0) / P.foB)) + (T > 480 && INC > 120 ? 1 : 0) + (T > 800 && INC > 250 ? 1 : 0));
  if (n(isTG) < g) return TG; if (n((t) => t.startsWith('turret_aa')) < a) return 'turret_aa'; return null;
}
/** Какое большое здание нужно следующим. */
function bigWish() {
  if (!P.nk) return null; if (S.nukeSeen) NK.danger = true;
  if (!NK.danger && known.some((k) => k.type === 'nuke_silo')) NK.danger = true;
  const an = planned('antinuke'), sl = planned('nuke_silo'); if (A.requirementsMet('antinuke') && an < (NK.danger && INC > 90 ? 1 : T > P.anT && INC >= P.anI ? 1 : 0) + (INC > 600 ? 1 : 0)) return 'antinuke';
  if (P.nkR && LG() && LAND && ((S.myV || 0) < (S.topV || 0) * P.nkR || (P.nkA && !nkOpen()))) return null;
  if (INC < P.nkI || (S.gap < P.nkG && INC < 900)) return null; if (!planned('exp_factory')) return A.requirementsMet('exp_factory') ? 'exp_factory' : null;
  if (A.requirementsMet('nuke_silo') && sl < Math.min(P.nkM, Math.floor(INC / P.nkS)) && !sites.some((q) => q.type === 'nuke_silo')) return 'nuke_silo'; return null;
}
/** Место в тылу для большого здания. */
function backSpot(type, r0) {
  const E = A.enemyPlayers().map((p) => p.start), c = E.length ? centroid(E) : foe || HOME; for (const r of [r0, r0 + 140, 0]) { const q = toward(HOME, c, -r), p = spotNear(type, clamp(q.x, 80, W - 80), clamp(q.y, 80, H - 80), 420, 1, (x, y) => hyp(x - HOME.x, y - HOME.y) < 760 && danger(x, y) < 1 && !A.map.poolsXY.some((z) => Math.abs(z.x - x) < 76 && Math.abs(z.y - y) < 76)); if (p) return p; } return null;
}
/** Ракеты в шахтах: перехватчики и боевые. */
function ammo() {
  for (const f of ready) if (!f.queue.length) {
    if (f.type === 'antinuke' && (f.ammo || 0) < (NK.danger ? 4 : 2) + (INC > 500 ? 2 : 0) && canStart(1500, 0.4)) order(f, 'antinuke_missile');
    else if (f.type === 'nuke_silo' && (f.ammo || 0) < (f.ammoCap || 2) && !(P.nkA && LG() && LAND && !nkOpen()) && canStart(6000, 0.2)) order(f, 'nuke_missile');
  }
}
const nkW = (t) => (t === 'antinuke' ? 2.5 : t === 'nuke_silo' ? 1.6 : t === 'hq' ? 1.5 : t.startsWith('turret') ? 1.3 : t.includes('factory') || t === 'fabricator' ? 1.2 : 1);
/** Залп по самым ценным скоплениям зданий; свои войска из-под удара уводим. */
function nukes() {
  if (!P.nk) return; const fl = A.nukesInFlight(); for (const n of fl) if (n.timeLeft < 14) for (const u of myU) { const d = hyp(u.x - n.tx, u.y - n.ty); if (d < 370 && U[u.type].speed) { const k = 420 / Math.max(20, d), x = clamp(n.tx + (u.x - n.tx) * k, 20, W - 20), y = clamp(n.ty + (u.y - n.ty) * k, 20, H - 20); ordMove(u, x, y, 30); NK.ev.set(u.id, T + Math.min(3, n.timeLeft)); } }
  if (T - NK.t < 1) return; NK.t = T; const silo = ready.filter((f) => f.type === 'nuke_silo' && (f.ammo || 0) > 0 && (f.launchReady || 0) <= T); if (!silo.length) return;
  const tot = ready.reduce((q, f) => q + (f.type === 'nuke_silo' ? f.ammo || 0 : 0), 0), full = silo.some((f) => f.ammo >= (f.ammoCap || 2)); if (!full && tot < P.nkF && T > NK.cut) return; NK.cut = T + 12;
  NK.shots = NK.shots.filter((q) => T < q.until); const B = known.filter((k) => !NK.shots.some((q) => D(q, k) < 235)), AN = known.filter((k) => k.type === 'antinuke' && k.built >= 1); if (!B.length) return;
  const mob = [...mem.values()].filter((r) => !r.gone && T - r.seen < 5 && r.layer !== 'air'), used = [];
  for (const f of silo) {
    let best = null, bs = 0; for (const c of B) {
      if (used.some((q) => D(q, c) < 235) || myB.some((q) => D(q, c) < 352)) continue; let v = 0; for (const k of B) { const d = D(k, c); if (d < 340 && !used.some((q) => D(q, k) < 235)) v += U[k.type].cost * nkW(k.type) * Math.max(0.15, k.built ?? 1) * (d < 200 ? 1 : k.hp < 1800 + 13200 * (1 - Math.min(1, (d - 190) / 150)) ** 2 ? 0.9 : 0.25); }
      for (const r of mob) if (D(r, c) < 230) v += U[r.type].cost * 0.6; let own = 0; for (const u of myU) if (D(u, c) < 345) own += U[u.type].cost; if (own > 4000 && own > v * 0.35) continue; v -= own * 1.2; const cov = AN.filter((q) => D(q, c) < 1400).length; if (P.nkA && LG() && LAND) { if (cov || (NK.hit || []).some((h) => T - h.t < 300 && D(h, c) < 700)) v *= P.nkC; } else if (cov && c.type !== 'antinuke') v *= tot >= 4 ? 0.7 : 0.45; if (v > bs) { bs = v; best = c; }
    }
    if (!best || bs < (full && f.ammo >= (f.ammoCap || 2) ? P.nkV * 0.7 : P.nkV)) break; if (A.launchNuke(f.id, best.x, best.y)) { const q = { x: best.x, y: best.y, until: T + 4 + D(best, f) / 270 + 6 }; used.push(q); NK.shots.push(q); NK.n = (NK.n || 0) + 1; }
  }
}
NK.ev = new Map();
/** Место для синтезатора: в тылу, рядом с ЦК. */
function fabSpot() {
  const E = A.enemyPlayers().map((p) => p.start), c = E.length ? centroid(E) : foe || HOME; for (const [r, m] of [[190, 1], [320, 1], [430, 1]]) { const q = toward(HOME, c, -r); const p = spotNear('fabricator', clamp(q.x, 60, W - 60), clamp(q.y, 60, H - 60), 360, m, (x, y) => hyp(x - HOME.x, y - HOME.y) < 560 && danger(x, y) < 1 && !A.map.poolsXY.some((z) => Math.abs(z.x - x) < 56 && Math.abs(z.y - y) < 56)); if (p) return p; } return null;
}
/** Бой «каждый сам за себя»: считать угрозой не все армии мира, а те, что у наших границ, и сильнейшую из остальных. */
function ffaThreat() {
  const v = {}; let near = 0; for (const r of mem.values()) { if (!U[r.type].armed || r.gone || T - r.seen > P.ffM) continue; const c = U[r.type].cost * r.hp / U[r.type].hp; v[r.owner] = (v[r.owner] || 0) + c; if (D(r, HOME) < 1000 || myB.some((b) => D(b, r) < 420)) near += c; }
  let m = 0; for (const o in v) if (v[o] > m) m = v[o]; return Math.max(near * 1.15, m * P.ffN);
}
const planned = (type) => { let n = cnt[type] || 0; const seen = new Set(); for (const j of job.values()) if (j.kind === 'build' && j.type === type) { const k = Math.round(j.x) + ',' + Math.round(j.y); if (seen.has(k) || myB.some((s) => D(s, j) < 8)) continue; seen.add(k); n++; } return n; };
function prep() { // подготовка к решениям этого такта
  if (P.iq && ISL()) S.foeNear = mobG(20).filter((e) => D(e, HOME) < 850).reduce((q, e) => q + U[e.type].cost, 0);
  S.pools = A.pools(); S.thr = threats('ground', 10);
  for (const [id, c] of claims) if (T > c.until) claims.delete(id);
  const ids = new Set(builders.map((b) => b.id)); for (const b of my) if (b.carriedBy != null) ids.add(b.id); for (const id of job.keys()) if (!ids.has(id)) job.delete(id);
  const k = Math.exp(-(T - BG.t) / 70); BG.a *= k; BG.e *= k; BG.t = T; BG.free = CR + INC * (S.px ? P.hz : P.hzL) - remaining(); BG.burn = burn() + (S.siege && (!P.bz || S.pxBusy) ? 23 * Math.min(2, S.pxN || 0) : 0); S.share = share();
  S.armyFirst = BG.a / (BG.a + BG.e + 1) < S.share; S.homeB = builders.filter(atHome);
  let aaV = [...mem.values()].filter((r) => U[r.type].armed && rng(r.type, 'air') > 0 && r.type !== 'interceptor').reduce((q, r) => q + U[r.type].cost, 0) + known.filter((q) => rng(q.type, 'air') > 0).reduce((q, r) => q + U[r.type].cost, 0);
  let gv = 0; const apx = P.ap && LG() && LAND; if (apx || (P.nkR && LG() && LAND)) { // бой на многих: важна ПВО главного противника, а не всех сразу
    const a = {}, g = {}, m = {}; for (const r of mem.values()) { if (r.gone || !U[r.type].armed || T - r.seen > 120) continue; const c = U[r.type].cost * r.hp / U[r.type].hp; m[r.owner] = (m[r.owner] || 0) + c; if (rng(r.type, 'air') > 0 && r.type !== 'interceptor') a[r.owner] = (a[r.owner] || 0) + c; else if (U[r.type].layer === 'ground') g[r.owner] = (g[r.owner] || 0) + c; }
    for (const q of known) { const c = U[q.type].cost; if (rng(q.type, 'air') > 0) a[q.owner] = (a[q.owner] || 0) + c * 0.6; else g[q.owner] = (g[q.owner] || 0) + c * 0.25; }
    let b = null; for (const o in g) if (g[o] > gv) { gv = g[o]; b = o; } S.mainE = b; S.topV = Math.max(0, ...Object.values(m)); if (apx) aaV = b == null ? 0 : a[b] || 0;
  }
  S.aaV = aaV; S.airOK = aaV < Math.max(900 + valOf(fighters.filter((u) => isStrike(u.type))) * 0.35, apx ? gv * P.apK * 0.6 : 0);
  // желаемое число заводов
  S.nF = planned('land_factory') + planned('land_factory_t2'); S.nA = planned('air_factory') + planned('air_factory_t2'); const boom = LAND && !S.px && !S.aggr && T < P.bmT && (cnt.extractor || 0) < P.bmE;
  const cap = S.share * INC + Math.max(0, CR - 500) / 25, tot = clamp(Math.ceil(cap / 27), 1, 26);
  if (LAND) { const airBad = apx ? T < P.apT || aaV > Math.max(2500, gv * P.apK) : GB(P.g7) && aaV > 2500 && aaV > valOf(fighters.filter((u) => isStrike(u.type))) * P.airK; S.airBad = airBad; const wa = airBad ? Math.min(2, S.nA) : T > P.airT && INC >= (apx ? P.apI : P.airInc) && (S.airOK || INC > 200) ? Math.max(1, Math.round(tot * (apx ? P.apS : P.airS))) : 0; S.wA = Math.max(wa, Math.min(S.nA, tot - 1)); S.wF = boom ? 1 : Math.max(1, tot - wa); } else { S.wA = P.drop && INC < P.iA1 ? 1 : tot; S.wF = 0; if (ISL()) { const hard = (S.eInt || 0) > P.isI; S.wA = T < 150 || (P.io && INC < P.ioG + 20 && !(S.eAir > 700)) ? 0 : hard ? (INC > 200 ? 1 : 0) + (CR > 3000 ? 2 : 0) : clamp(Math.round(tot * 0.45), 1, 5); if (P.io && T > P.ioA && (S.airGap || 0) > 300) S.wA = Math.max(S.wA, S.airGap > 1500 && INC > 75 ? 2 : 1, S.airGap > 3800 && INC > 130 ? 3 : 1); S.wY = clamp(Math.round(tot * (hard ? 0.8 : 0.5)), 1, 6); } }
  if (S.late && !S.lateGo && T > P.ldT && INC >= P.ldI) { S.lateGo = T; S.drop = true; } // поздний десант: экономика уже держит осаду
  if (S.lateGo && !S.nA) S.wA = Math.max(S.wA, 1);
  if (P.ai1 && LG() && LAND && S.nF && INC > 90 && (S.eAir || 0) > P.aiV) S.wA = Math.max(S.wA, S.eAir > 6000 && INC > 220 ? 2 : 1);
  // резерв под воздушную засаду
  S.resv = 0; if (LAND && P.amb && T > P.airT && INC >= P.airInc && S.airOK && !(S.foeV > S.myV * 1.4 && underAttack && T - underAttack.t < 6)) {
    const af = ready.filter((f) => f.type.startsWith('air_factory')), up = af.filter((f) => f.upgrading || f.type === 'air_factory_t2').length; S.wA = Math.max(S.wA, INC > 95 ? 2 : 1);
    if (!S.nA) S.resv = 1100 * 0.6; else if (af.length && up < af.length) S.resv = 1600 * 0.6; else if (af.some((f) => f.type === 'air_factory_t2' && !f.queue.length)) S.resv = 950 * 0.5;
  }
}
function economy() { // true — есть неудовлетворённое желание
  let wish = false;
  const nEx = (cnt.extractor || 0) + (cnt.extractor_t2 || 0) + (cnt.extractor_t3 || 0), free = S.pools.filter((p) => p.state === 'free' || p.state === 'unknown').length, nb = builders.length + (cnt.q_builder || 0);
  let wantB = !GB(P.g1) ? (T < P.bt ? P.be : INC < 45 ? P.b1 : INC < 75 ? P.b2 : INC < 120 ? P.b3 : P.b4) : (T < P.bt ? P.c0 : INC < 45 ? P.c1 : INC < 75 ? P.c2 : INC < 120 ? P.c3 : INC < 220 ? P.c4 : P.c5); wantB = Math.min(wantB, 3 + Math.ceil(free / 2) + (INC > 80 ? 2 : 0)); if (LAND) wantB += PX.ids.size;
  const miss = Math.max(0, S.wF + S.wA - S.nF - S.nA), keep = P.kf && LAND && miss > 2 && CR > 1500 ? Math.min(11, 6 + miss) : CR > 3000 ? 7 : CR > 1500 ? 5 : CR > 800 ? 4 : INC > 60 ? 3 : 2; S.keep = keep; if (!LAND) wantB = T < 12 ? 3 : T < 45 ? 5 : P.bi;
  const hotHQ = P.thr && LG() && T > 60 && nb >= 2 && (() => { const q = homePt(), E = menace(q, 160); return (E.length > 0 && !backed(q, E, 0.8)) || SB.dead.filter((z) => T - z.t < 40 && hyp(z.x - HOME.x, z.y - HOME.y) < 700).length >= 3; })();
  if (hq && hq.queue.length === 0 && !hotHQ) {
    if (nb < wantB || (T > 60 && S.homeB.length + (cnt.q_builder || 0) < keep && nb < 24)) { if (canStart(250, 0.5)) order(hq, 'builder', 'e'); else wish = true; }
    else if ((cnt.recon_drone || 0) + (cnt.q_recon_drone || 0) < (S.hid ? P.swN : 1) && T > P.dr && INC > 40 && T - (S.droneT || -99) > (S.hid ? 6 : 40) && canStart(160)) { S.droneT = T; order(hq, 'recon_drone'); }
  }
  if (!S.opened && (LAND && P.facE > 0 && !S.drop || !LAND && P.isl && S.ffa)) { S.opened = true; }
  if (!S.opened) {
    S.opened = true; const FT = LAND && !P.airOpen && !S.drop ? 'land_factory' : 'air_factory', p = firstFactorySpot(FT);
    if (p) {
      S.fact = p; const ex = (b) => { const l = S.pools.filter((q) => !claims.has(q.id)).sort((a, c) => D(a, b) - D(c, b)); const q = l[0]; if (q && A.build(b.id, 'extractor', q.x, q.y)) { claims.set(q.id, { b: b.id, until: T + 45 }); setJob(b, { kind: 'build', type: 'extractor', x: q.x, y: q.y, t: T }); spend('e', 500); } };
      const fac = (l) => { A.build(l.map((b) => b.id), FT, p.x, p.y); for (const b of l) setJob(b, { kind: 'build', type: FT, x: p.x, y: p.y, t: T }); spend('a', U[FT].cost); };
      if (P.open === 0) fac(builders); else if (P.open === 1) { const l = builders.slice().sort((a, b) => D(a, p) - D(b, p)); fac([l[0]]); for (const b of l.slice(1)) ex(b); } else for (const b of builders) ex(b);
      return false;
    }
  }
  const nv = navyWant(); S.navyN = nv.subs; const wantYard = ISL() ? nv.yard && (nEx >= 4 || T > 150 && (CR > 700 || nEx >= 2)) && planned('shipyard') + planned('shipyard_t2') < (P.io && INC < P.ioG && CR < 2200 ? 1 : S.wY) && T - (S.yardT || -99) > (planned('shipyard') + planned('shipyard_t2') ? 25 : 8) : nv.yard && !planned('shipyard') && !planned('shipyard_t2') && T - (S.yardT || -99) > 25;
  core(); convoy();
  // --- строители
  let facWish = S.lateGo && !S.nA ? 'air_factory' : LAND && P.amb && S.resv && S.nA < S.wA && nEx >= 6 && S.nF ? 'air_factory' : (S.nF < S.wF && (S.nF ? nEx >= 4 : nEx >= (LAND ? (S.aggr ? Math.min(P.facA, P.facE) : S.px ? P.facE : P.facB) : 0) || T > 150 || (P.ch && LG() && T > 40 && CR > P.chF) || (BOX() && T > 35 && CR > P.bxF))) ? 'land_factory' : S.nA < S.wA && nEx >= (LAND ? 6 : 3) ? 'air_factory' : null;
  let hTur = homeTur(), radP = radarSpot(); S.hTur = hTur;
  if (P.hoF && LG() && LAND && facWish === 'land_factory' && S.nF >= 1 && INC < P.hoF && T < 420) facWish = null; if (P.hoR && LG() && LAND && INC < P.hoR && T < 300) radP = null;
  const lg = LG(), t1n = ready.filter((v) => v.type === 'extractor' && !v.upgrading).length, fabB = sites.filter((q) => q.type === 'fabricator').length + [...job.values()].filter((j) => j.kind === 'build' && j.type === 'fabricator' && !myB.some((q) => D(q, j) < 8)).length;
  let big = lg ? bigWish() : null, fort = lg ? fortWish() : null; if (sites.filter((q) => q.type.startsWith('turret')).length >= 2 + Math.floor(INC / 200)) fort = null; if (P.iq && ISL() && fort === TG && INC < 120 && CR < 1500) fort = null;
  const iq = P.iq && ISL() && T > P.iqT && INC < P.iqI; S.iq = iq;
  S.fabSave = iq && fabB === 0 && A.requirementsMet('fabricator') && (S.airGap || 0) < P.iqA && (S.foeNear || 0) < P.iqN && CR < 1500;
  let fabW = lg && !(P.io && ISL() && (S.airGap || 0) > (iq ? P.iqA : P.ioK)) && A.requirementsMet('fabricator') && planned('fabricator') < P.fabN && fabB < 1 + Math.floor(INC / P.fabI) + Math.floor(CR / 3500) && (t1n <= 2 || INC > 130 || BOX() || iq);
  const lowFab = P.fbL && lg && (!P.fl3 || S.gap > P.lfG) && INC < 220 && T > (BOX() ? 90 : 240) && fabB === 0 && BG.be < 20 && CR > 150 && !menace(HOME, 200).length;
  if (P.co && lg && facWish && CR < 3000 && T < 420 && (sites.some((q) => q.type.includes('factory')) || [...job.values()].some((j) => j.kind === 'core' && j.type === 'land_factory') || (LAND && facWish === 'land_factory' && !ready.some((f) => f.type.startsWith('land_factory')) && T < P.fcT && CR < P.fcC && !(BOX() && CR > P.bxF && T > 45)))) facWish = null;
  const weak = P.hoB && lg && LAND && T < 240 && INC < 80 && CR < 1500 && raided();
  if (weak && facWish === 'land_factory' && !S.nF && T < P.hoT && INC < P.hoI) facWish = null; if (weak && t1n > 1) fabW = false;
  let idle = 0;
  let facDone = !facWish || T - (S.facAt || -99) < (CR > 1500 ? 0.3 : 6); const urgent = (facWish || sites.some((q) => q.type.includes('factory'))) && CR > 600;
  for (const b of builders) {
    const j = job.get(b.id), o = b.orders[0]; if (j && (j.kind === 'ferry' || j.kind === 'px')) continue; if (j && (j.kind === 'core' || j.kind === 'conv') && (b.hp > 90 || !menace(b, 0).length)) continue;
    if (flee(b)) continue;
    if (!isFree(b, urgent)) continue;
    if (o && o.type === 'board') A.stop(b.id); job.delete(b.id); const home = S.homeB.includes(b);
    // недостроенное рядом
    let site = null, sd = 800; for (const s of sites) { const w = builders.filter((q) => q.id !== b.id && q.workTarget === s.id).length, fac = s.type.includes('factory') || s.type === 'shipyard'; if (w >= (fac && (T < 45 || CR > 500) ? 3 + Math.floor(CR / 1500) : lg && s.type === 'fabricator' ? 2 + Math.floor(CR / 1500) : lg && (s.type === 'nuke_silo' || s.type === 'antinuke') ? 4 : 1)) continue; const d = D(s, b) * (fac || s.type === 'shipyard' ? 0.6 : 1); if (d < sd && danger(s.x, s.y) < 5 && calm(s, 120, isTG(s.type) ? 0.7 : 1.1) && !hotSpot(s) && A.reachable(b.move, b.x, b.y, s.x, s.y + 40)) { sd = d; site = s; } }
    if (site && (builders.some((q) => q.workTarget === site.id) || canStart(U[site.type].cost * (1 - site.built), 0.5))) { A.assist(b.id, site.id); setJob(b, { kind: 'assist', id: site.id }); if (!builders.some((q) => q.workTarget === site.id)) spend(site.type.includes('factory') ? 'a' : 'e', U[site.type].cost * (1 - site.built)); continue; }
    if (wantYard && home && (ISL() ? T - (S.yardT || -99) > 3 : !S.yardGo)) { if (canStart(1000, 0.5)) { const p = shipSpot(); S.yardT = T; if (p && A.build(b.id, 'shipyard', p.x, p.y)) { S.yardGo = T; setJob(b, { kind: 'build', type: 'shipyard', x: p.x, y: p.y, t: T }); spend('a', 1000); continue; } } else { S.aWish = true; wish = true; } }
    if (radP && home && canStart(450, 0.5)) { if (A.build(b.id, 'radar', radP.x, radP.y)) { SB.rt = T; setJob(b, { kind: 'build', type: 'radar', x: radP.x, y: radP.y, t: T }); spend('a', 450); radP = null; continue; } radP = null; }
    if (hTur && home) { if (A.build(b.id, TG, hTur.x, hTur.y)) { setJob(b, { kind: 'build', type: TG, x: hTur.x, y: hTur.y, t: T }); spend('a', 350); hTur = null; continue; } }
    if (!facDone && (home || !S.homeB.length)) {
      if (canStart(U[facWish].cost, S.nF + S.nA < (S.wF + S.wA) * 0.5 ? 0.15 : 0.6, !S.nF ? 2 : facWish === 'air_factory')) {
        const back = facWish === 'air_factory', c = home ? toward(HOME, foe || HOME, back ? -60 : 130) : b, p = spotNear(facWish, c.x, c.y, home ? 520 : 300);
        if (p && A.build(b.id, facWish, p.x, p.y)) { setJob(b, { kind: 'build', type: facWish, x: p.x, y: p.y, t: T }); spend('a', U[facWish].cost); S.facAt = T; facDone = true; continue; }
      } else S.aWish = true;
    }
    const fp = freePools(b); let best = null, bs = Infinity;
    for (const p of fp) { const dh = D(p, HOME), de = foe ? D(p, foe) : 1e9; if (de < dh * 0.85 && T < 400) continue; const q = D(b, p) + dh * 0.45 + (de < dh * 1.1 ? 250 : 0); if (q < bs) { bs = q; best = p; } }
    if (fort && home && D(b, HOME) < 900 && canStart(U[fort].cost, 0.4) && (flow('a', U[fort].cost) || (P.io && ISL() && fort === 'turret_aa' && (S.airGap || 0) > P.ioY))) { const p = fortSpot(fort); if (p && A.build(b.id, fort, p.x, p.y)) { setJob(b, { kind: 'build', type: fort, x: p.x, y: p.y, t: T }); spend('a', U[fort].cost); fort = fortWish(); continue; } fort = null; }
    if (big && home) { const c0 = U[big].cost; if (canStart(c0, big === 'nuke_silo' ? 0.25 : 0.4) && flow('a', c0)) { const p = backSpot(big, big === 'antinuke' ? 90 : 260); if (p && A.build(b.id, big, p.x, p.y)) { setJob(b, { kind: 'build', type: big, x: p.x, y: p.y, t: T }); spend('a', c0); big = null; continue; } } }
    if (fabW && home && (!best || D(b, best) > P.fabD || D(best, HOME) > 1200) && (canStart(3200, P.fabK) && flow('e', 3200) || lowFab && canStart(3200, 0.2) || iq && fabB === 0 && CR > P.iqC && canStart(3200, P.iqK))) { const p = fabSpot(); if (p && A.build(b.id, 'fabricator', p.x, p.y)) { setJob(b, { kind: 'build', type: 'fabricator', x: p.x, y: p.y, t: T }); spend('e', 3200); fabW = false; continue; } }
    if (best) {
      if (!canStart(500, 0.6) || !flow('e', 500)) { wish = true; if (D(b, best) > 75 && (!SAFE() || D(best, HOME) < (P.io && ISL() && b.move === 'hover' ? 1500 : 600))) { const q = toward(best, b, 55); ordMove(b, q.x, q.y, 30); } continue; }
      if (A.build(b.id, 'extractor', best.x, best.y)) { claims.set(best.id, { b: b.id, until: T + D(b, best) / 35 + 40 }); setJob(b, { kind: 'build', type: 'extractor', x: best.x, y: best.y, t: T }); spend('e', 500); continue; }
    }
    if (!best && home) idle++;
    const dm = ready.find((v) => v.hpFrac < 0.95 && D(v, b) < 700 && !(P.rpN && lg && shelled(v) >= P.rpN) && !hotSpot(v) && calm(v, 60, isTG(v.type) || v.type === 'hq' ? 0.6 : 1.1) && A.reachable(b.move, b.x, b.y, v.x, v.y + 40)); if (dm) { A.assist(b.id, dm.id); setJob(b, { kind: 'fix' }); continue; }
    const hu = myU.find((v) => v.id !== b.id && v.hpFrac < 0.8 && D(v, b) < (U[v.type].layer === 'air' && D(v, HOME) < 500 ? 700 : 260) && !U[v.type].canBuild && !v.moving); if (hu) { A.assist(b.id, hu.id); setJob(b, { kind: 'fix' }); continue; }
    if (home && D(b, HOME) > 260 && !o) ordMove(b, HOME.x + 60, HOME.y + 90, 60);
  }
  if (idle) { S.box ||= T; S.boxL = T; } else if (T - (S.boxL || -99) > 12) S.box = 0;
  // --- улучшение экстракторов
  const upN = ready.filter((v) => v.upgrading && isEx(v.type)).length;
  const rich = P.ch && lg && T > 30 && CR > P.chU, poor = P.hoU && lg && LAND && T > 40 && T < 300 && INC < P.hoU;
  if ((T > (ISL() ? P.isUp : P.upT) || rich) && !(P.io && ISL() && T < 300 && (!planned('shipyard') && !planned('shipyard_t2') ? T < 100 : amphDue() && CR < 1250)) && nEx >= 4 && upN < 1 + Math.floor(INC / (P.ec && lg && LAND && T < 300 ? P.ec : P.upK)) + Math.floor(CR / (rich ? 900 : P.ec && lg && LAND && T < 300 ? 700 : 1200)) && (ISL() || !(S.aWish && S.armyFirst) || (GB(P.g3) && CR > 500))) {
    let best = null, bs = 1e9; for (const v of ready) if (v.type === 'extractor' && !v.upgrading) { const q = D(v, HOME) + (danger(v.x, v.y) > 4 ? 5000 : 0); if (q < bs) { bs = q; best = v; } }
    if (best) { if (canStart(800, 0.6) && flow('e', 800)) { if (A.upgrade(best.id)) spend('e', 800); } else wish = true; }
    else if ((P.t3 || (lg && INC >= P.t3L)) && GB(1) && INC >= P.t3I && upN < P.t3N + Math.floor(CR / 2600)) { // третий уровень: дорого, но в долгой игре окупается
      let b3 = null, q3 = 1e9; for (const v of ready) if (v.type === 'extractor_t2' && !v.upgrading) { const q = D(v, HOME) + (danger(v.x, v.y) > 4 ? 5000 : 0); if (q < q3) { q3 = q; b3 = v; } }
      if (b3 && q3 < 5000 && canStart(2600, 0.35) && flow('e', 2600)) { if (A.upgrade(b3.id)) spend('e', 2600); }
    }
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
  const tr = my.find((v) => v.type === 'air_transport' && !v.isBuilding && DR.tr !== v.id); FY.tr = tr ? tr.id : null; if (!tr) { FY.st = 'idle'; FY.crew = []; for (const [id, j] of job) if (j.kind === 'ferry') job.delete(id); return; }
  FY.crew = FY.crew.filter((id) => A.get(id));
  const crewV = FY.crew.map((id) => A.get(id)); for (const [id, j] of job) if (j.kind === 'ferry' && !FY.crew.includes(id)) job.delete(id);
  if (FY.st === 'idle') {
    const ps = ferryPools(tr); if (!ps.length) { if (tr.idle) ordMove(tr, HOME.x + 60, HOME.y + 120, 80); return; }
    // строители без дела, с наибольшей пользой рядом
    const spare = new Set((S.homeB || []).slice(0, Math.max(0, (S.homeB || []).length - S.keep)).map((b) => b.id)), hset = new Set((S.homeB || []).map((b) => b.id));
    const c = builders.filter((b) => { if (PX.ids.has(b.id) || (hset.has(b.id) && !spare.has(b.id))) return false; const o = b.orders[0]; return (isFree(b, true) || (o && o.type === 'assist')) && !freePools(b).length; }).sort((p, q) => D(p, tr) - D(q, tr));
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


// ------------------------------------------------------------------ ПЕРЕДОВАЯ КРЕПОСТЬ: турели у базы врага, строители бесплатно чинят
const PX = { st: 'off', ids: new Set(), sp: null, spT: -9, n: 0 };
const isTG = (t) => t.startsWith('turret_gun'), TG = 'turret_gun';
const pxTur = () => myB.filter((b) => isTG(b.type) && foe && D(b, foe) < D(b, HOME));
function pxTargets() { const l = known.map((k) => ({ ...k })); if (!known.some((k) => k.type === 'hq') && !A.isVisible(foe.x, foe.y)) l.push({ id: -1, type: 'hq', x: foe.x, y: foe.y, hp: 5000, built: 1 }); return l; }
function pxSpot(c, tur, chain, guess) { // chain — каждая новая турель под прикрытием уже готовых
  const E = pxTargets(), stat = E.filter(isStat); if (guess) for (const p of A.map.poolsXY) if (D(p, foe) < 420 && !A.isVisible(p.x, p.y) && !known.some((k) => D(k, p) < 12)) E.push({ id: -2, type: 'extractor', x: p.x, y: p.y, hp: 900, built: 1 }); let best = null, bs = -1e9; const r0 = rng(TG, 'ground'), seen = new Set(), up = tur.filter((t) => t.built >= 1);
  const W1 = (e) => { const d = U[e.type]; let w = d.cost / 500; if (e.type === 'hq') w = P.sH; else if (e.type.includes('factory')) w = P.sF; else if (d.armed) w = 1.5; return w * (e.built < 1 ? 0.7 : 1); };
  const test = (x, y, extra) => {
    const p = A.snap(TG, x, y), key = p.x + ',' + p.y; if (seen.has(key)) return; seen.add(key);
    if (p.x < 30 || p.y < 30 || p.x > W - 30 || p.y > H - 30) return; if (chain && !up.some((t) => D(t, p) < 195)) return; if (!A.canPlace(TG, p.x, p.y)) return;
    for (const z of stat) if (D(z, p) < rng(z.type, 'ground') + 16) return;
    let v = extra || 0; for (const z of E) { const dd = D(z, p) - half(U[z.type]); if (dd > r0 - 3) continue; let cv = 0; for (const t of tur) if (D(z, t) - half(U[z.type]) <= r0) cv++; v += W1(z) / (1 + cv * (isEx(z.type) ? 1.2 : 0.45)); }
    if (v < P.tv) return; let sup = 0; for (const t of tur) { const dd = D(t, p); if (dd < 110) sup++; else if (dd < 200) sup += 0.5; } v += Math.min(2, sup) * 0.8 - D(p, c) / 100 * 0.45; if (v > bs) { bs = v; best = p; }
  };
  for (const e of E) if (D(e, c) < 1100 || e.type === 'hq') for (let k = 0; k < 20; k++) for (const rr of [r0 + half(U[e.type]) - 12, r0 + half(U[e.type]) - 42]) test(e.x + Math.cos(k * 0.31416) * rr, e.y + Math.sin(k * 0.31416) * rr);
  if (chain && (!best || bs < 1.5) && E.length) { // шаг вперёд к самой ценной цели
    const g = E.reduce((a, b) => (W1(a) / (300 + D(a, c)) > W1(b) / (300 + D(b, c)) ? a : b)); if (T - (PX.fT || -99) > 5 || PX.fg !== g.id) { PX.fT = T; PX.fg = g.id; PX.f = dijkstra('land', g.x, g.y, new Float32Array(GW * GH), 0, 200); }
    const t0 = up.reduce((a, b) => (fdist(PX.f, a) < fdist(PX.f, b) ? a : b)); best = null; bs = -1e9; for (const k of [5, 4, 3]) { const q = follow(PX.f, t0.x, t0.y, k); if (q) for (const [dx, dy] of [[0, 0], [30, 0], [-30, 0], [0, 30], [0, -30]]) test(q.x + dx, q.y + dy, k * 3); if (best) break; }
  }
  return best;
}
function pxNear(c, away) { // место для турели прямо здесь, подальше от врага
  const g = away ? toward(c, away, Math.min(34, D(c, away) * 0.5)) : c; return A.findBuildSpot(TG, g.x, g.y, 130, { margin: 0 });
}
const mobG = (age = 30) => [...mem.values()].filter((r) => !r.gone && T - r.seen < age && U[r.type].armed && U[r.type].layer === 'ground' && rng(r.type, 'ground') > 0);
function pxRecruit(n) {
  const L = S.homeB.filter((b) => !PX.ids.has(b.id) && isFree(b, true)).sort((a, b) => D(a, foe) - D(b, foe)).slice(0, n);
  for (const b of L) { PX.ids.add(b.id); claims.forEach((q, id) => { if (q.b === b.id) claims.delete(id); }); } return L.length;
}
function proxy() {
  S.pxResv = 0; S.pxBusy = false; if (!foe) return; if (!S.px) PX.st = 'go'; if (S.drop) { S.siege = false; if (!DR.n && T < 150 && !(PX.lost > 1)) S.pxResv = P.dR; drop(); if (PX.st === 'off') return; }
  for (const id of PX.ids) if (!A.get(id)) { PX.ids.delete(id); PX.lostT = T; PX.lost = (PX.lost || 0) + 1; (PX.log ||= []).push(T); }
  if (PX.st === 'off') { if (T < P.pxT || T > 240 || !S.opened) return; const L = builders.slice().sort((a, b) => D(a, foe) - D(b, foe)).slice(0, P.px); for (const b of L) PX.ids.add(b.id); PX.st = 'go'; }
  const tur = pxTur(), fwd = tur.filter((t) => t.built >= 1 && D(t, foe) < 800);
  // угроза у передовой: сколько вражеской пехоты вокруг неё
  const fc = fwd.length ? centroid(fwd) : { x: foe.x, y: foe.y }, thrF = mobG(25).filter((e) => D(e, fc) < 700).reduce((q, e) => q + U[e.type].cost, 0), escort = valOf(fighters.filter((u) => D(u, fc) < 600)) + fwd.length * 500;
  const foeA0 = [...mem.values()].filter((r) => T - r.seen < 100 && U[r.type].armed && U[r.type].layer === 'ground').reduce((q, r) => q + U[r.type].cost, 0);
  const safe = thrF < 200 || escort > thrF * 1.1, foeA = [...mem.values()].filter((r) => T - r.seen < 100 && U[r.type].armed && U[r.type].layer === 'ground').reduce((q, r) => q + U[r.type].cost, 0), chain = fwd.length > 0 && foeA >= 240; S.siege = false;
  // осада: готовые турели достают до ЦК или завода врага
  const key = pxTargets().filter((k) => k.type === 'hq' || k.type.includes('factory')); PX.siege = fwd.filter((t) => key.some((k) => D(k, t) - half(U[k.type]) <= rng(t.type, 'ground'))).length;
  const army = MA.state === 'attack' && MA.q.an && valOf(fighters.filter((u) => MA.main.has(u.id))) >= P.enV ? MA.q.an : null; PX.army = army;
  if (!S.drop && T - (PX.reT || -99) > 8 && S.homeB.length > (T < 60 ? 2 : 3)) {
    const weak = S.px && T < P.rsT && (PX.lost || 0) < 9 && foeA0 < 450 + 300 * fwd.length; const want = PX.siege || weak ? P.px + P.px2 + (P.c6 && PX.siege && INC > 60 ? P.c6 : 0) : S.px && T < 60 && !PX.lost ? P.px + (T > P.pxE ? P.px2 : 0) : army && INC >= P.enI ? P.en : 0;
    const bleed = (PX.log || []).filter((t) => T - t < P.plT).length >= P.pl && (PX.siege || 0) < P.plS; // бригада тает без толку — не посылать по одному
    if (PX.ids.size < want && !bleed && (army || safe) && (PX.ids.size || T - (PX.lostT || 0) > 12)) { if (pxRecruit(PX.ids.size ? 1 : 2)) PX.reT = T; }
  }
  const all = builders.filter((b) => PX.ids.has(b.id)); if (!all.length) { PX.sp = null; return; } for (const b of all) setJob(b, { kind: 'px' });
  // отставшие идут к передовым турелям, остальные работают вместе
  const lead = all.reduce((a, b) => (D(a, foe) < D(b, foe) ? a : b)), C = all.filter((b) => D(b, lead) < 420);
  for (const b of all) if (!C.includes(b)) { const g = fwd.length ? fwd.reduce((p, q) => (D(p, b) < D(q, b) ? p : q)) : lead; if (!safe && D(b, HOME) < D(b, foe)) { PX.ids.delete(b.id); job.delete(b.id); continue; } ordMove(b, g.x, g.y, 60); }
  if (army && !PX.siege && (!fwd.length || !fwd.some((t) => D(t, army) < 260))) {
    const M = fighters.filter((u) => MA.main.has(u.id)), dirx = toward(army, HOME, 70), close = pxTargets().some((k) => D(k, army) < 460 && k.id !== -1) || foeU.some((e) => U[e.type].armed && D(e, army) < 520);
    if (all.every((b) => D(b, army) < 300) && close && BG.free > 250 && valOf(M) > 800) { const q = toward(army, foe, 45), sp = A.findBuildSpot(TG, q.x, q.y, 110, { margin: 0, filter: (x, y) => !pxTargets().filter(isStat).some((z) => hyp(z.x - x, z.y - y) < rng(z.type, 'ground') + 16) }); if (sp && !tur.some((t) => t.built < 1 && D(t, army) < 200)) { for (const b of all) { const o = b.orders[0]; if (!(o && o.type === 'build')) A.build(b.id, TG, sp.x, sp.y); } return; } }
    for (const b of all) { if (b.workTarget && b.orders[0] && b.orders[0].type !== 'move') continue; const h = M.filter((u) => u.hpFrac < 0.85 && D(u, b) < 220 && !u.moving).sort((p, q) => p.hpFrac - q.hpFrac)[0]; if (h && D(b, army) < 320) A.assist(b.id, h.id); else ordMove(b, dirx.x, dirx.y, 45); }
    return;
  }
  if (!S.drop && !army && !fwd.length && T > 90 && !tur.length) { for (const b of all) { PX.ids.delete(b.id); job.delete(b.id); } return; }
  const c = centroid(C), near = tur.filter((t) => D(t, c) < 420), up = near.filter((t) => t.built >= 1); S.siege = up.length > 0 || D(c, foe) < 700; S.pxN = C.length;
  if (!fwd.length && !up.length && PX.sp && D(c, PX.sp) / 42 < P.eta) S.pxResv = 1000;
  if (P.naa && up.length) { // зенитная турель, если враг завёл боевую авиацию
    const av = [...mem.values()].filter((r) => r.layer === 'air' && T - r.seen < 60 && rng(r.type, 'ground') > 0), va = av.reduce((q, r) => q + U[r.type].cost, 0), have = myB.filter((b) => b.type.startsWith('turret_aa') && D(b, c) < 420), aw = va > 0 ? Math.min(3, 1 + Math.floor(va / 1400)) : 0;
    const as = have.find((b) => b.built < 1); if (as || (have.length < aw && !near.some((t) => t.built < 1))) S.pxBusy = true; if (as) { for (const b of C) if (b.workTarget !== as.id) A.assist(b.id, as.id); S.pxResv = 200; return; }
    if (have.length < aw && !near.some((t) => t.built < 1)) { S.pxResv = 400; const m = centroid(up), q = A.findBuildSpot('turret_aa', m.x, m.y, 160, { margin: 0 }); if (q && CR > 60) { for (const b of C) { const o = b.orders[0]; if (o && o.type === 'build' && o.unit === 'turret_aa') continue; A.build(b.id, 'turret_aa', q.x, q.y); } return; } }
  }
  // стрелки у бригады; прикрытие — готовая турель, за которой можно укрыться
  const shoot = foeU.filter((e) => U[e.type].armed && !isLong(e.type) && rng(e.type, 'ground') > 0 && C.some((b) => D(b, e) < rng(e.type, 'ground') + 30)), sm = shoot.length ? centroid(shoot) : null;
  const shelter = (b, max) => { const t = up.filter((q) => D(q, b) < max).sort((p, q) => D(p, b) - D(q, b))[0]; return t ? { t, p: toward(t, sm || foe, -38) } : null; };
  const goHide = (b, h) => { if (D(b, h.p) > 24) ordMove(b, h.p.x, h.p.y, 12); else if (h.t.hpFrac < 0.98) { if (!(b.orders[0] && b.orders[0].type === 'assist' && b.orders[0].target === h.t.id)) A.assist(b.id, h.t.id); } else if (b.orders.length && b.orders[0].type !== 'assist') A.stop(b.id); };
  const building = (b) => near.some((t) => t.built < 1 && D(t, b) < 110);
  // раненый одиночка ждёт подмогу за турелью
  if (P.lone && C.length === 1 && C[0].hpFrac < P.lone && up.length && !building(C[0])) { const h = shelter(C[0], 900); if (h) { goHide(C[0], h); return; } }
  // санитар: ближний здоровый строитель чинит самого раненого (16 здоровья в секунду, бесплатно)
  if (P.hl && C.length > 1) {
    const w = C.filter((b) => b.hpFrac < (PX.hw === b.id ? 0.95 : P.hl)).sort((a, b) => a.hpFrac - b.hpFrac)[0]; PX.hw = w ? w.id : null;
    const m = w && C.filter((b) => b !== w && b.hpFrac > w.hpFrac + 0.08).sort((a, b) => D(a, w) - (a.id === PX.hm ? 60 : 0) - D(b, w) + (b.id === PX.hm ? 60 : 0))[0]; PX.hm = m ? m.id : null;
    if (m) {
      const o = w.orders[0], bl = building(w); let out = false;
      if (w.hpFrac < P.hw && !bl) { const h = shelter(w, 500); if (h) { goHide(w, h); out = true; } else if (!shoot.length) { if (w.orders.length) A.stop(w.id); out = true; } }
      else if (o && o.type === 'build') { const st = near.find((t) => t.built < 1 && D(t, o) < 30); if (st) A.assist(w.id, st.id); else if (D(w, m) < 120) { A.stop(w.id); out = true; } }
      if (!(m.orders[0] && m.orders[0].type === 'assist' && m.orders[0].target === w.id)) A.assist(m.id, w.id); C.splice(C.indexOf(m), 1);
      if (out) C.splice(C.indexOf(w), 1); if (!C.length) { S.pxResv = Math.max(S.pxResv, 200); return; }
    }
  } else { PX.hw = null; PX.hm = null; }
  // под огнём в поле, а рядом есть готовая турель, которая стрелков не достаёт, — отойти под неё, пусть сунутся
  if (P.cov && shoot.length && !shoot.some((e) => up.some((t) => D(t, e) < rng(t.type, 'ground') - 4)) && !near.some((t) => t.built > 0.6 && t.built < 1)) {
    const h = shelter(c, P.cov); if (h) { for (const b of C) goHide(b, h); S.pxResv = 350; S.pxBusy = true; return; }
  }
  const site = near.filter((t) => t.built < 1).sort((a, b) => D(a, c) - D(b, c))[0], hurt = up.filter((t) => t.hpFrac < 0.96).sort((a, b) => a.hpFrac - b.hpFrac)[0];
  const mob = foeU.filter((e) => U[e.type].armed && rng(e.type, 'ground') > 0 && D(e, c) < 340), md = mob.reduce((q, e) => q + dps(e.type, 'builder'), 0);
  if (site) { for (const b of C) if (b.workTarget !== site.id && !(b.orders[0] && (b.orders[0].target === site.id || (b.orders[0].type === 'build' && (b.orders[0].unit === 'extractor' || D(b.orders[0], site) < 30))))) A.assist(b.id, site.id); S.pxResv = 200; S.pxBusy = true; return; }
  // перехват: огневая точка прямо здесь
  if (md >= 20 && up.filter((t) => D(t, c) < 150).length < (P.cv2 && CR < 900 ? 1 + Math.floor(md / 60) : 1 + md / 60)) {
    const q = pxNear(c, centroid(mob)); if (q) { S.pxResv = 350; S.pxBusy = true; for (const b of C) { const o = b.orders[0]; if (o && o.type === 'build' && D(o, c) < 200) continue; A.build(b.id, TG, q.x, q.y); } PX.sp = null; return; }
  }
  const exp = (b, x, y) => { let q = 0; for (const e of mob) if (hyp(e.x - x, e.y - y) < rng(e.type, 'ground') + 14 && !isLong(e.type)) q += dps(e.type, 'builder'); return q; };
  const hid = new Set(); if (up.length && mob.length) for (const b of C) { const q = exp(b, b.x, b.y); if (q < 10 || (b.hpFrac > 0.75 && q < 20)) continue; const mc = centroid(mob); let bp = null, bs = 1e9; for (const t of up) for (let k = -2; k <= 2; k++) { const a = Math.atan2(t.y - mc.y, t.x - mc.x) + k * 0.6, x = t.x + Math.cos(a) * 38, y = t.y + Math.sin(a) * 38; if (!A.passable('land', x, y)) continue; const z = exp(b, x, y) * 3 + hyp(b.x - x, b.y - y) * 0.4; if (z < bs) { bs = z; bp = { x, y, t }; } } if (bp && exp(b, bp.x, bp.y) < q * 0.6) { if (hyp(b.x - bp.x, b.y - bp.y) > 14) ordMove(b, bp.x, bp.y, 12); else if (bp.t.hpFrac < 0.98) A.assist(b.id, bp.t.id); hid.add(b.id); } }
  let W2 = C.filter((b) => !hid.has(b.id)); if (!W2.length) return; if (hurt) { const k = hurt.hpFrac < 0.6 || W2.length === 1 ? W2.length : Math.ceil(W2.length / 2), l = W2.slice().sort((a, b) => D(a, hurt) - D(b, hurt)); for (const b of l.slice(0, k)) if (!(b.orders[0] && b.orders[0].type === 'assist' && b.orders[0].target === hurt.id)) A.assist(b.id, hurt.id); W2 = l.slice(k); if (!W2.length) return; }
  const back = (l) => { if (!up.length) return; const t = up.reduce((p, q) => (D(p, HOME) < D(q, HOME) ? p : q)), g = toward(t, mob.length ? centroid(mob) : foe, -36); for (const b of l) if (D(b, g) > 45 && !(b.orders[0] && b.orders[0].type === 'build')) ordMove(b, g.x, g.y, 30); };
  if (BG.free > 700 && !mob.length && W2.length) { const pl = S.pools.filter((p) => p.state !== 'mine' && p.state !== 'enemy' && up.some((t) => D(t, p) < 260) && A.canPlace('extractor', p.x, p.y) && danger(p.x, p.y) < 4 && !known.some((k) => (k.type.includes('factory') || k.type === 'hq') && D(k, p) < 700)); if (pl.length) { const p = pl.reduce((a, b) => (D(a, c) < D(b, c) ? a : b)); const b = W2.reduce((x, y) => (D(x, p) < D(y, p) ? x : y)); if (A.build(b.id, 'extractor', p.x, p.y)) { claims.set(p.id, { b: b.id, until: T + 40 }); spend('e', 500); PX.ex = { id: b.id, t: T }; W2 = W2.filter((q) => q !== b); if (!W2.length) return; } } }
  if (!PX.sp || T - PX.spT > 3 || !A.canPlace(TG, PX.sp.x, PX.sp.y)) { PX.spT = T; const sp = pxSpot(c, tur, chain); if (!PX.sp || !sp || D(PX.sp, sp) > 60 || !A.canPlace(TG, PX.sp.x, PX.sp.y)) PX.sp = sp; }
  const useful = tur.filter((t) => pxTargets().some((k) => (P.uf ? D(k, t) - half(U[k.type]) <= rng(t.type, U[k.type].layer) + 4 : D(k, t) < 420))).length, cap = P.t0 + Math.max(0, INC - 30) / P.tI; S.pxCap = [useful, +cap.toFixed(1)];
  const p = PX.sp; if (!p || (useful >= cap && !hurt) || (chain && S.pxN < 2 && fwd.length && !up.some((t) => D(t, p) < 130))) { back(W2); return; } const d = D(c, p); S.pxBusy = true; if (d < 500) S.pxResv = 350;
  if (P.grp && !S.drop && up.length && d > 160 && T > 60) {
    const rd = [...mem.values()].filter((r) => T - r.seen < 45 && U[r.type].armed && U[r.type].layer === 'ground' && !isLong(r.type)).reduce((q, r) => q + dps(r.type, 'builder'), 0), fit = all.filter((b) => D(b, c) < 420 && b.hpFrac > 0.6).length;
    if (rd >= 26 && fit < P.grp && S.homeB.length + all.length > 3) { PX.h0 ??= T; if (T - PX.h0 < P.grpT || fit < 2 && T - PX.h0 < P.grpT * 1.7) { S.pxResv = 0; S.pxBusy = false; back(W2); return; } } else PX.h0 = null;
  } else if (d <= 160) PX.h0 = null;
  if (CR > 120 || d > 150) { for (const b of W2) { const o = b.orders[0]; if (o && o.type === 'build' && (D(o, p) < 30 || o.unit === 'extractor')) continue; A.build(b.id, TG, p.x, p.y); } } else back(W2);
}
const DR = { st: 'off', tr: null, crew: [], t: 0, n: 0 };
/** Десант: транспорт высаживает строителей у базы врага, дальше работает передовая крепость. */
function drop() {
  const tr = DR.tr && A.get(DR.tr);
  if (DR.st !== 'off' && (!tr || !tr.mine)) { for (const id of DR.crew) job.delete(id); DR.st = 'off'; DR.tr = null; DR.crew = []; }
  if (DR.st === 'off') {
    const t = my.find((v) => v.type === 'air_transport' && !v.isBuilding && !(v.cargo || []).length && (FY.tr !== v.id || FY.st === 'idle'));
    if (!t) { // транспорт ещё строится — бригада собирается у завода
      const f = S.lateGo && !DR.n && cnt.q_air_transport ? ready.find((v) => v.type.startsWith('air_factory')) : null; if (!f) return;
      if (!DR.pre || DR.pre.filter((id) => A.get(id)).length < 2) DR.pre = S.homeB.filter((b) => !PX.ids.has(b.id)).sort((a, b) => D(a, f) - D(b, f)).slice(0, P.dN).map((b) => b.id);
      for (const id of DR.pre) { const b = A.get(id); if (!b) continue; setJob(b, { kind: 'px' }); if (D(b, f) > 110 && !b.workTarget) ordMove(b, f.x, f.y + 70, 40); } return;
    }
    const alive = PX.ids.size, fwd = pxTur().filter((q) => q.built >= 1).length; if (DR.n && !(fwd && alive < 2 && T - DR.t > 20)) return; if (DR.n >= 4 || (S.foeHQdead && !(P.dr2 && known.some((k) => k.type.includes('factory') && D(k, foe) < 900) && S.homeB.length >= 4))) return;
    const pre = DR.pre; DR.pre = null; const L = pre && pre.filter((id) => A.get(id)).length >= 2 ? pre.map((id) => A.get(id)).filter(Boolean) : S.homeB.filter((b) => !PX.ids.has(b.id)).sort((a, b) => D(a, t) - D(b, t)).slice(0, Math.min(P.dN, S.homeB.length - 1)); if (L.length < 2) return;
    DR.tr = t.id; DR.crew = L.map((b) => b.id); DR.st = 'load'; DR.t = T; for (const b of L) { claims.forEach((q, id) => { if (q.b === b.id) claims.delete(id); }); setJob(b, { kind: 'px' }); } A.load(DR.crew, t.id); const m = centroid(L); A.move(t.id, m.x, m.y); return;
  }
  const crew = DR.crew.map((id) => A.get(id)).filter(Boolean); for (const b of crew) setJob(b, { kind: 'px' });
  if (DR.st === 'load') {
    const out = crew.filter((v) => v.carriedBy !== tr.id);
    if (!out.length || (T - DR.t > 9 && tr.cargo.length >= 2)) { for (const v of out) job.delete(v.id); DR.crew = tr.cargo.slice(); DR.st = 'fly'; DR.lz = null; DR.lt = -9; }
    else if (T - DR.t > 16) { for (const v of out) job.delete(v.id); if (!tr.cargo.length) { DR.st = 'off'; DR.tr = null; } else { DR.crew = tr.cargo.slice(); DR.st = 'fly'; DR.lz = null; DR.lt = -9; } }
    else if (T - (DR.t2 || 0) > 2) { DR.t2 = T; A.load(out.map((v) => v.id), tr.id); }
    return;
  }
  if (DR.st === 'fly') {
    if (!tr.cargo.length) { for (const b of crew) { PX.ids.add(b.id); setJob(b, { kind: 'px' }); } if (PX.st === 'off') PX.st = 'go'; PX.sp = null; DR.st = 'off'; DR.tr = null; DR.n++; DR.t = T; ordMove(tr, HOME.x, HOME.y, 80); return; }
    const dl = DR.lz ? D(tr, DR.lz) : 1e9; if (dl / 90 < P.eta) S.pxResv = 1000;
    if (T - DR.lt > (dl < 420 ? 0.8 : 4) && dl > 60) {
      DR.lt = T; const sp = pxSpot(tr, pxTur(), false, true); if (sp) { const g = toward(sp, foe, -34), q = A.nearestPassable('land', g.x, g.y, 5) || sp; if (!DR.lz || D(q, DR.lz) > 50) { DR.lz = { x: q.x, y: q.y }; A.unload(tr.id, q.x, q.y); } }
      else if (!DR.lz) { DR.lz = { x: foe.x, y: foe.y }; A.unload(tr.id, foe.x, foe.y); }
    }
    if (!tr.orders.length && DR.lz) A.unload(tr.id, DR.lz.x, DR.lz.y);
  }
}
/** Турели дома против раннего набега: багги им почти не вредят. */
function homeTur() {
  if (!(LAND || ISL()) || !S.opened) return null; const m = P.io && ISL() ? mobG(40).filter((e) => D(e, HOME) < P.ioH) : mobG(40), v = m.reduce((q, e) => q + U[e.type].cost, 0); if (m.length >= 2 && T < 150) S.aggr = T;
  const have = myB.filter((b) => isTG(b.type) && D(b, HOME) < 700).length + [...job.values()].filter((j) => j.kind === 'build' && j.type === TG && D(j, HOME) < 700 && !myB.some((s) => D(s, j) < 8)).length, mine = valOf(fighters.filter((u) => D(u, HOME) < 900 && (!ISL() || rng(u.type, 'ground') > 0 && u.type !== 'bomber')));
  const want = ISL() && v > mine * 0.5 + 200 ? Math.min(P.isT, 2 + INC / 12, 1 + Math.ceil((v - mine * 0.5) / P.isW)) : v > mine + 200 && (S.aggr || m.some((e) => D(e, HOME) < D(e, foe))) ? Math.min(S.ffa ? P.ffT : P.hT, 1 + Math.floor((v - mine) / 1500)) : 0; if (have >= want) return null;
  const E = myB.filter((b) => !isTG(b.type) && D(b, HOME) < 800); let best = null, bs = -1; for (let k = 0; k < 16; k++) for (const r of [90, 150, 220]) { const p = A.snap(TG, HOME.x + Math.cos(k * 0.3927) * r, HOME.y + Math.sin(k * 0.3927) * r); if (!A.canPlace(TG, p.x, p.y) || A.map.poolsXY.some((q) => Math.abs(q.x - p.x) < 45 && Math.abs(q.y - p.y) < 45)) continue; let n = 0; for (const b of E) if (D(b, p) < 235) n++; n += myB.some((b) => isTG(b.type) && D(b, p) < 120) ? -2 : 0; n -= D(p, foe) / 5000; if (n > bs) { bs = n; best = p; } }
  return best;
}
function pxFire() { // турели: сначала строители и бойцы, затем здания
  if (foe && A.isVisible(foe.x, foe.y)) S.foeHQdead = !known.some((k) => k.type === 'hq' && k.owner === foe.id);
  const tur = myB.filter((b) => isTG(b.type) && b.built >= 1); if (!tur.length) return; S.pxB = builders;
  for (const t of tur) {
    let b = null, bs = 0; for (const e of foes) { const dp = dps(t.type, e.type); if (dp <= 0) continue; const d = eff(t.x, t.y, e); if (d > rng(t.type, e.layer)) continue; const ed = U[e.type]; let v = ((ed.armed && !e.isBuilding ? P.wA + dps(e.type, t.type) + (S.pxB.some((b) => D(b, e) < rng(e.type, 'ground') + 60) ? 28 : 0) : ed.canBuild ? P.wB : e.isBuilding ? (ed.armed && e.type !== 'hq' ? P.wT : e.type.includes('factory') ? P.wF : e.type === 'hq' ? P.wH : P.wE) : 6)) * dp / (e.hp + 200); if (S['ft' + t.id] === e.id) v *= 1.25; if (v > bs) { bs = v; b = e; } }
    if (b && S['ft' + t.id] !== b.id) { S['ft' + t.id] = b.id; A.attack(t.id, b.id); }
    if (b || foes.some((e) => D(e, t) < 420) || known.some((k) => D(k, t) < rng(t.type, 'ground') + 60)) S['ut' + t.id] = T; else if (S.foeHQdead && T - (S['ut' + t.id] ??= T) > 9 && D(t, HOME) > D(t, foe)) A.sell(t.id);
  }
}

// ------------------------------------------------------------------ ПРОИЗВОДСТВО
function production() { // true — не хватило денег на желаемое
  if (S.yardGo && T - S.yardGo > 60 && !planned('shipyard')) S.yardGo = 0;
  let wish = false; const armed = [...mem.values()].filter((r) => U[r.type].armed);
  const have = (t) => (cnt[t] || 0) + (cnt['q_' + t] || 0), slot = (f) => !f.upgrading && (!f.queue.length || (f.queue.length === 1 && f.queue[0].progress > 0.8));
  const foeAir = armed.filter((r) => r.layer === 'air'); let airV = foeAir.filter((r) => rng(r.type, 'ground') > 0).reduce((q, r) => q + U[r.type].cost, 0), eInt = foeAir.filter((r) => r.type === 'interceptor').length;
  if (LG() && P.aa1) { const v = {}, n = {}; for (const r of foeAir) { if (rng(r.type, 'ground') > 0) v[r.owner] = (v[r.owner] || 0) + U[r.type].cost * (D(r, HOME) < 1400 ? 1 : 0.8); else if (r.type === 'interceptor') n[r.owner] = (n[r.owner] || 0) + 1; } airV = Math.max(0, ...Object.values(v)); eInt = Math.max(0, ...Object.values(n)); }
  // ---------- авиация
  const AF = ready.filter((f) => f.type.startsWith('air_factory')), nA2 = AF.filter((f) => f.type === 'air_factory_t2' || f.upgrading).length;
  const wantA2 = !LAND ? (INC >= P.a2 && AF.length >= 2 ? 1 : 0) + (INC >= 140 ? 1 : 0) + (INC >= 180 ? 2 : 0) + (INC >= 260 ? 4 : 0) : (AF.length && (!P.lg || INC >= 130) ? 1 : 0) + (AF.length > 1 && P.amb ? 1 : 0) + (INC >= 200 ? 1 : 0) + (INC >= 260 ? 8 : 0), upA = AF.filter((f) => f.upgrading).length;
  if (nA2 < wantA2 && !(P.ai1 && LG() && (S.airBad || (P.a2N && LAND && INC < 220))) && upA < 1 + Math.floor(Math.max(0, CR - 1500) / 2500)) { const f = AF.filter((q) => q.type === 'air_factory' && !q.upgrading).sort((p, q) => p.queue.length - q.queue.length)[0]; if (f && canStart(1600, 0.6, true)) { for (const q of f.queue) A.cancel(f.id, q.type); if (A.upgrade(f.id)) { f.upgrading = { progress: 0 }; spend('a', 1600); } } }
  S.eAir = Math.max((S.eAir || 0) * Math.exp(-(T - (S.eAirT || T)) / 260), airV); S.eInt = Math.max((S.eInt || 0) * Math.exp(-(T - (S.eAirT || T)) / 260), eInt); S.eAirT = T; // авиация врага, с медленным забыванием
  if (P.io && ISL()) { const w = {}; for (const k of known) if (k.type.startsWith('air_factory')) w[k.owner] = (w[k.owner] || 0) + (k.type === 'air_factory_t2' ? P.ioF2 : P.ioF1); S.eAirP = Math.max(S.eAir, ...Object.values(w));
    const aaT = myB.filter((q) => q.type.startsWith('turret_aa') && D(q, HOME) < 1050).reduce((q, v) => q + (v.type === 'turret_aa' ? 400 : 1050), 0) + have('missile_cruiser') * 450; S.airNeed = S.eAirP * P.ioN + Math.max(eInt, S.eInt) * 420; S.airGap = S.airNeed - aaT - have('interceptor') * 380; S.airI = Math.min(P.ioJ + Math.floor(INC / 100), Math.ceil(Math.max(0, S.airNeed - Math.min(aaT, S.airNeed * P.ioZ)) / 380)); }
  const wantI = P.io && ISL() ? Math.min(P.ioM, S.airI) : Math.min(LAND ? (P.ai1 && LG() ? P.aiL : P.iL) : 10, Math.ceil(airV / 700) + Math.ceil(eInt * 1.3)), offP = S.pools.filter((p) => (p.state === 'free' || p.state === 'unknown') && !A.reachable('land', HOME.x, HOME.y + 60, p.x, p.y)).length;
  const wantTr = S.drop && !S.dropMade && (T < 240 || S.lateGo) ? !have('air_transport') : offP >= 2 && !have('air_transport') && T - (S.trT || -99) > 45 && (!S.dropMade || (made.gunship || 0) >= P.trG || LAND);
  let trDone = !wantTr || (ISL() && planned('shipyard') + planned('shipyard_t2') > 0);
  for (const f of AF) if (slot(f)) {
    const ni = have('interceptor'), ng = have('gunship'), nb = have('bomber'), nh = have('heavy_gunship'); let t = null, cat = 'a';
    if (!trDone) { t = 'air_transport'; cat = 'e'; } else if (ISL() && S.eInt > P.isI && ni < S.eInt * 1.2) { if (INC < 200 && !(P.io && S.eAirP > 900)) continue; t = 'interceptor'; } else if (ni < wantI) t = 'interceptor';
    else if (f.type === 'air_factory_t2' && !S.airBad && (!LAND || S.airOK || INC > 150)) t = nb <= nh * 2 ? 'bomber' : 'heavy_gunship';
    else if (LAND ? P.lg && S.airOK && ng < P.airMax : ng < 24 && !(P.drop && S.dropMade && T < 200 && (!DR.n || (PX.ids.size && pxTur().filter((q) => q.built >= 1).length < P.gT)))) t = 'gunship';
    if (!t) continue; if (S.fabSave && t !== 'interceptor') { wish = true; continue; } if (!(t === 'air_transport' && S.drop && !S.dropMade) && !canStart(U[t].cost, 0.5, t === 'bomber' || t === 'interceptor')) { wish = true; continue; }
    if (order(f, t, cat) && t === 'air_transport') { trDone = true; S.trT = T; S.dropMade = true; }
  }
  if (ISL()) { if (yards(slot, have)) wish = true; } else for (const f of ready) if (f.type.startsWith('shipyard') && slot(f) && have('submarine') < (S.navyN || 0)) { if (canStart(600, 0.5)) order(f, 'submarine'); else wish = true; }
  // ---------- земля
  const F = ready.filter((f) => f.type.startsWith('land_factory')), nT2 = F.filter((f) => f.type === 'land_factory_t2' || f.upgrading).length;
  let wantT2 = LAND ? (INC >= P.t2 && F.length >= 2 && (S.myV > S.need * 0.8 || INC >= P.t2w) ? 1 : 0) + (INC >= 150 ? 1 : 0) + (INC >= 200 ? 2 : 0) + (INC >= 280 ? 12 : 0) : 0, upL = F.filter((f) => f.upgrading).length;
  if (LG() && T > 200 && INC >= P.t2I && F.length >= 2) wantT2 = Math.max(wantT2, 1); if (P.ch && LG() && T > 90 && CR > 2200 && F.length || (BOX() && T > P.bxT && F.length && CR > 500 && !(S.rv > 0) && !(P.hoB && INC < 80 && T < 240 && raided()))) wantT2 = Math.max(wantT2, 1);
  if (nT2 < wantT2 && upL < 1 + Math.floor(Math.max(0, CR - 1500) / 2500)) { const f = F.filter((q) => q.type === 'land_factory' && !q.upgrading).sort((p, q) => p.queue.length - q.queue.length)[0]; if (f && canStart(1400, P.t2f)) { for (const q of f.queue) A.cancel(f.id, q.type); if (A.upgrade(f.id)) { f.upgrading = { progress: 0 }; spend('a', 1400); } } }
  const zaNeed = clamp(Math.ceil(S.eAir * P.zaQ / 320) + 1 - Math.floor(ready.filter((t) => t.type.startsWith('turret_aa')).length * 0.7) - Math.floor(have('interceptor') * 0.8), Math.min(9, Math.ceil(S.eAir / (P.zaS || 1300))) + 1, P.zaM);
  for (const f of F) if (slot(f)) {
    const lt = have('light_tank'), ht = have('heavy_tank'), ar = have('artillery') + have('mlrs') * 1.7, za = have('aa_vehicle'); let t = f.type === 'land_factory_t2' ? 'heavy_tank' : 'light_tank';
    if ((made.scout_buggy || 0) < (P.co && LG() ? (S.rv > 0 ? 0 : 1) : S.px ? P.nb : P.nbB) && T < 200) t = 'scout_buggy';
    else if (P.rb && LAND && T >= 150 && T < 900 && S.len > P.rbL && have('scout_buggy') < P.rb && S.foeV < Math.max(1300, S.myV * 0.5) && softN() >= 3 && (made.rb || 0) < 30) { t = 'scout_buggy'; made.rb = (made.rb || 0) + 1; }
    else if (P.gnB && LAND && (S.nestN || 0) >= 3 && T < 600 && armed.some((r) => isLong(r.type)) && have('scout_buggy') < Math.min(10, 4 + 2 * armed.filter((r) => isLong(r.type)).length)) t = 'scout_buggy';
    else if (airV + eInt > 0 && za < (P.zaN && LG() ? zaNeed : Math.min(P.zaL && LG() && LAND && INC > 220 ? P.zaL : P.zaM, Math.ceil(S.eAir / (S.eAir > 2500 ? P.zaK : 700)) + 1))) t = 'aa_vehicle';
    else if (lt + ht * 3 >= 4 && ar < (lt + ht * 3) * (S.px && T < 420 ? P.art : LG() ? P.lgA : P.artL)) t = P.ml && f.type === 'land_factory_t2' ? 'mlrs' : 'artillery';
    if (!canStart(U[t].cost, 0.5) || !flow('a', U[t].cost)) { wish = true; continue; }
    order(f, t);
  }
  return wish;
}

// ------------------------------------------------------------------ РЕЙД
/** Сколько построек врага не прикрыто турелями. */
function softN() { if (T - (S.sfT || -9) < 1.5) return S.sf; S.sfT = T; const st = known.filter((k) => isStat(k)); return S.sf = known.filter((k) => !U[k.type].armed && !st.some((z) => D(z, k) < rng(z.type, 'ground') + 30)).length; }
const raidPlans = [0, 1, 2].map(() => ({ t: -9, tgt: null, path: null, cell: -1 }));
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
function squadRaid(P0, R, type, layer, avoid) {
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
      const rv = raidValue(e, grp.length, type); if (!rv) continue; if (avoid && avoid.some((q) => D(q, e) < 260)) continue;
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
  if (P.gn) { // вражеская артиллерия бьёт по нашей передовой — это главная цель
    const nest = myB.filter((b) => isTG(b.type) && D(b, foe) < D(b, HOME)).concat(builders.filter((b) => PX.ids.has(b.id)));
    const art = nest.length ? foeU.filter((e) => isLong(e.type) && e.layer === 'ground' && nest.some((b) => D(b, e) < rng(e.type, 'ground') + 90)) : []; S.artN = art.length; S.nestN = nest.length;
    if (art.length) {
      const c = centroid(art), G = R.filter((u) => D(u, c) < 1600), esc = foes.filter((e) => U[e.type].armed && !isLong(e.type) && (e.built ?? 1) >= 1 && rng(e.type, 'ground') > 0 && art.some((a) => D(a, e) < 260)), near = G.filter((u) => D(u, c) < 420);
      const go = S.artGo && near.length ? true : G.length >= 2 && (!esc.length || power(G, esc) > 0.6 || valOf(G) * 2.2 > valOf(esc) + 100) && (near.length >= Math.min(3, G.length) || G.length === near.length);
      if (G.length >= 2) { S.artGo = go; if (go) { for (const u of G) { let b = null, bs = 1e9; for (const e of art) { const q = D(u, e) + e.hp * 0.25; if (q < bs) { bs = q; b = e; } } ordAttack(u, b); } }
        else { const m = near.length ? centroid(near) : nest.reduce((p, q) => (D(p, c) < D(q, c) ? p : q)); for (const u of G) if (D(u, m) > 60) ordMove(u, m.x, m.y, 50); }
        const rest = R.filter((u) => !G.includes(u)); if (!rest.length) return; for (const u of rest) ordMove(u, nest[0].x, nest[0].y, 80); return; }
    } else S.artGo = false;
  }
  const ns = clamp(Math.floor(R.length / P.rsq), 1, 3); if (ns === 1) { squadRaid(raidPlan, R, 'scout_buggy', 'ground'); return; }
  // несколько отрядов: у каждого своя цель
  for (const u of R) { const k = 'rq' + u.id; if (S[k] === undefined || S[k] >= ns) { const n = Array(ns).fill(0); for (const q of R) if (S['rq' + q.id] !== undefined && S['rq' + q.id] < ns) n[S['rq' + q.id]]++; S[k] = n.indexOf(Math.min(...n)); } }
  for (let i = 0; i < ns; i++) { const L = R.filter((u) => S['rq' + u.id] === i); if (L.length) squadRaid(i ? raidPlans[i] : raidPlan, L, 'scout_buggy', 'ground', Array.from({ length: ns }, (_, j) => j).filter((j) => j !== i).map((j) => (j ? raidPlans[j] : raidPlan).tgt).filter(Boolean)); }
}
// ------------------------------------------------------------------ АВИАЦИЯ
const AM = { st: 'home', t: -9, tgt: null, ids: new Set(), bad: 0 };
const isStrike = (t) => t === 'gunship' || t === 'heavy_gunship' || t === 'bomber';
function airBase() { return toward(HOME, foe || HOME, -70); }
function airAssets() { // всё вражеское, что можно бить с воздуха: видимое, известные здания, свежая память о юнитах
  const out = foes.filter((e) => dps('gunship', e.type) > 0), vis = new Set(foes.map((e) => e.id));
  for (const k of known) if (!vis.has(k.id)) out.push({ ...k, isBuilding: true, layer: U[k.type].layer });
  for (const m of mem.values()) if (!vis.has(m.id) && !m.gone && T - m.seen < 25 && dps('gunship', m.type) > 0) out.push(m);
  return out;
}
const aVal = (e) => { const d = U[e.type]; let v = d.cost * (e.built != null && e.built < 1 ? Math.max(0.2, e.built) : 1) * (e.hp / d.hp * 0.5 + 0.5); if (rng(e.type, 'air') > 0) v *= 1.6; else if (d.canBuild) v = 650; else if (e.type.includes('factory') || e.type.includes('shipyard')) v *= 1.4; else if (isEx(e.type)) v *= 1.15; return v; };
/** Удар: прогон боя у точки p. */
function strikeSim(G, c, p, as, aa) {
  const near = as.filter((e) => D(e, p) < 260), set = new Set(near.map((e) => e.id)), B = near.slice(); for (const e of aa) if (!set.has(e.id) && D(e, p) < rng(e.type, 'air') + 130) B.push(e);
  const q = toward(p, c, 360); return simFight(G, B, q.x - c.x, q.y - c.y, 24);
}
function strike(G, as, aa) { // true — группа занята ударом
  const c = centroid(G), sp = G.some((u) => u.type === 'heavy_gunship') ? 70 : 85;
  if (AM.st === 'home' || !AM.tgt || T - AM.t > 2.5) {
    const cur = AM.st !== 'home' && AM.tgt; AM.t = T; const seen = [], cand = [];
    for (const e of as) { if (seen.some((q) => D(q, e) < 160)) continue; seen.push(e); let v = 0; for (const z of as) if (D(z, e) < 240) v += aVal(z); cand.push({ x: e.x, y: e.y, id: e.id, v, s: v / (D(e, c) / sp + 15) }); }
    if (cur && !cand.some((q) => D(q, cur) < 100)) { const z = as.filter((e) => D(e, cur) < 260); if (z.length) cand.push({ x: cur.x, y: cur.y, s: 1e9 }); }
    cand.sort((p, q) => q.s - p.s); let best = null, bs = 0;
    for (const p of cand.slice(0, 7)) {
      const r = strikeSim(G, c, p, as, aa); const keep = cur && D(p, cur) < 180, k = keep ? 0.8 : 1.25; if (r.lossB < r.lossA * k || r.a1 < r.a0 * (keep ? 0.35 : P.sKeep)) continue;
      let v = 0; for (const e of as) if (D(e, p) < 240) v += aVal(e); const s = (Math.min(v, r.lossB * 1.3) - r.lossA * 1.15) / (D(p, c) / sp + r.t + 6) * (keep ? 1.4 : 1); if (s > bs) { bs = s; best = { x: p.x, y: p.y, r }; }
    }
    S.airDec = best ? [Math.round(best.x), Math.round(best.y), Math.round(best.r.lossA), Math.round(best.r.lossB)] : 'нет';
    if (best) { if (AM.st === 'home') AM.st = 'go'; if (!AM.tgt || D(best, AM.tgt) > 180) { AM.st = 'go'; AM.tgt = { x: best.x, y: best.y }; } } else { AM.st = 'home'; AM.tgt = null; return false; }
  }
  const p = AM.tgt, near = foes.filter((e) => D(e, p) < 420 || G.some((u) => D(u, e) < 260)), hot = aa.some((e) => D(e, c) < rng(e.type, 'air') + 90);
  if (AM.st === 'go') {
    // сбор на подходе вне зениток
    const gp = airEdge(c, p, aa), inR = G.filter((u) => D(u, gp) < 200).length; if (hot || inR >= G.length * 0.75 || (S.airGp && T - S.airGp > 25)) { AM.st = 'hit'; S.airGp = 0; } else { S.airGp = S.airGp || T; for (const u of G) flyTo(u, gp, aa); return true; }
  }
  // бой
  const tg = foes.filter((e) => D(e, p) < 330 || aa.some((z) => z.id === e.id && D(e, p) < 520)), alloc = {}; if (!tg.length) { for (const u of G) ordMove(u, p.x, p.y, 40); return true; }
  for (const u of G) {
    let b = null, bs = 0; for (const e of tg) { const dp = u.type === 'bomber' ? 46 : dps(u.type, e.type); if (dp <= 0) continue; const d = eff(u.x, u.y, e), need = Math.max(0, d - U[u.type].maxRange), th = rng(e.type, 'air') > 0 && (e.built ?? 1) >= 1 ? dps(e.type, u.type) : 0; let v = (th * 1.6 + aVal(e) / 70) * dp / (e.hp + 60) / (1 + need / (u.type === 'bomber' ? 400 : 90)); if (u.type === 'bomber' && !e.isBuilding && hyp(e.vx || 0, e.vy || 0) > 30) v *= 0.4; if ((alloc[e.id] || 0) > e.hp) v *= 0.25; if (u.orders[0] && u.orders[0].target === e.id) v *= 1.35; if (v > bs) { bs = v; b = e; } }
    if (b) { alloc[b.id] = (alloc[b.id] || 0) + (u.type === 'bomber' ? 330 : dps(u.type, b.type) * 2.5); ordAttack(u, b); } else ordMove(u, p.x, p.y, 60);
  }
  return true;
}
function airEdge(c, p, aa) { // точка на линии c→p перед самым кольцом зениток
  const L = D(c, p); for (let d = 0; d <= L; d += 40) { const q = toward(c, p, d); if (aa.some((e) => D(e, q) < rng(e.type, 'air') + 70)) return toward(c, p, Math.max(0, d - 40)); } return toward(p, c, Math.min(L, 200));
}
function airField(aa) { if (T - (S.afT || -9) > 1.5) { S.afT = T; S.afG = dangerGrid('gunship', aa, 25); S.afC = new Map(); } return S.afG; }
function flyTo(u, p, aa) { // полёт в обход зениток
  const L = D(u, p); let bad = false; for (let d = 60; d < L; d += 50) { const q = toward(u, p, d); if (aa.some((e) => D(e, q) < rng(e.type, 'air') + 20)) { bad = true; break; } }
  if (!bad || !aa.length) { ordMove(u, p.x, p.y, 40); return; }
  const g = airField(aa), key = Math.round(p.x / CELL) + ':' + Math.round(p.y / CELL); let f = S.afC.get(key); if (!f) { f = dijkstra('air', p.x, p.y, g, 0.6); S.afC.set(key, f); }
  const q = follow(f, u.x, u.y, 4); if (q && q.n) ordMove(u, q.x, q.y, 30); else ordMove(u, p.x, p.y, 40);
}
/** Зачистка: каждый борт сам выбирает цель, где нет зениток. */
function hunt(G, as, aa) {
  const as2 = as.filter((e) => !aa.some((z) => z.id !== e.id && D(z, e) < rng(z.type, 'air') + 30) && !(rng(e.type, 'air') > 0 && (e.built ?? 1) >= 1)), load = {}; let free = [];
  for (const u of G.slice().sort((p, q) => p.id - q.id)) {
    let b = null, bs = 0; const j = AM.h && AM.h.get(u.id); for (const e of as2) { const dp = u.type === 'bomber' ? 46 : dps(u.type, e.type); if (dp <= 0) continue; const got = load[e.id] || 0, k = e.hp / (dp + got), tr = D(u, e) / U[u.type].speed; if (got * (tr + 8) > e.hp * 1.5) continue; const s = aVal(e) / (tr + k + 5) * (j === e.id ? 1.4 : 1); if (s > bs) { bs = s; b = e; } }
    if (!b) { free.push(u); continue; } (AM.h ||= new Map()).set(u.id, b.id); load[b.id] = (load[b.id] || 0) + (u.type === 'bomber' ? 46 : dps(u.type, b.type));
    if (A.get(b.id) && eff(u.x, u.y, b) < U[u.type].maxRange + 60) ordAttack(u, b); else flyTo(u, b, aa);
  }
  return free;
}
function sweep(G, aa) { // поиск последних построек: разлёт по давно не виденным точкам
  const pts = [{ x: foe.x, y: foe.y }]; for (const p of S.pools || []) if (p.state !== 'mine') pts.push(p); for (let x = 200; x < W; x += 420) for (let y = 200; y < H; y += 420) pts.push({ x, y, far: 1 });
  const used = new Set(); for (const p of pts) { p.k = 'sw' + Math.round(p.x / 40) + ':' + Math.round(p.y / 40); if (A.isVisible(p.x, p.y)) S[p.k] = T; }
  for (const u of G) { let b = null, bs = -1e9; for (const p of pts) { if (used.has(p.k) || aa.some((e) => D(e, p) < rng(e.type, 'air') + 20)) continue; const age = Math.min(200, T - (S[p.k] ?? -200)); if (age < 12) continue; const s = age * (p.far ? 0.6 : 1) - D(u, p) / U[u.type].speed * 3; if (s > bs) { bs = s; b = p; } } if (b) { used.add(b.k); flyTo(u, b, aa); } }
}
function air() {
  if (!foe) return; const I = fighters.filter((u) => u.type === 'interceptor'); let G = fighters.filter((u) => isStrike(u.type));
  const aaAll = threats('air', 45).filter((e) => U[e.type].layer !== 'air' || T - (e.seen ?? T) < 8), aa = aaAll.filter((e) => e.type !== 'interceptor');
  if (G.length) {
    // раненые — на базу
    const hb = airBase(); for (const u of G) { if (u.hpFrac < 0.45) S['hu' + u.id] = 1; else if (u.hpFrac > 0.9) S['hu' + u.id] = 0; }
    const aaN = aa.reduce((q, e) => q + U[e.type].cost, 0), hurt = P.cl && (S.clean || S.foeHQdead) && aaN < 700 ? [] : G.filter((u) => S['hu' + u.id] && !(AM.st === 'hit' && u.hpFrac > 0.25 && AM.tgt && D(u, AM.tgt) < 330)); for (const u of hurt) flyTo(u, { x: hb.x, y: hb.y }, aa); if (hurt.length) { const hs = new Set(hurt); G = G.filter((u) => !hs.has(u)); }
    const as = airAssets(), v = valOf(G), aaV = aa.reduce((q, e) => q + U[e.type].cost, 0); S.airV = v; S.airAA = aaV;
    const near = as.filter((e) => !e.isBuilding && U[e.type].armed && (D(e, HOME) < 800 || myB.some((b) => D(b, e) < 300)));
    if (!S.airGo) { if (LAND ? v >= P.ambV || (near.length && v >= 2800) || (aaV > 1000 && v >= 1800) : (cnt.gunship || 0) >= P.airMin || v >= 2000) S.airGo = T; else { for (const u of G) ordMove(u, hb.x, hb.y, 110); G = []; } }
    if (G.length) {
      let busy = false;
      if (v > 1800 && aaV > 0) {
        // к ударной группе присоединяются все, кто рядом или дома; остальные подтягиваются
        const c0 = AM.tgt && AM.st !== 'home' ? centroid(G.filter((u) => AM.ids.has(u.id)).length ? G.filter((u) => AM.ids.has(u.id)) : G) : centroid(G); const M = G.filter((u) => D(u, c0) < 700 || AM.st === 'home');
        if (M.length && (busy = strike(M, as, aa))) { AM.ids = new Set(M.map((u) => u.id)); for (const u of G) if (!AM.ids.has(u.id)) flyTo(u, c0, aa); }
      } else { AM.st = 'home'; AM.tgt = null; }
      if (!busy) { AM.ids.clear();
        const free = hunt(G, as, aa); if (free.length) { if (aaV > 0 && known.length) { for (const u of free) flyTo(u, hb, aa); } else sweep(free, aa); } }
    }
  }
  if (I.length) { // перехватчики: бить авиацию врага там, где нет зениток
    const eI = P.ig && LG() ? foeU.filter((e) => e.type === 'interceptor') : [], umb = (e) => ready.some((t) => rng(t.type, 'air') > 0 && D(t, e) < rng(t.type, 'air') + 30);
    const tg = foeU.filter((e) => e.layer === 'air' && !aa.some((a) => D(a, e) < rng(a.type, 'air') + 60) && (!eI.length || eI.filter((q) => D(q, e) < 520).length <= I.length * 0.9 || umb(e)));
    if (P.ioW && ISL()) { const c = centroid(I), n = I.filter((u) => D(u, c) < 420).length, fear = Math.max(0, (S.eInt || 0) - eI.length) * 0.5; // стая и её осторожность
      for (let i = tg.length - 1; i >= 0; i--) { const e = tg[i], near = eI.filter((q) => D(q, e) < 650).length, home = D(e, HOME) < 800; if (umb(e) || (home && n >= near * 0.8 + 1)) continue; if (n >= 2 && n >= (near + fear) * P.ioL + 1 && D(e, HOME) < 1500) continue; tg.splice(i, 1); } }
    for (const u of I) { let b = null, bs = 1e9; for (const e of tg) { const s = D(u, e) - (U[e.type].armed ? 400 : 0) - (D(e, HOME) < 900 ? 300 : 0); if (s < bs) { bs = s; b = e; } } if (b) ordAttack(u, b); else { const g = AM.tgt && AM.st !== 'home' && fighters.some((q) => AM.ids.has(q.id)) ? centroid(fighters.filter((q) => AM.ids.has(q.id))) : MA.state === 'attack' && MA.mc ? MA.mc : HOME; ordMove(u, g.x, g.y, 200); } }
  }
}

// ------------------------------------------------------------------ ФЛОТ: подлодки как контра кораблям
function seaFoes() { const o = [...mem.values()].filter((r) => (r.layer === 'sea' || r.layer === 'sub') && !r.gone && T - r.seen < 90); for (const k of known) if (U[k.type].layer === 'sea') o.push(k); return o; }
const amphN = () => builders.filter((b) => b.move === 'hover').length + (cnt.q_amph_builder || 0);
const offPools = (R = 1500) => (S.pools || []).filter((p) => (p.state === 'free' || p.state === 'unknown') && !A.reachable('land', HOME.x, HOME.y + 60, p.x, p.y) && D(p, HOME) < R).length;
/** Острова: сначала верфь и амфибийные строители, потом улучшения и всё остальное. */
const amphDue = () => P.io && ISL() && amphN() < Math.min(P.isA, offPools(P.ioR));
function navyWant() { // {yard, subs}
  let v = 0; for (const r of mem.values()) if (r.layer === 'sea' && U[r.type].armed) v += U[r.type].cost; const yard = known.some((k) => k.type.startsWith('shipyard'));
  S.seaV = v; const subs = v > 0 ? clamp(Math.ceil(v / 1100) + 1, 2, 9) : 0;
  if (ISL()) return { yard: T > P.isY, subs: Math.max(subs, P.isS + (INC > 100 ? 1 : 0) + (INC > 170 ? 1 : 0)) };
  return { yard: v >= 600 || (yard && !LAND && INC >= 50), subs: Math.max(subs, yard && !LAND ? (INC > 100 ? 4 : 3) : 0) };
}
function shipSpot() { // верфь на воде, связанной с открытым морем
  if (S.ys && T - S.ysT < 20) return S.ys; S.ysT = T; const c = homePt(); const g = ISL() ? HOME : foe ? toward(HOME, foe, 200) : c;
  if (P.iu && ISL() && T > 120) { const TH = [...mem.values()].filter((r) => !r.gone && T - r.seen < 60 && U[r.type].armed && rng(r.type, 'sea') > 0 && D(r, HOME) < 1400), sea8 = (x, y) => { let n = 0; for (let k = 0; k < 8; k++) if (A.passable('sea', x + Math.cos(k * 0.785) * 70, y + Math.sin(k * 0.785) * 70)) n++; return n >= 3; }; let b = null, bs = 1e9;
    for (let k = 0; k < 10; k++) { const q = { x: HOME.x + Math.cos(k * 0.6283) * 260, y: HOME.y + Math.sin(k * 0.6283) * 260 }, p = A.findBuildSpot('shipyard', q.x, q.y, 260, { margin: 0, filter: sea8 }); if (!p) continue; let v = D(p, HOME) / 300; for (const r of TH) { const R = rng(r.type, 'ground') || rng(r.type, 'sea'); if (D(r, p) < R + 120) v += U[r.type].cost / 400; } if (v < bs) { bs = v; b = p; } } if (b) return S.ys = b; }
  return S.ys = A.findBuildSpot('shipyard', g.x, g.y, 700, { margin: 0, filter: (x, y) => { let n = 0; for (let k = 0; k < 8; k++) if (A.passable('sea', x + Math.cos(k * 0.785) * 70, y + Math.sin(k * 0.785) * 70)) n++; return n >= 3; } });
}
const NV = { t: -9, tgt: null };
/** Острова: что спускать на воду. true — не хватило денег. */
function yards(slot, have) {
  let wish = false; const Y = ready.filter((f) => f.type.startsWith('shipyard')); if (!Y.length) return false;
  let eSub = 0, eSea = 0; for (const r of mem.values()) { if (r.gone || T - r.seen > 150) continue; if (r.type === 'submarine') eSub++; else if (r.layer === 'sea' && U[r.type].armed) eSea += U[r.type].cost; }
  S.eSub = Math.max((S.eSub || 0) * Math.exp(-(T - (S.eSubT || T)) / 200), eSub); S.eSubT = T;
  S.eSea = Math.max((S.eSea || 0) * Math.exp(-(T - (S.eSeaT || T)) / 200), eSea); S.eSeaT = T; const mustS = P.iu ? Math.min(P.iuM, S.eSea > 1400 ? Math.ceil(S.eSea / P.iuQ) + 1 : 0) : 0;
  const wS = clamp(Math.max(Math.min(6, Math.ceil(eSea / P.isQ) + 1), mustS, Math.ceil(S.eSub * 1.4) + 1, P.isS), 2, 10), nb = builders.filter((b) => b.move === 'hover').length + have('amph_builder') - (cnt.amph_builder || 0);
  const offP = S.pools.filter((p) => (p.state === 'free' || p.state === 'unknown') && !A.reachable('land', HOME.x, HOME.y + 60, p.x, p.y) && D(p, HOME) < 1500).length, up = Y.filter((f) => f.upgrading).length;
  for (const f of Y) if (slot(f)) {
    const nS = have('submarine'), nC = have('missile_cruiser'), nB = have('battleship'); let t = null, cat = 'a';
    if (P.io ? nS < 1 && nb >= 3 : nS < 1) t = 'submarine'; else if (nb < Math.min(P.isA, offP) && have('amph_builder') < Math.min(P.isA, offP) && calm({ x: f.x, y: f.y }, 200, 0.8)) { t = 'amph_builder'; cat = 'e'; }
    else if (nS < Math.min(wS, Math.max(2 + Math.floor(INC / 45), mustS, S.eSub > nS - 1 ? 9 : 0))) t = 'submarine';
    else if (P.iq && f.type === 'shipyard' && T > P.iqT && !up && !planned('shipyard_t2') && (T > 280 || CR > 700 || offP <= 2) && (S.airGap || 0) < P.iqG) { if (canStart(1600, 0.15) && A.upgrade(f.id)) { f.upgrading = { progress: 0 }; spend('e', 1600); } else wish = true; continue; }
    else if (f.type === 'shipyard' && INC >= (P.io ? P.ioU : P.isU) && !up && !(P.io && T < P.ioE && S.pools.some((p) => p.state === 'free' && D(p, HOME) < 1100) && CR < 1800) && !(P.io && T > 280 && (S.airGap || 0) > P.ioY && CR < 1800)) { if (canStart(1600, 0.5) && A.upgrade(f.id)) { f.upgrading = { progress: 0 }; spend('a', 1600); } else wish = true; continue; }
    else if (f.type === 'shipyard_t2') t = nC <= nB * 1.5 + 1 ? 'missile_cruiser' : 'battleship';
    else if (nS < wS) t = 'submarine';
    if (!t) continue; if (S.fabSave && cat === 'a' && nS >= Math.max(2, mustS)) { wish = true; continue; } if (P.io && T > 280 && (S.airGap || 0) > P.ioY && CR < 1600 && (t === 'missile_cruiser' || t === 'battleship') && nC >= 1) { wish = true; continue; } if (!canStart(U[t].cost, P.io && t === 'amph_builder' ? 0.2 : 0.45)) { wish = true; continue; } order(f, t, cat);
  }
  return wish;
}
/** Эскадра: крейсеры и линкоры бьют базы с воды, держась вне досягаемости турелей. */
const FL = { st: 'gather', t: -9, tgt: null, pt: null }, SHIP = new Set(['missile_cruiser', 'battleship', 'frigate']);
function fleet() {
  if (!ISL()) return; const L = myU.filter((u) => SHIP.has(u.type)); if (!L.length) { FL.st = 'gather'; return; }
  const v = valOf(L), c = centroid(L), Y = ready.filter((f) => f.type.startsWith('shipyard')), base = Y.length ? toward(Y[0], HOME, -110) : HOME, sea = (p, r = 35) => A.nearestPassable('sea', p.x, p.y, r);
  const mob = [...mem.values()].filter((r) => !r.gone && T - r.seen < 40 && U[r.type].armed && rng(r.type, 'sea') > 0), thrAt = (p, R) => { let q = 0; for (const r of mob) if (D(r, p) < R) q += U[r.type].cost; for (const k of known) if (k.built >= 1 && rng(k.type, 'sea') > 0 && D(k, p) < rng(k.type, 'sea') + 60) q += U[k.type].cost; return q; };
  if (FL.st === 'gather' && v >= P.isF) FL.st = 'go'; else if (FL.st === 'go' && v < P.isF * 0.4) FL.st = 'gather';
  if (T - FL.t > 2.5 || !FL.tgt || !known.some((k) => k.id === FL.tgt.id)) {
    FL.t = T; let b = null, bs = -1; for (const k of known) { const d = U[k.type], w = (d.cost + 200) * (isEx(k.type) ? 1.5 : k.type.startsWith('shipyard') ? 1.6 : k.type.includes('factory') || k.type === 'hq' ? 1.3 : 1); const q = w / (D(k, c) / 36 + D(k, HOME) / 90 + 20 + thrAt(k, 700) * 0.01) * (FL.tgt && FL.tgt.id === k.id ? 1.3 : 1); if (q > bs) { bs = q; b = k; } }
    FL.tgt = b ? { id: b.id, type: b.type, x: b.x, y: b.y } : null; const g = FL.tgt || (() => { const e = A.enemyPlayers().map((p) => p.start).sort((p, q) => D(p, c) - D(q, c))[0]; return e || null; })(); FL.pt = g ? sea(g) : null;
  }
  const home = foes.filter((e) => e.layer !== 'air' && e.layer !== 'sub' && (D(e, HOME) < 1000 || myB.some((q) => D(q, e) < 420))).sort((p, q) => D(p, HOME) - D(q, HOME))[0];
  for (const u of L) {
    const R = rng(u.type, 'ground'); if (u.hpFrac < 0.35) S['fh' + u.id] = 1; else if (u.hpFrac > 0.85) S['fh' + u.id] = 0;
    let b = null, bs = -1e9; for (const e of foes) { if (e.layer === 'air' || e.layer === 'sub') continue; const d = eff(u.x, u.y, e); if (d > R + 20) continue; const dg = rng(e.type, 'sea') > 0 && d < rng(e.type, 'sea') + 90 ? 1 : 0, dp = dps(u.type, e.type), q = (dg ? 420 : 0) + U[e.type].cost * 0.25 + (e.isBuilding ? 150 : U[e.type].canBuild ? 260 : 0) - e.hp / Math.max(5, dp) * 4 - d * 0.25; if (q > bs) { bs = q; b = e; } }
    if (S['fh' + u.id] && D(u, base) > 200 && !(b && D(u, HOME) < 500)) { const p = sea(base) || base; ordMove(u, p.x, p.y, 60); continue; }
    if (b) { ordAttack(u, b); continue; }
    if (home) { const p = sea(home) || home; ordMove(u, p.x, p.y, 60); continue; }
    if (FL.st === 'go' && FL.pt) { const lead = D(u, FL.pt) < D(c, FL.pt) - 170; if (lead) { ordMove(u, u.x, u.y, 60); continue; } ordMove(u, FL.pt.x, FL.pt.y, 50); continue; }
    const p = sea(base) || base; ordMove(u, p.x, p.y, 130);
  }
  // наводчик: дрон висит между эскадрой и целью
  const dr = FL.st === 'go' && FL.pt ? myU.filter((u) => u.type === 'recon_drone').sort((p, q) => D(p, c) - D(q, c))[0] : null; FL.dr = dr ? dr.id : 0; if (dr) { const g = FL.tgt || FL.pt, q = toward(g, c, Math.min(D(g, c), 380)); ordMove(dr, q.x, q.y, 50); }
}
function navy() {
  const N = fighters.filter((u) => u.type === 'submarine'); if (!N.length) return; const E = seaFoes(); const c = centroid(N);
  const thr = E.filter((e) => rng(e.type, 'sub') > 0 && (e.built ?? 1) >= 1);
  if (T - NV.t > 1.5 || !NV.tgt || !E.some((e) => e.id === NV.tgt)) {
    NV.t = T; let best = null, bs = -1; for (const e of E) { if (!A.reachable('sea', c.x, c.y, e.x, e.y) && !U[e.type].isBuilding) continue; const near = thr.filter((z) => D(z, e) < rng(z.type, 'sub') + 260); if (near.length && power(N, near) < 1.4) continue; const s = U[e.type].cost * (U[e.type].armed ? 1.5 : 1) / (D(e, c) / 48 + 15) * (NV.tgt === e.id ? 1.4 : 1) * (P.iu && ISL() && U[e.type].armed && D(e, HOME) < Math.max(700, rng(e.type, 'ground') + 260) ? P.iuH : 1); if (s > bs) { bs = s; best = e; } } NV.tgt = best ? best.id : null;
  }
  const e = E.find((q) => q.id === NV.tgt), go = N.length >= Math.min(3, (S.navyN || 1)) || (e && D(e, HOME) < (ISL() ? 1000 : 900));
  for (const u of N) {
    if (e && go) { let b = null, bs = 1e9; for (const z of E) if (A.get(z.id)) { const d = eff(u.x, u.y, z); if (d < 280 && d + z.hp * 0.05 < bs) { bs = d + z.hp * 0.05; b = z; } } if (b) ordAttack(u, b); else if (A.get(e.id)) ordAttack(u, e); else ordMove(u, e.x, e.y, 60); }
    else if (u.idle && S.ys) { const q = toward(S.ys, foe || HOME, 130); ordMove(u, q.x, q.y, 120); }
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
  for (let j = 0; j < _tlist.length; j++) { for (const [p, q] of [[i, j], [j, i]]) { const x = _tlist[p], y = _tlist[q]; let v = dps(x, y); if (_bal[p] && !U[y].isBuilding) v *= 0.55; if (x === 'bomber') v = v > 0 ? 62 : 0; _dt[p][q] = v; _rg[p][q] = rng(x, U[y].layer); } }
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
const AIRU = new Set(['gunship', 'heavy_gunship', 'bomber', 'interceptor', 'submarine', 'missile_cruiser', 'battleship', 'frigate']);
const isLong = (t) => rng(t, 'ground') >= 400;
const newMA = () => ({ state: 'gather', since: 0, obj: null, fld: null, fldT: -99, main: new Set(), evalT: -9, ok: 0, q: {}, wq: {}, home: null, homeT: -99, siege: false, wave: new Set(), last: -999 });
const MAS = [newMA()]; let MA = MAS[0]; // MAS[0] — главные силы, остальные — самостоятельные ударные группы
const valOf = (l) => { let s = 0; for (const u of l) s += U[u.type].cost * (u.hp / U[u.type].hp); return s; };
/** Недавно отвергнутые цели (не по силам): какое-то время на них не смотрим. */
const NO = [];
function objective(F, many) { // что ломать следующим
  const c = centroid(F), slow = 36; let best = null, bs = -1e9; const all = many ? [] : null, no = P.oe && LG() ? NO.filter((z) => T - z.t < P.oeB) : [];
  const stat = known.filter((k) => k.built >= 1 && rng(k.type, 'ground') > 0), mobs = !GB(P.g6) ? [] : [...mem.values()].filter((r) => !r.gone && T - r.seen < 60 && U[r.type].armed && rng(r.type, 'ground') > 0);
  for (const k of known) {
    const d = U[k.type]; let w = d.cost; if (k.type.includes('factory')) w *= 1.5; else if (k.type === 'hq') w *= 1.1; else if (isEx(k.type)) w *= 1.2; if (d.armed && k.type !== 'hq') w *= 0.8;
    if (P.rc && LG()) { const dh = D(k, HOME); if (dh < P.rcR) { const z = clamp(1.4 - dh / P.rcR, 0, 1); w += isEx(k.type) ? P.rcW * z : d.armed ? P.rcW * 0.35 * z : 0; } }
    let kd = 0; const tr = D(k, c) / slow; let def = 0; for (const s of stat) if (D(s, k) < 330) def += U[s.type].cost; for (const r of mobs) if (D(r, k) < 650) def += U[r.type].cost * (P.objM / 0.012);
    let s = (w + 150) / (tr + 25 + def * 0.012) * (MA.obj && MA.obj.id === k.id ? 1.25 : 1); for (const m of MAS) if (m !== MA && m.obj && m.state === 'attack' && D(m.obj, k) < 450) s *= 0.4; for (const z of no) if (D(z, k) < 450) { s *= 0.15; break; } if (all) all.push({ s, k }); if (s > bs) { bs = s; best = k; }
  }
  if (best && all) { all.sort((p, q) => q.s - p.s); const out = []; for (const { k } of all) { if (out.some((o) => D(o, k) < 480)) continue; out.push({ id: k.id, type: k.type, x: k.x, y: k.y }); if (out.length >= many) break; } return out; }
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
  if (RC()) { if (!GD.rp || T - (GD.rpT || -99) > 5) { GD.rpT = T; const q = toward(HOME, GD, Math.min(360, D(GD, HOME) * 0.5)); GD.rp = A.nearestPassable('land', q.x, q.y, 12) || q; } return GD.rp; }
  if (S.rally && T - S.rallyT < 15) return S.rally;
  S.rallyT = T; let p = null; if (LAND && foe) { const f = dijkstra('land', foe.x, foe.y, new Float32Array(GW * GH), 0, 260); p = follow(f, HOME.x, HOME.y + 80, Math.max(11, S.len > 3000 && S.myV > S.foeV * 0.8 ? Math.round(S.len * P.rlF / CELL) : 0)); }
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
    const c = centroid(C), cv = valOf(C), dh = D(c, HOME); if (foe && dh > 700 && dh > D(c, foe) * 0.9) continue;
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
const CL = new Map(); // юнит -> цель зачистки
function cleanState() { // враг разбит — войска расходятся по целям мелкими группами
  if (T - (S.clT || -9) < 1) return S.clean; S.clT = T; let fv = 0; for (const r of mem.values()) if (U[r.type].armed && T - r.seen < 100 && !r.gone) fv += U[r.type].cost * r.hp / U[r.type].hp;
  const mv = valOf(fighters); S.clean = S.clean ? mv > 2500 && fv < mv * 0.35 && (S.foeHQdead || S.foeV < mv * P.clF * 1.5) : mv > 4000 && fv < mv * 0.18 && (S.foeHQdead || S.foeV < mv * P.clF) && T > 200 && (S.foeSeen || S.foeHQdead || known.length > 0); if (!S.clean) CL.clear(); return S.clean;
}
function cleanup(F) { // возвращает тех, кто остался в общем строю
  const stat = known.filter(isStat), K = known.filter((k) => !stat.some((z) => z.id !== k.id && D(z, k) < rng(z.type, 'ground') + 70) && !(rng(k.type, 'ground') > 0 && k.built >= 1 && k.type !== 'hq'));
  for (const e of foeU) if (U[e.type].canBuild && U[e.type].layer === 'ground') K.push(e); if (S.hid) for (const r of mem.values()) if (U[r.type].canBuild && r.layer === 'ground' && !r.gone && r.seen < T && T - r.seen < 60) K.push(r);
  const byId = new Map(K.map((k) => [k.id, k])), got = new Map(), free = [];
  for (const u of F) { const id = CL.get(u.id), k = id != null && byId.get(id); if (k && dps(u.type, k.type) > 0) { got.set(id, (got.get(id) || 0) + dps(u.type, k.type)); } else { CL.delete(u.id); free.push(u); } }
  const thr = mob5(), c = F.length ? centroid(F) : HOME; K.sort((a, b) => D(a, c) - D(b, c));
  for (const k of K) {
    const need = k.hp / 22; let g = got.get(k.id) || 0; if (g >= need) continue; if (thr.filter((e) => D(e, k) < 450).reduce((q, e) => q + U[e.type].cost, 0) > 700) continue;
    const L = free.filter((u) => dps(u.type, k.type) > 0 && !isLong(u.type)).sort((a, b) => D(a, k) / U[a.type].speed - D(b, k) / U[b.type].speed); for (const u of L) { if (g >= need) break; if (D(u, k) > 3500) break; CL.set(u.id, k.id); free.splice(free.indexOf(u), 1); g += dps(u.type, k.type); }
  }
  for (const u of F) { const id = CL.get(u.id); if (id == null) continue; const k = byId.get(id); const n = foeU.filter((e) => dps(u.type, e.type) > 0 && eff(u.x, u.y, e) < rng(u.type, e.layer) + 20)[0]; if (n) ordAttack(u, n); else if (A.get(k.id)) ordAttack(u, k); else if (D(u, k) < 120) { ordMove(u, k.x, k.y, 20); } else ordMove(u, k.x, k.y, 40); }
  return free;
}
const mob5 = () => [...mem.values()].filter((r) => T - r.seen < 60 && !r.gone && U[r.type].armed && rng(r.type, 'ground') > 0);
function army() {
  let F = fighters.filter((u) => !RAID.has(u.type) && !AIRU.has(u.type)); if (!F.length || !foe) return; if (P.cl && cleanState()) { F = cleanup(F); if (!F.length) return; }
  const own = new Set(); for (let i = MAS.length - 1; i > 0; i--) { const m = MAS[i]; m.L = F.filter((u) => m.main.has(u.id)); if (!m.L.length || m.state !== 'attack') MAS.splice(i, 1); else for (const u of m.L) own.add(u.id); }
  MA = MAS[0]; armyStep(own.size ? F.filter((u) => !own.has(u.id)) : F, own);
  for (let i = 1; i < MAS.length; i++) if (MAS[i].L) { MA = MAS[i]; armyStep(MA.L, null); }
  MA = MAS[0];
}
/** Хватает ли группе своей ПВО против авиации врага. */
const aaOK = (Q) => !P.zaS || !((S.eAir || 0) > 2500) || ME.unitCount > ME.unitCap * 0.85 || Q.filter((u) => u.type === 'aa_vehicle').length >= Math.min(9, Math.ceil(S.eAir / P.zaS));
/** Чья это цель (в бою «каждый сам за себя»). */
function ownerAt(o) { const k = known.find((q) => q.id === o.id); if (k) return k.owner; let b = null, bd = 1e9; for (const p of A.enemyPlayers()) { const d = D(p.start, o); if (d < bd) { bd = d; b = p.id; } } return b; }
/** Проверка: осилит ли группа Q свою цель. */
const objList = (Q) => { const o = objective(Q, P.oeK); return Array.isArray(o) ? o : [o]; };
function canTake(Q, obj, mobAll, stat) {
  const qc = centroid(Q), arty = Q.filter((u) => isLong(u.type)).length, ns = stat.filter((s) => D(s, obj) < 420 && s.type !== 'hq'), dir = toward(obj, qc, 430);
  const own = S.ffa && P.ffA ? ownerAt(obj) : null, B = (own != null ? mobAll.filter((r) => { if (r.gone || T - r.seen > P.ffM) return false; const d = D(r, obj); return d < 520 || (r.owner === own && d < 1300); }) : S.len > 3000 && P.mobR ? mobAll.filter((r, i) => { const d = D(r, obj); return d < P.mobR * 0.65 || (d < P.mobR && i % 2 === 0); }) : mobAll).concat(arty >= 4 ? ns.filter((_, i) => i % 2 === 0) : ns);
  const r = simFight(Q, B.map((e) => ({ type: e.type, hp: U[e.type].isBuilding ? e.hp : U[e.type].hp, x: obj.x + clamp(e.x - obj.x, -220, 220), y: obj.y + clamp(e.y - obj.y, -220, 220) })), dir.x - qc.x, dir.y - qc.y);
  r.ok = (r.lb === 0 || r.b1 < r.b0 * 0.12) && (r.b0 < 1 || r.a1 > r.a0 * P.atk); return r;
}
/** Ход одной армии. Для ударных групп own === null: они не обороняют базу и не собирают подкрепления. */
/** Бой на многих на суше: крупная чужая армия идёт к базе — группы возвращаются и встречают её одним кулаком у дома. */
const GD = { t: -9, on: 0, v: 0, x: 0, y: 0, top: 0 };
const RC = () => !!P.hg && GD.on > 0 && T - GD.on < P.hgH;
function guard() {
  if (!P.hg || !LG() || !LAND || T - GD.t < 0.8) return; GD.t = T; const by = {};
  for (const r of mem.values()) { if (r.gone || T - r.seen > 60 || !U[r.type].armed || U[r.type].layer !== 'ground' || !rng(r.type, 'ground')) continue; (by[r.owner] ||= []).push(r); }
  const G = fighters.filter((u) => !RAID.has(u.type) && !AIRU.has(u.type)), tot = valOf(G), home = valOf(G.filter((u) => D(u, HOME) < 1000)), tv = ready.filter((q) => isTG(q.type) && D(q, HOME) < 900).reduce((q, v) => q + U[v.type].cost * v.hpFrac, 0);
  let top = 0, hit = null;
  for (const o in by) {
    const L = by[o]; let v = 0; for (const r of L) v += U[r.type].cost * r.hp / U[r.type].hp; if (v > top) top = v; if (v < P.hgA) continue;
    let b = null, bv = 0; for (let i = 0; i < L.length; i += Math.max(1, Math.floor(L.length / 14))) { let q = 0; for (const r of L) if (D(r, L[i]) < 520) q += U[r.type].cost; if (q > bv) { bv = q; b = L[i]; } }
    if (bv < P.hgA || bv < tot * P.hgF) continue;
    const C = L.filter((r) => D(r, b) < 520), c = centroid(C), dh = Math.max(1, D(c, HOME)); let vx = 0, vy = 0; for (const r of C) { vx += r.vx || 0; vy += r.vy || 0; }
    const to = (vx * (HOME.x - c.x) + vy * (HOME.y - c.y)) / dh / C.length; if (!(dh < P.hgN || (dh < P.hgR && to > P.hgS))) continue;
    if (home + tv * 0.6 > bv * P.hgK) continue; if (!hit || bv > hit.v) hit = { x: c.x, y: c.y, v: bv };
  }
  GD.top = top; if (hit) { if (!RC()) S.rallyT = -99; GD.on = T; GD.x = hit.x; GD.y = hit.y; GD.v = hit.v; }
}
function armyStep(F, own) {
  if (!F.length) return;
  const ids = new Set(F.map((u) => u.id)); for (const s of [MA.main, MA.wave]) for (const id of s) if (!ids.has(id)) s.delete(id);
  const rp = rallyPoint(); if (A.isVisible(foe.x, foe.y)) S.foeLook = T;
  const stat = known.filter(isStat);
  const mobAll = [...mem.values()].filter((r) => U[r.type].armed && rng(r.type, 'ground') > 0), mob = mobAll.filter((r) => T - r.seen < 75 && !r.gone);
  const used = own ? defend(F, MA.state === 'attack' ? MA.main : new Set()) : new Set();
  const nearOf = (G, c, R) => mob.filter((r) => T - r.seen < 6 && r.layer !== 'air' && (D(r, c) < R || G.some((u) => D(u, r) < rng(r.type, 'ground') + 110)));
  if (MA.state === 'gather') {
    const G = F.filter((u) => !used.has(u.id)); if (!G.length) return;
    const c = centroid(G), near = nearOf(G, c, 700);
    if (near.length) {
      const eng = judge(MA.gst ||= { bad: 0 }, G, near, stat.filter((s) => D(s, c) < 1000), ready.filter((b) => rng(b.type, 'ground') > 0 && D(b, c) < 420));
      if (eng) { const ac = new Set(); fight(G, foes.filter((e) => D(e, c) < 900), true, ac, null, { x: rp.x, y: rp.y, R: 620 }); formUp(G.filter((u) => !ac.has(u.id)), rp); return; }
      if (near.some((e) => G.some((u) => D(u, e) < rng(e.type, 'ground') + 100))) { for (const u of G) ordMove(u, HOME.x + (u.id % 5 - 2) * 40, HOME.y + 90 + (u.id % 3) * 30, 70); return; }
    }
    if (T - MA.evalT > 1 && !RC()) {
      MA.evalT = T; const Q = G.filter((u) => D(u, rp) < 520), v = valOf(Q);
      if (v >= (!GB(P.g4) ? P.mv : Math.max(P.mv, Math.min(14000, (T - 60) * P.mvB)))) {
        const oe = P.oe && LG(), cand = oe ? objList(Q) : null, obj = oe ? cand[(MA.ci = ((MA.ci || 0) + 1) % cand.length)] : objective(Q), r = canTake(Q, obj, mobAll, stat);
        S.dec = [Math.round(v), Math.round(r.b0), +(r.a1 / r.a0).toFixed(2), r.lb];
        const intel = (P.rc && LG() && D(obj, HOME) < P.rcR) || (S.ffa && P.ffA && (v > Math.min(6000, (T - 60) * 10) || D(obj, foe) > 900)) || T - (S.foeLook || -999) < 60 || v > (T - 60) * 22 || (S.len > 3000 && P.mobR && v > Math.min(6000, (T - 60) * 12) && D(obj, foe) > 900);
        if (intel && r.ok && aaOK(Q) || ME.unitCount > ME.unitCap * 0.85) { MA.state = 'attack'; MA.since = T; MA.obj = obj; MA.main = new Set(Q.map((u) => u.id)); MA.fldT = -99; MA.objT = T; MA.st = { bad: 0 }; MA.q = {}; MA.wq = {}; MA.no = 0; MA.back = false; }
      }
    }
    formUp(G, rp);
    return;
  }
  // ===== атака
  const mainU = F.filter((u) => MA.main.has(u.id) && !used.has(u.id)), waveU = F.filter((u) => MA.wave.has(u.id) && !used.has(u.id)), res = F.filter((u) => !MA.main.has(u.id) && !MA.wave.has(u.id) && !used.has(u.id));
  if (!mainU.length) { if (!F.some((u) => MA.main.has(u.id))) { MA.state = 'gather'; MA.since = T; MA.wave.clear(); } return; }
  const mc = MA.mc = centroid(mainU);
  if (res.length && P.sq && own && !(P.hg && LG() && LAND && (RC() || valOf(F) < P.hgQ * GD.top)) && MAS.length < P.sqN && valOf(mainU) + valOf(waveU) > P.sqM && D(mc, rp) >= 600 && T - (S.sqT || -9) > 2) {
    S.sqT = T; const G = res.filter((u) => D(u, rp) < 420);
    if (valOf(G) >= P.sqV && aaOK(G)) { const m = newMA(), keep = MA; MA = m; const o = objective(G); MA = keep; if (canTake(G, o, mobAll, stat).ok || ME.unitCount > ME.unitCap * 0.85) { Object.assign(m, { state: 'attack', since: T, obj: o, objT: T, st: { bad: 0 }, main: new Set(G.map((u) => u.id)) }); m.L = null; MAS.push(m); } }
  }
  if (res.length) {
    if (P.sq && own && D(mc, rp) >= 600 && valOf(mainU) + valOf(waveU) > P.sqM) { for (const u of res) if (!MAS.some((m) => m !== MA && m.main.has(u.id))) ordMove(u, rp.x, rp.y, 110, true); }
    else if (D(mc, rp) < 600) for (const u of res) MA.wave.add(u.id);
    else { const G = res.filter((u) => D(u, rp) < 260); if (G.length >= P.wave && (!waveU.length || waveU.every((u) => D(u, rp) > 500)) && valOf(G) > (!GB(P.g5) ? Math.min(2500, valOf(mainU) * 0.2) : clamp(valOf(mainU) * P.wvB, 2000, 7000))) for (const u of G) MA.wave.add(u.id); for (const u of res) if (!MA.wave.has(u.id)) ordMove(u, rp.x, rp.y, 110, true); }
  }
  if (!MA.obj || (MA.obj.id && !known.some((k) => k.id === MA.obj.id)) || (!MA.obj.id && (known.length || A.isVisible(MA.obj.x, MA.obj.y))) || T - (MA.objT || 0) > 8) { const o = objective(mainU); MA.objT = T; if (!MA.obj || o.id !== MA.obj.id || D(o, MA.obj) > 40) { MA.obj = o; MA.fldT = -99; } }
  if (P.oe && LG() && T - (MA.ckT || -9) > 2) {
    MA.ckT = T; const can = (o) => { const r = canTake(mainU, o, mobAll, stat); return r.b0 < 1 || ((r.lb === 0 || r.b1 < r.b0 * 0.25) && r.a1 > r.a0 * P.oeA); };
    if (can(MA.obj)) { MA.no = 0; MA.back = false; } else if ((MA.no = (MA.no || 0) + 1) >= 3) {
      NO.push({ x: MA.obj.x, y: MA.obj.y, t: T }); while (NO.length && T - NO[0].t > P.oeB) NO.shift(); const f = objList(mainU).slice(0, 4).find((o) => D(o, MA.obj) > 450 && D(o, mc) < 2600 && can(o));
      if (f) { MA.obj = f; MA.objT = T; MA.fldT = -99; MA.no = 0; MA.back = false; } else { MA.back = true; S.bk = (S.bk || 0) + 1; }
    }
  }
  if (T - MA.fldT > 2.5) { MA.fldT = T; MA.dang = dangerGrid('light_tank', stat, 26); MA.fld = dijkstra('land', MA.obj.x, MA.obj.y, MA.dang, 0.12, 240); }
  const obj = MA.obj, fld = MA.fld, dang = MA.dang;
  // --- волны подкреплений: своя группа со своим якорем
  if (!MA.q.an) setAnchor(MA.q, mainU); const an = MA.q.an;
  const WU = []; for (const u of waveU) { if (D(u, an) < 330) { MA.wave.delete(u.id); MA.main.add(u.id); } else WU.push(u); }
  if (WU.length) {
    const wc = centroid(WU), wn = nearOf(WU, wc, 420); let wa = null, eng = false;
    if (wn.length) { eng = judge(MA.wst ||= { bad: 0 }, WU, wn, stat.filter((s) => D(s, wc) < 700), null); if (eng) { wa = new Set(); fight(WU, foes.filter((e) => D(e, wc) < 700), true, wa, null, { x: wc.x, y: wc.y, R: 450 }); } }
    const cl = WU.filter((u) => D(u, an) < 700); if (cl.length === WU.length) { for (const u of WU) if (!wa || !wa.has(u.id)) ordMove(u, an.x, an.y, 60); } else march(MA.wq, WU, fld, dang, wa, eng);
  } else MA.wq = {};
  // --- бой основной группы
  const st = (MA.st ||= { bad: 0 }), near = nearOf(mainU, mc, 620), statN = stat.filter((s) => D(s, mc) < 900 || mainU.some((u) => D(u, s) < rng(s.type, 'ground') + 60));
  const eng = judge(st, mainU, near, statN, null);
  if (T - (MA.simT || 0) > 0.6) {
    MA.simT = T; const loc = stat.filter((s) => D(s, obj) < 300 || mainU.some((u) => D(u, s) < rng(s.type, 'ground') + 100));
    const r = MA.full = simFight(mainU, near.concat(loc)); const siegeN = mainU.filter((u) => isLong(u.type)).length, tough = loc.some((s) => s.type !== 'hq'), hi = tough && siegeN >= 2 ? P.asl : 0.62; MA.assault = (MA.q.fr ?? 1) >= (MA.assault ? 0.5 : 0.8) && (r.b0 > 0 ? r.a1 > r.a0 * (MA.assault ? hi - 0.17 : hi) && r.lossB > r.lossA * (MA.assault ? 0.9 : 1.4) : true);
  }
  if (near.length && eng) { const acted = new Set(); fight(mainU, foes.filter((e) => D(e, mc) < 900), true, acted, MA.assault ? null : dang, { x: an.x, y: an.y, R: 600, f: 400 }); march(MA.q, mainU, fld, MA.assault ? null : dang, acted, near.some((e) => D(e, an) < 420)); return; }
  if ((MA.back || (RC() && D(mc, HOME) > 650)) && T - MA.since > 6 || near.length && near.some((e) => mainU.some((u) => D(u, e) < rng(e.type, 'ground') + 80))) { // бой невыгоден — отойти строем
    const hf = dijkstraHome(), p = follow(hf, an.x, an.y, 5); if (p && p.n && T - (MA.rtT || 0) > 1) { MA.rtT = T; MA.q.an = { x: p.x, y: p.y }; } formation(MA.q, mainU, null);
    MA.wd = (MA.wd || 0) + 1; if (D(MA.q.an, rp) < 350) { MA.state = 'gather'; MA.since = T; MA.main.clear(); MA.wave.clear(); }
    return;
  }
  if (valOf(mainU) < 700 && known.some(isStat)) { MA.state = 'gather'; MA.main.clear(); MA.wave.clear(); return; }
  const acted = new Set(), tg = foes.filter((e) => D(e, an) < 760 || mainU.some((u) => eff(u.x, u.y, e) < rng(u.type, e.layer) + 60));
  if (tg.length) fight(mainU, tg, false, acted, MA.assault ? null : dang, { x: an.x, y: an.y, R: 600, f: MA.assault ? 420 : 300 });
  const hold = MA.assault ? tg.some((e) => e.isBuilding && acted.size > mainU.length * 0.5 && D(e, an) < 300) : false;
  march(MA.q, mainU, fld, MA.assault ? null : dang, acted, hold);
}
const cellOf = (x, y) => clamp(Math.floor(y / CELL), 0, GH - 1) * GW + clamp(Math.floor(x / CELL), 0, GW - 1);
function setAnchor(Q, L) { // якорь — центр самого ценного скопления
  let best = null, bv = -1; for (const u of L) { let v = 0; for (const w of L) if (D(u, w) < 260) v += U[w.type].cost; if (v > bv) { bv = v; best = u; } }
  const c = centroid(L.filter((w) => D(best, w) < 260)), p = A.passable('land', c.x, c.y) ? c : A.nearestPassable('land', c.x, c.y, 6) || best; Q.an = { x: p.x, y: p.y };
}
function dirOf(Q) { return Q.dir || (Q.dir = foe ? toward({ x: 0, y: 0 }, { x: foe.x - Q.an.x, y: foe.y - Q.an.y }, 1) : { x: 1, y: 0 }); }
/** Места в строю: танки впереди якоря, ПВО в середине, дальнобойные сзади. */
function formation(Q, L, acted, tol = 34) {
  const d = dirOf(Q), nx = -d.y, ny = d.x, g = [[], [], []]; for (const u of L.slice().sort((p, q) => p.id - q.id)) g[isLong(u.type) ? 2 : u.type === 'aa_vehicle' ? 1 : 0].push(u);
  const base = [55, -45, -105], sl = Q.sl = new Map(); for (let k = 0; k < 3; k++) { const n = g[k].length; if (!n) continue; const nc = Math.max(3, Math.ceil(Math.sqrt(n * 2.4)));
    g[k].forEach((u, i) => { const row = Math.floor(i / nc), m = Math.min(nc, n - row * nc), col = i % nc - (m - 1) / 2, al = base[k] - row * 38, la = col * 42; let x = Q.an.x + d.x * al + nx * la, y = Q.an.y + d.y * al + ny * la;
      if (!A.passable('land', x, y)) { x = Q.an.x + (d.x * al + nx * la) * 0.45; y = Q.an.y + (d.y * al + ny * la) * 0.45; if (!A.passable('land', x, y)) { x = Q.an.x; y = Q.an.y; } } sl.set(u.id, { x, y }); if (acted && acted.has(u.id)) return; ordMove(u, x, y, D(u, Q.an) > 400 ? 90 : tol); }); }
}
/** Движение группы по полю направлений: якорь идёт вперёд, только когда группа собрана. */
function march(Q, L, fld, dang, acted, hold) {
  const tot = valOf(L), R = 185 + 15 * Math.sqrt(L.length); let near = Q.an ? L.filter((u) => D(u, Q.an) < R + 60) : []; if (!Q.an || valOf(near) < tot * 0.3) { setAnchor(Q, L); near = L.filter((u) => D(u, Q.an) < R); Q.sl = null; }
  const tl = 85 + 6 * Math.sqrt(L.length); Q.fr = valOf(Q.sl ? L.filter((u) => { const q = Q.sl.get(u.id); return q ? D(u, q) < tl || (isLong(u.type) && D(u, Q.an) < 190) : D(u, Q.an) < R; }) : near) / tot; Q.stop = false;
  if (dang && dang[cellOf(Q.an.x, Q.an.y)] > 0) { const p = follow(dijkstraHome(), Q.an.x, Q.an.y, 3); if (p && p.n) Q.an = { x: p.x, y: p.y }; }
  else if (!hold && Q.fr >= P.coh) { const p = follow(fld, Q.an.x, Q.an.y, 2, dang); if (p && p.n) { const l = D(Q.an, p) || 1, o = dirOf(Q), nx = (p.x - Q.an.x) / l, ny = (p.y - Q.an.y) / l, x = o.x * 0.5 + nx * 0.5, y = o.y * 0.5 + ny * 0.5, m = hyp(x, y) || 1; Q.dir = { x: x / m, y: y / m }; Q.an = { x: p.x, y: p.y }; } else Q.stop = true; }
  formation(Q, L, acted);
}
const FM = { t: -9, n: 0, m: new Map() };
function formUp(G, rp) { // разреженное построение: танки впереди, дальнобойные и ПВО сзади
  if (T - FM.t > 4 || Math.abs(G.length - FM.n) > 5) {
    FM.t = T; FM.n = G.length; const f = RC() ? toward({ x: 0, y: 0 }, { x: GD.x - HOME.x, y: GD.y - HOME.y }, 1) : foe ? toward({ x: 0, y: 0 }, { x: foe.x - HOME.x, y: foe.y - HOME.y }, 1) : { x: 1, y: 0 }, sl = [];
    for (let i = 0, k = 0; sl.length < G.length && k < G.length * 4 + 60; k++) { const a = k * 2.399963, r = P.sp * 0.564 * Math.sqrt(k + 0.5), x = rp.x + Math.cos(a) * r, y = rp.y + Math.sin(a) * r; if (x < 20 || y < 20 || x > W - 20 || y > H - 20 || !A.passable('land', x, y)) continue; sl.push({ x, y, f: x * f.x + y * f.y }); i++; }
    sl.sort((p, q) => q.f - p.f); const rk = (u) => (isLong(u.type) ? 2 : u.type === 'aa_vehicle' ? 1 : 0), L = G.slice().sort((p, q) => rk(p) - rk(q) || p.id - q.id); FM.m.clear(); L.forEach((u, i) => { if (sl[i]) FM.m.set(u.id, sl[i]); });
  }
  for (const u of G) { const q = FM.m.get(u.id) || rp; ordMove(u, q.x, q.y, 45, true); }
}
function dijkstraHome() { if (T - MA.homeT > 6) { MA.homeT = T; const rp = rallyPoint(); MA.home = dijkstra('land', rp.x, rp.y, MA.dang || new Float32Array(GW * GH), 0.12); } return MA.home; }
/** Бой: распределение целей. acted — кому выдан приказ; dang — сетка опасности, в которую нельзя заходить (null — можно). */
function fight(F, E, home, acted, dang, lim) {
  if (lim) E = E.filter((e) => D(e, lim) < lim.R || (e.isBuilding && D(e, lim) < lim.R + 150));
  const alloc = {}, inD = (x, y) => dang && dang[clamp(Math.floor(y / CELL), 0, GH - 1) * GW + clamp(Math.floor(x / CELL), 0, GW - 1)] > 0;
  for (const u of F) {
    let best = null, bs = 0; const long = isLong(u.type), mr = minRng(u.type), uD = inD(u.x, u.y); if (uD && !long && lim) continue;
    for (const e of E) {
      const dp = dps(u.type, e.type); if (dp <= 0) continue; const r = rng(u.type, e.layer);
      const d = eff(u.x, u.y, e), need = Math.max(0, d - r * 0.95); if (lim && lim.f && !long && need > 0 && D(e, lim) > lim.f) continue;
      if (need > (long ? 90 : lim ? 260 : home ? 700 : 240)) continue;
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
    else if (home && !lim && E.length) { const e = E[0]; ordMove(u, e.x, e.y, 80, true); }
  }
}

// ------------------------------------------------------------------ РАЗВЕДКА
const scoutPlan = new Map();
function scout() {
  const R = myU.filter((u) => (u.type === 'recon_drone' || u.type === 'air_scout') && !(FL.dr && FL.dr === u.id)); if (!R.length || !foe) return;
  for (const id of scoutPlan.keys()) if (!R.some((u) => u.id === id)) scoutPlan.delete(id);
  const thr = threats('air', 40); S.hid = 0; if (P.sw && S.ffa && T > 400) for (const p of A.enemyPlayers()) if (!known.some((q) => q.owner === p.id)) S.hid++;
  const grid = []; if (S.hid) { const st = 460; for (let x = 60; x < W + st; x += st) for (let y = 60; y < H + st; y += st) grid.push({ x: Math.min(x, W - 60), y: Math.min(y, H - 60), w: 0.9 }); for (const r of mem.values()) if (U[r.type].canBuild && !r.gone && T - r.seen < 140) grid.push({ x: r.x, y: r.y, w: 4 }); }
  R.forEach((u, k) => {
    let p = scoutPlan.get(u.id);
    if (p && T - p.t < 2.5 && D(u, p) > 60) return;
    const dang = dangerGrid('recon_drone', thr, 40); const f = dijkstra('air', u.x, u.y, dang, 1.5);
    const pts = []; for (const e of A.enemyPlayers()) pts.push({ x: e.start.x, y: e.start.y, w: 1.6 });
    for (const q of S.pools || []) if (q.state !== 'mine' && q.state !== 'ally') pts.push({ x: q.x, y: q.y, w: foe && D(q, foe) < D(q, HOME) ? 1 : 0.5 });
    if (MA.state === 'attack' && MA.obj) pts.push({ x: MA.obj.x, y: MA.obj.y, w: 3 }); if (S.hid) for (const q of grid) pts.push(q);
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
  if (!S.opened) { economy(); proxy(); return; }
  proxy();
  if (LG() && T > P.lgT) { crew(); ammo(); if (P.fl3) { S.eW = economy(); production(); } else if (S.armyFirst) { BG.lock = production() && CR < 400; economy(); BG.lock = false; } else if (!economy() || CR > 400) production(); ferry(); return; }
  if (S.armyFirst) { if (production() && CR < 400) S.eHold = true; else { S.eHold = false; economy(); } if (S.eHold) builderSafety(); }
  else if (!economy() || CR > 400) production();
  ferry();
}
// ------------------------------------------------------------------ БЕЗОПАСНОСТЬ СТРОИТЕЛЕЙ в бою «каждый сам за себя»
const SB = { dead: [], go: new Map() }, SAFE = () => !!P.fs && LG();
/** Подвижные враги, которые достают точку q или вот-вот подойдут; pad — запас на подход. */
function menace(q, pad, age = 14) {
  const out = []; for (const r of mem.values()) {
    if (r.gone || T - r.seen > age) continue; const R = rng(r.type, 'ground'); if (!R) continue; const d = hyp(r.x - q.x, r.y - q.y); if (d > R + pad + 420) continue;
    const k = Math.min(5, T - r.seen + 3), d2 = hyp(r.x + (r.vx || 0) * k - q.x, r.y + (r.vy || 0) * k - q.y); if (d < R + 50 || (d < R + pad && d2 < d - 12) || d2 < R + 20) out.push(r);
  } return out;
}
/** Хватает ли у точки наших войск и турелей против этих врагов. */
function backed(q, E, k = 1.1) { return power(fighters.filter((f) => rng(f.type, 'ground') > 0 && D(f, q) < 320).concat(ready.filter((t) => (isTG(t.type) || t.type === 'hq') && D(t, q) < rng(t.type, 'ground') + 20)), E) >= k; }
/** Можно ли посылать строителя в эту точку. */
function calm(q, pad = 240, k = 1.1) {
  if (!SAFE()) return true; const E = menace(q, pad, 25); if (E.length && !backed(q, E, k)) return false;
  if (D(q, HOME) < 300 || ready.some((t) => isTG(t.type) && D(t, q) < 200)) return true; for (const h of SB.dead) if (T - h.t < P.fsH && hyp(h.x - q.x, h.y - q.y) < 420) return ready.some((r) => r.type === 'radar' && D(r, q) < 620) || !!E.length;
  return true;
}
/** Место, куда строителям нельзя: его обстреливают или там только что гибли свои. */
const hotSpot = (q) => { if (!(P.sh && LAND && LG())) return false; if (shelled(q) >= P.sh) return true; let n = 0; for (const h of SB.dead) if (T - h.t < 30 && hyp(h.x - q.x, h.y - q.y) < 260) n++; return n >= P.dh; };
/** Быстрые рейдеры у дороги от b к q: пешком от них не уйти. */
function raidWay(b, q) { if (!(P.fz && LAND && LG())) return true; if (S.rwT !== T) { S.rwT = T; S.rw = mobG(P.fzA).filter((e) => U[e.type].speed > 60 && D(e, HOME) < 1800); } if (!S.rw.length || ready.some((t) => isTG(t.type) && D(t, q) < 170)) return true; const dx = q.x - b.x, dy = q.y - b.y, L = dx * dx + dy * dy || 1; for (const e of S.rw) { const k = clamp(((e.x - b.x) * dx + (e.y - b.y) * dy) / L, 0, 1); if (hyp(b.x + dx * k - e.x, b.y + dy * k - e.y) < P.fzD) return false; } return true; }
/** Безопасна ли дорога (по прямой). */
function calmWay(b, q) { if (!SAFE()) return true; const d = D(b, q), n = Math.min(8, Math.floor(d / 130)); for (let i = 1; i <= n; i++) { const p = toward(b, q, d * i / (n + 1)), E = menace(p, 40, 12); if (E.length && !backed(p, E)) return false; } return true; }
function fleeL(b) {
  const E = menace(b, P.fsP), tur = known.filter((k) => k.built >= 1 && rng(k.type, 'ground') > 0 && D(k, b) < rng(k.type, 'ground') + 25); if (!E.length && !tur.length) { SB.go.delete(b.id); return false; }
  const th = E.concat(tur); let dg = 0; for (const e of th) if (D(e, b) < rng(e.type, 'ground') + 40) dg += dps(e.type, 'builder');
  const w = b.workTarget ? A.get(b.workTarget) : null; if (w && w.mine && w.built < 1) { const tl = (1 - w.built) * U[w.type].buildTime / Math.max(1, builders.filter((q) => q.workTarget === w.id).length); if (tl < 5 && dg * tl < b.hp - 60) return false; }
  if (w && dg <= 20 && E.length <= 1 && b.hp > 190) return false; if (backed(b, th, w && (isTG(w.type) || w.type === 'hq') ? 0.7 : 1.1)) return false;
  const wide = menace(b, 420, 20).concat(tur), c = centroid(th), risk = (x, y) => { const d = hyp(x - b.x, y - b.y), L = Math.min(d, 450); let r = 0; for (let i = 1; i <= 5; i++) { const px = b.x + (x - b.x) / Math.max(1, d) * L * i / 5, py = b.y + (y - b.y) / Math.max(1, d) * L * i / 5, tt = L * i / 5 / 42; for (const e of wide) { const m = U[e.type].isBuilding ? 0 : Math.min(tt, 5), ex = e.x + (e.vx || 0) * m, ey = e.y + (e.vy || 0) * m, de = hyp(ex - px, ey - py) - rng(e.type, 'ground'); if (de < 160) r += dps(e.type, 'builder') * (de < 10 ? 1 : 0.6 * (1 - de / 160)) * L / 210; } } return r; };
  const fz = P.fz && LAND && LG(), fast = fz && E.some((e) => U[e.type].speed > 60), keep = fz ? SB.go.get(b.id) : null; if (keep && keep.h && T - keep.t0 < 9 && hyp(b.x - keep.x, b.y - keep.y) > 45) { ordMove(b, keep.x, keep.y, 40); job.delete(b.id); return true; }
  let best = null, bs = -1e9, sh = false; const last = SB.go.get(b.id), test = (x, y, bonus) => { if (x < 30 || y < 30 || x > W - 30 || y > H - 30 || !A.passable('land', x, y)) return; const q = { x, y }, d = D(b, q); let v = bonus - risk(x, y) / 32 - d / 600 - D(q, HOME) / 2600; if (last && T - last.t < 3 && hyp(last.x - x, last.y - y) < 60) v += 1; if (v > bs) { bs = v; best = q; } };
  for (const t of ready) if (isTG(t.type) && D(t, b) < 900) { const q = toward(t, c, -45); test(q.x, q.y, backed(t, th, 0.9) ? 2.5 : 0.4); } const h = homePt(); test(h.x, h.y, backed(h, th, 0.9) ? 2 : 0.3); sh = !!best && hyp(best.x - b.x, best.y - b.y) < 900; if (last && T - last.t < 3) test(last.x, last.y, 0);
  if (!(fast && sh)) for (let k = 0; k < 12; k++) for (const r of [230, 430]) test(b.x + Math.cos(k * 0.5236) * r, b.y + Math.sin(k * 0.5236) * r, 0);
  if (!best) return false; if (!last || hyp(last.x - best.x, last.y - best.y) > 60) SB.go.set(b.id, { x: best.x, y: best.y, t: T, t0: T, h: fast && sh }); ordMove(b, best.x, best.y, 40); job.delete(b.id); for (const [id, q] of claims) if (q.b === b.id) claims.delete(id); return true;
}
/** Начало боя: первая турель у штаба и первый завод строятся вне очереди и сообща — даже под набегом. */
function core() {
  const drop = (keep) => { for (const [id, j] of job) if (j.kind === 'core' && j.type !== keep) job.delete(id); }; if (!P.co || !LG() || !LAND || T > 330) return drop();
  const near = (v, r = 380) => D(v, HOME) < r, rv = mobG(15).filter((e) => near(e, 1100)).reduce((q, e) => q + U[e.type].cost, 0), tUp = ready.some((t) => isTG(t.type) && near(t)), fUp = ready.some((f) => f.type.startsWith('land_factory'));
  const best = (f) => sites.filter(f).sort((p, q) => q.built - p.built)[0]; let type = null, site = null, n = 0; S.rv = rv; if (rv > 0) S.rvT = T;
  if (!tUp && (T >= P.coT || rv > 0)) { type = TG; site = best((s) => isTG(s.type) && near(s)); n = rv > 0 ? 3 : 1; } else if (P.ho2 && rv > 0 && T < P.hoT && INC < P.hoI && ready.filter((t) => isTG(t.type) && near(t)).length < 1 + P.ho2) { type = TG; site = best((s) => isTG(s.type) && near(s)); n = 2; } else if (!fUp && (P.ho ? T >= P.hoT || INC >= P.hoI && (T >= P.coF || rv > 0) : T >= P.coF || rv > 0)) { type = 'land_factory'; site = best((s) => s.type === 'land_factory' && near(s, 520)); n = rv > 0 || T > 80 ? 3 : builders.length > 4 ? 2 : 1; }
  drop(type); if (!type) return;
  const old = [...job.values()].find((j) => j.kind === 'core'); let at = site || (old && !myB.some((q) => D(q, old) < 8) ? old : null);
  if (!at) {
    if (type === TG) { let bs = -1; for (let k = 0; k < 16; k++) for (const r of [95, 125, 160]) { const p = A.snap(TG, HOME.x + Math.cos(k * 0.3927) * r, HOME.y + Math.sin(k * 0.3927) * r); if (!A.canPlace(TG, p.x, p.y) || A.map.poolsXY.some((q) => Math.abs(q.x - p.x) < 45 && Math.abs(q.y - p.y) < 45)) continue; let v = 1; for (const q of A.map.poolsXY) if (D(q, p) < 215) v++; for (const q of myB) if (q.type !== 'hq' && !isEx(q.type) && D(q, p) < 200) v++; v -= foe ? D(p, foe) / 3000 : 0; if (v > bs) { bs = v; at = p; } } }
    else { const t = ready.find((q) => isTG(q.type) && near(q)), c = t ? toward(HOME, t, 120) : HOME; at = spotNear('land_factory', c.x, c.y, 320); }
    if (!at) return;
  }
  let W1 = builders.filter((b) => { const j = job.get(b.id); return j && j.kind === 'core'; });
  if (W1.length < n) { const c = builders.filter((b) => { const j = job.get(b.id); if (j && (j.kind === 'core' || j.kind === 'conv' || j.kind === 'ferry' || j.kind === 'px') || b.hp < 80 || D(b, at) > 640 || !A.reachable(b.move, b.x, b.y, at.x, at.y + 40)) return false; const w = b.workTarget ? A.get(b.workTarget) : null; return !(w && w.mine && w.built < 1 && w.built > 0.4 && w.id !== (site && site.id)); }).sort((p, q) => D(p, at) - D(q, at)); for (const b of c.slice(0, n - W1.length)) { for (const [id, q] of claims) if (q.b === b.id) claims.delete(id); setJob(b, { kind: 'core', type, x: at.x, y: at.y, t: T }); W1.push(b); } }
  for (const b of W1) { const o = b.orders[0]; if (site) { if (b.workTarget !== site.id && !(o && o.type === 'assist' && o.target === site.id)) A.assist(b.id, site.id); } else if (!(o && o.type === 'build' && hyp(o.x - at.x, o.y - at.y) < 10)) { if (A.build(b.id, type, at.x, at.y)) { if (!S['co' + type]) { S['co' + type] = 1; spend('a', U[type].cost); } } } }
}
/** Радары: дают обзор 900 — строители видят врага заранее, артиллерия — цели. */
/** Нас недавно навещали рейдеры? */
const raided = () => LG() && LAND && T > 40 && T < 300 && ((S.rvT && T - S.rvT < 30) || SB.dead.some((z) => T - z.t < 45));
// Конвой: под набегом строители расширяются группой — сперва турель у месторождения, затем под ней добытчик
const CV = { p: null, tg: null, t: 0, wait: 0 };
function convoy() {
  const free = () => { for (const [id, j] of job) if (j.kind === 'conv') job.delete(id); CV.p = null; };
  if (!P.cv || !LG() || !LAND || T > P.cvE) { if (CV.p) free(); return; }
  const need = (p) => D(p, HOME) > 170 && D(p, HOME) < P.cvR && !ready.some((q) => isEx(q.type) && D(q, p) < 14) && !known.some((k) => D(k, p) < 14 || (k.built >= 1 && rng(k.type, 'ground') > 0 && D(k, p) < rng(k.type, 'ground') + 40));
  let crew = builders.filter((b) => { const j = job.get(b.id); return j && j.kind === 'conv'; });
  if (!CV.p) {
    if (crew.length) free(); if (!raided() || T < CV.wait || CR < P.cvC || builders.length < 3 || !ready.some((t) => isTG(t.type) && D(t, HOME) < 380)) return;
    const L = A.map.poolsXY.filter((p) => need(p) && !ready.some((t) => isTG(t.type) && D(t, p) < 150) && A.reachable('land', homePt().x, homePt().y, p.x, p.y)); let best = null, bs = 1e9;
    for (const p of L) { if (menace(p, 60, 12).reduce((q, e) => q + U[e.type].cost, 0) > 420) continue; const s = D(p, HOME) - Math.min(3, L.filter((q) => q !== p && D(q, p) < 260).length) * 90 - (sites.some((q) => isEx(q.type) && D(q, p) < 14) ? 120 : 0); if (s < bs) { bs = s; best = p; } }
    if (!best) return; let at = null, as = 1e9; for (let k = 0; k < 16; k++) for (const r of [66, 90]) { const q = A.snap(TG, best.x + Math.cos(k * 0.3927) * r, best.y + Math.sin(k * 0.3927) * r); if (!A.canPlace(TG, q.x, q.y) || A.map.poolsXY.some((z) => Math.abs(z.x - q.x) < 45 && Math.abs(z.y - q.y) < 45)) continue; let v = D(q, HOME) * 0.4; for (const z of L) if (z !== best && D(z, best) < 300) v += Math.max(0, D(z, q) - 150) * 0.5; if (v < as) { as = v; at = { x: q.x, y: q.y }; } }
    if (!at) return; CV.p = { x: best.x, y: best.y }; CV.tg = at; CV.t = T;
    const c = builders.filter((b) => { const j = job.get(b.id); if (j && (j.kind === 'core' || j.kind === 'ferry' || j.kind === 'px') || b.hp < 110 || D(b, at) > 1100) return false; const w = b.workTarget ? A.get(b.workTarget) : null; return !(w && w.mine && w.built < 1 && w.built > 0.5); }).sort((p, q) => D(p, at) - D(q, at)).slice(0, P.cvN);
    if (c.length < 2) { CV.p = null; CV.wait = T + 4; return; } for (const b of c) { for (const [id, q] of claims) if (q.b === b.id) claims.delete(id); setJob(b, { kind: 'conv', t: T }); } crew = c; spend('a', 350);
  }
  const tg = myB.find((q) => isTG(q.type) && D(q, CV.tg) < 12), up = tg && tg.built >= 1;
  if (!crew.length || (!up && (crew.length < 2 && !(tg && tg.built > 0.5) || T - CV.t > 45)) || T - CV.t > 90) { free(); CV.wait = T + 8; return; }
  if (!up) { for (const b of crew) { const o = b.orders[0]; if (tg) { if (b.workTarget !== tg.id && !(o && o.type === 'assist' && o.target === tg.id)) A.assist(b.id, tg.id); } else if (!(o && o.type === 'build' && hyp(o.x - CV.tg.x, o.y - CV.tg.y) < 12)) A.build(b.id, TG, CV.tg.x, CV.tg.y); } return; }
  if (!need(CV.p)) { const n = A.map.poolsXY.filter((p) => need(p) && D(p, CV.tg) < 235).sort((p, q) => D(p, CV.tg) - D(q, CV.tg))[0]; if (!n) { free(); CV.wait = T + 3; return; } CV.p = { x: n.x, y: n.y }; CV.t = Math.max(CV.t, T - 45); }
  const ex = sites.find((q) => isEx(q.type) && D(q, CV.p) < 14); for (const b of crew) { const o = b.orders[0]; if (ex) { if (b.workTarget !== ex.id && !(o && o.type === 'assist' && o.target === ex.id)) A.assist(b.id, ex.id); } else if (!(o && o.type === 'build' && hyp(o.x - CV.p.x, o.y - CV.p.y) < 14)) A.build(b.id, 'extractor', CV.p.x, CV.p.y); }
}
function radarSpot() {
  if (!P.rd || !LG() || T < P.rdT || INC < (P.io && ISL() ? P.ioG : P.rdI) || T - (SB.rt || -99) < 25) return null; const R = myB.filter((b) => b.type === 'radar').concat([...job.values()].filter((j) => j.kind === 'build' && j.type === 'radar')); if (sites.some((q) => q.type === 'radar') || R.length >= 1 + (T > 300 && INC > 100 ? 1 : 0) + (T > 540 && INC > 170 ? 1 : 0) + (INC > 350 ? 2 : 0)) return null;
  const cov = (q) => R.some((r) => D(r, q) < 720), V = myB.map((v) => ({ x: v.x, y: v.y, w: U[v.type].cost * (cov(v) ? 0.08 : 1) })).concat(S.pools.filter((p) => p.state !== 'mine' && D(p, HOME) < 1500).map((p) => ({ x: p.x, y: p.y, w: cov(p) ? 0 : 200 })));
  let best = null, bs = R.length ? 1800 : 0; for (const c of [HOME, ...ready.filter((v) => isEx(v.type) || isTG(v.type))]) { if (c !== HOME && !calm(c)) continue; let v = -D(c, HOME) * 1.2; for (const z of V) if (hyp(z.x - c.x, z.y - c.y) < 720) v += z.w; if (v > bs) { bs = v; best = c; } }
  if (!best) return null; const p = spotNear('radar', best.x, best.y, 260, 0, (x, y) => !A.map.poolsXY.some((z) => Math.abs(z.x - x) < 44 && Math.abs(z.y - y) < 44)); return p;
}
/** Сколько дальнобойных врагов достают до точки. */
const shelled = (q) => { let n = 0; for (const r of mem.values()) if (!r.gone && T - r.seen < 8 && isLong(r.type) && D(r, q) < rng(r.type, 'ground') + 20) n += r.type === 'mlrs' ? 1 : 0.6; return n; };
function builderSafety() { for (const b of builders) { const j = job.get(b.id); if (j && (j.kind === 'ferry' || j.kind === 'px' || j.kind === 'core' || j.kind === 'conv')) continue; flee(b); } }
/** Строителю грозит смерть? Бежать к ближайшей турели/войску/дому. true — бежит. */
function flee(b) {
  if (SAFE()) return fleeL(b);
  const dg = danger(b.x, b.y, 'ground', 30); if (dg <= 10) return false;
  const n = S.thr.filter((e) => D(e, b) < rng(e.type, 'ground') + 60 && !U[e.type].isBuilding); if (!n.length) return false;
  if (P.flee) {
    let tl = 6; if (b.workTarget) { const t = A.get(b.workTarget); if (t && t.mine && t.built < 1) tl = (1 - t.built) * U[t.type].buildTime / Math.max(1, builders.filter((q) => q.workTarget === t.id).length); }
    const others = builders.filter((q) => q !== b && D(q, b) < 200).length; if (dg <= P.fl1 && b.hp > (others ? 110 : 190)) return false; if (b.workTarget && dg * tl < b.hp - 50) return false;
  }
  if (power(fighters.filter((f) => D(f, b) < 260).concat(ready.filter((t) => isTG(t.type) && D(t, b) < 200)), n) >= 1.2) return false;
  const c = centroid(n), tg = ready.filter((t) => isTG(t.type) && D(t, b) < 700).sort((p, q) => D(p, b) - D(q, b))[0], safe = tg ? toward(tg, c, -40) : D(b, HOME) > 140 ? HOME : toward(c, HOME, D(c, HOME) + 120); ordMove(b, safe.x, safe.y, 40); job.delete(b.id); return true;
}
function pathLen() { const f = dijkstra('land', foe.x, foe.y, new Float32Array(GW * GH), 0, 200); return fdist(f, { x: HOME.x, y: HOME.y + 80 }) + 200; }
/** Назначить главного врага (в начале матча и когда предыдущий разбит). */
function setFoe(p) {
  const first = !foe; foe = { id: p.id, x: p.start.x, y: p.start.y }; LAND = A.reachable('land', HOME.x, HOME.y + 60, foe.x, foe.y + 60); S.len = LAND ? pathLen() : 1e5; Object.assign(P, ISL() ? RULES.isl : RULES.land);
  S.late = LAND && !!P.ld && S.len > P.ldL; S.lateGo = 0; S.drop = !S.late && !!P.drop && (!LAND || S.len > P.dropL); S.px = !!P.px && !S.late && (S.drop || S.len < P.pxL); if (S.ffa && (LAND || P.isl) && (P.ffP === 0 || (P.ffP === 1 && !first))) { S.px = false; S.drop = false; S.late = false; } if (first) return;
  S.foeHQdead = false; S.foeSeen = false; S.foeLook = undefined; S.rally = null; S.clean = false; CL.clear(); PX.sp = null; PX.f = null; PX.fT = -99; MA.homeT = -99; for (const m of MAS) { m.obj = null; m.fldT = -99; }
}
function init(api) {
  api.setInterval(6); A = api; U = api.units;
  const h = api.hq(); HOME = h ? { x: h.x, y: h.y } : { ...api.me.start };
  W = api.map.width; H = api.map.height; GW = Math.ceil(W / CELL); GH = Math.ceil(H / CELL);
  const ep = api.enemyPlayers(); S.ffa = ep.length > 1; if (ep.length) setFoe(ep.reduce((a, b) => (D(a.start, HOME) < D(b.start, HOME) ? a : b)));
}
function update(api) {
  sense(api);
  if (T - lastMacro >= 0.4 || T < 1) { lastMacro = T; macro(); }
  raid(); air(); navy(); fleet(); guard(); army(); scout(); pxFire(); if (LG() && T > 500) nukes();
}
return { init, update, name: BOT_NAME };
