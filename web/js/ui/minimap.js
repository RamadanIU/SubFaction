// Миникарта: местность, туман, тематические значки юнитов и зданий цветами команд, рамка камеры.
// Тап/клик/ведение — камера; долгое нажатие или ПКМ — приказ движения выделенным.
import { TILE } from '../core/constants.js';
import { vibrate } from './settings.js';
import { getMapIcon, iconSizeFor, iconScale } from './mapIcons.js';

const TERRAIN_COLORS = [[24, 58, 98], [48, 104, 150], [196, 176, 122], [70, 108, 56], [112, 88, 60], [92, 92, 96]];

// Резервная отрисовка карты по тайлам (если getMinimapCanvas недоступен или пуст)
export function renderTilesCanvas(map, maxSide = 256) {
  const c = document.createElement('canvas');
  c.width = map.w; c.height = map.h;
  const g = c.getContext('2d');
  const img = g.createImageData(map.w, map.h);
  const d = img.data;
  for (let i = 0; i < map.w * map.h; i++) {
    const col = TERRAIN_COLORS[map.tiles[i]] || [0, 0, 0];
    d[i * 4] = col[0]; d[i * 4 + 1] = col[1]; d[i * 4 + 2] = col[2]; d[i * 4 + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return c;
}

// Детальная обзорная картинка от TerrainRenderer (≈640 px) используется напрямую; иначе — по тайлам.
export function mapBaseCanvas(map, terrain) {
  try {
    const mc = terrain?.getMinimapCanvas?.();
    if (mc && mc.width > 8) return mc;
  } catch (err) { console.warn('[minimap] getMinimapCanvas', err); }
  return renderTilesCanvas(map);
}

export class Minimap {
  constructor(session, canvas) {
    this.s = session;
    this.game = session.game;
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.base = mapBaseCanvas(this.game.map, session.renderer.terrain);
    this.fogC = document.createElement('canvas');
    this.fogT = 0; this.drawT = 0;
    this.w = 160; this.h = 160; this.dpr = 1;
    this.g = null;
    this._off = [];
    this.attach();
  }

  resize(maxSide, dpr) {
    const m = this.game.map;
    const k = maxSide / Math.max(m.width, m.height);
    this.w = Math.round(m.width * k); this.h = Math.round(m.height * k);
    this.dpr = Math.min(2, dpr);
    this.canvas.width = Math.round(this.w * this.dpr);
    this.canvas.height = Math.round(this.h * this.dpr);
    this.drawT = 0;
    return { w: this.w, h: this.h };
  }

  toWorld(px, py) { const m = this.game.map; return { x: px / this.w * m.width, y: py / this.h * m.height }; }

  attach() {
    const c = this.canvas, np = { passive: false };
    const on = (evt, fn) => { c.addEventListener(evt, fn, np); this._off.push(() => c.removeEventListener(evt, fn, np)); };
    const pos = (e) => { const r = c.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    on('contextmenu', (e) => e.preventDefault());
    on('pointerdown', (e) => {
      e.preventDefault(); e.stopPropagation();
      this.s.audio?.unlock();
      try { c.setPointerCapture(e.pointerId); } catch { /* ignore */ }
      const p = pos(e);
      const w = this.toWorld(p.x, p.y);
      const ctrl = this.s.ctrl;
      if (e.pointerType === 'mouse' && e.button === 2) {
        if (ctrl.mode === 'patrol' && ctrl.patrolPts.length) { ctrl.finishPatrol(); return; }
        ctrl.contextOrder(w.x, w.y, null, e.shiftKey); return;
      }
      if (ctrl.mode) { ctrl.applyMode(w.x, w.y, null, e.shiftKey); return; }
      this.g = { id: e.pointerId, sx: p.x, sy: p.y, moved: false, touch: e.pointerType !== 'mouse' };
      this.s.camera.stopMotion();
      this.s.camera.centerOn(w.x, w.y);
      if (this.g.touch && ctrl.own().length) {
        this.g.timer = setTimeout(() => {
          if (!this.g || this.g.moved) return;
          const ok = ctrl.moveOrder(w.x, w.y);
          if (ok) { vibrate(20); this.s.hud?.toast('Приказ: движение', 'info'); }
          this.g.done = true;
        }, 450);
      }
    });
    on('pointermove', (e) => {
      if (!this.g || e.pointerId !== this.g.id) return;
      e.preventDefault();
      const p = pos(e);
      if (Math.hypot(p.x - this.g.sx, p.y - this.g.sy) > 6) { this.g.moved = true; clearTimeout(this.g.timer); }
      const w = this.toWorld(Math.max(0, Math.min(this.w, p.x)), Math.max(0, Math.min(this.h, p.y)));
      this.s.camera.centerOn(w.x, w.y);
    });
    const end = (e) => { if (this.g && e.pointerId === this.g.id) { clearTimeout(this.g.timer); this.g = null; } };
    on('pointerup', end); on('pointercancel', end);
  }
  detach() { for (const f of this._off) f(); }

  updateFog() {
    const game = this.game, map = game.map;
    if (game.cfg?.fog === false) return false;
    const team = this.s.viewTeam;
    if (team == null) return false; // наблюдатель: без тумана
    // быстрый путь: сырая сетка тумана
    const grid = game.fog?.grid?.(team);
    if (grid && grid.vis && grid.exp) {
      if (game.fog.version === this.fogVer && team === this.fogTeam && this.fogC.width === grid.w) return true;
      this.fogVer = game.fog.version; this.fogTeam = team;
      const fc = this.fogC;
      if (fc.width !== grid.w || fc.height !== grid.h) { fc.width = grid.w; fc.height = grid.h; }
      const g = fc.getContext('2d');
      const img = g.createImageData(grid.w, grid.h);
      const d = img.data, n = grid.w * grid.h;
      for (let i = 0; i < n; i++) {
        const j = i * 4;
        d[j] = 6; d[j + 1] = 9; d[j + 2] = 13;
        d[j + 3] = !grid.exp[i] ? 235 : !grid.vis[i] ? 110 : 0;
      }
      g.putImageData(img, 0, 0);
      return true;
    }
    const gw = Math.min(map.w, 128), gh = Math.min(map.h, 128);
    const fc = this.fogC;
    if (fc.width !== gw || fc.height !== gh) { fc.width = gw; fc.height = gh; }
    const g = fc.getContext('2d');
    const img = g.createImageData(gw, gh);
    const d = img.data;
    const sx = map.width / gw, sy = map.height / gh;
    for (let y = 0; y < gh; y++) {
      const wy = (y + 0.5) * sy;
      for (let x = 0; x < gw; x++) {
        const wx = (x + 0.5) * sx;
        const i = (y * gw + x) * 4;
        let a = 0;
        if (!game.isExplored(team, wx, wy)) a = 235; else if (!game.isVisible(team, wx, wy)) a = 110;
        d[i] = 6; d[i + 1] = 9; d[i + 2] = 13; d[i + 3] = a;
      }
    }
    g.putImageData(img, 0, 0);
    return true;
  }

  render(now) {
    if (now - this.drawT < 66) return; // ~15 к/с
    this.drawT = now;
    const g = this.ctx, game = this.game, map = game.map;
    const W = this.w, H = this.h;
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    g.imageSmoothingEnabled = true;
    g.drawImage(this.base, 0, 0, W, H);
    let fog = game.cfg?.fog !== false && this.s.viewTeam != null;
    if (fog && now - this.fogT > 400) { this.fogT = now; fog = this.updateFog(); }
    const kx = W / map.width, ky = H / map.height;
    // месторождения
    g.fillStyle = '#5eead4';
    for (const p of map.pools || []) { if (!p.extractor) g.fillRect(p.x * kx - 1, p.y * ky - 1, 2, 2); }
    const team = this.s.viewTeam, pid = this.s.ctrl.pid;
    const sel = this.s.ctrl.selection;
    const rend = this.s.renderer;
    // тематические значки: размер от размера мини-карты
    const base = Math.max(5, Math.min(9, Math.max(W, H) / 26)) * iconScale();
    const dpr = this.dpr;
    const blds = [], units = [];
    for (const e of game.list) {
      if (e.dead || e.carriedBy != null) continue;
      if (e.team !== team && !rend.isEntityVisible(e)) continue;
      (e.def?.isBuilding ? blds : units).push(e);
    }
    // сначала здания (под юнитами), потом наземные/морские, сверху авиация
    units.sort((a, b) => (a.def?.layer === 'air') - (b.def?.layer === 'air'));
    for (const list of [blds, units]) {
      for (const e of list) {
        const col = game.players[e.owner]?.color?.main || '#aaaaaa';
        const sz = iconSizeFor(e.def, base) * ((e.built ?? 1) < 1 ? 0.8 : 1);
        const ic = getMapIcon(e.type, col, sz, dpr);
        if ((e.built ?? 1) < 1) g.globalAlpha = 0.55;
        g.drawImage(ic, Math.round((e.x * kx - sz / 2) * dpr) / dpr, Math.round((e.y * ky - sz / 2) * dpr) / dpr, sz, sz);
        g.globalAlpha = 1;
        if (e.owner === pid && sel.has(e.id)) {                       // выделение — кольцо вокруг значка (сам значок не перекрашивается)
          g.strokeStyle = '#4ade80'; g.lineWidth = 1;
          g.beginPath(); g.arc(e.x * kx, e.y * ky, Math.max(3, sz * 0.72), 0, Math.PI * 2); g.stroke();
        }
      }
    }
    // ядерные ракеты в полёте: точка и круг цели
    for (const p of game.projectiles) {
      if (p.dead || p.kind !== 'nuke') continue;
      const pulse = 0.5 + 0.5 * Math.sin(now / 120);
      g.strokeStyle = `rgba(255,70,50,${0.6 + 0.4 * pulse})`; g.lineWidth = 1.5;
      g.beginPath(); g.arc(p.tx * kx, p.ty * ky, Math.max(4, 340 * kx), 0, Math.PI * 2); g.stroke();
      g.fillStyle = '#ffd27a'; g.beginPath(); g.arc(p.x * kx, p.y * ky, 2.2, 0, Math.PI * 2); g.fill();
    }
    if (fog && this.fogC.width) {
      g.imageSmoothingEnabled = true;
      g.drawImage(this.fogC, 0, 0, W, H);
    }
    // события (атаки) — пульс
    const evs = this.s.ctrl.events;
    const tn = performance.now();
    for (const ev of evs) {
      const a = (tn - ev.t) / 3000;
      if (a > 1 || !ev.alert) continue;
      g.strokeStyle = `rgba(255,80,80,${1 - a})`; g.lineWidth = 1.5;
      g.beginPath(); g.arc(ev.x * kx, ev.y * ky, 4 + 10 * ((tn / 600) % 1), 0, Math.PI * 2); g.stroke();
    }
    // рамка камеры
    const b = this.s.camera.bounds();
    g.strokeStyle = 'rgba(255,255,255,0.9)'; g.lineWidth = 1.2;
    g.strokeRect(Math.round(b.x0 * kx) + 0.5, Math.round(b.y0 * ky) + 0.5, Math.round((b.x1 - b.x0) * kx), Math.round((b.y1 - b.y0) * ky));
  }
}
