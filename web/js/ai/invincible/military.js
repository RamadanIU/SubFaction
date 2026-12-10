// «Непобедимый»: армия — стратегия, тактика боя и микроконтроль. Без DOM.
//
// СТРАТЕГИЯ
//   • Фокус на одном противнике — ближайшем (по известным зданиям, до контакта — по вероятной базе). Цель меняется
//     только когда он разгромлен или другой враг заметно ближе. Удары — сперва по его экстракторам ближе к нам
//     (минус доход врагу + месторождение переходит к нам), затем по заводам и ЦК.
//   • Армия стоит в «крепости»: точка сбора за передовыми турелями у ремонтных станций. Атака — только при
//     решающем перевесе по оценке боя (combat.js) над всем, что известно у цели, и над известной армией врага.
//   • Оборона упреждающая: на базе всегда гарнизон (юниты + турели + ПВО), на узлы под ударом выезжает армия,
//     если бой выигрывается с учётом турелей узла; иначе — ждёт врага под своими турелями.
// ТАКТИКА
//   • Локальная оценка каждого боя каждые 0,2 с: проигрываем — отход под ближайшие турели (враг идёт за нами
//     в зону поражения), выигрываем — добиваем. Укреплённую цель — осада: артиллерия бьёт турели с дальней
//     дистанции, танки прикрывают её вне досягаемости турелей; штурм — когда оборона сломлена.
// МИКРОКОНТРОЛЬ
//   • Фокус огня с расчётом урона по броне (без перебора урона): цель с лучшим отношением «угроза / время убийства».
//   • Повреждённые выходят из-под огня и едут на ремонтную станцию, отремонтированные возвращаются.
//   • Артиллерия держит дистанцию от техники прямой наводки.
// Честность: враги — только видимые своей команде и запомненные; приказы — только game.issue.
import { isEntityVisibleTo } from '../../world/fog.js';
import { Military } from '../military.js';
import { stats, d2, dist, medianCenter, isCombatDef, rawPower } from '../util.js';
import { summarize, battle, dpsVs, rangeVs, isTurret } from './combat.js';

const RAIDERS = new Set(['hover_tank', 'heavy_hover']);
// Флаги для экспериментов на стенде (в игре не используются).
const KN = (typeof process !== 'undefined' && process.env?.INV_KN) ? Object.fromEntries(process.env.INV_KN.split(',').map((kv) => { const [k, v] = kv.split('='); return [k, v === undefined ? 1 : +v]; })) : {};
const FLAGS = (typeof process !== 'undefined' && process.env?.INV_FLAGS) ? Object.fromEntries(process.env.INV_FLAGS.split(',').map((k) => [k, true])) : {};

/** Сила против наземных целей (зенитки и истребители не в счёт: по танкам они не стреляют). */
function surfacePower(list) {
  let p = 0;
  for (const e of list) {
    const def = e.def;
    if (!def) continue;
    const st = stats(def);
    if (!st.armed || !st.surface) continue;
    p += st.power * ((e.hp ?? def.hp) / def.hp);
  }
  return p;
}

export class InvMilitary extends Military {
  constructor(ai) {
    super(ai);
    this.focusPoint = null;
    this._stageP = null; this._stagePT = -999;
    this.lastEval = null;
    // «беспокойщики»: быстрые багги, сбивающие экспансию врага (его строители бросают работу при первом попадании)
    this.harass = { role: 'harass', ids: new Set(), state: 'gather', target: null, orderT: -999, startPower: 0, lastC: null, lastMoveT: 0, banned: new Map(), launchedT: 0 };
    this.squads.push(this.harass);
  }

  // ------------------------------------------------------------------ точки
  /** Точка сбора армии («крепость»): за передним узлом с турелями, у ремонтных станций. Меняется редко. */
  stagePoint() {
    const ai = this.ai, now = ai.game.time;
    if (this._stageP && now - this._stagePT < 30) return this._stageP;
    const h = ai.home;
    let x = h.x + ai.front.x * Math.min(300, ai.enemyDist * 0.2), y = h.y + ai.front.y * Math.min(300, ai.enemyDist * 0.2);
    const fs = ai.defense.hotFrontSite?.();
    if (fs && !fs.home) {
      const dd = dist(fs.x, fs.y, h.x, h.y);
      if (dd < 1500 && dd > 250) { const k = Math.max(0.35, (dd - 220) / dd); x = h.x + (fs.x - h.x) * k; y = h.y + (fs.y - h.y) * k; }
    }
    const p = ai.pf.nearestReachable(ai.mode.island ? 'hover' : 'land', h.x, h.y + 60, x, y, 12) || { x, y };
    if (!this._stageP || d2(p.x, p.y, this._stageP.x, this._stageP.y) > 260 * 260) this._stageP = p;
    this._stagePT = now;
    return this._stageP;
  }
  stage() { return this.stagePoint(); }
  homeStage() {
    const ai = this.ai;
    const x = ai.home.x + ai.front.x * 140, y = ai.home.y + ai.front.y * 140;
    return ai.pf.nearestPassable('land', x, y, 10) || { x, y };
  }
  rallyFor(f) {
    const ai = this.ai;
    if (ai.planner.familyOf(f.type) === 'sea') return ai.naval.stage();
    return this.stagePoint();
  }

  /** Вероятная база противника в фокусе. */
  enemyBase() { return this.focusPoint; }

  /** Сила своей армии у точки. */
  localPower(x, y, r) {
    let p = 0; const r2 = r * r;
    for (const u of this.ai.own.army) if (d2(u.x, u.y, x, y) < r2) p += stats(u.def).power * (u.hp / u.def.hp);
    return p;
  }

  // ------------------------------------------------------------------ стратегия
  strategic() {
    const ai = this.ai;
    this.pickFocus();
    this.trackEnemy();
    this.assign();
    this.updateRepairs();
    this.zoneStrategy();
    if (!FLAGS.noHarass) this.harassStrategy();
    this.mainStrategy(this.main);
    this.reserveStrategy();
    this.guardStrategy();
    this.raidStrategy();
    this.airStrategy();
    this.navyStrategy();
    this.dropStrategy();
    this.oldDropsStrategy();
    ai.state = this.main.state;
  }

  /** Пиковая оценка армии врага: что видели за последние минуты (медленно забывается). */
  trackEnemy() {
    const now = this.ai.game.time;
    const pw = surfacePower(this.enemyArmyKnown(null, 150));
    const dt = now - (this.peakT ?? now);
    this.peakT = now;
    this.enemyPeak = Math.max(pw, (this.enemyPeak || 0) * Math.pow(0.5, dt / (KN.peakHL ?? 150)));
  }

  /**
   * Контроль середины в начале игры: небольшой отряд стоит у спорных месторождений — противник там не строится
   * (видит угрозу), его строители и одиночные экстракторы уничтожаются, наши строители занимают точки.
   */
  zoneStrategy() {
    const ai = this.ai, sq = this.second, now = ai.game.time;
    sq.role = 'zone';
    const units = this.members(sq);
    if (!units.length) return;
    if (now > 600 || ai.mode.island) { for (const u of units) this.add(this.main, u); return; }
    const c = medianCenter(units);
    // свой узел под ударом рядом — помочь
    const inc = this.chooseIncident(units, c, { maxD: 700 });
    if (inc) { sq.state = 'defend'; const p = this.incidentPoint(inc); this.sendTo(sq, units, p.x, p.y, true); return; }
    if (!sq.zone || now - (sq.zoneT || 0) > 25 || (sq.zone && d2(c.x, c.y, sq.zone.x, sq.zone.y) < 150 * 150 && now - (sq.zoneT || 0) > 12)) {
      sq.zoneT = now;
      sq.zone = this.pickZone(units, c);
    }
    if (!sq.zone) { const st = this.stagePoint(); sq.state = 'hold'; this.sendTo(sq, units, st.x, st.y, true); return; }
    sq.state = 'zone';
    this.sendTo(sq, units, sq.zone.x, sq.zone.y, true);
  }

