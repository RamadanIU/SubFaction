// Хранилище пользовательских ботов в localStorage браузера. Владелец: «Боты».
// Запись: {id, name, code, created, updated}. Без DOM (только localStorage, если он есть).
const KEY = 'steelfront.bots.v1';
const MAX_CODE = 2 * 1024 * 1024; // 2 МБ на бота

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
    rec = { id: 'b' + now.toString(36) + Math.floor(Math.random() * 1e6).toString(36), name: name || 'Бот', code, created: now, updated: now };
    list.push(rec);
  }
  saveAll(list);
  return rec;
}

export function deleteBot(id) { saveAll(listBots().filter((b) => b.id !== id)); }
