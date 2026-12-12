// Выгрузка файлов в конце боя: реплей, статистика (JSON и таблица CSV), лог. Владелец: «Интерфейс».
import { UNITS } from '../data/units.js';
import { APP_VERSION } from '../core/version.js';
import { SERIES_KEYS } from './stats.js';

/** Скачать Blob файлом. На iPhone в режиме приложения (PWA) — через «Поделиться», там обычная загрузка не работает. */
export async function downloadBlob(blob, name) {
  try {
    const standalone = typeof navigator !== 'undefined' && (navigator.standalone || globalThis.matchMedia?.('(display-mode: standalone)').matches);
    const ios = typeof navigator !== 'undefined' && /iPad|iPhone|iPod/.test(navigator.userAgent || '');
    if (standalone && ios && typeof File === 'function' && navigator.canShare) {
      const file = new File([blob], name, { type: blob.type || 'application/octet-stream' });
      if (navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: name }); return true; }
    }
  } catch (err) {
    if (err?.name === 'AbortError') return false; // пользователь закрыл «Поделиться»
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name; a.rel = 'noopener';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  return true;
}

const nameOf = (t) => UNITS[t]?.name || t;
const named = (obj) => Object.fromEntries(Object.entries(obj || {}).map(([k, v]) => [nameOf(k), v]));

/** Вся статистика боя одним объектом (для JSON). */
export function statsData(session) {
  const g = session.game, st = session.stats.finish();
  return {
    game: 'Steel Front', version: APP_VERSION, savedAt: new Date().toISOString(),
    map: { id: g.cfg?.mapId || g.map.id, name: g.map.name || g.map.id, seed: g.seed, tiles: [g.map.w, g.map.h] },
    durationSec: Math.round(g.time), ticks: g.tick, over: !!g.over,
    winnerTeam: g.over ? g.winnerTeam : null,
    winners: g.over ? g.players.filter((p) => p.team === g.winnerTeam).map((p) => p.name) : [],
    rules: { startCredits: g.cfg?.startCredits, unitCap: g.cfg?.unitCap, fog: g.cfg?.fog, victory: g.cfg?.victory },
    firstBlood: st.firstBlood,
    seriesIntervalSec: 5,
    times: st.times.map((t) => Math.round(t * 10) / 10),
    players: st.players.map((p) => ({
      id: p.id + 1, name: p.name, team: p.team + 1, color: p.color, ai: p.isAI ? p.difficulty : null,
      defeated: !!p.defeated, defeatedAtSec: p.defeatedAt == null ? null : Math.round(p.defeatedAt),
      score: p.score, earned: p.earned, spent: p.spent, spentUnits: p.spentUnits, spentBuildings: p.spentBuildings, spentUpgrades: p.spentUpgrades,
      unitsBuilt: p.unitsBuilt, buildingsBuilt: p.buildingsBuilt, kills: p.kills, losses: p.losses, kd: round2(p.kd),
      killValue: Math.round(p.killValue), lossValue: Math.round(p.lossValue), buildingsKilled: p.buildingsKilled, buildingsLost: p.buildingsLost,
      damageDealt: Math.round(p.dmgDealt), damageTaken: Math.round(p.dmgTaken),
      peakArmy: p.peakArmy, peakUnits: p.peakUnits, peakIncome: round2(p.peakIncome), ordersPerMinute: round2(p.apm),
      producedByCategory: p.producedCat,
      produced: named(p.produced), built: named(p.built), killedTypes: named(p.killedTypes), lostTypes: named(p.lostTypes),
      series: p.series,
    })),
    chronicle: st.events.map((e) => ({ timeSec: Math.round(e.t), player: st.players[e.pid]?.name ?? null, kind: e.kind, text: e.text })),
  };
}
const round2 = (v) => Math.round((v || 0) * 100) / 100;

const SERIES_RU = { credits: 'Кредиты', income: 'Доход/с', earned: 'Заработано', spent: 'Потрачено', army: 'Армия (стоимость)', units: 'Юниты',
  buildings: 'Здания', extractors: 'Экстракторы', kills: 'Уничтожено', losses: 'Потеряно', dmgDealt: 'Урон нанесён', dmgTaken: 'Урон получен' };
const csvCell = (v) => { const s = String(v ?? ''); return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };

/** Таблица CSV (разделитель «;», открывается в Excel): итоги игроков, затем показатели каждые 5 с. */
export function statsCsv(session) {
  const d = statsData(session);
  const rows = [];
  rows.push(['Итоги']);
  const sum = [['Игрок', 'name'], ['Команда', 'team'], ['ИИ', 'ai'], ['Очки', 'score'], ['Заработано', 'earned'], ['Потрачено', 'spent'],
    ['Юнитов выпущено', 'unitsBuilt'], ['Зданий построено', 'buildingsBuilt'], ['Уничтожено', 'kills'], ['Потеряно', 'losses'],
    ['Урон нанесён', 'damageDealt'], ['Урон получен', 'damageTaken'], ['Пик армии', 'peakArmy'], ['Приказов в минуту', 'ordersPerMinute'],
    ['Выбыл, с', 'defeatedAtSec']];
  rows.push(sum.map((c) => c[0]));
  for (const p of d.players) rows.push(sum.map((c) => p[c[1]] ?? ''));
  rows.push([]);
  rows.push(['Ход боя (каждые 5 с)']);
  rows.push(['Время, с', 'Игрок', ...SERIES_KEYS.map((k) => SERIES_RU[k] || k)]);
  d.times.forEach((t, i) => {
    for (const p of d.players) rows.push([t, p.name, ...SERIES_KEYS.map((k) => p.series[k]?.[i] ?? '')]);
  });
  rows.push([]);
  rows.push(['Хроника']);
  rows.push(['Время, с', 'Игрок', 'Событие']);
  for (const e of d.chronicle) rows.push([e.timeSec, e.player ?? '', e.text]);
  return '﻿' + rows.map((r) => r.map(csvCell).join(';')).join('\r\n') + '\r\n';
}
