#!/usr/bin/env python3
"""Генератор ИИ суб-фракции.

Правила ИИ в Rusted Warfare пишутся в .ini (hiddenAction + autoTrigger). Чтобы
правила разных юнитов были согласованы и настраивались в одном месте, все
секции [hiddenAction_*] перечисленных здесь юнитов генерируются этим скриптом.
Остальные секции (графика, оружие, движение, кнопки улучшений) не трогаются.

  python3 tools/gen_ai.py          # перегенерировать .ini в units/
  python3 tools/rw.py loadcheck     # проверить, что игра их принимает

Движок 1.15p11 (проверено tools/probe.py): nearestUnit(relation=..., withinRange=...),
self.attacking(), self.lastDamagedBy(), distanceBetween(a, b), ссылки .hp()/.maxHp()/
.isFlying(), addWaypoint_target_fromReference, арифметика в условиях,
self.resource(type='credits'). Нет: gameTime, sqrt/abs/min.
"""
import os
import re

UNITS = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "units")

# ============================== НАСТРОЙКИ ==============================
CFG = {
    "sight": 260,             # радиус обзора юнитов в пикселях (14 клеток)
    "army_cap": 120,          # лимит армии суб-фракции
    "army_cap_rich": 200,     # ... при запасе > 30000
    "wave": 14,               # сила группы на точке сбора для удара по слабой цели
    "wave_big": 20,          # ... для удара по базе / сильной группе врага
    "fallback_ratio": 1.25,   # отход, если сила врага рядом > своей * ratio + 1
    "engage_ratio": 0.9,      # вступать в бой, если своя сила >= вражеской * ratio
    "base_safe": 450,         # у своей базы не отступаем (турели, ремонт)
    "repair_hp": 0.35,        # ниже этой доли HP — на ремонт
    "rotate_hp": 0.45,        # ниже — шаг назад из первой линии (если рядом есть свои)
}

# Сила юнитов для оценки соотношения сил (лёгкий танк = 1)
POWER = [("sfLight", 1.0), ("sfHeavy", 2.6), ("sfInfantry", 0.35), ("sfHeli", 1.4),
         ("sfJetAll", 1.2), ("sfTurret", 2.0), ("sfFrigate", 3.0), ("sfBoat", 0.9)]


def own_power(r, kinds=None):
    parts = []
    for tag, w in POWER:
        if kinds and tag not in kinds:
            continue
        term = f"numberOfUnitsInTeam(withTag='{tag}', withinRange={r})"
        parts.append(term if w == 1.0 else f"{term} * {w}")
    return "(" + " + ".join(parts) + ")"


def enemy_power(r):
    # встроенные юниты без тегов: считаем штуки (средний вражеский юнит ~ лёгкий танк)
    return f"numberOfUnitsInEnemyTeam(withinRange={r})"


def near(tag, r, team="Team"):
    return f"numberOfUnitsIn{team}(withTag='{tag}', withinRange={r}, greaterThan=0)"


def none_near(tag, r):
    return f"numberOfUnitsInTeam(withTag='{tag}', withinRange={r}, lessThan=1)"


def exists(tag):
    return f"numberOfUnitsInTeam(withTag='{tag}', greaterThan=0)"


def missing(tag):
    return f"numberOfUnitsInTeam(withTag='{tag}', lessThan=1)"


def enemy_ref(r):
    return f"nearestUnit(relation='enemy', withinRange={r})"


def enemy_ref_global():
    # не глобально: глобальный "ближайший враг" — это всегда одиночка у нашей же базы
    return "nearestUnit(relation='enemy', withinRange=900)"


SWEEP = ["addWaypoint_type: attackMove", "addWaypoint_position_offsetFromSelf: 0,0",
         "addWaypoint_position_randomOffsetFromSelf: 1600,1600", "addWaypoint_maxTime: 60s"]


def numberOfEnemiesClose():
    # в бою не срываемся со своей позиции
    return "numberOfUnitsInEnemyTeam(withinRange=300, lessThan=1)"


def section(name, comment, trigger, body):
    lines = [f"# {comment}", f"[hiddenAction_{name}]", f"autoTrigger: if {trigger}"]
    lines += body
    return "\n".join(lines) + "\n"


def move_to(tag, kind="move", rng=9000, reach=True, max_time=None, clear=False):
    b = []
    if clear:
        b.append("clearAllWaypoints: true")
    b += [f"addWaypoint_type: {kind}",
          f"addWaypoint_target_nearestUnit_tagged: {tag}",
          "addWaypoint_target_nearestUnit_team: own",
          f"addWaypoint_target_nearestUnit_maxRange: {rng}"]
    if reach is not None:
        b.append(f"addWaypoint_target_mapMustBeReachable: {'true' if reach else 'false'}")
    if max_time:
        b.append(f"addWaypoint_maxTime: {max_time}s")
    return b


def attack_ref(ref, clear=True):
    b = ["clearAllWaypoints: true"] if clear else []
    return b + ["addWaypoint_type: attack", f"addWaypoint_target_fromReference: {ref}"]


# ============================ ОБЩИЕ БЛОКИ ============================

def intel_blocks(sight, aa_spotter=True):
    """Разведка: метка контакта по урону и по обзору, предупреждение об авиации."""
    s = []
    s.append(section("i1_hit", "Получили урон -> метка контакта",
                     "self.hasTakenDamage(withinSeconds=1) and " + none_near("sfContact", 200),
                     ["spawnUnits: sf_contact"]))
    s.append(section("i2_spot", "Видим врага -> метка контакта (разведданные для всех)",
                     f"numberOfUnitsInEnemyTeam(withinRange={sight}, greaterThan=0) and " + none_near("sfContact", 220),
                     ["spawnUnits: sf_contact"]))
    if aa_spotter:
        s.append(section("i3_air", "Видим вражескую авиацию -> метка ПВО-угрозы (заводы перестроят состав)",
                         f"{enemy_ref(sight)} != null and {enemy_ref(sight)}.isFlying() and " + none_near("sfAirWarn", 700),
                         ["spawnUnits: sf_airwarn"]))
    return s


