// Реплей: запись снимков во время боя ИИ, прореживание длинного боя, просмотр (×4, вся карта, значки)
// на поддельном DOM — проверка логики и стоимости кадра без браузера.
// Запуск: node tests/ui-replay.mjs [--minutes 6] [--map two_shores] [--players 2]
import { Game } from '../js/core/game.js';
import { DT } from '../js/core/constants.js';

let failures = 0;
const check = (cond, msg) => { console.log(cond ? '  ✓' : '  ✗', msg); if (!cond) failures++; return !!cond; };
const mi = process.argv.indexOf('--minutes');
const MINUTES = mi > 0 ? +process.argv[mi + 1] : 6;
const argv = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const MAP = argv('map', 'two_shores'), NP = +argv('players', 2);
const NAMES = ['Альфа', 'Браво', 'Чарли', 'Дельта', 'Эхо', 'Фокстрот', 'Гольф', 'Отель'];
const DIFFS = ['hard', 'brutal', 'normal', 'hard', 'brutal', 'normal', 'hard', 'easy'];

// ---------------------------------------------------------------- поддельный DOM (только то, что нужно плееру)
const stats = { drawImage: 0, arc: 0 };
function fakeCtx() {
  const target = { canvas: null };
  return new Proxy(target, {
    get(t, k) {
      if (k in t) return t[k];
      if (k === 'drawImage') return () => { stats.drawImage++; };
      if (k === 'arc') return () => { stats.arc++; };
      if (k === 'createImageData') return (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) });
      if (k === 'getImageData') return (x, y, w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) });
      if (k === 'createLinearGradient' || k === 'createRadialGradient' || k === 'createPattern') return () => ({ addColorStop() {} });
      if (k === 'measureText') return () => ({ width: 10 });
      return () => {};
    },
    set(t, k, v) { t[k] = v; return true; },
  });
}
function fakeEl(tag = 'div') {
  const listeners = {};
  const el = {
    tagName: tag, hidden: true, textContent: '', innerHTML: '', value: '0', className: '', children: [],
    width: 300, height: 150, dataset: {},
    style: { setProperty() {} },
    classList: { _s: new Set(), toggle(c, on) { on ??= !this._s.has(c); if (on) this._s.add(c); else this._s.delete(c); }, add(c) { this._s.add(c); }, remove(c) { this._s.delete(c); }, contains(c) { return this._s.has(c); } },
    append(...c) { el.children.push(...c); }, setAttribute() {},
    addEventListener(t, f) { (listeners[t] ||= []).push(f); }, removeEventListener(t, f) { listeners[t] = (listeners[t] || []).filter((x) => x !== f); },
    querySelectorAll() { return []; }, closest() { return null; },
    getContext() { const c = fakeCtx(); c.canvas = el; return c; },
    _listeners: listeners,
  };
  return el;
}
const els = {};
const byId = (id) => (els[id] ||= fakeEl(id === 'game' ? 'canvas' : 'div'));
const speeds = [2, 4, 8].map((v) => { const b = fakeEl('button'); b.dataset.rpSpeed = String(v); return b; });
byId('replay-ui').querySelectorAll = () => speeds;
globalThis.document = {
  body: fakeEl('body'), activeElement: null,
  getElementById: byId, querySelector: (s) => byId(s.replace(/^#/, '')), createElement: (t) => fakeEl(t),
};
globalThis.innerWidth = 1280; globalThis.innerHeight = 720; globalThis.devicePixelRatio = 1;
globalThis.addEventListener = () => {}; globalThis.removeEventListener = () => {};
let rafCb = null;
globalThis.requestAnimationFrame = (cb) => { rafCb = cb; return 1; };
globalThis.cancelAnimationFrame = () => { rafCb = null; };
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };

const { ReplayRecorder, F_BUILDING } = await import('../js/ui/replay.js');
const { ReplayPlayer } = await import('../js/ui/replayPlayer.js');
const { encodeReplay, decodeReplay, replayToBlob, replayFromBlob, tilesHash, exportName } = await import('../js/ui/replay.js');
const { GameLog } = await import('../js/ui/gamelog.js');
const { StatsRecorder } = await import('../js/ui/stats.js');
const { statsData, statsCsv } = await import('../js/ui/exports.js');

// ---------------------------------------------------------------- запись
console.log(`\n[запись: бой ИИ, ${MINUTES} мин, карта ${MAP}, игроков ${NP}]`);
const game = new Game({ mapId: MAP, seed: 11, localPlayer: -1, players: NAMES.slice(0, NP).map((name, i) => ({ name, ai: DIFFS[i] })) });
const rec = new ReplayRecorder(game).attach();
const sstats = new StatsRecorder(game).attach();
const glog = new GameLog(game).attach();
let recMs = 0, simMs = 0, mismatch = 0, checked = 0, maxEnts = 0;
const ticks = Math.round(MINUTES * 60 / DT);
for (let i = 0; i < ticks && !game.over; i++) {
  let a = performance.now();
  game.step();
  simMs += performance.now() - a;
  a = performance.now();
  rec.onStep();
  recMs += performance.now() - a;
  maxEnts = Math.max(maxEnts, game.list.length);
  // сразу после снимка: снимок совпадает с состоянием мира
  if (rec.lastTick === game.tick && rec.nFrames % 40 === 0) {
    const f = rec.nFrames - 1, off = rec.fOff[f], n = rec.fCnt[f];
    const live = game.list.filter((e) => !e.dead && e.carriedBy == null);
    if (live.length !== n) mismatch++;
    for (let j = 0; j < n; j++) {
      const e = game.entities.get(rec.rId[off + j]);
      if (!e || Math.abs(e.x - rec.rX[off + j]) > 0.51 || Math.abs(e.y - rec.rY[off + j]) > 0.51) mismatch++;
      if (j && rec.rId[off + j] <= rec.rId[off + j - 1]) mismatch++;
    }
    checked++;
  }
}
const data = rec.data();
const mb = rec.bytes / 1e6;
console.log(`  тиков ${game.tick}, снимков ${rec.nFrames}, записей ${rec.nRec}, гибелей ${rec.nEv}, клеток боя ${rec.nHeat}, макс. сущностей ${maxEnts}`);
console.log(`  симуляция ${simMs.toFixed(0)} мс, запись ${recMs.toFixed(1)} мс (${(recMs / simMs * 100).toFixed(2)}%), объём ${mb.toFixed(2)} МБ`);
check(rec.nFrames >= Math.floor(game.tick / 15), 'снимок каждые 15 тиков (0.5 с)');
check(checked > 3 && mismatch === 0, `снимки совпадают с миром и упорядочены по id (проверено ${checked})`);
check(recMs < simMs * 0.05, 'запись дешевле 5% симуляции');
check(mb < 0.2 * MINUTES + 1, `объём разумный: ${mb.toFixed(2)} МБ за ${MINUTES} мин`);
check((rec.nEv > 0 && rec.nHeat > 0) || MINUTES < 5, 'гибели и места боёв записаны');
check(data.header.players.length === NP && data.header.types.length > 10 && data.header.pools.length > 0, 'заголовок: игроки, типы, месторождения');
let bld = 0;
for (let j = 0; j < data.fCnt[0]; j++) if (data.rFlags[data.fOff[0] + j] & F_BUILDING) bld++;
check(bld >= 2, 'в первом снимке есть стартовые здания');
rec.detach();

// ---------------------------------------------------------------- файл реплея
console.log('\n[файл реплея]');
{
  const raw = encodeReplay(data);
  const back = decodeReplay(raw);
  let same = back.header.endTick === data.header.endTick && back.nukes.length === data.nukes.length;
  for (const k of ['fTick', 'fOff', 'fCnt', 'hCell', 'rId', 'rX', 'rY', 'rType', 'rOwner', 'rHp', 'rFlags', 'eTick', 'eX']) {
    if (back[k].length !== data[k].length) same = false;
    else for (let i = 0; i < data[k].length; i++) if (back[k][i] !== data[k][i]) { same = false; break; }
  }
  check(same, `упаковка и чтение без потерь (${(raw.length / 1e6).toFixed(2)} МБ без сжатия)`);
  const blob = await replayToBlob(data);
  const fromBlob = await replayFromBlob(blob);
  check(fromBlob.rId.length === data.rId.length && fromBlob.header.tilesHash === tilesHash(game.map.tiles), `сжатый файл ${(blob.size / 1e6).toFixed(2)} МБ читается обратно`);
  check(blob.size < raw.length * 0.6, 'gzip заметно уменьшает файл');
  const fakePng = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4, 5]);
  const withOv = decodeReplay(encodeReplay(data, fakePng));
  check(withOv.overviewPng?.length === fakePng.length && withOv.overviewPng.every((b, i) => b === fakePng[i]) && withOv.rId.length === data.rId.length, 'миниатюра карты сохраняется в файле и читается обратно');
  check(decodeReplay(raw).overviewPng === null, 'файл без миниатюры тоже читается');
  const bad = (bytes, re, msg) => { let e = null; try { decodeReplay(bytes); } catch (err) { e = err; } check(e && re.test(e.message), `${msg}: «${e?.message}»`); };
  bad(new TextEncoder().encode('hello world, not a replay'), /не файл реплея/, 'чужой файл');
  bad(raw.slice(0, raw.length - 100), /обрезан/, 'обрезанный файл');
  const broken = raw.slice(); new DataView(broken.buffer).setUint16(4, 99, true);
  bad(broken, /другой версии/, 'другая версия');
  const evil = JSON.parse(new TextDecoder().decode(raw.subarray(12, 12 + new DataView(raw.buffer).getUint32(8, true))));
  evil.lens.fCnt = evil.lens.fCnt - 1;
  const ej = new TextEncoder().encode(JSON.stringify(evil));
  const ev = new Uint8Array(12 + ((ej.length + 3) & ~3) + raw.length); ev.set(raw.subarray(0, 12)); new DataView(ev.buffer).setUint32(8, ej.length, true); ev.set(ej, 12);
  ev.set(raw.subarray(12 + ((new DataView(raw.buffer).getUint32(8, true) + 3) & ~3)), 12 + ((ej.length + 3) & ~3));
  bad(ev, /повреждён/, 'несогласованные размеры');
  check(/^steelfront-.+-\d{4}-\d\d-\d\d_\d\d-\d\d\.sfreplay$/.test(exportName('Два берега', '.sfreplay')), 'имя файла: ' + exportName('Два берега', '.sfreplay'));
}

