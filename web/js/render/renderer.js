// ЗАГЛУШКА — заменяет агент «Интерфейс». Оркестратор отрисовки кадра.
import { TerrainRenderer } from '../world/terrainRender.js';
import { drawEntity, drawProjectiles, drawEffects } from './sprites.js';
export class Renderer {
  constructor(canvas, game, camera) { this.canvas = canvas; this.ctx = canvas.getContext('2d'); this.game = game; this.camera = camera; this.terrain = new TerrainRenderer(game.map); }
  render() {
    const { ctx, camera, game } = this;
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = '#000'; ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    camera.applyTo(ctx);
    this.terrain.draw(ctx, camera);
    for (const e of game.list) drawEntity(ctx, e, game);
    drawProjectiles(ctx, game); drawEffects(ctx, game);
  }
}
