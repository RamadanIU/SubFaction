// Камера. Владелец: «Интерфейс».
// Мир рисуется в мировых координатах после camera.applyTo(ctx).
// Поля по контракту: x, y (левый верхний угол вида в мире), zoom, viewW, viewH (CSS-пиксели), dpr.
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

export class Camera {
  constructor() {
    this.x = 0; this.y = 0; this.zoom = 1;
    this.viewW = 800; this.viewH = 600; this.dpr = 1;
    this.worldW = 0; this.worldH = 0;         // 0 — без ограничений
    this.minZoom = 0.3; this.maxZoom = 2.6;
    this.margin = { l: 0, t: 0, r: 0, b: 0 };   // экранные поля, перекрытые HUD (можно смотреть за край)
    // плавность
    this._zt = null;            // целевой зум
    this._za = null;            // якорь зума (экранная точка)
    this._fly = null;           // {x, y} — плавный перелёт центра
    this.vx = 0; this.vy = 0;   // инерция (мировые px/с)
    this.shake = 0;
  }

  // экран (CSS-пиксели) -> мир
  toWorld(sx, sy) { return { x: this.x + sx / this.zoom, y: this.y + sy / this.zoom }; }
  // мир -> экран (CSS-пиксели)
  toScreen(wx, wy) { return { x: (wx - this.x) * this.zoom, y: (wy - this.y) * this.zoom }; }
  // Видимый прямоугольник мира
  bounds() { return { x0: this.x, y0: this.y, x1: this.x + this.viewW / this.zoom, y1: this.y + this.viewH / this.zoom }; }
  applyTo(ctx) {
    const z = this.zoom * this.dpr;
    let ox = 0, oy = 0;
    if (this.shake > 0.05) { ox = (Math.random() - 0.5) * this.shake; oy = (Math.random() - 0.5) * this.shake; }
    ctx.setTransform(z, 0, 0, z, (-this.x + ox) * z, (-this.y + oy) * z);
  }
  // «Визуальный» центр — середина области, не перекрытой HUD (margin)
  _cx() { const m = this.margin; return (m.l + (this.viewW - m.l - m.r) / 2) / this.zoom; }
  _cy() { const m = this.margin; return (m.t + (this.viewH - m.t - m.b) / 2) / this.zoom; }
  get centerX() { return this.x + this._cx(); }
  get centerY() { return this.y + this._cy(); }
  centerOn(wx, wy) {
    this.x = wx - this._cx(); this.y = wy - this._cy();
    this._fly = null; this.clamp();
  }

  setWorld(w, h) { this.worldW = w; this.worldH = h; this.updateZoomLimits(); this.clamp(); }
  setView(w, h, dpr) {
    const cx = this.centerX, cy = this.centerY;
    this.viewW = w; this.viewH = h; this.dpr = dpr;
    this.updateZoomLimits();
    this.zoom = clamp(this.zoom, this.minZoom, this.maxZoom);
    this.centerOn(cx, cy);
  }
  updateZoomLimits() {
    const small = Math.min(this.viewW, this.viewH);
    // на маленьких экранах можно приблизить сильнее, но и отдалить до обзора всей карты
    this.maxZoom = small < 500 ? 2.2 : 2.6;
    if (this.worldW > 0) {
      // максимальное отдаление — вся карта на экране (стратегический обзор)
      const fit = Math.min(this.viewW / this.worldW, this.viewH / this.worldH);
      this.minZoom = clamp(fit * 0.96, 0.04, 0.6);
    } else this.minZoom = 0.3;
  }

  // Ограничение по краям карты: позволяем заглянуть за край на ширину HUD-полей
  clamp() {
    if (!(this.worldW > 0)) return;
    const vw = this.viewW / this.zoom, vh = this.viewH / this.zoom;
    const m = this.margin, z = this.zoom;
    const minX = -m.l / z - 40 / z, maxX = this.worldW - vw + m.r / z + 40 / z;
    const minY = -m.t / z - 40 / z, maxY = this.worldH - vh + m.b / z + 40 / z;
    // карта целиком помещается в видимой (не перекрытой HUD) области по оси — центрируем
    const fitX = (this.viewW - m.l - m.r) / z >= this.worldW, fitY = (this.viewH - m.t - m.b) / z >= this.worldH;
    this.x = fitX ? this.worldW / 2 - this._cx() : minX > maxX ? (this.worldW - vw) / 2 : clamp(this.x, minX, maxX);
    this.y = fitY ? this.worldH / 2 - this._cy() : minY > maxY ? (this.worldH - vh) / 2 : clamp(this.y, minY, maxY);
  }

  // Прокрутка на экранные пиксели
  panBy(dsx, dsy) { this.x += dsx / this.zoom; this.y += dsy / this.zoom; this._fly = null; this.clamp(); }

  // Мгновенный зум с сохранением точки (sx, sy) под курсором
  setZoomAt(z, sx, sy) {
    z = clamp(z, this.minZoom, this.maxZoom);
    const w = this.toWorld(sx, sy);
    this.zoom = z;
    this.x = w.x - sx / z; this.y = w.y - sy / z;
    this.clamp();
  }
  // Плавный зум (колесо): копим цель
  zoomAt(factor, sx, sy) {
    const base = this._zt ?? this.zoom;
    this._zt = clamp(base * factor, this.minZoom, this.maxZoom);
    this._za = { x: sx, y: sy };
  }
  flyTo(wx, wy) { this._fly = { x: wx, y: wy }; this.vx = this.vy = 0; }
  /** Плавно приблизить, удерживая мировую точку под пальцем/курсором (выход из стратегического обзора). */
  zoomTo(z, wx, wy) {
    const s = this.toScreen(wx, wy);
    this._zt = clamp(z, this.minZoom, this.maxZoom);
    this._za = { x: s.x, y: s.y };
    this._fly = null;
    this.vx = this.vy = 0;
  }
  /** Порог стратегического обзора (максимальное отдаление). */
  get strategicZoom() { return Math.max(this.minZoom * 1.04, 0.15); }
  stopMotion() { this.vx = this.vy = 0; this._fly = null; }
  fling(vxScreen, vyScreen) { this.vx = -vxScreen / this.zoom; this.vy = -vyScreen / this.zoom; }

  update(dt) {
    if (this._zt != null) {
      const k = 1 - Math.exp(-dt * 14);
      const nz = this.zoom + (this._zt - this.zoom) * k;
      const a = this._za || { x: this.viewW / 2, y: this.viewH / 2 };
      this.setZoomAt(nz, a.x, a.y);
      if (Math.abs(this._zt - this.zoom) < 0.001) { this.setZoomAt(this._zt, a.x, a.y); this._zt = null; }
    }
    if (this._fly) {
      const k = 1 - Math.exp(-dt * 7);
      const cx = this.centerX, cy = this.centerY;
      const nx = cx + (this._fly.x - cx) * k, ny = cy + (this._fly.y - cy) * k;
      this.x = nx - this._cx(); this.y = ny - this._cy();
      const px = this.x, py = this.y;
      this.clamp();
      if ((Math.abs(this._fly.x - nx) < 1 && Math.abs(this._fly.y - ny) < 1) || px !== this.x || py !== this.y) this._fly = null;
    }
    if (this.vx || this.vy) {
      this.x += this.vx * dt; this.y += this.vy * dt;
      const f = Math.exp(-dt * 4.5);
      this.vx *= f; this.vy *= f;
      if (Math.hypot(this.vx, this.vy) * this.zoom < 8) this.vx = this.vy = 0;
      this.clamp();
    }
    if (this.shake > 0) this.shake = Math.max(0, this.shake - dt * 30);
  }
}
