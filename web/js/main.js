// Точка входа Steel Front: настройки → меню → игра. Владелец: «Интерфейс».
import { settings, isTouchDevice } from './ui/settings.js';
import { AudioEngine } from './audio/audio.js';
import { App } from './ui/menu.js';

const body = document.body;

function showBootError(msg) {
  const b = document.getElementById('boot-error');
  if (!b) return;
  b.textContent = msg;
  b.hidden = false;
}

// Глобальная защита от системных жестов: масштаб, выделение текста, контекстное меню, «резиновая» прокрутка
function lockGestures() {
  const np = { passive: false };
  document.addEventListener('contextmenu', (e) => { if (!e.target.closest('input, textarea')) e.preventDefault(); });
  document.addEventListener('gesturestart', (e) => e.preventDefault(), np);
  document.addEventListener('gesturechange', (e) => e.preventDefault(), np);
  document.addEventListener('touchmove', (e) => {
    if (e.touches.length > 1) { e.preventDefault(); return; }
    // разрешаем прокрутку только внутри явно прокручиваемых контейнеров
    if (!e.target.closest('.scr-body, .map-list, .ugrid, .sel-multi, .cmd-row, .qrow, .end-stats, .rp-body, .rp-tabs, .rp-table, #rail, #spec-bar, .ov-card, .on-chat-log, input[type=range]')) e.preventDefault();
  }, np);
  document.addEventListener('wheel', (e) => { if (e.ctrlKey) e.preventDefault(); }, np);
  document.addEventListener('selectstart', (e) => { if (!e.target.closest?.('input, textarea')) e.preventDefault(); });
}

function registerSW() {
  if (!('serviceWorker' in navigator)) return;
  const params = new URLSearchParams(location.search);
  if (params.has('nosw')) {
    navigator.serviceWorker.getRegistrations().then((rs) => rs.forEach((r) => r.unregister())).catch(() => {});
    return;
  }
  if (location.protocol !== 'https:' && location.hostname !== 'localhost' && location.hostname !== '127.0.0.1') return;
  addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch((err) => console.warn('[sw]', err));
  });
}

function boot() {
  body.classList.toggle('touch', isTouchDevice());
  body.classList.toggle('q-low', settings.quality === 'low');
  document.documentElement.style.setProperty('--ui-scale', String(settings.uiScale || 1));
  lockGestures();
  const audio = new AudioEngine(settings);
  // разблокировка звука по первому жесту
  const unlock = () => { audio.unlock(); };
  addEventListener('pointerdown', unlock, { capture: true, passive: true });
  addEventListener('keydown', unlock, { capture: true });
  const app = new App(audio);
  window.__app = app;
  // гибридные устройства: класс touch по фактическому вводу
  addEventListener('pointerdown', (e) => {
    const t = e.pointerType !== 'mouse';
    if (t !== body.classList.contains('touch')) { body.classList.toggle('touch', t); app.session?.hud.update(performance.now(), true); }
  }, { capture: true, passive: true });
  // при сворачивании — пауза звука
  document.addEventListener('visibilitychange', () => {
    if (!audio.ctx) return;
    if (document.hidden) audio.ctx.suspend?.(); else if (audio.unlocked) audio.ctx.resume?.();
  });
  registerSW();
}

addEventListener('error', (e) => { if (e?.message && /import|module|Syntax/i.test(e.message)) showBootError('Ошибка загрузки: ' + e.message); });
try { boot(); } catch (err) { console.error(err); showBootError('Ошибка запуска: ' + (err?.stack || err)); }
