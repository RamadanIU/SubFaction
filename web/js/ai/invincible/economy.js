// «Непобедимый»: экономика и строители. Без DOM.
//
// Отличия от общего ai/economy.js:
//   • быстрая экспансия: больше строителей с первых секунд, месторождения выбираются кластерами (их легче оборонять),
//     точки у врага — только когда район под нашим контролем; освобождённые нами месторождения врага — в приоритете;
//   • заявки планировщика исполняются строго по приоритету, срочные (оборона под огнём) — сразу и с помощниками;
//   • ремонтные бригады: при нападении на узел ближайшие строители чинят турели (ремонт бесплатный),
//     после боя — всё повреждённое; строитель под огнём бежит, но ремонтник у живой турели держится до половины HP.
import { UNITS } from '../../data/units.js';
import { Economy } from '../economy.js';
import { d2, dist, stats } from '../util.js';

const TASK_TIMEOUT = 120;

const KN = (typeof process !== 'undefined' && process.env?.INV_KN) ? Object.fromEntries(process.env.INV_KN.split(',').map((kv) => { const [k, v] = kv.split('='); return [k, v === undefined ? 1 : +v]; })) : {};

export class InvEconomy extends Economy {
  constructor(ai) {
    super(ai);
    this.captured = new Map();     // poolId -> время, когда мы уничтожили там экстрактор врага
    this.crew = new Map();         // builderId -> {target, until}
  }

  builderTarget() {
    const ai = this.ai, t = ai.game.time;
    const free = ai.map.freePools().length;
    let n = 5 + Math.floor(t / 110) + Math.floor(ai.income / 22);
    if (ai.credits > 2000) n++;
    if (ai.pressure && t > 200) n = Math.min(n, ai.own.builders.length + 1);
    if (t < 300) n = Math.min(n, 7);
    return Math.max(4, Math.min(14, n, 6 + free));
  }

  /**
   * Бюджет: сколько кр./с уже съедают начатые стройки, улучшения и очереди заводов, и сколько можно тратить.
   * Стройки ведутся последовательно (одна быстро достроенная окупается раньше пяти стоящих), новые начинаются,
   * только если есть свободный доход.
   */
  budget() {
    const ai = this.ai, own = ai.own, g = ai.game;
    let used = 0;
    const seen = new Set();
    for (const b of own.builders) {
      const o = b.orders[0];
      if (!o) continue;
      const rate = b.def.buildRate || 1;
      if (o.type === 'build') {
        const def = UNITS[o.unit];
        const site = o.siteId ? g.get(o.siteId) : null;
        if (site && site.built >= 1) continue;
        used += def.cost / def.buildTime * rate * (site ? 1 : 0.5);   // ещё едет к месту — тратит не сразу
        if (site) seen.add(site.id);
      } else if (o.type === 'assist') {
        const t = g.get(o.target);
        if (!t) continue;
        if (t.built < 1) used += t.def.cost / t.def.buildTime * rate;
        else if (t.upgrading) used += (t.def.upgradeCost || 0) / (t.def.upgradeTime || 30) * rate * 0.5;
      }
    }
    for (const f of own.buildings) if (f.upgrading) used += (f.def.upgradeCost || 0) / (f.def.upgradeTime || 30);
    for (const f of own.factories) {
      const q = f.queue[0];
      if (!q) continue;
      const d = UNITS[q.type];
      if (d) used += d.cost / Math.max(1, d.buildTime) * (f.def.buildPower || 1);
    }
    const avail = ai.income + Math.max(0, ai.credits - 100) / 35;
    this.used = used; this.avail = avail;
    return { used, avail, free: avail - used };
  }

  /** Остались ли свободные месторождения, которые мы собираемся занять. */
  wantsPools() { return this._wantsPools ?? true; }

  /** Сколько ещё нужно заплатить за начатые и заказанные стройки. */
  openCost() {
    let c = 0;
    for (const site of this.ai.own.sites) c += site.def.cost * (1 - site.built);
    for (const p of this.plannedBuilds()) c += (UNITS[p.key]?.cost || 0) * 0.5;
    return c;
  }

