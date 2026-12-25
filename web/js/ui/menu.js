// Приложение: экраны меню, настройки, схватка, оверлеи паузы/подтверждения/итогов, запуск сессии.
import { MAP_LIST, createMap } from '../world/maps.js';
import { TerrainRenderer } from '../world/terrainRender.js';
import { TEAM_COLORS, DEFAULTS } from '../core/constants.js';
import { settings, setSetting, resetSettings, onSettings, isTouchDevice, vibrate } from './settings.js';
import { MenuBackground } from './menuBg.js';
import { Session } from './session.js';
import { mapBaseCanvas } from './minimap.js';
import { fmtTime, fmtNum } from './unitInfo.js';
import { Report } from './report.js';
import { saveLastReplay, loadLastReplay, lastReplayInfo, replayToBlob, replayFromBlob, exportName, REPLAY_EXT } from './replay.js';
import { downloadBlob, statsData, statsCsv } from './exports.js';
import { APP_VERSION } from '../core/version.js';
import { ReplayPlayer } from './replayPlayer.js';
import * as Upd from './updater.js';
import { listBots, getBot, saveBot, deleteBot, exportBots, importBots } from '../bots/store.js';
import { validateBot } from '../bots/runner.js';
import { OnlineLobby } from './online.js';

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const SLOT_TYPES = [
  { v: 'human', t: 'Вы' },
  { v: 'easy', t: 'ИИ · лёгкий' },
  { v: 'normal', t: 'ИИ · средний' },
  { v: 'hard', t: 'ИИ · сложный' },
  { v: 'brutal', t: 'ИИ · безумный' },
  { v: 'invincible', t: 'ИИ · непобедимый' },
  { v: 'closed', t: 'Закрыто' },
];
const SIZE_NAMES = { S: 'Малая', M: 'Средняя', L: 'Большая', XL: 'Огромная' };
const THEME_NAMES = { temperate: 'Умеренный', desert: 'Пустыня', arctic: 'Арктика', islands: 'Острова', archipelago: 'Архипелаг', volcanic: 'Вулкан', canyon: 'Каньон', lakes: 'Озёра', river: 'Река', continental: 'Континент', coast: 'Побережье', swamp: 'Болото', tropical: 'Тропики', delta: 'Дельта' };
const botLabel = (id) => getBot(id)?.name || 'бот';
const slotName = (type) => (type.startsWith('bot:') ? `Бот «${botLabel(type.slice(4))}»` : null);
const DIFF_NAMES = { easy: 'лёгкий', normal: 'средний', hard: 'сложный', brutal: 'безумный', invincible: 'непобедимый' };

export class App {
  constructor(audio) {
    this.audio = audio;
    this.session = null;
    this.stack = ['main'];
    this.bg = new MenuBackground($('#menu-bg'));
    this.bg.start();
    this.previewCache = new Map();
    this.ovStack = [];
    this.lastCfg = null;
    this.bindMenu();
    this.bindSettings();
    this.bindUpdater();
    this.bindBots();
    this.initSkirmish();
    this.online = new OnlineLobby(this);
    this.bindOverlay();
    this.bindPWA();
    this.applyUiSettings();
    this.refreshReplayButton();
    $('#replay-file')?.addEventListener('change', (e) => this.openReplayFile(e.target.files?.[0]));
    onSettings(() => this.applyUiSettings());
    addEventListener('keydown', (e) => {
      if (this.session || this.replayPlayer) return;
      if (e.code === 'Escape' && this.stack.length > 1) { e.preventDefault(); this.back(); }
    });
    this.audio.setMusicMood('menu');
  }

  // ---------------------------------------------------------------- навигация
  bindMenu() {
    document.addEventListener('click', (e) => {
      const go = e.target.closest('[data-go]');
      const back = e.target.closest('[data-back]');
      const act = e.target.closest('[data-action]');
      if (go || back || act) { this.audio.unlock(); this.audio.ui('click'); }
      if (go) this.go(go.dataset.go);
      else if (back) this.back();
      else if (act) this.action(act.dataset.action, act);
    });
    // Как играть — вкладки
    $$('[data-howto]').forEach((b) => b.addEventListener('click', () => this.howtoTab(b.dataset.howto)));
    if (isTouchDevice()) this.howtoTab('touch');
  }
  howtoTab(id) {
    $$('[data-howto]').forEach((x) => x.classList.toggle('active', x.dataset.howto === id));
    $$('.howto-page').forEach((p) => p.classList.toggle('active', p.dataset.page === id));
  }
  show(name) {
    $$('#menu .screen').forEach((s) => s.classList.toggle('active', s.dataset.screen === name));
    if (name === 'skirmish') this.renderSkirmish();
    if (name === 'bots') { this.renderBots(); this.botsIoStatus(''); }
    if (name === 'online') this.online.render();
    if (name === 'settings') { this.syncSettingsForm(); this.syncUpdater(); }
  }
  go(name) { this.stack.push(name); this.show(name); }
  back() {
    if (this.session && document.body.classList.contains('settings-open')) { this.closeIngameSettings(); return; }
    if (this.stack.length > 1) {
      const top = this.stack.pop();
      if (top === 'online') this.online.leave(); // «Назад» из онлайна — выйти из комнаты
    }
    this.show(this.stack[this.stack.length - 1]);
  }

