#!/usr/bin/env python3
"""Проверяет, поддерживает ли движок отдельные ключи/функции .ini.

Для каждой пробы во временную копию мода добавляется юнит sf_probe с одним
действием, игра загружается, и по логу видно, принят ли ключ.
  python3 tools/probe.py            # прогнать все пробы из PROBES
"""
import os
import re
import shutil
import subprocess
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import rw  # noqa: E402

BASE = """[core]
name: sf_probe
class: CustomUnitMetadata
price: 0
maxHp: 100
mass: 100
radius: 5
techLevel: 1
buildSpeed: 1s
tags: sfProbe
[graphics]
image: ROOT:units/sf_alarm/alarm.png
total_frames: 1
[attack]
canAttack: false
[movement]
movementType: LAND
moveSpeed: 1
[ai]
disableUse: true
"""

PROBES = {
    "attack_nearest_enemy": "[hiddenAction_p]\nautoTrigger: if not self.hasActiveWaypoint()\naddWaypoint_type: attack\naddWaypoint_target_nearestUnit_team: enemy\naddWaypoint_target_nearestUnit_maxRange: 300\n",
    "multiply": "[hiddenAction_p]\nautoTrigger: if numberOfUnitsInTeam(withTag='sfHeavy', withinRange=300) * 2.5 + numberOfUnitsInTeam(withTag='sfLight', withinRange=300) > numberOfUnitsInEnemyTeam(withinRange=300) * 1.2\naddResources: credits=0\n",
    "ally_team": "[hiddenAction_p]\nautoTrigger: if numberOfUnitsInAllyTeam(withinRange=300, greaterThan=0)\naddResources: credits=0\n",
    "random_unit": "[hiddenAction_p]\nautoTrigger: if not self.hasActiveWaypoint()\naddWaypoint_type: move\naddWaypoint_target_randomUnit_tagged: sfProbe\naddWaypoint_target_randomUnit_team: own\naddWaypoint_target_randomUnit_maxRange: 3000\n",
    "is_attacking": "[hiddenAction_p]\nautoTrigger: if self.isAttacking()\naddResources: credits=0\n",
    "max_hp": "[hiddenAction_p]\nautoTrigger: if self.hp() < self.maxHp() * 0.5\naddResources: credits=0\n",
    "self_x": "[hiddenAction_p]\nautoTrigger: if self.x() > 100 and self.y() > 100\naddResources: credits=0\n",
    "credits_value": "[hiddenAction_p]\nautoTrigger: if self.resource(type='credits') > 1000\naddResources: credits=0\n",
    "enemy_buildings": "[hiddenAction_p]\nautoTrigger: if numberOfUnitsInEnemyTeam(withinRange=300, withTag='x', greaterThan=0)\naddResources: credits=0\n",
    "enemy_is_building": "[hiddenAction_p]\nautoTrigger: if numberOfUnitsInEnemyTeam(withinRange=300, isBuilding=true, greaterThan=0)\naddResources: credits=0\n",
    "enemy_incomplete": "[hiddenAction_p]\nautoTrigger: if numberOfUnitsInEnemyTeam(withinRange=300, incompleteBuildings=true, greaterThan=0)\naddResources: credits=0\n",
    "enemy_without_tag": "[hiddenAction_p]\nautoTrigger: if numberOfUnitsInEnemyTeam(withinRange=300, withoutTag='x', greaterThan=0)\naddResources: credits=0\n",
    "game_time": "[hiddenAction_p]\nautoTrigger: if game.gameTime() > 60\naddResources: credits=0\n",
    "global_credits": "[hiddenAction_p]\nautoTrigger: if self.globalResource(type='credits') > 10\naddResources: credits=0\n",
    "memory": "[core]\n@memory target: unit\n[hiddenAction_p]\nautoTrigger: if self.hp(lessThan=1)\nsetUnitMemory: target=self\n",
    "waypoint_count": "[hiddenAction_p]\nautoTrigger: if self.numberOfWaypoints() > 1\naddResources: credits=0\n",
    "is_in_combat": "[hiddenAction_p]\nautoTrigger: if self.isInCombat()\naddResources: credits=0\n",
    "last_damage": "[hiddenAction_p]\nautoTrigger: if self.lastDamagedBy()\naddResources: credits=0\n",
    "nearest_enemy_dist": "[hiddenAction_p]\nautoTrigger: if self.distanceToNearestEnemy() < 200\naddResources: credits=0\n",
    "enemy_target_offset": "[hiddenAction_p]\nautoTrigger: if not self.hasActiveWaypoint()\naddWaypoint_type: move\naddWaypoint_target_nearestUnit_team: enemy\naddWaypoint_target_nearestUnit_maxRange: 300\naddWaypoint_position_offsetFromTarget: 50,50\n",
    "spawn_team": "[hiddenAction_p]\nautoTrigger: if self.hp(lessThan=1)\nspawnUnits: sf_alarm(team=0)\n",
    "send_message": "[hiddenAction_p]\nautoTrigger: if self.hp(lessThan=1)\nsendMessage: hello\n",
    "set_stats_speed": "[hiddenAction_p]\nautoTrigger: if self.hp(lessThan=1)\nsetUnitStats: moveSpeed=1.5\n",
    "set_stats_range": "[hiddenAction_p]\nautoTrigger: if self.hp(lessThan=1)\nsetUnitStats: maxAttackRange=200\n",
    "attack_nearest_tagged_enemy_any": "[hiddenAction_p]\nautoTrigger: if not self.hasActiveWaypoint()\naddWaypoint_type: attackMove\naddWaypoint_target_nearestUnit_team: enemy\naddWaypoint_target_nearestUnit_maxRange: 3000\naddWaypoint_target_mapMustBeReachable: true\n",
    "enemy_team_param_any": "[hiddenAction_p]\nautoTrigger: if numberOfUnitsInEnemyTeam(withinRange=300, greaterThan=0, lessThan=5)\naddResources: credits=0\n",
    "is_moving": "[hiddenAction_p]\nautoTrigger: if self.isMoving()\naddResources: credits=0\n",
    "custom_timer_reset_flags": "[hiddenAction_p]\nautoTrigger: if self.customTimer(laterThanSeconds=1) and not self.hasFlag(id=3)\naddResources: setFlag=3\nresetCustomTimer: true\n",
}

