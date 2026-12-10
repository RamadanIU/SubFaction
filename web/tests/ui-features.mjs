// E2E новых возможностей интерфейса: план строительства («+», очередь, «↶»), дрон-разведчик из ЦК,
// компактные уведомления (лимит, склейка, исчезновение), скрытие дока без выделения, режим наблюдения
// (битва ИИ), итоговый отчёт с вкладками и графиками.
// Запуск: node tests/ui-features.mjs [--shots dir]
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
const PORT = 8950 + Math.floor(Math.random() * 40);
const BASE = `http://127.0.0.1:${PORT}/?nosw`;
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
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, name + '.png') }); };

async function open(dev, label) {
  const ctx = await browser.newContext({ ...dev });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await page.goto(BASE);
  await page.waitForFunction(() => !!window.__app, null, { timeout: 10000 });
  await page.evaluate(() => { localStorage.clear(); });
  log(`\n[${label}]`);
  return { ctx, page, errors };
}
const steps = (page, n) => page.evaluate(async (n) => {
  const g = window.__game;
  for (let i = 0; i < n && !g.over; i++) { g.step(); if (i % 600 === 0) await new Promise((r) => setTimeout(r, 0)); }
}, n);
async function tapEl(page, sel) {
  const loc = page.locator(sel).filter({ visible: true }).first();
  await loc.tap();
  await page.waitForTimeout(120);
}

