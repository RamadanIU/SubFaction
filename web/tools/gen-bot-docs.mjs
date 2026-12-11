// Генератор BOT_API.md: берёт ручной текст из tools/BOT_API.template.md и подставляет таблицы,
// вычисленные прямо из кода игры (юниты, оружие, DPS с учётом брони, экономика, дерево технологий, карты,
// пример бота). Так документация всегда совпадает с балансом.
//
//   node tools/gen-bot-docs.mjs          — записать BOT_API.md
//   node tools/gen-bot-docs.mjs --check  — проверить, что BOT_API.md актуален (код выхода 1, если нет)
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { UNITS, UNIT_KEYS } from '../js/data/units.js';
import { MAP_LIST, createMap } from '../js/world/maps.js';
import { NUKE, INTERCEPTOR } from '../js/sim/strategic.js';
import { botUnitDefs, dpsVs, hitDamage, BOT_API_VERSION } from '../js/bots/api.js';
import { DEFAULTS, TICK_RATE, TILE } from '../js/core/constants.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const tpl = readFileSync(join(ROOT, 'tools/BOT_API.template.md'), 'utf8');

const r1 = (v) => (Math.round(v * 10) / 10).toString();
const r0 = (v) => Math.round(v).toString();
const yes = (b) => (b ? 'да' : '—');
const LAYER_RU = { ground: 'наземный', sea: 'надводный', sub: 'подводный', air: 'воздух' };
const MOVE_RU = { land: 'суша', hover: 'ховер (суша+вода)', sea: 'вода', air: 'воздух', none: 'неподвижно' };
const PLACE_RU = { land: 'суша', water: 'вода', pool: 'месторождение' };
const CAT_ORDER = ['building', 'land', 'air', 'sea', 'experimental', 'ammo'];
const CAT_RU = { building: 'Здания', land: 'Наземные (танковый завод / ЦК)', air: 'Авиация', sea: 'Флот', experimental: 'Экспериментальные', ammo: 'Боеприпасы шахт' };

const keys = UNIT_KEYS.slice().sort((a, b) => CAT_ORDER.indexOf(UNITS[a].category) - CAT_ORDER.indexOf(UNITS[b].category));
const producers = (k) => UNIT_KEYS.filter((f) => UNITS[f].builds?.includes(k));
const constructors = (k) => UNIT_KEYS.filter((f) => UNITS[f].constructs?.includes(k));
const upgradedFrom = (k) => UNIT_KEYS.filter((f) => UNITS[f].upgradeTo === k);
const weaponDps = (w) => (w.damage * (w.count || 1)) / w.reload;

function table(head, rows) {
  return ['| ' + head.join(' | ') + ' |', '|' + head.map(() => '---').join('|') + '|', ...rows.map((r) => '| ' + r.join(' | ') + ' |')].join('\n');
}

// ---------------------------------------------------------------- сводная таблица
function genIndex() {
  const out = [];
  for (const cat of CAT_ORDER) {
    const ks = keys.filter((k) => UNITS[k].category === cat);
    if (!ks.length) continue;
    out.push(`#### ${CAT_RU[cat]}\n`);
    if (cat === 'building') {
      out.push(table(['ключ', 'название', 'T', 'цена', 'время, с', 'HP', 'броня', 'размер (клетки)', 'где', 'обзор', 'доход', 'требует', 'улучшение →'],
        ks.map((k) => { const d = UNITS[k]; return [`\`${k}\``, d.name, d.tier, d.cost, d.buildTime, d.hp, d.armor, d.footprint.join('×'), PLACE_RU[d.placement], d.sight, d.income || '—', d.requires ? d.requires.map((x) => '`' + x + '`').join(' / ') : '—', d.upgradeTo ? `\`${d.upgradeTo}\` за ${d.upgradeCost} кр., ${d.upgradeTime} с` : '—']; })));
    } else if (cat === 'ammo') {
      out.push(table(['ключ', 'название', 'цена', 'время, с', 'производит'], ks.map((k) => { const d = UNITS[k]; return [`\`${k}\``, d.name, d.cost, d.buildTime, producers(k).map((x) => '`' + x + '`').join(', ')]; })));
    } else {
      out.push(table(['ключ', 'название', 'T', 'цена', 'время, с', 'HP', 'броня', 'скорость px/с', 'поворот рад/с', 'обзор', 'радиус', 'движение', 'слой', 'макс. дальность', 'бьёт', 'где строится'],
        ks.map((k) => { const d = UNITS[k]; const b = botUnitDefs()[k]; return [`\`${k}\``, d.name, d.tier, d.cost, d.buildTime, d.hp, d.armor, d.speed, d.turnRate, d.sight, d.radius, MOVE_RU[d.move] + (d.air ? ` (${d.air === 'plane' ? 'самолёт' : 'вертолёт'})` : ''), LAYER_RU[d.layer], d._maxRange || '—', Object.entries(b.targets).filter(([, v]) => v).map(([l]) => l).join(',') || '—', producers(k).map((x) => '`' + x + '`').join(', ')]; })));
    }
    out.push('');
  }
  return out.join('\n');
}

