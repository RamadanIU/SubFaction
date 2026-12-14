// Процедурная генерация карт: поле высот + почва, симметрия для честности, старты, месторождения,
// гарантия связности. Владелец: «Мир». Без DOM.
//
// Шкала высот e (в единицах клеток не привязана):
//   e < LV.deep  -> DEEP;  e < 0 -> SHALLOW;  e < LV.beach -> SAND (пляж);  e >= LV.rock -> ROCK;
//   иначе почва по полю s (0..1): s < sandT -> SAND, s > dirtT или e > foot -> DIRT, иначе GRASS.
import { T, PASS } from '../core/constants.js';
import { RNG } from '../core/util.js';
import { Perlin, smoothstep } from './noise.js';

export const LV = { deep: -0.2, beach: 0.045, rock: 0.62, land: 0.2 };

const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

export class Gen {
  /** sym: 'rot2' | 'rot4' | 'd4' | 'none'. rot4 и d4 — только для квадратных карт.
   *  d4 — четыре поворота и четыре отражения (8 образов, для 8 игроков); none — несимметричная карта. */
  constructor(w, h, seed, sym, theme = {}) {
    this.w = w; this.h = h; this.n = w * h; this.seed = seed >>> 0;
    this.sym = sym;
    this.rng = new RNG(this.seed ^ 0x5bd1e995);
    this.perlin = new Perlin(this.seed);
    this.e = new Float32Array(this.n);
    this.s = new Float32Array(this.n).fill(0.5);
    this.theme = { sandT: 0.18, dirtT: 0.72, foot: 0.5, baseSoil: 0.5, ...theme };
    this.starts = [];     // все старты (px-центры клеток в единицах клеток: u,v = центр клетки)
    this.startOrbits = []; // группы индексов стартов (орбиты симметрии)
    this.pools = [];      // [{u,v}] — углы клеток
    this.tiles = null;
  }