  /** Спорное месторождение: между базами, без вражеских турелей рядом; приоритет — где враг строится. */
  pickZone(units, c) {
    const ai = this.ai, map = ai.map, now = ai.game.time, intel = ai.intel;
    const eb = this.focusPoint;
    if (!eb) return null;
    const h = ai.home;
    const hd = dist(h.x, h.y, eb.x, eb.y);
    let best = null, bs = Infinity;
    for (const p of map.pools) {
      const dh = dist(p.x, p.y, h.x, h.y), de = dist(p.x, p.y, eb.x, eb.y);
      if (de < 600 || dh > hd * 0.85) continue;
      if (de < dh * 0.6) continue;
      // вражеские турели/заводы рядом — не наш бой
      let blocked = false, enemyEco = 0;
      for (const r of intel.mem.values()) {
        if (!r.building) continue;
        const d = d2(r.x, r.y, p.x, p.y);
        if (r.armed && d < 380 * 380) { blocked = true; break; }
        if (d < 300 * 300 && r.def.placement === 'pool') enemyEco++;
      }
      if (blocked) continue;
      const ev = this.evalFight(units, p.x, p.y, 450);
      if (ev.ratio < 1.2) continue;
      const mine = map.pools[p.id]?.extractor && ai.game.get(map.pools[p.id].extractor)?.owner === ai.pid;
      let sc = dist(c.x, c.y, p.x, p.y) * 0.5 + Math.abs(dh - de) * 0.8 - enemyEco * 400 - (mine ? 0 : 150);
      if (sc < bs && this.reachableFor(this.moveClass(units), c.x, c.y, p.x, p.y)) { bs = sc; best = { x: p.x, y: p.y, id: p.id }; }
    }
    return best;
  }

  /** Фокус: ближайший противник; держим его до разгрома. */
  pickFocus() {
    const ai = this.ai, g = ai.game, home = ai.home;
    const byOwner = new Map();
    for (const r of ai.intel.mem.values()) {
      if (!r.building || g.players[r.owner]?.defeated) continue;
      const d = d2(r.x, r.y, home.x, home.y);
      const o = byOwner.get(r.owner);
      if (!o || d < o.d) byOwner.set(r.owner, { d, x: r.x, y: r.y, hq: null });
      if (r.def.isHQ || r.def.builds) { const oo = byOwner.get(r.owner); if (!oo.hq || d < d2(oo.hq.x, oo.hq.y, home.x, home.y)) oo.hq = { x: r.x, y: r.y }; }
    }
    let cur = this.focusEnemy;
    if (cur != null && (g.players[cur]?.defeated || !byOwner.has(cur))) cur = cur != null && g.players[cur]?.defeated ? null : cur;
    let best = null, bd = Infinity;
    for (const [o, v] of byOwner) if (v.d < bd) { bd = v.d; best = o; }
    if (cur == null || (best != null && best !== cur && byOwner.has(cur) && bd < byOwner.get(cur).d * 0.45)) cur = best;
    this.focusEnemy = cur;
    const fv = cur != null ? byOwner.get(cur) : null;
    if (fv) this.focusPoint = fv.hq || { x: fv.x, y: fv.y };
    else {
      let c = null, cd = Infinity;
      for (const k of ai.intel.candidates) { if (k.cleared) continue; const d = d2(k.x, k.y, home.x, home.y); if (d < cd) { cd = d; c = k; } }
      this.focusPoint = c ? { x: c.x, y: c.y } : this.focusPoint;
    }
  }

  assign() {
    const ai = this.ai, p = ai.p;
    const guardNeed = this.guardQuota();
    for (const e of ai.own.army) {
      if (e.ai.sq || e.ai.repair) continue;
      const d = e.def;
      if (!isCombatDef(d)) continue;
      if (e.type === 'scout_buggy' || (e.type === this.harassType() && this.harass.ids.size < this.harassWant())) { this.add(this.harass, e); continue; }
      if (d.move === 'air') { this.add(this.air, e); continue; }
      if (d.move === 'sea') { this.add(this.navy, e); continue; }
      const canAttack = d.move === 'hover' ? ai.mode.hoverPath : ai.mode.landPath;
      if (!canAttack) { this.add(this.defense, e); continue; }
      if (RAIDERS.has(e.type) && this.raid.ids.size < p.raid && !ai.mode.island) { this.add(this.raid, e); continue; }
      if (this.defense.ids.size < guardNeed && !stats(d).arty) { this.add(this.defense, e); continue; }
      this.add(this.main.state === 'attack' || this.main.state === 'siege' ? this.reserve : this.main, e);
    }
  }

  guardQuota() {
    const ai = this.ai, t = ai.game.time;
    let n = t < 200 ? 1 : 3;
    if (ai.own.army.length > 20) n++;
    if (ai.own.army.length > 40) n += 2;
    if (t - (ai.defense.lastThreatT ?? -999) < 120) n += 2;
    return n;
  }

  /** Оценка боя: наши юниты (+ турели в зоне) против врагов у точки (видимые + недавно замеченные). */
  evalFight(units, x, y, r = 520, extraEnemy = null) {
    const ai = this.ai, g = ai.game, now = g.time, r2 = r * r;
    const foes = [];
    const seen = new Set();
    for (const e of ai.intel.visible) {
      if (e.dead || e.carriedBy != null || !e.def.weapons?.length) continue;
      if (e.def.isBuilding && e.built < 1) continue;
      if (d2(e.x, e.y, x, y) > r2) continue;
      foes.push(e); seen.add(e.id);
    }
    for (const m of ai.intel.mem.values()) {
      if (seen.has(m.id) || !m.armed) continue;
      if (!m.building && now - m.seen > 25) continue;
      if (m.building && (m.built ?? 1) < 1) continue;
      if (d2(m.x, m.y, x, y) > r2) continue;
      foes.push(m);
    }
    if (extraEnemy) foes.push(...extraEnemy);
    const ours = units.slice();
    const tur = [];
    for (const t of ai.own.turrets) { const rr = t.def._maxRange + 60; if (d2(t.x, t.y, x, y) < rr * rr) tur.push(t); }
    let heal = 0;
    for (const b of ai.own.byType.repair_bay || []) if (d2(b.x, b.y, x, y) < 260 * 260) heal += 90;
    for (const b of ai.own.builders) if (d2(b.x, b.y, x, y) < 300 * 300 && b.orders[0]?.type === 'assist') heal += 30;
    const res = battle(summarize(ours.concat(tur)), summarize(foes), heal, 0);
    res.foes = foes; res.turrets = tur.length;
    return res;
  }

  /** Сила известной армии врага (подвижные вооружённые, замеченные недавно). */
  enemyArmyKnown(owner = null, maxAge = 100) {
    const now = this.ai.game.time, out = [];
    for (const m of this.ai.intel.mem.values()) {
      if (m.building || !m.armed || now - m.seen > maxAge) continue;
      if (owner != null && m.owner !== owner) continue;
      out.push(m);
    }
    return out;
  }

