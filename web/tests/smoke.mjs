// Headless-проверка: игра создаётся и тикает в Node без DOM.
import { Game } from '../js/core/game.js';
const g = new Game({ mapId: process.argv[2] || undefined, seed: 42, players: [{ name: 'A', ai: 'normal' }, { name: 'B', ai: 'normal' }] });
const ticks = +(process.argv[3] || 300);
for (let i = 0; i < ticks && !g.over; i++) g.step();
const byOwner = {};
for (const e of g.list) { byOwner[e.owner] ??= {}; byOwner[e.owner][e.type] = (byOwner[e.owner][e.type] || 0) + 1; }
console.log(JSON.stringify({ map: g.map.id, time: g.time.toFixed(1), over: g.over, winner: g.winnerTeam, credits: g.players.map(p => Math.round(p.credits)), units: byOwner }, null, 1));