  // ---- Симметрия (в непрерывных координатах клеток: u ∈ [0,w], v ∈ [0,h]) ----
  images(u, v) {
    const W = this.w, H = this.h;
    if (this.sym === 'rot4') return [[u, v], [W - v, u], [W - u, H - v], [v, H - u]];
    if (this.sym === 'd4') return [[u, v], [W - v, u], [W - u, H - v], [v, H - u], [W - u, v], [u, H - v], [v, u], [W - v, H - u]];
    if (this.sym === 'none') return [[u, v]];
    if (this.sym === 'mirror') return [[u, v], [W - u, v]];
    return [[u, v], [W - u, H - v]];
  }
  // Представитель орбиты клетки (минимальный индекс)
  symmetrize(arr) {
    if (this.sym === 'none') return;
    const W = this.w;
    for (let y = 0; y < this.h; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x;
      let rep = i;
      for (const [u, v] of this.images(x + 0.5, y + 0.5)) {
        const j = Math.floor(v) * W + Math.floor(u);
        if (j < rep) rep = j;
      }
      if (rep !== i) arr[i] = arr[rep];
    }
  }
  // Симметричный шум: сумма шумов по образам точки
  sn(u, v, scale, oct = 3, off = 0) {
    const im = this.images(u, v);
    let s = 0;
    for (const [a, b] of im) s += this.perlin.fbm(a / scale + off * 13.7, b / scale - off * 7.3, oct);
    return s / Math.sqrt(im.length) * 1.25;
  }
  snRidged(u, v, scale, oct = 3, off = 0) {
    const r = 1 - Math.min(1, Math.abs(this.sn(u, v, scale, oct, off + 0.37)));
    return r * r;
  }
  forEach(fn) {
    for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) fn(y * this.w + x, x + 0.5, y + 0.5);
  }

  // ---- Поля расстояний до фигур (с учётом всех образов симметрии) ----
  /** Расстояние до ломаной (и всех её образов); за пределами maxR — Infinity */
  distPolyline(pts, maxR) {
    const d = new Float32Array(this.n).fill(Infinity);
    const W = this.w, H = this.h;
    const copies = [];
    for (let k = 0; k < this.images(0, 0).length; k++) copies.push(pts.map(([u, v]) => this.images(u, v)[k]));
    for (const poly of copies) {
      for (let s = 0; s < poly.length - 1; s++) {
        const [ax, ay] = poly[s], [bx, by] = poly[s + 1];
        const x0 = Math.max(0, Math.floor(Math.min(ax, bx) - maxR)), x1 = Math.min(W - 1, Math.ceil(Math.max(ax, bx) + maxR));
        const y0 = Math.max(0, Math.floor(Math.min(ay, by) - maxR)), y1 = Math.min(H - 1, Math.ceil(Math.max(ay, by) + maxR));
        const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy || 1e-9;
        for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
          const px = x + 0.5, py = y + 0.5;
          const t = clamp(((px - ax) * dx + (py - ay) * dy) / L2, 0, 1);
          const qx = ax + dx * t - px, qy = ay + dy * t - py;
          const dd = Math.sqrt(qx * qx + qy * qy);
          const i = y * W + x;
          if (dd < d[i]) d[i] = dd;
        }
      }
    }
    return d;
  }
  distPoint(u, v, maxR) { return this.distPolyline([[u, v], [u, v]], maxR); }

  /** Плавное «вдавливание/поднятие» высоты: e = op(e, profile(d)) */
  applyMin(d, profile) { for (let i = 0; i < this.n; i++) if (d[i] !== Infinity) this.e[i] = Math.min(this.e[i], profile(d[i], i)); }
  applyMax(d, profile) { for (let i = 0; i < this.n; i++) if (d[i] !== Infinity) this.e[i] = Math.max(this.e[i], profile(d[i], i)); }
  /** Смешивание к целевой высоте с весом k(d) */
  applyBlend(d, target, r0, r1, soil = null) {
    for (let i = 0; i < this.n; i++) {
      const dd = d[i];
      if (dd === Infinity || dd > r1) continue;
      const k = 1 - smoothstep(r0, r1, dd);
      this.e[i] = lerp(this.e[i], target, k);
      if (soil != null) this.s[i] = lerp(this.s[i], soil, k);
    }
  }

  blur(arr, passes = 1, amt = 0.5) {
    const W = this.w, H = this.h, tmp = new Float32Array(this.n);
    for (let p = 0; p < passes; p++) {
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        let s = 0, c = 0;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx, yy = y + dy;
          if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
          const wgt = (dx === 0 ? 2 : 1) * (dy === 0 ? 2 : 1);
          s += arr[yy * W + xx] * wgt; c += wgt;
        }
        tmp[y * W + x] = lerp(arr[y * W + x], s / c, amt);
      }
      arr.set(tmp);
    }
  }

  // ---- Старты и месторождения ----
  /** Добавить фундаментальный старт (u,v — центр клетки) и все его образы */
  /** level — высота площадки старта (по умолчанию LV.land; выше — база на плато) */
  addStart(u, v, level = LV.land) {
    u = Math.floor(u) + 0.5; v = Math.floor(v) + 0.5;
    const orbit = [];
    for (const [a, b] of this.images(u, v)) {
      if (this.starts.some((s) => Math.abs(s.u - a) < 0.01 && Math.abs(s.v - b) < 0.01)) continue;
      orbit.push(this.starts.length);
      this.starts.push({ u: a, v: b, level });
    }
    this.startOrbits.push(orbit);
    return orbit;
  }
  /** Добавить месторождение (угол клетки) со всеми образами. Возвращает false, если конфликт. */
  addPool(u, v, minSep = 5) {
    u = Math.round(u); v = Math.round(v);
    if (u < 3 || v < 3 || u > this.w - 3 || v > this.h - 3) return false;
    const imgs = [];
    for (const [a, b] of this.images(u, v)) {
      if (imgs.some(([x, y]) => x === a && y === b)) continue;
      imgs.push([a, b]);
    }
    // образы не должны налезать друг на друга (кроме точного совпадения — центр симметрии)
    for (let i = 0; i < imgs.length; i++) for (let j = i + 1; j < imgs.length; j++) {
      if (Math.hypot(imgs[i][0] - imgs[j][0], imgs[i][1] - imgs[j][1]) < minSep) return false;
    }
    for (const [a, b] of imgs) for (const p of this.pools) if (Math.hypot(p.u - a, p.v - b) < minSep) return false;
    for (const [a, b] of imgs) this.pools.push({ u: a, v: b });
    return true;
  }
  /** Стартовые месторождения: смещения в локальной системе (вперёд к центру карты, вбок) */
  /** toward — точка, куда смотрит «перёд» базы (по умолчанию центр карты); only — только для этих стартов */
  addStartPools(offsets = [[1.5, 6], [1.5, -6], [-5, 3], [-5, -3]], toward = null, only = null) {
    const fund = only || this.startOrbits.map((o) => this.starts[o[0]]);
    for (const s of fund) {
      let fx = (toward ? toward[0] : this.w / 2) - s.u, fy = (toward ? toward[1] : this.h / 2) - s.v;
      const L = Math.hypot(fx, fy) || 1; fx /= L; fy /= L;
      const gx = -fy, gy = fx;
      for (const [a, b] of offsets) {
        let u = s.u + fx * a + gx * b, v = s.v + fy * a + gy * b;
        u = clamp(u, 4, this.w - 4); v = clamp(v, 4, this.h - 4);
        this.addPool(u, v, 3.5);
      }
    }
  }
  /** Случайное раскидывание нейтральных месторождений (фундаментальные точки, затем образы) */
  scatterPools(count, { minStart = 13, minSep = 8, tries = 400, accept = null } = {}) {
    let placed = 0;
    for (let t = 0; t < tries && placed < count; t++) {
      const u = this.rng.range(5, this.w - 5), v = this.rng.range(5, this.h - 5);
      const i = Math.floor(v) * this.w + Math.floor(u);
      const e = this.e[i];
      if (e < LV.beach + 0.02 || e > LV.rock - 0.12) continue;
      if (this.starts.some((s) => Math.hypot(s.u - u, s.v - v) < minStart)) continue;
      if (accept && !accept(u, v, i)) continue;
      if (this.addPool(u, v, minSep)) placed++;
    }
    return placed;
  }

  /** Расплющить зоны стартов и месторождений (через образы) */
  flattenSites(startR0 = 6.5, startR1 = 10.5) {
    const soil = this.theme.baseSoil;
    for (const s of this.starts) {
      const d = this.distPointRaw(s.u, s.v, startR1 + 1);
      this.applyBlend(d, s.level ?? LV.land, startR0, startR1, soil);
    }
    for (const p of this.pools) {
      const d = this.distPointRaw(p.u, p.v, 4);
      for (let i = 0; i < this.n; i++) {
        const dd = d[i];
        if (dd === Infinity) continue;
        const k = 1 - smoothstep(1.6, 3.6, dd);
        if (k <= 0) continue;
        const target = clamp(this.e[i], 0.14, 0.42);
        this.e[i] = lerp(this.e[i], target, k);
      }
    }
  }
  // расстояние до одной точки без образов
  distPointRaw(u, v, maxR) {
    const d = new Float32Array(this.n).fill(Infinity);
    const x0 = Math.max(0, Math.floor(u - maxR)), x1 = Math.min(this.w - 1, Math.ceil(u + maxR));
    const y0 = Math.max(0, Math.floor(v - maxR)), y1 = Math.min(this.h - 1, Math.ceil(v + maxR));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) d[y * this.w + x] = Math.hypot(x + 0.5 - u, y + 0.5 - v);
    return d;
  }

  // ---- Классификация ----
  classify() {
    const { sandT, dirtT, foot } = this.theme;
    const tiles = new Uint8Array(this.n);
    for (let i = 0; i < this.n; i++) {
      const e = this.e[i], s = this.s[i];
      let t;
      if (e < LV.deep) t = T.DEEP;
      else if (e < 0) t = T.SHALLOW;
      else if (e < LV.beach) t = T.SAND;
      else if (e >= LV.rock) t = T.ROCK;
      else if (s < sandT) t = T.SAND;
      else if (s > dirtT || e > foot) t = T.DIRT;
      else t = T.GRASS;
      tiles[i] = t;
    }
    this.tiles = tiles;
    return tiles;
  }

  // ---- Связность ----
  components(move) {
    const tiles = this.tiles, W = this.w, H = this.h, pass = PASS[move];
    const lab = new Int32Array(this.n).fill(-1);
    const q = new Int32Array(this.n);
    let id = 0;
    for (let s = 0; s < this.n; s++) {
      if (lab[s] >= 0 || !pass[tiles[s]]) continue;
      let qh = 0, qt = 0; q[qt++] = s; lab[s] = id;
      while (qh < qt) {
        const c = q[qh++], x = c % W, y = (c / W) | 0;
        if (x > 0 && lab[c - 1] < 0 && pass[tiles[c - 1]]) { lab[c - 1] = id; q[qt++] = c - 1; }
        if (x < W - 1 && lab[c + 1] < 0 && pass[tiles[c + 1]]) { lab[c + 1] = id; q[qt++] = c + 1; }
        if (y > 0 && lab[c - W] < 0 && pass[tiles[c - W]]) { lab[c - W] = id; q[qt++] = c - W; }
        if (y < H - 1 && lab[c + W] < 0 && pass[tiles[c + W]]) { lab[c + W] = id; q[qt++] = c + W; }
      }
      id++;
    }
    return lab;
  }
  tileIdx(u, v) { return clamp(Math.floor(v), 0, this.h - 1) * this.w + clamp(Math.floor(u), 0, this.w - 1); }

  /** Прорезать проход (брод/перевал) от a к b по самой дешёвой траектории (Дейкстра), через образы */
  carve(a, b, move) {
    const W = this.w, H = this.h, tiles = this.tiles, pass = PASS[move];
    const cost = (t) => (pass[t] ? 1 : t === T.ROCK ? 14 : t === T.DEEP ? 7 : 5);
    const dist = new Float32Array(this.n).fill(Infinity), prev = new Int32Array(this.n).fill(-1);
    const heap = new MinHeap();
    const s = this.tileIdx(a.u, a.v), g = this.tileIdx(b.u, b.v);
    dist[s] = 0; heap.push(s, 0);
    while (heap.size) {
      const c = heap.pop();
      if (c === g) break;
      const cd = dist[c], x = c % W, y = (c / W) | 0;
      for (let k = 0; k < 4; k++) {
        const nx = x + (k === 0 ? 1 : k === 1 ? -1 : 0), ny = y + (k === 2 ? 1 : k === 3 ? -1 : 0);
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const ni = ny * W + nx, nd = cd + cost(tiles[ni]);
        if (nd < dist[ni]) { dist[ni] = nd; prev[ni] = c; heap.push(ni, nd); }
      }
    }
    const path = [];
    for (let c = g; c >= 0; c = prev[c]) path.push(c);
    let carved = 0;
    for (const c of path) {
      if (pass[tiles[c]]) continue;
      const x = c % W, y = (c / W) | 0;
      for (const [u, v] of this.images(x + 0.5, y + 0.5)) {
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const xx = Math.floor(u) + dx, yy = Math.floor(v) + dy;
          if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
          const i = yy * W + xx, e = this.e[i];
          if (move === 'land') {
            if (e < 0) this.e[i] = Math.max(e, -0.07);
            if (e >= LV.rock) this.e[i] = 0.42;
          } else if (e >= LV.rock) this.e[i] = 0.42;
        }
      }
      carved++;
    }
    return carved;
  }

  /** Убедиться, что все старты (и месторождения для hover) связаны. */
  ensureConnectivity(startMove) {
    for (let iter = 0; iter < 12; iter++) {
      this.symmetrize(this.e); this.symmetrize(this.s);
      this.classify();
      let changed = false;
      const lab = this.components(startMove);
      const s0 = this.starts[0], l0 = lab[this.tileIdx(s0.u, s0.v)];
      for (const s of this.starts) {
        if (lab[this.tileIdx(s.u, s.v)] !== l0 || l0 < 0) { this.carve(s0, s, startMove); changed = true; break; }
      }
      if (changed) continue;
      // Все месторождения: суша вокруг и достижимость хотя бы для ховера
      const labH = this.components('hover'), h0 = labH[this.tileIdx(s0.u, s0.v)];
      for (const p of this.pools) {
        const i = this.tileIdx(p.u - 0.5, p.v - 0.5);
        if (labH[i] !== h0) { this.carve(s0, { u: p.u - 0.5, v: p.v - 0.5 }, 'hover'); changed = true; break; }
      }
      if (!changed) break;
    }
    this.symmetrize(this.e); this.symmetrize(this.s);
    this.classify();
    this.fixPoolTiles();
  }
  // Клетки под месторождением и вокруг (кольцо 1) — сухая суша
  fixPoolTiles() {
    const W = this.w, tiles = this.tiles;
    for (const p of this.pools) {
      for (let y = p.v - 2; y < p.v + 2; y++) for (let x = p.u - 2; x < p.u + 2; x++) {
        if (x < 0 || y < 0 || x >= W || y >= this.h) continue;
        const i = y * W + x, inner = x >= p.u - 1 && x < p.u + 1 && y >= p.v - 1 && y < p.v + 1;
        const t = tiles[i];
        if (inner && !(t === T.SAND || t === T.GRASS || t === T.DIRT)) { tiles[i] = T.DIRT; this.e[i] = Math.max(0.1, Math.min(this.e[i], 0.4)); }
        if (!inner && t === T.ROCK) { tiles[i] = T.DIRT; this.e[i] = 0.45; }
      }
    }
    // Старт: 3x3 ЦК + кольцо — строго суша
    for (const s of this.starts) {
      for (let y = Math.floor(s.v) - 3; y <= Math.floor(s.v) + 3; y++) for (let x = Math.floor(s.u) - 3; x <= Math.floor(s.u) + 3; x++) {
        if (x < 0 || y < 0 || x >= W || y >= this.h) continue;
        const i = y * W + x, t = tiles[i];
        if (!(t === T.SAND || t === T.GRASS || t === T.DIRT)) { tiles[i] = T.GRASS; this.e[i] = Math.min(s.level ?? LV.land, 0.5); }
      }
    }
  }
}

