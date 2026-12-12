// Отрисовка местности (DOM-модуль): процедурные текстуры, плавные береговые линии, рельеф с тенями,
// деревья, месторождения, анимированные блики на воде, туман войны с мягкими краями, миникарта.
// Владелец: «Мир».
//
// Устройство:
//   TerrainPainter (без DOM) — попиксельная генерация RGBA для любого прямоугольника мира с шагом step:
//     поля по клеткам (вода, глубина, скалы, высота скал, песок, грунт, рельеф) билинейно интерполируются
//     между центрами клеток и «шумятся» — получаются неквадратные, органичные границы.
//   TerrainRenderer — кеширует чанки 256x256 px мира в offscreen canvas (LOD 1 и 1/2), рисует только видимые,
//     при сильном отдалении — уменьшенную копию всей карты (она же — миникарта). Генерация чанков ограничена
//     бюджетом времени на кадр; пока чанка нет, под ним видна уменьшенная копия.
import { TILE, T } from '../core/constants.js';
import { tileableNoise, Perlin } from './noise.js';

const CH = 256; // размер чанка в px мира
const LOD_SCALE = [1, 0.5, 2]; // 0 — 1:1, 1 — половинное разрешение, 2 — двойное (крупный план)

// ---- Палитры тем (RGB 0..255) ----
const BASE_PAL = {
  grassA: [62, 92, 40], grassB: [104, 124, 58], grassDry: [128, 126, 70],
  dirtA: [104, 84, 60], dirtB: [138, 112, 80],
  sand: [204, 186, 142], sandWet: [146, 128, 94],
  rockA: [104, 100, 94], rockB: [148, 142, 130],
  shallow: [64, 134, 128], deep: [22, 62, 84], deepest: [12, 34, 56],
  foam: [226, 236, 232],
  trees: 'broadleaf',
};
const PALETTES = {
  temperate: { ...BASE_PAL },
  coast: { ...BASE_PAL, grassA: [64, 96, 46], grassB: [100, 124, 66], shallow: [60, 140, 140], deep: [20, 64, 92] },
  tropical: { ...BASE_PAL, grassA: [56, 104, 42], grassB: [96, 138, 56], sand: [226, 208, 160], sandWet: [170, 150, 108], shallow: [52, 168, 170], deep: [18, 84, 118], deepest: [10, 44, 84], trees: 'palm' },
  desert: { ...BASE_PAL, grassA: [120, 114, 66], grassB: [150, 138, 84], grassDry: [168, 150, 96], dirtA: [150, 100, 64], dirtB: [180, 128, 84], sand: [214, 176, 122], sandWet: [160, 126, 86], rockA: [138, 90, 64], rockB: [182, 128, 92], shallow: [72, 138, 128], deep: [30, 78, 92], trees: 'shrub' },
  volcanic: { ...BASE_PAL, grassA: [64, 84, 44], grassB: [96, 108, 58], dirtA: [74, 64, 56], dirtB: [100, 88, 76], sand: [150, 140, 120], sandWet: [100, 92, 80], rockA: [64, 60, 60], rockB: [104, 98, 94], shallow: [60, 118, 116], deep: [24, 56, 70], trees: 'conifer' },
  delta: { ...BASE_PAL, grassA: [64, 96, 46], grassB: [98, 122, 62], dirtA: [96, 84, 60], dirtB: [124, 108, 78], shallow: [78, 128, 108], deep: [34, 70, 76], deepest: [22, 50, 60] },
};

