// Профили сложности ИИ. Все «ручки» поведения собраны здесь.
//
// stratPeriod/tactPeriod — период стратегического/тактического шага, с (реакция).
// skipChance             — доля пропущенных стратегических шагов («рассеянность» easy).
// builders               — [мин, макс] число строителей.
// expandBuilders         — сколько строителей одновременно занимаются экстракторами.
// maxFactories           — предел числа заводов.
// t2Time/t2Income        — не раньше этого времени (с) и дохода (кр./с) улучшать завод до T2.
// extUpgradeTime         — с какого времени улучшать экстракторы.
// expTime/expIncome      — экспериментальный цех.
// waveMin                — минимальная «сила» первой волны (сумма sqrt(dps*ehp)).
// waveGrow               — рост требуемой силы с каждой волной.
// attackRatio            — во сколько раз армия должна превосходить известную оборону цели.
// retreatRatio           — отступать, если локальный враг сильнее в столько раз (Infinity — никогда).
// micro                  — отвод повреждённых, кайт артиллерией, фокус огня.
// focusFire              — фокус огня.
// multiProng             — отдельные ударные группы/рейды на второе направление.
// raid                   — размер рейдовой группы (0 — нет).
// defenseQuota           — юнитов в обороне базы.
// turrets                — базовое число пушечных турелей у базы.
// queue                  — длина очереди завода (больше — быстрее тратит).
// incomeBonus            — бонус к доходу (сейчас 0 у всех профилей; выдаётся через game.earn, см. ai.js).
// scoutAgain             — период повторной разведки, с (0 — нет).
// sloppy                 — неоптимальные решения (easy): случайные паузы и неудачный выбор.
// firstAttack            — не начинать атаки раньше этого времени, с.
export const PROFILES = {
  easy: {
    stratPeriod: 3.0, tactPeriod: 1.5, skipChance: 0.25,
    builders: [2, 4], expandBuilders: 1, maxFactories: 3,
    t2Time: 960, t2Income: 50, extUpgradeTime: 1200, expTime: Infinity, expIncome: 999,
    waveMin: 260, waveGrow: 0.08, attackRatio: 0.8, retreatRatio: Infinity,
    micro: false, focusFire: false, multiProng: false, raid: 0,
    defenseQuota: 2, turrets: 1, queue: 1, incomeBonus: 0, scoutAgain: 0, sloppy: true,
    airShare: 0.15, navalShare: 0.0, recall: false, firstAttack: 480,
  },
  normal: {
    stratPeriod: 1.0, tactPeriod: 0.5, skipChance: 0,
    builders: [3, 6], expandBuilders: 2, maxFactories: 4,
    t2Time: 480, t2Income: 34, extUpgradeTime: 600, expTime: 1100, expIncome: 70,
    waveMin: 520, waveGrow: 0.12, attackRatio: 1.25, retreatRatio: 1.6,
    micro: false, focusFire: false, multiProng: false, raid: 0,
    defenseQuota: 3, turrets: 2, queue: 1, incomeBonus: 0, scoutAgain: 300, sloppy: false,
    airShare: 0.25, navalShare: 0.3, recall: true, firstAttack: 300,
  },
  hard: {
    stratPeriod: 0.8, tactPeriod: 0.35, skipChance: 0,
    builders: [4, 8], expandBuilders: 3, maxFactories: 6,
    t2Time: 300, t2Income: 30, extUpgradeTime: 400, expTime: 840, expIncome: 60,
    waveMin: 600, waveGrow: 0.12, attackRatio: 1.35, retreatRatio: 1.35,
    micro: true, focusFire: true, multiProng: true, raid: 4,
    defenseQuota: 3, turrets: 2, queue: 2, incomeBonus: 0, scoutAgain: 180, sloppy: false,
    airShare: 0.3, navalShare: 0.35, recall: true, firstAttack: 0,
  },
  brutal: {
    stratPeriod: 0.5, tactPeriod: 0.25, skipChance: 0,
    builders: [4, 9], expandBuilders: 3, maxFactories: 7,
    t2Time: 260, t2Income: 30, extUpgradeTime: 340, expTime: 780, expIncome: 60,
    waveMin: 520, waveGrow: 0.1, attackRatio: 1.2, retreatRatio: 1.4,
    micro: true, focusFire: true, multiProng: true, raid: 5,
    defenseQuota: 3, turrets: 2, queue: 2, incomeBonus: 0, scoutAgain: 150, sloppy: false,
    airShare: 0.3, navalShare: 0.35, recall: true, firstAttack: 0,
  },
  // «Непобедимый»: без бонусов к доходу. Его превосходство — в решениях (модули js/ai/invincible/*),
  // эти числа нужны общим модулям (разведка, стратегическое оружие, технологии), которые он переиспользует.
  invincible: {
    stratPeriod: 0.5, tactPeriod: 0.2, skipChance: 0,
    builders: [5, 14], expandBuilders: 4, maxFactories: 7,
    t2Time: 280, t2Income: 22, extUpgradeTime: 330, expTime: 900, expIncome: 55,
    waveMin: 520, waveGrow: 0.1, attackRatio: 1.35, retreatRatio: 1.15,
    micro: true, focusFire: true, multiProng: true, raid: 4,
    defenseQuota: 4, turrets: 3, queue: 2, incomeBonus: 0, scoutAgain: 75, sloppy: false,
    airShare: 0.2, navalShare: 0.35, recall: true, firstAttack: 0,
  },
};

export function getProfile(difficulty) {
  return PROFILES[difficulty] || PROFILES.normal;
}