export class MinHeap {
  constructor(cap = 1024) { this.ids = new Int32Array(cap); this.ks = new Float32Array(cap); this.size = 0; }
  push(id, k) {
    if (this.size >= this.ids.length) {
      const ni = new Int32Array(this.ids.length * 2); ni.set(this.ids); this.ids = ni;
      const nk = new Float32Array(this.ks.length * 2); nk.set(this.ks); this.ks = nk;
    }
    let i = this.size++;
    const ids = this.ids, ks = this.ks;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (ks[p] <= k) break;
      ids[i] = ids[p]; ks[i] = ks[p]; i = p;
    }
    ids[i] = id; ks[i] = k;
  }
  pop() {
    const ids = this.ids, ks = this.ks;
    const top = ids[0];
    const n = --this.size;
    if (n > 0) {
      const id = ids[n], k = ks[n];
      let i = 0;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= n) break;
        if (c + 1 < n && ks[c + 1] < ks[c]) c++;
        if (ks[c] >= k) break;
        ids[i] = ids[c]; ks[i] = ks[c]; i = c;
      }
      ids[i] = id; ks[i] = k;
    }
    return top;
  }
  topKey() { return this.ks[0]; }
  clear() { this.size = 0; }
}

// ---------------------------------------------------------------------------------------------
// Профили
const riverProfile = (core, bank) => (d) => -0.55 + 0.6 * smoothstep(core * 0.6, bank, d) + 0.05 * Math.max(0, d - bank);
const islandProfile = (R, top = 0.34) => (d) => top - (top + 0.5) * (d / (R * 1.35)) ** 2;

// Полукривая меандра от a к b (b — обычно центр симметрии), амплитуда затухает к b
function meander(a, b, rng, amp, waves = 1.5, steps = 40) {
  const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy);
  const nx = -dy / L, ny = dx / L;
  const ph = rng.range(0, Math.PI * 2), a2 = rng.range(0.15, 0.35);
  const pts = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const off = amp * (Math.sin(Math.PI * waves * (1 - t)) + a2 * Math.sin(Math.PI * 3 * waves * (1 - t) + ph) * (1 - t));
    pts.push([a[0] + dx * t + nx * off, a[1] + dy * t + ny * off]);
  }
  return pts;
}
// Точка на ломаной по параметру t (по индексу)
function at(pts, t) { const i = Math.round(t * (pts.length - 1)); return pts[clamp(i, 0, pts.length - 1)]; }
function tangentAt(pts, t) {
  const i = clamp(Math.round(t * (pts.length - 1)), 1, pts.length - 2);
  const dx = pts[i + 1][0] - pts[i - 1][0], dy = pts[i + 1][1] - pts[i - 1][1], L = Math.hypot(dx, dy) || 1;
  return [dx / L, dy / L];
}
// Отрезок поперёк ломаной в точке t длиной len
function across(pts, t, len) {
  const [cx, cy] = at(pts, t), [tx, ty] = tangentAt(pts, t);
  return [[cx - ty * len / 2, cy + tx * len / 2], [cx + ty * len / 2, cy - tx * len / 2]];
}

function baseTerrain(g, { base = LV.land, amp = 0.12, scale = 24, soilScale = 18, hills = 0, hillScale = 16 } = {}) {
  g.forEach((i, u, v) => {
    let e = base + amp * g.sn(u, v, scale, 4) + amp * 0.35 * g.sn(u, v, scale / 3.2, 2, 3);
    if (hills > 0) {
      const mask = smoothstep(0.05, 0.45, g.sn(u, v, hillScale * 2.6, 2, 9));
      if (mask > 0) e += hills * mask * smoothstep(0.6, 0.92, g.snRidged(u, v, hillScale, 3, 2));
    }
    g.e[i] = e;
    g.s[i] = clamp(0.5 + 0.42 * g.sn(u, v, soilScale, 3, 5), 0, 1);
  });
}

// ---------------------------------------------------------------------------------------------
// Генераторы тем. Каждый: (seed, opts) -> Gen (без классификации), задаёт старты и месторождения.

