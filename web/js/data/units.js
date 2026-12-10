// Определения всех юнитов и зданий Steel Front. Владелец: «Симуляция».
// Схема — CONTRACT.md, раздел UnitDef. Характеристики оригинальные.
//
// Расширения схемы (необязательные поля, используются симуляцией и спрайтами):
//   air: 'heli'|'plane'        — стиль полёта авиации (вертолёт зависает, самолёт кружит)
//   buildPower                 — множитель скорости производства завода (по умолчанию 1)
//   buildRange                 — дистанция работы строителя (px, от края здания)
//   turretRate                 — скорость поворота башен (рад/с)
//   detect                     — радиус обнаружения скрытных целей (сонар/радар), px
//   weapon.count/spread        — залп из нескольких снарядов и разброс точки падения (px)
//   weapon.ballistic           — ракета летит по баллистике в точку (РСЗО)
//   weapon.bonus {building}    — множитель урона по зданиям
//   weapon.barrel              — длина ствола (px) для точки вылета снаряда
//   isAmmo                     — «боеприпас»: производится в шахте, не появляется на поле (увеличивает e.ammo)
//   ammoCap                    — вместимость шахты (ракет)
//   launcher: 'nuke'|'antinuke'— стратегическая шахта (см. sim/strategic.js)
//   interceptRange             — радиус прикрытия ПРО (px)
// Поля с префиксом _ вычисляются автоматически в конце файла.

const ALL_BUILDINGS = ['hq', 'extractor', 'land_factory', 'air_factory', 'shipyard', 'exp_factory',
  'turret_gun', 'turret_aa', 'turret_artillery', 'turret_naval', 'fabricator', 'repair_bay', 'radar', 'antinuke', 'nuke_silo'];
const ANY_T2 = ['land_factory_t2', 'air_factory_t2', 'shipyard_t2'];
const LAND_T1 = ['builder', 'scout_buggy', 'light_tank', 'artillery', 'aa_vehicle', 'hover_tank'];
const LAND_T2 = ['heavy_tank', 'mlrs', 'heavy_hover', 'combat_engineer', 'apc'];
const AIR_T1 = ['air_scout', 'gunship', 'interceptor', 'air_transport'];
const AIR_T2 = ['bomber', 'heavy_gunship'];
const SEA_T1 = ['amph_builder', 'gunboat', 'frigate', 'submarine', 'sea_transport'];
const SEA_T2 = ['missile_cruiser', 'battleship'];

const GS = ['ground', 'sea'];
const AIRT = ['air'];

