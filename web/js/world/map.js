// Карта: сетка местности, старты, месторождения, занятость клеток зданиями.
// Владелец: «Мир». Без DOM. Контракт — CONTRACT.md, раздел GameMap (расширен хелперами ниже).
import { TILE, PASS, T } from '../core/constants.js';

const POOL_SNAP = 30; // px — радиус притяжения pool-зданий к месторождению

export class GameMap {
  /**
   * opts: { id, name, w, h, tiles, starts, pools, theme?, elev?, allStarts?, desc?, size?, symmetry? }
   * pools: [{x,y}] — центр месторождения в px (угол клетки, под экстрактор 2x2)
   */
  constructor(opts) {
    const { id, name, w, h, tiles, starts, pools } = opts;
    this.id = id; this.name = name; this.w = w; this.h = h; this.tiles = tiles;
    this.width = w * TILE; this.height = h * TILE;
    this.starts = starts;
    this.allStarts = opts.allStarts || starts;
    this.theme = opts.theme || 'temperate';
    this.desc = opts.desc || '';
    this.size = opts.size || '';
    this.symmetry = opts.symmetry || null;
    this.elev = opts.elev || null;           // Float32Array w*h — высота (для рендера), может отсутствовать
    this.seed = opts.seed ?? 0;
    this.kind = opts.kind || id;             // тип генератора (для 'random' — выбранный)
    this.landConnected = opts.landConnected ?? true; // старты связаны по суше (иначе — только ховер/флот/авиация)
    this.pools = pools.map((p, i) => ({ id: i, x: p.x, y: p.y, extractor: null }));
    this.occupied = new Int32Array(w * h);   // id здания на клетке, 0 = свободно
    this.version = 0;                        // растёт при каждом setOccupied (для кешей)
    // Маска клеток под месторождениями (id+1) — обычные здания на них ставить нельзя
    this.poolMask = new Int16Array(w * h);
    for (const p of this.pools) {
      const tx = Math.round(p.x / TILE) - 1, ty = Math.round(p.y / TILE) - 1;
      for (let y = ty; y < ty + 2; y++) for (let x = tx; x < tx + 2; x++) {
        if (this.inBounds(x, y)) this.poolMask[y * w + x] = p.id + 1;
      }
    }
  }

  // ---- Базовое (контракт) ----
  inBounds(tx, ty) { return tx >= 0 && ty >= 0 && tx < this.w && ty < this.h; }
  idx(tx, ty) { return ty * this.w + tx; }
  tileAt(tx, ty) { return this.inBounds(tx, ty) ? this.tiles[ty * this.w + tx] : -1; }
  terrainAt(x, y) { return this.tileAt(Math.floor(x / TILE), Math.floor(y / TILE)); }
  passable(move, tx, ty) {
    if (!this.inBounds(tx, ty)) return false;
    const i = ty * this.w + tx;
    const pm = PASS[move];
    if (!pm || !pm[this.tiles[i]]) return false;
    return move === 'air' || !this.occupied[i];
  }
  passableAt(move, x, y) { return this.passable(move, Math.floor(x / TILE), Math.floor(y / TILE)); }

  // ---- Хелперы местности ----
  worldToTile(x, y) { return { tx: Math.floor(x / TILE), ty: Math.floor(y / TILE) }; }
  tileCenter(tx, ty) { return { x: (tx + 0.5) * TILE, y: (ty + 0.5) * TILE }; }
  /** Сухая суша (песок/трава/грунт) */
  isLandAt(x, y) { const t = this.terrainAt(x, y); return t === T.SAND || t === T.GRASS || t === T.DIRT; }
  /** Вода (глубокая или мелководье) */
  isWaterAt(x, y) { const t = this.terrainAt(x, y); return t === T.DEEP || t === T.SHALLOW; }
  isDeepAt(x, y) { return this.terrainAt(x, y) === T.DEEP; }
  isRockAt(x, y) { return this.terrainAt(x, y) === T.ROCK; }
  isBuildableTile(tx, ty, placement = 'land') {
    if (!this.inBounds(tx, ty)) return false;
    const i = ty * this.w + tx;
    if (this.occupied[i]) return false;
    const t = this.tiles[i];
    if (placement === 'water') return t === T.DEEP || t === T.SHALLOW;
    if (placement === 'pool') return t === T.SAND || t === T.GRASS || t === T.DIRT;
    return (t === T.SAND || t === T.GRASS || t === T.DIRT) && !this.poolMask[i];
  }

