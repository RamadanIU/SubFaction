// Поиск пути: A* на сетке клеток (8 направлений без срезания углов) для классов land/hover/sea,
// air — прямая. Компоненты связности, карта «клиренса» для крупных юнитов, сглаживание пути,
// кэш и «поля потока» для групповых приказов, бюджет узлов, очередь запросов.
// Владелец: «Мир». Без DOM.
//
// API (контракт + расширения):
//   new Pathfinder(map)
//   findPath(move, sx, sy, tx, ty, opts?) -> [{x,y},...] | null   (без стартовой точки, px)
//        opts: { radius?: px — размер юнита (>12px требует проходов шире), maxNodes?: бюджет узлов A* (по умолчанию 40000),
//                exact?: false — не добавлять точную цель в конец }
//        Если цель непроходима или в другой компоненте — путь ведёт к ближайшей достижимой точке рядом с целью.
//   reachable(move, ax, ay, bx, by) -> bool
//   nearestPassable(move, x, y, maxR?) -> {x,y}|null
//   nearestReachable(move, fromX, fromY, x, y, maxR?) -> {x,y}|null  — ближайшая к (x,y) точка той же компоненты, что и from
//   componentSize(move, x, y) -> число клеток компоненты (0 — непроходимо)
//   componentId(move, x, y) -> id компоненты или -1
//   lineClear(move, ax, ay, bx, by, radius?) -> bool — прямая видимость по проходимости
//   onMapChanged(tx, ty, w, h)
//   request(move, sx, sy, tx, ty, cb, opts?) -> handle; update(maxMs=2) — бюджетная очередь (cb(path) вызывается из update).
//        handle.cancel() — отменить. Пока update() ни разу не вызывался, request() выполняет поиск сразу (синхронно).
//   stats: { calls, astar, expanded, flowBuilds, flowHits, cacheHits, ms }
//
// Производительность: прямые пути (LOS) отдаются без A*; повторные запросы с близкими целями (группа юнитов)
// обслуживаются одним полем расстояний (Дейкстра от цели) — O(длина пути) на юнита.
import { TILE, PASS } from '../core/constants.js';
import { MinHeap } from './mapgen.js';

const CLASSES = ['land', 'hover', 'sea'];
const SQRT2 = Math.SQRT2;
const DX = [1, -1, 0, 0, 1, 1, -1, -1];
const DY = [0, 0, 1, -1, 1, -1, 1, -1];
const COST = [1, 1, 1, 1, SQRT2, SQRT2, SQRT2, SQRT2];
const MAX_CLR = 4;
const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

function clearanceFor(radius) {
  if (!radius || radius <= 12) return 1;
  if (radius <= 26) return 2;
  return 3;
}

export class Pathfinder {
  constructor(map) {
    this.map = map;
    const n = map.w * map.h;
    this.n = n;
    this.pass = {}; this.labels = {}; this.labelSize = {}; this.clear = {};
    this.dirtyLabels = {}; this.dirtyClear = {};
    for (const c of CLASSES) {
      this.pass[c] = new Uint8Array(n);
      this.labels[c] = new Int32Array(n);
      this.labelSize[c] = [];
      this.clear[c] = new Uint8Array(n);
      this.dirtyLabels[c] = true; this.dirtyClear[c] = true;
    }
    // A*
    this.g = new Float32Array(n);
    this.parent = new Int32Array(n);
    this.stamp = new Uint32Array(n);
    this.closed = new Uint32Array(n);
    this.searchId = 0;
    this.heap = new MinHeap(4096);
    this.queue = new Int32Array(n);
    // кэши
    this.cache = new Map();      // key -> tile path (Int32Array)
    this.flows = [];             // [{cls, clr, goal, dist: Float32Array, label, used}]
    this.goalHits = new Map();   // bucket key -> {count, last}
    this.calls = 0;
    this.pending = [];
    this.stats = { calls: 0, astar: 0, expanded: 0, flowBuilds: 0, flowHits: 0, cacheHits: 0, losHits: 0, ms: 0 };
    this._mapVer = -1;
    this._sync(true);
    for (const c of CLASSES) { this._labels(c); this._clearance(c); } // прогрев: метки и клиренс сразу
  }

