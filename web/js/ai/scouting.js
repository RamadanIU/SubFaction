// Разведка: ранний багги (или авиаразведчик на островах) объезжает вероятные базы врага,
// затем — давно не виденные области. Повторная разведка по профилю (scoutAgain).
import { d2 } from './util.js';

export class Scouting {
  constructor(ai) {
    this.ai = ai;
    this.scoutId = null;
    this.lastScoutT = -999;    // когда заказали разведчика
    this.lostT = -999;
    this.ordered = false;
  }

  /** Какой юнит-разведчик заказать на этом заводе (или null). */
  wantUnit(f) {
    const ai = this.ai, t = ai.game.time;
    if (this.scoutId && ai.game.get(this.scoutId)) return null;
    if (t - this.lastScoutT < 40) return null;
    const first = this.lastScoutT < 0;
    if (!first && (!ai.p.scoutAgain || t - this.lostT < ai.p.scoutAgain)) return null;
    if (ai.p.sloppy && !first) return null;
    const fam = ai.planner.familyOf(f.type);
    let key = null;
    if (fam === 'air') key = 'air_scout';
    else if (fam === 'land' && !ai.mode.island) key = 'scout_buggy';
    else if (fam === 'land' && ai.mode.island && ai.mode.hoverPath && !ai.own.byType.air_factory) key = 'hover_tank';
    if (!key) return null;
    // авиаразведчик предпочтительнее, если есть авиазавод
    if (key !== 'air_scout' && (ai.own.byType.air_factory || ai.own.byType.air_factory_t2) && !first) return null;
    this.lastScoutT = t;
    this.pendingType = key;
    return key;
  }

  update() {
    const ai = this.ai, g = ai.game;
    let s = this.scoutId ? g.get(this.scoutId) : null;
    if (this.scoutId && !s) { this.scoutId = null; this.lostT = g.time; }
    if (!s && this.pendingType) {
      // принять новый юнит нужного типа, ещё не приписанный
      for (const u of ai.own.units) {
        if (u.type === this.pendingType && !u.ai.sq && g.time - u.bornAt < 30) { s = u; break; }
      }
      if (s) { this.scoutId = s.id; s.ai.sq = 'scout'; this.pendingType = null; this.route = null; }
    }
    if (!s && this.pendingType && g.time - this.lastScoutT > 70) this.pendingType = null; // заказ не состоялся
    if (!s && !this.pendingType) this.tryDrone();
    if (!s) return;
    if (s.orders.length) {
      // разведчик под огнём — сразу к следующей точке
      if (g.time - s.lastDamagedAt < 0.5 && s.hp < s.def.hp * 0.6) this.next(s, true);
      return;
    }
    this.next(s, false);
  }

  /** Дрон-разведчик из командного центра: дешёвый широкий обзор, пока нет заводов или прежний разведчик погиб. */
  tryDrone() {
    const ai = this.ai, t = ai.game.time;
    const hq = ai.own.hq;
    if (!hq || (hq.built ?? 1) < 1 || hq.queue.length || !hq.def.builds?.includes('recon_drone')) return;
    if (t - this.lastScoutT < 40 || ai.credits < 260) return;
    const first = this.lastScoutT < 0;
    if (first ? t < 20 : (!ai.p.scoutAgain || ai.p.sloppy || t - this.lostT < ai.p.scoutAgain)) return;
    this.lastScoutT = t;
    this.pendingType = 'recon_drone';
    ai.issue({ type: 'produce', id: hq.id, unit: 'recon_drone' });
  }

  next(s, flee) {
    const ai = this.ai, intel = ai.intel;
    let tgt = null;
    const cands = intel.candidates.filter((c) => !c.cleared && !intel.anyBuildingNear(c.x, c.y, 500));
    if (cands.length && !flee) {
      cands.sort((a, b) => d2(a.x, a.y, s.x, s.y) - d2(b.x, b.y, s.x, s.y));
      tgt = cands[0];
    } else {
      const air = s.def.move === 'air';
      const rf = ai.reachFilter(s.def.move, s.x, s.y);
      tgt = intel.oldestCell(s.x, s.y, (x, y) => rf(x, y) && intel.dangerAt(x, y, 350, 60) <= (air ? 30 : 80));
    }
    if (!tgt) return;
    ai.issue({ type: 'move', ids: [s.id], x: tgt.x, y: tgt.y });
  }
}
