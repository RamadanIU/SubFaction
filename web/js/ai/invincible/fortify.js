// «Непобедимый»: оборона и укрепления. Без DOM.
//
// Узлы (sites) — группы своих зданий: главная база и форпосты у месторождений. Для каждого узла:
//   • инциденты — видимые вооружённые враги рядом с любым своим зданием (не только у ЦК);
//   • укрепления — каждый экстрактор прикрыт пушечной турелью (≤ COVER_G) и зенитной (≤ COVER_A);
//     турели ставятся со стороны врага, ПВО — позади; на передовых и атакованных узлах — больше турелей;
//   • главная крепость — пояс турелей перед базой, ПВО у заводов, ремонтные станции у точки сбора армии, радар.
// Интерфейс совместим с ai/defense.js (threatPower, threatCenter, threatAir, threatProfile, remote, turretPower),
// поэтому общие модули (технологии, производство) работают и с ним.
import { UNITS } from '../../data/units.js';
import { isEntityVisibleTo } from '../../world/fog.js';
import { d2, dist, layerProfile, strengthVs, stats } from '../util.js';
import { isGroundTurret, isAATurret, summarize, battle } from './combat.js';

const SITE_R = 330;      // px — здания ближе этого к узлу входят в него
const COVER_G = 175;     // px — пушечная турель прикрывает экстрактор, если стоит не дальше
const COVER_A = 290;     // px — зенитная
const ALERT_R = 560;     // px — враг ближе этого к зданию узла — инцидент


export class Fortify {
  constructor(ai) {
    this.ai = ai;
    this.sites = [];
    this.incidents = [];
    this.threats = [];
    this.threatPower = 0;
    this.threatCenter = null;
    this.threatAir = false;
    this.threatProfile = [0.05, 0.1, 0.75, 0.1];
    this.remote = [];
    this.lastThreatT = -999;
    this.attackedAt = new Map();   // ключ узла -> время последнего нападения
    this.baseR = 650;
  }

  // ------------------------------------------------------------------ узлы
  buildSites() {
    const ai = this.ai, own = ai.own, g = ai.game;
    const sites = [];
    const home = { x: ai.home.x, y: ai.home.y, list: [], ext: [], tg: [], ta: [], home: true };
    sites.push(home);
    // экстракторы и их каркасы, турели, прочие здания
    for (const b of own.buildings) {
      let best = null, bd = Infinity;
      for (const s of sites) {
        const r = s.home ? 480 : SITE_R, d = d2(b.x, b.y, s.x, s.y);
        if (d < r * r && d < bd) { bd = d; best = s; }
      }
      if (!best) {
        best = { x: b.x, y: b.y, list: [], ext: [], tg: [], ta: [], home: false };
        sites.push(best);
      }
      best.list.push(b);
      if (b.def.placement === 'pool') best.ext.push(b);
      if (b.built >= 1 && isGroundTurret(b.def)) best.tg.push(b);
      if (b.built >= 1 && isAATurret(b.def)) best.ta.push(b);
      if (!best.home) {
        // центр узла — среднее по экстракторам (или по зданиям)
        const src = best.ext.length ? best.ext : best.list;
        let x = 0, y = 0; for (const e of src) { x += e.x; y += e.y; }
        best.x = x / src.length; best.y = y / src.length;
      }
    }
    // направление на врага от узла и «передовость» (насколько узел ближе к врагу, чем база)
    const ef = ai.military?.enemyBase?.() || null;
    for (const s of sites) {
      s.key = s.home ? 'home' : Math.round(s.x / 160) + ':' + Math.round(s.y / 160);
      const tx = ef ? ef.x : s.x + ai.front.x * 500, ty = ef ? ef.y : s.y + ai.front.y * 500;
      const l = Math.hypot(tx - s.x, ty - s.y) || 1;
      s.dir = { x: (tx - s.x) / l, y: (ty - s.y) / l };
      s.enemyD = ef ? l : 5000;
      s.attackedT = this.attackedAt.get(s.key) ?? -999;
      s.power = 0;
      for (const t of s.tg) s.power += stats(t.def).power * (t.hp / t.def.hp);
    }
    this.sites = sites;
    return sites;
  }

