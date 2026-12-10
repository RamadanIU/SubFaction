// Фабрика ИИ: по уровню сложности выбирает контроллер. Владелец: «ИИ». Без DOM.
// 'invincible' («Непобедимый») — отдельный контроллер с собственной стратегией, тактикой и микроконтролем;
// остальные уровни — общий AIController с профилем из profiles.js.
import { AIController } from './ai.js';
import { InvincibleAI } from './invincible/controller.js';

export function createAI(game, playerId, difficulty) {
  if (difficulty === 'invincible') return new InvincibleAI(game, playerId);
  return new AIController(game, playerId, difficulty);
}