// ---------------------------------------------------------------- карточки
function weaponLine(w, i) {
  const parts = [`дальность ${w.range}`];
  if (w.minRange) parts.push(`мин. дальность ${w.minRange}`);
  parts.push(`урон ${w.damage}${w.count > 1 ? ` × ${w.count} снарядов` : ''}`, `перезарядка ${w.reload} с`, `DPS (без брони) ${r1(weaponDps(w))}`);
  parts.push(`снаряд \`${w.projectile}\`${w.ballistic ? ' (баллистика)' : ''}${w.projSpeed ? ` ${w.projSpeed} px/с` : ' (мгновенно)'}`);
  if (w.splash) parts.push(`радиус взрыва ${w.splash}`);
  if (w.spread) parts.push(`разброс ${w.spread}`);
  parts.push(`цели: ${w.targets.join(', ')}`);
  parts.push(w.turret ? 'башня (стреляет в любую сторону)' : `фиксированное (сектор ±${w.arc ?? 0.2} рад от курса)`);
  if (w.bonus?.building) parts.push(`×${w.bonus.building} по зданиям`);
  return `  - оружие ${i}: **${w.name}** — ${parts.join('; ')}`;
}
function genCards() {
  const out = [];
  for (const k of keys) {
    const d = UNITS[k];
    out.push(`##### \`${k}\` — ${d.name}`);
    out.push(`${d.desc}.`);
    const f = [];
    f.push(`категория ${d.category}, T${d.tier}`, `цена ${d.cost} кр.`, `время постройки ${d.buildTime} с (при скорости 1)`, `расход при постройке ${r1(d.cost / d.buildTime)} кр./с`, `HP ${d.hp}`, `броня ${d.armor}`);
    if (!d.isAmmo) f.push(`обзор ${d.sight} px`);
    if (d.detect) f.push(`обнаружение подлодок ${d.detect} px`);
    if (d.isBuilding) f.push(`размер ${d.footprint.join('×')} клеток`, `ставится: ${PLACE_RU[d.placement]}`);
    else if (!d.isAmmo) f.push(`движение ${d.move}${d.air ? '/' + d.air : ''}`, `слой ${d.layer}`, `скорость ${d.speed} px/с`, `поворот ${d.turnRate} рад/с`, `ускорение ${d.accel} px/с²`, `радиус ${d.radius} px`);
    if (d.turretRate) f.push(`поворот башен ${d.turretRate} рад/с`);
    if (d.income) f.push(`**доход +${d.income} кр./с** (окупаемость ${r0(d.cost / d.income)} с)`);
    if (d.builds) f.push(`производит: ${d.builds.map((x) => '`' + x + '`').join(', ')}`);
    if (d.buildPower) f.push(`скорость производства ×${d.buildPower}`);
    if (d.canBuild) f.push(`строитель: buildRate ${d.buildRate}, дистанция работы ${d.buildRange} px, ремонт ${d.repairRate} HP/с`);
    if (d.repairRadius) f.push(`ремонтирует свою технику в радиусе ${d.repairRadius} px: до 6 юнитов по ${d.repairRate} HP/с (кроме самолётов)`);
    if (d.transport) f.push(`транспорт: ${d.transport.capacity} мест для ${d.transport.accepts.join('/')}`);
    if (d.stealth) f.push('**скрытный** (виден врагу только вблизи или 1,5 с после выстрела)');
    if (d.ammoCap) f.push(`шахта: до ${d.ammoCap} ракет (${d.launcher === 'nuke' ? 'ядерные' : 'перехватчики'})`);
    if (d.interceptRange) f.push(`прикрывает цели в радиусе ${d.interceptRange} px`);
    if (d.requires) f.push(`требует готовое здание: ${d.requires.map((x) => '`' + x + '`').join(' или ')}`);
    if (d.upgradeTo) f.push(`улучшение → \`${d.upgradeTo}\` за ${d.upgradeCost} кр. и ${d.upgradeTime} с`);
    const from = upgradedFrom(k);
    if (from.length) f.push(`получается улучшением из ${from.map((x) => '`' + x + '`').join(', ')} (строить напрямую тоже можно за полную цену)`);
    const p = producers(k), c = constructors(k);
    if (p.length) f.push(`производится в: ${p.map((x) => '`' + x + '`').join(', ')}`);
    if (c.length && d.isBuilding) f.push(`строят: ${c.map((x) => '`' + x + '`').join(', ')}`);
    out.push('- ' + f.join('; ') + '.');
    d.weapons.forEach((w, i) => out.push(weaponLine(w, i)));
    if (!d.weapons.length && !d.isAmmo) out.push('  - без оружия');
    out.push('');
  }
  return out.join('\n');
}

