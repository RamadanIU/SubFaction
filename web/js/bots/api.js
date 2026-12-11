// Bot API — честный интерфейс для пользовательских ботов (ИИ, написанных игроком или нейросетью).
// Владелец: «Боты». Без DOM: работает и в браузере, и в Node (tests/bot-test.mjs).
//
// Бот видит мир только через этот объект: свои сущности полностью, чужие — только в пределах тумана
// войны своей команды (с учётом скрытности подлодок), плюс память о замеченных зданиях врага.
// Приказы — только через game.issue (те же проверки, что у живого игрока и встроенного ИИ).
// Полная документация для авторов ботов — BOT_API.md (в корне папки web/).
import { TILE, TICK_RATE, T } from '../core/constants.js';
import { UNITS, UNIT_KEYS } from '../data/units.js';
import { canSee } from '../sim/common.js';
import { canProduce, canConstruct, canPlaceAt, snapPlacement, requirementsMet, ammoRoom, NUKE } from '../sim/index.js';
import { MAX_QUEUE } from '../sim/production.js';

export const BOT_API_VERSION = 1;
const MAX_CMDS_PER_UPDATE = 400;
const TERRAIN_NAMES = ['deep', 'shallow', 'sand', 'grass', 'dirt', 'rock'];
const LAYER_BIT = { sub: 1, sea: 2, ground: 4, air: 8 };

// ---------------------------------------------------------------- справочник юнитов (копия, только чтение)
function deepFreeze(o) {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) {
    Object.freeze(o);
    for (const k of Object.keys(o)) deepFreeze(o[k]);
  }
  return o;
}
function cloneDef(d) {
  const out = {};
  for (const [k, v] of Object.entries(d)) {
    if (k.startsWith('_') || k === 'sprite') continue;
    if (k === 'weapons') {
      out.weapons = v.map((w) => {
        const c = {};
        for (const [wk, wv] of Object.entries(w)) if (!wk.startsWith('_')) c[wk] = Array.isArray(wv) ? wv.slice() : (wv && typeof wv === 'object' ? { ...wv } : wv);
        return c;
      });
    } else out[k] = Array.isArray(v) ? v.slice() : (v && typeof v === 'object' ? { ...v } : v);
  }
  out.isAir = d.move === 'air';
  out.isPlane = d.move === 'air' && d.air === 'plane';
  out.maxRange = d._maxRange || 0;
  out.targets = { sub: !!(d._mask & 1), sea: !!(d._mask & 2), ground: !!(d._mask & 4), air: !!(d._mask & 8) };
  out.armed = (d.weapons || []).length > 0;
  out.producedBy = UNIT_KEYS.filter((k) => UNITS[k].builds?.includes(d.key));
  out.constructedBy = UNIT_KEYS.filter((k) => UNITS[k].constructs?.includes(d.key));
  return out;
}
let _defs = null;
export function botUnitDefs() {
  if (_defs) return _defs;
  const o = {};
  for (const k of UNIT_KEYS) o[k] = cloneDef(UNITS[k]);
  return (_defs = deepFreeze(o));
}

// ---------------------------------------------------------------- боевые расчёты (точно как в sim/damage.js)
/** Урон одного попадания оружия w по цели def (бонус по зданиям, затем броня; минимум 25%). */
export function hitDamage(w, targetDef, dmg = w.damage) {
  let d = dmg;
  if (w.bonus?.building && targetDef.isBuilding) d *= w.bonus.building;
  return Math.max(d * 0.25, d - (targetDef.armor || 0));
}
/** Урон в секунду типа attacker по типу target (сумма по всему оружию, способному поразить цель). */
export function dpsVs(attackerKey, targetKey) {
  const a = UNITS[attackerKey], t = UNITS[targetKey];
  if (!a || !t) return 0;
  let s = 0;
  for (const w of a.weapons) {
    if (!(w._mask & (LAYER_BIT[t.layer] || 4))) continue;
    s += hitDamage(w, t) * (w.count || 1) / w.reload;
  }
  return s;
}

