// Разведданные ИИ: что видит команда сейчас + память о последних замеченных врагах/зданиях,
// вероятные базы (map.starts), сетка «когда последний раз видели» для поиска, тревоги.
// Источники только честные: game.list + isEntityVisibleTo(team) и события о собственных сущностях.
import { isEntityVisibleTo } from '../world/fog.js';
import { stats, d2 } from './util.js';

const UNIT_MEMORY = 75;       // с — сколько помним подвижный юнит после потери из виду
const GRID = 320;             // px — ячейка сетки разведки

export class Intel {
  constructor(ai) {
    this.ai = ai;
    const g = ai.game, map = g.map;
    this.mem = new Map();          // id -> {id,type,def,owner,x,y,hp,seen,building,armed}
    this.visible = [];             // видимые сейчас враги (сущности)
    this.gw = Math.ceil(map.width / GRID); this.gh = Math.ceil(map.height / GRID);
    this.seenAt = new Float32Array(this.gw * this.gh).fill(-1e9);
    this.alerts = [];              // {x,y,t,building,attackerId}
    // вероятные базы врагов: старты карты, кроме своего
    const me = g.players[ai.pid].start;
    this.candidates = map.starts.filter((s) => !me || d2(s.x, s.y, me.x, me.y) > 200 * 200).map((s) => ({ x: s.x, y: s.y, cleared: false }));
    this.comp = emptyComp();
    this.compTotal = 0;
  }

  onDamaged(e, attacker) {
    if (e.owner !== this.ai.pid) return;
    const t = this.ai.game.time;
    // не спамим: одна тревога на сущность за 2 с
    if (e.ai.alertT && t - e.ai.alertT < 2) return;
    e.ai.alertT = t;
    let ax = e.x, ay = e.y, aid = null;
    if (attacker && !attacker.dead && isEntityVisibleTo(this.ai.game, attacker, this.ai.team)) { ax = attacker.x; ay = attacker.y; aid = attacker.id; }
    this.alerts.push({ x: ax, y: ay, vx: e.x, vy: e.y, t, building: !!e.def.isBuilding, attackerId: aid, victim: e.id });
    if (this.alerts.length > 40) this.alerts.splice(0, this.alerts.length - 40);
  }

  onDestroyed(e) {
    const r = this.mem.get(e.id);
    if (r && this.ai.game.isVisible(this.ai.team, e.x, e.y)) this.mem.delete(e.id);
  }

  /** Полное обновление (стратегический шаг): один проход по game.list. */
  update() {
    const ai = this.ai, g = ai.game, team = ai.team, now = g.time;
    const vis = this.visible; vis.length = 0;
    for (const e of g.list) {
      if (e.dead || e.team === team || e.owner < 0 || !g.areEnemies(ai.pid, e.owner)) continue;
      if (!isEntityVisibleTo(g, e, team)) continue;
      vis.push(e);
      let r = this.mem.get(e.id);
      if (!r) { r = { id: e.id }; this.mem.set(e.id, r); }
      r.type = e.type; r.def = e.def; r.owner = e.owner; r.x = e.x; r.y = e.y; r.hp = e.hp; r.seen = now;
      r.building = !!e.def.isBuilding; r.armed = stats(e.def).armed; r.built = e.built;
    }
    // забываем: здания — если место видно, а здания нет; юниты — по времени или если место видно
    for (const [id, r] of this.mem) {
      if (r.seen === now) continue;
      const ent = g.get(id);
      if (r.building) {
        if (!ent || ent.owner !== r.owner) { if (g.isVisible(team, r.x, r.y)) this.mem.delete(id); }
        else if (g.isVisible(team, r.x, r.y) && ent.def.stealth !== true) this.mem.delete(id);
      } else if (now - r.seen > UNIT_MEMORY || g.isVisible(team, r.x, r.y)) this.mem.delete(id);
      if (g.players[r.owner]?.defeated) this.mem.delete(id);
    }
    // сетка разведки
    const W = this.gw;
    for (let cy = 0; cy < this.gh; cy++) for (let cx = 0; cx < W; cx++) {
      const x = (cx + 0.5) * GRID, y = (cy + 0.5) * GRID;
      if (g.isVisible(team, x, y)) this.seenAt[cy * W + cx] = now;
    }
    // вероятные базы: если место осмотрено и зданий врага рядом не видно — вычеркнуть
    for (const c of this.candidates) {
      if (c.cleared) continue;
      if (g.isVisible(team, c.x, c.y) && !this.anyBuildingNear(c.x, c.y, 450)) c.cleared = true;
    }
    // если все вычеркнуты, а врагов не нашли — вернуть (мог отстроиться)
    if (this.candidates.length && this.candidates.every((c) => c.cleared) && !this.hasKnownBuildings()) {
      if (now - (this.resetT || 0) > 120) { this.resetT = now; for (const c of this.candidates) c.cleared = false; }
    }
    // старые тревоги
    while (this.alerts.length && now - this.alerts[0].t > 12) this.alerts.shift();
    this.computeComp(now);
  }

