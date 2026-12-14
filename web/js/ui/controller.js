// Выделение, группы, режимы и приказы игрока. Все приказы — только через game.issue.
import { UNITS } from '../data/units.js';
import { TILE } from '../core/constants.js';
import { isMobile, isBuilder, isFactory, hasWeapons, isTransport, maxHp, isIdle, canConstruct } from './unitInfo.js';
import { vibrate, settings, setSetting } from './settings.js';
import * as Sim from '../sim/index.js';

export const MODE_TEXT = {
  amove: 'Атака-движение: укажите точку',
  patrol: 'Патруль: укажите точки маршрута',
  nuke: 'Ядерный удар: укажите цель на карте',
  guard: 'Охрана: выберите своего юнита',
  rally: 'Точка сбора: укажите место',
  unload: 'Высадка: укажите место',
  attack: 'Атака: выберите цель',
};

export class Controller {
  constructor(session) {
    this.s = session;
    this.game = session.game;
    this.pid = session.game.localPlayer;
    this.spectator = !session.game.players[this.pid]; // режим наблюдения: приказы не отдаются
    this.team = session.game.players[this.pid]?.team ?? null;
    this.selection = new Set();
    this.groups = Array.from({ length: 10 }, () => []);
    this.mode = null;           // 'amove'|'patrol'|'guard'|'rally'|'unload'|'attack'|'nuke'
    this.patrolPts = [];        // маршрут патруля, который сейчас ставит игрок [{x,y}]
    this.patrolQueue = false;
    this.placement = null;      // {key, def, x, y, valid, builders}
    this.planMode = !!settings.buildPlan; // «+»: после постройки режим не сбрасывается, здания встают в очередь
    this.planLog = [];          // поставленные в текущем сеансе постройки [{key, x, y, ids}] — для «↶»
    this._planDir = [1, 0];
    this.markers = [];
    this.events = [];           // [{x,y,t}] — последние события для «пробела»
    this.version = 0;           // растёт при изменении выделения/режима (HUD перерисовывает)
    this._lastGroup = { n: -1, t: 0 };
    this.sellArmed = 0;
    this.listeners = new Set();
    this.onIssue = null;        // хук для тестов: (cmd, ok) => void
  }

  changed() { this.version++; for (const f of this.listeners) f(); }

  // ---------------- выделение ----------------
  entities() {
    const out = [];
    for (const id of this.selection) { const e = this.game.get(id); if (e) out.push(e); }
    return out;
  }
  own() { return this.entities().filter((e) => e.owner === this.pid); }
  prune() {
    let ch = false;
    for (const id of this.selection) {
      const e = this.game.get(id);
      if (!e || e.carriedBy != null) { this.selection.delete(id); ch = true; }
    }
    if (ch) this.changed();
  }
  select(ids, add = false) {
    if (!add) this.selection.clear();
    for (const id of ids) this.selection.add(id);
    this.sellArmed = 0;
    if (this.placement && !this.own().some(isBuilder)) this.cancelPlacement();
    this.changed();
  }
  toggle(id) {
    if (this.selection.has(id)) this.selection.delete(id); else {
      // нельзя смешивать чужое и своё
      const e = this.game.get(id);
      if (e && e.owner !== this.pid) this.selection.clear();
      else for (const sid of [...this.selection]) if (this.game.get(sid)?.owner !== this.pid) this.selection.delete(sid);
      this.selection.add(id);
    }
    this.changed();
  }
  clear() { if (this.selection.size) { this.selection.clear(); this.changed(); } }

  visibleTo(e) { return this.s.renderer.isEntityVisible(e); }

