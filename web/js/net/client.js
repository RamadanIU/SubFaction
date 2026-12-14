// Клиент сервера онлайн-игры: WebSocket + JSON-сообщения {t, ...}. Без DOM: нужен только глобальный
// WebSocket (есть в браузерах и в Node 22+). Протокол описан в server/online-server.mjs.
import { APP_VERSION } from '../core/version.js';
import { UNITS } from '../data/units.js';
import { MAP_LIST } from '../world/maps.js';
import { dataFingerprint } from './hash.js';

export const PROTO = 1;

let _ver = null;
/** Версия для сервера: номер игры + отпечаток данных (баланс, карты). Разные версии не попадут в одну комнату. */
export function onlineVersion() { return (_ver ??= `${APP_VERSION} (${dataFingerprint(UNITS, MAP_LIST)})`); }

/** Адрес сервера по умолчанию: тот же хост, с которого открыта страница (ws:// или wss://). */
export function defaultServerUrl(loc = globalThis.location) {
  if (!loc || !/^https?:$/.test(loc.protocol || '')) return 'ws://localhost:8080/ws';
  return (loc.protocol === 'https:' ? 'wss://' : 'ws://') + loc.host + '/ws';
}

/**
 * Привести введённый адрес к ws-URL: «192.168.1.5:8080», «http://host», «https://host/», «ws://host/ws» → ws(s)://…/ws.
 * Возвращает null, если адрес не разобрать.
 */
export function normalizeServerUrl(input, loc = globalThis.location) {
  let s = String(input || '').trim();
  if (!s) return defaultServerUrl(loc);
  if (!/^[a-z]+:\/\//i.test(s)) s = ((loc && loc.protocol === 'https:') ? 'wss://' : 'ws://') + s;
  s = s.replace(/^http:/i, 'ws:').replace(/^https:/i, 'wss:');
  let u;
  try { u = new URL(s); } catch { return null; }
  if (u.protocol !== 'ws:' && u.protocol !== 'wss:') return null;
  if (u.pathname === '/' || u.pathname === '') u.pathname = '/ws';
  u.hash = '';
  return u.toString();
}

export class NetClient {
  constructor() {
    this.ws = null;
    this.state = 'idle';    // idle | connecting | open | closed
    this.id = null;
    this.handlers = new Map();
    this.closeReason = '';
  }

  on(type, fn) {
    if (!this.handlers.has(type)) this.handlers.set(type, new Set());
    this.handlers.get(type).add(fn);
    return () => this.handlers.get(type)?.delete(fn);
  }
  emit(type, msg) {
    const s = this.handlers.get(type);
    if (s) for (const fn of [...s]) { try { fn(msg); } catch (err) { console.error(`[net ${type}]`, err); } }
  }

  /** Подключиться и представиться. Promise разрешается после «welcome». */
  connect(url, { name = 'Игрок', version = '', timeoutMs = 8000 } = {}) {
    this.close();
    this.state = 'connecting';
    return new Promise((resolve, reject) => {
      let done = false;
      const fail = (msg) => { if (done) return; done = true; clearTimeout(timer); this.close(); reject(new Error(msg)); };
      const timer = setTimeout(() => fail('Сервер не отвечает'), timeoutMs);
      let ws;
      try { ws = new WebSocket(url); } catch (err) { fail('Неверный адрес сервера: ' + (err?.message || err)); return; }
      this.ws = ws;
      ws.onopen = () => this.send({ t: 'hello', name, v: version, proto: PROTO });
      ws.onerror = () => fail('Не удалось подключиться к серверу');
      ws.onclose = (e) => {
        const was = this.state;
        this.state = 'closed';
        this.closeReason = e?.reason || '';
        if (!done) fail(this.lastError || 'Соединение закрыто сервером');
        else if (was === 'open' && this.ws === ws) this.emit('close', { code: e?.code, reason: e?.reason });
      };
      ws.onmessage = (e) => {
        let m;
        try { m = JSON.parse(typeof e.data === 'string' ? e.data : String(e.data)); } catch { return; }
        if (!m || typeof m.t !== 'string') return;
        if (m.t === 'welcome') {
          this.id = m.id; this.state = 'open';
          if (!done) { done = true; clearTimeout(timer); resolve(this); }
        }
        if (m.t === 'error') this.lastError = m.msg;
        this.emit(m.t, m);
        this.emit('*', m);
      };
    });
  }

  send(msg) {
    const ws = this.ws;
    if (!ws || ws.readyState !== 1) return false;
    ws.send(JSON.stringify(msg));
    return true;
  }

  get connected() { return this.state === 'open' && this.ws?.readyState === 1; }

  close() {
    const ws = this.ws;
    this.ws = null;
    if (ws) {
      ws.onclose = ws.onmessage = ws.onerror = ws.onopen = null;
      try { ws.close(); } catch { /* уже закрыт */ }
    }
    if (this.state !== 'idle') this.state = 'closed';
  }
}
