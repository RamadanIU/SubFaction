// ЗАГЛУШКА — заменяет агент «Мир». Контракт: createMap(mapId, seed, playerCount) -> GameMap; MAP_LIST.
import { GameMap } from './map.js';
import { T } from '../core/constants.js';
export const MAP_LIST = [{ id: 'stub', name: 'Заглушка', desc: 'Плоская карта', players: 2, size: 'S' }];
export function createMap(mapId, seed, playerCount) {
  const w = 80, h = 80, tiles = new Uint8Array(w * h).fill(T.GRASS);
  for (let y = 30; y < 50; y++) for (let x = 0; x < w; x++) tiles[y * w + x] = (y > 34 && y < 45) ? T.DEEP : T.SHALLOW;
  for (let x = 36; x < 44; x++) for (let y = 30; y < 50; y++) tiles[y * w + x] = T.DIRT;
  return new GameMap({ id: 'stub', name: 'Заглушка', w, h, tiles,
    starts: [{ x: 200, y: 200 }, { x: 1400, y: 1400 }],
    pools: [{ x: 300, y: 200 }, { x: 200, y: 320 }, { x: 1300, y: 1400 }, { x: 1400, y: 1280 }, { x: 800, y: 300 }, { x: 800, y: 1300 }] });
}
