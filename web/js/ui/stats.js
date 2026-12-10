// Сбор статистики боя для итогового отчёта. Без DOM: подписка на события Game + замеры раз в INTERVAL с.
// Владелец: «Интерфейс». Не влияет на симуляцию (только читает состояние).
import { UNITS } from '../data/units.js';

const INTERVAL = 5; // с игрового времени между замерами

const isArmy = (d) => !d.isBuilding && !d.canBuild && (d.weapons?.length || d.transport);
const catOf = (d) => (d.category === 'experimental' ? 'exp' : d.move === 'air' ? 'air' : (d.move === 'sea' || d.layer === 'sub') ? 'sea' : 'land');

export const SERIES_KEYS = ['credits', 'income', 'earned', 'spent', 'army', 'units', 'buildings', 'extractors', 'kills', 'losses', 'dmgDealt', 'dmgTaken'];

export class StatsRecorder {
  constructor(game) {
    this.game = game;
    this.next = 0;
    this.times = [];
    this.firstBlood = null;
    this.events = [];   // общая хроника: {t, pid, kind, text, key?}
    this.players = game.players.map((p) => ({
      id: p.id, name: p.name, team: p.team, colorIndex: p.colorIndex, color: p.color?.main || '#888', isAI: p.isAI, difficulty: p.difficulty,
      series: Object.fromEntries(SERIES_KEYS.map((k) => [k, []])),
      produced: {}, built: {}, killedTypes: {}, lostTypes: {},
      producedCat: { land: 0, air: 0, sea: 0, exp: 0 },
      spentUnits: 0, spentBuildings: 0, spentUpgrades: 0,
      dmgDealt: 0, dmgTaken: 0, killValue: 0, lossValue: 0, kills: 0, losses: 0,
      buildingsLost: 0, buildingsKilled: 0,
      peakArmy: 0, peakUnits: 0, peakIncome: 0, orders: 0, firsts: new Set(), defeatedAt: null,
    }));
    this._offs = [];
  }

  attach() {
    const g = this.game, on = (evt, fn) => this._offs.push(g.on(evt, fn));
    const P = (pid) => this.players[pid];
    on('produced', (e) => {
      const p = P(e?.owner); if (!p) return;
      p.produced[e.type] = (p.produced[e.type] || 0) + 1;
      p.spentUnits += e.def.cost || 0;
      p.producedCat[catOf(e.def)]++;
      if (e.def.category === 'experimental') this.mark(p, 'exp:' + e.type, `Экспериментальная техника: ${e.def.name}`, 'tech', e.type);
      else if (isArmy(e.def)) {
        const c = catOf(e.def);
        if (c === 'air') this.mark(p, 'firstAir', `Первая авиация: ${e.def.name}`, 'army', e.type);
        else if (c === 'sea') this.mark(p, 'firstSea', `Первый корабль: ${e.def.name}`, 'army', e.type);
        else this.mark(p, 'firstArmy', `Первый боевой юнит: ${e.def.name}`, 'army', e.type);
      }
    });
    on('constructed', (e) => {
      const p = P(e?.owner); if (!p) return;
      p.built[e.type] = (p.built[e.type] || 0) + 1;
      p.spentBuildings += e.def.cost || 0;
      if (e.def.builds || e.def.isHQ || e.def.income || e.type === 'radar' || e.type === 'exp_factory') this.mark(p, 'b:' + e.type, `Построено: ${e.def.name}`, 'build', e.type);
      const n = p.built.extractor || 0;
      if (e.type === 'extractor' && (n === 5 || n === 10)) this.mark(p, 'ext' + n, `${n} экстракторов`, 'eco', e.type);
    });
    on('upgraded', (e) => {
      const p = P(e?.owner); if (!p) return;
            const from = Object.values(UNITS).find((d) => d.upgradeTo === e.type);
      p.spentUpgrades += from?.upgradeCost || 0;
      this.mark(p, 'u:' + e.type, `Улучшение: ${e.def.name}`, 'tech', e.type);
    });
    on('damaged', (t, attacker, amount) => {
      if (!t || !attacker || !(amount > 0)) return;
      if (!g.areEnemies(attacker.owner, t.owner)) return;
      const eff = amount + Math.min(0, t.hp); // без «перебора» урона
      const a = P(attacker.owner), d = P(t.owner);
      if (a) a.dmgDealt += Math.max(0, eff);
      if (d) d.dmgTaken += Math.max(0, eff);
    });
    on('destroyed', (e, killer) => {
      if (!e || e.sold) return;
      const d = P(e.owner);
      const cost = (e.def.cost || 0) * Math.min(1, e.built ?? 1);
      if (d && !g.players[e.owner]?.defeated) { // уборка выбывшего игрока — не потери в бою
        d.losses++; d.lossValue += cost;
        d.lostTypes[e.type] = (d.lostTypes[e.type] || 0) + 1;
        if (e.def.isBuilding) d.buildingsLost++;
        if (e.def.isHQ) this.mark(d, 'lostHQ' + g.time.toFixed(0), 'Потерян командный центр', 'loss', e.type, true);
      }
      if (killer && g.areEnemies(killer.owner, e.owner)) {
        const k = P(killer.owner);
        if (k) {
          k.kills++; k.killValue += cost;
          k.killedTypes[e.type] = (k.killedTypes[e.type] || 0) + 1;
          if (e.def.isBuilding) k.buildingsKilled++;
          if (!this.firstBlood) { this.firstBlood = { t: g.time, pid: k.id }; this.mark(k, 'fb', 'Первая победа в стычке', 'army', killer.type); }
          if (e.def.isHQ) this.mark(k, 'killHQ' + g.time.toFixed(0), `Уничтожен командный центр: ${this.players[e.owner]?.name || ''}`, 'army', e.type, true);
        }
      }
    });
    on('playerDefeated', (pl) => {
      const p = P(pl?.id); if (!p) return;
      this.sample(true);
      p.defeatedAt = g.time;
      this.mark(p, 'defeat', 'Выбывает из боя', 'loss', null, true);
    });
    // число приказов (для «приказов в минуту»): обёртка над game.issue, снимается в detach
    const orig = g.issue;
    const self = this;
    g.issue = function (pid, cmd) { const r = orig.call(this, pid, cmd); if (r !== false && self.players[pid]) self.players[pid].orders++; return r; };
    const origStep = g.step;
    g.step = function () { origStep.call(this); self.tick(); };
    this._offs.push(() => { g.issue = orig; g.step = origStep; });
    this.sample(true);
    return this;
  }
  detach() { for (const f of this._offs) f(); this._offs = []; }