function genTwoShores(seed) {
  const W = 120, H = 100;
  const g = new Gen(W, H, seed, 'rot2', { sandT: 0.16, dirtT: 0.74 });
  baseTerrain(g, { amp: 0.11, hills: 0.5, hillScale: 14 });
  const C = [W / 2, H / 2];
  const river = meander([W / 2 + g.rng.range(-6, 6), -2], C, g.rng, g.rng.range(9, 13), 1.5);
  // берега с неровностью
  const dr = g.distPolyline(river, 12);
  for (let i = 0; i < g.n; i++) if (dr[i] !== Infinity) { const x = i % W, y = (i / W) | 0; dr[i] += 1.1 * g.sn(x + 0.5, y + 0.5, 6, 2, 8); }
  g.applyMin(dr, riverProfile(2.6, 5.4));
  // центральное озерцо с островом
  const dc = g.distPoint(C[0], C[1], 14);
  g.applyMin(dc, (d) => -0.5 + 0.55 * smoothstep(5, 9.5, d) + 0.05 * Math.max(0, d - 9.5));
  g.applyMax(dc, (d) => 0.26 - 0.06 * d * d / 4);
  // притоки
  const tribStart = at(river, 0.32);
  const trib = meander([4, g.rng.range(H * 0.15, H * 0.32)], tribStart, g.rng, 3, 2, 24);
  const dt = g.distPolyline(trib, 6);
  g.applyMin(dt, (d) => -0.3 + 0.36 * smoothstep(0.6, 2.4, d) + 0.05 * Math.max(0, d - 2.4));
  // броды (мелководье) и перешеек-«мост»
  for (const t of [0.16, 0.66]) {
    const [p, q] = across(river, t, 16);
    g.applyMax(g.distPolyline([p, q], 4), (d) => (d < 2.6 ? -0.07 : -0.07 - (d - 2.6) * 0.2));
  }
  {
    const [p, q] = across(river, 0.42, 15);
    g.applyMax(g.distPolyline([p, q], 3.5), (d) => (d < 1.8 ? 0.1 : 0.1 - (d - 1.8) * 0.25));
  }
  const tf = at(trib, 0.55);
  g.applyMax(g.distPoint(tf[0], tf[1], 4), (d) => (d < 2.5 ? -0.06 : -1));
  g.addStart(W * 0.12, H * 0.64);
  g.addStartPools();
  g.addPool(C[0], C[1]);
  // месторождения у бродов
  for (const t of [0.16, 0.66, 0.42]) {
    const [p, q] = across(river, t, 22);
    g.addPool(p[0], p[1], 6); g.addPool(q[0], q[1], 6);
  }
  g.scatterPools(5, { minStart: 14, minSep: 9 });
  return g;
}

function genArchipelago(seed) {
  const W = 150, H = 150;
  const g = new Gen(W, H, seed, 'rot4', { sandT: 0.2, dirtT: 0.78 });
  g.forEach((i, u, v) => {
    g.e[i] = -0.5 + 0.1 * g.sn(u, v, 20, 3);
    g.s[i] = clamp(0.52 + 0.4 * g.sn(u, v, 14, 3, 5), 0, 1);
  });
  const isl = (u, v, R, top = 0.34, warp = 2.4) => {
    const d = g.distPoint(u, v, R * 1.6 + 6);
    for (let i = 0; i < g.n; i++) if (d[i] !== Infinity) { const x = i % W, y = (i / W) | 0; d[i] += warp * g.sn(x + 0.5, y + 0.5, 6, 3, 9) + warp * 1.3 * g.sn(x + 0.5, y + 0.5, 14, 2, 10); }
    g.applyMax(d, islandProfile(R, top));
  };
  const home = [W * 0.2, H * 0.2];
  isl(home[0], home[1], 15, 0.36, 2);
  isl(W / 2, H / 2, 11, 0.38);
  // спутники в квадранте
  const sats = [];
  for (let t = 0; t < 200 && sats.length < 4; t++) {
    const u = g.rng.range(8, W / 2 - 6), v = g.rng.range(8, H / 2 + 14);
    const R = g.rng.range(5, 8.5);
    if (Math.hypot(u - home[0], v - home[1]) < 15 + R + 6) continue;
    if (Math.hypot(u - W / 2, v - H / 2) < 11 + R + 6) continue;
    if (sats.some((s) => Math.hypot(s[0] - u, s[1] - v) < s[2] + R + 6)) continue;
    // образы при rot4 не должны налезать
    const im = g.images(u, v);
    if (im.slice(1).some(([a, b]) => Math.hypot(a - u, b - v) < 2 * R + 6)) continue;
    sats.push([u, v, R]);
  }
  for (const [u, v, R] of sats) isl(u, v, R, 0.3 + g.rng.range(0, 0.25));
  // песчаные мели от дома к ближайшему спутнику
  if (sats.length) {
    const s = sats.reduce((a, b) => (Math.hypot(a[0] - home[0], a[1] - home[1]) < Math.hypot(b[0] - home[0], b[1] - home[1]) ? a : b));
    g.applyMax(g.distPolyline([home, [s[0], s[1]]], 4), (d) => (d < 1.6 ? -0.08 : -0.08 - (d - 1.6) * 0.15));
  }
  g.addStart(home[0], home[1]);
  g.addStartPools([[2, 6], [2, -6], [-5, 3], [-5, -3]]);
  g.addPool(W / 2 + 4, H / 2 + 1, 4);
  for (const [u, v, R] of sats) { g.addPool(u, v, 6); if (R > 7) g.addPool(u + 3, v - 3, 4); }
  g.scatterPools(3, { minStart: 16 });
  return g;
}

function genCanyon(seed) {
  const W = 110, H = 110;
  const g = new Gen(W, H, seed, 'rot2', { sandT: 0.34, dirtT: 0.56, baseSoil: 0.45, foot: 0.46 });
  baseTerrain(g, { amp: 0.1, hills: 0.4, hillScale: 9, soilScale: 12 });
  const ridgeLine = (c, t0, t1, jitter) => {
    // линия u+v=c, параметр по u
    const pts = [];
    const n = 24;
    for (let i = 0; i <= n; i++) {
      const t = lerp(t0, t1, i / n);
      const off = jitter * Math.sin(i * 0.9 + g.rng.range(0, 0.6)) + g.rng.range(-jitter, jitter) * 0.4;
      pts.push([t + off * 0.7, c - t + off * 0.7]);
    }
    return pts;
  };
  const A = ridgeLine(W * 0.74, -4, W * 0.74 + 4, 2.5);
  const B = ridgeLine(W, -4, W / 2, 2);
  B.push([W / 2, H / 2]);
  const ridgeProf = (d) => 0.95 - 0.17 * d;
  for (const r of [A, B]) {
    const d = g.distPolyline(r, 8);
    for (let i = 0; i < g.n; i++) if (d[i] !== Infinity) { const x = i % W, y = (i / W) | 0; d[i] += 1.3 * g.sn(x + 0.5, y + 0.5, 5, 2, 4); }
    g.applyMax(d, ridgeProf);
  }
  // проходы
  const pass = (p, r = 2.6) => g.applyMin(g.distPoint(p[0], p[1], r + 4), (d) => (d < r ? 0.36 : 0.36 + (d - r) * 0.12));
  pass(at(A, 0.22)); pass(at(A, 0.74), 2.2);
  pass(at(B, 0.3), 2.3); pass([W / 2, H / 2], 3.2);
  // сухое озеро-оазис
  const oasis = [W * 0.3 + g.rng.range(-4, 4), H * 0.62 + g.rng.range(-4, 4)];
  g.applyMin(g.distPoint(oasis[0], oasis[1], 9), (d) => -0.4 + 0.5 * smoothstep(1.5, 5, d) + 0.05 * Math.max(0, d - 5));
  g.addStart(W * 0.13, H * 0.13);
  g.addStartPools();
  g.addPool(W / 2 + 4, H / 2 - 4, 6);
  g.addPool(oasis[0] + 6, oasis[1] - 2, 6);
  g.scatterPools(6, { minStart: 15, minSep: 9 });
  return g;
}

