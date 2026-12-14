// Игровая сессия: создание Game, цикл с фиксированным тиком DT и аккумулятором, скорость/пауза,
// связка рендера, ввода, HUD, миникарты и звука.
import { Game } from '../core/game.js';
import { DT } from '../core/constants.js';
import { Camera } from '../render/camera.js';
import { Renderer } from '../render/renderer.js';
import * as Sprites from '../render/sprites.js';
import { Controller } from './controller.js';
import { Input } from './input.js';
import { Hud } from './hud.js';
import { Minimap } from './minimap.js';
import { settings, qualityDpr, vibrate } from './settings.js';
import { clearIconCache } from './unitInfo.js';
import { StatsRecorder } from './stats.js';
import { ReplayRecorder } from './replay.js';
import { GameLog } from './gamelog.js';
import * as Sim from '../sim/index.js';
import { NetPlay } from './netplay.js';

export const SPEEDS = [0.5, 1, 1.5, 2];
export const SPEEDS_SPECTATOR = [0.5, 1, 2, 4, 8];
const QUALITIES = ['low', 'medium', 'high'];

export class Session {
  /** opts.net = {client, you, turnTicks, onLeave} — онлайн-бой (см. netplay.js); без него — обычный локальный бой. */
  constructor(app, cfg, opts = {}) {
    this.app = app;
    this.cfg = cfg;
    this.online = !!opts.net;
    this.net = null;
    this.audio = app.audio;
    this.canvas = document.getElementById('game');
    this.game = new Game(cfg);
    this.game.quality = settings.quality; // подсказка симуляции/эффектам (кол-во частиц)
    this.stats = new StatsRecorder(this.game).attach();
    this.log = new GameLog(this.game).attach();
    // реплей: компактные снимки раз в 0.5 с игрового времени (см. replay.js)
    try { this.replay = new ReplayRecorder(this.game, { overview: () => this.minimap?.base || this.renderer?.terrain?.getMinimapCanvas?.() }).attach(); }
    catch (err) { console.warn('[replay]', err); this.replay = null; }
    this.spectatorMode = !this.game.players[this.game.localPlayer]; // битва ИИ: игрок только наблюдает
    this.viewTeam = this.spectatorMode ? null : this.game.players[this.game.localPlayer].team;
    document.body.classList.toggle('spectator', this.spectatorMode);
    this.camera = new Camera();
    this.camera.setWorld(this.game.map.width, this.game.map.height);
    this.renderer = new Renderer(this.canvas, this.game, this.camera);
    this.ctrl = new Controller(this);
    this.minimap = new Minimap(this, document.getElementById('minimap'));
    this.input = new Input(this);
    this.hud = new Hud(this);
    this.speed = 1;
    this.paused = false;
    this.overlayOpen = false;
    this.acc = 0;
    this.last = 0;
    this.raf = 0;
    this.ended = false;
    this.quality = settings.quality;
    this.perf = { t0: 0, frames: 0, slow: 0, fps: 60 };
    this._offs = [];
    try { Sprites.preloadSprites?.(this.game); } catch (err) { console.error('[preloadSprites]', err); }
    clearIconCache();
    this.bindGame();
    this.input.attach();
    this._resize = () => this.resize();
    addEventListener('resize', this._resize);
    addEventListener('orientationchange', this._resize);
    this.resize();
    // старт камеры у своей базы
    const base = this.ctrl.baseCenter() || { x: this.game.map.width / 2, y: this.game.map.height / 2 };
    this.camera.zoom = Math.min(this.camera.maxZoom, Math.max(this.camera.minZoom, Math.min(innerWidth, innerHeight) < 600 ? 0.85 : 1));
    if (this.spectatorMode) this.camera.zoom = Math.max(this.camera.minZoom, Math.min(1, 0.6));
    this.camera.centerOn(base.x, base.y);
    try { this.renderer.terrain?.prewarm?.(base.x, base.y); } catch (err) { console.warn('[prewarm]', err); }
    this.detachAudio = this.audio.attach(this.game, this.camera, this.game.localPlayer);
    this.audio.setMusicMood('battle');
    this.hud.update(performance.now(), true);
    if (this.game.players[this.game.localPlayer]) this.hud.toast('Бой начался. Стройте экстракторы на месторождениях!', 'info');
    else this.hud.toast('Наблюдение: нажмите на игрока в панели, чтобы смотреть его глазами', 'info');
    // ошибки пользовательских ботов при загрузке (до подписки на notify)
    for (const ai of this.game.ais || []) if (ai.isBot && ai.lastError) this.hud.toast(`Бот «${ai.name}» не запущен: ${ai.lastError}`, 'error');
    // онлайн: тики идут только по ходам сервера (lockstep), скорость ×1, пауза бой не останавливает
    if (opts.net) this.net = new NetPlay(this, opts.net);
  }

