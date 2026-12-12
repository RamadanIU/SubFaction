// Просмотр реплея: вся карта целиком (максимальное отдаление), юниты — значки стратегического обзора,
// скорость ×4 по умолчанию (×2/×4/×8), без управления камерой. Владелец: «Интерфейс».
// Нагрузка минимальная: симуляция не запускается; подложка карты кешируется в одном canvas под размер экрана,
// значки берутся из кеша getMapIcon, кадр рисуется не чаще 30 раз в секунду и не рисуется вовсе на паузе.
import { UNITS } from '../data/units.js';
import { DT } from '../core/constants.js';
import { getMapIcon, iconSizeFor, iconScale } from './mapIcons.js';
import { settings, qualityDpr } from './settings.js';
import { fmtTime } from './unitInfo.js';
import { F_BUILDING, F_AIR, F_BUILDING_UP, EV_BUILDING, tilesHash, replayToBlob, exportName, REPLAY_EXT } from './replay.js';
import { createMap } from '../world/maps.js';
import { TerrainRenderer } from '../world/terrainRender.js';
import { downloadBlob } from './exports.js';

export const REPLAY_SPEEDS = [2, 4, 8];
const TAU = Math.PI * 2;
const MIN_FRAME_MS = 1000 / 30;      // не чаще 30 кадров/с
const FLASH_TICKS = 75;              // вспышка гибели живёт 2.5 с игрового времени
const HEAT_TICKS = 45;               // подсветка боя — 1.5 с
const BAR_TOP = 58, BAR_BOTTOM = 64; // место под панели сверху и снизу (CSS-пиксели)

const $ = (sel) => document.querySelector(sel);

export class ReplayPlayer {
  /** app — App (menu.js); data — ReplayData из replay.js; opts {onExit} */
  constructor(app, data, opts = {}) {
    this.app = app;
    this.d = data;
    this.h = data.header;
    this.onExit = opts.onExit || null;
    this.canvas = document.getElementById('game');
    this.ctx = this.canvas.getContext('2d');
    this.speed = 4;
    this.paused = false;
    this.t = this.d.fTick[0] || 0;                       // текущий тик (дробный)
    this.endTick = this.d.fTick[this.d.fTick.length - 1] || this.h.endTick || 0;
    this.raf = 0; this.last = 0; this.lastDraw = 0; this.dirty = true;
    this.frameIdx = 0;
    this.counts = new Uint16Array(this.h.players.length);
    this.uiNext = 0;
    this.defs = this.h.types.map((t) => UNITS[t] || null);
    this.terrain = this.loadTerrain();
    this.mapImg = null; this.mapImgK = 0; this._bgTimer = 0;
    this.ui = this.buildUi();
    this._resize = () => this.resize();
    this._key = (e) => this.onKey(e);
    addEventListener('resize', this._resize);
    addEventListener('orientationchange', this._resize);
    addEventListener('keydown', this._key);
    document.body.classList.add('in-replay');
    this.resize();
  }

  // ---------------------------------------------------------------- интерфейс
  buildUi() {
    const root = $('#replay-ui');
    root.hidden = false;
    const ui = {
      root,
      time: $('#rp-time'), total: $('#rp-total'), map: $('#rp-map'),
      play: $('#rp-play'), seek: $('#rp-seek'), players: $('#rp-players'), exit: $('#rp-exit'),
      speeds: [...root.querySelectorAll('[data-rp-speed]')],
    };
    ui.map.textContent = this.h.mapName || '';
    ui.total.textContent = fmtTime(this.endTick * DT);
    ui.players.innerHTML = '';
    ui.rows = this.h.players.map((p) => {
      const row = document.createElement('div');
      row.className = 'rp-pl';
      const sw = document.createElement('i'); sw.style.background = p.color;
      const nm = document.createElement('span'); nm.textContent = p.name;
      const ct = document.createElement('b'); ct.textContent = '0';
      row.append(sw, nm, ct);
      ui.players.append(row);
      return { row, ct, dead: false, n: -1 };
    });
    this._click = (e) => {
      const sp = e.target.closest('[data-rp-speed]');
      if (sp) { this.setSpeed(+sp.dataset.rpSpeed); return; }
      if (e.target.closest('#rp-play')) { this.togglePause(); return; }
      if (e.target.closest('#rp-save')) { this.save(); return; }
      if (e.target.closest('#rp-exit')) { this.exit(); }
    };
    this._seek = () => { this.seekTo((+ui.seek.value / 1000) * this.endTick); };
    root.addEventListener('click', this._click);
    ui.seek.addEventListener('input', this._seek);
    this.syncUi(true);
    return ui;
  }

