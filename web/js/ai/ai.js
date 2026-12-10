// ИИ-противник Steel Front. Владелец: «ИИ». Без DOM.
//
// Архитектура (каждый модуль — отдельный файл в js/ai/):
//   ai.js         — AIController: троттлинг, снимок своих сущностей, анализ карты, связка модулей
//   profiles.js   — параметры сложностей (easy/normal/hard/brutal)
//   intel.js      — разведданные: видимое сейчас + память, вероятные базы, тревоги, состав армии врага
//   economy.js    — строители: экстракторы, назначение задач, ремонт/помощь, безопасность
//   planner.js    — что и где строить (порядок построек, размещение через map.findBuildSpot)
//   defense.js    — турели/ПВО у базы и удалённых экстракторов, оценка угроз базе
//   tech.js       — улучшения заводов (T2), экстракторов, турелей; экспериментальный цех
//   production.js — очереди заводов: состав армии по контр-разведке
//   military.js   — отряды: оборона, основная армия (волны), рейды, авиация, флот, микро
//   scouting.js   — разведка ранним юнитом/авиаразведчиком
//   naval.js      — анализ моря (верфь, достижимость врага по воде), морские цели
//   strategic.js  — ПРО и ядерная шахта (заряд, выбор цели по разведданным, пуск)
//
// Честность: ИИ отдаёт приказы только через game.issue(pid, cmd), врагов видит только через
// туман своей команды (isEntityVisibleTo) и помнит последние замеченные позиции. Известны:
// карта местности, map.starts (вероятные базы), публичные поля игроков (defeated).
// Бонус 'brutal': +25% к доходу — каждый тик ИИ начисляет себе game.earn(pid, income*0.25*dt).
// Это единственное «читерство», оно задаётся profiles.js (incomeBonus) и видно в stats.earned.
//
// Производительность: стратегический шаг (раз в 0.5–3 с) делает один проход по game.list;
// тактический (раз в 0.25–1.5 с) работает только с отрядами и game.query. Шаги разных ИИ
// разнесены по тикам (смещение по playerId).
import { getProfile } from './profiles.js';
import { Intel } from './intel.js';
import { Economy } from './economy.js';
import { Planner } from './planner.js';
import { Defense } from './defense.js';
import { Tech } from './tech.js';
import { Production } from './production.js';
import { Military } from './military.js';
import { Scouting } from './scouting.js';
import { Naval } from './naval.js';
import { Strategic } from './strategic.js';
import { AIRandom, d2, stats, rawPower } from './util.js';

export class AIController {
  constructor(game, playerId, difficulty) {
    this.game = game;
    this.pid = this.playerId = playerId;
    this.difficulty = difficulty || 'normal';
    this.p = getProfile(this.difficulty);
    this.player = game.players[playerId];
    this.team = this.player.team;
    this.map = game.map;
    this.pf = game.pathfinder;
    this.rand = new AIRandom((game.seed ^ (playerId * 2654435761)) >>> 0);
    this.state = 'init';
    this.stratTicks = Math.max(1, Math.round(this.p.stratPeriod * 30));
    this.tactTicks = Math.max(1, Math.round(this.p.tactPeriod * 30));
    this.offset = (playerId * 7 + 3) % this.stratTicks;
    this.tactOffset = (playerId * 5 + 1) % this.tactTicks;
    this.perf = { calls: 0, ms: 0, max: 0, strat: 0, tact: 0 };
    this.own = null;
    this.ready = false;
    this.unsubs = [];
    this.lastStratTime = 0;

    this.intel = new Intel(this);
    this.naval = new Naval(this);
    this.economy = new Economy(this);
    this.planner = new Planner(this);
    this.defense = new Defense(this);
    this.tech = new Tech(this);
    this.production = new Production(this);
    this.military = new Military(this);
    this.scouting = new Scouting(this);
    this.strategicW = new Strategic(this);

    this.unsubs.push(game.on('damaged', (e, a) => { if (e.owner === this.pid) this.intel.onDamaged(e, a); }));
    this.unsubs.push(game.on('destroyed', (e) => {
      if (e.owner !== this.pid) this.intel.onDestroyed(e);
      else this.onOwnLost(e);
    }));
  }

