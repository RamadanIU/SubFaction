// Тематические значки юнитов и зданий для мини-карты и стратегического обзора.
// Каждый тип получает свой символ (танк, самолёт, вертолёт, корабль, якорь, звезда ЦК, знак радиации…),
// раскрашенный в цвет игрока. Значки рисуются векторно один раз и кэшируются по (тип, цвет, размер).
import { settings } from './settings.js';
import { UNITS } from '../data/units.js';

const TAU = Math.PI * 2;
const cache = new Map();

// ---------------------------------------------------------------- символы
// Все функции рисуют в квадрате [-1, 1]. ink — цвет «рисунка» (на здании — белый, на юните — цвет игрока).
const G = {};
function path(c, pts) { c.beginPath(); c.moveTo(pts[0], pts[1]); for (let i = 2; i < pts.length; i += 2) c.lineTo(pts[i], pts[i + 1]); c.closePath(); }
function rrect(c, x, y, w, h, r) {
  c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath();
}
function dot(c, x, y, r) { c.moveTo(x + r, y); c.arc(x, y, r, 0, TAU); }   // подпуть (без заливки)
function fdot(c, x, y, r) { c.beginPath(); c.arc(x, y, r, 0, TAU); c.fill(); }

// --- наземные ---
G.tank = (c, o) => {
  rrect(c, -0.85, -0.6, 1.5, 1.2, 0.22); o.fill();
  c.beginPath(); dot(c, -0.12, 0, 0.36); c.rect(0.1, -0.1, 0.9, 0.2); o.detail();
};
G.heavy_tank = (c, o) => {
  rrect(c, -0.95, -0.72, 1.7, 1.44, 0.2); o.fill();
  c.beginPath(); dot(c, -0.15, 0, 0.42); c.rect(0.1, -0.24, 0.92, 0.14); c.rect(0.1, 0.1, 0.92, 0.14); o.detail();
};
G.scout = (c, o) => { path(c, [0.95, 0, 0, -0.62, -0.75, 0, 0, 0.62]); o.fill(); c.beginPath(); dot(c, 0.05, 0, 0.18); o.detail(); };
G.gear = (c, o) => {
  c.beginPath();
  for (let k = 0; k < 16; k++) { const a = (k / 16) * TAU, r = k % 2 ? 0.72 : 0.95; k ? c.lineTo(Math.cos(a) * r, Math.sin(a) * r) : c.moveTo(Math.cos(a) * r, Math.sin(a) * r); }
  c.closePath(); o.fill();
  c.beginPath(); dot(c, 0, 0, 0.3); o.hole();
};
G.engineer = (c, o) => { G.gear(c, o); c.beginPath(); c.rect(-0.07, -0.95, 0.14, 0.5); o.detail(); };
G.arty = (c, o) => {
  rrect(c, -0.8, -0.45, 1.3, 0.9, 0.2); o.fill();
  c.save(); c.rotate(-0.55); c.beginPath(); c.rect(0, -0.1, 1.05, 0.2); o.detail(); c.restore();
  c.beginPath(); dot(c, -0.2, 0, 0.28); o.detail();
};
G.mlrs = (c, o) => {
  rrect(c, -0.85, -0.6, 1.7, 1.2, 0.18); o.fill();
  c.beginPath();
  for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) dot(c, -0.4 + i * 0.4, -0.22 + j * 0.44, 0.13);
  o.detail();
};
G.aa = (c, o) => {
  rrect(c, -0.8, -0.55, 1.6, 1.1, 0.25); o.fill();
  path(c, [-0.45, 0.25, 0, -0.3, 0.45, 0.25, 0.25, 0.25, 0, 0, -0.25, 0.25]); o.detail();
};
G.hover = (c, o) => {
  c.beginPath(); c.ellipse(0, 0, 0.95, 0.62, 0, 0, TAU); o.fill();
  c.beginPath(); c.rect(0, -0.09, 0.75, 0.18); dot(c, -0.1, 0, 0.22); o.detail();
};
G.apc = (c, o) => {
  rrect(c, -0.9, -0.62, 1.8, 1.24, 0.3); o.fill();
  c.beginPath(); c.rect(-0.32, -0.08, 0.64, 0.16); c.rect(-0.08, -0.32, 0.16, 0.64); o.detail();
};
// --- авиация ---
const JET = [1, 0, 0.1, -0.18, -0.25, -0.95, -0.45, -0.95, -0.32, -0.15, -0.8, -0.12, -0.95, -0.45, -1, 0, -0.95, 0.45, -0.8, 0.12, -0.32, 0.15, -0.45, 0.95, -0.25, 0.95, 0.1, 0.18];
G.jet = (c, o) => { path(c, JET); o.fill(); };
G.bomber = (c, o) => {
  path(c, [0.95, 0, 0.35, -0.14, 0.05, -1, -0.3, -1, -0.15, -0.14, -0.75, -0.12, -0.95, -0.4, -1, 0, -0.95, 0.4, -0.75, 0.12, -0.15, 0.14, -0.3, 1, 0.05, 1, 0.35, 0.14]);
  o.fill();
};
G.heli = (c, o) => {
  c.beginPath(); c.ellipse(0.1, 0, 0.55, 0.38, 0, 0, TAU); c.rect(-0.95, -0.08, 0.6, 0.16); o.fill();
  c.save(); c.translate(0.1, 0);
  c.beginPath(); c.rotate(0.6); c.rect(-0.95, -0.06, 1.9, 0.12); c.rotate(-1.2); c.rect(-0.95, -0.06, 1.9, 0.12); o.detail();
  c.restore();
};
G.heli2 = (c, o) => {
  rrect(c, -0.85, -0.32, 1.7, 0.64, 0.3); o.fill();
  c.beginPath(); c.arc(-0.5, 0, 0.5, 0, TAU); o.ring();
  c.beginPath(); c.arc(0.5, 0, 0.5, 0, TAU); o.ring();
};
G.drone = (c, o) => {
  c.save(); c.rotate(Math.PI / 4); c.beginPath(); c.rect(-0.9, -0.13, 1.8, 0.26); c.rect(-0.13, -0.9, 0.26, 1.8); o.fill(); c.restore();
  for (const [x, y] of [[0.64, 0.64], [-0.64, 0.64], [0.64, -0.64], [-0.64, -0.64]]) { c.beginPath(); c.arc(x, y, 0.28, 0, TAU); o.ring(); }
  c.beginPath(); dot(c, 0, 0, 0.2); o.detail();
};
G.airship = (c, o) => {
  c.beginPath(); c.ellipse(0, 0, 1, 0.55, 0, 0, TAU); o.fill();
  star(c, 0, 0, 0.36, 0.15); o.detail();
};
// --- флот ---
G.boat = (c, o, s = 0.55) => { path(c, [1, 0, 0.45, -s, -0.95, -s, -0.95, s, 0.45, s]); o.fill(); };
G.gunboat = (c, o) => { G.boat(c, o, 0.42); c.beginPath(); dot(c, 0.15, 0, 0.17); o.detail(); };
G.frigate = (c, o) => { G.boat(c, o, 0.5); c.beginPath(); dot(c, 0.35, 0, 0.16); dot(c, -0.35, 0, 0.16); o.detail(); };
G.cruiser = (c, o) => { G.boat(c, o, 0.58); c.beginPath(); c.rect(-0.55, -0.2, 0.9, 0.4); o.detail(); };
G.battleship = (c, o) => { G.boat(c, o, 0.68); c.beginPath(); dot(c, 0.42, 0, 0.2); dot(c, -0.1, 0, 0.2); dot(c, -0.6, 0, 0.2); o.detail(); };
G.sub = (c, o) => {
  c.beginPath(); c.ellipse(0, 0, 1, 0.36, 0, 0, TAU); o.fill();
  rrect(c, -0.2, -0.16, 0.4, 0.32, 0.1); o.detail();
};
G.ferry = (c, o) => { G.boat(c, o, 0.62); c.beginPath(); c.rect(-0.6, -0.3, 0.85, 0.6); o.detail(); };
G.amph = (c, o) => { c.beginPath(); c.ellipse(0, 0, 1, 0.75, 0, 0, TAU); o.fill(); gearSmall(c); o.detail(); };
G.exp_tank = (c, o) => { G.heavy_tank(c, o); star(c, -0.15, 0, 0.32, 0.14); o.fill(); };
G.exp_hover = (c, o) => { c.beginPath(); c.ellipse(0, 0, 1, 0.72, 0, 0, TAU); o.fill(); star(c, 0, 0, 0.45, 0.19); o.detail(); };
G.missile = (c, o) => {
  rrect(c, -0.9, -0.22, 1.5, 0.44, 0.2); o.fill();
  path(c, [0.6, -0.22, 1, 0, 0.6, 0.22]); o.detail();
};

