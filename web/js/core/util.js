// Утилиты без DOM. Владелец: ядро.

export class RNG {
  constructor(seed = 1) { this.s = (seed >>> 0) || 1; }
  next() { // mulberry32
    let t = (this.s += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  range(a, b) { return a + (b - a) * this.next(); }
  int(a, b) { return Math.floor(this.range(a, b + 1)); }
  pick(arr) { return arr[Math.floor(this.next() * arr.length)]; }
}

export class Emitter {
  constructor() { this.h = new Map(); }
  on(evt, fn) {
    if (!this.h.has(evt)) this.h.set(evt, new Set());
    this.h.get(evt).add(fn);
    return () => this.h.get(evt)?.delete(fn);
  }
  emit(evt, ...args) {
    const s = this.h.get(evt);
    if (s) for (const fn of s) { try { fn(...args); } catch (err) { console.error(`[event ${evt}]`, err); } }
  }
}

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const dist2 = (ax, ay, bx, by) => { const dx = bx - ax, dy = by - ay; return dx * dx + dy * dy; };
export const dist = (ax, ay, bx, by) => Math.sqrt(dist2(ax, ay, bx, by));
export const angleTo = (ax, ay, bx, by) => Math.atan2(by - ay, bx - ax);
export function normAngle(a) { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; }
export function turnToward(cur, target, maxStep) {
  const d = normAngle(target - cur);
  if (Math.abs(d) <= maxStep) return target;
  return normAngle(cur + Math.sign(d) * maxStep);
}

// Пространственный хеш для быстрых запросов по радиусу. Пересобирается каждый тик.
export class SpatialHash {
  constructor(cell = 80) { this.cell = cell; this.map = new Map(); }
  clear() { this.map.clear(); }
  key(cx, cy) { return (cx + 4096) * 8192 + (cy + 4096); }
  insert(e) {
    const k = this.key(Math.floor(e.x / this.cell), Math.floor(e.y / this.cell));
    let b = this.map.get(k);
    if (!b) { b = []; this.map.set(k, b); }
    b.push(e);
  }
  // Возвращает сущности, центр которых в радиусе r (+ их собственный радиус, если withRadius)
  query(x, y, r, filter = null, out = []) {
    const c = this.cell;
    const x0 = Math.floor((x - r - 64) / c), x1 = Math.floor((x + r + 64) / c);
    const y0 = Math.floor((y - r - 64) / c), y1 = Math.floor((y + r + 64) / c);
    for (let cx = x0; cx <= x1; cx++) for (let cy = y0; cy <= y1; cy++) {
      const b = this.map.get(this.key(cx, cy));
      if (!b) continue;
      for (const e of b) {
        if (e.dead) continue;
        const rr = r + (e.def.radius || 0);
        if (dist2(x, y, e.x, e.y) <= rr * rr && (!filter || filter(e))) out.push(e);
      }
    }
    return out;
  }
}