  /** Новую стройку начинать, только если открытые будут оплачены за ~horizon с (одна быстро достроенная лучше пяти стоящих). */
  canOpen(cost, horizon = 18) {
    return this.open + cost <= this.ai.credits + Math.max(0, this.ai.income) * horizon || this.open < 1;
  }

  /** Можно ли начать трату со скоростью rate (кр./с). slack — допуск сверх бюджета. */
  canStart(rate, slack = 0) {
    return this.used + rate <= this.avail * (1 + slack) || this.used < 1;
  }

  /** Постройки, заказанные строителям, но ещё без каркаса: [{key,x,y}]. */
  plannedBuilds() {
    const g = this.ai.game, out = [];
    for (const b of this.ai.own.builders) {
      for (const o of b.orders) {
        if (o.type !== 'build') continue;
        if (o.siteId && g.get(o.siteId)) continue;
        out.push({ key: o.unit, x: o.x, y: o.y });
      }
    }
    return out;
  }

  update() {
    const ai = this.ai, g = ai.game, own = ai.own, now = g.time;
    ai.planner.update();
    this.produceBuilders();
    for (const [pid, bid] of this.claims) {
      const b = g.get(bid), pool = ai.map.pools[pid];
      if (!b || !b.ai.task || b.ai.task.poolId !== pid || (pool && pool.extractor)) this.claims.delete(pid);
    }
    for (const [id, c] of this.crew) if (!g.get(id) || now > c.until) this.crew.delete(id);

    const idle = [];
    for (const b of own.builders) {
      const task = b.ai.task, o = b.orders[0];
      if (this.crew.has(b.id) && o) continue;
      if (o && !o.auto) {
        if (task && now - task.t > TASK_TIMEOUT && !(task.site && g.get(task.site)?.built < 1 && g.get(task.site).built > 0.05)) {
          this.fail(b, task, 90);
          ai.issue({ type: 'stop', ids: [b.id] });
          idle.push(b);
        }
        continue;
      }
      if (task) {
        const site = task.site ? g.get(task.site) : this.siteAt(task);
        if (site && site.built < 1 && now - task.t < TASK_TIMEOUT) {
          task.site = site.id;
          if (ai.issue({ type: 'assist', ids: [b.id], target: site.id })) continue;
        }
        if (!site && !task.done) this.fail(b, task, 45);
        b.ai.task = null;
      }
      if (b.ai.fleeUntil && now < b.ai.fleeUntil) continue;
      idle.push(b);
    }
    if (!idle.length) return;
    const take = (b) => { const i = idle.indexOf(b); if (i >= 0) idle.splice(i, 1); };

    const reqs = ai.planner.requests;
    this.budget();
    this.open = this.openCost();
    if (now < 160 && own.builders.length) this._wantsPools = !!this.pickPool(own.builders[0]);
    let projects = own.sites.length + this.plannedBuilds().length;
    const maxP = this.maxProjects();
    let placed = 0;
    const commit = (key) => { const d = UNITS[key]; if (d) this.used += d.cost / d.buildTime; };

    // 0) срочные заявки (оборона под огнём, первый завод, ЦК)
    for (const r of reqs) {
      if (r.pri < 80 || !idle.length || placed >= 2) continue;
      if (this.execRequest(r, idle, take)) { projects++; commit(r.key); }
      placed++;
    }
    // 1) брошенные каркасы (сперва почти готовые)
    const orphan = own.sites.slice().sort((a, b) => b.built - a.built);
    for (const s of orphan) {
      if (!idle.length) break;
      const working = own.builders.some((b) => b.orders[0] && (b.orders[0].siteId === s.id || b.orders[0].target === s.id));
      if (working) continue;
      if (ai.intel.dangerAt(s.x, s.y, 300, 20) > 150) continue;
      const b = this.nearest(idle, s.x, s.y, (bb) => this.canReach(bb, s.x, s.y));
      if (b && ai.issue({ type: 'assist', ids: [b.id], target: s.id })) { b.ai.task = { key: s.type, x: s.x, y: s.y, t: now, site: s.id }; take(b); }
    }
    // 2) экспансия: экстракторы — лучшая отдача; ограничение — бюджет (с запасом: путь до месторождения занимает время)
    const expandN = Math.max(2, (ai.pressure ? 2 : ai.p.expandBuilders) + (now < 300 ? 4 : 0));
    let expanding = own.builders.filter((b) => b.ai.task && b.ai.task.key === 'extractor').length;
    const ext = idle.slice().sort((a, b) => (b.def.move === 'hover') - (a.def.move === 'hover'));
    const extRate = UNITS.extractor.cost / UNITS.extractor.buildTime;
    for (const b of ext) {
      if (expanding >= expandN && !(b.def.move === 'hover' && ai.mode.island)) break;
      if (now > 300 ? !this.canStart(extRate * 0.5, 0.6) : !this.canOpen(UNITS.extractor.cost, now < 240 ? (KN.eh ?? 30) : 18)) break;
      const pool = this.pickPool(b);
      if (!pool) continue;
      if (this.startBuild(b, 'extractor', pool.x, pool.y, { poolId: pool.id })) { this.claims.set(pool.id, b.id); take(b); expanding++; projects++; this.used += extRate * 0.5; this.open += UNITS.extractor.cost; }
      else this.poolBan.set(pool.id, now + 40);
    }
    // 3) заявки по приоритету
    for (const r of reqs) {
      if (!idle.length || placed >= 3) break;
      if (r.pri >= 80) continue;
      if (projects >= maxP && r.pri < 70) break;
      if (ai.reserve && ai.credits < ai.reserve && r.pri < 64 && r.tag !== 'def') continue;
      const d = UNITS[r.key];
      if (d && !this.canStart(d.cost / d.buildTime, r.pri >= 60 ? 0.3 : 0)) continue;
      if (d && !this.canOpen(d.cost, r.pri >= 66 ? 14 : 9)) continue;
      placed++;
      if (this.execRequest(r, idle, take)) { projects++; commit(r.key); this.open += d.cost; }
    }
    // 4) остальные: помощь стройке/улучшению, ремонт, новые месторождения, иначе — к точке сбора
    for (const b of idle.slice()) {
      const target = this.assistTarget(b);
      if (target && ai.issue({ type: 'assist', ids: [b.id], target: target.id })) {
        b.ai.task = { key: 'assist', x: target.x, y: target.y, t: now, site: target.built < 1 ? target.id : null, done: true }; take(b); continue;
      }
      const pool = (now < 300 ? this.canOpen(UNITS.extractor.cost, now < 240 ? (KN.eh ?? 30) : 18) : this.canStart(extRate * 0.5, 0.3)) ? this.pickPool(b) : null;
      if (pool && this.startBuild(b, 'extractor', pool.x, pool.y, { poolId: pool.id })) { this.claims.set(pool.id, b.id); take(b); this.used += extRate * 0.5; this.open += UNITS.extractor.cost; continue; }
      const st = ai.military.stagePoint();
      const hx = (ai.home.x * 2 + st.x) / 3, hy = (ai.home.y * 2 + st.y) / 3;
      if (d2(b.x, b.y, hx, hy) > 260 * 260 && !b.orders.length) ai.issue({ type: 'move', ids: [b.id], x: hx + ((b.id % 5) - 2) * 16, y: hy + ((b.id % 3) - 1) * 16 });
    }
  }

