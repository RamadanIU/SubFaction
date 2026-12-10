// Планировщик построек: какие здания нужны сейчас (с приоритетами) и где их ставить.
// Размещение — через map.findBuildSpot с зазором (margin), чтобы не запирать проходы.
// Запросы исполняет economy.js (назначает строителей).
import { UNITS } from '../data/units.js';
import { d2 } from './util.js';

const FACTORY_KEYS = { land: 'land_factory', air: 'air_factory', sea: 'shipyard' };
const FAMILY = {
  land_factory: 'land', land_factory_t2: 'land', air_factory: 'air', air_factory_t2: 'air',
  shipyard: 'sea', shipyard_t2: 'sea', exp_factory: 'exp',
};

export class Planner {
  constructor(ai) {
    this.ai = ai;
    this.requests = [];
    this.spotFail = new Map();   // key -> time последней неудачи поиска места
    this.side = 1;
    this.richSince = null;
  }

  famCount(fam, includeSites = true) {
    const ai = this.ai;
    let n = 0;
    for (const [k, f] of Object.entries(FAMILY)) if (f === fam) n += includeSites ? ai.countAll(k) : ai.count(k);
    return n;
  }

  /** Желаемое число заводов каждого семейства. */
  factoryPlan() {
    const ai = this.ai, p = ai.p, t = ai.game.time, inc = ai.income, mode = ai.mode;
    let n = Math.round(inc / 24);
    if (ai.credits > 2500) {
      if (this.richSince == null) this.richSince = t;
      if (t - this.richSince > 25) n += 1 + Math.floor((ai.credits - 2500) / 2500);
    } else this.richSince = null;
    const cap = p.maxFactories + Math.min(4, Math.floor(ai.credits / 2500)) + Math.floor(Math.max(0, inc - 100) / 60);
    n = Math.max(1, Math.min(cap, n));
    this.factoryCap = cap;
    const plan = { land: 0, air: 0, sea: 0 };
    const naval = mode.navalViable && p.navalShare > 0;
    const enemyNavy = ai.intel.sawNavy && t - ai.intel.sawNavy < 240;
    if (mode.island) {
      // острова: ховеры (танковый завод), флот и авиация
      plan.land = 1;
      if (naval) plan.sea = Math.max(1, Math.round((n - 1) * 0.5));
      plan.air = Math.max(n >= 2 ? 1 : 0, n - plan.land - plan.sea);
      if (!naval) plan.air = Math.max(1, n - 1);
      if (!mode.hoverPath) { plan.land = 1; plan.air = Math.max(1, n - 1 - plan.sea); }
    } else {
      plan.air = n >= 2 ? Math.max(t > 240 ? 1 : 0, Math.round(n * p.airShare)) : 0;
      if (naval && (enemyNavy || (n >= 3 && t > 420))) plan.sea = enemyNavy ? Math.max(1, Math.round(n * 0.3)) : 1;
      plan.land = Math.max(1, n - plan.air - plan.sea);
    }
    if (p.sloppy && n >= 2 && plan.air === 0 && ai.rand.next() < 0.02) plan.air = 1;
    return plan;
  }

