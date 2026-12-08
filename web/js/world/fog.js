// ЗАГЛУШКА — заменяет агент «Мир». См. CONTRACT.md, раздел Fog.
export class Fog {
  constructor(map, teams) { this.map = map; this.teams = teams; }
  update(game) {}
  isVisible(team, x, y) { return true; }
  isExplored(team, x, y) { return true; }
}