  // ---- Здания ----
  footprintOrigin(def, x, y) {
    const fw = def?.footprint?.[0] || 1, fh = def?.footprint?.[1] || 1;
    return { tx: Math.round(x / TILE - fw / 2), ty: Math.round(y / TILE - fh / 2), fw, fh };
  }
  /** Притягивает центр здания к сетке; pool-здания — к ближайшему месторождению в радиусе ~30px. */
  snapBuilding(def, x, y) {
    if (def?.placement === 'pool') {
      const p = this.nearestPool(x, y, POOL_SNAP);
      if (p) return { x: p.x, y: p.y };
    }
    const o = this.footprintOrigin(def, x, y);
    return { x: (o.tx + o.fw / 2) * TILE, y: (o.ty + o.fh / 2) * TILE };
  }
  /** Можно ли поставить здание с центром (x,y) (центр снапается к сетке, как в snapBuilding). */
  canPlace(def, x, y) {
    if (!def) return false;
    const placement = def.placement || 'land';
    if (placement === 'pool') {
      const s = this.snapBuilding(def, x, y);
      const p = this.poolAt(s.x, s.y);
      if (!p || p.extractor) return false;
      x = s.x; y = s.y;
    }
    const o = this.footprintOrigin(def, x, y);
    for (let ty = o.ty; ty < o.ty + o.fh; ty++) for (let tx = o.tx; tx < o.tx + o.fw; tx++) {
      if (!this.isBuildableTile(tx, ty, placement)) return false;
    }
    return true;
  }
  setOccupied(def, x, y, id) {
    if (def?.placement === 'pool') { const s = this.snapBuilding(def, x, y); x = s.x; y = s.y; }
    const o = this.footprintOrigin(def, x, y);
    for (let ty = o.ty; ty < o.ty + o.fh; ty++) for (let tx = o.tx; tx < o.tx + o.fw; tx++) {
      if (this.inBounds(tx, ty)) this.occupied[ty * this.w + tx] = id || 0;
    }
    this.version++;
  }
  /** Прямоугольник клеток, который займёт здание: {tx,ty,fw,fh} */
  footprintRect(def, x, y) {
    if (def?.placement === 'pool') { const s = this.snapBuilding(def, x, y); x = s.x; y = s.y; }
    return this.footprintOrigin(def, x, y);
  }

  // ---- Месторождения ----
  /** Месторождение, центр которого в пределах полклетки от (x,y) */
  poolAt(x, y) {
    for (const p of this.pools) if (Math.abs(p.x - x) <= TILE / 2 && Math.abs(p.y - y) <= TILE / 2) return p;
    return null;
  }
  nearestPool(x, y, maxDist = Infinity, filter = null) {
    let best = null, bd = maxDist * maxDist;
    for (const p of this.pools) {
      const dx = p.x - x, dy = p.y - y, d = dx * dx + dy * dy;
      if (d <= bd && (!filter || filter(p))) { bd = d; best = p; }
    }
    return best;
  }
  /** Ближайшее свободное месторождение (без экстрактора и не занятое зданием) */
  nearestFreePool(x, y, maxDist = Infinity, filter = null) {
    return this.nearestPool(x, y, maxDist, (p) => this.isPoolFree(p) && (!filter || filter(p)));
  }
  isPoolFree(p) {
    if (p.extractor) return false;
    const tx = Math.round(p.x / TILE) - 1, ty = Math.round(p.y / TILE) - 1;
    for (let y = ty; y < ty + 2; y++) for (let x = tx; x < tx + 2; x++) if (this.inBounds(x, y) && this.occupied[y * this.w + x]) return false;
    return true;
  }
  freePools() { return this.pools.filter((p) => this.isPoolFree(p)); }

