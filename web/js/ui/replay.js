// Реплей боя: запись и хранение. Владелец: «Интерфейс». Только читает состояние Game (на симуляцию не влияет).
//
// Почему снимки, а не повтор приказов: ИИ и поиск пути работают с бюджетом времени (performance.now),
// поэтому повтор команд разошёлся бы с боем. Снимки делают воспроизведение независимым от симуляции:
// при просмотре не считаются ни бой, ни ИИ, ни пути — только рисуются значки, поэтому реплей почти не грузит железо.
//
// Формат (ReplayData):
//   header  {v, mapId, mapName, seed, w, h, interval, endTick, winnerTeam, startedAt, types[], players[{name, color, team, defeatedAt}], pools[{x,y}]}
//   frames  fTick, fOff, fCnt (Uint32Array, по снимку)       — снимок раз в interval тиков
//   records rId (Uint32), rX, rY (Uint16, px), rType, rOwner, rHp (0..255), rFlags (Uint8) — сущности снимков, по возрастанию id
//   heat    hOff, hCnt по снимку + hCell (Uint16)            — клетки HEAT_CELL px, где был урон с прошлого снимка (бои)
//   events  eTick (Uint32), eX, eY (Uint16), eKind, eOwner (Uint8) — гибель юнитов/зданий
//   nukes   [{owner, sx, sy, tx, ty, t0, t1, hit}]            — ядерные ракеты (hit: 1 взрыв, 0 сбита, -1 в полёте)
//   overview — обзорная картинка карты (canvas в памяти, Blob при сохранении)
import { UNITS } from '../data/units.js';

export const REPLAY_VERSION = 1;
export const HEAT_CELL = 160;
export const F_BUILDING = 1, F_AIR = 2, F_BUILDING_UP = 4;
export const EV_UNIT = 1, EV_BUILDING = 2;

const SAMPLE_TICKS = 15;          // снимок раз в 0.5 с игрового времени
const MAX_RECORDS = 3_000_000;    // ≈36 МБ; дальше снимки прореживаются вдвое

const TYPES = Object.keys(UNITS);
const TYPE_INDEX = new Map(TYPES.map((t, i) => [t, i]));

function grow(arr, need) {
  if (arr.length >= need) return arr;
  let n = Math.max(16, arr.length);
  while (n < need) n *= 2;
  const out = new arr.constructor(n);
  out.set(arr);
  return out;
}
const q16 = (v) => (v < 0 ? 0 : v > 65535 ? 65535 : Math.round(v));

export class ReplayRecorder {
  /** opts: {interval, maxRecords, overview: () => canvas} */
  constructor(game, opts = {}) {
    this.game = game;
    this.interval = opts.interval || SAMPLE_TICKS;
    this.maxRecords = opts.maxRecords || MAX_RECORDS;
    this.getOverview = opts.overview || null;
    this.startedAt = Date.now();
    this.nFrames = 0; this.nRec = 0; this.nHeat = 0; this.nEv = 0;
    this.fTick = new Uint32Array(256); this.fOff = new Uint32Array(256); this.fCnt = new Uint32Array(256);
    this.hOff = new Uint32Array(256); this.hCnt = new Uint32Array(256);
    this.rId = new Uint32Array(4096); this.rX = new Uint16Array(4096); this.rY = new Uint16Array(4096);
    this.rType = new Uint8Array(4096); this.rOwner = new Uint8Array(4096); this.rHp = new Uint8Array(4096); this.rFlags = new Uint8Array(4096);
    this.hCell = new Uint16Array(1024);
    this.eTick = new Uint32Array(256); this.eX = new Uint16Array(256); this.eY = new Uint16Array(256);
    this.eKind = new Uint8Array(256); this.eOwner = new Uint8Array(256);
    this.nukes = [];
    this._nukeOf = new Map();
    this.defeatedAt = game.players.map(() => -1);
    const m = game.map;
    this.cw = Math.max(1, Math.ceil(m.width / HEAT_CELL));
    this.ch = Math.max(1, Math.ceil(m.height / HEAT_CELL));
    this._heatMark = new Uint8Array(this.cw * this.ch);
    this._heatList = [];
    this._order = [];
    this._offs = [];
    this.lastTick = -1;
  }