// ---------------------------------------------------------------- матрица DPS
const TARGETS = ['builder', 'scout_buggy', 'light_tank', 'hover_tank', 'heavy_tank', 'artillery', 'gunship', 'interceptor', 'bomber', 'heavy_gunship', 'gunboat', 'frigate', 'submarine', 'battleship', 'exp_tank', 'exp_airship', 'extractor', 'turret_gun', 'turret_gun_t2', 'hq'];
function genDps() {
  const atk = keys.filter((k) => UNITS[k].weapons.length && !UNITS[k].isAmmo);
  const rows = atk.map((k) => [`\`${k}\``, UNITS[k].cost, ...TARGETS.map((t) => { const v = dpsVs(k, t); return v ? r1(v) : '·'; })]);
  return table(['атакующий \\ цель', 'цена', ...TARGETS.map((t) => '`' + t + '`')], rows);
}
function genTtk() {
  // сколько секунд нужно N юнитам одной цены, чтобы убить цель, — эффективность «за деньги»
  const atk = keys.filter((k) => UNITS[k].weapons.length && !UNITS[k].isBuilding && !UNITS[k].isAmmo);
  const T2 = ['light_tank', 'heavy_tank', 'artillery', 'gunship', 'bomber', 'frigate', 'battleship', 'extractor', 'turret_gun', 'hq'];
  const rows = atk.map((k) => [`\`${k}\``, ...T2.map((t) => { const v = dpsVs(k, t) * 1000 / UNITS[k].cost; return v ? r1(v) : '·'; })]);
  return table(['атакующий (на 1000 кр.) \\ цель', ...T2.map((t) => '`' + t + '`')], rows);
}
function genDurability() {
  const ks = keys.filter((k) => !UNITS[k].isAmmo);
  return table(['ключ', 'HP', 'броня', 'HP на 1000 кр.', 'урон 10/20/50/100 после брони', 'DPS по земле/морю/подлодкам/воздуху (сырой)'],
    ks.map((k) => {
      const d = UNITS[k];
      const after = [10, 20, 50, 100].map((x) => r1(Math.max(x * 0.25, x - d.armor))).join(' / ');
      const L = { ground: 0, sea: 0, sub: 0, air: 0 };
      for (const w of d.weapons) for (const t of w.targets) L[t] += weaponDps(w);
      return [`\`${k}\``, d.hp, d.armor, r0(d.hp * 1000 / d.cost), after, d.weapons.length ? `${r1(L.ground)} / ${r1(L.sea)} / ${r1(L.sub)} / ${r1(L.air)}` : '—'];
    }));
}

// ---------------------------------------------------------------- экономика и дерево
function genEconomy() {
  const inc = keys.filter((k) => UNITS[k].income);
  const rows = inc.map((k) => {
    const d = UNITS[k];
    const from = upgradedFrom(k)[0];
    const upg = from ? `${UNITS[from].upgradeCost} кр. (+${d.income - UNITS[from].income} кр./с, окупаемость улучшения ${r0(UNITS[from].upgradeCost / (d.income - UNITS[from].income))} с)` : '—';
    return [`\`${k}\``, d.cost, d.buildTime, `+${d.income}`, r0(d.cost / d.income), upg, d.requires ? d.requires.join(' / ') : '—'];
  });
  return table(['здание', 'цена', 'время, с', 'доход кр./с', 'окупаемость постройки, с', 'улучшение до этого уровня', 'требует'], rows);
}
function genUpgrades() {
  const ks = keys.filter((k) => UNITS[k].upgradeTo);
  return table(['из', 'в', 'цена улучшения', 'время, с', 'цена прямой постройки цели', 'HP до → после'],
    ks.map((k) => { const d = UNITS[k], t = UNITS[d.upgradeTo]; return [`\`${k}\``, `\`${d.upgradeTo}\``, d.upgradeCost, d.upgradeTime, t.cost, `${d.hp} → ${t.hp}`]; }));
}
function genTech() {
  const out = [];
  for (const k of keys.filter((x) => UNITS[x].builds)) {
    const d = UNITS[k];
    out.push(`- \`${k}\`${d.requires ? ` (требует ${d.requires.join(' / ')})` : ''}: ${d.builds.map((b) => '`' + b + '`' + (UNITS[b].requires ? `*(треб. ${UNITS[b].requires.join('/')})*` : '')).join(', ')}`);
  }
  const b = UNITS.builder.constructs;
  out.push(`- Строители (\`builder\`, \`combat_engineer\`, \`amph_builder\`) строят: ${b.map((x) => '`' + x + '`').join(', ')}. Здания T2/T3 из этого списка доступны только после выполнения их \`requires\`. Улучшенные версии (\`*_t2\`, \`*_t3\`) строителю напрямую недоступны — только через \`upgrade\`.`);
  return out.join('\n');
}