// ---------------------------------------------------------------- телефон: план, дрон, уведомления
{
  const { ctx, page, errors } = await open(devices['iPhone 13'], 'iphone13: план строительства');
  await page.evaluate(() => window.__app.startGame({
    mapId: 'two_shores', seed: 7, localPlayer: 0, fog: true,
    players: [{ name: 'Вы', team: 0, colorIndex: 0 }, { name: 'ИИ', team: 1, colorIndex: 1, ai: 'easy' }],
  }));
  await page.waitForTimeout(500);
  check(await page.evaluate(() => document.body.classList.contains('no-sel') && getComputedStyle(document.getElementById('dock')).display === 'none'), 'без выделения док скрыт');
  // выделить строителей и начать постройку экстрактора через кнопку панели
  await page.evaluate(() => { const g = window.__game; window.__session.ctrl.select(g.list.filter((e) => e.owner === 0 && e.def.canBuild).map((e) => e.id)); });
  await page.waitForTimeout(300);
  check(await page.locator('#dock').isVisible(), 'при выделении док появляется');
  const exName = await page.evaluate(async () => (await import('./js/data/units.js')).UNITS.extractor.name);
  await tapEl(page, `.ub[aria-label="${exName}"]`);
  check(await page.evaluate(() => window.__session.ctrl.placement?.key === 'extractor'), 'режим постройки экстрактора');
  check(await page.locator('#place-plan').isVisible(), 'кнопка «+» (план) видна');
  await tapEl(page, '#place-plan');
  check(await page.evaluate(() => window.__session.ctrl.planMode), '«+» включает режим плана');
  let placed = 0;
  for (let i = 0; i < 3; i++) {
    const valid = await page.evaluate(() => window.__session.ctrl.placement?.valid);
    if (!valid) break;
    await tapEl(page, '#place-ok');
    placed++;
  }
  const st = await page.evaluate(() => {
    const c = window.__session.ctrl, g = window.__game;
    const b = g.list.find((e) => e.owner === 0 && e.def.canBuild);
    return { still: !!c.placement, plans: c.plannedSites().length, log: c.planLog.length, orders: b.orders.filter((o) => o.type === 'build').length };
  });
  check(placed === 3 && st.still, `после ✓ режим постройки не сбрасывается (поставлено ${placed})`);
  check(st.orders === 3 && st.log === 3, `в очереди строителя 3 постройки (${st.orders})`);
  check(await page.evaluate(() => { const p = window.__session.ctrl.placement; return p.valid && !window.__session.ctrl.overlapsPlan(p.def, p.x, p.y); }), 'призрак сам перешёл на свободное место');
  check(await page.locator('#place-undo').isVisible(), 'кнопка «↶» видна');
  await tapEl(page, '#place-undo');
  check(await page.evaluate(() => window.__session.ctrl.plannedSites().length) === st.plans - 1, '«↶» убирает последнее здание из плана');
  // смена здания посреди плана: турели рядом
  const tName = await page.evaluate(async () => (await import('./js/data/units.js')).UNITS.turret_gun.name);
  await tapEl(page, '.bt:has-text("Оборона")');
  await tapEl(page, `.ub[aria-label="${tName}"]`);
  check(await page.evaluate(() => window.__session.ctrl.placement?.key === 'turret_gun'), 'смена здания не выходит из плана');
  if (await page.evaluate(() => window.__session.ctrl.placement?.valid)) await tapEl(page, '#place-ok');
  await shot(page, 'plan-phone');
  check(await page.locator('#place-no').textContent() === 'Готово', 'кнопка выхода — «Готово»');
  await tapEl(page, '#place-no');
  check(await page.evaluate(() => !window.__session.ctrl.placement), '«Готово» завершает режим постройки');
  await steps(page, 30 * 150);
  const built = await page.evaluate(() => window.__game.list.filter((e) => e.owner === 0 && e.def.isBuilding && e.built >= 1).map((e) => e.type));
  check(built.filter((t) => t === 'extractor').length >= 2, `экстракторы из плана построены (${built.join(',')})`);

  // дрон-разведчик из ЦК
  await page.evaluate(() => { const g = window.__game; const hq = g.list.find((e) => e.owner === 0 && e.def.isHQ); window.__session.ctrl.select([hq.id]); });
  await page.waitForTimeout(300);
  const dName = await page.evaluate(async () => (await import('./js/data/units.js')).UNITS.recon_drone.name);
  check(await page.locator(`.ub[aria-label="${dName}"]`).isVisible(), 'в ЦК есть кнопка дрона-разведчика');
  await tapEl(page, `.ub[aria-label="${dName}"]`);
  await steps(page, 30 * 20);
  const drone = await page.evaluate(() => { const d = window.__game.list.find((e) => e.owner === 0 && e.type === 'recon_drone'); return d && { sight: d.def.sight, air: d.def.move }; });
  check(drone && drone.air === 'air' && drone.sight >= 600, 'дрон произведён: воздушный, обзор ≥ 600');

  // уведомления: лимит, склейка, исчезновение
  await page.evaluate(() => { const h = window.__session.hud; for (let i = 0; i < 6; i++) h.toast('Сообщение ' + i, 'info'); h.toast('Повтор', 'done'); h.toast('Повтор', 'done'); h.toast('Повтор', 'done'); });
  await page.waitForTimeout(500);
  const tc = await page.evaluate(() => ({ live: document.querySelectorAll('#toasts .toast:not(.out)').length, rep: [...document.querySelectorAll('#toasts .toast')].find((t) => t.textContent.includes('Повтор'))?.textContent }));
  check(tc.live <= 2, `на телефоне не больше 2 уведомлений одновременно (${tc.live})`);
  check(tc.rep && tc.rep.includes('×3'), 'повторы склеиваются в «×3»');
  await page.waitForTimeout(3800);
  check(await page.evaluate(() => document.querySelectorAll('#toasts .toast').length) === 0, 'все уведомления исчезают');
  // повтор того же текста после исчезновения — тоже исчезает (старая ошибка «залипания»)
  await page.evaluate(() => { const h = window.__session.hud; h.toast('Недостаточно кредитов', 'error'); });
  await page.waitForTimeout(2700);
  await page.evaluate(() => { const h = window.__session.hud; h.toast('Недостаточно кредитов', 'error'); });
  await page.waitForTimeout(3200);
  check(await page.evaluate(() => document.querySelectorAll('#toasts .toast').length) === 0, 'повторное уведомление с тем же текстом не залипает');
  check(errors.length === 0, 'нет ошибок в консоли' + (errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''));
  await ctx.close();
}

