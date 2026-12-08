// Анимированный фон меню: «живая» тактическая карта с параллаксом — рельеф с изолиниями,
// сетка, радарная развёртка, отряды-метки со шлейфами и вспышки. Дёшево: один offscreen-рельеф.
import { settings } from './settings.js';

const TEX = 384; // сторона тайлящейся текстуры рельефа

function makeNoise(seed) {
  // периодический value noise
  let s = seed >>> 0;
  const rnd = () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const G = 64, grid = new Float32Array(G * G);
  for (let i = 0; i < grid.length; i++) grid[i] = rnd();
  const sm = (t) => t * t * (3 - 2 * t);
  return (x, y, period) => {
    // x,y в [0,1), period — число ячеек
    const fx = x * period, fy = y * period;
    const x0 = Math.floor(fx), y0 = Math.floor(fy);
    const tx = sm(fx - x0), ty = sm(fy - y0);
    const g = (ix, iy) => grid[((iy % period) * 7 + 3) % G * G + ((ix % period) * 5 + 1) % G];
    const a = g(x0, y0), b = g(x0 + 1, y0), c = g(x0, y0 + 1), d = g(x0 + 1, y0 + 1);
    return a + (b - a) * tx + (c - a) * ty + (a - b - c + d) * tx * ty;
  };
}

