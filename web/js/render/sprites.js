// Процедурная графика Steel Front: реалистичная современная техника и здания вид сверху.
// Всё рисуется кодом, предрендер в offscreen canvas по (тип, цвет, часть, кадр) с масштабом 2x.
// Владелец: «Симуляция». API — CONTRACT.md, раздел Рендер.
import { TEAM_COLORS, TILE } from '../core/constants.js';
import { UNITS } from '../data/units.js';
import {
  drawEffectsImpl, drawProjectilesImpl, drawCraters, frameTick, getFrameDt,
  emitSmoke, emitFire, emitSpark, emitWake, emitDust,
} from './effects.js';

const TAU = Math.PI * 2;
const SC = 2;                // суперсэмплинг спрайтов
const NF = 3;                // кадры анимации гусениц/вентиляторов
const cache = new Map();

// ============================ утилиты цвета ============================
function hexRgb(h) {
  if (h.startsWith('rgb')) { const m = h.match(/[\d.]+/g); return [+m[0], +m[1], +m[2]]; }
  h = h.replace('#', '');
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  const n = parseInt(h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function shade(h, f) {
  const [r, g, b] = hexRgb(h);
  const t = f < 0 ? 0 : 255, p = Math.abs(f);
  return `rgb(${Math.round((t - r) * p + r)},${Math.round((t - g) * p + g)},${Math.round((t - b) * p + b)})`;
}
function rgba(h, a) { const [r, g, b] = hexRgb(h); return `rgba(${r},${g},${b},${a})`; }
function hashStr(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
function srng(seed) { let s = seed || 1; return () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

function mkCanvas(w, h) {
  if (typeof document !== 'undefined') { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
  return new OffscreenCanvas(w, h);
}

// ============================ палитры ============================
const PAL = {
  land: { base: '#5f6745', camo: ['#48502f', '#7a8358', '#3a3e29', '#857a55'], metal: '#45483f', track: '#1d1e1a' },
  hover: { base: '#69705a', camo: ['#565d48', '#80876e', '#4a4f3e'], metal: '#4b4f47', track: '#1d1e1a' },
  air: { base: '#7c858e', camo: ['#6a737c', '#909aa2'], metal: '#4f565d', track: '#222' },
  sea: { base: '#7b848c', camo: ['#6d767e'], metal: '#4f565d', track: '#222', deck: '#5c6369' },
  exp: { base: '#4f564a', camo: ['#3f453a', '#616955', '#353a31'], metal: '#3b3f38', track: '#191a17' },
};
function palFor(def, ci) {
  const tc = TEAM_COLORS[ci % TEAM_COLORS.length];
  let base = def.category === 'experimental' ? PAL.exp : def.category === 'air' ? PAL.air : def.category === 'sea' ? PAL.sea : def.move === 'hover' ? PAL.hover : PAL.land;
  if (def.key === 'amph_builder') base = PAL.hover;
  return { ...base, team: tc.main, teamD: tc.dark, ci };
}

// ============================ примитивы ============================
function rr(c, x, y, w, h, r) {
  r = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2);
  c.beginPath();
  c.moveTo(x + r, y); c.lineTo(x + w - r, y); c.quadraticCurveTo(x + w, y, x + w, y + r);
  c.lineTo(x + w, y + h - r); c.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  c.lineTo(x + r, y + h); c.quadraticCurveTo(x, y + h, x, y + h - r);
  c.lineTo(x, y + r); c.quadraticCurveTo(x, y, x + r, y); c.closePath();
}
function poly(c, pts) { c.beginPath(); c.moveTo(pts[0], pts[1]); for (let i = 2; i < pts.length; i += 2) c.lineTo(pts[i], pts[i + 1]); c.closePath(); }
/** Поперечный градиент «фаска»: тёмные края, светлая середина (не зависит от поворота). */
function bevel(c, y0, y1, col, k = 1) {
  const g = c.createLinearGradient(0, y0, 0, y1);
  g.addColorStop(0, shade(col, -0.45 * k)); g.addColorStop(0.14, shade(col, 0.12 * k));
  g.addColorStop(0.5, shade(col, 0.05 * k)); g.addColorStop(0.86, shade(col, -0.1 * k)); g.addColorStop(1, shade(col, -0.5 * k));
  return g;
}
function bevelX(c, x0, x1, col, k = 1) {
  const g = c.createLinearGradient(x0, 0, x1, 0);
  g.addColorStop(0, shade(col, -0.4 * k)); g.addColorStop(0.15, shade(col, 0.1 * k));
  g.addColorStop(0.85, shade(col, -0.05 * k)); g.addColorStop(1, shade(col, -0.45 * k));
  return g;
}
function radial(c, x, y, r, col, k = 1) {
  const g = c.createRadialGradient(x - r * 0.3, y - r * 0.3, r * 0.1, x, y, r);
  g.addColorStop(0, shade(col, 0.25 * k)); g.addColorStop(0.7, col); g.addColorStop(1, shade(col, -0.45 * k));
  return g;
}
function camo(c, rnd, cols, n, sx, sy, s) {
  for (let i = 0; i < n; i++) {
    c.fillStyle = cols[i % cols.length];
    c.globalAlpha = 0.55;
    const x = (rnd() - 0.5) * sx, y = (rnd() - 0.5) * sy, r = s * (0.5 + rnd());
    c.beginPath();
    for (let k = 0; k < 7; k++) {
      const a = (k / 7) * TAU, rr2 = r * (0.6 + rnd() * 0.6);
      const px = x + Math.cos(a) * rr2 * 1.4, py = y + Math.sin(a) * rr2;
      k ? c.lineTo(px, py) : c.moveTo(px, py);
    }
    c.closePath(); c.fill();
  }
  c.globalAlpha = 1;
}
function line(c, x0, y0, x1, y1, col, w) { c.strokeStyle = col; c.lineWidth = w; c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke(); }
function circle(c, x, y, r, fill, stroke, lw = 0.5) { c.beginPath(); c.arc(x, y, r, 0, TAU); if (fill) { c.fillStyle = fill; c.fill(); } if (stroke) { c.strokeStyle = stroke; c.lineWidth = lw; c.stroke(); } }
function panel(c, x, y, w, h, a = 0.35) { c.strokeStyle = `rgba(0,0,0,${a})`; c.lineWidth = 0.35; c.strokeRect(x, y, w, h); }
function grille(c, x, y, w, h, n, vertical = true) {
  c.fillStyle = 'rgba(0,0,0,0.35)'; c.fillRect(x, y, w, h);
  c.strokeStyle = 'rgba(255,255,255,0.12)'; c.lineWidth = 0.3;
  for (let i = 1; i < n; i++) {
    c.beginPath();
    if (vertical) { const xx = x + (w * i) / n; c.moveTo(xx, y); c.lineTo(xx, y + h); }
    else { const yy = y + (h * i) / n; c.moveTo(x, yy); c.lineTo(x + w, yy); }
    c.stroke();
  }
}
function glass(c, x, y, w, h, r) {
  const g = c.createLinearGradient(x, y, x + w, y + h);
  g.addColorStop(0, '#9ec9e6'); g.addColorStop(0.35, '#2b4a63'); g.addColorStop(1, '#0f1d29');
  rr(c, x, y, w, h, r); c.fillStyle = g; c.fill();
  c.strokeStyle = 'rgba(0,0,0,0.5)'; c.lineWidth = 0.35; c.stroke();
}
function hazard(c, x, y, w, h, step = 2.4) {
  c.save(); c.beginPath(); c.rect(x, y, w, h); c.clip();
  c.fillStyle = '#d4a017'; c.fillRect(x, y, w, h);
  c.fillStyle = '#1f1f1f';
  for (let i = -h; i < w + h; i += step * 2) { c.beginPath(); c.moveTo(x + i, y + h); c.lineTo(x + i + step, y + h); c.lineTo(x + i + step + h, y); c.lineTo(x + i + h, y); c.fill(); }
  c.restore();
}

// ============================ узлы техники ============================
function tracks(c, P, ph, L, W, tw) {
  for (const s of [-1, 1]) {
    const y0 = s < 0 ? -W / 2 : W / 2 - tw;
    rr(c, -L / 2, y0, L, tw, tw * 0.45);
    c.fillStyle = P.track; c.fill();
    c.save(); c.clip();
    const step = 1.7, off = (ph / NF) * step;
    c.strokeStyle = '#47463f'; c.lineWidth = 0.75;
    for (let x = -L / 2 - step + off; x < L / 2 + step; x += step) { c.beginPath(); c.moveTo(x, y0); c.lineTo(x, y0 + tw); c.stroke(); }
    const g = c.createLinearGradient(0, y0, 0, y0 + tw);
    g.addColorStop(0, 'rgba(0,0,0,0.5)'); g.addColorStop(0.5, 'rgba(255,255,255,0.08)'); g.addColorStop(1, 'rgba(0,0,0,0.55)');
    c.fillStyle = g; c.fillRect(-L / 2, y0, L, tw);
    c.restore();
  }
}
function wheels(c, xs, W, wr, ww) {
  for (const x of xs) for (const s of [-1, 1]) {
    const y = s * (W / 2 - ww / 2);
    rr(c, x - wr, y - ww / 2, wr * 2, ww, ww * 0.35);
    const g = c.createLinearGradient(x - wr, 0, x + wr, 0);
    g.addColorStop(0, '#111'); g.addColorStop(0.5, '#3a3a36'); g.addColorStop(1, '#111');
    c.fillStyle = g; c.fill();
    c.strokeStyle = 'rgba(255,255,255,0.08)'; c.lineWidth = 0.3;
    for (let k = -wr + 0.8; k < wr; k += 1.2) { c.beginPath(); c.moveTo(x + k, y - ww / 2); c.lineTo(x + k, y + ww / 2); c.stroke(); }
  }
}
function hullBox(c, P, L, W, rnd, opts = {}) {
  const x0 = -L / 2, y0 = -W / 2;
  const nose = opts.nose ?? 2.5;
  poly(c, [x0 + 1, y0, L / 2 - nose, y0, L / 2, y0 + nose * 0.7, L / 2, -y0 - nose * 0.7, L / 2 - nose, -y0, x0 + 1, -y0, x0, -y0 - 1, x0, y0 + 1]);
  c.fillStyle = bevel(c, y0, -y0, opts.col || P.base); c.fill();
  c.save(); c.clip();
  if (!opts.noCamo) camo(c, rnd, P.camo, opts.camoN ?? 7, L, W, W * 0.28);
  // наклонный лобовой лист
  c.fillStyle = 'rgba(255,255,255,0.09)';
  c.fillRect(L / 2 - nose - 3, y0, 3, W);
  c.restore();
  c.strokeStyle = 'rgba(0,0,0,0.55)'; c.lineWidth = 0.5;
  poly(c, [x0 + 1, y0, L / 2 - nose, y0, L / 2, y0 + nose * 0.7, L / 2, -y0 - nose * 0.7, L / 2 - nose, -y0, x0 + 1, -y0, x0, -y0 - 1, x0, y0 + 1]);
  c.stroke();
}
function teamMarks(c, P, x, W, len = 2.2) {
  // полосы на надгусеничных полках + шеврон на корме
  len = Math.max(len, 4.5);
  c.fillStyle = P.team;
  c.fillRect(x - len + 2, -W / 2 + 0.3, len, 1.4);
  c.fillRect(x - len + 2, W / 2 - 1.7, len, 1.4);
  c.strokeStyle = 'rgba(0,0,0,0.45)'; c.lineWidth = 0.25;
  c.strokeRect(x - len + 2, -W / 2 + 0.3, len, 1.4); c.strokeRect(x - len + 2, W / 2 - 1.7, len, 1.4);
}
function headlights(c, L, W) {
  c.fillStyle = 'rgba(255,248,210,0.9)';
  c.fillRect(L / 2 - 1, -W / 2 + 1, 0.9, 1.2); c.fillRect(L / 2 - 1, W / 2 - 2.2, 0.9, 1.2);
}

// ---- башни ----
function tankTurret(c, P, o) {
  const r = o.r, bl = o.len, bw = o.bw;
  // ствол
  c.fillStyle = shade(P.metal, -0.1);
  const g = c.createLinearGradient(0, -bw / 2, 0, bw / 2);
  g.addColorStop(0, '#22241f'); g.addColorStop(0.45, shade(P.base, 0.05)); g.addColorStop(1, '#1d1f1a');
  c.fillStyle = g; c.fillRect(r * 0.5, -bw / 2, bl - r * 0.5, bw);
  if (o.fume) { c.fillStyle = g; rr(c, r + (bl - r) * 0.45, -bw * 0.75, bw * 2.4, bw * 1.5, bw * 0.5); c.fill(); }
  if (o.brake) { c.fillStyle = '#2a2c27'; c.fillRect(bl - bw * 1.6, -bw * 0.85, bw * 1.6, bw * 1.7); }
  if (o.twin) { c.fillStyle = g; c.fillRect(r * 0.5, -bw * 2.2, bl - r * 0.5, bw * 0.9); c.fillRect(r * 0.5, bw * 1.3, bl - r * 0.5, bw * 0.9); }
  // корпус башни — клиновидный
  const pts = o.round
    ? null
    : [r * 1.05, -r * 0.45, r * 0.35, -r * 0.95, -r * 0.85, -r * 0.85, -r * 1.15, -r * 0.45, -r * 1.15, r * 0.45, -r * 0.85, r * 0.85, r * 0.35, r * 0.95, r * 1.05, r * 0.45];
  c.save();
  c.shadowColor = 'rgba(0,0,0,0.55)'; c.shadowBlur = 2.5 * SC;
  if (pts) poly(c, pts); else { c.beginPath(); c.ellipse(0, 0, r * 1.05, r * 0.92, 0, 0, TAU); }
  c.fillStyle = bevel(c, -r, r, o.col || P.base, 1.1); c.fill();
  c.restore();
  c.save(); if (pts) poly(c, pts); else { c.beginPath(); c.ellipse(0, 0, r * 1.05, r * 0.92, 0, 0, TAU); } c.clip();
  camo(c, srng(hashStr('t' + r + P.ci)), P.camo, 3, r * 2, r * 2, r * 0.5);
  c.restore();
  c.strokeStyle = 'rgba(0,0,0,0.6)'; c.lineWidth = 0.45;
  if (pts) poly(c, pts); else { c.beginPath(); c.ellipse(0, 0, r * 1.05, r * 0.92, 0, 0, TAU); }
  c.stroke();
  // люки, приборы
  circle(c, -r * 0.35, -r * 0.38, r * 0.27, shade(P.base, -0.15), 'rgba(0,0,0,0.6)', 0.35);
  circle(c, -r * 0.3, r * 0.4, r * 0.22, shade(P.base, -0.1), 'rgba(0,0,0,0.6)', 0.35);
  c.fillStyle = '#20221e'; c.fillRect(r * 0.2, -r * 0.62, r * 0.35, r * 0.2);
  // командирский пулемёт
  line(c, -r * 0.35, -r * 0.38, r * 0.45, -r * 0.5, '#1b1c19', 0.45);
  // тактический знак команды
  c.fillStyle = P.team; c.fillRect(-r * 1.0, -r * 0.3, r * 0.55, r * 0.6);
  c.strokeStyle = 'rgba(0,0,0,0.5)'; c.lineWidth = 0.25; c.strokeRect(-r * 1.0, -r * 0.3, r * 0.55, r * 0.6);
}
function mgMount(c, P, r = 2.2, len = 6) {
  line(c, 0, 0, len, 0, '#151613', 0.8);
  c.save(); c.shadowColor = 'rgba(0,0,0,0.5)'; c.shadowBlur = 1.5 * SC;
  circle(c, 0, 0, r, radial(c, 0, 0, r, P.metal)); c.restore();
  c.fillStyle = P.team; c.fillRect(-r * 0.6, -r * 0.25, r * 0.5, r * 0.5);
}
function aaTurret(c, P, o) {
  const r = o.r;
  for (const y of [-r * 0.75, -r * 0.45, r * 0.45, r * 0.75]) line(c, 0, y, o.len, y, '#1b1c19', 0.65);
  c.fillStyle = '#26282a';
  for (const y of [-r * 0.6, r * 0.6]) c.fillRect(o.len - 2, y - 0.5, 2, 1);
  c.save(); c.shadowColor = 'rgba(0,0,0,0.55)'; c.shadowBlur = 2 * SC;
  rr(c, -r, -r * 0.85, r * 1.7, r * 1.7, r * 0.35); c.fillStyle = bevel(c, -r, r, o.col || P.base); c.fill(); c.restore();
  c.strokeStyle = 'rgba(0,0,0,0.6)'; c.lineWidth = 0.4; rr(c, -r, -r * 0.85, r * 1.7, r * 1.7, r * 0.35); c.stroke();
  // РЛС сопровождения
  c.beginPath(); c.ellipse(-r * 0.55, 0, r * 0.35, r * 0.75, 0, 0, TAU); c.fillStyle = '#c9ccc4'; c.fill(); c.strokeStyle = '#555'; c.lineWidth = 0.3; c.stroke();
  c.fillStyle = P.team; c.fillRect(r * 0.05, -r * 0.3, r * 0.4, r * 0.6);
}
function launcherTurret(c, P, o) {
  const w = o.w, h = o.h;
  c.save(); c.shadowColor = 'rgba(0,0,0,0.55)'; c.shadowBlur = 2 * SC;
  rr(c, -w / 2, -h / 2, w, h, 1); c.fillStyle = bevel(c, -h / 2, h / 2, o.col || P.base); c.fill(); c.restore();
  c.strokeStyle = 'rgba(0,0,0,0.6)'; c.lineWidth = 0.4; rr(c, -w / 2, -h / 2, w, h, 1); c.stroke();
  // торцы труб (смотрят вперёд) — видны как ряды сверху
  const cols = o.cols || 3, rows = o.rows || 4;
  for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) {
    const cx = -w / 2 + (w * (j + 0.5)) / cols, cy = -h / 2 + (h * (i + 0.5)) / rows;
    circle(c, cx, cy, Math.min(w / cols, h / rows) * 0.33, '#2a2c28', 'rgba(255,255,255,0.12)', 0.25);
  }
  c.fillStyle = P.team; c.fillRect(-w / 2 + 0.5, -h / 2 - 0.2, w - 1, 0.9);
}
function laserTurret(c, P, o) {
  const r = o.r;
  const g = c.createLinearGradient(0, -1, 0, 1);
  g.addColorStop(0, '#2d3238'); g.addColorStop(0.5, '#8a96a3'); g.addColorStop(1, '#2d3238');
  c.fillStyle = g; c.fillRect(0, -1.1, o.len, 2.2);
  c.fillStyle = '#ff5a4a'; c.fillRect(o.len - 1, -0.7, 1, 1.4);
  c.save(); c.shadowColor = 'rgba(0,0,0,0.55)'; c.shadowBlur = 2 * SC;
  c.beginPath(); c.ellipse(0, 0, r * 1.15, r * 0.85, 0, 0, TAU); c.fillStyle = bevel(c, -r, r, o.col || P.base, 1.2); c.fill(); c.restore();
  c.strokeStyle = 'rgba(0,0,0,0.6)'; c.lineWidth = 0.4; c.beginPath(); c.ellipse(0, 0, r * 1.15, r * 0.85, 0, 0, TAU); c.stroke();
  circle(c, -r * 0.3, 0, r * 0.38, '#20262c', 'rgba(140,220,255,0.6)', 0.4);
  circle(c, -r * 0.3, 0, r * 0.15, 'rgba(120,220,255,0.9)');
  c.fillStyle = P.team; c.fillRect(r * 0.2, -r * 0.65, r * 0.5, r * 0.3);
}
function navalTurret(c, P, o) {
  const r = o.r, n = o.n || 1, bl = o.len, bw = o.bw;
  const g = c.createLinearGradient(0, -bw, 0, bw);
  g.addColorStop(0, '#2a2f33'); g.addColorStop(0.5, '#7e878e'); g.addColorStop(1, '#2a2f33');
  for (let i = 0; i < n; i++) {
    const y = (i - (n - 1) / 2) * bw * 1.6;
    c.fillStyle = g; c.fillRect(r * 0.4, y - bw / 2, bl - r * 0.4, bw);
  }
  c.save(); c.shadowColor = 'rgba(0,0,0,0.55)'; c.shadowBlur = 2 * SC;
  poly(c, [r * 0.9, -r * 0.6, r * 0.3, -r * 0.9, -r * 1.1, -r * 0.8, -r * 1.1, r * 0.8, r * 0.3, r * 0.9, r * 0.9, r * 0.6]);
  c.fillStyle = bevel(c, -r, r, o.col || '#8a939b'); c.fill(); c.restore();
  c.strokeStyle = 'rgba(0,0,0,0.55)'; c.lineWidth = 0.4;
  poly(c, [r * 0.9, -r * 0.6, r * 0.3, -r * 0.9, -r * 1.1, -r * 0.8, -r * 1.1, r * 0.8, r * 0.3, r * 0.9, r * 0.9, r * 0.6]); c.stroke();
  c.fillStyle = 'rgba(0,0,0,0.3)'; c.fillRect(-r * 0.9, -r * 0.5, r * 0.3, r);
  if (o.team !== false) { c.fillStyle = P.team; c.fillRect(-r * 0.5, -r * 0.25, r * 0.5, r * 0.5); }
}
function samTurret(c, P, o) {
  const r = o.r;
  c.save(); c.shadowColor = 'rgba(0,0,0,0.5)'; c.shadowBlur = 1.5 * SC;
  circle(c, 0, 0, r, radial(c, 0, 0, r, '#8a939b')); c.restore();
  for (const y of [-r * 0.55, r * 0.55]) {
    rr(c, -r * 0.6, y - r * 0.32, r * 2.0, r * 0.64, 0.4); c.fillStyle = '#d7dbd5'; c.fill();
    c.strokeStyle = 'rgba(0,0,0,0.5)'; c.lineWidth = 0.3; c.stroke();
    c.fillStyle = '#b91c1c'; c.fillRect(r * 1.25, y - r * 0.2, r * 0.15, r * 0.4);
  }
}

// ---- вертолёты/самолёты ----
function heliBody(c, P, o) {
  const L = o.L, W = o.W;
  // хвостовая балка
  const tb = c.createLinearGradient(0, -1.2, 0, 1.2);
  tb.addColorStop(0, shade(P.base, -0.4)); tb.addColorStop(0.5, shade(P.base, 0.1)); tb.addColorStop(1, shade(P.base, -0.4));
  c.fillStyle = tb; poly(c, [-L * 0.1, -W * 0.18, -L * 0.62, -1, -L * 0.62, 1, -L * 0.1, W * 0.18]); c.fill();
  // стабилизатор
  c.fillStyle = shade(P.base, -0.1); c.fillRect(-L * 0.56, -W * 0.38, 2.2, W * 0.76);
  // фюзеляж
  c.save(); c.beginPath(); c.ellipse(L * 0.05, 0, L * 0.38, W / 2, 0, 0, TAU);
  c.fillStyle = bevel(c, -W / 2, W / 2, P.base, 1.2); c.fill(); c.clip();
  camo(c, srng(hashStr(o.key)), P.camo, 4, L * 0.7, W, W * 0.35);
  c.restore();
  c.strokeStyle = 'rgba(0,0,0,0.5)'; c.lineWidth = 0.4; c.beginPath(); c.ellipse(L * 0.05, 0, L * 0.38, W / 2, 0, 0, TAU); c.stroke();
  // кабина
  if (o.tandem) { glass(c, L * 0.12, -W * 0.22, L * 0.28, W * 0.44, W * 0.2); line(c, L * 0.26, -W * 0.2, L * 0.26, W * 0.2, 'rgba(0,0,0,0.5)', 0.35); }
  else glass(c, L * 0.2, -W * 0.36, L * 0.22, W * 0.72, W * 0.3);
  // двигатели
  for (const s of [-1, 1]) { rr(c, -L * 0.12, s * W * 0.18 - 1, L * 0.22, 2, 1); c.fillStyle = shade(P.base, -0.25); c.fill(); }
  grille(c, -L * 0.16, -1, 2, 2, 3);
  // втулка ротора
  circle(c, 0, 0, 1.6, '#2a2c2e', 'rgba(255,255,255,0.2)', 0.3);
  c.fillStyle = P.team; c.fillRect(-L * 0.45, -0.9, 3, 1.8);
}
function stubWings(c, P, x, span, pods = 2) {
  rr(c, x - 2.5, -span / 2, 5, span, 1.2); c.fillStyle = bevelX(c, x - 2.5, x + 2.5, shade(P.base, -0.05)); c.fill();
  c.strokeStyle = 'rgba(0,0,0,0.5)'; c.lineWidth = 0.35; c.stroke();
  for (const s of [-1, 1]) for (let k = 0; k < pods; k++) {
    const y = s * (span / 2 - 1.5 - k * 2.6);
    rr(c, x - 3.5, y - 1, 7, 2, 1); c.fillStyle = '#3c3f3a'; c.fill();
    circle(c, x + 3.3, y, 0.7, '#1a1a1a');
  }
}
function planeBody(c, P, o) {
  const L = o.L, S = o.span;
  const wingCol = shade(P.base, -0.05);
  // крылья
  c.save(); c.shadowColor = 'rgba(0,0,0,0.35)'; c.shadowBlur = 1.5 * SC;
  c.fillStyle = bevelX(c, -L * 0.3, L * 0.3, wingCol, 0.6);
  if (o.delta) poly(c, [L * 0.25, -1.5, -L * 0.22, -S / 2, -L * 0.3, -S / 2, -L * 0.28, -1.5, -L * 0.28, 1.5, -L * 0.3, S / 2, -L * 0.22, S / 2, L * 0.25, 1.5]);
  else poly(c, [L * 0.12, -1.5, -L * 0.02, -S / 2, -L * 0.14, -S / 2, -L * 0.1, -1.5, -L * 0.1, 1.5, -L * 0.14, S / 2, -L * 0.02, S / 2, L * 0.12, 1.5]);
  c.fill();
  c.restore();
  c.strokeStyle = 'rgba(0,0,0,0.45)'; c.lineWidth = 0.35; c.stroke();
  // стабилизаторы
  c.fillStyle = wingCol;
  poly(c, [-L * 0.32, -1, -L * 0.46, -S * 0.22, -L * 0.5, -S * 0.22, -L * 0.47, -1, -L * 0.47, 1, -L * 0.5, S * 0.22, -L * 0.46, S * 0.22, -L * 0.32, 1]);
  c.fill(); c.stroke();
  // двигатели под крылом
  if (o.engines) for (const y of o.engines) for (const s of [-1, 1]) {
    rr(c, -L * 0.06, s * y - 1.3, L * 0.2, 2.6, 1.2); c.fillStyle = bevel(c, s * y - 1.3, s * y + 1.3, shade(P.base, -0.2)); c.fill();
    circle(c, L * 0.14, s * y, 0.9, '#222');
  }
  // фюзеляж
  const fw = o.fw || 3;
  c.beginPath(); c.moveTo(L / 2, 0); c.quadraticCurveTo(L * 0.35, -fw, L * 0.1, -fw); c.lineTo(-L * 0.45, -fw * 0.7); c.lineTo(-L / 2, -fw * 0.5);
  c.lineTo(-L / 2, fw * 0.5); c.lineTo(-L * 0.45, fw * 0.7); c.lineTo(L * 0.1, fw); c.quadraticCurveTo(L * 0.35, fw, L / 2, 0); c.closePath();
  c.fillStyle = bevel(c, -fw, fw, P.base, 1.3); c.fill();
  c.strokeStyle = 'rgba(0,0,0,0.5)'; c.lineWidth = 0.4; c.stroke();
  // фонарь
  c.beginPath(); c.ellipse(L * 0.26, 0, L * 0.09, fw * 0.5, 0, 0, TAU);
  const g = c.createLinearGradient(L * 0.17, -fw, L * 0.35, fw); g.addColorStop(0, '#b5d8ef'); g.addColorStop(0.4, '#2d4b63'); g.addColorStop(1, '#0f1c27');
  c.fillStyle = g; c.fill();
  // сопла
  for (const y of o.nozzles || [0]) { circle(c, -L / 2 + 0.6, y, fw * 0.38, '#2b2b2b', '#555', 0.3); }
  // опознавательные знаки команды на крыльях
  for (const s of [-1, 1]) {
    const wx = o.delta ? -L * 0.18 : -L * 0.06, wy = s * S * 0.36;
    circle(c, wx, wy, Math.max(1.2, S * 0.045), P.team, 'rgba(255,255,255,0.7)', 0.35);
  }
  c.fillStyle = P.team; c.fillRect(-L * 0.47, -0.6, 2.4, 1.2);
}

// ---- корабли ----
function shipHull(c, P, L, W, o = {}) {
  const bow = o.bow ?? L * 0.28;
  const path = () => {
    c.beginPath();
    c.moveTo(L / 2, 0);
    c.quadraticCurveTo(L / 2 - bow * 0.5, -W / 2, L / 2 - bow, -W / 2);
    c.lineTo(-L / 2 + 2, -W / 2); c.quadraticCurveTo(-L / 2, -W / 2, -L / 2, -W / 2 + 2);
    c.lineTo(-L / 2, W / 2 - 2); c.quadraticCurveTo(-L / 2, W / 2, -L / 2 + 2, W / 2);
    c.lineTo(L / 2 - bow, W / 2); c.quadraticCurveTo(L / 2 - bow * 0.5, W / 2, L / 2, 0);
    c.closePath();
  };
  // борт
  path(); c.fillStyle = bevel(c, -W / 2, W / 2, o.col || P.base, 1.3); c.fill();
  c.strokeStyle = 'rgba(0,0,0,0.6)'; c.lineWidth = 0.5; c.stroke();
  // палуба
  c.save(); c.translate(-0.3, 0); c.scale(0.9, 0.8); path(); c.restore();
  c.fillStyle = o.deck || P.deck || '#5c6369'; c.fill();
  // ватерлиния/кромка
  c.save(); path(); c.clip();
  c.strokeStyle = 'rgba(255,255,255,0.12)'; c.lineWidth = 0.3;
  for (let x = -L / 2 + 3; x < L / 2 - bow; x += 3) { c.beginPath(); c.moveTo(x, -W * 0.38); c.lineTo(x, W * 0.38); c.stroke(); }
  c.restore();
  // носовая полоса команды
  c.fillStyle = P.team; c.fillRect(L / 2 - bow * 0.9, -W * 0.15, bow * 0.3, W * 0.3);
}
function superstructure(c, P, x, y, w, h, o = {}) {
  c.save(); c.shadowColor = 'rgba(0,0,0,0.5)'; c.shadowBlur = 2 * SC;
  rr(c, x, y, w, h, 0.8); c.fillStyle = bevel(c, y, y + h, o.col || '#8c959c'); c.fill(); c.restore();
  c.strokeStyle = 'rgba(0,0,0,0.5)'; c.lineWidth = 0.35; rr(c, x, y, w, h, 0.8); c.stroke();
  if (o.windows) { c.fillStyle = '#1d2a35'; c.fillRect(x + w - 1.2, y + 0.6, 0.8, h - 1.2); }
  if (o.inner) { rr(c, x + w * 0.2, y + h * 0.2, w * 0.5, h * 0.6, 0.6); c.fillStyle = shade(o.col || '#8c959c', 0.12); c.fill(); }
}

// ---- ховеры ----
function hoverBase(c, P, ph, L, W, rnd, o = {}) {
  rr(c, -L / 2, -W / 2, L, W, W * 0.32);
  c.fillStyle = '#26282a'; c.fill();
  rr(c, -L / 2 + 0.8, -W / 2 + 0.8, L - 1.6, W - 1.6, W * 0.28);
  c.strokeStyle = 'rgba(255,255,255,0.1)'; c.lineWidth = 0.4; c.stroke();
  // палуба
  rr(c, -L / 2 + 2, -W / 2 + 2, L - 4, W - 4, W * 0.22);
  c.fillStyle = bevel(c, -W / 2 + 2, W / 2 - 2, o.col || P.base); c.fill();
  c.save(); c.clip(); camo(c, rnd, P.camo, 5, L, W, W * 0.3); c.restore();
  c.strokeStyle = 'rgba(0,0,0,0.5)'; c.lineWidth = 0.4; rr(c, -L / 2 + 2, -W / 2 + 2, L - 4, W - 4, W * 0.22); c.stroke();
  // кормовые вентиляторы в кольцах
  const fr = o.fan || W * 0.2;
  for (const s of [-1, 1]) {
    const fx = -L / 2 + fr + 1.5, fy = s * (W / 2 - fr - 2);
    circle(c, fx, fy, fr, '#3a3d3f', '#1a1b1c', 0.6);
    circle(c, fx, fy, fr * 0.8, '#151617');
    c.save(); c.translate(fx, fy); c.rotate((ph / NF) * (TAU / 5) + s);
    c.strokeStyle = 'rgba(160,165,170,0.7)'; c.lineWidth = fr * 0.28;
    for (let k = 0; k < 5; k++) { const a = (k / 5) * TAU; c.beginPath(); c.moveTo(0, 0); c.lineTo(Math.cos(a) * fr * 0.75, Math.sin(a) * fr * 0.75); c.stroke(); }
    c.restore();
    circle(c, fx, fy, fr * 0.22, '#55595c');
  }
}

// ============================ описания юнитов ============================
// size — полуразмер холста; hull(c,P,ph,rnd); turrets: [{w, at:[x,y], size, fn(c,P)}]; frames — анимация корпуса
const U = {};
U.builder = {
  size: 15, frames: 1,
  hull(c, P, ph, rnd) {
    wheels(c, [-6.5, -2, 6], 12, 2.1, 2.6);
    hullBox(c, P, 21, 10.5, rnd, { nose: 1.5, camoN: 4 });
    // кабина
    rr(c, 4.5, -4.6, 5.2, 9.2, 1.2); c.fillStyle = bevel(c, -4.6, 4.6, shade(P.base, 0.08)); c.fill(); c.strokeStyle = 'rgba(0,0,0,0.5)'; c.lineWidth = 0.35; c.stroke();
    glass(c, 8.2, -3.8, 1.4, 7.6, 0.5);
    c.fillStyle = P.team; c.fillRect(5.2, -1.2, 2.2, 2.4);
    // платформа с краном
    c.fillStyle = '#4a4a42'; c.fillRect(-9.5, -4.2, 13, 8.4);
    c.strokeStyle = 'rgba(255,255,255,0.1)'; c.lineWidth = 0.3;
    for (let x = -9; x < 3; x += 1.6) { c.beginPath(); c.moveTo(x, -4.2); c.lineTo(x, 4.2); c.stroke(); }
    circle(c, 1.2, 0, 2.2, '#d4a017', '#5a4300', 0.4);
    rr(c, -9.5, -1, 11, 2, 0.6); c.fillStyle = '#e0ac1a'; c.fill(); c.strokeStyle = '#5a4300'; c.lineWidth = 0.35; c.stroke();
    hazard(c, -9.5, -1, 2.2, 2, 0.8);
    line(c, -9.5, 0, -11, 0, '#222', 0.5);
    headlights(c, 21, 10.5);
  },
};
U.scout_buggy = {
  size: 12, frames: 1,
  hull(c, P, ph, rnd) {
    wheels(c, [-4.8, 4.6], 11, 2.2, 2.6);
    // рама
    poly(c, [7.5, -2.5, 6, -4, -6.5, -4, -7.5, -3, -7.5, 3, -6.5, 4, 6, 4, 7.5, 2.5]);
    c.fillStyle = bevel(c, -4, 4, P.base); c.fill(); c.strokeStyle = 'rgba(0,0,0,0.55)'; c.lineWidth = 0.4; c.stroke();
    c.fillStyle = '#202220'; c.fillRect(-2.5, -3, 6, 6);
    // каркас безопасности
    c.strokeStyle = '#2a2b28'; c.lineWidth = 0.8; c.strokeRect(-3, -3.3, 6.8, 6.6);
    line(c, -3, -3.3, 3.8, 3.3, '#2a2b28', 0.5);
    c.fillStyle = '#3d3f38'; c.fillRect(-7, -2.2, 3, 4.4);
    grille(c, -7, -2.2, 3, 4.4, 4);
    c.fillStyle = P.team; c.fillRect(5, -2, 1.6, 4);
    headlights(c, 15, 8);
  },
  turrets: [{ w: 0, at: [-0.5, 0], size: 8, fn: (c, P) => mgMount(c, P, 1.8, 6) }],
};
U.light_tank = {
  size: 22, frames: NF,
  hull(c, P, ph, rnd) {
    tracks(c, P, ph, 21, 15, 3.6);
    hullBox(c, P, 20, 11.5, rnd, {});
    grille(c, -9.2, -3.2, 3.2, 6.4, 5);
    teamMarks(c, P, 6, 11.5);
    headlights(c, 20, 11.5);
  },
  turrets: [{ w: 0, at: [-0.5, 0], size: 18, fn: (c, P) => tankTurret(c, P, { r: 4.6, len: 14.5, bw: 1.4, fume: true, brake: false }) }],
};
U.artillery = {
  size: 26, frames: NF,
  hull(c, P, ph, rnd) {
    tracks(c, P, ph, 23, 15, 3.5);
    hullBox(c, P, 22, 11.5, rnd, {});
    grille(c, 6, -3.5, 3.2, 7, 5);
    teamMarks(c, P, 8, 11.5);
    c.fillStyle = '#2d2f29'; c.fillRect(-11.6, -2.5, 1.4, 5); // откидной сошник
  },
  turrets: [{
    w: 0, at: [-3.5, 0], size: 26,
    fn(c, P) {
      const g = c.createLinearGradient(0, -1, 0, 1); g.addColorStop(0, '#1f211c'); g.addColorStop(0.5, '#5b6046'); g.addColorStop(1, '#1f211c');
      c.fillStyle = g; c.fillRect(3, -1.1, 18, 2.2);
      c.fillStyle = '#2a2c27'; c.fillRect(19.5, -1.7, 2.6, 3.4);
      c.save(); c.shadowColor = 'rgba(0,0,0,0.55)'; c.shadowBlur = 2.5 * SC;
      rr(c, -6.5, -5, 11, 10, 1.5); c.fillStyle = bevel(c, -5, 5, P.base, 1.1); c.fill(); c.restore();
      c.save(); rr(c, -6.5, -5, 11, 10, 1.5); c.clip(); camo(c, srng(7 + P.ci), P.camo, 3, 11, 10, 3); c.restore();
      c.strokeStyle = 'rgba(0,0,0,0.6)'; c.lineWidth = 0.45; rr(c, -6.5, -5, 11, 10, 1.5); c.stroke();
      panel(c, -5.5, -4, 4, 3); circle(c, -3, 2.5, 1.2, shade(P.base, -0.15), 'rgba(0,0,0,0.5)', 0.3);
      c.fillStyle = P.team; c.fillRect(-6, -1, 1.6, 2);
    },
  }],
};
U.aa_vehicle = {
  size: 18, frames: NF,
  hull(c, P, ph, rnd) {
    tracks(c, P, ph, 20, 14, 3.4);
    hullBox(c, P, 19, 11, rnd, {});
    grille(c, -8.8, -3, 3, 6, 5);
    teamMarks(c, P, 5.5, 11);
  },
  turrets: [{ w: 0, at: [-0.5, 0], size: 14, fn: (c, P) => aaTurret(c, P, { r: 4.4, len: 11 }) }],
};
U.hover_tank = {
  size: 18, frames: NF, anim: 'time',
  hull(c, P, ph, rnd) { hoverBase(c, P, ph, 22, 15, rnd, { fan: 2.6 }); c.fillStyle = P.team; c.fillRect(7, -1.5, 2, 3); },
  turrets: [{ w: 0, at: [1, 0], size: 15, fn: (c, P) => tankTurret(c, P, { r: 3.9, len: 11.5, bw: 1.1, round: true }) }],
};
U.heavy_tank = {
  size: 30, frames: NF,
  hull(c, P, ph, rnd) {
    tracks(c, P, ph, 28, 20, 4.6);
    // боковые экраны
    for (const s of [-1, 1]) { rr(c, -12, s > 0 ? 9.2 - 1.6 : -9.2, 24, 1.6, 0.4); c.fillStyle = shade(P.base, -0.15); c.fill(); }
    hullBox(c, P, 27, 15, rnd, { nose: 3.5 });
    grille(c, -12.5, -4.5, 4, 9, 6);
    teamMarks(c, P, 8, 15, 3);
    headlights(c, 27, 15);
  },
  turrets: [{ w: 0, at: [-1.5, 0], size: 26, fn: (c, P) => tankTurret(c, P, { r: 6.6, len: 20, bw: 1.9, fume: true, brake: true }) }],
};
U.mlrs = {
  size: 22, frames: 1,
  hull(c, P, ph, rnd) {
    wheels(c, [-8, -3.5, 3.5, 8], 14, 2.1, 2.8);
    hullBox(c, P, 26, 11.5, rnd, { nose: 1.5, camoN: 5 });
    rr(c, 7.5, -5, 5, 10, 1.2); c.fillStyle = bevel(c, -5, 5, shade(P.base, 0.06)); c.fill(); c.strokeStyle = 'rgba(0,0,0,0.5)'; c.lineWidth = 0.35; c.stroke();
    glass(c, 11.2, -4, 1.4, 8, 0.5);
    c.fillStyle = P.team; c.fillRect(8.2, -1.2, 2, 2.4);
    headlights(c, 26, 11.5);
  },
  turrets: [{ w: 0, at: [-4, 0], size: 14, fn: (c, P) => launcherTurret(c, P, { w: 11, h: 9, cols: 4, rows: 3 }) }],
};
U.heavy_hover = {
  size: 22, frames: NF, anim: 'time',
  hull(c, P, ph, rnd) {
    hoverBase(c, P, ph, 28, 19, rnd, { fan: 3.2 });
    c.fillStyle = 'rgba(0,0,0,0.3)'; c.fillRect(4, -6, 6, 12);
    grille(c, 4.5, -5, 5, 10, 6, false);
    c.fillStyle = P.team; c.fillRect(10.5, -2, 2, 4);
  },
  turrets: [{ w: 0, at: [-1, 0], size: 18, fn: (c, P) => laserTurret(c, P, { r: 4.8, len: 14 }) }],
};
U.combat_engineer = {
  size: 20, frames: NF,
  hull(c, P, ph, rnd) {
    tracks(c, P, ph, 21, 16, 3.8);
    hullBox(c, P, 20, 12.5, rnd, { nose: 1.5 });
    // бульдозерный отвал
    c.beginPath(); c.moveTo(12.6, -9); c.quadraticCurveTo(14.6, 0, 12.6, 9); c.lineTo(11.4, 9); c.quadraticCurveTo(13.2, 0, 11.4, -9); c.closePath();
    c.fillStyle = '#7b7d74'; c.fill(); c.strokeStyle = '#2b2c28'; c.lineWidth = 0.4; c.stroke();
    hazard(c, 11.2, -9, 1.2, 3, 0.7); hazard(c, 11.2, 6, 1.2, 3, 0.7);
    line(c, 9, -5, 11.6, -6.5, '#333', 0.8); line(c, 9, 5, 11.6, 6.5, '#333', 0.8);
    // кран-манипулятор
    circle(c, -5, -2, 2, '#d4a017', '#5a4300', 0.4);
    rr(c, -10, -3, 6, 2, 0.6); c.fillStyle = '#e0ac1a'; c.fill(); c.strokeStyle = '#5a4300'; c.lineWidth = 0.35; c.stroke();
    teamMarks(c, P, 5, 12.5);
    grille(c, -9.5, 1.5, 3.5, 3.5, 4);
  },
  turrets: [{ w: 0, at: [1.5, 2.5], size: 9, fn: (c, P) => mgMount(c, P, 2, 6.5) }],
};
U.apc = {
  size: 20, frames: 1,
  hull(c, P, ph, rnd) {
    wheels(c, [-8, -3, 2.5, 7.5], 15, 2.2, 3);
    hullBox(c, P, 26, 12.5, rnd, { nose: 4 });
    for (const x of [-9, -5]) for (const s of [-1, 1]) { rr(c, x, s * 3.2 - 1.4, 3, 2.8, 0.6); c.fillStyle = shade(P.base, -0.1); c.fill(); panel(c, x, s * 3.2 - 1.4, 3, 2.8, 0.5); }
    c.fillStyle = '#2b2d27'; c.fillRect(-13, -3, 1, 6); // кормовая аппарель
    grille(c, 6, -5.5, 3, 3, 3);
    teamMarks(c, P, 3, 12.5, 3);
    headlights(c, 26, 12.5);
  },
  turrets: [{ w: 0, at: [2, 1.5], size: 9, fn: (c, P) => mgMount(c, P, 2.4, 7) }],
};
// авиация
U.air_scout = { size: 18, air: 'plane', hull(c, P) { planeBody(c, P, { L: 24, span: 30, fw: 2.4, nozzles: [0] }); line(c, 4, 0, 10, 0, 'rgba(0,0,0,0.25)', 0.4); } };
U.recon_drone = {
  size: 14, air: 'heli', rotor: [{ x: 6.5, y: -6.5, r: 4.6 }, { x: 6.5, y: 6.5, r: 4.6 }, { x: -6.5, y: -6.5, r: 4.6 }, { x: -6.5, y: 6.5, r: 4.6 }],
  hull(c, P) {
    // рама-«икс» с моторами
    for (const [x, y] of [[6.5, -6.5], [6.5, 6.5], [-6.5, -6.5], [-6.5, 6.5]]) {
      line(c, 0, 0, x, y, '#2b2e30', 1.8);
      line(c, 0, 0, x, y, 'rgba(255,255,255,0.12)', 0.5);
      circle(c, x, y, 1.7, '#3a3d3f', '#151617', 0.4);
    }
    // корпус
    rr(c, -4.2, -3, 8.4, 6, 2.4); c.fillStyle = bevel(c, -3, 3, P.base, 1.2); c.fill();
    c.strokeStyle = 'rgba(0,0,0,0.55)'; c.lineWidth = 0.4; c.stroke();
    // батарея и антенна
    rr(c, -3.6, -1.3, 3.2, 2.6, 0.6); c.fillStyle = shade(P.base, -0.25); c.fill();
    line(c, -3.8, 0, -6.8, 0, '#1b1c1d', 0.4);
    // подвес камеры (смотрит вперёд)
    circle(c, 3.2, 0, 1.9, '#1d2023', '#0b0c0d', 0.4);
    circle(c, 3.7, 0, 0.9, '#4fc3f7', 'rgba(0,0,0,0.6)', 0.2);
    c.fillStyle = P.team; c.fillRect(-0.6, -2.6, 1.6, 1.2); c.fillRect(-0.6, 1.4, 1.6, 1.2);
  },
};
U.interceptor = { size: 18, air: 'plane', hull(c, P) { planeBody(c, P, { L: 26, span: 20, fw: 2.8, delta: true, nozzles: [-1.2, 1.2] }); } };
U.bomber = { size: 32, air: 'plane', hull(c, P) { planeBody(c, P, { L: 38, span: 52, fw: 4, engines: [8, 16], nozzles: [0] }); c.fillStyle = 'rgba(0,0,0,0.3)'; c.fillRect(-6, -2, 10, 4); } };
U.gunship = {
  size: 22, air: 'heli', rotor: [{ x: 0, r: 17 }],
  hull(c, P) { stubWings(c, P, 1, 15, 2); heliBody(c, P, { L: 30, W: 7.5, tandem: true, key: 'gs' }); },
};
U.heavy_gunship = {
  size: 26, air: 'heli', rotor: [{ x: 0, r: 21 }],
  hull(c, P) { stubWings(c, P, 0, 19, 3); heliBody(c, P, { L: 36, W: 10, tandem: true, key: 'hgs' }); },
  turrets: [{ w: 0, at: [12, 0], size: 8, fn: (c, P) => { line(c, 0, 0, 6, 0, '#1b1c19', 1); circle(c, 0, 0, 1.8, '#2f3234', '#111', 0.3); } }],
};
U.air_transport = {
  size: 28, air: 'heli', rotor: [{ x: 12, r: 15 }, { x: -12, r: 15 }],
  hull(c, P) {
    const L = 36, W = 9;
    rr(c, -L / 2, -W / 2, L, W, W / 2); c.fillStyle = bevel(c, -W / 2, W / 2, P.base, 1.2); c.fill();
    c.save(); rr(c, -L / 2, -W / 2, L, W, W / 2); c.clip(); camo(c, srng(31 + P.ci), P.camo, 5, L, W, 3); c.restore();
    c.strokeStyle = 'rgba(0,0,0,0.5)'; c.lineWidth = 0.4; rr(c, -L / 2, -W / 2, L, W, W / 2); c.stroke();
    glass(c, L / 2 - 6, -3, 4.5, 6, 2);
    // пилоны роторов
    rr(c, -L / 2 + 1, -2.2, 8, 4.4, 1.5); c.fillStyle = shade(P.base, -0.15); c.fill();
    for (const x of [12, -12]) circle(c, x, 0, 1.6, '#2a2c2e');
    grille(c, -L / 2 + 2, -1.5, 5, 3, 4);
    for (let x = -8; x <= 6; x += 3.5) panel(c, x, -W / 2 + 1, 3, W - 2, 0.2);
    c.fillStyle = P.team; c.fillRect(-2, -1.2, 4, 2.4);
  },
};
// флот
U.amph_builder = {
  size: 18, frames: NF, anim: 'time',
  hull(c, P, ph, rnd) {
    hoverBase(c, P, ph, 24, 17, rnd, { fan: 2.8 });
    rr(c, 4, -4, 6, 8, 1); c.fillStyle = bevel(c, -4, 4, '#80857a'); c.fill(); c.strokeStyle = 'rgba(0,0,0,0.5)'; c.lineWidth = 0.35; c.stroke();
    glass(c, 8.5, -3.2, 1.3, 6.4, 0.4);
    circle(c, -2, 0, 2.4, '#d4a017', '#5a4300', 0.4);
    rr(c, -9, -1, 8, 2, 0.6); c.fillStyle = '#e0ac1a'; c.fill(); c.strokeStyle = '#5a4300'; c.lineWidth = 0.35; c.stroke();
    hazard(c, -9, -1, 2, 2, 0.8);
    c.fillStyle = P.team; c.fillRect(5, -1, 2.5, 2);
  },
};
U.gunboat = {
  size: 20, ship: true,
  hull(c, P) {
    shipHull(c, P, 26, 9, { bow: 9 });
    superstructure(c, P, -5, -3, 7, 6, { windows: true, inner: true });
    line(c, -1.5, 0, -6, 0, '#333', 0.4);
    circle(c, -3, 0, 1, '#2d3238');
    c.fillStyle = '#4b535a'; c.fillRect(-12, -2.5, 4, 5);
    c.fillStyle = P.team; c.fillRect(-12.8, -1, 1.2, 2);
  },
  turrets: [{ w: 0, at: [5, 0], size: 10, fn: (c, P) => navalTurret(c, P, { r: 2.4, len: 8, bw: 0.9, n: 1 }) }],
};
U.frigate = {
  size: 30, ship: true,
  hull(c, P) {
    shipHull(c, P, 46, 12, { bow: 13 });
    superstructure(c, P, -6, -4.2, 13, 8.4, { windows: true, inner: true });
    // мачта с РЛС
    circle(c, 1, 0, 2.2, '#9aa3ab', '#333', 0.35);
    line(c, -1.2, 0, 3.2, 0, '#333', 0.6);
    // вертолётная площадка
    c.fillStyle = '#4e555b'; c.fillRect(-22, -5, 8, 10);
    c.strokeStyle = 'rgba(255,255,255,0.5)'; c.lineWidth = 0.4; c.beginPath(); c.arc(-18, 0, 3.2, 0, TAU); c.stroke();
    c.fillStyle = P.team; c.fillRect(-23, -1, 1, 2);
  },
  turrets: [
    { w: 0, at: [12, 0], size: 14, fn: (c, P) => navalTurret(c, P, { r: 3.2, len: 11, bw: 1.1, n: 1 }) },
    { w: 1, at: [-10, 0], size: 9, fn: (c, P) => samTurret(c, P, { r: 2.2 }) },
  ],
};
U.submarine = {
  size: 24, sub: true,
  hull(c, P) {
    const L = 36, W = 7.5;
    c.beginPath(); c.ellipse(0, 0, L / 2, W / 2, 0, 0, TAU);
    const g = c.createLinearGradient(0, -W / 2, 0, W / 2); g.addColorStop(0, '#0f1417'); g.addColorStop(0.4, '#3a454c'); g.addColorStop(1, '#0c1013');
    c.fillStyle = g; c.fill(); c.strokeStyle = 'rgba(0,0,0,0.6)'; c.lineWidth = 0.4; c.stroke();
    // рубка
    rr(c, 2, -1.6, 7, 3.2, 1.6); c.fillStyle = '#2b3439'; c.fill(); c.strokeStyle = '#11171a'; c.stroke();
    line(c, 5.5, -4.5, 5.5, 4.5, '#1b2226', 0.9);
    // кормовое оперение
    line(c, -L / 2 + 1.5, -4.5, -L / 2 + 1.5, 4.5, '#1b2226', 1);
    c.fillStyle = 'rgba(255,255,255,0.06)'; c.fillRect(-L / 2 + 4, -0.6, L - 10, 1.2);
    c.fillStyle = P.team; c.fillRect(3, -0.6, 2.5, 1.2);
  },
};
U.sea_transport = {
  size: 30, ship: true,
  hull(c, P) {
    shipHull(c, P, 44, 15, { bow: 6 });
    // грузовая палуба
    c.fillStyle = '#4a5157'; c.fillRect(-10, -5.5, 26, 11);
    c.strokeStyle = 'rgba(255,255,255,0.12)'; c.lineWidth = 0.3;
    for (let x = -9; x < 16; x += 2.5) { c.beginPath(); c.moveTo(x, -5.5); c.lineTo(x, 5.5); c.stroke(); }
    hazard(c, 16, -5.5, 1.2, 11, 1);
    superstructure(c, P, -20, -6, 8, 12, { windows: true, inner: true });
    c.fillStyle = P.team; c.fillRect(-21.5, -1.2, 1.2, 2.4);
  },
};
U.missile_cruiser = {
  size: 40, ship: true,
  hull(c, P) {
    shipHull(c, P, 62, 16, { bow: 18 });
    // ячейки УВП
    for (const x0 of [14, -24]) {
      c.fillStyle = '#4a5157'; c.fillRect(x0, -4, 8, 8);
      c.strokeStyle = 'rgba(0,0,0,0.5)'; c.lineWidth = 0.3;
      for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) c.strokeRect(x0 + i * 2, -4 + j * 2, 2, 2);
    }
    superstructure(c, P, -8, -6, 16, 12, { windows: true, inner: true });
    circle(c, 0, 0, 3, '#a4adb4', '#333', 0.35);
    c.fillStyle = '#3b4247'; c.fillRect(-9.5, -2, 2, 4);
    c.fillStyle = P.team; c.fillRect(-30, -1.5, 1.4, 3);
  },
  turrets: [
    { w: 0, at: [14, 0], size: 10, fn: (c, P) => samTurret(c, P, { r: 2.8 }) },
    { w: 1, at: [-12, 0], size: 10, fn: (c, P) => launcherTurret(c, P, { w: 6, h: 7, cols: 2, rows: 2, col: '#7d868e' }) },
  ],
};
U.battleship = {
  size: 50, ship: true,
  hull(c, P) {
    shipHull(c, P, 80, 20, { bow: 22 });
    c.strokeStyle = 'rgba(0,0,0,0.25)'; c.lineWidth = 0.3;
    for (let x = -36; x < 30; x += 2) { c.beginPath(); c.moveTo(x, -7); c.lineTo(x, 7); c.stroke(); }
    superstructure(c, P, -12, -6.5, 22, 13, { windows: true, inner: true });
    superstructure(c, P, -6, -4, 10, 8, { col: '#99a2a9' });
    circle(c, -10, 0, 2.6, '#3a4045', '#222', 0.4); // труба
    circle(c, -10, 0, 1.6, '#111');
    c.fillStyle = P.team; c.fillRect(-39.5, -2, 1.4, 4);
  },
  turrets: [
    { w: 0, at: [20, 0], size: 22, fn: (c, P) => navalTurret(c, P, { r: 5.5, len: 19, bw: 1.2, n: 3 }) },
    { w: 1, at: [-20, 0], size: 22, fn: (c, P) => navalTurret(c, P, { r: 5.5, len: 19, bw: 1.2, n: 3 }) },
    { w: 2, at: [0, 0], size: 8, fn: (c, P) => { for (const y of [-0.7, 0.7]) line(c, 0, y, 5, y, '#222', 0.5); circle(c, 0, 0, 1.6, '#7e878e', '#222', 0.3); } },
  ],
};
// экспериментальные
U.exp_tank = {
  size: 52, frames: NF,
  hull(c, P, ph, rnd) {
    for (const s of [-1, 1]) { c.save(); c.translate(0, s * 13.5); tracks(c, P, ph, 56, 15, 6); c.restore(); }
    hullBox(c, P, 54, 34, rnd, { nose: 6, camoN: 10 });
    grille(c, -25, -10, 7, 20, 10);
    for (const x of [-14, -6]) for (const s of [-1, 1]) { rr(c, x, s * 10 - 2.5, 5, 5, 1); c.fillStyle = shade(P.base, -0.12); c.fill(); panel(c, x, s * 10 - 2.5, 5, 5, 0.5); }
    c.fillStyle = P.team; c.fillRect(18, -16, 5, 2.4); c.fillRect(18, 13.6, 5, 2.4);
    headlights(c, 54, 34);
  },
  turrets: [
    { w: 0, at: [4, 0], size: 46, fn: (c, P) => tankTurret(c, P, { r: 13, len: 40, bw: 2.6, twin: true, brake: true }) },
    { w: 1, at: [-18, 0], size: 12, fn: (c, P) => launcherTurret(c, P, { w: 8, h: 9, cols: 2, rows: 3 }) },
  ],
};
U.exp_hover = {
  size: 50, frames: NF, anim: 'time',
  hull(c, P, ph, rnd) {
    hoverBase(c, P, ph, 66, 44, rnd, { fan: 6 });
    superstructure(c, P, -8, -9, 18, 18, { col: '#7b816f', inner: true });
    grille(c, -20, -5, 8, 10, 8);
    c.fillStyle = P.team; c.fillRect(24, -4, 4, 8);
  },
  turrets: [
    { w: 0, at: [8, -14], size: 20, fn: (c, P) => laserTurret(c, P, { r: 5.5, len: 16 }) },
    { w: 1, at: [8, 14], size: 20, fn: (c, P) => laserTurret(c, P, { r: 5.5, len: 16 }) },
    { w: 2, at: [-16, 0], size: 10, fn: (c, P) => samTurret(c, P, { r: 3 }) },
  ],
};
U.exp_airship = {
  size: 54, air: 'heli', airship: true,
  hull(c, P) {
    const L = 90, W = 34;
    c.beginPath(); c.ellipse(0, 0, L / 2, W / 2, 0, 0, TAU);
    const g = c.createLinearGradient(0, -W / 2, 0, W / 2);
    g.addColorStop(0, '#3e443e'); g.addColorStop(0.3, '#8d958a'); g.addColorStop(0.55, '#737b70'); g.addColorStop(1, '#2c312c');
    c.fillStyle = g; c.fill();
    c.save(); c.clip();
    c.strokeStyle = 'rgba(0,0,0,0.18)'; c.lineWidth = 0.5;
    for (let x = -L / 2; x < L / 2; x += 6) { c.beginPath(); c.moveTo(x, -W / 2); c.lineTo(x, W / 2); c.stroke(); }
    camo(c, srng(99), PAL.exp.camo, 6, L, W, 8);
    c.restore();
    c.strokeStyle = 'rgba(0,0,0,0.6)'; c.lineWidth = 0.6; c.beginPath(); c.ellipse(0, 0, L / 2, W / 2, 0, 0, TAU); c.stroke();
    // оперение
    for (const s of [-1, 1]) { poly(c, [-L / 2 + 10, s * 4, -L / 2 - 2, s * 14, -L / 2 - 4, s * 14, -L / 2 + 2, s * 3]); c.fillStyle = '#4c534a'; c.fill(); c.stroke(); }
    // мотогондолы
    for (const x of [14, -14]) for (const s of [-1, 1]) { rr(c, x - 4, s * (W / 2 + 1) - 2, 8, 4, 2); c.fillStyle = '#3b4038'; c.fill(); }
    c.fillStyle = P.team; c.fillRect(-30, -2, 8, 4); c.fillRect(22, -W / 2 + 4, 6, 3); c.fillRect(22, W / 2 - 7, 6, 3);
  },
  props: [[14, 18], [14, -18], [-14, 18], [-14, -18]],
  turrets: [
    { w: 0, at: [0, 0], size: 10, fn: (c, P) => { circle(c, 0, 0, 4, radial(c, 0, 0, 4, '#5d6559')); c.fillStyle = '#1e211d'; c.fillRect(-2, -2, 4, 4); } },
    { w: 1, at: [24, 0], size: 10, fn: (c, P) => aaTurret(c, P, { r: 3.5, len: 8, col: '#6b7365' }) },
  ],
};

// ============================ здания ============================
// Здание: base(c,P,w,h) — статичный предрендер (с тенью), anim(ctx,e,t,P,w,h) — живые элементы,
// turret — поворотная башня (оружие 0)
const B = {};
const CONC = '#8b8a82', CONC_D = '#6a685f', ROOF = '#6d747b', ROOF_D = '#4b5157', WALL = '#4f4d47';

function pad(c, w, h, col = CONC) {
  c.fillStyle = 'rgba(0,0,0,0.28)'; c.fillRect(-w / 2 + 3, -h / 2 + 3, w, h);
  rr(c, -w / 2 + 0.5, -h / 2 + 0.5, w - 1, h - 1, 1.5);
  const g = c.createLinearGradient(-w / 2, -h / 2, w / 2, h / 2);
  g.addColorStop(0, shade(col, 0.08)); g.addColorStop(1, shade(col, -0.12));
  c.fillStyle = g; c.fill();
  c.strokeStyle = 'rgba(0,0,0,0.35)'; c.lineWidth = 0.5; c.stroke();
  c.strokeStyle = 'rgba(0,0,0,0.12)'; c.lineWidth = 0.3;
  for (let x = -w / 2 + 10; x < w / 2; x += 10) { c.beginPath(); c.moveTo(x, -h / 2 + 1); c.lineTo(x, h / 2 - 1); c.stroke(); }
  for (let y = -h / 2 + 10; y < h / 2; y += 10) { c.beginPath(); c.moveTo(-w / 2 + 1, y); c.lineTo(w / 2 - 1, y); c.stroke(); }
  // пятна грязи
  const rnd = srng(hashStr('pad' + w + h));
  for (let i = 0; i < 6; i++) { c.fillStyle = `rgba(60,50,35,${0.06 + rnd() * 0.08})`; c.beginPath(); c.arc((rnd() - 0.5) * w * 0.9, (rnd() - 0.5) * h * 0.9, 2 + rnd() * 5, 0, TAU); c.fill(); }
}
/** Объёмный блок: крыша + южная стена + тень. */
function block(c, x, y, w, h, hg, col = ROOF, o = {}) {
  c.save();
  c.fillStyle = 'rgba(0,0,0,0.35)';
  c.beginPath(); c.moveTo(x + w, y); c.lineTo(x + w + hg * 0.7, y + hg * 0.7); c.lineTo(x + w + hg * 0.7, y + h + hg * 0.7); c.lineTo(x + hg * 0.7, y + h + hg * 0.7); c.lineTo(x, y + h); c.closePath(); c.fill();
  c.restore();
  // южная стена
  c.fillStyle = shade(o.wall || WALL, 0); c.fillRect(x, y + h - hg * 0.35, w, hg * 0.35);
  c.fillStyle = 'rgba(255,255,255,0.06)'; c.fillRect(x, y + h - hg * 0.35, w, 0.4);
  // крыша
  const g = c.createLinearGradient(x, y, x + w * 0.4, y + h);
  g.addColorStop(0, shade(col, 0.14)); g.addColorStop(1, shade(col, -0.12));
  c.fillStyle = g; c.fillRect(x, y - hg * 0.35, w, h);
  c.strokeStyle = 'rgba(0,0,0,0.5)'; c.lineWidth = 0.45; c.strokeRect(x, y - hg * 0.35, w, h);
  c.strokeStyle = 'rgba(255,255,255,0.12)'; c.lineWidth = 0.4; c.strokeRect(x + 0.8, y - hg * 0.35 + 0.8, w - 1.6, h - 1.6);
  return { x, y: y - hg * 0.35, w, h };
}
function roofRibs(c, r, n, vertical = true, a = 0.18) {
  c.strokeStyle = `rgba(0,0,0,${a})`; c.lineWidth = 0.4;
  for (let i = 1; i < n; i++) {
    c.beginPath();
    if (vertical) { const x = r.x + (r.w * i) / n; c.moveTo(x, r.y + 0.5); c.lineTo(x, r.y + r.h - 0.5); }
    else { const y = r.y + (r.h * i) / n; c.moveTo(r.x + 0.5, y); c.lineTo(r.x + r.w - 0.5, y); }
    c.stroke();
  }
}
function vent(c, x, y, r) { circle(c, x, y, r, '#5c6167', '#2b2e31', 0.4); circle(c, x, y, r * 0.7, '#25282b'); }
function tank(c, x, y, r, col = '#a9aca4') {
  c.fillStyle = 'rgba(0,0,0,0.35)'; c.beginPath(); c.arc(x + r * 0.35, y + r * 0.35, r, 0, TAU); c.fill();
  circle(c, x, y, r, radial(c, x, y, r, col), 'rgba(0,0,0,0.5)', 0.4);
  circle(c, x - r * 0.15, y - r * 0.15, r * 0.35, 'rgba(255,255,255,0.15)');
}
function flag(c, P, x, y) { line(c, x, y, x, y - 6, '#333', 0.5); c.fillStyle = P.team; c.fillRect(x, y - 6, 4, 2.6); }
function teamStripe(c, P, x, y, w, h) { c.fillStyle = P.team; c.fillRect(x, y, w, h); c.strokeStyle = 'rgba(0,0,0,0.4)'; c.lineWidth = 0.3; c.strokeRect(x, y, w, h); }
function heliPad(c, x, y, r) {
  circle(c, x, y, r, '#55585a', 'rgba(255,255,255,0.55)', 0.6);
  c.fillStyle = 'rgba(255,255,255,0.75)';
  c.fillRect(x - r * 0.35, y - r * 0.45, r * 0.16, r * 0.9); c.fillRect(x + r * 0.19, y - r * 0.45, r * 0.16, r * 0.9); c.fillRect(x - r * 0.35, y - r * 0.08, r * 0.7, r * 0.16);
}
function waterBase(c, w, h) {
  // понтоны/сваи на воде
  c.fillStyle = 'rgba(0,10,20,0.3)'; c.fillRect(-w / 2 + 3, -h / 2 + 3, w, h);
}

B.hq = {
  base(c, P, w, h) {
    pad(c, w, h);
    const r1 = block(c, -32, -26, 44, 40, 10, ROOF);
    roofRibs(c, r1, 6, true, 0.1);
    const r2 = block(c, -24, -22, 22, 18, 8, '#7d848b');
    vent(c, -16, -17, 2.2); vent(c, -9, -17, 2.2);
    grille(c, r1.x + 30, r1.y + 4, 10, 6, 6);
    teamStripe(c, P, r1.x, r1.y + r1.h - 4, r1.w, 2.5);
    // вертолётная площадка
    heliPad(c, 24, -22, 10);
    // гаражные ворота снизу
    c.fillStyle = '#3a3c3e'; c.fillRect(-12, 13.5, 16, 3); hazard(c, -12, 16.5, 16, 1.5, 1);
    // мачта связи
    tank(c, 22, 6, 5, '#b9bcb4');
    c.fillStyle = '#3a3a3a'; c.fillRect(-36, 22, 72, 1);
    flag(c, P, 30, 34);
    teamStripe(c, P, 18, 26, 18, 2);
  },
  anim(ctx, e, t, P) {
    // вращающаяся антенна РЛС на крыше
    ctx.save(); ctx.translate(e.x - 6, e.y - 16); ctx.rotate(t * 1.6);
    ctx.fillStyle = '#d7dad3'; ctx.fillRect(-5, -1, 10, 2); ctx.fillStyle = '#555'; ctx.fillRect(-0.8, -0.8, 1.6, 1.6);
    ctx.restore();
    blink(ctx, e.x + 24, e.y - 33, t, '#ff3b30', 0);
    blink(ctx, e.x - 36, e.y + 22, t, '#ff3b30', 0.5);
  },
  turret: { at: [26, 14], size: 10, fn: (c, P) => mgMount(c, P, 3, 9) },
};
function blink(ctx, x, y, t, col, ph) {
  if (((t + ph) % 1.2) < 0.35) {
    ctx.globalCompositeOperation = 'lighter';
    const g = ctx.createRadialGradient(x, y, 0, x, y, 3); g.addColorStop(0, col); g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, 3, 0, TAU); ctx.fill();
    ctx.globalCompositeOperation = 'source-over';
  }
}
B.extractor = {
  base(c, P, w, h) {
    pad(c, w, h, '#7d7b73');
    tank(c, -11, -11, 5); tank(c, -11, 11, 4.4, '#9da197');
    c.fillStyle = '#3a3a36'; c.fillRect(-7, -12, 14, 2); line(c, -6, 11, 2, 4, '#333', 1);
    // основание станка-качалки
    rr(c, -2, -4, 16, 8, 1); c.fillStyle = '#5e6166'; c.fill(); c.strokeStyle = '#2a2c2e'; c.lineWidth = 0.4; c.stroke();
    circle(c, 12, 0, 3, '#2f3134', '#111', 0.3); // устье скважины
    teamStripe(c, P, -18, 16.2, 14, 1.8);
  },
  anim(ctx, e, t, P) {
    // балансир качалки: «кивает» — меняется видимая длина
    const k = Math.sin(t * 2.2) * 0.25;
    ctx.save(); ctx.translate(e.x + 5, e.y);
    ctx.fillStyle = '#c49a1a'; ctx.strokeStyle = '#3d3000'; ctx.lineWidth = 0.5;
    const L = 10 * (1 + k * 0.4);
    rr(ctx, -L * 0.8, -1.5, L * 1.6, 3, 1); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#7a5f10';
    rr(ctx, L * 0.8 - 1, -2.5, 3.5 + k * 2, 5, 1); ctx.fill(); // «голова»
    circle(ctx, -L * 0.8, 0, 2.6, '#55585c', '#222', 0.4); // противовес
    ctx.restore();
  },
};
B.extractor_t2 = {
  base(c, P, w, h) {
    pad(c, w, h, '#7d7b73');
    tank(c, -11, -11, 5.2); tank(c, -11, 11, 5.2); tank(c, 12, 12, 4, '#9da197');
    // буровая вышка: решётчатая ферма
    c.fillStyle = 'rgba(0,0,0,0.35)'; c.fillRect(-1, -5, 14, 14);
    c.strokeStyle = '#b8901a'; c.lineWidth = 0.9; c.strokeRect(-3, -7, 12, 12);
    line(c, -3, -7, 9, 5, '#b8901a', 0.6); line(c, 9, -7, -3, 5, '#b8901a', 0.6);
    c.fillStyle = '#4a4d50'; c.fillRect(-14, -3, 8, 6); grille(c, -14, -3, 8, 6, 5);
    teamStripe(c, P, -18, 16.2, 14, 1.8);
  },
  anim(ctx, e, t, P) {
    ctx.save(); ctx.translate(e.x + 3, e.y - 1); ctx.rotate(t * 3);
    circle(ctx, 0, 0, 3.4, '#6b6f73', '#222', 0.5);
    ctx.strokeStyle = '#d4d6d0'; ctx.lineWidth = 0.8;
    for (let k = 0; k < 3; k++) { const a = (k / 3) * TAU; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(Math.cos(a) * 3, Math.sin(a) * 3); ctx.stroke(); }
    ctx.restore();
    blink(ctx, e.x + 9, e.y - 7, t, '#ffcc00', 0.2);
  },
};
function factoryHall(c, P, w, h, t2) {
  pad(c, w, h);
  const r = block(c, -w / 2 + 3, -h / 2 + 4, w - 6, h - 18, 12, ROOF);
  // пилообразная крыша со световыми фонарями
  for (let x = r.x + 4; x < r.x + r.w - 4; x += 8) {
    c.fillStyle = 'rgba(160,200,230,0.35)'; c.fillRect(x, r.y + 2, 2, r.h - 4);
    c.fillStyle = 'rgba(0,0,0,0.18)'; c.fillRect(x + 2, r.y + 2, 0.6, r.h - 4);
  }
  teamStripe(c, P, r.x, r.y, r.w, 2.2);
  // ворота (выход снизу)
  const gw = 22;
  c.fillStyle = '#2a2c2e'; c.fillRect(-gw / 2, r.y + r.h, gw, 4.5);
  hazard(c, -gw / 2 - 2, r.y + r.h + 4.5, gw + 4, 1.6, 1.2);
  // подъездная площадка
  c.fillStyle = 'rgba(40,40,40,0.25)'; c.fillRect(-gw / 2 - 3, r.y + r.h + 6, gw + 6, h / 2 - (r.y + r.h + 6) - 1);
  if (t2) {
    const a = block(c, -w / 2 + 2, -h / 2 + 2, 16, 14, 8, '#7a8188');
    vent(c, a.x + 5, a.y + 5, 2.4); vent(c, a.x + 11, a.y + 9, 2.4);
    tank(c, w / 2 - 9, -h / 2 + 9, 5, '#b3b6ae');
    teamStripe(c, P, a.x, a.y + a.h - 2, a.w, 2);
  }
  return r;
}
B.land_factory = {
  base(c, P, w, h) { factoryHall(c, P, w, h, false); },
  anim(ctx, e, t, P, w, h) { gantry(ctx, e, t, w, h); gateLights(ctx, e, t, h); },
};
B.land_factory_t2 = {
  base(c, P, w, h) { factoryHall(c, P, w, h, true); },
  anim(ctx, e, t, P, w, h) { gantry(ctx, e, t, w, h); gateLights(ctx, e, t, h); chimney(ctx, e.x - w / 2 + 7, e.y - h / 2 + 4, t); },
};
function gantry(ctx, e, t, w, h) {
  const x = e.x + Math.sin(t * 0.5 + e.id) * (w * 0.3);
  ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fillRect(x - 1 + 3, e.y - h / 2 + 4, 2.5, h - 18);
  ctx.fillStyle = '#c8961a'; ctx.fillRect(x - 1.2, e.y - h / 2 + 2, 2.4, h - 18);
  ctx.strokeStyle = '#4a3a08'; ctx.lineWidth = 0.4; ctx.strokeRect(x - 1.2, e.y - h / 2 + 2, 2.4, h - 18);
  ctx.fillStyle = '#333'; ctx.fillRect(x - 2, e.y - 4 + Math.sin(t * 0.8) * 6, 4, 3);
}
function gateLights(ctx, e, t, h) {
  if (e.queue && e.queue.length && !e.stalled) {
    const y = e.y + h / 2 - 12.5;
    blink(ctx, e.x - 13, y, t * 2, '#ffb020', 0);
    blink(ctx, e.x + 13, y, t * 2, '#ffb020', 0.6);
  }
}
function chimney(ctx, x, y, t) {
  if (Math.random() < getFrameDt() * 3) emitSmoke(x, y, 0.8, false);
}
function hangar(c, P, w, h, t2) {
  pad(c, w, h, '#7f7e77');
  // ангар со сводчатой крышей
  const hx = -w / 2 + 4, hy = -h / 2 + 4, hw = w * 0.55, hh = h * 0.62;
  c.fillStyle = 'rgba(0,0,0,0.35)'; c.fillRect(hx + 6, hy + 6, hw, hh);
  const g = c.createLinearGradient(hx, 0, hx + hw, 0);
  g.addColorStop(0, '#4b5258'); g.addColorStop(0.35, '#a3abb2'); g.addColorStop(0.6, '#848c93'); g.addColorStop(1, '#3b4146');
  c.fillStyle = g; rr(c, hx, hy, hw, hh, 2); c.fill();
  c.strokeStyle = 'rgba(0,0,0,0.25)'; c.lineWidth = 0.35;
  for (let y = hy + 3; y < hy + hh; y += 3) { c.beginPath(); c.moveTo(hx, y); c.lineTo(hx + hw, y); c.stroke(); }
  c.strokeStyle = 'rgba(0,0,0,0.5)'; c.lineWidth = 0.5; rr(c, hx, hy, hw, hh, 2); c.stroke();
  c.fillStyle = '#26292c'; c.fillRect(hx + 2, hy + hh - 1, hw - 4, 2.5);
  teamStripe(c, P, hx + hw / 2 - 2, hy, 4, hh);
  // ВПП-площадка
  heliPad(c, w / 2 - 15, h / 2 - 15, 11);
  c.strokeStyle = 'rgba(255,220,90,0.7)'; c.setLineDash([2, 2]); c.lineWidth = 0.6;
  c.beginPath(); c.moveTo(hx + hw / 2, hy + hh + 2); c.lineTo(w / 2 - 15, h / 2 - 15); c.stroke(); c.setLineDash([]);
  // диспетчерская
  const r = block(c, w / 2 - 22, -h / 2 + 5, 16, 14, 10, '#7b838a');
  glass(c, r.x + 2, r.y + 2, r.w - 4, 4, 0.5);
  if (t2) { const r2 = block(c, -w / 2 + 5, h / 2 - 22, 18, 16, 8, '#6f777e'); vent(c, r2.x + 6, r2.y + 8, 3); vent(c, r2.x + 13, r2.y + 8, 3); teamStripe(c, P, r2.x, r2.y, r2.w, 2); }
}
B.air_factory = {
  base(c, P, w, h) { hangar(c, P, w, h, false); },
  anim(ctx, e, t, P, w, h) {
    blink(ctx, e.x + w / 2 - 26, e.y + h / 2 - 26, t, '#22c55e', 0);
    blink(ctx, e.x + w / 2 - 4, e.y + h / 2 - 4, t, '#22c55e', 0.6);
    radarSmall(ctx, e.x + w / 2 - 14, e.y - h / 2 + 8, t);
  },
};
B.air_factory_t2 = {
  base(c, P, w, h) { hangar(c, P, w, h, true); },
  anim(ctx, e, t, P, w, h) { B.air_factory.anim(ctx, e, t, P, w, h); },
};
function radarSmall(ctx, x, y, t) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(t * 2);
  ctx.fillStyle = '#d9dcd5'; ctx.fillRect(-4, -0.8, 8, 1.6);
  ctx.restore();
}
function dock(c, P, w, h, t2) {
  waterBase(c, w, h);
  // причалы
  c.fillStyle = '#6f6d66';
  c.fillRect(-w / 2 + 1, -h / 2 + 1, w - 2, 8);
  c.fillRect(-w / 2 + 1, -h / 2 + 1, 8, h - 2);
  c.fillRect(w / 2 - 9, -h / 2 + 1, 8, h - 2);
  c.strokeStyle = 'rgba(0,0,0,0.4)'; c.lineWidth = 0.4;
  c.strokeRect(-w / 2 + 1, -h / 2 + 1, w - 2, h - 2);
  // кнехты
  for (let y = -h / 2 + 14; y < h / 2; y += 10) { circle(c, -w / 2 + 6, y, 0.9, '#2b2b2b'); circle(c, w / 2 - 6, y, 0.9, '#2b2b2b'); }
  hazard(c, -w / 2 + 8.5, -h / 2 + 9, 1, h - 10, 1); hazard(c, w / 2 - 9.5, -h / 2 + 9, 1, h - 10, 1);
  // эллинг
  const r = block(c, -w / 2 + 12, -h / 2 + 2, w - 24, 12, 8, ROOF);
  roofRibs(c, r, 7, true);
  teamStripe(c, P, r.x, r.y + r.h - 2, r.w, 2);
  tank(c, -w / 2 + 5, -h / 2 + 5, 3);
  if (t2) { const r2 = block(c, w / 2 - 9, -h / 2 + 18, 8, 16, 8, '#7b838a'); vent(c, r2.x + 4, r2.y + 4, 2); }
}
B.shipyard = {
  base(c, P, w, h) { dock(c, P, w, h, false); },
  anim(ctx, e, t, P, w, h) { inDock(ctx, e, P); shipCrane(ctx, e, t, w, h); },
};
B.shipyard_t2 = {
  base(c, P, w, h) { dock(c, P, w, h, true); },
  anim(ctx, e, t, P, w, h) { inDock(ctx, e, P); shipCrane(ctx, e, t, w, h); blink(ctx, e.x + w / 2 - 5, e.y + h / 2 - 3, t, '#22c55e', 0.3); },
};
/** Корабль на стапеле: проявляется по мере готовности. */
function inDock(ctx, e, P) {
  const it = e.queue && e.queue[0];
  if (!it || !UNITS[it.type]) return;
  const hs = hullSprite(it.type, P.ci, 0);
  const k = Math.min(1, 52 / (hs.half * 2));
  ctx.save();
  ctx.globalAlpha = 0.25 + 0.7 * it.progress;
  drawSprite(ctx, hs, e.x, e.y + 6, -Math.PI / 2, k);
  ctx.restore();
}
function shipCrane(ctx, e, t, w, h) {
  const y = e.y + Math.sin(t * 0.4 + e.id) * h * 0.25 + 6;
  ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.fillRect(e.x - w / 2 + 6, y + 3, w - 8, 3);
  ctx.fillStyle = '#c8961a'; ctx.fillRect(e.x - w / 2 + 3, y, w - 6, 3);
  ctx.strokeStyle = '#4a3a08'; ctx.lineWidth = 0.4; ctx.strokeRect(e.x - w / 2 + 3, y, w - 6, 3);
  const tx = e.x + Math.sin(t * 0.7) * (w * 0.3);
  ctx.fillStyle = '#333'; ctx.fillRect(tx - 2, y - 0.5, 4, 4);
}
B.exp_factory = {
  base(c, P, w, h) {
    pad(c, w, h, '#86847b');
    const r = block(c, -w / 2 + 4, -h / 2 + 6, w - 8, h - 24, 14, '#656c73');
    roofRibs(c, r, 9, true, 0.15);
    // купол
    c.fillStyle = 'rgba(0,0,0,0.35)'; c.beginPath(); c.arc(8, -8, 16, 0, TAU); c.fill();
    const g = c.createRadialGradient(-2, -18, 2, 4, -12, 18); g.addColorStop(0, '#d6dbe0'); g.addColorStop(0.5, '#8b939b'); g.addColorStop(1, '#3d4349');
    circle(c, 4, -12, 15, g, 'rgba(0,0,0,0.5)', 0.5);
    c.strokeStyle = 'rgba(0,0,0,0.2)'; c.lineWidth = 0.4;
    for (let a = 0; a < TAU; a += TAU / 8) { c.beginPath(); c.moveTo(4, -12); c.lineTo(4 + Math.cos(a) * 15, -12 + Math.sin(a) * 15); c.stroke(); }
    for (const x of [-38, -30, -22]) vent(c, x, -30, 3);
    teamStripe(c, P, r.x, r.y + r.h - 3, r.w, 3);
    c.fillStyle = '#26292c'; c.fillRect(-16, r.y + r.h, 32, 6); hazard(c, -18, r.y + r.h + 6, 36, 2, 1.5);
    tank(c, 36, 34, 6); tank(c, 22, 36, 5);
  },
  anim(ctx, e, t, P, w, h) {
    // пульсирующее кольцо купола
    const a = 0.35 + 0.25 * Math.sin(t * 3);
    ctx.strokeStyle = `rgba(120,220,255,${a})`; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.arc(e.x + 4, e.y - 12, 6, 0, TAU); ctx.stroke();
    for (const x of [-38, -30, -22]) fan(ctx, e.x + x, e.y - 30, 2.4, t * 8 + x);
    if (e.queue?.length && !e.stalled) chimney(ctx, e.x + 36, e.y + 34, t);
    gateLights(ctx, e, t, h + 8);
  },
};
function fan(ctx, x, y, r, a) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(a);
  ctx.strokeStyle = 'rgba(170,175,180,0.85)'; ctx.lineWidth = r * 0.45;
  ctx.beginPath(); ctx.moveTo(-r, 0); ctx.lineTo(r, 0); ctx.moveTo(0, -r); ctx.lineTo(0, r); ctx.stroke();
  ctx.restore();
}
function turretBase(c, P, w, h, col = CONC_D, octa = true) {
  c.fillStyle = 'rgba(0,0,0,0.3)'; c.beginPath(); c.arc(3, 3, w * 0.46, 0, TAU); c.fill();
  const r = w * 0.46;
  if (octa) {
    c.beginPath();
    for (let k = 0; k < 8; k++) { const a = (k / 8) * TAU + TAU / 16; const x = Math.cos(a) * r, y = Math.sin(a) * r; k ? c.lineTo(x, y) : c.moveTo(x, y); }
    c.closePath();
  } else { c.beginPath(); c.arc(0, 0, r, 0, TAU); }
  const g = c.createLinearGradient(-r, -r, r, r); g.addColorStop(0, shade(col, 0.2)); g.addColorStop(1, shade(col, -0.2));
  c.fillStyle = g; c.fill(); c.strokeStyle = 'rgba(0,0,0,0.5)'; c.lineWidth = 0.5; c.stroke();
  circle(c, 0, 0, r * 0.72, shade(col, -0.1), 'rgba(0,0,0,0.4)', 0.4);
  // мешки с песком/габионы по краю
  c.fillStyle = 'rgba(150,135,100,0.55)';
  for (let k = 0; k < 12; k++) { const a = (k / 12) * TAU; c.beginPath(); c.ellipse(Math.cos(a) * r * 0.86, Math.sin(a) * r * 0.86, 1.6, 1.1, a + Math.PI / 2, 0, TAU); c.fill(); }
  c.fillStyle = P.team;
  for (let k = 0; k < 4; k++) { const a = (k / 4) * TAU + TAU / 8; c.fillRect(Math.cos(a) * r * 0.95 - 1, Math.sin(a) * r * 0.95 - 1, 2, 2); }
}
B.turret_gun = {
  base(c, P, w, h) { turretBase(c, P, w, h); },
  turret: { at: [0, 0], size: 20, fn: (c, P) => tankTurret(c, P, { r: 6, len: 15, bw: 1.6, fume: true, col: '#6c6f63' }) },
};
B.turret_gun_t2 = {
  base(c, P, w, h) { turretBase(c, P, w, h, '#5d5d58'); },
  turret: { at: [0, 0], size: 22, fn: (c, P) => tankTurret(c, P, { r: 7.2, len: 18, bw: 1.6, twin: true, brake: true, col: '#5d6155' }) },
};
B.turret_aa = {
  base(c, P, w, h) { turretBase(c, P, w, h, CONC_D, false); },
  turret: { at: [0, 0], size: 16, fn: (c, P) => aaTurret(c, P, { r: 5.5, len: 14, col: '#6c6f63' }) },
};
B.turret_artillery = {
  base(c, P, w, h) {
    turretBase(c, P, w, h, '#6b6a62');
    c.fillStyle = 'rgba(0,0,0,0.25)'; for (let k = 0; k < 4; k++) { const a = (k / 4) * TAU; c.fillRect(Math.cos(a) * 20 - 2, Math.sin(a) * 20 - 2, 4, 4); }
  },
  turret: {
    at: [0, 0], size: 34,
    fn(c, P) {
      const g = c.createLinearGradient(0, -1.6, 0, 1.6); g.addColorStop(0, '#1e201c'); g.addColorStop(0.5, '#62664f'); g.addColorStop(1, '#1e201c');
      c.fillStyle = g; c.fillRect(4, -1.7, 26, 3.4); c.fillStyle = '#2a2c27'; c.fillRect(27, -2.4, 4, 4.8);
      c.save(); c.shadowColor = 'rgba(0,0,0,0.6)'; c.shadowBlur = 3 * SC;
      rr(c, -11, -9, 19, 18, 2.5); c.fillStyle = bevel(c, -9, 9, '#61674d'); c.fill(); c.restore();
      c.strokeStyle = 'rgba(0,0,0,0.6)'; c.lineWidth = 0.5; rr(c, -11, -9, 19, 18, 2.5); c.stroke();
      panel(c, -9, -7, 7, 5); panel(c, -9, 2, 7, 5); grille(c, -10, -2, 3, 4, 3);
      c.fillStyle = P.team; c.fillRect(1, -7.5, 5, 2); c.fillRect(1, 5.5, 5, 2);
    },
  },
};
B.turret_naval = {
  base(c, P, w, h) {
    c.fillStyle = 'rgba(0,10,20,0.35)'; c.beginPath(); c.arc(3, 3, w * 0.48, 0, TAU); c.fill();
    for (let k = 0; k < 4; k++) { const a = (k / 4) * TAU + TAU / 8; circle(c, Math.cos(a) * 13, Math.sin(a) * 13, 5, radial(c, Math.cos(a) * 13, Math.sin(a) * 13, 5, '#7b6d55'), 'rgba(0,0,0,0.5)', 0.4); }
    circle(c, 0, 0, 13, radial(c, 0, 0, 13, '#7a7f84'), 'rgba(0,0,0,0.5)', 0.5);
    hazard(c, -13, 11, 26, 1.4, 1);
    c.fillStyle = P.team; c.fillRect(-12, -1, 3, 2); c.fillRect(9, -1, 3, 2);
  },
  turret: { at: [0, 0], size: 16, fn: (c, P) => navalTurret(c, P, { r: 5, len: 14, bw: 1.3, n: 2 }) },
};
B.fabricator = {
  base(c, P, w, h) {
    pad(c, w, h, '#83817a');
    tank(c, -20, -20, 5); tank(c, 20, -20, 5); tank(c, -20, 20, 5); tank(c, 20, 20, 5);
    c.fillStyle = 'rgba(0,0,0,0.35)'; c.beginPath(); c.arc(3, 3, 17, 0, TAU); c.fill();
    circle(c, 0, 0, 17, radial(c, 0, 0, 17, '#8b939a'), 'rgba(0,0,0,0.5)', 0.6);
    circle(c, 0, 0, 12, '#2a2f35', 'rgba(255,255,255,0.15)', 0.5);
    for (let k = 0; k < 6; k++) { const a = (k / 6) * TAU; rr(c, Math.cos(a) * 14.5 - 1.5, Math.sin(a) * 14.5 - 1.5, 3, 3, 0.6); c.fillStyle = '#4b5157'; c.fill(); }
    for (const [x, y] of [[-20, 0], [20, 0], [0, -20], [0, 20]]) line(c, x * 0.85, y * 0.85, x * 0.55, y * 0.55, '#3d4246', 2);
    teamStripe(c, P, -26, 25.5, 16, 2);
  },
  anim(ctx, e, t, P) {
    const pulse = 0.5 + 0.5 * Math.sin(t * 2.5);
    ctx.globalCompositeOperation = 'lighter';
    const g = ctx.createRadialGradient(e.x, e.y, 1, e.x, e.y, 11);
    g.addColorStop(0, `rgba(160,255,230,${0.7 + 0.3 * pulse})`); g.addColorStop(0.5, `rgba(40,200,180,${0.35 + 0.2 * pulse})`); g.addColorStop(1, 'rgba(0,80,80,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(e.x, e.y, 11, 0, TAU); ctx.fill();
    ctx.globalCompositeOperation = 'source-over';
    ctx.save(); ctx.translate(e.x, e.y); ctx.rotate(t * 1.2);
    ctx.strokeStyle = 'rgba(200,255,240,0.6)'; ctx.lineWidth = 0.6;
    for (let k = 0; k < 3; k++) { ctx.beginPath(); ctx.arc(0, 0, 8, k * 2.1, k * 2.1 + 1.2); ctx.stroke(); }
    ctx.restore();
  },
};
B.repair_bay = {
  base(c, P, w, h) {
    pad(c, w, h, '#7f7e77');
    // площадка с разметкой
    c.fillStyle = '#4f5254'; c.fillRect(-18, -18, 36, 36);
    c.strokeStyle = '#e0b020'; c.lineWidth = 1; c.strokeRect(-17, -17, 34, 34);
    c.fillStyle = 'rgba(255,255,255,0.75)'; c.fillRect(-2, -10, 4, 20); c.fillRect(-10, -2, 20, 4);
    // стойки манипуляторов
    for (const [x, y] of [[-24, -24], [24, -24], [-24, 24], [24, 24]]) { circle(c, x, y, 3.4, radial(c, x, y, 3.4, '#a1a59c'), '#333', 0.4); }
    teamStripe(c, P, -28, -28, 10, 2); teamStripe(c, P, 18, 26, 10, 2);
  },
  anim(ctx, e, t, P) {
    for (const [x, y, ph] of [[-24, -24, 0], [24, -24, 1], [-24, 24, 2], [24, 24, 3]]) {
      const a = Math.atan2(-y, -x) + Math.sin(t * 1.3 + ph) * 0.5;
      ctx.strokeStyle = '#c8961a'; ctx.lineWidth = 1.8;
      ctx.beginPath(); ctx.moveTo(e.x + x, e.y + y); ctx.lineTo(e.x + x + Math.cos(a) * 12, e.y + y + Math.sin(a) * 12); ctx.stroke();
      circle(ctx, e.x + x + Math.cos(a) * 12, e.y + y + Math.sin(a) * 12, 1.2, '#333');
    }
    if (game0 && game0.time - (e.workAt ?? -99) < 0.6 && Math.random() < 0.4) emitSpark(e.x + (Math.random() - 0.5) * 20, e.y + (Math.random() - 0.5) * 20, 0);
  },
};
B.radar = {
  base(c, P, w, h) {
    pad(c, w, h, '#7f7e77');
    const r = block(c, -15, 4, 14, 10, 6, '#757c83');
    vent(c, r.x + 4, r.y + 5, 2);
    // ферма-мачта
    c.fillStyle = 'rgba(0,0,0,0.35)'; c.beginPath(); c.arc(5, -1, 9, 0, TAU); c.fill();
    c.strokeStyle = '#5b5f63'; c.lineWidth = 0.8;
    poly(c, [-6, -6, 6, -6, 6, 6, -6, 6]); c.stroke(); line(c, -6, -6, 6, 6, '#5b5f63', 0.5); line(c, 6, -6, -6, 6, '#5b5f63', 0.5);
    teamStripe(c, P, 4, 14.5, 12, 2);
  },
  anim(ctx, e, t, P) {
    ctx.save(); ctx.translate(e.x, e.y - 2); ctx.rotate(t * 1.4);
    ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.fillRect(-11 + 3, -3 + 3, 22, 5);
    const g = ctx.createLinearGradient(0, -3, 0, 3); g.addColorStop(0, '#f1f3ee'); g.addColorStop(1, '#8e938b');
    ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(-11, -1); ctx.quadraticCurveTo(0, -5, 11, -1); ctx.lineTo(11, 1.5); ctx.quadraticCurveTo(0, -2, -11, 1.5); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#3a3d3a'; ctx.lineWidth = 0.4; ctx.stroke();
    ctx.fillStyle = '#444'; ctx.fillRect(-1.2, -1.2, 2.4, 4);
    ctx.restore();
    blink(ctx, e.x + 8, e.y - 16, t, '#ff3b30', 0);
  },
};

// ---------- T2/T3 обороны и экстракторы ----------
/** Нашивка уровня: шевроны в углу площадки. */
function tierMark(c, x, y, n) {
  for (let k = 0; k < n; k++) {
    c.fillStyle = k < n ? '#f5c542' : '#555';
    c.beginPath(); c.moveTo(x - 3, y + k * 2.6); c.lineTo(x, y - 2 + k * 2.6); c.lineTo(x + 3, y + k * 2.6); c.lineTo(x + 3, y + 1.1 + k * 2.6); c.lineTo(x, y - 0.9 + k * 2.6); c.lineTo(x - 3, y + 1.1 + k * 2.6); c.closePath(); c.fill();
  }
}
function armorRing(c, r, col = '#55554e') {
  c.strokeStyle = shade(col, -0.25); c.lineWidth = 2.2; c.beginPath(); c.arc(0, 0, r, 0, TAU); c.stroke();
  c.strokeStyle = shade(col, 0.15); c.lineWidth = 0.6; c.beginPath(); c.arc(0, 0, r - 0.8, 0, TAU); c.stroke();
  for (let k = 0; k < 8; k++) { const a = (k / 8) * TAU; circle(c, Math.cos(a) * r, Math.sin(a) * r, 0.9, '#2b2c28'); }
}
B.turret_gun_t3 = {
  base(c, P, w, h) { turretBase(c, P, w, h, '#4c4d47'); armorRing(c, w * 0.36); tierMark(c, w / 2 - 5, -h / 2 + 4, 3); },
  turret: { at: [0, 0], size: 26, fn: (c, P) => tankTurret(c, P, { r: 8, len: 21, bw: 2, twin: true, brake: true, fume: true, col: '#50554a' }) },
};
B.turret_aa_t2 = {
  base(c, P, w, h) { turretBase(c, P, w, h, '#5b5c57', false); tierMark(c, w / 2 - 5, -h / 2 + 4, 2); },
  turret: { at: [0, 0], size: 18, fn: (c, P) => { aaTurret(c, P, { r: 6.2, len: 16, col: '#62665a' }); circle(c, -3.5, 0, 2.2, '#c9ced2', 'rgba(0,0,0,0.5)', 0.4); } },
};
B.turret_aa_t3 = {
  base(c, P, w, h) { turretBase(c, P, w, h, '#4f514c', false); armorRing(c, w * 0.34, '#4f514c'); tierMark(c, w / 2 - 5, -h / 2 + 4, 3); },
  turret: {
    at: [0, 0], size: 18,
    fn(c, P) {
      launcherTurret(c, P, { w: 13, h: 12, cols: 3, rows: 2, col: '#5a6152' });
      // радар наведения
      c.fillStyle = '#d7dbd3'; rr(c, -8.5, -3, 2.4, 6, 1); c.fill();
    },
  },
};
B.turret_artillery_t3 = {
  base(c, P, w, h) {
    B.turret_artillery.base(c, P, w, h);
    armorRing(c, w * 0.42, '#5d5c55');
    tierMark(c, w / 2 - 6, -h / 2 + 5, 3);
  },
  turret: {
    at: [0, 0], size: 40,
    fn(c, P) {
      const g = c.createLinearGradient(0, -2, 0, 2); g.addColorStop(0, '#1e201c'); g.addColorStop(0.5, '#6a6e56'); g.addColorStop(1, '#1e201c');
      c.fillStyle = g; c.fillRect(4, -2.1, 31, 4.2); c.fillStyle = '#2a2c27'; c.fillRect(32, -3, 5, 6);
      c.save(); c.shadowColor = 'rgba(0,0,0,0.6)'; c.shadowBlur = 3 * SC;
      rr(c, -13, -10.5, 22, 21, 3); c.fillStyle = bevel(c, -10.5, 10.5, '#565c44'); c.fill(); c.restore();
      c.strokeStyle = 'rgba(0,0,0,0.6)'; c.lineWidth = 0.5; rr(c, -13, -10.5, 22, 21, 3); c.stroke();
      panel(c, -11, -8, 8, 6); panel(c, -11, 2, 8, 6); grille(c, -12, -2, 3, 4, 3);
      c.fillStyle = P.team; c.fillRect(1, -9, 6, 2); c.fillRect(1, 7, 6, 2);
    },
  },
};
B.turret_naval_t2 = {
  base(c, P, w, h) { B.turret_naval.base(c, P, w, h); tierMark(c, w / 2 - 4, -h / 2 + 3, 2); },
  turret: { at: [0, 0], size: 18, fn: (c, P) => navalTurret(c, P, { r: 5.8, len: 16, bw: 1.4, n: 2 }) },
};
B.turret_naval_t3 = {
  base(c, P, w, h) {
    B.turret_naval.base(c, P, w, h);
    c.strokeStyle = '#3d4246'; c.lineWidth = 2; c.beginPath(); c.arc(0, 0, 15.5, 0, TAU); c.stroke();
    tierMark(c, w / 2 - 4, -h / 2 + 3, 3);
  },
  turret: { at: [0, 0], size: 20, fn: (c, P) => navalTurret(c, P, { r: 6.6, len: 18, bw: 1.6, n: 3 }) },
};
B.extractor_t3 = {
  base(c, P, w, h) {
    pad(c, w, h, '#76746c');
    tank(c, -11, -11, 5.4); tank(c, -11, 11, 5.4); tank(c, 12, 12, 4.6, '#b9bdb3'); tank(c, 12, -12, 4.2, '#9da197');
    c.fillStyle = 'rgba(0,0,0,0.35)'; c.fillRect(-2, -6, 16, 16);
    c.strokeStyle = '#d0a21c'; c.lineWidth = 1.1; c.strokeRect(-4, -8, 14, 14);
    line(c, -4, -8, 10, 6, '#d0a21c', 0.7); line(c, 10, -8, -4, 6, '#d0a21c', 0.7);
    line(c, -4, -1, 10, -1, '#d0a21c', 0.5); line(c, 3, -8, 3, 6, '#d0a21c', 0.5);
    c.fillStyle = '#3f4245'; c.fillRect(-15, -4, 9, 8); grille(c, -15, -4, 9, 8, 6);
    teamStripe(c, P, -18, 16.2, 14, 1.8);
    tierMark(c, 15, -17, 3);
  },
  anim(ctx, e, t, P) {
    ctx.save(); ctx.translate(e.x + 3, e.y - 1); ctx.rotate(t * 4.2);
    circle(ctx, 0, 0, 4, '#6b6f73', '#222', 0.5);
    ctx.strokeStyle = '#e4e6e0'; ctx.lineWidth = 0.9;
    for (let k = 0; k < 4; k++) { const a = (k / 4) * TAU; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(Math.cos(a) * 3.6, Math.sin(a) * 3.6); ctx.stroke(); }
    ctx.restore();
    blink(ctx, e.x + 10, e.y - 8, t, '#ffcc00', 0.2);
    blink(ctx, e.x - 4, e.y - 8, t, '#ff5a3c', 0.7);
  },
};

// ---------- стратегические шахты ----------
const SILO_H = [[-17, -10], [17, -10]];   // крышки ядерной шахты (2 ракеты)
function siloHatch(c, x, y, r) {
  circle(c, x, y, r + 2.6, '#3a3b37', 'rgba(0,0,0,0.6)', 0.5);
  c.save(); c.beginPath(); c.arc(x, y, r + 2.4, 0, TAU); c.arc(x, y, r + 0.6, 0, TAU, true); c.clip();
  hazard(c, x - r - 3, y - r - 3, (r + 3) * 2, (r + 3) * 2, 2.2); c.restore();
  circle(c, x, y, r, radial(c, x, y, r, '#7c7f78'), 'rgba(0,0,0,0.65)', 0.6);
  line(c, x - r, y, x + r, y, 'rgba(0,0,0,0.55)', 0.7);
  for (let k = 0; k < 6; k++) { const a = (k / 6) * TAU; circle(c, x + Math.cos(a) * r * 0.82, y + Math.sin(a) * r * 0.82, 0.7, '#2b2c28'); }
}
B.nuke_silo = {
  base(c, P, w, h) {
    pad(c, w, h, '#8a8880');
    // бетонный бруствер
    c.strokeStyle = 'rgba(0,0,0,0.25)'; c.lineWidth = 1; c.strokeRect(-w / 2 + 4, -h / 2 + 4, w - 8, h - 8);
    for (const [x, y] of SILO_H) siloHatch(c, x, y, 11);
    const r = block(c, -18, 10, 36, 16, 8, '#6b7178');
    vent(c, r.x + 6, r.y + 8, 2.2); vent(c, r.x + 30, r.y + 8, 2.2);
    grille(c, r.x + 12, r.y + 4, 12, 7, 6);
    teamStripe(c, P, r.x, r.y + r.h - 3, r.w, 2.2);
    // знак радиационной опасности
    c.save(); c.translate(0, -10);
    circle(c, 0, 0, 5, '#f2c21b', 'rgba(0,0,0,0.6)', 0.4);
    c.fillStyle = '#1b1b1b';
    for (let k = 0; k < 3; k++) { const a = -Math.PI / 2 + (k / 3) * TAU; c.beginPath(); c.moveTo(0, 0); c.arc(0, 0, 4.2, a - 0.5, a + 0.5); c.closePath(); c.fill(); }
    circle(c, 0, 0, 1.1, '#f2c21b'); circle(c, 0, 0, 0.7, '#1b1b1b');
    c.restore();
    hazard(c, -w / 2 + 3, h / 2 - 5, w - 6, 1.8, 1.4);
  },
  anim(ctx, e, t, P) {
    const ammo = e.ammo || 0;
    const since = (game0?.time ?? 0) - (e.lastLaunch ?? -99);   // после пуска створки открыты ~3 с
    for (let i = 0; i < SILO_H.length; i++) {
      const [hx, hy] = SILO_H[i];
      const x = e.x + hx, y = e.y + hy;
      const loaded = i < ammo;
      const open = i === ammo && since < 3 ? Math.min(1, since * 3, (3 - since) * 2) : 0;
      if (open > 0.02) {
        // створки разъехались: видна шахта и боеголовка
        ctx.fillStyle = '#0d0e0d'; ctx.beginPath(); ctx.arc(x, y, 10 * open, 0, TAU); ctx.fill();
      }
      if (loaded) {
        ctx.fillStyle = '#e8e6df'; ctx.beginPath(); ctx.arc(x, y, 4.2, 0, TAU); ctx.fill();
        ctx.fillStyle = '#c0392b'; ctx.beginPath(); ctx.arc(x, y, 2.4, 0, TAU); ctx.fill();
      }
      // индикатор готовности
      const col = loaded ? '#4ade80' : '#ef4444';
      ctx.globalCompositeOperation = 'lighter';
      const g = ctx.createRadialGradient(x + 12, y - 12, 0, x + 12, y - 12, 3.2); g.addColorStop(0, col); g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x + 12, y - 12, 3.2, 0, TAU); ctx.fill();
      ctx.globalCompositeOperation = 'source-over';
    }
    blink(ctx, e.x, e.y + 4, t, '#ff3b30', 0.3);
  },
};
B.antinuke = {
  base(c, P, w, h) {
    pad(c, w, h, '#84837c');
    // 10 ячеек перехватчиков (5×2)
    rr(c, -24, -22, 34, 18, 2); c.fillStyle = '#5d6063'; c.fill(); c.strokeStyle = 'rgba(0,0,0,0.5)'; c.lineWidth = 0.5; c.stroke();
    for (let r = 0; r < 2; r++) for (let k = 0; k < 5; k++) circle(c, -20 + k * 6.5, -17.5 + r * 9, 2.6, '#3a3d40', 'rgba(0,0,0,0.6)', 0.4);
    // пункт управления
    const b = block(c, -24, 4, 22, 18, 7, '#6d747b');
    vent(c, b.x + 6, b.y + 6, 2); grille(c, b.x + 11, b.y + 9, 8, 6, 5);
    teamStripe(c, P, b.x, b.y + b.h - 3, b.w, 2);
    // РЛС: основание купола
    circle(c, 14, 12, 10.5, '#55595d', 'rgba(0,0,0,0.5)', 0.5);
    hazard(c, 2, -27, 24, 1.6, 1.2);
  },
  anim(ctx, e, t, P) {
    const ammo = e.ammo || 0;
    let k = 0;
    for (let r = 0; r < 2; r++) for (let q = 0; q < 5; q++, k++) {
      const x = e.x - 20 + q * 6.5, y = e.y - 17.5 + r * 9;
      if (k < ammo) { ctx.fillStyle = '#d6dbe0'; ctx.beginPath(); ctx.arc(x, y, 1.9, 0, TAU); ctx.fill(); ctx.fillStyle = '#2f6fd6'; ctx.beginPath(); ctx.arc(x, y, 0.9, 0, TAU); ctx.fill(); }
    }
    // купол РЛС с вращающимся лучом
    ctx.save(); ctx.translate(e.x + 14, e.y + 12);
    const g = ctx.createRadialGradient(-3, -3, 1, 0, 0, 9.5); g.addColorStop(0, '#f4f6f2'); g.addColorStop(1, '#9ba19a');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, 9, 0, TAU); ctx.fill();
    ctx.rotate(t * 2.2);
    ctx.fillStyle = 'rgba(60,170,255,0.35)'; ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, 9, -0.35, 0.35); ctx.closePath(); ctx.fill();
    ctx.restore();
    blink(ctx, e.x + 22, e.y - 24, t, ammo ? '#4ade80' : '#ef4444', 0.1);
  },
};