  /** Инцидент, на который выгодно выехать отряду. */
  chooseIncident(units, c, opts = {}) {
    const ai = this.ai, F = ai.defense;
    let best = null, bs = Infinity;
    const move = this.moveClass(units);
    for (const inc of F.incidents) {
      if (!inc.ground && !(inc.naval && move === 'hover')) continue;
      if (opts.minPow && inc.power < opts.minPow) continue;
      if (opts.needUnits && !(inc.units || []).some((e) => !e.dead && e.def.move !== 'air')) continue;
      const p = this.incidentPoint(inc);
      const maxD = (opts.maxD || 0) + (inc.arty ? 500 : 0);
      if (opts.maxD && d2(p.x, p.y, opts.from?.x ?? c.x, opts.from?.y ?? c.y) > maxD * maxD) continue;
      if (!this.reachableFor(move, c.x, c.y, p.x, p.y)) continue;
      const ev = this.evalFight(units, p.x, p.y, 520, null);
      // артиллерия вблизи беспомощна (мёртвая зона) — по ней выезжаем и при меньшем перевесе
      const need = inc.site.home ? 0.55 : inc.arty ? 0.8 : 1.15;
      if (ev.ratio < need) continue;
      const s = dist(c.x, c.y, p.x, p.y) - (inc.site.home ? 900 : 0) - inc.site.ext.length * 120 - inc.power - (inc.arty ? 600 : 0);
      if (s < bs) { bs = s; best = inc; }
    }
    return best;
  }

  /** Куда выезжать на инцидент: к артиллерии врага (она решает исход), иначе — к центру нападающих. */
  incidentPoint(inc) {
    if (inc.arty) {
      const arts = inc.units.filter((e) => !e.dead && stats(e.def).arty);
      if (arts.length) { let x = 0, y = 0; for (const e of arts) { x += e.x; y += e.y; } return { x: x / arts.length, y: y / arts.length }; }
      if (inc.shellPos) return inc.shellPos;
    }
    return { x: inc.x, y: inc.y };
  }

  mainStrategy(sq) {
    const ai = this.ai, g = ai.game, now = g.time, F = ai.defense;
    const units = this.members(sq);
    if (!units.length) { sq.state = 'hold'; return; }
    const c = medianCenter(units);
    const pw = this.power(units);
    const stage = this.stagePoint();

    // 1) база под серьёзной угрозой, гарнизон не справляется — назад, даже из атаки
    const homeInc = F.incidents.find((i) => i.site.home);
    if (homeInc) {
      const gu = this.members(this.defense);
      const ev = this.evalFight(gu, homeInc.x, homeInc.y);
      if (ev.ratio < 1.6) {
        sq.state = 'defend';
        this.sendTo(sq, units, homeInc.x, homeInc.y, true);
        return;
      }
    }
    // 2) выезд на атакованный узел, если бой выигрывается
    if (sq.state !== 'attack' && sq.state !== 'siege') {
      // мелкие стычки у форпостов — дело гарнизона, турелей и резерва; главная армия — на серьёзные угрозы
      const inc = this.chooseIncident(units, c, { minPow: Math.max(KN.incMin ?? 0, pw * (KN.incFrac ?? 0)), needUnits: true });
      if (inc) { sq.state = 'intercept'; sq.incT = now; this.advance(sq, units, c, this.incidentPoint(inc)); return; }
      if (sq.state === 'intercept' && now - (sq.incT || 0) < 5) return;
    } else {
      // в атаке: узел с экстракторами рядом с армией — помочь по пути
      const inc = this.chooseIncident(units, c, { maxD: 900 });
      if (inc && !inc.site.home) { this.advance(sq, units, c, this.incidentPoint(inc)); return; }
    }

    if (sq.state === 'retreat') {
      if (d2(c.x, c.y, sq.retreatTo.x, sq.retreatTo.y) < 260 * 260 || now - sq.retreatT > 25) sq.state = 'hold';
      else { this.sendTo(sq, units, sq.retreatTo.x, sq.retreatTo.y, false); return; }
    }

    if (sq.state === 'attack' || sq.state === 'siege') {
      if (pw < sq.startPower * 0.4) { this.retreat(sq, units, stage); return; }
      const t = sq.target;
      let valid = !!t;
      if (t && t.kind === 'building') valid = ai.intel.mem.has(t.id);
      else if (t) valid = !(g.isVisible(ai.team, t.x, t.y) && d2(c.x, c.y, t.x, t.y) < 250 * 250);
      if (!valid || now - (sq.retargetT || 0) > 15) {
        const nt = this.pickTarget(sq, units);
        sq.retargetT = now;
        if (!nt) { sq.state = 'hold'; return; }
        if (!valid || !t || nt.id !== t.id) sq.target = nt;
      }
      // застревание
      if (sq.lastC && d2(c.x, c.y, sq.lastC.x, sq.lastC.y) > 120 * 120) { sq.lastC = { x: c.x, y: c.y }; sq.lastMoveT = now; }
      else if (now - sq.lastMoveT > 25 && !this.inCombat(units)) {
        if (sq.target?.id) sq.banned.set(sq.target.id, now + 90);
        sq.target = this.pickTarget(sq, units, { exclude: [sq.target] }) || sq.target;
        sq.lastMoveT = now; sq.lastC = { x: c.x, y: c.y };
      }
      if (!sq.target) { sq.state = 'hold'; return; }
      if (sq.target.kind === 'hunt') { this.huntSpread(sq, units, 8); return; }
      // перед штурмом — проверка сил у цели; укреплённая цель — осада
      const ev = this.evalFight(units, sq.target.x, sq.target.y, 560);
      if (ev.ratio < 0.9 && !this.inCombat(units) && d2(c.x, c.y, sq.target.x, sq.target.y) > 700 * 700) {
        sq.banned.set(sq.target.id ?? -1, now + 60);
        this.retreat(sq, units, stage);
        return;
      }
      if (this.siege(sq, units, c, sq.target, ev)) { sq.state = 'siege'; return; }
      sq.state = 'attack';
      this.advance(sq, units, c, sq.target);
      return;
    }

    // hold: стоим в крепости, ждём перевеса
    sq.state = 'hold';
    this.sendTo(sq, units, stage.x, stage.y, true);
    const tgt = this.pickTarget(sq, units);
    if (!tgt) return;
    const ev = this.evalFight(units, tgt.x, tgt.y, 650);
    const enemyArmy = this.enemyArmyKnown(this.focusEnemy, 150);
    const armyEv = enemyArmy.length ? battle(summarize(units), summarize(enemyArmy)).ratio : 99;
    const gathered = units.filter((u) => d2(u.x, u.y, stage.x, stage.y) < 420 * 420).length >= units.length * 0.75;
    const big = units.length >= 45 || (ai.credits > 3000 && units.length >= 25);
    const healthy = units.reduce((a, u) => a + u.hp / u.def.hp, 0) / units.length > 0.8;
    const minPw = Math.min(900, 300 + now * 0.5);
    const raw = surfacePower(units.concat(this.members(this.reserve), this.members(this.defense), this.members(this.air)));
    const peakOk = raw >= (this.enemyPeak || 0) * (KN.peak ?? 1.25);
    this.holdDbg = { ev: +ev.ratio.toFixed(2), armyEv: +armyEv.toFixed(2), raw: raw | 0, peak: (this.enemyPeak || 0) | 0, gathered, healthy, pw: pw | 0, n: units.length };
    if ((gathered || big) && healthy && pw >= minPw && peakOk && ((ev.ratio >= (KN.evA ?? 1.7) && armyEv >= (KN.armyA ?? 1.3)) || (big && ev.ratio >= 1.2))) {
      sq.state = 'attack'; sq.target = tgt; sq.startPower = pw; sq.launchedT = now;
      sq.lastC = { x: c.x, y: c.y }; sq.lastMoveT = now; sq.retargetT = now;
      this.wave++; this.attacks++;
      this.advance(sq, units, c, tgt);
    }
  }