def repair_blocks(max_hp, heal, repair_tag="sfRepair", reach=True):
    hp_go = int(max_hp * CFG["repair_hp"])
    hp_done = int(max_hp * 0.92)
    s = []
    s.append(section("r1_heal", "Ремонт у своей базы",
                     f"self.hp(lessThan={max_hp - 1}) and {near(repair_tag, 240)}",
                     [f"addResources: hp={heal}"]))
    s.append(section("r2_healed", "Отремонтирован -> снова в строй",
                     f"self.hasFlag(id=3) and self.hp(greaterThan={hp_done})",
                     ["addResources: unsetFlag=3"]))
    s.append(section("r3_go", f"HP < {int(CFG['repair_hp']*100)}% -> на ремонт (один раз, без дёрганья маршрута)",
                     f"not self.hasFlag(id=3) and self.hp(lessThan={hp_go}) and {exists(repair_tag)} and {none_near(repair_tag, 200)}",
                     ["addResources: setFlag=3, unsetFlag=4, unsetFlag=7"] + move_to(repair_tag, reach=reach, clear=True)))
    s.append(section("r4_resume", "Едем на ремонт, но маршрут потерян -> восстановить",
                     f"self.hasFlag(id=3) and not self.hasActiveWaypoint() and {none_near(repair_tag, 200)} and {exists(repair_tag)}",
                     move_to(repair_tag, reach=reach)))
    return s


def micro_blocks(rng, max_hp, aa, ground, kite, rotate, kinds, rally="sfRally", reach=True):
    """Микроконтроль одиночного юнита."""
    s = []
    can_hit = "" if (aa and ground) else (f" and not {{r}}.isFlying()" if ground else f" and {{r}}.isFlying()")
    hp_rot = int(max_hp * CFG["rotate_hp"])
    # Ответный огонь: в нас стреляют, а мы ни в кого -> бьём обидчика, если он в досягаемости
    r = "self.lastDamagedBy()"
    s.append(section("m1_counter", "Ответный огонь по обидчику (если он в радиусе стрельбы)",
                     f"self.hasTakenDamage(withinSeconds=1) and not self.isAttacking() and not self.hasFlag(id=3) and (numberOfUnitsInTeam(withTag='sfArmy', greaterThan=11) or {near('sfBase', 500)}) and {r} != null and distanceBetween(self, {r}) < {rng + 30}" + can_hit.format(r=r),
                     attack_ref(r)))
    # Фокус: текущая цель ещё крепкая, а рядом враг почти добит -> добиваем
    r = enemy_ref(rng)
    s.append(section("m2_focus", "Фокус огня: добиваем раненого врага вместо свежего",
                     f"self.isAttacking() and self.attacking().hp() > self.attacking().maxHp() * 0.5 and {r} != null and {r}.hp() < {r}.maxHp() * 0.35" + can_hit.format(r=r),
                     attack_ref(r)))
    if rotate:
        s.append(section("m3_rotate", "Повреждён в первой линии и рядом есть свои -> шаг назад, пусть танкуют целые",
                         f"self.isAttacking() and self.hp(lessThan={hp_rot}) and not self.hasFlag(id=3) and {own_power(150, kinds)} > 3 and {none_near('sfBase', 300)}",
                         move_to(rally, reach=reach, max_time=2, clear=True)))
    if kite:
        kr = int(rng * 0.4)
        r = enemy_ref(kr)
        s.append(section("m4_kite", "Враг вплотную (мы дальнобойнее) -> отойти и стрелять с дистанции",
                         f"self.isAttacking() and {r} != null and not {r}.isFlying() and self.hp(lessThan={int(max_hp*0.97)}) and {none_near('sfBase', 300)}",
                         move_to(rally, reach=reach, max_time=1, clear=True)))
    return s