// ---------------------------------------------------------------- снимок сущности
function viewOf(api, e) {
  const g = api._game, pid = api._pid;
  const d = e.def;
  const mine = e.owner === pid;
  const ally = !mine && !g.areEnemies(pid, e.owner);
  const v = {
    id: e.id, type: e.type, owner: e.owner, team: e.team,
    mine, ally, enemy: !mine && !ally,
    x: e.x, y: e.y, angle: e.angle, vx: e.vx || 0, vy: e.vy || 0, speed: e.spd || 0,
    hp: e.hp, maxHp: d.hp, hpFrac: e.hp / d.hp, built: e.built,
    isBuilding: !!d.isBuilding, category: d.category, tier: d.tier, move: d.move, layer: d.layer, radius: d.radius,
    upgrading: e.upgrading ? (mine || ally ? { to: e.upgrading.to, progress: e.upgrading.progress } : { to: e.upgrading.to }) : null,
  };
  if (mine || ally) {
    v.orders = e.orders.map((o) => ({ type: o.type, x: o.x, y: o.y, target: o.target, unit: o.unit, auto: !!o.auto, attackMove: !!o.attackMove, started: o.type === 'build' ? !!o.siteId : undefined }));
    v.idle = d.isBuilding ? (!e.queue.length && !e.upgrading && e.built >= 1) : (e.orders.length === 0 && e.carriedBy == null);
    v.queue = e.queue.map((q) => ({ type: q.type, progress: q.progress }));
    v.repeat = !!e.repeat;
    v.rally = e.rally ? { x: e.rally.x, y: e.rally.y } : null;
    v.cargo = e.cargo.slice();
    v.carriedBy = e.carriedBy;
    v.stalled = !!e.stalled;
    v.target = e.target || null;
    v.weaponTargets = e.wt ? e.wt.map((t) => t || null) : [];
    v.cooldowns = e.cooldowns.slice();
    v.kills = e.kills || 0;
    v.lastDamagedAt = e.lastDamagedAt;
    v.lastAttacker = e.lastAttacker;
    v.workTarget = e.workTarget || null;
    v.moving = !!e.mv;
    v.moveTarget = e.mv ? { x: e.mv.x, y: e.mv.y } : null;
    if (d.ammoCap) { v.ammo = e.ammo || 0; v.ammoCap = d.ammoCap; v.launchReady = e.launchReady || 0; v.ammoRoom = ammoRoom(e); }
    if (e.poolId != null) v.poolId = e.poolId;
    v.bornAt = e.bornAt;
  }
  return v;
}

