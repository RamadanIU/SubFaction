// Экономика: доход ЦК, экстракторов, синтезаторов каждый тик; player.income — текущий суммарный доход.
const _inc = [];

export function updateEconomy(game, dt) {
  const players = game.players;
  for (let i = 0; i < players.length; i++) _inc[i] = 0;
  for (const e of game.list) {
    if (e.dead) continue;
    const inc = e.def.income;
    if (!inc || e.built < 1) continue;
    if (!players[e.owner]) continue;
    _inc[e.owner] += inc;
  }
  for (let i = 0; i < players.length; i++) {
    const p = players[i];
    if (p.defeated) { p.income = 0; continue; }
    const bonus = p.incomeMult ?? 1; // ИИ на высокой сложности может выставить множитель
    p.income = _inc[i] * bonus;
    if (p.income > 0) game.earn(i, p.income * dt);
  }
}
