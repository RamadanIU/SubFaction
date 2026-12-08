// Армия: отряды (оборона базы, основная армия, рейды, авиация, флот), сбор и атака волнами,
// отступление при проигрышном соотношении, отзыв на защиту базы, микро (фокус огня,
// артиллерия позади, отвод повреждённых на ремонт), борьба с «застреванием».
import { isEntityVisibleTo } from '../world/fog.js';
import { stats, d2, dist, layerProfile, strengthVs, medianCenter, isCombatDef } from './util.js';

const RAIDERS = new Set(['hover_tank', 'heavy_hover', 'scout_buggy']);

function squad(role) {
  return { role, ids: new Set(), state: 'gather', target: null, orderT: -999, startPower: 0, lastC: null, lastMoveT: 0, banned: new Map(), launchedT: 0 };
}

export class Military {
  constructor(ai) {
    this.ai = ai;
    this.main = squad('main');
    this.second = squad('second');    // второе направление (multiProng)
    this.defense = squad('defense');
    this.raid = squad('raid');
    this.air = squad('air');
    this.navy = squad('navy');
    this.reserve = squad('reserve');  // подкрепления, пока основная армия в атаке
    this.squads = [this.main, this.second, this.defense, this.raid, this.air, this.navy, this.reserve];
    this.wave = 0;
    this.repairing = new Set();
    this.focusEnemy = null;
    this.attacks = 0;          // статистика: сколько волн запущено
    this.drop = null;          // десантная операция
  }

  // ------------------------------------------------------------------ точки
  stage() {
    const ai = this.ai;
    const d = ai.pressure ? 140 : Math.min(380, ai.enemyDist * 0.22);
    let x = ai.home.x + ai.front.x * d, y = ai.home.y + ai.front.y * d;
    const p = ai.pf.nearestReachable(ai.mode.island ? 'hover' : 'land', ai.home.x, ai.home.y + 60, x, y, 12);
    return p || { x, y };
  }

  rallyFor(f) {
    const ai = this.ai;
    const fam = ai.planner.familyOf(f.type);
    if (fam === 'sea') return ai.naval.stage();
    if (!this._stage || ai.game.time - (this._stageT || 0) > 20 || this._stageP !== !!ai.pressure) { this._stage = this.stage(); this._stageT = ai.game.time; this._stageP = !!ai.pressure; }
    return this._stage;
  }

  raidShort() { return this.ai.p.raid ? Math.max(0, this.ai.p.raid - this.raid.ids.size) : 0; }

  // ------------------------------------------------------------------ отряды
  members(sq) {
    const g = this.ai.game, out = [];
    for (const id of sq.ids) {
      const e = g.get(id);
      if (!e || e.owner !== this.ai.pid || e.carriedBy != null) { if (!e || e.owner !== this.ai.pid) sq.ids.delete(id); continue; }
      out.push(e);
    }
    return out;
  }

  add(sq, e) { this.remove(e); sq.ids.add(e.id); e.ai.sq = sq.role; }
  remove(e) { for (const s of this.squads) s.ids.delete(e.id); e.ai.sq = null; }

  assign() {
    const ai = this.ai, p = ai.p, island = ai.mode.island;
    for (const e of ai.own.army) {
      if (e.ai.sq || e.ai.repair) continue;
      const d = e.def;
      if (!isCombatDef(d)) continue;
      if (d.move === 'air') { this.add(this.air, e); continue; }
      if (d.move === 'sea') { this.add(this.navy, e); continue; }
      const canAttack = d.move === 'air' || d.move === 'hover' ? ai.mode.hoverPath || d.move === 'air' : ai.mode.landPath;
      if (!canAttack) { this.add(this.defense, e); continue; }
      if (p.raid && RAIDERS.has(e.type) && this.raid.ids.size < p.raid && !island) { this.add(this.raid, e); continue; }
      const defNeed = p.defenseQuota + (this.ai.defense.threatPower > 200 ? 2 : 0);
      if (this.defense.ids.size < defNeed && !stats(d).arty && (e.type === 'aa_vehicle' || d.hp >= 600 || this.defense.ids.size < 1 || ai.own.army.length > 15)) { this.add(this.defense, e); continue; }
      this.add(this.main.state === 'attack' || this.main.state === 'retreat' ? this.reserve : this.main, e);
    }
  }

  /** Подкрепления: копятся на точке сбора и идут к основной армии группой. */
  reserveStrategy() {
    const ai = this.ai, sq = this.reserve, main = this.main;
    const units = this.members(sq);
    if (!units.length) return;
    if (main.state !== 'attack' && main.state !== 'retreat') { for (const u of units) this.add(main, u); return; }
    const mu = this.members(main);
    const st = this.stage();
    const pw = this.power(units);
    const c = medianCenter(units);
    if (mu.length) {
      const mc = medianCenter(mu);
      if (d2(c.x, c.y, mc.x, mc.y) < 450 * 450) { for (const u of units) this.add(main, u); return; }
      if (sq.state === 'join' || pw >= Math.max(this.waveNeed() * 0.35, this.power(mu) * 0.5)) {
        sq.state = 'join';
        this.sendTo(sq, units, mc.x, mc.y, true);
        return;
      }
    } else if (pw >= this.waveNeed() * 0.5) {
      // основной армии не осталось — подкрепление становится ею
      for (const u of units) this.add(main, u);
      main.state = 'gather';
      return;
    }
    sq.state = 'gather';
    this.sendTo(sq, units, st.x, st.y, true);
  }

  // ------------------------------------------------------------------ стратегия
  strategic() {
    const ai = this.ai;
    this.assign();
    this.pickFocus();
    this.updateRepairs();
    this.mainStrategy(this.main);
    this.reserveStrategy();
    if (ai.p.multiProng) this.secondStrategy();
    this.defenseStrategy();
    this.raidStrategy();
    this.airStrategy();
    this.navyStrategy();
    this.dropStrategy();
    this.oldDropsStrategy();
    ai.state = this.main.state;
  }