// --- символы для зданий (рисуются белым на плашке цвета игрока) ---
function star(c, x, y, R, r) {
  c.beginPath();
  for (let k = 0; k < 10; k++) { const a = -Math.PI / 2 + (k / 10) * TAU, rr = k % 2 ? r : R; k ? c.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr) : c.moveTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); }
  c.closePath();
}
function gearSmall(c) {
  c.beginPath();
  for (let k = 0; k < 12; k++) { const a = (k / 12) * TAU, r = k % 2 ? 0.32 : 0.44; k ? c.lineTo(Math.cos(a) * r, Math.sin(a) * r) : c.moveTo(Math.cos(a) * r, Math.sin(a) * r); }
  c.closePath();
}
const S = {};
S.hq = (c) => { star(c, 0, 0.04, 0.72, 0.3); c.fill(); };
S.extractor = (c, tier) => {
  c.beginPath(); c.moveTo(0, -0.72); c.bezierCurveTo(0.55, -0.1, 0.5, 0.55, 0, 0.55); c.bezierCurveTo(-0.5, 0.55, -0.55, -0.1, 0, -0.72); c.fill();
  for (let i = 1; i < tier; i++) fdot(c, -0.62 + (i - 1) * 0.0, 0.62 - (i - 1) * 0.34, 0.12);
};
S.fabricator = (c) => { path(c, [0.15, -0.8, -0.45, 0.1, -0.05, 0.1, -0.2, 0.8, 0.45, -0.15, 0.05, -0.15]); c.fill(); };
S.land_factory = (c) => { rrect(c, -0.62, -0.28, 0.95, 0.62, 0.12); c.fill(); c.fillRect(0, -0.04, 0.72, 0.16); };
S.air_factory = (c) => { c.save(); c.scale(0.72, 0.72); c.rotate(-Math.PI / 2); path(c, [1, 0, 0.1, -0.18, -0.25, -0.95, -0.45, -0.95, -0.32, -0.15, -0.8, -0.12, -0.95, -0.45, -1, 0, -0.95, 0.45, -0.8, 0.12, -0.32, 0.15, -0.45, 0.95, -0.25, 0.95, 0.1, 0.18]); c.fill(); c.restore(); };
S.shipyard = (c) => {
  c.lineWidth = 0.16; c.lineCap = 'round';
  c.beginPath(); c.arc(0, -0.5, 0.16, 0, TAU); c.stroke();
  c.beginPath(); c.moveTo(0, -0.34); c.lineTo(0, 0.62); c.moveTo(-0.34, -0.12); c.lineTo(0.34, -0.12); c.stroke();
  c.beginPath(); c.arc(0, 0.1, 0.55, 0.25, Math.PI - 0.25); c.stroke();
};
S.exp_factory = (c) => {
  c.lineWidth = 0.12;
  for (let k = 0; k < 3; k++) { c.save(); c.rotate((k / 3) * Math.PI); c.beginPath(); c.ellipse(0, 0, 0.72, 0.26, 0, 0, TAU); c.stroke(); c.restore(); }
  fdot(c, 0, 0, 0.16);
};
S.turret_gun = (c, tier) => {
  c.lineWidth = 0.14;
  c.beginPath(); c.arc(0, 0, 0.42, 0, TAU); c.stroke();
  c.beginPath(); c.moveTo(0, -0.75); c.lineTo(0, -0.2); c.moveTo(0, 0.2); c.lineTo(0, 0.75); c.moveTo(-0.75, 0); c.lineTo(-0.2, 0); c.moveTo(0.2, 0); c.lineTo(0.75, 0); c.stroke();
  tierDots(c, tier);
};
S.turret_aa = (c, tier) => {
  path(c, [-0.55, 0.05, 0, -0.5, 0.55, 0.05, 0.33, 0.05, 0, -0.24, -0.33, 0.05]); c.fill();
  path(c, [-0.55, 0.5, 0, -0.05, 0.55, 0.5, 0.33, 0.5, 0, 0.21, -0.33, 0.5]); c.fill();
  tierDots(c, tier);
};
S.turret_artillery = (c, tier) => {
  c.lineWidth = 0.13; c.lineCap = 'round';
  c.beginPath(); c.arc(0.1, 0.55, 0.75, Math.PI * 1.08, Math.PI * 1.72); c.stroke();
  fdot(c, 0.42, -0.02, 0.17); fdot(c, -0.45, 0.3, 0.15);
  tierDots(c, tier);
};
S.turret_naval = (c, tier) => {
  c.lineWidth = 0.13; c.lineCap = 'round';
  c.beginPath(); c.moveTo(-0.7, 0.35); c.quadraticCurveTo(-0.35, 0.1, 0, 0.35); c.quadraticCurveTo(0.35, 0.6, 0.7, 0.35); c.stroke();
  c.beginPath(); c.arc(0, -0.15, 0.27, 0, TAU); c.fill(); c.fillRect(0.1, -0.22, 0.55, 0.14);
  tierDots(c, tier);
};
S.repair_bay = (c) => { c.fillRect(-0.14, -0.62, 0.28, 1.24); c.fillRect(-0.62, -0.14, 1.24, 0.28); };
S.radar = (c) => {
  c.lineWidth = 0.13; c.lineCap = 'round';
  fdot(c, -0.4, 0.4, 0.14);
  for (const r of [0.45, 0.8]) { c.beginPath(); c.arc(-0.4, 0.4, r, -Math.PI / 2, 0); c.stroke(); }
};
S.nuke_silo = (c) => {
  for (let k = 0; k < 3; k++) { const a = -Math.PI / 2 + (k / 3) * TAU; c.beginPath(); c.moveTo(Math.cos(a) * 0.2, Math.sin(a) * 0.2); c.arc(0, 0, 0.75, a - 0.52, a + 0.52); c.arc(0, 0, 0.24, a + 0.52, a - 0.52, true); c.closePath(); c.fill(); }
  fdot(c, 0, 0, 0.13);
};
S.antinuke = (c) => {
  c.beginPath(); c.moveTo(0, -0.75); c.lineTo(0.6, -0.5); c.lineTo(0.6, 0.02); c.quadraticCurveTo(0.55, 0.55, 0, 0.8); c.quadraticCurveTo(-0.55, 0.55, -0.6, 0.02); c.lineTo(-0.6, -0.5); c.closePath(); c.fill();
};
function tierDots(c, tier) { for (let i = 1; i < tier; i++) fdot(c, 0.62, -0.62 + (i - 1) * 0.36, 0.12); }