  /** Перестроить список запросов. */
  update() {
    const ai = this.ai, p = ai.p, t = ai.game.time;
    const R = this.requests; R.length = 0;
    const own = ai.own;
    const ext = own.extractors.length;
    const inc = ai.income;

    // --- заводы ---
    const plan = this.factoryPlan();
    const order = ai.mode.island ? ['land', 'sea', 'air'] : ['land', 'air', 'sea'];
    let anyFactory = this.famCount('land') + this.famCount('air') + this.famCount('sea');
    const firstOk = ext >= 1 || t > 25 || ai.credits > 3200;
    for (const fam of order) {
      const have = this.famCount(fam);
      if (have >= plan[fam]) continue;
      if (!anyFactory && !firstOk) break;
      const first = anyFactory === 0;
      // не больше одного нового завода одновременно
      if (own.sites.some((s) => FAMILY[s.type])) break;
      R.push({ key: FACTORY_KEYS[fam], pri: first ? 90 : 60 - have * 5, tag: 'factory' });
      anyFactory++;
      break;
    }
    // --- потерян ЦК: отстроить, если есть деньги ---
    if (!own.hq && ai.countAll('hq') === 0 && ai.credits > 1200 && own.builders.length) R.push({ key: 'hq', pri: 75, helpers: 2, anchor: { x: ai.home.x, y: ai.home.y } });
    // --- оборона, радар, ремонт ---
    ai.defense.requests(R);
    if (!p.sloppy && t > 330 && inc > 40 && !ai.pressure && ai.countAll('radar') === 0) R.push({ key: 'radar', pri: 30 });
    if (p.micro || ai.difficulty === 'normal') {
      if (own.army.length >= 10 && !ai.pressure && ai.countAll('repair_bay') === 0 && t > 300) R.push({ key: 'repair_bay', pri: 35, anchor: this.frontAnchor(170) });
    }
    // --- технологии ---
    ai.tech.requests(R);
    ai.strategicW?.requests(R);
    R.sort((a, b) => b.pri - a.pri);
  }

  frontAnchor(dist, lateral = 0) {
    const ai = this.ai;
    return { x: ai.home.x + ai.front.x * dist + ai.perp.x * lateral, y: ai.home.y + ai.front.y * dist + ai.perp.y * lateral };
  }

  /** Точка-ориентир для типа здания. */
  anchorFor(key) {
    const ai = this.ai, h = ai.home, f = ai.front, pp = ai.perp;
    this.side = -this.side;
    const s = this.side;
    switch (key) {
      case 'land_factory': return { x: h.x - f.x * 30 + pp.x * s * 150, y: h.y - f.y * 30 + pp.y * s * 150 };
      case 'air_factory': return { x: h.x - f.x * 170 + pp.x * s * 110, y: h.y - f.y * 170 + pp.y * s * 110 };
      case 'exp_factory': return { x: h.x - f.x * 200 + pp.x * s * 200, y: h.y - f.y * 200 + pp.y * s * 200 };
      case 'fabricator': return { x: h.x - f.x * 220 + pp.x * s * 60, y: h.y - f.y * 220 + pp.y * s * 60 };
      case 'radar': return { x: h.x + f.x * 90 + pp.x * s * 90, y: h.y + f.y * 90 + pp.y * s * 90 };
      case 'repair_bay': return this.frontAnchor(170, s * 60);
      default: return { x: h.x, y: h.y };
    }
  }

  /** Найти место для здания. Возвращает {x,y} или null. */
  findSpot(key, anchor, builder, radius = 700) {
    const ai = this.ai, g = ai.game, def = UNITS[key];
    if (!def) return null;
    const fk = key + ':' + Math.round(anchor.x / 200) + ':' + Math.round(anchor.y / 200);
    const failT = this.spotFail.get(fk);
    if (failT != null && g.time - failT < 30) return null;
    let spot = null;
    if (def.placement === 'water') spot = ai.naval.shipyardSpot(builder, key);
    else {
      const big = def.footprint[0] >= 3;
      const margin = big ? 2 : 1;
      const bmove = builder ? builder.def.move : 'land';
      const filter = (x, y) => {
        try { return ai.pf.reachable(bmove, builder ? builder.x : ai.home.x, builder ? builder.y : ai.home.y + 60, x, y); } catch (e) { return true; }
      };
      spot = ai.map.findBuildSpot(def, anchor.x, anchor.y, radius, { game: g, margin, filter, minDist: big ? 0 : 0 });
      if (!spot && margin > 1) spot = ai.map.findBuildSpot(def, anchor.x, anchor.y, radius, { game: g, margin: 1, filter });
    }
    if (!spot) this.spotFail.set(fk, g.time);
    return spot;
  }

  familyOf(key) { return FAMILY[key]; }
}

export { FAMILY };