// ---------- ракеты (иконки боеприпасов) ----------
function missileTop(c, L, W, body, nose, band) {
  // корпус
  rr(c, -L / 2, -W / 2, L, W, W / 2); c.fillStyle = bevel(c, -W / 2, W / 2, body, 1.2); c.fill();
  c.strokeStyle = 'rgba(0,0,0,0.55)'; c.lineWidth = 0.5; c.stroke();
  // головная часть
  c.beginPath(); c.moveTo(L / 2 - W * 1.4, -W / 2); c.quadraticCurveTo(L / 2 + W * 0.6, 0, L / 2 - W * 1.4, W / 2); c.closePath();
  c.fillStyle = bevel(c, -W / 2, W / 2, nose, 1.2); c.fill();
  // стабилизаторы
  c.fillStyle = shade(body, -0.35);
  poly(c, [-L / 2 + 1, -W / 2, -L / 2 + W * 1.6, -W / 2, -L / 2 - 0.5, -W * 1.35]); c.fill();
  poly(c, [-L / 2 + 1, W / 2, -L / 2 + W * 1.6, W / 2, -L / 2 - 0.5, W * 1.35]); c.fill();
  if (band) { c.fillStyle = band; c.fillRect(-L * 0.05, -W / 2, 1.6, W); }
}
U.nuke_missile = {
  size: 17,
  hull(c, P) {
    missileTop(c, 30, 6.4, '#e7e5de', '#3c3f3a', P.team);
    c.save(); c.translate(-4, 0);
    circle(c, 0, 0, 2.6, '#f2c21b');
    c.fillStyle = '#1b1b1b';
    for (let k = 0; k < 3; k++) { const a = (k / 3) * TAU; c.beginPath(); c.moveTo(0, 0); c.arc(0, 0, 2.2, a - 0.5, a + 0.5); c.closePath(); c.fill(); }
    c.restore();
  },
};
U.antinuke_missile = {
  size: 14,
  hull(c, P) { missileTop(c, 24, 4.4, '#c9ced3', '#2f6fd6', P.team); },
};