def tactic_blocks(kinds, rally="sfRally", reach=True, cohesion_tag=None, contact_r=450, wave=None, wave_big=None, garrison=False):
    """Тактика группы: отход при перевесе врага, защита, бой, волны, сбор."""
    # сила для решения о волне: только бойцы, без турелей и авиации у штаба
    wk = [k for k in kinds if k not in ("sfTurret", "sfHeli", "sfJetAll")]
    wave = wave or CFG["wave"]
    wave_big = wave_big or CFG["wave_big"]
    free = "not self.hasActiveWaypoint() and not self.hasFlag(id=3) and not self.hasFlag(id=4) and not self.hasFlag(id=7)"
    s = []
    fr = CFG["fallback_ratio"]
    # УДАРНАЯ ГРУППА (флаг 7): армия большая -> бойцы на сборе уходят в штурм и не отвлекаются на оборону
    army = "numberOfUnitsInTeam(withTag='sfArmy')"
    garrison_guard = "self.hp(lessThan=0) and" if garrison else ""   # гарнизон в штурм не идёт
    s.append(section("t0_assault_join", "Армия большая (28+, или 20+ при запасе денег) -> бойцы на сборе становятся ударной группой",
                     f"not self.hasFlag(id=3) and not self.hasFlag(id=4) and not self.hasFlag(id=7) and {garrison_guard} numberOfUnitsInTeam(withTag='sfDanger', lessThan=1) and {near(rally, 450)} and ({army} > 28 or {army} > 20 and {credits_expr(6000)}) and {own_power(450, wk)} >= {wave_big}",
                     ["addResources: setFlag=7", "clearAllWaypoints: true"]))
    s.append(section("t0_recall", "БАЗА В ОПАСНОСТИ -> ударная группа возвращается (враг попадёт в клещи: турели спереди, мы с тыла)",
                     f"self.hasFlag(id=7) and numberOfUnitsInTeam(withTag='sfDanger', greaterThan=0) and not self.hasFlag(id=3)",
                     ["addResources: unsetFlag=7"] + move_to("sfDanger", kind="attackMove", reach=reach, clear=True)))
    s.append(section("t0_assault_base", "Ударная группа: на базу врага",
                     f"self.hasFlag(id=7) and not self.hasActiveWaypoint() and not self.hasFlag(id=3) and not self.hasFlag(id=4) and {exists('sfIntel')}",
                     move_to("sfIntel", kind="attackMove", reach=reach, max_time=120)))
    s.append(section("t0_assault_hunt", "Ударная группа: базы не знаем -> к ближайшей позиции врага, и дальше",
                     f"self.hasFlag(id=7) and not self.hasActiveWaypoint() and not self.hasFlag(id=3) and not self.hasFlag(id=4) and {missing('sfIntel')} and {enemy_ref_global()} != null",
                     ["addWaypoint_type: attackMove", f"addWaypoint_target_fromReference: {enemy_ref_global()}", "addWaypoint_maxTime: 120s"]))
    s.append(section("t1_fallback", "Враг рядом сильнее -> отход к точке сбора (под турели и ремонт), не кормим его по одному",
                     f"not self.hasFlag(id=3) and not self.hasFlag(id=4) and {none_near('sfBase', CFG['base_safe'])} and {enemy_power(320)} > {own_power(320, kinds)} * {fr} + 1",
                     ["addResources: setFlag=4, unsetFlag=7"] + move_to(rally, reach=reach, clear=True)))
    s.append(section("t2_fallback_end", "Оторвались или дошли до своих -> отход окончен",
                     f"self.hasFlag(id=4) and ({near(rally, 250)} or {near('sfBase', 350)} or numberOfUnitsInEnemyTeam(withinRange=450, lessThan=1))",
                     ["addResources: unsetFlag=4"]))
    s.append(section("t3_defend", "Атакована своя постройка -> на защиту",
                     f"{free} and {near('sfAlarm', 1000)}",
                     move_to("sfAlarm", kind="attackMove", rng=1000, reach=reach, max_time=40)))
    # НАСТУПЛЕНИЕ. Отбили атаку и сильны -> контрудар, не дожидаясь, пока стихнут одиночки
    strong = f"{near(rally, 450)} and {own_power(450, wk)} >= {wave_big} and {enemy_power(500)} * 3 < {own_power(450, wk)}"
    s.append(section("t3a_counter_base", "КОНТРУДАР: мы сильны, враг у базы разбит -> на базу врага",
                     f"{free} and {none_near('sfAlarm', 600)} and {strong} and {exists('sfIntel')}",
                     move_to("sfIntel", kind="attackMove", reach=reach, max_time=180)))
    s.append(section("t3b_counter_any", "КОНТРУДАР без разведданных -> на ближайшую позицию врага (обычно его выносная экономика)",
                     f"{free} and {none_near('sfAlarm', 600)} and {strong} and {missing('sfIntel')} and {enemy_ref_global()} != null",
                     ["addWaypoint_type: attackMove", f"addWaypoint_target_fromReference: {enemy_ref_global()}", "addWaypoint_maxTime: 180s"]))
    cap = 100
    s.append(section("t3c_allin", "Армия у лимита -> общий штурм (не простаиваем)",
                     f"{free} and {none_near('sfAlarm', 600)} and numberOfUnitsInTeam(withTag='sfArmy', greaterThan={cap}) and {enemy_ref_global()} != null and {numberOfEnemiesClose()}",
                     ["addWaypoint_type: attackMove", f"addWaypoint_target_fromReference: {enemy_ref_global()}", "addWaypoint_maxTime: 120s"]))
    s.append(section("t0_assault_sweep", "Ударная группа: ни базы, ни врагов рядом -> прочёсывание (находим врага, метки покажут базу)",
                     f"self.hasFlag(id=7) and not self.hasActiveWaypoint() and not self.hasFlag(id=3) and not self.hasFlag(id=4) and {missing('sfIntel')} and {enemy_ref_global()} == null",
                     SWEEP))
    er = CFG["engage_ratio"]
    s.append(section("t4_engage", "Контакт рядом: вступаем, если у базы или своих не меньше",
                     f"{free} and {none_near('sfAlarm', 1000)} and {near('sfContact', contact_r)} and ({near('sfBase', 600)} or numberOfUnitsInTeam(withTag='sfArmy', greaterThan=11) and {own_power(300, kinds)} >= {enemy_power(contact_r)} * {er})",
                     move_to("sfContact", kind="attackMove", rng=contact_r, reach=reach, max_time=30)))
    if cohesion_tag:
        s.append(section("t5_cohesion", "Оторвались от группы на марше -> подтянуться к тяжёлым",
                         f"not self.hasFlag(id=3) and not self.hasFlag(id=4) and numberOfUnitsInEnemyTeam(withinRange=320, lessThan=1) and {own_power(160, kinds)} < 2.5 and {near(cohesion_tag, 600)} and {none_near(rally, 400)}",
                         move_to(cohesion_tag, reach=reach, rng=600, max_time=3, clear=True)))
    at_rally = f"{free} and {none_near('sfAlarm', 1000)} and {none_near('sfContact', contact_r)} and {near(rally, 350)}"
    s.append(section("t6_wave_weak", f"ВОЛНА: на сборе сила >= {wave} -> удар по слабой цели",
                     f"{at_rally} and {exists('sfContactWeak')} and {own_power(400, wk)} >= {wave}",
                     move_to("sfContactWeak", kind="attackMove", reach=reach, max_time=150)))
    s.append(section("t7_wave_base", f"ВОЛНА: на сборе сила >= {wave_big} -> удар по базе врага",
                     f"{at_rally} and {exists('sfIntel')} and {own_power(400, wk)} >= {wave_big}",
                     move_to("sfIntel", kind="attackMove", reach=reach, max_time=180)))
    s.append(section("t8_wave_big", f"ВОЛНА: на сборе сила >= {wave_big} -> удар по крупной группе",
                     f"{at_rally} and {exists('sfContactBig')} and {own_power(400, wk)} >= {wave_big}",
                     move_to("sfContactBig", kind="attackMove", reach=reach, max_time=150)))
    s.append(section("t9_push", "Развитие наступления: группа цела -> к следующей цели (база в приоритете)",
                     f"{free} and {none_near('sfAlarm', 1000)} and {none_near('sfContact', contact_r)} and {none_near(rally, 350)} and {own_power(350, wk)} >= 5 and {exists('sfIntel')}",
                     move_to("sfIntel", kind="attackMove", reach=reach, max_time=150)))
    s.append(section("t10_push2", "Развитие наступления к ближайшему контакту",
                     f"{free} and {none_near('sfAlarm', 1000)} and {none_near('sfContact', contact_r)} and {none_near(rally, 350)} and {own_power(350, wk)} >= 5 and {missing('sfIntel')} and {exists('sfContact')}",
                     move_to("sfContact", kind="attackMove", reach=reach, max_time=120)))
    s.append(section("t10b_hunt", "Группа сильна, целей рядом нет -> к следующей позиции врага",
                     f"{free} and {none_near('sfAlarm', 1000)} and {none_near('sfContact', contact_r)} and {none_near(rally, 350)} and {own_power(350, wk)} >= 8 and {missing('sfIntel')} and {missing('sfContact')} and {enemy_ref_global()} != null",
                     ["addWaypoint_type: attackMove", f"addWaypoint_target_fromReference: {enemy_ref_global()}", "addWaypoint_maxTime: 150s"]))
    s.append(section("t11_regroup", "Нет задачи -> на точку сбора",
                     f"{free} and {none_near('sfAlarm', 1000)} and {none_near('sfContact', contact_r)} and {none_near(rally, 300)} and {exists(rally)}",
                     move_to(rally, reach=reach)))
    s.append(section("t12_sweep", "Армия на пределе, врага не видно -> прочёсывание",
                     f"{at_rally} and {missing('sfContact')} and {missing('sfIntel')} and numberOfUnitsInTeam(withTag='sfArmy', greaterThan={CFG['army_cap'] - 6})",
                     ["addWaypoint_type: attackMove", "addWaypoint_position_offsetFromSelf: 0,0",
                      "addWaypoint_position_randomOffsetFromSelf: 1200,1200", "addWaypoint_maxTime: 60s"]))
    return s


