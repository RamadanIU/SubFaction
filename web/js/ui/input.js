// Ввод: Pointer Events (мышь, сенсор, перо) + клавиатура.
// Сенсор: тап — выделить/приказ; палец — прокрутка с инерцией; два пальца — масштаб+прокрутка;
// долгое нажатие + ведение — рамка; двойной тап — все такие на экране.
import { settings, vibrate } from './settings.js';
import { isMobile } from './unitInfo.js';

const TAP_SLOP = 10;        // px — движение, после которого это уже не тап
const LONG_PRESS = 430;     // мс
const DBL_TIME = 330;       // мс
const MOUSE_DRAG = 5;

export class Input {
  constructor(session) {
    this.s = session;
    this.canvas = session.canvas;
    this.cam = session.camera;
    this.ctrl = session.ctrl;
    this.pointers = new Map();     // pointerId -> {x, y}
    this.g = null;                 // текущий жест
    this.keys = new Set();
    this.mouse = { x: -1, y: -1, inWindow: false, overCanvas: false };
    this.box = null;               // рамка в экранных координатах
    this.boxTool = false;          // кнопка «Рамка» на панели
    this.lastTap = { t: 0, x: 0, y: 0, id: null };
    this.lastClick = { t: 0, x: 0, y: 0, id: null };
    this.hoverId = null;
    this._hoverT = 0;
    this._off = [];
  }

  on(target, evt, fn, opts) { target.addEventListener(evt, fn, opts); this._off.push(() => target.removeEventListener(evt, fn, opts)); }

  attach() {
    const c = this.canvas;
    const np = { passive: false };
    this.on(c, 'pointerdown', (e) => this.down(e), np);
    this.on(c, 'pointermove', (e) => this.move(e), np);
    this.on(c, 'pointerup', (e) => this.up(e, false), np);
    this.on(c, 'pointercancel', (e) => this.up(e, true), np);
    this.on(c, 'lostpointercapture', (e) => { if (this.pointers.has(e.pointerId)) this.up(e, true); });
    this.on(c, 'wheel', (e) => this.wheel(e), np);
    this.on(c, 'contextmenu', (e) => e.preventDefault(), np);
    this.on(c, 'pointerenter', (e) => { if (e.pointerType === 'mouse') this.mouse.overCanvas = true; });
    this.on(c, 'pointerleave', (e) => { if (e.pointerType === 'mouse') { this.mouse.overCanvas = false; this.hoverId = null; } });
    this.on(window, 'pointermove', (e) => { if (e.pointerType === 'mouse') { this.mouse.x = e.clientX; this.mouse.y = e.clientY; this.mouse.inWindow = true; } }, { passive: true });
    this.on(document.documentElement, 'mouseleave', () => { this.mouse.inWindow = false; });
    this.on(window, 'blur', () => { this.keys.clear(); this.mouse.inWindow = false; });
    this.on(window, 'keydown', (e) => this.keydown(e));
    this.on(window, 'keyup', (e) => this.keys.delete(e.code));
    // Блокировка системных жестов (iOS Safari)
    this.on(document, 'gesturestart', (e) => e.preventDefault(), np);
    this.on(document, 'dblclick', (e) => e.preventDefault(), np);
  }
  detach() { for (const f of this._off) f(); this._off = []; clearTimeout(this.g?.timer); }

  // ---------------------------------------------------------------- pointer
  // canvas занимает весь экран с (0,0) — без getBoundingClientRect (никаких принудительных layout)
  local(e) { return { x: e.clientX, y: e.clientY }; }