// ---------------------------------------------------------------- API
export class BotAPI {
  constructor(game, pid, opts = {}) {
    Object.defineProperty(this, '_game', { value: game, enumerable: false });
    Object.defineProperty(this, '_pid', { value: pid, enumerable: false });
    this.version = BOT_API_VERSION;
    this.memory = {};                 // свободное хранилище бота на весь матч
    this.events = [];                 // события с прошлого update (заполняет BotController)
    this.units = botUnitDefs();       // справочник всех типов (только чтение)
    this.interval = opts.interval || 6; // как часто вызывается update (в тиках, 1..90)
    this._cache = null;
    this._cmds = 0;
    this._log = opts.log || ((...a) => console.log(`[bot ${pid}]`, ...a));
    this._seenBuildings = new Map(); // id -> {id,type,owner,x,y,hp,maxHp,seenAt}
    this._poolSeen = new Map();      // poolId -> {state, owner, seenAt}
    this._rand = (((game.seed ^ (pid * 0x9e3779b1)) >>> 0) || 1);
    const map = game.map;
    const rules = {
      TILE, TICK_RATE, DT: 1 / TICK_RATE,
      startCredits: game.cfg.startCredits, unitCap: game.cfg.unitCap, fog: !!game.cfg.fog, victory: game.cfg.victory,
      maxQueue: MAX_QUEUE, sellRefund: 0.5, minDamageFraction: 0.25,
      nuke: { ...NUKE }, stealthDetectDefault: 120, leash: 200,
    };
    this.rules = deepFreeze(rules);
    const self = this;
    this.map = deepFreeze({
      id: map.id, name: map.name, kind: map.kind, w: map.w, h: map.h, width: map.width, height: map.height, tile: TILE,
      landConnected: map.landConnected !== false,
      starts: map.starts.map((s, i) => ({ index: i, x: s.x, y: s.y })),
      poolsXY: map.pools.map((p) => ({ id: p.id, x: p.x, y: p.y })),
    });
    // функции карты — отдельно (deepFreeze не трогает их работу)
    this.terrain = (x, y) => TERRAIN_NAMES[map.terrainAt(x, y)] ?? null;
    this.tileAt = (tx, ty) => map.tileAt(tx, ty);
    this.isWater = (x, y) => map.isWaterAt(x, y);
    this.isLand = (x, y) => map.isLandAt(x, y);
    this.passable = (move, x, y) => map.passableAt(move, x, y);
    this.reachable = (move, ax, ay, bx, by) => { try { return game.pathfinder.reachable(move, ax, ay, bx, by); } catch { return false; } };
    this.nearestPassable = (move, x, y, maxTiles = 30) => { try { return game.pathfinder.nearestPassable(move, x, y, maxTiles); } catch { return null; } };
    this.findPath = (move, ax, ay, bx, by) => {
      try { const p = game.pathfinder.findPath(move, ax, ay, bx, by, {}); return p ? p.map((q) => ({ x: q.x, y: q.y })) : null; } catch { return null; }
    };
    this.pathLength = (move, ax, ay, bx, by) => {
      const p = self.findPath(move, ax, ay, bx, by);
      if (!p) return Infinity;
      let L = 0, px = ax, py = ay;
      for (const q of p) { L += Math.hypot(q.x - px, q.y - py); px = q.x; py = q.y; }
      return L;
    };
    const team = game.players[pid].team;
    this.isVisible = (x, y) => game.isVisible(team, x, y);
    this.isExplored = (x, y) => game.isExplored(team, x, y);
    this.def = (type) => self.units[type] || null;
    this.hitDamage = (weapon, targetType) => hitDamage(weapon, UNITS[targetType] || targetType);
    this.dpsVs = dpsVs;
    this.timeToKill = (attackerType, targetType, n = 1) => { const d = dpsVs(attackerType, targetType) * n; return d > 0 ? UNITS[targetType].hp / d : Infinity; };
    this.dist = (a, b, c, d) => (typeof a === 'object' ? Math.hypot(a.x - b.x, a.y - b.y) : Math.hypot(a - c, b - d));
  }