# ============================ ЮНИТЫ ============================

GROUND_KINDS = ["sfLight", "sfHeavy", "sfInfantry", "sfTurret", "sfHeli"]
AIR_KINDS = ["sfHeli", "sfJetAll"]


def ground_unit(max_hp, rng, aa, heal, kite, rotate, extra=(), garrison=False):
    s = []
    s += intel_blocks(CFG["sight"])
    s += repair_blocks(max_hp, heal)
    s += micro_blocks(rng, max_hp, aa=aa, ground=True, kite=kite, rotate=rotate, kinds=GROUND_KINDS)
    s += tactic_blocks(GROUND_KINDS, cohesion_tag=None if "heavy" in extra else "sfHeavy", garrison=garrison)
    return s


def light_tank():
    s = ground_unit(150, 175, aa=False, heal=4, kite=True, rotate=True)
    s.append(section("s0_scout", "Нет данных о базе врага и нет разведчика -> один лёгкий танк уходит в разведку",
                     f"not self.hasActiveWaypoint() and not self.hasFlag(id=3) and {near('sfRally', 400)} and {missing('sfIntel')} and {missing('sfScoutGround')} and numberOfUnitsInTeam(withTag='sfGround', greaterThan=1)",
                     ["convertTo: sf_scout"]))
    return s


def heavy_tank():
    return ground_unit(475, 205, aa=False, heal=12, kite=True, rotate=True, extra=("heavy",))


def infantry():
    s = ground_unit(40, 135, aa=False, heal=2, kite=False, rotate=False, garrison=True)
    s.append(section("g8_board", "Десант: садимся в транспорт на базе (когда армия не собрана для волны)",
                     f"not self.hasActiveWaypoint() and not self.hasFlag(id=3) and {none_near('sfAlarm', 1000)} and {none_near('sfContact', 450)} and {near('sfRally', 400)} and {near('sfCargo', 350)}",
                     ["addWaypoint_type: loadInto", "addWaypoint_target_nearestUnit_tagged: sfCargo",
                      "addWaypoint_target_nearestUnit_team: own", "addWaypoint_target_nearestUnit_maxRange: 350",
                      "addWaypoint_maxTime: 20s"]))
    return s


def scout(home="sfRally", reach=True, explore=1400, conv="sf_lighttank", max_hp=150, heal=4, kind="move"):
    s = []
    s += intel_blocks(CFG["sight"])
    s.append(section("s1_base", "Видим много врагов (база) -> отметить базу",
                     f"numberOfUnitsInEnemyTeam(withinRange={CFG['sight']}, greaterThan=3) and {none_near('sfIntel', 500)} and {none_near('sfBase', 700)}",
                     ["spawnUnits: sf_intel"]))
    s += repair_blocks(max_hp, heal, reach=reach)
    s.append(section("s2_found", "База найдена -> доложить: вернуться к своим",
                     f"{exists('sfIntel')} and {none_near(home, 400)} and not self.hasFlag(id=2) and not self.hasFlag(id=3)",
                     ["addResources: setFlag=2"] + move_to(home, reach=reach, clear=True)))
    s.append(section("s3_danger", "Под огнём и рядом нет своих -> не ввязываться, уходить",
                     f"self.hasTakenDamage(withinSeconds=1) and not self.hasFlag(id=3) and numberOfUnitsInEnemyTeam(withinRange=260, greaterThan=1) and {none_near('sfBase', 400)}",
                     ["addResources: setFlag=2"] + move_to(home, reach=reach, clear=True)))
    s.append(section("s4_explore", "Поиск базы врага",
                     f"not self.hasActiveWaypoint() and not self.hasFlag(id=3) and {missing('sfIntel')} and self.hp(greaterThan={int(max_hp*0.6)})",
                     ["addResources: unsetFlag=2", f"addWaypoint_type: {kind}", "addWaypoint_position_offsetFromSelf: 0,0",
                      f"addWaypoint_position_randomOffsetFromSelf: {explore},{explore}", "addWaypoint_maxTime: 40s"]))
    s.append(section("s5_rejoin", "Вернулся с данными -> снова в строй",
                     f"not self.hasActiveWaypoint() and {exists('sfIntel')} and {near(home, 400)}",
                     ["addResources: unsetFlag=2", f"convertTo: {conv}"]))
    return s


def helicopter():
    s = []
    s += intel_blocks(CFG["sight"])
    s += repair_blocks(170, 4, repair_tag="sfRepairAir", reach=False)
    s += micro_blocks(210, 170, aa=False, ground=True, kite=False, rotate=True, kinds=AIR_KINDS, rally="sfAirFactory", reach=False)
    free = "not self.hasActiveWaypoint() and not self.hasFlag(id=3) and not self.hasFlag(id=4)"
    s.append(section("h1_fallback", "Звено в меньшинстве -> отход к авиазаводу",
                     f"not self.hasFlag(id=3) and not self.hasFlag(id=4) and {none_near('sfBase', 400)} and {enemy_power(300)} > {own_power(300, AIR_KINDS)} * 1.6 + 1",
                     ["addResources: setFlag=4"] + move_to("sfAirFactory", reach=False, clear=True)))
    s.append(section("h2_fallback_end", "Отход окончен",
                     f"self.hasFlag(id=4) and ({near('sfAirFactory', 300)} or numberOfUnitsInEnemyTeam(withinRange=450, lessThan=1))",
                     ["addResources: unsetFlag=4"]))
    s.append(section("h3_defend", "Защита базы", f"{free} and {near('sfAlarm', 1000)}",
                     move_to("sfAlarm", kind="attackMove", rng=1000, reach=False, max_time=40)))
    s.append(section("h4_engage", "Контакт рядом и звено не слабее -> атака",
                     f"{free} and {near('sfContact', 600)} and ({near('sfBase', 700)} or {own_power(300, AIR_KINDS)} >= {enemy_power(450)} * 0.8)",
                     move_to("sfContact", kind="attackMove", rng=600, reach=False, max_time=30)))
    at_home = f"{free} and {none_near('sfContact', 600)} and {near('sfAirFactory', 450)}"
    s.append(section("h5_raid", "РЕЙД: звено >= 3 бьёт слабую цель (экономика врага), обходя крупные силы",
                     f"{at_home} and {exists('sfContactWeak')} and numberOfUnitsInTeam(withTag='sfHeli', withinRange=350, greaterThan=2)",
                     move_to("sfContactWeak", kind="attackMove", reach=False, max_time=120)))
    s.append(section("h6_support", "Поддержка наступления наземной армии",
                     f"{at_home} and {exists('sfIntel')} and numberOfUnitsInTeam(withTag='sfHeli', withinRange=350, greaterThan=3)",
                     move_to("sfIntel", kind="attackMove", reach=False, max_time=150)))
    s.append(section("h7_regroup", "Нет задачи -> сбор у авиазавода",
                     f"{free} and {none_near('sfContact', 600)} and {none_near('sfAirFactory', 400)} and {exists('sfAirFactory')}",
                     move_to("sfAirFactory", reach=False)))
    return s


