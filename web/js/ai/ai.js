// ЗАГЛУШКА — заменяет агент «ИИ». См. CONTRACT.md, раздел ИИ.
export class AIController {
  constructor(game, playerId, difficulty) { this.game = game; this.playerId = playerId; this.difficulty = difficulty; }
  update(dt) {}
}
