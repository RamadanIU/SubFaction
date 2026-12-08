// Туман войны: сетка видимости на команду (1 ячейка = 1 клетка), память разведанного,
// скрытность (stealth). Владелец: «Мир». Без DOM.
//
// API:
//   new Fog(map, teams)
//   update(game)                     — пересчёт видимости по def.sight живых сущностей (недостроенные видят меньше)
//   isVisible(team, x, y), isExplored(team, x, y)
//   isEntityVisible(game, e, team)   — с учётом stealth, размера сущности и выключенного тумана
//   reveal(team, x, y, r, explore=true) — временно открыть круг (до следующего update), напр. разведка/радар-скан
//   exploreAll(team)                 — открыть карту (память)
//   grid(team) -> { vis: Uint8Array, exp: Uint8Array, w, h, cell } | null — сырые массивы для рисования
//   version                          — растёт при каждом update (для кешей рендера)
// Экспорт-функция isEntityVisibleTo(game, e, team) — то же, что fog.isEntityVisible.
import { TILE } from '../core/constants.js';

export const STEALTH_DETECT_RANGE = 120; // px — подлодку видно только рядом с юнитом/зданием команды

export class Fog {
  constructor(map, teams = []) {
    this.map = map;
    this.w = map.w; this.h = map.h; this.cell = TILE;
    this.teamIndex = new Map();
    this.vis = []; this.exp = [];
    this.masks = new Map();
    this.version = 0;
    for (const t of teams) this._team(t);
  }
  _team(team) {
    let i = this.teamIndex.get(team);
    if (i === undefined) {
      i = this.vis.length;
      this.teamIndex.set(team, i);
      this.vis.push(new Uint8Array(this.w * this.h));
      this.exp.push(new Uint8Array(this.w * this.h));
    }
    return i;
  }
  // Маска круга: для dy = -r..r полуширина строки. Кешируется по радиусу (в четвертях клетки)
  _mask(rTiles) {
    const key = Math.round(rTiles * 4);
    let m = this.masks.get(key);
    if (m) return m;
    const r = key / 4, R = Math.floor(r);
    m = new Int16Array(2 * R + 1);
    for (let dy = -R; dy <= R; dy++) m[dy + R] = Math.floor(Math.sqrt(Math.max(0, r * r - dy * dy)));
    this.masks.set(key, m);
    return m;
  }
  _stamp(ti, x, y, sightPx, explore = true) {
    const vis = this.vis[ti], exp = this.exp[ti], W = this.w, H = this.h;
    const m = this._mask(sightPx / TILE);
    const R = (m.length - 1) >> 1;
    const cx = Math.floor(x / TILE), cy = Math.floor(y / TILE);
    for (let dy = -R; dy <= R; dy++) {
      const yy = cy + dy;
      if (yy < 0 || yy >= H) continue;
      const half = m[dy + R];
      let x0 = cx - half, x1 = cx + half;
      if (x0 < 0) x0 = 0; if (x1 >= W) x1 = W - 1;
      if (x1 < x0) continue;
      const row = yy * W;
      vis.fill(1, row + x0, row + x1 + 1);
      if (explore) exp.fill(1, row + x0, row + x1 + 1);
    }
  }
  update(game) {
    for (const v of this.vis) v.fill(0);
    if (game.teams) for (const t of game.teams) this._team(t);
    for (const e of game.list) {
      if (e.dead || e.carriedBy != null || e.team == null || e.team < 0) continue;
      let sight = e.def?.sight || 0;
      if (sight <= 0) continue;
      if (e.def.isBuilding && (e.built ?? 1) < 1) sight = Math.max(60, sight * 0.35);
      this._stamp(this._team(e.team), e.x, e.y, sight);
    }
    this.version++;
  }
  reveal(team, x, y, r, explore = true) { this._stamp(this._team(team), x, y, r, explore); this.version++; }
  exploreAll(team) { this.exp[this._team(team)].fill(1); this.version++; }

  _idx(x, y) {
    const tx = Math.floor(x / TILE), ty = Math.floor(y / TILE);
    if (tx < 0 || ty < 0 || tx >= this.w || ty >= this.h) return -1;
    return ty * this.w + tx;
  }
  isVisible(team, x, y) {
    const ti = this.teamIndex.get(team);
    if (ti === undefined) return false;
    const i = this._idx(x, y);
    return i >= 0 && this.vis[ti][i] === 1;
  }
  isExplored(team, x, y) {
    const ti = this.teamIndex.get(team);
    if (ti === undefined) return false;
    const i = this._idx(x, y);
    return i >= 0 && this.exp[ti][i] === 1;
  }
  grid(team) {
    const ti = this.teamIndex.get(team);
    if (ti === undefined) return null;
    return { vis: this.vis[ti], exp: this.exp[ti], w: this.w, h: this.h, cell: TILE };
  }
  isEntityVisible(game, e, team) { return isEntityVisibleTo(game, e, team); }
}

/** Видна ли сущность e команде team (союзники видят своих; stealth — только вблизи юнита/здания команды). */
export function isEntityVisibleTo(game, e, team) {
  if (!e || e.dead) return false;
  if (e.team === team) return true;
  if (e.carriedBy != null) return false;
  if (e.def?.stealth) {
    const near = game.query(e.x, e.y, STEALTH_DETECT_RANGE, (f) => f.team === team && !f.dead && f.carriedBy == null && (f.built ?? 1) >= 1);
    if (!near.length) return false;
  }
  if (game.cfg && game.cfg.fog === false) return true;
  const fog = game.fog;
  if (!fog) return true;
  if (fog.isVisible(team, e.x, e.y)) return true;
  const r = (e.def?.radius || 0) * 0.75;
  if (r >= 12) {
    return fog.isVisible(team, e.x - r, e.y) || fog.isVisible(team, e.x + r, e.y) ||
      fog.isVisible(team, e.x, e.y - r) || fog.isVisible(team, e.x, e.y + r);
  }
  return false;
}