  down(e) {
    e.preventDefault();
    this.s.audio?.unlock();
    try { this.canvas.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    const p = this.local(e);
    if (e.pointerType === 'mouse') return this.mouseDown(e, p);

    this.pointers.set(e.pointerId, { x: p.x, y: p.y });
    if (this.pointers.size === 1) {
      this.cam.stopMotion();
      const g = { kind: 'pending', id: e.pointerId, sx: p.x, sy: p.y, lx: p.x, ly: p.y, t0: performance.now(), samples: [{ x: p.x, y: p.y, t: performance.now() }] };
      this.g = g;
      const pl = this.ctrl.placement;
      if (pl) {
        const gs = this.cam.toScreen(pl.x, pl.y);
        const fw = (pl.def.footprint?.[0] || 2) * 20 * this.cam.zoom;
        if (Math.hypot(gs.x - p.x, gs.y - p.y) < Math.max(56, fw * 0.75)) {
          g.kind = 'ghost'; g.ox = gs.x - p.x; g.oy = gs.y - p.y;
        }
      } else if (this.boxTool) {
        g.kind = 'box';
        this.box = { x0: p.x, y0: p.y, x1: p.x, y1: p.y };
      } else {
        g.timer = setTimeout(() => this.longPress(g), LONG_PRESS);
      }
    } else if (this.pointers.size === 2) {
      if (this.g) clearTimeout(this.g.timer);
      this.box = null;
      const [a, b] = [...this.pointers.values()];
      this.g = { kind: 'pinch', d: Math.hypot(a.x - b.x, a.y - b.y) || 1, cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 };
      this.cam.stopMotion();
    }
  }

  move(e) {
    const p = this.local(e);
    if (e.pointerType === 'mouse') return this.mouseMove(e, p);
    e.preventDefault();
    const pt = this.pointers.get(e.pointerId);
    if (!pt) return;
    pt.x = p.x; pt.y = p.y;
    const g = this.g;
    if (!g) return;
    if (g.kind === 'pinch') {
      if (this.pointers.size < 2) return;
      const [a, b] = [...this.pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y) || 1;
      const cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2;
      this.cam.setZoomAt(this.cam.zoom * (d / g.d), cx, cy);
      this.cam.panBy(g.cx - cx, g.cy - cy);
      g.d = d; g.cx = cx; g.cy = cy;
      return;
    }
    if (e.pointerId !== g.id) return;
    const moved = Math.hypot(p.x - g.sx, p.y - g.sy);
    if (g.kind === 'pending' && moved > TAP_SLOP) { clearTimeout(g.timer); g.kind = 'pan'; g.lx = p.x; g.ly = p.y; }
    if (g.kind === 'lp' && moved > TAP_SLOP) { g.kind = 'box'; this.box = { x0: g.sx, y0: g.sy, x1: p.x, y1: p.y }; }
    if (g.kind === 'pan') {
      this.cam.panBy(g.lx - p.x, g.ly - p.y);
      g.lx = p.x; g.ly = p.y;
      const now = performance.now();
      g.samples.push({ x: p.x, y: p.y, t: now });
      while (g.samples.length > 2 && now - g.samples[0].t > 90) g.samples.shift();
    } else if (g.kind === 'box') {
      this.box.x1 = p.x; this.box.y1 = p.y;
    } else if (g.kind === 'ghost') {
      const w = this.cam.toWorld(p.x + g.ox, p.y + g.oy);
      this.ctrl.updatePlacement(w.x, w.y);
    }
  }

  up(e, cancelled) {
    const p = this.local(e);
    if (e.pointerType === 'mouse') return this.mouseUp(e, p, cancelled);
    if (!this.pointers.has(e.pointerId)) return;
    this.pointers.delete(e.pointerId);
    const g = this.g;
    if (!g) return;
    if (g.kind === 'pinch') {
      if (this.pointers.size === 1) {
        // оставшийся палец продолжает прокрутку
        const [id, pt] = [...this.pointers.entries()][0];
        this.g = { kind: 'pan', id, sx: pt.x, sy: pt.y, lx: pt.x, ly: pt.y, t0: performance.now(), samples: [{ x: pt.x, y: pt.y, t: performance.now() }] };
      } else if (!this.pointers.size) this.g = null;
      return;
    }
    if (e.pointerId !== g.id) return;
    clearTimeout(g.timer);
    this.g = null;
    if (cancelled) { this.box = null; return; }
    if (g.kind === 'pending') this.tap(p.x, p.y);
    else if (g.kind === 'pan') {
      if (settings.inertia && g.samples.length >= 2) {
        const a = g.samples[0], b = g.samples[g.samples.length - 1];
        const dt = Math.max(16, b.t - a.t) / 1000;
        if (performance.now() - b.t < 80) this.cam.fling((b.x - a.x) / dt, (b.y - a.y) / dt);
      }
    } else if (g.kind === 'box') {
      const b = this.box; this.box = null;
      if (b && Math.hypot(b.x1 - b.x0, b.y1 - b.y0) > 12) {
        const n = this.ctrl.boxSelect(this.cam.toWorld(b.x0, b.y0), this.cam.toWorld(b.x1, b.y1), false);
        if (n) { this.s.audio?.ui('select'); vibrate(10); }
      }
      if (this.boxTool) this.s.hud?.setBoxTool(false);
    } else if (g.kind === 'lp') {
      // долгое нажатие без движения — добавить/убрать юнит из выделения
      const w = this.cam.toWorld(g.sx, g.sy);
      const t = this.ctrl.pick(w.x, w.y, 22);
      if (t && t.owner === this.ctrl.pid) { this.ctrl.toggle(t.id); this.s.audio?.ui('select'); }
      else if (t) this.ctrl.select([t.id]);
    }
  }

  longPress(g) {
    if (this.g !== g || g.kind !== 'pending') return;
    g.kind = 'lp';
    vibrate(18);
    this.s.hud?.pulseAt(g.sx, g.sy);
  }

  // Тап пальцем
  tap(sx, sy) {
    const ctrl = this.ctrl;
    const w = this.cam.toWorld(sx, sy);
    if (ctrl.placement) { ctrl.updatePlacement(w.x, w.y); return; }
    const target = ctrl.pick(w.x, w.y, 22);
    if (ctrl.mode) { ctrl.applyMode(w.x, w.y, target); return; }
    const now = performance.now();
    const dbl = now - this.lastTap.t < DBL_TIME && Math.hypot(sx - this.lastTap.x, sy - this.lastTap.y) < 36;
    const prev = this.lastTap;
    this.lastTap = { t: now, x: sx, y: sy, id: target?.id ?? null };
    if (dbl && target && prev.id === target.id && target.owner === ctrl.pid) {
      ctrl.selectSameType(target); this.s.audio?.ui('select'); this.lastTap.t = 0; return;
    }
    const own = ctrl.own();
    if (target) {
      if (target.owner === ctrl.pid) {
        if (ctrl.ownTargetAction(target)) { ctrl.contextOrder(w.x, w.y, target); return; }
        ctrl.select([target.id]); this.s.audio?.ui('select'); vibrate(6); return;
      }
      if (this.s.game.areEnemies(ctrl.pid, target.owner) && own.length && own.some((e) => e.def?.weapons?.length || isMobile(e))) {
        ctrl.contextOrder(w.x, w.y, target); return;
      }
      ctrl.select([target.id]); this.s.audio?.ui('select'); return;
    }
    if (own.some(isMobile)) { ctrl.contextOrder(w.x, w.y, null); return; }
    // стратегический обзор: тап по пустому месту без выделения — приблизить туда
    if (this.s.strategicView && !ctrl.selection.size) { this.s.zoomInAt(w.x, w.y); return; }
    ctrl.clear();
  }

  // ---------------------------------------------------------------- мышь
  mouseDown(e, p) {
    this.mouse.x = e.clientX; this.mouse.y = e.clientY;
    const ctrl = this.ctrl;
    const w = this.cam.toWorld(p.x, p.y);
    if (e.button === 0) {
      if (ctrl.placement) { ctrl.updatePlacement(w.x, w.y); ctrl.confirmPlacement(e.shiftKey); return; }
      if (ctrl.mode) { ctrl.applyMode(w.x, w.y, ctrl.pick(w.x, w.y, 6), e.shiftKey); return; }
      this.g = { kind: 'mpending', sx: p.x, sy: p.y, lx: p.x, ly: p.y, shift: e.shiftKey, ctrlKey: e.ctrlKey || e.metaKey };
    } else if (e.button === 2) {
      if (ctrl.placement) { ctrl.cancelPlacement(); return; }
      if (ctrl.mode === 'patrol' && ctrl.patrolPts.length) { ctrl.finishPatrol(); return; }
      if (ctrl.mode) { ctrl.cancelMode(); return; }
      this.g = { kind: 'rpending', sx: p.x, sy: p.y, lx: p.x, ly: p.y, shift: e.shiftKey };
    } else if (e.button === 1) {
      this.g = { kind: 'mpan', sx: p.x, sy: p.y, lx: p.x, ly: p.y };
      document.body.classList.add('cur-grab');
    }
  }
  mouseMove(e, p) {
    this.mouse.x = e.clientX; this.mouse.y = e.clientY; this.mouse.overCanvas = true;
    const ctrl = this.ctrl;
    if (ctrl.placement && (!this.g || this.g.kind === 'mpending')) {
      const w = this.cam.toWorld(p.x, p.y); ctrl.updatePlacement(w.x, w.y);
    }
    const g = this.g;
    if (!g) return;
    const moved = Math.hypot(p.x - g.sx, p.y - g.sy);
    if (g.kind === 'mpending' && moved > MOUSE_DRAG) { g.kind = 'mbox'; this.box = { x0: g.sx, y0: g.sy, x1: p.x, y1: p.y }; }
    if (g.kind === 'rpending' && moved > 8) { g.kind = 'mpan'; document.body.classList.add('cur-grab'); }
    if (g.kind === 'mbox') { this.box.x1 = p.x; this.box.y1 = p.y; }
    else if (g.kind === 'mpan') { this.cam.panBy(g.lx - p.x, g.ly - p.y); g.lx = p.x; g.ly = p.y; }
  }
  mouseUp(e, p, cancelled) {
    const g = this.g;
    this.g = null;
    document.body.classList.remove('cur-grab');
    if (!g || cancelled) { this.box = null; return; }
    const ctrl = this.ctrl;
    const w = this.cam.toWorld(p.x, p.y);
    if (g.kind === 'mpending') {
      const t = ctrl.pick(w.x, w.y, 6);
      const now = performance.now();
      const dbl = t && now - this.lastClick.t < DBL_TIME && this.lastClick.id === t.id;
      this.lastClick = { t: now, x: p.x, y: p.y, id: t?.id ?? null };
      if (t && (dbl || g.ctrlKey) && t.owner === ctrl.pid) { ctrl.selectSameType(t); this.lastClick.t = 0; }
      else if (t && g.shift && t.owner === ctrl.pid) ctrl.toggle(t.id);
      else if (t) ctrl.select([t.id]);
      else if (this.s.strategicView && !ctrl.selection.size && !g.shift) this.s.zoomInAt(w.x, w.y);
      else if (!g.shift) ctrl.clear();
      if (t) this.s.audio?.ui('select');
    } else if (g.kind === 'mbox') {
      const b = this.box; this.box = null;
      const n = ctrl.boxSelect(this.cam.toWorld(b.x0, b.y0), this.cam.toWorld(b.x1, b.y1), g.shift);
      if (n) this.s.audio?.ui('select');
    } else if (g.kind === 'rpending') {
      ctrl.contextOrder(w.x, w.y, ctrl.pick(w.x, w.y, 6), g.shift);
    }
  }

  wheel(e) {
    e.preventDefault();
    const p = this.local(e);
    let dy = e.deltaY;
    if (e.deltaMode === 1) dy *= 16; else if (e.deltaMode === 2) dy *= 400;
    const f = Math.exp(-dy * (e.ctrlKey ? 0.01 : 0.0016));
    this.cam.zoomAt(f, p.x, p.y);
  }

  // ---------------------------------------------------------------- клавиатура
  keydown(e) {
    const tag = e.target?.tagName;
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
    const s = this.s, ctrl = this.ctrl;
    if (s.overlayOpen) { if (e.code === 'Escape') { e.preventDefault(); s.app.onEscapeOverlay?.(); } return; }
    this.s.audio?.unlock();
    const code = e.code;
    const mod = e.ctrlKey || e.metaKey;
    const hasMobile = ctrl.own().some(isMobile);
    const digit = /^Digit(\d)$/.exec(code) || /^Numpad(\d)$/.exec(code);
    if (digit) {
      e.preventDefault();
      const n = +digit[1];
      if (mod) ctrl.assignGroup(n); else ctrl.recallGroup(n);
      return;
    }
    switch (code) {
      case 'Escape':
        e.preventDefault();
        if (ctrl.placement) ctrl.cancelPlacement();
        else if (ctrl.mode) ctrl.cancelMode();
        else s.requestPause();
        return;
      case 'KeyA':
        if (mod) { e.preventDefault(); ctrl.selectArmy(); return; }
        if (hasMobile && !e.repeat) { ctrl.setMode('amove'); return; }
        break;
      case 'KeyS':
        if (hasMobile && !mod && !e.repeat) { ctrl.stop(); return; }
        break;
      case 'KeyP': if (hasMobile) ctrl.setMode('patrol'); return;
      case 'Enter': case 'NumpadEnter':
        if (ctrl.mode === 'patrol') { e.preventDefault(); ctrl.finishPatrol(); return; }
        break;
      case 'Backspace':
        if (ctrl.mode === 'patrol') { e.preventDefault(); ctrl.undoPatrolPoint(); return; }
        break;
      case 'KeyN': if (!mod && ctrl.nukeSilos().length) { ctrl.setMode('nuke'); return; } break;
      case 'KeyG': if (hasMobile) ctrl.setMode('guard'); return;
      case 'KeyH': { const b = ctrl.baseCenter(); if (b) this.cam.flyTo(b.x, b.y); return; }
      case 'Space': e.preventDefault(); ctrl.jumpToEvent(); return;
      case 'Tab': e.preventDefault(); ctrl.selectIdleBuilders(); return;
      case 'Equal': case 'NumpadAdd': s.changeSpeed(1); return;
      case 'Minus': case 'NumpadSubtract': s.changeSpeed(-1); return;
      case 'Pause': case 'F10': e.preventDefault(); s.requestPause(); return;
      case 'Delete': ctrl.sell(); return;
      case 'KeyF': if (!mod) s.app.toggleFullscreen?.(); return;
      default: break;
    }
    if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(code) && !mod) {
      if (code.startsWith('Arrow')) e.preventDefault();
      this.keys.add(code);
    }
  }