  // Выбор сущности в точке мира. slop — допуск в экранных пикселях (для пальца больше).
  pick(wx, wy, slop = 6) {
    const z = this.s.camera.zoom;
    const r = slop / z;
    const list = this.game.query(wx, wy, r + 4);
    let best = null, bestScore = Infinity;
    for (const e of list) {
      if (e.carriedBy != null || !this.visibleTo(e)) continue;
      const rad = e.def?.radius || 8;
      let d = Math.hypot(e.x - wx, e.y - wy) - rad;
      if (e.def?.isBuilding) {
        const fw = (e.def.footprint?.[0] || 2) * TILE / 2, fh = (e.def.footprint?.[1] || 2) * TILE / 2;
        const dx = Math.max(0, Math.abs(wx - e.x) - fw), dy = Math.max(0, Math.abs(wy - e.y) - fh);
        d = Math.hypot(dx, dy);
      }
      if (d > r) continue;
      // авиация и юниты над зданиями
      const score = d + (e.def?.layer === 'air' ? -6 : 0) + (e.def?.isBuilding ? 4 : 0);
      if (score < bestScore) { bestScore = score; best = e; }
    }
    return best;
  }

  boxSelect(a, b, add = false) {
    const x0 = Math.min(a.x, b.x), x1 = Math.max(a.x, b.x), y0 = Math.min(a.y, b.y), y1 = Math.max(a.y, b.y);
    const units = [], blds = [];
    for (const e of this.game.list) {
      if (e.dead || e.owner !== this.pid || e.carriedBy != null) continue;
      const r = (e.def?.radius || 6) * 0.5;
      if (e.x + r < x0 || e.x - r > x1 || e.y + r < y0 || e.y - r > y1) continue;
      (isMobile(e) ? units : blds).push(e.id);
    }
    const ids = units.length ? units : blds;
    if (!ids.length && !add) { this.clear(); return 0; }
    this.select(ids, add);
    return ids.length;
  }

  selectSameType(e) {
    if (!e) return;
    const bd = this.s.camera.bounds();
    const ids = [];
    for (const o of this.game.list) {
      if (o.dead || o.owner !== e.owner || o.type !== e.type || o.carriedBy != null) continue;
      if (o.x < bd.x0 || o.x > bd.x1 || o.y < bd.y0 || o.y > bd.y1) continue;
      ids.push(o.id);
    }
    if (!ids.includes(e.id)) ids.push(e.id);
    this.select(ids);
  }
  selectArmy() {
    const ids = this.game.list.filter((e) => !e.dead && e.owner === this.pid && isMobile(e) && !isBuilder(e) && e.carriedBy == null).map((e) => e.id);
    this.select(ids);
    if (!ids.length) this.s.hud?.toast('Армии пока нет', 'info');
    return ids.length;
  }
  selectIdleBuilders() {
    const all = this.idleBuilders();
    if (!all.length) { this.s.hud?.toast('Свободных строителей нет', 'info'); return 0; }
    // повторное нажатие — следующий строитель
    const cur = this.own();
    let next = all[0];
    if (cur.length === 1 && all.length > 1) {
      const i = all.findIndex((e) => e.id === cur[0].id);
      next = all[(i + 1) % all.length];
    }
    this.select([next.id]);
    this.s.camera.flyTo(next.x, next.y);
    return all.length;
  }
  idleBuilders() {
    return this.game.list.filter((e) => !e.dead && e.owner === this.pid && isBuilder(e) && e.carriedBy == null && isIdle(e));
  }

  // ---------------- группы ----------------
  assignGroup(n) {
    const ids = this.own().map((e) => e.id);
    this.groups[n] = ids;
    this.s.hud?.toast(ids.length ? `Группа ${n}: ${ids.length}` : `Группа ${n} очищена`, 'info');
    vibrate(15);
    this.changed();
  }
  recallGroup(n) {
    const ids = this.groups[n].filter((id) => this.game.get(id));
    this.groups[n] = ids;
    if (!ids.length) return;
    const now = performance.now();
    const dbl = this._lastGroup.n === n && now - this._lastGroup.t < 420;
    this._lastGroup = { n, t: now };
    this.select(ids);
    if (dbl) this.focus(ids);
  }
  focus(ids) {
    let sx = 0, sy = 0, n = 0;
    for (const id of ids) { const e = this.game.get(id); if (e) { sx += e.x; sy += e.y; n++; } }
    if (n) this.s.camera.flyTo(sx / n, sy / n);
  }