  /** Вызывается каждый тик из game.step(). */
  update(dt) {
    const g = this.game;
    if (this.player.defeated || g.over) return;
    // бонус дохода brutal: честно через game.earn (см. шапку файла)
    if (this.p.incomeBonus > 0 && this.player.income > 0) g.earn(this.pid, this.player.income * this.p.incomeBonus * dt);
    const t = g.tick;
    const doStrat = !this.ready || (t + this.offset) % this.stratTicks === 0;
    let doTact = (t + this.tactOffset) % this.tactTicks === 0;
    if (doStrat && doTact && this.ready) { this.tactPending = true; doTact = false; }
    else if (this.tactPending && !doStrat) { doTact = true; this.tactPending = false; }
    if (!doStrat && !doTact) return;
    const t0 = now();
    if (doStrat) {
      if (!this.ready) this.init();
      if (!(this.p.skipChance && this.rand.next() < this.p.skipChance)) this.strategic();
      this.perf.strat++;
    } else if (doTact) {
      this.tactical();
      this.perf.tact++;
    }
    const ms = now() - t0;
    this.perf.calls++; this.perf.ms += ms; if (ms > this.perf.max) this.perf.max = ms;
  }

  init() {
    this.ready = true;
    this.home = { x: this.player.start?.x ?? this.map.width / 2, y: this.player.start?.y ?? this.map.height / 2 };
    this.refresh();
    const hq = this.own.hq || this.own.buildings[0] || this.own.units[0];
    const s = this.player.start || hq || { x: this.map.width / 2, y: this.map.height / 2 };
    this.home = { x: hq ? hq.x : s.x, y: hq ? hq.y : s.y };
    this.analyzeMap();
  }

  /** Анализ карты один раз: направление на врага, связность, море. */
  analyzeMap() {
    const g = this.game, pf = this.pf, home = this.home;
    const cands = this.intel.candidates;
    let near = null, nd = Infinity;
    for (const c of cands) { const d = d2(c.x, c.y, home.x, home.y); if (d < nd) { nd = d; near = c; } }
    const tx = near ? near.x : this.map.width / 2, ty = near ? near.y : this.map.height / 2;
    const l = Math.hypot(tx - home.x, ty - home.y) || 1;
    this.front = { x: (tx - home.x) / l, y: (ty - home.y) / l };
    this.perp = { x: -this.front.y, y: this.front.x };
    this.enemyDist = l;
    const hy = home.y + 60;
    const reach = (move) => cands.some((c) => { try { return pf.reachable(move, home.x, hy, c.x, c.y + 60); } catch (e) { return false; } });
    const landPath = this.map.landConnected !== false && reach('land');
    const hoverPath = reach('hover');
    this.mode = { landPath, hoverPath, island: !landPath };
    this.naval.analyze();
    this.mode.navalViable = this.naval.viable;
  }

  /** Снимок своих сущностей (стратегический шаг): один проход по game.list. */
  refresh() {
    const g = this.game, pid = this.pid;
    const own = {
      units: [], buildings: [], byType: Object.create(null), builders: [], factories: [], sites: [],
      hq: null, army: [], extractors: [], turrets: [], countAll: Object.create(null),
    };
    for (const e of g.list) {
      if (e.dead || e.owner !== pid) continue;
      const d = e.def;
      own.countAll[e.type] = (own.countAll[e.type] || 0) + 1;
      if (d.isBuilding) {
        own.buildings.push(e);
        if (e.built < 1) { own.sites.push(e); continue; }
        (own.byType[e.type] || (own.byType[e.type] = [])).push(e);
        if (d.isHQ && !own.hq) own.hq = e;
        if (d.builds) own.factories.push(e);
        if (d.placement === 'pool') own.extractors.push(e);
        if (d.weapons.length && !d.isHQ) own.turrets.push(e);
      } else {
        if (e.carriedBy != null) continue;
        own.units.push(e);
        (own.byType[e.type] || (own.byType[e.type] = [])).push(e);
        if (d.canBuild) own.builders.push(e);
        else if (d.weapons.length && !d.transport) own.army.push(e);
      }
    }
    this.own = own;
    if (own.hq) { this.home.x = own.hq.x; this.home.y = own.hq.y; }
    else if (this.home && own.buildings.length && !own.buildings.some((b) => d2(b.x, b.y, this.home.x, this.home.y) < 400 * 400)) {
      const b = own.buildings.find((x) => x.def.builds) || own.buildings[0];
      this.home.x = b.x; this.home.y = b.y;
    }
  }

