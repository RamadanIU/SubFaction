// Экран «Онлайн»: подключение к серверу, создание комнаты и вход по коду, лобби (места, команды, цвета,
// ИИ, зрители, карта, правила, чат) и запуск боя. Владелец: «Интерфейс» (онлайн).
// Состоянием лобби владеет сервер (server/online-server.mjs): клиент шлёт запросы и рисует каждое «state».
// Список карт и число мест берутся из MAP_LIST (js/world/maps.js) — новые карты появляются здесь сами.
import { MAP_LIST } from '../world/maps.js';
import { TEAM_COLORS, DEFAULTS } from '../core/constants.js';
import { NetClient, defaultServerUrl, normalizeServerUrl, onlineVersion } from '../net/client.js';
import { settings, setSetting, vibrate } from './settings.js';

const $ = (sel, root = document) => root.querySelector(sel);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export const AI_TYPES = [
  { v: 'easy', t: 'ИИ · лёгкий' }, { v: 'normal', t: 'ИИ · средний' }, { v: 'hard', t: 'ИИ · сложный' },
  { v: 'brutal', t: 'ИИ · безумный' }, { v: 'invincible', t: 'ИИ · непобедимый' },
];
const DIFF_NAMES = { easy: 'лёгкий', normal: 'средний', hard: 'сложный', brutal: 'безумный', invincible: 'непобедимый' };
const SIZE_NAMES = { S: 'Малая', M: 'Средняя', L: 'Большая', XL: 'Огромная' };

/** Конфигурация Game из сообщения сервера «start» (одинаково у всех клиентов). */
export function gameConfigFromStart(m) {
  const cfg = { ...m.cfg, localPlayer: m.you };
  cfg.players = m.cfg.players.map((p) => ({
    name: p.ai ? `ИИ (${DIFF_NAMES[p.ai] || p.ai})` : (p.name || 'Игрок'),
    team: p.team, colorIndex: p.colorIndex % TEAM_COLORS.length, ai: p.ai || null,
  }));
  if (m.you < 0) cfg.spectator = true;
  return cfg;
}

