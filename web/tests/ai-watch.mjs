// Playwright: открыть tests/ai-watch.html (ИИ против ИИ в браузере), прогнать матч на ускорении,
// проверить отсутствие ошибок и сделать снимки. Владелец: «ИИ».
// Запуск: node tests/ai-watch.mjs [map] [ais] [seconds]   (поднимает свой http-сервер на свободном порту)
import { createRequire } from 'module';
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';
import path from 'path';
import fs from 'fs';
const require = createRequire(import.meta.url);
let pw; try { pw = require('playwright'); } catch { pw = require('/opt/node-tools/node_modules/playwright'); }
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const [map = 'archipelago', ais = 'hard,normal', secs = '25'] = process.argv.slice(2);
const port = 8300 + Math.floor(Math.random() * 500);
const srv = spawn('python3', ['-m', 'http.server', String(port)], { cwd: ROOT, stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 800));
const outDir = path.join(ROOT, 'tests', 'out');
fs.mkdirSync(outDir, { recursive: true });
let code = 0;
const browser = await pw.chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  await page.goto(`http://localhost:${port}/tests/ai-watch.html?map=${map}&ais=${ais}&seed=3&speed=16`);
  await page.waitForFunction(() => window.__watch?.game, null, { timeout: 15000 });
  for (let i = 1; i <= 3; i++) {
    await page.waitForTimeout((+secs * 1000) / 3);
    const st = await page.evaluate(() => { const g = window.__watch.game; return { t: Math.round(g.time), n: g.list.length, over: g.over, players: g.players.map((p) => ({ d: p.difficulty, cr: Math.round(p.credits), inc: p.income, def: p.defeated })) }; });
    console.log(JSON.stringify(st));
    await page.screenshot({ path: path.join(outDir, `ai-watch-${map}-${i}.png`) });
  }
  if (errs.length) { console.log('Ошибки страницы:', errs.slice(0, 5)); code = 1; } else console.log('Ошибок нет');
} finally { await browser.close(); srv.kill(); }
process.exit(code);