const smooth = (a, b, x) => { let t = (x - a) / (b - a); t = t < 0 ? 0 : t > 1 ? 1 : t; return t * t * (3 - 2 * t); };
function hash2(x, y, s = 0) {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(s | 0, 2147483647)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

// ---------------------------------------------------------------------------------------------
// Попиксельный художник (без DOM — тестируется в Node)
export class TerrainPainter {
  constructor(map) {
    this.map = map;
    this.pal = PALETTES[map.theme] || PALETTES.temperate;
    const seed = (map.seed || 1) >>> 0;
    this.NL = tileableNoise(seed + 11, 256, 4, 4);   // крупные пятна (сэмплируется с шагом 1/2 => период 512px)
    this.NM = tileableNoise(seed + 23, 256, 16, 4);  // средние детали (~16px)
    this.NH = tileableNoise(seed + 37, 128, 32, 2);  // зерно (~4px)
    this._buildFields();
  }

  _buildFields() {
    const m = this.map, W = m.w, H = m.h, n = W * H, tiles = m.tiles;
    const F = 9; // W, D, R, Hx, Hy, S, Dt, Ex, Ey
    this.F = F;
    const f = new Float32Array(n * F);
    const water = new Float32Array(n), rock = new Float32Array(n), sand = new Float32Array(n), dirt = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const t = tiles[i];
      water[i] = t === T.DEEP || t === T.SHALLOW ? 1 : 0;
      rock[i] = t === T.ROCK ? 1 : 0;
      sand[i] = t === T.SAND || water[i] ? 1 : 0;
      dirt[i] = t === T.DIRT || t === T.ROCK ? 1 : 0;
    }
    // Глубина: расстояние от суши по воде
    const depth = this._distField((i) => water[i] === 1, 10);
    for (let i = 0; i < n; i++) {
      if (!water[i]) { depth[i] = 0; continue; }
      const d = (depth[i] - 0.5) / 6;
      depth[i] = tiles[i] === T.SHALLOW ? Math.min(0.22, 0.08 + d * 0.5) : Math.min(1, 0.3 + d);
    }
    this._blur(depth, 2);
    // Высота скал
    const rh = this._distField((i) => rock[i] === 1, 6);
    for (let i = 0; i < n; i++) rh[i] = rock[i] ? Math.min(1, 0.35 + rh[i] * 0.22) : 0;
    this._blur(rh, 2);
    // Рельеф суши
    const elev = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const e = m.elev ? m.elev[i] : 0.2;
      elev[i] = Math.max(0.04, Math.min(0.62, e));
    }
    this._blur(elev, 2);
    const s2 = sand.slice(), d2 = dirt.slice();
    this._blur(s2, 1, 0.35); this._blur(d2, 1, 0.35);
    const g = (a, x, y) => a[Math.min(H - 1, Math.max(0, y)) * W + Math.min(W - 1, Math.max(0, x))];
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x, o = i * F;
      f[o] = water[i];
      f[o + 1] = depth[i];
      f[o + 2] = rock[i];
      f[o + 3] = (g(rh, x + 1, y) - g(rh, x - 1, y)) * 0.5;
      f[o + 4] = (g(rh, x, y + 1) - g(rh, x, y - 1)) * 0.5;
      f[o + 5] = s2[i];
      f[o + 6] = d2[i];
      f[o + 7] = (g(elev, x + 1, y) - g(elev, x - 1, y)) * 0.5;
      f[o + 8] = (g(elev, x, y + 1) - g(elev, x, y - 1)) * 0.5;
    }
    this.fields = f;
    this.rockF = rock;
    // Клетки рядом со скалами (для расчёта тени)
    const near = new Uint8Array(n);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      let r = 0;
      for (let dy = -1; dy <= 0 && !r; dy++) for (let dx = -1; dx <= 0; dx++) if (g(rock, x + dx, y + dy)) { r = 1; break; }
      near[y * W + x] = r;
    }
    this.nearRock = near;
  }
  _distField(inside, cap) {
    const m = this.map, W = m.w, H = m.h, n = W * H;
    const d = new Float32Array(n), q = new Int32Array(n);
    let qt = 0;
    for (let i = 0; i < n; i++) {
      if (!inside(i)) { d[i] = 0; continue; }
      d[i] = Infinity;
      const x = i % W, y = (i / W) | 0;
      let edge = false;
      for (let k = 0; k < 4 && !edge; k++) {
        const nx = x + (k === 0 ? 1 : k === 1 ? -1 : 0), ny = y + (k === 2 ? 1 : k === 3 ? -1 : 0);
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        if (!inside(ny * W + nx)) edge = true;
      }
      if (edge) { d[i] = 1; q[qt++] = i; }
    }
    let qh = 0;
    while (qh < qt) {
      const c = q[qh++], x = c % W, y = (c / W) | 0, dc = d[c];
      if (dc >= cap) continue;
      for (let k = 0; k < 4; k++) {
        const nx = x + (k === 0 ? 1 : k === 1 ? -1 : 0), ny = y + (k === 2 ? 1 : k === 3 ? -1 : 0);
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const ni = ny * W + nx;
        if (d[ni] > dc + 1) { d[ni] = dc + 1; q[qt++] = ni; }
      }
    }
    for (let i = 0; i < n; i++) if (d[i] === Infinity) d[i] = cap;
    return d;
  }
  _blur(a, passes = 1, amt = 1) {
    const W = this.map.w, H = this.map.h, tmp = new Float32Array(a.length);
    for (let p = 0; p < passes; p++) {
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        let s = 0, c = 0;
        for (let dy = -1; dy <= 1; dy++) {
          const yy = y + dy; if (yy < 0 || yy >= H) continue;
          for (let dx = -1; dx <= 1; dx++) {
            const xx = x + dx; if (xx < 0 || xx >= W) continue;
            const w = (dx ? 1 : 2) * (dy ? 1 : 2);
            s += a[yy * W + xx] * w; c += w;
          }
        }
        const i = y * W + x;
        tmp[i] = a[i] + (s / c - a[i]) * amt;
      }
      a.set(tmp);
    }
  }
  // Билинейная выборка одного поля (k) в мировых координатах
  sample(k, X, Y) {
    const W = this.map.w, H = this.map.h, F = this.F, f = this.fields;
    let gx = X / TILE - 0.5, gy = Y / TILE - 0.5;
    if (gx < 0) gx = 0; if (gy < 0) gy = 0;
    if (gx > W - 1.001) gx = W - 1.001; if (gy > H - 1.001) gy = H - 1.001;
    const i = gx | 0, j = gy | 0, fx = gx - i, fy = gy - j;
    const o = (j * W + i) * F + k;
    const a = f[o] + (f[o + F] - f[o]) * fx;
    const b = f[o + W * F] + (f[o + W * F + F] - f[o + W * F]) * fx;
    return a + (b - a) * fy;
  }

  /**
   * Заполнить RGBA-буфер buf (pw x ph) для области мира, начиная с (wx0, wy0), шаг step px мира на пиксель.
   */
  paint(buf, pw, ph, wx0, wy0, step) {
    const m = this.map, W = m.w, H = m.h, F = this.F, f = this.fields, pal = this.pal;
    const NL = this.NL, NM = this.NM, NH = this.NH;
    const nearRock = this.nearRock;
    // Диапазон столбцов клеток
    const gx0 = (wx0 + 0.5 * step) / TILE - 0.5, gx1 = (wx0 + (pw - 0.5) * step) / TILE - 0.5;
    const i0 = Math.max(0, Math.floor(gx0)), i1 = Math.min(W - 1, Math.floor(gx1) + 1);
    const ncol = i1 - i0 + 1;
    const col = new Float32Array(ncol * F);
    // Предрасчёт координат столбцов пикселей
    const pxI = new Int32Array(pw), pxF = new Float32Array(pw), pxX = new Int32Array(pw);
    for (let px = 0; px < pw; px++) {
      const X = wx0 + (px + 0.5) * step;
      let gx = X / TILE - 0.5;
      if (gx < 0) gx = 0; if (gx > W - 1.0001) gx = W - 1.0001;
      let i = Math.floor(gx);
      if (i < i0) i = i0; if (i >= i1) i = Math.max(i0, i1 - 1);
      pxI[px] = (i - i0) * F; pxF[px] = Math.min(1, Math.max(0, gx - i)); pxX[px] = X | 0;
    }
    const [gAr, gAg, gAb] = pal.grassA, [gBr, gBg, gBb] = pal.grassB, [gDr, gDg, gDb] = pal.grassDry;
    const [dAr, dAg, dAb] = pal.dirtA, [dBr, dBg, dBb] = pal.dirtB;
    const [sr0, sg0, sb0] = pal.sand, [swr, swg, swb] = pal.sandWet;
    const [rAr, rAg, rAb] = pal.rockA, [rBr, rBg, rBb] = pal.rockB;
    const [shr, shg, shb] = pal.shallow, [dpr, dpg, dpb] = pal.deep, [dsr, dsg, dsb] = pal.deepest;
    const [fr, fg, fb] = pal.foam;
    let o = 0;
    for (let py = 0; py < ph; py++) {
      const Y = wy0 + (py + 0.5) * step;
      let gy = Y / TILE - 0.5;
      if (gy < 0) gy = 0; if (gy > H - 1.0001) gy = H - 1.0001;
      const j = Math.min(H - 2, Math.floor(gy)), fy = Math.min(1, Math.max(0, gy - j));
      const j2 = Math.min(H - 1, j + 1);
      // вертикальная интерполяция для всех столбцов
      for (let c = 0; c < ncol; c++) {
        const a = (j * W + i0 + c) * F, b = (j2 * W + i0 + c) * F, d = c * F;
        for (let k = 0; k < F; k++) col[d + k] = f[a + k] + (f[b + k] - f[a + k]) * fy;
      }
      const Yi = Y | 0;
      const rowL = ((Yi >> 1) & 255) << 8, rowL2 = (((Yi >> 1) + 97) & 255) << 8;
      const rowM = (Yi & 255) << 8, rowM2 = ((Yi + 131) & 255) << 8, rowH = (Yi & 127) << 7;
      const ty = Math.min(H - 1, Math.max(0, Math.floor(Y / TILE)));
      for (let px = 0; px < pw; px++, o += 4) {
        const ci = pxI[px], fx = pxF[px], cj = ci + F;
        const w = col[ci] + (col[cj] - col[ci]) * fx;
        const dep = col[ci + 1] + (col[cj + 1] - col[ci + 1]) * fx;
        const r = col[ci + 2] + (col[cj + 2] - col[ci + 2]) * fx;
        const Xi = pxX[px];
        const nl = NL[rowL | ((Xi >> 1) & 255)];
        const nl2 = NL[rowL2 | (((Xi >> 1) + 53) & 255)];
        const nm = NM[rowM | (Xi & 255)];
        const nm2 = NM[rowM2 | ((Xi + 71) & 255)];
        const nh = NH[rowH | (Xi & 127)];
        let R, G, B;
        const rr = r + (nm - 0.5) * 0.5 + (nl - 0.5) * 0.25;
        const ww = w + (nm - 0.5) * 0.34 + (nl2 - 0.5) * 0.28;
        if (rr > 0.5) {
          // ---- скалы: объём по градиенту высоты, трещины, слоистость
          const hx = (col[ci + 3] + (col[cj + 3] - col[ci + 3]) * fx) * 3.2;
          const hy = (col[ci + 4] + (col[cj + 4] - col[ci + 4]) * fx) * 3.2;
          const nz = 1 / Math.sqrt(hx * hx + hy * hy + 1);
          let lam = (hx + hy + 1) * nz * 0.57735; // свет с северо-запада
          lam = 0.42 + lam * 1.05 + (nm2 - 0.5) * 0.25;
          const t = nm * 0.7 + nh * 0.3;
          R = rAr + (rBr - rAr) * t; G = rAg + (rBg - rAg) * t; B = rAb + (rBb - rAb) * t;
          const crack = 1 - smooth(0, 0.035, Math.abs(nm2 - 0.5));
          const strata = 0.94 + 0.06 * Math.sin((Xi * 0.13 + Yi * 0.21) + nl * 14);
          let k = lam * strata * (1 - crack * 0.38) * (0.88 + nh * 0.24);
          const edge = smooth(0.5, 0.62, rr);
          k *= 0.72 + 0.28 * edge; // тёмный подножный край
          R *= k; G *= k; B *= k;
        } else if (ww > 0.5) {
          // ---- вода: дно просвечивает на мелководье, глубина темнее, пена у берега
          const dd = dep + (nl - 0.5) * 0.1;
          let wr, wg, wb;
          if (dd < 0.35) { const t = dd / 0.35; wr = shr + (dpr - shr) * t; wg = shg + (dpg - shg) * t; wb = shb + (dpb - shb) * t; }
          else { const t = Math.min(1, (dd - 0.35) / 0.65); wr = dpr + (dsr - dpr) * t; wg = dpg + (dsg - dpg) * t; wb = dpb + (dsb - dpb) * t; }
          const a = 0.35 + 0.65 * smooth(0.02, 0.3, dd);
          const bk = 0.72 + 0.3 * nm;
          R = sr0 * bk + (wr - sr0 * bk) * a; G = sg0 * bk + (wg - sg0 * bk) * a; B = sb0 * bk + (wb - sb0 * bk) * a;
          const wave = 0.95 + 0.1 * NM[(((Yi * 2) & 255) << 8) | (((Xi >> 1) + 40) & 255)];
          R *= wave; G *= wave; B *= wave;
          const foam = (1 - smooth(0.5, 0.58, ww)) * (0.35 + 0.65 * nh) * 0.7;
          if (foam > 0) { R += (fr - R) * foam; G += (fg - G) * foam; B += (fb - B) * foam; }
        } else {
          // ---- суша: трава / грунт / песок с органичными переходами
          const s = col[ci + 5] + (col[cj + 5] - col[ci + 5]) * fx;
          const dt = col[ci + 6] + (col[cj + 6] - col[ci + 6]) * fx;
          const sw = smooth(0.4, 0.62, s + (nm - 0.5) * 0.45 + (nh - 0.5) * 0.12);
          const dw = smooth(0.38, 0.62, dt + (nl - 0.5) * 0.4 + (nm2 - 0.5) * 0.32);
          // трава
          const gv = nl2;
          let gr = gAr + (gBr - gAr) * gv, gg = gAg + (gBg - gAg) * gv, gb = gAb + (gBb - gAb) * gv;
          const dry = smooth(0.62, 0.9, nl) * 0.6;
          gr += (gDr - gr) * dry; gg += (gDg - gg) * dry; gb += (gDb - gb) * dry;
          const tuft = 0.8 + 0.4 * nh - 0.14 * smooth(0.55, 0.8, nm);
          gr *= tuft; gg *= tuft; gb *= tuft;
          // грунт
          const dk = 0.84 + 0.3 * nh + (nh > 0.86 ? 0.18 : 0);
          const dr = (dAr + (dBr - dAr) * nm) * dk, dg = (dAg + (dBg - dAg) * nm) * dk, db = (dAb + (dBb - dAb) * nm) * dk;
          // песок с рябью
          const rip = 0.95 + 0.06 * Math.sin(Xi * 0.42 + Yi * 0.2 + nm * 10) + (nh - 0.5) * 0.06;
          const sr = sr0 * rip, sg = sg0 * rip, sb = sb0 * rip;
          R = gr + (dr - gr) * dw; G = gg + (dg - gg) * dw; B = gb + (db - gb) * dw;
          R += (sr - R) * sw; G += (sg - G) * sw; B += (sb - B) * sw;
          // мокрый песок у кромки воды
          const wet = smooth(0.3, 0.5, ww);
          if (wet > 0) { const k = wet * 0.7; R += (swr - R) * k; G += (swg - G) * k; B += (swb - B) * k; }
          // рельеф
          const ex = col[ci + 7] + (col[cj + 7] - col[ci + 7]) * fx;
          const ey = col[ci + 8] + (col[cj + 8] - col[ci + 8]) * fx;
          let sh = 1 + (ex + ey) * 3;
          // тень и затенение у подножия скал
          if (r > 0.01 || nearRock[ty * W + Math.min(W - 1, (Xi / TILE) | 0)]) {
            const up = this.sample(2, Xi - 9, Yi - 9);
            const cast = up - r;
            if (cast > 0) sh *= 1 - Math.min(0.5, cast * 0.75);
            sh *= 1 - 0.32 * smooth(0.2, 0.5, rr);
          }
          sh = sh < 0.6 ? 0.6 : sh > 1.2 ? 1.2 : sh;
          R *= sh; G *= sh; B *= sh;
        }
        buf[o] = R; buf[o + 1] = G; buf[o + 2] = B; buf[o + 3] = 255;
      }
    }
  }

  // ---- Растительность: детерминированно по клеткам ----
  buildTrees() {
    const m = this.map, W = m.w, H = m.h, tiles = m.tiles;
    const per = new Perlin((m.seed || 1) + 991);
    const out = new Uint8Array(W * H);
    const starts = m.allStarts || m.starts || [];
    const pools = m.pools || [];
    const kind = this.pal.trees;
    for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
      const i = y * W + x, t = tiles[i];
      if (t !== T.GRASS && t !== T.DIRT && t !== T.SAND) continue;
      let bad = false;
      for (let dy = -1; dy <= 1 && !bad; dy++) for (let dx = -1; dx <= 1; dx++) {
        const tt = tiles[(y + dy) * W + x + dx];
        if (tt === T.DEEP || tt === T.SHALLOW || tt === T.ROCK) { if (!(kind === 'palm' && tt === T.SHALLOW && t === T.SAND)) { bad = true; break; } }
      }
      if (bad) continue;
      const cx = (x + 0.5) * TILE, cy = (y + 0.5) * TILE;
      if (starts.some((s) => (s.x - cx) ** 2 + (s.y - cy) ** 2 < (8 * TILE) ** 2)) continue;
      if (pools.some((p) => (p.x - cx) ** 2 + (p.y - cy) ** 2 < (2.6 * TILE) ** 2)) continue;
      const f = per.fbm(x / 11, y / 11, 3);
      const rnd = hash2(x, y, 7);
      let n = 0;
      if (kind === 'palm') { if (t === T.SAND || t === T.GRASS) n = f > 0.05 ? (rnd < 0.5 ? 1 : 0) : rnd < 0.06 ? 1 : 0; }
      else if (kind === 'shrub') { n = f > 0.25 ? (rnd < 0.35 ? 1 : 0) : rnd < 0.02 ? 1 : 0; }
      else if (t === T.SAND) n = rnd < 0.01 ? 1 : 0;
      else {
        const dens = t === T.DIRT ? 0.5 : 1;
        if (f > 0.22) n = rnd < 0.85 * dens ? (rnd < 0.4 ? 3 : 2) : 0;
        else if (f > 0.08) n = rnd < 0.35 * dens ? 1 : 0;
        else n = rnd < 0.025 * dens ? 1 : 0;
      }
      out[i] = n;
    }
    this.trees = out;
    return out;
  }
}