  /** Ближайший узел с пушечными турелями к точке (куда отступать под прикрытие). */
  fortressNear(x, y, minTurrets = 1) {
    let best = null, bs = Infinity;
    for (const s of this.sites) {
      if (s.tg.length < minTurrets && !s.home) continue;
      const d = d2(s.x, s.y, x, y) * (s.home ? 0.8 : 1);
      if (d < bs) { bs = d; best = s; }
    }
    return best;
  }

  // ------------------------------------------------------------------ угрозы
  assess() { this.buildSites(); this.quickAssess(); }

  quickAssess() {
    const ai = this.ai, g = ai.game, team = ai.team, now = g.time;
    const incidents = [];
    if (!this.sites.length) this.buildSites();
    const vis = ai.intel.visible;
    for (const e of vis) {
      if (e.dead || e.carriedBy != null || !e.def.weapons?.length) continue;
      if (e.def.isBuilding && e.built < 1) continue;
      if (!isEntityVisibleTo(g, e, team)) continue;
      // ближайший узел, у здания которого стоит враг
      let site = null, sd = Infinity;
      const far = stats(e.def).maxRange >= 450 ? 420 : 0;      // дальнобойные обстреливают узел издалека
      for (const s of this.sites) {
        const r = (s.home ? this.baseR : SITE_R + ALERT_R * 0.6) + far;
        const d = d2(e.x, e.y, s.x, s.y);
        if (d < r * r && d < sd) { sd = d; site = s; }
      }
      if (!site) continue;
      let inc = incidents.find((i) => i.site === site);
      if (!inc) { inc = { site, units: [], x: 0, y: 0, air: false, ground: false, naval: false }; incidents.push(inc); }
      inc.units.push(e);
      if (e.def.move === 'air') inc.air = true; else if (e.def.layer === 'sea' || e.def.layer === 'sub') inc.naval = true; else inc.ground = true;
      if (stats(e.def).arty) inc.arty = (inc.arty || 0) + 1;
    }
    // обстрел невидимым врагом (здание получило урон, а стрелка не видно): по направлению прилёта снарядов —
    // со стороны врага; отмечаем инцидент «обстрел» с оценочной точкой огневой позиции
    for (const a of ai.intel.alerts) {
      if (now - a.t > 4 || !a.building || a.attackerId != null) continue;
      let site = null, sd = Infinity;
      for (const s of this.sites) { const d = d2(a.vx, a.vy, s.x, s.y); if (d < sd) { sd = d; site = s; } }
      if (!site || sd > 700 * 700) continue;
      let inc = incidents.find((i) => i.site === site);
      const ex = a.vx + site.dir.x * 420, ey = a.vy + site.dir.y * 420;
      if (!inc) { inc = { site, units: [], x: ex, y: ey, air: false, ground: true, naval: false, shelled: true }; incidents.push(inc); }
      else inc.shelled = true;
      inc.arty = Math.max(inc.arty || 0, 1);
      inc.shellPos = { x: ex, y: ey };
    }
    for (const inc of incidents) {
      if (!inc.units.length) { inc.sum = []; inc.power = 150; inc.static = false; this.attackedAt.set(inc.site.key, now); inc.site.attackedT = now; continue; }
      let x = 0, y = 0; for (const e of inc.units) { x += e.x; y += e.y; }
      inc.x = x / inc.units.length; inc.y = y / inc.units.length;
      inc.sum = summarize(inc.units);
      inc.power = strengthVs(inc.units, [0.05, 0.1, 0.75, 0.1]);
      inc.static = inc.units.every((e) => e.def.isBuilding);
      this.attackedAt.set(inc.site.key, now);
      inc.site.attackedT = now;
    }
    // удалённые тревоги (по урону): узлы, где нас бьют невидимые враги (артиллерия, подлодки)
    this.remote.length = 0;
    for (const a of ai.intel.alerts) {
      if (now - a.t > 6) continue;
      const near = vis.filter((e) => !e.dead && e.def.weapons?.length && d2(e.x, e.y, a.vx, a.vy) < 420 * 420);
      this.remote.push({ x: near[0]?.x ?? a.x, y: near[0]?.y ?? a.y, vx: a.vx, vy: a.vy, t: a.t, power: strengthVs(near, [0.05, 0.1, 0.8, 0.05]), n: near.length, building: a.building, victim: a.victim });
    }
    this.incidents = incidents.filter((i) => !i.static).sort((a, b) => (b.site.home - a.site.home) || (b.power - a.power));
    const homeInc = this.incidents.find((i) => i.site.home);
    if (homeInc) {
      this.threats = homeInc.units;
      this.threatCenter = { x: homeInc.x, y: homeInc.y };
      this.threatPower = homeInc.power;
      this.threatProfile = layerProfile(homeInc.units);
      this.threatAir = homeInc.air;
      this.lastThreatT = now;
    } else {
      this.threats = []; this.threatCenter = null; this.threatPower = 0; this.threatAir = false;
    }
  }