def jet():
    s = []
    s += intel_blocks(CFG["sight"])
    s += repair_blocks(150, 4, repair_tag="sfRepairAir", reach=False)
    s += micro_blocks(260, 150, aa=True, ground=False, kite=False, rotate=False, kinds=AIR_KINDS, rally="sfAirFactory", reach=False)
    free = "not self.hasActiveWaypoint() and not self.hasFlag(id=3) and not self.hasFlag(id=4)"
    s.append(section("j1_fallback", "В меньшинстве -> отход",
                     f"not self.hasFlag(id=3) and not self.hasFlag(id=4) and {none_near('sfBase', 400)} and {enemy_power(300)} > {own_power(300, AIR_KINDS)} * 1.6 + 1",
                     ["addResources: setFlag=4"] + move_to("sfAirFactory", reach=False, clear=True)))
    s.append(section("j2_fallback_end", "Отход окончен",
                     f"self.hasFlag(id=4) and ({near('sfAirFactory', 300)} or numberOfUnitsInEnemyTeam(withinRange=450, lessThan=1))",
                     ["addResources: unsetFlag=4"]))
    s.append(section("j3_intercept", "ПВО: замечена вражеская авиация -> перехват",
                     f"{free} and {exists('sfAirWarn')}",
                     move_to("sfAirWarn", kind="attackMove", reach=False, max_time=40)))
    s.append(section("j4_defend", "Защита базы", f"{free} and {near('sfAlarm', 1000)}",
                     move_to("sfAlarm", kind="attackMove", rng=1000, reach=False, max_time=40)))
    s.append(section("j5_escort", "Прикрытие вертолётов",
                     f"{free} and {exists('sfHeli')} and {none_near('sfHeli', 200)}",
                     ["addWaypoint_type: guard", "addWaypoint_target_nearestUnit_tagged: sfHeli",
                      "addWaypoint_target_nearestUnit_team: own", "addWaypoint_target_nearestUnit_maxRange: 9000",
                      "addWaypoint_maxTime: 30s"]))
    s.append(section("j6_engage", "Контакт рядом и мы не слабее -> атака",
                     f"{free} and {near('sfContact', 600)} and ({near('sfBase', 700)} or {own_power(300, AIR_KINDS)} >= {enemy_power(450)} * 0.8)",
                     move_to("sfContact", kind="attackMove", rng=600, reach=False, max_time=30)))
    s.append(section("j7_regroup", "Нет задачи -> сбор у авиазавода",
                     f"{free} and {none_near('sfAirFactory', 400)} and {exists('sfAirFactory')}",
                     move_to("sfAirFactory", reach=False)))
    return s


NAVAL_KINDS = ["sfBoat", "sfFrigate", "sfTurret"]


def naval_unit(max_hp, rng, heal, kite, cohesion):
    s = []
    s += intel_blocks(CFG["sight"])
    s += repair_blocks(max_hp, heal, repair_tag="sfRepairSea")
    s += micro_blocks(rng, max_hp, aa=True, ground=True, kite=kite, rotate=True, kinds=NAVAL_KINDS, rally="sfShipyard")
    s += tactic_blocks(NAVAL_KINDS, rally="sfShipyard", cohesion_tag=cohesion, contact_r=500, wave=4, wave_big=7)
    return s


def boat():
    s = naval_unit(160, 190, 4, kite=False, cohesion="sfFrigate")
    s.append(section("n1_escort", "Есть флагман -> эскорт фрегата, когда нет задачи",
                     f"not self.hasActiveWaypoint() and not self.hasFlag(id=3) and not self.hasFlag(id=4) and not self.hasFlag(id=7) and {exists('sfFrigate')} and {none_near('sfFrigate', 150)} and {none_near('sfContact', 500)}",
                     ["addWaypoint_type: guard", "addWaypoint_target_nearestUnit_tagged: sfFrigate",
                      "addWaypoint_target_nearestUnit_team: own", "addWaypoint_target_nearestUnit_maxRange: 9000",
                      "addWaypoint_target_mapMustBeReachable: true", "addWaypoint_maxTime: 30s"]))
    return s


def frigate():
    return naval_unit(850, 330, 21, kite=True, cohesion=None)


def building_intel():
    return intel_blocks(300) + [section("b_alarm", "Здание под атакой -> маяк тревоги, армия идёт на защиту",
                                        "self.hasTakenDamage(withinSeconds=1) and " + none_near("sfAlarm", 200),
                                        ["spawnUnits: sf_alarm"])]


def army_limit():
    # гибкий лимит: обычно army_cap, при огромном запасе — до army_cap_rich (деньги должны стать силой)
    return (f"(numberOfUnitsInTeam(withTag='sfArmy', lessThan={CFG['army_cap']}) or "
            f"numberOfUnitsInTeam(withTag='sfArmy', lessThan={CFG['army_cap_rich']}) and self.resource(type='credits') > 30000)")


def credits_expr(n):
    return f"self.resource(type='credits') > {n}"


def credits(n):
    return f"self.resource(type='credits') > {n}"


def count(tag, op, n):
    return f"numberOfUnitsInTeam(withTag='{tag}', {op}={n})"