  pickFocus() {
    const ai = this.ai, g = ai.game;
    // ближайший к нам живой враг (по известным зданиям/вероятным базам)
    let best = null, bd = Infinity;
    for (const r of ai.intel.mem.values()) {
      if (!r.building || g.players[r.owner]?.defeated) continue;
      const d = d2(r.x, r.y, ai.home.x, ai.home.y);
      if (d < bd) { bd = d; best = r.owner; }
    }
    this.focusEnemy = best;
  }

  /** Сила отряда против известного противника. */
  power(units, prof) { return strengthVs(units, prof || this.enemyProf()); }
  enemyProf() {
    const c = this.ai.intel.comp;
    const tot = c.land + c.hover + c.air + c.sea + c.sub + c.turret + 1;
    if (tot < 300) return [0.02, 0.08, 0.82, 0.08];
    return [c.sub / tot, c.sea / tot, (c.land + c.hover + c.turret) / tot, c.air / tot];
  }

  /** Подвижный класс отряда (по большинству). */
  moveClass(units) {
    const c = { land: 0, hover: 0, air: 0, sea: 0 };
    for (const u of units) c[u.def.move] = (c[u.def.move] || 0) + 1;
    let best = 'land', bn = -1;
    for (const k in c) if (c[k] > bn) { bn = c[k]; best = k; }
    return best;
  }

  reachableFor(move, fx, fy, tx, ty) {
    if (move === 'air') return true;
    try { return this.ai.pf.reachable(move, fx, fy, tx, ty); } catch (e) { return true; }
  }

  /** Цель для ударного отряда: известное здание врага, иначе вероятная база, иначе поиск. */
  pickTarget(sq, units, opts = {}) {
    const ai = this.ai, g = ai.game, intel = ai.intel;
    const c = medianCenter(units);
    const move = this.moveClass(units);
    const now = g.time;
    let best = null, bs = Infinity;
    for (const r of intel.mem.values()) {
      if (!r.building) continue;
      if ((sq.banned.get(r.id) || 0) > now) continue;
      if (opts.exclude && opts.exclude.some((x) => x && d2(x.x, x.y, r.x, r.y) < 500 * 500)) continue;
      let s = dist(c.x, c.y, r.x, r.y);
      if (r.owner !== this.focusEnemy) s *= 1.4;
      if (opts.eco) { if (r.def.placement === 'pool') s *= 0.5; else s *= 1.6; }
      if (r.def.weapons?.length) s *= 1.15;
      if (r.def.isHQ || r.def.builds) s *= 0.9;
      if (s >= bs) continue;
      if (move === 'sea') {
        const fp = ai.naval.firePoint(c.x, c.y, r.x, r.y, 420);
        if (!fp) continue;
      } else if (!this.reachableFor(move, c.x, c.y, r.x, r.y)) continue;
      bs = s; best = { x: r.x, y: r.y, id: r.id, kind: 'building' };
    }
    if (best) return best;
    // вероятные базы
    for (const cand of intel.candidates) {
      if (cand.cleared) continue;
      if (opts.exclude && opts.exclude.some((x) => x && d2(x.x, x.y, cand.x, cand.y) < 500 * 500)) continue;
      const s = dist(c.x, c.y, cand.x, cand.y);
      if (s >= bs) continue;
      if (move === 'sea') { const fp = ai.naval.firePoint(c.x, c.y, cand.x, cand.y, 600); if (!fp) continue; }
      else if (!this.reachableFor(move, c.x, c.y, cand.x, cand.y + 60)) continue;
      bs = s; best = { x: cand.x, y: cand.y, kind: 'candidate' };
    }
    if (best) return best;
    // поиск: давно не виденные области
    const rf = ai.reachFilter(move, c.x, c.y);
    const cell = intel.oldestCell(c.x, c.y, rf);
    return cell ? { x: cell.x, y: cell.y, kind: 'hunt' } : null;
  }

  /** Отдать приказ отряду идти (с боем) к точке; повторно — только отставшим/бездельникам. */
  sendTo(sq, units, x, y, attackMove = true, force = false) {
    const ai = this.ai, g = ai.game;
    const ids = [];
    for (const u of units) {
      if (u.ai.micro && g.time < u.ai.micro) continue;
      const dest = u.ai.dest;
      const same = dest && Math.abs(dest.x - x) < 40 && Math.abs(dest.y - y) < 40 && dest.am === attackMove;
      if (!force && same && u.orders.length) continue;
      if (!force && same && d2(u.x, u.y, x, y) < 160 * 160) continue;
      ids.push(u.id);
      u.ai.dest = { x, y, am: attackMove };
    }
    if (!ids.length) return;
    let tx = x, ty = y;
    // морские: точка на воде
    if (units[0] && units[0].def.move === 'sea') {
      const p = ai.pf.nearestReachable('sea', units[0].x, units[0].y, x, y, 30);
      if (p) { tx = p.x; ty = p.y; }
    }
    for (let i = 0; i < ids.length; i += 24) ai.issue({ type: 'move', ids: ids.slice(i, i + 24), x: tx, y: ty, attackMove });
    sq.orderT = g.time;
  }

  waveNeed() {
    const p = this.ai.p;
    return p.waveMin * (1 + p.waveGrow * Math.min(this.wave, 8));
  }

