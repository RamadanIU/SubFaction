// ЗАГЛУШКА — заменяет агент «Мир». См. CONTRACT.md, раздел TerrainRenderer.
import { TILE } from '../core/constants.js';
const COLORS = ['#1d4e89', '#3a7bbf', '#d9c38a', '#4f7a3a', '#7a5c3a', '#5b5b5b'];
export class TerrainRenderer {
  constructor(map) { this.map = map; }
  draw(ctx, camera) {
    const m = this.map;
    for (let y = 0; y < m.h; y++) for (let x = 0; x < m.w; x++) { ctx.fillStyle = COLORS[m.tiles[y * m.w + x]]; ctx.fillRect(x * TILE, y * TILE, TILE + 0.5, TILE + 0.5); }
    ctx.fillStyle = '#2dd4bf';
    for (const p of m.pools) { ctx.beginPath(); ctx.arc(p.x, p.y, 10, 0, Math.PI * 2); ctx.fill(); }
  }
  drawFog(ctx, camera, game, team) {}
  getMinimapCanvas() { const c = document.createElement('canvas'); c.width = this.map.w; c.height = this.map.h; return c; }
}