  /**
   * Поиск допустимого места для здания по спирали от (nearX, nearY).
   * opts: { margin=1 (клеток свободной земли вокруг, чтобы не запирать проходы),
   *         game? (тогда для 'water' проверяется, что акватория не крошечная, и избегаются чужие юниты на месте),
   *         minDist=0 (px от near), filter?(x,y)->bool, minWaterArea=150 (клеток), avoidStarts=false }
   * Возвращает центр {x,y} (уже снапнутый) или null.
   */
  findBuildSpot(def, nearX, nearY, maxRadius = 640, opts = {}) {
    if (!def) return null;
    if (opts && opts.list !== undefined && opts.step !== undefined) opts = { game: opts }; // передали game
    const game = opts.game || null;
    const placement = def.placement || 'land';
    const minDist = opts.minDist || 0;
    if (placement === 'pool') {
      let best = null, bd = Infinity;
      for (const p of this.pools) {
        if (!this.isPoolFree(p)) continue;
        const d = Math.hypot(p.x - nearX, p.y - nearY);
        if (d > maxRadius || d < minDist || d >= bd) continue;
        if (opts.filter && !opts.filter(p.x, p.y)) continue;
        bd = d; best = p;
      }
      return best ? { x: best.x, y: best.y, pool: best } : null;
    }
    const margin = opts.margin ?? 1;
    const fw = def.footprint?.[0] || 1, fh = def.footprint?.[1] || 1;
    const cx = Math.round(nearX / TILE - fw / 2), cy = Math.round(nearY / TILE - fh / 2);
    const R = Math.ceil(maxRadius / TILE);
    const minWater = opts.minWaterArea ?? 150;
    const pf = game?.pathfinder;
    for (let r = 0; r <= R; r++) {
      // Кольцо Чебышёва радиуса r; кандидаты сортируем по евклидову расстоянию
      const cand = [];
      for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        cand.push(dx * dx + dy * dy, dx, dy);
      }
      const order = [];
      for (let i = 0; i < cand.length; i += 3) order.push(i);
      order.sort((a, b) => cand[a] - cand[b]);
      for (const i of order) {
        const ox = cx + cand[i + 1], oy = cy + cand[i + 2];
        const x = (ox + fw / 2) * TILE, y = (oy + fh / 2) * TILE;
        const d = Math.hypot(x - nearX, y - nearY);
        if (d > maxRadius || d < minDist) continue;
        if (!this._rectOk(ox, oy, fw, fh, placement, margin)) continue;
        if (placement === 'water' && pf?.componentSize && pf.componentSize('sea', x, y) < minWater) continue;
        if (opts.filter && !opts.filter(x, y)) continue;
        if (game && game.query) {
          const blockers = game.query(x, y, Math.max(fw, fh) * TILE * 0.5, (e) => e.def?.isBuilding || (e.def?.move === 'none'));
          if (blockers.length) continue;
        }
        return { x, y };
      }
    }
    return null;
  }
  _rectOk(ox, oy, fw, fh, placement, margin) {
    for (let ty = oy; ty < oy + fh; ty++) for (let tx = ox; tx < ox + fw; tx++) {
      if (!this.isBuildableTile(tx, ty, placement)) return false;
    }
    if (margin > 0) {
      for (let ty = oy - margin; ty < oy + fh + margin; ty++) for (let tx = ox - margin; tx < ox + fw + margin; tx++) {
        if (tx >= ox && tx < ox + fw && ty >= oy && ty < oy + fh) continue;
        if (!this.inBounds(tx, ty)) continue;
        const i = ty * this.w + tx;
        if (this.occupied[i]) return false;
        if (placement !== 'water' && this.poolMask[i] && this.pools[this.poolMask[i] - 1] && !this.pools[this.poolMask[i] - 1].extractor) return false;
      }
    }
    return true;
  }
}
