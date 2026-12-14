// Сервер онлайн-игры Steel Front: раздаёт статическую папку web/ и WebSocket /ws на одном порту.
// Без npm-зависимостей. Симуляцию НЕ считает: только лобби и ретрансляция приказов (детерминированный lockstep).
//
// Запуск:  cd web && npm run online        (или node server/online-server.mjs [порт])
// Переменные окружения: PORT (по умолчанию 8080), HOST (0.0.0.0).
//
// Протокол (JSON-сообщения {t: тип, ...}):
//   клиент → сервер: hello{name,v,proto} · create · join{code} · leave · slot{i} · setSlot{i,type?,ai?,team?,color?}
//                    settings{...} · chat{text} · start · ready · cmd{c} · sync{n,h} · ping{ts}
//   сервер → клиент: welcome{id} · state{room} · error{msg} · chat{from,text} · start{cfg,you,turnTicks,onLeave}
//                    turn{n,c?:[[pid,cmd],...]} · wait{names,pids} · desync{n,tick} · pong{ts}
// Ход (turn) n = TURN_TICKS тиков симуляции: тики n*T+1 … (n+1)*T. Приказы хода выполняются перед его первым тиком.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { randomInt } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { acceptUpgrade } from './ws.mjs';

export const PROTO = 1;
const TURN_TICKS = 3;            // 3 тика по 1/30 с = 100 мс на ход
const MAX_SLOTS = 16;            // защитный предел; реальное число мест задаёт карта на клиенте
const MAX_MEMBERS = 24;          // игроки + зрители
const MAX_ROOMS = 500;
const LAG_TURNS = 25;            // отставание самого медленного игрока, после которого ходы ставятся на паузу (2,5 с)
const LAG_DROP_MS = 45000;       // столько ждём отстающего, затем отключаем его
const READY_TIMEOUT_MS = 45000;  // ожидание загрузки карты у всех игроков
const MAX_CMDS_PER_TURN = 64;    // от одного игрока за ход
const CODE_ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const AI_LEVELS = ['easy', 'normal', 'hard', 'brutal', 'invincible'];

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon', '.md': 'text/markdown; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8', '.wasm': 'application/wasm',
};

const clean = (s, n) => String(s ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, n);

/**
 * Запустить сервер. opts: {port, host, root, turnMs, quiet}. Возвращает Promise<{server, port, close(), stats()}>.
 * turnMs — длительность хода в мс (по умолчанию 100 = 3 тика по 1/30 с; тесты ускоряют время).
 */