  computeComp(now) {
    const c = emptyComp();
    let tot = 0;
    for (const r of this.mem.values()) {
      const def = r.def; if (!def) continue;
      const cost = def.cost || 0;
      if (r.building) {
        if (def.weapons.length) {
          const s = stats(def);
          if (s.aa && !s.surface) c.aaTurret += cost; else c.turret += cost;
          if (s.aa) c.aa += cost * 0.6;
        }
        c.buildings += cost;
        continue;
      }
      if (!r.armed) continue;
      const s = stats(def);
      if (def.category === 'experimental') c.exp += cost;
      if (def.move === 'air') c.air += cost;
      else if (def.layer === 'sub') c.sub += cost;
      else if (def.layer === 'sea') c.sea += cost;
      else if (def.move === 'hover') c.hover += cost;
      else c.land += cost;
      if (s.arty) c.arty += cost;
      if (s.aa) c.aa += cost * (s.surface ? 0.5 : 1);
      if (def.hp >= 900) c.heavy += cost;
      tot += cost;
    }
    this.comp = c;
    this.compTotal = tot;
    // накопительная память «видели авиацию/флот когда-либо»
    if (c.air > 0) this.sawAir = now;
    if (c.sea + c.sub > 0) this.sawNavy = now;
  }

  anyBuildingNear(x, y, r) {
    const r2 = r * r;
    for (const m of this.mem.values()) if (m.building && d2(m.x, m.y, x, y) < r2) return true;
    return false;
  }
  hasKnownBuildings() { for (const m of this.mem.values()) if (m.building) return true; return false; }

  /** Записи памяти, удовлетворяющие фильтру. */
  records(filter) { const out = []; for (const m of this.mem.values()) if (!filter || filter(m)) out.push(m); return out; }

  /** Сила известных вооружённых врагов рядом с точкой (по памяти). */
  powerNear(x, y, r, maxAge = 40) {
    const now = this.ai.game.time, r2 = r * r;
    let p = 0;
    for (const m of this.mem.values()) {
      if (!m.armed || (!m.building && now - m.seen > maxAge)) continue;
      if (m.building && m.built < 1) continue;
      if (d2(m.x, m.y, x, y) > r2) continue;
      p += stats(m.def).power * Math.max(0.2, m.hp / m.def.hp);
    }
    return p;
  }

  /** Есть ли угроза у точки (вооружённые враги в памяти за последние maxAge с). */
  dangerAt(x, y, r = 380, maxAge = 45) { return this.powerNear(x, y, r, maxAge); }

  /** Самая «старая» по разведке ячейка (с учётом расстояния), подходящая под фильтр. */
  oldestCell(fromX, fromY, filter = null) {
    let best = null, bs = Infinity;
    const now = this.ai.game.time;
    for (let cy = 0; cy < this.gh; cy++) for (let cx = 0; cx < this.gw; cx++) {
      const x = (cx + 0.5) * GRID, y = (cy + 0.5) * GRID;
      if (filter && !filter(x, y)) continue;
      const age = Math.min(600, now - this.seenAt[cy * this.gw + cx]);
      const s = -age * 4 + Math.sqrt(d2(fromX, fromY, x, y)) * 0.25;
      if (s < bs) { bs = s; best = { x, y }; }
    }
    return best;
  }

  /** Оценка базы врага: известные здания (центр масс вокруг ЦК/заводов) или вероятный старт. */
  enemyBaseTargets() {
    const out = [];
    for (const m of this.mem.values()) if (m.building) out.push(m);
    return out;
  }
}

function emptyComp() {
  return { land: 0, hover: 0, air: 0, sea: 0, sub: 0, arty: 0, aa: 0, heavy: 0, exp: 0, turret: 0, aaTurret: 0, buildings: 0 };
}
