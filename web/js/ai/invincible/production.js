// «Непобедимый»: производство. Без DOM.
// Состав армии — контр-разведка: ядро из танков (на T2 — тяжёлые, их броня гасит урон лёгкой техники),
// артиллерия/РСЗО против скоплений и турелей, ПВО пропорционально авиации врага (с запасом),
// быстрые ховеры — рейдовая группа по экстракторам и строителям врага.
import { UNITS } from '../../data/units.js';
import { Production } from '../production.js';

// Ручки для экспериментов на стенде (в игре не используются).
const KN = (typeof process !== 'undefined' && process.env?.INV_KN) ? Object.fromEntries(process.env.INV_KN.split(',').map((kv) => { const [k, v] = kv.split('='); return [k, v === undefined ? 1 : +v]; })) : {};

export class InvProduction extends Production {
  update() {
    const ai = this.ai, g = ai.game, own = ai.own;
    const cap = g.cfg.unitCap || 250;
    const units = own.units.length;
    for (const f of own.factories) {
      if (f.def.isHQ || f.upgrading || f.def.launcher) continue;
      this.setRally(f);
      if (units >= cap - 2) continue;
      let want = 2 + (ai.credits > 1500 ? 1 : 0);
      if (ai.credits < 60 && ai.income < 30) want = 1;
      if (f.queue.length >= want) continue;
      const key = this.pick(f);
      if (!key) continue;
      // бюджет: заводы не съедают деньги экспансии; без армии и под угрозой — производим всегда
      const ud = UNITS[key];
      const urgentB = (ai.defense.incidents?.length || 0) > 0 || own.army.length < (g.time < 150 ? 2 : 4) || ud.canBuild;
      // начало: сначала экстракторы (лучшая отдача), армия — из остатка
      if (!urgentB && g.time < 160 && ai.economy.open > ai.credits && ai.economy.wantsPools?.()) continue;
      if (!urgentB && f.queue.length > 0 && !ai.economy.canStart(ud.cost / ud.buildTime * (f.def.buildPower || 1), 0.15)) continue;
      if (!urgentB && f.queue.length === 0 && ai.economy.used > ai.economy.avail * 1.6) continue;
      ai.economy.used += f.queue.length ? 0 : ud.cost / ud.buildTime;
      const reserve = ai.reserve || 0;
      if (reserve && ai.credits < reserve && !UNITS[key].canBuild) {
        const urgent = (ai.defense.incidents?.length || 0) > 0 || own.army.length < 6;
        if (!urgent && (f.queue.length > 0 || ai.credits < reserve * 0.6)) continue;
      }
      ai.issue({ type: 'produce', id: f.id, unit: key });
    }
  }

  sawAir() { const a = this.ai.intel.sawAir; return a != null && this.ai.game.time - a < 360; }

  pickLand(f) {
    const ai = this.ai, es = this.enemyShares(), t = ai.game.time;
    if (ai.mode.island) {
      const hType = ai.military.harassType?.();
      if (hType && ai.military.harass.ids.size < ai.military.harassWant() && this.can(f, hType)) return hType;
      return super.pickLand(f);
    }
    const t2 = this.can(f, 'heavy_tank');
    const army = ai.own.army.length;
    // беспокойщики: багги против строителей врага
    const hType = ai.military.harassType?.();
    if (hType && ai.military.harass.ids.size < ai.military.harassWant() && this.can(f, hType)) return hType;
    // рейдеры: с первых минут — по дальним экстракторам и строителям врага
    const directN = this.armyCount(['light_tank', 'heavy_tank']);
    if (KN.raid && ai.military.raidShort() > 0 && t > 70 && directN >= 2 && !ai.pressure) return t2 && ai.credits > 900 ? 'heavy_hover' : 'hover_tank';
    const shares = { direct: 1, arty: KN.arty ?? 0.2, aa: 0 };
    if (this.sawAir()) shares.aa = Math.max(0.14, Math.min(0.45, es.air * 1.25));
    if (es.turret > 1200) shares.arty += 0.08;
    if (es.turret > 3000) shares.arty += 0.08;
    if (t2) shares.arty += 0.04;
    shares.direct = 1 - shares.arty - shares.aa;
    const counts = {
      direct: this.armyCount(['light_tank', 'heavy_tank']),
      arty: this.armyCount(['artillery', 'mlrs']),
      aa: this.armyCount(['aa_vehicle']),
    };
    // первые юниты — только прямая наводка (защита экстракторов и ранние стычки)
    if (counts.direct < 4) return t2 ? 'heavy_tank' : 'light_tank';
    const cat = this.byDeficit(shares, counts);
    if (cat === 'aa') return 'aa_vehicle';
    if (cat === 'arty') return t2 && this.armyCount(['mlrs']) <= this.armyCount(['artillery']) ? 'mlrs' : 'artillery';
    if (t2) {
      const heavy = this.armyCount(['heavy_tank']), light = this.armyCount(['light_tank']);
      if (ai.credits < 300 && heavy > light) return 'light_tank';
      return heavy <= light * 3 + 2 ? 'heavy_tank' : 'light_tank';
    }
    return 'light_tank';
  }

  pickAir(f) {
    const ai = this.ai, es = this.enemyShares();
    const t2 = this.can(f, 'bomber');
    if (ai.military.dropWants?.() === 'air' && ai.countAll('air_transport') < 2) return 'air_transport';
    const shares = { aa: this.sawAir() ? Math.min(0.7, Math.max(0.3, es.air * 1.4)) : 0, strike: 1 };
    shares.strike = 1 - shares.aa;
    const counts = { aa: this.armyCount(['interceptor']), strike: this.armyCount(['gunship', 'heavy_gunship', 'bomber']) };
    const cat = this.byDeficit(shares, counts);
    if (cat === 'aa') return 'interceptor';
    if (t2) {
      if (es.aa < 1200 && es.buildings > 2500 && ai.rand.next() < 0.35) return 'bomber';
      return 'heavy_gunship';
    }
    return 'gunship';
  }
}