// ---------------------------------------------------------------- ПК: Shift-план, наблюдение, отчёт
{
  const { ctx, page, errors } = await open({ viewport: { width: 1280, height: 800 } }, 'pc: наблюдение и отчёт');
  await page.evaluate(() => window.__app.go('skirmish'));
  await page.waitForTimeout(250);
  await page.locator('label.spectate').click();
  check(await page.evaluate(() => ![...document.querySelectorAll('#slots select.type')].some((s) => s.value === 'human')), 'наблюдение: слот «Вы» заменён на ИИ');
  check((await page.locator('[data-action="start-skirmish"]').textContent()).includes('Смотреть'), 'кнопка «Смотреть бой»');
  await page.locator('[data-action="start-skirmish"]').click();
  await page.waitForTimeout(500);
  const sp = await page.evaluate(() => ({ lp: window.__game.localPlayer, ai: window.__game.players.every((p) => p.isAI), spec: document.body.classList.contains('spectator') }));
  check(sp.lp === -1 && sp.ai && sp.spec, 'битва ИИ: все игроки — ИИ, вы наблюдатель');
  check(await page.locator('#spec-bar').isVisible(), 'панель игроков наблюдателя');
  check(!(await page.locator('#rail').isVisible()), 'рельс приказов скрыт');
  await page.locator('.sp-row').first().click();
  check(await page.evaluate(() => window.__session.viewTeam === window.__game.players[0].team), 'вид глазами игрока 1');
  await page.locator('.sp-all').click();
  check(await page.evaluate(() => window.__session.viewTeam == null), 'вид «Всё поле»');
  for (let i = 0; i < 3; i++) await page.locator('#btn-speed').click();
  check(await page.evaluate(() => window.__session.speed) === 8, 'наблюдение: скорость до ×8');
  // доиграть бой
  await steps(page, 30 * 60 * 30);
  await page.waitForTimeout(1800);
  const over = await page.evaluate(() => window.__game.over);
  if (!over) await page.evaluate(() => window.__app.showEnd(window.__session, false));
  await page.waitForTimeout(400);
  check(await page.locator('.ov-card.report.active').isVisible(), 'итоговый отчёт открыт' + (over ? ' (бой завершён)' : ''));
  check(await page.locator('#end-title').textContent().then((t) => /Победа|Итоги|Ничья/.test(t)), 'заголовок отчёта наблюдателя');
  for (const tab of ['Итоги', 'Экономика', 'Армия', 'Бой', 'Производство', 'Хроника']) {
    await page.locator('.rp-tab', { hasText: tab }).click();
    await page.waitForTimeout(200);
    const n = await page.evaluate(() => ({ charts: document.querySelectorAll('.rp-body .chart').length, canv: [...document.querySelectorAll('.rp-body canvas')].filter((c) => c.width > 0).length }));
    check(n.charts > 0 || tab === 'Хроника', `вкладка «${tab}»: графиков ${n.charts}, холстов ${n.canv}`);
    await shot(page, 'report-' + tab);
  }
  const ev = await page.evaluate(() => document.querySelectorAll('.rp-log li').length);
  check(ev >= 6, `хроника событий (${ev})`);
  // подсказка графика по наведению
  await page.locator('.rp-tab', { hasText: 'Экономика' }).click();
  const c = page.locator('.rp-body canvas').first();
  await page.waitForFunction(() => (document.querySelector('.rp-body canvas')?.width || 0) > 0); // график размечен
  await page.waitForTimeout(150);
  const bb = await c.boundingBox();
  await page.mouse.move(bb.x + bb.width * 0.5 - 4, bb.y + bb.height * 0.4);
  await page.mouse.move(bb.x + bb.width * 0.5, bb.y + bb.height * 0.4);
  await page.waitForTimeout(120);
  check(await page.locator('.ch-tip').first().isVisible(), 'перекрестие и подсказка графика');
  check(errors.length === 0, 'нет ошибок в консоли' + (errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''));
  await ctx.close();
}

// ---------------------------------------------------------------- ПК: Shift и «+ План»
{
  const { ctx, page, errors } = await open({ viewport: { width: 1280, height: 800 } }, 'pc: план с мышью');
  await page.evaluate(() => window.__app.startGame({
    mapId: 'two_shores', seed: 7, localPlayer: 0, fog: true,
    players: [{ name: 'Вы', team: 0, colorIndex: 0 }, { name: 'ИИ', team: 1, colorIndex: 1, ai: 'easy' }],
  }));
  await page.waitForTimeout(400);
  await page.mouse.move(640, 400);
  await page.evaluate(() => { const g = window.__game; const c = window.__session.ctrl; c.select(g.list.filter((e) => e.owner === 0 && e.def.canBuild).map((e) => e.id)); c.startPlacement('extractor'); });
  await page.waitForTimeout(200);
  check(await page.locator('#mode-plan').isVisible(), 'кнопка «+ План» в баннере');
  await page.locator('#mode-plan').click();
  check(await page.evaluate(() => window.__session.ctrl.planMode), '«+ План» включает режим');
  const r = await page.evaluate(() => { const c = window.__session.ctrl; const a = c.confirmPlacement(false); const b = c.confirmPlacement(false); return { a, b, still: !!c.placement, n: c.planLog.length }; });
  check(r.a && r.b && r.still && r.n === 2, 'два клика — два здания в плане, режим остаётся');
  check(errors.length === 0, 'нет ошибок в консоли' + (errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''));
  await ctx.close();
}

await browser.close();
server.kill();
log(failures ? `\nПровалено проверок: ${failures}` : '\nВсе проверки пройдены');
process.exit(failures ? 1 : 0);