  syncUi(force = false) {
    const ui = this.ui;
    if (!ui) return;
    ui.time.textContent = fmtTime(this.t * DT);
    ui.play.textContent = this.paused ? '▶' : '❚❚';
    ui.play.setAttribute('aria-label', this.paused ? 'Смотреть' : 'Пауза');
    for (const b of ui.speeds) b.classList.toggle('active', +b.dataset.rpSpeed === this.speed);
    if (force || document.activeElement !== ui.seek) ui.seek.value = String(Math.round(this.endTick ? (this.t / this.endTick) * 1000 : 0));
    ui.seek.style.setProperty('--p', (this.endTick ? (this.t / this.endTick) * 100 : 0).toFixed(1) + '%');
    const players = this.h.players;
    for (let i = 0; i < ui.rows.length; i++) {
      const r = ui.rows[i], p = players[i];
      const dead = p.defeatedAt >= 0 && this.t >= p.defeatedAt;
      if (dead !== r.dead) { r.dead = dead; r.row.classList.toggle('out', dead); }
      const n = this.counts[i];
      if (n !== r.n) { r.n = n; r.ct.textContent = String(n); }
    }
  }

  setSpeed(s) { this.speed = s; this.syncUi(); }
  togglePause() {
    if (this.paused && this.t >= this.endTick) this.seekTo(0);
    this.paused = !this.paused;
    this.dirty = true;
    this.syncUi();
  }
  seekTo(tick) {
    this.t = Math.max(0, Math.min(this.endTick, tick));
    this.frameIdx = this.findFrame(this.t);
    this.dirty = true;
    this.syncUi();
  }
  onKey(e) {
    if (e.code === 'Space') { e.preventDefault(); this.togglePause(); }
    else if (e.code === 'Escape') { e.preventDefault(); this.exit(); }
    else if (e.code === 'ArrowRight') { e.preventDefault(); this.seekTo(this.t + 10 / DT); }
    else if (e.code === 'ArrowLeft') { e.preventDefault(); this.seekTo(this.t - 10 / DT); }
    else if (e.key === '1' || e.key === '2' || e.key === '3') this.setSpeed(REPLAY_SPEEDS[+e.key - 1]);
  }

  /** Скачать реплей файлом (.sfreplay). */
  async save() {
    const btn = this.ui?.root.querySelector('#rp-save');
    if (btn) btn.disabled = true;
    try {
      const blob = await replayToBlob(this.d);
      await downloadBlob(blob, exportName(this.h.mapName, REPLAY_EXT, this.h.startedAt || Date.now()));
    } catch (err) {
      console.error('[replay save]', err);
      this.app?.bootError?.('Не удалось сохранить реплей: ' + (err?.message || err));
    } finally { if (btn) btn.disabled = false; }
  }

  /** Карта пересоздаётся по mapId + seed (генерация детерминирована) — полноценная местность, как в игре. */
  loadTerrain() {
    const h = this.h, id = h.mapCfgId || h.mapId;
    if (!id) return null;
    try {
      const map = createMap(id, h.seed, h.players.length);
      if (map.width !== h.w || map.height !== h.h) return null;
      if (h.tilesHash != null && tilesHash(map.tiles) !== h.tilesHash) return null; // карта из другой версии игры
      return new TerrainRenderer(map);
    } catch (err) {
      console.warn('[replay map]', err);
      return null;
    }
  }