  mainStrategy(sq) {
    const ai = this.ai, g = ai.game, p = ai.p, now = g.time;
    const units = this.members(sq);
    const defense = ai.defense;
    if (!units.length) { if (sq.state !== 'gather') sq.state = 'gather'; return; }
    const prof = this.enemyProf();
    const pw = this.power(units, prof);
    const c = medianCenter(units);
    const stage = this.rallyFor({ type: 'land_factory' });

    // защита базы: угроза больше обороны — отзываем/помогаем
    const homeThreat = defense.threatPower;
    const defPow = this.power(this.members(this.defense), defense.threatProfile) + defense.turretPower();
    if (homeThreat > 0 && homeThreat > defPow * 0.9 && defense.threatCenter) {
      const far = d2(c.x, c.y, ai.home.x, ai.home.y) > 1600 * 1600;
      if (sq.state !== 'attack' || (p.recall && (!far || homeThreat > pw * 0.5))) {
        sq.state = 'defend';
        this.sendTo(sq, units, defense.threatCenter.x, defense.threatCenter.y, true);
        return;
      }
    }
    // перехват: вражеская группа на нашей территории и мы сильнее — бьём её всей армией
    if (sq.state === 'gather' || sq.state === 'guard') {
      const it = this.intruders(c, this.moveClass(units));
      const itPow = it ? Math.max(it.power, ai.intel.powerNear(it.x, it.y, 520, 20)) : 0;
      const itFar = it && d2(it.x, it.y, ai.home.x, ai.home.y) > 1100 * 1100;
      if (it && itPow < pw * (itFar ? 0.5 : p.micro ? 0.9 : 0.75)) {
        sq.state = 'guard'; sq.guardT = now;
        this.advance(sq, units, c, it);
        return;
      }
      if (sq.state === 'guard') {
        if (now - sq.guardT < 6) return;
        sq.state = 'gather';
      }
    }
    if (sq.state === 'defend') {
      if (homeThreat <= 0) sq.state = 'gather';
      else if (defense.threatCenter) { this.sendTo(sq, units, defense.threatCenter.x, defense.threatCenter.y, true); return; }
    }

    if (sq.state === 'gather' || sq.state === 'retreat') {
      if (sq.state === 'retreat') {
        if (d2(c.x, c.y, stage.x, stage.y) < 320 * 320 || now - sq.retreatT > 40) sq.state = 'gather';
        else { this.sendTo(sq, units, stage.x, stage.y, false); return; }
      }
      this.sendTo(sq, units, stage.x, stage.y, true);
      const tgt = this.pickTarget(sq, units);
      const enemyAt = tgt ? ai.intel.powerNear(tgt.x, tgt.y, 700, 90) : 0;
      const need = this.waveNeed();
      // затянувшаяся игра: агрессивнее (против патов на узких картах)
      const late = now > 1200 && units.length >= 15;
      const rich = late || ai.own.army.length > 70 || (ai.credits > 4000 && pw > need * 0.6);
      const waited = sq.gatherT != null && now - sq.gatherT > 300 && pw > need * 0.55;
      if (sq.gatherT == null) sq.gatherT = now;
      const gathered = units.filter((u) => d2(u.x, u.y, stage.x, stage.y) < 450 * 450).length >= units.length * 0.7;
      if (tgt && now >= (p.firstAttack || 0) && (gathered || rich) && ((pw >= need && pw >= enemyAt * p.attackRatio) || rich || waited)) {
        sq.state = 'attack'; sq.target = tgt; sq.startPower = pw; sq.launchedT = now; sq.gatherT = null;
        sq.lastC = { x: c.x, y: c.y }; sq.lastMoveT = now;
        this.wave++; this.attacks++;
        this.sendTo(sq, units, tgt.x, tgt.y, true, true);
      }
      return;
    }

    if (sq.state === 'attack') {
      // потери: отходим перегруппироваться
      if (p.retreatRatio < Infinity && pw < sq.startPower * 0.3 && !this.nearTarget(sq, c)) {
        this.retreat(sq, units, stage);
        return;
      }
      // цель уничтожена / исчезла из памяти
      const t = sq.target;
      let valid = !!t;
      if (t && t.kind === 'building') valid = ai.intel.mem.has(t.id);
      else if (t && (t.kind === 'candidate' || t.kind === 'hunt')) valid = !(g.isVisible(ai.team, t.x, t.y) && d2(c.x, c.y, t.x, t.y) < 250 * 250);
      if (!valid || now - (sq.retargetT || 0) > 20) {
        const nt = this.pickTarget(sq, units);
        sq.retargetT = now;
        if (nt && (!t || !valid || nt.id !== t.id && (nt.kind === 'building' || t.kind !== 'building'))) sq.target = nt;
        else if (!nt) { sq.state = 'gather'; return; }
      }
      // застревание: нет продвижения и нет боя
      if (sq.lastC && d2(c.x, c.y, sq.lastC.x, sq.lastC.y) > 120 * 120) { sq.lastC = { x: c.x, y: c.y }; sq.lastMoveT = now; }
      else if (now - sq.lastMoveT > 25 && !this.inCombat(units)) {
        if (sq.target?.id) sq.banned.set(sq.target.id, now + 90);
        sq.target = this.pickTarget(sq, units, { exclude: [sq.target] }) || sq.target;
        sq.lastMoveT = now; sq.lastC = { x: c.x, y: c.y };
        this.sendTo(sq, units, sq.target.x, sq.target.y, true, true);
        return;
      }
      if (sq.target && sq.target.kind === 'hunt') { this.huntSpread(sq, units, 8); return; }
      if (sq.target) this.advance(sq, units, c, sq.target);
    }
  }

