// ЗАГЛУШКА — заменяет агент «Юниты и бой». См. CONTRACT.md, раздел Рендер.
export function preloadSprites(game) {}
export function drawEntity(ctx, e, game) {
  ctx.fillStyle = game.players[e.owner]?.color.main || '#888';
  const r = e.def.radius || 8;
  if (e.def.isBuilding) ctx.fillRect(e.x - r, e.y - r, r * 2, r * 2);
  else { ctx.beginPath(); ctx.arc(e.x, e.y, r, 0, Math.PI * 2); ctx.fill(); }
}
export function drawProjectiles(ctx, game) {}
export function drawEffects(ctx, game) {}
export function getIcon(type, colorIndex = 0, size = 64) { const c = document.createElement('canvas'); c.width = c.height = size; return c; }