  /** Осада укреплённой цели. true — идёт осада (приказы отданы). */
  siege(sq, units, c, tgt, ev) {
    const ai = this.ai;
    // турели врага у цели
    const tur = [];
    for (const m of ai.intel.mem.values()) if (m.building && m.armed && (m.built ?? 1) >= 1 && d2(m.x, m.y, tgt.x, tgt.y) < 500 * 500) tur.push(m);
    if (!tur.length) return false;
    const arty = units.filter((u) => stats(u.def).arty);
    const direct = units.filter((u) => !stats(u.def).arty);
    // штурм, если перевес подавляющий
    if (ev.ratio >= 3 || arty.length < 2) return false;
    // ближайшая к нам турель — её и осаждаем
    let tt = null, td = Infinity;
    for (const m of tur) { const d = d2(m.x, m.y, c.x, c.y); if (d < td) { td = d; tt = m; } }
    const l = Math.sqrt(td) || 1;
    const ux = (c.x - tt.x) / l, uy = (c.y - tt.y) / l;
    const tr = tt.def._maxRange || 250;
    const ar = Math.min(...arty.map((u) => stats(u.def).maxRange));
    const ap = this.walk(arty[0], tt.x + ux * Math.max(tr + 90, ar - 70), tt.y + uy * Math.max(tr + 90, ar - 70));
    const dp = this.walk(direct[0] || arty[0], tt.x + ux * (tr + 70), tt.y + uy * (tr + 70));
    this.sendTo(sq, arty, ap.x, ap.y, true);
    if (direct.length) this.sendTo(sq, direct, dp.x, dp.y, true);
    // артиллерии — приказ бить турель, когда она в досягаемости
    const ent = ai.game.get(tt.id);
    if (ent && isEntityVisibleTo(ai.game, ent, ai.team)) {
      const ids = arty.filter((u) => d2(u.x, u.y, ent.x, ent.y) < (stats(u.def).maxRange + 20) ** 2 && !(u.orders[0]?.type === 'attack' && u.orders[0].target === ent.id)).map((u) => u.id);
      if (ids.length) { ai.issue({ type: 'attack', ids, target: ent.id }); for (const u of arty) if (ids.includes(u.id)) u.ai.micro = ai.game.time + 3; }
    }
    return true;
  }

  walk(u, x, y) {
    const move = u?.def.move || 'land';
    if (move === 'air') return { x, y };
    return this.ai.pf.nearestReachable(move, u.x, u.y, x, y, 10) || { x, y };
  }

  retreat(sq, units, to) {
    const ai = this.ai;
    const c = medianCenter(units);
    const f = ai.defense.fortressNear(c.x, c.y);
    let p = to;
    const naval = units[0]?.def.move === 'sea';
    if (naval) p = ai.naval.stage() || to || ai.home;
    else if (f) {
      const px = f.x - f.dir.x * 90, py = f.y - f.dir.y * 90;
      p = ai.pf.nearestPassable(units[0]?.def.move === 'air' ? 'air' : (units[0]?.def.move || 'land'), px, py, 10) || { x: px, y: py };
      // если крепость дальше от нас, чем точка сбора, а точка сбора ближе к дому — туда
      if (to && d2(c.x, c.y, to.x, to.y) < d2(c.x, c.y, p.x, p.y) * 0.6) p = to;
    }
    sq.state = 'retreat'; sq.retreatT = ai.game.time; sq.retreatTo = p;
    this.sendTo(sq, units, p.x, p.y, false, true);
  }

  /** Цель: здания врага в фокусе; экстракторы ближе к нам — первыми. */
  pickTarget(sq, units, opts = {}) {
    const ai = this.ai, g = ai.game, intel = ai.intel, now = g.time;
    const c = medianCenter(units);
    const move = this.moveClass(units);
    let best = null, bs = Infinity;
    for (const r of intel.mem.values()) {
      if (!r.building || g.players[r.owner]?.defeated) continue;
      if ((sq.banned.get(r.id) || 0) > now) continue;
      if (opts.exclude && opts.exclude.some((x) => x && d2(x.x, x.y, r.x, r.y) < 400 * 400)) continue;
      let s = dist(c.x, c.y, r.x, r.y) * 0.6 + dist(ai.home.x, ai.home.y, r.x, r.y) * 0.4;
      if (this.focusEnemy != null && r.owner !== this.focusEnemy) s *= 2.2;
      if (r.def.placement === 'pool') s *= 0.62;
      else if (r.def.isHQ || r.def.builds) s *= 0.85;
      else if (!r.armed) s *= 1.1;
      s += intel.powerNear(r.x, r.y, 450, 60) * 0.5;
      if (s >= bs) continue;
      if (move === 'sea') { if (!ai.naval.firePoint(c.x, c.y, r.x, r.y, 420)) continue; }
      else if (!this.reachableFor(move, c.x, c.y, r.x, r.y)) continue;
      bs = s; best = { x: r.x, y: r.y, id: r.id, kind: 'building' };
    }
    if (best) return best;
    for (const cand of intel.candidates) {
      if (cand.cleared) continue;
      const s = dist(c.x, c.y, cand.x, cand.y);
      if (s >= bs) continue;
      if (move === 'sea') { if (!ai.naval.firePoint(c.x, c.y, cand.x, cand.y, 600)) continue; }
      else if (!this.reachableFor(move, c.x, c.y, cand.x, cand.y + 60)) continue;
      bs = s; best = { x: cand.x, y: cand.y, kind: 'candidate' };
    }
    if (best) return best;
    const rf = ai.reachFilter(move, c.x, c.y);
    const cell = intel.oldestCell(c.x, c.y, rf);
    return cell ? { x: cell.x, y: cell.y, kind: 'hunt' } : null;
  }

  /** Видимая (или недавно замеченная) артиллерия врага у наших узлов, которую отряд может безопасно атаковать. */
  huntArtillery(units, c) {
    const ai = this.ai, now = ai.game.time, F = ai.defense;
    let best = null, bs = Infinity;
    for (const m of ai.intel.mem.values()) {
      if (m.building || now - m.seen > 8 || !stats(m.def).arty) continue;
      let nearSite = Infinity;
      for (const s of F.sites) nearSite = Math.min(nearSite, d2(s.x, s.y, m.x, m.y));
      if (nearSite > 1100 * 1100) continue;
      const ev = this.evalFight(units, m.x, m.y, 320);
      if (ev.ratio < 0.9) continue;
      const sc = dist(c.x, c.y, m.x, m.y);
      if (sc < bs && this.reachableFor(this.moveClass(units), c.x, c.y, m.x, m.y)) { bs = sc; best = m; }
    }
    return best;
  }

  /** Гарнизон: всегда у базы; выезжает к ближним узлам, если бой выигрышный. */
  guardStrategy() {
    const ai = this.ai, sq = this.defense, F = ai.defense;
    const units = this.members(sq);
    if (!units.length) return;
    const homeInc = F.incidents.find((i) => i.site.home);
    if (homeInc) { sq.state = 'fight'; this.sendTo(sq, units, homeInc.x, homeInc.y, true); return; }
    const c = medianCenter(units);
    const inc = this.chooseIncident(units, c, { maxD: 1000, from: ai.home });
    if (inc) { sq.state = 'remote'; const p = this.incidentPoint(inc); this.sendTo(sq, units, p.x, p.y, true); return; }
    sq.state = 'hold';
    const p = this.homeStage();
    this.sendTo(sq, units, p.x, p.y, true);
  }