  execRequest(r, idle, take) {
    const ai = this.ai, now = ai.game.time;
    const def = UNITS[r.key];
    if (!def) return false;
    if (def.requires && !ai.hasAny(...def.requires)) return false;
    const anchor = r.anchor || ai.planner.anchorFor(r.key);
    const b = this.nearest(idle, anchor.x, anchor.y, (bb) => this.canReach(bb, anchor.x, anchor.y) || def.placement === 'water');
    if (!b) return false;
    const spot = r.spot || ai.planner.findSpot(r.key, anchor, b, r.radius || 700);
    if (!spot) return false;
    if (!this.startBuild(b, r.key, spot.x, spot.y, { tag: r.tag })) return false;
    take(b);
    const helpers = r.helpers ?? (r.pri >= 80 ? 1 : 0);
    for (let i = 0; i < helpers && idle.length; i++) {
      const h = this.nearest(idle, spot.x, spot.y, (bb) => this.canReach(bb, spot.x, spot.y) && d2(bb.x, bb.y, spot.x, spot.y) < 900 * 900);
      if (!h) break;
      if (ai.issue({ type: 'build', ids: [h.id], unit: r.key, x: spot.x, y: spot.y })) { h.ai.task = { key: r.key, x: spot.x, y: spot.y, t: now }; take(h); }
    }
    return true;
  }

