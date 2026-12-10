// Стратегическое оружие ИИ: ПРО (шахта antinuke) при угрозе ядерного удара, ядерная шахта (hard/brutal) и пуски.
// Честность: цели берутся только из разведданных (intel.mem), о пуске ИИ узнаёт из публичного события nukeLaunched
// (как и игрок — по сигналу тревоги).
import { UNITS } from '../data/units.js';
import { d2 } from './util.js';

const NUKE_R = 340;

export class Strategic {
  constructor(ai) {
    this.ai = ai;
    this.threatT = -1e9;       // когда последний раз видели угрозу (шахта врага или пуск)
    this.lastLaunch = -1e9;
    ai.unsubs.push(ai.game.on('nukeLaunched', (p) => {
      if (ai.game.areEnemies(ai.pid, p.owner)) this.threatT = ai.game.time;
    }));
  }

  enemySilos() {
    const out = [];
    for (const r of this.ai.intel.mem.values()) if (r.building && r.type === 'nuke_silo') out.push(r);
    return out;
  }

  /** Запросы построек для planner. */
  requests(R) {
    const ai = this.ai, p = ai.p, t = ai.game.time;
    if (!ai.hasT2() || p.sloppy) return;
    if (this.enemySilos().length) this.threatT = t;
    const threat = t - this.threatT < 600;
    const anti = ai.countAll('antinuke');
    const wantAnti = threat ? (ai.income > 140 && p.micro ? 2 : 1) : 0;
    if (anti < wantAnti && ai.credits > 900 && !ai.own.sites.some((s) => s.type === 'antinuke')) {
      R.push({ key: 'antinuke', pri: threat ? 72 : 30, helpers: 2, anchor: { x: ai.home.x - ai.front.x * 60, y: ai.home.y - ai.front.y * 60 }, radius: 500 });
    }
    // своя ядерная шахта — только сильные профили и поздняя игра
    if (p.micro && ai.count('exp_factory') && t > 1300 && ai.income >= 110 && ai.credits > 8000 && !ai.pressure &&
        ai.countAll('nuke_silo') === 0) {
      R.push({ key: 'nuke_silo', pri: 33, helpers: 2, anchor: { x: ai.home.x - ai.front.x * 240, y: ai.home.y - ai.front.y * 240 }, radius: 600 });
    }
  }

  /** Стратегический шаг: заряжать шахты и пускать ракеты. */
  update() {
    const ai = this.ai, g = ai.game;
    for (const s of ai.own.factories) {
      const L = s.def.launcher;
      if (!L || s.built < 1) continue;
      const ammoKey = s.def.builds[0];
      const cost = UNITS[ammoKey].cost;
      let have = s.ammo || 0;
      for (const q of s.queue) if (q.type === ammoKey) have++;
      const cap = s.def.ammoCap || 0;
      if (L === 'antinuke') {
        const threat = g.time - this.threatT < 600;
        const want = threat ? cap : Math.min(cap, 2);
        if (have < want && !s.queue.length && (ai.credits > cost * 0.4 || threat)) ai.issue({ type: 'produce', id: s.id, unit: ammoKey, count: 1 });
      } else if (L === 'nuke') {
        if (have < cap && !s.queue.length && ai.credits > cost * 0.5 && !ai.pressure) ai.issue({ type: 'produce', id: s.id, unit: ammoKey, count: 1 });
        if ((s.ammo || 0) > 0 && g.time >= (s.launchReady || 0) && g.time - this.lastLaunch > 20) this.tryLaunch(s);
      }
    }
  }

  tryLaunch(silo) {
    const ai = this.ai, g = ai.game;
    const mem = [...ai.intel.mem.values()].filter((r) => r.building && g.players[r.owner] && !g.players[r.owner].defeated);
    if (!mem.length) return;
    const antis = mem.filter((r) => r.type === 'antinuke');
    let best = null, bs = 0;
    for (const c of mem) {
      let score = 0;
      for (const r of mem) if (d2(r.x, r.y, c.x, c.y) < (NUKE_R * 0.8) ** 2) score += (r.def.cost || 0) * (r.def.isHQ ? 2 : 1) * (r.type === 'nuke_silo' ? 2.5 : 1);
      // свои войска/здания рядом — не бьём
      let own = false;
      for (const e of [...ai.own.buildings, ...ai.own.units]) if (d2(e.x, e.y, c.x, c.y) < (NUKE_R + 60) ** 2) { own = true; break; }
      if (own) continue;
      // прикрыто ПРО — нужен залп из двух ракет
      const covered = antis.some((a) => d2(a.x, a.y, c.x, c.y) < ((a.def.interceptRange || 1400) + 50) ** 2);
      if (covered && (silo.ammo || 0) < 2) continue;
      if (covered) score *= 0.5;
      if (score > bs) { bs = score; best = c; }
    }
    if (!best || bs < 6000) return;
    if (ai.issue({ type: 'launch', id: silo.id, x: best.x, y: best.y })) this.lastLaunch = g.time;
  }
}
