// Проверка значков карты (ui/mapIcons.js): правила набора значков.
//  • один цвет — цвет игрока: у всех непрозрачных пикселей RGB равен цвету команды (без обводок и вторых цветов);
//  • значок не обрезан по краю и не пустой (и не залит целиком);
//  • у разных типов юнитов и семейств зданий разные формы (по маске прозрачности);
//  • рисуется для каждого типа из data/units.js, кэшируется, мелкие размеры не падают.
// Запуск: node tests/icons-test.mjs [--shots dir]
import { createRequire } from 'module';
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';
import path from 'path';
import fs from 'fs';

const require = createRequire(import.meta.url);
let pw;
try { pw = require('playwright'); } catch { pw = require('/opt/node-tools/node_modules/playwright'); }

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 9100 + Math.floor(Math.random() * 80);
const shotsIdx = process.argv.indexOf('--shots');
const SHOTS = shotsIdx > 0 ? process.argv[shotsIdx + 1] : null;
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });

let failures = 0;
const log = (...a) => console.log(...a);
function check(cond, msg) { if (cond) log('  ✓', msg); else { failures++; log('  ✗', msg); } return !!cond; }

const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1'], { cwd: ROOT, stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 900));
const browser = await pw.chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1500, height: 900 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(`http://127.0.0.1:${PORT}/tests/map-icons-gallery.html`);
  await page.waitForFunction(() => document.title === 'ready', null, { timeout: 8000 });

  const res = await page.evaluate(async () => {
    const { getMapIcon, clearMapIcons, symbolOf } = await import('/js/ui/mapIcons.js');
    const { UNITS } = await import('/js/data/units.js');
    const { TEAM_COLORS } = await import('/js/core/constants.js');
    const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
    const keys = Object.keys(UNITS);
    const out = { count: keys.length, colorBad: [], coverage: [], clipped: [], noSym: [], cacheOk: true, tinyBad: [], masks: {} };
    clearMapIcons();
    for (const k of keys) {
      const info = symbolOf(k);
      if (info.building && !info.sym) out.noSym.push(k);
      for (const [ci, t] of TEAM_COLORS.entries()) {
        const want = hex(t.main);
        for (const N of [10, 24, 64]) {
          const cv = getMapIcon(k, t.main, N, 1);
          const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
          let solid = 0, bad = 0, edge = 0;
          const W = cv.width;
          for (let i = 0; i < d.length; i += 4) {
            const a = d[i + 3];
            if (a >= 100) {
              solid++;
              if (Math.abs(d[i] - want[0]) > 3 || Math.abs(d[i + 1] - want[1]) > 3 || Math.abs(d[i + 2] - want[2]) > 3) bad++;
            }
            if (a >= 200) { const p = i / 4, x = p % W, y = (p / W) | 0; if (x === 0 || y === 0 || x === W - 1 || y === W - 1) edge++; }
          }
          if (bad) out.colorBad.push(`${k}@${N}/${t.name}: ${bad}px`);
          if (N === 64) {
            if (ci === 0) out.coverage.push([k, solid / (W * W)]);
            if (edge) out.clipped.push(`${k}/${t.name}: ${edge}px`);
          }
          if (N === 10 && !solid) out.tinyBad.push(k);
        }
      }
      // форма — маска прозрачности 48 px
      const cv = getMapIcon(k, '#3b82f6', 48, 1);
      const d = cv.getContext('2d').getImageData(0, 0, 48, 48).data;
      const bld = !!UNITS[k].isBuilding;
      const m = new Uint8Array(48 * 48);
      for (let i = 0; i < m.length; i++) {
        const x = i % 48, y = (i / 48) | 0, inner = Math.abs(x - 23.5) < 17 && Math.abs(y - 23.5) < 17;
        // здания: форма плашки + маска знака (вырезы внутри плашки); юниты: силуэт
        m[i] = bld ? (inner ? (d[i * 4 + 3] < 128 ? 1 : 0) : 0) : (d[i * 4 + 3] >= 128 ? 1 : 0);
      }
      out.masks[k] = Array.from(m);
      out.round = out.round || {}; out.round[k] = d[(2 * 48 + 2) * 4 + 3] < 128;   // угол пуст: круг или звезда
      if (getMapIcon(k, '#3b82f6', 48, 1) !== cv) out.cacheOk = false;
    }
    for (const t of [1, 2, 3, 3.5]) { const cv = getMapIcon('light_tank', '#ef4444', t, 1); if (!cv || cv.width < 4) out.tinyBad.push('size ' + t); }
    return out;
  });

  log(`Значки карты: ${res.count} типов из data/units.js`);
  check(!res.colorBad.length, 'все значки строго одного цвета — цвета команды (без обводок, белых деталей, теней)');
  if (res.colorBad.length) log('     ', res.colorBad.slice(0, 8).join('; '));
  check(!res.noSym.length, 'у каждого здания есть знак на плашке' + (res.noSym.length ? ': ' + res.noSym.join(', ') : ''));
  const flat = res.coverage.filter(([, v]) => v < 0.07 || v > 0.92);
  check(!flat.length, 'значки не пустые и не залиты целиком' + (flat.length ? ': ' + flat.map(([k, v]) => `${k} ${(v * 100) | 0}%`).join(', ') : ''));
  check(!res.clipped.length, 'значки не обрезаны по краю' + (res.clipped.length ? ': ' + res.clipped.slice(0, 6).join('; ') : ''));
  check(!res.tinyBad.length, 'мелкие размеры рисуются' + (res.tinyBad.length ? ': ' + res.tinyBad.join(', ') : ''));
  check(res.cacheOk, 'значок кэшируется (тот же canvas при тех же параметрах)');

  // формы: все типы юнитов и семейства зданий (без _t2/_t3 — их отличают отметки уровня) визуально различны
  const iou = (a, b) => { let i = 0, u = 0; for (let k = 0; k < a.length; k++) { i += a[k] & b[k]; u += a[k] | b[k]; } return u ? i / u : 1; };
  const isBld = (k) => /^(hq|extractor|land_factory|air_factory|shipyard|exp_factory|turret_|fabricator|repair_bay|radar|nuke_silo|antinuke$)/.test(k);
  const names = Object.keys(res.masks).filter((k) => !/_t[23]$/.test(k));
  let worst = [0, '', ''], same = [];
  for (let i = 0; i < names.length; i++) for (let j = i + 1; j < names.length; j++) {
    const v = iou(res.masks[names[i]], res.masks[names[j]]);
    if (isBld(names[i]) !== isBld(names[j])) continue;
    if (isBld(names[i]) && res.round[names[i]] !== res.round[names[j]]) continue;   // круг и квадрат уже различимы
    if (v > worst[0]) worst = [v, names[i], names[j]];
    if (v > (isBld(names[i]) ? 0.8 : 0.88)) same.push(`${names[i]}≈${names[j]} ${(v * 100) | 0}%`);
  }
  check(!same.length, `формы типов различимы (самая близкая пара: ${worst[1]} / ${worst[2]} — ${(worst[0] * 100) | 0}%)` + (same.length ? ' — слишком похожи: ' + same.join(', ') : ''));
  // версии T2/T3 одного здания отличаются отметками уровня
  check(res.masks.turret_gun && res.masks.turret_gun_t3 && iou(res.masks.turret_gun, res.masks.turret_gun_t3) < 0.97, 'уровни T1/T3 здания различаются отметками');

  if (SHOTS) { await page.screenshot({ path: path.join(SHOTS, 'icons-gallery.png'), fullPage: true }); }
  check(!errors.length, 'без ошибок в консоли' + (errors.length ? ': ' + errors[0] : ''));
} finally {
  await browser.close();
  server.kill();
}
log(failures ? `\nПровалено проверок: ${failures}` : '\nВсе проверки значков пройдены');
process.exit(failures ? 1 : 0);