export const UNITS = {
  // ===================== ЗДАНИЯ =====================
  hq: {
    name: 'Командный центр', desc: 'Сердце базы: выпускает строителей, приносит доход, слабо обороняется',
    category: 'building', tier: 1, isBuilding: true, isHQ: true, move: 'none', layer: 'ground',
    radius: 38, footprint: [4, 4], placement: 'land',
    hp: 5000, armor: 6, cost: 3000, buildTime: 120, sight: 360, income: 8,
    builds: ['builder', 'recon_drone'],
    weapons: [{ name: 'Спаренный пулемёт', range: 200, damage: 9, reload: 0.5, projectile: 'bullet', projSpeed: 750, targets: GS, turret: true, barrel: 12 }],
  },
  extractor: {
    name: 'Экстрактор', desc: 'Добывает ресурс на месторождении: +6 кр./с',
    category: 'building', tier: 1, isBuilding: true, move: 'none', layer: 'ground',
    radius: 19, footprint: [2, 2], placement: 'pool',
    hp: 900, armor: 2, cost: 500, buildTime: 20, sight: 180, income: 6,
    upgradeTo: 'extractor_t2', upgradeCost: 800, upgradeTime: 25, weapons: [],
  },
  extractor_t2: {
    name: 'Экстрактор II', desc: 'Глубинная добыча: +12 кр./с, прочнее',
    category: 'building', tier: 2, isBuilding: true, move: 'none', layer: 'ground',
    radius: 19, footprint: [2, 2], placement: 'pool',
    hp: 1600, armor: 4, cost: 1300, buildTime: 45, sight: 200, income: 12,
    upgradeTo: 'extractor_t3', upgradeCost: 2600, upgradeTime: 60, weapons: [],
  },
  extractor_t3: {
    name: 'Экстрактор III', desc: 'Сверхглубокая добыча: +22 кр./с, укреплённый корпус',
    category: 'building', tier: 3, isBuilding: true, move: 'none', layer: 'ground',
    radius: 19, footprint: [2, 2], placement: 'pool', requires: ANY_T2,
    hp: 2600, armor: 7, cost: 3900, buildTime: 105, sight: 220, income: 22, weapons: [],
  },
  land_factory: {
    name: 'Танковый завод', desc: 'Выпускает строителей и наземную технику I уровня',
    category: 'building', tier: 1, isBuilding: true, move: 'none', layer: 'ground',
    radius: 36, footprint: [4, 3], placement: 'land',
    hp: 2600, armor: 4, cost: 900, buildTime: 35, sight: 260,
    builds: LAND_T1, upgradeTo: 'land_factory_t2', upgradeCost: 1400, upgradeTime: 40, weapons: [],
  },
  land_factory_t2: {
    name: 'Танковый завод II', desc: 'Тяжёлая наземная техника, всё из завода I уровня',
    category: 'building', tier: 2, isBuilding: true, move: 'none', layer: 'ground',
    radius: 36, footprint: [4, 3], placement: 'land', buildPower: 1.25,
    hp: 3800, armor: 6, cost: 2300, buildTime: 75, sight: 280,
    builds: [...LAND_T1, ...LAND_T2], weapons: [],
  },
  air_factory: {
    name: 'Авиазавод', desc: 'Вертолёты и самолёты I уровня',
    category: 'building', tier: 1, isBuilding: true, move: 'none', layer: 'ground',
    radius: 38, footprint: [4, 4], placement: 'land',
    hp: 2200, armor: 3, cost: 1100, buildTime: 40, sight: 300,
    builds: AIR_T1, upgradeTo: 'air_factory_t2', upgradeCost: 1600, upgradeTime: 45, weapons: [],
  },
  air_factory_t2: {
    name: 'Авиазавод II', desc: 'Бомбардировщики и тяжёлые вертолёты',
    category: 'building', tier: 2, isBuilding: true, move: 'none', layer: 'ground',
    radius: 38, footprint: [4, 4], placement: 'land', buildPower: 1.25,
    hp: 3300, armor: 5, cost: 2700, buildTime: 85, sight: 320,
    builds: [...AIR_T1, ...AIR_T2], weapons: [],
  },
  shipyard: {
    name: 'Верфь', desc: 'Строится на воде, спускает корабли I уровня',
    category: 'building', tier: 1, isBuilding: true, move: 'none', layer: 'sea',
    radius: 38, footprint: [4, 4], placement: 'water',
    hp: 2600, armor: 4, cost: 1000, buildTime: 38, sight: 320,
    builds: SEA_T1, upgradeTo: 'shipyard_t2', upgradeCost: 1600, upgradeTime: 45, weapons: [],
  },
  shipyard_t2: {
    name: 'Верфь II', desc: 'Крейсеры и линкоры',
    category: 'building', tier: 2, isBuilding: true, move: 'none', layer: 'sea',
    radius: 38, footprint: [4, 4], placement: 'water', buildPower: 1.25,
    hp: 3800, armor: 6, cost: 2600, buildTime: 85, sight: 340,
    builds: [...SEA_T1, ...SEA_T2], weapons: [],
  },
  exp_factory: {
    name: 'Экспериментальный цех', desc: 'Собирает сверхтяжёлую экспериментальную технику',
    category: 'building', tier: 3, isBuilding: true, move: 'none', layer: 'ground',
    radius: 48, footprint: [5, 5], placement: 'land', requires: ANY_T2,
    hp: 6000, armor: 8, cost: 4500, buildTime: 90, sight: 300,
    builds: ['exp_tank', 'exp_hover', 'exp_airship'], weapons: [],
  },
  turret_gun: {
    name: 'Пушечная турель', desc: 'Базовая оборона против наземных целей и кораблей',
    category: 'building', tier: 1, isBuilding: true, move: 'none', layer: 'ground',
    radius: 18, footprint: [2, 2], placement: 'land',
    hp: 1400, armor: 5, cost: 350, buildTime: 15, sight: 280, turretRate: 2.6,
    upgradeTo: 'turret_gun_t2', upgradeCost: 450, upgradeTime: 18,
    weapons: [{ name: 'Пушка 85 мм', range: 230, damage: 28, reload: 1.1, projectile: 'shell', projSpeed: 600, targets: GS, turret: true, barrel: 15 }],
  },
  turret_gun_t2: {
    name: 'Тяжёлая турель', desc: 'Спаренные орудия, высокая прочность',
    category: 'building', tier: 2, isBuilding: true, move: 'none', layer: 'ground',
    radius: 18, footprint: [2, 2], placement: 'land',
    hp: 2600, armor: 8, cost: 800, buildTime: 30, sight: 320, turretRate: 2.2,
    upgradeTo: 'turret_gun_t3', upgradeCost: 1600, upgradeTime: 40,
    weapons: [{ name: 'Спаренная пушка 120 мм', range: 270, damage: 46, reload: 1.0, projectile: 'shell', projSpeed: 650, targets: GS, turret: true, barrel: 18 }],
  },
  turret_gun_t3: {
    name: 'Крепостная турель', desc: 'Бронированный каземат со спаренным 152-мм орудием: бьёт далеко и с осколками',
    category: 'building', tier: 3, isBuilding: true, move: 'none', layer: 'ground',
    radius: 18, footprint: [2, 2], placement: 'land', requires: ANY_T2,
    hp: 4400, armor: 12, cost: 2400, buildTime: 70, sight: 360, turretRate: 2,
    weapons: [{ name: 'Спаренное орудие 152 мм', range: 320, damage: 78, reload: 1.05, projectile: 'shell', projSpeed: 700, splash: 16, targets: GS, turret: true, barrel: 20 }],
  },
  turret_aa: {
    name: 'Зенитная турель', desc: 'Скорострельная зенитка, бьёт только по авиации',
    category: 'building', tier: 1, isBuilding: true, move: 'none', layer: 'ground',
    radius: 18, footprint: [2, 2], placement: 'land',
    hp: 1100, armor: 3, cost: 400, buildTime: 16, sight: 360, turretRate: 4,
    upgradeTo: 'turret_aa_t2', upgradeCost: 650, upgradeTime: 22,
    weapons: [{ name: 'Зенитный автомат', range: 340, damage: 20, reload: 0.45, projectile: 'flak', projSpeed: 700, splash: 18, targets: AIRT, turret: true, barrel: 14 }],
  },
  turret_aa_t2: {
    name: 'Зенитный комплекс', desc: 'Спаренные автоматы и радар наведения: дальше и плотнее огонь',
    category: 'building', tier: 2, isBuilding: true, move: 'none', layer: 'ground',
    radius: 18, footprint: [2, 2], placement: 'land',
    hp: 1900, armor: 5, cost: 1050, buildTime: 30, sight: 420, turretRate: 4.5,
    upgradeTo: 'turret_aa_t3', upgradeCost: 1700, upgradeTime: 42,
    weapons: [{ name: 'Спаренный зенитный автомат', range: 400, damage: 30, reload: 0.4, projectile: 'flak', projSpeed: 760, splash: 20, targets: AIRT, turret: true, barrel: 15 }],
  },
  turret_aa_t3: {
    name: 'Зенитный ракетный комплекс', desc: 'Пусковая установка ЗУР большой дальности: сбивает даже тяжёлую авиацию',
    category: 'building', tier: 3, isBuilding: true, move: 'none', layer: 'ground',
    radius: 18, footprint: [2, 2], placement: 'land', requires: ANY_T2,
    hp: 3000, armor: 8, cost: 2750, buildTime: 70, sight: 520, turretRate: 4,
    weapons: [{ name: 'ЗУР большой дальности', range: 520, damage: 62, reload: 0.6, projectile: 'missile', projSpeed: 620, splash: 22, targets: AIRT, turret: true, barrel: 6 }],
  },
  turret_artillery: {
    name: 'Дальнобойная батарея', desc: 'Стационарная гаубица: разрушает базы издалека',
    category: 'building', tier: 2, isBuilding: true, move: 'none', layer: 'ground',
    radius: 28, footprint: [3, 3], placement: 'land', requires: ANY_T2,
    hp: 2000, armor: 5, cost: 1400, buildTime: 40, sight: 300, turretRate: 0.8,
    upgradeTo: 'turret_artillery_t3', upgradeCost: 2400, upgradeTime: 55,
    weapons: [{ name: 'Гаубица 203 мм', range: 820, minRange: 180, damage: 140, reload: 6, projectile: 'artillery', projSpeed: 300, splash: 50, targets: GS, turret: true, barrel: 26, spread: 30, bonus: { building: 1.4 } }],
  },
  turret_artillery_t3: {
    name: 'Сверхдальняя батарея', desc: 'Орудие 240 мм на усиленном лафете: накрывает базы через полкарты',
    category: 'building', tier: 3, isBuilding: true, move: 'none', layer: 'ground',
    radius: 28, footprint: [3, 3], placement: 'land', requires: ANY_T2,
    hp: 3400, armor: 8, cost: 3800, buildTime: 95, sight: 340, turretRate: 0.8,
    weapons: [{ name: 'Гаубица 240 мм', range: 1050, minRange: 200, damage: 210, reload: 6.5, projectile: 'artillery', projSpeed: 330, splash: 62, targets: GS, turret: true, barrel: 30, spread: 34, bonus: { building: 1.4 } }],
  },
  turret_naval: {
    name: 'Береговая батарея', desc: 'Плавучая оборона: пушка и торпеды против флота',
    category: 'building', tier: 1, isBuilding: true, move: 'none', layer: 'sea',
    radius: 18, footprint: [2, 2], placement: 'water',
    hp: 1800, armor: 5, cost: 600, buildTime: 22, sight: 320, detect: 250, turretRate: 2,
    upgradeTo: 'turret_naval_t2', upgradeCost: 900, upgradeTime: 28,
    weapons: [
      { name: 'Морское орудие', range: 300, damage: 34, reload: 1.4, projectile: 'shell', projSpeed: 620, targets: GS, turret: true, barrel: 16 },
      { name: 'Торпедный аппарат', range: 260, damage: 80, reload: 4, projectile: 'torpedo', projSpeed: 150, targets: ['sea', 'sub'] },
    ],
  },
  turret_naval_t2: {
    name: 'Морской форт', desc: 'Двухорудийная плавучая батарея с торпедами и гидролокатором',
    category: 'building', tier: 2, isBuilding: true, move: 'none', layer: 'sea',
    radius: 18, footprint: [2, 2], placement: 'water',
    hp: 3000, armor: 7, cost: 1500, buildTime: 40, sight: 360, detect: 300, turretRate: 2,
    upgradeTo: 'turret_naval_t3', upgradeCost: 2000, upgradeTime: 50,
    weapons: [
      { name: 'Спаренное морское орудие', range: 340, damage: 50, reload: 1.3, projectile: 'shell', projSpeed: 660, targets: GS, turret: true, barrel: 17 },
      { name: 'Торпедный аппарат', range: 300, damage: 110, reload: 3.6, projectile: 'torpedo', projSpeed: 160, targets: ['sea', 'sub'] },
    ],
  },
  turret_naval_t3: {
    name: 'Морская цитадель', desc: 'Плавучая крепость: главный калибр, торпеды и мощный сонар',
    category: 'building', tier: 3, isBuilding: true, move: 'none', layer: 'sea',
    radius: 18, footprint: [2, 2], placement: 'water', requires: ANY_T2,
    hp: 4800, armor: 11, cost: 3500, buildTime: 90, sight: 400, detect: 360, turretRate: 1.8,
    weapons: [
      { name: 'Главный калибр 180 мм', range: 400, damage: 82, reload: 1.4, projectile: 'shell', projSpeed: 700, splash: 14, targets: GS, turret: true, barrel: 19 },
      { name: 'Тяжёлые торпеды', range: 340, damage: 160, reload: 3.4, projectile: 'torpedo', projSpeed: 170, targets: ['sea', 'sub'] },
    ],
  },
  fabricator: {
    name: 'Синтезатор', desc: 'Дорогой генератор кредитов: +16 кр./с без месторождения',
    category: 'building', tier: 2, isBuilding: true, move: 'none', layer: 'ground',
    radius: 28, footprint: [3, 3], placement: 'land', requires: ANY_T2,
    hp: 1500, armor: 3, cost: 3200, buildTime: 60, sight: 200, income: 16, weapons: [],
  },
  repair_bay: {
    name: 'Ремонтная станция', desc: 'Чинит свою технику поблизости',
    category: 'building', tier: 1, isBuilding: true, move: 'none', layer: 'ground',
    radius: 28, footprint: [3, 3], placement: 'land',
    hp: 1500, armor: 4, cost: 700, buildTime: 25, sight: 240, repairRate: 30, repairRadius: 110, weapons: [],
  },
  radar: {
    name: 'Радар', desc: 'Большой обзор и обнаружение подлодок',
    category: 'building', tier: 1, isBuilding: true, move: 'none', layer: 'ground',
    radius: 18, footprint: [2, 2], placement: 'land',
    hp: 700, armor: 1, cost: 450, buildTime: 18, sight: 900, detect: 420, weapons: [],
  },
  nuke_silo: {
    name: 'Ядерная шахта', desc: 'Стратегическое оружие: до 2 ракет в шахте, удар в любую точку карты уничтожает всё в большом радиусе',
    category: 'building', tier: 3, isBuilding: true, move: 'none', layer: 'ground',
    radius: 38, footprint: [4, 4], placement: 'land', requires: ['exp_factory'],
    hp: 5500, armor: 9, cost: 12000, buildTime: 180, sight: 260,
    builds: ['nuke_missile'], ammoCap: 2, launcher: 'nuke', weapons: [],
  },
  antinuke: {
    name: 'Шахта ПРО', desc: 'Противоракетная оборона: до 10 перехватчиков, автоматически сбивает вражеские ядерные ракеты на подлёте',
    category: 'building', tier: 2, isBuilding: true, move: 'none', layer: 'ground',
    radius: 28, footprint: [3, 3], placement: 'land', requires: ANY_T2,
    hp: 3200, armor: 7, cost: 3000, buildTime: 75, sight: 380,
    builds: ['antinuke_missile'], ammoCap: 10, launcher: 'antinuke', interceptRange: 1400, weapons: [],
  },

  // ===================== НАЗЕМНЫЕ =====================
  builder: {
    name: 'Строитель', desc: 'Строит и ремонтирует здания',
    category: 'land', tier: 1, move: 'land', layer: 'ground', radius: 10,
    hp: 320, armor: 1, cost: 250, buildTime: 10, sight: 220, speed: 42, turnRate: 3.5, accel: 80,
    canBuild: true, buildRate: 1, buildRange: 40, repairRate: 12, constructs: ALL_BUILDINGS, weapons: [],
  },
  scout_buggy: {
    name: 'Разведывательный багги', desc: 'Очень быстрый разведчик с пулемётом',
    category: 'land', tier: 1, move: 'land', layer: 'ground', radius: 8,
    hp: 150, armor: 0, cost: 120, buildTime: 6, sight: 360, speed: 100, turnRate: 5, accel: 220,
    weapons: [{ name: 'Пулемёт', range: 150, damage: 5, reload: 0.3, projectile: 'bullet', projSpeed: 800, targets: GS, turret: true, barrel: 7 }],
  },
  light_tank: {
    name: 'Лёгкий танк', desc: 'Основная ударная сила раннего этапа',
    category: 'land', tier: 1, move: 'land', layer: 'ground', radius: 11,
    hp: 270, armor: 2, cost: 250, buildTime: 12, sight: 270, speed: 46, turnRate: 2.8, accel: 90, turretRate: 3,
    weapons: [{ name: 'Пушка 76 мм', range: 190, damage: 24, reload: 1.3, projectile: 'shell', projSpeed: 560, targets: GS, turret: true, barrel: 14 }],
  },
  artillery: {
    name: 'Самоходная гаубица', desc: 'Дальний навесной огонь по площадям и зданиям',
    category: 'land', tier: 1, move: 'land', layer: 'ground', radius: 12,
    hp: 190, armor: 1, cost: 450, buildTime: 18, sight: 260, speed: 32, turnRate: 2, accel: 50, turretRate: 1.4,
    weapons: [{ name: 'Гаубица 155 мм', range: 560, minRange: 130, damage: 75, reload: 4.2, projectile: 'artillery', projSpeed: 260, splash: 38, targets: GS, turret: true, barrel: 20, spread: 22, bonus: { building: 1.5 } }],
  },
  aa_vehicle: {
    name: 'Зенитная установка', desc: 'Мобильная ПВО: сбивает вертолёты и самолёты',
    category: 'land', tier: 1, move: 'land', layer: 'ground', radius: 11,
    hp: 240, armor: 1, cost: 320, buildTime: 13, sight: 330, speed: 48, turnRate: 2.8, accel: 90, turretRate: 4,
    weapons: [{ name: 'Счетверённая зенитка', range: 340, damage: 15, reload: 0.35, projectile: 'flak', projSpeed: 720, splash: 14, targets: AIRT, turret: true, barrel: 12 }],
  },
  hover_tank: {
    name: 'Ховер-танк', desc: 'Быстрый амфибийный танк на воздушной подушке, слабая броня',
    category: 'land', tier: 1, move: 'hover', layer: 'ground', radius: 11,
    hp: 200, armor: 0, cost: 300, buildTime: 12, sight: 280, speed: 72, turnRate: 3.2, accel: 110, turretRate: 3.5,
    weapons: [{ name: 'Пушка 40 мм', range: 180, damage: 18, reload: 1.0, projectile: 'shell', projSpeed: 560, targets: GS, turret: true, barrel: 12 }],
  },
  heavy_tank: {
    name: 'Тяжёлый танк', desc: 'Медленный, но очень прочный танк прорыва',
    category: 'land', tier: 2, move: 'land', layer: 'ground', radius: 15,
    hp: 950, armor: 6, cost: 750, buildTime: 26, sight: 290, speed: 30, turnRate: 1.6, accel: 45, turretRate: 1.8,
    weapons: [{ name: 'Пушка 125 мм', range: 220, damage: 60, reload: 1.8, projectile: 'shell', projSpeed: 620, targets: GS, turret: true, barrel: 20 }],
  },
  mlrs: {
    name: 'РСЗО', desc: 'Реактивный залп по площадям с большой дистанции',
    category: 'land', tier: 2, move: 'land', layer: 'ground', radius: 13,
    hp: 320, armor: 1, cost: 850, buildTime: 26, sight: 280, speed: 36, turnRate: 2, accel: 60, turretRate: 1.5,
    weapons: [{ name: 'Пакет НУРС', range: 640, minRange: 160, damage: 38, count: 6, reload: 8, projectile: 'missile', ballistic: true, projSpeed: 330, splash: 30, spread: 45, targets: GS, turret: true, barrel: 10, bonus: { building: 1.3 } }],
  },
  heavy_hover: {
    name: 'Тяжёлый ховер', desc: 'Амфибия с лазерной пушкой, быстрый рейдер',
    category: 'land', tier: 2, move: 'hover', layer: 'ground', radius: 14,
    hp: 520, armor: 3, cost: 650, buildTime: 22, sight: 300, speed: 60, turnRate: 2.6, accel: 90, turretRate: 3,
    weapons: [{ name: 'Боевой лазер', range: 220, damage: 26, reload: 0.9, projectile: 'laser', projSpeed: 0, targets: GS, turret: true, barrel: 14 }],
  },
  combat_engineer: {
    name: 'Боевой инженер', desc: 'Бронированный строитель: быстрее строит, чинит технику, отстреливается',
    category: 'land', tier: 2, move: 'land', layer: 'ground', radius: 12,
    hp: 480, armor: 3, cost: 550, buildTime: 18, sight: 260, speed: 40, turnRate: 3, accel: 70,
    canBuild: true, buildRate: 1.8, buildRange: 50, repairRate: 22, constructs: ALL_BUILDINGS,
    weapons: [{ name: 'Крупнокалиберный пулемёт', range: 170, damage: 8, reload: 0.4, projectile: 'bullet', projSpeed: 800, targets: GS, turret: true, barrel: 9 }],
  },
  apc: {
    name: 'БТР', desc: 'Бронетранспортёр: перевозит до 6 наземных юнитов',
    category: 'land', tier: 2, move: 'land', layer: 'ground', radius: 13,
    hp: 520, armor: 4, cost: 420, buildTime: 16, sight: 260, speed: 55, turnRate: 3, accel: 100,
    transport: { capacity: 6, accepts: ['land', 'hover'] },
    weapons: [{ name: 'Пулемёт', range: 160, damage: 6, reload: 0.35, projectile: 'bullet', projSpeed: 800, targets: GS, turret: true, barrel: 8 }],
  },

  // ===================== АВИАЦИЯ =====================
  air_scout: {
    name: 'Самолёт-разведчик', desc: 'Скоростная воздушная разведка без вооружения',
    category: 'air', tier: 1, move: 'air', layer: 'air', air: 'plane', radius: 11,
    hp: 110, armor: 0, cost: 180, buildTime: 10, sight: 420, speed: 190, turnRate: 2.6, accel: 200, weapons: [],
  },
  recon_drone: {
    name: 'Дрон-разведчик', desc: 'Беспилотник со стабилизированной оптикой: очень большой обзор, замечает подлодки, без оружия',
    category: 'air', tier: 1, move: 'air', layer: 'air', air: 'heli', radius: 9,
    hp: 80, armor: 0, cost: 160, buildTime: 9, sight: 640, detect: 180, speed: 115, turnRate: 4.5, accel: 180, weapons: [],
  },
  gunship: {
    name: 'Ударный вертолёт', desc: 'Ракеты по наземным целям и кораблям',
    category: 'air', tier: 1, move: 'air', layer: 'air', air: 'heli', radius: 14,
    hp: 340, armor: 1, cost: 450, buildTime: 18, sight: 300, speed: 85, turnRate: 3, accel: 120,
    weapons: [{ name: 'Блок НАР', range: 210, damage: 20, reload: 0.9, projectile: 'missile', projSpeed: 420, targets: GS, arc: 0.5, barrel: 10 }],
  },
  interceptor: {
    name: 'Перехватчик', desc: 'Истребитель: уничтожает только воздушные цели',
    category: 'air', tier: 1, move: 'air', layer: 'air', air: 'plane', radius: 12,
    hp: 260, armor: 1, cost: 380, buildTime: 16, sight: 360, speed: 230, turnRate: 2.4, accel: 260,
    weapons: [{ name: 'Ракеты «воздух-воздух»', range: 280, damage: 55, reload: 1.6, projectile: 'missile', projSpeed: 520, targets: AIRT, arc: 0.6, barrel: 8 }],
  },
  air_transport: {
    name: 'Транспортный вертолёт', desc: 'Перебрасывает до 4 наземных юнитов по воздуху',
    category: 'air', tier: 1, move: 'air', layer: 'air', air: 'heli', radius: 18,
    hp: 480, armor: 2, cost: 380, buildTime: 16, sight: 260, speed: 90, turnRate: 2.4, accel: 110,
    transport: { capacity: 4, accepts: ['land', 'hover'] }, weapons: [],
  },
  bomber: {
    name: 'Бомбардировщик', desc: 'Ковровое бомбометание по наземным целям при пролёте',
    category: 'air', tier: 2, move: 'air', layer: 'air', air: 'plane', radius: 20,
    hp: 650, armor: 3, cost: 950, buildTime: 30, sight: 320, speed: 140, turnRate: 1.4, accel: 140,
    weapons: [{ name: 'Авиабомбы', range: 36, damage: 90, reload: 0.22, projectile: 'bomb', projSpeed: 0, splash: 42, arc: 3.2, targets: GS, bonus: { building: 1.3 } }],
  },
  heavy_gunship: {
    name: 'Тяжёлый ударный вертолёт', desc: 'Бронированный вертолёт с пушкой и ПТУР',
    category: 'air', tier: 2, move: 'air', layer: 'air', air: 'heli', radius: 18,
    hp: 950, armor: 4, cost: 1050, buildTime: 32, sight: 320, speed: 70, turnRate: 2.2, accel: 90, turretRate: 4,
    weapons: [
      { name: 'Автопушка 30 мм', range: 220, damage: 13, reload: 0.25, projectile: 'bullet', projSpeed: 800, targets: GS, turret: true, barrel: 8, offset: [10, 0] },
      { name: 'ПТУР', range: 270, damage: 48, reload: 2.4, projectile: 'missile', projSpeed: 450, targets: GS, arc: 0.6, barrel: 6 },
    ],
  },

  // ===================== ФЛОТ =====================
  amph_builder: {
    name: 'Строитель-амфибия', desc: 'Строит здания на воде и на суше',
    category: 'sea', tier: 1, move: 'hover', layer: 'ground', radius: 12,
    hp: 380, armor: 1, cost: 350, buildTime: 14, sight: 240, speed: 42, turnRate: 3, accel: 70,
    canBuild: true, buildRate: 1, buildRange: 45, repairRate: 12, constructs: ALL_BUILDINGS, weapons: [],
  },
  gunboat: {
    name: 'Патрульный катер', desc: 'Быстрый лёгкий катер с автопушкой',
    category: 'sea', tier: 1, move: 'sea', layer: 'sea', radius: 13,
    hp: 420, armor: 1, cost: 280, buildTime: 12, sight: 300, speed: 75, turnRate: 2.4, accel: 70, turretRate: 3.5,
    weapons: [{ name: 'Автопушка 40 мм', range: 200, damage: 12, reload: 0.45, projectile: 'bullet', projSpeed: 750, targets: GS, turret: true, barrel: 9, offset: [5, 0] }],
  },
  frigate: {
    name: 'Фрегат', desc: 'Универсальный корабль: орудие, ЗРК и гидролокатор',
    category: 'sea', tier: 1, move: 'sea', layer: 'sea', radius: 22,
    hp: 1100, armor: 3, cost: 650, buildTime: 24, sight: 360, detect: 260, speed: 50, turnRate: 1.4, accel: 40, turretRate: 2,
    weapons: [
      { name: 'Корабельное орудие', range: 280, damage: 35, reload: 1.6, projectile: 'shell', projSpeed: 620, targets: GS, turret: true, barrel: 13, offset: [12, 0] },
      { name: 'ЗРК', range: 320, damage: 28, reload: 1.5, projectile: 'missile', projSpeed: 520, targets: AIRT, turret: true, barrel: 3, offset: [-10, 0] },
    ],
  },
  submarine: {
    name: 'Подводная лодка', desc: 'Скрытно топит корабли и подлодки торпедами',
    category: 'sea', tier: 1, move: 'sea', layer: 'sub', radius: 16, stealth: true,
    hp: 650, armor: 2, cost: 600, buildTime: 22, sight: 300, detect: 200, speed: 48, turnRate: 1.6, accel: 40,
    weapons: [{ name: 'Торпеды', range: 260, damage: 110, reload: 3.5, projectile: 'torpedo', projSpeed: 160, targets: ['sea', 'sub'], arc: 3.2, barrel: 14 }],
  },
  sea_transport: {
    name: 'Десантный корабль', desc: 'Перевозит до 8 наземных юнитов по воде',
    category: 'sea', tier: 1, move: 'sea', layer: 'sea', radius: 22,
    hp: 900, armor: 3, cost: 420, buildTime: 16, sight: 260, speed: 55, turnRate: 1.6, accel: 45,
    transport: { capacity: 8, accepts: ['land', 'hover'] }, weapons: [],
  },
  missile_cruiser: {
    name: 'Ракетный крейсер', desc: 'Мощная ПВО флота и крылатые ракеты по берегу',
    category: 'sea', tier: 2, move: 'sea', layer: 'sea', radius: 30,
    hp: 2200, armor: 6, cost: 1500, buildTime: 40, sight: 420, detect: 300, speed: 40, turnRate: 1.0, accel: 30, turretRate: 2.5,
    weapons: [
      { name: 'ЗРК большой дальности', range: 380, damage: 34, reload: 1.1, projectile: 'missile', projSpeed: 560, targets: AIRT, turret: true, barrel: 3, offset: [14, 0] },
      { name: 'Крылатые ракеты', range: 700, minRange: 150, damage: 120, reload: 6, projectile: 'missile', ballistic: true, projSpeed: 340, splash: 40, spread: 20, targets: GS, turret: true, barrel: 3, offset: [-12, 0], bonus: { building: 1.3 } },
    ],
  },
  battleship: {
    name: 'Линкор', desc: 'Плавучая крепость с дальнобойным главным калибром',
    category: 'sea', tier: 2, move: 'sea', layer: 'sea', radius: 38,
    hp: 4000, armor: 10, cost: 2400, buildTime: 55, sight: 380, speed: 32, turnRate: 0.8, accel: 25, turretRate: 1.2,
    weapons: [
      { name: 'Главный калибр (носовая башня)', range: 620, minRange: 100, damage: 110, reload: 4.5, projectile: 'artillery', projSpeed: 330, splash: 40, spread: 25, targets: GS, turret: true, barrel: 22, offset: [20, 0] },
      { name: 'Главный калибр (кормовая башня)', range: 620, minRange: 100, damage: 110, reload: 4.5, projectile: 'artillery', projSpeed: 330, splash: 40, spread: 25, targets: GS, turret: true, barrel: 22, offset: [-20, 0] },
      { name: 'Зенитные автоматы', range: 260, damage: 14, reload: 0.4, projectile: 'flak', projSpeed: 700, splash: 12, targets: AIRT, turret: true, barrel: 6, offset: [0, 0] },
    ],
  },

  // ===================== СТРАТЕГИЧЕСКИЕ РАКЕТЫ (боеприпасы шахт) =====================
  nuke_missile: {
    name: 'Ядерная ракета', desc: 'Межконтинентальная ракета: летит в любую точку карты, колоссальный урон по площади',
    category: 'ammo', tier: 3, isAmmo: true, move: 'none', layer: 'ground', radius: 8,
    hp: 1, cost: 6000, buildTime: 150, sight: 1, weapons: [],
  },
  antinuke_missile: {
    name: 'Ракета-перехватчик', desc: 'Сбивает вражескую ядерную ракету в полёте; пуск автоматический',
    category: 'ammo', tier: 2, isAmmo: true, move: 'none', layer: 'ground', radius: 6,
    hp: 1, cost: 1500, buildTime: 38, sight: 1, weapons: [],
  },

  // ===================== ЭКСПЕРИМЕНТАЛЬНЫЕ =====================
  exp_tank: {
    name: 'Сверхтяжёлый танк', desc: 'Экспериментальный гигант: две пушки и зенитные ракеты',
    category: 'experimental', tier: 3, move: 'land', layer: 'ground', radius: 30,
    hp: 10000, armor: 14, cost: 6000, buildTime: 120, sight: 340, speed: 22, turnRate: 0.9, accel: 20, turretRate: 1.2,
    weapons: [
      { name: 'Спаренная пушка 180 мм', range: 300, damage: 160, reload: 2.2, projectile: 'shell', projSpeed: 650, splash: 20, targets: GS, turret: true, barrel: 30, offset: [4, 0] },
      { name: 'Зенитные ракеты', range: 300, damage: 40, reload: 1.2, projectile: 'missile', projSpeed: 520, targets: AIRT, turret: true, barrel: 4, offset: [-18, 0] },
    ],
  },
  exp_hover: {
    name: 'Ховер-крепость', desc: 'Экспериментальная амфибия с батареей лазеров',
    category: 'experimental', tier: 3, move: 'hover', layer: 'ground', radius: 32,
    hp: 6500, armor: 10, cost: 5200, buildTime: 110, sight: 340, speed: 38, turnRate: 1.0, accel: 30, turretRate: 2,
    weapons: [
      { name: 'Тяжёлый лазер (левый)', range: 280, damage: 55, reload: 1.1, projectile: 'laser', projSpeed: 0, targets: GS, turret: true, barrel: 14, offset: [8, -14] },
      { name: 'Тяжёлый лазер (правый)', range: 280, damage: 55, reload: 1.1, projectile: 'laser', projSpeed: 0, targets: GS, turret: true, barrel: 14, offset: [8, 14] },
      { name: 'ЗРК', range: 300, damage: 30, reload: 1.0, projectile: 'missile', projSpeed: 520, targets: AIRT, turret: true, barrel: 3, offset: [-16, 0] },
    ],
  },
  exp_airship: {
    name: 'Летающая крепость', desc: 'Экспериментальный дирижабль-бомбардировщик с зенитками',
    category: 'experimental', tier: 3, move: 'air', layer: 'air', air: 'heli', radius: 40,
    hp: 8000, armor: 10, cost: 7500, buildTime: 130, sight: 380, speed: 24, turnRate: 0.7, accel: 20, turretRate: 2,
    weapons: [
      { name: 'Бомбовые кассеты', range: 120, damage: 70, count: 3, reload: 1.6, projectile: 'artillery', projSpeed: 200, splash: 34, spread: 30, targets: GS, turret: true, barrel: 2, offset: [0, 0], bonus: { building: 1.3 } },
      { name: 'Зенитная батарея', range: 280, damage: 18, reload: 0.4, projectile: 'flak', projSpeed: 700, splash: 14, targets: AIRT, turret: true, barrel: 8, offset: [24, 0] },
    ],
  },
};