// ---------------------------------------------------------------- статистика и лог
console.log('\n[статистика и лог]');
{
  const fakeSession = { game, stats: sstats };
  const sd = statsData(fakeSession);
  check(sd.players.length === NP && sd.times.length > 10 && sd.players[0].series.credits.length === sd.times.length, `статистика: ${sd.times.length} замеров, хроника ${sd.chronicle.length}`);
  const json = JSON.stringify(sd);
  check(json.length > 1000 && JSON.parse(json).map.seed === game.seed, 'статистика сериализуется в JSON');
  const csv = statsCsv(fakeSession);
  const lines = csv.split('\r\n');
  check(csv.startsWith('\ufeff') && lines.length > sd.times.length * 2 && lines.some((l) => l.startsWith('Время, с;Игрок;Кредиты')), `таблица CSV: ${lines.length} строк`);
  const txt = glog.text({ version: 'test' });
  check(glog.lines.length > 20 && /лог боя/.test(txt) && /построил|выпустил/.test(txt), `лог: ${glog.lines.length} строк`);
  const before = glog.errors;
  console.error('проверочная ошибка лога');
  check(glog.errors === before + 1 && glog.lines.at(-1).includes('проверочная ошибка'), 'ошибки консоли попадают в лог');
  glog.detach(); sstats.detach();
}