  attach() {
    const g = this.game, on = (evt, fn) => { const off = g.on(evt, fn); if (typeof off === 'function') this._offs.push(off); };
    on('damaged', (e) => {
      if (!e) return;
      const cx = (e.x / HEAT_CELL) | 0, cy = (e.y / HEAT_CELL) | 0;
      if (cx < 0 || cy < 0 || cx >= this.cw || cy >= this.ch) return;
      const i = cy * this.cw + cx;
      if (!this._heatMark[i]) { this._heatMark[i] = 1; this._heatList.push(i); }
    });
    on('destroyed', (e) => {
      if (!e || e.carriedBy != null) return;
      const n = this.nEv;
      if (n >= this.eTick.length) {
        const k = n + 1;
        this.eTick = grow(this.eTick, k); this.eX = grow(this.eX, k); this.eY = grow(this.eY, k);
        this.eKind = grow(this.eKind, k); this.eOwner = grow(this.eOwner, k);
      }
      this.eTick[n] = g.tick; this.eX[n] = q16(e.x); this.eY[n] = q16(e.y);
      this.eKind[n] = e.def?.isBuilding ? EV_BUILDING : EV_UNIT; this.eOwner[n] = Math.max(0, e.owner) & 255;
      this.nEv = n + 1;
    });
    on('nukeLaunched', (p, silo) => {
      const rec = { owner: p?.owner ?? silo?.owner ?? 0, sx: q16(p?.sx ?? silo?.x ?? 0), sy: q16(p?.sy ?? silo?.y ?? 0), tx: q16(p?.tx ?? 0), ty: q16(p?.ty ?? 0), t0: g.tick, t1: -1, hit: -1 };
      this.nukes.push(rec);
      if (p) this._nukeOf.set(p, rec);
    });
    const endNuke = (p, hit) => {
      const rec = this._nukeOf.get(p);
      if (!rec) return;
      rec.t1 = g.tick; rec.hit = hit;
      if (!hit) { rec.tx = q16(p.x); rec.ty = q16(p.y); }
      this._nukeOf.delete(p);
    };
    on('nukeIntercepted', (p) => endNuke(p, 0));
    on('nukeDetonated', (p) => endNuke(p, 1));
    on('playerDefeated', (p) => { if (p && this.defeatedAt[p.id] < 0) this.defeatedAt[p.id] = g.tick; });
    this.sample();
    return this;
  }

  detach() { for (const f of this._offs.splice(0)) f(); }

  /** Вызывать после каждого game.step(): дёшево, снимок делается раз в interval тиков. */
  onStep() {
    const t = this.game.tick;
    if (t - this.lastTick >= this.interval || (this.game.over && t !== this.lastTick)) this.sample();
  }