  raidStrategy() {
    const ai = this.ai, sq = this.raid, now = ai.game.time;
    const units = this.members(sq);
    if (!units.length) return;
    const c = medianCenter(units);
    // охотники: вражеская артиллерия у наших узлов — главная цель (быстрые ховеры её догоняют)
    const art = this.huntArtillery(units, c);
    if (art) { sq.state = 'hunt'; sq.target = null; this.sendTo(sq, units, art.x, art.y, true); return; }
    // база под ударом — рейдеры дома нужнее
    const homeInc = ai.defense.incidents.find((i) => i.site.home && i.power > 150);
    if (homeInc && d2(c.x, c.y, ai.home.x, ai.home.y) < 1400 * 1400) { sq.state = 'defend'; this.sendTo(sq, units, homeInc.x, homeInc.y, true); return; }
    const minN = Math.max(3, Math.min(ai.p.raid - 1, 4));
    if (units.length < minN && sq.state !== 'raid') {
      const inc = this.chooseIncident(units, c, { maxD: 800 });
      if (inc) { sq.state = 'defend'; const p = this.incidentPoint(inc); this.sendTo(sq, units, p.x, p.y, true); return; }
      sq.state = 'gather';
      const st = this.stagePoint();
      this.sendTo(sq, units, st.x, st.y, true);
      return;
    }
    // отряд потрёпан — домой на ремонт
    const hpFrac = units.reduce((a, u) => a + u.hp / u.def.hp, 0) / units.length;
    if (sq.state === 'raid' && hpFrac < 0.45 && (ai.own.byType.repair_bay || []).length) {
      for (const u of units) if (u.hp < u.def.hp * 0.7) this.sendRepair(u);
      return;
    }
    const pw = this.power(units);
    const t = sq.target;
    let gone = !t;
    if (t && t.id != null) {
      const m = ai.intel.mem.get(t.id);
      gone = !m || (m.def.canBuild && now - m.seen > 6 && d2(c.x, c.y, m.x, m.y) < 260 * 260);
    } else if (t) gone = ai.game.isVisible(ai.team, t.x, t.y) && d2(c.x, c.y, t.x, t.y) < 220 * 220;
    if (gone || now - (sq.retargetT || 0) > 8) {
      sq.retargetT = now;
      const nt = this.pickRaidTarget(units, c, pw);
      if (nt && (!t || gone || nt.id !== t.id)) sq.target = nt;
      else if (!nt) sq.target = null;
    }
    if (sq.target) { sq.state = 'raid'; this.sendTo(sq, units, sq.target.x, sq.target.y, true); }
    else { sq.state = 'gather'; const st = this.stagePoint(); this.sendTo(sq, units, st.x, st.y, true); }
  }

  /**
   * Цель набега: строители и экстракторы врага там, где нет сил, способных ответить (турели — по памяти
   * навсегда, техника — по недавним наблюдениям). Дальние от его ЦК — лучше: туда не успевает гарнизон.
   * Если целей не знаем — осматриваем месторождения, которые давно не видели.
   */
  pickRaidTarget(units, c, pw) {
    const ai = this.ai, intel = ai.intel, now = ai.game.time;
    const move = this.moveClass(units);
    const eb = this.focusPoint;
    let best = null, bs = Infinity;
    for (const r of intel.mem.values()) {
      const isB = r.def.canBuild && !r.building && now - r.seen < 10;
      const isE = r.building && r.def.placement === 'pool';
      if (!isB && !isE) continue;
      if ((this.raid.banned.get(r.id) || 0) > now) continue;
      const danger = intel.powerNear(r.x, r.y, 430, 25);
      if (danger > pw * 0.5) continue;
      let s = dist(c.x, c.y, r.x, r.y) + danger * 8;
      if (isB) s *= 0.55;
      if (isE && (r.built ?? 1) < 1) s *= 0.7;
      if (eb && d2(r.x, r.y, eb.x, eb.y) < 700 * 700) s += 900;
      if (this.focusEnemy != null && r.owner !== this.focusEnemy) s *= 1.4;
      if (s < bs && this.reachableFor(move, c.x, c.y, r.x, r.y)) { bs = s; best = { x: r.x, y: r.y, id: r.id }; }
    }
    if (best) return best;
    // разведка месторождений: не свои, давно не виденные, без известной угрозы
    for (const pool of ai.map.pools) {
      const cx = Math.floor(pool.x / 320), cy = Math.floor(pool.y / 320);
      const age = now - (intel.seenAt[cy * intel.gw + cx] ?? -999);
      if (age < 45) continue;
      if (ai.own.extractors.some((e) => d2(e.x, e.y, pool.x, pool.y) < 40 * 40)) continue;
      if (intel.powerNear(pool.x, pool.y, 430, 40) > pw * 0.5) continue;
      if (d2(pool.x, pool.y, ai.home.x, ai.home.y) < 900 * 900) continue;
      let s = dist(c.x, c.y, pool.x, pool.y) - Math.min(300, age) * 2;
      if (eb && d2(pool.x, pool.y, eb.x, eb.y) < 700 * 700) s += 900;
      if (s < bs && this.reachableFor(move, c.x, c.y, pool.x, pool.y)) { bs = s; best = { x: pool.x, y: pool.y, kind: 'scout' }; }
    }
    return best;
  }

  airStrategy() {
    const ai = this.ai, sq = this.air, F = ai.defense;
    const units = this.members(sq);
    if (!units.length) return;
    const fighters = units.filter((u) => !stats(u.def).surface);
    const strikers = units.filter((u) => stats(u.def).surface && !u.def.transport);
    // истребители: к любому узлу, где враг в воздухе; иначе — над ударной группой / армией
    if (fighters.length) {
      const airInc = F.incidents.find((i) => i.air);
      if (airInc) this.sendTo(sq, fighters, airInc.x, airInc.y, true);
      else {
        const grp = strikers.length >= 3 ? strikers : this.members(this.main);
        const mc = grp.length ? medianCenter(grp) : this.stagePoint();
        this.sendTo(sq, fighters, mc.x, mc.y, true);
      }
    }
    if (strikers.length) this.strikeStrategy(sq, strikers);
  }

  /** Зенитная мощь врага у точки (видимые + недавно замеченные + зенитные здания из памяти). */
  aaPower(x, y, r = 460) {
    const now = this.ai.game.time, r2 = r * r;
    let p = 0;
    for (const m of this.ai.intel.mem.values()) {
      if (!m.armed || (!m.building && now - m.seen > 30)) continue;
      if (m.building && (m.built ?? 1) < 1) continue;
      if (!stats(m.def).aa || d2(m.x, m.y, x, y) > r2) continue;
      p += m.def.cost * Math.max(0.3, m.hp / m.def.hp);
    }
    return p;
  }