// ---------------------------------------------------------------- прореживание длинного боя
console.log('\n[прореживание]');
{
  const g2 = new Game({ mapId: 'two_shores', seed: 3, localPlayer: -1, players: [{ name: 'A', ai: 'normal' }, { name: 'B', ai: 'normal' }] });
  const r2 = new ReplayRecorder(g2, { maxRecords: 4000 }).attach();
  for (let i = 0; i < 30 * 90; i++) { g2.step(); r2.onStep(); }
  const d2 = r2.data();
  let ordered = true;
  for (let f = 1; f < d2.fTick.length; f++) if (d2.fTick[f] <= d2.fTick[f - 1] || d2.fOff[f] !== d2.fOff[f - 1] + d2.fCnt[f - 1]) ordered = false;
  check(r2.interval > 15 && r2.nRec <= 4000 + 200, `интервал вырос до ${r2.interval} тиков, записей ${r2.nRec}`);
  check(ordered && d2.fTick[d2.fTick.length - 1] === g2.tick, 'снимки по порядку, последний — конец записи');
  check(d2.hOff[d2.hOff.length - 1] + d2.hCnt[d2.hCnt.length - 1] === d2.hCell.length, 'клетки боёв согласованы');
  r2.detach();
}

// ---------------------------------------------------------------- просмотр
console.log('\n[просмотр ×4]');
const app = {};
let exited = false;
const player = new ReplayPlayer(app, data, { onExit: () => { exited = true; } });
check(player.speed === 4, 'скорость по умолчанию ×4');
check(!!player.terrain && !!player.mapImg, 'карта пересоздана по сиду и отрисована подложкой реплея');
{
  const alien = { ...data, header: { ...data.header, tilesHash: (data.header.tilesHash ^ 1) >>> 0 } };
  const p2 = new ReplayPlayer({}, alien, { onExit() {} });
  check(!p2.terrain, 'чужая карта (не совпал отпечаток) не подменяет запись, берётся сохранённая миниатюра');
  p2.destroy();
}
check(Math.abs(player.zoom * data.header.w - (1280 - 16)) < 1 || Math.abs(player.zoom * data.header.h - (720 - 58 - 64)) < 1, 'вся карта на экране (максимальный обзор)');
player.start();
// 60 кадров по 16.7 мс — время идёт ×4, кадры рисуются не чаще 30/с
let now = 1000;
player.last = now;
let renders = 0;
const origRender = player.render.bind(player);
let renderMs = 0;
player.render = () => { renders++; const a = performance.now(); origRender(); renderMs += performance.now() - a; };
for (let i = 0; i < 60; i++) { now += 1000 / 60; player.frame(now); }
const advanced = player.t - data.fTick[0];
check(Math.abs(advanced - 4 * 30) < 2, `за 1 с реального времени прошло ${(advanced * DT).toFixed(2)} с боя (×4)`);
check(renders <= 31 && renders >= 25, `кадров отрисовано ${renders} за 1 с (≤30)`);
// перемотка в середину боя — проверка значков и интерполяции
player.seekTo(data.header.endTick * 0.7);
stats.drawImage = 0;
const a = performance.now();
const N = 200;
for (let i = 0; i < N; i++) { player.t += 0.37; player.render(); }
const per = (performance.now() - a) / N;
const fa = player.findFrame(player.t);
stats.drawImage = 0; player.render();
const icons = stats.drawImage - 1; // минус подложка
check(icons === data.fCnt[fa], `значков на кадр ${icons.toFixed(0)} (сущностей в снимке ${data.fCnt[fa]})`);
check(per < 2, `кадр реплея считается за ${per.toFixed(3)} мс (без рисования GPU)`);
const sum = [...player.counts].reduce((s, v) => s + v, 0);
check(sum > 0, `счётчики армий игроков: ${[...player.counts].join(' / ')}`);
// пауза: кадры не рисуются
player.paused = true; player.dirty = false; renders = 0;
for (let i = 0; i < 30; i++) { now += 1000 / 60; player.frame(now); }
check(renders === 0, 'на паузе кадры не рисуются');
// скорость ×8 и конец реплея
player.paused = false; player.setSpeed(8); player.seekTo(player.endTick - 10);
for (let i = 0; i < 20; i++) { now += 1000 / 60; player.frame(now); }
check(player.paused && player.t === player.endTick, 'в конце реплей встаёт на паузу');
player.togglePause();
check(!player.paused && player.t === 0, 'повтор с начала после конца');
player.exit();
check(exited && byId('replay-ui').hidden, 'выход закрывает интерфейс реплея');

console.log(failures ? `\n${failures} проверок не прошло` : '\nВсе проверки реплея прошли');
process.exit(failures ? 1 : 0);