export function startServer(opts = {}) {
  const root = path.resolve(opts.root || path.join(path.dirname(fileURLToPath(import.meta.url)), '..'));
  const turnMs = Math.max(5, opts.turnMs || TURN_TICKS * 1000 / 30);
  const log = opts.quiet ? () => {} : (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
  const rooms = new Map();   // code -> Room
  const clients = new Set();
  let nextClientId = 1;

  // ------------------------------------------------------------ статика
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    if (url.pathname === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ ok: true, proto: PROTO, rooms: rooms.size, clients: clients.size }));
      return;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); res.end(); return; }
    let rel;
    try { rel = decodeURIComponent(url.pathname); } catch { res.writeHead(400); res.end(); return; }
    if (rel.endsWith('/')) rel += 'index.html';
    const file = path.resolve(root, '.' + rel);
    const inside = file === root || file.startsWith(root + path.sep);
    // не отдаём код сервера, скрытые файлы и выход за пределы папки
    const parts = path.relative(root, file).split(path.sep);
    if (!inside || parts.some((p) => p.startsWith('.')) || parts[0] === 'server' || parts[0] === 'node_modules') {
      res.writeHead(404); res.end('Not found'); return;
    }
    fs.stat(file, (err, st) => {
      if (err || !st.isFile()) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('Not found'); return; }
      const mtime = st.mtime.toUTCString();
      const headers = {
        'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
        'Last-Modified': mtime, 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff',
      };
      if (req.headers['if-modified-since'] === mtime) { res.writeHead(304, headers); res.end(); return; }
      headers['Content-Length'] = st.size;
      res.writeHead(200, headers);
      if (req.method === 'HEAD') { res.end(); return; }
      fs.createReadStream(file).on('error', () => res.destroy()).pipe(res);
    });
  });

  // ------------------------------------------------------------ WebSocket
  server.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url, 'http://x');
    if (url.pathname !== '/ws' || clients.size >= MAX_ROOMS * 4) { socket.destroy(); return; }
    const ws = acceptUpgrade(req, socket, head, { maxPayload: 64 * 1024 });
    if (!ws) return;
    const c = { id: nextClientId++, ws, name: 'Игрок', v: null, room: null, hello: false, rate: 0, rateT: Date.now() };
    clients.add(c);
    ws.onmessage = (text) => onMessage(c, text);
    ws.onclose = () => { clients.delete(c); leaveRoom(c, 'disconnect'); };
  });

  // пинг и отключение «мёртвых» соединений
  const pinger = setInterval(() => {
    const now = Date.now();
    for (const c of clients) {
      if (now - c.ws.lastSeen > 40000) c.ws.terminate();
      else c.ws.ping();
    }
  }, 15000);
  pinger.unref?.();

  const send = (c, msg) => { if (c?.ws.open) c.ws.send(typeof msg === 'string' ? msg : JSON.stringify(msg)); };
  const err = (c, msg) => send(c, { t: 'error', msg });

  function onMessage(c, text) {
    // ограничение частоты: не больше 400 сообщений за 2 с
    const now = Date.now();
    if (now - c.rateT > 2000) { c.rateT = now; c.rate = 0; }
    if (++c.rate > 400) { c.ws.close(1008, 'rate limit'); return; }
    let m;
    try { m = JSON.parse(text); } catch { return; }
    if (!m || typeof m !== 'object' || typeof m.t !== 'string') return;
    if (m.t === 'ping') { send(c, { t: 'pong', ts: m.ts }); return; }
    if (!c.hello) {
      if (m.t !== 'hello') return;
      if (m.proto !== PROTO) { err(c, 'Версия сетевого протокола не совпадает с сервером. Обновите игру.'); c.ws.close(1000, 'proto'); return; }
      c.hello = true;
      c.name = clean(m.name, 24) || 'Игрок';
      c.v = clean(m.v, 32);
      send(c, { t: 'welcome', id: c.id, proto: PROTO });
      return;
    }
    const r = c.room;
    switch (m.t) {
      case 'create': {
        if (r) leaveRoom(c, 'leave');
        if (rooms.size >= MAX_ROOMS) { err(c, 'Сервер переполнен, попробуйте позже.'); return; }
        const room = newRoom(c);
        log(`комната ${room.code} создана (${c.name})`);
        joinRoom(c, room);
        return;
      }
      case 'join': {
        const code = clean(m.code, 12).toUpperCase();
        const room = rooms.get(code);
        if (!room) { err(c, `Комната ${code || '?'} не найдена.`); return; }
        if (room === r) return;
        if (room.phase !== 'lobby') { err(c, 'В этой комнате уже идёт бой.'); return; }
        if (room.members.size >= MAX_MEMBERS) { err(c, 'Комната заполнена.'); return; }
        if (room.v && c.v !== room.v) { err(c, `Версия игры отличается: у вас ${c.v || '?'}, у создателя комнаты ${room.v}. Обновите страницу.`); return; }
        if (r) leaveRoom(c, 'leave');
        joinRoom(c, room);
        return;
      }
      case 'leave': if (r) leaveRoom(c, 'leave'); return;
      case 'chat': {
        if (!r) return;
        const text = clean(m.text, 200);
        if (text) broadcast(r, { t: 'chat', from: c.name, id: c.id, text });
        return;
      }
      default: break;
    }
    if (!r) return;
    if (r.phase === 'lobby') lobbyMessage(c, r, m);
    else gameMessage(c, r, m);
  }

  // ------------------------------------------------------------ комнаты
  function newCode() {
    for (let k = 0; k < 1000; k++) {
      let s = '';
      for (let i = 0; i < 5; i++) s += CODE_ABC[randomInt(CODE_ABC.length)];
      if (!rooms.has(s)) return s;
    }
    throw new Error('no free room code');
  }
  function newRoom(host) {
    const room = {
      code: newCode(), hostId: host.id, v: host.v, members: new Map(), phase: 'lobby',
      settings: { mapId: null, credits: 4000, cap: 250, fog: true, victory: 'buildings', onLeave: 'ai' },
      slots: [], game: null, created: Date.now(),
    };
    for (let i = 0; i < 2; i++) room.slots.push(newSlot(room, i));
    rooms.set(room.code, room);
    return room;
  }
  function newSlot(room, i) {
    return { type: 'open', ai: 'normal', member: null, team: i, color: freeColor(room) };
  }
  function freeColor(room) {
    for (let c = 0; c < 32; c++) if (!room.slots.some((s) => s.color === c)) return c;
    return 0;
  }
  function slotOf(room, id) { return room.slots.findIndex((s) => s.member === id); }

  function joinRoom(c, room) {
    c.room = room;
    room.members.set(c.id, c);
    // занять первое свободное место, иначе — зритель
    const free = room.slots.findIndex((s) => s.type === 'open' && s.member == null);
    if (free >= 0) room.slots[free].member = c.id;
    sendState(room);
  }

  function leaveRoom(c, why) {
    const room = c.room;
    if (!room) return;
    c.room = null;
    room.members.delete(c.id);
    const si = slotOf(room, c.id);
    if (room.phase === 'lobby') {
      if (si >= 0) room.slots[si].member = null;
    } else if (room.game) {
      const g = room.game;
      const pid = g.pidOf.get(c.id);
      if (pid != null && !g.left.has(pid)) {
        g.left.add(pid);
        g.pending.push([pid, { type: '_leave', mode: room.settings.onLeave }]);
        log(`комната ${room.code}: ${c.name} покинул бой (${why})`);
      }
      g.acks.delete(c.id);
      g.ready.delete(c.id);
    }
    if (!room.members.size) { closeRoom(room); return; }
    if (room.hostId === c.id) room.hostId = room.members.keys().next().value;
    if (room.phase === 'lobby') sendState(room);
    else broadcast(room, { t: 'left', name: c.name, id: c.id });
  }

  function closeRoom(room) {
    if (room.game?.timer) clearTimeout(room.game.timer);
    rooms.delete(room.code);
    log(`комната ${room.code} закрыта`);
  }

  function roomView(room) {
    return {
      code: room.code, hostId: room.hostId, phase: room.phase, settings: room.settings,
      slots: room.slots.map((s) => ({ type: s.type, ai: s.ai, member: s.member, team: s.team, color: s.color })),
      members: [...room.members.values()].map((m) => ({ id: m.id, name: m.name, slot: slotOf(room, m.id) })),
    };
  }
  function sendState(room) {
    const msg = JSON.stringify({ t: 'state', room: roomView(room) });
    for (const m of room.members.values()) send(m, msg);
  }
  function broadcast(room, msg) {
    const s = typeof msg === 'string' ? msg : JSON.stringify(msg);
    for (const m of room.members.values()) send(m, s);
  }

  function lobbyMessage(c, room, m) {
    const isHost = room.hostId === c.id;
    switch (m.t) {
      case 'slot': { // занять место (или стать зрителем при i = -1)
        const i = m.i | 0;
        const cur = slotOf(room, c.id);
        if (i === -1) { if (cur >= 0) room.slots[cur].member = null; sendState(room); return; }
        const s = room.slots[i];
        if (!s || s.type !== 'open' || (s.member != null && s.member !== c.id)) { err(c, 'Это место занято.'); return; }
        if (cur >= 0) room.slots[cur].member = null;
        s.member = c.id;
        sendState(room);
        return;
      }
      case 'setSlot': {
        const s = room.slots[m.i | 0];
        if (!s) return;
        const own = s.member === c.id;
        if (!isHost && !own) return;
        if (isHost && m.type != null) {
          if (m.type === 'open' || m.type === 'closed') { s.type = m.type; s.member = null; }
          else if (m.type === 'ai' && AI_LEVELS.includes(m.ai)) { s.type = 'ai'; s.ai = m.ai; s.member = null; }
        }
        if (m.team != null) s.team = Math.max(0, Math.min(MAX_SLOTS - 1, m.team | 0));
        if (m.color != null) {
          const col = Math.max(0, Math.min(31, m.color | 0));
          if (!room.slots.some((o) => o !== s && o.color === col)) s.color = col;
        }
        sendState(room);
        return;
      }
      case 'settings': {
        if (!isHost) return;
        const st = room.settings, v = m.settings || {};
        if (v.mapId != null) st.mapId = clean(v.mapId, 40);
        if (v.credits != null) st.credits = Math.max(0, Math.min(1e6, +v.credits || 0));
        if (v.cap != null) st.cap = Math.max(10, Math.min(2000, v.cap | 0));
        if (v.fog != null) st.fog = !!v.fog;
        if (v.victory === 'buildings' || v.victory === 'hq') st.victory = v.victory;
        if (v.onLeave === 'ai' || v.onLeave === 'idle') st.onLeave = v.onLeave;
        if (v.count != null) {
          const n = Math.max(2, Math.min(MAX_SLOTS, v.count | 0));
          while (room.slots.length < n) room.slots.push(newSlot(room, room.slots.length));
          room.slots.length = n;
          // участники выпавших мест становятся зрителями (у них просто нет места)
        }
        sendState(room);
        return;
      }
      case 'start': {
        if (!isHost) { err(c, 'Начать бой может только создатель комнаты.'); return; }
        startGame(c, room);
        return;
      }
      default: return;
    }
  }

  function startGame(c, room) {
    const st = room.settings;
    if (!st.mapId) { err(c, 'Выберите карту.'); return; }
    const players = [];
    const pidOf = new Map();
    room.slots.forEach((s) => {
      if (s.type === 'ai') players.push({ name: null, team: s.team, colorIndex: s.color, ai: s.ai });
      else if (s.type === 'open' && s.member != null && room.members.has(s.member)) {
        pidOf.set(s.member, players.length);
        players.push({ name: room.members.get(s.member).name, team: s.team, colorIndex: s.color, ai: null, member: s.member });
      }
    });
    if (players.length < 2) { err(c, 'Нужно минимум два участника боя (игроки или ИИ).'); return; }
    if (new Set(players.map((p) => p.team)).size < 2) { err(c, 'Нужны хотя бы две разные команды.'); return; }
    if (!pidOf.size) { err(c, 'Займите место в бою или добавьте игроков.'); return; }
    const cfg = {
      mapId: st.mapId, seed: randomInt(1, 2 ** 31 - 1), players,
      startCredits: st.credits, unitCap: st.cap, fog: st.fog, victory: st.victory,
    };
    room.phase = 'loading';
    room.game = {
      cfg, pidOf, nextTurn: 0, pending: [], left: new Set(), acks: new Map(), ready: new Set(),
      hashes: new Map(), desync: false, t0: 0, startAt: Date.now(), timer: null, waiting: null, waitSince: 0,
    };
    for (const m of room.members.values()) {
      send(m, { t: 'start', cfg, you: pidOf.has(m.id) ? pidOf.get(m.id) : -1, turnTicks: TURN_TICKS, turnMs, onLeave: st.onLeave });
    }
    log(`комната ${room.code}: бой начат, карта ${st.mapId}, участников ${players.length}`);
    sendState(room);
    room.game.timer = setTimeout(() => runTurns(room), 200);
  }

  // ------------------------------------------------------------ бой: ходы, отставание, синхронизация
  function playersOnline(room) {
    const out = [];
    for (const [id, pid] of room.game.pidOf) if (room.members.has(id)) out.push({ id, pid });
    return out;
  }

  function runTurns(room) {
    const g = room.game;
    if (!g || !rooms.has(room.code)) return;
    const now = Date.now();
    const online = playersOnline(room);
    if (room.phase === 'loading') {
      const allReady = online.every((p) => g.ready.has(p.id));
      if (!allReady && now - g.startAt < READY_TIMEOUT_MS) { g.timer = setTimeout(() => runTurns(room), 100); return; }
      room.phase = 'game';
      g.t0 = now;
      sendState(room);
    }
    // отставание: самый медленный игрок (зрителей не ждём)
    let minAck = Infinity;
    const lagging = [];
    for (const p of online) {
      const a = g.acks.get(p.id) ?? -1;
      if (a < minAck) minAck = a;
      if (g.nextTurn - 1 - a > LAG_TURNS) lagging.push(p);
    }
    if (lagging.length) {
      if (!g.waiting) { g.waiting = true; g.waitSince = now; }
      broadcastWait(room, lagging);
      if (now - g.waitSince > LAG_DROP_MS) {
        for (const p of lagging) { const m = room.members.get(p.id); log(`комната ${room.code}: ${m?.name} отключён (отставание)`); m?.ws.close(4000, 'lag'); }
      }
      g.t0 += 100; // время ожидания не накапливает долг по ходам
      g.timer = setTimeout(() => runTurns(room), 100);
      return;
    }
    if (g.waiting && (minAck === Infinity || g.nextTurn - 1 - minAck <= LAG_TURNS / 2)) {
      g.waiting = null;
      broadcastWait(room, []);
    }
    // выдать все ходы, которые положены по времени (не больше 10 за раз)
    const due = Math.floor((now - g.t0) / turnMs) + 1;
    let k = 0;
    while (g.nextTurn < due && k < 10) {
      const msg = { t: 'turn', n: g.nextTurn };
      if (g.pending.length) { msg.c = g.pending; g.pending = []; }
      broadcast(room, msg);
      g.nextTurn++; k++;
    }
    if (g.nextTurn < due - 50) g.t0 = now - g.nextTurn * turnMs; // сервер «проспал» — не догоняем рывком
    const nextAt = g.t0 + g.nextTurn * turnMs;
    g.timer = setTimeout(() => runTurns(room), Math.max(1, nextAt - Date.now()));
  }

  function broadcastWait(room, lagging) {
    const key = lagging.map((p) => p.pid).join(',');
    if (room.game.waitKey === key) return;
    room.game.waitKey = key;
    broadcast(room, { t: 'wait', pids: lagging.map((p) => p.pid), names: lagging.map((p) => room.members.get(p.id)?.name || '?') });
  }

  function gameMessage(c, room, m) {
    const g = room.game;
    if (!g) return;
    switch (m.t) {
      case 'ready': g.ready.add(c.id); return;
      case 'cmd': {
        const pid = g.pidOf.get(c.id);
        if (pid == null || g.left.has(pid)) return;
        const cmd = m.c;
        if (!cmd || typeof cmd !== 'object' || typeof cmd.type !== 'string' || cmd.type.length > 24) return;
        if (cmd.type.startsWith('_') && cmd.type !== '_surrender') return;
        let n = 0;
        for (const [p] of g.pending) if (p === pid) n++;
        if (n >= MAX_CMDS_PER_TURN) return;
        g.pending.push([pid, cmd]);
        return;
      }
      case 'sync': {
        const n = m.n | 0;
        if (n < 0 || n >= g.nextTurn) return;
        if (g.pidOf.has(c.id)) g.acks.set(c.id, Math.max(g.acks.get(c.id) ?? -1, n));
        if (typeof m.h !== 'string' || g.desync) return;
        let e = g.hashes.get(n);
        if (!e) { e = new Map(); g.hashes.set(n, e); }
        e.set(c.id, m.h.slice(0, 32));
        if (new Set(e.values()).size > 1) {
          g.desync = true;
          log(`комната ${room.code}: РАССИНХРОНИЗАЦИЯ на ходу ${n}`);
          const hashes = {};
          for (const [id, h] of e) hashes[room.members.get(id)?.name || id] = h;
          broadcast(room, { t: 'desync', n, tick: (n + 1) * TURN_TICKS, hashes });
        }
        // старые отпечатки не храним
        if (g.hashes.size > 64) for (const k of g.hashes.keys()) { if (g.hashes.size <= 48) break; g.hashes.delete(k); }
        return;
      }
      default: return;
    }
  }

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(opts.port ?? 8080, opts.host || '0.0.0.0', () => {
      const port = server.address().port;
      resolve({
        server, port,
        stats: () => ({ rooms: rooms.size, clients: clients.size }),
        close: () => new Promise((res) => {
          clearInterval(pinger);
          for (const r of rooms.values()) closeRoom(r);
          for (const c of clients) c.ws.terminate();
          server.close(() => res());
        }),
      });
    });
  });
}

// Запуск из командной строки
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = +(process.argv[2] || process.env.PORT || 8080);
  startServer({ port, host: process.env.HOST }).then(({ port: p }) => {
    console.log(`Steel Front: сервер онлайн-игры запущен на порту ${p}`);
    console.log(`  На этом компьютере: http://localhost:${p}`);
    for (const list of Object.values(os.networkInterfaces())) {
      for (const a of list || []) if (a.family === 'IPv4' && !a.internal) console.log(`  В локальной сети:   http://${a.address}:${p}`);
    }
    console.log('  Остановить: Ctrl+C');
  }).catch((e) => {
    console.error(e.code === 'EADDRINUSE' ? `Порт ${port} занят. Укажите другой: npm run online -- 8090` : e);
    process.exit(1);
  });
}
