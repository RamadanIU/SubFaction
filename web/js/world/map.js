// ЗАГЛУШКА — заменяет агент «Мир». См. CONTRACT.md, раздел GameMap.
import { TILE, PASS } from '../core/constants.js';
export class GameMap {
  constructor({ id, name, w, h, tiles, starts, pools }) {
    this.id = id; this.name = name; this.w = w; this.h = h; this.tiles = tiles;
    this.width = w * TILE; this.height = h * TILE;
    this.starts = starts; this.pools = pools.map((p, i) => ({ id: i, x: p.x, y: p.y, extractor: null }));
    this.occupied = new Int32Array(w * h); // id здания, занимающего клетку, 0 = свободно
  }
  inBounds(tx, ty) { return tx >= 0 && ty >= 0 && tx < this.w && ty < this.h; }
  tileAt(tx, ty) { return this.inBounds(tx, ty) ? this.tiles[ty * this.w + tx] : -1; }
  terrainAt(x, y) { return this.tileAt(Math.floor(x / TILE), Math.floor(y / TILE)); }
  passable(move, tx, ty) { const t = this.tileAt(tx, ty); return t >= 0 && PASS[move][t] && (move === 'air' || !this.occupied[ty * this.w + tx]); }
  passableAt(move, x, y) { return this.passable(move, Math.floor(x / TILE), Math.floor(y / TILE)); }
  footprintOrigin(def, x, y) { const fw = def.footprint?.[0] || 1, fh = def.footprint?.[1] || 1; return { tx: Math.round(x / TILE - fw / 2), ty: Math.round(y / TILE - fh / 2), fw, fh }; }
  snapBuilding(def, x, y) { const o = this.footprintOrigin(def, x, y); return { x: (o.tx + o.fw / 2) * TILE, y: (o.ty + o.fh / 2) * TILE }; }
  canPlace(def, x, y) {
    const o = this.footprintOrigin(def, x, y);
    for (let ty = o.ty; ty < o.ty + o.fh; ty++) for (let tx = o.tx; tx < o.tx + o.fw; tx++) {
      const t = this.tileAt(tx, ty); if (t < 0 || this.occupied[ty * this.w + tx]) return false;
      if (def.placement === 'water' ? !PASS.sea[t] : !PASS.land[t] || t === 1) return false;
    }
    if (def.placement === 'pool') return this.pools.some((p) => !p.extractor && Math.abs(p.x - x) < TILE && Math.abs(p.y - y) < TILE);
    return true;
  }
  setOccupied(def, x, y, id) { const o = this.footprintOrigin(def, x, y); for (let ty = o.ty; ty < o.ty + o.fh; ty++) for (let tx = o.tx; tx < o.tx + o.fw; tx++) if (this.inBounds(tx, ty)) this.occupied[ty * this.w + tx] = id; }
}
