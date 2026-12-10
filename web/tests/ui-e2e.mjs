// E2E-проверка интерфейса Steel Front в Playwright (ПК и телефон).
// Сценарий: меню → быстрый бой → выделить строителя → построить наземный завод → заказать юнита → отправить в атаку.
// Плюс сенсорные жесты: прокрутка пальцем, пинч-зум (CDP Input.dispatchTouchEvent), миникарта.
// Запуск: node tests/ui-e2e.mjs [pc|phone|all] [--shots dir]
import { createRequire } from 'module';
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';
import path from 'path';
import fs from 'fs';

const require = createRequire(import.meta.url);
let pw;
try { pw = require('playwright'); } catch { pw = require('/opt/node-tools/node_modules/playwright'); }
const { chromium, devices } = pw;

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 8800 + Math.floor(Math.random() * 150);
const BASE = `http://127.0.0.1:${PORT}/?nosw`;
const which = process.argv[2] || 'all';
const shotsIdx = process.argv.indexOf('--shots');
const SHOTS = shotsIdx > 0 ? process.argv[shotsIdx + 1] : null;
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });

let failures = 0;
const log = (...a) => console.log(...a);
function check(cond, msg) {
  if (cond) log('  ✓', msg); else { failures++; log('  ✗', msg); }
  return !!cond;
}

const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1'], { cwd: ROOT, stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 900));

const browser = await chromium.launch();

async function setup(contextOpts, label) {
  const ctx = await browser.newContext(contextOpts);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await page.goto(BASE);
  await page.waitForFunction(() => !!window.__app, null, { timeout: 10000 });
  log(`\n[${label}]`);
  return { ctx, page, errors };
}

const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, name + '.png') }); };

// Вспомогательные функции в странице
async function installHooks(page) {
  await page.evaluate(() => {
    window.__cmds = [];
    window.__session.ctrl.onIssue = (cmd, ok) => window.__cmds.push({ type: cmd.type, unit: cmd.unit, ok, attackMove: !!cmd.attackMove });
  });
}
// Центрирует камеру на точке и возвращает экранные координаты
async function focus(page, x, y) {
  return page.evaluate(([x, y]) => {
    const s = window.__session;
    s.camera.stopMotion();
    s.camera.centerOn(x, y);
    const p = s.camera.toScreen(x, y);
    return { x: p.x, y: p.y };
  }, [x, y]);
}
async function ffwd(page, ticks, until) {
  return page.evaluate(async ([ticks, until]) => {
    const g = window.__game;
    const fn = until ? new Function('g', 'return (' + until + ')') : null;
    for (let i = 0; i < ticks; i++) {
      g.step();
      if (fn && i % 15 === 0 && fn(g)) return true;
      if (i % 600 === 0) await new Promise((r) => setTimeout(r, 0));
    }
    return fn ? !!fn(g) : true;
  }, [ticks, until || null]);
}
async function findFactorySpot(page) {
  return page.evaluate(async () => {
    const Sim = await import('./js/sim/index.js');
    const { UNITS } = await import('./js/data/units.js');
    const g = window.__game, s = window.__session;
    const def = UNITS.land_factory;
    const hq = g.list.find((e) => e.owner === g.localPlayer && e.def.isHQ);
    for (let r = 90; r < 400; r += 20) {
      for (let a = 0; a < Math.PI * 2; a += Math.PI / 10) {
        const x = hq.x + Math.cos(a) * r, y = hq.y + Math.sin(a) * r;
        const p = Sim.snapPlacement ? Sim.snapPlacement(g, def, x, y) : g.map.snapBuilding(def, x, y);
        const ok = Sim.canPlaceAt ? Sim.canPlaceAt(g, def, p.x, p.y) : g.map.canPlace(def, p.x, p.y);
        if (ok && g.isExplored(s.ctrl.team, p.x, p.y)) {
          // не рядом с месторождениями и юнитами
          if (g.query(p.x, p.y, 50).length) continue;
          return p;
        }
      }
    }
    return null;
  });
}
const visibleButton = (page, sel) => page.locator(sel).filter({ visible: true }).first();