  /** Сила своих турелей у базы (совместимость с общими модулями). */
  turretPower() {
    let p = 0;
    for (const t of this.ai.own.turrets) if (d2(t.x, t.y, this.ai.home.x, this.ai.home.y) < this.baseR * this.baseR) p += stats(t.def).power * (t.hp / t.def.hp);
    return p;
  }

  /** Свои турели, которые достанут врага в точке (x,y). */
  turretsCovering(x, y, layerBit = 4) {
    const out = [];
    for (const t of this.ai.own.turrets) {
      if (!(t.def._mask & layerBit)) continue;
      const r = t.def._maxRange + 40;
      if (d2(t.x, t.y, x, y) < r * r) out.push(t);
    }
    return out;
  }

  // ------------------------------------------------------------------ план укреплений
  /** Сколько турелей вида kind ('g'|'a') уже стоит, строится или заказано в радиусе r от точки. */
  coverCount(x, y, r, kind, planned) {
    const r2 = r * r;
    let n = 0;
    for (const b of this.ai.own.buildings) {
      if (!b.def.weapons?.length || b.def.isHQ) continue;
      if (kind === 'g' ? !isGroundTurret(b.def) : !isAATurret(b.def)) continue;
      if (d2(b.x, b.y, x, y) < r2) n++;
    }
    for (const p of planned) {
      const def = UNITS[p.key];
      if (!def?.weapons?.length) continue;
      if (kind === 'g' ? !isGroundTurret(def) : !isAATurret(def)) continue;
      if (d2(p.x, p.y, x, y) < r2) n++;
    }
    return n;
  }