  // ---------------------------------------------------------------- экран и подложка
  resize() {
    const w = innerWidth, h = innerHeight;
    const dpr = qualityDpr(settings.quality);
    this.dpr = dpr; this.vw = w; this.vh = h;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    // карта целиком в свободной области между панелями
    const top = Math.min(BAR_TOP, h * 0.12), bottom = Math.min(BAR_BOTTOM, h * 0.14);
    const availH = Math.max(40, h - top - bottom);
    const z = Math.min((w - 16) / this.h.w, availH / this.h.h);
    this.zoom = z;
    this.ox = (w - this.h.w * z) / 2;
    this.oy = top + (availH - this.h.h * z) / 2;
    this.iconBase = Math.max(11, Math.min(18, Math.min(w, h) / 48)) * iconScale();   // как в стратегическом обзоре
    this.buildBackground();
    this.icons = new Map();
    this.dirty = true;
  }

  /** Подложка (карта, месторождения, рамка) в один canvas под текущий экран — один drawImage на кадр. */
  buildBackground() {
    const W = this.canvas.width, H = this.canvas.height, dpr = this.dpr, z = this.zoom;
    const bg = this.bg && this.bg.width === W && this.bg.height === H ? this.bg : document.createElement('canvas');
    bg.width = W; bg.height = H;
    const c = bg.getContext('2d');
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.fillStyle = '#05080c'; c.fillRect(0, 0, W, H);
    c.setTransform(dpr * z, 0, 0, dpr * z, this.ox * dpr, this.oy * dpr);
    const need = z * dpr;
    if (this.terrain && (!this.mapImg || Math.abs(this.mapImgK / need - 1) > 0.1)) {
      if (!this.mapImg) this.renderMapImage();                      // первый раз — сразу
      else { clearTimeout(this._bgTimer); this._bgTimer = setTimeout(() => { this.renderMapImage(); this.buildBackground(); this.dirty = true; }, 250); }
    }
    const src = this.mapImg || this.d.overview;
    if (src) {
      c.imageSmoothingEnabled = true;
      try { c.drawImage(src, 0, 0, this.h.w, this.h.h); } catch { /* картинка недоступна */ }
    } else {
      c.fillStyle = '#26402c'; c.fillRect(0, 0, this.h.w, this.h.h);
    }
    const px = 1 / z;
    c.strokeStyle = 'rgba(180,210,255,0.07)'; c.lineWidth = px;
    c.beginPath();
    for (let x = 400; x < this.h.w; x += 400) { c.moveTo(x, 0); c.lineTo(x, this.h.h); }
    for (let y = 400; y < this.h.h; y += 400) { c.moveTo(0, y); c.lineTo(this.h.w, y); }
    c.stroke();
    c.fillStyle = 'rgba(94,234,212,0.75)';
    for (const p of this.h.pools || []) { c.beginPath(); c.arc(p.x, p.y, 2.6 * px, 0, TAU); c.fill(); }
    c.strokeStyle = 'rgba(160,190,230,0.35)'; c.lineWidth = 2 * px;
    c.strokeRect(0, 0, this.h.w, this.h.h);
    this.bg = bg;
  }

  renderMapImage() {
    try {
      const k = this.zoom * this.dpr;
      this.mapImg = this.terrain.renderImage(k);
      this.mapImgK = k;
    } catch (err) {
      console.warn('[replay map]', err);
      this.terrain = null; this.mapImg = null;
    }
  }

  icon(typeIdx, owner) {
    const key = typeIdx * 256 + owner;
    let ic = this.icons.get(key);
    if (!ic) {
      const def = this.defs[typeIdx];
      const sz = iconSizeFor(def, this.iconBase);
      const col = this.h.players[owner]?.color || '#aaaaaa';
      ic = { cv: getMapIcon(this.h.types[typeIdx], col, sz, this.dpr), sz };
      this.icons.set(key, ic);
    }
    return ic;
  }

  // ---------------------------------------------------------------- цикл
  start() {
    this.last = performance.now();
    const loop = (t) => { this.raf = requestAnimationFrame(loop); this.frame(t); };
    this.raf = requestAnimationFrame(loop);
  }