  action(a, el) {
    switch (a) {
      case 'quick': this.quickBattle(); break;
      case 'start-skirmish': this.startSkirmish(); break;
      case 'fullscreen': this.toggleFullscreen(); break;
      case 'install': this.installPrompt?.prompt?.(); break;
      case 'reset-settings': resetSettings(); this.syncSettingsForm(); break;
      case 'gh-update': this.ghUpdate(); break;
      case 'gh-reset': this.ghReset(); break;
      case 'resume': this.closeOverlay(); break;
      case 'ingame-settings': this.openIngameSettings(); break;
      case 'howto-ingame': this.openIngameSettings('howto'); break;
      case 'surrender': this.confirm('Сдаться?', 'Бой будет засчитан как поражение.', () => this.session?.surrender()); break;
      case 'quit':
        if (this.session?.net) this.confirm('Покинуть онлайн-бой?', this.session.spectatorMode ? 'Вы перестанете наблюдать за боем.' : 'Вернуться в бой будет нельзя. Ваши войска останутся другим игрокам — под управлением ИИ или без приказов, как выбрано в комнате.', () => this.quitToMenu());
        else this.confirm('Выйти в меню?', 'Текущий бой будет потерян.', () => this.quitToMenu());
        break;
      case 'confirm-yes': { const fn = this.confirmFn; this.confirmFn = null; this.popOverlay(); fn?.(); break; }
      case 'confirm-no': this.popOverlay(); break;
      case 'quit-now': this.quitToMenu(); break;
      case 'restart': { const cfg = this.lastCfg; this.quitToMenu(); if (cfg) this.startGame(cfg); break; }
      case 'bot-new': this.openBotEditor(null); break;
      case 'bot-example': this.addExampleBot(); break;
      case 'bot-save': this.saveBotEditor(); break;
      case 'bot-check': this.checkBotEditor(); break;
      case 'bot-export': this.exportBotEditor(); break;
      case 'bot-delete': this.deleteBotEditor(); break;
      case 'bots-export': this.exportAllBots(); break;
      case 'bots-import': $('#bots-file').click(); break;
      case 'bot-close': $('#bot-editor').hidden = true; this.botEditId = null; this.renderBots(); break;
      case 'watch': this.closeOverlay(); if (this.session) this.session.spectating = true; break;
      case 'replay': this.replayFromSession(); break;
      case 'replay-last': this.replayLast(); break;
      case 'replay-open': $('#replay-file').value = ''; $('#replay-file').click(); break;
      case 'dl-replay': case 'dl-stats': case 'dl-csv': case 'dl-log': this.downloadEnd(a, el); break;
      case 'on-create': case 'on-join': case 'on-leave': case 'on-start': case 'on-copy': case 'on-spectate':
        if (a === 'on-leave') { this.online.leave(); this.back(); } else this.online.action(a);
        break;
      default: break;
    }
  }

  // ---------------------------------------------------------------- настройки
  applyUiSettings() {
    document.documentElement.style.setProperty('--ui-scale', String(settings.uiScale || 1));
    document.body.classList.toggle('q-low', (this.session?.quality || settings.quality) === 'low');
    this.audio.applySettings();
    const fps = document.getElementById('fps');
    if (fps && !settings.showFps) fps.hidden = true;
  }
  bindSettings() {
    const form = $('#settings-form');
    for (const inp of $$('[data-set]', form)) {
      const key = inp.dataset.set;
      const evt = inp.type === 'range' ? 'input' : 'change';
      inp.addEventListener(evt, () => {
        let v;
        if (inp.type === 'checkbox') v = inp.checked;
        else if (inp.type === 'range') v = +inp.value / (+inp.dataset.scale || 100);
        else if (key === 'uiScale') v = +inp.value;
        else v = inp.value;
        setSetting(key, v);
        if (inp.type === 'range') this.paintRange(inp);
        if (key === 'quality' && this.session) this.session.setQuality(v);
        if (key === 'sfx' || key === 'ui') this.audio.ui('click');
        if (key === 'uiScale' && this.session) setTimeout(() => this.session?.hud.layout(), 50);
      });
    }
  }
  // ---------------------------------------------------------------- обновление из GitHub
  bindUpdater() {
    const cfg = Upd.loadUpdateCfg();
    $('#upd-repo').value = cfg.repo; $('#upd-branch').value = cfg.branch; $('#upd-token').value = cfg.token;
    for (const id of ['#upd-repo', '#upd-branch', '#upd-token']) $(id).addEventListener('change', () => Upd.saveUpdateCfg(this.updCfg()));
    this.updBusy = false;
    this.syncUpdater();
  }
  updCfg() { return { repo: $('#upd-repo').value.trim(), branch: $('#upd-branch').value.trim(), token: $('#upd-token').value.trim() }; }
  updStatus(text, cls = '') { const el = $('#upd-status'); el.textContent = text; el.className = 'upd-status' + (cls ? ' ' + cls : ''); delete el.dataset.hint; }
  updProgress(f) {
    const bar = $('#upd-bar');
    bar.hidden = f == null;
    if (f != null) bar.firstElementChild.style.width = Math.round(f * 100) + '%';
  }
  syncUpdater() {
    const m = Upd.installedMeta();
    $('#upd-cur').textContent = m
      ? `v${Upd.APP_VERSION} · GitHub ${m.branch}@${m.sha.slice(0, 7)}${m.date ? ' · ' + Upd.fmtDate(m.date) : ''}`
      : `v${Upd.APP_VERSION} · сервер`;
    $('#upd-reset').textContent = m ? 'Вернуть версию сервера' : 'Перезагрузить с сервера';
    const v = $('#app-version'); if (v) v.textContent = Upd.versionLabel() + ' · офлайн-готово';
    // подсказка без Service Worker (пересчитывается при каждом открытии: SW мог подключиться позже)
    const st = $('#upd-status');
    if (!this.updBusy && (!st.textContent || st.dataset.hint)) {
      const hint = Upd.canOverride() ? '' : 'Установка из GitHub доступна, когда игра открыта по HTTPS (офлайн-режим). Сейчас можно только перезагрузить с сервера.';
      this.updStatus(hint);
      if (hint) st.dataset.hint = '1';
    }
  }
  async ghUpdate() {
    if (this.updBusy) return;
    const cfg = this.updCfg();
    Upd.saveUpdateCfg(cfg);
    this.updBusy = true; $('#upd-panel').classList.add('busy');
    this.updProgress(null);
    try {
      this.updStatus('Проверка GitHub…');
      const latest = await Upd.checkLatest(cfg);
      const m = Upd.installedMeta();
      const desc = `${cfg.branch}@${latest.sha.slice(0, 7)}${latest.date ? ' · ' + Upd.fmtDate(latest.date) : ''}${latest.message ? '\n«' + latest.message + '»' : ''}`;
      if (m && m.sha === latest.sha && m.repo === cfg.repo && await Upd.overrideActive()) {
        this.updStatus('Установлена последняя версия: ' + desc, 'ok');
        return;
      }
      if (!Upd.canOverride()) throw new Error('Найдена версия ' + desc + '\nУстановить её можно только когда игра открыта по HTTPS (офлайн-режим, Service Worker).');
      this.updProgress(0);
      const meta = await Upd.installFromGitHub(cfg, latest, (d, t, txt) => { this.updStatus(txt); this.updProgress(t ? d / t : 0); });
      this.updProgress(1);
      this.updStatus(`Установлено: ${desc}\nФайлов: ${meta.files}. Перезапуск…`, 'ok');
      this.syncUpdater();
      this.reloadSoon();
    } catch (err) {
      this.updProgress(null);
      this.updStatus(err?.message || String(err), 'err');
    } finally {
      this.updBusy = false; $('#upd-panel').classList.remove('busy');
    }
  }
  async ghReset() {
    if (this.updBusy) return;
    if (!navigator.onLine) { this.updStatus('Нет сети: версию сервера сейчас не загрузить.', 'err'); return; }
    this.updBusy = true; $('#upd-panel').classList.add('busy');
    this.updStatus('Очистка кэша…');
    try { await Upd.resetToServer(); } catch { /* ignore */ }
    this.updStatus('Загрузка версии сервера…', 'ok');
    this.updBusy = false; $('#upd-panel').classList.remove('busy');
    this.syncUpdater();
    this.reloadSoon();
  }
  reloadSoon() {
    const go = () => setTimeout(() => location.reload(), 600);
    if (this.session) this.confirm('Перезапустить игру?', 'Новая версия загрузится после перезапуска. Текущий бой будет потерян.', go);
    else go();
  }
  paintRange(inp) {
    const p = (inp.value - inp.min) / (inp.max - inp.min) * 100;
    inp.style.setProperty('--p', p + '%');
    const out = inp.parentElement.querySelector('output');
    if (out) out.textContent = String(Math.round(inp.value));
  }
  syncSettingsForm() {
    for (const inp of $$('#settings-form [data-set]')) {
      const v = settings[inp.dataset.set];
      if (inp.type === 'checkbox') inp.checked = !!v;
      else if (inp.type === 'range') { inp.value = Math.round(v * (+inp.dataset.scale || 100)); this.paintRange(inp); }
      else inp.value = String(v);
    }
  }