def hq():
    s = []
    # Доход штаба (4 кр./с) — штатным механизмом игры: generation_resources в [core] (см. main)
    # Инженеры: экономика — основа превосходства
    s.append(section("e1_builder", "Инженеры №1-2 сразу: быстрее встают заводы и турели",
                     f"{count('sfBuilder','lessThan',3)} and {credits(260)}",
                     ["addResources: credits=-250", "produceUnits: sf_builder"]))
    s.append(section("e2_builder", "Инженер №3: при 2+ экстракторах или запасе денег",
                     f"{count('sfBuilder','lessThan',4)} and ({count('sfExtractor','greaterThan',1)} or {credits(1200)}) and {credits(400)}",
                     ["addResources: credits=-250", "produceUnits: sf_builder"]))
    s.append(section("e3_builder", "Инженер №4: при 5+ экстракторах или большом запасе",
                     f"{count('sfBuilder','lessThan',5)} and ({count('sfExtractor','greaterThan',4)} or {credits(2500)}) and {credits(500)}",
                     ["addResources: credits=-250", "produceUnits: sf_builder"]))
    s.append(section("e4_builder", "Инженеры №5-6: огромный запас -> строить заводы быстрее",
                     f"{count('sfBuilder','lessThan',7)} and {credits(8000)}",
                     ["addResources: credits=-250", "produceUnits: sf_builder"]))
    # Заводы: пропускная способность производства = скорость траты денег
    land = "sfLandFactory"
    site_land = "numberOfUnitsInTeam(withTag='sfSiteLand', lessThan=1)"
    site_air = "numberOfUnitsInTeam(withTag='sfSiteAir', lessThan=1)"
    s.append(section("p1_land", "Танковый завод №1 — сразу после штаба (защита от раннего раша)",
                     f"{site_land} and {count(land,'lessThan',1)} and {credits(620)}",
                     ["spawnUnits: sf_site_land(offsetY=110, offsetRandomX=60, offsetRandomY=30)"]))
    s.append(section("p2_land", "Танковый завод №2 — сразу, как достроен первый",
                     f"{site_land} and {count(land,'lessThan',2)} and {count(land,'greaterThan',0)} and {credits(900)}",
                     ["spawnUnits: sf_site_land(offsetX=-130, offsetRandomX=40, offsetRandomY=90)"]))
    army_n = "numberOfUnitsInTeam(withTag='sfArmy', greaterThan={})".format
    s.append(section("p3_air", "Авиазавод — при 4 экстракторах и армии 10+ (или запасе 3500)",
                     f"{site_air} and {count('sfAirFactory','lessThan',1)} and {count(land,'greaterThan',1)} and ({count('sfExtractor','greaterThan',3)} and {army_n(9)} or {credits(3500)}) and {credits(750)}",
                     ["spawnUnits: sf_site_air(offsetX=140, offsetRandomX=60, offsetRandomY=120)"]))
    s.append(section("p4_land", "Танковые заводы №3-5 — только когда армия уже есть (сначала юниты, потом заводы)",
                     f"{site_land} and {count(land,'greaterThan',1)} and ({count(land,'lessThan',3)} and {credits(3000)} and {army_n(11)} or {count(land,'lessThan',4)} and {credits(5000)} and {army_n(19)} or {count(land,'lessThan',5)} and {credits(7000)} and {army_n(29)})",
                     ["spawnUnits: sf_site_land(offsetY=-150, offsetRandomX=170, offsetRandomY=60)"]))
    s.append(section("p6_land", "Огромный запас (10000+) -> до 8 танковых заводов: деньги должны стать армией",
                     f"{site_land} and {count(land,'greaterThan',4)} and {count(land,'lessThan',8)} and {credits(10000)}",
                     ["spawnUnits: sf_site_land(offsetX=-220, offsetY=-60, offsetRandomX=200, offsetRandomY=220)"]))
    s.append(section("p7_air", "Огромный запас (15000+) -> до 3 авиазаводов",
                     f"{site_air} and {count('sfAirFactory','greaterThan',1)} and {count('sfAirFactory','lessThan',3)} and {credits(15000)}",
                     ["spawnUnits: sf_site_air(offsetX=230, offsetY=120, offsetRandomX=150, offsetRandomY=200)"]))
    s.append(section("p5_air", "Авиазавод №2 — при очень большом запасе",
                     f"{site_air} and {count('sfAirFactory','lessThan',2)} and {count('sfAirFactory','greaterThan',0)} and {credits(6000)} and {army_n(25)}",
                     ["spawnUnits: sf_site_air(offsetX=-150, offsetY=-150, offsetRandomX=80, offsetRandomY=80)"]))
    # Оборона штаба: турели — сила обороны, к которой отходит армия
    s.append(section("d1_turret", "Турели у штаба: 3 сразу (лучший ответ на ранний раш — 200 кр. за 600 HP и ПВО)",
                     f"numberOfUnitsInTeam(withTag='sfTurret', withinRange=260, lessThan=3) and numberOfUnitsInTeam(withTag='sfSiteTurret', withinRange=300, lessThan=1) and {credits(250)}",
                     ["spawnUnits: sf_site_turret(offsetY=-85, offsetRandomX=110, offsetRandomY=30)"]))
    s.append(section("d2_turret", "Враг у штаба или его авиация -> до 4 турелей",
                     f"numberOfUnitsInTeam(withTag='sfTurret', withinRange=260, lessThan=4) and numberOfUnitsInTeam(withTag='sfSiteTurret', withinRange=300, lessThan=1) and ({near('sfAlarm', 700)} or {exists('sfAirWarn')} or {near('sfContact', 700)}) and {credits(350)}",
                     ["spawnUnits: sf_site_turret(offsetX=-90, offsetRandomY=90)"]))
    s.append(section("x1_danger", "Врагов у штаба больше, чем защитников -> метка «база в опасности» (отзыв ударной группы)",
                     f"{enemy_power(550)} > {own_power(550)} + 2 and numberOfUnitsInTeam(withTag='sfDanger', withinRange=300, lessThan=1)",
                     ["spawnUnits: sf_danger"]))
    s += building_intel()
    return s


