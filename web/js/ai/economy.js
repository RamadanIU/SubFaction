// Экономика: строители (сколько нужно, кто чем занят), экстракторы на месторождениях,
// исполнение запросов планировщика, достройка брошенных каркасов, помощь в улучшениях,
// бегство строителей из-под огня.
import { UNITS } from '../data/units.js';
import { d2, dist } from './util.js';

const TASK_TIMEOUT = 150;   // с — задача без прогресса считается проваленной

export class Economy {
  constructor(ai) {
    this.ai = ai;
    this.claims = new Map();      // poolId -> builderId
    this.poolBan = new Map();     // poolId -> до какого времени не трогать
    this.spotBan = [];            // [{x,y,until}]
    this.idleWithMoney = 0;       // статистика для тестов
  }

  builderTarget() {
    const ai = this.ai, p = ai.p, t = ai.game.time;
    const [mn, mx] = p.builders;
    const free = ai.map.pools.length;
    let n = mn + Math.floor(t / 150) + Math.floor(ai.income / 30);
    if (ai.credits > 2500) n++;
    n = Math.min(mx, n, mn + free);
    return n;
  }

  /** Стратегический шаг. */
  update() {
    const ai = this.ai, g = ai.game, own = ai.own, now = g.time;
    ai.planner.update();
    this.produceBuilders();

    // зачистка заявок на месторождения
    for (const [pid, bid] of this.claims) {
      const b = g.get(bid);
      const pool = ai.map.pools[pid];
      if (!b || !b.ai.task || b.ai.task.poolId !== pid || (pool && pool.extractor)) this.claims.delete(pid);
    }
    this.spotBan = this.spotBan.filter((s) => s.until > now);

    const idle = [];
    for (const b of own.builders) {
      const task = b.ai.task;
      const o = b.orders[0];
      const busy = o && !o.auto;
      if (busy) {
        if (task && now - task.t > TASK_TIMEOUT) {
          // застрял: снимаем задачу
          this.fail(b, task, 120);
          ai.issue({ type: 'stop', ids: [b.id] });
          idle.push(b);
        }
        continue;
      }
      if (task) {
        // приказ закончился: каркас мог остаться недостроенным
        const site = task.site ? g.get(task.site) : this.siteAt(task);
        if (site && site.built < 1 && now - task.t < TASK_TIMEOUT) {
          task.site = site.id;
          if (ai.issue({ type: 'assist', ids: [b.id], target: site.id })) continue;
        }
        if (!site && !task.done) this.fail(b, task, 60);
        b.ai.task = null;
      }
      if (b.ai.fleeUntil && now < b.ai.fleeUntil) continue;
      idle.push(b);
    }
    if (!idle.length) return;
    if (idle.length && ai.credits > 600) this.idleWithMoney += now - (this.lastT ?? now);
    this.lastT = now;

    // 1) недостроенные каркасы без строителей
    for (const s of own.sites) {
      if (!idle.length) break;
      const working = own.builders.some((b) => b.orders[0] && (b.orders[0].siteId === s.id || b.orders[0].target === s.id));
      if (working) continue;
      const b = this.nearest(idle, s.x, s.y, (bb) => this.canReach(bb, s.x, s.y));
      if (!b) continue;
      if (ai.issue({ type: 'assist', ids: [b.id], target: s.id })) { b.ai.task = { key: s.type, x: s.x, y: s.y, t: now, site: s.id }; idle.splice(idle.indexOf(b), 1); }
    }

    // 2) экстракторы — строителями-разведчиками экономики
    const expandN = ai.pressure ? 1 : Math.max(1, ai.p.expandBuilders);
    let expanding = own.builders.filter((b) => b.ai.task && b.ai.task.key === 'extractor').length;
    const concurrentMax = this.maxProjects();
    let projects = own.sites.length + own.builders.filter((b) => b.ai.task && !b.ai.task.site && b.orders[0]?.type === 'build').length;
    const extFirst = idle.slice().sort((a, b) => (b.def.move === 'hover') - (a.def.move === 'hover'));
    for (const b of extFirst) {
      if (expanding >= expandN && !(b.def.move === 'hover' && ai.mode.island)) break;
      if (ai.credits < 60 && ai.income < 15) break;
      const pool = this.pickPool(b);
      if (!pool) continue;
      if (this.startBuild(b, 'extractor', pool.x, pool.y, { poolId: pool.id })) {
        this.claims.set(pool.id, b.id);
        idle.splice(idle.indexOf(b), 1);
        expanding++; projects++;
      } else this.poolBan.set(pool.id, now + 60);
    }

    // 3) запросы планировщика
    let placed = 0;
    for (const r of ai.planner.requests) {
      if (!idle.length) break;
      if (projects >= concurrentMax && r.pri < 85) break;
      if (ai.reserve && ai.credits < ai.reserve && r.pri < 70) continue;
      if (ai.pressure && r.pri < 55 && r.tag !== 'def') continue;   // под давлением — не до инфраструктуры
      if (placed >= 2) break;    // поиск места дорогой — не больше двух за шаг
      if (r.upgradeTarget) continue;
      const def = UNITS[r.key];
      if (!def) continue;
      if (def.requires && !ai.hasAny(...def.requires)) continue;
      const anchor = r.anchor || ai.planner.anchorFor(r.key);
      // строитель: для воды — способный подъехать; для острова — тот, кто доберётся
      const b = this.nearest(idle, anchor.x, anchor.y, (bb) => def.placement !== 'water' || bb.def.move === 'hover' || true);
      if (!b) continue;
      const spot = r.spot || ai.planner.findSpot(r.key, anchor, b, r.radius || 700);
      placed++;
      if (!spot) continue;
      if (this.startBuild(b, r.key, spot.x, spot.y, { tag: r.tag })) {
        idle.splice(idle.indexOf(b), 1);
        projects++;
        // помощники для приоритетных построек
        const helpers = r.helpers ?? (r.pri >= 85 ? 1 : 0);
        for (let i = 0; i < helpers && idle.length; i++) {
          const h = this.nearest(idle, spot.x, spot.y, (bb) => this.canReach(bb, spot.x, spot.y));
          if (!h) break;
          if (ai.issue({ type: 'build', ids: [h.id], unit: r.key, x: spot.x, y: spot.y })) {
            h.ai.task = { key: r.key, x: spot.x, y: spot.y, t: now };
            idle.splice(idle.indexOf(h), 1);
          }
        }
      }
    }

    // 4) остальные: помощь в стройке/улучшении, иначе — экстракторы, иначе к базе
    for (const b of idle.slice()) {
      const target = this.assistTarget(b);
      if (target) {
        if (ai.issue({ type: 'assist', ids: [b.id], target: target.id })) { b.ai.task = { key: 'assist', x: target.x, y: target.y, t: now, site: target.built < 1 ? target.id : null, done: true }; idle.splice(idle.indexOf(b), 1); continue; }
      }
      const pool = this.pickPool(b);
      if (pool && ai.credits > 150 && this.startBuild(b, 'extractor', pool.x, pool.y, { poolId: pool.id })) {
        this.claims.set(pool.id, b.id); idle.splice(idle.indexOf(b), 1); continue;
      }
      if (d2(b.x, b.y, ai.home.x, ai.home.y) > 350 * 350 && b.orders.length === 0) {
        ai.issue({ type: 'move', ids: [b.id], x: ai.home.x - ai.front.x * 80 + (b.id % 5) * 15, y: ai.home.y - ai.front.y * 80 });
      }
    }
  }