  // ---------------- приказы ----------------
  issue(cmd, marker = null) {
    let ok = false;
    // онлайн: приказ уходит на сервер и выполнится у всех клиентов в одном тике (lockstep)
    if (this.s.net) ok = this.s.net.issue(cmd);
    else { try { ok = this.game.issue(this.pid, cmd); } catch (err) { console.error('[issue]', cmd, err); ok = false; } }
    ok = ok !== false;
    try { this.onIssue?.(cmd, ok); } catch { /* тестовый хук */ }
    if (ok && marker) this.mark(marker.x, marker.y, marker.kind);
    return ok;
  }
  feedback(ok, kind = 'order') {
    this.s.audio?.ui(ok ? kind : 'error');
    if (ok) vibrate(8);
  }
  mark(x, y, kind = 'move') {
    const now = performance.now();
    this.markers = this.markers.filter((m) => now - m.t0 < 700);
    this.markers.push({ x, y, kind, t0: now });
  }

  mobileIds(list = this.own()) { return list.filter(isMobile).map((e) => e.id); }

  // Что сделать при выборе своей цели (тап/ПКМ): 'assist' | 'load' | 'guard' | null
  ownTargetAction(target) {
    const own = this.own();
    if (!own.length || !target || target.owner !== this.pid || this.selection.has(target.id)) return null;
    const mobile = own.filter(isMobile);
    if (!mobile.length) return null;
    const builders = mobile.filter(isBuilder);
    if (builders.length && ((target.built ?? 1) < 1 || target.hp < maxHp(target))) return 'assist';
    if (isTransport(target) && mobile.some((m) => this.canLoad(target, m))) return 'load';
    return null;
  }
  canLoad(tr, m) {
    const t = tr.def.transport;
    if (!t || m.id === tr.id || isTransport(m)) return false;
    const acc = t.accepts || ['land', 'hover'];
    return acc.includes(m.def.move) && (tr.cargo?.length || 0) < (t.capacity || 0);
  }

  // Контекстный приказ (ПКМ или тап по земле/врагу). Возвращает true при отданном приказе.
  contextOrder(wx, wy, target, queue = false) {
    const own = this.own();
    if (!own.length) return false;
    const mobile = own.filter(isMobile);
    const g = this.game;
    if (target && target.owner !== this.pid && g.areEnemies(this.pid, target.owner)) {
      const ids = own.filter((e) => hasWeapons(e) || isMobile(e)).map((e) => e.id);
      if (!ids.length) return false;
      const ok = this.issue({ type: 'attack', ids, target: target.id, queue }, { x: target.x, y: target.y, kind: 'attack' });
      this.feedback(ok, 'attack');
      return ok;
    }
    if (target && target.owner === this.pid && !this.selection.has(target.id)) {
      const act = this.ownTargetAction(target);
      if (act === 'assist') {
        const ids = mobile.filter(isBuilder).map((e) => e.id);
        const ok = this.issue({ type: 'assist', ids, target: target.id, queue }, { x: target.x, y: target.y, kind: 'assist' });
        this.feedback(ok); return ok;
      }
      if (act === 'load') {
        const ids = mobile.filter((m) => this.canLoad(target, m)).map((e) => e.id);
        const ok = this.issue({ type: 'load', ids, target: target.id }, { x: target.x, y: target.y, kind: 'assist' });
        this.feedback(ok); return ok;
      }
      if (mobile.length && isMobile(target)) {
        const ok = this.issue({ type: 'guard', ids: mobile.map((e) => e.id), target: target.id }, { x: target.x, y: target.y, kind: 'assist' });
        this.feedback(ok); return ok;
      }
    }
    if (mobile.length) {
      const ok = this.issue({ type: 'move', ids: mobile.map((e) => e.id), x: wx, y: wy, queue }, { x: wx, y: wy, kind: 'move' });
      this.feedback(ok); return ok;
    }
    const facs = own.filter((e) => e.def?.isBuilding && (isFactory(e)));
    if (facs.length) {
      let ok = false;
      for (const f of facs) ok = this.issue({ type: 'rally', id: f.id, x: wx, y: wy }) || ok;
      if (ok) this.mark(wx, wy, 'rally');
      this.feedback(ok); return ok;
    }
    return false;
  }

