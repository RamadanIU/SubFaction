// DOM-интерфейс игрового экрана. Обновляется не чаще ~8 раз/с и только при изменениях (сравнение сигнатур).
import { UNITS } from '../data/units.js';
import {
  BUILD_TABS, buildTab, isMobile, isBuilder, isFactory, isTransport, maxHp, canConstruct, canProduce,
  requiresText, weaponChips, fmtTime, fmtNum, iconURL, nameOf,
} from './unitInfo.js';
import { MODE_TEXT } from './controller.js';
import { ICONS } from './icons.js';
import { settings, vibrate } from './settings.js';
import { factionPower, INCOME_WEIGHT } from './power.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const LONG = 450;
const TOAST_LIFE = { info: 3200, done: 2600, error: 2600, attack: 4800 };

export class Hud {
  constructor(session) {
    this.s = session;
    this.game = session.game;
    this.ctrl = session.ctrl;
    this.el = {
      root: $('hud'), credits: $('hud-credits'), income: $('hud-income'), units: $('hud-units'), time: $('hud-time'),
      speed: $('btn-speed'), fs: $('btn-fs'), pause: $('btn-pause'), mm: $('minimap'), mmWrap: $('minimap-wrap'),
      rail: $('rail'), groups: $('groups'), dock: $('dock'), sel: $('sel-panel'), act: $('act-panel'), cmd: $('cmd-row'),
      tabs: $('tabs'), grid: $('grid'), banner: $('mode-banner'), bannerText: $('mode-text'), bannerX: $('mode-cancel'),
      place: $('place-ctl'), placeOk: $('place-ok'), placeNo: $('place-no'), toasts: $('toasts'), tip: $('tip'), fps: $('fps'),
      idle: $('idle-badge'), toolBox: $('tool-box'), toolAmove: $('tool-amove'),
      mmToggle: $('mm-toggle'), dockMin: $('dock-min'), placeUndo: $('place-undo'), placePlan: $('place-plan'),
      modePlan: $('mode-plan'), spec: $('spec-bar'), modeUndo: $('mode-undo'), modeDone: $('mode-done'),
      power: $('power-bar'),
    };
    this.cache = {};            // последние записанные значения (чтобы не трогать DOM зря)
    this.t = 0;
    this.tab = 'eco';
    this.btns = new Map();      // key -> {el, cnt, prog}
    this.qEls = null;
    this.selSig = ''; this.actSig = '';
    this._off = [];
    this.toastMap = new Map();
    this.toastList = [];
    this.incomeHist = [];
    this.lastPointer = 'mouse';
    this.build();
    this.ctrl.listeners.add(() => { this.t = 0; });
    this.el.root.hidden = false;
  }

  on(t, evt, fn, opts) { t.addEventListener(evt, fn, opts); this._off.push(() => t.removeEventListener(evt, fn, opts)); }
  destroy() {
    for (const f of this._off) f();
    this._off = [];
    this.el.root.hidden = true;
    this.el.sel.innerHTML = ''; this.el.cmd.innerHTML = ''; this.el.tabs.innerHTML = ''; this.el.grid.innerHTML = '';
    this.el.toasts.innerHTML = ''; this.el.groups.innerHTML = '';
    this.toastList = []; this.toastMap.clear();
    this.el.banner.hidden = true; this.el.place.hidden = true; this.el.tip.hidden = true;
    this.el.spec.hidden = true; this.el.spec.innerHTML = ''; this.spec = null;
    if (this.el.power) this.el.power.innerHTML = '';
    this.pw = null;
  }

  build() {
    const el = this.el, s = this.s, ctrl = this.ctrl;
    const click = (node, fn) => this.on(node, 'click', (e) => { e.preventDefault(); s.audio?.unlock(); fn(e); });
    click(el.speed, () => { s.changeSpeed(1, true); });
    click(el.pause, () => s.requestPause());
    click(el.fs, () => s.app.toggleFullscreen());
    click(el.toolBox, () => this.setBoxTool(!s.input.boxTool));
    click($('tool-army'), () => { if (ctrl.selectArmy()) s.audio?.ui('select'); });
    click($('tool-builders'), () => { if (ctrl.selectIdleBuilders()) s.audio?.ui('select'); });
    click(el.toolAmove, () => {
      if (!ctrl.own().some(isMobile)) { this.toast('Сначала выделите войска', 'info'); s.audio?.ui('error'); return; }
      ctrl.setMode('amove');
    });
    click($('tool-base'), () => { const b = ctrl.baseCenter(); if (b) s.camera.flyTo(b.x, b.y); });
    click($('strat-back'), () => { const c = s.camera; s.zoomInAt(c.centerX, c.centerY); });
    click(el.bannerX, () => { ctrl.cancelMode(); ctrl.cancelPlacement(); s.audio?.ui('click'); });
    click(el.modeUndo, () => ctrl.undoPatrolPoint());
    click(el.modeDone, () => ctrl.finishPatrol());
    click(el.placeOk, () => ctrl.confirmPlacement(false));
    click(el.placeNo, () => { ctrl.cancelPlacement(); s.audio?.ui('click'); });
    click(el.placeUndo, () => ctrl.undoPlan());
    click(el.placePlan, () => ctrl.togglePlanMode());
    click(el.modePlan, () => ctrl.togglePlanMode());
    click(el.mmToggle, () => {
      document.body.classList.toggle('mm-min');
      s.audio?.ui('click');
      this.layout();
    });
    click(el.dockMin, () => {
      document.body.classList.toggle('dock-collapsed');
      s.audio?.ui('click');
      requestAnimationFrame(() => this.measureDock());
    });
    // Группы 1..9: тап — выбрать (двойной — камера), долгое нажатие — назначить
    for (let n = 1; n <= 9; n++) {
      const b = document.createElement('button');
      b.className = 'gb'; b.dataset.g = n; b.innerHTML = `${n}<small></small>`;
      b.title = `Группа ${n}: нажмите — выбрать, удерживайте — назначить (Ctrl+${n})`;
      this.longPress(b, () => ctrl.recallGroup(n), () => ctrl.assignGroup(n));
      el.groups.appendChild(b);
    }
    // Отслеживаем тип последнего указателя (для кнопок ✓/✗)
    this.on(window, 'pointerdown', (e) => { this.lastPointer = e.pointerType; }, { capture: true, passive: true });
    // Блок системного меню на HUD
    this.on(el.root, 'contextmenu', (e) => e.preventDefault());
    // высота дока -> CSS-переменная и поля камеры
    if (typeof ResizeObserver !== 'undefined') {
      this.ro = new ResizeObserver(() => this.measureDock());
      this.ro.observe(el.dock);
      this._off.push(() => this.ro.disconnect());
    }
  }