// ---- Финализация: ключи, спрайты, вычисляемые поля ----
const LAYER_BIT = { sub: 1, sea: 2, ground: 4, air: 8 };
for (const [key, d] of Object.entries(UNITS)) {
  d.key = key;
  d.sprite = d.sprite || key;
  d.weapons = d.weapons || [];
  d.armor = d.armor || 0;
  d.speed = d.speed || 0;
  d.turnRate = d.turnRate || 0;
  d.accel = d.accel || d.speed * 2;
  d.tier = d.tier || 1;
  if (d.isBuilding) { d.footprint = d.footprint || [2, 2]; d.placement = d.placement || 'land'; }
  if (d.canBuild) d.buildRange = d.buildRange || 40;
  let mask = 0, maxR = 0;
  for (const w of d.weapons) {
    w._mask = 0;
    for (const t of w.targets || []) w._mask |= LAYER_BIT[t] || 0;
    mask |= w._mask;
    maxR = Math.max(maxR, w.range);
    w.minRange = w.minRange || 0;
    w.splash = w.splash || 0;
    w.count = w.count || 1;
  }
  d._mask = mask;
  d._maxRange = maxR;
  d._air = d.move === 'air';
  d._plane = d._air && d.air === 'plane';
  d._layerBit = LAYER_BIT[d.layer] || 4;
  d._mass = (d.radius || 10) * (d.radius || 10);
}

export const UNIT_KEYS = Object.keys(UNITS);
export const BUILDING_KEYS = UNIT_KEYS.filter((k) => UNITS[k].isBuilding);
export const LAYER_BITS = LAYER_BIT;
