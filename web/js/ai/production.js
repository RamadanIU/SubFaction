// Производство: очереди заводов. Состав армии — по контр-разведке (что видели у врага):
// ПВО против авиации, артиллерия против турелей/зданий, тяжёлые против тяжёлых, подлодки
// против флота, ховеры/авиация/флот на картах без сухопутной связи.
import { UNITS } from '../data/units.js';
import { stats } from './util.js';

export class Production {
  constructor(ai) { this.ai = ai; this.rallyKey = new Map(); }

  update() {
    const ai = this.ai, g = ai.game, own = ai.own;
    const cap = g.cfg.unitCap || 250;
    const units = own.units.length;
    for (const f of own.factories) {
      if (f.def.isHQ || f.upgrading) continue;
      this.setRally(f);
      if (units >= cap - 2) continue;
      let want = ai.p.queue + (ai.credits > 2500 ? 1 : 0);
      if (ai.credits < 40 && ai.income < 40) want = Math.min(want, 1);
      if (f.queue.length >= want) continue;
      const key = this.pick(f);
      if (!key) continue;
      // резерв на технологии: не начинаем новое, пока не накопили (кроме срочной нужды и строителей)
      const reserve = ai.reserve || 0;
      if (reserve && ai.credits < reserve && !UNITS[key].canBuild) {
        const urgent = ai.defense.threatPower > 0 || own.army.length < 4;
        if (!urgent && (f.queue.length > 0 || ai.credits < reserve * 0.6)) continue;
      }
      ai.issue({ type: 'produce', id: f.id, unit: key });
    }
  }

  setRally(f) {
    const ai = this.ai;
    const pt = ai.military.rallyFor(f);
    if (!pt) return;
    const k = Math.round(pt.x / 40) * 10000 + Math.round(pt.y / 40);
    if (this.rallyKey.get(f.id) === k) return;
    this.rallyKey.set(f.id, k);
    ai.issue({ type: 'rally', id: f.id, x: pt.x, y: pt.y });
  }

  can(f, key) { return f.def.builds.includes(key) && (!UNITS[key].requires || this.ai.hasAny(...UNITS[key].requires)); }

  /** Выбор категории по дефициту относительно желаемых долей. */
  byDeficit(shares, counts) {
    let tot = 0; for (const k in counts) tot += counts[k];
    let best = null, bd = -Infinity;
    for (const k in shares) {
      if (shares[k] <= 0) continue;
      const def = shares[k] * (tot + 1) - (counts[k] || 0);
      if (def > bd) { bd = def; best = k; }
    }
    return best;
  }

  armyCount(types) { let n = 0; for (const t of types) n += this.ai.countAll(t); return n; }

  enemyShares() {
    const c = this.ai.intel.comp;
    const army = c.land + c.hover + c.air + c.sea + c.sub + 1;
    return { air: c.air / army, sea: (c.sea + c.sub) / army, sub: c.sub / army, heavy: c.heavy / army, turret: c.turret, aa: c.aa, buildings: c.buildings };
  }

  pick(f) {
    const ai = this.ai;
    const fam = ai.planner.familyOf(f.type);
    // разведка
    const sc = ai.scouting.wantUnit(f);
    if (sc && this.can(f, sc)) return sc;
    if (fam === 'land') return this.pickLand(f);
    if (fam === 'air') return this.pickAir(f);
    if (fam === 'sea') return this.pickSea(f);
    if (fam === 'exp') return this.pickExp(f);
    return null;
  }

