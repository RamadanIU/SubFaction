// Отпечаток состояния симуляции для проверки синхронизации в онлайне. Без DOM (работает в Node).
// Хешируются только величины, от которых зависит дальнейший ход боя: тик, состояние RNG, кредиты игроков,
// живые сущности (id, тип, владелец, координаты, HP, прогресс постройки, курс, приказы, очередь), снаряды.
// Числа с плавающей точкой берутся побитово: детерминированная симуляция даёт точное совпадение.
const f64 = new Float64Array(1);
const u32 = new Uint32Array(f64.buffer);

class Hasher {
  constructor() { this.h1 = 0x811c9dc5 | 0; this.h2 = 0x01000193 | 0; }
  int(v) {
    v |= 0;
    this.h1 = Math.imul(this.h1 ^ v, 0x01000193);
    this.h2 = Math.imul(this.h2 ^ ((v << 13) | (v >>> 19)), 0x5bd1e995) ^ (this.h2 >>> 15);
  }
  num(x) {
    if (typeof x !== 'number') { this.int(x == null ? -7 : x === true ? 1 : x === false ? 0 : -9); return; }
    f64[0] = x === 0 ? 0 : x; // -0 и +0 считаем одинаковыми
    this.int(u32[0]); this.int(u32[1]);
  }
  str(s) {
    s = String(s ?? '');
    this.int(s.length);
    for (let i = 0; i < s.length; i++) this.int(s.charCodeAt(i));
  }
  hex() {
    const a = (this.h1 >>> 0).toString(16).padStart(8, '0');
    const b = (this.h2 >>> 0).toString(16).padStart(8, '0');
    return a + b;
  }
}

const typeIds = new Map();
function typeId(t) {
  let v = typeIds.get(t);
  if (v == null) { const h = new Hasher(); h.str(t); v = h.h1; typeIds.set(t, v); }
  return v;
}

/** Отпечаток состояния игры: строка из 16 hex-символов. */
export function stateHash(game) {
  const h = new Hasher();
  h.int(game.tick);
  h.int(game.rng?.s ?? 0);
  h.int(game.nextId);
  h.int(game.over ? 1 : 0);
  for (const p of game.players) {
    h.num(p.credits);
    h.int(p.defeated ? 1 : 0);
    h.int(p.isAI ? 1 : 0);
  }
  let n = 0;
  for (const e of game.list) {
    if (e.dead) continue;
    n++;
    h.int(e.id); h.int(typeId(e.type)); h.int(e.owner);
    h.num(e.x); h.num(e.y); h.num(e.hp); h.num(e.built); h.num(e.angle);
    h.int(e.orders?.length || 0); h.int(e.queue?.length || 0);
    h.int(e.target ?? -1); h.int(e.carriedBy ?? -1);
  }
  h.int(n);
  const pr = game.projectiles || [];
  h.int(pr.length);
  for (const p of pr) { h.num(p.x); h.num(p.y); }
  return h.hex();
}

/**
 * Отпечаток игровых данных (характеристики юнитов и список карт). Добавляется к версии игры при входе
 * в комнату: игроки с разным балансом или набором карт не смогут начать бой, который сразу разойдётся.
 */
export function dataFingerprint(units, maps) {
  const h = new Hasher();
  let json = '';
  try { json = JSON.stringify({ units, maps: (maps || []).map((m) => [m.id, m.players, m.minPlayers]) }, (k, v) => (k.startsWith('_') ? undefined : v)); }
  catch { json = Object.keys(units || {}).join(','); }
  h.str(json);
  return h.hex().slice(0, 8);
}
