// Обновление игры из GitHub (Настройки → Обновление).
// Как работает: через GitHub API берётся последний коммит ветки и дерево файлов папки web/, файлы
// скачиваются (с токеном — через API, без токена — с raw.githubusercontent.com) и кладутся в отдельный
// кэш «sfgh-live». Service Worker (sw.js) отдаёт файлы из этого кэша раньше сети и обычного кэша,
// поэтому после перезагрузки запускается версия из GitHub. «Сбросить» удаляет кэш — снова версия сервера.
// Без Service Worker (не HTTPS/localhost или ?nosw) подменить файлы нельзя — тогда доступна только
// перезагрузка с сервера.
import { APP_VERSION, UPDATE_REPO, UPDATE_BRANCH, UPDATE_DIR } from '../core/version.js';

export const GH_CACHE = 'sfgh-live';
const CFG_KEY = 'steelfront.update.v1';
const META_KEY = 'steelfront.update.meta';
const API = 'https://api.github.com';
const MAX_FILES = 600, MAX_BYTES = 40 * 1024 * 1024;

const TYPES = {
  js: 'text/javascript; charset=utf-8', mjs: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8',
  html: 'text/html; charset=utf-8', json: 'application/json; charset=utf-8', webmanifest: 'application/manifest+json',
  svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif',
  ico: 'image/x-icon', txt: 'text/plain; charset=utf-8', md: 'text/markdown; charset=utf-8', mp3: 'audio/mpeg', ogg: 'audio/ogg', wav: 'audio/wav',
  woff2: 'font/woff2', woff: 'font/woff',
};
const typeOf = (p) => TYPES[(p.split('.').pop() || '').toLowerCase()] || 'application/octet-stream';

export { APP_VERSION };

export function loadUpdateCfg() {
  let c = {};
  try { c = JSON.parse(localStorage.getItem(CFG_KEY) || '{}') || {}; } catch { c = {}; }
  return { repo: c.repo || UPDATE_REPO, branch: c.branch || UPDATE_BRANCH, token: c.token || '' };
}
export function saveUpdateCfg(c) {
  try { localStorage.setItem(CFG_KEY, JSON.stringify({ repo: (c.repo || '').trim(), branch: (c.branch || '').trim(), token: (c.token || '').trim() })); } catch { /* приватный режим */ }
}
/** Сведения об установленной из GitHub версии или null (работает версия сервера). */
export function installedMeta() {
  try { return JSON.parse(localStorage.getItem(META_KEY) || 'null'); } catch { return null; }
}
/** Можно ли подменять файлы (страница под управлением Service Worker и есть Cache Storage). */
export function canOverride() {
  return !!(typeof caches !== 'undefined' && navigator.serviceWorker?.controller);
}
/** Активна ли подмена прямо сейчас (кэш есть). */
export async function overrideActive() {
  try { return typeof caches !== 'undefined' && await caches.has(GH_CACHE); } catch { return false; }
}
export function versionLabel() {
  const m = installedMeta();
  return `v${APP_VERSION}` + (m ? ` · GitHub ${m.sha.slice(0, 7)}` : '');
}

function errText(status, body, hasToken) {
  if (status === 401) return 'GitHub отклонил токен (401): проверьте токен.';
  if (status === 403 && /rate limit/i.test(body)) return 'Превышен лимит запросов GitHub. Укажите токен или повторите позже.';
  if (status === 403) return 'Нет доступа к репозиторию (403). Проверьте права токена (Contents: read).';
  if (status === 404) return hasToken ? 'Репозиторий или ветка не найдены (404).' : 'Репозиторий или ветка не найдены (404). Если репозиторий приватный — укажите токен.';
  return `Ошибка GitHub: ${status}`;
}

async function api(path, cfg, accept = 'application/vnd.github+json') {
  const headers = { Accept: accept, 'X-GitHub-Api-Version': '2022-11-28' };
  if (cfg.token) headers.Authorization = 'Bearer ' + cfg.token;
  let res;
  try { res = await fetch(API + path, { headers, cache: 'no-store' }); }
  catch { throw new Error('Нет связи с GitHub. Проверьте интернет.'); }
  if (!res.ok) throw new Error(errText(res.status, await res.text().catch(() => ''), !!cfg.token));
  return res;
}

function validRepo(repo) { return /^[\w.-]+\/[\w.-]+$/.test(repo || ''); }

/** Последний коммит ветки: { sha, date, message, author }. */
export async function checkLatest(cfg) {
  if (!validRepo(cfg.repo)) throw new Error('Укажите репозиторий в виде «владелец/имя».');
  if (!cfg.branch) throw new Error('Укажите ветку.');
  const res = await api(`/repos/${cfg.repo}/commits/${encodeURIComponent(cfg.branch)}`, cfg);
  const j = await res.json();
  return {
    sha: j.sha,
    date: j.commit?.committer?.date || j.commit?.author?.date || null,
    message: String(j.commit?.message || '').split('\n')[0],
  };
}