  moveOrder(wx, wy, queue = false) {
    const ids = this.mobileIds();
    if (!ids.length) return false;
    const ok = this.issue({ type: 'move', ids, x: wx, y: wy, queue }, { x: wx, y: wy, kind: 'move' });
    this.feedback(ok); return ok;
  }

  // ---------------- режимы ----------------
  setMode(m) {
    if (this.placement) this.cancelPlacement();
    if (m && !this.own().length) return;
    // повторное нажатие «Патруль» с уже поставленными точками — запустить маршрут
    if (m === 'patrol' && this.mode === 'patrol' && this.patrolPts.length) { this.finishPatrol(); return; }
    this.mode = this.mode === m ? null : m;
    this.patrolPts = []; this.patrolQueue = false;
    if (this.mode === 'nuke' && !this.nukeSilos().some((s) => s.ammo > 0)) {
      this.mode = null;
      this.s.hud?.toast('В шахте нет ракет — закажите ракету', 'error');
      this.s.audio?.ui('error');
      this.changed();
      return;
    }
    this.s.audio?.ui('click');
    this.changed();
  }
  cancelMode() { if (this.mode) { this.mode = null; this.patrolPts = []; this.patrolQueue = false; this.changed(); } }

  /** Текст баннера режима (с учётом маршрута патруля). */
  modeText(touchy = false) {
    const m = this.mode;
    if (!m) return '';
    if (m === 'patrol') {
      const n = this.patrolPts.length;
      if (!n) return 'Патруль: укажите точки маршрута';
      return `Маршрут патруля: точек ${n}` + (touchy ? ' · добавьте ещё или «Готово»' : ' · ЛКМ — ещё точка, ПКМ/Enter — готово');
    }
    if (m === 'nuke') {
      const n = this.nukeSilos().reduce((a, s) => a + (s.ammo || 0), 0);
      return `Ядерный удар: укажите цель · ракет ${n}`;
    }
    return MODE_TEXT[m] || '';
  }

  // ---------------- патруль по маршруту ----------------
  addPatrolPoint(wx, wy, keep = false) {
    const pts = this.patrolPts;
    // нажатие на первую точку замыкает маршрут
    if (pts.length >= 2) {
      const z = this.s.camera.zoom;
      if (Math.hypot(pts[0].x - wx, pts[0].y - wy) * z < 22) { this.finishPatrol(); return; }
    }
    const last = pts[pts.length - 1];
    if (last && Math.hypot(last.x - wx, last.y - wy) * this.s.camera.zoom < 8) return; // двойной клик — та же точка
    if (pts.length >= 24) { this.s.hud?.toast('Слишком много точек маршрута', 'info'); return; }
    pts.push({ x: wx, y: wy });
    if (keep) this.patrolQueue = true;
    this.mark(wx, wy, 'patrol');
    this.s.audio?.ui('click');
    vibrate(8);
    this.changed();
  }
  undoPatrolPoint() {
    if (!this.patrolPts.length) return false;
    this.patrolPts.pop();
    this.s.audio?.ui('cancel');
    this.changed();
    return true;
  }
  finishPatrol() {
    const pts = this.patrolPts;
    const ids = this.mobileIds();
    let ok = false;
    if (pts.length && ids.length) {
      const last = pts[pts.length - 1];
      ok = this.issue({ type: 'patrol', ids, points: pts.map((p) => ({ x: p.x, y: p.y })), x: pts[0].x, y: pts[0].y, queue: this.patrolQueue }, { x: last.x, y: last.y, kind: 'amove' });
      this.feedback(ok, 'attack');
      if (ok) this.s.hud?.toast(`Патруль: маршрут из ${pts.length + 1} точек`, 'info');
    }
    this.mode = null; this.patrolPts = []; this.patrolQueue = false;
    this.changed();
    return ok;
  }