// ============================ кэш спрайтов ============================
function render(key, half, fn) {
  let s = cache.get(key);
  if (s) return s;
  const px = Math.ceil(half * 2 * SC);
  const cv = mkCanvas(px, px);
  const c = cv.getContext('2d');
  c.setTransform(SC, 0, 0, SC, px / 2, px / 2);
  c.lineJoin = 'round';
  fn(c);
  grain(c, px, key);
  s = { cv, half };
  cache.set(key, s);
  return s;
}
/** Зернистость/потёртости поверх нарисованного (только по непрозрачным пикселям). */
function grain(c, px, key) {
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.globalCompositeOperation = 'source-atop';
  const rnd = srng(hashStr(key) ^ 0x9e3779b9);
  const n = (px * px) / 14;
  c.fillStyle = 'rgba(0,0,0,0.08)';
  c.beginPath();
  for (let i = 0; i < n; i++) { const x = rnd() * px, y = rnd() * px, s = 0.8 + rnd() * 1.4; c.rect(x, y, s, s); }
  c.fill();
  c.fillStyle = 'rgba(255,255,255,0.05)';
  c.beginPath();
  for (let i = 0; i < n * 0.6; i++) { const x = rnd() * px, y = rnd() * px, s = 0.8 + rnd() * 1.2; c.rect(x, y, s, s); }
  c.fill();
  // редкие потёртости/сколы
  c.strokeStyle = 'rgba(30,25,20,0.12)'; c.lineWidth = 0.8;
  for (let i = 0; i < n / 400; i++) { const x = rnd() * px, y = rnd() * px; c.beginPath(); c.moveTo(x, y); c.lineTo(x + (rnd() - 0.5) * 8, y + (rnd() - 0.5) * 8); c.stroke(); }
  c.globalCompositeOperation = 'source-over';
}
function silhouette(key, src) {
  let s = cache.get(key);
  if (s) return s;
  const cv = mkCanvas(src.cv.width, src.cv.height);
  const c = cv.getContext('2d');
  c.drawImage(src.cv, 0, 0);
  c.globalCompositeOperation = 'source-in';
  c.fillStyle = '#000'; c.fillRect(0, 0, cv.width, cv.height);
  s = { cv, half: src.half };
  cache.set(key, s);
  return s;
}
function genericUnit(def) {
  // запасной рисунок для неизвестного типа
  return {
    size: (def.radius || 10) + 6,
    hull(c, P, ph, rnd) {
      const r = def.radius || 10;
      if (def.move === 'air') planeBody(c, P, { L: r * 2, span: r * 2, fw: r * 0.25 });
      else if (def.move === 'sea') shipHull(c, P, r * 2, r);
      else { tracks(c, P, ph, r * 2, r * 1.4, r * 0.35); hullBox(c, P, r * 1.9, r * 1.05, rnd, {}); }
    },
  };
}
function unitSpec(type) { return U[type] || (U[type] = genericUnit(UNITS[type] || { radius: 10 })); }
function hullSprite(type, ci, frame) {
  const def = UNITS[type];
  const sp = unitSpec(type);
  return render(`${type}|${ci}|h|${frame}`, sp.size, (c) => sp.hull(c, palFor(def, ci), frame, srng(hashStr(type))));
}
function turretSprite(type, ci, k) {
  const def = UNITS[type];
  const t = unitSpec(type).turrets[k];
  return render(`${type}|${ci}|t${k}`, t.size, (c) => t.fn(c, palFor(def, ci)));
}
function bldSize(def) { return { w: def.footprint[0] * TILE, h: def.footprint[1] * TILE }; }
function buildingSprite(type, ci) {
  const def = UNITS[type];
  const spec = B[type];
  const { w, h } = bldSize(def);
  const half = Math.max(w, h) / 2 + 8;
  return render(`${type}|${ci}|b`, half, (c) => {
    const P = palFor(def, ci);
    if (spec) spec.base(c, P, w, h);
    else { pad(c, w, h); block(c, -w / 2 + 4, -h / 2 + 4, w - 8, h - 8, 8, ROOF); teamStripe(c, P, -w / 2 + 4, h / 2 - 6, w - 8, 2); }
  });
}
function buildingTurret(type, ci) {
  const def = UNITS[type];
  const t = B[type].turret;
  return render(`${type}|${ci}|bt`, t.size, (c) => t.fn(c, palFor(def, ci)));
}