  bindGame() {
    const g = this.game, pid = g.localPlayer, ctrl = this.ctrl;
    const on = (evt, fn) => this._offs.push(g.on(evt, fn));
    let lastAttackToast = -99, lastSimAttack = -99, seenSim = false, pending = false;
    on('notify', (p, text, kind, pos) => {
      if (p != null && p !== pid) return;
      if (kind === 'attack') { lastSimAttack = g.time; seenSim = true; }
      if (pos && pos.x != null) ctrl.pushEvent(pos.x, pos.y, kind === 'attack');
      if (kind === 'attack') vibrate([30, 60, 30]);
      this.hud.toast(text, kind || 'info', pos && pos.x != null ? pos : null);
    });
    on('damaged', (e, attacker) => {
      if (!e || e.owner !== pid) return;
      if (attacker && attacker.owner === pid) return;
      ctrl.pushEvent(e.x, e.y, true);
      // собственное оповещение, только если симуляция такие не присылает
      if (!pending && !seenSim && g.time - lastAttackToast > 25 && g.time - lastSimAttack > 25) { pending = true; setTimeout(() => {
        pending = false;
        if (seenSim || this.ended) return;
        const vis = this.camera.bounds();
        const onScreen = e.x > vis.x0 && e.x < vis.x1 && e.y > vis.y0 && e.y < vis.y1;
        if (!onScreen) {
          lastAttackToast = g.time;
          this.hud.toast(e.def?.isBuilding ? 'База атакована!' : 'Наши войска атакованы!', 'attack', { x: e.x, y: e.y });
          this.audio.ui('alert');
          vibrate([30, 60, 30]);
        }
      }, 0); }
    });
    // тексты «построено/улучшено» присылает симуляция через notify; здесь — только точки для «пробела»
    on('constructed', (e) => { if (e?.owner === pid) ctrl.pushEvent(e.x, e.y); });
    on('produced', (e) => { if (e?.owner === pid) ctrl.pushEvent(e.x, e.y); });
    on('playerDefeated', (p) => {
      if (p.id === pid) { if (!g.over) this.finish(false); }
      else this.hud.toast(`${p.name} выбывает из боя`, 'info');
    });
    on('gameOver', (winnerTeam) => {
      const me = g.players[pid];
      if (this.ended && this.spectating) { // после поражения игрок досмотрел бой — показать итоговый отчёт
        setTimeout(() => this.app.showEnd(this, !!(me && winnerTeam === me.team)), 1400);
        return;
      }
      this.finish(me && winnerTeam === me.team);
    });
  }

  finish(win) {
    if (this.ended) return;
    this.ended = true;
    setTimeout(() => this.app.showEnd(this, win), this._surrender ? 0 : 1400);
  }

  resize() {
    const w = innerWidth, h = innerHeight;
    const dpr = qualityDpr(this.quality);
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.camera.setView(w, h, dpr);
    this.hud.layout();
    document.body.classList.toggle('q-low', this.quality === 'low');
  }

  setQuality(q, auto = false) {
    if (q === this.quality) return;
    this.quality = q;
    this.game.quality = q;
    this.resize();
    if (auto) this.hud.toast('Качество графики снижено для плавности', 'info');
  }

  start() {
    this.last = performance.now();
    this.perf.t0 = this.last;
    const loop = (t) => { this.raf = requestAnimationFrame(loop); this.frame(t); };
    this.raf = requestAnimationFrame(loop);
  }

  frame(t) {
    let dt = (t - this.last) / 1000;
    this.last = t;
    if (!(dt >= 0)) dt = 0;
    dt = Math.min(dt, 0.1);
    const g = this.game;
    if (this.net) this.net.frame(dt);
    else if (!this.paused && !this.overlayOpen && !g.over) {
      this.acc += dt * this.speed;
      let steps = 0;
      const maxSteps = this.spectatorMode ? 24 : 8;
      while (this.acc >= DT && steps < maxSteps) {
        try { g.step(); } catch (err) { this.reportError(err); }
        this.replay?.onStep();
        this.acc -= DT; steps++;
      }
      if (steps >= maxSteps) this.acc = 0; // не догоняем бесконечно
    } else if (g.over && !this.paused) {
      // после конца боя мир «доживает» (эффекты), но без симуляции
    }
    this.input.update(dt);
    this.camera.update(dt);
    this.updateStrategic();
    this.renderer.render(dt, {
      selection: this.ctrl.selection,
      hpMode: settings.hpBars,
      placement: this.ctrl.placement,
      plans: this.ctrl.spectator ? null : this.ctrl.plannedSites(),
      planFocus: !!this.ctrl.placement || this.ctrl.own().some((e) => e.def?.canBuild),
      box: this.input.box,
      markers: this.ctrl.markers,
      hoverId: this.input.hoverId,
      mode: this.ctrl.mode,
      patrolPts: this.ctrl.mode === 'patrol' ? this.ctrl.patrolPts : null,
      cursor: this.input.mouse.overCanvas ? this.camera.toWorld(this.input.mouse.x, this.input.mouse.y) : null,
      nukeRadius: Sim.NUKE?.radius || 340,
      strategic: this.strategicView,
      fogCanvas: this.strategicView && this.minimap.fogC?.width ? this.minimap.fogC : null,
      events: this.ctrl.events,
      revealAll: this.viewTeam == null,
    });
    this.minimap.render(t);
    this.hud.frame();
    this.hud.update(t);
    this.measure(t, dt);
  }

