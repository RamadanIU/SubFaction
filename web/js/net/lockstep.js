// Детерминированный lockstep для онлайн-игры. Без DOM (работает в Node — см. tests/online-test.mjs).
//
// Все клиенты считают одну и ту же симуляцию; по сети идут только приказы игроков.
// Сервер раз в turnMs рассылает ход n = {n, c:[[pid, cmd], ...]}; ход покрывает тики n*T+1 … (n+1)*T
// (T = turnTicks). Приказы хода выполняются в порядке сервера перед первым тиком хода, поэтому у всех
// клиентов они попадают в один и тот же тик. Свои приказы клиент тоже не выполняет сразу — только когда
// они вернутся от сервера в составе хода (задержка ввода ≈ пинг + до одного хода).
//
// Служебные приказы (тип начинается с «_»):
//   _leave {mode:'ai'|'idle'} — игрок отключился: его войска переходят под управление ИИ (или остаются без приказов)
//   _surrender                — игрок сдался: все его здания и юниты уничтожаются
import { stateHash } from './hash.js';
import { createAI } from '../ai/factory.js';

export const LEAVE_AI = 'normal'; // уровень ИИ, который принимает войска ушедшего игрока

/** Выполнить сетевой приказ игрока pid (у всех клиентов одинаково). */
export function applyNetCommand(game, pid, cmd) {
  if (!cmd || typeof cmd !== 'object') return false;
  const p = game.players[pid];
  if (!p) return false;
  if (cmd.type === '_leave') {
    if (p.defeated || game.over || p.left) return false;
    p.left = true;
    if (cmd.mode === 'idle') {
      game.emit('notify', null, `${p.name} покинул бой. Его войска остаются на поле без управления.`, 'info');
      return true;
    }
    p.isAI = true;
    p.difficulty = LEAVE_AI;
    game.ais.push(createAI(game, pid, LEAVE_AI, { name: p.name, ai: LEAVE_AI }));
    game.emit('notify', null, `${p.name} покинул бой. Его войсками управляет ИИ.`, 'info');
    return true;
  }
  if (cmd.type === '_surrender') {
    if (p.defeated || game.over) return false;
    for (const e of game.list) if (!e.dead && e.owner === pid) game.kill(e, null);
    game.checkVictory();
    return true;
  }
  if (cmd.type.startsWith('_')) return false;
  if (p.left) return false; // ушедший игрок приказов не отдаёт (их мог прислать только сервер до отключения)
  return game.issue(pid, cmd);
}

export class Lockstep {
  /**
   * opts: { turnTicks = 3, syncEvery = 5 (ходов), onSync(n, tick, hash), onCommand(pid, cmd, ok), onStep() — после каждого тика }
   */
  constructor(game, opts = {}) {
    this.game = game;
    this.T = opts.turnTicks || 3;
    this.syncEvery = opts.syncEvery || 5;
    this.onSync = opts.onSync || null;
    this.onCommand = opts.onCommand || null;
    this.onStep = opts.onStep || null;
    this.onError = opts.onError || null;
    this.turns = new Map();   // n -> cmds[]
    this.received = -1;       // все ходы 0..received получены
    this.next = 0;            // ход, который выполняется сейчас (или следующий)
    this.sub = 0;             // сколько тиков хода next уже выполнено
  }

  /** Принять ход от сервера. Ходы приходят по порядку (TCP), но допускаем и перестановку. */
  push(n, cmds = null) {
    if (n < this.next || this.turns.has(n)) return;
    this.turns.set(n, cmds || []);
    while (this.turns.has(this.received + 1)) this.received++;
  }

  /** Сколько тиков можно посчитать прямо сейчас. */
  available() { return Math.max(0, (this.received - this.next + 1) * this.T - this.sub); }

  /** Один тик симуляции. false — ход ещё не получен. */
  step() {
    if (this.next > this.received) return false;
    const g = this.game;
    if (this.sub === 0) {
      const cmds = this.turns.get(this.next) || [];
      for (const [pid, cmd] of cmds) {
        let ok = false;
        try { ok = applyNetCommand(g, pid, cmd); } catch (err) { console.error('[net] command failed', cmd, err); }
        if (this.onCommand) { try { this.onCommand(pid, cmd, ok); } catch { /* только для интерфейса */ } }
      }
    }
    // после конца боя step() ничего не делает, но ходы продолжают подтверждаться
    try { g.step(); } catch (err) { if (this.onError) this.onError(err); else console.error('[net] step', err); }
    if (this.onStep) { try { this.onStep(); } catch (err) { console.error('[net] onStep', err); } }
    this.sub++;
    if (this.sub >= this.T) {
      const n = this.next;
      this.turns.delete(n);
      this.sub = 0;
      this.next++;
      if (this.onSync && (n + 1) % this.syncEvery === 0) this.onSync(n, g.tick, stateHash(g));
    }
    return true;
  }

  /** Посчитать все доступные тики (не дольше maxMs, если задано). Возвращает число тиков. */
  drain(maxMs = Infinity, now = null) {
    let k = 0;
    const t0 = now ? now() : 0;
    while (this.step()) {
      k++;
      if (now && (k & 3) === 0 && now() - t0 > maxMs) break;
    }
    return k;
  }
}