  // Универсальное «нажатие / долгое нажатие» (мышь: ПКМ = долгое). Слушатели живут вместе с элементом.
  longPress(node, onTap, onLong, opts = {}) {
    let timer = 0, fired = false, active = false, sx = 0, sy = 0;
    node.addEventListener('pointerdown', (e) => {
      this.s.audio?.unlock();
      if (e.pointerType === 'mouse' && e.button === 2) { e.preventDefault(); onLong(e); return; }
      if (e.button !== 0) return;
      active = true; fired = false; sx = e.clientX; sy = e.clientY;
      clearTimeout(timer);
      timer = setTimeout(() => { if (active) { fired = true; onLong(e); } }, LONG);
    });
    node.addEventListener('pointermove', (e) => { if (active && Math.hypot(e.clientX - sx, e.clientY - sy) > 12) { active = false; clearTimeout(timer); } });
    node.addEventListener('pointerup', (e) => {
      clearTimeout(timer);
      if (active && !fired) onTap(e);
      active = false;
      opts.onEnd?.();
    });
    node.addEventListener('pointercancel', () => { clearTimeout(timer); active = false; opts.onEnd?.(); });
    node.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') { clearTimeout(timer); active = false; } });
    node.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  setBoxTool(on) {
    this.s.input.boxTool = on;
    this.el.toolBox.setAttribute('aria-pressed', on ? 'true' : 'false');
    if (on) this.toast('Рамка: проведите пальцем по экрану', 'info');
  }

  // ------------------------------------------------------------ раскладка
  layout() {
    const w = innerWidth, h = innerHeight;
    let lay = 'desktop';
    if (h > w && w < 1100) lay = 'port';
    else if (h < 560 || (w < 760)) lay = 'land';
    const b = document.body.classList;
    b.toggle('lay-desktop', lay === 'desktop'); b.toggle('lay-land', lay === 'land'); b.toggle('lay-port', lay === 'port');
    this.lay = lay;
    let side;
    if (lay === 'desktop') side = Math.max(140, Math.min(220, Math.min(w, h) * 0.26));
    else if (lay === 'land') side = Math.max(78, Math.min(116, h * 0.27));
    else side = Math.max(80, Math.min(124, w * 0.24));
    const sz = this.s.minimap.resize(Math.round(side), this.s.camera.dpr || 1);
    const st = document.documentElement.style;
    st.setProperty('--mm-w', sz.w + 'px'); st.setProperty('--mm-h', sz.h + 'px');
    this.mm = sz;
    this.measureDock();
  }
  measureDock() {
    const r = this.el.dock.getBoundingClientRect();
    const dh = Math.round(r.height);
    if (dh !== this.cache.dockH) {
      this.cache.dockH = dh;
      document.documentElement.style.setProperty('--dock-h', dh + 'px');
    }
    const cam = this.s.camera, mm = this.mm || { w: 150, h: 150 };
    if (this.s.strategicView) { cam.margin = { l: 0, t: 0, r: 0, b: 0 }; return; }
    const dockW = dh ? Math.round(r.width) + 8 : 0;
    if (this.lay === 'land') cam.margin = { l: 52, t: 0, r: dockW, b: 0 };
    else if (this.lay === 'port') cam.margin = { l: 0, t: 46, r: 0, b: dh ? dh + 8 : 0 };
    else cam.margin = { l: 0, t: 50, r: 0, b: Math.max(mm.h + 20, dh + 16) };
  }

  // ------------------------------------------------------------ каждый кадр
  frame() {
    const ctrl = this.ctrl, el = this.el;
    this.tickToasts(performance.now());
    // режим / постройка
    const pl = ctrl.placement;
    const touchy = this.lastPointer !== 'mouse';
    const nPlan = ctrl.planLog.length;
    let text = '';
    if (pl) {
      const nm = nameOf(pl.key);
      if (ctrl.planMode || nPlan) text = `План: ${nm}` + (nPlan ? ` · в очереди ${nPlan}` : '') + (touchy ? '' : ' · ЛКМ — добавить, ПКМ — готово');
      else text = `${nm}: ` + (touchy ? 'перетащите и нажмите ✓' : 'ЛКМ — поставить, Shift — в план, ПКМ — отмена');
    } else if (ctrl.mode) text = ctrl.modeText ? ctrl.modeText(touchy) : (MODE_TEXT[ctrl.mode] || '');
    if (text !== this.cache.banner) {
      this.cache.banner = text;
      el.banner.hidden = !text;
      el.bannerText.textContent = text;
      document.body.classList.toggle('mode-on', !!text);
      document.body.classList.toggle('mode-nuke', ctrl.mode === 'nuke');
      el.toolAmove.setAttribute('aria-pressed', ctrl.mode === 'amove' ? 'true' : 'false');
      const pn = ctrl.mode === 'patrol' ? (ctrl.patrolPts?.length || 0) : 0;
      el.modeUndo.hidden = !pn;
      el.modeDone.hidden = !pn;
    }
    const planSig = (pl ? 1 : 0) + ':' + (ctrl.planMode ? 1 : 0) + ':' + nPlan + ':' + touchy;
    if (planSig !== this.cache.planSig) {
      this.cache.planSig = planSig;
      const pm = ctrl.planMode ? 'true' : 'false';
      el.placePlan.setAttribute('aria-pressed', pm);
      el.modePlan.setAttribute('aria-pressed', pm);
      el.modePlan.hidden = !pl || touchy;
      el.placeUndo.hidden = !nPlan;
      el.placeNo.classList.toggle('done', nPlan > 0);
      el.placeNo.textContent = nPlan ? 'Готово' : '✕';
      el.placeNo.setAttribute('aria-label', nPlan ? 'Завершить план' : 'Отмена');
      el.placePlan.innerHTML = '+' + (nPlan ? `<span class="pcn">${nPlan}</span>` : '');
    }
    const showPlace = !!pl && touchy;
    if (showPlace !== this.cache.place) { this.cache.place = showPlace; el.place.hidden = !showPlace; }
    if (showPlace) {
      const cam = this.s.camera;
      const p = cam.toScreen(pl.x, pl.y);
      const hh = (pl.def.footprint?.[1] || 2) * 10 * cam.zoom;
      const W = innerWidth, H = innerHeight;
      const pw = el.place.offsetWidth || 132, ph = el.place.offsetHeight || 56;
      let x = p.x - pw / 2, y = p.y + hh + 14;
      let bottomLimit = H - (cam.margin.b || 0) - ph - 8;
      if (!el.banner.hidden && this.lay === 'port') bottomLimit = Math.min(bottomLimit, el.banner.getBoundingClientRect().top - ph - 8);
      if (y > bottomLimit) y = p.y - hh - ph - 14;
      x = Math.max(cam.margin.l + 6, Math.min(W - cam.margin.r - pw - 6, x));
      y = Math.max(cam.margin.t + 6, Math.min(bottomLimit, y));
      el.place.style.transform = `translate(${x | 0}px, ${y | 0}px)`;
      if (pl.valid !== this.cache.plValid) { this.cache.plValid = pl.valid; el.placeOk.disabled = !pl.valid; }
    }
  }

  // ------------------------------------------------------------ периодически
  update(now, force = false) {
    if (!force && now - this.t < 125) return;
    this.t = now;
    const game = this.game, ctrl = this.ctrl, p = game.players[ctrl.pid];
    this.updatePower(now, force);
    if (!p) { this.updateSpectator(); return; }
    ctrl.prune();
    // верхняя панель
    this.set('credits', fmtNum(p.credits), this.el.credits);
    let inc = p.income;
    if (!(inc > 0)) {
      // запасной расчёт по заработанному
      const h = this.incomeHist; h.push({ t: game.time, e: p.stats?.earned || 0 });
      while (h.length > 2 && game.time - h[0].t > 6) h.shift();
      inc = h.length > 1 && game.time > h[0].t ? (h[h.length - 1].e - h[0].e) / (game.time - h[0].t) : 0;
    }
    this.set('income', (inc >= 0 ? '+' : '') + (Math.round(inc * 10) / 10).toLocaleString('ru-RU') + '/с', this.el.income);
    const cap = game.cfg?.unitCap || 0;
    const uc = game.unitCount(ctrl.pid);
    this.set('units', cap ? `${uc}/${cap}` : String(uc), this.el.units);
    const ucls = cap && uc >= cap ? 'stat full' : cap && uc >= cap * 0.9 ? 'stat warn' : 'stat';
    if (ucls !== this.cache.ucls) { this.cache.ucls = ucls; this.el.units.parentElement.className = ucls; }
    this.set('time', fmtTime(game.time), this.el.time);
    const sp = this.s.speed;
    this.set('speed', '×' + String(sp).replace('.', ','), this.el.speed);
    if (sp !== this.cache.spcls) { this.cache.spcls = sp; this.el.speed.className = 'hb' + (sp < 1 ? ' slow' : sp > 1 ? ' fast' : ''); }
    // свободные строители (раз в ~0.5 с)
    if (!this._idleT || now - this._idleT > 500) {
      this._idleT = now;
      const n = ctrl.idleBuilders().length;
      if (n !== this.cache.idle) { this.cache.idle = n; this.el.idle.hidden = !n; this.el.idle.textContent = n; }
      // группы
      const gsig = ctrl.groups.map((g) => g.filter((id) => game.get(id)).length).join(',');
      if (gsig !== this.cache.groups) {
        this.cache.groups = gsig;
        const counts = gsig.split(',');
        let nextSet = false;
        for (const b of this.el.groups.children) {
          const n2 = +counts[+b.dataset.g];
          b.classList.toggle('has', n2 > 0);
          const next = !n2 && !nextSet;
          if (next) nextSet = true;
          b.classList.toggle('next', next);
          b.querySelector('small').textContent = n2 ? n2 : '';
        }
      }
    }
    this.renderSel();
    this.renderAct();
    if (settings.showFps) this.el.fps.hidden = false;
  }

  // ------------------------------------------------------------ полоса силы фракций (стратегический обзор)
  /** Одна линия наверху: доли сил всех живых фракций их цветами. Выбывшие пропадают с полосы. */
  updatePower(now, force) {
    const el = this.el.power;
    if (!el || !this.s.strategicView) return;
    if (!force && this._pwT && now - this._pwT < 400) return;
    this._pwT = now;
    const { list } = factionPower(this.game);
    const pw = this.pw || (this.pw = new Map()); // id -> {seg, sig}
    const me = this.ctrl.spectator ? null : this.ctrl.pid;
    const alive = new Set(list.map((r) => r.id));
    for (const [id, r] of pw) if (!alive.has(id)) { r.seg.remove(); pw.delete(id); }
    const labels = [];
    for (const r of list) {
      let row = pw.get(r.id);
      if (!row) {
        const seg = document.createElement('div');
        seg.className = 'pw-seg';
        seg.style.background = r.color;
        row = { seg, sig: '' };
        pw.set(r.id, row);
      }
      // порядок сегментов — по id игрока (цвета не «прыгают»)
      if (el.children[labels.length] !== row.seg) el.insertBefore(row.seg, el.children[labels.length] || null);
      const pct = r.share * 100;
      const txt = pct >= 1 ? Math.round(pct) + '%' : '<1%';
      const sig = pct.toFixed(1) + '|' + Math.round(r.value) + '|' + (r.id === me);
      labels.push(`${r.name} ${txt}`);
      if (sig === row.sig) continue;
      row.sig = sig;
      row.seg.style.flexGrow = String(Math.max(r.share, 0.0001));
      row.seg.textContent = pct >= 7 ? txt : '';
      row.seg.classList.toggle('me', r.id === me);
      row.seg.title = `${r.name}: ${txt} силы (${fmtNum(r.value)})\n`
        + `Здания: ${fmtNum(r.buildings)} · Армия: ${fmtNum(r.army)}\n`
        + `Запас: ${fmtNum(r.credits)} · Доход: +${Math.round(r.income)}/с ×${INCOME_WEIGHT} = ${fmtNum(r.income * INCOME_WEIGHT)}`;
    }
    const aria = 'Сила фракций: ' + labels.join(', ');
    if (aria !== this.cache.pwAria) { this.cache.pwAria = aria; el.setAttribute('aria-label', aria); }
  }

  // ------------------------------------------------------------ наблюдение (битва ИИ)
  updateSpectator() {
    const game = this.game, ctrl = this.ctrl, el = this.el;
    ctrl.prune();
    this.set('time', fmtTime(game.time), this.el.time);
    const sp = this.s.speed;
    this.set('speed', '×' + String(sp).replace('.', ','), this.el.speed);
    if (sp !== this.cache.spcls) { this.cache.spcls = sp; this.el.speed.className = 'hb' + (sp < 1 ? ' slow' : sp > 1 ? ' fast' : ''); }
    if (!this.spec) {
      el.spec.hidden = false;
      el.spec.innerHTML = '';
      const all = document.createElement('button');
      all.className = 'sp-all';
      all.textContent = 'Всё поле';
      all.title = 'Смотреть без тумана войны';
      all.addEventListener('click', () => this.s.setView(null));
      el.spec.appendChild(all);
      const rows = game.players.map((pl) => {
        const b = document.createElement('button');
        b.className = 'sp-row';
        b.title = `Смотреть глазами: ${pl.name}`;
        b.innerHTML = `<i style="background:${pl.color?.main || '#888'}"></i><span class="nm"></span><span class="v"></span><span class="sub"><span>армия <b class="a"></b></span><span>юн. <b class="u"></b></span><span>+<b class="inc"></b>/с</span></span>`;
        b.querySelector('.nm').textContent = pl.name;
        b.addEventListener('click', () => this.s.setView(this.s.viewPid === pl.id ? null : pl.id));
        el.spec.appendChild(b);
        return { pl, b, v: b.querySelector('.v'), a: b.querySelector('.a'), u: b.querySelector('.u'), inc: b.querySelector('.inc'), sig: '' };
      });
      this.spec = { all, rows };
    }
    if (!this._specT || performance.now() - this._specT > 400) {
      this._specT = performance.now();
      const army = new Map(), units = new Map();
      for (const e of game.list) {
        if (e.dead || e.def?.isBuilding) continue;
        units.set(e.owner, (units.get(e.owner) || 0) + 1);
        if (!e.def.canBuild && e.def.weapons?.length) army.set(e.owner, (army.get(e.owner) || 0) + (e.def.cost || 0));
      }
      for (const r of this.spec.rows) {
        const pl = r.pl;
        const sig = [Math.floor(pl.credits), army.get(pl.id) || 0, units.get(pl.id) || 0, Math.round(pl.income || 0), pl.defeated, this.s.viewPid === pl.id].join('|');
        if (sig === r.sig) continue;
        r.sig = sig;
        r.v.textContent = fmtNum(pl.credits) + ' кр.';
        r.a.textContent = fmtNum(army.get(pl.id) || 0);
        r.u.textContent = String(units.get(pl.id) || 0);
        r.inc.textContent = String(Math.round(pl.income || 0));
        r.b.classList.toggle('dead', !!pl.defeated);
        r.b.classList.toggle('on', this.s.viewPid === pl.id);
      }
      this.spec.all.classList.toggle('on', this.s.viewPid == null);
    }
    this.renderSel();
    this.renderAct();
  }

  set(key, val, node) {
    if (this.cache[key] === val) return;
    this.cache[key] = val;
    node.textContent = val;
  }

  // ------------------------------------------------------------ панель выделения
  renderSel() {
    const ctrl = this.ctrl, game = this.game, el = this.el;
    const ents = ctrl.entities();
    const own = ents.filter((e) => e.owner === ctrl.pid);
    let sig;
    if (!ents.length) sig = 'none';
    else if (ents.length === 1) sig = 'one:' + ents[0].id + ':' + ents[0].type;
    else {
      const m = new Map();
      for (const e of ents) m.set(e.type, (m.get(e.type) || 0) + 1);
      sig = 'multi:' + [...m].map(([k, v]) => k + v).join(',');
    }
    if (sig !== this.selSig) {
      this.selSig = sig;
      el.sel.classList.toggle('empty', !ents.length);
      const none = !ents.length;
      if (none !== document.body.classList.contains('no-sel')) {
        document.body.classList.toggle('no-sel', none);
        requestAnimationFrame(() => this.measureDock());
      }
      if (!ents.length) {
        el.sel.innerHTML = '';
        this.selDyn = null;
      } else if (ents.length === 1) this.buildSingle(ents[0]);
      else this.buildMulti(ents);
    }
    // динамика
    const d = this.selDyn;
    if (!d) return;
    if (d.kind === 'one') {
      const e = game.get(d.id);
      if (!e) return;
      const mh = maxHp(e), hp = Math.max(0, e.hp) / mh;
      const hk = Math.round(hp * 200);
      if (hk !== d.hk) {
        d.hk = hk;
        d.bar.style.setProperty('--p', hp.toFixed(3));
        d.barWrap.className = 'hpbar' + (hp < 0.3 ? ' low' : hp < 0.6 ? ' mid' : '');
        d.hpt.textContent = `${Math.ceil(Math.max(0, e.hp))} / ${mh}`;
      }
      let status = '';
      if ((e.built ?? 1) < 1) status = `Строится ${Math.floor(e.built * 100)}%`;
      else if (e.upgrading) status = `Улучшение ${Math.floor((e.upgrading.progress ?? e.upgradeProgress ?? 0) * 100)}%`;
      else if (e.stalled && e.owner === ctrl.pid) status = 'Ожидание: кредиты или лимит';
      else if (e.cargo?.length) status = `Груз: ${e.cargo.length}/${e.def.transport?.capacity || '?'}`;
      else if (e.def?.ammoCap) status = (e.def.launcher === 'nuke' ? 'Ракет: ' : 'Перехватчиков: ') + `${e.ammo || 0}/${e.def.ammoCap}`;
      else if (e.kills) status = `Уничтожено: ${e.kills}`;
      else if (e.def?.income) status = `+${e.def.income} кр./с`;
      if (status !== d.status) { d.status = status; d.st.textContent = status; }
      if (d.q && e.owner === ctrl.pid) this.updateQueue(d, e);
    } else if (d.kind === 'multi') {
      for (const c of d.chips) {
        let sum = 0, mx = 0;
        for (const id of c.ids) { const e = game.get(id); if (e) { sum += Math.max(0, e.hp); mx += maxHp(e); } }
        const v = mx ? (sum / mx).toFixed(2) : '0';
        if (v !== c.v) { c.v = v; c.bar.style.setProperty('--p', v); }
      }
    }
  }

  buildSingle(e) {
    const ctrl = this.ctrl, el = this.el;
    const def = e.def || {};
    const own = e.owner === ctrl.pid;
    const enemy = this.game.areEnemies(ctrl.pid, e.owner);
    const ci = this.game.players[e.owner]?.colorIndex ?? 0;
    const w = weaponChips(def);
    el.sel.innerHTML = `
      <div class="sel-top"><span>${own ? 'Выделено' : ctrl.spectator ? '' : enemy ? 'Противник' : 'Союзник'}</span><button class="x" data-x aria-label="Снять выделение">✕</button></div>
      <div class="sel-one">
        <img class="big" src="${iconURL(e.type, ci, 64)}" alt="">
        <div>
          <div class="sel-name">${esc(def.name || e.type)} ${def.tier ? `<span class="tierb">T${def.tier}</span>` : ''}${ctrl.spectator ? `<span class="owner"><i style="background:${this.game.players[e.owner]?.color?.main || '#888'}"></i>${esc(this.game.players[e.owner]?.name || '')}</span>` : enemy ? '<span class="enemy">враг</span>' : ''}</div>
          <div class="sel-desc">${esc(def.desc || '')}</div>
          <div class="hpbar"><i></i></div>
          <div class="hptext"><span class="hpt"></span><span class="st"></span></div>
          ${w.length ? `<div class="wlist">${w.map((x) => `<span class="wchip">${esc(x.name)} · <b>${x.dps}</b> урон/с · ${x.range} м${x.targets ? ' · ' + esc(x.targets) : ''}</span>`).join('')}</div>` : ''}
          ${own && isFactory(e) ? '<div class="qrow"></div>' : ''}
        </div>
      </div>`;
    const d = { kind: 'one', id: e.id, hk: -1, status: null };
    d.barWrap = el.sel.querySelector('.hpbar'); d.bar = d.barWrap.firstElementChild;
    d.hpt = el.sel.querySelector('.hpt'); d.st = el.sel.querySelector('.st');
    d.q = el.sel.querySelector('.qrow'); d.qsig = '';
    el.sel.querySelector('[data-x]').addEventListener('click', () => { ctrl.clear(); this.s.audio?.ui('click'); });
    this.selDyn = d;
  }

  updateQueue(d, f) {
    const q = f.queue || [];
    // группируем подряд идущие одинаковые
    const groups = [];
    for (const it of q) {
      const last = groups[groups.length - 1];
      if (last && last.type === it.type) last.n++; else groups.push({ type: it.type, n: 1, first: it });
    }
    const sig = groups.map((g) => g.type + g.n).join(',');
    const ci = this.game.players[f.owner]?.colorIndex ?? 0;
    if (sig !== d.qsig) {
      d.qsig = sig;
      d.q.innerHTML = groups.map((g, i) => `<button class="qi" data-k="${esc(g.type)}" title="${esc(nameOf(g.type))} — нажмите, чтобы отменить"><img src="${iconURL(g.type, ci, 64)}" alt=""><span class="cnt">${g.n > 1 ? g.n : ''}</span>${i === 0 ? '<i class="prog"></i>' : ''}</button>`).join('');
      d.qp = d.q.querySelector('.prog');
      for (const b of d.q.children) b.addEventListener('click', () => {
        const ok = this.ctrl.issue({ type: 'produce', id: f.id, unit: b.dataset.k, count: -1 });
        this.ctrl.feedback(ok, 'cancel');
      });
    }
    if (d.qp && q[0]) {
      const v = (q[0].progress || 0).toFixed(3);
      if (v !== d.qv) { d.qv = v; d.qp.style.setProperty('--p', v); }
    }
  }

  buildMulti(ents) {
    const ctrl = this.ctrl, el = this.el;
    const m = new Map();
    for (const e of ents) { if (!m.has(e.type)) m.set(e.type, []); m.get(e.type).push(e.id); }
    const own = ents[0].owner === ctrl.pid;
    const ci = this.game.players[ents[0].owner]?.colorIndex ?? 0;
    el.sel.innerHTML = `<div class="sel-top"><span>${own ? 'Выделено' : 'Цели'}: ${ents.length}</span><button class="x" data-x aria-label="Снять выделение">✕</button></div><div class="sel-multi"></div>`;
    const wrap = el.sel.querySelector('.sel-multi');
    const chips = [];
    for (const [type, ids] of m) {
      const b = document.createElement('button');
      b.className = 'chip';
      b.title = `${nameOf(type)} — нажмите: только эти, удерживайте: убрать`;
      b.innerHTML = `<img src="${iconURL(type, ci, 64)}" alt="">×${ids.length}<span class="chp"><i></i></span>`;
      this.longPress(b, () => { ctrl.select(ids); this.s.audio?.ui('select'); },
        () => { for (const id of ids) ctrl.selection.delete(id); ctrl.changed(); vibrate(15); });
      wrap.appendChild(b);
      chips.push({ ids, bar: b.querySelector('.chp i'), v: '' });
    }
    el.sel.querySelector('[data-x]').addEventListener('click', () => { ctrl.clear(); this.s.audio?.ui('click'); });
    this.selDyn = { kind: 'multi', chips };
  }

  // ------------------------------------------------------------ панель действий
  renderAct() {
    const ctrl = this.ctrl, game = this.game, el = this.el;
    const own = ctrl.own();
    const mobile = own.filter(isMobile);
    const builders = mobile.filter(isBuilder);
    const facs = own.filter((e) => isFactory(e) && (e.built ?? 1) >= 1);
    const blds = own.filter((e) => e.def?.isBuilding);

    // --- что показываем в сетке
    let gridKind = null, keys = [];
    if (builders.length) {
      gridKind = 'build';
      const set = new Set();
      for (const b of builders) for (const k of b.def.constructs || []) if (UNITS[k]) set.add(k);
      keys = [...set];
    } else if (facs.length) {
      gridKind = 'prod';
      const ftype = facs[0].type;
      this.prodType = ftype;
      keys = (facs[0].def.builds || []).filter((k) => UNITS[k]);
    }
    // вкладки строительства
    let tabsSig = '';
    let shown = keys;
    if (gridKind === 'build') {
      const counts = {};
      for (const t of BUILD_TABS) counts[t.id] = 0;
      for (const k of keys) counts[buildTab(k)]++;
      if (!counts[this.tab]) this.tab = BUILD_TABS.find((t) => counts[t.id])?.id || 'eco';
      shown = keys.filter((k) => buildTab(k) === this.tab);
      tabsSig = BUILD_TABS.map((t) => t.id + counts[t.id]).join(',') + '|' + this.tab;
      this.tabCounts = counts;
    }
    // --- команды
    const cmds = [];
    if (mobile.length) {
      cmds.push('stop', 'amove', 'patrol', 'guard');
      if (own.some((e) => e.cargo?.length)) cmds.push('unload');
    }
    const silos = own.filter((e) => e.def?.launcher === 'nuke' && (e.built ?? 1) >= 1);
    if (silos.length) cmds.push('nuke');
    if (facs.length) cmds.push('repeat', 'rally');
    if (blds.length && blds.some((e) => e.def?.upgradeTo && UNITS[e.def.upgradeTo])) cmds.push('upgrade');
    if (blds.length === 1 && own.length === 1 && !blds[0].def?.isHQ) cmds.push('sell');

    const avail = shown.map((k) => (gridKind === 'build' ? canConstruct(game, ctrl.pid, k) : canProduce(game, facs[0], k)) ? 1 : 0).join('');
    const ammoSig = silos.reduce((a, s) => a + (s.ammo || 0), 0);
    const sig = [gridKind, this.prodType, shown.join(','), tabsSig, cmds.join(','), avail, ammoSig].join('|');
    if (sig !== this.actSig) {
      this.actSig = sig;
      this.buildCmds(cmds, facs);
      this.buildTabs(gridKind === 'build' ? tabsSig : '');
      this.buildGrid(gridKind, shown, avail, facs);
      el.act.classList.toggle('empty', !cmds.length && !shown.length && gridKind !== 'build');
    }
    // --- динамика сетки
    const p = game.players[ctrl.pid];
    for (const [k, b] of this.btns) {
      const def = UNITS[k];
      const poor = (def?.cost || 0) > p.credits;
      if (poor !== b.poor) { b.poor = poor; b.el.classList.toggle('poor', poor); }
      if (gridKind === 'prod') {
        let n = 0, prog = 0;
        for (const f of facs) {
          if (f.type !== this.prodType) continue;
          for (const q of f.queue || []) if (q.type === k) n++;
          if (f.queue?.[0]?.type === k) prog = Math.max(prog, f.queue[0].progress || 0);
        }
        const ns = n ? String(n) : '';
        if (ns !== b.n) { b.n = ns; b.cnt.textContent = ns; }
        const pv = prog.toFixed(2);
        if (pv !== b.p) { b.p = pv; b.prog.style.setProperty('--p', pv); }
      }
      if (gridKind === 'build') {
        const armed = ctrl.placement?.key === k;
        if (armed !== b.armed) { b.armed = armed; b.el.classList.toggle('armed', armed); }
      }
    }
    // динамика команд
    if (this.cmdEls) {
      const rep = facs.length ? !!facs[0].repeat : false;
      this.cmdEls.repeat?.classList.toggle('on', rep);
      this.cmdEls.amove?.classList.toggle('on', ctrl.mode === 'amove');
      this.cmdEls.patrol?.classList.toggle('on', ctrl.mode === 'patrol');
      this.cmdEls.guard?.classList.toggle('on', ctrl.mode === 'guard');
      this.cmdEls.rally?.classList.toggle('on', ctrl.mode === 'rally');
      this.cmdEls.unload?.classList.toggle('on', ctrl.mode === 'unload');
      this.cmdEls.nuke?.classList.toggle('on', ctrl.mode === 'nuke');
      this.cmdEls.sell?.classList.toggle('arm', performance.now() - ctrl.sellArmed < 2500);
    }
  }

  buildCmds(cmds, facs) {
    const ctrl = this.ctrl, el = this.el;
    const DEF = {
      stop: ['Стоп', 'S', () => ctrl.stop()],
      amove: ['Атака', 'A', () => ctrl.setMode('amove')],
      patrol: ['Патруль', 'P', () => ctrl.setMode('patrol')],
      guard: ['Охрана', 'G', () => ctrl.setMode('guard')],
      unload: ['Высадить', '', () => ctrl.setMode('unload')],
      repeat: ['Повтор', '', () => ctrl.toggleRepeat()],
      rally: ['Сбор', '', () => ctrl.setMode('rally')],
      upgrade: ['Улучшить', '', () => ctrl.upgrade()],
      sell: ['Продать', 'Del', () => ctrl.sell()],
      nuke: ['Пуск', 'N', () => ctrl.setMode('nuke')],
    };
    el.cmd.innerHTML = '';
    this.cmdEls = {};
    for (const c of cmds) {
      const [label, key, fn] = DEF[c];
      const b = document.createElement('button');
      b.className = 'cb' + (c === 'sell' ? ' danger' : '') + (c === 'upgrade' ? ' upg' : '') + (c === 'nuke' ? ' nuke' : '');
      let extra = '';
      if (c === 'nuke') {
        const n = ctrl.nukeSilos().reduce((a, s) => a + (s.ammo || 0), 0);
        b.title = `Ядерный удар по любой точке карты (N) · ракет готово: ${n}`;
        b.innerHTML = `${ICONS.nuke}<span>Пуск</span><span class="k">${n}</span>`;
        b.disabled = !n;
        b.addEventListener('click', (e) => { e.preventDefault(); this.s.audio?.unlock(); fn(); });
        el.cmd.appendChild(b);
        this.cmdEls[c] = b;
        continue;
      }
      if (c === 'upgrade') {
        const e = ctrl.own().find((x) => x.def?.upgradeTo);
        const to = UNITS[e?.def?.upgradeTo];
        const cost = e?.def?.upgradeCost ?? (to ? Math.max(0, (to.cost || 0) - (e.def.cost || 0)) : 0);
        b.title = `Улучшить до «${to?.name || ''}» — ${fmtNum(cost)} кр.`;
        extra = cost ? ` <span class="k">${fmtNum(cost)}</span>` : '';
      } else b.title = label + (key ? ` (${key})` : '');
      b.innerHTML = `${ICONS[c] || ''}<span>${label}</span>${key ? `<span class="k">${key}</span>` : ''}${extra}`;
      if (c === 'unload') this.longPress(b, () => fn(), () => ctrl.unloadHere());
      else b.addEventListener('click', (e) => { e.preventDefault(); this.s.audio?.unlock(); fn(); });
      el.cmd.appendChild(b);
      this.cmdEls[c] = b;
    }
  }

  buildTabs(tabsSig) {
    const el = this.el;
    el.tabs.innerHTML = '';
    if (!tabsSig) return;
    for (const t of BUILD_TABS) {
      const b = document.createElement('button');
      b.className = 'bt' + (t.id === this.tab ? ' active' : '');
      b.dataset.count = this.tabCounts[t.id];
      b.innerHTML = `<span class="bt-l">${t.name}</span><span class="bt-s">${t.short || t.name}</span>`;
      b.title = t.name;
      b.addEventListener('click', () => { this.tab = t.id; this.s.audio?.ui('click'); this.update(performance.now(), true); });
      el.tabs.appendChild(b);
    }
  }

  buildGrid(kind, keys, avail, facs) {
    const el = this.el, ctrl = this.ctrl;
    el.grid.innerHTML = '';
    this.btns.clear();
    if (!kind) return;
    const ci = this.game.players[ctrl.pid]?.colorIndex ?? 0;
    keys.forEach((k, i) => {
      const def = UNITS[k];
      const ok = avail[i] === '1';
      const b = document.createElement('button');
      b.className = 'ub' + (ok ? '' : ' off');
      b.innerHTML = `<i class="prog"></i><img src="${iconURL(k, ci, 64)}" alt="">${def.tier > 1 ? `<span class="tier">T${def.tier}</span>` : ''}<span class="cost">${fmtNum(def.cost)}</span><span class="cnt"></span>`;
      b.setAttribute('aria-label', def.name || k);
      const rec = { el: b, cnt: b.querySelector('.cnt'), prog: b.querySelector('.prog'), n: '', p: '', poor: null, armed: null };
      this.btns.set(k, rec);
      const tipHtml = () => this.tipHtml(k, kind, ok);
      if (kind === 'prod') {
        this.longPress(b, (e) => {
          if (!ok) { this.showTip(tipHtml(), b, 1800); this.s.audio?.ui('error'); return; }
          ctrl.produce(k, e.shiftKey ? 5 : 1);
          if (e.pointerType !== 'mouse') this.showTip(tipHtml(), b, 1100);
        }, () => { if (ok) ctrl.cancelProduce(k); });
      } else {
        this.longPress(b, (e) => {
          if (!ok) { this.showTip(tipHtml(), b, 1800); this.s.audio?.ui('error'); return; }
          if (ctrl.placement?.key === k) { ctrl.cancelPlacement(); return; }
          ctrl.startPlacement(k);
          if (e.pointerType !== 'mouse') this.showTip(tipHtml(), b, 1300);
        }, () => { this.showTip(tipHtml(), b, 0); vibrate(10); }, { onEnd: () => { if (this.tipSticky) this.hideTip(); } });
      }
      b.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') this.showTip(tipHtml(), b, 0, true); });
      b.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') this.hideTip(); });
      el.grid.appendChild(b);
    });
  }

  tipHtml(k, kind, ok) {
    const d = UNITS[k] || {};
    const req = ok ? '' : (requiresText(k) || 'Недоступно');
    const parts = [`<b>${esc(d.name || k)}</b>${d.tier ? ` <span class="td">T${d.tier}</span>` : ''}`,
      `<span class="tc">${fmtNum(d.cost)} кр.</span>${d.buildTime ? ` <span class="td">· ${Math.round(d.buildTime)} с</span>` : ''}${d.hp ? ` <span class="td">· ${d.hp} HP</span>` : ''}`];
    if (d.desc) parts.push(`<span class="td">${esc(d.desc)}</span>`);
    if (req) parts.push(`<span class="tr">${esc(req)}</span>`);
    if (ok && kind === 'prod') parts.push(`<span class="td">${document.body.classList.contains('touch') ? 'Удерживайте — отменить' : 'Shift — ×5, ПКМ — отменить'}</span>`);
    return parts.join('<br>');
  }

  showTip(html, anchor, ms = 0, hover = false) {
    const tip = this.el.tip;
    tip.innerHTML = html;
    tip.hidden = false;
    this.tipSticky = !ms && !hover;
    const r = anchor.getBoundingClientRect();
    const tw = 280;
    let x = r.left + r.width / 2 - tw / 2;
    x = Math.max(8, Math.min(innerWidth - tw - 8, x));
    let y = r.top - 8;
    tip.style.left = x + 'px';
    tip.style.width = tw + 'px';
    tip.style.top = 'auto';
    tip.style.bottom = (innerHeight - y) + 'px';
    if (this.lay === 'land' && r.left > innerWidth / 2) { // боковая панель — подсказка слева
      tip.style.left = Math.max(8, r.left - tw - 10) + 'px';
      tip.style.bottom = 'auto';
      tip.style.top = Math.max(8, Math.min(innerHeight - 150, r.top)) + 'px';
    }
    clearTimeout(this.tipTimer);
    if (ms) this.tipTimer = setTimeout(() => this.hideTip(), ms);
  }
  hideTip() { clearTimeout(this.tipTimer); this.el.tip.hidden = true; this.tipSticky = false; }

  // ------------------------------------------------------------ уведомления
  // Компактная лента: не больше 2–4 штук, повторы склеиваются в «×N», срок жизни считается в кадре
  // (без отдельных setTimeout — ни одно уведомление не «залипает»). Тап — к месту события и скрыть.
  toast(text, kind = 'info', pos = null) {
    if (!text) return;
    const now = performance.now();
    const life = TOAST_LIFE[kind] || TOAST_LIFE.info;
    const key = kind + '|' + text;
    const ex = this.toastMap.get(key);
    if (ex && !ex.leaving && ex.node.isConnected) {
      ex.n++; ex.until = now + life;
      if (pos) ex.pos = pos;
      ex.cnt.textContent = '×' + ex.n;
      ex.node.classList.remove('bump'); void ex.node.offsetWidth; ex.node.classList.add('bump');
      return;
    }
    const node = document.createElement('div');
    node.className = 'toast ' + kind + (pos ? ' has-pos' : '');
    const tx = document.createElement('span'); tx.className = 'tx'; tx.textContent = text;
    const cnt = document.createElement('b'); cnt.className = 'tn';
    node.append(tx, cnt);
    const rec = { key, node, cnt, n: 1, until: now + life, pos, kind, leaving: false, removeAt: 0 };
    node.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      if (rec.pos) this.s.camera.flyTo(rec.pos.x, rec.pos.y);
      this.dropToast(rec);
    });
    this.el.toasts.appendChild(node);
    this.toastMap.set(key, rec);
    this.toastList.push(rec);
    // лимит видимых: сначала уходят самые старые не-боевые
    const max = this.lay === 'desktop' ? 4 : 2;
    let live = this.toastList.filter((r) => !r.leaving);
    while (live.length > max) {
      const victim = live.find((r) => r.kind !== 'attack' && r !== rec) || live[0];
      this.dropToast(victim, true);
      live = this.toastList.filter((r) => !r.leaving);
    }
  }
  dropToast(rec, fast = false) {
    if (!rec || rec.leaving) return;
    rec.leaving = true;
    if (this.toastMap.get(rec.key) === rec) this.toastMap.delete(rec.key);
    rec.node.classList.add('out');
    rec.removeAt = performance.now() + (fast ? 120 : 340);
  }
  tickToasts(now) {
    const L = this.toastList;
    if (!L.length) return;
    for (let i = L.length - 1; i >= 0; i--) {
      const r = L[i];
      if (!r.leaving && now > r.until) this.dropToast(r);
      if (r.leaving && now >= r.removeAt) { r.node.remove(); L.splice(i, 1); }
    }
  }

  // визуальный отклик долгого нажатия
  pulseAt(x, y) {
    const d = document.createElement('div');
    d.className = 'lp-pulse';
    d.style.left = x + 'px'; d.style.top = y + 'px';
    document.body.appendChild(d);
    setTimeout(() => d.remove(), 520);
  }

  setFps(fps, q) {
    const v = `${Math.round(fps)} FPS · ${q}`;
    this.set('fps', v, this.el.fps);
  }
}