  /** Поиск врага, когда целей нет: отряд делится на группы, каждая прочёсывает свою область. */
  huntSpread(sq, units, size) {
    const ai = this.ai, g = ai.game, now = g.time, intel = ai.intel;
    sq.hunt = sq.hunt || new Map();      // groupIndex -> {x,y,t}
    const sorted = units.slice().sort((a, b) => a.id - b.id);
    const groups = [];
    for (let i = 0; i < sorted.length; i += size) groups.push(sorted.slice(i, i + size));
    const taken = [];
    for (let gi = 0; gi < groups.length; gi++) {
      const grp = groups[gi];
      const c = medianCenter(grp);
      let h = sq.hunt.get(gi);
      const reached = h && (d2(c.x, c.y, h.x, h.y) < 260 * 260 || (g.isVisible(ai.team, h.x, h.y) && now - h.t > 8));
      if (!h || reached || now - h.t > 60) {
        const rf = ai.reachFilter(this.moveClass(grp), c.x, c.y);
        const cell = intel.oldestCell(c.x, c.y, (x, y) => {
          for (const t of taken) if (d2(t.x, t.y, x, y) < 700 * 700) return false;
          return rf(x, y);
        });
        if (!cell) continue;
        h = { x: cell.x, y: cell.y, t: now };
        sq.hunt.set(gi, h);
      }
      taken.push(h);
      this.sendTo(sq, grp, h.x, h.y, true);
    }
  }

  /** Ближайшая к c группа видимых врагов у наших зданий: {x,y,power,n}. */
  intruders(c, move) {
    const ai = this.ai, g = ai.game;
    let best = null, bd = Infinity;
    for (const e of ai.intel.visible) {
      if (!e.def.weapons?.length || e.def.isBuilding || e.carriedBy != null) continue;
      if (e.def.move === 'air' && move !== 'air') continue;
      const d = d2(c.x, c.y, e.x, e.y);
      if (d >= bd) continue;
      const own = g.query(e.x, e.y, 480, (o) => o.owner === ai.pid && o.def.isBuilding);
      if (!own.length) continue;
      if (!this.reachableFor(move, c.x, c.y, e.x, e.y)) continue;
      bd = d; best = e;
    }
    if (!best) return null;
    const grp = g.query(best.x, best.y, 420, (o) => o.team !== ai.team && o.owner >= 0 && g.areEnemies(ai.pid, o.owner) && o.def.weapons?.length && isEntityVisibleTo(g, o, ai.team));
    return { x: best.x, y: best.y, power: strengthVs(grp, [0.02, 0.08, 0.82, 0.08]), n: grp.length };
  }

  /** Наступление единым кулаком: передовые идут к цели, отставшие подтягиваются к центру. */
  advance(sq, units, c, t) {
    const R = 380;
    const front = [], lag = [];
    for (const u of units) (d2(u.x, u.y, c.x, c.y) < R * R || u.def.move === 'air' ? front : lag).push(u);
    const engaged = this.inCombat(front);
    if (!engaged && front.length < units.length * 0.6 && d2(c.x, c.y, t.x, t.y) > 700 * 700) {
      // слишком растянулись — сбор у центра
      this.sendTo(sq, units, c.x, c.y, true);
      return;
    }
    this.sendTo(sq, front, t.x, t.y, true);
    if (lag.length) this.sendTo(sq, lag, engaged ? c.x : t.x, engaged ? c.y : t.y, true);
  }

  nearTarget(sq, c) { return sq.target && d2(c.x, c.y, sq.target.x, sq.target.y) < 350 * 350; }

  inCombat(units) {
    const now = this.ai.game.time;
    for (const u of units) if (now - u.lastFireAny < 3 || now - u.lastDamagedAt < 3) return true;
    return false;
  }

  retreat(sq, units, stage) {
    sq.state = 'retreat'; sq.retreatT = this.ai.game.time;
    this.sendTo(sq, units, stage.x, stage.y, false, true);
  }

  /** Второе направление: при большой армии отделяем часть основной на другую цель. */
  secondStrategy() {
    const ai = this.ai, now = ai.game.time;
    const main = this.main, sec = this.second;
    let units = this.members(sec);
    if (!units.length) {
      sec.state = 'idle';
      if (main.state !== 'attack') return;
      const mu = this.members(main);
      if (mu.length < 18) return;
      // отделить треть быстрых
      mu.sort((a, b) => b.def.speed - a.def.speed);
      const take = mu.slice(0, Math.floor(mu.length / 3));
      const tgt = this.pickTarget(sec, take, { exclude: [main.target], eco: true });
      if (!tgt || (main.target && d2(tgt.x, tgt.y, main.target.x, main.target.y) < 600 * 600)) return;
      for (const u of take) this.add(sec, u);
      sec.state = 'attack'; sec.target = tgt; sec.startPower = this.power(take); sec.lastMoveT = now; sec.lastC = medianCenter(take);
      this.sendTo(sec, take, tgt.x, tgt.y, true, true);
      return;
    }
    const pw = this.power(units);
    const c = medianCenter(units);
    const t = sec.target;
    const gone = !t || (t.kind === 'building' ? !ai.intel.mem.has(t.id) : (ai.game.isVisible(ai.team, t.x, t.y) && d2(c.x, c.y, t.x, t.y) < 250 * 250));
    if (pw < sec.startPower * 0.35 || main.state !== 'attack' && main.state !== 'defend' && gone) {
      // вернуть в основную армию
      for (const u of units) this.add(main, u);
      return;
    }
    if (gone) {
      sec.target = this.pickTarget(sec, units, { exclude: [main.target], eco: true });
      if (!sec.target) { for (const u of units) this.add(main, u); return; }
    }
    this.sendTo(sec, units, sec.target.x, sec.target.y, true);
  }

  defenseStrategy() {
    const ai = this.ai, sq = this.defense, d = ai.defense;
    const units = this.members(sq);
    if (!units.length) return;
    if (d.threatCenter) { sq.state = 'fight'; this.sendTo(sq, units, d.threatCenter.x, d.threatCenter.y, true); return; }
    // удалённая тревога: небольшая угроза — выезжаем
    const r = d.remote.find((x) => x.n > 0 && x.power < this.power(units) * 0.9 && d2(x.x, x.y, ai.home.x, ai.home.y) < 1500 * 1500);
    if (r) {
      const move = this.moveClass(units);
      if (this.reachableFor(move, units[0].x, units[0].y, r.x, r.y)) { sq.state = 'remote'; this.sendTo(sq, units, r.x, r.y, true); return; }
    }
    sq.state = 'hold';
    const post = { x: ai.home.x + ai.front.x * 150, y: ai.home.y + ai.front.y * 150 };
    const np = ai.pf.nearestPassable(this.moveClass(units) === 'air' ? 'air' : units[0].def.move, post.x, post.y, 10) || post;
    this.sendTo(sq, units, np.x, np.y, true);
  }