function genIsthmus(seed) {
  const W = 80, H = 88;
  const g = new Gen(W, H, seed, 'rot2', { sandT: 0.15, dirtT: 0.74 });
  baseTerrain(g, { amp: 0.1, hills: 0.45, hillScale: 10 });
  g.forEach((i, u, v) => {
    const d = Math.abs(v - H / 2) + 3.5 * g.sn(u, v, 9, 2, 6) + 4 * g.sn(u, v, 22, 2, 12);
    g.e[i] = Math.min(g.e[i], -0.55 + 0.6 * smoothstep(7, 14, d) + 0.04 * Math.max(0, d - 14));
  });
  const neck = [[W / 2, H / 2], [W / 2 + 3, H / 2 - 7], [W / 2 + 1, H / 2 - 14], [W / 2 - 1, H / 2 - 22]];
  const dn = g.distPolyline(neck, 6);
  g.applyMax(dn, (d) => 0.17 - 0.045 * d * d);
  // островки в морях
  const isl = [W * 0.16, H / 2 + g.rng.range(-2, 3)];
  g.applyMax(g.distPoint(isl[0], isl[1], 8), (d) => 0.3 - 0.022 * d * d);
  g.addStart(W * 0.3, H * 0.13);
  g.addStartPools([[1.5, 6], [1.5, -6], [-4.5, 3], [-4.5, -3]]);
  g.addPool(W / 2, H / 2, 4);
  g.addPool(isl[0], isl[1], 4);
  g.scatterPools(4, { minStart: 13, minSep: 8 });
  return g;
}

function genFourCorners(seed) {
  const W = 150, H = 150;
  const g = new Gen(W, H, seed, 'rot4', { sandT: 0.16, dirtT: 0.74 });
  baseTerrain(g, { amp: 0.12, hills: 0.5, hillScale: 13 });
  const C = [W / 2, H / 2];
  const dc = g.distPoint(C[0], C[1], 34);
  for (let i = 0; i < g.n; i++) if (dc[i] !== Infinity) { const x = i % W, y = (i / W) | 0; dc[i] += 4.5 * g.sn(x + 0.5, y + 0.5, 13, 3, 7); }
  g.applyMin(dc, (d) => -0.55 + 0.6 * smoothstep(9, 18, d) + 0.04 * Math.max(0, d - 18));
  g.applyMax(g.distPoint(C[0], C[1], 8), (d) => 0.3 - 0.02 * d * d);
  // ручьи от озера к серединам сторон
  const stream = meander([C[0] + 2, C[1] - 15], [W / 2 + g.rng.range(-10, 10), -2], g.rng, g.rng.range(6, 9), 2, 40);
  const ds = g.distPolyline(stream, 8);
  for (let i = 0; i < g.n; i++) if (ds[i] !== Infinity) { const x = i % W, y = (i / W) | 0; ds[i] += 0.9 * g.sn(x + 0.5, y + 0.5, 5, 2, 8) + 1.1 * g.sn(x + 0.5, y + 0.5, 16, 2, 9); }
  g.applyMin(ds, riverProfile(1.5, 3.2));
  for (const t of [0.3, 0.75]) {
    const [p, q] = across(stream, t, 11);
    g.applyMax(g.distPolyline([p, q], 3), (d) => (d < 2.2 ? -0.06 : -1));
  }
  g.addStart(W * 0.12, H * 0.12);
  g.addStartPools([[1.5, 6.5], [1.5, -6.5], [-5, 3], [-5, -3]]);
  g.addPool(C[0] + 2, C[1] + 2, 3);
  for (const t of [0.3, 0.75]) { const [p] = across(stream, t, 14); g.addPool(p[0], p[1], 7); }
  g.scatterPools(5, { minStart: 16, minSep: 10 });
  return g;
}

function genCrater(seed) {
  const W = 110, H = 110;
  const g = new Gen(W, H, seed, 'rot4', { sandT: 0.12, dirtT: 0.6, foot: 0.44, baseSoil: 0.5 });
  baseTerrain(g, { amp: 0.1, hills: 0.35, hillScale: 12 });
  const C = [W / 2, H / 2], Rr = W * 0.27;
  g.forEach((i, u, v) => {
    const dc = Math.hypot(u - C[0], v - C[1]);
    const jag = 1.6 * g.sn(u, v, 5, 2, 3);
    const dring = Math.abs(dc - Rr) + jag;
    g.e[i] = Math.max(g.e[i], 0.98 - 0.18 * dring);
    if (dc < Rr - 3) { // чаша: ниже, пепельный грунт
      const k = 1 - smoothstep(Rr - 9, Rr - 3, dc);
      g.e[i] = Math.min(g.e[i], lerp(g.e[i], 0.12 + 0.05 * g.sn(u, v, 6, 2), k));
      g.s[i] = lerp(g.s[i], 0.68 + 0.2 * g.sn(u, v, 7, 2, 1), k);
    }
  });
  // горячий источник в центре
  g.applyMin(g.distPoint(C[0], C[1], 6), (d) => -0.35 + 0.45 * smoothstep(1, 3.2, d) + 0.05 * Math.max(0, d - 3.2));
  // проходы в кольце (на серединах сторон) + узкие расщелины по диагонали
  g.applyMin(g.distPoint(C[0] + Rr, C[1], 8), (d) => (d < 3.4 ? 0.32 : 0.32 + (d - 3.4) * 0.12));
  // внешние озёра
  g.applyMin(g.distPoint(C[0], 7, 9), (d) => -0.45 + 0.5 * smoothstep(2, 6, d) + 0.05 * Math.max(0, d - 6));
  g.addStart(W * 0.13, H * 0.13);
  g.addStartPools([[1.5, 6], [1.5, -6], [-5, 3], [-5, -3]]);
  g.addPool(C[0] + 6, C[1] + 1, 4);
  g.addPool(C[0] + 14, C[1] - 9, 6);
  g.addPool(C[0] + Rr + 7, C[1] + 5, 6);
  g.scatterPools(3, { minStart: 15, minSep: 9, accept: (u, v) => Math.hypot(u - C[0], v - C[1]) > Rr + 5 });
  return g;
}