PROBES2 = {
    "attack_last_damager": "[hiddenAction_p]\nautoTrigger: if self.hasTakenDamage(withinSeconds=1)\naddWaypoint_type: attack\naddWaypoint_target_fromReference: self.lastDamagedBy()\n",
    "ref_hp": "[hiddenAction_p]\nautoTrigger: if self.lastDamagedBy().hp() > 0\naddResources: credits=0\n",
    "ref_isbuilding": "[hiddenAction_p]\nautoTrigger: if self.lastDamagedBy().isBuilding()\naddResources: credits=0\n",
    "ref_isflying": "[hiddenAction_p]\nautoTrigger: if self.lastDamagedBy().isFlying()\naddResources: credits=0\n",
    "ref_maxhp": "[hiddenAction_p]\nautoTrigger: if self.lastDamagedBy().maxHp() > 500\naddResources: credits=0\n",
    "ref_x": "[hiddenAction_p]\nautoTrigger: if self.lastDamagedBy().x() > self.x()\naddResources: credits=0\n",
    "distance_fn": "[hiddenAction_p]\nautoTrigger: if distance(self, self.lastDamagedBy()) < 200\naddResources: credits=0\n",
    "distance_between": "[hiddenAction_p]\nautoTrigger: if distanceBetween(self, self.lastDamagedBy()) < 200\naddResources: credits=0\n",
    "ref_isnull": "[hiddenAction_p]\nautoTrigger: if self.lastDamagedBy() == null\naddResources: credits=0\n",
    "ref_isdead": "[hiddenAction_p]\nautoTrigger: if self.lastDamagedBy().isDead()\naddResources: credits=0\n",
    "attacking_target": "[hiddenAction_p]\nautoTrigger: if self.attacking().hp() > 0\naddResources: credits=0\n",
    "attack_target_fn": "[hiddenAction_p]\nautoTrigger: if self.attackTarget().hp() > 0\naddResources: credits=0\n",
    "target_fn": "[hiddenAction_p]\nautoTrigger: if self.target().hp() > 0\naddResources: credits=0\n",
    "parent": "[hiddenAction_p]\nautoTrigger: if self.parent().hp() > 0\naddResources: credits=0\n",
    "memory_store_and_target": "[core]\n@memory foe: unit\n[hiddenAction_p]\nautoTrigger: if self.hasTakenDamage(withinSeconds=1)\nsetUnitMemory: foe=self.lastDamagedBy()\naddWaypoint_type: attack\naddWaypoint_target_fromReference: memory.foe\n",
    "memory_number": "[core]\n@memory n: float\n[hiddenAction_p]\nautoTrigger: if memory.n < 3\nsetUnitMemory: n=memory.n + 1\n",
    "nearest_unit_fn": "[hiddenAction_p]\nautoTrigger: if nearestUnit(withTag='sfHQ').hp() > 0\naddResources: credits=0\n",
    "ref_team": "[hiddenAction_p]\nautoTrigger: if self.lastDamagedBy().teamId() != self.teamId()\naddResources: credits=0\n",
    "ref_tags": "[hiddenAction_p]\nautoTrigger: if self.lastDamagedBy().hasTag(value='x')\naddResources: credits=0\n",
    "ref_movement": "[hiddenAction_p]\nautoTrigger: if self.lastDamagedBy().isMoving()\naddResources: credits=0\n",
    "ref_attack_range": "[hiddenAction_p]\nautoTrigger: if self.lastDamagedBy().maxAttackRange() > 200\naddResources: credits=0\n",
    "ref_speed": "[hiddenAction_p]\nautoTrigger: if self.lastDamagedBy().moveSpeed() > 1\naddResources: credits=0\n",
    "move_away_offset_ref": "[hiddenAction_p]\nautoTrigger: if self.hasTakenDamage(withinSeconds=1)\naddWaypoint_type: move\naddWaypoint_position_offsetFromSelf: (self.x() - self.lastDamagedBy().x()), (self.y() - self.lastDamagedBy().y())\n",
    "move_abs_position": "[hiddenAction_p]\nautoTrigger: if not self.hasActiveWaypoint()\naddWaypoint_type: move\naddWaypoint_position: 100, 100\n",
    "define_math": "[hiddenAction_p]\n@define dx: self.x() - self.lastDamagedBy().x()\nautoTrigger: if ${dx} > 0\naddResources: credits=0\n",
    "sqrt_fn": "[hiddenAction_p]\nautoTrigger: if sqrt(4) > 1 and abs(-1) > 0 and min(1,2) > 0\naddResources: credits=0\n",
    "unit_count_type": "[hiddenAction_p]\nautoTrigger: if numberOfUnitsInEnemyTeam(withinRange=300, factoryQueue=true, greaterThan=0)\naddResources: credits=0\n",
    "time_alive_number": "[hiddenAction_p]\nautoTrigger: if self.timeAlive() > 30\naddResources: credits=0\n",
    "custom_timer_number": "[hiddenAction_p]\nautoTrigger: if self.customTimer() > 30\naddResources: credits=0\n",
}
PROBES.clear()
PROBES.update(PROBES2)