  sample() {
    const g = this.game, t = g.tick;
    if (t === this.lastTick) return;
    this.lastTick = t;
    const ord = this._order; ord.length = 0;
    for (const e of g.list) if (!e.dead && e.carriedBy == null) ord.push(e);
    ord.sort((a, b) => a.id - b.id);
    const n = ord.length, off = this.nRec, need = off + n;
    if (need > this.rId.length) {
      this.rId = grow(this.rId, need); this.rX = grow(this.rX, need); this.rY = grow(this.rY, need);
      this.rType = grow(this.rType, need); this.rOwner = grow(this.rOwner, need); this.rHp = grow(this.rHp, need); this.rFlags = grow(this.rFlags, need);
    }
    for (let i = 0; i < n; i++) {
      const e = ord[i], j = off + i, d = e.def || {};
      this.rId[j] = e.id;
      this.rX[j] = q16(e.x); this.rY[j] = q16(e.y);
      this.rType[j] = TYPE_INDEX.get(e.type) ?? 0;
      this.rOwner[j] = e.owner >= 0 && e.owner < 255 ? e.owner : 255;   // 255 — без владельца
      const hp = (e.hp || 0) / (d.hp || 1);
      this.rHp[j] = hp >= 1 ? 255 : hp <= 0 ? 0 : (hp * 255) | 0;
      this.rFlags[j] = (d.isBuilding ? F_BUILDING : 0) | (d.layer === 'air' || d.move === 'air' ? F_AIR : 0) | ((e.built ?? 1) < 1 ? F_BUILDING_UP : 0);
    }
    ord.length = 0;
    this.nRec = need;
    const f = this.nFrames;
    if (f >= this.fTick.length) {
      const k = f + 1;
      this.fTick = grow(this.fTick, k); this.fOff = grow(this.fOff, k); this.fCnt = grow(this.fCnt, k);
      this.hOff = grow(this.hOff, k); this.hCnt = grow(this.hCnt, k);
    }
    this.fTick[f] = t; this.fOff[f] = off; this.fCnt[f] = n;
    const hl = this._heatList, hn = hl.length;
    this.hCell = grow(this.hCell, this.nHeat + hn);
    for (let i = 0; i < hn; i++) { this.hCell[this.nHeat + i] = hl[i]; this._heatMark[hl[i]] = 0; }
    this.hOff[f] = this.nHeat; this.hCnt[f] = hn;
    this.nHeat += hn; hl.length = 0;
    this.nFrames = f + 1;
    if (this.nRec > this.maxRecords) this.decimate();
  }

  /** Слишком длинный бой: оставить каждый второй снимок (кроме последнего), интервал вдвое. */
  decimate() {
    let w = 0, rw = 0, hw = 0;
    const last = this.nFrames - 1;
    for (let f = 0; f <= last; f++) {
      if (f % 2 === 1 && f !== last) continue;
      const off = this.fOff[f], cnt = this.fCnt[f];
      this.rId.copyWithin(rw, off, off + cnt); this.rX.copyWithin(rw, off, off + cnt); this.rY.copyWithin(rw, off, off + cnt);
      this.rType.copyWithin(rw, off, off + cnt); this.rOwner.copyWithin(rw, off, off + cnt); this.rHp.copyWithin(rw, off, off + cnt); this.rFlags.copyWithin(rw, off, off + cnt);
      // клетки боёв выброшенного снимка добавляются к следующему оставленному
      const h0 = f > 0 && (f - 1) % 2 === 1 ? this.hOff[f - 1] : this.hOff[f];
      const h1 = this.hOff[f] + this.hCnt[f];
      this.hCell.copyWithin(hw, h0, h1);
      this.fTick[w] = this.fTick[f]; this.fOff[w] = rw; this.fCnt[w] = cnt;
      this.hOff[w] = hw; this.hCnt[w] = h1 - h0;
      rw += cnt; hw += h1 - h0; w++;
    }
    this.nFrames = w; this.nRec = rw; this.nHeat = hw;
    this.interval *= 2;
  }

  get bytes() { return this.nRec * 12 + this.nHeat * 2 + this.nFrames * 20 + this.nEv * 10; }