/** Предрендер всех спрайтов для цветов игроков партии. */
export function preloadSprites(game) {
  const cis = game ? [...new Set(game.players.map((p) => p.colorIndex))] : [0];
  for (const ci of cis) for (const type of Object.keys(UNITS)) warm(type, ci);
}
function warm(type, ci) {
  const def = UNITS[type];
  if (def.isBuilding) { buildingSprite(type, ci); if (B[type]?.turret) buildingTurret(type, ci); return; }
  const sp = unitSpec(type);
  const nf = sp.frames || 1;
  for (let f = 0; f < nf; f++) hullSprite(type, ci, f);
  silhouette(`${type}|${ci}|s`, hullSprite(type, ci, 0));
  (sp.turrets || []).forEach((_, k) => turretSprite(type, ci, k));
}

// ============================ отрисовка ============================
let frameMark = 0, craterFrame = -1, game0 = null;
function drawSprite(ctx, s, x, y, ang, scale = 1) {
  ctx.translate(x, y);
  if (ang) ctx.rotate(ang);
  const h = s.half * scale;
  ctx.drawImage(s.cv, -h, -h, h * 2, h * 2);
}

export function drawEntity(ctx, e, game) {
  game0 = game;
  if (craterFrame !== frameMark) { craterFrame = frameMark; drawCraters(ctx); }
  const def = e.def;
  if (e.dead || e.carriedBy != null) return;
  const ci = game.players[e.owner]?.colorIndex ?? 0;
  const t = performance.now() / 1000;
  if (def.isBuilding) drawBuilding(ctx, e, game, ci, t);
  else drawUnit(ctx, e, game, ci, t);
  // дым/огонь при повреждении
  if (e.built >= 1 && e.hp < def.hp * 0.5) {
    const dmg = 1 - e.hp / (def.hp * 0.5);
    const rate = (def.isBuilding ? 5 : 2.5) * (0.4 + dmg) * Math.min(3, (def.radius || 10) / 12);
    const dt = getFrameDt();
    if (Math.random() < rate * dt) {
      const sp = def.isBuilding ? def.footprint[0] * TILE * 0.3 : def.radius * 0.4;
      emitSmoke(e.x + (Math.random() - 0.5) * sp, e.y + (Math.random() - 0.5) * sp, def.isBuilding ? 1.3 : 0.8);
    }
    if (e.hp < def.hp * 0.25 && Math.random() < rate * dt * 1.5) {
      const sp = def.isBuilding ? def.footprint[0] * TILE * 0.3 : def.radius * 0.3;
      emitFire(e.x + (Math.random() - 0.5) * sp, e.y + (Math.random() - 0.5) * sp, def.isBuilding ? 1 : 0.6);
    }
  }
}