export class OnlineLobby {
  constructor(app) {
    this.app = app;
    this.client = null;
    this.room = null;
    this.busy = false;
    this.chat = [];
    this.inGame = false;
    const pref = settings.online || {};
    $('#on-name').value = pref.name || '';
    $('#on-server').value = pref.server || '';
    $('#on-server').placeholder = defaultServerUrl().replace(/\/ws$/, '').replace(/^ws/, 'http');
    $('#on-code').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); this.join(); } });
    $('#on-code').addEventListener('input', (e) => { e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''); });
    for (const id of ['#on-name', '#on-server']) $(id).addEventListener('change', () => this.savePref());
    $('#on-chat-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const inp = $('#on-chat-in');
      const text = inp.value.trim();
      if (text && this.client) this.client.send({ t: 'chat', text });
      inp.value = '';
    });
    const rule = (id, key, conv) => $(id).addEventListener('change', (e) => this.setSettings({ [key]: conv(e.target) }));
    rule('#on-credits', 'credits', (el) => +el.value);
    rule('#on-cap', 'cap', (el) => +el.value);
    rule('#on-victory', 'victory', (el) => el.value);
    rule('#on-fog', 'fog', (el) => el.checked);
    rule('#on-leave', 'onLeave', (el) => el.value);
    rule('#on-count', 'count', (el) => +el.value);
  }

  savePref(extra = {}) {
    setSetting('online', { ...(settings.online || {}), name: $('#on-name').value.trim(), server: $('#on-server').value.trim(), ...extra });
  }
  get isHost() { return !!(this.room && this.client && this.room.hostId === this.client.id); }
  status(text, cls = '') { const el = $('#on-status'); el.textContent = text; el.className = 'upd-status' + (cls ? ' ' + cls : ''); }
  error(text) { $('#on-error').textContent = text || ''; if (text) { this.app.audio.ui('error'); vibrate([20, 40, 20]); } }

  action(a) {
    switch (a) {
      case 'on-create': this.create(); break;
      case 'on-join': this.join(); break;
      case 'on-leave': this.leave(); break;
      case 'on-start': this.start(); break;
      case 'on-copy': this.copyCode(); break;
      case 'on-spectate': this.client?.send({ t: 'slot', i: -1 }); break;
      default: break;
    }
  }

  async ensureClient() {
    if (this.client?.connected) return this.client;
    const name = $('#on-name').value.trim() || 'Игрок';
    const url = normalizeServerUrl($('#on-server').value);
    if (!url) throw new Error('Неверный адрес сервера');
    this.savePref();
    this.status('Подключение к ' + url.replace(/\/ws$/, '') + '…');
    const c = new NetClient();
    await c.connect(url, { name, version: onlineVersion() });
    this.client = c;
    c.on('state', (m) => this.onState(m.room));
    c.on('error', (m) => { this.error(m.msg); if (!this.room) this.status(m.msg, 'err'); });
    c.on('chat', (m) => this.onChat(m));
    c.on('start', (m) => this.onStart(m));
    c.on('close', () => {
      if (this.client !== c) return;
      this.client = null;
      if (!this.inGame) { this.room = null; this.render(); this.status('Соединение с сервером потеряно.', 'err'); }
    });
    this.status('Подключено.', 'ok');
    return c;
  }

  async create() {
    if (this.busy) return;
    this.busy = true;
    try { (await this.ensureClient()).send({ t: 'create' }); }
    catch (err) { this.status(this.hint(err), 'err'); }
    finally { this.busy = false; }
  }
  async join() {
    if (this.busy) return;
    const code = $('#on-code').value.trim().toUpperCase();
    if (!code) { this.status('Введите код комнаты.', 'err'); return; }
    this.busy = true;
    try { (await this.ensureClient()).send({ t: 'join', code }); }
    catch (err) { this.status(this.hint(err), 'err'); }
    finally { this.busy = false; }
  }
  hint(err) {
    const msg = err?.message || String(err);
    if (/подключиться|не отвечает/i.test(msg)) {
      return msg + '. Запущен ли сервер (npm run online)? Если игра открыта с другого адреса (например, статический хостинг), укажите адрес сервера в поле «Сервер».';
    }
    return msg;
  }

  /** Покинуть комнату и отключиться (кнопка «Покинуть» или «Назад»). */
  leave() {
    if (this.client) { this.client.send({ t: 'leave' }); this.client.close(); }
    this.client = null;
    this.room = null;
    this.chat = [];
    this.error('');
    this.render();
    this.status('');
  }
  /** После онлайн-боя соединение закрыто сессией — вернуть экран подключения. */
  afterGame() {
    this.inGame = false;
    this.client = null;
    this.room = null;
    this.chat = [];
    this.status('Бой завершён. Создайте новую комнату или войдите по коду.');
  }

  setSettings(v) { if (this.isHost) this.client.send({ t: 'settings', settings: v }); }

  onState(room) {
    const first = !this.room;
    this.room = room;
    if (first && !this.inGame) this.error('');
    // создатель комнаты выбирает карту по умолчанию (последнюю использованную)
    if (this.isHost && !room.settings.mapId && room.phase === 'lobby') {
      const pref = settings.online?.mapId;
      const m = MAP_LIST.find((x) => x.id === pref) || MAP_LIST[0];
      if (m) this.setSettings({ mapId: m.id, count: Math.max(2, Math.min(m.players || 2, room.slots.length)), credits: DEFAULTS.startCredits, cap: DEFAULTS.unitCap });
    }
    if (!this.inGame) this.render();
  }

  onChat(m) {
    this.chat.push(m);
    if (this.chat.length > 60) this.chat.shift();
    if (!this.inGame) this.renderChat();
  }

  onStart(m) {
    if (this.inGame) return;
    this.inGame = true;
    const cfg = gameConfigFromStart(m);
    this.app.startOnline(cfg, { client: this.client, you: m.you, turnTicks: m.turnTicks, onLeave: m.onLeave });
  }

  start() {
    if (!this.isHost) return;
    const r = this.room;
    const active = r.slots.filter((s) => s.type === 'ai' || (s.type === 'open' && s.member != null));
    if (active.length < 2) { this.error('Нужно минимум два участника боя: пригласите игроков или добавьте ИИ.'); return; }
    if (new Set(active.map((s) => s.team)).size < 2) { this.error('Нужны хотя бы две разные команды.'); return; }
    this.error('');
    this.savePref({ mapId: r.settings.mapId });
    this.client.send({ t: 'start' });
  }

  async copyCode() {
    const code = this.room?.code;
    if (!code) return;
    try { await navigator.clipboard.writeText(code); this.flash('Код скопирован'); }
    catch { this.flash('Код: ' + code); }
  }
  flash(text) { const el = $('#on-copy-ok'); if (!el) return; el.textContent = text; clearTimeout(this._fl); this._fl = setTimeout(() => { el.textContent = ''; }, 2000); }

  // ------------------------------------------------------------ отрисовка
  render() {
    const r = this.room;
    $('#on-connect').hidden = !!r;
    $('#on-lobby').hidden = !r;
    $('#on-foot').hidden = !r;
    $('#on-head-code').textContent = r ? `· комната ${r.code}` : '';
    if (!r) return;
    const host = this.isHost, me = this.client?.id;
    const st = r.settings;
    const info = MAP_LIST.find((m) => m.id === st.mapId) || null;
    // карты
    const list = $('#on-map-list');
    list.innerHTML = '';
    for (const m of MAP_LIST) {
      const b = document.createElement('button');
      b.className = 'map-item' + (m.id === st.mapId ? ' sel' : '');
      b.disabled = !host && m.id !== st.mapId;
      b.innerHTML = `<span>${esc(m.name)}</span><small>${SIZE_NAMES[m.size] || m.size || ''} · ${m.players || 2} игр.</small>`;
      if (host) b.addEventListener('click', () => {
        this.app.audio.ui('click');
        const maxP = Math.max(2, m.players || 2), minP = Math.max(2, Math.min(maxP, m.minPlayers || 2));
        this.setSettings({ mapId: m.id, count: Math.max(minP, Math.min(maxP, r.slots.length)) });
      });
      list.appendChild(b);
    }
    $('#on-map-name').textContent = info?.name || 'Карта не выбрана';
    $('#on-map-desc').textContent = info?.desc || '';
    $('#on-map-tags').innerHTML = info ? [SIZE_NAMES[info.size], `до ${info.players || 2} игроков`].filter(Boolean).map((t) => `<span class="tag">${esc(t)}</span>`).join('') : '';
    $('#on-code-big').textContent = r.code;
    // число мест
    const cnt = $('#on-count');
    const maxP = Math.max(2, info?.players || 2), minP = Math.max(2, Math.min(maxP, info?.minPlayers || 2));
    cnt.innerHTML = Array.from({ length: maxP - minP + 1 }, (_, i) => `<option value="${i + minP}">${i + minP}</option>`).join('');
    cnt.value = String(r.slots.length);
    cnt.disabled = !host;
    // места
    const box = $('#on-slots');
    box.innerHTML = '';
    const memberName = (id) => r.members.find((m) => m.id === id)?.name || '?';
    const mySlot = r.slots.findIndex((s) => s.member === me);
    r.slots.forEach((s, i) => {
      const row = document.createElement('div');
      const occupied = s.type === 'open' && s.member != null;
      row.className = 'slot on-slot' + (s.type === 'closed' ? ' closed' : '') + (s.member === me ? ' me' : '');
      let main;
      if (occupied) {
        const tags = [s.member === me ? 'вы' : '', s.member === r.hostId ? 'создатель' : ''].filter(Boolean).join(', ');
        main = `<span class="on-pname"><b>${esc(memberName(s.member))}</b>${tags ? `<small>${tags}</small>` : ''}</span>`
          + (host && s.member !== me ? '<button class="hb small" data-free title="Освободить место">✕</button>' : '');
      } else if (host) {
        const opts = [{ v: 'open', t: 'Открыто для игрока' }, ...AI_TYPES.map((a) => ({ v: 'ai:' + a.v, t: a.t })), { v: 'closed', t: 'Закрыто' }];
        const cur = s.type === 'ai' ? 'ai:' + s.ai : s.type;
        main = `<select class="type" aria-label="Место ${i + 1}">${opts.map((o) => `<option value="${o.v}" ${o.v === cur ? 'selected' : ''}>${esc(o.t)}</option>`).join('')}</select>`
          + (s.type === 'open' && mySlot !== i ? '<button class="hb small" data-take title="Занять это место">Занять</button>' : '');
      } else {
        const label = s.type === 'ai' ? (AI_TYPES.find((a) => a.v === s.ai)?.t || 'ИИ') : s.type === 'closed' ? 'Закрыто' : 'Свободно';
        main = `<span class="on-pname muted">${esc(label)}</span>` + (s.type === 'open' ? '<button class="hb small" data-take>Занять</button>' : '');
      }
      const canEdit = host || s.member === me;
      const short = innerWidth < 600;
      const teams = Array.from({ length: Math.max(2, r.slots.length) }, (_, k) => `<option value="${k}" ${k === s.team ? 'selected' : ''}>${short ? 'К' : 'Команда '}${k + 1}</option>`).join('');
      const col = TEAM_COLORS[s.color % TEAM_COLORS.length];
      row.innerHTML = `<span class="num">${i + 1}</span><div class="on-main">${main}</div>
        <select class="team" aria-label="Команда" ${canEdit ? '' : 'disabled'}>${teams}</select>
        <button class="swatch" title="Цвет: ${esc(col?.name || '')}" aria-label="Сменить цвет" ${canEdit ? '' : 'disabled'} style="background:${col?.main}"></button>`;
      $('select.type', row)?.addEventListener('change', (e) => {
        const v = e.target.value;
        this.client.send(v.startsWith('ai:') ? { t: 'setSlot', i, type: 'ai', ai: v.slice(3) } : { t: 'setSlot', i, type: v });
      });
      $('[data-free]', row)?.addEventListener('click', () => this.client.send({ t: 'setSlot', i, type: 'open' }));
      $('[data-take]', row)?.addEventListener('click', () => { this.app.audio.ui('click'); this.client.send({ t: 'slot', i }); });
      $('select.team', row).addEventListener('change', (e) => this.client.send({ t: 'setSlot', i, team: +e.target.value }));
      $('.swatch', row).addEventListener('click', () => {
        if (!canEdit) return;
        let c = s.color % TEAM_COLORS.length;
        for (let k = 0; k < TEAM_COLORS.length; k++) { c = (c + 1) % TEAM_COLORS.length; if (!r.slots.some((o) => o !== s && o.color === c)) break; }
        this.app.audio.ui('click');
        this.client.send({ t: 'setSlot', i, color: c });
      });
      box.appendChild(row);
    });
    // зрители
    const specs = r.members.filter((m) => m.slot < 0);
    $('#on-specs').innerHTML = (specs.length ? `<span>Зрители: ${specs.map((m) => esc(m.name) + (m.id === me ? ' (вы)' : '')).join(', ')}</span>` : '<span class="muted">Зрителей нет</span>')
      + (mySlot >= 0 ? '<button class="hb small" data-action="on-spectate">Смотреть зрителем</button>' : '');
    // правила
    const setv = (id, v) => { const el = $(id); el.value = String(v); el.disabled = !host; };
    setv('#on-credits', st.credits);
    setv('#on-cap', st.cap);
    setv('#on-victory', st.victory);
    setv('#on-leave', st.onLeave);
    $('#on-fog').checked = !!st.fog; $('#on-fog').disabled = !host;
    // кнопка старта
    const startBtn = $('[data-action="on-start"]');
    startBtn.hidden = !host;
    $('#on-wait-host').hidden = host;
    this.renderChat();
    this.app.renderPreview($('#on-preview'), {
      mapId: st.mapId, count: r.slots.length,
      slots: r.slots.map((s) => ({ type: s.type === 'ai' || s.member != null ? 'x' : 'closed', color: s.color % TEAM_COLORS.length })),
    });
  }

  renderChat() {
    const log = $('#on-chat-log');
    if (!log) return;
    log.innerHTML = this.chat.length
      ? this.chat.map((m) => `<div><b>${esc(m.from)}:</b> ${esc(m.text)}</div>`).join('')
      : '<div class="muted">Сообщения в комнате. Отправьте друзьям код комнаты — они войдут по нему.</div>';
    log.scrollTop = log.scrollHeight;
  }
}
