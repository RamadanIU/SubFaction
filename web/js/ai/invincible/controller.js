// ИИ «Непобедимый» (difficulty 'invincible'). Владелец: «ИИ». Без DOM.
//
// Наследует общий каркас AIController (снимок своих сущностей, разведданные, анализ карты, море, разведка,
// стратегическое оружие) и заменяет модули решений собственными:
//   fortify.js    — узлы базы и форпостов, инциденты на любом узле, турели (земля + ПВО) у каждого экстрактора,
//                   пояс турелей и ремонтные станции главной крепости, радар, береговая оборона
//   economy.js    — экспансия без «зависших» строек, захват месторождений врага, ремонтные бригады, бегство строителей
//   planner.js    — число и место заводов
//   tech.js       — T2, улучшение атакуемых турелей, экстракторы, T3
//   production.js — контр-состав армии, беспокойщики (багги / ховеры на островах), ударные вертолёты
//   military.js   — фокус на одном враге, беспокойщики против строителей врага, крепость, оценка боя, осада,
//                   отход под турели, уход из-под артобстрела, ударные вертолёты, фокус огня, ремонт
//   combat.js     — урон с учётом брони и слоёв, оценка исхода боя
//
// Честность: те же правила, что у всех ИИ, — враги только из тумана войны своей команды и памяти,
// приказы только через game.issue, никаких бонусов к доходу (profiles.invincible.incomeBonus = 0).
import { AIController } from '../ai.js';
import { InvEconomy } from './economy.js';
import { Fortify } from './fortify.js';
import { InvPlanner } from './planner.js';
import { InvTech } from './tech.js';
import { InvProduction } from './production.js';
import { InvMilitary } from './military.js';
import { isEntityVisibleTo } from '../../world/fog.js';

export class InvincibleAI extends AIController {
  constructor(game, playerId) {
    super(game, playerId, 'invincible');
    this.economy = new InvEconomy(this);
    this.planner = new InvPlanner(this);
    this.defense = new Fortify(this);
    this.tech = new InvTech(this);
    this.production = new InvProduction(this);
    this.military = new InvMilitary(this);
    // уничтоженный нами экстрактор врага: месторождение — кандидат на захват (видно своей команде)
    this.unsubs.push(game.on('destroyed', (e, killer) => {
      if (e.owner === this.pid || !killer || killer.owner !== this.pid) return;
      if (e.def.placement === 'pool' && game.areEnemies(this.pid, e.owner)) this.economy.onEnemyExtractorKilled(e);
    }));
  }

  strategic() {
    this.refresh();
    this.intel.update();
    this.defense.assess();
    this.assessPressure();
    this.military.pickFocus();
    this.economy.update();
    this.tech.update();
    this.strategicW.update();
    this.production.update();
    this.scouting.update();
    this.military.strategic();
    this.lastStratTime = this.game.time;
  }

  tactical() {
    if (!this.own) return;
    this.defense.quickAssess();
    this.military.tactical();
    this.economy.tactical();
  }

  describe() {
    const m = this.military;
    return {
      state: m.main.state,
      main: `${m.main.ids.size}+${m.reserve.ids.size}`,
      guard: m.defense.ids.size, raid: m.raid.ids.size, air: m.air.ids.size, navy: m.navy.ids.size,
      sites: this.defense.sites.length, inc: this.defense.incidents.length,
      focus: m.focusEnemy, wave: m.wave,
      ratio: m.main.lastRatio != null ? +m.main.lastRatio.toFixed(2) : null,
    };
  }
}

export { isEntityVisibleTo };