  requests(R) {
    const ai = this.ai, p = ai.p, g = ai.game, t = g.time, own = ai.own;
    const planned = ai.economy.plannedBuilds();
    const sawAir = ai.intel.sawAir != null && t - ai.intel.sawAir < 400;
    const airHeavy = ai.intel.comp.air > 1500;
    const inc = ai.income;
    const sites = this.sites;
    const facCount = own.factories.filter((f) => !f.def.isHQ).length;
    let req = 0;
    const push = (r) => { R.push(r); req++; };

    // --- 1) срочно: узел под атакой без пушки — турель сразу (если не безнадёжно)
    for (const i of this.incidents) {
      const s = i.site;
      if (i.naval && !i.ground && !i.air) continue;
      const kind = i.air && !i.ground ? 'a' : 'g';
      const key = kind === 'a' ? 'turret_aa' : 'turret_gun';
      const have = this.coverCount(s.x, s.y, s.home ? 420 : 260, kind, planned);
      const enemy = i.power;
      if (have >= 1 + (s.home ? 2 : 0) + (enemy > 300 ? 1 : 0)) continue;
      if (!s.home && enemy > 900) continue;                    // под огнём крупной армии строить бессмысленно
      const back = { x: s.x - s.dir.x * 40, y: s.y - s.dir.y * 40 };
      push({ key, pri: 86, anchor: back, radius: 200, tag: 'def', site: s.key });
    }

    // --- 2) каждый экстрактор под защитой: земля и воздух
    const earlyAir = t > 300 || sawAir;
    for (const s of sites) {
      if (!s.ext.length) continue;
      // экстракторы узла по удалённости к врагу (сначала передние)
      const ext = s.ext.slice().sort((a, b) => dot(b, s) - dot(a, s));
      for (const e of ext) {
        const gC = this.coverCount(e.x, e.y, s.home ? COVER_G + 120 : COVER_G, 'g', planned);
        if (gC < 1) {
          const front = s.enemyD < this.frontD() + 350;
          push({ key: 'turret_gun', pri: (front ? 58 : 42) + (t - s.attackedT < 90 ? 16 : 0) + (e.built < 1 ? -8 : 0), anchor: { x: e.x + s.dir.x * 42, y: e.y + s.dir.y * 42 }, radius: 110, tag: 'def', site: s.key, cover: e.id });
          planned.push({ key: 'turret_gun', x: e.x + s.dir.x * 42, y: e.y + s.dir.y * 42 });
          break;   // по одной заявке на узел за шаг — место ищется дорого
        }
        const aC = this.coverCount(e.x, e.y, s.home ? COVER_A + 150 : COVER_A, 'a', planned);
        if (aC < 1 && (sawAir || t > 420)) {
          push({ key: 'turret_aa', pri: (sawAir ? 60 : 38) + (s.attackedT > t - 90 && sawAir ? 12 : 0), anchor: { x: e.x - s.dir.x * 36, y: e.y - s.dir.y * 36 }, radius: 120, tag: 'def', site: s.key, cover: e.id });
          planned.push({ key: 'turret_aa', x: e.x - s.dir.x * 36, y: e.y - s.dir.y * 36 });
          break;
        }
      }
      // передовой или часто атакуемый форпост — вторая/третья пушка
      if (!s.home && s.ext.length) {
        const hot = t - s.attackedT < 150;
        const front = s.enemyD < this.frontD() + 150;
        const want = 1 + (hot ? 1 : 0) + (front && t > 360 ? 1 : 0) + (hot && inc > 40 ? 1 : 0);
        if (this.coverCount(s.x, s.y, 260, 'g', planned) < want && ai.credits > 300) {
          push({ key: 'turret_gun', pri: hot ? 63 : 47, anchor: { x: s.x + s.dir.x * 70, y: s.y + s.dir.y * 70 }, radius: 160, tag: 'def', site: s.key });
        }
        if (sawAir && airHeavy && hot && this.coverCount(s.x, s.y, 300, 'a', planned) < 2) push({ key: 'turret_aa', pri: 58, anchor: { x: s.x - s.dir.x * 50, y: s.y - s.dir.y * 50 }, radius: 160, tag: 'def', site: s.key });
      }
    }

    // --- 2б) турельный захват спорных месторождений: турель у кластера ничьих/вражеских точек ближе к нам —
    //         враг туда больше не строится (видит оборону), его экстракторы в радиусе огня гибнут, мы занимаем точки
    const claim = this.claimSpot(planned);
    if (claim) push({ key: 'turret_gun', pri: claim.pri, anchor: claim.anchor, radius: 120, tag: 'def', claim: true });

    // --- 3) главная крепость
    const hot = t - this.lastThreatT < 120;
    let wantG = 0;
    if (t > 70 || hot) wantG = 2;
    if (t > 240) wantG = 3;
    if (hot) wantG += 1;
    if (inc > 45) wantG += 1;
    if (inc > 80) wantG += 1;
    const homeG = this.coverCount(ai.home.x + ai.front.x * 200, ai.home.y + ai.front.y * 200, 330, 'g', planned);
    if (homeG < wantG && facCount) {
      const k = homeG;
      const lat = ((k % 2) ? 1 : -1) * (60 + 70 * Math.floor(k / 2));
      push({ key: 'turret_gun', pri: hot ? 80 : (k < 2 ? 58 : 46), anchor: ai.planner.frontAnchor(205 + (k >= 4 ? 70 : 0), lat), radius: 220, tag: 'def', site: 'home' });
    }
    let wantA = 0;
    if (t > 240 || sawAir) wantA = 1;
    if (sawAir) wantA = 2;
    if (airHeavy) wantA = 3;
    if (ai.intel.comp.air > 4000) wantA = 4;
    const homeA = this.coverCount(ai.home.x, ai.home.y, 360, 'a', planned);
    if (homeA < wantA && facCount) {
      const k = homeA;
      const lat = ((k % 2) ? 1 : -1) * (40 + 90 * Math.floor(k / 2));
      push({ key: 'turret_aa', pri: this.threatAir ? 84 : (sawAir ? 64 : 42), anchor: ai.planner.frontAnchor(40 - 60 * (k >= 2 ? 1 : 0), lat), radius: 220, tag: 'def', site: 'home' });
    }

    // --- 4) ремонтные станции у точки сбора: армия стоит под лечением
    const army = own.army.length;
    const bays = ai.countAll('repair_bay');
    const wantBays = (army >= 4 || t > 200) ? (army >= 16 ? 2 : 1) + (army >= 34 ? 1 : 0) : 0;
    if (bays < wantBays && facCount) {
      const st = ai.military.stagePoint();
      push({ key: 'repair_bay', pri: bays === 0 ? 70 : 52, anchor: { x: st.x - ai.front.x * 30 + ai.perp.x * (bays ? 90 : 0), y: st.y - ai.front.y * 30 + ai.perp.y * (bays ? 90 : 0) }, radius: 200 });
    }
    // передовая ремонтная станция — у форпоста, где идут бои
    if (army >= 10 && t > 360 && ai.countAll('repair_bay') < wantBays + 1) {
      const fs = this.hotFrontSite();
      if (fs && !fs.home && !own.byType.repair_bay?.some((b) => d2(b.x, b.y, fs.x, fs.y) < 400 * 400) && !planned.some((q) => q.key === 'repair_bay')) {
        push({ key: 'repair_bay', pri: 48, anchor: { x: fs.x - fs.dir.x * 110, y: fs.y - fs.dir.y * 110 }, radius: 200 });
      }
    }

    // --- 5) радар: видеть подход волны заранее
    if (t > 150 && ai.countAll('radar') < 1 && inc > 14) push({ key: 'radar', pri: 56, anchor: ai.planner.frontAnchor(150, 60) });
    if (t > 420 && ai.countAll('radar') < 2 && inc > 35) {
      const fs = this.hotFrontSite();
      if (fs && !fs.home) push({ key: 'radar', pri: 35, anchor: { x: fs.x - fs.dir.x * 80, y: fs.y - fs.dir.y * 80 }, radius: 200 });
    }

    // --- 6) береговая оборона при флоте врага
    const sawNavy = ai.intel.sawNavy != null && t - ai.intel.sawNavy < 240;
    if (sawNavy && ai.naval.homeSea && ai.countAll('turret_naval') + ai.countAll('turret_naval_t2') < (inc > 50 ? 3 : 2)) {
      const s = ai.naval.homeSea;
      push({ key: 'turret_naval', pri: 57, anchor: { x: (s.x + ai.home.x) / 2, y: (s.y + ai.home.y) / 2 }, radius: 500, tag: 'def', water: true });
    }
    // --- 7) дальнобойная батарея, когда денег много: держит подступы и бьёт осаждающих
    if (ai.hasT2() && ai.credits > 3000 && inc > 60 && ai.countAll('turret_artillery') < 1 + Math.floor(inc / 90)) {
      const fs = this.hotFrontSite() || sites[0];
      push({ key: 'turret_artillery', pri: 40, anchor: { x: fs.x - fs.dir.x * 140, y: fs.y - fs.dir.y * 140 }, radius: 300, tag: 'def' });
    }
    return req;
  }

