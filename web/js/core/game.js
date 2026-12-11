// Ядро игры: состояние, сущности, фиксированный тик, события, победа.
// Владелец: агент «Симуляция» (может расширять), но публичный API ниже — контракт, ломать нельзя.
// Без DOM: модуль должен работать в Node для headless-тестов.

import { DT, DEFAULTS, TEAM_COLORS } from './constants.js';
import { RNG, Emitter, SpatialHash } from './util.js';
import { UNITS } from '../data/units.js';
import { createMap } from '../world/maps.js';
import { Pathfinder } from '../world/pathfinding.js';
import { Fog } from '../world/fog.js';
import { initSim, initEntity, updateSim, handleCommand, setupStart } from '../sim/index.js';
import { createAI } from '../ai/factory.js';

export class Game {
  /**
   * cfg = {
   *   mapId: string, seed?: number,
   *   players: [{ name, team?, colorIndex?, ai?: null|'easy'|'normal'|'hard'|'brutal'|'invincible'|'bot', bot?: {name, code} }],
   *   startCredits?, unitCap?, fog?, victory?, localPlayer?: number (по умолчанию 0)
   * }
   */
  constructor(cfg) {
    this.cfg = { ...DEFAULTS, ...cfg };
    this.seed = this.cfg.seed ?? ((Math.random() * 2 ** 31) | 0);
    this.rng = new RNG(this.seed);
    this.events = new Emitter();
    this.time = 0;
    this.tick = 0;
    this.over = false;
    this.winnerTeam = null;
    this.localPlayer = this.cfg.localPlayer ?? 0;

    this.map = createMap(this.cfg.mapId, this.seed, this.cfg.players.length);
    this.pathfinder = new Pathfinder(this.map);

    this.players = this.cfg.players.map((p, i) => {
      const ci = p.colorIndex ?? i;
      return {
        id: i,
        name: p.name || `Игрок ${i + 1}`,
        team: p.team ?? i,
        colorIndex: ci,
        color: TEAM_COLORS[ci % TEAM_COLORS.length],
        credits: this.cfg.startCredits,
        income: 0,               // текущий доход кр./с (считает симуляция)
        isAI: !!p.ai,
        difficulty: p.ai || null,
        defeated: false,
        start: this.map.starts[i % this.map.starts.length],
        stats: { unitsBuilt: 0, unitsLost: 0, kills: 0, spent: 0, earned: 0 },
      };
    });
    this.teams = [...new Set(this.players.map((p) => p.team))];

    this.entities = new Map(); // id -> entity
    this.list = [];            // живые сущности (порядок не гарантирован)
    this.nextId = 1;
    this.projectiles = [];     // заполняет симуляция, рисует render/sprites.js
    this.effects = [];         // взрывы, искры, дым и т.п. (визуальные, без влияния на игру)
    this.spatial = new SpatialHash(80);

    this.fog = new Fog(this.map, this.teams);

    initSim(this);
    setupStart(this); // стартовые здания/юниты у каждого игрока
    this.rebuildSpatial();
    this.fog.update(this);

    this.ais = this.players.filter((p) => p.isAI).map((p) => createAI(this, p.id, p.difficulty, this.cfg.players[p.id]));
  }

  // ---- События ----
  on(evt, fn) { return this.events.on(evt, fn); }
  emit(evt, ...args) { this.events.emit(evt, ...args); }

  // ---- Сущности ----
  spawn(type, owner, x, y, opts = {}) {
    const def = UNITS[type];
    if (!def) throw new Error(`Unknown unit type: ${type}`);
    const p = this.players[owner];
    const e = {
      id: this.nextId++,
      type,
      def,
      owner,
      team: p ? p.team : -1,
      x, y,
      angle: opts.angle ?? (Math.PI / 2),
      turrets: (def.weapons || []).map(() => opts.angle ?? Math.PI / 2), // углы башен по оружию
      hp: def.hp,
      built: opts.built ?? 1,      // 0..1 — прогресс строительства (здания); 1 = готово
      dead: false,
      orders: [],                  // очередь приказов (формат см. CONTRACT.md)
      vx: 0, vy: 0,
      cooldowns: (def.weapons || []).map(() => 0),
      target: null,                // id текущей цели
      queue: [],                   // очередь производства (заводы)
      rally: null,                 // точка сбора {x,y}
      cargo: [],                   // id перевозимых юнитов
      carriedBy: null,             // id транспорта
      lastDamagedAt: -999,
      lastAttacker: null,
      kills: 0,
      bornAt: this.time,
      ai: {},                      // свободный слот для ИИ
    };
    this.entities.set(e.id, e);
    this.list.push(e);
    initEntity(this, e, opts);
    this.spatial.insert(e);
    this.emit('spawn', e);
    return e;
  }