function genDelta(seed) {
  const W = 200, H = 200;
  const g = new Gen(W, H, seed, 'rot2', { sandT: 0.15, dirtT: 0.7, baseSoil: 0.5 });
  baseTerrain(g, { base: 0.17, amp: 0.1, hills: 0.4, hillScale: 15 });
  const C = [W / 2, H / 2];
  // морские заливы в двух углах
  g.forEach((i, u, v) => {
    const d = Math.min(Math.hypot(u, v), Math.hypot(W - u, H - v)) + 7 * g.sn(u, v, 16, 3, 4);
    g.e[i] = Math.min(g.e[i], -0.6 + 0.65 * smoothstep(34, 48, d) + 0.03 * Math.max(0, d - 48));
  });
  const full = meander([16, 16], C, g.rng, g.rng.range(8, 12), 1.5, 60);
  const cut = Math.round(0.62 * (full.length - 1));
  const main = full.slice(0, cut + 1);
  const M = full[cut];
  const dm = g.distPolyline(main, 12);
  for (let i = 0; i < g.n; i++) if (dm[i] !== Infinity) { const x = i % W, y = (i / W) | 0; dm[i] += 1.2 * g.sn(x + 0.5, y + 0.5, 7, 2, 8); }
  g.applyMin(dm, riverProfile(3, 6));
  // рукава дельты, впадающие в залив
  const branches = [];
  const from = at(main, 0.55);
  branches.push(meander([34, 5 + g.rng.range(0, 4)], from, g.rng, 4, 1.2, 30));
  branches.push(meander([5 + g.rng.range(0, 4), 34], from, g.rng, 4, 1.2, 30));
  // в центре река расходится на два рукава вокруг длинного острова и сходится в центре
  const mid = [(M[0] + C[0]) / 2, (M[1] + C[1]) / 2];
  const dx = C[0] - M[0], dy = C[1] - M[1], L = Math.hypot(dx, dy), px = -dy / L, py = dx / L;
  const chan = (k) => {
    const pts = [];
    for (let i = 0; i <= 20; i++) {
      const t = i / 20, bump = Math.sin(Math.PI * t) * 11 * k;
      pts.push([M[0] + dx * t + px * bump, M[1] + dy * t + py * bump]);
    }
    return pts;
  };
  const chA = chan(1), chB = chan(-1);
  for (const b of [...branches, chA, chB]) {
    const d = g.distPolyline(b, 8);
    for (let i = 0; i < g.n; i++) if (d[i] !== Infinity) { const x = i % W, y = (i / W) | 0; d[i] += 0.8 * g.sn(x + 0.5, y + 0.5, 6, 2, 11); }
    g.applyMin(d, riverProfile(1.9, 4));
  }
  // броды
  for (const t of [0.3, 0.8]) {
    const [p, q] = across(main, t, 18);
    g.applyMax(g.distPolyline([p, q], 4), (d) => (d < 2.6 ? -0.07 : -1));
  }
  for (const b of [chA, chB, ...branches]) {
    const [p, q] = across(b, 0.5, 11);
    g.applyMax(g.distPolyline([p, q], 3), (d) => (d < 2.2 ? -0.06 : -1));
  }
  // старты: 3 фундаментальных (северо-восточный берег), образы — на юго-западном
  g.addStart(W * 0.48, H * 0.1);
  g.addStart(W * 0.9, H * 0.1);
  g.addStart(W * 0.9, H * 0.52);
  g.addStartPools([[1.5, 6.5], [1.5, -6.5], [-5, 3], [-5, -3]]);
  g.addPool(mid[0], mid[1], 6);
  g.addPool(mid[0] + dx / L * 6, mid[1] + dy / L * 6, 4);
  { const [p, q] = across(main, 0.75, 16); g.addPool(p[0], p[1], 8); g.addPool(q[0], q[1], 8); }
  for (const b of branches) { const [p, q] = across(b, 0.35, 12); g.addPool(p[0], p[1], 8); g.addPool(q[0], q[1], 8); }
  g.scatterPools(12, { minStart: 18, minSep: 11, tries: 900 });
  return g;
}

// Восемь ветров: 8 игроков по кругу (симметрия d4 — все старты равноправны). Между соседями по очереди
// река с бродами и горный хребет с перевалом; в центре — озеро с островом и богатыми месторождениями.
function genEightWinds(seed) {
  const W = 216, H = 216;
  const g = new Gen(W, H, seed, 'd4', { sandT: 0.15, dirtT: 0.72, baseSoil: 0.5 });
  baseTerrain(g, { base: 0.18, amp: 0.1, hills: 0.42, hillScale: 14 });
  const C = [W / 2, H / 2];
  const polar = (r, a) => [C[0] + r * Math.cos(a), C[1] + r * Math.sin(a)];
  const noisy = (d, amp, sc, off) => { for (let i = 0; i < g.n; i++) if (d[i] !== Infinity) { const x = i % W, y = (i / W) | 0; d[i] += amp * g.sn(x + 0.5, y + 0.5, sc, 2, off); } return d; };
  // центральное озеро и остров
  g.applyMin(noisy(g.distPoint(C[0], C[1], 28), 2.2, 9, 7), (d) => -0.55 + 0.6 * smoothstep(11, 18, d) + 0.04 * Math.max(0, d - 18));
  g.applyMax(g.distPoint(C[0], C[1], 9), (d) => 0.3 - 0.012 * d * d);
  // реки по осям 0/90/180/270° — от озера к краю карты
  // русло и его зеркальная копия переплетаются — получается река с рукавами и островками
  const river = meander(polar(W * 0.62, 0), polar(16, 0), g.rng, 2.6, 3.5, 60);
  g.applyMin(noisy(g.distPolyline(river, 10), 1.1, 7, 8), riverProfile(2.1, 4.2));
  for (const r of [44, 74]) { // броды
    const [x, y] = polar(r, 0);
    g.applyMax(g.distPolyline([[x, y - 9], [x, y + 9]], 4), (d) => (d < 2.6 ? -0.07 : -0.07 - (d - 2.6) * 0.2));
  }
  // хребты по диагоналям — от кольцевой дороги вокруг озера до угла, перевал посередине
  const ridge = meander(polar(W * 0.8, Math.PI / 4), polar(34, Math.PI / 4), g.rng, 2.2, 4, 60);
  g.applyMax(noisy(g.distPolyline(ridge, 8), 1.4, 5, 4), (d) => 0.98 - 0.17 * d);
  {
    const [x, y] = polar(66, Math.PI / 4);
    g.applyMin(g.distPoint(x, y, 8), (d) => (d < 3 ? 0.34 : 0.34 + (d - 3) * 0.12));
  }
  // старт — в секторе между рекой (0°) и хребтом (45°)
  const a0 = Math.PI / 8;
  const [su, sv] = polar(84, a0);
  g.addStart(su, sv);
  g.addStartPools([[1.5, 6.5], [1.5, -6.5], [-5, 3], [-5, -3]]);
  // нейтральные: у бродов, у перевала, на пути к центру, на острове
  const pr = (r, a, sep = 7) => { const [u, v] = polar(r, a); return g.addPool(u, v, sep); };
  pr(46, Math.PI / 4 - 0.2, 7);            // у перевала (внутренняя сторона)
  pr(80, Math.PI / 4 - 0.12, 7);           // у перевала (внешняя сторона)
  pr(44, 0.17, 7); pr(72, 0.12, 7);        // у бродов на нашем берегу
  pr(56, a0, 8);                           // по дороге к центру
  pr(6, Math.PI / 4, 4);                   // остров
  pr(26, a0, 6);                           // кольцевая дорога вокруг озера
  pr(100, 0.1, 7);                         // у края, за бродами
  return g;
}