// ------------------------------------------------------------------------------------------ ПК
async function runPC() {
  const { ctx, page, errors } = await setup({ viewport: { width: 1366, height: 768 } }, 'ПК 1366×768');
  await shot(page, 'pc-menu');
  await page.click('[data-action="quick"]');
  await page.waitForFunction(() => window.__session && document.body.classList.contains('in-game'));
  await page.waitForTimeout(500);
  await installHooks(page);
  check(await page.locator('#hud').isVisible(), 'HUD показан');

  // выделить строителя кликом
  const b = await page.evaluate(() => { const g = window.__game; const e = g.list.find((x) => x.owner === g.localPlayer && x.def.canBuild && !x.def.isBuilding); return e && { id: e.id, x: e.x, y: e.y }; });
  let p = await focus(page, b.x, b.y);
  await page.mouse.click(p.x, p.y);
  await page.waitForTimeout(250);
  check(await page.evaluate((id) => window.__session.ctrl.selection.has(id), b.id), 'строитель выделен кликом');

  // постройка завода
  await page.click('.bt:has-text("Производство")');
  await page.waitForTimeout(200);
  await page.click('.ub[aria-label="Наземный завод"]').catch(async () => {
    const name = await page.evaluate(async () => (await import('./js/data/units.js')).UNITS.land_factory.name);
    await page.click(`.ub[aria-label="${name}"]`);
  });
  check(await page.evaluate(() => window.__session.ctrl.placement?.key === 'land_factory'), 'режим постройки завода');
  const spot = await findFactorySpot(page);
  check(!!spot, 'найдено место для завода');
  p = await focus(page, spot.x, spot.y);
  await page.mouse.move(p.x + 3, p.y + 3);
  await page.mouse.move(p.x, p.y);
  await page.waitForTimeout(100);
  check(await page.evaluate(() => window.__session.ctrl.placement?.valid), 'призрак зелёный (можно строить)');
  await shot(page, 'pc-placement');
  await page.mouse.click(p.x, p.y);
  await page.waitForTimeout(150);
  check(await page.evaluate(() => window.__cmds.some((c) => c.type === 'build' && c.unit === 'land_factory' && c.ok)), 'приказ build принят');
  const built = await ffwd(page, 30 * 240, "g.list.some(e => e.owner === g.localPlayer && e.type === 'land_factory' && e.built >= 1)");
  check(built, 'завод достроен');

  // выделить завод и заказать юнита
  const f = await page.evaluate(() => { const g = window.__game; const e = g.list.find((x) => x.owner === g.localPlayer && x.type === 'land_factory'); return { id: e.id, x: e.x, y: e.y }; });
  p = await focus(page, f.x, f.y);
  await page.mouse.click(p.x, p.y);
  await page.waitForTimeout(250);
  check(await page.evaluate((id) => window.__session.ctrl.selection.has(id), f.id), 'завод выделен');
  const tankName = await page.evaluate(async () => (await import('./js/data/units.js')).UNITS.light_tank.name);
  await page.click(`.ub[aria-label="${tankName}"]`);
  await page.click(`.ub[aria-label="${tankName}"]`, { modifiers: ['Shift'] });
  await page.waitForTimeout(200);
  const qlen = await page.evaluate((id) => window.__game.get(id).queue.length, f.id);
  check(qlen >= 2, `очередь завода заполнена (${qlen})`);
  await shot(page, 'pc-factory');
  // отмена правым кликом
  await page.click(`.ub[aria-label="${tankName}"]`, { button: 'right' });
  await page.waitForTimeout(150);
  const qlen2 = await page.evaluate((id) => window.__game.get(id).queue.length, f.id);
  check(qlen2 === qlen - 1, 'ПКМ по кнопке отменяет единицу из очереди');
  const produced = await ffwd(page, 30 * 120, "g.list.some(e => e.owner === g.localPlayer && e.type === 'light_tank')");
  check(produced, 'танк произведён');

  // выделить танк (двойной клик — все такие на экране), атака-движение к врагу
  const t = await page.evaluate(() => { const g = window.__game; const e = g.list.find((x) => x.owner === g.localPlayer && x.type === 'light_tank'); return { id: e.id, x: e.x, y: e.y }; });
  p = await focus(page, t.x, t.y);
  await page.mouse.dblclick(p.x, p.y);
  await page.waitForTimeout(250);
  check(await page.evaluate((id) => window.__session.ctrl.selection.has(id), t.id), 'танк выделен');
  await page.keyboard.press('KeyA');
  check(await page.evaluate(() => window.__session.ctrl.mode === 'amove'), 'A — режим атаки-движения');
  // клик по миникарте в точку вражеской базы
  const mm = await page.locator('#minimap').boundingBox();
  const enemy = await page.evaluate(() => { const g = window.__game; const p = g.players.find((q) => q.id !== g.localPlayer); return { x: p.start.x / g.map.width, y: p.start.y / g.map.height }; });
  await page.mouse.click(mm.x + enemy.x * mm.width, mm.y + enemy.y * mm.height);
  await page.waitForTimeout(150);
  check(await page.evaluate(() => window.__cmds.some((c) => c.type === 'move' && c.attackMove && c.ok)), 'атака-движение отдана (через миникарту)');
  check(await page.evaluate((id) => window.__game.get(id)?.orders?.length > 0, t.id), 'у танка есть приказ');
  // ПКМ — движение, клавиши
  p = await focus(page, t.x + 120, t.y + 40);
  await page.mouse.click(p.x, p.y, { button: 'right' });
  await page.waitForTimeout(100);
  check(await page.evaluate(() => window.__cmds.filter((c) => c.type === 'move').length >= 2), 'ПКМ — приказ движения');
  await page.keyboard.press('Control+Digit1');
  await page.keyboard.press('Escape');
  check(await page.locator('.ov-card[data-ov="pause"]').isVisible(), 'Esc — пауза');
  await shot(page, 'pc-pause');
  await page.keyboard.press('Escape');
  check(!(await page.locator('#overlay').isVisible()), 'Esc — продолжить');
  // колесо — зум
  const z0 = await page.evaluate(() => window.__session.camera.zoom);
  await page.mouse.move(600, 350);
  await page.mouse.wheel(0, -400);
  await page.waitForTimeout(400);
  const z1 = await page.evaluate(() => window.__session.camera.zoom);
  check(z1 > z0, `колесо приближает (${z0.toFixed(2)} → ${z1.toFixed(2)})`);
  await shot(page, 'pc-game');
  check(errors.length === 0, 'нет ошибок в консоли' + (errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''));
  await ctx.close();
}