function drawUnit(ctx, e, game, ci, t) {
  const def = e.def;
  const sp = unitSpec(e.type);
  const isAir = def._air;
  const frames = sp.frames || 1;
  let frame = 0;
  if (frames > 1) frame = sp.anim === 'time' ? Math.floor(t * 20 + e.id) % frames : Math.floor((e.moveDist || 0) / 0.9) % frames;
  const hull = hullSprite(e.type, ci, frame);
  const ang = e.angle;

  if (sp.ship && e.spd > 4) drawWake(ctx, e, def, t);
  if (sp.sub) {
    if (e.spd > 4) drawWake(ctx, e, def, t, true);
    ctx.save(); ctx.globalAlpha = 0.5; drawSprite(ctx, hull, e.x, e.y, ang); ctx.restore();
    drawFlashes(ctx, e, sp, t, game);
    return;
  }
  // тень
  const sh = silhouette(`${e.type}|${ci}|s`, hullSprite(e.type, ci, 0));
  ctx.save();
  if (isAir) {
    const alt = e.alt ?? 1;
    const off = sp.airship ? 26 : 10 + 14 * alt;
    ctx.globalAlpha = 0.22;
    drawSprite(ctx, sh, e.x + off * 0.7, e.y + off, ang, 0.92);
  } else {
    ctx.globalAlpha = sp.ship ? 0.18 : 0.32;
    drawSprite(ctx, sh, e.x + 1.6, e.y + 2.4, ang);
  }
  ctx.restore();
  // ховер: пыль/брызги под юбкой
  if (def.move === 'hover' && e.spd > 10 && Math.random() < getFrameDt() * 12) {
    const wtr = game.map.terrainAt(e.x, e.y) <= 1;
    (wtr ? emitWake : emitDust)(e.x - Math.cos(ang) * def.radius, e.y - Math.sin(ang) * def.radius, def.radius / 12);
  } else if (def.move === 'land' && e.spd > 15 && (def.radius >= 11) && Math.random() < getFrameDt() * 3) {
    if (game.map.terrainAt(e.x, e.y) === 2 || game.map.terrainAt(e.x, e.y) === 4) emitDust(e.x - Math.cos(ang) * def.radius, e.y - Math.sin(ang) * def.radius, 0.6);
  }
  // корпус
  ctx.save();
  let sc = 1;
  if (isAir && !sp.airship) sc = 0.86 + 0.14 * (e.alt ?? 1);
  if (sp.air === 'heli' && !sp.airship) { const bob = Math.sin(t * 2 + e.id) * 0.4; ctx.translate(0, bob); }
  drawSprite(ctx, hull, e.x, e.y, ang, sc);
  ctx.restore();
  // башни
  const tur = sp.turrets;
  if (tur) {
    const ca = Math.cos(ang), sa = Math.sin(ang);
    for (let k = 0; k < tur.length; k++) {
      const T = tur[k];
      const ts = turretSprite(e.type, ci, k);
      const tx = e.x + T.at[0] * ca - T.at[1] * sa, ty = e.y + T.at[0] * sa + T.at[1] * ca;
      ctx.save();
      drawSprite(ctx, ts, tx, ty, e.turrets[T.w] ?? ang, sc);
      ctx.restore();
    }
  }
  // винты
  if (sp.rotor) for (const r of sp.rotor) drawRotor(ctx, e, r, t);
  if (sp.props) for (const p of sp.props) drawProp(ctx, e, p, t);
  if (sp.air === 'plane') drawAfterburner(ctx, e, def, t);
  // работа строителя
  if (def.canBuild && e.workTarget && game.time - e.workAt < 0.2) drawBuildBeam(ctx, e, game, t);
  drawFlashes(ctx, e, sp, t, game);
}