  measure(t, dt) {
    const p = this.perf;
    p.frames++;
    const span = t - p.t0;
    if (span >= 2000) {
      p.fps = p.frames * 1000 / span;
      p.frames = 0; p.t0 = t;
      if (settings.showFps) this.hud.setFps(p.fps, this.quality);
      if (settings.autoQuality && !document.hidden) {
        if (p.fps < 38) p.slow++; else p.slow = 0;
        const qi = QUALITIES.indexOf(this.quality);
        if (p.slow >= 2 && qi > 0) { p.slow = 0; this.setQuality(QUALITIES[qi - 1], true); }
      }
    }
  }

  reportError(err) {
    if (this._errShown) return;
    this._errShown = true;
    console.error('[game.step]', err);
    this.hud.toast('Ошибка симуляции: ' + (err?.message || err), 'error');
  }

  changeSpeed(dir, cycle = false) {
    if (this.net) return; // онлайн: у всех одинаковая скорость ×1
    const L = this.spectatorMode ? SPEEDS_SPECTATOR : SPEEDS;
    let i = L.indexOf(this.speed);
    if (i < 0) i = 1;
    i = cycle ? (i + 1) % L.length : Math.max(0, Math.min(L.length - 1, i + dir));
    this.speed = L[i];
    this.audio.ui('click');
    this.hud.update(performance.now(), true);
  }

  requestPause() { this.app.openPause(this); }

  /** Стратегический обзор: при максимальном отдалении скрыть HUD и показать карту значками (как мини-карту). */
  updateStrategic() {
    const cam = this.camera;
    const enter = cam.strategicZoom;
    if (!this.strategicView && cam.zoom <= enter + 1e-4) this.setStrategic(true);
    else if (this.strategicView && cam.zoom > enter * 1.12) this.setStrategic(false);
  }
  setStrategic(on) {
    if (!!this.strategicView === on) return;
    this.strategicView = on;
    document.body.classList.toggle('strategic-view', on);
    this.hud.hideTip?.();
    if (on) {
      this.camera.margin = { l: 0, t: 0, r: 0, b: 0 };
      this.camera.clamp();
      this.minimap.fogT = 0; // обновить туман сразу
    } else {
      this.hud.cache.dockH = -1;
      this.hud.measureDock();
    }
    this.hud.update(performance.now(), true);
  }
  /** Выйти из стратегического обзора, приблизив к точке мира. */
  zoomInAt(wx, wy) {
    this.camera.zoomTo(Math.max(0.85, this.camera.strategicZoom * 3), wx, wy);
    this.audio.ui('click');
  }

  /** Наблюдатель: смотреть глазами игрока pid (туман его команды) или всё сразу (null). */
  setView(pid) {
    const p = pid == null ? null : this.game.players[pid];
    this.viewPid = p ? p.id : null;
    this.viewTeam = p ? p.team : null;
    this.renderer.setView(this.viewTeam);
    this.ctrl.team = this.viewTeam;
    this.minimap.fogVer = -1;
    this.audio.ui('click');
    this.hud.update(performance.now(), true);
  }
  setOverlay(open) {
    this.overlayOpen = open;
    document.body.classList.toggle('paused', open);
    if (open) { this.input.keys.clear(); this.camera.stopMotion(); }
  }

  surrender() {
    const g = this.game, pid = g.localPlayer;
    if (this.net) { this.net.surrender(); return; } // онлайн: служебный приказ, итог покажет playerDefeated
    this._surrender = true;
    for (const e of g.list) if (!e.dead && e.owner === pid) g.kill(e, null);
    try { g.checkVictory?.(); } catch (err) { console.error(err); }
    if (!this.ended) { this.ended = true; this.app.showEnd(this, false); }
  }

  destroy() {
    cancelAnimationFrame(this.raf);
    this.net?.dispose();
    this.net = null;
    removeEventListener('resize', this._resize);
    removeEventListener('orientationchange', this._resize);
    this.input.detach();
    this.minimap.detach();
    this.hud.destroy();
    this.stats?.detach();
    this.replay?.detach();
    this.log?.detach();
    for (const f of this._offs) f();
    this.detachAudio?.();
    document.body.classList.remove('paused', 'mode-on', 'cur-cross', 'cur-place', 'cur-grab', 'spectator', 'no-sel', 'dock-collapsed', 'mode-nuke', 'strategic-view');
    const ctx = this.canvas.getContext('2d');
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
  }
}