  frame(now) {
    let dt = (now - this.last) / 1000;
    this.last = now;
    if (!(dt >= 0)) dt = 0;
    dt = Math.min(dt, 0.1);
    if (!this.paused) {
      this.t += (dt / DT) * this.speed;
      if (this.t >= this.endTick) { this.t = this.endTick; this.paused = true; this.syncUi(); }
      this.dirty = true;
    }
    if (!this.dirty || now - this.lastDraw < MIN_FRAME_MS - 2) return;
    this.lastDraw = now;
    this.dirty = false;
    this.render();
    if (now >= this.uiNext) { this.uiNext = now + 250; this.syncUi(); }
  }

  /** Номер снимка с fTick <= tick (бинарный поиск, с подсказкой с прошлого кадра). */
  findFrame(tick) {
    const f = this.d.fTick, n = f.length;
    let i = this.frameIdx;
    if (i < n && f[i] <= tick && (i + 1 >= n || f[i + 1] > tick)) return i;
    if (i + 1 < n && f[i + 1] <= tick && (i + 2 >= n || f[i + 2] > tick)) return i + 1;
    let lo = 0, hi = n - 1;
    while (lo < hi) { const m = (lo + hi + 1) >> 1; if (f[m] <= tick) lo = m; else hi = m - 1; }
    return lo;
  }

