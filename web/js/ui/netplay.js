// Онлайн-бой в сессии: lockstep-цикл, отправка приказов на сервер, баннер состояния сети,
// рассинхронизация, ожидание отстающих, потеря связи. Владелец: «Интерфейс» (онлайн).
// Сама логика ходов — js/net/lockstep.js (без DOM), сервер — server/online-server.mjs.
import { DT } from '../core/constants.js';
import { Lockstep, applyNetCommand } from '../net/lockstep.js';

const STALL_MS = 2500;      // столько без новых ходов — показать «нет ходов от сервера»
const MAX_STEPS = 30;       // тиков за кадр при догоне
const FRAME_BUDGET = 24;    // мс на симуляцию за кадр при догоне

export class NetPlay {
  /** opts: {client, you, turnTicks, onLeave} */
  constructor(session, opts) {
    this.s = session;
    this.game = session.game;
    this.client = opts.client;
    this.you = opts.you;
    this.acc = 0;
    this.started = false;
    this.lastTurnAt = performance.now();
    this.waitNames = [];
    this.desync = null;
    this.disposed = false;
    this.ls = new Lockstep(this.game, {
      turnTicks: opts.turnTicks || 3,
      onSync: (n, tick, h) => this.client.send({ t: 'sync', n, h }),
      onStep: () => this.s.replay?.onStep(),
      onError: (err) => this.s.reportError(err),
    });
    this.banner = document.getElementById('net-banner');
    this._offs = [];
    const on = (t, fn) => this._offs.push(this.client.on(t, fn));
    on('turn', (m) => this.onTurn(m));
    on('wait', (m) => { this.waitNames = m.names || []; this.updateBanner(true); });
    on('desync', (m) => this.onDesync(m));
    on('chat', (m) => this.s.hud.toast(`${m.from}: ${m.text}`, 'info'));
    on('left', (m) => this.s.log?.add(`${m.name} отключился от сервера`, 'сеть'));
    on('close', () => this.goOffline());
    this._vis = () => { if (!document.hidden) this.acc = 0; };
    document.addEventListener('visibilitychange', this._vis);
    document.body.classList.add('online');
    this.updateBanner(true);
    this.s.log?.add(`онлайн-бой: вы — ${this.you >= 0 ? `игрок ${this.you + 1}` : 'зритель'}, ход ${this.ls.T} тика`, 'сеть');
    this.client.send({ t: 'ready' });
  }

  /** Приказ игрока: уходит на сервер и выполнится у всех в одном и том же тике. */
  issue(cmd) {
    if (this.you < 0) return false;
    return this.client.send({ t: 'cmd', c: cmd });
  }

  surrender() { this.client.send({ t: 'cmd', c: { type: '_surrender' } }); }

  onTurn(m) {
    this.ls.push(m.n, m.c || null);
    this.lastTurnAt = performance.now();
    if (!this.started) { this.started = true; this.updateBanner(true); }
    // свёрнутая вкладка не получает кадров: считаем прямо здесь, чтобы не задерживать остальных
    if (document.hidden) this.ls.drain(40, () => performance.now());
  }

  /** Вызывается каждый кадр из Session.frame вместо локального цикла. */
  frame(dt) {
    const ls = this.ls;
    this.acc = Math.min(this.acc + dt, 0.3);
    let want = Math.floor(this.acc / DT);
    const avail = ls.available();
    // буфер против неровной сети — около одного хода; лишнее догоняем плавно за несколько кадров
    const extra = avail - want - ls.T * 2;
    if (extra > 0) want += Math.ceil(extra / 6);
    let steps = 0;
    const t0 = performance.now();
    while (steps < want && steps < MAX_STEPS && ls.step()) {
      steps++;
      if (steps > 8 && performance.now() - t0 > FRAME_BUDGET) break;
    }
    this.acc -= steps * DT;
    if (this.acc < 0) this.acc = 0;
    if (steps < want && ls.available() === 0) this.acc = Math.min(this.acc, DT); // ходов нет — долг не копим
    this.updateBanner(false);
  }

  onDesync(m) {
    if (this.desync) return;
    this.desync = m;
    const text = `Рассинхронизация на тике ${m.tick}: состояние боя у игроков разошлось. Бой продолжается, но игроки могут видеть разное. Скачайте лог после боя и сообщите разработчику.`;
    this.s.hud.toast(text, 'error');
    this.s.log?.add(`${text} Отпечатки: ${JSON.stringify(m.hashes || {})}`, 'ОШИБКА');
    this.updateBanner(true);
  }

  /** Связь с сервером потеряна: продолжаем бой офлайн, остальных людей заменяет ИИ. */
  goOffline() {
    if (this.disposed) return;
    const g = this.game;
    const s = this.s;
    this.dispose(false);
    s.net = null;
    s.acc = 0;
    if (g.over) { s.hud.toast('Связь с сервером закрыта.', 'info'); return; }
    for (const p of g.players) if (p.id !== this.you && !p.isAI && !p.defeated && !p.left) applyNetCommand(g, p.id, { type: '_leave', mode: 'ai' });
    s.log?.add('связь с сервером потеряна, бой продолжается офлайн', 'сеть');
    s.hud.toast('Связь с сервером потеряна. Бой продолжается без сети: других игроков заменил ИИ.', 'error');
  }

  updateBanner(force) {
    const b = this.banner;
    if (!b) return;
    const now = performance.now();
    let text = '', cls = '';
    if (!this.started) text = 'Ожидание игроков…';
    else if (this.waitNames.length) text = `Ожидание: ${this.waitNames.join(', ')} (отстаёт)`;
    else if (now - this.lastTurnAt > STALL_MS) text = 'Нет ходов от сервера — проверьте связь…';
    if (this.desync) { text = (text ? text + ' · ' : '') + '⚠ Рассинхронизация'; cls = 'bad'; }
    if (!force && text === this._bt) return;
    this._bt = text;
    b.textContent = text;
    b.className = 'glass' + (cls ? ' ' + cls : '');
    b.hidden = !text;
    document.body.classList.toggle('net-banner-on', !!text);
  }

  dispose(closeClient = true) {
    if (this.disposed) return;
    this.disposed = true;
    for (const f of this._offs) f();
    this._offs = [];
    document.removeEventListener('visibilitychange', this._vis);
    document.body.classList.remove('online');
    if (this.banner) this.banner.hidden = true;
    document.body.classList.remove('net-banner-on');
    if (closeClient) this.client.close();
  }
}