  /**
   * Ударные вертолёты. Противник почти не строит ПВО, пока не увидит авиацию, поэтому группа копится скрытно
   * у базы и вводится сразу крупной: по артиллерии и технике у наших узлов, затем по его армии, строителям и
   * экстракторам — там, где ПВО нет. Зенитки и перехватчики — первые цели; при сильной ПВО — отход.
   */
  strikeStrategy(sq, units) {
    const ai = this.ai, now = ai.game.time, F = ai.defense;
    const c = medianCenter(units);
    const n = units.length;
    const cost = units.reduce((a, u) => a + u.def.cost * (u.hp / u.def.hp), 0);
    // потрёпанные — на ремонт
    for (const u of units) if (u.hp < u.def.hp * 0.4 && now - u.lastDamagedAt < 3) this.sendRepair(u);
    // 1) наш узел атакован — бьём нападающих, если ПВО у них слабая
    let best = null, bs = Infinity;
    for (const inc of F.incidents) {
      if (!inc.units?.length) continue;
      const p = this.incidentPoint(inc);
      if (this.aaPower(p.x, p.y) > cost * 0.35) continue;
      if (n < 3 && !inc.site.home) continue;
      const s = dist(c.x, c.y, p.x, p.y) - (inc.site.home ? 800 : 0) - (inc.arty ? 500 : 0) - inc.power;
      if (s < bs) { bs = s; best = p; }
    }
    if (best) { sq.state = 'defend'; sq.target = null; this.sendTo(sq, units, best.x, best.y, true); return; }
    // 2) ждём, пока группа станет ударной (первое появление — сразу крупным числом)
    const minN = sq.revealed ? 3 : 5;
    if (n < minN && sq.state !== 'strike') {
      sq.state = 'gather';
      const h = ai.home;
      const x = h.x - ai.front.x * 120, y = h.y - ai.front.y * 120;
      this.sendTo(sq, units, x, y, true);
      return;
    }
    // 3) цель: армия врага без ПВО (артиллерия — в первую очередь), строители, экстракторы
    const t = sq.target;
    let gone = !t;
    if (t) {
      const m = t.id != null ? ai.intel.mem.get(t.id) : null;
      gone = !m || (!m.building && now - m.seen > 6 && d2(c.x, c.y, m.x, m.y) < 250 * 250);
      if (!gone && this.aaPower(t.x, t.y) > cost * 0.5) { sq.banned.set(t.id, now + 60); gone = true; }
    }
    if (gone || now - (sq.retargetT || 0) > 6) {
      sq.retargetT = now;
      let nb = null, ns = Infinity;
      for (const r of ai.intel.mem.values()) {
        const unit = !r.building && now - r.seen < 15;
        if (!unit && !(r.building && r.def.placement === 'pool')) continue;
        if (unit && !r.armed && !r.def.canBuild) continue;
        if (unit && r.def.move === 'air') continue;
        if ((sq.banned.get(r.id) || 0) > now) continue;
        const aa = this.aaPower(r.x, r.y);
        if (aa > cost * 0.3) continue;
        let s = dist(c.x, c.y, r.x, r.y) + aa * 3;
        if (unit && stats(r.def).arty) s -= 700;
        else if (unit && r.armed) s -= 350;
        else if (r.def.canBuild) s -= 250;
        if (this.focusEnemy != null && r.owner !== this.focusEnemy) s += 600;
        if (s < ns) { ns = s; nb = { x: r.x, y: r.y, id: r.id }; }
      }
      if (nb) sq.target = nb;
      else if (gone) sq.target = null;
    }
    if (sq.target) { sq.state = 'strike'; sq.revealed = true; this.sendTo(sq, units, sq.target.x, sq.target.y, true); return; }
    sq.state = 'gather';
    const st = this.stagePoint();
    this.sendTo(sq, units, st.x, st.y, true);
  }

  // ------------------------------------------------------------------ ремонт
  sendRepair(e) {
    const ai = this.ai;
    const bays = ai.own.byType.repair_bay;
    if (!bays || !bays.length || e.def._plane) return false;
    const bay = this.nearestOf(bays, e);
    if (d2(bay.x, bay.y, e.x, e.y) > 2200 * 2200) return false;
    if (e.def.move !== 'air' && !this.reachableFor(e.def.move, e.x, e.y, bay.x, bay.y)) return false;
    this.remove(e);
    e.ai.repair = true;
    this.repairing.add(e.id);
    const k = e.id % 6, a = (k / 6) * Math.PI * 2;
    ai.issue({ type: 'move', ids: [e.id], x: bay.x + Math.cos(a) * 55, y: bay.y + Math.sin(a) * 55 });
    return true;
  }

  updateRepairs() {
    const ai = this.ai, g = ai.game;
    const bays = ai.own.byType.repair_bay || [];
    for (const id of [...this.repairing]) {
      const e = g.get(id);
      if (!e) { this.repairing.delete(id); continue; }
      const bay = bays.length ? this.nearestOf(bays, e) : null;
      const homeInc = ai.defense.incidents.find((i) => i.site.home);
      if (!bay || e.hp >= e.def.hp * 0.92 || (homeInc && e.hp > e.def.hp * 0.6)) {
        this.repairing.delete(id); e.ai.repair = false; e.ai.dest = null;
        continue;
      }
      if (e.orders.length === 0 && d2(e.x, e.y, bay.x, bay.y) > 85 * 85) {
        const k = e.id % 6, a = (k / 6) * Math.PI * 2;
        ai.issue({ type: 'move', ids: [e.id], x: bay.x + Math.cos(a) * 55, y: bay.y + Math.sin(a) * 55 });
      }
    }
    // стоящие в крепости слегка повреждённые — к станции
    if (bays.length) {
      for (const sq of [this.main, this.defense]) {
        if (sq.state !== 'hold') continue;
        for (const u of this.members(sq)) {
          if (u.hp < u.def.hp * 0.75 && ai.game.time - u.lastDamagedAt > 4 && this.repairing.size < 12) this.sendRepair(u);
        }
      }
    }
  }

  // ------------------------------------------------------------------ тактика
  tactical() {
    for (const sq of [this.main, this.second, this.raid, this.defense, this.reserve, this.navy]) {
      if (!sq.ids.size) continue;
      const units = this.members(sq);
      if (units.length) this.tacticalSquad(sq, units);
    }
    const air = this.members(this.air);
    if (air.length) this.airMicro(air);
    if (this.harass.ids.size) this.harassMicro(this.members(this.harass));
  }

  // ------------------------------------------------------------------ беспокойщики
  /** Тип беспокойщика: багги по суше; на островах — ховер (идёт по воде). */
  harassType() {
    const m = this.ai.mode;
    if (m.landPath && !m.island) return 'scout_buggy';
    if (m.hoverPath) return 'hover_tank';
    return null;
  }

  /** Нужное число беспокойщиков (производство спрашивает). */
  harassWant() {
    const ai = this.ai, t = ai.game.time;
    if (FLAGS.noHarass || !this.harassType()) return 0;
    if (t > (KN.hEnd ?? 900)) return 0;
    return t < 420 ? (KN.h1 ?? 3) : (KN.h2 ?? 2);
  }

  /** Безопасна ли точка для багги: нет вооружённой наземной силы врага (техника — по свежим данным, турели — по памяти). */
  harassDanger(x, y, r = 300) {
    const now = this.ai.game.time, r2 = r * r;
    let p = 0;
    for (const m of this.ai.intel.mem.values()) {
      if (!m.armed || m.def.canBuild) continue;
      if (!m.building && now - m.seen > 12) continue;
      if (m.building && (m.built ?? 1) < 1) continue;
      if (!stats(m.def).surface) continue;
      if (d2(m.x, m.y, x, y) > r2) continue;
      p += stats(m.def).power;
    }
    return p;
  }