// ---------------------------------------------------------------- соответствие типов символам
const UNIT_SYM = {
  builder: 'gear', combat_engineer: 'engineer', scout_buggy: 'scout', light_tank: 'tank', heavy_tank: 'heavy_tank',
  artillery: 'arty', mlrs: 'mlrs', aa_vehicle: 'aa', hover_tank: 'hover', heavy_hover: 'hover', apc: 'apc',
  air_scout: 'jet', interceptor: 'jet', bomber: 'bomber', gunship: 'heli', heavy_gunship: 'heli', air_transport: 'heli2', recon_drone: 'drone',
  amph_builder: 'amph', gunboat: 'gunboat', frigate: 'frigate', submarine: 'sub', sea_transport: 'ferry', missile_cruiser: 'cruiser', battleship: 'battleship',
  exp_tank: 'exp_tank', exp_hover: 'exp_hover', exp_airship: 'airship', nuke_missile: 'missile', antinuke_missile: 'missile',
};
function bldSym(key) {
  const base = key.replace(/_t[23]$/, '');
  if (S[base]) return base;
  if (key.startsWith('extractor')) return 'extractor';
  return null;
}
export function symbolOf(type) {
  const d = UNITS[type];
  if (!d) return { building: false, sym: 'tank' };
  if (d.isBuilding) return { building: true, sym: bldSym(type), tier: d.tier || 1 };
  let sym = UNIT_SYM[type];
  if (!sym) sym = d.move === 'air' ? 'jet' : d.move === 'sea' ? 'boat' : d.move === 'hover' ? 'hover' : 'tank';
  return { building: false, sym, tier: d.tier || 1 };
}