  // ---------------------------------------------------------------- схватка
  initSkirmish() {
    const maps = MAP_LIST.length ? MAP_LIST : [{ id: undefined, name: 'Карта', players: 2, size: 'M' }];
    const saved = settings.skirmish;
    const mapOk = saved && maps.some((m) => m.id === saved.mapId);
    this.sk = mapOk ? { ...saved, slots: saved.slots.map((s) => ({ ...s })) } : {
      mapId: maps[0].id, count: 2, credits: DEFAULTS.startCredits, cap: DEFAULTS.unitCap, fog: DEFAULTS.fog, victory: DEFAULTS.victory, slots: [],
    };
    this.normalizeSlots();
    $('#sk-count').addEventListener('change', (e) => { this.sk.count = +e.target.value; this.normalizeSlots(); this.renderSkirmish(); });
    $('#sk-credits').addEventListener('change', (e) => { this.sk.credits = +e.target.value; });
    $('#sk-cap').addEventListener('change', (e) => { this.sk.cap = +e.target.value; });
    $('#sk-victory').addEventListener('change', (e) => { this.sk.victory = e.target.value; });
    $('#sk-fog').addEventListener('change', (e) => { this.sk.fog = e.target.checked; });
    $('#sk-spectate').addEventListener('change', (e) => { this.sk.spectate = e.target.checked; this.normalizeSlots(); this.renderSkirmish(); });
  }
  mapInfo(id) { return MAP_LIST.find((m) => m.id === id) || MAP_LIST[0] || { id, name: 'Карта', players: 2, size: 'M' }; }
  normalizeSlots() {
    const sk = this.sk;
    const info = this.mapInfo(sk.mapId);
    const maxP = Math.max(2, info.players || 2), minP = Math.max(2, Math.min(maxP, info.minPlayers || 2));
    sk.count = Math.max(minP, Math.min(maxP, sk.count || 2));
    const slots = sk.slots || [];
    for (let i = slots.length; i < sk.count; i++) {
      slots.push({ type: i === 0 ? 'human' : 'normal', team: i, color: this.freeColor(slots) });
    }
    slots.length = sk.count;
    // ровно один «Вы» — в первом найденном
    let hum = slots.findIndex((s) => s.type === 'human');
    if (hum < 0) slots[0].type = 'human';
    slots.forEach((s, i) => { if (s.type === 'human' && i !== (hum < 0 ? 0 : hum)) s.type = 'normal'; });
    // бот удалён — слот становится обычным ИИ
    slots.forEach((s) => { if (s.type?.startsWith('bot:') && !getBot(s.type.slice(4))) s.type = 'normal'; });
    sk.slots = slots;
    // наблюдение: «Вы» не участвует — все места у ИИ
    if (sk.spectate) slots.forEach((s) => { if (s.type === 'human') s.type = 'normal'; });
  }
  freeColor(slots) {
    for (let c = 0; c < TEAM_COLORS.length; c++) if (!slots.some((s) => s.color === c)) return c;
    return 0;
  }