// ---------------------------------------------------------------------------------------------
function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.ceil(w)); c.height = Math.max(1, Math.ceil(h));
  return c;
}

export class TerrainRenderer {
  constructor(map) {
    this.map = map;
    this.painter = new TerrainPainter(map);
    this.pal = this.painter.pal;
    this.painter.buildTrees();
    this.cache = new Map();   // key -> {canvas, used, px}
    this.cachePx = 0;
    this.maxPx = 7.5e6;
    this.frame = 0;
    this.genBudgetMs = 5;    // мс на кадр на генерацию чанков
    this._imgData = new Map();
    this._imgPool = new Map();
    this.jobs = new Map();
    this._makeTreeSprites();
    this._makePoolSprites();
    this._makeGlints();
    // Уменьшенная копия карты (и миникарта)
    const ovPerTile = Math.max(2, Math.min(8, Math.round(640 / Math.max(map.w, map.h))));
    this.ovScale = ovPerTile / TILE;
    this.overview = this._renderRegion(0, 0, map.width, map.height, 1 / this.ovScale, true);
    // Туман
    this._fogCanvas = null; this._fogVer = -1; this._fogTeam = null; this._fogAlpha = null; this._fogTarget = null; this._fogT = 0;
  }

  // ---- Генерация участка в canvas ----
  _renderRegion(wx, wy, ww, wh, step, overview = false) {
    const pw = Math.ceil(ww / step), ph = Math.ceil(wh / step);
    const c = makeCanvas(pw, ph);
    const ctx = c.getContext('2d');
    const key = pw + 'x' + ph;
    let img = this._imgData.get(key);
    if (!img) { img = ctx.createImageData(pw, ph); if (!overview) this._imgData.set(key, img); }
    this.painter.paint(img.data, pw, ph, wx, wy, step);
    ctx.putImageData(img, 0, 0);
    this._drawDecor(ctx, wx, wy, ww + step, wh + step, 1 / step, overview);
    return c;
  }
  _drawDecor(ctx, wx, wy, ww, wh, scale, overview) {
    const m = this.map, W = m.w, trees = this.painter.trees, sprites = this.treeSprites;
    const tx0 = Math.max(0, Math.floor(wx / TILE) - 1), ty0 = Math.max(0, Math.floor(wy / TILE) - 1);
    const tx1 = Math.min(W - 1, Math.ceil((wx + ww) / TILE) + 1), ty1 = Math.min(m.h - 1, Math.ceil((wy + wh) / TILE) + 1);
    ctx.save();
    ctx.setTransform(scale, 0, 0, scale, -wx * scale, -wy * scale);
    for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) {
      const n = trees[ty * W + tx];
      if (!n) continue;
      for (let k = 0; k < n; k++) {
        const h1 = hash2(tx, ty, 31 + k), h2 = hash2(tx, ty, 57 + k), h3 = hash2(tx, ty, 77 + k);
        const x = (tx + 0.15 + 0.7 * h1) * TILE, y = (ty + 0.15 + 0.7 * h2) * TILE;
        const spr = sprites[(h3 * sprites.length) | 0];
        const s = spr.size * (0.75 + 0.5 * hash2(tx, ty, 91 + k));
        if (overview) {
          ctx.globalAlpha = 0.9;
          ctx.drawImage(spr.canvas, x - s * 0.5, y - s * 0.5, s, s);
        } else ctx.drawImage(spr.canvas, x - s * 0.5, y - s * 0.5, s, s);
      }
    }
    ctx.restore();
  }

  _makeTreeSprites() {
    const kind = this.pal.trees;
    this.treeSprites = [];
    const R = 2; // сверхвыборка
    const variants = 6;
    for (let v = 0; v < variants; v++) {
      const size = kind === 'shrub' ? 12 + v : kind === 'palm' ? 22 + v * 1.5 : kind === 'conifer' ? 14 + v * 1.2 : 16 + v * 1.6;
      const S = Math.ceil(size * 1.5);
      const c = makeCanvas(S * R, S * R);
      const g = c.getContext('2d');
      g.scale(R, R);
      const cx = S / 2 - 1.5, cy = S / 2 - 1.5, rad = size / 2;
      const rnd = (k) => hash2(v, k, 123);
      // тень на юго-восток
      if (kind !== 'palm') {
        g.fillStyle = 'rgba(0,0,0,0.28)';
        g.beginPath(); g.ellipse(cx + rad * 0.45, cy + rad * 0.5, rad * 0.95, rad * 0.8, 0.6, 0, Math.PI * 2); g.fill();
      }
      if (kind === 'palm') {
        const fronds = 7;
        g.lineCap = 'round';
        for (let pass = 0; pass < 2; pass++) for (let i = 0; i < fronds; i++) {
          const a = (i / fronds) * Math.PI * 2 + rnd(i) * 0.5;
          const L = rad * (0.85 + rnd(i + 9) * 0.25);
          const ox = pass === 0 ? rad * 0.4 : 0, oy = pass === 0 ? rad * 0.45 : 0;
          if (pass === 0) {
            if (i === 0) { g.beginPath(); }
            g.moveTo(cx + ox, cy + oy);
            g.quadraticCurveTo(cx + ox + Math.cos(a + 0.25) * L * 0.6, cy + oy + Math.sin(a + 0.25) * L * 0.6, cx + ox + Math.cos(a) * L, cy + oy + Math.sin(a) * L);
            if (i === fronds - 1) { g.strokeStyle = 'rgba(0,0,0,0.24)'; g.lineWidth = 3; g.lineCap = 'butt'; g.stroke(); g.lineCap = 'round'; }
            continue;
          }
          const grd = g.createLinearGradient(cx, cy, cx + Math.cos(a) * L, cy + Math.sin(a) * L);
          grd.addColorStop(0, '#4f7a2c'); grd.addColorStop(1, '#2f5a1c');
          g.strokeStyle = grd; g.lineWidth = 2.6; g.lineCap = 'round';
          g.beginPath(); g.moveTo(cx, cy);
          g.quadraticCurveTo(cx + Math.cos(a + 0.25) * L * 0.6, cy + Math.sin(a + 0.25) * L * 0.6, cx + Math.cos(a) * L, cy + Math.sin(a) * L);
          g.stroke();
          g.strokeStyle = 'rgba(150,190,90,0.45)'; g.lineWidth = 0.8; g.stroke();
        }
        g.fillStyle = '#6a5a34'; g.beginPath(); g.arc(cx, cy, 1.6, 0, Math.PI * 2); g.fill();
      } else {
        const blobs = kind === 'shrub' ? 4 : kind === 'conifer' ? 1 : 5;
        const base = kind === 'shrub' ? [104, 104, 58] : kind === 'conifer' ? [34, 62, 40] : [46, 78, 34];
        for (let i = 0; i < blobs; i++) {
          const a = rnd(i) * Math.PI * 2, d = blobs > 1 ? rad * 0.35 * rnd(i + 20) : 0;
          const bx = cx + Math.cos(a) * d, by = cy + Math.sin(a) * d, br = blobs > 1 ? rad * (0.55 + 0.25 * rnd(i + 40)) : rad;
          const grd = g.createRadialGradient(bx - br * 0.35, by - br * 0.35, br * 0.1, bx, by, br);
          const k = 0.85 + 0.3 * rnd(i + 60);
          const [r0, g0, b0] = base.map((q) => Math.round(q * k));
          grd.addColorStop(0, `rgb(${r0 + 40},${g0 + 46},${b0 + 22})`);
          grd.addColorStop(0.55, `rgb(${r0},${g0},${b0})`);
          grd.addColorStop(1, `rgb(${(r0 * 0.6) | 0},${(g0 * 0.6) | 0},${(b0 * 0.6) | 0})`);
          g.fillStyle = grd;
          if (kind === 'conifer') {
            g.beginPath();
            const pts = 9;
            for (let p = 0; p <= pts * 2; p++) {
              const aa = (p / (pts * 2)) * Math.PI * 2, rr = p % 2 ? br * 0.62 : br;
              g.lineTo(bx + Math.cos(aa) * rr, by + Math.sin(aa) * rr);
            }
            g.fill();
          } else { g.beginPath(); g.arc(bx, by, br, 0, Math.PI * 2); g.fill(); }
        }
      }
      this.treeSprites.push({ canvas: c, size: S });
    }
  }

  _makePoolSprites() {
    const R = 2, S = 76; // px мира
    const mk = (dim) => {
      const c = makeCanvas(S * R, S * R), g = c.getContext('2d');
      g.scale(R, R);
      const cx = S / 2, cy = S / 2;
      // выжженное пятно
      for (let i = 0; i < 9; i++) {
        const a = hash2(i, 1, 5) * Math.PI * 2, d = 6 + hash2(i, 2, 5) * 10, r = 12 + hash2(i, 3, 5) * 12;
        const x = cx + Math.cos(a) * d, y = cy + Math.sin(a) * d;
        const grd = g.createRadialGradient(x, y, 0, x, y, r);
        grd.addColorStop(0, dim ? 'rgba(24,30,28,0.4)' : 'rgba(20,28,26,0.55)');
        grd.addColorStop(1, 'rgba(22,30,28,0)');
        g.fillStyle = grd; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
      }
      // светящаяся лужа минерального раствора
      for (let i = 0; i < 5; i++) {
        const a = hash2(i, 21, 3) * Math.PI * 2, d = hash2(i, 22, 3) * 5, r = 8 + hash2(i, 23, 3) * 6;
        const x = cx + Math.cos(a) * d, y = cy + Math.sin(a) * d;
        const grd = g.createRadialGradient(x, y, 0, x, y, r);
        grd.addColorStop(0, dim ? 'rgba(40,90,84,0.35)' : 'rgba(90,240,210,0.5)');
        grd.addColorStop(1, 'rgba(30,140,130,0)');
        g.fillStyle = grd; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
      }
      // кристаллическая друза: осколки в разные стороны, крупные — в центре, порядок по y
      const shards = [];
      for (let k = 0; k < 19; k++) {
        const pa = hash2(k, 31, 7) * Math.PI * 2, pr = Math.sqrt(hash2(k, 32, 7)) * 13;
        const x = cx + Math.cos(pa) * pr, y = cy + Math.sin(pa) * pr;
        const a = pa + (hash2(k, 33, 7) - 0.5) * 1.6;
        const big = 1 - pr / 17;
        shards.push({ x, y, a, L: (6 + hash2(k, 34, 7) * 8) * (0.65 + big * 0.9), w: 1.5 + big * 2.2 + hash2(k, 35, 7) * 0.9 });
      }
      shards.sort((p, q) => p.y - q.y);
      for (const sh of shards) {
        const { x: bx, y: by, a, L, w: wdt } = sh;
        const tx = bx + Math.cos(a) * L, ty = by + Math.sin(a) * L * 0.8 - L * 0.25;
        const px = -Math.sin(a) * wdt, py = Math.cos(a) * wdt;
        g.globalAlpha = dim ? 0.3 : 1;
        g.fillStyle = 'rgba(0,0,0,0.35)';
        g.beginPath(); g.moveTo(bx + px + 1.5, by + py + 2); g.lineTo(tx + 3, ty + 4); g.lineTo(bx - px + 1.5, by - py + 2); g.fill();
        const lit = Math.cos(a + Math.PI * 0.75) > 0;
        g.fillStyle = lit ? '#d4fff6' : '#93f2df';
        g.beginPath(); g.moveTo(bx, by); g.lineTo(bx + px, by + py); g.lineTo(tx, ty); g.closePath(); g.fill();
        g.fillStyle = lit ? '#36c4ae' : '#1b8a7c';
        g.beginPath(); g.moveTo(bx, by); g.lineTo(bx - px, by - py); g.lineTo(tx, ty); g.closePath(); g.fill();
        g.strokeStyle = 'rgba(255,255,255,0.55)'; g.lineWidth = 0.45;
        g.beginPath(); g.moveTo(bx, by); g.lineTo(tx, ty); g.stroke();
        g.globalAlpha = 1;
      }
      return c;
    };
    this.poolSprite = mk(false);
    this.poolSpriteDim = mk(true);
    this.poolSize = S;
    // свечение
    const gs = 96, gc = makeCanvas(gs, gs), gg = gc.getContext('2d');
    const grd = gg.createRadialGradient(gs / 2, gs / 2, 0, gs / 2, gs / 2, gs / 2);
    grd.addColorStop(0, 'rgba(120,255,225,0.55)'); grd.addColorStop(0.35, 'rgba(60,230,200,0.22)'); grd.addColorStop(1, 'rgba(40,200,180,0)');
    gg.fillStyle = grd; gg.fillRect(0, 0, gs, gs);
    this.poolGlow = gc;
  }

  _makeGlints() {
    const m = this.map, W = m.w, H = m.h, f = this.painter.fields, F = this.painter.F;
    this.glints = new Map();
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x;
      if (f[i * F] < 1 || f[i * F + 1] < 0.18) continue;
      if (hash2(x, y, 3) > 0.16) continue;
      const g = {
        x: (x + hash2(x, y, 4)) * TILE, y: (y + hash2(x, y, 5)) * TILE,
        ph: hash2(x, y, 6) * Math.PI * 2, sp: 0.6 + hash2(x, y, 8) * 1.2, len: 5 + hash2(x, y, 9) * 7,
      };
      const key = ((g.x / CH) | 0) + ',' + ((g.y / CH) | 0);
      let arr = this.glints.get(key);
      if (!arr) { arr = []; this.glints.set(key, arr); }
      arr.push(g);
    }
    const c = makeCanvas(32, 8), g = c.getContext('2d');
    const grd = g.createRadialGradient(16, 4, 0, 16, 4, 16);
    grd.addColorStop(0, 'rgba(255,255,255,0.95)'); grd.addColorStop(0.4, 'rgba(220,240,255,0.35)'); grd.addColorStop(1, 'rgba(220,240,255,0)');
    g.fillStyle = grd; g.save(); g.scale(1, 0.25); g.fillRect(0, 0, 32, 32); g.restore();
    this.glintSprite = c;
  }

  // ---- Чанки ----
  _chunk(cx, cy, lod) {
    const key = lod + ':' + cx + ':' + cy;
    const e = this.cache.get(key);
    if (e) { e.used = this.frame; return e; }
    return null;
  }
  _chunkGeom(cx, cy, lod) {
    const m = this.map, step = 1 / LOD_SCALE[lod];
    const wx = cx * CH, wy = cy * CH;
    const ww = Math.min(CH, m.width - wx) + step, wh = Math.min(CH, m.height - wy) + step; // +1 пиксель перекрытия
    return { wx, wy, ww, wh, step, pw: Math.ceil(ww / step), ph: Math.ceil(wh / step) };
  }
  _newImageData(w, h) {
    const key = w + 'x' + h;
    const pool = this._imgPool.get(key);
    if (pool && pool.length) return pool.pop();
    if (typeof ImageData !== 'undefined') { try { return new ImageData(w, h); } catch { /* ниже */ } }
    if (!this._scratch) this._scratch = makeCanvas(1, 1).getContext('2d');
    return this._scratch.createImageData(w, h);
  }
  _releaseImageData(img) {
    const key = img.width + 'x' + img.height;
    let pool = this._imgPool.get(key);
    if (!pool) { pool = []; this._imgPool.set(key, pool); }
    if (pool.length < 4) pool.push(img);
  }
  // Построить чанк целиком (синхронно)
  _buildChunk(cx, cy, lod) {
    const job = this._job(cx, cy, lod);
    this._stepJob(job, Infinity);
    return this._finishJob(job);
  }
  // Пошаговая генерация чанка полосами строк — не даёт фризов на слабых устройствах
  _job(cx, cy, lod) {
    const key = lod + ':' + cx + ':' + cy;
    let job = this.jobs.get(key);
    if (!job) {
      const g = this._chunkGeom(cx, cy, lod);
      job = { key, cx, cy, lod, ...g, row: 0, img: this._newImageData(g.pw, g.ph), used: this.frame };
      this.jobs.set(key, job);
    }
    job.used = this.frame;
    return job;
  }
  _stepJob(job, deadline) {
    const { pw, ph, step } = job;
    const data = job.img.data;
    const strip = Math.max(4, Math.round(24 / Math.max(1, (pw * pw) / (257 * 257))));
    while (job.row < ph) {
      const rows = Math.min(strip, ph - job.row);
      const o = job.row * pw * 4;
      this.painter.paint(data.subarray(o, o + rows * pw * 4), pw, rows, job.wx, job.wy + job.row * step, step);
      job.row += rows;
      if (this._now() > deadline) break;
    }
    return job.row >= ph;
  }
  _finishJob(job) {
    const canvas = makeCanvas(job.pw, job.ph);
    const ctx = canvas.getContext('2d');
    ctx.putImageData(job.img, 0, 0);
    this._drawDecor(ctx, job.wx, job.wy, job.ww + job.step, job.wh + job.step, 1 / job.step, false);
    this._releaseImageData(job.img);
    this.jobs.delete(job.key);
    const px = canvas.width * canvas.height;
    const e = { canvas, used: this.frame, px, ww: canvas.width * job.step, wh: canvas.height * job.step };
    this.cache.set(job.key, e);
    this.cachePx += px;
    if (this.cachePx > this.maxPx) this._evict();
    return e;
  }
  _evict() {
    const arr = [...this.cache.entries()].sort((a, b) => a[1].used - b[1].used);
    for (const [k, e] of arr) {
      if (this.cachePx <= this.maxPx * 0.8 || e.used >= this.frame) break;
      this.cache.delete(k); this.cachePx -= e.px;
    }
  }
  /** Сбросить кеш (например, если изменились клетки карты) */
  invalidate() {
    this.cache.clear(); this.cachePx = 0;
    this.painter._buildFields(); this.painter.buildTrees();
    this.overview = this._renderRegion(0, 0, this.map.width, this.map.height, 1 / this.ovScale, true);
  }
  /** Прогреть чанки вокруг точки (например, стартовой позиции) */
  prewarm(x, y, radius = 700, lod = 0) {
    const c0x = Math.max(0, Math.floor((x - radius) / CH)), c1x = Math.min(Math.ceil(this.map.width / CH) - 1, Math.floor((x + radius) / CH));
    const c0y = Math.max(0, Math.floor((y - radius) / CH)), c1y = Math.min(Math.ceil(this.map.height / CH) - 1, Math.floor((y + radius) / CH));
    for (let cy = c0y; cy <= c1y; cy++) for (let cx = c0x; cx <= c1x; cx++) if (!this._chunk(cx, cy, lod)) this._buildChunk(cx, cy, lod);
  }

  _now() { return typeof performance !== 'undefined' ? performance.now() : Date.now(); }

  draw(ctx, camera) {
    this.frame++;
    const m = this.map;
    const b = camera.bounds();
    const x0 = Math.max(0, b.x0), y0 = Math.max(0, b.y0), x1 = Math.min(m.width, b.x1), y1 = Math.min(m.height, b.y1);
    if (x1 <= x0 || y1 <= y0) return;
    const z = camera.zoom * (camera.dpr || 1);
    const time = this._now() / 1000;
    const ovs = this.ovScale;
    const drawOverview = () => {
      ctx.drawImage(this.overview, x0 * ovs, y0 * ovs, (x1 - x0) * ovs, (y1 - y0) * ovs, x0, y0, x1 - x0, y1 - y0);
    };
    if (z < ovs * 1.35) {
      drawOverview();
    } else {
      const lod = z < 0.75 ? 1 : z < 1.7 || this.noHiRes ? 0 : 2;
      const cx0 = Math.floor(x0 / CH), cy0 = Math.floor(y0 / CH), cx1 = Math.floor((x1 - 0.001) / CH), cy1 = Math.floor((y1 - 0.001) / CH);
      const missing = [];
      const ready = [];
      for (let cy = cy0; cy <= cy1; cy++) for (let cx = cx0; cx <= cx1; cx++) {
        const c = this._chunk(cx, cy, lod);
        if (c) ready.push(cx, cy, c); else missing.push([cx, cy]);
      }
      if (missing.length) {
        drawOverview();
        // ближе к центру экрана — раньше
        const mx = (x0 + x1) / 2 / CH - 0.5, my = (y0 + y1) / 2 / CH - 0.5;
        missing.sort((a, b2) => (a[0] - mx) ** 2 + (a[1] - my) ** 2 - ((b2[0] - mx) ** 2 + (b2[1] - my) ** 2));
        const deadline = this._now() + this.genBudgetMs;
        for (const [cx, cy] of missing) {
          const job = this._job(cx, cy, lod);
          if (this._now() < deadline && this._stepJob(job, deadline)) { ready.push(cx, cy, this._finishJob(job)); continue; }
          // пока нужный LOD не построен — используем любой готовый (иначе видна уменьшенная копия карты)
          const alt = this._chunk(cx, cy, lod === 2 ? 0 : 1 - lod) || this._chunk(cx, cy, lod === 1 ? 2 : lod === 0 ? 2 : 1);
          if (alt) ready.push(cx, cy, alt);
        }
      }
      // брошенные задания (чанк ушёл с экрана)
      if (this.jobs.size > 8) for (const [k, j] of this.jobs) if (j.used < this.frame - 30) { this._releaseImageData(j.img); this.jobs.delete(k); }
      for (let i = 0; i < ready.length; i += 3) {
        const e = ready[i + 2];
        ctx.drawImage(e.canvas, ready[i] * CH, ready[i + 1] * CH, e.ww, e.wh);
      }
    }
    // Блики на воде
    if (z > 0.3) this._drawGlints(ctx, x0, y0, x1, y1, time);
    // Месторождения
    this._drawPools(ctx, x0, y0, x1, y1, time, z);
  }

  _drawGlints(ctx, x0, y0, x1, y1, t) {
    const spr = this.glintSprite;
    const cx0 = Math.floor(x0 / CH), cy0 = Math.floor(y0 / CH), cx1 = Math.floor(x1 / CH), cy1 = Math.floor(y1 / CH);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let cy = cy0; cy <= cy1; cy++) for (let cx = cx0; cx <= cx1; cx++) {
      const arr = this.glints.get(cx + ',' + cy);
      if (!arr) continue;
      for (const g of arr) {
        if (g.x < x0 - 10 || g.x > x1 + 10 || g.y < y0 - 10 || g.y > y1 + 10) continue;
        const s = Math.sin(t * g.sp + g.ph);
        if (s < 0.55) continue;
        const a = (s - 0.55) / 0.45;
        ctx.globalAlpha = a * 0.55;
        const drift = Math.sin(t * 0.7 + g.ph) * 2;
        ctx.drawImage(spr, g.x - g.len / 2 + drift, g.y - 1.2, g.len, 2.4);
      }
    }
    ctx.restore();
  }

  _drawPools(ctx, x0, y0, x1, y1, t, z) {
    const S = this.poolSize;
    ctx.save();
    for (const p of this.map.pools) {
      if (p.x < x0 - S || p.x > x1 + S || p.y < y0 - S || p.y > y1 + S) continue;
      const busy = !!p.extractor;
      ctx.globalAlpha = 1;
      ctx.drawImage(busy ? this.poolSpriteDim : this.poolSprite, p.x - S / 2, p.y - S / 2, S, S);
      const pulse = 0.55 + 0.45 * Math.sin(t * 2.1 + p.id * 1.7);
      ctx.globalCompositeOperation = 'lighter';
      const gs = busy ? 50 : 70 + (z < 0.4 ? 40 : 0);
      ctx.globalAlpha = busy ? 0.25 * pulse : 0.45 + 0.4 * pulse;
      ctx.drawImage(this.poolGlow, p.x - gs / 2, p.y - gs / 2, gs, gs);
      ctx.globalCompositeOperation = 'source-over';
    }
    ctx.restore();
  }

  // ---- Туман войны ----
  drawFog(ctx, camera, game, team) {
    if (!game || (game.cfg && game.cfg.fog === false)) return;
    const fog = game.fog;
    const grid = fog?.grid?.(team);
    if (!grid) return;
    const W = grid.w, H = grid.h, n = W * H;
    if (!this._fogCanvas || this._fogCanvas.width !== W) {
      this._fogCanvas = makeCanvas(W, H);
      this._fogCtx = this._fogCanvas.getContext('2d');
      this._fogImg = this._fogCtx.createImageData(W, H);
      this._fogAlpha = new Float32Array(n).fill(-1);
      this._fogTarget = new Float32Array(n);
      this._fogTmp = new Float32Array(n);
      const d = this._fogImg.data;
      for (let i = 0; i < n; i++) { d[i * 4] = 4; d[i * 4 + 1] = 6; d[i * 4 + 2] = 10; }
    }
    if (fog.version !== this._fogVer || team !== this._fogTeam) {
      const tgt = this._fogTarget, vis = grid.vis, exp = grid.exp, tmp = this._fogTmp;
      for (let i = 0; i < n; i++) tmp[i] = vis[i] ? 0 : exp[i] ? 0.5 : 0.93;
      // мягкий край: размытие 3x3 (сепарабельно)
      for (let y = 0; y < H; y++) {
        const r = y * W;
        for (let x = 0; x < W; x++) {
          const a = tmp[r + (x > 0 ? x - 1 : x)], b = tmp[r + x], c = tmp[r + (x < W - 1 ? x + 1 : x)];
          tgt[r + x] = (a + 2 * b + c) * 0.25;
        }
      }
      for (let y = 0; y < H; y++) {
        const up = y > 0 ? y - 1 : y, dn = y < H - 1 ? y + 1 : y;
        for (let x = 0; x < W; x++) tmp[y * W + x] = (tgt[up * W + x] + 2 * tgt[y * W + x] + tgt[dn * W + x]) * 0.25;
      }
      tgt.set(tmp);
      if (team !== this._fogTeam) this._fogAlpha.fill(-1);
      this._fogVer = fog.version; this._fogTeam = team;
      this._fogDirty = true;
    }
    // плавное раскрытие/закрытие
    const now = this._now();
    const dt = Math.min(0.1, (now - (this._fogT || now)) / 1000);
    this._fogT = now;
    if (this._fogDirty) {
      const cur = this._fogAlpha, tgt = this._fogTarget, d = this._fogImg.data;
      const k = Math.min(1, dt * 6);
      let moving = false;
      for (let i = 0; i < n; i++) {
        let a = cur[i];
        const t = tgt[i];
        if (a < 0) a = t;
        else if (a !== t) {
          a += (t - a) * k;
          if (Math.abs(a - t) < 0.01) a = t; else moving = true;
        }
        cur[i] = a;
        d[i * 4 + 3] = a * 255;
      }
      this._fogCtx.putImageData(this._fogImg, 0, 0);
      this._fogDirty = moving;
    }
    const b = camera.bounds();
    const sx0 = Math.max(0, Math.floor(b.x0 / TILE) - 1), sy0 = Math.max(0, Math.floor(b.y0 / TILE) - 1);
    const sx1 = Math.min(W, Math.ceil(b.x1 / TILE) + 1), sy1 = Math.min(H, Math.ceil(b.y1 / TILE) + 1);
    if (sx1 <= sx0 || sy1 <= sy0) return;
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this._fogCanvas, sx0, sy0, sx1 - sx0, sy1 - sy0, sx0 * TILE, sy0 * TILE, (sx1 - sx0) * TILE, (sy1 - sy0) * TILE);
    ctx.restore();
  }

  /** Canvas с картой местности для миникарты (~640px по большей стороне). */
  getMinimapCanvas() { return this.overview; }
  /** Вся карта одной картинкой в масштабе pxPerWorld (экранных пикселей на мировой px), не больше maxSide px по стороне.
   *  Для реплея: подложка под размер экрана, рисуется один раз. */
  renderImage(pxPerWorld, maxSide = 2048) {
    const m = this.map;
    const k = Math.min(pxPerWorld, maxSide / Math.max(m.width, m.height));
    return this._renderRegion(0, 0, m.width, m.height, 1 / Math.max(0.01, k), true);
  }
}