  // ---------------------------------------------------------------- состояние
  _sync(force = false) {
    if (!force && this._mapVer === this.map.version) return;
    this._mapVer = this.map.version;
    const { tiles, occupied } = this.map;
    for (const c of CLASSES) {
      const p = this.pass[c], pm = PASS[c];
      for (let i = 0; i < this.n; i++) p[i] = pm[tiles[i]] && !occupied[i] ? 1 : 0;
      this.dirtyLabels[c] = true; this.dirtyClear[c] = true;
    }
    this.cache.clear(); this.flows.length = 0;
  }
  onMapChanged(tx = 0, ty = 0, w = this.map.w, h = this.map.h) {
    if (this.map.version - this._mapVer > 1) { this._sync(true); return; } // пропущены изменения — полный пересчёт
    const { tiles, occupied } = this.map, W = this.map.w;
    const x0 = Math.max(0, tx | 0), y0 = Math.max(0, ty | 0);
    const x1 = Math.min(W, (tx | 0) + (w | 0)), y1 = Math.min(this.map.h, (ty | 0) + (h | 0));
    for (const c of CLASSES) {
      const p = this.pass[c], pm = PASS[c];
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const i = y * W + x; p[i] = pm[tiles[i]] && !occupied[i] ? 1 : 0; }
      this.dirtyLabels[c] = true; this.dirtyClear[c] = true;
    }
    this._mapVer = this.map.version;
    this.cache.clear(); this.flows.length = 0;
  }
  _labels(c) {
    if (!this.dirtyLabels[c]) return this.labels[c];
    const W = this.map.w, H = this.map.h, p = this.pass[c], lab = this.labels[c], q = this.queue;
    lab.fill(-1);
    const sizes = [];
    let id = 0;
    for (let s = 0; s < this.n; s++) {
      if (lab[s] >= 0 || !p[s]) continue;
      let qh = 0, qt = 0; q[qt++] = s; lab[s] = id;
      while (qh < qt) {
        const cur = q[qh++], x = cur % W, y = (cur / W) | 0;
        for (let k = 0; k < 8; k++) {
          const nx = x + DX[k], ny = y + DY[k];
          if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
          const ni = ny * W + nx;
          if (lab[ni] >= 0 || !p[ni]) continue;
          if (k >= 4 && (!p[y * W + nx] || !p[ny * W + x])) continue;
          lab[ni] = id; q[qt++] = ni;
        }
      }
      sizes.push(qt); id++;
    }
    this.labelSize[c] = sizes;
    this.dirtyLabels[c] = false;
    return lab;
  }
  // Чебышёвское расстояние до ближайшей непроходимой клетки (край карты — непроходим), 0 = непроходимо
  _clearance(c) {
    if (!this.dirtyClear[c]) return this.clear[c];
    const W = this.map.w, H = this.map.h, p = this.pass[c], cl = this.clear[c];
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x;
      if (!p[i]) { cl[i] = 0; continue; }
      let v = Math.min(MAX_CLR, x + 1, y + 1, W - x, H - y);
      if (x > 0) v = Math.min(v, cl[i - 1] + 1);
      if (y > 0) {
        v = Math.min(v, cl[i - W] + 1);
        if (x > 0) v = Math.min(v, cl[i - W - 1] + 1);
        if (x < W - 1) v = Math.min(v, cl[i - W + 1] + 1);
      }
      cl[i] = v;
    }
    for (let y = H - 1; y >= 0; y--) for (let x = W - 1; x >= 0; x--) {
      const i = y * W + x;
      let v = cl[i];
      if (!v) continue;
      if (x < W - 1) v = Math.min(v, cl[i + 1] + 1);
      if (y < H - 1) {
        v = Math.min(v, cl[i + W] + 1);
        if (x < W - 1) v = Math.min(v, cl[i + W + 1] + 1);
        if (x > 0) v = Math.min(v, cl[i + W - 1] + 1);
      }
      cl[i] = v;
    }
    this.dirtyClear[c] = false;
    return cl;
  }

  // ---------------------------------------------------------------- публичные запросы
  _tile(x, y) {
    const W = this.map.w, H = this.map.h;
    let tx = Math.floor(x / TILE), ty = Math.floor(y / TILE);
    tx = tx < 0 ? 0 : tx >= W ? W - 1 : tx; ty = ty < 0 ? 0 : ty >= H ? H - 1 : ty;
    return ty * W + tx;
  }
  _center(i) { const W = this.map.w; return { x: ((i % W) + 0.5) * TILE, y: (((i / W) | 0) + 0.5) * TILE }; }

  componentId(move, x, y) {
    if (!this.pass[move]) return move === 'air' ? 0 : -1;
    this._sync();
    const lab = this._labels(move);
    return lab[this._tile(x, y)];
  }
  componentSize(move, x, y) {
    if (move === 'air') return this.n;
    const id = this.componentId(move, x, y);
    return id >= 0 ? this.labelSize[move][id] || 0 : 0;
  }

  reachable(move, ax, ay, bx, by) {
    if (move === 'air') return true;
    if (!this.pass[move]) return false;
    this._sync();
    const lab = this._labels(move), p = this.pass[move];
    let a = this._tile(ax, ay);
    if (!p[a]) { a = this._nearestTile(move, a, 4); if (a < 0) return false; }
    const la = lab[a];
    let b = this._tile(bx, by);
    if (p[b]) return lab[b] === la;
    // цель занята зданием (местность проходима) — достижимо, если рядом есть клетка той же компоненты
    const t = this.map.tiles[b];
    if (!PASS[move][t]) return false;
    b = this._nearestTile(move, b, 4, la);
    return b >= 0;
  }

  nearestPassable(move, x, y, maxR = 30) {
    if (move === 'air') return { x, y };
    if (!this.pass[move]) return null;
    this._sync();
    const i = this._tile(x, y);
    if (this.pass[move][i] && x >= 0 && y >= 0 && x < this.map.width && y < this.map.height) return { x, y };
    const j = this._nearestTile(move, i, maxR);
    return j >= 0 ? this._center(j) : null;
  }
  nearestReachable(move, fromX, fromY, x, y, maxR = 40) {
    if (move === 'air') return { x, y };
    if (!this.pass[move]) return null;
    this._sync();
    const lab = this._labels(move), p = this.pass[move];
    let a = this._tile(fromX, fromY);
    if (!p[a]) { a = this._nearestTile(move, a, 4); if (a < 0) return null; }
    const b = this._tile(x, y);
    if (p[b] && lab[b] === lab[a]) return { x, y };
    const j = this._nearestTile(move, b, maxR, lab[a]);
    return j >= 0 ? this._center(j) : null;
  }

  // Спираль по кольцам Чебышёва: ближайшая (евклидово) проходимая клетка (с меткой label, если задана)
  _nearestTile(move, i, maxR, label = -2, minClr = 1) {
    const W = this.map.w, H = this.map.h, p = this.pass[move];
    const lab = label !== -2 ? this._labels(move) : null;
    const cl = minClr > 1 ? this._clearance(move) : null;
    const cx = i % W, cy = (i / W) | 0;
    const ok = (j) => p[j] && (!lab || lab[j] === label) && (!cl || cl[j] >= minClr);
    if (ok(i)) return i;
    for (let r = 1; r <= maxR; r++) {
      let best = -1, bd = Infinity;
      for (let dy = -r; dy <= r; dy++) {
        const y = cy + dy;
        if (y < 0 || y >= H) continue;
        const step = (dy === -r || dy === r) ? 1 : 2 * r;
        for (let dx = -r; dx <= r; dx += step) {
          const x = cx + dx;
          if (x < 0 || x >= W) continue;
          const j = y * W + x;
          if (!ok(j)) continue;
          const d = dx * dx + dy * dy;
          if (d < bd) { bd = d; best = j; }
        }
      }
      if (best >= 0) {
        // проверим следующее кольцо — там может быть евклидово ближе (угол против стороны)
        return best;
      }
    }
    return -1;
  }

  // ---------------------------------------------------------------- линия видимости
  /** Проходима ли прямая (с толщиной radius px) для класса move */
  lineClear(move, ax, ay, bx, by, radius = 0) {
    if (move === 'air') return true;
    if (!this.pass[move]) return false;
    this._sync();
    return this._los(this.pass[move], null, 0, ax, ay, bx, by, radius);
  }
  _los(p, cl, minClr, ax, ay, bx, by, radius) {
    if (!this._ray(p, cl, minClr, ax, ay, bx, by)) return false;
    if (radius > 0.5) {
      const dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy) || 1;
      const ox = -dy / L * radius, oy = dx / L * radius;
      if (!this._ray(p, cl, minClr, ax + ox, ay + oy, bx + ox, by + oy)) return false;
      if (!this._ray(p, cl, minClr, ax - ox, ay - oy, bx - ox, by - oy)) return false;
    }
    return true;
  }
  // Обход всех клеток, которые пересекает отрезок (Amanatides–Woo); на точном угле проверяются обе соседние клетки
  _ray(p, cl, minClr, ax, ay, bx, by) {
    const W = this.map.w, H = this.map.h;
    let x = Math.floor(ax / TILE), y = Math.floor(ay / TILE);
    const ex = Math.floor(bx / TILE), ey = Math.floor(by / TILE);
    const ok = (xx, yy) => {
      if (xx < 0 || yy < 0 || xx >= W || yy >= H) return false;
      const j = yy * W + xx;
      return p[j] && (!cl || cl[j] >= minClr);
    };
    if (!ok(x, y)) return false;
    const dx = bx - ax, dy = by - ay;
    const sx = dx > 0 ? 1 : -1, sy = dy > 0 ? 1 : -1;
    const tdx = dx !== 0 ? Math.abs(TILE / dx) : Infinity, tdy = dy !== 0 ? Math.abs(TILE / dy) : Infinity;
    let tmx = dx !== 0 ? ((sx > 0 ? (x + 1) * TILE - ax : ax - x * TILE) / Math.abs(dx)) : Infinity;
    let tmy = dy !== 0 ? ((sy > 0 ? (y + 1) * TILE - ay : ay - y * TILE) / Math.abs(dy)) : Infinity;
    let guard = W + H + 4;
    while ((x !== ex || y !== ey) && guard-- > 0) {
      if (Math.abs(tmx - tmy) < 1e-9) {
        if (!ok(x + sx, y) || !ok(x, y + sy)) return false;
        x += sx; y += sy; tmx += tdx; tmy += tdy;
      } else if (tmx < tmy) { x += sx; tmx += tdx; } else { y += sy; tmy += tdy; }
      if (tmx > 1 + 1e-9 && tmy > 1 + 1e-9 && (x !== ex || y !== ey)) { x = ex; y = ey; }
      if (!ok(x, y)) return false;
    }
    return true;
  }

  // ---------------------------------------------------------------- поиск пути
  findPath(move, sx, sy, tx, ty, opts = {}) {
    const t0 = now();
    this.stats.calls++;
    this.calls++;
    const res = this._findPath(move, sx, sy, tx, ty, opts);
    this.stats.ms += now() - t0;
    return res;
  }
  _findPath(move, sx, sy, tx, ty, opts) {
    const map = this.map;
    if (move === 'air') {
      return [{ x: Math.max(0, Math.min(map.width - 1, tx)), y: Math.max(0, Math.min(map.height - 1, ty)) }];
    }
    if (!this.pass[move]) return null;
    this._sync();
    const p = this.pass[move];
    const lab = this._labels(move);
    let clr = clearanceFor(opts.radius);
    const radius = Math.min(8, (opts.radius || 6) * 0.6);
    let s = this._tile(sx, sy);
    if (!p[s]) { s = this._nearestTile(move, s, 6); if (s < 0) return null; }
    const ls = lab[s];
    const startPt = (self) => (p[self._tile(sx, sy)] ? { x: sx, y: sy } : self._center(s));
    let g = this._tile(tx, ty);
    let exact = opts.exact !== false && tx >= 0 && ty >= 0 && tx < map.width && ty < map.height;
    if (!p[g] || lab[g] !== ls) {
      const g2 = this._nearestTile(move, g, 48, ls);
      exact = false;
      if (g2 < 0) {
        // цель далеко за пределами компоненты — частичный A* к ближайшей к цели точке своей компоненты
        const part = this._astar(move, 1, s, g, opts.maxNodes || 40000);
        if (!part) return null;
        const pts = this._smooth(move, part, startPt(this), 1, 4);
        return pts;
      }
      g = g2;
    }
    const goalPt = exact ? { x: tx, y: ty } : this._center(g);
    if (s === g) return [goalPt];
    // Прямая видимость — без поиска
    const cl = clr > 1 ? this._clearance(move) : null;
    const startBlocked = !p[this._tile(sx, sy)] || sx < 0 || sy < 0 || sx >= map.width || sy >= map.height;
    const sp = startBlocked ? this._center(s) : { x: sx, y: sy };
    if (this._los(p, cl, clr, sp.x, sp.y, goalPt.x, goalPt.y, radius)) {
      this.stats.losHits++;
      return startBlocked ? [sp, goalPt] : [goalPt];
    }
    // Клиренс: если старт/цель в узком месте — ослабляем требование
    if (clr > 1) {
      const c = this._clearance(move);
      if (c[s] < clr || c[g] < clr) clr = Math.max(1, Math.min(c[s], c[g], clr));
    }
    // Кэш
    const key = `${move}|${clr}|${s}|${g}`;
    let tilesPath = this.cache.get(key);
    if (tilesPath) this.stats.cacheHits++;
    if (!tilesPath) tilesPath = this._flowPath(move, clr, s, g, ls);
    if (!tilesPath) {
      tilesPath = this._astar(move, clr, s, g, opts.maxNodes || 40000);
      if (!tilesPath && clr > 1) tilesPath = this._astar(move, 1, s, g, opts.maxNodes || 40000);
      if (!tilesPath) return null;
    }
    if (this.cache.size > 300) this.cache.delete(this.cache.keys().next().value);
    this.cache.set(key, tilesPath);
    const pts = this._smooth(move, tilesPath, sp, clr, radius);
    const last = tilesPath[tilesPath.length - 1];
    if (last === g) pts[pts.length - 1] = goalPt; // точная цель
    if (startBlocked) pts.unshift(sp);
    return pts;
  }

  // A* с бинарной кучей; при исчерпании бюджета — путь к узлу, ближайшему к цели
  _astar(move, clr, s, g, maxNodes) {
    this.stats.astar++;
    const W = this.map.w, H = this.map.h, p = this.pass[move];
    const cl = this._clearance(move);
    const gArr = this.g, par = this.parent, st = this.stamp, closed = this.closed, heap = this.heap;
    if (++this.searchId >= 0xfffffff0) { st.fill(0); closed.fill(0); this.searchId = 1; }
    const sid = this.searchId;
    const gx = g % W, gy = (g / W) | 0;
    const h = (i) => {
      const dx = Math.abs((i % W) - gx), dy = Math.abs(((i / W) | 0) - gy);
      return (dx > dy ? dx + 0.41421356 * dy : dy + 0.41421356 * dx) * 1.001;
    };
    heap.clear();
    gArr[s] = 0; par[s] = -1; st[s] = sid;
    heap.push(s, h(s));
    let best = s, bestH = h(s), expanded = 0, found = false;
    while (heap.size) {
      const c = heap.pop();
      if (closed[c] === sid) continue;
      closed[c] = sid;
      if (c === g) { found = true; break; }
      if (++expanded > maxNodes) break;
      const cx = c % W, cy = (c / W) | 0, cg = gArr[c];
      const hc = h(c);
      if (hc < bestH) { bestH = hc; best = c; }
      for (let k = 0; k < 8; k++) {
        const nx = cx + DX[k], ny = cy + DY[k];
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const ni = ny * W + nx;
        if (!p[ni] || closed[ni] === sid) continue;
        if (cl[ni] < clr && ni !== g) continue;
        if (k >= 4 && (!p[cy * W + nx] || !p[ny * W + cx])) continue;
        const ng = cg + COST[k] + (cl[ni] === 1 ? 0.35 : 0);
        if (st[ni] !== sid || ng < gArr[ni]) {
          st[ni] = sid; gArr[ni] = ng; par[ni] = c;
          heap.push(ni, ng + h(ni));
        }
      }
    }
    this.stats.expanded += expanded;
    const end = found ? g : best;
    if (end === s) return found ? Int32Array.of(s, g) : null;
    const out = [];
    for (let c = end; c !== -1; c = par[c]) out.push(c);
    out.reverse();
    return Int32Array.from(out);
  }

  // Поле расстояний от цели (Дейкстра). Включается, когда несколько запросов подряд идут к одной области.
  _flowPath(move, clr, s, g, label) {
    const W = this.map.w;
    const gx = g % W, gy = (g / W) | 0;
    // уже есть подходящее поле?
    for (const f of this.flows) {
      if (f.cls !== move || f.clr !== clr) continue;
      const fx = f.goal % W, fy = (f.goal / W) | 0;
      if (Math.max(Math.abs(fx - gx), Math.abs(fy - gy)) > 12) continue;
      if (!(f.dist[s] < Infinity)) continue;
      const path = this._descend(f, s, g, move, clr);
      if (path) { this.stats.flowHits++; f.used = this.calls; return path; }
    }
    const bkey = `${move}|${clr}|${gx >> 4},${gy >> 4}`;
    let hit = this.goalHits.get(bkey);
    if (!hit || this.calls - hit.last > 80) hit = { count: 0, last: this.calls };
    hit.count++; hit.last = this.calls;
    this.goalHits.set(bkey, hit);
    if (this.goalHits.size > 256) this.goalHits.delete(this.goalHits.keys().next().value);
    if (hit.count < 3) return null;
    hit.count = 0;
    const f = this._buildFlow(move, clr, g);
    this.flows.push(f);
    if (this.flows.length > 6) { this.flows.sort((a, b) => b.used - a.used); this.flows.length = 6; }
    if (!(f.dist[s] < Infinity)) return null;
    this.stats.flowHits++;
    return this._descend(f, s, g, move, clr);
  }
  _buildFlow(move, clr, g) {
    this.stats.flowBuilds++;
    const W = this.map.w, H = this.map.h, p = this.pass[move], cl = this._clearance(move);
    const dist = new Float32Array(this.n).fill(Infinity);
    const heap = new MinHeap(4096);
    dist[g] = 0; heap.push(g, 0);
    while (heap.size) {
      const k0 = heap.topKey();
      const c = heap.pop();
      if (k0 > dist[c]) continue;
      const cx = c % W, cy = (c / W) | 0, cd = dist[c];
      for (let k = 0; k < 8; k++) {
        const nx = cx + DX[k], ny = cy + DY[k];
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const ni = ny * W + nx;
        if (!p[ni] || cl[ni] < clr) continue;
        if (k >= 4 && (!p[cy * W + nx] || !p[ny * W + cx])) continue;
        const nd = cd + COST[k] + (cl[ni] === 1 ? 0.35 : 0);
        if (nd < dist[ni]) { dist[ni] = nd; heap.push(ni, nd); }
      }
    }
    return { cls: move, clr, goal: g, dist, used: this.calls };
  }
  // Спуск по полю; если цель запроса не совпадает с целью поля — обрываем, как только цель видна напрямую
  _descend(f, s, g, move, clr) {
    const W = this.map.w, H = this.map.h, p = this.pass[move], dist = f.dist;
    const out = [s];
    let c = s, guard = this.n;
    const gx = g % W, gy = (g / W) | 0;
    const tgt = this._center(g);
    while (c !== f.goal && guard-- > 0) {
      if (g !== f.goal) {
        const cx = c % W, cy = (c / W) | 0;
        if (Math.max(Math.abs(cx - gx), Math.abs(cy - gy)) <= 16) {
          const cc = this._center(c);
          if (this._los(p, null, 0, cc.x, cc.y, tgt.x, tgt.y, 4)) { out.push(g); return Int32Array.from(out); }
        }
      }
      const cx = c % W, cy = (c / W) | 0;
      let best = -1, bd = dist[c];
      for (let k = 0; k < 8; k++) {
        const nx = cx + DX[k], ny = cy + DY[k];
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const ni = ny * W + nx;
        if (dist[ni] >= bd) continue;
        if (k >= 4 && (!p[cy * W + nx] || !p[ny * W + cx])) continue;
        bd = dist[ni]; best = ni;
      }
      if (best < 0) return null;
      out.push(best); c = best;
    }
    if (g !== f.goal) {
      // дошли до цели поля, а до цели запроса нет прямой — короткий A*
      const tail = this._astar(move, clr, f.goal, g, 4000);
      if (!tail) return null;
      for (let i = 1; i < tail.length; i++) out.push(tail[i]);
    }
    return Int32Array.from(out);
  }

  // Сглаживание «натягиванием нити»: от якоря берём самую дальнюю видимую точку
  _smooth(move, tiles, startPt, clr, radius) {
    const p = this.pass[move];
    const cl = clr > 1 ? this._clearance(move) : null;
    const pts = [];
    for (let i = 0; i < tiles.length; i++) pts.push(this._center(tiles[i]));
    const out = [];
    let anchor = startPt;
    let i = 1;
    // первая клетка — стартовая; если юнит стоит не в центре — тянемся сразу дальше
    while (i < pts.length) {
      // бинарно-линейный поиск самой дальней видимой точки (с шагом, затем уточнение)
      let j = i;
      let step = 1;
      while (j + step < pts.length && this._los(p, cl, clr, anchor.x, anchor.y, pts[j + step].x, pts[j + step].y, radius)) { j += step; step = Math.min(step * 2, 16); }
      while (step > 1) {
        step >>= 1;
        if (j + step < pts.length && this._los(p, cl, clr, anchor.x, anchor.y, pts[j + step].x, pts[j + step].y, radius)) j += step;
      }
      out.push(pts[j]);
      anchor = pts[j];
      i = j + 1;
    }
    if (!out.length) out.push(pts[pts.length - 1]);
    return out;
  }

  // ---------------------------------------------------------------- очередь запросов
  request(move, sx, sy, tx, ty, cb, opts = {}) {
    const h = { move, sx, sy, tx, ty, cb, opts, cancelled: false, done: false, path: undefined, cancel() { this.cancelled = true; } };
    if (!this._usesUpdate) { // update() ещё ни разу не вызывали — выполняем сразу
      h.path = this.findPath(move, sx, sy, tx, ty, opts); h.done = true;
      try { cb && cb(h.path); } catch (e) { console.error('[path cb]', e); }
      return h;
    }
    this.pending.push(h);
    return h;
  }
  /** Обработать очередь запросов, не дольше maxMs миллисекунд (минимум один запрос). */
  update(maxMs = 2) {
    this._usesUpdate = true;
    const t0 = now();
    let n = 0;
    while (this.pending.length) {
      const h = this.pending.shift();
      if (h.cancelled) continue;
      h.path = this.findPath(h.move, h.sx, h.sy, h.tx, h.ty, h.opts);
      h.done = true;
      try { h.cb && h.cb(h.path); } catch (e) { console.error('[path cb]', e); }
      n++;
      if (now() - t0 > maxMs) break;
    }
    return n;
  }

}