  renderSkirmish() {
    const sk = this.sk;
    // карты
    const list = $('#map-list');
    list.innerHTML = '';
    for (const m of MAP_LIST) {
      const b = document.createElement('button');
      b.className = 'map-item' + (m.id === sk.mapId ? ' sel' : '');
      b.innerHTML = `<span>${esc(m.name)}</span><small>${SIZE_NAMES[m.size] || m.size || ''} · ${m.players || 2} игр.</small>`;
      b.addEventListener('click', () => { this.audio.ui('click'); sk.mapId = m.id; this.normalizeSlots(); this.renderSkirmish(); });
      list.appendChild(b);
    }
    const info = this.mapInfo(sk.mapId);
    $('#map-name').textContent = info.name || '—';
    $('#map-desc').textContent = info.desc || '';
    $('#map-tags').innerHTML = [SIZE_NAMES[info.size], info.theme && (THEME_NAMES[info.theme] || info.theme), `до ${info.players || 2} игроков`]
      .filter(Boolean).map((t) => `<span class="tag">${esc(t)}</span>`).join('');
    // число игроков
    const cnt = $('#sk-count');
    const maxP = Math.max(2, info.players || 2), minP = Math.max(2, Math.min(maxP, info.minPlayers || 2));
    cnt.innerHTML = Array.from({ length: maxP - minP + 1 }, (_, i) => `<option value="${i + minP}">${i + minP}</option>`).join('');
    cnt.value = String(sk.count);
    // слоты
    const box = $('#slots');
    box.innerHTML = '';
    sk.slots.forEach((s, i) => {
      const row = document.createElement('div');
      row.className = 'slot' + (s.type === 'closed' ? ' closed' : '');
      const botTypes = listBots().map((b) => ({ v: 'bot:' + b.id, t: 'Бот · ' + b.name }));
      const allTypes = [...SLOT_TYPES.slice(0, -1), ...botTypes, SLOT_TYPES[SLOT_TYPES.length - 1]];
      const types = allTypes.filter((t) => (t.v !== 'closed' || i > 0) && !(sk.spectate && t.v === 'human'))
        .map((t) => `<option value="${t.v}" ${t.v === s.type ? 'selected' : ''}>${esc(t.t)}</option>`).join('');
      const short = innerWidth < 600;
      const teams = Array.from({ length: Math.max(2, sk.count) }, (_, k) => `<option value="${k}" ${k === s.team ? 'selected' : ''}>${short ? 'К' : 'Команда '}${k + 1}</option>`).join('');
      row.innerHTML = `<span class="num">${i + 1}</span><select class="type" aria-label="Игрок ${i + 1}">${types}</select>
        <select class="team" aria-label="Команда">${teams}</select>
        <button class="swatch" title="Цвет: ${TEAM_COLORS[s.color]?.name || ''}" aria-label="Сменить цвет" style="background:${TEAM_COLORS[s.color]?.main}"></button>`;
      $('.type', row).addEventListener('change', (e) => {
        const v = e.target.value;
        if (v === 'human') sk.slots.forEach((o) => { if (o.type === 'human') o.type = 'normal'; });
        s.type = v; this.renderSkirmish();
      });
      $('.team', row).addEventListener('change', (e) => { s.team = +e.target.value; });
      $('.swatch', row).addEventListener('click', () => {
        let c = s.color;
        for (let k = 0; k < TEAM_COLORS.length; k++) { c = (c + 1) % TEAM_COLORS.length; if (!sk.slots.some((o) => o !== s && o.color === c)) break; }
        s.color = c; this.audio.ui('click'); this.renderSkirmish();
      });
      box.appendChild(row);
    });
    $('#sk-credits').value = String(sk.credits);
    if (!$('#sk-credits').value) $('#sk-credits').value = '4000';
    $('#sk-cap').value = String(sk.cap);
    if (!$('#sk-cap').value) $('#sk-cap').value = '250';
    $('#sk-victory').value = sk.victory;
    $('#sk-fog').checked = !!sk.fog;
    $('#sk-spectate').checked = !!sk.spectate;
    document.querySelector('[data-action="start-skirmish"] b').textContent = sk.spectate ? 'Смотреть бой' : 'В бой';
    $('#sk-error').textContent = '';
    this.renderPreview();
  }

  /** Превью карты со стартовыми позициями. st = {mapId, count, slots:[{type, color}]} (схватка или лобби онлайна). */
  renderPreview(cv = $('#map-preview'), st = this.sk) {
    const sk = st;
    const g = cv.getContext('2d');
    const S = 256;
    if (cv.width !== S * 2) { cv.width = cv.height = S * 2; }
    g.setTransform(2, 0, 0, 2, 0, 0);
    g.fillStyle = '#070b10'; g.fillRect(0, 0, S, S);
    const key = sk.mapId + ':' + sk.count;
    cv._pvKey = key;
    const draw = (entry) => {
      if (cv._pvKey !== key) return;
      g.setTransform(2, 0, 0, 2, 0, 0);
      g.fillStyle = '#070b10'; g.fillRect(0, 0, S, S);
      if (!entry) { g.fillStyle = '#8d9bb0'; g.font = '14px system-ui'; g.textAlign = 'center'; g.fillText('Нет превью', S / 2, S / 2); return; }
      const { img, map } = entry;
      const k = Math.min(S / map.width, S / map.height);
      const w = map.width * k, h = map.height * k, ox = (S - w) / 2, oy = (S - h) / 2;
      g.imageSmoothingEnabled = true;
      g.drawImage(img, ox, oy, w, h);
      g.fillStyle = '#5eead4';
      for (const p of map.pools || []) { g.beginPath(); g.arc(ox + p.x * k, oy + p.y * k, 2, 0, Math.PI * 2); g.fill(); }
      (map.starts || []).slice(0, sk.count).forEach((st, i) => {
        const s = sk.slots[i];
        const col = s && s.type !== 'closed' ? TEAM_COLORS[s.color]?.main : '#555';
        const x = ox + st.x * k, y = oy + st.y * k;
        g.fillStyle = 'rgba(0,0,0,.55)'; g.beginPath(); g.arc(x, y, 11, 0, Math.PI * 2); g.fill();
        g.fillStyle = col; g.beginPath(); g.arc(x, y, 9, 0, Math.PI * 2); g.fill();
        g.fillStyle = '#fff'; g.font = '800 11px system-ui'; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText(String(i + 1), x, y + 0.5);
      });
    };
    if (this.previewCache.has(key)) { draw(this.previewCache.get(key)); return; }
    g.fillStyle = '#8d9bb0'; g.font = '13px system-ui'; g.textAlign = 'center'; g.fillText('Загрузка карты…', S / 2, S / 2);
    setTimeout(() => {
      let entry = null;
      try {
        const map = createMap(sk.mapId, 12345, sk.count);
        let tr = null;
        try { tr = new TerrainRenderer(map); } catch { tr = null; }
        entry = { map: { width: map.width, height: map.height, pools: map.pools, starts: map.starts }, img: mapBaseCanvas(map, tr) };
      } catch (err) { console.error('[preview]', err); }
      this.previewCache.set(key, entry);
      draw(entry);
    }, 20);
  }