def land_factory():
    cap = CFG["army_cap"]
    base = army_limit()
    reserve = f"({count('sfExtractor','greaterThan',1)} or {credits(700)})"  # в самом начале — деньги на экстракторы
    s = []
    s.append(section("f1_emergency", "Враг у завода -> срочно тяжёлый танк (или лёгкий, если денег мало)",
                     f"self.customTimer(laterThanSeconds=8) and {base} and numberOfUnitsInEnemyTeam(withinRange=650, greaterThan=2) and {credits(560)}",
                     ["addResources: credits=-520", "produceUnits: sf_heavytank", "resetCustomTimer: true"]))
    s.append(section("f2_emergency_light", "Враг у завода, денег мало -> лёгкий танк",
                     f"self.customTimer(laterThanSeconds=6) and {base} and numberOfUnitsInEnemyTeam(withinRange=650, greaterThan=2) and {credits(240)}",
                     ["addResources: credits=-230", "produceUnits: sf_lighttank", "resetCustomTimer: true"]))
    calm = "numberOfUnitsInEnemyTeam(withinRange=650, lessThan=3)"
    s.append(section("f3_light_first", "Первые лёгкие танки: разведка и быстрая реакция",
                     f"self.customTimer(laterThanSeconds=8) and {base} and {calm} and {count('sfLight','lessThan',3)} and {credits(240)}",
                     ["addResources: credits=-230", "produceUnits: sf_lighttank", "resetCustomTimer: true"]))
    s.append(section("f4_aa", "Замечена авиация врага -> стрелки (бьют по воздуху)",
                     f"self.customTimer(laterThanSeconds=4) and {base} and {calm} and {exists('sfAirWarn')} and numberOfUnitsInTeam(withTag='sfInfantry', lessThan=14) and {credits(80)} and {reserve}",
                     ["addResources: credits=-70", "produceUnits: sf_infantry", "resetCustomTimer: true"]))
    s.append(section("f5_heavy", "Основа армии — тяжёлые танки (1 тяжёлый на 1 лёгкий)",
                     f"self.customTimer(laterThanSeconds=12) and {base} and {calm} and numberOfUnitsInTeam(withTag='sfHeavy') <= numberOfUnitsInTeam(withTag='sfLight') and {credits(560)} and {reserve}",
                     ["addResources: credits=-520", "produceUnits: sf_heavytank", "resetCustomTimer: true"]))
    s.append(section("f6_infantry", "Стрелки — дешёвый заслон (до половины числа танков)",
                     f"self.customTimer(laterThanSeconds=4) and {base} and {calm} and numberOfUnitsInTeam(withTag='sfInfantry') * 2 < numberOfUnitsInTeam(withTag='sfLight') + numberOfUnitsInTeam(withTag='sfHeavy') and {credits(80)} and {reserve}",
                     ["addResources: credits=-70", "produceUnits: sf_infantry", "resetCustomTimer: true"]))
    s.append(section("f7_light", "Лёгкие танки — если тяжёлых больше",
                     f"self.customTimer(laterThanSeconds=8) and {base} and {calm} and numberOfUnitsInTeam(withTag='sfHeavy') > numberOfUnitsInTeam(withTag='sfLight') and {credits(240)} and {reserve}",
                     ["addResources: credits=-230", "produceUnits: sf_lighttank", "resetCustomTimer: true"]))
    rich = f"{credits(2500)} and self.queueSize(lessThan=3) and {base}"
    s.append(section("f8_rich_heavy", "Запас > 2500 -> очередь без пауз: тяжёлые",
                     f"self.customTimer(laterThanSeconds=2) and {rich} and numberOfUnitsInTeam(withTag='sfHeavy') <= numberOfUnitsInTeam(withTag='sfLight') + 2",
                     ["addResources: credits=-520", "produceUnits: sf_heavytank", "resetCustomTimer: true"]))
    s.append(section("f9_rich_light", "Запас > 2500 -> очередь без пауз: лёгкие",
                     f"self.customTimer(laterThanSeconds=2) and {rich} and numberOfUnitsInTeam(withTag='sfHeavy') > numberOfUnitsInTeam(withTag='sfLight') + 2",
                     ["addResources: credits=-230", "produceUnits: sf_lighttank", "resetCustomTimer: true"]))
    s += building_intel()
    return s


def air_factory():
    cap = CFG["army_cap"]
    base = army_limit()
    s = []
    s.append(section("a1_jet_aa", "Вражеская авиация -> истребители (до 8)",
                     f"self.customTimer(laterThanSeconds=14) and {base} and {exists('sfAirWarn')} and numberOfUnitsInTeam(withTag='sfJetAll', lessThan=8) and {credits(480)}",
                     ["addResources: credits=-450", "produceUnits: sf_jet", "resetCustomTimer: true"]))
    s.append(section("a2_heli", "Ударные вертолёты — рейды по экономике врага (до 10)",
                     f"self.customTimer(laterThanSeconds=12) and {base} and numberOfUnitsInTeam(withTag='sfHeli', lessThan=10) and {credits(420)}",
                     ["addResources: credits=-380", "produceUnits: sf_helicopter", "resetCustomTimer: true"]))
    s.append(section("a3_jet", "Истребитель прикрытия: 1 на 3 вертолёта",
                     f"self.customTimer(laterThanSeconds=14) and {base} and numberOfUnitsInTeam(withTag='sfJetAll') * 3 < numberOfUnitsInTeam(withTag='sfHeli') and {credits(480)}",
                     ["addResources: credits=-450", "produceUnits: sf_jet", "resetCustomTimer: true"]))
    s.append(section("a2b_rich", "Запас > 3000 -> вертолёты без пауз (очередь до 2)",
                     f"self.customTimer(laterThanSeconds=3) and {base} and {credits(3000)} and self.queueSize(lessThan=2) and numberOfUnitsInTeam(withTag='sfHeli', lessThan=14)",
                     ["addResources: credits=-380", "produceUnits: sf_helicopter", "resetCustomTimer: true"]))
    s.append(section("a4_cargo", "Транспорт для десанта — только при большом запасе",
                     f"self.customTimer(laterThanSeconds=14) and {base} and {missing('sfCargo')} and numberOfUnitsInTeam(withTag='sfInfantry', greaterThan=5) and {credits(2000)}",
                     ["addResources: credits=-300", "produceUnits: sf_cargoheli", "resetCustomTimer: true"]))
    s += building_intel()
    return s


# ============================ МАРКЕРЫ ============================

MARKER_CORE = """[core]
name: {name}
displayText: {name}
tags: {tags}
class: CustomUnitMetadata
price: 0
maxHp: 1000
mass: 1
radius: 1
techLevel: 1
buildSpeed: 1s
isUnselectable: true
canNotBeDirectlyAttacked: true
canNotBeDamaged: true
disableAllUnitCollisions: true
showOnMinimap: false
ignoreInUnitCapCalculation: true
fogOfWarSightRange: 0
autoTriggerCheckRate: every8Frames

[graphics]
image: ROOT:units/sf_contact/contact.png
image_shadow: NONE
image_wreak: NONE
total_frames: 1

[attack]
canAttack: false

[movement]
movementType: NONE

[ai]
disableUse: true

"""


def marker(name, tags, header, actions):
    return f"# {header}\n" + MARKER_CORE.format(name=name, tags=tags) + "".join(actions)