  render() {
    const { ctx, d, dpr } = this;
    const z = this.zoom, ox = this.ox, oy = this.oy;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.drawImage(this.bg, 0, 0);
    if (!d.fTick.length) return;
    const t = this.t;
    const fa = this.frameIdx = this.findFrame(t);
    const fb = Math.min(fa + 1, d.fTick.length - 1);
    const ta = d.fTick[fa], tb = d.fTick[fb];
    const k = tb > ta ? Math.max(0, Math.min(1, (t - ta) / (tb - ta))) : 0;

    // мир → экран (CSS-пиксели)
    ctx.setTransform(dpr * z, 0, 0, dpr * z, ox * dpr, oy * dpr);
    const px = 1 / z;
    // бои — красноватая подсветка клеток, где шёл урон
    const cell = this.h.heatCell || 160, cw = Math.max(1, Math.ceil(this.h.w / cell));
    ctx.fillStyle = '#ff5a3c';
    for (let f = fa; f >= 0 && t - d.fTick[f] <= HEAT_TICKS; f--) {
      const a = 0.22 * (1 - (t - d.fTick[f]) / HEAT_TICKS);
      if (a <= 0) continue;
      ctx.globalAlpha = a;
      const h0 = d.hOff[f], h1 = h0 + d.hCnt[f];
      for (let i = h0; i < h1; i++) {
        const c = d.hCell[i], cx = (c % cw) * cell + cell / 2, cy = ((c / cw) | 0) * cell + cell / 2;
        ctx.beginPath(); ctx.arc(cx, cy, cell * 0.55, 0, TAU); ctx.fill();
      }
    }
    // вспышки гибели
    const ev = d.eTick;
    let lo = 0, hi = ev.length;
    const from = t - FLASH_TICKS;
    while (lo < hi) { const m = (lo + hi) >> 1; if (ev[m] < from) lo = m + 1; else hi = m; }
    ctx.lineWidth = 1.5 * px;
    for (let i = lo; i < ev.length && ev[i] <= t; i++) {
      const a = (t - ev[i]) / FLASH_TICKS;
      const big = d.eKind[i] === EV_BUILDING;
      ctx.globalAlpha = 1 - a;
      ctx.strokeStyle = big ? '#ffb648' : '#ff7a45';
      ctx.beginPath(); ctx.arc(d.eX[i], d.eY[i], ((big ? 7 : 4) + (big ? 16 : 9) * a) * px, 0, TAU); ctx.stroke();
    }
    ctx.globalAlpha = 1;
    // ядерные ракеты
    for (const n of d.nukes || []) {
      if (n.t0 > t) continue;
      const done = n.t1 >= 0 && n.t1 <= t;
      if (!done) {
        const t1 = n.t1 >= 0 ? n.t1 : n.t0 + 300;
        const a = Math.max(0, Math.min(1, (t - n.t0) / Math.max(1, t1 - n.t0)));
        const x = n.sx + (n.tx - n.sx) * a, y = n.sy + (n.ty - n.sy) * a;
        ctx.strokeStyle = 'rgba(255,80,80,0.55)'; ctx.lineWidth = 1.5 * px;
        ctx.setLineDash([6 * px, 5 * px]);
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(n.tx, n.ty); ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = '#ffffff';
        ctx.beginPath(); ctx.arc(x, y, 3.2 * px, 0, TAU); ctx.fill();
      } else if (t - n.t1 < 120) {
        const a = (t - n.t1) / 120;
        ctx.globalAlpha = 1 - a;
        ctx.strokeStyle = n.hit ? '#ffd27a' : '#9cc9ff'; ctx.lineWidth = 3 * px;
        ctx.beginPath(); ctx.arc(n.tx, n.ty, n.hit ? 60 + 300 * a : 10 + 40 * a, 0, TAU); ctx.stroke();
        ctx.globalAlpha = 1;
      }
    }

    // значки — в экранных координатах (как стратегический обзор)
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const counts = this.counts; counts.fill(0);
    const aOff = d.fOff[fa], aN = d.fCnt[fa], bOff = d.fOff[fb], bN = d.fCnt[fb];
    // три слоя: здания, наземные/морские, воздух
    for (let layer = 0; layer < 3; layer++) {
      let j = 0;
      for (let i = 0; i < aN; i++) {
        const ia = aOff + i, fl = d.rFlags[ia];
        const lay = fl & F_BUILDING ? 0 : fl & F_AIR ? 2 : 1;
        if (lay !== layer) continue;
        const id = d.rId[ia];
        let x = d.rX[ia], y = d.rY[ia];
        if (lay !== 0 && fb !== fa) {
          while (j < bN && d.rId[bOff + j] < id) j++;   // id в снимке идут по возрастанию
          if (j < bN && d.rId[bOff + j] === id) { x += (d.rX[bOff + j] - x) * k; y += (d.rY[bOff + j] - y) * k; }
        }
        const owner = d.rOwner[ia];
        if (lay !== 0 && owner < counts.length) counts[owner]++;
        const ic = this.icon(d.rType[ia], owner);
        const sx = ox + x * z, sy = oy + y * z, sz = ic.sz;
        ctx.globalAlpha = fl & F_BUILDING_UP ? 0.55 : 1;
        ctx.drawImage(ic.cv, Math.round((sx - sz / 2) * dpr) / dpr, Math.round((sy - sz / 2) * dpr) / dpr, sz, sz);
        const hp = d.rHp[ia];
        if (hp < 153 && !(fl & F_BUILDING_UP)) {
          ctx.globalAlpha = 1;
          ctx.fillStyle = 'rgba(0,0,0,0.7)'; ctx.fillRect(sx - sz / 2, sy + sz / 2 + 1, sz, 2.5);
          ctx.fillStyle = hp > 76 ? '#facc15' : '#f87171'; ctx.fillRect(sx - sz / 2, sy + sz / 2 + 1, sz * hp / 255, 2.5);
        }
      }
    }
    ctx.globalAlpha = 1;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  }

  // ---------------------------------------------------------------- выход
  exit() {
    const cb = this.onExit;
    this.destroy();
    cb?.();
  }

  destroy() {
    cancelAnimationFrame(this.raf);
    clearTimeout(this._bgTimer);
    this.terrain = null; this.mapImg = null;
    removeEventListener('resize', this._resize);
    removeEventListener('orientationchange', this._resize);
    removeEventListener('keydown', this._key);
    if (this.ui) {
      this.ui.root.removeEventListener('click', this._click);
      this.ui.seek.removeEventListener('input', this._seek);
      this.ui.root.hidden = true;
      this.ui = null;
    }
    document.body.classList.remove('in-replay');
    this.icons?.clear();
    this.bg = null;
    const ctx = this.ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
  }
}
