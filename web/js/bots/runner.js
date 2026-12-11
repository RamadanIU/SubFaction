// Запуск пользовательского бота: компиляция кода, вызовы init/update/onEvent, доставка событий, ошибки.
// Владелец: «Боты». Без DOM. Подключается через js/ai/factory.js (players[i] = {ai: 'bot', bot: {name, code}}).
import { BotAPI } from './api.js';
import { canSee } from '../sim/common.js';

// Имена глобальных объектов, которые затеняются для кода бота (честная игра: только через api).
const SHADOW = ['window', 'document', 'globalThis', 'self', 'top', 'parent', 'frames', 'localStorage', 'sessionStorage',
  'indexedDB', 'fetch', 'XMLHttpRequest', 'WebSocket', 'Worker', 'importScripts', 'navigator', 'location', '__game', '__session', 'process', 'require'];
const MAX_EVENTS = 600;

/**
 * Скомпилировать код бота. Поддерживаемые формы:
 *   1) return { init(api) {...}, update(api) {...}, onEvent(ev, api) {...} };
 *   2) export default { ... }   (export default заменяется на return)
 *   3) объявить функции верхнего уровня init / update / onEvent
 *   4) return function (api) {...}  — функция трактуется как update
 * Возвращает фабрику () => bot (каждый матч — новый экземпляр со своим состоянием). Бросает SyntaxError.
 */
export function compileBot(code) {
  let src = String(code || '').replace(/^﻿/, '').replace(/\bexport\s+default\s+/, 'return ');
  const tail = '\n;return { init: typeof init === "function" ? init : undefined, update: typeof update === "function" ? update : undefined, onEvent: typeof onEvent === "function" ? onEvent : undefined, name: typeof BOT_NAME === "string" ? BOT_NAME : undefined };';
  // eslint-disable-next-line no-new-func
  const fn = new Function(...SHADOW, '"use strict";\n' + src + tail);
  return () => {
    let bot = fn(...SHADOW.map(() => undefined));
    if (typeof bot === 'function') bot = { update: bot };
    if (!bot || typeof bot !== 'object') throw new Error('Код бота должен вернуть объект { init, update, onEvent }');
    if (typeof bot.update !== 'function') throw new Error('У бота нет функции update(api)');
    return bot;
  };
}

/** Проверка кода без запуска матча: {ok, error?, name?}. */
export function validateBot(code) {
  try {
    const bot = compileBot(code)();
    return { ok: true, name: bot.name || null, hasInit: typeof bot.init === 'function', hasOnEvent: typeof bot.onEvent === 'function' };
  } catch (err) {
    return { ok: false, error: String(err?.message || err) };
  }
}

export class BotController {
  /** spec = {name, code, interval?} */
  constructor(game, playerId, spec = {}) {
    this.game = game;
    this.pid = this.playerId = playerId;
    this.name = spec.name || 'Бот';
    this.player = game.players[playerId];
    this.isBot = true;
    this.errors = 0;
    this.lastError = null;
    this.lastNotify = -99;
    this.perf = { calls: 0, ms: 0, max: 0 };
    this.queue = [];
    this.unsubs = [];
    this.started = false;
    this.dead = false;
    this.api = new BotAPI(game, playerId, { interval: spec.interval || 6, log: (...a) => console.log(`[bot ${this.name}]`, ...a) });
    this.offset = (playerId * 3) % 6;
    this.nextTick = 0;
    try {
      this.bot = compileBot(spec.code)();
    } catch (err) {
      this.bot = null;
      this.fail('компиляция', err);
    }
    this.subscribe();
  }

  push(ev) {
    if (this.queue.length >= MAX_EVENTS) this.queue.shift();
    ev.time = this.game.time;
    this.queue.push(ev);
  }

