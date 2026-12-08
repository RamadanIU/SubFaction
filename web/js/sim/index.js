// ЗАГЛУШКА — заменяет агент «Юниты и бой». См. CONTRACT.md, раздел Симуляция.
export function initSim(game) {}
export function initEntity(game, e, opts) {}
export function setupStart(game) {
  for (const p of game.players) {
    game.spawn('hq', p.id, p.start.x, p.start.y);
    game.spawn('builder', p.id, p.start.x + 60, p.start.y + 40);
  }
}
export function updateSim(game, dt) {}
export function handleCommand(game, playerId, cmd) { return false; }