  pickLand(f) {
    const ai = this.ai, p = ai.p, es = this.enemyShares();
    const t2 = this.can(f, 'heavy_tank');
    const island = ai.mode.island;
    const sawAir = ai.intel.sawAir != null && ai.game.time - ai.intel.sawAir < 300;
    // рейдеры (hard+)
    if (p.raid && !island && ai.military.raidShort() > 0 && ai.game.time > 360 && ai.own.army.length > 12) return t2 && ai.rand.next() < 0.5 ? 'heavy_hover' : 'hover_tank';
    if (island) {
      // сухопутные не доберутся: ховеры; ПВО только для обороны острова
      if (sawAir && this.armyCount(['aa_vehicle']) < 2 + Math.round(es.air * 4)) return 'aa_vehicle';
      if (!ai.mode.hoverPath) return this.armyCount(['light_tank']) < 4 ? 'light_tank' : null;
      if (ai.military.dropWants?.() && this.armyCount(['light_tank', 'heavy_tank']) < 8) return t2 ? 'heavy_tank' : 'light_tank';
      return t2 && ai.rand.next() < 0.6 ? 'heavy_hover' : 'hover_tank';
    }
    if (p.sloppy && ai.rand.next() < 0.5) return ai.rand.pick(t2 ? ['light_tank', 'artillery', 'heavy_tank', 'light_tank'] : ['light_tank', 'light_tank', 'artillery', 'scout_buggy']);
    const shares = { direct: 1, arty: 0.16, aa: 0 };
    if (sawAir) shares.aa = Math.min(0.4, Math.max(0.12, es.air * 0.9));
    if (es.turret > 800) shares.arty += 0.1;
    if (es.turret > 2500) shares.arty += 0.1;
    shares.direct = 1 - shares.arty - shares.aa;
    const counts = {
      direct: this.armyCount(['light_tank', 'heavy_tank', 'hover_tank', 'heavy_hover']),
      arty: this.armyCount(['artillery', 'mlrs']),
      aa: this.armyCount(['aa_vehicle']),
    };
    const cat = this.byDeficit(shares, counts);
    if (cat === 'aa') return 'aa_vehicle';
    if (cat === 'arty') return t2 && this.armyCount(['mlrs']) <= this.armyCount(['artillery']) ? 'mlrs' : 'artillery';
    if (t2) return ai.rand.next() < 0.72 ? 'heavy_tank' : 'light_tank';
    return 'light_tank';
  }

  pickAir(f) {
    const ai = this.ai, es = this.enemyShares();
    const t2 = this.can(f, 'bomber');
    const sawAir = ai.intel.sawAir != null && ai.game.time - ai.intel.sawAir < 300;
    if (ai.military.dropWants?.() === 'air' && ai.countAll('air_transport') < 2) return 'air_transport';
    const shares = { aa: sawAir ? Math.min(0.55, Math.max(0.2, es.air)) : 0.0, strike: 1 };
    shares.strike = 1 - shares.aa;
    const counts = { aa: this.armyCount(['interceptor']), strike: this.armyCount(['gunship', 'heavy_gunship', 'bomber']) };
    const cat = this.byDeficit(shares, counts);
    if (cat === 'aa') return 'interceptor';
    if (t2) {
      const enemyAA = es.aa;
      if (enemyAA < 1500 && es.buildings > 2000 && ai.rand.next() < 0.45) return 'bomber';
      return ai.rand.next() < 0.6 ? 'heavy_gunship' : 'gunship';
    }
    return 'gunship';
  }

  pickSea(f) {
    const ai = this.ai, es = this.enemyShares();
    const t2 = this.can(f, 'battleship');
    let amphQ = 0; for (const ff of ai.own.factories) for (const q of ff.queue) if (q.type === 'amph_builder') amphQ++;
    if ((ai.economy.amphWant || 0) > ai.countAll('amph_builder') + amphQ) return 'amph_builder';
    const sawAir = ai.intel.sawAir != null && ai.game.time - ai.intel.sawAir < 300;
    if (ai.military.dropWants?.() === 'sea' && ai.countAll('sea_transport') < 1) return 'sea_transport';
    const shares = { sub: Math.min(0.4, es.sea * 0.6), line: 1, aa: sawAir ? Math.min(0.35, es.air * 0.8) : 0 };
    shares.line = 1 - shares.sub - shares.aa;
    const counts = {
      sub: this.armyCount(['submarine']),
      line: this.armyCount(['gunboat', 'battleship']),
      aa: this.armyCount(['frigate', 'missile_cruiser']),
    };
    const cat = this.byDeficit(shares, counts);
    if (cat === 'sub') return 'submarine';
    if (cat === 'aa') return t2 ? 'missile_cruiser' : 'frigate';
    if (t2) return ai.rand.next() < 0.55 ? 'battleship' : (ai.rand.next() < 0.5 ? 'missile_cruiser' : 'frigate');
    return ai.rand.next() < 0.55 ? 'frigate' : 'gunboat';
  }

  pickExp(f) {
    const ai = this.ai, es = this.enemyShares();
    if (ai.credits < 1200 && ai.income < 60) return null;
    if (!ai.mode.landPath && !ai.mode.hoverPath) return 'exp_airship';
    if (es.aa < 1500 && ai.rand.next() < 0.35) return 'exp_airship';
    if (!ai.mode.landPath) return 'exp_hover';
    return ai.rand.next() < 0.7 ? 'exp_tank' : 'exp_hover';
  }
}