  maxProjects() {
    const ai = this.ai;
    let n = 2 + Math.floor(ai.income / 10);
    if (ai.credits > 1200) n += 1;
    if (ai.credits > 2500) n += 2;
    return n;
  }

  /** Выбор месторождения: близко, кластером, не у врага; захваченные у врага — в приоритете. */
  pickPool(b) {
    const ai = this.ai, g = ai.game, map = ai.map, now = g.time;
    const eb = ai.military.enemyBase?.();
    const enemyB = [];
    for (const r of ai.intel.mem.values()) if (r.building && (r.def.isHQ || r.def.builds || r.armed)) enemyB.push(r);
    const myExt = ai.own.extractors;
    let best = null, bs = Infinity;
    for (const p of map.pools) {
      if (!map.isPoolFree(p)) continue;
      const cl = this.claims.get(p.id);
      if (cl != null && cl !== b.id && g.get(cl)) continue;
      if ((this.poolBan.get(p.id) || 0) > now) continue;
      const dh = dist(p.x, p.y, ai.home.x, ai.home.y);
      let de = eb ? dist(p.x, p.y, eb.x, eb.y) : Infinity;
      for (const c of ai.intel.candidates) if (!c.cleared) de = Math.min(de, dist(p.x, p.y, c.x, c.y));
      let nearEnemyB = Infinity;
      for (const r of enemyB) nearEnemyB = Math.min(nearEnemyB, d2(r.x, r.y, p.x, p.y));
      const cap = this.captured.has(p.id);
      if (nearEnemyB < 360 * 360) continue;                          // у вражеских турелей/заводов — нет
      let mine = ai.military.localPower?.(p.x, p.y, 500) || 0;
      let guarded = false;
      for (const tu of ai.own.turrets) if (d2(tu.x, tu.y, p.x, p.y) < 260 * 260) { guarded = true; mine += 220; break; }
      if (de < 560 && !cap && mine < 200) continue;
      const danger = ai.intel.dangerAt(p.x, p.y, 420, 40);
      if (danger > 40 + mine * 0.7) continue;
      let s = dist(b.x, b.y, p.x, p.y) + 0.7 * dh;
      if (de < dh) s += (now < 420 ? 1100 : 550) * (1 - de / Math.max(1, dh)) * (mine > 150 ? 0.3 : 1);
      let cluster = 0; for (const e of myExt) if (d2(e.x, e.y, p.x, p.y) < 320 * 320) cluster++;
      s -= Math.min(3, cluster) * 70;
      if (cap) s -= 350;
      if (guarded) s -= 300;
      if (s >= bs) continue;
      if (!this.canReach(b, p.x, p.y)) continue;
      bs = s; best = p;
    }
    return best;
  }

  /** Отметить месторождение, где мы уничтожили экстрактор врага (займём его). */
  onEnemyExtractorKilled(e) {
    const pool = e.poolId != null ? this.ai.map.pools.find((p) => p.id === e.poolId) : this.ai.map.nearestPool(e.x, e.y, 40);
    if (pool) this.captured.set(pool.id, this.ai.game.time);
  }

  /** Кому помочь: каркасы/улучшения; затем ремонт — турели и экстракторы первыми. */
  assistTarget(b) {
    const ai = this.ai, own = ai.own;
    let best = null, bd = 1000 * 1000;
    const cand = [...own.sites];
    for (const f of own.buildings) if (f.upgrading) cand.push(f);
    for (const s of cand) {
      const d = d2(b.x, b.y, s.x, s.y);
      if (d >= bd) continue;
      const helpers = own.builders.filter((o) => o.orders[0] && (o.orders[0].target === s.id || o.orders[0].siteId === s.id)).length;
      const cap = s.def.cost >= 2000 || s.upgrading ? 4 : 2;
      if (helpers >= cap) continue;
      if (ai.intel.dangerAt(s.x, s.y, 300, 15) > 150) continue;
      if (!this.canReach(b, s.x, s.y)) continue;
      bd = d; best = s;
    }
    if (best) return best;
    bd = 1400 * 1400;
    for (const s of own.buildings) {
      if (s.built < 1 || s.hp > s.def.hp * 0.8) continue;
      const w = s.def.weapons?.length ? 0.5 : s.def.placement === 'pool' ? 0.7 : 1;
      const d = d2(b.x, b.y, s.x, s.y) * w;
      if (d < bd && this.canReach(b, s.x, s.y)) { bd = d; best = s; }
    }
    return best;
  }

