// Справочные функции интерфейса по UnitDef: категории, требования, иконки, тексты.
// Защищено от неполных определений (данные заменяются по ходу разработки).
import { UNITS } from '../data/units.js';
import * as Sprites from '../render/sprites.js';
import * as Sim from '../sim/index.js';
import { TEAM_COLORS } from '../core/constants.js';

export const defOf = (key) => UNITS[key] || null;
export const nameOf = (key) => UNITS[key]?.name || key;

export const BUILD_TABS = [
  { id: 'eco', name: 'Экономика', short: 'Экон.' },
  { id: 'prod', name: 'Производство', short: 'Завод' },
  { id: 'def', name: 'Оборона', short: 'Оборона' },
  { id: 'spec', name: 'Особое', short: 'Особое' },
];
const ECO = new Set(['extractor', 'extractor_t2', 'fabricator', 'hq']);
const PROD = new Set(['land_factory', 'air_factory', 'shipyard', 'exp_factory', 'land_factory_t2', 'air_factory_t2', 'shipyard_t2']);
const DEF = new Set(['turret_gun', 'turret_gun_t2', 'turret_aa', 'turret_artillery', 'turret_naval']);

const SPEC = new Set(['nuke_silo', 'antinuke', 'radar', 'repair_bay']);

export function buildTab(key) {
  const d = UNITS[key];
  if (SPEC.has(key)) return 'spec';
  if (ECO.has(key)) return 'eco';
  if (PROD.has(key)) return 'prod';
  if (DEF.has(key)) return 'def';
  if (!d) return 'spec';
  if (d.income > 0) return 'eco';
  if (d.builds?.length) return 'prod';
  if (d.weapons?.length) return 'def';
  return 'spec';
}

export const isMobile = (e) => !!e && !e.def?.isBuilding && e.def?.move !== 'none';
export const isBuilder = (e) => !!e && (e.def?.canBuild || e.def?.constructs?.length > 0) && !e.def?.isBuilding;
export const isFactory = (e) => !!e && e.def?.isBuilding && e.def?.builds?.length > 0;
export const hasWeapons = (e) => !!e && e.def?.weapons?.length > 0;
export const isTransport = (e) => !!e && !!e.def?.transport;
export const maxHp = (e) => e?.maxHp || e?.def?.hp || 1;

export function isIdle(e) {
  if (typeof Sim.isIdle === 'function') { try { return Sim.isIdle(e); } catch { /* fallback */ } }
  return !e.orders?.length && e.target == null && !e.building;
}

// Есть ли у игрока готовое здание одного из типов
export function hasAnyBuilt(game, pid, keys) {
  if (!keys?.length) return true;
  const set = new Set(keys);
  for (const e of game.list) if (!e.dead && e.owner === pid && set.has(e.type) && (e.built ?? 1) >= 1) return true;
  return false;
}

export function requiresText(key) {
  const r = UNITS[key]?.requires;
  if (!r?.length) return '';
  return 'Требуется: ' + r.map(nameOf).filter((v, i, a) => a.indexOf(v) === i).join(' или ');
}

export function canConstruct(game, pid, key) {
  if (!UNITS[key]) return false;
  if (typeof Sim.canConstruct === 'function') { try { return !!Sim.canConstruct(game, pid, key); } catch { /* fallback */ } }
  return hasAnyBuilt(game, pid, UNITS[key].requires);
}
export function canProduce(game, factory, key) {
  if (!UNITS[key]) return false;
  if (typeof Sim.canProduce === 'function') { try { return !!Sim.canProduce(game, factory, key); } catch { /* fallback */ } }
  return hasAnyBuilt(game, factory.owner, UNITS[key].requires);
}

const PROJ_NAMES = { bullet: 'пули', shell: 'снаряды', missile: 'ракеты', artillery: 'артиллерия', bomb: 'бомбы', torpedo: 'торпеды', flak: 'зенитный', laser: 'лазер' };
const TGT_NAMES = { ground: 'земля', sea: 'море', sub: 'подлодки', air: 'воздух' };
export function weaponChips(def) {
  return (def?.weapons || []).map((w) => ({
    name: w.name || PROJ_NAMES[w.projectile] || 'оружие',
    dps: w.reload ? Math.round((w.damage || 0) / w.reload) : (w.damage || 0),
    range: Math.round(w.range || 0),
    targets: (w.targets || []).map((t) => TGT_NAMES[t] || t).join(', '),
  }));
}

export function fmtTime(sec) {
  sec = Math.max(0, Math.floor(sec));
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(s).padStart(2, '0');
}
export const fmtNum = (n) => Math.floor(n || 0).toLocaleString('ru-RU').replace(/ /g, ' ');

// ---------- иконки ----------
const iconCache = new Map();
function isBlank(c) {
  try {
    const ctx = c.getContext('2d', { willReadFrequently: true });
    const d = ctx.getImageData(0, 0, c.width, c.height).data;
    for (let i = 3; i < d.length; i += 4 * 7) if (d[i] > 8) return false;
    return true;
  } catch { return false; }
}
function initials(name) {
  const parts = String(name).replace(/[^\p{L}\p{N} -]/gu, '').split(/[\s-]+/).filter(Boolean);
  if (!parts.length) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}
function fallbackIcon(key, colorIndex, size) {
  const def = UNITS[key] || {};
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d');
  const col = TEAM_COLORS[colorIndex % TEAM_COLORS.length] || TEAM_COLORS[0];
  const s = size;
  g.translate(s / 2, s / 2);
  g.fillStyle = col.dark; g.strokeStyle = col.main; g.lineWidth = s * 0.05;
  g.beginPath();
  if (def.isBuilding) { const r = s * 0.36; g.rect(-r, -r, r * 2, r * 2); }
  else if (def.move === 'air') { g.moveTo(0, -s * 0.38); g.lineTo(s * 0.36, s * 0.3); g.lineTo(0, s * 0.16); g.lineTo(-s * 0.36, s * 0.3); g.closePath(); }
  else if (def.move === 'sea') { g.ellipse(0, 0, s * 0.18, s * 0.4, 0, 0, Math.PI * 2); }
  else { g.roundRect ? g.roundRect(-s * 0.3, -s * 0.36, s * 0.6, s * 0.72, s * 0.08) : g.rect(-s * 0.3, -s * 0.36, s * 0.6, s * 0.72); }
  g.fill(); g.stroke();
  g.fillStyle = '#fff'; g.font = `800 ${Math.round(s * 0.3)}px system-ui, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(initials(def.name || key), 0, s * 0.02);
  return c;
}
// Возвращает dataURL иконки (кеш).
export function iconURL(key, colorIndex = 0, size = 64) {
  const k = key + '|' + colorIndex + '|' + size;
  let u = iconCache.get(k);
  if (u) return u;
  let c = null;
  try { if (typeof Sprites.getIcon === 'function') c = Sprites.getIcon(key, colorIndex, size); } catch (e) { c = null; }
  if (!c || !c.width || isBlank(c)) c = fallbackIcon(key, colorIndex, size);
  try { u = c.toDataURL(); } catch { u = ''; }
  iconCache.set(k, u);
  return u;
}
export function clearIconCache() { iconCache.clear(); }