  get(id) {
    const e = this.entities.get(id);
    return e && !e.dead ? e : null;
  }

  // Пометить уничтоженной. Реальное удаление из list — в конце тика.
  kill(e, killer = null) {
    if (e.dead) return;
    e.dead = true;
    e.hp = 0;
    this.emit('destroyed', e, killer);
  }

  query(x, y, r, filter = null) { return this.spatial.query(x, y, r, filter); }

  rebuildSpatial() {
    this.spatial.clear();
    for (const e of this.list) if (!e.dead && e.carriedBy == null) this.spatial.insert(e);
  }

  // ---- Экономика ----
  canAfford(playerId, cost) { return this.players[playerId].credits >= cost; }
  spend(playerId, amount) {
    const p = this.players[playerId];
    if (p.credits < amount) return false;
    p.credits -= amount;
    p.stats.spent += amount;
    return true;
  }
  earn(playerId, amount) {
    const p = this.players[playerId];
    p.credits += amount;
    p.stats.earned += amount;
  }
  unitCount(playerId) {
    let n = 0;
    for (const e of this.list) if (!e.dead && e.owner === playerId && !e.def.isBuilding) n++;
    return n;
  }

  // ---- Команды (игрок/ИИ -> симуляция) ----
  issue(playerId, cmd) {
    if (this.over || this.players[playerId]?.defeated) return false;
    return handleCommand(this, playerId, cmd);
  }

  // ---- Видимость ----
  isVisible(team, x, y) { return !this.cfg.fog || this.fog.isVisible(team, x, y); }
  isExplored(team, x, y) { return !this.cfg.fog || this.fog.isExplored(team, x, y); }
  areEnemies(a, b) { return a !== b && this.players[a] && this.players[b] && this.players[a].team !== this.players[b].team; }

  // ---- Тик ----
  step() {
    if (this.over) return;
    this.tick++;
    this.time += DT;
    updateSim(this, DT);
    // Удаляем мёртвых
    if (this.list.some((e) => e.dead)) {
      this.list = this.list.filter((e) => {
        if (e.dead) { this.entities.delete(e.id); return false; }
        return true;
      });
    }
    this.rebuildSpatial();
    if (this.tick % 5 === 0) this.fog.update(this);
    for (const ai of this.ais) {
      if (!this.players[ai.playerId].defeated) {
        try { ai.update(DT); } catch (err) { console.error('[AI]', err); }
      }
    }
    if (this.tick % 15 === 0) this.checkVictory();
  }

  checkVictory() {
    const mode = this.cfg.victory;
    for (const p of this.players) {
      if (p.defeated) continue;
      let alive = false;
      for (const e of this.list) {
        if (e.dead || e.owner !== p.id) continue;
        if (mode === 'hq' ? e.def.isHQ : (e.def.isBuilding || e.def.canBuild)) { alive = true; break; }
      }
      if (!alive) {
        p.defeated = true;
        for (const e of this.list) if (e.owner === p.id && !e.dead) this.kill(e, null);
        this.emit('playerDefeated', p);
      }
    }
    const aliveTeams = new Set(this.players.filter((p) => !p.defeated).map((p) => p.team));
    if (aliveTeams.size <= 1) {
      this.over = true;
      this.winnerTeam = aliveTeams.size ? [...aliveTeams][0] : null;
      this.emit('gameOver', this.winnerTeam);
    }
  }
}
