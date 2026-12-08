// Камера. Владелец: агент «Интерфейс». Мир рисуется в мировых координатах через ctx.setTransform(camera.applyTo(ctx)).
export class Camera {
  constructor() { this.x = 0; this.y = 0; this.zoom = 1; this.viewW = 800; this.viewH = 600; this.dpr = 1; }
  // экран (CSS-пиксели) -> мир
  toWorld(sx, sy) { return { x: this.x + sx / this.zoom, y: this.y + sy / this.zoom }; }
  // мир -> экран (CSS-пиксели)
  toScreen(wx, wy) { return { x: (wx - this.x) * this.zoom, y: (wy - this.y) * this.zoom }; }
  // Видимый прямоугольник мира
  bounds() { return { x0: this.x, y0: this.y, x1: this.x + this.viewW / this.zoom, y1: this.y + this.viewH / this.zoom }; }
  applyTo(ctx) { const z = this.zoom * this.dpr; ctx.setTransform(z, 0, 0, z, -this.x * z, -this.y * z); }
  centerOn(wx, wy) { this.x = wx - this.viewW / this.zoom / 2; this.y = wy - this.viewH / this.zoom / 2; }
}