/** Размер значка в CSS-пикселях для обзора с базовым размером base (обычный юнит). */
/** Масштаб значков из настроек («Размер значков карты»). */
export function iconScale() {
  const k = Number(settings.mapIcons);
  return k > 0 && k <= 2 ? k : 0.4;
}
const rnd = (v) => Math.max(2.5, Math.round(v * 2) / 2);
export function iconSizeFor(def, base) {
  if (!def) return base;
  if (def.isBuilding) {
    const f = Math.max(def.footprint?.[0] || 2, def.footprint?.[1] || 2);
    return rnd(base * (0.95 + f * 0.16));
  }
  if (def.category === 'experimental') return rnd(base * 1.6);
  if (def.tier >= 2 || (def.radius || 10) >= 18) return rnd(base * 1.18);
  return rnd(base);
}

// ---------------------------------------------------------------- рисование
function darken(hex, f) {
  const n = parseInt(hex.slice(1), 16);
  const r = Math.round(((n >> 16) & 255) * f), g = Math.round(((n >> 8) & 255) * f), b = Math.round((n & 255) * f);
  return `rgb(${r},${g},${b})`;
}

/**
 * Значок типа type цветом color (#rrggbb), размер size CSS-px при плотности dpr.
 * opts.sel — подсветка выделения. Возвращает canvas (size*dpr).
 */