  subscribe() {
    const g = this.game, pid = this.pid, on = (n, f) => this.unsubs.push(g.on(n, f));
    const team = () => g.players[pid].team;
    const dmgAgg = new Map(); // id -> событие damaged текущей пачки (суммируем урон)
    this.dmgAgg = dmgAgg;
    on('damaged', (e, a, amount) => {
      if (e.owner !== pid) return;
      let ev = dmgAgg.get(e.id);
      if (!ev) {
        ev = { type: 'damaged', id: e.id, unitType: e.type, x: e.x, y: e.y, amount: 0, hpFrac: 0, attackerId: null, attackerType: null, attackerOwner: null, attackerX: null, attackerY: null };
        dmgAgg.set(e.id, ev);
        this.push(ev);
      }
      ev.amount += amount; ev.hpFrac = Math.max(0, e.hp / e.def.hp); ev.x = e.x; ev.y = e.y;
      if (a && a.id > 0) { ev.attackerId = a.id; ev.attackerType = a.type; ev.attackerOwner = a.owner; ev.attackerX = a.x; ev.attackerY = a.y; }
    });
    on('destroyed', (e, k) => {
      if (e.owner === pid) {
        this.push({ type: 'lost', id: e.id, unitType: e.type, x: e.x, y: e.y, sold: !!e.sold, isBuilding: !!e.def.isBuilding, killerId: k?.id > 0 ? k.id : null, killerType: k?.type || null, killerOwner: k?.owner ?? null });
      } else if (g.players[e.owner] && (k?.owner === pid || g.isVisible(team(), e.x, e.y))) {
        this.push({ type: 'enemyDestroyed', id: e.id, unitType: e.type, owner: e.owner, x: e.x, y: e.y, isBuilding: !!e.def.isBuilding, byMe: k?.owner === pid, ally: !g.areEnemies(pid, e.owner) });
        this.api._seenBuildings.delete(e.id);
      }
    });
    on('produced', (u, f) => { if (u.owner === pid) this.push({ type: 'produced', id: u.id, unitType: u.type, factoryId: f?.id ?? null }); });
    on('constructed', (e) => { if (e.owner === pid) this.push({ type: 'constructed', id: e.id, unitType: e.type, x: e.x, y: e.y }); });
    on('upgraded', (e) => { if (e.owner === pid) this.push({ type: 'upgraded', id: e.id, unitType: e.type }); });
    on('ammoReady', (f, t) => { if (f.owner === pid) this.push({ type: 'ammoReady', id: f.id, ammoType: t, ammo: f.ammo || 0 }); });
    on('nukeLaunched', (p, s) => {
      const mine = p.owner === pid;
      const ev = { type: 'nukeLaunched', owner: p.owner, mine, enemy: g.areEnemies(pid, p.owner), tx: p.tx, ty: p.ty, siloId: null, siloX: null, siloY: null };
      if (s && (mine || canSee(g, team(), s))) { ev.siloId = s.id; ev.siloX = s.x; ev.siloY = s.y; }
      this.push(ev);
    });
    on('nukeIntercepted', (n) => this.push({ type: 'nukeIntercepted', owner: n.owner, mine: n.owner === pid, x: n.x, y: n.y, tx: n.tx, ty: n.ty }));
    on('nukeDetonated', (p) => this.push({ type: 'nukeDetonated', owner: p.owner, mine: p.owner === pid, x: p.tx, y: p.ty, radius: 340 }));
    on('playerDefeated', (p) => this.push({ type: 'playerDefeated', playerId: p.id, me: p.id === pid }));
  }

  fail(where, err) {
    this.errors++;
    this.lastError = `${where}: ${err?.message || err}`;
    if (this.errors <= 5 || this.errors % 100 === 0) console.error(`[bot ${this.name}] ${this.lastError}`, err?.stack ? '\n' + err.stack : '');
    const g = this.game;
    if (g.time - this.lastNotify > 10) {
      this.lastNotify = g.time;
      const lp = g.localPlayer;
      const text = `Бот «${this.name}»: ошибка (${this.errors}) — ${String(err?.message || err).slice(0, 120)}`;
      if (lp != null && lp >= 0) g.emit('notify', lp, text, 'error');
      else g.emit('notify', null, text, 'error');
    }
    g.emit('botError', this.pid, this.lastError);
  }

  call(where, fn) {
    const t0 = now();
    try { fn(); } catch (err) { this.fail(where, err); }
    const ms = now() - t0;
    this.perf.calls++; this.perf.ms += ms; if (ms > this.perf.max) this.perf.max = ms;
  }

  /** Вызывается каждый тик из game.step(). */
  update() {
    const g = this.game;
    if (!this.bot || this.player.defeated || g.over) return;
    if (g.tick < this.nextTick) return;
    const api = this.api;
    this.nextTick = g.tick + Math.max(1, Math.min(90, api.interval | 0 || 6));
    if (!this.started) this.nextTick += this.offset;
    api._cmds = 0;
    api._refreshMemory();
    api.events = this.queue;
    this.queue = [];
    this.dmgAgg.clear();
    if (!this.started) {
      this.started = true;
      if (typeof this.bot.init === 'function') this.call('init', () => this.bot.init(api));
    }
    if (typeof this.bot.onEvent === 'function') {
      for (const ev of api.events) this.call('onEvent', () => this.bot.onEvent(ev, api));
    }
    this.call('update', () => this.bot.update(api));
  }

  describe() {
    return { bot: this.name, errors: this.errors, lastError: this.lastError, avgMs: this.perf.calls ? +(this.perf.ms / this.perf.calls).toFixed(2) : 0, maxMs: +this.perf.max.toFixed(1) };
  }

  dispose() { for (const u of this.unsubs) u(); this.unsubs.length = 0; }
}

const now = (typeof performance !== 'undefined' && performance.now) ? () => performance.now() : () => Date.now();
