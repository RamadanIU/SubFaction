// E2E экрана «Боты»: добавить пример, проверить и сохранить код, экспорт и импорт всех ботов, выбрать бота в схватке, запустить бой
// (против себя и в режиме наблюдения), загрузить документацию. Запуск: node tests/ui-bots.mjs [--shots dir]
import { createRequire } from 'module';
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';
import path from 'path';
import fs from 'fs';
import os from 'os';

const require = createRequire(import.meta.url);
let pw;
try { pw = require('playwright'); } catch { pw = require('/opt/node-tools/node_modules/playwright'); }
const { chromium, devices } = pw;

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 9050 + Math.floor(Math.random() * 40);
const BASE = `http://127.0.0.1:${PORT}/?nosw`;
const shotsIdx = process.argv.indexOf('--shots');
const SHOTS = shotsIdx > 0 ? process.argv[shotsIdx + 1] : null;
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-bots-'));

let failures = 0;
const check = (cond, msg) => { console.log(cond ? '  ✓' : '  ✗', msg); if (!cond) failures++; return !!cond; };
const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1'], { cwd: ROOT, stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 900));
const browser = await chromium.launch();
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, name + '.png') }); };

async function run(dev, label) {
  console.log(label);
  const ctx = await browser.newContext({ ...dev, acceptDownloads: true });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/\[bot /.test(m.text())) errors.push('console: ' + m.text()); });
  await page.goto(BASE);
  await page.waitForFunction(() => document.querySelector('[data-go="bots"]'));
  await page.evaluate(() => localStorage.removeItem('steelfront.bots.v1'));
  await page.click('[data-go="bots"]');
  await page.waitForSelector('[data-screen="bots"].active');
  check(await page.isVisible('#bots-list .empty'), 'пустой список ботов');
  await page.click('[data-action="bot-example"]');
  await page.waitForFunction(() => document.querySelectorAll('#bots-list .bot-item').length === 1);
  check(/Пример добавлен/.test(await page.textContent('#bot-status')), 'пример добавлен');
  await page.click('[data-action="bot-check"]');
  check(/Код в порядке/.test(await page.textContent('#bot-status')), 'проверка кода примера');
  // свой бот с ошибкой
  await page.click('[data-action="bot-new"]');
  await page.fill('#bot-name', 'Сломанный');
  await page.fill('#bot-code', 'return {');
  await page.click('[data-action="bot-check"]');
  check(/Ошибка/.test(await page.textContent('#bot-status')), 'синтаксическая ошибка показана');
  await page.fill('#bot-code', 'function update(api){ const hq = api.hq(); if (hq && !hq.queue.length) api.produce(hq, "builder"); }');
  await page.click('[data-action="bot-save"]');
  await page.waitForFunction(() => document.querySelectorAll('#bots-list .bot-item').length === 2);
  check(true, 'второй бот сохранён');
  // экспорт всех ботов одним файлом и импорт в чистый браузер
  const io = () => page.textContent('#bots-io-status');
  const stored = () => page.evaluate(() => JSON.parse(localStorage.getItem('steelfront.bots.v1') || '[]').map((b) => [b.name, b.code]));
  const orig = await stored();
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-action="bots-export"]')]);
  const file = path.join(tmp, label + '-' + dl.suggestedFilename());
  await dl.saveAs(file);
  await page.waitForFunction(() => document.querySelector('#bots-io-status').textContent);
  check(/\.json$/.test(file) && JSON.parse(fs.readFileSync(file, 'utf8')).bots.length === 2 && /Ботов в файле: 2\.$/.test(await io()), `экспорт: ${dl.suggestedFilename()} · ${await io()}`);
  await shot(page, label + '-bots');
  await page.evaluate(() => localStorage.removeItem('steelfront.bots.v1'));
  await page.reload();
  await page.click('[data-go="bots"]');
  await page.waitForSelector('[data-screen="bots"].active');
  await page.click('[data-action="bots-export"]');
  check(/нечего/.test(await io()), 'экспорт без ботов: ' + await io());
  const importFile = async (f, re) => {
    const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('[data-action="bots-import"]')]);
    await fc.setFiles(f);
    await page.waitForFunction((src) => new RegExp(src).test(document.querySelector('#bots-io-status').textContent), re.source, { timeout: 5000 }).catch(() => {});
    check(re.test(await io()), 'импорт: ' + await io());
  };
  await importFile(file, /Добавлено ботов: 2\./);
  check(await page.locator('#bots-list .bot-item').count() === 2 && JSON.stringify(await stored()) === JSON.stringify(orig), 'имена и код ботов совпали с исходными');
  await importFile(file, /Добавлено ботов: 0, уже были: 2\./);
  await importFile(path.join(ROOT, 'bots/example-bot.js'), /не файл экспорта ботов/);
  check((await stored()).length === 2, 'чужой файл список не изменил');
  // документация доступна
  const doc = await page.evaluate(async () => { const r = await fetch('BOT_API.md'); return r.ok ? (await r.text()).length : 0; });
  check(doc > 50000, `BOT_API.md отдаётся (${doc} байт)`);
  check(await page.getAttribute('a[href="BOT_API.md"]', 'download') != null, 'кнопка скачивания документации');
  // схватка: слот 2 — пример бота
  await page.click('[data-screen="bots"] [data-back]');
  await page.click('[data-go="skirmish"]');
  await page.waitForSelector('[data-screen="skirmish"].active');
  const opt = await page.evaluate(() => [...document.querySelectorAll('#slots .slot:nth-child(2) select.type option')].map((o) => o.value + '|' + o.textContent));
  const botOpt = opt.find((o) => o.includes('Пример') || o.includes('Штурмовик'));
  check(!!botOpt, 'бот есть в списке слотов: ' + botOpt);
  await page.selectOption('#slots .slot:nth-child(2) select.type', botOpt.split('|')[0]);
  await page.click('[data-action="start-skirmish"]');
  await page.waitForFunction(() => window.__game && window.__game.tick > 10, null, { timeout: 15000 });
  const st = await page.evaluate(async () => {
    const g = window.__game;
    await new Promise((r) => setTimeout(r, 6000));
    const ai = g.ais.find((a) => a.isBot);
    return { isBot: !!ai, name: g.players[1].name, errors: ai?.errors, calls: ai?.perf.calls, extractors: g.list.filter((e) => e.owner === 1 && e.type === 'extractor').length, builders: g.list.filter((e) => e.owner === 1 && e.type === 'builder').length };
  });
  check(st.isBot && st.calls > 10 && st.errors === 0, `бот играет: ${JSON.stringify(st)}`);
  await shot(page, label + '-game');
  // наблюдение: бот против бота
  await page.evaluate(() => window.__session && window.__app?.quitToMenu?.());
  await page.reload();
  await page.waitForFunction(() => document.querySelector('[data-go="skirmish"]'));
  await page.click('[data-go="skirmish"]');
  await page.waitForSelector('[data-screen="skirmish"].active');
  await page.check('#sk-spectate', { force: true }).catch(async () => { await page.click('label.spectate'); });
  const vals = await page.evaluate(() => [...document.querySelectorAll('#slots .slot:nth-child(1) select.type option')].map((o) => o.value));
  const bots = vals.filter((v) => v.startsWith('bot:'));
  await page.selectOption('#slots .slot:nth-child(1) select.type', bots[0]);
  await page.selectOption('#slots .slot:nth-child(2) select.type', bots[1]);
  await page.click('[data-action="start-skirmish"]');
  await page.waitForFunction(() => window.__game && window.__game.tick > 60, null, { timeout: 15000 });
  const sp = await page.evaluate(() => ({ bots: window.__game.ais.filter((a) => a.isBot).length, local: window.__game.localPlayer, names: window.__game.players.map((p) => p.name) }));
  check(sp.bots === 2 && sp.local === -1, `наблюдение бот против бота: ${JSON.stringify(sp)}`);
  await shot(page, label + '-spectate');
  check(errors.length === 0, 'нет ошибок страницы' + (errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''));
  await ctx.close();
}

try {
  await run({ viewport: { width: 1366, height: 820 } }, 'desktop');
  await run(devices['Pixel 7'], 'phone');
} finally {
  await browser.close();
  server.kill();
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log(failures ? `\n${failures} проверок не прошло` : '\nВсе проверки пройдены');
process.exit(failures ? 1 : 0);