  // ---------------- стратегическое оружие ----------------
  nukeSilos(list = this.own()) { return list.filter((e) => e.def?.launcher === 'nuke' && (e.built ?? 1) >= 1); }
  launchNuke(wx, wy) {
    const silos = this.nukeSilos().filter((s) => s.ammo > 0).sort((a, b) => (a.launchReady || 0) - (b.launchReady || 0));
    if (!silos.length) { this.s.hud?.toast('В шахте нет ракет', 'error'); this.s.audio?.ui('error'); return false; }
    const ok = this.issue({ type: 'launch', id: silos[0].id, x: wx, y: wy }, { x: wx, y: wy, kind: 'attack' });
    this.feedback(ok, 'attack');
    if (ok) vibrate([40, 60, 40]);
    return ok;
  }
  // Применить режим в точке. Возвращает true, если режим «съел» действие.
  applyMode(wx, wy, target, keep = false) {
    const m = this.mode;
    if (!m) return false;
    const own = this.own();
    const ids = this.mobileIds(own);
    let ok = false;
    if (m === 'amove') ok = ids.length && this.issue({ type: 'move', ids, x: wx, y: wy, attackMove: true, queue: keep }, { x: wx, y: wy, kind: 'amove' });
    else if (m === 'patrol') {
      if (!ids.length) { this.cancelMode(); return true; }
      this.addPatrolPoint(wx, wy, keep);
      return true;
    } else if (m === 'nuke') {
      ok = this.launchNuke(wx, wy);
      // ещё ракеты — режим остаётся с Shift
      if (!keep || !this.nukeSilos().some((s) => s.ammo > 0)) { this.mode = null; this.changed(); }
      return true;
    }
    else if (m === 'guard') {
      if (target && target.owner === this.pid) ok = ids.length && this.issue({ type: 'guard', ids, target: target.id }, { x: target.x, y: target.y, kind: 'assist' });
      else { this.s.hud?.toast('Выберите своего юнита или здание', 'error'); this.s.audio?.ui('error'); return true; }
    } else if (m === 'attack') {
      if (target && this.game.areEnemies(this.pid, target.owner)) ok = this.issue({ type: 'attack', ids: own.map((e) => e.id), target: target.id }, { x: target.x, y: target.y, kind: 'attack' });
      else ok = ids.length && this.issue({ type: 'move', ids, x: wx, y: wy, attackMove: true }, { x: wx, y: wy, kind: 'amove' });
    } else if (m === 'rally') {
      for (const f of own.filter((e) => e.def?.isBuilding)) ok = this.issue({ type: 'rally', id: f.id, x: wx, y: wy }) || ok;
      if (ok) this.mark(wx, wy, 'rally');
    } else if (m === 'unload') {
      for (const t of own.filter((e) => e.cargo?.length)) ok = this.issue({ type: 'unload', id: t.id, x: wx, y: wy }) || ok;
      if (ok) this.mark(wx, wy, 'move');
    }
    this.feedback(!!ok, m === 'amove' || m === 'attack' ? 'attack' : 'order');
    if (!keep) { this.mode = null; this.changed(); }
    return true;
  }

  // ---------------- постройка ----------------
  startPlacement(key, sx, sy) {
    const def = UNITS[key];
    if (!def) return;
    if (!canConstruct(this.game, this.pid, key)) { this.s.hud?.toast('Недоступно: ' + (def.requires ? 'нужны другие здания' : ''), 'error'); this.s.audio?.ui('error'); return; }
    this.mode = null;
    const builders = this.own().filter(isBuilder).filter((e) => e.def.constructs?.includes(key)).map((e) => e.id);
    if (!builders.length) return;
    const cam = this.s.camera;
    const cont = !!this.placement && this.planLog.length > 0; // смена здания посреди плана — продолжаем рядом
    let w;
    if (sx != null) w = cam.toWorld(sx, sy);
    else if (cont) w = { x: this.planLog.at(-1).x, y: this.planLog.at(-1).y };
    else {
      // центр видимой области (с учётом панелей)
      const m = cam.margin;
      w = cam.toWorld(m.l + (cam.viewW - m.l - m.r) / 2, m.t + (cam.viewH - m.t - m.b) / 2);
    }
    if (!this.placement) this.planLog = [];
    this.placement = { key, def, x: w.x, y: w.y, valid: false, builders };
    this.updatePlacement(w.x, w.y);
    if (cont || (def.placement === 'pool' && !this.placement.valid)) this.advancePlacement(w.x, w.y);
    this.s.audio?.ui('click');
    this.changed();
  }