PROBES3 = {
    "random_unit": "[hiddenAction_p]\nautoTrigger: if not self.hasActiveWaypoint()\naddWaypoint_type: move\naddWaypoint_target_randomUnit_tagged: sfProbe\naddWaypoint_target_randomUnit_team: own\naddWaypoint_target_randomUnit_maxRange: 3000\n",
    "enemy_withtag": "[hiddenAction_p]\nautoTrigger: if numberOfUnitsInEnemyTeam(withinRange=300, withTag='x', greaterThan=0)\naddResources: credits=0\n",
    "global_credits": "[hiddenAction_p]\nautoTrigger: if self.globalResource(type='credits') > 10\naddResources: credits=0\n",
    "nearest_enemy_dist": "[hiddenAction_p]\nautoTrigger: if self.distanceToNearestEnemy() < 200\naddResources: credits=0\n",
    "set_stats_range": "[hiddenAction_p]\nautoTrigger: if self.hp(lessThan=1)\nsetUnitStats: maxAttackRange=200\n",
    "ref_x": "[hiddenAction_p]\nautoTrigger: if self.lastDamagedBy().x() > self.x()\naddResources: credits=0\n",
    "nearest_params": "[hiddenAction_p]\nautoTrigger: if nearestUnit(fooBar=1).hp() > 0\naddResources: credits=0\n",
    "count_params": "[hiddenAction_p]\nautoTrigger: if numberOfUnitsInTeam(fooBar=1)\naddResources: credits=0\n",
    "neutral_params": "[hiddenAction_p]\nautoTrigger: if numberOfUnitsInNeutralTeam(fooBar=1)\naddResources: credits=0\n",
    "nearest_ref_target": "[hiddenAction_p]\nautoTrigger: if not self.hasActiveWaypoint()\naddWaypoint_type: move\naddWaypoint_target_fromReference: nearestUnit(withTag='sfHQ')\n",
    "focus_memory": "[core]\n@memory foe: unit\n[hiddenAction_p]\nautoTrigger: if self.isAttacking() and memory.foe == null\nsetUnitMemory: foe=self.attacking()\n",
    "unit_fields_bogus": "[hiddenAction_p]\nautoTrigger: if self.fooBarField() > 0\naddResources: credits=0\n",
    "spawn_offset": "[hiddenAction_p]\nautoTrigger: if self.hp(lessThan=1)\nspawnUnits: sf_alarm(offsetX=10, offsetY=10)\n",
    "action_target_ref": "[hiddenAction_p]\nautoTrigger: if self.hasTakenDamage(withinSeconds=1)\nalsoTriggerOrQueueActionWithTarget: self.lastDamagedBy()\nalsoQueueAction: q\n[action_q]\naddResources: credits=0\n",
}
PROBES.clear()
PROBES.update(PROBES3)