  /**
   * Каждый багги работает сам: цель — строитель врага (одно попадание — и он бросает стройку, а месторождение
   * у него «под запретом»), затем стройки экстракторов, затем объезд ничейных месторождений у врага.
   */
  harassStrategy() {
    const ai = this.ai, now = ai.game.time, intel = ai.intel;
    const units = this.members(this.harass);
    if (!units.length) return;
    const taken = new Set();
    for (const u of units) {
      if (u.ai.micro && now < u.ai.micro) continue;
      if (u.hp < u.def.hp * 0.35) { if (!this.sendRepair(u)) { const h = this.homeStage(); ai.issue({ type: 'move', ids: [u.id], x: h.x, y: h.y }); } continue; }
      let best = null, bs = Infinity;
      for (const r of intel.mem.values()) {
        const builder = !r.building && r.def.canBuild && now - r.seen < 8;
        const site = r.building && r.def.placement === 'pool' && (r.built ?? 1) < 1;
        if (!builder && !site) continue;
        if (taken.has(r.id) || (this.harass.banned.get(r.id) || 0) > now) continue;
        if (this.harassDanger(r.x, r.y) > 0) continue;
        let s = dist(u.x, u.y, r.x, r.y) - (builder ? 400 : 0);
        if (s < bs) { bs = s; best = { x: r.x, y: r.y, id: r.id }; }
      }
      if (!best) {
        // объезд месторождений: давно не виденные, не наши, без угрозы; ближе к врагу — лучше
        const eb = this.focusPoint;
        for (const pool of ai.map.pools) {
          const cx = Math.floor(pool.x / 320), cy = Math.floor(pool.y / 320);
          const age = now - (intel.seenAt[cy * intel.gw + cx] ?? -1e9);
          if (age < 20) continue;
          if (ai.own.extractors.some((e) => d2(e.x, e.y, pool.x, pool.y) < 40 * 40)) continue;
          if (this.harassDanger(pool.x, pool.y, 330) > 0) continue;
          if (eb && d2(pool.x, pool.y, eb.x, eb.y) < 520 * 520) continue;
          let s = dist(u.x, u.y, pool.x, pool.y) - Math.min(120, age) * 4;
          if (eb) s += dist(pool.x, pool.y, eb.x, eb.y) * 0.4;
          if (taken.has('p' + pool.id)) s += 800;
          if (s < bs) { bs = s; best = { x: pool.x, y: pool.y, id: 'p' + pool.id }; }
        }
      }
      if (!best) continue;
      taken.add(best.id);
      const dest = u.ai.dest;
      if (dest && Math.abs(dest.x - best.x) < 30 && Math.abs(dest.y - best.y) < 30 && u.orders.length) continue;
      u.ai.dest = { x: best.x, y: best.y, am: true };
      ai.issue({ type: 'move', ids: [u.id], x: best.x, y: best.y, attackMove: true });
    }
  }

  /** Кайтинг багги: от всего, что может по ним стрелять, — прочь; строители врага в зоне — огонь. */
  harassMicro(units) {
    const ai = this.ai, g = ai.game, team = ai.team, now = g.time;
    for (const u of units) {
      const near = g.query(u.x, u.y, 380, (e) => e.team !== team && e.owner >= 0 && e.carriedBy == null && g.areEnemies(ai.pid, e.owner) && isEntityVisibleTo(g, e, team));
      if (!near.length) continue;
      let threat = null, td = Infinity;
      for (const e of near) {
        if (!e.def.weapons?.length || e.def.canBuild || (e.def.isBuilding && e.built < 1)) continue;
        const r = rangeVs(e.def, u.def);
        if (!r) continue;
        const d = Math.hypot(e.x - u.x, e.y - u.y) - r;
        if (d < 90 && d < td) { td = d; threat = e; }
      }
      if (threat) {
        const a = Math.atan2(u.y - threat.y, u.x - threat.x);
        const np = ai.pf.nearestPassable(u.def.move, u.x + Math.cos(a) * 240, u.y + Math.sin(a) * 240, 8) || ai.home;
        ai.issue({ type: 'move', ids: [u.id], x: np.x, y: np.y });
        u.ai.micro = now + 1.5; u.ai.dest = null;
        if (this.harass.target?.id) this.harass.banned.set(this.harass.target.id, now + 30);
        continue;
      }
      if (u.ai.micro && now < u.ai.micro) continue;
      let b = null, bd = Infinity;
      for (const e of near) {
        if (!e.def.canBuild || e.def.isBuilding) continue;
        const d = d2(u.x, u.y, e.x, e.y);
        if (d < bd) { bd = d; b = e; }
      }
      if (b && !(u.orders[0]?.type === 'attack' && u.orders[0].target === b.id)) {
        ai.issue({ type: 'attack', ids: [u.id], target: b.id });
        u.ai.dest = null;
      }
    }
  }

  tacticalSquad(sq, units) {
    const ai = this.ai, g = ai.game, team = ai.team, now = g.time;
    const c = medianCenter(units);
    const near = g.query(c.x, c.y, 560, (e) => e.team !== team && e.owner >= 0 && e.carriedBy == null && g.areEnemies(ai.pid, e.owner) && isEntityVisibleTo(g, e, team));
    if (!near.length) return;
    const armed = near.filter((e) => e.def.weapons?.length && e.built >= 1);
    // локальная оценка боя
    if (!FLAGS.noRetreat && armed.length && (sq.role !== 'defense' || !ai.defense.incidents.some((i) => i.site.home)) && sq.state !== 'retreat') {
      const fx = armed.reduce((a, e) => a + e.x, 0) / armed.length, fy = armed.reduce((a, e) => a + e.y, 0) / armed.length;
      const mine = units.filter((u) => d2(u.x, u.y, c.x, c.y) < 650 * 650);
      const ev = this.evalFight(mine, (c.x + fx) / 2, (c.y + fy) / 2, 600);
      sq.lastRatio = ev.ratio;
      const need = sq.role === 'raid' ? 1.4 : sq.state === 'siege' ? 0.7 : 0.8;
      if (ev.ratio < need && armed.some((e) => !e.def.isBuilding || d2(e.x, e.y, c.x, c.y) < 300 * 300)) {
        if (sq.role === 'raid') { if (sq.target?.id) sq.banned.set(sq.target.id, now + 90); sq.target = null; }
        if (sq.target?.id && (sq.state === 'attack' || sq.state === 'siege')) sq.banned.set(sq.target.id, now + 45);
        this.retreat(sq, units, sq.role === 'navy' ? (ai.naval.stage() || ai.home) : this.stagePoint());
        return;
      }
    }
    // под огнём артиллерии: стоять нельзя — либо бросок на батарею, либо выход из-под обстрела
    if (!FLAGS.noShell && sq.state !== 'retreat' && sq.state !== 'siege' && this.shelledResponse(sq, units, c, near)) return;
    // преследование: разбитая волна отходит — добиваем (особенно медленную артиллерию), но недалеко от своих
    if ((sq.lastRatio ?? 0) > 2.2 && armed.length && sq.role !== 'raid' && sq.state !== 'attack' && sq.state !== 'siege') {
      const tgt = armed.filter((e) => !e.def.isBuilding).sort((a, b) => (stats(b.def).arty - stats(a.def).arty) || (d2(a.x, a.y, c.x, c.y) - d2(b.x, b.y, c.x, c.y)))[0];
      if (tgt && d2(tgt.x, tgt.y, c.x, c.y) < 650 * 650) this.sendTo(sq, units.filter((u) => !stats(u.def).arty), tgt.x, tgt.y, true);
    }
    if (!FLAGS.noPull) this.pullBackDamaged(units, armed);
    if (!FLAGS.noArty) this.artilleryMicro(units, armed);
    if (!FLAGS.noCB) this.counterBattery(units);
    if (!FLAGS.noFocus) this.focusFire(units, near, sq.role === 'raid');
  }