  maxProjects() {
    const ai = this.ai;
    let n = 1 + Math.floor(ai.income / 14);
    if (ai.credits > 1500) n += 1;
    if (ai.credits > 3000) n += 2;
    if (ai.p.sloppy) n = Math.min(n, ai.credits > 3000 ? 4 : 2);
    return n;
  }

  produceBuilders() {
    const ai = this.ai, own = ai.own;
    this.amphNeed();
    let want = this.builderTarget();
    // острова: на родном острове хватает 3–4 строителей, остальное — амфибии с верфи
    if (ai.mode.island && ai.mode.navalViable) want = Math.min(want, 4);
    const have = own.builders.filter((b) => b.type !== 'amph_builder').length;
    // строители в очередях
    let queued = 0;
    for (const f of own.factories) for (const q of f.queue) if (UNITS[q.type]?.canBuild) queued++;
    if (have + queued >= want) return;
    if (ai.credits < 120 && have >= 2) return;
    const hq = own.hq;
    if (hq && hq.queue.length === 0) { ai.issue({ type: 'produce', id: hq.id, unit: 'builder' }); return; }
    if (!hq || have < 2) {
      const lf = own.factories.find((f) => f.def.builds.includes('builder') && f.queue.length < 2);
      if (lf) { ai.issue({ type: 'produce', id: lf.id, unit: ai.hasT2() && lf.def.builds.includes('combat_engineer') && have >= 3 ? 'combat_engineer' : 'builder' }); return; }
    }
  }