  count(type) { return this.own.byType[type]?.length || 0; }
  /** Построенные + каркасы + назначенные строителям (ещё без каркаса). */
  countAll(type) {
    let n = this.own.countAll[type] || 0;
    for (const b of this.own.builders) { const o = b.orders[0]; if (o && o.type === 'build' && o.unit === type && !o.siteId) n++; }
    return n;
  }
  hasAny(...types) { for (const t of types) if (this.count(t)) return true; return false; }
  get credits() { return this.player.credits; }
  get income() { return this.player.income; }
  hasT2() { return this.hasAny('land_factory_t2', 'air_factory_t2', 'shipyard_t2'); }

  strategic() {
    this.refresh();
    this.intel.update();
    this.defense.assess();
    this.assessPressure();
    this.economy.update();
    this.tech.update();
    this.strategicW.update();
    this.production.update();
    this.scouting.update();
    this.military.strategic();
    this.lastStratTime = this.game.time;
  }

  /** Давление: известная армия врага сильнее нашей — приоритет армии над инфраструктурой. */
  assessPressure() {
    const now = this.game.time;
    let en = 0;
    for (const r of this.intel.mem.values()) if (!r.building && r.armed && now - r.seen < 90) en += stats(r.def).power * Math.max(0.3, r.hp / r.def.hp);
    const my = rawPower(this.own.army);
    this.enemyArmyPower = en; this.myArmyPower = my;
    this.pressure = en > my * 1.1 && en > 150;
  }

  tactical() {
    if (!this.own) return;
    this.defense.quickAssess();
    this.military.tactical();
    this.economy.tactical();
  }

  onOwnLost(e) {
    if (e.ai && e.ai.task) this.economy.onBuilderLost?.(e);
  }

  /** Быстрый фильтр достижимости по компонентам связности (для переборов ячеек). */
  reachFilter(move, fx, fy) {
    if (move === 'air') return () => true;
    const pf = this.pf;
    const sp = pf.nearestPassable(move, fx, fy, 6);
    if (!sp) return () => false;
    const comp = pf.componentId(move, sp.x, sp.y);
    return (x, y) => {
      let id = pf.componentId(move, x, y);
      if (id < 0) { const np = pf.nearestPassable(move, x, y, 6); if (!np) return false; id = pf.componentId(move, np.x, np.y); }
      return id === comp;
    };
  }

  issue(cmd) { return this.game.issue(this.pid, cmd); }

  /** Краткое состояние для логов/отладки. */
  describe() {
    const m = this.military;
    return {
      state: this.state,
      main: m?.main ? `${m.main.state}:${m.main.ids.size}+${m.reserve.ids.size}` : '-',
      wave: m?.wave ?? 0,
      def: m?.defense ? m.defense.ids.size : 0,
      raid: m?.raid ? m.raid.ids.size : 0,
      air: m?.air ? m.air.ids.size : 0,
      navy: m?.navy ? m.navy.ids.size : 0,
      threat: Math.round(this.defense?.threatPower || 0),
      drops: m?.drops || 0,
    };
  }

  dispose() { for (const u of this.unsubs) u(); this.unsubs.length = 0; }
}

const now = (typeof performance !== 'undefined' && performance.now) ? () => performance.now() : () => Date.now();