  raidStrategy() {
    const ai = this.ai, sq = this.raid, now = ai.game.time;
    const units = this.members(sq);
    if (!units.length) return;
    if (units.length < Math.max(2, ai.p.raid - 1) && sq.state !== 'raid') {
      sq.state = 'gather';
      this.sendTo(sq, units, this.stage().x, this.stage().y, true);
      return;
    }
    const c = medianCenter(units);
    const pw = this.power(units);
    // опасно — к другой цели или домой
    const danger = ai.intel.powerNear(c.x, c.y, 450, 20);
    if (danger > pw * 1.3) {
      if (sq.target?.id) sq.banned.set(sq.target.id, now + 120);
      sq.target = null;
    }
    if (pw < 80 && units.length <= 1) { for (const u of units) this.add(this.main, u); return; }
    const t = sq.target;
    const gone = !t || (t.id ? !ai.intel.mem.has(t.id) : (ai.game.isVisible(ai.team, t.x, t.y) && d2(c.x, c.y, t.x, t.y) < 200 * 200));
    if (gone || now - (sq.retargetT || 0) > 30) {
      sq.retargetT = now;
      // экстракторы врага с наименьшей защитой
      let best = null, bs = Infinity;
      for (const r of ai.intel.mem.values()) {
        if (!r.building || r.def.placement !== 'pool') continue;
        if ((sq.banned.get(r.id) || 0) > now) continue;
        const def = ai.intel.powerNear(r.x, r.y, 400, 60);
        const s = dist(c.x, c.y, r.x, r.y) + def * 12;
        if (s < bs && this.reachableFor(this.moveClass(units), c.x, c.y, r.x, r.y)) { bs = s; best = { x: r.x, y: r.y, id: r.id }; }
      }
      if (!best) {
        // месторождения ближе к врагу — там могут быть экстракторы
        const rf = ai.reachFilter(this.moveClass(units), c.x, c.y);
        const cell = ai.intel.oldestCell(c.x, c.y, (x, y) => rf(x, y) && ai.intel.dangerAt(x, y, 400, 60) < pw);
        if (cell) best = { x: cell.x, y: cell.y };
      }
      sq.target = best;
    }
    if (sq.target) { sq.state = 'raid'; this.sendTo(sq, units, sq.target.x, sq.target.y, true); }
  }

  airStrategy() {
    const ai = this.ai, sq = this.air, now = ai.game.time;
    const units = this.members(sq);
    if (!units.length) return;
    const fighters = units.filter((u) => !stats(u.def).surface);
    const strike = units.filter((u) => stats(u.def).surface);
    const d = ai.defense;
    // истребители: прикрывают базу при авиаугрозе, иначе — основную армию
    if (fighters.length) {
      if (d.threatAir && d.threatCenter) this.sendTo(sq, fighters, d.threatCenter.x, d.threatCenter.y, true);
      else {
        const mu = this.members(this.main);
        const mc = mu.length && this.main.state === 'attack' ? medianCenter(mu) : this.stage();
        this.sendTo(sq, fighters, mc.x, mc.y, true);
      }
    }
    if (!strike.length) return;
    // защита базы
    if (d.threatCenter && d.threatPower > 0) { sq.state = 'defend'; this.sendTo(sq, strike, d.threatCenter.x, d.threatCenter.y, true); return; }
    const pw = this.power(strike);
    const c = medianCenter(strike);
    // поддержка основной армии
    if (this.main.state === 'attack' && this.main.target && pw < 600) {
      sq.state = 'support';
      this.sendTo(sq, strike, this.main.target.x, this.main.target.y, true);
      return;
    }
    if (strike.length < 3 && pw < 250) { sq.state = 'gather'; const s = this.stage(); this.sendTo(sq, strike, s.x, s.y, true); return; }
    // самостоятельные удары: цели с наименьшей ПВО
    const t = sq.target;
    const gone = !t || (t.id ? !ai.intel.mem.has(t.id) : true);
    if (gone || now - (sq.retargetT || 0) > 25) {
      sq.retargetT = now;
      let best = null, bs = Infinity;
      for (const r of ai.intel.mem.values()) {
        if (!r.building && (now - r.seen > 20 || !r.armed)) continue;
        if ((sq.banned.get(r.id) || 0) > now) continue;
        const aa = this.aaNear(r.x, r.y, 420);
        if (aa > pw * 0.6) continue;
        let s = dist(c.x, c.y, r.x, r.y) + aa * 15;
        if (r.def.placement === 'pool') s *= 0.6;
        if (r.def.canBuild) s *= 0.7;
        if (s < bs) { bs = s; best = { x: r.x, y: r.y, id: r.id }; }
      }
      sq.target = best;
    }
    // ПВО у цели выросла — отходим
    if (sq.target && this.aaNear(sq.target.x, sq.target.y, 420) > pw * 0.8) { sq.banned.set(sq.target.id, now + 120); sq.target = null; }
    if (sq.target) { sq.state = 'strike'; this.sendTo(sq, strike, sq.target.x, sq.target.y, true); }
    else if (this.main.target && this.main.target.kind !== 'hunt') this.sendTo(sq, strike, this.main.target.x, this.main.target.y, true);
    else if (!ai.intel.hasKnownBuildings()) { sq.state = 'hunt'; this.huntSpread(sq, strike, 3); }
    else { const s = this.stage(); this.sendTo(sq, strike, s.x, s.y, true); }
  }

