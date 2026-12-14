// Настройки игрока (localStorage). Владелец: «Интерфейс».
const KEY = 'steelfront.settings.v1';

export const isTouchDevice = () =>
  (typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches) || (navigator.maxTouchPoints || 0) > 0;

export function defaultSettings() {
  const touch = isTouchDevice();
  return {
    master: 0.8, sfx: 0.8, music: 0.35, ui: 0.7, musicOn: true,
    quality: touch ? 'medium' : 'high', autoQuality: true,
    hpBars: 'damaged', showFps: false,
    scrollSpeed: 1, edgeScroll: true, inertia: true, vibrate: true,
    uiScale: 1, lang: 'ru',
    mapIcons: 0.4, // размер значков на миникарте и в стратегическом обзоре (доля от прежнего)
    skirmish: null, // последняя конфигурация схватки
    online: null,   // онлайн: {name, server, mapId} — имя игрока, адрес сервера, последняя карта
  };
}

function load() {
  const d = defaultSettings();
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (s && typeof s === 'object') return { ...d, ...s };
  } catch { /* приватный режим и т.п. */ }
  return d;
}

export const settings = load();
const listeners = new Set();

export function saveSettings() {
  try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch { /* ignore */ }
}
export function setSetting(key, value) {
  if (settings[key] === value) return;
  settings[key] = value;
  saveSettings();
  for (const fn of listeners) { try { fn(key, value); } catch (e) { console.error(e); } }
}
export function resetSettings() {
  const d = defaultSettings();
  const keep = settings.skirmish, keepOnline = settings.online;
  for (const k of Object.keys(d)) settings[k] = d[k];
  settings.skirmish = keep;
  settings.online = keepOnline;
  saveSettings();
  for (const fn of listeners) fn('*', null);
}
export function onSettings(fn) { listeners.add(fn); return () => listeners.delete(fn); }

// Максимальный DPR по качеству
export function qualityDpr(q) {
  const dev = (typeof devicePixelRatio !== 'undefined' && devicePixelRatio) || 1;
  const cap = q === 'low' ? 1 : q === 'medium' ? 1.5 : 2;
  return Math.max(0.75, Math.min(dev, cap));
}

export function vibrate(pattern = 10) {
  if (!settings.vibrate) return;
  try { navigator.vibrate?.(pattern); } catch { /* ignore */ }
}