def contact_marker(big):
    name = "sf_contact_big" if big else "sf_contact"
    tags = "sfContact, sfContactBig" if big else "sfContact, sfContactWeak"
    hdr = ("Метка КРУПНЫХ сил врага (6+ юнитов рядом). Цель только для больших волн."
           if big else "Метка контакта с врагом (слабая точка). Цель волн и рейдов. Живёт до 90 с.")
    a = []
    a.append(section("dedupe", "Не плодим дубли",
                     "self.timeAlive(withinSeconds=1) and numberOfUnitsInTeam(withTag='sfContact', withinRange=150, greaterThan=1)",
                     ["deleteSelf: true"]))
    a.append(section("clear", "Врагов рядом не осталось -> метка снимается",
                     "self.timeAlive(laterThanSeconds=10) and numberOfUnitsInEnemyTeam(withinRange=320, lessThan=1)",
                     ["deleteSelf: true"]))
    if big:
        a.append(section("weak", "Врагов стало мало -> слабая цель",
                         "self.timeAlive(laterThanSeconds=3) and numberOfUnitsInEnemyTeam(withinRange=350, lessThan=3)",
                         ["convertTo: sf_contact"]))
    else:
        a.append(section("big", "Врагов много -> крупные силы",
                         "numberOfUnitsInEnemyTeam(withinRange=350, greaterThan=5)",
                         ["convertTo: sf_contact_big"]))
    a.append(section("intel", "Враг держится тут 30+ с -> это его база/позиция: запомнить",
                     "self.timeAlive(laterThanSeconds=30) and numberOfUnitsInEnemyTeam(withinRange=350, greaterThan=2) and numberOfUnitsInTeam(withTag='sfIntel', withinRange=450, lessThan=1) and numberOfUnitsInTeam(withTag='sfBase', withinRange=700, lessThan=1)",
                     ["spawnUnits: sf_intel"]))
    a.append(section("expire", "Срок жизни", "self.timeAlive(laterThanSeconds=90)", ["deleteSelf: true"]))
    return marker(name, tags, hdr, a)


def intel_marker():
    a = []
    a.append(section("dedupe", "Не плодим дубли",
                     "self.timeAlive(withinSeconds=1) and numberOfUnitsInTeam(withTag='sfIntel', withinRange=400, greaterThan=1)",
                     ["deleteSelf: true"]))
    a.append(section("seen", "Враг ещё здесь -> память свежая", "numberOfUnitsInEnemyTeam(withinRange=380, greaterThan=0)",
                     ["resetCustomTimer: true"]))
    a.append(section("gone", "Врага нет 12 с (позиция уничтожена) -> забыть",
                     "self.customTimer(laterThanSeconds=12) and numberOfUnitsInEnemyTeam(withinRange=380, lessThan=1)",
                     ["deleteSelf: true"]))
    a.append(section("expire", "Срок жизни", "self.timeAlive(laterThanSeconds=360)", ["deleteSelf: true"]))
    return marker("sf_intel", "sfIntel", "Разведданные: база или укреплённая позиция врага. Цель больших волн. До 6 минут.", a)


def airwarn_marker():
    a = [section("expire", "Срок жизни", "self.timeAlive(laterThanSeconds=60)", ["deleteSelf: true"])]
    return marker("sf_airwarn", "sfAirWarn", "Замечена авиация врага: заводы строят ПВО, истребители идут на перехват. 60 с.", a)


def danger_marker():
    a = [section("seen", "Враг ещё у базы -> держим тревогу", "numberOfUnitsInEnemyTeam(withinRange=600, greaterThan=2)",
                 ["resetCustomTimer: true"]),
         section("gone", "Угроза снята 10 с -> отбой", "self.customTimer(laterThanSeconds=10)", ["deleteSelf: true"]),
         section("expire", "Срок жизни", "self.timeAlive(laterThanSeconds=120)", ["deleteSelf: true"])]
    return marker("sf_danger", "sfDanger", "База в опасности: ударная группа возвращается. Держится, пока враг у штаба.", a)


# ============================ ЗАПИСЬ ============================

def strip_ai(text):
    """Убирает все [hiddenAction_*] секции вместе с комментариями перед ними."""
    out, buf, skip = [], [], False
    for ln in text.splitlines():
        st = ln.strip()
        if st.startswith("#") or st == "":
            buf.append(ln)
            continue
        if st.startswith("["):
            skip = st.startswith("[hiddenAction_")
            if not skip:
                out += buf
            buf = []
            if not skip:
                out.append(ln)
            continue
        if not skip:
            out += buf
            out.append(ln)
        buf = []
    while out and out[-1].strip() == "":
        out.pop()
    # убрать хвостовые комментарии-заголовки ИИ
    while out and out[-1].lstrip().startswith("# ====="):
        out.pop()
    return "\n".join(out) + "\n"


def set_core(text, key, value):
    pat = re.compile(rf"^{key}:.*$", re.M)
    if pat.search(text):
        return pat.sub(f"{key}: {value}", text, count=1)
    return text.replace("[core]\n", f"[core]\n{key}: {value}\n", 1)


def write_unit(rel, sections, core=None):
    path = os.path.join(UNITS, rel)
    text = strip_ai(open(path, encoding="utf-8").read())
    for k, v in (core or {}).items():
        text = set_core(text, k, v)
    text += "\n# ===================== ИИ (сгенерировано tools/gen_ai.py) =====================\n"
    text += "\n".join(sections)
    open(path, "w", encoding="utf-8").write(text)


def write_new(rel, text):
    path = os.path.join(UNITS, rel)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    open(path, "w", encoding="utf-8").write(text)


def main():
    write_unit("sf_lighttank/sf_lighttank.ini", light_tank())
    write_unit("sf_heavytank/sf_heavytank.ini", heavy_tank())
    write_unit("sf_infantry/sf_infantry.ini", infantry())
    write_unit("sf_scout/sf_scout.ini", scout())
    write_unit("sf_helicopter/sf_helicopter.ini", helicopter())
    write_unit("sf_jet/sf_jet.ini", jet())
    write_unit("sf_jet_scout/sf_jet_scout.ini",
               scout(home="sfAirFactory", reach=False, explore=1800, conv="sf_jet", max_hp=150, heal=4))
    write_unit("sf_boat/sf_boat.ini", boat())
    write_unit("sf_frigate/sf_frigate.ini", frigate())
    write_unit("sf_hq/sf_hq.ini", hq(), core={"tags": "sfUnit, sfBuilding, sfHQ, sfBase, sfRepair, sfRally",
                                                  "generation_resources": "credits=4", "generation_delay": "60"})
    write_unit("sf_landfactory/sf_landfactory.ini", land_factory())
    write_unit("sf_airfactory/sf_airfactory.ini", air_factory())
    write_new("sf_contact/sf_contact.ini", contact_marker(big=False))
    write_new("sf_contact/sf_contact_big.ini", contact_marker(big=True))
    write_new("sf_intel/sf_intel.ini", intel_marker())
    write_new("sf_airwarn/sf_airwarn.ini", airwarn_marker())
    write_new("sf_danger/sf_danger.ini", danger_marker())
    print("ok")


if __name__ == "__main__":
    main()
