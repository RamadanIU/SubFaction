// Оркестратор кадра. Владелец: «Интерфейс».
// Порядок (CONTRACT.md «Рендер»): очистка → camera.applyTo → terrain.draw → сущности (sub → sea → ground-здания →
// ground-юниты) → drawProjectiles → air → drawEffects → terrain.drawFog → оверлеи интерфейса.
import { TerrainRenderer } from '../world/terrainRender.js';
import * as Sprites from './sprites.js';
import { TILE } from '../core/constants.js';
import * as Sim from '../sim/index.js';
import * as FogMod from '../world/fog.js';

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
          if (o.type === 'patrol' && o.from) { ctx.beginPath(); ctx.moveTo(ox, oy); ctx.lineTo(o.from.x, o.from.y); ctx.stroke(); }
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
        const col = m.kind === 'attack' ? '255,80,80' : m.kind === 'amove' ? '255,170,60' : m.kind === 'rally' ? '96,165,250' : m.kind === 'assist' ? '250,204,21' : '74,222,128';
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
