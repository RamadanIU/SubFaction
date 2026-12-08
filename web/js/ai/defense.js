// Оборона: оценка угроз базе (видимые враги у своих зданий + тревоги), запросы на турели
// и ПВО у базы, у удалённых экстракторов под угрозой, морские батареи при флоте врага.
import { UNITS } from '../data/units.js';
import { isEntityVisibleTo } from '../world/fog.js';
import { stats, d2, layerProfile, strengthVs } from './util.js';

export class Defense {
  constructor(ai) {
    this.ai = ai;
    this.threats = [];          // видимые вооружённые враги у базы
    this.threatPower = 0;
    this.threatCenter = null;
    this.remote = [];           // {x,y,t,power} угрозы удалённым зданиям
    this.lastThreatT = -999;
    this.extDefended = new Map(); // extractorId -> время запроса турели
    this.baseR = 650;
  }

  /** Быстрая оценка (тактический шаг): один запрос вокруг базы. */
  quickAssess() {
    const ai = this.ai, g = ai.game, team = ai.team;
    const h = ai.home;
    const list = g.query(h.x, h.y, this.baseR, (e) => e.team !== team && e.owner >= 0 && g.areEnemies(ai.pid, e.owner) && e.carriedBy == null && e.def.weapons?.length && isEntityVisibleTo(g, e, team));
    // плюс враги у удалённых зданий по тревогам
    const now = g.time;
    this.remote.length = 0;
    for (const a of ai.intel.alerts) {
      if (now - a.t > 6) continue;
      if (d2(a.vx, a.vy, h.x, h.y) < this.baseR * this.baseR) continue;
      const near = g.query(a.vx, a.vy, 380, (e) => e.team !== team && e.owner >= 0 && g.areEnemies(ai.pid, e.owner) && e.carriedBy == null && e.def.weapons?.length && isEntityVisibleTo(g, e, team));
      const pw = strengthVs(near, [0.05, 0.1, 0.8, 0.05]);
      this.remote.push({ x: near[0]?.x ?? a.x, y: near[0]?.y ?? a.y, vx: a.vx, vy: a.vy, t: a.t, power: pw, n: near.length, building: a.building, victim: a.victim });
    }
    this.threats = list;
    if (list.length) {
      let x = 0, y = 0;
      for (const e of list) { x += e.x; y += e.y; }
      this.threatCenter = { x: x / list.length, y: y / list.length };
      this.threatProfile = layerProfile(list);
      this.threatPower = strengthVs(list, [0.05, 0.1, 0.75, 0.1]);
      this.threatAir = list.some((e) => e.def.move === 'air');
      this.lastThreatT = now;
    } else {
      this.threatPower = 0; this.threatCenter = null; this.threatAir = false;
    }
  }

  assess() { this.quickAssess(); }

  /** Запросы построек обороны (вызывает planner). */
  requests(R) {
    const ai = this.ai, p = ai.p, t = ai.game.time, own = ai.own;
    const comp = ai.intel.comp;
    const guns = ai.countAll('turret_gun') + ai.countAll('turret_gun_t2');
    const aa = ai.countAll('turret_aa');
    const recentThreat = t - this.lastThreatT < 60;
    // пушечные турели у базы (со стороны врага)
    let wantGuns = 0;
    if (t > (p.sloppy ? 300 : 150) || recentThreat) wantGuns = p.turrets;
    if (recentThreat && this.threatPower > 150) wantGuns += p.sloppy ? 0 : 2;
    if (ai.income > 50) wantGuns += 1;
    if (ai.mode.island && !recentThreat) wantGuns = Math.max(0, wantGuns - 1);
    if (guns < wantGuns && own.factories.length) {
      const lat = ((guns * 137) % 360) - 180;
      R.push({ key: 'turret_gun', pri: recentThreat ? 80 : 40, anchor: ai.planner.frontAnchor(230, lat), radius: 400, tag: 'def' });
    }
    // ПВО: если видели авиацию врага
    const sawAir = ai.intel.sawAir != null && t - ai.intel.sawAir < 300;
    if (sawAir || this.threatAir) {
      let wantAA = 1 + (comp.air > 1500 ? 1 : 0) + (comp.air > 3500 ? 2 : 0);
      if (p.sloppy) wantAA = 1;
      if (aa < wantAA) {
        const lat = ((aa * 211) % 300) - 150;
        R.push({ key: 'turret_aa', pri: this.threatAir ? 82 : 55, anchor: ai.planner.frontAnchor(80, lat), radius: 400, tag: 'def' });
      }
    }
    // морская батарея у верфи, если флот врага рядом
    const sawNavy = ai.intel.sawNavy != null && t - ai.intel.sawNavy < 200;
    if (sawNavy && !p.sloppy && ai.naval.homeSea && ai.countAll('turret_naval') < 2) {
      const navyNear = ai.intel.records((r) => !r.building && (r.def.layer === 'sea' || r.def.layer === 'sub') && d2(r.x, r.y, ai.home.x, ai.home.y) < 1400 * 1400).length;
      if (navyNear) {
        const s = ai.naval.homeSea;
        R.push({ key: 'turret_naval', pri: 50, anchor: { x: (s.x + ai.home.x) / 2, y: (s.y + ai.home.y) / 2 }, radius: 500, tag: 'def', water: true });
      }
    }
    // удалённые экстракторы под угрозой (normal+)
    if (!p.sloppy) {
      for (const r of this.remote) {
        if (!r.building || r.power > 400) continue;
        const ex = ai.game.get(r.victim);
        if (!ex || ex.def.placement !== 'pool') continue;
        const last = this.extDefended.get(ex.id);
        if (last != null && t - last < 240) continue;
        const near = ai.game.query(ex.x, ex.y, 220, (e) => e.owner === ai.pid && e.def.isBuilding && e.def.weapons?.length).length;
        if (near >= (p.micro ? 2 : 1)) continue;
        this.extDefended.set(ex.id, t);
        const dx = r.x - ex.x, dy = r.y - ex.y, l = Math.hypot(dx, dy) || 1;
        R.push({ key: r.n && r.power > 0 && ai.game.get(r.victim) && this.airAttack(r) ? 'turret_aa' : 'turret_gun', pri: 58, anchor: { x: ex.x + dx / l * 50, y: ex.y + dy / l * 50 }, radius: 200, tag: 'def' });
        break;
      }
    }
  }

  airAttack(r) {
    const g = this.ai.game;
    return g.query(r.vx, r.vy, 380, (e) => e.def.move === 'air' && g.areEnemies(this.ai.pid, e.owner)).length > 0;
  }

  /** Сила своей стационарной обороны у базы. */
  turretPower() {
    let p = 0;
    for (const t of this.ai.own.turrets) if (d2(t.x, t.y, this.ai.home.x, this.ai.home.y) < this.baseR * this.baseR) p += stats(t.def).power * (t.hp / t.def.hp);
    return p;
  }
}