  // ------------------------------------------------ время и игроки
  get time() { return this._game.time; }
  get tick() { return this._game.tick; }
  get me() {
    const g = this._game, p = g.players[this._pid];
    return {
      id: p.id, name: p.name, team: p.team, credits: p.credits, income: p.income,
      unitCount: g.sim.unitCounts[p.id] || 0, unitCap: g.cfg.unitCap, start: { x: p.start.x, y: p.start.y },
      defeated: p.defeated, stats: { ...p.stats },
    };
  }
  players() {
    const g = this._game;
    return g.players.map((p) => ({
      id: p.id, name: p.name, team: p.team, isMe: p.id === this._pid,
      isAlly: p.id !== this._pid && !g.areEnemies(this._pid, p.id), isEnemy: g.areEnemies(this._pid, p.id),
      defeated: p.defeated, start: { x: p.start.x, y: p.start.y },
    }));
  }
  enemyPlayers() { return this.players().filter((p) => p.isEnemy && !p.defeated); }
  random() { // детерминированный ГСЧ бота (mulberry32)
    let t = (this._rand = (this._rand + 0x6d2b79f5) >>> 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  log(...a) { this._log(...a); }
  setInterval(ticks) { this.interval = Math.max(1, Math.min(90, ticks | 0 || 6)); }

  // ------------------------------------------------ снимок (кешируется на один update)
  _snapshot() {
    if (this._cache && this._cache.tick === this._game.tick) return this._cache;
    const g = this._game, pid = this._pid, team = g.players[pid].team;
    const mine = [], allies = [], enemies = [], byId = new Map();
    for (const e of g.list) {
      if (e.dead || !g.players[e.owner]) continue;
      if (e.owner === pid) { const v = viewOf(this, e); mine.push(v); byId.set(e.id, v); continue; }
      if (!canSee(g, team, e)) continue;
      const v = viewOf(this, e);
      if (v.ally) allies.push(v); else enemies.push(v);
      byId.set(e.id, v);
    }
    this._cache = { tick: g.tick, mine, allies, enemies, byId };
    return this._cache;
  }
  /** Вызывается раннером перед update бота: обновляет память о зданиях врага и месторождениях. */
  _refreshMemory() {
    this._cache = null;
    const s = this._snapshot(), g = this._game, now = g.time;
    for (const v of s.enemies) {
      if (!v.isBuilding) continue;
      this._seenBuildings.set(v.id, { id: v.id, type: v.type, owner: v.owner, x: v.x, y: v.y, hp: v.hp, maxHp: v.maxHp, built: v.built, seenAt: now });
    }
    for (const [id, r] of this._seenBuildings) {
      const e = g.get(id);
      const visibleNow = s.byId.has(id);
      if (visibleNow) continue;
      // место видно, а здания нет (или оно уничтожено на глазах) — забываем
      if (!e && this.isVisible(r.x, r.y)) this._seenBuildings.delete(id);
      else if (e && this.isVisible(r.x, r.y) && !canSee(g, g.players[this._pid].team, e)) this._seenBuildings.delete(id);
    }
    const team = g.players[this._pid].team;
    for (const p of g.map.pools) {
      const ex = p.extractor ? g.get(p.extractor) : null;
      if (ex && (ex.owner === this._pid || !g.areEnemies(this._pid, ex.owner))) continue; // своё/союзное — всегда известно
      if (g.isVisible(team, p.x, p.y)) {
        this._poolSeen.set(p.id, ex ? { state: 'enemy', owner: ex.owner, extractorId: ex.id, seenAt: now } : { state: 'free', seenAt: now });
      }
    }
  }

  /** Все свои сущности (юниты и здания, включая каркасы). filter — функция или тип. */
  my(filter) { return applyFilter(this._snapshot().mine, filter); }
  myUnits(filter) { return applyFilter(this._snapshot().mine.filter((v) => !v.isBuilding && v.carriedBy == null), filter); }
  myBuildings(filter) { return applyFilter(this._snapshot().mine.filter((v) => v.isBuilding), filter); }
  /** Готовые (достроенные) свои здания. */
  myReady(filter) { return applyFilter(this._snapshot().mine.filter((v) => v.isBuilding && v.built >= 1), filter); }
  builders() { return this.myUnits((v) => UNITS[v.type].canBuild); }
  factories() { return this.myReady((v) => !!UNITS[v.type].builds); }
  army() { return this.myUnits((v) => UNITS[v.type].weapons.length > 0 && !UNITS[v.type].canBuild); }
  hq() { return this.myReady((v) => v.type === 'hq')[0] || null; }
  /** Сколько своих сущностей типа: {ready, building (каркасы), planned (приказы build без каркаса), total}. */
  count(type) {
    // считается по живому состоянию (учитывает приказы, отданные в этом же update)
    const g = this._game, pid = this._pid;
    let ready = 0, sites = 0;
    const plan = new Set();
    for (const e of g.list) {
      if (e.dead || e.owner !== pid) continue;
      if (e.type === type) { if (e.def.isBuilding && e.built < 1) sites++; else ready++; }
      for (const o of e.orders) if (o.type === 'build' && o.unit === type && !(o.siteId && g.get(o.siteId))) plan.add(Math.round(o.x) + ',' + Math.round(o.y));
    }
    const planned = plan.size;
    return { ready, building: sites, planned, total: ready + sites + planned };
  }
  allies(filter) { return applyFilter(this._snapshot().allies, filter); }
  /** Видимые сейчас враги (туман войны + скрытность). */
  enemies(filter) { return applyFilter(this._snapshot().enemies, filter); }
  enemyUnits(filter) { return applyFilter(this._snapshot().enemies.filter((v) => !v.isBuilding), filter); }
  enemyBuildings(filter) { return applyFilter(this._snapshot().enemies.filter((v) => v.isBuilding), filter); }
  /** Память: замеченные когда-либо здания врага, которые ещё не подтверждённо исчезли. {id,type,owner,x,y,hp,maxHp,built,seenAt}. */
  knownEnemyBuildings(filter) { return applyFilter([...this._seenBuildings.values()].map((r) => ({ ...r })), filter); }
  /** Своя/видимая сущность по id или null. */
  get(id) { return this._snapshot().byId.get(id) || null; }
  /** Видимые/свои сущности в радиусе r от (x,y). who: 'mine'|'enemy'|'ally'|'all' (по умолчанию 'all'). */
  near(x, y, r, who = 'all', filter) {
    const s = this._snapshot();
    const src = who === 'mine' ? s.mine : who === 'enemy' ? s.enemies : who === 'ally' ? s.allies : [...s.mine, ...s.allies, ...s.enemies];
    const r2 = r * r;
    return applyFilter(src.filter((v) => (v.x - x) ** 2 + (v.y - y) ** 2 <= r2 && v.carriedBy == null), filter);
  }
  nearest(x, y, list) {
    let best = null, bd = Infinity;
    for (const v of list) { const d = (v.x - x) ** 2 + (v.y - y) ** 2; if (d < bd) { bd = d; best = v; } }
    return best;
  }

  // ------------------------------------------------ месторождения
  /**
   * Все месторождения: {id, x, y, state, owner?, extractorId?, known, seenAt?}.
   * state: 'mine' | 'ally' | 'enemy' | 'free' | 'unknown'. Чужие/свободные — по последнему наблюдению
   * (known=false, если точка ни разу не была видна; тогда state='unknown').
   */
  pools() {
    const g = this._game, out = [];
    for (const p of g.map.pools) {
      const ex = p.extractor ? g.get(p.extractor) : null;
      const r = { id: p.id, x: p.x, y: p.y };
      if (ex && ex.owner === this._pid) Object.assign(r, { state: 'mine', owner: ex.owner, extractorId: ex.id, known: true, seenAt: g.time });
      else if (ex && !g.areEnemies(this._pid, ex.owner)) Object.assign(r, { state: 'ally', owner: ex.owner, extractorId: ex.id, known: true, seenAt: g.time });
      else {
        const m = this._poolSeen.get(p.id);
        if (m) Object.assign(r, { ...m, known: true });
        else Object.assign(r, { state: 'unknown', known: false });
      }
      out.push(r);
    }
    return out;
  }

  // ------------------------------------------------ постройка
  canAfford(cost) { return this._game.players[this._pid].credits >= cost; }
  requirementsMet(type) { return requirementsMet(this._game, this._pid, UNITS[type]); }
  /** Можно ли сейчас строить здание type (есть подходящий строитель и выполнены требования). */
  canConstruct(type) { return canConstruct(this._game, this._pid, type); }
  /** Может ли завод factoryId сейчас производить type (без учёта денег). */
  canProduce(factoryId, type) { const f = this._game.get(factoryId); return !!f && f.owner === this._pid && canProduce(this._game, f, type); }
  /** Притянуть точку к сетке (для экстрактора — к ближайшему месторождению). */
  snap(type, x, y) { const d = UNITS[type]; return d ? snapPlacement(this._game, d, x, y) : { x, y }; }
  /** Можно ли поставить здание type с центром (x,y) (местность, занятость клеток, свободное месторождение). */
  canPlace(type, x, y) { const d = UNITS[type]; if (!d) return false; const s = snapPlacement(this._game, d, x, y); return canPlaceAt(this._game, d, s.x, s.y); }
  /**
   * Найти место для здания type рядом с (x,y) по спирали. opts: {margin=1 (свободных клеток вокруг),
   * minDist=0, filter(x,y)->bool}. Для экстрактора — ближайшее свободное месторождение. -> {x,y} | null
   */
  findBuildSpot(type, x, y, maxR = 640, opts = {}) {
    const d = UNITS[type]; if (!d) return null;
    const g = this._game;
    const r = g.map.findBuildSpot(d, x, y, maxR, { margin: opts.margin ?? (d.footprint[0] >= 3 ? 1 : 0), minDist: opts.minDist || 0, filter: opts.filter, game: g });
    if (!r) return null;
    return canPlaceAt(g, d, r.x, r.y) ? { x: r.x, y: r.y } : null;
  }

  // ------------------------------------------------ приказы
  issue(cmd) {
    if (this._cmds >= MAX_CMDS_PER_UPDATE) return false;
    this._cmds++;
    try { return !!this._game.issue(this._pid, cmd); } catch { return false; }
  }
  move(ids, x, y, opts = {}) { return this.issue({ type: 'move', ids: toIds(ids), x, y, queue: !!opts.queue, attackMove: !!opts.attackMove }); }
  attackMove(ids, x, y, opts = {}) { return this.move(ids, x, y, { ...opts, attackMove: true }); }
  attack(ids, target, opts = {}) { return this.issue({ type: 'attack', ids: toIds(ids), target: toId(target), queue: !!opts.queue }); }
  stop(ids) { return this.issue({ type: 'stop', ids: toIds(ids) }); }
  patrol(ids, points, opts = {}) {
    const pts = Array.isArray(points) ? points : [points];
    return this.issue({ type: 'patrol', ids: toIds(ids), points: pts.map((p) => ({ x: p.x, y: p.y })), x: pts[0]?.x, y: pts[0]?.y, queue: !!opts.queue });
  }
  guard(ids, target, opts = {}) { return this.issue({ type: 'guard', ids: toIds(ids), target: toId(target), queue: !!opts.queue }); }
  build(builderIds, type, x, y, opts = {}) { return this.issue({ type: 'build', ids: toIds(builderIds), unit: type, x, y, queue: !!opts.queue }); }
  unplan(builderIds, type, x, y) { return this.issue({ type: 'unplan', ids: toIds(builderIds), unit: type, x, y }); }
  assist(ids, target, opts = {}) { return this.issue({ type: 'assist', ids: toIds(ids), target: toId(target), queue: !!opts.queue }); }
  repair(ids, target, opts = {}) { return this.assist(ids, target, opts); }
  produce(factory, type, count = 1) { return count > 0 && this.issue({ type: 'produce', id: toId(factory), unit: type, count: count | 0 }); }
  cancel(factory, type, count = 1) { return this.issue({ type: 'produce', id: toId(factory), unit: type, count: -Math.abs(count | 0 || 1) }); }
  setRepeat(factory, on) { return this.issue({ type: 'repeat', id: toId(factory), on: !!on }); }
  /** Начать улучшение (если уже идёт — ничего не делает; отмена — cancelUpgrade). */
  upgrade(building) {
    const e = this._game.get(toId(building));
    if (!e || e.owner !== this._pid || e.upgrading) return false;
    return this.issue({ type: 'upgrade', id: e.id });
  }
  cancelUpgrade(building) {
    const e = this._game.get(toId(building));
    if (!e || e.owner !== this._pid || !e.upgrading) return false;
    return this.issue({ type: 'upgrade', id: e.id });
  }
  rally(factory, x, y) { return this.issue({ type: 'rally', id: toId(factory), x: x ?? null, y: y ?? null }); }
  load(unitIds, transport) { return this.issue({ type: 'load', ids: toIds(unitIds), target: toId(transport) }); }
  unload(transport, x, y, opts = {}) { return this.issue({ type: 'unload', id: toId(transport), x, y, queue: !!opts.queue }); }
  sell(building) { return this.issue({ type: 'sell', id: toId(building) }); }
  launchNuke(silo, x, y) { return this.issue({ type: 'launch', id: toId(silo), x, y }); }
  /** Ядерные ракеты в полёте, видимые всем (о пуске предупреждают всех): {owner, x, y, tx, ty, timeLeft, mine}. */
  nukesInFlight() {
    const g = this._game, out = [];
    for (const p of g.projectiles) {
      if (p.dead || p.kind !== 'nuke') continue;
      out.push({ owner: p.owner, mine: p.owner === this._pid, x: p.x, y: p.y, tx: p.tx, ty: p.ty, timeLeft: Math.max(0, p.dur - p.t), claimed: !!p.claimed });
    }
    return out;
  }
}

function applyFilter(list, filter) {
  if (!filter) return list;
  if (typeof filter === 'string') return list.filter((v) => v.type === filter);
  if (Array.isArray(filter)) return list.filter((v) => filter.includes(v.type));
  return list.filter(filter);
}
function toId(x) { return x && typeof x === 'object' ? x.id : x; }
function toIds(x) { return (Array.isArray(x) ? x : [x]).map(toId).filter((v) => v != null); }

export { TERRAIN_NAMES, T as TERRAIN };
