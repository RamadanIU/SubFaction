// Оценочная сила фракций для полосы в стратегическом обзоре. Без DOM — работает и в Node (тесты).
//
// Сила игрока = стоимость зданий + стоимость армии + деньги в запасе + текущий доход × 10.
//   • здание: def.cost × готовность (built 0..1) + уже вложенное в улучшение (upgrading.paid);
//     cost у улучшенных зданий уже включает стоимость улучшения (extractor_t2 = 500 + 800);
//   • ракеты в шахтах (боеприпасы) считаются по своей стоимости;
//   • армия — все подвижные юниты игрока (включая строителей и юнитов в транспорте);
//   • выбывший игрок (defeated) не учитывается вовсе: ни денег, ни дохода — он исчезает с полосы.
import { UNITS } from '../data/units.js';

export const INCOME_WEIGHT = 10;
const AMMO_OF = { nuke: 'nuke_missile', antinuke: 'antinuke_missile' };

/**
 * @returns {{ total: number, list: Array<{ id, name, color, team, buildings, army, credits, income, value, share }> }}
 *   list — только живые фракции, в порядке id; share — доля 0..1 от суммы.
 */
export function factionPower(game) {
  const players = game.players || [];
  const acc = players.map(() => ({ buildings: 0, army: 0 }));
  for (const e of game.list) {
    if (e.dead) continue;
    const a = acc[e.owner];
    const d = e.def;
    if (!a || !d) continue;
    if (d.isBuilding) {
      const built = e.built == null ? 1 : Math.max(0, Math.min(1, e.built));
      let v = (d.cost || 0) * built + (e.upgrading?.paid || 0);
      const ammo = AMMO_OF[d.launcher];
      if (ammo && e.ammo > 0) v += e.ammo * (UNITS[ammo]?.cost || 0);
      a.buildings += v;
    } else if (!d.isAmmo) {
      a.army += d.cost || 0;
    }
  }
  const list = [];
  let total = 0;
  for (const p of players) {
    if (!p || p.defeated) continue;
    const a = acc[p.id];
    const credits = Math.max(0, p.credits || 0);
    const income = Math.max(0, p.income || 0);
    const value = a.buildings + a.army + credits + income * INCOME_WEIGHT;
    if (!(value > 0)) continue;
    total += value;
    list.push({
      id: p.id, name: p.name, color: p.color?.main || '#888', team: p.team,
      buildings: a.buildings, army: a.army, credits, income, value, share: 0,
    });
  }
  for (const r of list) r.share = total > 0 ? r.value / total : 0;
  return { total, list };
}