// ------------------------------------------------------------------------------------------ телефон
async function touch(cdp, type, points) {
  await cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map((p, i) => ({ x: p.x, y: p.y, id: p.id ?? i, radiusX: 4, radiusY: 4, force: 1 })) });
}
async function drag(page, cdp, from, to, steps = 8, hold = 0) {
  await touch(cdp, 'touchStart', [from]);
  if (hold) await page.waitForTimeout(hold);
  for (let i = 1; i <= steps; i++) {
    await touch(cdp, 'touchMove', [{ x: from.x + (to.x - from.x) * i / steps, y: from.y + (to.y - from.y) * i / steps }]);
    await page.waitForTimeout(16);
  }
  await touch(cdp, 'touchEnd', []);
}
const tapEl = async (page, sel) => { const bb = await visibleButton(page, sel).boundingBox(); await page.touchscreen.tap(bb.x + bb.width / 2, bb.y + bb.height / 2); };

async function runPhone(dev, label) {
  const { ctx, page, errors } = await setup({ ...devices[dev] }, label);
  const cdp = await ctx.newCDPSession(page);
  await shot(page, label + '-menu');
  await tapEl(page, '[data-action="quick"]');
  await page.waitForFunction(() => window.__session && document.body.classList.contains('in-game'));
  await page.waitForTimeout(500);
  await installHooks(page);
  check(await page.evaluate(() => document.body.classList.contains('touch')), 'сенсорный режим');

  // прокрутка пальцем
  const c0 = await page.evaluate(() => ({ x: window.__session.camera.x, y: window.__session.camera.y }));
  const vw = page.viewportSize();
  const mid = { x: vw.width * 0.5, y: vw.height * 0.4 };
  await drag(page, cdp, mid, { x: mid.x - 80, y: mid.y - 50 });
  await page.waitForTimeout(100);
  const c1 = await page.evaluate(() => ({ x: window.__session.camera.x, y: window.__session.camera.y }));
  check(Math.hypot(c1.x - c0.x, c1.y - c0.y) > 30, 'палец прокручивает камеру');

  // пинч-зум
  const z0 = await page.evaluate(() => window.__session.camera.zoom);
  await touch(cdp, 'touchStart', [{ x: mid.x - 40, y: mid.y, id: 1 }, { x: mid.x + 40, y: mid.y, id: 2 }]);
  for (let i = 1; i <= 8; i++) {
    await touch(cdp, 'touchMove', [{ x: mid.x - 40 - i * 10, y: mid.y, id: 1 }, { x: mid.x + 40 + i * 10, y: mid.y, id: 2 }]);
    await page.waitForTimeout(16);
  }
  await touch(cdp, 'touchEnd', []);
  await page.waitForTimeout(100);
  const z1 = await page.evaluate(() => window.__session.camera.zoom);
  check(z1 > z0 * 1.3, `пинч приближает (${z0.toFixed(2)} → ${z1.toFixed(2)})`);
  await page.evaluate((z) => { window.__session.camera.zoom = z; }, z0);

  // тап по строителю
  const b = await page.evaluate(() => { const g = window.__game; const e = g.list.find((x) => x.owner === g.localPlayer && x.def.canBuild && !x.def.isBuilding); return { id: e.id, x: e.x, y: e.y }; });
  let p = await focus(page, b.x, b.y);
  await page.touchscreen.tap(p.x, p.y);
  await page.waitForTimeout(250);
  check(await page.evaluate((id) => window.__session.ctrl.selection.has(id), b.id), 'тап выделяет строителя');

  // постройка: вкладка, кнопка, перетаскивание призрака, ✓
  await tapEl(page, '.bt:has-text("Завод"), .bt:has-text("Производство")');
  await page.waitForTimeout(200);
  const fName = await page.evaluate(async () => (await import('./js/data/units.js')).UNITS.land_factory.name);
  await tapEl(page, `.ub[aria-label="${fName}"]`);
  await page.waitForTimeout(150);
  check(await page.evaluate(() => window.__session.ctrl.placement?.key === 'land_factory'), 'режим постройки');
  check(await page.locator('#place-ctl').isVisible(), 'кнопки ✓/✗ показаны');
  const spot = await findFactorySpot(page);
  // подсказка «поверните телефон» может лечь поверх призрака (карты canyon/crater) — закрываем, как игрок
  await page.evaluate(() => { const h = document.getElementById('rotate-hint'); if (h) h.hidden = true; });
  // ставим камеру так, чтобы место было в центре, и тянем призрак пальцем от его текущей позиции
  await focus(page, spot.x, spot.y);
  const ghost = await page.evaluate(() => { const s = window.__session; const pl = s.ctrl.placement; return s.camera.toScreen(pl.x, pl.y); });
  const target = await page.evaluate(([x, y]) => window.__session.camera.toScreen(x, y), [spot.x, spot.y]);
  await drag(page, cdp, { x: ghost.x, y: ghost.y }, { x: target.x, y: target.y }, 10);
  await page.waitForTimeout(100);
  const pl = await page.evaluate(() => { const p = window.__session.ctrl.placement; return p && { x: p.x, y: p.y, valid: p.valid }; });
  check(pl && Math.hypot(pl.x - spot.x, pl.y - spot.y) < 30, 'призрак перетащен пальцем');
  if (!pl?.valid) { // точная подстановка, если снап сдвинул на занятую клетку
    await page.touchscreen.tap(target.x, target.y);
    await page.waitForTimeout(100);
  }
  check(await page.evaluate(() => window.__session.ctrl.placement?.valid), 'место допустимо');
  check(await page.evaluate(() => window.__cmds.length === 0), 'тап не строит сразу (нужно подтверждение)');
  await shot(page, label + '-placement');
  await tapEl(page, '#place-ok');
  await page.waitForTimeout(150);
  check(await page.evaluate(() => window.__cmds.some((c) => c.type === 'build' && c.ok)), '✓ — приказ build принят');
  check(await ffwd(page, 30 * 240, "g.list.some(e => e.owner === g.localPlayer && e.type === 'land_factory' && e.built >= 1)"), 'завод достроен');

  // завод: тап, заказать танк (×2), отмена долгим нажатием
  const f = await page.evaluate(() => { const g = window.__game; const e = g.list.find((x) => x.owner === g.localPlayer && x.type === 'land_factory'); return { id: e.id, x: e.x, y: e.y }; });
  p = await focus(page, f.x, f.y);
  await page.touchscreen.tap(p.x, p.y);
  await page.waitForTimeout(400);
  check(await page.evaluate((id) => window.__session.ctrl.selection.has(id), f.id), 'тап выделяет завод');
  const tName = await page.evaluate(async () => (await import('./js/data/units.js')).UNITS.light_tank.name);
  await tapEl(page, `.ub[aria-label="${tName}"]`);
  await page.waitForTimeout(120);
  await tapEl(page, `.ub[aria-label="${tName}"]`);
  await page.waitForTimeout(150);
  const q1 = await page.evaluate((id) => window.__game.get(id).queue.length, f.id);
  check(q1 >= 2, `очередь (${q1})`);
  await shot(page, label + '-factory');
  const bb = await visibleButton(page, `.ub[aria-label="${tName}"]`).boundingBox();
  await touch(cdp, 'touchStart', [{ x: bb.x + bb.width / 2, y: bb.y + bb.height / 2 }]);
  await page.waitForTimeout(650);
  await touch(cdp, 'touchEnd', []);
  await page.waitForTimeout(100);
  const q2 = await page.evaluate((id) => window.__game.get(id).queue.length, f.id);
  check(q2 === q1 - 1, 'долгое нажатие отменяет единицу');
  check(await ffwd(page, 30 * 120, "g.list.some(e => e.owner === g.localPlayer && e.type === 'light_tank')"), 'танк произведён');

  // кнопка «Армия», атака-движение с панели, тап по точке
  await tapEl(page, '#tool-army');
  await page.waitForTimeout(150);
  const t = await page.evaluate(() => { const g = window.__game; const e = g.list.find((x) => x.owner === g.localPlayer && x.type === 'light_tank'); return { id: e.id, x: e.x, y: e.y }; });
  check(await page.evaluate((id) => window.__session.ctrl.selection.has(id), t.id), '«Армия» выделяет танк');
  await tapEl(page, '#tool-amove');
  check(await page.evaluate(() => window.__session.ctrl.mode === 'amove'), 'режим атаки-движения');
  const enemy = await page.evaluate(() => { const g = window.__game; const p = g.players.find((q) => q.id !== g.localPlayer); return p.start; });
  // точка между базами
  const tgt = { x: (t.x + enemy.x) / 2, y: (t.y + enemy.y) / 2 };
  p = await focus(page, tgt.x, tgt.y);
  await page.touchscreen.tap(p.x, p.y);
  await page.waitForTimeout(150);
  check(await page.evaluate(() => window.__cmds.some((c) => c.type === 'move' && c.attackMove && c.ok)), 'атака-движение отдана тапом');
  // тап по земле — движение
  p = await focus(page, t.x + 100, t.y);
  await page.touchscreen.tap(p.x, p.y);
  await page.waitForTimeout(100);
  check(await page.evaluate(() => window.__cmds.filter((c) => c.type === 'move' && !c.attackMove && c.ok).length >= 1), 'тап по земле — приказ движения');
  // рамка: долгое нажатие + ведение
  p = await focus(page, t.x, t.y);
  await page.evaluate(() => window.__session.ctrl.clear());
  await drag(page, cdp, { x: p.x - 60, y: p.y - 60 }, { x: p.x + 60, y: p.y + 60 }, 6, 550);
  await page.waitForTimeout(100);
  check(await page.evaluate(() => window.__session.ctrl.selection.size > 0), 'долгое нажатие + ведение — рамка выделения');
  // пауза
  await tapEl(page, '#btn-pause');
  check(await page.locator('.ov-card[data-ov="pause"]').isVisible(), 'кнопка паузы');
  await tapEl(page, '[data-action="resume"]');
  await shot(page, label + '-game');
  check(errors.length === 0, 'нет ошибок в консоли' + (errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''));
  await ctx.close();
}

try {
  if (which === 'all' || which === 'pc') await runPC();
  if (which === 'all' || which === 'phone') {
    await runPhone('iPhone 13', 'iphone13');
    await runPhone('Pixel 7 landscape', 'pixel7-land');
  }
} catch (err) {
  failures++;
  console.error('ОШИБКА ТЕСТА:', err);
} finally {
  await browser.close();
  server.kill();
}
log(failures ? `\nПровалено проверок: ${failures}` : '\nВсе проверки пройдены');
process.exit(failures ? 1 : 0);