  aaNear(x, y, r) {
    let p = 0;
    const now = this.ai.game.time, r2 = r * r;
    for (const m of this.ai.intel.mem.values()) {
      if (!m.armed || (!m.building && now - m.seen > 40)) continue;
      const s = stats(m.def);
      if (!s.aa || d2(m.x, m.y, x, y) > r2) continue;
      p += Math.sqrt(s.dps[3] * s.ehp);
    }
    return p;
  }

  navyStrategy() {
    const ai = this.ai, sq = this.navy, now = ai.game.time, p = ai.p;
    const units = this.members(sq).filter((u) => u.def.move === 'sea');
    if (!units.length) return;
    const pw = this.power(units);
    const c = medianCenter(units);
    const stage = ai.naval.stage() || c;
    // флот врага у нашей базы
    const d = ai.defense;
    if (d.threatCenter && ai.pf.componentId('sea', c.x, c.y) >= 0) {
      const fp = ai.naval.firePoint(c.x, c.y, d.threatCenter.x, d.threatCenter.y, 300);
      if (fp) { sq.state = 'defend'; this.sendTo(sq, units, fp.x, fp.y, true); return; }
    }
    const need = 300 * (1 + 0.15 * Math.min(6, sq.waves || 0));
    if (sq.state !== 'attack') {
      if (sq.state === 'retreat' && d2(c.x, c.y, stage.x, stage.y) > 300 * 300 && now - sq.retreatT < 40) { this.sendTo(sq, units, stage.x, stage.y, false); return; }
      sq.state = 'gather';
      this.sendTo(sq, units, stage.x, stage.y, true);
      if (pw >= need || units.length >= 14) {
        const tgt = this.pickTarget(sq, units);
        if (tgt) { sq.state = 'attack'; sq.target = tgt; sq.startPower = pw; sq.waves = (sq.waves || 0) + 1; sq.lastMoveT = now; sq.lastC = c; this.attacks++; }
      }
      return;
    }
    if (pw < sq.startPower * 0.3 && p.retreatRatio < Infinity) { this.retreat(sq, units, stage); return; }
    const t = sq.target;
    const gone = !t || (t.kind === 'building' ? !ai.intel.mem.has(t.id) : (ai.game.isVisible(ai.team, t.x, t.y) && d2(c.x, c.y, t.x, t.y) < 500 * 500));
    if (gone || now - (sq.retargetT || 0) > 25) {
      sq.retargetT = now;
      sq.target = this.pickTarget(sq, units) || null;
      if (!sq.target) { sq.state = 'gather'; return; }
    }
    if (sq.lastC && d2(c.x, c.y, sq.lastC.x, sq.lastC.y) > 120 * 120) { sq.lastC = c; sq.lastMoveT = now; }
    else if (now - sq.lastMoveT > 30 && !this.inCombat(units)) {
      if (sq.target?.id) sq.banned.set(sq.target.id, now + 120);
      sq.target = this.pickTarget(sq, units, { exclude: [sq.target] });
      sq.lastMoveT = now;
      if (!sq.target) { sq.state = 'gather'; return; }
    }
    const fp = ai.naval.firePoint(c.x, c.y, sq.target.x, sq.target.y, 450) || sq.target;
    this.sendTo(sq, units, fp.x, fp.y, true);
  }

  // ------------------------------------------------------------------ ремонт
  updateRepairs() {
    const ai = this.ai, g = ai.game;
    const bays = ai.own.byType.repair_bay || [];
    for (const id of [...this.repairing]) {
      const e = g.get(id);
      if (!e) { this.repairing.delete(id); continue; }
      const bay = bays.length ? this.nearestOf(bays, e) : null;
      if (!bay || e.hp >= e.def.hp * 0.9) {
        this.repairing.delete(id); e.ai.repair = false; e.ai.dest = null;
        continue;
      }
      if (e.orders.length === 0 && d2(e.x, e.y, bay.x, bay.y) > 90 * 90) ai.issue({ type: 'move', ids: [e.id], x: bay.x + ((e.id % 5) - 2) * 18, y: bay.y + bay.def.footprint[1] * 10 + 20 });
    }
  }

  nearestOf(list, e) { let b = null, bd = Infinity; for (const x of list) { const d = d2(x.x, x.y, e.x, e.y); if (d < bd) { bd = d; b = x; } } return b; }

  sendRepair(e) {
    const ai = this.ai;
    const bays = ai.own.byType.repair_bay;
    if (!bays || !bays.length || e.def._plane) return false;
    const bay = this.nearestOf(bays, e);
    if (d2(bay.x, bay.y, e.x, e.y) > 2600 * 2600) return false;
    if (e.def.move !== 'air' && !this.reachableFor(e.def.move, e.x, e.y, bay.x, bay.y)) return false;
    this.remove(e);
    e.ai.repair = true;
    this.repairing.add(e.id);
    ai.issue({ type: 'move', ids: [e.id], x: bay.x + ((e.id % 5) - 2) * 18, y: bay.y + bay.def.footprint[1] * 10 + 20 });
    return true;
  }

  // ------------------------------------------------------------------ тактика
  tactical() {
    const ai = this.ai, p = ai.p;
    for (const sq of [this.main, this.second, this.raid, this.defense, this.navy, this.air]) {
      if (!sq.ids.size) continue;
      const units = this.members(sq);
      if (!units.length) continue;
      if (sq.role !== 'air') this.tacticalSquad(sq, units);
      else if (p.micro || ai.difficulty === 'normal') this.repairPass(units, 0.3);
    }
  }

  repairPass(units, th) {
    for (const u of units) {
      if (u.hp < u.def.hp * th && u.def.cost >= 280 && this.ai.game.time - u.lastDamagedAt < 8) this.sendRepair(u);
    }
  }