  /**
   * Снаряды гаубиц летят ~2 с: движущаяся техника уходит из-под накрытия, стоящая — гибнет. Если отряд
   * обстреливают, видимую батарею атакуем броском (в мёртвой зоне она беспомощна), иначе выходим из-под огня.
   */
  shelledResponse(sq, units, c, near) {
    const ai = this.ai, g = ai.game, now = g.time;
    let hit = 0;
    for (const u of units) {
      if (now - u.lastDamagedAt > 2.5 || u.lastAttacker == null) continue;
      const a = g.get(u.lastAttacker);
      if (a && stats(a.def).arty && !a.def.isBuilding) hit++;
    }
    if (!hit) return false;
    if (sq.shellT && now - sq.shellT < 2) return true;
    sq.shellT = now;
    const arts = near.filter((e) => !e.def.isBuilding && stats(e.def).arty);
    const movers = units.filter((u) => !stats(u.def).arty);
    if (arts.length) {
      let x = 0, y = 0; for (const e of arts) { x += e.x; y += e.y; }
      x /= arts.length; y /= arts.length;
      const ev = this.evalFight(movers, x, y, 380);
      if (ev.ratio >= 0.85) {
        ai.issue({ type: 'move', ids: movers.map((u) => u.id), x, y, attackMove: true });
        for (const u of movers) { u.ai.dest = { x, y, am: true }; u.ai.micro = now + 2; }
        return true;
      }
    }
    // батарея не видна или прикрыта: отход на 260 к своим
    const f = ai.defense.fortressNear(c.x, c.y) || ai.home;
    const a = Math.atan2(f.y - c.y, f.x - c.x);
    const np = ai.pf.nearestPassable('land', c.x + Math.cos(a) * 260, c.y + Math.sin(a) * 260, 8);
    if (np) {
      ai.issue({ type: 'move', ids: units.map((u) => u.id), x: np.x, y: np.y, attackMove: true });
      for (const u of units) { u.ai.dest = { x: np.x, y: np.y, am: true }; u.ai.micro = now + 2.5; }
    }
    return true;
  }

  /** Контрбатарейный огонь: своя артиллерия бьёт вражескую артиллерию, затем турели. */
  counterBattery(units) {
    const ai = this.ai, g = ai.game, now = g.time;
    const arts = units.filter((u) => stats(u.def).arty && !(u.ai.micro && now < u.ai.micro && u.orders[0]?.type !== 'attack'));
    if (!arts.length) return;
    for (const u of arts) {
      const r = stats(u.def).maxRange;
      if (u.orders[0]?.type === 'attack') { const t = g.get(u.orders[0].target); if (t && stats(t.def).arty) continue; }
      let best = null, bs = Infinity;
      for (const e of g.query(u.x, u.y, r, (o) => o.owner >= 0 && g.areEnemies(ai.pid, o.owner) && o.carriedBy == null && isEntityVisibleTo(g, o, ai.team))) {
        const st = stats(e.def);
        if (!st.arty) continue;
        const d = d2(u.x, u.y, e.x, e.y);
        if (d < (stats(u.def).minRange + 20) ** 2) continue;
        if (d < bs) { bs = d; best = e; }
      }
      if (best) { ai.issue({ type: 'attack', ids: [u.id], target: best.id }); u.ai.micro = now + 1.5; u.ai.dest = null; }
    }
  }

  /** Повреждённые выходят из боя: на ремонт или за спины своих. */
  pullBackDamaged(units, armed) {
    const ai = this.ai, g = ai.game, now = g.time;
    if (!armed.length) return;
    for (const u of units) {
      if (u.hp > u.def.hp * 0.33 || now - u.lastDamagedAt > 1.2 || u.def.cost < 240) continue;
      if (this.sendRepair(u)) continue;
      if (u.ai.micro && now < u.ai.micro) continue;
      const f = ai.defense.fortressNear(u.x, u.y) || ai.home;
      const a = Math.atan2(f.y - u.y, f.x - u.x);
      const np = ai.pf.nearestPassable(u.def.move, u.x + Math.cos(a) * 160, u.y + Math.sin(a) * 160, 6);
      if (np) { ai.issue({ type: 'move', ids: [u.id], x: np.x, y: np.y }); u.ai.micro = now + 3; u.ai.dest = null; }
    }
  }

  /** Фокус огня с учётом брони и без перебора урона. */
  focusFire(units, near, raid = false) {
    const ai = this.ai, g = ai.game, now = g.time;
    const shooters = [];
    for (const u of units) {
      if (u.ai.micro && now < u.ai.micro) continue;
      const s = stats(u.def);
      if (!s.armed || s.arty) continue;
      shooters.push(u);
    }
    if (!shooters.length) return;
    const mine = summarize(shooters);
    const cands = [];
    for (const e of near) {
      if (e.built < 1 && e.def.isBuilding) continue;
      let dps = 0;
      for (const u of shooters) {
        const r = rangeVs(u.def, e.def);
        if (!r) continue;
        if (d2(u.x, u.y, e.x, e.y) > (r + 90) ** 2) continue;
        dps += dpsVs(u.def, e.def);
      }
      if (dps <= 0) continue;
      let threat = 0;
      for (const m of mine) threat += dpsVs(e.def, m.def) * m.n;
      threat = threat / Math.max(1, shooters.length);
      const ttk = Math.max(0.5, e.hp / dps);
      let pri = (threat + 1.5) / ttk;
      if (!e.def.weapons?.length) pri *= e.def.canBuild ? (raid ? 4 : 0.9) : (raid && e.def.placement === 'pool' ? 1.5 : 0.12);
      if (e.def.isBuilding && e.def.weapons?.length) pri *= 0.8;
      if (stats(e.def).arty) pri *= 3;
      else if (stats(e.def).aa && !stats(e.def).surface && units.some((u) => u.def.move === 'air')) pri *= 2.5;
      cands.push({ e, pri });
    }
    cands.sort((a, b) => b.pri - a.pri);
    const used = new Set();
    for (const { e } of cands) {
      let need = e.hp * 1.15;
      const ids = [];
      const avail = shooters.filter((u) => !used.has(u.id) && rangeVs(u.def, e.def) && d2(u.x, u.y, e.x, e.y) < (rangeVs(u.def, e.def) + 60) ** 2);
      avail.sort((a, b) => d2(a.x, a.y, e.x, e.y) - d2(b.x, b.y, e.x, e.y));
      for (const u of avail) {
        if (need <= 0) break;
        used.add(u.id);
        need -= dpsVs(u.def, e.def) * 2.2;
        if (u.orders[0]?.type === 'attack' && u.orders[0].target === e.id) continue;
        ids.push(u.id);
      }
      if (ids.length) {
        ai.issue({ type: 'attack', ids, target: e.id });
        for (const id of ids) { const u = g.get(id); if (u) { u.ai.dest = null; u.ai.focusT = now; } }
      }
      if (used.size >= shooters.length) break;
    }
  }

  /** Авиация: фокус огня и отход повреждённых вертолётов. */
  airMicro(units) {
    const ai = this.ai, g = ai.game, team = ai.team, now = g.time;
    const c = medianCenter(units);
    const near = g.query(c.x, c.y, 560, (e) => e.team !== team && e.owner >= 0 && e.carriedBy == null && g.areEnemies(ai.pid, e.owner) && isEntityVisibleTo(g, e, team));
    if (!near.length) return;
    const heli = units.filter((u) => !u.def._plane && stats(u.def).surface);
    if (heli.length) {
      const hc = medianCenter(heli);
      const ev = this.evalFight(heli, hc.x, hc.y, 480);
      if (ev.ratio < 1.0 && near.some((e) => stats(e.def).aa)) {
        const sq = this.air;
        if (sq.target?.id != null) sq.banned.set(sq.target.id, now + 60);
        sq.target = null; sq.state = 'retreat';
        const h = ai.home;
        ai.issue({ type: 'move', ids: heli.map((u) => u.id), x: h.x - ai.front.x * 120, y: h.y - ai.front.y * 120 });
        for (const u of heli) { u.ai.dest = null; u.ai.micro = now + 4; }
        return;
      }
      this.focusFire(heli.filter((u) => !(u.ai.micro && now < u.ai.micro)), near);
    }
  }

}

export { rawPower, isTurret };
