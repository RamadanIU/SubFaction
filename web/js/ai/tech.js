// Технологии: улучшение заводов до T2, экстракторов, турелей; экспериментальный цех и синтезатор.
// Улучшения — команда 'upgrade' (повторная команда отменяет улучшение, поэтому проверяем e.upgrading).
import { UNITS } from '../data/units.js';
import { d2 } from './util.js';

export class Tech {
  constructor(ai) { this.ai = ai; this.lastUp = -999; }

  upgrading() { let n = 0; for (const b of this.ai.own.buildings) if (b.upgrading) n++; return n; }

  update() {
    const ai = this.ai, p = ai.p, g = ai.game, t = g.time, own = ai.own;
    const credits = ai.credits, inc = ai.income;
    const busy = this.upgrading();
    const maxUp = p.sloppy ? 1 : (credits > 2500 ? 3 : 2);
    // резерв: производство не тратит ниже этой суммы, чтобы копились деньги на технологии
    const t2now = ai.hasT2();
    let reserve = 0;
    const wantT2 = !t2now && t >= p.t2Time - 20 && (inc >= p.t2Income || credits > 2200);
    if (wantT2) reserve = 650;
    if (busy) reserve = Math.max(reserve, 200);
    // армия не меньше известной армии врага — тогда можно копить на улучшение экстракторов
    let enemyArmy = 0; for (const r of ai.intel.mem.values()) if (!r.building && r.armed) enemyArmy++;
    this.armyOk = own.army.length >= Math.max(8, enemyArmy * 1.1);
    if (t >= p.extUpgradeTime && this.armyOk && own.extractors.some((e) => e.type === 'extractor')) reserve = Math.max(reserve, 300);
    if (ai.planner.requests.some((r) => (UNITS[r.key]?.cost || 0) >= 2000)) reserve = Math.max(reserve, 600);
    if (ai.defense.threatPower > 150 || (ai.pressure && !wantT2)) reserve = 0;   // под угрозой — всё в армию
    ai.reserve = reserve;
    if (busy >= maxUp) return;
    const up = (e) => { if (!e.upgrading && ai.issue({ type: 'upgrade', id: e.id })) { this.lastUp = t; return true; } return false; };

    // 1) первый завод T2
    const t2 = ai.hasT2();
    if (!t2 && t >= p.t2Time && (inc >= p.t2Income || credits > 2200) && credits > 120) {
      const prim = this.primaryFactory();
      if (prim && !prim.upgrading) { up(prim); return; }
    }
    // 2) экстракторы: ближние и безопасные первыми
    if (t >= p.extUpgradeTime && (this.armyOk || credits > 1500) && credits > (t2 ? 200 : 400) && (t2 || t > p.t2Time + 120 || p.sloppy)) {
      let best = null, bd = Infinity;
      for (const e of own.extractors) {
        if (e.type !== 'extractor' || e.upgrading) continue;
        if (g.time - e.lastDamagedAt < 20) continue;
        const d = d2(e.x, e.y, ai.home.x, ai.home.y) + ai.intel.dangerAt(e.x, e.y, 400, 60) * 5000;
        if (d < bd) { bd = d; best = e; }
      }
      if (best && up(best)) return;
    }
    // 3) остальные заводы T2, когда богаты
    if (t2 && credits > 1800) {
      for (const f of own.factories) if (f.def.upgradeTo && !f.def.isHQ && f.def.tier === 1 && !f.upgrading && f.queue.length === 0 && up(f)) return;
      for (const f of own.factories) if (f.def.upgradeTo && f.def.tier === 1 && !f.upgrading && up(f)) return;
    }
    // 4) турели T2
    if (t2 && credits > 2500 && !p.sloppy) {
      for (const tu of own.turrets) if (tu.def.upgradeTo && tu.def.tier === 1 && !tu.upgrading && up(tu)) return;
    }
    // 5) дорогие улучшения T3: экстракторы и турели — только при большом запасе
    if (t2 && !p.sloppy && credits > 5000 && this.armyOk && !ai.pressure) {
      for (const e of own.extractors) if (e.type === 'extractor_t2' && !e.upgrading && g.time - e.lastDamagedAt > 20 && up(e)) return;
      if (credits > 6500) for (const tu of own.turrets) if (tu.def.upgradeTo && tu.def.tier === 2 && !tu.upgrading && up(tu)) return;
    }
  }

  primaryFactory() {
    const ai = this.ai, own = ai.own;
    const pref = ai.mode.island ? ['shipyard', 'air_factory', 'land_factory'] : ['land_factory', 'air_factory', 'shipyard'];
    if (ai.mode.island && !ai.mode.navalViable) pref.unshift('air_factory');
    for (const k of pref) { const f = own.byType[k]?.[0]; if (f) return f; }
    return null;
  }

  /** Запросы построек для planner: экспериментальный цех, синтезатор, батарея. */
  requests(R) {
    const ai = this.ai, p = ai.p, t = ai.game.time;
    if (!ai.hasT2()) return;
    if (t >= p.expTime && ai.income >= p.expIncome && ai.credits > 300 && !ai.pressure && ai.countAll('exp_factory') === 0) {
      R.push({ key: 'exp_factory', pri: 45, helpers: 2 });
    }
    const freePools = ai.map.freePools().length;
    if (ai.credits > 3200 && (freePools < 2 || ai.income > 90) && ai.countAll('fabricator') < (p.sloppy ? 1 : 3) && !ai.own.sites.some((s) => s.type === 'fabricator')) {
      R.push({ key: 'fabricator', pri: 42, helpers: 1 });
    }
    if (!p.sloppy && ai.credits > 3500 && ai.countAll('turret_artillery') < (p.micro ? 2 : 1) && t > 900) {
      R.push({ key: 'turret_artillery', pri: 25, anchor: ai.planner.frontAnchor(260), radius: 400 });
    }
  }
}
