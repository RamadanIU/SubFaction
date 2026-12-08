// ЗАГЛУШКА — заменяет агент «Мир». См. CONTRACT.md, раздел Pathfinder.
export class Pathfinder {
  constructor(map) { this.map = map; }
  findPath(move, sx, sy, tx, ty) { return [{ x: tx, y: ty }]; }
  reachable(move, ax, ay, bx, by) { return true; }
  nearestPassable(move, x, y) { return { x, y }; }
  onMapChanged(tx, ty, w, h) {}
}
