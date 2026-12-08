// Общие константы. Владелец: ядро (координатор). Менять только по согласованию.

export const TILE = 20;                 // размер клетки в пикселях мира
export const TICK_RATE = 30;            // тиков симуляции в секунду
export const DT = 1 / TICK_RATE;        // длительность тика, с

// Типы клеток местности
export const T = Object.freeze({
  DEEP: 0,     // глубокая вода: корабли, ховеры, авиация
  SHALLOW: 1,  // мелководье: суша, ховеры, корабли, авиация
  SAND: 2,     // песок/пляж
  GRASS: 3,    // трава
  DIRT: 4,     // земля/грунт
  ROCK: 5,     // скалы/обрывы: только авиация
});

// Классы передвижения
export const MOVE = Object.freeze({
  LAND: 'land',
  HOVER: 'hover',
  SEA: 'sea',
  AIR: 'air',
  NONE: 'none',   // здания
});

// Слои (для целей оружия и порядка отрисовки)
export const LAYER = Object.freeze({
  SUB: 'sub',       // подводные
  SEA: 'sea',       // надводные
  GROUND: 'ground', // наземные, ховеры, здания
  AIR: 'air',
});

// Проходимость: PASS[moveClass][tileType] -> bool
export const PASS = Object.freeze({
  land:  [false, true,  true, true, true, false],
  hover: [true,  true,  true, true, true, false],
  sea:   [true,  true,  false, false, false, false],
  air:   [true,  true,  true, true, true, true],
  none:  [false, false, false, false, false, false],
});

// Цвета команд (основной, тёмный оттенок)
export const TEAM_COLORS = [
  { main: '#3b82f6', dark: '#1e3a8a', name: 'Синие' },
  { main: '#ef4444', dark: '#7f1d1d', name: 'Красные' },
  { main: '#22c55e', dark: '#14532d', name: 'Зелёные' },
  { main: '#eab308', dark: '#713f12', name: 'Жёлтые' },
  { main: '#a855f7', dark: '#4c1d95', name: 'Фиолетовые' },
  { main: '#f97316', dark: '#7c2d12', name: 'Оранжевые' },
  { main: '#06b6d4', dark: '#164e63', name: 'Бирюзовые' },
  { main: '#ec4899', dark: '#831843', name: 'Розовые' },
];

export const DEFAULTS = Object.freeze({
  startCredits: 4000,
  unitCap: 250,
  fog: true,
  victory: 'buildings', // 'buildings' — проигрыш, когда нет зданий и строителей; 'hq' — когда нет командных центров
});
