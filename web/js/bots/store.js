// Хранилище пользовательских ботов в localStorage браузера. Владелец: «Боты».
// Запись: {id, name, code, created, updated}. Без DOM (только localStorage, если он есть).
const KEY = 'steelfront.bots.v1';
const MAX_CODE = 2 * 1024 * 1024; // 2 МБ на бота
export const BOTS_FORMAT = 'steelfront-bots'; // метка файла со всеми ботами (экспорт/импорт)
const BOTS_VERSION = 1;

function ls() { try { return typeof localStorage !== 'undefined' ? localStorage : null; } catch { return null; } }

export function listBots() {
  try {
    const arr = JSON.parse(ls()?.getItem(KEY) || '[]');
    return Array.isArray(arr) ? arr.filter((b) => b && b.id && typeof b.code === 'string') : [];
  } catch { return []; }
}

function saveAll(list) {
  const s = ls();
  if (!s) throw new Error('Хранилище браузера недоступно');
  try { s.setItem(KEY, JSON.stringify(list)); } catch (err) { throw new Error('Не удалось сохранить: хранилище браузера переполнено'); }
}

function newId(list) {
  let id;
  do { id = 'b' + Date.now().toString(36) + Math.floor(Math.random() * 1e6).toString(36); } while (list.some((b) => b.id === id));
  return id;
}

export function getBot(id) { return listBots().find((b) => b.id === id) || null; }

/** Добавить или обновить бота. Возвращает запись. */
export function saveBot({ id, name, code }) {
  code = String(code || '');
  if (!code.trim()) throw new Error('Код бота пуст');
  if (code.length > MAX_CODE) throw new Error('Код бота слишком большой (больше 2 МБ)');
  const list = listBots();
  const now = Date.now();
  let rec = id ? list.find((b) => b.id === id) : null;
  if (rec) { rec.name = name || rec.name; rec.code = code; rec.updated = now; }
  else {
    rec = { id: newId(list), name: name || 'Бот', code, created: now, updated: now };
    list.push(rec);
  }
  saveAll(list);
  return rec;
}

export function deleteBot(id) { saveAll(listBots().filter((b) => b.id !== id)); }

/** Все сохранённые боты одним текстом (JSON) — содержимое файла экспорта. */
export function exportBots() {
  const bots = listBots().map(({ name, code, created, updated }) => ({ name, code, created, updated }));
  return JSON.stringify({ format: BOTS_FORMAT, version: BOTS_VERSION, exported: Date.now(), bots }, null, 1);
}

/**
 * Добавить всех ботов из файла экспорта. Имеющиеся боты не меняются и не удаляются: точная копия пропускается,
 * бот с занятым именем, но другим кодом добавляется как «Имя (2)». Сохраняется всё сразу или ничего.
 * Возвращает {added, skipped, bad}; если файл не подходит — бросает Error с понятным текстом.
 */
export function importBots(text) {
  let data;
  try { data = JSON.parse(String(text || '').replace(/^\uFEFF/, '')); } catch { data = null; }
  if (data?.format !== BOTS_FORMAT || !Array.isArray(data.bots)) throw new Error('это не файл экспорта ботов');
  if (data.version > BOTS_VERSION) throw new Error('файл сделан в более новой версии игры — обновите игру');
  const list = listBots(), now = Date.now();
  const time = (t) => (Number.isFinite(t) && t > 0 && t <= 8.64e15 ? t : now); // 8.64e15 — предел Date
  let added = 0, skipped = 0, bad = 0;
  for (const b of data.bots) {
    if (typeof b?.code !== 'string' || !b.code.trim() || b.code.length > MAX_CODE) { bad++; continue; }
    const base = (typeof b.name === 'string' && b.name.trim()) || 'Бот';
    // имя свободно — берём его; занято ботом с тем же кодом — это копия; иначе пробуем «Имя (2)», «Имя (3)»…
    let name = base, same;
    for (let n = 2; (same = list.filter((x) => x.name === name)).length && !same.some((x) => x.code === b.code); n++) name = `${base} (${n})`;
    if (same.length) { skipped++; continue; }
    list.push({ id: newId(list), name, code: b.code, created: time(b.created), updated: time(b.updated) });
    added++;
  }
  if (added) saveAll(list);
  return { added, skipped, bad };
}
