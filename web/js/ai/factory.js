// Фабрика ИИ: по уровню сложности выбирает контроллер. Владелец: «ИИ». Без DOM.
// 'invincible' («Непобедимый») — отдельный контроллер с собственной стратегией, тактикой и микроконтролем;
// 'bot' — пользовательский бот (js/bots/, документация BOT_API.md);
// остальные уровни — общий AIController с профилем из profiles.js.
import { AIController } from './ai.js';
import { InvincibleAI } from './invincible/controller.js';
import { BotController } from '../bots/runner.js';

/** cfg — запись игрока из конфигурации Game (для 'bot': cfg.bot = {name, code, interval?}). */
export function createAI(game, playerId, difficulty, cfg = null) {
  if (difficulty === 'invincible') return new InvincibleAI(game, playerId);
  if (difficulty === 'bot') return new BotController(game, playerId, cfg?.bot || {});
  return new AIController(game, playerId, difficulty);
}
