// «Непобедимый»: планировщик построек. Без DOM.
// Число заводов — по способности тратить: завод выпускает ~20 кр./с техники, заводов столько, чтобы
// не копить деньги. Укрепления — из fortify.js, технологии — из tech.js, ракетное оружие — общий strategic.js.
import { Planner, FAMILY } from '../planner.js';

const KN = (typeof process !== 'undefined' && process.env?.INV_KN) ? Object.fromEntries(process.env.INV_KN.split(',').map((kv) => { const [k, v] = kv.split('='); return [k, v === undefined ? 1 : +v]; })) : {};

const FACTORY_KEYS = { land: 'land_factory', air: 'air_factory', sea: 'shipyard' };

export class InvPlanner extends Planner {
  factoryPlan() {
    const ai = this.ai, t = ai.game.time, inc = ai.income, mode = ai.mode;
    let n = Math.round((inc + Math.min(ai.credits, 4000) / 120) / (KN.fdiv ?? 23));
    if (t < 85) n = Math.min(n, 1);
    else if (t < 150) n = Math.min(n, 2);
    n = Math.max(1, Math.min(ai.p.maxFactories + Math.floor(Math.max(0, inc - 120) / 50), n));
    const plan = { land: 0, air: 0, sea: 0 };
    const naval = mode.navalViable && ai.p.navalShare > 0;
    const enemyNavy = ai.intel.sawNavy && t - ai.intel.sawNavy < 240;
    const sawAir = ai.intel.sawAir != null && t - ai.intel.sawAir < 300;
    if (mode.island) {
      plan.land = 1;
      if (naval) plan.sea = Math.max(1, Math.round((n - 1) * 0.5));
      plan.air = Math.max(n >= 2 ? 1 : 0, n - plan.land - plan.sea);
      if (!naval) plan.air = Math.max(1, n - 1);
      if (!mode.hoverPath) { plan.land = 1; plan.air = Math.max(1, n - 1 - plan.sea); }
    } else {
      // авиазавод — когда противник летает (перехватчики) или позже для ударов по артиллерии/строителям
      // авиазавод рано: ударные вертолёты — главный козырь против армии без ПВО
      plan.air = (n >= 3 || (n >= 2 && t > 140) || (sawAir && ai.intel.comp.air > 1200 && n >= 2)) ? Math.max(1, Math.round(n * (KN.air ?? 0.4))) : 0;
      if (KN.air === 0) plan.air = 0;
      if (naval && (enemyNavy || (n >= 4 && t > 480))) plan.sea = enemyNavy ? Math.max(1, Math.round(n * 0.3)) : 1;
      plan.land = Math.max(1, n - plan.air - plan.sea);
    }
    this.factoryCap = n;
    return plan;
  }

  update() {
    const ai = this.ai, t = ai.game.time;
    const R = this.requests; R.length = 0;
    const own = ai.own;
    const plan = this.factoryPlan();
    const order = ai.mode.island ? ['land', 'sea', 'air'] : (this.famCount('land') >= 2 ? ['air', 'land', 'sea'] : ['land', 'air', 'sea']);
    let anyFactory = this.famCount('land') + this.famCount('air') + this.famCount('sea');
    const firstOk = own.extractors.length >= 2 || t > 22;
    for (const fam of order) {
      const have = this.famCount(fam);
      if (have >= plan[fam]) continue;
      if (!anyFactory && !firstOk) break;
      if (own.sites.some((s) => FAMILY[s.type])) break;
      const first = anyFactory === 0;
      R.push({ key: FACTORY_KEYS[fam], pri: first ? 90 : ((have === 1 && fam === 'land') || (have === 0 && fam === 'air') ? 81 : 67 - have * 3), helpers: first ? 1 : ((have === 1 && fam === 'land') || (have === 0 && fam === 'air') ? 2 : 0), anchor: this.anchorFor(FACTORY_KEYS[fam]) });
      break;
    }
    if (!own.hq && ai.countAll('hq') === 0 && ai.credits > 1500 && own.builders.length >= 2) R.push({ key: 'hq', pri: 74, helpers: 2, anchor: { x: ai.home.x, y: ai.home.y } });
    ai.defense.requests(R);
    ai.tech.requests(R);
    ai.strategicW?.requests(R);
    R.sort((a, b) => b.pri - a.pri);
  }

  /** Заводы — позади турельного пояса, по бокам от ЦК. */
  anchorFor(key) {
    const ai = this.ai, h = ai.home, f = ai.front, pp = ai.perp;
    this.side = -this.side;
    const s = this.side;
    switch (key) {
      case 'land_factory': return { x: h.x - f.x * 60 + pp.x * s * 150, y: h.y - f.y * 60 + pp.y * s * 150 };
      case 'air_factory': return { x: h.x - f.x * 190 + pp.x * s * 120, y: h.y - f.y * 190 + pp.y * s * 120 };
      case 'exp_factory': return { x: h.x - f.x * 220 + pp.x * s * 200, y: h.y - f.y * 220 + pp.y * s * 200 };
      case 'fabricator': return { x: h.x - f.x * 240 + pp.x * s * 70, y: h.y - f.y * 240 + pp.y * s * 70 };
      case 'radar': return { x: h.x + f.x * 110 + pp.x * s * 90, y: h.y + f.y * 110 + pp.y * s * 90 };
      default: return super.anchorFor(key);
    }
  }
}