// ---------------------------------------------------------------- карты
function genMaps() {
  const rows = [];
  for (const m of MAP_LIST) {
    if (m.id === 'random') { rows.push(['`random`', m.name, m.players, '— (случайный тип из списка или «дикие земли»)', '—', '—', '—', '—', m.desc]); continue; }
    const mp = createMap(m.id, 1, 2);
    let water = 0, rock = 0;
    for (const t of mp.tiles) { if (t <= 1) water++; if (t === 5) rock++; }
    const pools = [1, 2, 3].map((s) => createMap(m.id, s, 2).pools.length);
    const pr = Math.min(...pools) === Math.max(...pools) ? String(pools[0]) : `${Math.min(...pools)}–${Math.max(...pools)}`;
    const d = Math.round(Math.hypot(mp.starts[0].x - mp.starts[1].x, mp.starts[0].y - mp.starts[1].y));
    rows.push([`\`${m.id}\``, m.name, m.players, `${mp.w}×${mp.h} (${mp.width}×${mp.height} px)`, pr, `${Math.round(water / mp.tiles.length * 100)}% / ${Math.round(rock / mp.tiles.length * 100)}%`, mp.landConnected ? 'да' : '**нет** (только ховер/флот/авиация)', d, m.desc]);
  }
  return table(['id', 'название', 'игроков', 'размер, клетки', 'месторождений', 'вода / скалы', 'базы связаны по суше', 'расстояние между 1-й и 2-й базой (1×1), px', 'описание'], rows);
}

function genJson() {
  // одна строка на тип: компактно, но полностью
  const defs = botUnitDefs();
  return '```json\n{\n' + Object.keys(defs).map((k) => ` ${JSON.stringify(k)}: ${JSON.stringify(defs[k])}`).join(',\n') + '\n}\n```';
}

const subs = {
  VERSION: String(BOT_API_VERSION),
  INDEX: genIndex(),
  CARDS: genCards(),
  DPS: genDps(),
  DPS_PER_COST: genTtk(),
  DURABILITY: genDurability(),
  ECONOMY: genEconomy(),
  UPGRADES: genUpgrades(),
  TECH: genTech(),
  MAPS: genMaps(),
  JSON: genJson(),
  EXAMPLE: '```js\n' + readFileSync(join(ROOT, 'bots/example-bot.js'), 'utf8').trimEnd() + '\n```',
  NUKE: `радиус поражения ${NUKE.radius} px, зона полного уничтожения ${NUKE.core} px (урон ${NUKE.coreDamage}), на краю ${NUKE.edgeDamage}; вертикальный старт ${NUKE.boost} с, затем полёт со средней скоростью ${NUKE.speed} px/с (время полёта = ${NUKE.boost} + max(4, дистанция/${NUKE.speed}) с); пауза между пусками одной шахты ${NUKE.cooldown} с; перехватчик: скорость до ${INTERCEPTOR.speed} px/с`,
  DEFAULTS: `стартовые кредиты ${DEFAULTS.startCredits}, лимит юнитов ${DEFAULTS.unitCap}, туман ${DEFAULTS.fog ? 'включён' : 'выключен'}, победа: '${DEFAULTS.victory}'; TILE=${TILE} px, ${TICK_RATE} тиков/с`,
};
let out = tpl.replace(/\{\{([A-Z_]+)\}\}/g, (m, k) => (k in subs ? subs[k] : m));
out = '<!-- Файл сгенерирован: node tools/gen-bot-docs.mjs (ручной текст — tools/BOT_API.template.md). Не редактируйте вручную. -->\n' + out;

const dst = join(ROOT, 'BOT_API.md');
if (process.argv.includes('--check')) {
  let cur = '';
  try { cur = readFileSync(dst, 'utf8'); } catch { /* нет файла */ }
  if (cur !== out) { console.error('BOT_API.md устарел: запустите node tools/gen-bot-docs.mjs'); process.exit(1); }
  console.log('BOT_API.md актуален');
} else {
  writeFileSync(dst, out);
  console.log(`BOT_API.md: ${(out.length / 1024).toFixed(0)} КБ`);
}
export { hitDamage };