  /** Строители-амфибии для островов / месторождений за водой. */
  amphNeed() {
    const ai = this.ai, own = ai.own;
    const yard = own.factories.find((f) => f.def.builds.includes('amph_builder'));
    this.amphWant = 0;
    if (!yard) return;
    const amph = ai.countAll('amph_builder');
    const want = ai.mode.island ? Math.min(ai.p.sloppy ? 2 : 4, 1 + Math.floor(ai.game.time / 200) + Math.floor(this.unreachablePools() / 6)) : (this.unreachablePools() > 2 ? 1 : 0);
    this.amphWant = want;   // заказывает production.pickSea (в начало очереди верфи)
  }

  unreachablePools() {
    const ai = this.ai;
    if (this._unreachT != null && ai.game.time - this._unreachT < 30) return this._unreach;
    let n = 0;
    for (const p of ai.map.freePools()) if (!ai.pf.reachable('land', ai.home.x, ai.home.y + 60, p.x, p.y)) n++;
    this._unreachT = ai.game.time; this._unreach = n;
    return n;
  }

  canReach(b, x, y) {
    if (b.def.move === 'hover' || b.def.move === 'air') return true;
    try { return this.ai.pf.reachable(b.def.move, b.x, b.y, x, y); } catch (e) { return true; }
  }

  nearest(list, x, y, filter = null) {
    let best = null, bd = Infinity;
    for (const b of list) {
      if (filter && !filter(b)) continue;
      const d = d2(b.x, b.y, x, y);
      if (d < bd) { bd = d; best = b; }
    }
    return best;
  }

  /** Выбор месторождения для строителя b. */
  pickPool(b) {
    const ai = this.ai, g = ai.game, map = ai.map, now = g.time;
    const enemyBases = ai.intel.candidates.filter((c) => !c.cleared);
    const known = ai.intel.records((r) => r.building && r.def.isHQ);
    let best = null, bs = Infinity;
    const homeD0 = 0;
    for (const p of map.pools) {
      if (!map.isPoolFree(p)) continue;
      const cl = this.claims.get(p.id);
      if (cl != null && cl !== b.id && g.get(cl)) continue;
      if ((this.poolBan.get(p.id) || 0) > now) continue;
      const dh = dist(p.x, p.y, ai.home.x, ai.home.y);
      let de = Infinity;
      for (const c of enemyBases) de = Math.min(de, dist(p.x, p.y, c.x, c.y));
      for (const k of known) de = Math.min(de, dist(p.x, p.y, k.x, k.y));
      if (de < 520) continue;                           // у самой базы врага — нет
      const danger = ai.intel.dangerAt(p.x, p.y, 380, 50);
      if (danger > 60) continue;
      let s = dist(b.x, b.y, p.x, p.y) + 0.5 * dh;
      if (de < dh * 0.9) s += 900 + (now < 600 ? 1500 : 0);  // ближе к врагу, чем к нам
      if (ai.p.sloppy) s += ai.rand.next() * 600;
      if (s >= bs) continue;
      if (!this.canReach(b, p.x, p.y)) continue;
      bs = s; best = p;
    }
    return best;
  }