export function getMapIcon(type, color, size, dpr = 1, opts = {}) {
  const px = Math.max(4, Math.round(size * dpr));
  const key = `${type}|${color}|${px}|${opts.sel ? 1 : 0}`;
  let cv = cache.get(key);
  if (cv) return cv;
  cv = typeof document !== 'undefined' ? document.createElement('canvas') : new OffscreenCanvas(px, px);
  cv.width = cv.height = px;
  const c = cv.getContext('2d');
  const info = symbolOf(type);
  const half = px / 2;
  const lw = Math.max(1, px / 14);
  c.translate(half, half);
  c.lineJoin = 'round';
  if (info.building) {
    // плашка цвета игрока с тёмной обводкой и белым символом
    const s = half - lw;
    rrect(c, -s, -s, s * 2, s * 2, s * 0.28);
    c.fillStyle = opts.sel ? '#ffffff' : color; c.fill();
    c.lineWidth = lw; c.strokeStyle = opts.sel ? color : 'rgba(0,0,0,0.85)'; c.stroke();
    if (info.sym && S[info.sym]) {
      c.save(); c.scale(s * 0.95, s * 0.95);
      c.fillStyle = opts.sel ? darken(color, 0.55) : '#ffffff'; c.strokeStyle = c.fillStyle;
      S[info.sym](c, info.tier);
      c.restore();
    }
  } else {
    const s = half - lw * 1.1;
    c.scale(s, s);
    const k = 1 / s;
    const team = opts.sel ? '#ffffff' : color;
    const ink = opts.sel ? darken(color, 0.6) : 'rgba(255,255,255,0.92)';
    const o = {
      fill() { c.fillStyle = team; c.fill(); c.lineWidth = lw * 1.6 * k; c.strokeStyle = 'rgba(0,0,0,0.85)'; c.stroke(); },
      detail() { c.fillStyle = ink; c.fill(); },
      hole() { c.fillStyle = 'rgba(0,0,0,0.75)'; c.fill(); },
      ring() { c.lineWidth = 0.13; c.strokeStyle = team; c.stroke(); },
    };
    // юниты рисуем «носом вверх-вправо», как на значках кнопок
    (G[info.sym] || G.tank)(c, o);
  }
  cache.set(key, cv);
  return cv;
}

export function clearMapIcons() { cache.clear(); }
