// Онлайн без браузера: запускает сервер (статика + WebSocket), подключает клиентов через встроенный
// WebSocket Node 22, проходит лобби, играет lockstep с приказами и сверяет отпечатки состояния.
// Проверяет: статику и защиту путей, лобби (места, ИИ, зрители, версия), одинаковые хеши у всех клиентов,
// повтор боя по записанным ходам, обнаружение рассинхронизации, ожидание отстающего игрока и
// продолжение боя после отключения (войска ушедшего переходят к ИИ).
//   node tests/online-test.mjs [--ticks 900]
import { startServer } from '../server/online-server.mjs';
import { NetClient, normalizeServerUrl, onlineVersion } from '../js/net/client.js';
import { Lockstep, applyNetCommand } from '../js/net/lockstep.js';
import { stateHash } from '../js/net/hash.js';
import { Game } from '../js/core/game.js';
import { MAP_LIST } from '../js/world/maps.js';

const args = process.argv.slice(2);
const TICKS = +(args[args.indexOf('--ticks') + 1] || 0) || 900;
let failed = 0, passed = 0;
const ok = (cond, msg) => { if (cond) { passed++; console.log('  ✓', msg); } else { failed++; console.log('  ✗', msg); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 8000, what = 'условие') {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { if (fn()) return true; await sleep(10); }
  throw new Error('таймаут: ' + what);
}
// тихо: уведомления игры и ошибки ИИ не нужны в выводе
const origErr = console.error;

if (typeof WebSocket === 'undefined') { console.log('SKIP: нет глобального WebSocket (нужен Node 22+)'); process.exit(0); }

const srv = await startServer({ port: 0, host: '127.0.0.1', turnMs: 20, quiet: true });
const base = `http://127.0.0.1:${srv.port}`;
const url = normalizeServerUrl(`127.0.0.1:${srv.port}`, null);
console.log('Сервер на порту', srv.port, '·', url);

try {
  // ---------------- статика
  console.log('Статика');
  {
    const r = await fetch(base + '/');
    const html = await r.text();
    ok(r.status === 200 && html.includes('<canvas id="game"'), 'GET / отдаёт index.html');
    const js = await fetch(base + '/js/core/version.js');
    ok(js.status === 200 && (js.headers.get('content-type') || '').includes('javascript'), 'модули JS с верным MIME');
    const srvCode = await fetch(base + '/server/online-server.mjs');
    ok(srvCode.status === 404, 'код сервера не раздаётся');
    const trav = await fetch(base + '/%2e%2e/%2e%2e/etc/passwd');
    ok(trav.status === 404, 'выход за пределы папки запрещён');
    const h = await (await fetch(base + '/health')).json();
    ok(h.ok === true, '/health');
  }

  // ---------------- лобби
  console.log('Лобби');
  const mk = async (name, version = onlineVersion()) => {
    const c = new NetClient();
    c.msgs = [];
    c.on('*', (m) => c.msgs.push(m));
    await c.connect(url, { name, version });
    return c;
  };
  const A = await mk('Анна'), B = await mk('Борис'), C = await mk('Зритель');
  ok(A.id && B.id && C.id && A.id !== B.id, 'клиенты получили id');
  const lastState = (c) => { for (let i = c.msgs.length - 1; i >= 0; i--) if (c.msgs[i].t === 'state') return c.msgs[i].room; return null; };
  A.send({ t: 'create' });
  await until(() => lastState(A), 3000, 'комната создана');
  const code = lastState(A).code;
  ok(/^[A-Z2-9]{5}$/.test(code), `код комнаты ${code}`);
  const map = MAP_LIST.find((m) => (m.players || 2) >= 3 && m.id !== 'random') || MAP_LIST[0];
  A.send({ t: 'settings', settings: { mapId: map.id, count: 3, credits: 8000, onLeave: 'ai' } });
  B.send({ t: 'join', code: code.toLowerCase() });
  await until(() => lastState(B)?.code === code, 3000, 'B в комнате');
  // слот 2 — ИИ, тогда зритель C места не получит
  A.send({ t: 'setSlot', i: 2, type: 'ai', ai: 'easy' });
  await until(() => lastState(A)?.slots[2]?.type === 'ai', 3000, 'слот ИИ');
  C.send({ t: 'join', code });
  await until(() => lastState(C)?.code === code, 3000, 'C в комнате');
  const st = lastState(C);
  ok(st.slots[0].member === A.id && st.slots[1].member === B.id, 'игроки заняли места 1 и 2');
  ok(st.members.find((m) => m.id === C.id)?.slot === -1, 'третий участник — зритель');
  // чужая версия не пускается
  const D = await mk('Старая версия', '0.0-old');
  D.send({ t: 'join', code });
  await until(() => D.msgs.some((m) => m.t === 'error'), 3000, 'ошибка версии');
  ok(/Версия/.test(D.msgs.find((m) => m.t === 'error').msg), 'другая версия игры не может войти');
  D.close();
  // не-создатель не может начать
  B.send({ t: 'start' });
  await until(() => B.msgs.some((m) => m.t === 'error'), 3000, 'ошибка старта');
  ok(true, 'начать бой может только создатель');
  B.send({ t: 'setSlot', i: 1, team: 1, color: 5 });
  await until(() => lastState(A)?.slots[1]?.color === 5, 3000, 'цвет');
  ok(true, 'игрок меняет свою команду и цвет');
  A.send({ t: 'chat', text: 'привет' });
  await until(() => B.msgs.some((m) => m.t === 'chat' && m.text === 'привет'), 3000, 'чат');
  ok(true, 'чат лобби');

  // ---------------- старт и lockstep
  console.log(`Бой: ${map.id}, ${TICKS} тиков`);
  const clients = [A, B, C];
  const turnLog = [];            // ходы, как их увидел A (для повтора боя)
  console.error = () => {};
  for (const c of clients) {
    c.on('start', (m) => {
      const game = new Game({ ...m.cfg, localPlayer: m.you });
      c.game = game; c.you = m.you; c.hashes = new Map(); c.paused = false;
      c.ls = new Lockstep(game, {
        turnTicks: m.turnTicks,
        onSync: (n, tick, h) => { c.hashes.set(n, h); if (!c.noSync) c.send({ t: 'sync', n, h }); },
      });
      c.cfg = m.cfg;
      c.send({ t: 'ready' });
    });
    c.on('turn', (m) => {
      if (c === A) turnLog.push([m.n, m.c || null]);
      c.ls.push(m.n, m.c || null);
      if (!c.paused) c.ls.drain();
    });
  }
  A.send({ t: 'start' });
  await until(() => clients.every((c) => c.ls), 5000, 'start у всех');
  ok(A.you === 0 && B.you === 1 && C.you === -1, 'номера игроков: создатель 0, второй 1, зритель -1');
  ok(A.cfg.seed === B.cfg.seed && A.cfg.players.length === 3 && A.cfg.players[2].ai === 'easy', 'одинаковая конфигурация и сид у всех');

  // приказы людей: двигать армию, заказывать юнитов, строить
  let rnd = 12345;
  const rand = () => { rnd = (rnd * 1103515245 + 12345) & 0x7fffffff; return rnd / 0x7fffffff; };
  let sent = 0;
  const orders = setInterval(() => {
    for (const c of [A, B]) {
      const g = c.game;
      if (!g) continue;
      const mine = g.list.filter((e) => e.owner === c.you && !e.dead);
      const units = mine.filter((e) => !e.def.isBuilding);
      const hq = mine.find((e) => e.def.isHQ);
      if (hq && rand() < 0.5) { c.send({ t: 'cmd', c: { type: 'produce', id: hq.id, unit: 'builder', count: 1 } }); sent++; }
      if (units.length) {
        const ids = units.slice(0, 3).map((e) => e.id);
        c.send({ t: 'cmd', c: { type: 'move', ids, x: rand() * g.map.width, y: rand() * g.map.height, attackMove: rand() < 0.5 } });
        sent++;
      }
      const builder = units.find((e) => e.def.canBuild);
      if (builder && rand() < 0.3) {
        c.send({ t: 'cmd', c: { type: 'build', ids: [builder.id], unit: 'extractor', x: g.map.pools[(rand() * g.map.pools.length) | 0].x, y: g.map.pools[0].y } });
        sent++;
      }
    }
  }, 60);
  await until(() => clients.every((c) => c.game.tick >= TICKS), 60000, 'тики');
  clearInterval(orders);
  // общие отметки синхронизации
  const common = [...A.hashes.keys()].filter((n) => B.hashes.has(n) && C.hashes.has(n));
  const same = common.every((n) => A.hashes.get(n) === B.hashes.get(n) && B.hashes.get(n) === C.hashes.get(n));
  ok(common.length >= Math.floor(TICKS / 15) - 2, `отпечатков сверено: ${common.length}`);
  ok(same, 'отпечатки состояния совпадают у всех клиентов');
  ok(!clients.some((c) => c.msgs.some((m) => m.t === 'desync')), 'сервер не сообщил о рассинхронизации');
  const execCmds = turnLog.reduce((s, [, c]) => s + (c ? c.length : 0), 0);
  ok(execCmds > 20, `приказов выполнено через сервер: ${execCmds} (отправлено ${sent})`);
  const own = (g, pid) => g.list.filter((e) => e.owner === pid && !e.def.isBuilding).length;
  ok(own(A.game, 0) > 2 || own(A.game, 1) > 2, 'приказы людей действуют (заказаны юниты)');

  // ---------------- повтор по записанным ходам
  console.log('Повтор боя по ходам');
  {
    const g2 = new Game({ ...A.cfg, localPlayer: -1 });
    const ls2 = new Lockstep(g2, { turnTicks: A.ls.T });
    const upTo = Math.max(...A.hashes.keys());
    for (const [n, c] of turnLog) if (n <= upTo) ls2.push(n, c);
    ls2.drain();
    ok(g2.tick === (upTo + 1) * A.ls.T && stateHash(g2) === A.hashes.get(upTo), `бой воспроизводится из сида и приказов (тик ${g2.tick})`);
  }

  // ---------------- рассинхронизация
  console.log('Обнаружение рассинхронизации');
  C.game.players[0].credits += 1; // зритель «испортил» своё состояние
  await until(() => A.msgs.some((m) => m.t === 'desync'), 8000, 'desync');
  const ds = A.msgs.find((m) => m.t === 'desync');
  ok(ds && ds.tick > TICKS - 1, `сервер разослал desync (тик ${ds?.tick})`);

  // ---------------- отставание и отключение
  console.log('Отставание и отключение игрока');
  B.paused = true; B.noSync = true;   // B «завис»: не считает и не подтверждает ходы
  await until(() => A.msgs.some((m) => m.t === 'wait' && m.pids.includes(1)), 10000, 'wait');
  ok(true, 'сервер ставит бой на паузу и сообщает, кого ждём');
  const nBefore = A.ls.received;
  await sleep(300);
  ok(A.ls.received - nBefore <= 2, 'пока игрок отстаёт, новые ходы не выдаются');
  B.close();
  await until(() => A.game.players[1].left, 8000, '_leave');
  ok(A.game.players[1].isAI && A.game.ais.some((ai) => ai.playerId === 1), 'войска ушедшего игрока переданы ИИ');
  await until(() => A.msgs.some((m) => m.t === 'wait' && m.pids.length === 0), 5000, 'resume');
  const t1 = A.game.tick;
  await sleep(400);
  ok(A.game.tick > t1 + 10, 'бой продолжается без ушедшего игрока');
  ok(C.game.tick > t1, 'зритель тоже продолжает получать ходы');
  {
    // передача войск ИИ детерминирована: повтор по ходам даёт то же состояние, что у A
    const g3 = new Game({ ...A.cfg, localPlayer: -1 });
    const ls3 = new Lockstep(g3, { turnTicks: A.ls.T });
    const upTo = Math.max(...A.hashes.keys());
    for (const [n, c] of turnLog) if (n <= upTo) ls3.push(n, c);
    ls3.drain();
    ok(g3.players[1].isAI && stateHash(g3) === A.hashes.get(upTo), 'повтор боя с уходом игрока совпадает (ИИ подхватывает войска одинаково у всех)');
  }
  // сдача через служебный приказ
  A.send({ t: 'cmd', c: { type: '_surrender' } });
  await until(() => A.game.players[0].defeated, 5000, 'сдача');
  ok(A.game.players[0].defeated, 'сдача — служебный приказ, выполняется у всех');
  A.close(); C.close();
  await sleep(100);
  ok(srv.stats().rooms === 0, 'пустая комната удаляется');
  // applyNetCommand не пропускает подделку служебных типов
  ok(applyNetCommand(A.game, 0, { type: '_hack' }) === false, 'неизвестные служебные приказы отклоняются');

  // ---------------- цикл кадров сессии (NetPlay) с заглушками DOM, сервер в реальном времени
  console.log('NetPlay: кадры, приказы, потеря связи');
  await netPlayCheck();
} catch (err) {
  failed++;
  console.error = origErr;
  console.error('ОШИБКА:', err?.stack || err);
} finally {
  console.error = origErr;
  await srv.close();
}
async function netPlayCheck() {
  const banner = { hidden: true, textContent: '', className: '' };
  const cls = new Set();
  globalThis.document = {
    hidden: false, getElementById: (id) => (id === 'net-banner' ? banner : null),
    addEventListener() {}, removeEventListener() {},
    body: { classList: { add: (c) => cls.add(c), remove: (c) => cls.delete(c), toggle: (c, on) => (on ? cls.add(c) : cls.delete(c)) } },
  };
  const { NetPlay } = await import('../js/ui/netplay.js');
  const srv2 = await startServer({ port: 0, host: '127.0.0.1', quiet: true }); // обычная скорость: ход 100 мс
  const url2 = normalizeServerUrl(`127.0.0.1:${srv2.port}`, null);
  try {
    const H = new NetClient(), G = new NetClient();
    await H.connect(url2, { name: 'Хост', version: onlineVersion() });
    await G.connect(url2, { name: 'Гость', version: onlineVersion() });
    const st = [];
    H.on('state', (m) => st.push(m.room));
    H.send({ t: 'create' });
    await until(() => st.length, 3000, 'комната');
    H.send({ t: 'settings', settings: { mapId: 'two_shores', count: 2 } });
    G.send({ t: 'join', code: st[0].code });
    await until(() => st.at(-1)?.slots[1]?.member === G.id, 3000, 'гость на месте');
    let toasts = [];
    const steps = { n: 0 };
    const mkSession = (game) => ({ game, hud: { toast: (t) => toasts.push(t) }, log: { add() {} }, replay: { onStep: () => steps.n++ }, reportError: (e) => { throw e; }, acc: 0 });
    let hs = null, gls = null;
    H.on('start', (m) => {
      const game = new Game({ ...m.cfg, localPlayer: m.you });
      hs = mkSession(game);
      hs.net = new NetPlay(hs, { client: H, you: m.you, turnTicks: m.turnTicks, onLeave: m.onLeave });
    });
    G.on('start', (m) => {
      const game = new Game({ ...m.cfg, localPlayer: m.you });
      gls = new Lockstep(game, { turnTicks: m.turnTicks, onSync: (n, tick, h) => G.send({ t: 'sync', n, h }) });
      G.on('turn', (t) => { gls.push(t.n, t.c || null); gls.drain(); });
      G.send({ t: 'ready' });
    });
    H.send({ t: 'start' });
    await until(() => hs && gls, 5000, 'старт');
    ok(banner.hidden === false && /Ожидание/.test(banner.textContent), 'до первого хода показано «Ожидание игроков…»');
    ok(cls.has('online'), 'класс body.online (скорость скрыта)');
    // кадры по 1/60 с в реальном времени
    let last = performance.now();
    const timer = setInterval(() => { const t = performance.now(); hs.net?.frame((t - last) / 1000); last = t; }, 16);
    await sleep(1500);
    const hq = hs.game.list.find((e) => e.owner === 0 && e.def.isHQ);
    ok(hs.net.issue({ type: 'produce', id: hq.id, unit: 'builder', count: 1 }), 'приказ уходит на сервер');
    ok(hq.queue.length === 0, 'свой приказ не выполняется до прихода хода');
    await until(() => hq.queue.length > 0, 3000, 'приказ выполнен');
    ok(true, 'приказ выполнен после возврата с сервера');
    await sleep(1000);
    const tick = hs.game.tick;
    ok(tick > 60 && tick < 110, `темп ×1: ${tick} тиков за ~2,5 с`);
    ok(Math.abs(gls.game.tick - tick) <= 12, `отставание от другого клиента мало: ${Math.abs(gls.game.tick - tick)} тиков`);
    ok(steps.n === tick, 'запись реплея получает каждый тик');
    ok(banner.hidden === true, 'баннер скрыт, пока всё в порядке');
    // сверка: дождаться, пока оба посчитают одинаковое число тиков
    clearInterval(timer);
    await until(() => { hs.net.frame(0.2); return hs.game.tick === gls.game.tick; }, 3000, 'выравнивание');
    ok(stateHash(hs.game) === stateHash(gls.game), 'NetPlay и Lockstep дают одинаковое состояние');
    // потеря связи: бой продолжается офлайн, второго игрока заменяет ИИ
    await srv2.close();
    await until(() => hs.net === null, 5000, 'офлайн');
    ok(hs.game.players[1].isAI && toasts.some((t) => /Связь с сервером потеряна/.test(t)), 'при потере связи бой продолжается офлайн, другого игрока заменил ИИ');
    ok(!cls.has('online'), 'онлайн-режим снят');
    H.close(); G.close();
  } finally {
    await srv2.close().catch(() => {});
    delete globalThis.document;
  }
}

console.log(`\nИтого: ${passed} ✓, ${failed} ✗`);
process.exit(failed ? 1 : 0);