/** Список файлов веб-версии в коммите: [{ path (внутри web/), full, sha, size }]. */
async function listFiles(cfg, sha) {
  const res = await api(`/repos/${cfg.repo}/git/trees/${sha}?recursive=1`, cfg);
  const j = await res.json();
  if (j.truncated) throw new Error('Дерево репозитория слишком большое для загрузки.');
  const files = (j.tree || [])
    .filter((t) => t.type === 'blob' && t.path.startsWith(UPDATE_DIR))
    .map((t) => ({ full: t.path, path: t.path.slice(UPDATE_DIR.length), sha: t.sha, size: t.size || 0 }))
    .filter((f) => !f.path.startsWith('tests/') && f.path !== 'sw.js' && (!/\.md$/i.test(f.path) || f.path === 'BOT_API.md'));
  if (!files.some((f) => f.path === 'index.html') || !files.some((f) => f.path === 'js/main.js'))
    throw new Error(`В ветке нет игры (не найдены ${UPDATE_DIR}index.html и ${UPDATE_DIR}js/main.js).`);
  if (files.length > MAX_FILES) throw new Error('Слишком много файлов в обновлении.');
  if (files.reduce((s, f) => s + f.size, 0) > MAX_BYTES) throw new Error('Обновление слишком большое.');
  return files;
}

function b64ToBytes(b64) {
  const bin = atob(String(b64).replace(/\s+/g, ''));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function fetchFile(cfg, sha, f) {
  if (cfg.token) {
    const res = await api(`/repos/${cfg.repo}/git/blobs/${f.sha}`, cfg);
    const j = await res.json();
    return j.encoding === 'base64' ? b64ToBytes(j.content) : new TextEncoder().encode(j.content || '');
  }
  const url = `https://raw.githubusercontent.com/${cfg.repo}/${sha}/${f.full.split('/').map(encodeURIComponent).join('/')}`;
  let res;
  try { res = await fetch(url, { cache: 'no-store' }); } catch { throw new Error('Нет связи с GitHub. Проверьте интернет.'); }
  if (!res.ok) throw new Error(errText(res.status, '', false) + ` · ${f.path}`);
  return new Uint8Array(await res.arrayBuffer());
}

/**
 * Скачать и установить версию из GitHub. onProgress(done, total, text).
 * Сначала всё скачивается в память — при ошибке установленная версия не меняется.
 */
export async function installFromGitHub(cfg, latest, onProgress = () => {}) {
  if (!canOverride()) throw new Error('Обновление из GitHub работает только в режиме офлайн-приложения (HTTPS, Service Worker активен). Перезагрузите страницу и повторите.');
  onProgress(0, 1, 'Список файлов…');
  const files = await listFiles(cfg, latest.sha);
  const data = new Array(files.length);
  let done = 0, next = 0;
  const worker = async () => {
    while (next < files.length) {
      const i = next++;
      data[i] = await fetchFile(cfg, latest.sha, files[i]);
      done++;
      onProgress(done, files.length, `Загрузка ${done}/${files.length}`);
    }
  };
  await Promise.all(Array.from({ length: Math.min(6, files.length) }, worker));
  // проверка: главный модуль и страница не пустые
  const idx = files.findIndex((f) => f.path === 'index.html');
  if (!data[idx]?.length) throw new Error('Загруженный index.html пуст — обновление отменено.');

  onProgress(files.length, files.length, 'Установка…');
  const base = new URL('./', location.href);
  await caches.delete(GH_CACHE);
  const c = await caches.open(GH_CACHE);
  const put = (rel, bytes, type) => c.put(new Request(new URL(rel, base).href), new Response(bytes, { headers: { 'Content-Type': type, 'X-SF-Source': 'github ' + latest.sha } }));
  await Promise.all(files.map((f, i) => put(f.path, data[i], typeOf(f.path))));
  await put('./', data[idx], TYPES.html); // навигация на папку
  const meta = { sha: latest.sha, date: latest.date, message: latest.message, repo: cfg.repo, branch: cfg.branch, files: files.length, installed: Date.now() };
  try { localStorage.setItem(META_KEY, JSON.stringify(meta)); } catch { /* ignore */ }
  notifySW();
  return meta;
}

function notifySW() { try { navigator.serviceWorker?.controller?.postMessage({ type: 'sf-gh-changed' }); } catch { /* ignore */ } }

/** Убрать версию из GitHub и обычный офлайн-кэш, обновить Service Worker — следующая загрузка с сервера. */
export async function resetToServer() {
  try { localStorage.removeItem(META_KEY); } catch { /* ignore */ }
  if (typeof caches !== 'undefined') {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k === GH_CACHE || k.startsWith('steelfront-')).map((k) => caches.delete(k)));
  }
  notifySW();
  try {
    const regs = await navigator.serviceWorker?.getRegistrations?.() || [];
    await Promise.all(regs.map((r) => r.update().catch(() => {})));
  } catch { /* ignore */ }
}

export function fmtDate(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d)) return '';
  const p = (n) => String(n).padStart(2, '0');
  return `${p(d.getDate())}.${p(d.getMonth() + 1)}.${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`;
}