function genWilds(seed, players) {
  const rng = new RNG(seed ^ 0x1234567);
  const four = players > 2 && players <= 4;
  const eight = players > 6;
  const six = players > 4 && !eight;
  const W = eight ? 216 : six ? 190 : four ? 140 : 110, H = W;
  const g = new Gen(W, H, seed, eight ? 'd4' : four ? 'rot4' : 'rot2', { sandT: rng.range(0.1, 0.26), dirtT: rng.range(0.64, 0.8) });
  const water = rng.range(-0.06, 0.1), scale = W * rng.range(0.16, 0.26), hills = rng.range(0.35, 0.6);
  g.forEach((i, u, v) => {
    let e = 0.17 - water + 0.3 * g.sn(u, v, scale, 4) + 0.04 * g.sn(u, v, scale / 4, 2, 3);
    const mask = smoothstep(0.0, 0.5, g.sn(u, v, scale * 1.4, 2, 9));
    if (mask > 0) e += hills * mask * smoothstep(0.62, 0.93, g.snRidged(u, v, scale * 0.55, 3, 2));
    g.e[i] = e;
    g.s[i] = clamp(0.5 + 0.42 * g.sn(u, v, 16, 3, 5), 0, 1);
  });
  if (rng.next() < 0.55) { // река через центр
    const C = [W / 2, H / 2];
    const river = meander([rng.range(W * 0.25, W * 0.75), -2], C, g.rng, rng.range(6, 12), 1.5, 40);
    const dr = g.distPolyline(river, 10);
    for (let i = 0; i < g.n; i++) if (dr[i] !== Infinity) { const x = i % W, y = (i / W) | 0; dr[i] += 1.1 * g.sn(x + 0.5, y + 0.5, 6, 2, 8); }
    g.applyMin(dr, riverProfile(2.2, 4.6));
    for (const t of [0.3, 0.75]) {
      const [p, q] = across(river, t, 14);
      g.applyMax(g.distPolyline([p, q], 4), (d) => (d < 2.4 ? -0.07 : -1));
    }
  }
  if (eight) g.addStart(W / 2 + 84 * Math.cos(Math.PI / 8), H / 2 + 84 * Math.sin(Math.PI / 8));
  else if (six) { g.addStart(W * 0.5, H * 0.1); g.addStart(W * 0.88, H * 0.14); g.addStart(W * 0.88, H * 0.5); }
  else g.addStart(W * 0.13, H * (four ? 0.13 : rng.range(0.13, 0.5)));
  g.addStartPools();
  g.scatterPools(eight ? 6 : six ? 12 : four ? 5 : 8, { minStart: 14, minSep: 9, tries: eight ? 900 : 400 });
  return g;
}

// ---------------------------------------------------------------------------------------------
// Несимметричные карты (sym 'none'). Стороны устроены по-разному, но уравновешены: у каждой есть своя
// сильная сторона (защищённость, близкие месторождения, короткий путь к врагу, море) и слабость.
// Раскладка задана вручную, зерно меняет только неровности рельефа, поэтому баланс не «плывёт».

/** Скальная стена вдоль ломаной полушириной hw клеток */
function rockWall(g, pts, hw, jag = 1.2, off = 4) {
  const d = g.distPolyline(pts, hw + 6);
  for (let i = 0; i < g.n; i++) if (d[i] !== Infinity) { const x = i % g.w, y = (i / g.w) | 0; d[i] += jag * g.sn(x + 0.5, y + 0.5, 5, 2, off); }
  g.applyMax(d, (dd) => (dd < hw ? 0.9 : 0.9 - 0.16 * (dd - hw)));
}
/** Пологий проход (пандус/перевал) от a к b: высота меняется от ea к eb, полуширина hw */
function ramp(g, a, b, hw, ea, eb) {
  const [ax, ay] = a, [bx, by] = b, dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy;
  g.forEach((i, u, v) => {
    const t = clamp(((u - ax) * dx + (v - ay) * dy) / L2, 0, 1);
    const d = Math.hypot(ax + dx * t - u, ay + dy * t - v);
    if (d > hw + 1.5) return;
    const k = 1 - smoothstep(hw, hw + 1.5, d);
    g.e[i] = lerp(g.e[i], lerp(ea, eb, t), k);
  });
}
/** Плато: внутри ровная возвышенность level, по краю — обрыв (скалы) */
function plateau(g, cx, cy, R, level, jag = 2.2, off = 6) {
  g.forEach((i, u, v) => {
    const d = Math.hypot(u - cx, v - cy) + jag * g.sn(u, v, 9, 2, off);
    if (d < R - 1.5) g.e[i] = lerp(level, g.e[i], 0.25);
    else if (d < R + 1.6) g.e[i] = Math.max(g.e[i], 0.86);
    else if (d < R + 5) g.e[i] = Math.max(g.e[i], 0.86 - 0.14 * (d - R - 1.6));
  });
}
const lakeProfile = (r0, r1) => (d) => -0.5 + 0.55 * smoothstep(r0, r1, d) + 0.04 * Math.max(0, d - r1);

// Плато: синие — крепость на плато с одним пандусом и тайной долиной за спиной (узкое ущелье из
// долины — чёрный ход); красные — открытая равнина, больше месторождений рядом, но подойти можно отовсюду.
function genPlateau(seed) {
  const W = 136, H = 104;
  const g = new Gen(W, H, seed, 'none', { sandT: 0.3, dirtT: 0.58, baseSoil: 0.45, foot: 0.5 });
  baseTerrain(g, { amp: 0.08, hills: 0.3, hillScale: 10, soilScale: 12 });
  const FORT = 0.48;
  // плато крепости
  plateau(g, 27, 31, 21, FORT);
  // тайная долина на севере: стена с юга и востока, вход только с плато
  g.forEach((i, u, v) => { if (u > 44 && u < 86 && v < 17) g.e[i] = lerp(g.e[i], 0.34, 0.8); });
  rockWall(g, [[44, 22], [60, 21], [74, 22], [87, 19], [88, 4]], 2.2, 1, 5);
  rockWall(g, [[88, 4], [88, -2]], 2.2, 0.5, 5);
  // пандусы: главный — к центру, задний — в долину; ущелье из долины на северо-восток
  ramp(g, [38, 42], [49, 52], 1.8, FORT, 0.22);
  ramp(g, [40, 21], [52, 12], 2.2, FORT, 0.34);
  ramp(g, [82, 10], [100, 16], 1.3, 0.34, 0.26);
  rockWall(g, [[86, 19], [98, 22], [106, 22]], 1.6, 0.8, 8);
  // центр — пологий холм; низина красных с озерцом за спиной
  g.applyMax(g.distPoint(70, 54, 12), (d) => 0.34 - 0.0012 * d * d);
  g.applyMin(g.distPoint(128, 92, 14), lakeProfile(3, 8));
  rockWall(g, [[78, 74], [84, 80]], 1.4, 1, 9); // скалы-укрытия на равнине
  rockWall(g, [[94, 38], [100, 34]], 1.4, 1, 10);
  // старты
  const [A] = g.addStart(27, 31, FORT), [B] = g.addStart(110, 72);
  g.addStartPools([[1.5, 6], [1.5, -6], [-5, 3], [-5, -3]], [49, 52], [g.starts[A]]);
  g.addStartPools([[1.5, 6], [1.5, -6], [-5, 3], [-5, -3]], [70, 54], [g.starts[B]]);
  const P = (u, v, sep = 5) => g.addPool(u, v, sep);
  P(54, 7); P(65, 9); P(76, 8);   // тайная долина (синие)
  P(42, 63); P(30, 70);           // юго-западный фланг под плато (ближе к синим)
  P(98, 92); P(126, 52);          // поле у базы красных (открыто)
  P(110, 12); P(122, 24);         // северо-восточные копи (ближе к красным, но у выхода из ущелья)
  P(64, 51); P(72, 59);           // центральный холм
  return g;
}