function drawRotor(ctx, e, r, t) {
  const ca = Math.cos(e.angle), sa = Math.sin(e.angle);
  const ry = r.y || 0;
  const x = e.x + r.x * ca - ry * sa, y = e.y + r.x * sa + ry * ca;
  const R = r.r * (0.86 + 0.14 * (e.alt ?? 1));
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = 'rgba(30,32,34,0.08)';
  ctx.beginPath(); ctx.arc(0, 0, R, 0, TAU); ctx.fill();
  ctx.strokeStyle = 'rgba(20,20,20,0.25)'; ctx.lineWidth = 0.5;
  ctx.beginPath(); ctx.arc(0, 0, R, 0, TAU); ctx.stroke();
  const a0 = t * 26 + e.id;
  for (let k = 0; k < 4; k++) {
    const a = a0 + (k * TAU) / 4;
    ctx.fillStyle = 'rgba(25,25,25,0.2)';
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, R, a, a + 0.32); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(20,20,20,0.45)'; ctx.lineWidth = 0.8;
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(Math.cos(a + 0.32) * R, Math.sin(a + 0.32) * R); ctx.stroke();
  }
  circle(ctx, 0, 0, 1.4, '#222');
  ctx.restore();
}
function drawProp(ctx, e, p, t) {
  const ca = Math.cos(e.angle), sa = Math.sin(e.angle);
  const x = e.x + p[0] * ca - p[1] * sa - ca * 4, y = e.y + p[0] * sa + p[1] * ca - sa * 4;
  ctx.save(); ctx.translate(x, y); ctx.rotate(e.angle);
  ctx.fillStyle = 'rgba(30,30,30,0.25)';
  ctx.beginPath(); ctx.ellipse(-2, 0, 1.2, 5 + Math.sin(t * 30) * 0.4, 0, 0, TAU); ctx.fill();
  ctx.restore();
}
function drawAfterburner(ctx, e, def, t) {
  const L = unitSpec(e.type).size * 0.72;
  const x = e.x - Math.cos(e.angle) * L, y = e.y - Math.sin(e.angle) * L;
  ctx.globalCompositeOperation = 'lighter';
  const r = 2.2 + Math.random() * 0.8;
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, 'rgba(255,220,150,0.9)'); g.addColorStop(1, 'rgba(255,100,30,0)');
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
  ctx.globalCompositeOperation = 'source-over';
}
function drawWake(ctx, e, def, t, sub = false) {
  const L = def.radius, a = e.angle, ca = Math.cos(a), sa = Math.sin(a);
  const k = Math.min(1, e.spd / Math.max(1, def.speed));
  ctx.save();
  ctx.translate(e.x, e.y); ctx.rotate(a);
  // носовые «усы»
  ctx.strokeStyle = `rgba(235,245,255,${(sub ? 0.12 : 0.3) * k})`; ctx.lineWidth = sub ? 0.6 : 0.9;
  ctx.beginPath(); ctx.moveTo(L * 0.9, 0); ctx.quadraticCurveTo(L * 0.1, -L * 0.42, -L * 1.3, -L * 0.75); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(L * 0.9, 0); ctx.quadraticCurveTo(L * 0.1, L * 0.42, -L * 1.3, L * 0.75); ctx.stroke();
  // кильватерная струя
  const g = ctx.createLinearGradient(-L * 0.85, 0, -L * 2.4, 0);
  g.addColorStop(0, `rgba(235,245,255,${(sub ? 0.12 : 0.28) * k})`); g.addColorStop(1, 'rgba(235,245,255,0)');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.moveTo(-L * 0.85, -L * 0.18); ctx.lineTo(-L * 2.4, -L * 0.32); ctx.lineTo(-L * 2.4, L * 0.32); ctx.lineTo(-L * 0.85, L * 0.18); ctx.fill();
  ctx.restore();
  if (Math.random() < getFrameDt() * 8 * k) emitWake(e.x - ca * L * 1.0 + (Math.random() - 0.5) * L * 0.3, e.y - sa * L * 1.0 + (Math.random() - 0.5) * L * 0.3, Math.min(1.2, L / 22));
}
function drawBuildBeam(ctx, e, game, t) {
  const tg = game.entities.get(e.workTarget);
  if (!tg || tg.dead) return;
  const ca = Math.cos(e.angle), sa = Math.sin(e.angle);
  const sx = e.x - ca * e.def.radius * 0.8, sy = e.y - sa * e.def.radius * 0.8;
  let tx = tg.x, ty = tg.y;
  if (tg.def.isBuilding) {
    const w = tg.def.footprint[0] * TILE, h = tg.def.footprint[1] * TILE;
    const ph = Math.floor(t * 3 + e.id);
    tx += Math.sin(ph * 12.9898) * w * 0.35; ty += Math.cos(ph * 78.233) * h * 0.35;
  }
  ctx.globalCompositeOperation = 'lighter';
  ctx.strokeStyle = `rgba(255,214,120,${0.35 + 0.25 * Math.random()})`; ctx.lineWidth = 0.9;
  ctx.setLineDash([2, 1.5]); ctx.lineDashOffset = -t * 20;
  ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(tx, ty); ctx.stroke();
  ctx.setLineDash([]);
  ctx.globalCompositeOperation = 'source-over';
  if (Math.random() < getFrameDt() * 14) emitSpark(tx, ty, 0);
}
function drawFlashes(ctx, e, sp, t, game) {
  const def = e.def;
  const ws = def.weapons;
  if (!ws.length || !e.lastFire) return;
  for (let i = 0; i < ws.length; i++) {
    const dtf = game.time - e.lastFire[i];
    if (dtf > 0.07 || dtf < 0) continue;
    const w = ws[i];
    if (w.projectile === 'bomb' || w.projectile === 'laser' || w.projectile === 'torpedo') continue;
    const ang = e.turrets[i] ?? e.angle;
    const ca = Math.cos(e.angle), sa = Math.sin(e.angle);
    let ox = w.offset ? w.offset[0] : 0, oy = w.offset ? w.offset[1] : 0;
    const T = def.isBuilding ? B[e.type]?.turret : sp?.turrets?.find((q) => q.w === i);
    if (T) { ox = T.at[0]; oy = T.at[1]; }
    const bx = e.x + ox * ca - oy * sa, by = e.y + ox * sa + oy * ca;
    const bl = w.barrel ?? def.radius * 0.8;
    const mx = bx + Math.cos(ang) * bl, my = by + Math.sin(ang) * bl;
    const big = w.projectile === 'artillery' || w.damage > 50;
    const r = (big ? 7 : w.projectile === 'missile' ? 4 : 3.2) * (1 - dtf / 0.07 * 0.5);
    ctx.save(); ctx.translate(mx, my); ctx.rotate(ang);
    ctx.globalCompositeOperation = 'lighter';
    const g = ctx.createRadialGradient(r * 0.4, 0, 0, r * 0.4, 0, r);
    g.addColorStop(0, 'rgba(255,250,220,1)'); g.addColorStop(0.4, 'rgba(255,190,80,0.8)'); g.addColorStop(1, 'rgba(255,120,30,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.ellipse(r * 0.5, 0, r * 1.1, r * 0.6, 0, 0, TAU); ctx.fill();
    ctx.globalCompositeOperation = 'source-over';
    ctx.restore();
    if (big && dtf < 0.034 && Math.random() < 0.5) emitSmoke(mx, my, 0.7, false);
  }
}

function drawBuilding(ctx, e, game, ci, t) {
  const def = e.def;
  const spec = B[e.type];
  const s = buildingSprite(e.type, ci);
  const { w, h } = bldSize(def);
  const P = palFor(def, ci);
  if (e.built < 1) {
    ctx.save();
    ctx.globalAlpha = 0.28;
    drawSprite(ctx, s, e.x, e.y, 0);
    ctx.restore();
    // готовая часть — снизу вверх
    const frac = Math.max(0, Math.min(1, e.built));
    ctx.save();
    ctx.beginPath(); ctx.rect(e.x - w / 2 - 4, e.y + h / 2 + 4 - (h + 8) * frac, w + 12, (h + 8) * frac + 4); ctx.clip();
    ctx.globalAlpha = 0.95;
    drawSprite(ctx, s, e.x, e.y, 0);
    ctx.restore();
    // строительные леса
    ctx.save();
    ctx.strokeStyle = 'rgba(230,180,60,0.75)'; ctx.lineWidth = 0.7;
    ctx.strokeRect(e.x - w / 2 + 1, e.y - h / 2 + 1, w - 2, h - 2);
    ctx.strokeStyle = 'rgba(230,180,60,0.35)'; ctx.lineWidth = 0.5;
    for (let x = -w / 2 + 6; x < w / 2; x += 6) { ctx.beginPath(); ctx.moveTo(e.x + x, e.y - h / 2 + 1); ctx.lineTo(e.x + x, e.y + h / 2 - 1); ctx.stroke(); }
    for (let y = -h / 2 + 6; y < h / 2; y += 6) { ctx.beginPath(); ctx.moveTo(e.x - w / 2 + 1, e.y + y); ctx.lineTo(e.x + w / 2 - 1, e.y + y); ctx.stroke(); }
    // линия «сварки»
    const ly = e.y + h / 2 - h * frac;
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = 'rgba(255,220,140,0.6)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(e.x - w / 2, ly); ctx.lineTo(e.x + w / 2, ly); ctx.stroke();
    ctx.globalCompositeOperation = 'source-over';
    ctx.restore();
    progressBar(ctx, e.x, e.y + h / 2 + 3, w * 0.8, frac, '#f5b82e');
    return;
  }
  ctx.save();
  drawSprite(ctx, s, e.x, e.y, 0);
  ctx.restore();
  if (spec?.anim) { ctx.save(); spec.anim(ctx, e, t + e.id * 0.37, P, w, h); ctx.restore(); }
  if (spec?.turret) {
    const ts = buildingTurret(e.type, ci);
    ctx.save();
    drawSprite(ctx, ts, e.x + spec.turret.at[0], e.y + spec.turret.at[1], e.turrets[0] ?? 0);
    ctx.restore();
  }
  if (e.upgrading) {
    const p = e.upgrading.progress;
    ctx.save();
    ctx.strokeStyle = `rgba(120,200,255,${0.4 + 0.3 * Math.sin(t * 5)})`; ctx.lineWidth = 1.2;
    ctx.setLineDash([4, 3]); ctx.lineDashOffset = -t * 12;
    ctx.strokeRect(e.x - w / 2 - 1, e.y - h / 2 - 1, w + 2, h + 2);
    ctx.restore();
    progressBar(ctx, e.x, e.y + h / 2 + 3, w * 0.8, p, '#60a5fa');
  }
  drawFlashes(ctx, e, null, t, game);
}

function progressBar(ctx, x, y, w, f, col) {
  ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillRect(x - w / 2 - 0.5, y - 0.5, w + 1, 3);
  ctx.fillStyle = col; ctx.fillRect(x - w / 2, y, w * f, 2);
}

export function drawProjectiles(ctx, game) {
  game0 = game;
  drawProjectilesImpl(ctx, game);
}

export function drawEffects(ctx, game) {
  game0 = game;
  frameTick();
  frameMark++;
  drawEffectsImpl(ctx, game);
}

/** Иконка для кнопок производства/строительства. */
export function getIcon(type, colorIndex = 0, size = 64) {
  const key = `icon|${type}|${colorIndex}|${size}`;
  const hit = cache.get(key);
  if (hit) return hit.cv;
  const cv = mkCanvas(size, size);
  const c = cv.getContext('2d');
  const def = UNITS[type];
  // фон
  const g = c.createLinearGradient(0, 0, 0, size);
  g.addColorStop(0, '#3a4148'); g.addColorStop(1, '#1d2226');
  c.fillStyle = g; c.fillRect(0, 0, size, size);
  if (def) {
    if (def.isBuilding) {
      const s = buildingSprite(type, colorIndex);
      const k = (size * 0.92) / (s.half * 2);
      c.drawImage(s.cv, size / 2 - s.half * k, size / 2 - s.half * k, s.half * 2 * k, s.half * 2 * k);
      if (B[type]?.turret) {
        const ts = buildingTurret(type, colorIndex);
        const at = B[type].turret.at;
        c.save(); c.translate(size / 2 + at[0] * k, size / 2 + at[1] * k); c.rotate(-Math.PI / 4);
        c.drawImage(ts.cv, -ts.half * k, -ts.half * k, ts.half * 2 * k, ts.half * 2 * k); c.restore();
      }
    } else {
      const sp = unitSpec(type);
      const hull = hullSprite(type, colorIndex, 0);
      const ext = Math.max(sp.size, ...(sp.rotor || []).map((r) => r.r + Math.max(Math.abs(r.x), Math.abs(r.y || 0))));
      const k = (size * 0.9) / (ext * 2);
      c.save();
      c.translate(size / 2, size / 2);
      c.rotate(-Math.PI / 4);
      c.globalAlpha = 0.35;
      c.drawImage(silhouette(`${type}|${colorIndex}|s`, hull).cv, -hull.half * k + 2, -hull.half * k + 3, hull.half * 2 * k, hull.half * 2 * k);
      c.globalAlpha = 1;
      c.drawImage(hull.cv, -hull.half * k, -hull.half * k, hull.half * 2 * k, hull.half * 2 * k);
      for (let i = 0; i < (sp.turrets || []).length; i++) {
        const T = sp.turrets[i];
        const ts = turretSprite(type, colorIndex, i);
        c.save(); c.translate(T.at[0] * k, T.at[1] * k);
        c.drawImage(ts.cv, -ts.half * k, -ts.half * k, ts.half * 2 * k, ts.half * 2 * k); c.restore();
      }
      if (sp.rotor) for (const r of sp.rotor) {
        const ry = (r.y || 0) * k;
        c.fillStyle = 'rgba(20,20,20,0.18)'; c.beginPath(); c.arc(r.x * k, ry, r.r * k, 0, TAU); c.fill();
        c.strokeStyle = 'rgba(20,20,20,0.5)'; c.lineWidth = 1;
        for (let q = 0; q < 4; q++) { const a = 0.4 + q * TAU / 4; c.beginPath(); c.moveTo(r.x * k, ry); c.lineTo(r.x * k + Math.cos(a) * r.r * k, ry + Math.sin(a) * r.r * k); c.stroke(); }
      }
      c.restore();
    }
  }
  c.strokeStyle = 'rgba(255,255,255,0.12)'; c.lineWidth = 1; c.strokeRect(0.5, 0.5, size - 1, size - 1);
  cache.set(key, { cv, half: size / 2 });
  return cv;
}

/** Очистить кэш спрайтов (например, при смене качества). */
export function clearSpriteCache() { cache.clear(); }