  /** Готовые данные для просмотра (общие массивы, без копирования). */
  data() {
    const g = this.game, m = g.map;
    if (g.tick !== this.lastTick) this.sample();
    let overview = null;
    try { overview = this.getOverview?.() || null; } catch { overview = null; }
    const sub = (a, n) => a.subarray(0, n);
    return {
      header: {
        v: REPLAY_VERSION, mapId: m.id, mapName: m.name || m.id, seed: g.seed, w: m.width, h: m.height,
        interval: this.interval, endTick: g.tick, winnerTeam: g.over ? g.winnerTeam : null, over: !!g.over,
        startedAt: this.startedAt, types: TYPES,
        players: g.players.map((p, i) => ({ name: p.name, color: p.color?.main || '#aaaaaa', team: p.team, defeatedAt: this.defeatedAt[i] })),
        pools: (m.pools || []).map((p) => ({ x: q16(p.x), y: q16(p.y) })),
        heatCell: HEAT_CELL,
      },
      fTick: sub(this.fTick, this.nFrames), fOff: sub(this.fOff, this.nFrames), fCnt: sub(this.fCnt, this.nFrames),
      hOff: sub(this.hOff, this.nFrames), hCnt: sub(this.hCnt, this.nFrames), hCell: sub(this.hCell, this.nHeat),
      rId: sub(this.rId, this.nRec), rX: sub(this.rX, this.nRec), rY: sub(this.rY, this.nRec),
      rType: sub(this.rType, this.nRec), rOwner: sub(this.rOwner, this.nRec), rHp: sub(this.rHp, this.nRec), rFlags: sub(this.rFlags, this.nRec),
      eTick: sub(this.eTick, this.nEv), eX: sub(this.eX, this.nEv), eY: sub(this.eY, this.nEv), eKind: sub(this.eKind, this.nEv), eOwner: sub(this.eOwner, this.nEv),
      nukes: this.nukes.map((n) => ({ ...n })),
      overview,
    };
  }
}

// ---------------------------------------------------------------- хранение последнего реплея (IndexedDB)
const DB_NAME = 'steelfront-replays', STORE = 'replays', KEY = 'last';
const ARRAYS = ['fTick', 'fOff', 'fCnt', 'hOff', 'hCnt', 'hCell', 'rId', 'rX', 'rY', 'rType', 'rOwner', 'rHp', 'rFlags', 'eTick', 'eX', 'eY', 'eKind', 'eOwner'];

function openDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') { reject(new Error('IndexedDB недоступен')); return; }
    const rq = indexedDB.open(DB_NAME, 1);
    rq.onupgradeneeded = () => { if (!rq.result.objectStoreNames.contains(STORE)) rq.result.createObjectStore(STORE); };
    rq.onsuccess = () => resolve(rq.result);
    rq.onerror = () => reject(rq.error);
  });
}
function idb(mode, fn) {
  return openDb().then((db) => new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const rq = fn(tx.objectStore(STORE));
    tx.oncomplete = () => { db.close(); resolve(rq?.result); };
    tx.onerror = tx.onabort = () => { db.close(); reject(tx.error); };
  }));
}
function canvasBlob(cv) {
  return new Promise((resolve) => {
    if (!cv) { resolve(null); return; }
    try {
      if (cv.convertToBlob) cv.convertToBlob({ type: 'image/png' }).then(resolve, () => resolve(null));
      else if (cv.toBlob) cv.toBlob((b) => resolve(b), 'image/png');
      else resolve(null);
    } catch { resolve(null); }
  });
}

/** Сохранить реплей как «последний бой» (заменяет предыдущий). */
export async function saveLastReplay(data) {
  const rec = { header: data.header, nukes: data.nukes, overview: await canvasBlob(data.overview), savedAt: Date.now() };
  for (const k of ARRAYS) rec[k] = data[k].slice(); // компактная копия без запаса
  await idb('readwrite', (st) => st.put(rec, KEY));
  return true;
}

/** Есть ли сохранённый реплей: краткие сведения {mapName, endTick, players} или null. */
export async function lastReplayInfo() {
  try {
    const rec = await idb('readonly', (st) => st.get(KEY));
    if (!rec?.header || rec.header.v !== REPLAY_VERSION) return null;
    const h = rec.header;
    return { mapName: h.mapName, seconds: h.endTick / 30, players: h.players.map((p) => p.name), savedAt: rec.savedAt };
  } catch { return null; }
}

/** Загрузить сохранённый реплей (ReplayData) или null. */
export async function loadLastReplay() {
  const rec = await idb('readonly', (st) => st.get(KEY));
  if (!rec?.header || rec.header.v !== REPLAY_VERSION) return null;
  let overview = null;
  if (rec.overview) {
    try { overview = await createImageBitmap(rec.overview); } catch { overview = null; }
  }
  const out = { header: rec.header, nukes: rec.nukes || [], overview };
  for (const k of ARRAYS) out[k] = rec[k];
  return out;
}