  /** Тактический шаг: ремонтные бригады у атакованных узлов, бегство строителей из-под огня. */
  tactical() {
    const ai = this.ai, g = ai.game, now = g.time, F = ai.defense;
    // ремонтные бригады
    for (const inc of F.incidents || []) {
      const s = inc.site;
      if (inc.arty && !inc.units.some((e) => !e.dead && !stats(e.def).arty && e.def.move !== 'air')) continue;   // под одной артиллерией ремонтники гибнут
      const hurt = s.tg.concat(s.ta).filter((t) => t.hp < t.def.hp * 0.9 && !t.dead).sort((a, b) => a.hp / a.def.hp - b.hp / b.def.hp);
      if (!hurt.length) continue;
      const tur = hurt[0];
      let have = 0; for (const [, c] of this.crew) if (c.target === tur.id) have++;
      const want = Math.min(3, 1 + Math.floor(inc.power / 250));
      if (have >= want) continue;
      const cands = ai.own.builders.filter((b) => !this.crew.has(b.id) && b.hp > b.def.hp * 0.6 && d2(b.x, b.y, tur.x, tur.y) < 750 * 750 &&
        !(b.ai.task && b.ai.task.key !== 'extractor' && b.orders[0]?.siteId && g.get(b.orders[0].siteId)?.built > 0.5));
      cands.sort((a, b) => d2(a.x, a.y, tur.x, tur.y) - d2(b.x, b.y, tur.x, tur.y));
      for (const b of cands.slice(0, want - have)) {
        if (!this.canReach(b, tur.x, tur.y)) continue;
        if (ai.issue({ type: 'assist', ids: [b.id], target: tur.id })) {
          const task = b.ai.task;
          if (task && task.poolId != null) this.claims.delete(task.poolId);
          b.ai.task = { key: 'repair', x: tur.x, y: tur.y, t: now, done: true };
          this.crew.set(b.id, { target: tur.id, until: now + 25 });
        }
      }
    }
    // бегство
    for (const b of ai.own.builders) {
      if (b.dead || now - b.lastDamagedAt > 0.6) continue;
      const a = b.lastAttacker ? g.get(b.lastAttacker) : null;
      if (!a || !a.def.weapons?.length) continue;
      if (b.def.weapons?.length && a.def.hp < 300 && b.hp > b.def.hp * 0.5) continue;
      const c = this.crew.get(b.id);
      if (c && b.hp > b.def.hp * 0.45 && g.get(c.target) && !stats(a.def).arty) continue;
      if (b.hp > b.def.hp * 0.8 && b.ai.task && b.ai.task.key !== 'extractor' && d2(b.x, b.y, ai.home.x, ai.home.y) < 380 * 380) continue;
      const task = b.ai.task;
      if (task && task.poolId != null) this.poolBan.set(task.poolId, now + 70);
      this.crew.delete(b.id);
      b.ai.task = null;
      b.ai.fleeUntil = now + 5;
      // бежим от атакующего к ближайшей крепости
      const f = F.fortressNear(b.x, b.y) || { x: ai.home.x, y: ai.home.y };
      const ang = Math.atan2(b.y - a.y, b.x - a.x);
      let tx = b.x + Math.cos(ang) * 120, ty = b.y + Math.sin(ang) * 120;
      if (d2(f.x, f.y, a.x, a.y) > d2(b.x, b.y, a.x, a.y)) { tx = f.x; ty = f.y; }
      const np = ai.pf.nearestPassable(b.def.move, tx, ty, 8) || { x: f.x, y: f.y };
      ai.issue({ type: 'move', ids: [b.id], x: np.x, y: np.y });
    }
  }
}