PROBES4 = {
    "nearest_enemy": "[hiddenAction_p]\nautoTrigger: if nearestUnit(relation='enemy', withinRange=300) != null\naddWaypoint_type: attack\naddWaypoint_target_fromReference: nearestUnit(relation='enemy', withinRange=300)\n",
    "relation_bogus": "[hiddenAction_p]\nautoTrigger: if nearestUnit(relation='fooBar') != null\naddResources: credits=0\n",
    "nearest_enemy_hp_compare": "[hiddenAction_p]\nautoTrigger: if nearestUnit(relation='enemy', withinRange=300).hp() < nearestUnit(relation='enemy', withinRange=300).maxHp() * 0.5\naddResources: credits=0\n",
}
PROBES.clear()
PROBES.update(PROBES4)


def run_probe(name, body, mod_dir):
    unit_dir = os.path.join(mod_dir, "units", "sf_probe")
    os.makedirs(unit_dir, exist_ok=True)
    txt = BASE
    if body.startswith("[core]"):
        extra, _, rest = body.partition("[hiddenAction_p]")
        txt = txt.replace("[core]\n", "[core]\n" + extra.replace("[core]\n", ""), 1)
        body = "[hiddenAction_p]" + rest
    open(os.path.join(unit_dir, "sf_probe.ini"), "w").write(txt + body)
    logpath = os.path.join(rw.OUT_ROOT, "probe_" + name + ".log")
    try:
        txt = rw.launch(logpath, install=False)
    except RuntimeError as e:
        return False, str(e)
    st = rw.mod_status(txt)
    rw.kill_game()
    if st["loaded"]:
        return True, ""
    errs = [e for e in st["errors"] if "RuntimeException" in e or "Exception" in e] or st["errors"]
    return False, " | ".join(errs)[:400]


def main():
    names = sys.argv[1:] or list(PROBES)
    subprocess.run(["bash", os.path.join(rw.REPO, "tools", "install_mod.sh")], check=True,
                   capture_output=True)
    mod_dir = os.path.join(rw.GAME, "mods", "units", "SubFaction")
    os.makedirs(rw.OUT_ROOT, exist_ok=True)
    for n in names:
        ok, err = run_probe(n, PROBES[n], mod_dir)
        print(f"{'OK  ' if ok else 'NO  '} {n:32s} {err}", flush=True)
    shutil.rmtree(os.path.join(mod_dir, "units", "sf_probe"), ignore_errors=True)


if __name__ == "__main__":
    main()