  /** Здания, поставленные в план своими строителями и ещё не начатые: [{key, def, x, y, n, builder}]. */
  plannedSites() {
    const out = [], seen = new Set();
    for (const e of this.game.list) {
      if (e.dead || e.owner !== this.pid || !e.def?.canBuild || !e.orders?.length) continue;
      let n = 0;
      for (const o of e.orders) {
        if (o.type !== 'build' || !UNITS[o.unit]) continue;
        if (o.siteId && this.game.get(o.siteId)) continue; // каркас уже стоит — рисуется как здание
        if (this._siteStarted(o)) continue;                 // каркас поставил другой строитель
        n++;
        const k = o.unit + '@' + Math.round(o.x) + ',' + Math.round(o.y);
        if (seen.has(k)) continue;
        seen.add(k);
        out.push({ key: o.unit, def: UNITS[o.unit], x: o.x, y: o.y, n, builder: e.id });
      }
    }
    return out;
  }
  _siteStarted(o) {
    const map = this.game.map;
    const tx = Math.floor(o.x / TILE), ty = Math.floor(o.y / TILE);
    const id = map.inBounds?.(tx, ty) ? map.occupied[ty * map.w + tx] : 0;
    const e = id ? this.game.get(id) : null;
    return !!(e && e.type === o.unit && e.owner === this.pid);
  }
  _rect(def, x, y) {
    const map = this.game.map;
    if (map.footprintOrigin) return map.footprintOrigin(def, x, y);
    const fw = def.footprint?.[0] || 2, fh = def.footprint?.[1] || 2;
    return { tx: Math.round(x / TILE - fw / 2), ty: Math.round(y / TILE - fh / 2), fw, fh };
  }
  overlapsPlan(def, x, y, plans = this.plannedSites()) {
    const a = this._rect(def, x, y);
    for (const p of plans) {
      const b = this._rect(p.def, p.x, p.y);
      if (a.tx < b.tx + b.fw && b.tx < a.tx + a.fw && a.ty < b.ty + b.fh && b.ty < a.ty + a.fh) return true;
    }
    return false;
  }
  // Оценка места: снап, допустимость (местность, разведка, пересечение с планом). Без побочных эффектов.
  evalPlacement(def, wx, wy, plans = this.plannedSites()) {
    const map = this.game.map;
    let x = wx, y = wy;
    if (def.placement === 'pool' && map.pools?.length) {
      // примагничивание к ближайшему свободному месторождению (не занятому планом)
      let best = null, bd = (TILE * 3.5) ** 2;
      for (const pool of map.pools) {
        if (pool.extractor && this.game.get(pool.extractor)) continue;
        if (plans.some((p) => p.def.placement === 'pool' && Math.hypot(p.x - pool.x, p.y - pool.y) < TILE)) continue;
        const d = (pool.x - wx) ** 2 + (pool.y - wy) ** 2;
        if (d < bd) { bd = d; best = pool; }
      }
      if (best) { x = best.x; y = best.y; }
    }
    let snapped = { x, y };
    try {
      if (typeof Sim.snapPlacement === 'function') snapped = Sim.snapPlacement(this.game, def, x, y) || snapped;
      else if (map.snapBuilding) snapped = map.snapBuilding(def, x, y);
    } catch { /* ignore */ }
    let valid = false;
    try {
      if (typeof Sim.canPlaceAt === 'function') valid = !!Sim.canPlaceAt(this.game, def, snapped.x, snapped.y);
      else valid = map.canPlace ? !!map.canPlace(def, snapped.x, snapped.y) : true;
    } catch { valid = false; }
    if (valid && this.game.cfg?.fog !== false && !this.game.isExplored(this.team, snapped.x, snapped.y)) valid = false;
    if (valid && plans.length && this.overlapsPlan(def, snapped.x, snapped.y, plans)) valid = false;
    return { x: snapped.x, y: snapped.y, valid };
  }
  updatePlacement(wx, wy) {
    const p = this.placement;
    if (!p) return;
    const r = this.evalPlacement(p.def, wx, wy);
    p.x = r.x; p.y = r.y; p.valid = r.valid;
  }
  // После постановки в план — перенести призрак на следующее удобное место:
  // экстрактор — к ближайшему свободному разведанному месторождению, остальное — вплотную рядом (ряд продолжается).
  advancePlacement(fromX, fromY) {
    const p = this.placement;
    if (!p) return false;
    const def = p.def, plans = this.plannedSites();
    const ox = fromX ?? p.x, oy = fromY ?? p.y;
    if (def.placement === 'pool') {
      const cands = [];
      for (const pool of this.game.map.pools || []) {
        if (pool.extractor && this.game.get(pool.extractor)) continue;
        if (this.game.cfg?.fog !== false && !this.game.isExplored(this.team, pool.x, pool.y)) continue;
        cands.push({ pool, d: Math.hypot(pool.x - ox, pool.y - oy) });
      }
      cands.sort((a, b) => a.d - b.d);
      for (const c of cands) {
        const r = this.evalPlacement(def, c.pool.x, c.pool.y, plans);
        if (r.valid) { p.x = r.x; p.y = r.y; p.valid = true; return true; }
      }
      this.updatePlacement(ox, oy);
      return false;
    }
    const fw = (def.footprint?.[0] || 2), fh = (def.footprint?.[1] || 2);
    const gap = fw >= 3 || fh >= 3 ? 1 : 0; // проезд между крупными зданиями
    const sx = (fw + gap) * TILE, sy = (fh + gap) * TILE;
    const dirs = [this._planDir, [1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]];
    for (let k = 1; k <= 3; k++) {
      for (const d of dirs) {
        const r = this.evalPlacement(def, ox + d[0] * sx * k, oy + d[1] * sy * k, plans);
        if (r.valid) { p.x = r.x; p.y = r.y; p.valid = true; if (k === 1 && (d[0] === 0 || d[1] === 0)) this._planDir = d; return true; }
      }
    }
    this.updatePlacement(ox, oy);
    return false;
  }
  togglePlanMode(on = !this.planMode) {
    this.planMode = on;
    setSetting('buildPlan', on);
    this.s.audio?.ui('click');
    vibrate(8);
    if (on) this.s.hud?.toast('План строительства: ставьте здания подряд, строитель выполнит по очереди', 'info');
    this.changed();
  }
  confirmPlacement(keep = false) {
    const p = this.placement;
    if (!p) return false;
    if (!p.valid) { this.s.audio?.ui('error'); vibrate([20, 40, 20]); this.s.hud?.toast('Здесь строить нельзя', 'error'); return false; }
    const ids = p.builders.filter((id) => this.game.get(id));
    if (!ids.length) { this.cancelPlacement(); return false; }
    const plan = keep || this.planMode;
    // в режиме плана здание добавляется в конец очереди строителя (текущая работа не прерывается)
    const ok = this.issue({ type: 'build', ids, unit: p.key, x: p.x, y: p.y, queue: plan }, { x: p.x, y: p.y, kind: 'assist' });
    this.feedback(ok, 'build');
    if (ok && plan) {
      this.planLog.push({ key: p.key, x: p.x, y: p.y, ids });
      const dx = p.x, dy = p.y;
      this.advancePlacement(dx, dy);
      this.changed();
    } else if (!keep || !ok) { this.placement = null; this.planLog = []; this.changed(); }
    return ok;
  }
  /** Убрать из плана последнее поставленное здание (если строитель его ещё не начал). */
  undoPlan() {
    const last = this.planLog.pop();
    if (!last) return false;
    const ok = this.issue({ type: 'unplan', ids: last.ids, unit: last.key, x: last.x, y: last.y });
    if (!ok) this.s.hud?.toast('Это здание уже строится', 'info');
    this.feedback(ok, 'cancel');
    if (this.placement) {
      if (this.placement.key !== last.key) {
        const def = UNITS[last.key];
        this.placement.key = last.key; this.placement.def = def;
      }
      this.updatePlacement(last.x, last.y);
    }
    this.changed();
    return ok;
  }
  cancelPlacement() { if (this.placement) { this.placement = null; this.planLog = []; this.changed(); } }