  /** Кластер спорных месторождений для турельного захвата: {anchor, pri} или null. */
  claimSpot(planned) {
    const ai = this.ai, g = ai.game, t = g.time, map = ai.map;
    const eb = ai.military.enemyBase?.();
    if (!eb || t < 35 || ai.mode.island) return null;
    let claims = 0;
    for (const q of planned) if (q.key === 'turret_gun') claims++;
    for (const b of ai.own.sites) if (b.type === 'turret_gun') claims++;
    if (claims >= 2) return null;
    const h = ai.home;
    const hd = dist(h.x, h.y, eb.x, eb.y);
    let best = null, bs = Infinity;
    for (const p of map.pools) {
      const ex = p.extractor ? g.get(p.extractor) : null;
      if (ex && ex.owner === ai.pid) continue;
      if (ex && !isEntityVisibleTo(g, ex, ai.team) && !ai.intel.mem.has(ex.id)) { /* не знаем — считаем свободным */ }
      const dh = dist(p.x, p.y, h.x, h.y), de = dist(p.x, p.y, eb.x, eb.y);
      if (de < 520 || dh > hd * 1.05) continue;
      // уже прикрыто нашей турелью
      if (this.coverCount(p.x, p.y, 260, 'g', planned) > 0) continue;
      // вражеская оборона рядом
      let blocked = false;
      for (const r of ai.intel.mem.values()) if (r.building && r.armed && d2(r.x, r.y, p.x, p.y) < 420 * 420) { blocked = true; break; }
      if (blocked) continue;
      if (ai.intel.dangerAt(p.x, p.y, 400, 30) > 120 + (ai.military.localPower?.(p.x, p.y, 450) || 0)) continue;
      // ценность кластера: сколько ничьих/вражеских точек в радиусе 300
      let n = 0, cx = 0, cy = 0;
      for (const q of map.pools) {
        if (d2(q.x, q.y, p.x, p.y) > 300 * 300) continue;
        const qe = q.extractor ? g.get(q.extractor) : null;
        if (qe && qe.owner === ai.pid) continue;
        n++; cx += q.x; cy += q.y;
      }
      cx /= n; cy /= n;
      // ближе к нам и к середине — лучше; одиночные точки — хуже
      const sc = dh * 0.7 + Math.max(0, dh - de) * 1.5 - n * 160;
      if (sc < bs) { bs = sc; best = { x: cx, y: cy, dh, de }; }
    }
    if (!best) return null;
    // турель — с нашей стороны кластера: прикрывает точки и строителя
    const l = Math.hypot(h.x - best.x, h.y - best.y) || 1;
    const anchor = { x: best.x + (h.x - best.x) / l * 50, y: best.y + (h.y - best.y) / l * 50 };
    const contested = best.de < best.dh * 1.4;
    return { anchor, pri: contested ? (t < 360 ? 68 : 60) : 50 };
  }

  /** Расстояние до врага у самого переднего узла. */
  frontD() {
    let m = Infinity; for (const s of this.sites) if (s.enemyD < m) m = s.enemyD;
    return m;
  }

  /** Передний (ближе всех к врагу) или недавно атакованный узел. */
  hotFrontSite() {
    const t = this.ai.game.time;
    let best = null, bs = Infinity;
    for (const s of this.sites) {
      if (!s.ext.length && !s.home) continue;
      const sc = s.enemyD - (t - s.attackedT < 120 ? 600 : 0);
      if (sc < bs) { bs = sc; best = s; }
    }
    return best;
  }

  /** Насколько безнадёжна оборона инцидента без армии: отношение сил турелей узла к нападающим. */
  turretRatio(inc) {
    const tur = this.turretsCovering(inc.x, inc.y, inc.air ? 8 : 4);
    if (!tur.length) return 0;
    return battle(summarize(tur), inc.sum, tur.length * 20, 0).ratio;
  }
}

function dot(e, s) { return (e.x - s.x) * s.dir.x + (e.y - s.y) * s.dir.y; }