  tacticalSquad(sq, units) {
    const ai = this.ai, g = ai.game, p = ai.p, team = ai.team, now = g.time;
    if (p.micro || ai.difficulty === 'normal') this.repairPass(units, p.micro ? 0.32 : 0.22);
    const c = medianCenter(units);
    // враги рядом (видимые, вооружённые или здания)
    const near = g.query(c.x, c.y, 520, (e) => e.team !== team && e.owner >= 0 && e.carriedBy == null && g.areEnemies(ai.pid, e.owner) && isEntityVisibleTo(g, e, team));
    if (!near.length) return;
    const armed = near.filter((e) => e.def.weapons?.length && e.built >= 1);
    // отступление при проигрышном соотношении (только ударные отряды)
    if ((sq.role === 'main' || sq.role === 'second' || sq.role === 'raid' || sq.role === 'navy') && sq.state === 'attack' || sq.state === 'raid') {
      if (armed.length && p.retreatRatio < Infinity) {
        const mine = units.filter((u) => d2(u.x, u.y, c.x, c.y) < 600 * 600);
        const my = strengthVs(mine, layerProfile(armed));
        const en = strengthVs(armed, layerProfile(mine));
        if (en > my * p.retreatRatio && en > 60) {
          if (sq.role === 'raid') { if (sq.target?.id) sq.banned.set(sq.target.id, now + 120); sq.target = null; sq.state = 'gather'; }
          const st = sq.role === 'navy' ? (ai.naval.stage() || ai.home) : this.stage();
          this.retreat(sq, units, st);
          return;
        }
      }
    }
    if (sq.state === 'retreat') return;
    if (p.micro) this.artilleryMicro(units, armed);
    if (p.focusFire) this.focusFire(units, near);
  }

  /** Артиллерия держится позади: отходит от ближних прямой наводки. */
  artilleryMicro(units, armed) {
    const ai = this.ai, g = ai.game;
    if (!armed.length) return;
    for (const u of units) {
      const s = stats(u.def);
      if (!s.arty) continue;
      let close = null, cd = Infinity;
      for (const e of armed) {
        if (e.def.isBuilding) continue;
        const es = stats(e.def);
        if (es.arty || !es.surface) continue;
        const d = d2(u.x, u.y, e.x, e.y);
        if (d < cd) { cd = d; close = e; }
      }
      const keep = Math.max(s.minRange + 40, 230);
      if (close && cd < keep * keep) {
        const l = Math.sqrt(cd) || 1;
        let tx = u.x + (u.x - close.x) / l * 160, ty = u.y + (u.y - close.y) / l * 160;
        if (!ai.map.passableAt(u.def.move, tx, ty)) { const np = ai.pf.nearestPassable(u.def.move, tx, ty, 6); if (np) { tx = np.x; ty = np.y; } }
        ai.issue({ type: 'move', ids: [u.id], x: tx, y: ty });
        u.ai.micro = g.time + 2.5; u.ai.dest = null;
      }
    }
  }

  /** Фокус огня: прямая наводка бьёт одну цель с лучшим отношением ценность/прочность. */
  focusFire(units, near) {
    const ai = this.ai, g = ai.game;
    let best = null, bs = -Infinity;
    for (const e of near) {
      if (e.built < 1) continue;
      const s = stats(e.def);
      let v = (s.armed ? s.power : 10) / Math.max(30, e.hp);
      if (s.aa && units.some((u) => u.def.move === 'air')) v *= 1.5;
      if (e.def.canBuild) v *= 1.3;
      if (v > bs) { bs = v; best = e; }
    }
    if (!best) return;
    const bdef = best.def;
    let needDmg = best.hp * 1.4, ids = [];
    for (const u of units) {
      if (u.ai.micro && g.time < u.ai.micro) continue;
      const s = stats(u.def);
      if (s.arty || !s.armed) continue;
      if (!(u.def._mask & bdef._layerBit)) continue;
      const r = u.def._maxRange + 60;
      if (d2(u.x, u.y, best.x, best.y) > r * r) continue;
      if (u.orders[0]?.type === 'attack' && u.orders[0].target === best.id) { needDmg -= s.dps[stats(bdef).layer] * 3; continue; }
      ids.push(u.id);
      needDmg -= s.dps[stats(bdef).layer] * 3;
      u.ai.dest = null;
      if (needDmg <= 0) break;
    }
    if (ids.length) ai.issue({ type: 'attack', ids, target: best.id });
  }

  // ------------------------------------------------------------------ десант (острова)
  /** Нужен ли десант: 'sea' | 'air' | null. */
  dropWants() {
    const ai = this.ai, p = ai.p;
    if (!ai.mode || ai.mode.landPath || p.sloppy || ai.game.time < 420) return null;
    if (ai.mode.navalViable && (ai.own.byType.shipyard || ai.own.byType.shipyard_t2)) return 'sea';
    if (ai.own.byType.air_factory || ai.own.byType.air_factory_t2) return 'air';
    return null;
  }

