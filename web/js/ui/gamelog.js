// Лог боя: события игры по времени + ошибки (симуляции, ИИ, ботов, интерфейса) для выгрузки в конце боя.
// Владелец: «Интерфейс». Только читает события Game, на симуляцию не влияет. Работает и в Node (без DOM).
import { fmtTime } from './unitInfo.js';

const MAX_LINES = 100000;

export class GameLog {
  constructor(game) {
    this.game = game;
    this.lines = [];
    this.dropped = 0;
    this.errors = 0;
    this._offs = [];
  }

  name(pid) { const p = this.game.players[pid]; return p ? `${p.name} [${pid + 1}]` : '—'; }
  unit(e) { return e ? `${e.def?.name || e.type} #${e.id}` : '—'; }

  add(text, tag = 'событие') {
    if (this.lines.length >= MAX_LINES) { this.dropped++; return; }
    const g = this.game;
    this.lines.push(`[${fmtTime(g.time)} · тик ${g.tick}] ${tag}: ${text}`);
  }

  attach() {
    const g = this.game, on = (evt, fn) => { const off = g.on(evt, fn); if (typeof off === 'function') this._offs.push(off); };
    on('notify', (pid, text, kind) => this.add(`${pid == null ? 'всем' : this.name(pid)} — ${text}${kind ? ` (${kind})` : ''}`, 'сообщение'));
    on('produced', (e, f) => this.add(`${this.name(e?.owner)} выпустил ${this.unit(e)}${f ? ` (${this.unit(f)})` : ''}`, 'производство'));
    on('constructed', (e) => this.add(`${this.name(e?.owner)} построил ${this.unit(e)}`, 'стройка'));
    on('upgraded', (e) => this.add(`${this.name(e?.owner)} улучшил ${this.unit(e)}`, 'улучшение'));
    on('destroyed', (e, killer) => {
      if (!e) return;
      const by = killer ? ` — ${this.unit(killer)} (${this.name(killer.owner)})` : '';
      this.add(`${this.name(e.owner)} потерял ${this.unit(e)} в (${Math.round(e.x)}, ${Math.round(e.y)})${by}`, 'гибель');
    });
    on('nukeLaunched', (p, silo) => this.add(`${this.name(silo?.owner ?? p?.owner)} запустил ядерную ракету в (${Math.round(p?.tx ?? 0)}, ${Math.round(p?.ty ?? 0)})`, 'ядерный удар'));
    on('nukeIntercepted', (p, ip) => this.add(`ракета ${this.name(p?.owner)} сбита ПРО ${this.name(ip?.owner)}`, 'ядерный удар'));
    on('nukeDetonated', (p) => this.add(`взрыв ракеты ${this.name(p?.owner)} в (${Math.round(p?.x ?? 0)}, ${Math.round(p?.y ?? 0)})`, 'ядерный удар'));
    on('playerDefeated', (p) => this.add(`${this.name(p?.id)} выбывает из боя`, 'итог'));
    on('gameOver', (team) => {
      const win = g.players.filter((p) => p.team === team).map((p) => this.name(p.id));
      this.add(win.length ? `победа: ${win.join(', ')}` : 'ничья', 'итог');
    });
    // ошибки: console.error/warn и необработанные ошибки страницы, пока идёт бой
    if (typeof console !== 'undefined') {
      const origErr = console.error, origWarn = console.warn, self = this;
      const fmt = (args) => args.map((a) => (a instanceof Error ? (a.stack || a.message) : typeof a === 'string' ? a : safeJson(a))).join(' ');
      console.error = function (...args) { self.errors++; self.add(fmt(args), 'ОШИБКА'); return origErr.apply(this, args); };
      console.warn = function (...args) { self.add(fmt(args), 'предупреждение'); return origWarn.apply(this, args); };
      this._offs.push(() => { console.error = origErr; console.warn = origWarn; });
    }
    if (typeof addEventListener === 'function' && typeof removeEventListener === 'function') {
      const onErr = (e) => { this.errors++; this.add(`${e?.message || e?.error || 'ошибка'}${e?.filename ? ` (${e.filename}:${e.lineno})` : ''}`, 'ОШИБКА'); };
      const onRej = (e) => { this.errors++; this.add(String(e?.reason?.stack || e?.reason || 'отклонённый промис'), 'ОШИБКА'); };
      addEventListener('error', onErr);
      addEventListener('unhandledrejection', onRej);
      this._offs.push(() => { removeEventListener('error', onErr); removeEventListener('unhandledrejection', onRej); });
    }
    this.add(`бой начался: карта ${g.map?.name || g.map?.id}, сид ${g.seed}, игроков ${g.players.length}`, 'итог');
    return this;
  }

  detach() { for (const f of this._offs.splice(0)) f(); }

  /** Текст файла лога с шапкой (версия, карта, игроки). */
  text(extra = {}) {
    const g = this.game;
    const head = [
      'Steel Front — лог боя',
      `Версия: ${extra.version || '?'}`,
      `Сохранено: ${new Date().toLocaleString('ru-RU')}`,
      `Карта: ${g.map?.name || g.map?.id} (${g.cfg?.mapId || g.map?.id}), сид ${g.seed}, ${g.map?.w}×${g.map?.h} клеток`,
      `Время боя: ${fmtTime(g.time)} (${g.tick} тиков)${g.over ? ', бой окончен' : ''}`,
      'Игроки:',
      ...g.players.map((p) => `  ${p.id + 1}. ${p.name} — команда ${p.team + 1}, ${p.isAI ? `ИИ (${p.difficulty})` : 'человек'}${p.defeated ? ', выбыл' : ''}`),
      `Ошибок: ${this.errors}${this.dropped ? `, строк не вошло: ${this.dropped}` : ''}`,
      extra.userAgent ? `Браузер: ${extra.userAgent}` : null,
      '',
    ].filter((l) => l != null);
    return head.concat(this.lines).join('\n') + '\n';
  }
}

function safeJson(v) {
  try { return JSON.stringify(v); } catch { return String(v); }
}
