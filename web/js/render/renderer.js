// Оркестратор кадра. Владелец: «Интерфейс».
// Порядок (CONTRACT.md «Рендер»): очистка → camera.applyTo → terrain.draw → сущности (sub → sea → ground-здания →
// ground-юниты) → drawProjectiles → air → drawEffects → terrain.drawFog → оверлеи интерфейса.
import { TerrainRenderer } from '../world/terrainRender.js';
import * as Sprites from './sprites.js';
import { TILE } from '../core/constants.js';
import * as Sim from '../sim/index.js';
import * as FogMod from '../world/fog.js';
import { getMapIcon, iconSizeFor, iconScale } from '../ui/mapIcons.js';
import { renderTilesCanvas } from '../ui/minimap.js';

const TAU = Math.PI * 2;
const errOnce = new Set();
function guard(name, fn) {
  try { fn(); } catch (err) {
    if (!errOnce.has(name)) { errOnce.add(name); console.error(`[render:${name}]`, err); }
  }
}

export class Renderer {
  constructor(canvas, game, camera) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.game = game;
    this.camera = camera;
    this.terrain = null;
    guard('terrain-init', () => { this.terrain = new TerrainRenderer(game.map); });
    this.team = game.players[game.localPlayer]?.team ?? null; // null — наблюдатель видит всё
    this.localPlayer = game.localPlayer;
    this.spectator = !game.players[game.localPlayer];
    this.quality = 'high';
    // корзины по слоям (переиспользуются)
    this.b = { sub: [], sea: [], gb: [], gu: [], air: [] };
    this.visible = [];   // видимые сущности кадра (для оверлеев и выбора)
    this.time = 0;
  }

  // ov: состояние интерфейса для оверлеев (см. ui/session.js)
  render(dt = 0, ov = null) {
    const { ctx, camera, game } = this;
    this.time += dt;
    if (ov?.strategic) { guard('strategic', () => this.renderStrategic(ov)); return; }
    const W = this.canvas.width, H = this.canvas.height;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#06090d';
    ctx.fillRect(0, 0, W, H);

    camera.applyTo(ctx);
    // подложка за краями карты
    ctx.fillStyle = '#0b1118';
    ctx.fillRect(0, 0, game.map.width, game.map.height);
    if (this.terrain) guard('terrain', () => this.terrain.draw(ctx, camera));

    this.collect();
    const b = this.b;
    this.drawList(b.sub); this.drawList(b.sea); this.drawList(b.gb); this.drawList(b.gu);
    guard('projectiles', () => Sprites.drawProjectiles?.(ctx, game));
    this.drawList(b.air);
    guard('effects', () => Sprites.drawEffects?.(ctx, game));
    if (game.cfg?.fog !== false && this.team != null && this.terrain?.drawFog && !(ov && ov.revealAll)) {
      guard('fog', () => this.terrain.drawFog(ctx, camera, game, this.team));
    }
    // map border
    ctx.strokeStyle = 'rgba(160,190,230,0.25)'; ctx.lineWidth = 2 / camera.zoom;
    ctx.strokeRect(0, 0, game.map.width, game.map.height);

    if (ov) guard('overlays', () => this.drawOverlays(ov));
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  }

  // ---------------- стратегический обзор (максимальное отдаление) ----------------
  // Вся карта как на мини-карте: обзорная подложка, туман, значки вместо спрайтов; поверх — оверлеи приказов.
  renderStrategic(ov) {
    const { ctx, camera, game } = this;
    const map = game.map;
    const W = this.canvas.width, H = this.canvas.height;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#05080c';
    ctx.fillRect(0, 0, W, H);
    camera.applyTo(ctx);
    if (!this._overview) {
      try { this._overview = this.terrain?.getMinimapCanvas?.(); } catch { this._overview = null; }
      if (!this._overview || this._overview.width < 8) this._overview = renderTilesCanvas(map);
    }
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this._overview, 0, 0, map.width, map.height);
    // координатная сетка
    const z = camera.zoom, px = 1 / z;
    ctx.strokeStyle = 'rgba(180,210,255,0.07)'; ctx.lineWidth = px;
    ctx.beginPath();
    for (let x = 400; x < map.width; x += 400) { ctx.moveTo(x, 0); ctx.lineTo(x, map.height); }
    for (let y = 400; y < map.height; y += 400) { ctx.moveTo(0, y); ctx.lineTo(map.width, y); }
    ctx.stroke();
    // свободные месторождения
    ctx.fillStyle = '#5eead4';
    for (const p of map.pools || []) if (!p.extractor) { ctx.beginPath(); ctx.arc(p.x, p.y, 3.2 * px, 0, TAU); ctx.fill(); }
    // эффекты (взрывы, ядерные вспышки) — в мировом масштабе
    guard('effects', () => Sprites.drawEffects?.(ctx, game));
    // туман войны (сетка с мини-карты)
    if (ov.fogCanvas && game.cfg?.fog !== false && this.team != null && !ov.revealAll) {
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(ov.fogCanvas, 0, 0, map.width, map.height);
    }
    ctx.strokeStyle = 'rgba(160,190,230,0.35)'; ctx.lineWidth = 2 * px;
    ctx.strokeRect(0, 0, map.width, map.height);

    // значки сущностей — в экранных координатах (чёткие при любом масштабе)
    const dpr = camera.dpr;
    const vis = this.visible; vis.length = 0;
    const blds = [], units = [], air = [];
    for (const e of game.list) {
      if (!this.isEntityVisible(e)) continue;
      vis.push(e);
      if (e.def?.isBuilding) blds.push(e); else if (e.def?.layer === 'air') air.push(e); else units.push(e);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const base = Math.max(11, Math.min(18, Math.min(camera.viewW, camera.viewH) / 48)) * iconScale();
    const sel = ov.selection;
    for (const list of [blds, units, air]) {
      for (const e of list) {
        const s = camera.toScreen(e.x, e.y);
        if (s.x < -30 || s.y < -30 || s.x > camera.viewW + 30 || s.y > camera.viewH + 30) continue;
        const col = game.players[e.owner]?.color?.main || '#aaaaaa';
        const selected = sel?.has(e.id);
        const sz = iconSizeFor(e.def, base) * ((e.built ?? 1) < 1 ? 0.85 : 1);
        const ic = getMapIcon(e.type, col, sz, dpr);
        ctx.globalAlpha = (e.built ?? 1) < 1 ? 0.55 : 1;
        ctx.drawImage(ic, Math.round((s.x - sz / 2) * dpr) / dpr, Math.round((s.y - sz / 2) * dpr) / dpr, sz, sz);   // по пикселям — чёткие края
        if (selected) {
          ctx.globalAlpha = 1;
          ctx.strokeStyle = e.owner === this.localPlayer ? '#4ade80' : '#f87171'; ctx.lineWidth = 1.5;
          ctx.beginPath(); ctx.arc(s.x, s.y, sz * 0.72, 0, TAU); ctx.stroke();
        }
        // повреждённые — маленькая полоса здоровья
        const hp = Math.max(0, e.hp) / (e.def?.hp || 1);
        if (hp < 0.6 && (e.built ?? 1) >= 1) {
          ctx.globalAlpha = 1;
          ctx.fillStyle = 'rgba(0,0,0,0.7)'; ctx.fillRect(s.x - sz / 2, s.y + sz / 2 + 1, sz, 2.5);
          ctx.fillStyle = hp > 0.3 ? '#facc15' : '#f87171'; ctx.fillRect(s.x - sz / 2, s.y + sz / 2 + 1, sz * hp, 2.5);
        }
      }
    }
    ctx.globalAlpha = 1;
    // стратегические ракеты и их цели
    camera.applyTo(ctx);
    guard('projectiles', () => Sprites.drawProjectiles?.(ctx, game));
    // события-атаки — пульсирующие круги
    const now = performance.now();
    for (const ev of ov.events || []) {
      const a = (now - ev.t) / 3000;
      if (a > 1 || !ev.alert) continue;
      ctx.strokeStyle = `rgba(255,80,80,${1 - a})`; ctx.lineWidth = 2 * px;
      ctx.beginPath(); ctx.arc(ev.x, ev.y, (18 + 40 * ((now / 600) % 1)) * px, 0, TAU); ctx.stroke();
    }
    // оверлеи приказов/выделения/маршрутов (без полос HP — их заменяют значки)
    this.visible = [];
    guard('overlays', () => this.drawOverlays({ ...ov, hpMode: 'never', hoverId: null }));
    this.visible = vis;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  }

  /** Чьими глазами смотреть (наблюдатель): номер команды или null — всё видно. */
  setView(team) { this.team = team ?? null; }

  isEntityVisible(e) {
    if (e.dead || e.carriedBy != null) return false;
    if (this.team == null) return true;
    const game = this.game;
    if (e.team === this.team) return true;
    // Сначала правило симуляции (то же, по которому стреляют: учитывает сонар/радар), затем мир.
    if (typeof Sim.isEntityVisible === 'function') {
      try { return !!Sim.isEntityVisible(game, this.team, e); } catch { /* запасной путь ниже */ }
    }
    if (typeof FogMod.isEntityVisibleTo === 'function') {
      try { return !!FogMod.isEntityVisibleTo(game, e, this.team); } catch { /* запасной путь ниже */ }
    }
    if (!game.isVisible(this.team, e.x, e.y)) return false;
    if (e.def?.stealth) {
      if (e.detected != null) return !!e.detected;
      const near = game.query(e.x, e.y, 110, (o) => o.team === this.team && !o.def.isBuilding);
      return near.length > 0;
    }
    return true;
  }

  collect() {
    const b = this.b, cam = this.camera;
    b.sub.length = b.sea.length = b.gb.length = b.gu.length = b.air.length = 0;
    const vis = this.visible; vis.length = 0;
    const bd = cam.bounds(), m = 90;
    for (const e of this.game.list) {
      if (e.x < bd.x0 - m || e.x > bd.x1 + m || e.y < bd.y0 - m || e.y > bd.y1 + m) continue;
      if (!this.isEntityVisible(e)) continue;
      vis.push(e);
      const L = e.def?.layer;
      if (L === 'air') b.air.push(e);
      else if (L === 'sub') b.sub.push(e);
      else if (L === 'sea') b.sea.push(e);
      else if (e.def?.isBuilding) b.gb.push(e);
      else b.gu.push(e);
    }
  }

  drawList(list) {
    const ctx = this.ctx, game = this.game;
    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      try { Sprites.drawEntity(ctx, e, game); }
      catch (err) {
        if (!errOnce.has('entity:' + e.type)) { errOnce.add('entity:' + e.type); console.error('[render:drawEntity]', e.type, err); }
        ctx.fillStyle = game.players[e.owner]?.color?.main || '#888';
        ctx.beginPath(); ctx.arc(e.x, e.y, e.def?.radius || 8, 0, TAU); ctx.fill();
      }
    }
  }

  // ---------------- оверлеи ----------------
  drawOverlays(ov) {
    const ctx = this.ctx, cam = this.camera, game = this.game, z = cam.zoom;
    const sel = ov.selection;
    const t = this.time;
    const px = 1 / z; // один экранный пиксель в мировых единицах

    // Свободные месторождения при постройке экстрактора
    if (ov.placement?.def?.placement === 'pool') {
      ctx.lineWidth = 2 * px;
      for (const p of game.map.pools || []) {
        if (p.extractor) continue;
        const pulse = 0.5 + 0.5 * Math.sin(t * 4);
        ctx.strokeStyle = `rgba(80,240,200,${0.45 + pulse * 0.4})`;
        ctx.beginPath(); ctx.arc(p.x, p.y, TILE * 1.1 + pulse * 3, 0, TAU); ctx.stroke();
      }
    }

    // Пути/цели/точки сбора выделенных своих
    const selEnts = [];
    if (sel && sel.size) for (const id of sel) { const e = game.get(id); if (e) selEnts.push(e); }
    ctx.lineWidth = 1.5 * px;
    for (const e of selEnts) {
      if (e.owner !== this.localPlayer) continue;
      if (e.rally && e.def?.isBuilding) {
        ctx.setLineDash([6 * px, 5 * px]);
        ctx.strokeStyle = 'rgba(120,200,255,0.7)';
        ctx.beginPath(); ctx.moveTo(e.x, e.y); ctx.lineTo(e.rally.x, e.rally.y); ctx.stroke();
        ctx.setLineDash([]);
        this.flag(e.rally.x, e.rally.y, '#60a5fa', px);
      }
      const orders = e.orders;
      if (orders?.length) {
        let lx = e.x, ly = e.y;
        ctx.setLineDash([5 * px, 5 * px]);
        for (let i = 0; i < orders.length && i < 12; i++) {
          const o = orders[i];
          let ox = o.x, oy = o.y;
          if ((ox == null || oy == null) && o.target != null) { const tg = game.get(o.target); if (tg && this.isEntityVisible(tg)) { ox = tg.x; oy = tg.y; } }
          if (ox == null || oy == null) continue;
          const col = orderColor(o);
          ctx.strokeStyle = col.line;
          ctx.beginPath(); ctx.moveTo(lx, ly); ctx.lineTo(ox, oy); ctx.stroke();
          ctx.fillStyle = col.dot;
          ctx.beginPath(); ctx.arc(ox, oy, 3 * px, 0, TAU); ctx.fill();
          if (o.type === 'patrol' && o.pts?.length > 1) {
            // замкнутый маршрут патруля
            ctx.beginPath();
            for (let k = 0; k <= o.pts.length; k++) {
              const q = o.pts[(o.i + k) % o.pts.length];
              if (k === 0) ctx.moveTo(q.x, q.y); else ctx.lineTo(q.x, q.y);
            }
            ctx.stroke();
            for (const q of o.pts) { ctx.beginPath(); ctx.arc(q.x, q.y, 2.5 * px, 0, TAU); ctx.fill(); }
          }
          lx = ox; ly = oy;
        }
        ctx.setLineDash([]);
      }
      if (e.target != null && !e.def?.isBuilding) {
        const tg = game.get(e.target);
        if (tg && tg.team !== this.team && this.isEntityVisible(tg)) {
          ctx.strokeStyle = 'rgba(255,90,90,0.45)';
          ctx.beginPath(); ctx.moveTo(e.x, e.y); ctx.lineTo(tg.x, tg.y); ctx.stroke();
        }
      }
    }

    // Кольца выделения
    for (const e of selEnts) {
      if (!this.isEntityVisible(e)) continue;
      const own = e.owner === this.localPlayer;
      const enemy = game.areEnemies(this.localPlayer, e.owner);
      const col = this.spectator ? (game.players[e.owner]?.color?.main || '#e5e7eb') : own ? '#4ade80' : enemy ? '#f87171' : '#facc15';
      if (e.def?.isBuilding) this.brackets(e, col, px);
      else this.ring(e, col, px);
    }
    // Наведение
    if (ov.hoverId != null && !(sel && sel.has(ov.hoverId))) {
      const h = game.get(ov.hoverId);
      if (h && this.isEntityVisible(h)) {
        ctx.globalAlpha = 0.55;
        const enemy = game.areEnemies(this.localPlayer, h.owner);
        if (h.def?.isBuilding) this.brackets(h, enemy ? '#f87171' : '#e5e7eb', px);
        else this.ring(h, enemy ? '#f87171' : '#e5e7eb', px);
        ctx.globalAlpha = 1;
      }
    }

    // Маршрут патруля, который ставит игрок
    if (ov.patrolPts) this.drawPatrolPreview(ov, selEnts, px);
    // Прицел ядерного удара
    if (ov.mode === 'nuke' && ov.cursor) this.drawNukeAim(ov.cursor.x, ov.cursor.y, ov.nukeRadius, px);

    // План строительства: здания в очереди строителей (ещё не начатые)
    if (ov.plans?.length) this.drawPlans(ov.plans, px, !!ov.planFocus);

    // Призрак здания
    if (ov.placement) this.drawGhost(ov.placement, px);

    // Маркеры приказов
    if (ov.markers?.length) {
      const now = performance.now();
      for (const m of ov.markers) {
        const a = (now - m.t0) / 650;
        if (a >= 1) continue;
        const col = m.kind === 'attack' ? '255,80,80' : m.kind === 'patrol' ? '190,150,255' : m.kind === 'amove' ? '255,170,60' : m.kind === 'rally' ? '96,165,250' : m.kind === 'assist' ? '250,204,21' : '74,222,128';
        ctx.strokeStyle = `rgba(${col},${1 - a})`;
        ctx.lineWidth = 2 * px;
        const r = (16 - 10 * a) * px;
        ctx.beginPath(); ctx.arc(m.x, m.y, r, 0, TAU); ctx.stroke();
        ctx.beginPath(); ctx.arc(m.x, m.y, r * 0.35, 0, TAU); ctx.stroke();
      }
    }

    // Экранные элементы: полосы HP и прогресса
    const dpr = cam.dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const mode = ov.hpMode || 'damaged';
    for (const e of this.visible) {
      const selected = sel?.has(e.id);
      const hpMax = e.maxHp || e.def?.hp || 1;
      const hp = Math.max(0, e.hp) / hpMax;
      const own = this.spectator || e.owner === this.localPlayer;
      const building = (e.built ?? 1) < 1;
      const show = selected || e.id === ov.hoverId || mode === 'always' || (mode === 'damaged' && hp < 0.999) || (own && (building || e.upgrading || e.queue?.length));
      if (!show) continue;
      const s = cam.toScreen(e.x, e.y);
      const r = (e.def?.radius || 10) * z;
      const w = Math.max(22, Math.min(80, r * 1.8));
      let y = s.y - r - 9;
      if (s.x < -50 || s.y < -50 || s.x > cam.viewW + 50 || s.y > cam.viewH + 50) continue;
      if (!building || hp < 0.999 || selected) {
        this.bar(s.x - w / 2, y, w, 4, hp, hp > 0.6 ? '#4ade80' : hp > 0.3 ? '#facc15' : '#f87171');
        y += 5;
      }
      if (own && building) { this.bar(s.x - w / 2, y, w, 3, e.built, '#60a5fa'); y += 4; }
      if (own && e.upgrading) { this.bar(s.x - w / 2, y, w, 3, e.upgrading.progress || 0, '#a78bfa'); y += 4; }
      if (own && e.queue?.length && (e.built ?? 1) >= 1) {
        const q = e.queue[0];
        this.bar(s.x - w / 2, y, w, 3, q.progress || 0, '#ffb648');
        if (e.queue.length > 1) {
          ctx.font = '700 10px system-ui, sans-serif'; ctx.fillStyle = '#ffe2b8'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
          ctx.fillText('×' + e.queue.length, s.x + w / 2 + 3, y + 1.5);
        }
      }
      if (e.cargo?.length && own) {
        ctx.font = '700 10px system-ui, sans-serif'; ctx.fillStyle = '#c7f9cc'; ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
        ctx.fillText('⬢' + e.cargo.length, s.x, s.y - r - 12);
      }
    }

    // Рамка выделения (экранные координаты)
    if (ov.box) {
      const bx = Math.min(ov.box.x0, ov.box.x1), by = Math.min(ov.box.y0, ov.box.y1);
      const bw = Math.abs(ov.box.x1 - ov.box.x0), bh = Math.abs(ov.box.y1 - ov.box.y0);
      ctx.fillStyle = 'rgba(74,222,128,0.10)'; ctx.fillRect(bx, by, bw, bh);
      ctx.strokeStyle = 'rgba(134,239,172,0.9)'; ctx.lineWidth = 1.5; ctx.setLineDash([6, 4]);
      ctx.strokeRect(bx + 0.5, by + 0.5, bw, bh); ctx.setLineDash([]);
    }
  }

  drawPatrolPreview(ov, selEnts, px) {
    const ctx = this.ctx, pts = ov.patrolPts;
    let cx = 0, cy = 0, n = 0;
    for (const e of selEnts) if (e.owner === this.localPlayer && !e.def?.isBuilding) { cx += e.x; cy += e.y; n++; }
    if (!n && !pts.length) return;
    const route = n ? [{ x: cx / n, y: cy / n }, ...pts] : [...pts];
    const t = this.time;
    ctx.save();
    ctx.lineWidth = 2.2 * px;
    ctx.setLineDash([9 * px, 6 * px]);
    ctx.lineDashOffset = -t * 30 * px;
    ctx.strokeStyle = 'rgba(190,150,255,0.95)';
    ctx.beginPath();
    route.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)));
    if (ov.cursor) ctx.lineTo(ov.cursor.x, ov.cursor.y);
    ctx.stroke();
    // замыкание маршрута (возврат к началу)
    if (route.length > 1) {
      ctx.strokeStyle = 'rgba(190,150,255,0.4)';
      ctx.beginPath();
      const last = ov.cursor || route[route.length - 1];
      ctx.moveTo(last.x, last.y); ctx.lineTo(route[0].x, route[0].y); ctx.stroke();
    }
    ctx.setLineDash([]);
    // точки с номерами
    ctx.font = `800 ${11 * px}px system-ui, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    pts.forEach((q, i) => {
      const r = 8 * px;
      ctx.fillStyle = 'rgba(30,18,52,0.9)';
      ctx.beginPath(); ctx.arc(q.x, q.y, r, 0, TAU); ctx.fill();
      ctx.strokeStyle = i === 0 && pts.length >= 2 ? `rgba(255,255,255,${0.6 + 0.4 * Math.sin(t * 6)})` : 'rgba(190,150,255,1)';
      ctx.lineWidth = 2 * px; ctx.stroke();
      ctx.fillStyle = '#e9ddff'; ctx.fillText(String(i + 1), q.x, q.y + 0.5 * px);
    });
    ctx.restore();
  }

  drawNukeAim(x, y, R, px) {
    const ctx = this.ctx, t = this.time;
    ctx.save();
    ctx.fillStyle = 'rgba(255,60,40,0.10)';
    ctx.beginPath(); ctx.arc(x, y, R, 0, TAU); ctx.fill();
    ctx.strokeStyle = `rgba(255,80,60,${0.65 + 0.3 * Math.sin(t * 8)})`;
    ctx.lineWidth = 2.5 * px; ctx.setLineDash([12 * px, 8 * px]); ctx.lineDashOffset = t * 40 * px;
    ctx.beginPath(); ctx.arc(x, y, R, 0, TAU); ctx.stroke();
    ctx.setLineDash([]);
    ctx.strokeStyle = 'rgba(255,200,180,0.9)'; ctx.lineWidth = 1.5 * px;
    ctx.beginPath(); ctx.arc(x, y, R * 0.56, 0, TAU); ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x - R * 0.2, y); ctx.lineTo(x + R * 0.2, y); ctx.moveTo(x, y - R * 0.2); ctx.lineTo(x, y + R * 0.2);
    ctx.stroke();
    ctx.restore();
  }

  bar(x, y, w, h, p, col) {
    const ctx = this.ctx;
    ctx.fillStyle = 'rgba(0,0,0,0.65)';
    ctx.fillRect(x - 1, y - 1, w + 2, h + 2);
    ctx.fillStyle = col;
    ctx.fillRect(x, y, Math.max(0, Math.min(1, p)) * w, h);
  }

  ring(e, col, px) {
    const ctx = this.ctx;
    const r = (e.def?.radius || 10) + 4;
    ctx.strokeStyle = col; ctx.lineWidth = 2 * px;
    // четыре дуги — «уголки» кольца
    for (let i = 0; i < 4; i++) {
      const a = i * Math.PI / 2 + Math.PI / 4;
      ctx.beginPath(); ctx.arc(e.x, e.y, r, a - 0.5, a + 0.5); ctx.stroke();
    }
    ctx.globalAlpha *= 0.25;
    ctx.beginPath(); ctx.arc(e.x, e.y, r, 0, TAU); ctx.stroke();
    ctx.globalAlpha /= 0.25;
  }

  brackets(e, col, px) {
    const ctx = this.ctx;
    const fw = e.def?.footprint?.[0], fh = e.def?.footprint?.[1];
    const hw = fw ? fw * TILE / 2 + 3 : (e.def?.radius || 16) + 4;
    const hh = fh ? fh * TILE / 2 + 3 : (e.def?.radius || 16) + 4;
    const l = Math.min(hw, hh) * 0.45;
    ctx.strokeStyle = col; ctx.lineWidth = 2.2 * px;
    ctx.beginPath();
    for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const cx = e.x + sx * hw, cy = e.y + sy * hh;
      ctx.moveTo(cx - sx * l, cy); ctx.lineTo(cx, cy); ctx.lineTo(cx, cy - sy * l);
    }
    ctx.stroke();
  }

  flag(x, y, col, px) {
    const ctx = this.ctx;
    ctx.strokeStyle = '#e5e7eb'; ctx.lineWidth = 1.5 * px;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y - 16 * px); ctx.stroke();
    ctx.fillStyle = col;
    ctx.beginPath(); ctx.moveTo(x, y - 16 * px); ctx.lineTo(x + 10 * px, y - 12.5 * px); ctx.lineTo(x, y - 9 * px); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.ellipse(x, y, 4 * px, 2 * px, 0, 0, TAU); ctx.stroke();
  }

  drawPlans(plans, px, focus) {
    const ctx = this.ctx, game = this.game;
    const t = this.time;
    for (const p of plans) {
      const def = p.def;
      const fw = def.footprint?.[0] || 2, fh = def.footprint?.[1] || 2;
      const w = fw * TILE, h = fh * TILE, x0 = p.x - w / 2, y0 = p.y - h / 2;
      ctx.save();
      ctx.globalAlpha = focus ? 0.38 : 0.2;
      const fake = {
        id: -1, type: p.key, def, owner: this.localPlayer, team: this.team, x: p.x, y: p.y,
        angle: Math.PI / 2, turrets: (def.weapons || []).map(() => Math.PI / 2), hp: def.hp, built: 1, dead: false,
        orders: [], queue: [], cargo: [], cooldowns: [], ghost: true,
      };
      try { Sprites.drawEntity(ctx, fake, game); } catch { /* без спрайта */ }
      ctx.restore();
      const a = focus ? 0.75 + 0.2 * Math.sin(t * 3) : 0.35;
      ctx.fillStyle = `rgba(250,204,21,${focus ? 0.1 : 0.05})`;
      ctx.fillRect(x0, y0, w, h);
      ctx.setLineDash([6 * px, 4 * px]);
      ctx.strokeStyle = `rgba(250,204,21,${a})`; ctx.lineWidth = 1.6 * px;
      ctx.strokeRect(x0, y0, w, h);
      ctx.setLineDash([]);
      if (focus) {
        // номер в очереди строителя
        const r = 8 * px, cx = x0 + r + 2 * px, cy = y0 + r + 2 * px;
        ctx.fillStyle = 'rgba(20,24,30,0.85)';
        ctx.beginPath(); ctx.arc(cx, cy, r, 0, TAU); ctx.fill();
        ctx.strokeStyle = 'rgba(250,204,21,0.9)'; ctx.lineWidth = 1.2 * px; ctx.stroke();
        ctx.fillStyle = '#fde68a'; ctx.font = `800 ${10 * px}px system-ui, sans-serif`;
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(String(p.n), cx, cy + 0.5 * px);
      }
    }
  }

  drawGhost(pl, px) {
    const ctx = this.ctx, game = this.game;
    const def = pl.def;
    const fw = def.footprint?.[0] || 2, fh = def.footprint?.[1] || 2;
    const w = fw * TILE, h = fh * TILE;
    const x0 = pl.x - w / 2, y0 = pl.y - h / 2;
    const okCol = pl.valid ? '74,222,128' : '248,113,113';
    // радиус оружия
    const range = Math.max(0, ...(def.weapons || []).map((wp) => wp.range || 0));
    if (range > 0) {
      ctx.setLineDash([8 * px, 6 * px]);
      ctx.strokeStyle = `rgba(${okCol},0.5)`; ctx.lineWidth = 1.5 * px;
      ctx.beginPath(); ctx.arc(pl.x, pl.y, range, 0, TAU); ctx.stroke();
      ctx.setLineDash([]);
    }
    // спрайт-призрак
    ctx.save();
    ctx.globalAlpha = 0.55;
    const fake = {
      id: -1, type: pl.key, def, owner: this.localPlayer, team: this.team, x: pl.x, y: pl.y,
      angle: Math.PI / 2, turrets: (def.weapons || []).map(() => Math.PI / 2), hp: def.hp, built: 1, dead: false,
      orders: [], queue: [], cargo: [], cooldowns: [], ghost: true,
    };
    try { Sprites.drawEntity(ctx, fake, game); } catch { /* призрак без спрайта */ }
    ctx.restore();
    // клетки
    ctx.fillStyle = `rgba(${okCol},0.22)`;
    ctx.fillRect(x0, y0, w, h);
    ctx.strokeStyle = `rgba(${okCol},0.35)`; ctx.lineWidth = 1 * px;
    ctx.beginPath();
    for (let i = 1; i < fw; i++) { ctx.moveTo(x0 + i * TILE, y0); ctx.lineTo(x0 + i * TILE, y0 + h); }
    for (let j = 1; j < fh; j++) { ctx.moveTo(x0, y0 + j * TILE); ctx.lineTo(x0 + w, y0 + j * TILE); }
    ctx.stroke();
    ctx.strokeStyle = `rgba(${okCol},0.95)`; ctx.lineWidth = 2 * px;
    ctx.strokeRect(x0, y0, w, h);
  }
}

function orderColor(o) {
  const t = o.type;
  if (t === 'attack' || o.attackMove || t === 'attackMove') return { line: 'rgba(255,110,90,0.55)', dot: '#ff6b5b' };
  if (t === 'patrol') return { line: 'rgba(180,140,255,0.55)', dot: '#b48cff' };
  if (t === 'build' || t === 'assist' || t === 'repair') return { line: 'rgba(250,204,21,0.55)', dot: '#facc15' };
  return { line: 'rgba(110,231,160,0.55)', dot: '#6ee7a0' };
}