  mark(p, key, text, kind, type = null, repeat = false) {
    if (!repeat) { if (p.firsts.has(key)) return; p.firsts.add(key); }
    this.events.push({ t: this.game.time, pid: p.id, kind, text, type });
  }

  /** Вызывать после каждого game.step(); замер раз в INTERVAL с. */
  tick() { if (this.game.time >= this.next) this.sample(); }

  sample(force = false) {
    const g = this.game;
    const t = g.time;
    if (!force && t < this.next) return;
    if (this.times.length && Math.abs(this.times[this.times.length - 1] - t) < 0.5) return; // не дублируем точку
    this.next = Math.floor(t / INTERVAL + 1) * INTERVAL;
    const n = this.players.length;
    const army = new Float64Array(n), units = new Int32Array(n), blds = new Int32Array(n), ext = new Int32Array(n);
    for (const e of g.list) {
      if (e.dead) continue;
      const i = e.owner;
      if (i == null || i < 0 || i >= n) continue;
      const d = e.def;
      if (d.isBuilding) { if ((e.built ?? 1) >= 1) { blds[i]++; if (d.placement === 'pool') ext[i]++; } }
      else { units[i]++; if (isArmy(d)) army[i] += d.cost || 0; }
    }
    this.times.push(t);
    for (const p of this.players) {
      const gp = g.players[p.id], st = gp.stats || {};
      const S = p.series;
      const alive = !gp.defeated;
      S.credits.push(alive ? Math.round(gp.credits) : 0);
      S.income.push(alive ? Math.round((gp.income || 0) * 10) / 10 : 0);
      S.earned.push(Math.round(st.earned || 0));
      S.spent.push(Math.round(st.spent || 0));
      S.army.push(army[p.id]);
      S.units.push(units[p.id]);
      S.buildings.push(blds[p.id]);
      S.extractors.push(ext[p.id]);
      S.kills.push(p.kills);
      S.losses.push(p.losses);
      S.dmgDealt.push(Math.round(p.dmgDealt));
      S.dmgTaken.push(Math.round(p.dmgTaken));
      p.peakArmy = Math.max(p.peakArmy, army[p.id]);
      p.peakUnits = Math.max(p.peakUnits, units[p.id]);
      p.peakIncome = Math.max(p.peakIncome, gp.income || 0);
    }
  }

  /** Итоговые данные отчёта (вызывать в конце боя). */
  finish() {
    this.sample(true);
    const g = this.game;
    const mins = Math.max(1 / 6, g.time / 60);
    for (const p of this.players) {
      const gp = g.players[p.id], st = gp.stats || {};
      p.earned = Math.round(st.earned || 0);
      p.spent = Math.round(st.spent || 0);
      p.unitsBuilt = st.unitsBuilt || Object.values(p.produced).reduce((a, b) => a + b, 0);
      p.buildingsBuilt = Object.values(p.built).reduce((a, b) => a + b, 0);
      p.apm = p.orders / mins;
      p.kd = p.losses ? p.kills / p.losses : p.kills;
      p.score = Math.round(p.earned * 0.1 + p.killValue * 0.25 + p.dmgDealt * 0.02 + p.spentBuildings * 0.05 + (p.defeatedAt == null ? 500 : 0));
      p.defeated = !!gp.defeated;
    }
    return this;
  }
}
