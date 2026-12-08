// ЗАГЛУШКА — заменяет агент «Интерфейс». Точка входа: меню -> игра.
import { Game } from './core/game.js';
import { Camera } from './render/camera.js';
import { Renderer } from './render/renderer.js';
import { DT } from './core/constants.js';
const canvas = document.getElementById('game');
const game = new Game({ mapId: 'stub', players: [{ name: 'Вы' }, { name: 'ИИ', ai: 'normal' }] });
const camera = new Camera();
const renderer = new Renderer(canvas, game, camera);
function resize() { camera.dpr = devicePixelRatio || 1; camera.viewW = innerWidth; camera.viewH = innerHeight; canvas.width = innerWidth * camera.dpr; canvas.height = innerHeight * camera.dpr; }
addEventListener('resize', resize); resize();
camera.centerOn(game.players[0].start.x, game.players[0].start.y);
let last = performance.now(), acc = 0;
function frame(t) { acc += Math.min(0.25, (t - last) / 1000); last = t; while (acc >= DT) { game.step(); acc -= DT; } renderer.render(); requestAnimationFrame(frame); }
requestAnimationFrame(frame);
window.__game = game;