  buildConfig() {
    const sk = this.sk;
    const active = sk.slots.map((s, i) => ({ ...s, i })).filter((s) => s.type !== 'closed');
    if (active.length < 2) return { error: 'Нужно минимум два игрока' };
    if (new Set(active.map((s) => s.team)).size < 2) return { error: 'Нужны хотя бы две разные команды' };
    if (sk.spectate) {
      // битва ИИ: локального игрока нет (localPlayer = -1), камера — наблюдатель
      const players = active.map((s, k) => this.slotPlayer(s, slotName(s.type) ? `${k + 1} · ${slotName(s.type)}` : `ИИ ${k + 1} · ${DIFF_NAMES[s.type] || s.type}`));
      return { mapId: sk.mapId, players, localPlayer: -1, spectator: true, startCredits: sk.credits, unitCap: sk.cap, fog: sk.fog, victory: sk.victory };
    }
    const human = active.find((s) => s.type === 'human');
    if (!human) return { error: 'Нужен слот «Вы»' };
    // «Вы» — первым (localPlayer = 0), стартовые позиции сохраняем порядком
    const players = active.map((s) => this.slotPlayer(s, s.type === 'human' ? 'Вы' : (slotName(s.type) || `ИИ (${DIFF_NAMES[s.type] || s.type})`)));
    return {
      mapId: sk.mapId, players, localPlayer: active.indexOf(human),
      startCredits: sk.credits, unitCap: sk.cap, fog: sk.fog, victory: sk.victory,
    };
  }
  /** Запись игрока для Game из слота схватки (бот — с кодом из хранилища). */
  slotPlayer(s, name) {
    const p = { name, team: s.team, colorIndex: s.color, ai: s.type === 'human' ? null : s.type };
    if (s.type.startsWith('bot:')) {
      const b = getBot(s.type.slice(4));
      if (b) { p.ai = 'bot'; p.bot = { id: b.id, name: b.name, code: b.code }; } else p.ai = 'normal';
    }
    if (this.sk.spectate && s.type === 'human') p.ai = 'normal';
    return p;
  }
  startSkirmish() {
    const cfg = this.buildConfig();
    if (cfg.error) { $('#sk-error').textContent = cfg.error; this.audio.ui('error'); vibrate([20, 40, 20]); return; }
    setSetting('skirmish', JSON.parse(JSON.stringify(this.sk)));
    this.startGame(cfg);
  }
  quickBattle() {
    const pool = MAP_LIST.filter((m) => (m.players || 2) >= 2 && (m.minPlayers || 2) <= 2);
    const small = pool.filter((m) => ['S', 'M'].includes(m.size));
    const list = small.length ? small : pool;
    const m = list[Math.floor(Math.random() * list.length)] || MAP_LIST[0];
    const c2 = (Math.floor(Math.random() * (TEAM_COLORS.length - 1)) + 1);
    this.startGame({
      mapId: m?.id, localPlayer: 0,
      players: [{ name: 'Вы', team: 0, colorIndex: 0, ai: null }, { name: 'ИИ (средний)', team: 1, colorIndex: c2, ai: 'normal' }],
      startCredits: DEFAULTS.startCredits, unitCap: DEFAULTS.unitCap, fog: true, victory: 'buildings',
    });
  }