  dropStrategy() {
    const ai = this.ai, g = ai.game, now = g.time;
    if (!this.dropWants() && !this.drop) return;
    let d = this.drop;
    if (d) {
      const tr = g.get(d.tr);
      if (!tr) { this.endDrop(); return; }
      const cargo = d.ids.map((id) => g.get(id)).filter(Boolean);
      if (!cargo.length) { this.endDrop(); return; }
      if (d.state === 'load') {
        const aboard = cargo.filter((u) => u.carriedBy === tr.id).length;
        const waiting = cargo.filter((u) => u.carriedBy == null && u.orders[0]?.type === 'board').length;
        if (aboard && (aboard === cargo.length || now - d.t > 45 || !waiting)) {
          // отставшие остаются дома
          d.ids = cargo.filter((u) => u.carriedBy === tr.id).map((u) => u.id);
          const units = cargo.filter((u) => u.carriedBy === tr.id);
          const tgt = this.pickTarget(this.dropSq || (this.dropSq = squad('drop')), [tr], {}) ;
          if (!tgt) { ai.issue({ type: 'unload', id: tr.id, x: tr.x, y: tr.y }); this.endDrop(); return; }
          d.target = tgt;
          let lx = tgt.x, ly = tgt.y;
          if (tr.def.move === 'sea') {
            const fp = ai.pf.nearestReachable('sea', tr.x, tr.y, tgt.x, tgt.y, 40);
            if (fp) { lx = fp.x; ly = fp.y; }
          } else {
            // высадка чуть в стороне от цели, на суше
            const a = Math.atan2(ai.home.y - tgt.y, ai.home.x - tgt.x);
            const np = ai.pf.nearestPassable('land', tgt.x + Math.cos(a) * 260, tgt.y + Math.sin(a) * 260, 10);
            if (np) { lx = np.x; ly = np.y; }
          }
          ai.issue({ type: 'unload', id: tr.id, x: lx, y: ly });
          d.state = 'sail'; d.t = now;
        } else if (!aboard && !waiting && now - d.t > 20) { this.endDrop(); }
        return;
      }
      if (d.state === 'sail') {
        const left = cargo.filter((u) => u.carriedBy === tr.id).length;
        if (!left) { d.state = 'fight'; d.t = now; ai.issue({ type: 'move', ids: [tr.id], x: ai.home.x, y: ai.home.y }); }
        else if (!tr.orders.length || now - d.t > 150) {
          // не удалось высадить — вернуть домой
          ai.issue({ type: 'unload', id: tr.id, x: ai.naval.homeSea?.x ?? ai.home.x, y: ai.naval.homeSea?.y ?? ai.home.y });
          d.state = 'return'; d.t = now;
        }
        return;
      }
      if (d.state === 'return') { if (!cargo.some((u) => u.carriedBy === tr.id) || now - d.t > 120) this.endDrop(); return; }
      if (d.state === 'fight') {
        const units = cargo.filter((u) => u.carriedBy == null);
        if (!units.length) { this.endDrop(); return; }
        const sq = this.dropSq || (this.dropSq = squad('drop'));
        const c = medianCenter(units);
        const t = sq.target || d.target;
        const gone = !t || (t.kind === 'building' ? !ai.intel.mem.has(t.id) : g.isVisible(ai.team, t.x, t.y) && d2(c.x, c.y, t.x, t.y) < 250 * 250);
        if (gone || now - (sq.retargetT || 0) > 20) { sq.retargetT = now; sq.target = this.pickTarget(sq, units) || t; }
        if (sq.target) this.sendTo(sq, units, sq.target.x, sq.target.y, true);
        // транспорт свободен — новая операция параллельно не начинается, пока десант жив
        if (now - d.t > 240) { this.drop = null; this.dropDone = (this.dropDone || 0) + 1; this.oldDrops = (this.oldDrops || []).concat([{ ids: d.ids, sq }]).slice(-3); }
        return;
      }
      return;
    }
    // новая операция
    const kind = this.dropWants();
    const trType = kind === 'sea' ? 'sea_transport' : 'air_transport';
    const tr = (ai.own.byType[trType] || []).find((t) => !t.cargo.length && !t.orders.length);
    if (!tr) return;
    const cap = tr.def.transport.capacity;
    const homeIsland = ai.reachFilter('land', ai.home.x, ai.home.y + 60);
    const pool = this.members(this.defense).filter((u) => u.def.move === 'land' && !stats(u.def).aa && u.carriedBy == null && homeIsland(u.x, u.y));
    // на обороне острова оставить пару юнитов
    const keep = 2;
    const take = pool.sort((a, b) => b.def.hp - a.def.hp).slice(0, Math.max(0, Math.min(cap, pool.length - keep)));
    if (take.length < Math.min(4, cap)) return;
    for (const u of take) { this.remove(u); u.ai.sq = 'drop'; }
    ai.issue({ type: 'load', ids: take.map((u) => u.id), target: tr.id });
    this.drop = { tr: tr.id, ids: take.map((u) => u.id), state: 'load', t: now };
    this.drops = (this.drops || 0) + 1;
  }

  endDrop() {
    const d = this.drop;
    this.drop = null;
    if (!d) return;
    const homeIsland = this.ai.reachFilter('land', this.ai.home.x, this.ai.home.y + 60);
    const away = [];
    for (const id of d.ids) {
      const u = this.ai.game.get(id);
      if (!u) continue;
      if (u.carriedBy == null && !homeIsland(u.x, u.y)) away.push(id);   // высаженные — продолжают бой
      else u.ai.sq = null;
    }
    if (away.length) this.oldDrops = (this.oldDrops || []).concat([{ ids: away, sq: squad('drop') }]).slice(-4);
  }

  /** Высаженные ранее десанты продолжают бой. */
  oldDropsStrategy() {
    if (!this.oldDrops) return;
    const ai = this.ai, g = ai.game, now = g.time;
    this.oldDrops = this.oldDrops.filter((od) => {
      const units = od.ids.map((id) => g.get(id)).filter((u) => u && u.carriedBy == null);
      if (!units.length) return false;
      const sq = od.sq, c = medianCenter(units);
      const t = sq.target;
      const gone = !t || (t.kind === 'building' ? !ai.intel.mem.has(t.id) : g.isVisible(ai.team, t.x, t.y) && d2(c.x, c.y, t.x, t.y) < 250 * 250);
      if (gone || now - (sq.retargetT || 0) > 20) { sq.retargetT = now; sq.target = this.pickTarget(sq, units) || t; }
      if (sq.target) this.sendTo(sq, units, sq.target.x, sq.target.y, true);
      return true;
    });
  }
}