  // ---------------------------------------------------------------- кадр
  update(dt) {
    let vx = 0, vy = 0;
    const k = this.keys;
    if (k.size) {
      if (k.has('KeyW') || k.has('ArrowUp')) vy -= 1;
      if (k.has('KeyS') || k.has('ArrowDown')) vy += 1;
      if (k.has('KeyA') || k.has('ArrowLeft')) vx -= 1;
      if (k.has('KeyD') || k.has('ArrowRight')) vx += 1;
    }
    const m = this.mouse;
    if (settings.edgeScroll && m.inWindow && !this.g && document.hasFocus?.() !== false && !this.s.overlayOpen) {
      const E = 6, W = innerWidth, H = innerHeight;
      if (m.x >= 0 && m.x <= E) vx -= 1; else if (m.x >= W - E - 1) vx += 1;
      if (m.y >= 0 && m.y <= E) vy -= 1; else if (m.y >= H - E - 1) vy += 1;
    }
    if (vx || vy) {
      const sp = 820 * (settings.scrollSpeed || 1) * dt;
      const n = Math.hypot(vx, vy);
      this.cam.panBy(vx / n * sp, vy / n * sp);
    }
    // наведение мышью (не чаще ~12 раз/с)
    const now = performance.now();
    if (m.overCanvas && now - this._hoverT > 80) {
      this._hoverT = now;
      const w = this.cam.toWorld(m.x, m.y);
      const t = this.ctrl.pick(w.x, w.y, 6);
      this.hoverId = t?.id ?? null;
      const enemy = t && this.s.game.areEnemies(this.ctrl.pid, t.owner) && this.ctrl.own().length;
      const cl = document.body.classList;
      cl.toggle('cur-cross', !!(this.ctrl.mode || enemy));
      cl.toggle('cur-place', !!this.ctrl.placement);
    }
  }
}