  // ---------------------------------------------------------------- боты
  bindBots() {
    this.botEditId = null;
    $('#bot-file').addEventListener('change', async (e) => {
      const f = e.target.files?.[0];
      e.target.value = '';
      if (!f) return;
      try {
        const code = await f.text();
        this.openBotEditor(null, { name: f.name.replace(/\.(m?js|txt)$/i, ''), code });
        this.checkBotEditor(true);
      } catch (err) { this.botStatus('Не удалось прочитать файл: ' + (err?.message || err), 'err'); }
    });
    $('#bots-file').addEventListener('change', (e) => {
      const f = e.target.files?.[0];
      if (f) this.importAllBots(f).finally(() => { e.target.value = ''; }); // сброс — чтобы тот же файл можно было выбрать снова
    });
  }
  botsIoStatus(text, cls = '') { const el = $('#bots-io-status'); el.textContent = text; el.className = 'upd-status' + (cls ? ' ' + cls : ''); }
  /** Все сохранённые боты — одним файлом. */
  async exportAllBots() {
    const n = listBots().length;
    if (!n) { this.botsIoStatus('Экспортировать нечего: ботов пока нет.', 'err'); return; }
    // в файл идут сохранённые боты — предупредить, если в открытом редакторе есть несохранённый код
    const code = $('#bot-code').value;
    const unsaved = !$('#bot-editor').hidden && code.trim() && code !== getBot(this.botEditId)?.code;
    try {
      const blob = new Blob([exportBots()], { type: 'application/json' });
      if (!await downloadBlob(blob, exportName('bots', '.json'))) return;
      this.botsIoStatus(`Ботов в файле: ${n}.` + (unsaved ? ' Несохранённый код из редактора в файл не попал — нажмите «Сохранить» и повторите экспорт.' : ''), unsaved ? 'err' : 'ok');
    } catch (err) { this.botsIoStatus('Не удалось экспортировать: ' + (err?.message || err), 'err'); }
  }
  async importAllBots(file) {
    try {
      const r = importBots(await file.text());
      this.renderBots();
      const parts = [`Добавлено ботов: ${r.added}`];
      if (r.skipped) parts.push(`уже были: ${r.skipped}`);
      if (r.bad) parts.push(`повреждены и пропущены: ${r.bad}`);
      this.botsIoStatus(parts.join(', ') + '.', r.bad ? 'err' : 'ok');
    } catch (err) { this.botsIoStatus('Не удалось импортировать: ' + (err?.message || err), 'err'); }
  }
  renderBots() {
    const box = $('#bots-list');
    const bots = listBots();
    box.innerHTML = bots.length ? '' : '<div class="empty">Пока нет ботов. Добавьте пример или вставьте код от нейросети.</div>';
    for (const b of bots) {
      const v = validateBot(b.code);
      const row = document.createElement('div');
      row.className = 'bot-item' + (b.id === this.botEditId ? ' sel' : '');
      row.innerHTML = `<div><b>${esc(b.name)}</b><small>${(b.code.length / 1024).toFixed(1)} КБ · ${new Date(b.updated || b.created).toLocaleString('ru-RU')}${v.ok ? '' : ' · <span class="bad">ошибка в коде</span>'}</small></div><span>›</span>`;
      row.addEventListener('click', () => { this.audio.ui('click'); this.openBotEditor(b.id); });
      box.appendChild(row);
    }
  }
  openBotEditor(id, preset = null) {
    const b = id ? getBot(id) : null;
    this.botEditId = b ? b.id : null;
    $('#bot-editor').hidden = false;
    $('#bot-ed-title').textContent = b ? 'Редактирование бота' : 'Новый бот';
    $('#bot-name').value = preset?.name ?? b?.name ?? '';
    $('#bot-code').value = preset?.code ?? b?.code ?? '';
    $('[data-action="bot-delete"]').hidden = !b;
    this.botStatus('');
    this.renderBots();
    $('#bot-editor').scrollIntoView?.({ behavior: 'smooth', block: 'start' });
  }
  botStatus(text, cls = '') { const el = $('#bot-status'); el.textContent = text; el.className = 'upd-status' + (cls ? ' ' + cls : ''); }
  checkBotEditor(fillName = false) {
    const v = validateBot($('#bot-code').value);
    if (v.ok) {
      if ((fillName || !$('#bot-name').value.trim()) && v.name) $('#bot-name').value = v.name;
      this.botStatus(`Код в порядке: init ${v.hasInit ? '✓' : '—'}, update ✓, onEvent ${v.hasOnEvent ? '✓' : '—'}`, 'ok');
    } else this.botStatus('Ошибка: ' + v.error, 'err');
    return v;
  }
  saveBotEditor() {
    const code = $('#bot-code').value;
    const v = validateBot(code);
    let name = $('#bot-name').value.trim() || v.name || 'Бот';
    try {
      const rec = saveBot({ id: this.botEditId, name, code });
      this.botEditId = rec.id;
      $('#bot-name').value = rec.name;
      $('[data-action="bot-delete"]').hidden = false;
      $('#bot-ed-title').textContent = 'Редактирование бота';
      this.botStatus(v.ok ? 'Сохранено. Выберите «Бот · ' + rec.name + '» в слоте схватки.' : 'Сохранено, но в коде ошибка: ' + v.error, v.ok ? 'ok' : 'err');
      this.renderBots();
    } catch (err) { this.botStatus(err?.message || String(err), 'err'); }
  }
  exportBotEditor() {
    const name = ($('#bot-name').value.trim() || 'bot').replace(/[^\p{L}\p{N}_-]+/gu, '_');
    const blob = new Blob([$('#bot-code').value], { type: 'text/javascript' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name + '.js';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
  deleteBotEditor() {
    const id = this.botEditId;
    if (!id) return;
    this.confirm('Удалить бота?', `«${getBot(id)?.name || ''}» будет удалён из браузера.`, () => {
      deleteBot(id);
      this.botEditId = null;
      $('#bot-editor').hidden = true;
      this.renderBots();
    });
  }
  async addExampleBot() {
    try {
      const r = await fetch('bots/example-bot.js', { cache: 'no-cache' });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const code = await r.text();
      const v = validateBot(code);
      const rec = saveBot({ name: v.name || 'Пример', code });
      this.openBotEditor(rec.id);
      this.botStatus('Пример добавлен.', 'ok');
    } catch (err) {
      this.openBotEditor(null);
      this.botStatus('Не удалось загрузить пример: ' + (err?.message || err), 'err');
    }
  }

  // ---------------------------------------------------------------- игра
  /** Онлайн-бой: cfg из лобби, net = {client, you, turnTicks, onLeave} (см. ui/online.js, ui/netplay.js). */
  startOnline(cfg, net) {
    this.stack = ['main'];
    this.startGame(cfg, { net });
    if (!this.session) { net.client.close(); this.online.afterGame(); }
  }
  startGame(cfg, opts = {}) {
    this.audio.unlock();
    this.lastCfg = opts.net ? null : cfg;
    let s;
    try {
      s = new Session(this, cfg, opts);
    } catch (err) {
      console.error('[startGame]', err);
      this.bootError('Не удалось начать бой: ' + (err?.stack || err));
      document.getElementById('hud').hidden = true;
      return;
    }
    this.session = s;
    window.__session = s; window.__game = s.game; // для отладки и тестов
    document.body.classList.remove('in-menu');
    document.body.classList.add('in-game');
    this.bg.stop();
    s.start();
    this.maybeRotateHint();
  }
  quitToMenu() {
    this.keepReplay(this.session, 20);
    const wasOnline = !!this.session?.online;
    this.ovStack = [];
    $('#overlay').hidden = true;
    $$('.ov-card').forEach((c) => c.classList.remove('active'));
    document.body.classList.remove('settings-open');
    this.report?.destroy(); this.report = null;
    if (this.session) { this.session.destroy(); this.session = null; window.__session = null; window.__game = null; }
    document.body.classList.remove('in-game');
    document.body.classList.add('in-menu');
    this.stack = ['main'];
    if (wasOnline) { this.online.afterGame(); this.stack.push('online'); }
    this.show(this.stack.at(-1));
    this.bg.resize();
    this.bg.start();
    this.audio.setMusicMood('menu');
    $('#rotate-hint').hidden = true;
  }
  bootError(msg) {
    const b = $('#boot-error');
    b.textContent = msg;
    b.hidden = false;
    setTimeout(() => { b.hidden = true; }, 12000);
  }

  // ---------------------------------------------------------------- оверлеи
  bindOverlay() {
    $('#overlay').addEventListener('pointerdown', (e) => { if (e.target.id === 'overlay' && this.ovStack.at(-1) === 'pause') this.closeOverlay(); });
  }
  showOverlay(name) {
    $('#overlay').hidden = false;
    $('#rotate-hint').hidden = true;
    $$('.ov-card').forEach((c) => c.classList.toggle('active', c.dataset.ov === name));
    this.session?.setOverlay(true);
  }
  pushOverlay(name) { this.ovStack.push(name); this.showOverlay(name); }
  popOverlay() {
    this.ovStack.pop();
    if (this.ovStack.length) this.showOverlay(this.ovStack.at(-1));
    else this.closeOverlay();
  }
  closeOverlay() {
    this.ovStack = [];
    $('#overlay').hidden = true;
    $$('.ov-card').forEach((c) => c.classList.remove('active'));
    this.session?.setOverlay(false);
  }
  openPause(session) {
    if (this.ovStack.length) return;
    const sur = $('[data-action="surrender"]');
    if (sur) sur.hidden = !!session?.spectatorMode;
    // онлайн: бой не останавливается, пока открыто меню
    const title = $('[data-ov="pause"] h2');
    if (title) title.textContent = session?.net ? 'Меню · бой идёт' : 'Пауза';
    this.audio.ui('click');
    this.pushOverlay('pause');
  }
  onEscapeOverlay() {
    if (document.body.classList.contains('settings-open')) { this.closeIngameSettings(); return; }
    const top = this.ovStack.at(-1);
    if (top === 'pause') this.closeOverlay();
    else if (top === 'confirm') this.popOverlay();
  }
  confirm(title, text, fn) {
    $('#confirm-title').textContent = title;
    $('#confirm-text').textContent = text;
    this.confirmFn = fn;
    this.pushOverlay('confirm');
  }
  openIngameSettings(screen = 'settings') {
    document.body.classList.add('settings-open');
    $('#overlay').hidden = true;
    this.show(screen);
  }
  closeIngameSettings() {
    document.body.classList.remove('settings-open');
    $$('#menu .screen').forEach((s) => s.classList.remove('active'));
    $('#overlay').hidden = false;
    this.showOverlay(this.ovStack.at(-1) || 'pause');
  }

  showEnd(session, win) {
    if (session !== this.session) return;
    const g = session.game, spectator = !!session.spectatorMode;
    const winners = g.players.filter((p) => g.winnerTeam != null && p.team === g.winnerTeam);
    const badge = $('#end-badge');
    if (spectator) {
      badge.className = 'end-badge win';
      badge.textContent = '◉';
      $('#end-title').textContent = g.over ? (winners.length ? `Победа: ${winners.map((p) => p.name).join(', ')}` : 'Ничья') : 'Итоги боя';
    } else {
      badge.className = 'end-badge ' + (win ? 'win' : 'lose');
      badge.textContent = win ? '★' : '✕';
      $('#end-title').textContent = win ? 'Победа' : 'Поражение';
    }
    $('#end-sub').textContent = `Время боя: ${fmtTime(g.time)} · ${this.mapInfo(g.map.id)?.name || g.map.name || ''} · игроков: ${g.players.length}`;
    this.report?.destroy();
    this.report = null;
    try {
      this.report = new Report($('#end-report'), session, { win, spectator });
      this.report.render();
    } catch (err) {
      console.error('[report]', err);
      $('#end-report').textContent = 'Не удалось построить отчёт: ' + (err?.message || err);
    }
    $('#btn-watch').hidden = g.over;
    const again = $('[data-action="restart"]');
    if (again) again.hidden = !!session.online;
    $('#btn-replay').hidden = !(session.replay && session.replay.nFrames > 2);
    $('#dl-replay').hidden = $('#btn-replay').hidden;
    this.keepReplay(session, 0);
    this.ovStack = ['end'];
    this.showOverlay('end');
    if (!spectator) this.audio.ui(win ? 'win' : 'lose');
  }

  // ---------------------------------------------------------------- реплей
  /** Запомнить реплей боя (в памяти и в IndexedDB как «последний бой»), если бой длился дольше minSec. */
  keepReplay(session, minSec = 0) {
    const rec = session?.replay;
    if (!rec || rec.nFrames < 3 || session.game.time < minSec) return null;
    if (rec._keptTick === session.game.tick && this.lastReplay) return this.lastReplay;
    let data;
    try { data = rec.data(); } catch (err) { console.warn('[replay]', err); return null; }
    rec._keptTick = session.game.tick;
    this.lastReplay = data;
    saveLastReplay(data).then(() => this.refreshReplayButton()).catch((err) => { console.warn('[replay save]', err); this.refreshReplayButton(); });
    return data;
  }
  /** Кнопки «Скачать» в итогах боя: реплей, статистика (JSON), таблица (CSV), лог (TXT). */
  async downloadEnd(kind, btn) {
    const s = this.session;
    if (!s) return;
    const g = s.game, map = g.map.name || g.map.id, at = s.replay?.startedAt || Date.now();
    if (btn) btn.disabled = true;
    try {
      let blob, name;
      if (kind === 'dl-replay') {
        const data = this.keepReplay(s, 0) || this.lastReplay;
        if (!data) throw new Error('реплей не записан');
        blob = await replayToBlob(data); name = exportName(map, REPLAY_EXT, at);
      } else if (kind === 'dl-stats') {
        blob = new Blob([JSON.stringify(statsData(s), null, 1)], { type: 'application/json' }); name = exportName(map, '-stats.json', at);
      } else if (kind === 'dl-csv') {
        blob = new Blob([statsCsv(s)], { type: 'text/csv;charset=utf-8' }); name = exportName(map, '-stats.csv', at);
      } else {
        const text = s.log ? s.log.text({ version: APP_VERSION, userAgent: navigator.userAgent }) : 'Лог не записан\n';
        blob = new Blob([text], { type: 'text/plain;charset=utf-8' }); name = exportName(map, '-log.txt', at);
      }
      await downloadBlob(blob, name);
    } catch (err) {
      console.error('[download]', err);
      this.bootError('Не удалось скачать: ' + (err?.message || err));
    } finally { if (btn) btn.disabled = false; }
  }
  async openReplayFile(file) {
    if (!file || this.session || this.replayPlayer) return;
    let data;
    try { data = await replayFromBlob(file); }
    catch (err) { this.bootError('Не удалось открыть реплей: ' + (err?.message || err)); return; }
    this.playReplay(data);
  }
  async refreshReplayButton() {
    const btn = $('#btn-replay-last');
    if (!btn) return;
    let info = null;
    try { info = await lastReplayInfo(); } catch { info = null; }
    if (!info && this.lastReplay) {
      const h = this.lastReplay.header;
      info = { mapName: h.mapName, seconds: h.endTick / 30 };
    }
    btn.hidden = !info;
    if (info) $('#replay-last-sub').textContent = `Последний бой · ${info.mapName || 'карта'} · ${fmtTime(info.seconds)} · ×4`;
  }
  replayFromSession() {
    const data = this.keepReplay(this.session, 0) || this.lastReplay;
    if (!data) return;
    this.quitToMenu();
    this.playReplay(data);
  }
  async replayLast() {
    let data = this.lastReplay;
    if (!data) {
      try { data = await loadLastReplay(); } catch (err) { console.warn('[replay load]', err); data = null; }
    }
    if (!data) { this.bootError('Реплей не найден.'); this.refreshReplayButton(); return; }
    this.playReplay(data);
  }
  playReplay(data) {
    if (this.replayPlayer || this.session) return;
    try {
      this.bg.stop();
      document.body.classList.remove('in-menu');
      this.replayPlayer = new ReplayPlayer(this, data, { onExit: () => this.closeReplay() });
      window.__replay = this.replayPlayer;
      this.replayPlayer.start();
    } catch (err) {
      console.error('[replay]', err);
      this.replayPlayer?.destroy?.();
      this.closeReplay();
      this.bootError('Не удалось открыть реплей: ' + (err?.message || err));
    }
  }
  closeReplay() {
    this.replayPlayer = null; window.__replay = null;
    document.body.classList.add('in-menu');
    this.stack = ['main'];
    this.show('main');
    this.bg.resize();
    this.bg.start();
    this.refreshReplayButton();
  }

  // ---------------------------------------------------------------- PWA, экран
  bindPWA() {
    addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      this.installPrompt = e;
      const b = $('[data-action="install"]'); if (b) b.hidden = false;
    });
    const canFs = !!(document.fullscreenEnabled || document.webkitFullscreenEnabled);
    document.body.classList.toggle('can-fs', canFs);
    if (!canFs) { const b = $('[data-action="fullscreen"]'); if (b) b.hidden = true; }
  }
  async toggleFullscreen() {
    const d = document, el = d.documentElement;
    try {
      if (d.fullscreenElement || d.webkitFullscreenElement) {
        await (d.exitFullscreen || d.webkitExitFullscreen).call(d);
      } else {
        await (el.requestFullscreen || el.webkitRequestFullscreen).call(el, { navigationUI: 'hide' });
        // фиксируем текущую ориентацию, если поддерживается
        const type = screen.orientation?.type || '';
        if (screen.orientation?.lock && isTouchDevice()) screen.orientation.lock(type.startsWith('portrait') ? 'portrait' : 'landscape').catch(() => {});
      }
    } catch (err) { console.warn('[fullscreen]', err); }
  }
  maybeRotateHint() {
    const hint = $('#rotate-hint');
    if (sessionStorage.getItem('sf.rot') || !isTouchDevice() || innerWidth > innerHeight || innerWidth > 700) return;
    hint.hidden = false;
    const close = () => { hint.hidden = true; sessionStorage.setItem('sf.rot', '1'); };
    $('#rotate-x').onclick = close;
    setTimeout(close, 6000);
    const onR = () => { if (innerWidth > innerHeight) { close(); removeEventListener('resize', onR); } };
    addEventListener('resize', onR);
  }
}
