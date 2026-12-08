// ЗАГЛУШКА — заменяет агент «Юниты и бой». Схема определения — CONTRACT.md, раздел UnitDef.
export const UNITS = {
  hq: { key: 'hq', name: 'Командный центр', isBuilding: true, isHQ: true, move: 'none', layer: 'ground', radius: 30, footprint: [3, 3], hp: 4000, cost: 0, buildTime: 60, sight: 300, builds: ['builder'], income: 10, weapons: [] },
  builder: { key: 'builder', name: 'Строитель', move: 'land', layer: 'ground', radius: 9, hp: 300, cost: 300, buildTime: 8, sight: 200, speed: 40, turnRate: 4, canBuild: true, buildRate: 1, constructs: ['hq'], weapons: [] },
};