  // ---------------- производство и здания ----------------
  factoriesFor(key) {
    return this.own().filter((e) => e.def?.builds?.includes(key) && (e.built ?? 1) >= 1);
  }
  produce(key, count = 1) {
    const facs = this.factoriesFor(key);
    if (!facs.length) return false;
    let ok = false;
    for (let i = 0; i < count; i++) {
      facs.sort((a, b) => (a.queue?.length || 0) - (b.queue?.length || 0));
      ok = this.issue({ type: 'produce', id: facs[0].id, unit: key, count: 1 }) || ok;
    }
    this.feedback(ok, 'click');
    return ok;
  }
  cancelProduce(key) {
    const facs = this.factoriesFor(key);
    let best = null, bn = 0;
    for (const f of facs) {
      const n = (f.queue || []).filter((q) => q.type === key).length;
      if (n > bn || (n === bn && n > 0 && (f.queue?.at(-1)?.type === key))) { bn = n; best = f; }
    }
    if (!best) return false;
    const ok = this.issue({ type: 'produce', id: best.id, unit: key, count: -1 });
    this.feedback(ok, 'cancel');
    vibrate(25);
    return ok;
  }
  stop() {
    const own = this.own();
    if (!own.length) return;
    const ok = this.issue({ type: 'stop', ids: own.map((e) => e.id) });
    this.feedback(ok, 'click');
  }
  upgrade() {
    let ok = false;
    for (const e of this.own()) if (e.def?.upgradeTo) ok = this.issue({ type: 'upgrade', id: e.id }) || ok;
    this.feedback(ok, 'click');
  }
  sell() {
    const own = this.own().filter((e) => e.def?.isBuilding);
    if (!own.length) return;
    const now = performance.now();
    if (now - this.sellArmed > 2500) { this.sellArmed = now; this.changed(); this.s.hud?.toast('Нажмите ещё раз, чтобы продать', 'info'); return; }
    this.sellArmed = 0;
    let ok = false;
    for (const e of own) ok = this.issue({ type: 'sell', id: e.id }) || ok;
    this.feedback(ok, 'click');
    this.changed();
  }
  toggleRepeat() {
    const facs = this.own().filter(isFactory);
    if (!facs.length) return;
    const on = !facs[0].repeat;
    let ok = false;
    for (const f of facs) ok = this.issue({ type: 'repeat', id: f.id, on }) || ok;
    this.feedback(ok, 'click');
    this.changed();
  }
  unloadHere() {
    // высадить у текущей позиции
    let ok = false;
    for (const t of this.own().filter((e) => e.cargo?.length)) ok = this.issue({ type: 'unload', id: t.id, x: t.x, y: t.y }) || ok;
    this.feedback(ok, 'click');
  }

  // ---------------- события для камеры ----------------
  pushEvent(x, y, alert = false) {
    const now = performance.now();
    const last = this.events[this.events.length - 1];
    if (last && Math.hypot(last.x - x, last.y - y) < 200 && now - last.t < 4000) { last.t = now; last.alert = last.alert || alert; return; }
    this.events.push({ x, y, t: now, alert });
    if (this.events.length > 12) this.events.shift();
  }
  jumpToEvent() {
    if (!this.events.length) return false;
    const ev = this.events.pop();
    this.events.unshift(ev);
    this.s.camera.flyTo(ev.x, ev.y);
    return true;
  }
  baseCenter() {
    const hq = this.game.list.find((e) => !e.dead && e.owner === this.pid && e.def?.isHQ)
      || this.game.list.find((e) => !e.dead && e.owner === this.pid && e.def?.isBuilding);
    if (hq) return { x: hq.x, y: hq.y };
    return this.game.players[this.pid]?.start || null;
  }
}