function buildTerrain() {
  const c = document.createElement('canvas');
  c.width = c.height = TEX;
  const g = c.getContext('2d');
  const img = g.createImageData(TEX, TEX);
  const d = img.data;
  const n = makeNoise(1337);
  for (let y = 0; y < TEX; y++) {
    for (let x = 0; x < TEX; x++) {
      const u = x / TEX, v = y / TEX;
      const h = n(u, v, 4) * 0.55 + n(u, v, 8) * 0.27 + n(u, v, 16) * 0.13 + n(u, v, 32) * 0.05;
      const i = (y * TEX + x) * 4;
      let r, gg, b;
      if (h < 0.42) { const k = h / 0.42; r = 8 + 10 * k; gg = 20 + 24 * k; b = 34 + 30 * k; }          // вода
      else if (h < 0.46) { r = 42; gg = 46; b = 40; }                                                   // берег
      else { const k = (h - 0.46) / 0.54; r = 22 + 30 * k; gg = 32 + 26 * k; b = 26 + 16 * k; }          // суша
      // изолинии
      const cl = (h * 14) % 1;
      if (h > 0.44 && (cl < 0.05 || cl > 0.95)) { r += 26; gg += 34; b += 30; }
      if (Math.abs(h - 0.42) < 0.004) { r = 70; gg = 120; b = 140; }
      d[i] = r; d[i + 1] = gg; d[i + 2] = b; d[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  // увеличиваем с размытием — без «лесенки» при растяжении на экран
  const big = document.createElement('canvas');
  big.width = big.height = TEX * 3;
  const bg = big.getContext('2d');
  bg.imageSmoothingEnabled = true; bg.imageSmoothingQuality = 'high';
  bg.filter = 'blur(2px)';
  // рисуем с запасом по краям, чтобы размытие тоже тайлилось
  for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) bg.drawImage(c, dx * TEX * 3, dy * TEX * 3, TEX * 3, TEX * 3);
  return big;
}

export class MenuBackground {
  constructor(canvas) {
    this.c = canvas;
    this.g = canvas.getContext('2d');
    this.tex = null;
    this.running = false;
    this.t = 0; this.last = 0;
    this.units = [];
    this.flashes = [];
    this.raf = 0;
    this.resize = this.resize.bind(this);
    addEventListener('resize', this.resize);
    this.resize();
    // рельеф строим не блокируя первый кадр
    setTimeout(() => { this.tex = buildTerrain(); }, 30);
    for (let i = 0; i < 16; i++) this.units.push(this.newUnit(true));
  }

  resize() {
    const q = settings.quality;
    this.dpr = Math.min(devicePixelRatio || 1, q === 'high' ? 1.5 : 1);
    this.w = innerWidth; this.h = innerHeight;
    this.c.width = Math.round(this.w * this.dpr); this.c.height = Math.round(this.h * this.dpr);
  }

  newUnit(init = false) {
    const team = Math.random() < 0.5 ? 0 : 1;
    const ang = (team ? Math.PI : 0) + (Math.random() - 0.5) * 1.2;
    return {
      team, x: init ? Math.random() : (team ? 1.05 : -0.05), y: Math.random(),
      vx: Math.cos(ang) * (0.008 + Math.random() * 0.012), vy: Math.sin(ang) * 0.006,
      trail: [], size: Math.random() < 0.2 ? 4 : 2.5, air: Math.random() < 0.25,
    };
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.last = performance.now();
    const loop = (t) => {
      if (!this.running) return;
      this.raf = requestAnimationFrame(loop);
      const lowFps = settings.quality === 'low';
      if (lowFps && t - this.last < 32) return;
      const dt = Math.min(0.05, (t - this.last) / 1000);
      this.last = t;
      this.draw(dt);
    };
    this.raf = requestAnimationFrame(loop);
  }
  stop() { this.running = false; cancelAnimationFrame(this.raf); }

  draw(dt) {
    this.t += dt;
    const g = this.g, W = this.w, H = this.h, t = this.t;
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    g.fillStyle = '#070b10';
    g.fillRect(0, 0, W, H);
    // слой 1: рельеф (медленный параллакс)
    if (this.tex) {
      const ts = Math.max(W, H) * 1.25;
      const ox = -((t * 6) % ts), oy = -((t * 3.2) % ts);
      g.globalAlpha = 0.55;
      g.imageSmoothingEnabled = true;
      for (let x = ox; x < W; x += ts) for (let y = oy; y < H; y += ts) g.drawImage(this.tex, x, y, ts + 1, ts + 1);
      g.globalAlpha = 1;
    }
    // слой 2: тактическая сетка (быстрее)
    const step = 64, sx = -((t * 12) % step), sy = -((t * 6.4) % step);
    g.strokeStyle = 'rgba(120,170,220,0.07)'; g.lineWidth = 1;
    g.beginPath();
    for (let x = sx; x < W; x += step) { g.moveTo(x + 0.5, 0); g.lineTo(x + 0.5, H); }
    for (let y = sy; y < H; y += step) { g.moveTo(0, y + 0.5); g.lineTo(W, y + 0.5); }
    g.stroke();
    // слой 3: отряды
    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i];
      u.x += u.vx * dt * (u.air ? 2.2 : 1); u.y += u.vy * dt + Math.sin(t * 0.7 + i) * 0.0004;
      if (u.x < -0.1 || u.x > 1.1 || u.y < -0.1 || u.y > 1.1) { this.units[i] = this.newUnit(); continue; }
      const px = u.x * W, py = u.y * H;
      u.trail.push(px, py);
      if (u.trail.length > 40) u.trail.splice(0, 2);
      const col = u.team ? '255,110,80' : '96,165,250';
      g.strokeStyle = `rgba(${col},0.22)`; g.lineWidth = 1.2;
      g.beginPath();
      for (let k = 0; k < u.trail.length; k += 2) (k ? g.lineTo : g.moveTo).call(g, u.trail[k], u.trail[k + 1]);
      g.stroke();
      g.fillStyle = `rgba(${col},0.9)`;
      if (u.air) { g.beginPath(); g.moveTo(px + 5 * Math.sign(u.vx), py); g.lineTo(px - 4 * Math.sign(u.vx), py - 3.5); g.lineTo(px - 4 * Math.sign(u.vx), py + 3.5); g.fill(); }
      else g.fillRect(px - u.size, py - u.size, u.size * 2, u.size * 2);
      // столкновения противников — вспышка
      if (Math.random() < 0.004) this.flashes.push({ x: px, y: py, t: 0, big: Math.random() < 0.3 });
    }
    // вспышки
    for (let i = this.flashes.length - 1; i >= 0; i--) {
      const f = this.flashes[i];
      f.t += dt;
      const a = f.t / (f.big ? 1.4 : 0.9);
      if (a >= 1) { this.flashes.splice(i, 1); continue; }
      const r = (f.big ? 46 : 24) * Math.sqrt(a);
      g.strokeStyle = `rgba(255,170,90,${(1 - a) * 0.7})`; g.lineWidth = 2;
      g.beginPath(); g.arc(f.x, f.y, r, 0, Math.PI * 2); g.stroke();
      if (a < 0.25) { g.fillStyle = `rgba(255,220,160,${(0.25 - a) * 2.4})`; g.beginPath(); g.arc(f.x, f.y, r * 0.5, 0, Math.PI * 2); g.fill(); }
    }
    // радарная развёртка
    const rx = W * 0.72, ry = H * 0.55, rr = Math.max(W, H) * 0.55;
    const a0 = (t * 0.6) % (Math.PI * 2);
    if (g.createConicGradient) {
      const cg = g.createConicGradient(a0 - 0.9, rx, ry);
      cg.addColorStop(0, 'rgba(255,150,70,0)');
      cg.addColorStop(0.14, 'rgba(255,150,70,0.10)');
      cg.addColorStop(0.145, 'rgba(255,150,70,0)');
      cg.addColorStop(1, 'rgba(255,150,70,0)');
      g.fillStyle = cg;
      g.beginPath(); g.arc(rx, ry, rr, 0, Math.PI * 2); g.fill();
    }
    g.strokeStyle = 'rgba(255,170,90,0.07)'; g.lineWidth = 1;
    for (let k = 1; k <= 4; k++) { g.beginPath(); g.arc(rx, ry, rr * k / 4, 0, Math.PI * 2); g.stroke(); }
    // виньетка и затемнение под текст
    const vg = g.createRadialGradient(W * 0.5, H * 0.5, Math.min(W, H) * 0.2, W * 0.5, H * 0.5, Math.max(W, H) * 0.75);
    vg.addColorStop(0, 'rgba(5,8,12,0.15)'); vg.addColorStop(1, 'rgba(5,8,12,0.85)');
    g.fillStyle = vg; g.fillRect(0, 0, W, H);
    const lg = g.createLinearGradient(0, 0, W, 0);
    lg.addColorStop(0, 'rgba(5,8,12,0.55)'); lg.addColorStop(0.55, 'rgba(5,8,12,0.1)'); lg.addColorStop(1, 'rgba(5,8,12,0.35)');
    g.fillStyle = lg; g.fillRect(0, 0, W, H);
  }
}
