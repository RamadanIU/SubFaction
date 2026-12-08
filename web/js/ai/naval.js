// Море: есть ли у базы акватория, связана ли она с водой у врага, где ставить верфь,
// морские цели и точки для обстрела с воды. Без DOM.
import { UNITS } from '../data/units.js';
import { TILE } from '../core/constants.js';
import { d2 } from './util.js';

const MIN_SEA = 400;     // клеток — минимальная акватория для флота

export class Naval {
  constructor(ai) {
    this.ai = ai;
    this.viable = false;
    this.homeSea = null;     // {x,y} ближайшая к базе точка большой воды
    this.seaComp = -1;
    this.enemySea = [];      // [{x,y,base}] точки воды у вероятных баз врага (та же акватория)
    this.yardSpotCache = null; this.yardSpotT = -999;
  }

  /** Ближайшая точка большой воды к (x,y) в радиусе maxR. */
  seaNear(x, y, maxR = 900) {
    const pf = this.ai.pf;
    for (let r = 0; r <= maxR; r += 40) {
      const n = r === 0 ? 1 : Math.max(8, Math.round((2 * Math.PI * r) / 60));
      let best = null, bs = 0;
      for (let k = 0; k < n; k++) {
        const a = (k / n) * Math.PI * 2;
        const px = x + Math.cos(a) * r, py = y + Math.sin(a) * r;
        if (px < 0 || py < 0 || px >= this.ai.map.width || py >= this.ai.map.height) continue;
        const sz = pf.componentSize('sea', px, py);
        if (sz >= MIN_SEA && sz > bs) { bs = sz; best = { x: px, y: py, comp: pf.componentId('sea', px, py) }; }
      }
      if (best) return best;
    }
    return null;
  }

  analyze() {
    const ai = this.ai;
    this.homeSea = this.seaNear(ai.home.x, ai.home.y, 900);
    this.enemySea = [];
    if (this.homeSea) {
      this.seaComp = this.homeSea.comp;
      for (const c of ai.intel.candidates) {
        // ищем воду той же акватории рядом с вероятной базой врага
        const s = this.seaNearComp(c.x, c.y, 1000, this.seaComp);
        if (s) this.enemySea.push({ x: s.x, y: s.y, base: c });
      }
    }
    this.viable = !!this.homeSea && this.enemySea.length > 0;
  }

  seaNearComp(x, y, maxR, comp) {
    const pf = this.ai.pf;
    for (let r = 0; r <= maxR; r += 40) {
      const n = r === 0 ? 1 : Math.max(8, Math.round((2 * Math.PI * r) / 60));
      for (let k = 0; k < n; k++) {
        const a = (k / n) * Math.PI * 2;
        const px = x + Math.cos(a) * r, py = y + Math.sin(a) * r;
        if (px < 0 || py < 0 || px >= this.ai.map.width || py >= this.ai.map.height) continue;
        if (pf.componentId('sea', px, py) === comp) return { x: px, y: py };
      }
    }
    return null;
  }

  /** Место для верфи: вода той же акватории, к которой может подъехать строитель с суши. */
  shipyardSpot(builder, key = 'shipyard') {
    const ai = this.ai, g = ai.game, map = ai.map, pf = ai.pf;
    if (!this.homeSea) return null;
    const def = UNITS[key] || UNITS.shipyard;
    const hw = def.footprint[0] * TILE / 2;
    const bmove = builder ? builder.def.move : 'land';
    const bx = builder ? builder.x : ai.home.x, by = builder ? builder.y : ai.home.y;
    const comp = this.seaComp;
    const filter = (x, y) => {
      if (pf.componentId('sea', x, y) !== comp) return false;
      if (bmove === 'hover') return true;
      // строитель должен встать на сушу рядом с краем верфи
      const off = hw + 14;
      for (let k = 0; k < 12; k++) {
        const a = (k / 12) * Math.PI * 2;
        const px = x + Math.cos(a) * off, py = y + Math.sin(a) * off;
        if (!map.passableAt('land', px, py)) continue;
        if (pf.reachable('land', bx, by, px, py)) return true;
      }
      return false;
    };
    const ax = (ai.home.x + this.homeSea.x) / 2, ay = (ai.home.y + this.homeSea.y) / 2;
    return map.findBuildSpot(def, ax, ay, 900, { game: g, margin: 1, minWaterArea: MIN_SEA, filter });
  }

  /** Точка на воде (нашей акватории) рядом с целью, откуда её можно обстрелять. */
  firePoint(fromX, fromY, tx, ty, maxDist) {
    const pf = this.ai.pf;
    const p = pf.nearestReachable('sea', fromX, fromY, tx, ty, Math.ceil(maxDist / TILE));
    if (!p) return null;
    if (d2(p.x, p.y, tx, ty) > maxDist * maxDist) return null;
    return p;
  }

  /** Морская стоянка (точка сбора флота). */
  stage() {
    const ai = this.ai;
    const yard = ai.own?.byType.shipyard?.[0] || ai.own?.byType.shipyard_t2?.[0];
    const base = yard || this.homeSea;
    if (!base) return null;
    const p = ai.pf.nearestReachable('sea', base.x, base.y, base.x + ai.front.x * 200, base.y + ai.front.y * 200, 12);
    return p || ai.pf.nearestPassable('sea', base.x, base.y + 80, 10);
  }
}