  startBuild(b, key, x, y, extra = {}) {
    const ai = this.ai;
    const ok = ai.issue({ type: 'build', ids: [b.id], unit: key, x, y });
    if (ok) b.ai.task = { key, x, y, t: ai.game.time, ...extra };
    return ok;
  }

  siteAt(task) {
    const g = this.ai.game;
    for (const e of g.query(task.x, task.y, 6)) if (e.owner === this.ai.pid && e.type === task.key && e.built < 1) return e;
    return null;
  }

  fail(b, task, ban) {
    const now = this.ai.game.time;
    if (task.poolId != null) { this.poolBan.set(task.poolId, now + ban); this.claims.delete(task.poolId); }
    else this.ai.planner.spotFail.set(task.key + ':' + Math.round(task.x / 200) + ':' + Math.round(task.y / 200), now);
    b.ai.task = null;
  }

  /** Кому помочь: каркас/улучшение рядом. */
  assistTarget(b) {
    const ai = this.ai, own = ai.own;
    let best = null, bd = 900 * 900;
    const cand = [...own.sites];
    for (const f of own.buildings) if (f.upgrading) cand.push(f);
    for (const s of cand) {
      const d = d2(b.x, b.y, s.x, s.y);
      if (d >= bd) continue;
      const helpers = own.builders.filter((o) => o.orders[0] && (o.orders[0].target === s.id || o.orders[0].siteId === s.id)).length;
      const cap = s.def.cost >= 2000 || s.upgrading ? 4 : 2;
      if (helpers >= cap) continue;
      if (!this.canReach(b, s.x, s.y)) continue;
      bd = d; best = s;
    }
    if (best) return best;
    // ремонт повреждённых зданий
    for (const s of own.buildings) {
      if (s.built < 1 || s.hp > s.def.hp * 0.7) continue;
      const d = d2(b.x, b.y, s.x, s.y);
      if (d < bd && this.canReach(b, s.x, s.y)) { bd = d; best = s; }
    }
    return best;
  }

  /** Тактический шаг: бегство строителей из-под огня. */
  tactical() {
    const ai = this.ai, g = ai.game, now = g.time;
    for (const b of ai.own.builders) {
      if (b.dead || now - b.lastDamagedAt > 0.6) continue;
      const a = b.lastAttacker ? g.get(b.lastAttacker) : null;
      if (!a || !a.def.weapons?.length) continue;
      if (b.def.weapons?.length && a.def.hp < 300 && b.hp > b.def.hp * 0.5) continue; // боевой инженер отобьётся
      if (b.hp > b.def.hp * 0.75 && b.ai.task && b.ai.task.key !== 'extractor' && d2(b.x, b.y, ai.home.x, ai.home.y) < 400 * 400) continue;
      const task = b.ai.task;
      if (task && task.poolId != null) this.poolBan.set(task.poolId, now + 90);
      b.ai.task = null;
      b.ai.fleeUntil = now + 6;
      const tx = ai.home.x - ai.front.x * 60, ty = ai.home.y - ai.front.y * 60;
      ai.issue({ type: 'move', ids: [b.id], x: tx + (b.id % 7) * 10, y: ty });
    }
  }

  onBuilderLost(b) {
    const t = b.ai.task;
    if (t && t.poolId != null) { this.poolBan.set(t.poolId, this.ai.game.time + 120); this.claims.delete(t.poolId); }
  }
}
