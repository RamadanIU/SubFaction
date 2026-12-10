// «Непобедимый»: технологии. Без DOM.
// Порядок ценности: (1) завод T2 — тяжёлые танки и РСЗО; (2) турели на атакуемых узлах до T2/T3
// (броня турели обнуляет урон лёгкой техники); (3) ближние безопасные экстракторы; (4) прочие заводы; (5) T3.
import { Tech } from '../tech.js';
import { d2 } from '../util.js';

export class InvTech extends Tech {
  update() {
    const ai = this.ai, p = ai.p, g = ai.game, t = g.time, own = ai.own;
    const credits = ai.credits, inc = ai.income;
    const busy = this.upgrading();
    const t2now = ai.hasT2();
    const F = ai.defense;
    const threat = F.incidents?.some((i) => i.site.home && i.power > 200);
    let reserve = 0;
    const wantT2 = !t2now && t >= p.t2Time - 30 && (inc >= p.t2Income || credits > 1600);
    if (wantT2 && !own.factories.some((f) => f.upgrading)) reserve = 400;
    if (busy) reserve = Math.max(reserve, 150);
    if (t >= p.extUpgradeTime && own.army.length >= 8 && own.extractors.some((e) => e.type === 'extractor' && !e.upgrading)) reserve = Math.max(reserve, 250);
    if (threat) reserve = 0;
    ai.reserve = reserve;
    this.armyOk = own.army.length >= 8 && (ai.enemyArmyPower || 0) < (ai.myArmyPower || 0) * 1.4;
    const maxUp = (credits > 2500 ? 3 : credits > 1000 ? 2 : 1) + (inc > 90 ? 1 : 0);
    if (busy >= maxUp) return;
    const up = (e) => { if (!e.upgrading && ai.issue({ type: 'upgrade', id: e.id })) { this.lastUp = t; return true; } return false; };

    // 1) первый завод T2
    if (!t2now && t >= p.t2Time && (inc >= p.t2Income || credits > 1600) && !threat) {
      const prim = this.primaryFactory();
      if (prim && !prim.upgrading) { up(prim); return; }
    }
    // 2) турели на атакуемых и передовых узлах
    const hotSites = (F.sites || []).filter((s) => t - s.attackedT < 200 || s.enemyD < F.frontD() + 120);
    if (credits > 500) {
      let best = null, bs = -Infinity;
      for (const s of hotSites) {
        for (const tu of s.tg) {
          if (!tu.def.upgradeTo || tu.upgrading) continue;
          if (tu.def.tier >= 2 && (!t2now || credits < 2600)) continue;
          if (g.time - tu.lastDamagedAt < 3 && tu.hp < tu.def.hp * 0.5) continue;
          const sc = (t - s.attackedT < 200 ? 1000 : 0) - s.enemyD * 0.3 - tu.def.tier * 600;
          if (sc > bs) { bs = sc; best = tu; }
        }
      }
      if (best && up(best)) return;
    }
    // 3) экстракторы: ближние и безопасные. Улучшение оплачивается по ходу работ — держим постоянно 1–2 в работе,
    //    как только армия не уступает врагу (иначе доход перестаёт расти, а враг свой улучшает).
    const extUp = own.extractors.filter((e) => e.upgrading).length;
    const extSlots = (this.armyOk ? (inc > 90 ? 2 : 1) : (ai.pressure ? 0 : 1)) + (credits > 1500 ? 1 : 0);
    if (t >= p.extUpgradeTime && extUp < extSlots && !threat) {
      let best = null, bd = Infinity;
      for (const e of own.extractors) {
        if (e.type !== 'extractor' || e.upgrading) continue;
        if (g.time - e.lastDamagedAt < 30) continue;
        const d = d2(e.x, e.y, ai.home.x, ai.home.y) + ai.intel.dangerAt(e.x, e.y, 450, 60) * 8000;
        if (d < bd) { bd = d; best = e; }
      }
      if (best && up(best)) return;
    }
    // 4) остальные заводы T2
    if (t2now && credits > 1500) {
      for (const f of own.factories) if (f.def.upgradeTo && !f.def.isHQ && f.def.tier === 1 && !f.upgrading && up(f)) return;
    }
    // 5) ПВО T2 при сильной авиации врага; прочие турели при запасе
    if (t2now && credits > 1200 && ai.intel.comp.air > 2500) {
      for (const tu of own.turrets) if (tu.def.upgradeTo && tu.def.tier === 1 && tu.def._mask === 8 && !tu.upgrading && up(tu)) return;
    }
    if (t2now && credits > 2400) {
      for (const tu of own.turrets) if (tu.def.upgradeTo && tu.def.tier === 1 && !tu.upgrading && up(tu)) return;
    }
    // 6) T3
    if (t2now && this.armyOk && t > 840 && !threat && (credits > 2500 || (extUp === 0 && credits > 400))) {
      for (const e of own.extractors) if (e.type === 'extractor_t2' && !e.upgrading && g.time - e.lastDamagedAt > 30 && ai.intel.dangerAt(e.x, e.y, 450, 60) < 50 && up(e)) return;
    }
    if (t2now && credits > 4500 && this.armyOk) {
      if (credits > 6000) for (const tu of own.turrets) if (tu.def.upgradeTo && tu.def.tier === 2 && !tu.upgrading && up(tu)) return;
    }
  }

  requests(R) {
    const ai = this.ai, p = ai.p, t = ai.game.time;
    if (!ai.hasT2()) return;
    if (t >= p.expTime && ai.income >= p.expIncome && ai.credits > 1500 && !ai.pressure && ai.countAll('exp_factory') === 0) R.push({ key: 'exp_factory', pri: 44, helpers: 2 });
    const freePools = ai.map.freePools().length;
    if (ai.credits > 3500 && (freePools < 2 || ai.income > 100) && ai.countAll('fabricator') < 3 && !ai.own.sites.some((s) => s.type === 'fabricator')) R.push({ key: 'fabricator', pri: 40, helpers: 1 });
  }
}
