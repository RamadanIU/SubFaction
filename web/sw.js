// Service Worker Steel Front: офлайн-кэш.
// Стратегия: HTML (навигация) — сначала сеть, при ошибке — кэш; остальное — кэш с фоновым обновлением
// (stale-while-revalidate). Новые модули, добавленные другими частями игры, кэшируются при первой загрузке.
// Версия из GitHub (Настройки → Обновление, js/ui/updater.js) лежит в кэше GH_CACHE и отдаётся раньше всего.
const VERSION = 'sf-v9';
const CACHE = 'steelfront-' + VERSION;
const GH_CACHE = 'sfgh-live'; // не начинается с 'steelfront-' — переживает смену версии SW
let ghOn = null;              // Promise<boolean>: есть ли установленная версия из GitHub
const ghEnabled = () => (ghOn ??= caches.has(GH_CACHE).catch(() => false));
async function fromGH(req) {
  if (!(await ghEnabled())) return null;
  const c = await caches.open(GH_CACHE);
  return (await c.match(req, { ignoreSearch: true })) || null;
}
self.addEventListener('message', (e) => { if (e.data?.type === 'sf-gh-changed') ghOn = null; });
const PRECACHE = [
  './', 'index.html', 'manifest.webmanifest',
  'css/base.css', 'css/menu.css', 'css/hud.css',
  'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png', 'icons/apple-touch-icon.png',
  'js/ai/ai.js', 'js/ai/defense.js', 'js/ai/economy.js', 'js/ai/intel.js', 'js/ai/military.js', 'js/ai/naval.js',
  'js/ai/planner.js', 'js/ai/production.js', 'js/ai/profiles.js', 'js/ai/scouting.js', 'js/ai/strategic.js',
  'js/ai/tech.js', 'js/ai/util.js', 'js/ai/factory.js', 'js/bots/api.js', 'js/bots/runner.js', 'js/bots/store.js',
  'bots/example-bot.js', 'BOT_API.md', 'js/audio/audio.js', 'js/audio/music.js', 'js/core/constants.js',
  'js/core/game.js', 'js/core/util.js', 'js/core/version.js', 'js/data/units.js', 'js/main.js', 'js/render/camera.js',
  'js/render/effects.js', 'js/render/renderer.js', 'js/render/sprites.js', 'js/sim/combat.js', 'js/sim/common.js',
  'js/sim/construction.js', 'js/sim/damage.js', 'js/sim/economy.js', 'js/sim/index.js', 'js/sim/movement.js',
  'js/sim/orders.js', 'js/sim/production.js', 'js/sim/projectiles.js', 'js/sim/strategic.js', 'js/sim/transport.js',
  'js/ui/charts.js', 'js/ui/controller.js', 'js/ui/hud.js', 'js/ui/icons.js', 'js/ui/input.js', 'js/ui/mapIcons.js',
  'js/ui/menu.js', 'js/ui/menuBg.js', 'js/ui/minimap.js', 'js/ui/report.js', 'js/ui/replay.js', 'js/ui/replayPlayer.js', 'js/ui/exports.js', 'js/ui/gamelog.js',
  'js/ui/session.js', 'js/ui/settings.js', 'js/ui/power.js', 'js/ui/online.js', 'js/ui/netplay.js',
  'js/net/client.js', 'js/net/lockstep.js', 'js/net/hash.js',
  'js/ui/stats.js', 'js/ui/unitInfo.js', 'js/ui/updater.js', 'js/world/fog.js', 'js/world/map.js',
  'js/world/mapgen.js', 'js/world/maps.js', 'js/world/noise.js', 'js/world/pathfinding.js',
  'js/world/terrainRender.js',
];

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const c = await caches.open(CACHE);
    // по одному: отсутствующий файл не должен ломать установку
    await Promise.all(PRECACHE.map((u) => c.add(new Request(u, { cache: 'reload' })).catch(() => {})));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k.startsWith('steelfront-') && k !== CACHE).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  if (url.pathname.endsWith('/sw.js')) return;
  const isHTML = req.mode === 'navigate' || (req.headers.get('accept') || '').includes('text/html');
  // на localhost (разработка) — всегда сначала сеть, чтобы не видеть устаревший код
  const dev = location.hostname === 'localhost' || location.hostname === '127.0.0.1';
  if (isHTML || dev) {
    e.respondWith((async () => {
      const gh = await fromGH(req);
      if (gh) return gh;
      try {
        const res = await fetch(req);
        if (res.ok) { const c = await caches.open(CACHE); c.put(req, res.clone()); }
        return res;
      } catch {
        const c = await caches.open(CACHE);
        return (await c.match(req, { ignoreSearch: true })) || (await c.match('index.html')) || Response.error();
      }
    })());
    return;
  }
  e.respondWith((async () => {
    const gh = await fromGH(req);
    if (gh) return gh;
    const c = await caches.open(CACHE);
    const cached = await c.match(req, { ignoreSearch: true });
    const net = fetch(req).then((res) => {
      if (res.ok && res.type === 'basic') c.put(req, res.clone());
      return res;
    }).catch(() => null);
    if (cached) { e.waitUntil(net); return cached; }
    const res = await net;
    return res || Response.error();
  })());
});