// Три дороги: северное ущелье (короткий путь синих к северным копям красных), средняя дорога по косе
// через озеро и южная равнина с копями (красные входят прямо, синим мешает река с двумя бродами).
// У синих — спокойный тыл с двумя копями; у красных — северное плато с копями, открытое со стороны ущелья.
function genThreeRoads(seed) {
  const W = 144, H = 96;
  const g = new Gen(W, H, seed, 'none', { sandT: 0.16, dirtT: 0.72 });
  baseTerrain(g, { amp: 0.09, hills: 0.35, hillScale: 11 });
  // северный горный массив, сквозь него — ущелье
  g.forEach((i, u, v) => {
    const edge = 31 + 2.5 * g.sn(u, v, 8, 2, 3);
    const side = Math.min(u - 31, 113 - u) + 2 * g.sn(u, v, 7, 2, 5);
    const k = Math.min(smoothstep(-1, 2, edge - v), smoothstep(-1, 2, side));
    if (k > 0) g.e[i] = Math.max(g.e[i], lerp(g.e[i], 0.92, k));
  });
  ramp(g, [24, 22], [46, 18], 1.5, 0.24, 0.3);
  ramp(g, [46, 18], [70, 15], 1.4, 0.3, 0.32);
  ramp(g, [70, 15], [94, 17], 1.4, 0.32, 0.3);
  ramp(g, [94, 17], [118, 13], 1.5, 0.3, 0.26);
  g.applyMax(g.distPoint(66, 15, 5), (d) => (d < 3.2 ? 0.32 : -1)); // расширение в ущелье под копь
  // южный хребет отделяет равнину от средней дороги
  rockWall(g, [[48, 64], [60, 65], [78, 63], [100, 65]], 1.8, 1.1, 6);
  // средняя дорога: вытянутое озеро от массива до хребта, через него — песчаная коса
  g.forEach((i, u, v) => {
    const d = 16 * Math.pow(((u - 72) / 20) ** 4 + ((v - 46.5) / 17) ** 4, 0.25) + 1.2 * g.sn(u, v, 7, 2, 9);
    if (d < 16.5) g.e[i] = Math.min(g.e[i], lakeProfile(14, 16.5)(d));
  });
  ramp(g, [52, 47], [92, 46], 1.5, 0.08, 0.08);
  // река у синих: с хребта на юг, два брода
  const river = [[44, 64], [40, 72], [37, 80], [38, 88], [35, 97]];
  g.applyMin(g.distPolyline(river, 8), riverProfile(2, 4));
  for (const [x, y] of [[39, 74], [37, 89]]) g.applyMax(g.distPolyline([[x - 6, y], [x + 6, y]], 3), (d) => (d < 2.2 ? -0.07 : -1));
  // старты
  const [A] = g.addStart(18, 46), [B] = g.addStart(126, 50);
  g.addStartPools([[1.5, 6], [1.5, -6], [-5, 3], [-5, -3]], [72, 46], [g.starts[A]]);
  g.addStartPools([[1.5, 6], [1.5, -6], [-5, 3], [-5, -3]], [72, 46], [g.starts[B]]);
  const P = (u, v, sep = 5) => g.addPool(u, v, sep);
  P(7, 24); P(10, 74);             // тыл синих
  P(120, 10); P(132, 22);          // северное плато красных (у выхода из ущелья)
  P(75, 15, 4);                    // в ущелье — на полпути
  P(52, 46); P(92, 47);            // концы косы
  P(52, 82); P(66, 88); P(86, 78); P(102, 88); // южная равнина
  return g;
}

// Полуостров: синие — на полуострове с узким перешейком (сушей к ним подойти трудно), но свободные
// месторождения у них на островах — нужны флот или ховеры. Красные — на материке: копей на суше больше,
// зато побережье открыто для кораблей.
function genPeninsula(seed) {
  const W = 128, H = 112;
  const g = new Gen(W, H, seed, 'none', { sandT: 0.17, dirtT: 0.74 });
  baseTerrain(g, { amp: 0.09, hills: 0.4, hillScale: 11 });
  const sea = (d) => -0.55 + 0.62 * smoothstep(-5, 2.5, d) + 0.03 * Math.max(0, d - 2.5);
  g.forEach((i, u, v) => {
    // d > 0 — суша: материк восточнее берега, полуостров (диск + перешеек)
    const coast = u - (56 + 4 * g.sn(u, v, 14, 2, 3) + 2 * g.sn(u, v, 5, 2, 4));
    const disc = 18 - Math.hypot(u - 23, v - 87) + 2 * g.sn(u, v, 8, 2, 6);
    const neck = Math.min(4.5 - Math.abs(v - 87) + 1.2 * g.sn(u, v, 6, 2, 7), u - 30);
    const d = Math.max(coast, disc, neck);
    if (d < 6) g.e[i] = Math.min(g.e[i], sea(d));
  });
  // острова
  const isl = (u, v, R, top = 0.32) => {
    const d = g.distPoint(u, v, R * 1.6 + 6);
    for (let i = 0; i < g.n; i++) if (d[i] !== Infinity) { const x = i % W, y = (i / W) | 0; d[i] += 1.8 * g.sn(x + 0.5, y + 0.5, 6, 3, 9); }
    g.applyMax(d, islandProfile(R, top));
  };
  isl(21, 47, 9.5); isl(37, 18, 7.5); isl(8, 18, 5);
  // холмы прикрывают базу красных с моря
  rockWall(g, [[74, 34], [76, 44]], 1.4, 1, 8);
  rockWall(g, [[90, 54], [98, 58]], 1.3, 1, 9);
  const [A] = g.addStart(22, 88), [B] = g.addStart(104, 28);
  g.addStartPools([[1.5, 6], [1.5, -6], [-5, 3], [-5, -3]], [64, 87], [g.starts[A]]);
  g.addStartPools([[1.5, 6], [1.5, -6], [-5, 3], [-5, -3]], [70, 70], [g.starts[B]]);
  const P = (u, v, sep = 5) => g.addPool(u, v, sep);
  P(9, 80); P(33, 99); P(12, 98);  // мыс и южный берег полуострова
  P(18, 45); P(25, 50);            // большой остров
  P(37, 18); P(8, 18);             // малые острова
  P(84, 10); P(120, 58);           // материк, тыл красных
  P(66, 40); P(64, 18);            // материк, побережье
  P(70, 84); P(88, 72);            // у перешейка
  return g;
}

export const GENERATORS = {
  two_shores: { fn: genTwoShores, move: 'land' },
  archipelago: { fn: genArchipelago, move: 'hover' },
  canyon: { fn: genCanyon, move: 'land' },
  isthmus: { fn: genIsthmus, move: 'land' },
  four_corners: { fn: genFourCorners, move: 'land' },
  crater: { fn: genCrater, move: 'land' },
  delta: { fn: genDelta, move: 'land' },
  eight_winds: { fn: genEightWinds, move: 'land' },
  plateau: { fn: genPlateau, move: 'land', asym: true },
  three_roads: { fn: genThreeRoads, move: 'land', asym: true },
  peninsula: { fn: genPeninsula, move: 'land', asym: true },
  wilds: { fn: genWilds, move: 'land' },
};

/** Полный конвейер: тема -> расплющивание -> симметрия -> классификация -> связность */
export function generate(kind, seed, players = 2) {
  const G = GENERATORS[kind];
  const g = G.fn(seed >>> 0, players);
  g.blur(g.e, 1, 0.45);
  g.flattenSites();
  g.ensureConnectivity(G.move);
  return g;
}
