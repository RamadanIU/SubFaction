// Детерминированный градиентный шум (Perlin-подобный) и fbm без внешних библиотек.
// Владелец: «Мир». Без DOM.
import { RNG } from '../core/util.js';

const GX = new Float32Array([1, -1, 1, -1, 1.4142, -1.4142, 0, 0]);
const GY = new Float32Array([1, 1, -1, -1, 0, 0, 1.4142, -1.4142]);

export class Perlin {
  /** period > 0 — шум тайлится с этим периодом решётки (<= 256). */
  constructor(seed = 1, period = 0) {
    const rng = new RNG((seed * 2654435761) >>> 0 || 7);
    const p = new Uint8Array(256);
    for (let i = 0; i < 256; i++) p[i] = i;
    for (let i = 255; i > 0; i--) { const j = Math.floor(rng.next() * (i + 1)); const t = p[i]; p[i] = p[j]; p[j] = t; }
    this.perm = new Uint8Array(512);
    for (let i = 0; i < 512; i++) this.perm[i] = p[i & 255];
    this.period = period | 0;
  }
  // Значение примерно в [-1, 1]
  noise(x, y) {
    const P = this.period, perm = this.perm;
    let ix = Math.floor(x), iy = Math.floor(y);
    const fx = x - ix, fy = y - iy;
    let ix1, iy1;
    if (P > 0) {
      ix = ((ix % P) + P) % P; iy = ((iy % P) + P) % P;
      ix1 = (ix + 1) % P; iy1 = (iy + 1) % P;
    } else {
      ix &= 255; iy &= 255; ix1 = (ix + 1) & 255; iy1 = (iy + 1) & 255;
    }
    const h00 = perm[perm[ix] + iy] & 7, h10 = perm[perm[ix1] + iy] & 7;
    const h01 = perm[perm[ix] + iy1] & 7, h11 = perm[perm[ix1] + iy1] & 7;
    const n00 = GX[h00] * fx + GY[h00] * fy;
    const n10 = GX[h10] * (fx - 1) + GY[h10] * fy;
    const n01 = GX[h01] * fx + GY[h01] * (fy - 1);
    const n11 = GX[h11] * (fx - 1) + GY[h11] * (fy - 1);
    const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
    const v = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
    const a = n00 + (n10 - n00) * u, b = n01 + (n11 - n01) * u;
    return (a + (b - a) * v) * 0.9;
  }
  // Фрактальный шум, ~[-1, 1]
  fbm(x, y, oct = 4, lac = 2, gain = 0.5) {
    let s = 0, a = 1, f = 1, norm = 0;
    for (let i = 0; i < oct; i++) {
      s += a * this.noise(x * f + i * 17.13, y * f - i * 31.7);
      norm += a; a *= gain; f *= lac;
    }
    return s / norm;
  }
  // «Хребтовый» шум, [0, 1], пики около 1
  ridged(x, y, oct = 4) {
    let s = 0, a = 1, f = 1, norm = 0;
    for (let i = 0; i < oct; i++) {
      const n = 1 - Math.abs(this.noise(x * f + i * 11.3, y * f + i * 5.1));
      s += a * n * n; norm += a; a *= 0.5; f *= 2;
    }
    return s / norm;
  }
}

// Тайлящаяся текстура шума size x size (значения 0..1) — для рендера местности.
export function tileableNoise(seed, size, period, oct = 4) {
  const out = new Float32Array(size * size);
  let min = Infinity, max = -Infinity;
  const ps = [];
  for (let o = 0; o < oct; o++) ps.push(new Perlin(seed + o * 101, period << o));
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let s = 0, a = 1, norm = 0;
    for (let o = 0; o < oct; o++) {
      const k = (period << o) / size;
      s += a * ps[o].noise(x * k, y * k);
      norm += a; a *= 0.5;
    }
    const v = s / norm;
    out[y * size + x] = v;
    if (v < min) min = v; if (v > max) max = v;
  }
  const d = max - min || 1;
  for (let i = 0; i < out.length; i++) out[i] = (out[i] - min) / d;
  return out;
}

export const smoothstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
