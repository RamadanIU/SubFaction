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

Наземная армия — дивизии с ролями (резерв/гарнизон/поиск/удар): схема описана
в разделе «ДИВИЗИИ». Ролевые варианты юнитов (sf_*_garrison/_patrol/_strike.ini)
целиком генерируются отсюда из базовых .ini.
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
    # дивизии (см. «ДИВИЗИИ» ниже)
    "div_min": 4,             # поисковая дивизия: минимум резервистов на сборном пункте
    "div_strike_min": 6,      # ударная, пока база врага неизвестна (охота за контактами)
    "div_strike": 10,         # ударная, обычный размер
    "div_max": 15,            # потолок: столько резервистов — дивизия уходит в любом случае
    "patrol_n": 4,            # поисковых юнитов меньше -> формируем поисковую дивизию
    "patrol_n_big": 9,        # ... при армии 30+ — вторая
    "post_full": 4,           # гарнизон поста: >= 4 укомплектован, < 3 нужен
    "strike_power": 16,       # сила ударной дивизии (сумма POWER) для штурма базы / крупных сил
    # паром инженеров (см. ferry())
    "ferry_wait": 25,         # ждать посадки второго инженера (с двумя на борту — 10 с)
    "ferry_escort_wait": 60,  # ждать сбора охраны не дольше (потом летит один)
    "ferry_flight": 150,      # рейс дольше -> отбой
    "ferry_hold": 90,         # висеть над высадкой (с охраной), пока не встанут турели
    # флот и высадки (см. «ФЛОТ»)
    "naval_cap": 16,          # кораблей (sfNaval) не больше
    "sea_cap": 10,            # вместимость десантного корабля
    "sea_full": 8,            # столько на борту -> отплытие сразу
    "sea_wait": 45,           # ... или 3+ на борту и ждали столько секунд
    "sea_wait_max": 90,       # ... или хоть кто-то на борту и ждали столько
    "sea_flight": 200,        # рейс дольше -> отбой
    "patrol_home": 150,       # патруль флота дальше 1000 от верфи дольше стольких секунд -> домой
}

# Сила юнитов для оценки соотношения сил (лёгкий танк = 1)
# (ПВО по земле не стреляет, но принимает огонь на себя — небольшой вес)
POWER = [("sfLight", 1.0), ("sfHeavy", 2.6), ("sfInfantry", 0.35), ("sfHeli", 1.4),
         ("sfJetAll", 1.2), ("sfTurret", 2.0), ("sfFrigate", 3.0), ("sfBoat", 0.9), ("sfAA", 0.4), ("sfSub", 1.6)]
GROUND_KINDS = ["sfLight", "sfHeavy", "sfInfantry", "sfAA", "sfTurret", "sfHeli"]
AIR_KINDS = ["sfHeli", "sfJetAll"]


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


def section(name, comment, trigger, body):
    lines = [f"# {comment}", f"[hiddenAction_{name}]", f"autoTrigger: if {trigger}"]
    lines += body
    return "\n".join(lines) + "\n"


def move_to(tag, kind="move", rng=9000, reach=True, max_time=None, clear=False, team="own"):
    b = []
    if clear:
        b.append("clearAllWaypoints: true")
    b += [f"addWaypoint_type: {kind}",
          f"addWaypoint_target_nearestUnit_tagged: {tag}",
          f"addWaypoint_target_nearestUnit_team: {team}",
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
                     f"not self.hasFlag(id=3) and not self.hasFlag(id=5) and self.hp(lessThan={hp_go}) and {exists(repair_tag)} and {none_near(repair_tag, 200)}",
                     ["addResources: setFlag=3, unsetFlag=4, unsetFlag=7"] + move_to(repair_tag, reach=reach, clear=True)))
    s.append(section("r4_resume", "Едем на ремонт, но маршрут потерян -> восстановить",
                     f"self.hasFlag(id=3) and not self.hasFlag(id=5) and not self.hasActiveWaypoint() and {none_near(repair_tag, 200)} and {exists(repair_tag)}",
                     move_to(repair_tag, reach=reach)))
    return s


def micro_blocks(rng, max_hp, aa, ground, kite, rotate, kinds, rally="sfBase", reach=True):
    """Микроконтроль одиночного юнита. aa/ground — по кому юнит МОЖЕТ стрелять
    (у каждого юнита один тип атаки: цели другого типа не выбираем)."""
    s = []
    can_hit = "" if (aa and ground) else (f" and not {{r}}.isFlying()" if ground else f" and {{r}}.isFlying()")
    hp_rot = int(max_hp * CFG["rotate_hp"])
    # Ответный огонь: в нас стреляют, а мы ни в кого -> бьём обидчика, если он в досягаемости
    r = "self.lastDamagedBy()"
    s.append(section("m1_counter", "Ответный огонь по обидчику (если он в радиусе стрельбы и нам по зубам)",
                     f"self.hasTakenDamage(withinSeconds=1) and not self.isAttacking() and not self.hasFlag(id=3) and not self.hasFlag(id=5) and (numberOfUnitsInTeam(withTag='sfArmy', greaterThan=11) or {near('sfBase', 500)}) and {r} != null and distanceBetween(self, {r}) < {rng + 30}" + can_hit.format(r=r),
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


def naval_tactics(kinds, rally, reach=True, cohesion_tag=None, contact_r=450, wave=None, wave_big=None):
    """Тактика флота (фрегаты): отход при перевесе врага, защита, бой, волны, сбор у верфи."""
    wk = [k for k in kinds if k not in ("sfTurret", "sfHeli", "sfJetAll")]
    wave = wave or CFG["wave"]
    wave_big = wave_big or CFG["wave_big"]
    free = "not self.hasActiveWaypoint() and not self.hasFlag(id=3) and not self.hasFlag(id=4) and not self.hasFlag(id=7)"
    s = []
    fr = CFG["fallback_ratio"]
    army = "numberOfUnitsInTeam(withTag='sfArmy')"
    s.append(section("t0_assault_join", "Армия большая -> корабли у верфи становятся ударной группой",
                     f"not self.hasFlag(id=3) and not self.hasFlag(id=4) and not self.hasFlag(id=7) and numberOfUnitsInTeam(withTag='sfDanger', lessThan=1) and {near(rally, 450)} and ({army} > 28 or {army} > 20 and {credits_expr(6000)}) and {own_power(450, wk)} >= {wave_big}",
                     ["addResources: setFlag=7", "clearAllWaypoints: true"]))
    s.append(section("t0_recall", "БАЗА В ОПАСНОСТИ -> ударная группа возвращается",
                     f"self.hasFlag(id=7) and numberOfUnitsInTeam(withTag='sfDanger', greaterThan=0) and not self.hasFlag(id=3)",
                     ["addResources: unsetFlag=7"] + move_to("sfDanger", kind="attackMove", reach=reach, clear=True)))
    s.append(section("t0_assault_base", "Ударная группа: на базу врага",
                     f"self.hasFlag(id=7) and not self.hasActiveWaypoint() and not self.hasFlag(id=3) and not self.hasFlag(id=4) and {exists('sfIntel')}",
                     move_to("sfIntel", kind="attackMove", reach=reach, max_time=120)))
    s.append(section("t0_assault_hunt", "Ударная группа: базы не знаем -> к ближайшей позиции врага",
                     f"self.hasFlag(id=7) and not self.hasActiveWaypoint() and not self.hasFlag(id=3) and not self.hasFlag(id=4) and {missing('sfIntel')} and {enemy_ref_global()} != null",
                     ["addWaypoint_type: attackMove", f"addWaypoint_target_fromReference: {enemy_ref_global()}", "addWaypoint_maxTime: 120s"]))
    s.append(section("t1_fallback", "Враг рядом сильнее -> отход к верфи",
                     f"not self.hasFlag(id=3) and not self.hasFlag(id=4) and {none_near('sfBase', CFG['base_safe'])} and {enemy_power(320)} > {own_power(320, kinds)} * {fr} + 1",
                     ["addResources: setFlag=4, unsetFlag=7"] + move_to(rally, reach=reach, clear=True)))
    s.append(section("t2_fallback_end", "Оторвались или дошли до своих -> отход окончен",
                     f"self.hasFlag(id=4) and ({near(rally, 250)} or {near('sfBase', 350)} or numberOfUnitsInEnemyTeam(withinRange=450, lessThan=1))",
                     ["addResources: unsetFlag=4"]))
    s.append(section("t3_defend", "Атакована своя постройка -> на защиту",
                     f"{free} and {near('sfAlarm', 1000)}",
                     move_to("sfAlarm", kind="attackMove", rng=1000, reach=reach, max_time=40)))
    er = CFG["engage_ratio"]
    s.append(section("t4_engage", "Контакт рядом: вступаем, если у базы или своих не меньше",
                     f"{free} and {none_near('sfAlarm', 1000)} and {near('sfContact', contact_r)} and ({near('sfBase', 600)} or {own_power(300, kinds)} >= {enemy_power(contact_r)} * {er})",
                     move_to("sfContact", kind="attackMove", rng=contact_r, reach=reach, max_time=30)))
    if cohesion_tag:
        s.append(section("t5_cohesion", "Оторвались от группы на марше -> подтянуться",
                         f"not self.hasFlag(id=3) and not self.hasFlag(id=4) and numberOfUnitsInEnemyTeam(withinRange=320, lessThan=1) and {own_power(160, kinds)} < 2.5 and {near(cohesion_tag, 600)} and {none_near(rally, 400)}",
                         move_to(cohesion_tag, reach=reach, rng=600, max_time=3, clear=True)))
    at_rally = f"{free} and {none_near('sfAlarm', 1000)} and {none_near('sfContact', contact_r)} and {near(rally, 350)}"
    s.append(section("t6_wave_weak", f"ВОЛНА: у верфи сила >= {wave} -> удар по слабой цели",
                     f"{at_rally} and {exists('sfContactWeak')} and {own_power(400, wk)} >= {wave}",
                     move_to("sfContactWeak", kind="attackMove", reach=reach, max_time=150)))
    s.append(section("t7_wave_base", f"ВОЛНА: у верфи сила >= {wave_big} -> удар по базе врага",
                     f"{at_rally} and {exists('sfIntel')} and {own_power(400, wk)} >= {wave_big}",
                     move_to("sfIntel", kind="attackMove", reach=reach, max_time=180)))
    s.append(section("t11_regroup", "Нет задачи -> к верфи",
                     f"{free} and {none_near('sfAlarm', 1000)} and {none_near('sfContact', contact_r)} and {none_near(rally, 300)} and {exists(rally)}",
                     move_to(rally, reach=reach)))
    return s


# ============================ ДИВИЗИИ (наземная армия) ============================
#
# В RW нет объектов «отряд» и памяти юнита, поэтому:
#  * РОЛЬ юнита хранится в его ТИПЕ. Для каждого наземного типа генерируются ролевые
#    варианты (sf_heavytank_strike и т.п.: те же характеристики из базового .ini, другие
#    теги и ИИ). Смена роли — convertTo. Так роли можно СЧИТАТЬ: numberOfUnitsInTeam(
#    withTag='sfStrikeHeavy', withinRange=...) — сила своей дивизии рядом.
#  * СОСТОЯНИЯ — флаги: 2 разведчик, 3 ремонт, 4 отход, 7 отозван на защиту базы (sfDanger).
#  * ОБЩИЕ ЦЕЛИ — невидимые метки. Все юниты дивизии стоят рядом, поэтому «ближайшая
#    метка» у них одна и та же — дивизия идёт вместе, а не разбредается.
#
# Роли (тег роли + тег роль+вид: sfStrike, sfStrikeHeavy, sfStrikeLight, sfStrikeInf, sfStrikeAA):
#  РЕЗЕРВ (базовый тип, sfReserve) — новые юниты. Собираются на сборном пункте СВОЕГО
#    завода (метка sf_muster; общей точки сбора у штаба больше нет), обороняют базу рядом
#    и формируют дивизии.
#  ГАРНИЗОН (sfGarrison) — защита штаба и аванпостов. У каждой базы — метка-пост
#    (sf_post_need «нужен гарнизон» / sf_post «укомплектован»; пост ставит любой наземный
#    юнит, оказавшийся у штаба/аванпоста/строящейся точки экспансии sfPoint без поста). Резервисты переходят в гарнизон
#    поодиночке: пехота, тяжёлые (с 10+ армии), ПВО (при угрозе с воздуха), пока есть
#    sf_post_need и гарнизон < 5 на базу. Гарнизон стоит у поста, бьёт врага у базы.
#  ПОИСК (sfPatrol) — 4-6 быстрых (лёгкие, тяжёлый, ПВО; без пехоты). 1 дивизия,
#    2 при армии 30+. Цикл: ближайшее свободное месторождение sfPoolFree (расчистка
#    пути инженерам) -> ближайшая строящаяся точка экспансии sfPoint (прикрыть, поставить
#    пост) -> точка разведки sf_explore -> месторождение... Бьёт слабые
#    цели, отмечает базы врага (sf_intel), первой идёт на тревогу.
#  УДАР (sfStrike) — 6-15 смешанных. База врага (sfIntel) или крупные силы — только при
#    силе дивизии >= strike_power; иначе слабые цели; если и их нет — дивизия ждёт на
#    сборном пункте следующую (так получаются ВОЛНЫ из 1-2 дивизий, а не ком и не
#    поодиночке). Целей не знаем -> поиск (ближайший враг, затем sf_explore).
#  ФОРМИРОВАНИЕ: резервист на сборном пункте ставит метку-приказ sf_order_patrol /
#    sf_order_strike (живёт 3 с); ВСЕ резервисты рядом с приказом разом меняют роль.
#    (Если бы каждый решал сам по счётчику, счётчик падал бы от первых же конверсий.)
#    Поиск: резерв >= 4, из них 2+ лёгких. Удар: резерв >= 10 (>= 6, пока база врага
#    неизвестна); при угрозе с воздуха — только с ПВО в составе; резерв >= 15 — уходит
#    в любом случае (верхняя граница дивизии).
#  РОСПУСК: поредевшая дивизия (< 3 своей роли рядом; ПВО без танков) возвращается к
#    базе и снова становится резервом — вливается в следующую дивизию.
#  ПВО (sf_aatank) в дивизии не воюет с землёй: держится за тяжёлым (или лёгким) танком
#    своей дивизии (waypoint guard), под огнём наземных без своих танков рядом — отход.

ROLE_TAG = {"garrison": "sfGarrison", "patrol": "sfPatrol", "strike": "sfStrike"}
ROLE_LABEL = {"garrison": "гарнизон", "patrol": "поиск", "strike": "удар"}
GROUND = {
    "sf_lighttank": dict(kind="Light", hp=150, rng=175, heal=4, kite=True, rotate=True, roles=("patrol", "strike")),
    "sf_heavytank": dict(kind="Heavy", hp=475, rng=205, heal=12, kite=True, rotate=True, roles=("garrison", "patrol", "strike")),
    "sf_infantry": dict(kind="Inf", hp=40, rng=135, heal=2, kite=False, rotate=False, roles=("garrison", "strike")),
    "sf_aatank": dict(kind="AA", hp=140, rng=230, heal=4, kite=False, rotate=False, roles=("garrison", "patrol", "strike")),
}
ROLE_TAGS_ALL = {"sfReserve"} | {t + k for t in ROLE_TAG.values() for k in ("", "Light", "Heavy", "Inf", "AA")}
DIV_POWER = {"Heavy": 2.6, "Light": 1.0, "Inf": 0.35, "AA": 0.4}
FREE = "not self.hasActiveWaypoint() and not self.hasFlag(id=3) and not self.hasFlag(id=4) and not self.hasFlag(id=5)"
ABOARD_NOT = "not self.hasFlag(id=5)"   # флаг 5 — «на борту транспорта» (события enteredTransport/leftTransport)


def role_power(rt, r):
    """Сила своей дивизии (юниты той же роли) в радиусе r."""
    return "(" + " + ".join(f"numberOfUnitsInTeam(withTag='{rt}{k}', withinRange={r}) * {w}" for k, w in DIV_POWER.items()) + ")"


def bases_n():
    # что охраняет гарнизон: штаб, аванпосты и строящиеся точки экспансии (sfPoint)
    return "(numberOfUnitsInTeam(withTag='sfHQ') + numberOfUnitsInTeam(withTag='sfOutpost') + numberOfUnitsInTeam(withTag='sfPoint'))"


def ground_common(p):
    aa = p["kind"] == "AA"
    s = intel_blocks(CFG["sight"])
    s.append(section("pp_post", "У штаба/аванпоста/точки экспансии нет поста гарнизона -> поставить пост (метку «нужен гарнизон»)",
                     f"({near('sfHQ', 220)} or {near('sfOutpost', 220)} or {near('sfPoint', 220)}) and {none_near('sfPost', 400)}",
                     ["spawnUnits: sf_post_need"]))
    s += repair_blocks(p["hp"], p["heal"])
    s += micro_blocks(p["rng"], p["hp"], aa=aa, ground=not aa, kite=p["kite"], rotate=p["rotate"], kinds=GROUND_KINDS)
    return s


def transport_events(landed_flag):
    """Десант: флаг 5 «на борту» (все действия с маршрутами молчат). После высадки маршруты
    сброшены; landed_flag=True — ставим флаг 9 «только что высадились» (резерв решит, кем стать)."""
    out = "addResources: unsetFlag=5, unsetFlag=8, setFlag=9" if landed_flag else "addResources: unsetFlag=5, unsetFlag=8"
    return ["# Сели в транспорт (десантный корабль / вертолёт) -> «на борту»\n[hiddenAction_e_in]\n"
            "autoTriggerOnEvent: enteredTransport\naddResources: setFlag=5, unsetFlag=3, unsetFlag=4, unsetFlag=7\nresetCustomTimer: true\n",
            "# Высадились -> снова на земле: маршруты, взятые на борту, сбросить\n[hiddenAction_e_out]\n"
            f"autoTriggerOnEvent: leftTransport\n{out}\nclearAllWaypoints: true\n",
            section("e_stuck", "Страховка: «на борту» дольше 5 мин (событие высадки потерялось) -> снять флаг 5",
                    "self.hasFlag(id=5) and self.customTimer(laterThanSeconds=300)",
                    ["addResources: unsetFlag=5"])]


def explore_blocks(cond):
    """Поиск: общая точка разведки sf_explore (случайная, до ~1000 от группы: движок не
    считает юниты в радиусе > 1000), одна на дивизию."""
    return [section("x1_explore_new", "Целей нет -> новая точка разведки",
                    f"{FREE} and {cond} and {none_near('sfExplore', 1000)}",
                    ["spawnUnits: sf_explore(offsetRandomX=700, offsetRandomY=700)"]),
            section("x2_explore_go", "Целей нет -> к точке разведки (вся дивизия к одной метке)",
                    f"{FREE} and {cond} and {near('sfExplore', 1000)}",
                    move_to("sfExplore", kind="attackMove", rng=1000, max_time=45))]


def reserve_unit(unit, p):
    """Базовый тип = РЕЗЕРВ: сборный пункт, оборона дома, формирование дивизий."""
    k = p["kind"]
    aa = k == "AA"
    s = ground_common(p) + transport_events(landed_flag=True)
    # --- десант (десантный корабль sf_seatransport, ИИ — seatransport()) ---
    s.append(section("l0_board", "Десантный корабль у сборного пункта зовёт на борт (метка sf_board_call) -> садимся",
                     f"not self.hasActiveWaypoint() and not self.hasFlag(id=3) and {ABOARD_NOT} and {near('sfBoardCall', 350)} and numberOfUnitsInEnemyTeam(withinRange=400, lessThan=1)",
                     ["addWaypoint_type: loadInto", "addWaypoint_target_nearestUnit_tagged: sfSeaTransport",
                      "addWaypoint_target_nearestUnit_team: own", "addWaypoint_target_nearestUnit_maxRange: 450",
                      "addWaypoint_target_mapMustBeReachable: false", "addWaypoint_maxTime: 30s"]))
    landed_fight = f"(numberOfUnitsInEnemyTeam(withinRange=600, greaterThan=0) or {near('sfIntel', 1000)})"
    s.append(section("l1_landed_strike", "Высадились у врага (враг рядом / его база) -> ударная дивизия: штурм",
                     f"self.hasFlag(id=9) and {ABOARD_NOT} and {landed_fight}",
                     ["addResources: unsetFlag=9", "clearAllWaypoints: true", f"convertTo: {unit}_strike"]))
    s.append(section("l2_landed_patrol", "Высадились на свободном острове -> " + ("поисковая дивизия: зачистка месторождений, прикрытие инженеров" if "patrol" in p["roles"] else "ударная дивизия"),
                     f"self.hasFlag(id=9) and {ABOARD_NOT} and numberOfUnitsInEnemyTeam(withinRange=600, lessThan=1) and {none_near('sfIntel', 1000)}",
                     ["addResources: unsetFlag=9", "clearAllWaypoints: true", f"convertTo: {unit}_{'patrol' if 'patrol' in p['roles'] else 'strike'}"]))
    if aa:
        s.append(section("v3_air", "Авиация врага рядом -> на перехват", f"{FREE} and {near('sfAirWarn', 900)}",
                         move_to("sfAirWarn", kind="attackMove", rng=900, max_time=20)))
    else:
        s.append(section("v1_danger", "База в опасности -> резерв на защиту",
                         f"{FREE} and {near('sfDanger', 1000)} and {none_near('sfDanger', 300)}",
                         move_to("sfDanger", kind="attackMove", rng=1000, max_time=30)))
        s.append(section("v2_alarm", "Атакована постройка рядом -> резерв на защиту", f"{FREE} and {near('sfAlarm', 900)}",
                         move_to("sfAlarm", kind="attackMove", rng=900, max_time=30)))
        s.append(section("v3_engage", "Враг у базы -> бить (резерв дерётся только дома)",
                         f"{FREE} and {near('sfContact', 450)} and {near('sfBase', 600)}",
                         move_to("sfContact", kind="attackMove", rng=450, max_time=20)))
    s.append(section("v4_muster", "Нет задачи -> на сборный пункт своего завода (общей точки сбора нет)",
                     f"{FREE} and {none_near('sfMuster', 220)} and {exists('sfMuster')}",
                     move_to("sfMuster", max_time=60)))
    s.append(section("v4b_home", "Заводов нет -> к ближайшей базе",
                     f"{FREE} and {missing('sfMuster')} and {none_near('sfBase', 300)} and {exists('sfBase')}",
                     move_to("sfBase", max_time=60)))
    at_muster = near("sfMuster", 250)
    no_order = none_near("sfOrder", 400)
    # --- гарнизон: поодиночке ---
    if "garrison" in p["roles"]:
        gate = {"Inf": f"numberOfUnitsInTeam(withTag='sfGarrisonInf') < {bases_n()} * 3",
                "Heavy": f"numberOfUnitsInTeam(withTag='sfArmy', greaterThan=10) and numberOfUnitsInTeam(withTag='sfGarrisonHeavy') < {bases_n()} * 2",
                "AA": f"{exists('sfAirWarn')} and numberOfUnitsInTeam(withTag='sfGarrisonAA') < {bases_n()}"}[k]
        s.append(section("o1_garrison", "Базе нужен гарнизон -> в гарнизон (по одному, до 5 на базу)",
                         f"not self.hasFlag(id=3) and {ABOARD_NOT} and {at_muster} and {no_order} and {exists('sfPostNeed')} and numberOfUnitsInTeam(withTag='sfGarrison') < {bases_n()} * 5 and {gate}",
                         ["clearAllWaypoints: true", f"convertTo: {unit}_garrison"]))
    # --- приказы: вся группа разом ---
    if "patrol" in p["roles"]:
        s.append(section("o2_patrol", "Приказ «поиск» рядом -> в поисковую дивизию",
                         f"not self.hasFlag(id=3) and {ABOARD_NOT} and {near('sfOrderPatrol', 280)}",
                         ["clearAllWaypoints: true", "addResources: unsetFlag=4, unsetFlag=7", f"convertTo: {unit}_patrol"]))
    if "strike" in p["roles"]:
        s.append(section("o3_strike", "Приказ «удар» рядом -> в ударную дивизию",
                         f"not self.hasFlag(id=3) and {ABOARD_NOT} and {near('sfOrderStrike', 280)} and {none_near('sfOrderPatrol', 400)}",
                         ["clearAllWaypoints: true", "addResources: unsetFlag=4, unsetFlag=7", f"convertTo: {unit}_strike"]))
    R = "numberOfUnitsInTeam(withTag='sfReserve', withinRange=250)"
    calm = "numberOfUnitsInEnemyTeam(withinRange=450, lessThan=1)"
    ready = f"not self.hasFlag(id=3) and {ABOARD_NOT} and {none_near('sfBoardCall', 400)} and {at_muster} and {no_order} and {calm}"
    pn, pb = CFG["patrol_n"], CFG["patrol_n_big"]
    lights = "numberOfUnitsInTeam(withTag='sfLight', withinRange=250, greaterThan=1)"
    patrol_need = (f"(numberOfUnitsInTeam(withTag='sfPatrol', lessThan={pn}) or numberOfUnitsInTeam(withTag='sfPatrol', lessThan={pb}) "
                   f"and numberOfUnitsInTeam(withTag='sfArmy', greaterThan=30)) and {lights}")
    # отрицание patrol_need (раскрыто вручную): приказы «поиск» и «удар» не появляются одновременно
    no_patrol_need = (f"(numberOfUnitsInTeam(withTag='sfPatrol', greaterThan={pn - 1}) and (numberOfUnitsInTeam(withTag='sfPatrol', greaterThan={pb - 1}) "
                      f"or numberOfUnitsInTeam(withTag='sfArmy', lessThan=31)) or numberOfUnitsInTeam(withTag='sfLight', withinRange=250, lessThan=2))")
    aa_ok = f"({missing('sfAirWarn')} or {near('sfAA', 250)} or {R} >= 8)"
    s.append(section("o4_call_patrol", f"Сборный пункт: резерв >= {CFG['div_min']}, 2+ лёгких, поисковых мало -> приказ «поиск»",
                     f"{ready} and {patrol_need} and {R} >= {CFG['div_min']} and {aa_ok}",
                     ["spawnUnits: sf_order_patrol"]))
    aa_ok = f"({missing('sfAirWarn')} or {near('sfAA', 250)})"
    dm, ds, dx = CFG["div_strike_min"], CFG["div_strike"], CFG["div_max"]
    s.append(section("o5_call_strike", f"Сборный пункт: резерв >= {ds} (>= {dm}, пока база врага неизвестна; >= {dx} — в любом случае) -> приказ «удар»",
                     f"{ready} and {no_patrol_need} and ({R} >= {dx} or {R} >= {ds} and {aa_ok} or {R} >= {dm} and {missing('sfIntel')} and {aa_ok})",
                     ["spawnUnits: sf_order_strike"]))
    if k == "Light":
        s.append(section("s0_scout", "Нет данных о базе врага и нет разведчика -> один лёгкий танк уходит в разведку",
                         f"{FREE} and {near('sfMuster', 400)} and {missing('sfIntel')} and {missing('sfScoutGround')} and numberOfUnitsInTeam(withTag='sfGround', greaterThan=1) and {none_near('sfOrder', 400)}",
                         ["convertTo: sf_scout"]))
    if k == "Inf":
        s.append(section("g8_board", "Десант: садимся в транспорт на сборном пункте",
                         f"{FREE} and {none_near('sfAlarm', 1000)} and {none_near('sfContact', 450)} and {near('sfMuster', 400)} and {near('sfCargo', 350)}",
                         ["addWaypoint_type: loadInto", "addWaypoint_target_nearestUnit_tagged: sfCargo",
                          "addWaypoint_target_nearestUnit_team: own", "addWaypoint_target_nearestUnit_maxRange: 350",
                          "addWaypoint_maxTime: 20s"]))
    return s


def garrison_unit(unit, p):
    aa = p["kind"] == "AA"
    s = ground_common(p)
    s.append(section("g1_post", "Не у поста -> к базе, которой нужен гарнизон",
                     f"{FREE} and {none_near('sfPost', 220)} and {exists('sfPostNeed')}",
                     move_to("sfPostNeed", max_time=90)))
    s.append(section("g2_post", "Не у поста, всем хватает -> к ближайшему посту",
                     f"{FREE} and {none_near('sfPost', 220)} and {missing('sfPostNeed')} and {exists('sfPost')}",
                     move_to("sfPost", max_time=90)))
    s.append(section("g3_nobase", "Постов (баз) не осталось -> обратно в резерв",
                     f"not self.hasFlag(id=3) and {missing('sfPost')}",
                     ["clearAllWaypoints: true", f"convertTo: {unit}"]))
    if aa:
        s.append(section("g5_air", "Авиация врага у базы -> перехват", f"{FREE} and {near('sfAirWarn', 600)}",
                         move_to("sfAirWarn", kind="attackMove", rng=600, max_time=15)))
    else:
        s.append(section("g4_alarm", "Атакована постройка базы -> на защиту", f"{FREE} and {near('sfAlarm', 600)}",
                         move_to("sfAlarm", kind="attackMove", rng=600, max_time=20)))
        s.append(section("g5_engage", "Враг у поста -> бить (недалеко: потом назад к посту)",
                         f"{FREE} and {near('sfContact', 450)} and {near('sfPost', 300)}",
                         move_to("sfContact", kind="attackMove", rng=450, max_time=15)))
    return s


def division_unit(unit, p, role):
    """Поисковая или ударная дивизия."""
    k = p["kind"]
    aa = k == "AA"
    rt = ROLE_TAG[role]
    s = ground_common(p) + transport_events(landed_flag=False)
    no_order = none_near("sfOrder", 400)
    fr, er = CFG["fallback_ratio"], CFG["engage_ratio"]
    if not aa:
        s.append(section("d0_recall", "БАЗА В ОПАСНОСТИ -> дивизия возвращается (враг попадёт в клещи)",
                         f"not self.hasFlag(id=3) and not self.hasFlag(id=4) and {ABOARD_NOT} and not self.hasFlag(id=7) and {exists('sfDanger')} and {none_near('sfDanger', 600)}",
                         ["addResources: setFlag=7"] + move_to("sfDanger", kind="attackMove", clear=True)))
        s.append(section("d0_recall_end", "Дошли до базы или угроза снята -> отзыв окончен",
                         f"self.hasFlag(id=7) and ({missing('sfDanger')} or {near('sfDanger', 600)})",
                         ["addResources: unsetFlag=7"]))
    s.append(section("d1_fallback", "Враг рядом сильнее -> отход к ближайшей базе (турели, гарнизон, ремонт)",
                     f"not self.hasFlag(id=3) and not self.hasFlag(id=4) and {ABOARD_NOT} and {none_near('sfBase', CFG['base_safe'])} and {enemy_power(320)} > {own_power(320, GROUND_KINDS)} * {fr} + 1",
                     ["addResources: setFlag=4"] + move_to("sfBase", clear=True)))
    s.append(section("d2_fallback_end", "Дошли до базы или оторвались -> отход окончен",
                     f"self.hasFlag(id=4) and ({near('sfBase', 350)} or numberOfUnitsInEnemyTeam(withinRange=450, lessThan=1))",
                     ["addResources: unsetFlag=4"]))
    s.append(section("d3_intel", "Видим много врагов вдали от своих баз -> отметить базу врага",
                     f"numberOfUnitsInEnemyTeam(withinRange={CFG['sight']}, greaterThan=3) and {none_near('sfIntel', 500)} and {none_near('sfBase', 700)}",
                     ["spawnUnits: sf_intel"]))
    if aa:
        # ПВО: держится за танком своей дивизии; землю не атакует; один — к базе и в резерв
        tanks_far = f"{none_near(rt + 'Heavy', 700)} and {none_near(rt + 'Light', 700)}"
        s.append(section("a1_guard_heavy", "Прикрывать тяжёлый танк своей дивизии (держаться рядом, не лезть вперёд)",
                         f"{FREE} and {near(rt + 'Heavy', 700)}",
                         ["addWaypoint_type: guard", f"addWaypoint_target_nearestUnit_tagged: {rt}Heavy",
                          "addWaypoint_target_nearestUnit_team: own", "addWaypoint_target_nearestUnit_maxRange: 700",
                          "addWaypoint_maxTime: 15s"]))
        s.append(section("a2_guard_light", "Тяжёлых нет -> прикрывать лёгкий танк своей дивизии",
                         f"{FREE} and {none_near(rt + 'Heavy', 700)} and {near(rt + 'Light', 700)}",
                         ["addWaypoint_type: guard", f"addWaypoint_target_nearestUnit_tagged: {rt}Light",
                          "addWaypoint_target_nearestUnit_team: own", "addWaypoint_target_nearestUnit_maxRange: 700",
                          "addWaypoint_maxTime: 15s"]))
        s.append(section("a3_ground_fire", "Бьют с земли, а своих танков рядом нет -> отход (ПВО по земле не стреляет)",
                         f"self.hasTakenDamage(withinSeconds=1) and not self.hasFlag(id=3) and not self.hasFlag(id=4) and self.lastDamagedBy() != null and not self.lastDamagedBy().isFlying() and {none_near(rt + 'Heavy', 250)} and {none_near(rt + 'Light', 250)} and {none_near('sfBase', 400)}",
                         ["addResources: setFlag=4"] + move_to("sfBase", clear=True)))
        s.append(section("a4_alone", "Танков дивизии нет -> к базе",
                         f"{FREE} and {tanks_far} and {none_near('sfBase', 400)}",
                         move_to("sfBase", max_time=60)))
        s.append(section("a5_disband", "Без танков у базы -> снова резерв",
                         f"{FREE} and {tanks_far} and {near('sfBase', 400)} and {no_order}",
                         ["clearAllWaypoints: true", f"convertTo: {unit}"]))
        return s
    own_n = f"numberOfUnitsInTeam(withTag='{rt}', withinRange=350, lessThan=3)"
    s.append(section("d4_weak_home", "Дивизия поредела (< 3) -> к базе на пополнение",
                     f"{FREE} and {own_n} and {none_near('sfBase', 400)} and {no_order}",
                     move_to("sfBase", max_time=90)))
    s.append(section("d5_disband", "Поредевшая дивизия у базы -> в резерв (вольётся в следующую)",
                     f"{FREE} and {own_n} and {near('sfBase', 400)} and {no_order}",
                     ["clearAllWaypoints: true", f"convertTo: {unit}"]))
    alarm_r = 1000 if role == "patrol" else 800
    s.append(section("d6_alarm", "Атакована своя постройка -> на защиту", f"{FREE} and {near('sfAlarm', alarm_r)}",
                     move_to("sfAlarm", kind="attackMove", rng=alarm_r, max_time=40)))
    cr = 500 if role == "patrol" else 450
    idle = f"{FREE} and {none_near('sfAlarm', alarm_r)}"   # тревога важнее остальных задач
    s.append(section("d7_engage", "Контакт рядом и своих не меньше -> бой",
                     f"{idle} and {near('sfContact', cr)} and {own_power(300, GROUND_KINDS)} >= {enemy_power(cr)} * {er}",
                     move_to("sfContact", kind="attackMove", rng=cr, max_time=30)))
    if role == "patrol":
        # (радиус в условиях движок ограничивает 1000; без радиуса — вся карта)
        pool_far = "numberOfUnitsInTeam(withTag='sfPoolFree', greaterThan=0, allTeams=true)"
        at_pool = "numberOfUnitsInTeam(withTag='sfPoolFree', withinRange=350, greaterThan=0, allTeams=true)"
        no_pool = "numberOfUnitsInTeam(withTag='sfPoolFree', lessThan=1, allTeams=true)"
        s.append(section("p1_weak", "Слабая цель (экономика врага) в 1000 -> уничтожить",
                         f"{idle} and {near('sfContactWeak', 1000)} and numberOfUnitsInTeam(withTag='{rt}', withinRange=300, greaterThan=2)",
                         move_to("sfContactWeak", kind="attackMove", rng=1000, max_time=60)))
        # Маршрут по месту (памяти нет): месторождение -> строящаяся точка экспансии -> разведка -> ...
        at_point = near("sfPoint", 400)
        calm_route = f"{idle} and {none_near('sfContactWeak', 1000)}"
        s.append(section("p2_pool", "К ближайшему свободному месторождению: расчистить путь инженерам",
                         f"{calm_route} and {pool_far} and numberOfUnitsInTeam(withTag='sfPoolFree', withinRange=350, lessThan=1, allTeams=true) and {none_near('sfPoint', 400)}",
                         move_to("sfPoolAccess", kind="attackMove", max_time=50, team="any", reach=True)))
        s.append(section("p3_point", "С месторождения -> к строящейся точке экспансии (прикрыть инженеров, поставить пост)",
                         f"{calm_route} and ({at_pool} or {no_pool}) and {exists('sfPoint')} and {none_near('sfPoint', 400)}",
                         move_to("sfPoint", kind="attackMove", max_time=60)))
        s += explore_blocks(f"{none_near('sfAlarm', alarm_r)} and {none_near('sfContactWeak', 1000)} and ({at_point} or ({at_pool} or {no_pool}) and {missing('sfPoint')})")
    else:
        sp = role_power(rt, 350)
        big = CFG["strike_power"]
        allin = "numberOfUnitsInTeam(withTag='sfArmy', greaterThan=100)"
        s.append(section("s1_base", f"Сила дивизии >= {big} (или армия у лимита) -> штурм базы врага (по суше не дойти -> s_noreach: высадка)",
                         f"{idle} and {exists('sfIntel')} and ({sp} >= {big} or {allin})",
                         move_to("sfIntel", kind="attackMove", max_time=150) + ["addWaypoint_triggerActionIfFailed: s_noreach"]))
        # Высадка: база врага за водой (остров). Флаг 8 «нужна высадка» + метка sf_need_landing:
        # верфь строит десантный корабль, он встаёт у сборного пункта и зовёт на борт.
        s.append(section("s1_land_board", "Нужна высадка и десантный корабль зовёт на борт -> садимся",
                         f"self.hasFlag(id=8) and not self.hasActiveWaypoint() and not self.hasFlag(id=3) and {ABOARD_NOT} and {near('sfBoardCall', 1000)}",
                         ["addWaypoint_type: loadInto", "addWaypoint_target_nearestUnit_tagged: sfSeaTransport",
                          "addWaypoint_target_nearestUnit_team: own", "addWaypoint_target_nearestUnit_maxRange: 1000",
                          "addWaypoint_target_mapMustBeReachable: false", "addWaypoint_maxTime: 40s"]))
        s.append(section("s1_land_call", "Нужна высадка -> метка для верфи и десантного корабля (обновляется)",
                         f"self.hasFlag(id=8) and {ABOARD_NOT} and {none_near('sfNeedLanding', 600)}",
                         ["spawnUnits: sf_need_landing"]))
        s.append(section("s1_land_wait", "Нужна высадка -> ждать десантный корабль на сборном пункте",
                         f"self.hasFlag(id=8) and {idle} and {none_near('sfBoardCall', 1000)} and {none_near('sfMuster', 250)} and {exists('sfMuster')}",
                         move_to("sfMuster", max_time=90)))
        s.append(section("s1_land_clear", "Базы врага больше не знаем / транспорт строить негде -> высадка не нужна",
                         f"self.hasFlag(id=8) and {ABOARD_NOT} and ({missing('sfIntel')} or {missing('sfShipyard')} and {missing('sfSeaTransport')})",
                         ["addResources: unsetFlag=8"]))
        s.append(section("s2_big", f"Сила дивизии >= {big} -> удар по крупным силам врага",
                         f"{idle} and {exists('sfContactBig')} and {sp} >= {big} and {missing('sfIntel')}",
                         move_to("sfContactBig", kind="attackMove", max_time=120)))
        s.append(section("s3_weak", "Слабая цель -> удар",
                         f"{idle} and {exists('sfContactWeak')} and {sp} >= 4 and ({sp} < {big} or {missing('sfIntel')} and {missing('sfContactBig')})",
                         move_to("sfContactWeak", kind="attackMove", max_time=120)))
        s.append(section("s4_wait", f"Для базы/крупных сил слабы, слабых целей нет -> ждать на сборном пункте следующую дивизию (волна)",
                         f"{idle} and {sp} < {big} and {missing('sfContactWeak')} and ({exists('sfIntel')} or {exists('sfContactBig')}) and {none_near('sfMuster', 250)} and {exists('sfMuster')} and not {allin}",
                         move_to("sfMuster", max_time=120)))
        unknown = f"{missing('sfIntel')} and {missing('sfContact')}"
        s.append(section("s5_hunt", "Целей не знаем -> к ближайшему врагу",
                         f"{idle} and {unknown} and {enemy_ref_global()} != null",
                         ["addWaypoint_type: attackMove", f"addWaypoint_target_fromReference: {enemy_ref_global()}", "addWaypoint_maxTime: 120s"]))
        s += explore_blocks(f"{none_near('sfAlarm', alarm_r)} and {unknown} and {enemy_ref_global()} == null")
        s.append("# База врага по суше недостижима (остров) -> флаг 8 «нужна высадка»\n[hiddenAction_s_noreach]\naddResources: setFlag=8\n")
    if k in ("Light", "Inf"):
        s.append(section("d8_cohesion", "Оторвался от дивизии на марше -> подтянуться к тяжёлым",
                         f"not self.hasFlag(id=3) and not self.hasFlag(id=4) and {ABOARD_NOT} and numberOfUnitsInEnemyTeam(withinRange=320, lessThan=1) and numberOfUnitsInTeam(withTag='{rt}', withinRange=160, lessThan=3) and {near(rt + 'Heavy', 700)} and {none_near('sfMuster', 300)}",
                         move_to(rt + "Heavy", rng=700, max_time=3, clear=True)))
    return s


def write_role_variants(unit, p, base_tags):
    """Ролевые варианты = копия базового .ini (без ИИ) с другим именем, тегами и ИИ."""
    src = os.path.join(UNITS, unit, unit + ".ini")
    body = strip_ai(open(src, encoding="utf-8").read())
    for role in p["roles"]:
        rt = ROLE_TAG[role]
        name = f"{unit}_{role}"
        text = set_core(body, "name", name)
        text = set_core(text, "tags", ", ".join(base_tags + [rt, rt + p["kind"]]))
        m = re.search(r"^displayText:\s*(.*)$", text, re.M)
        if m:
            text = set_core(text, "displayText", f"{m.group(1)} ({ROLE_LABEL[role]})")
        secs = garrison_unit(unit, p) if role == "garrison" else division_unit(unit, p, role)
        head = (f"# СГЕНЕРИРОВАНО tools/gen_ai.py из {unit}.ini: роль «{ROLE_LABEL[role]}».\n"
                f"# Не править вручную: характеристики меняются в {unit}.ini, затем python3 tools/gen_ai.py\n")
        text = head + text + "\n# ===================== ИИ (сгенерировано tools/gen_ai.py) =====================\n" + "\n".join(secs)
        write_new(f"{unit}/{name}.ini", text)


def write_ground(unit, p):
    rel = f"{unit}/{unit}.ini"
    txt = open(os.path.join(UNITS, rel), encoding="utf-8").read()
    tags = [t.strip() for t in re.search(r"^tags:(.*)$", txt, re.M).group(1).split(",")]
    base_tags = [t for t in tags if t and t not in ROLE_TAGS_ALL]
    write_unit(rel, reserve_unit(unit, p), core={"tags": ", ".join(base_tags + ["sfReserve"])})
    write_role_variants(unit, p, base_tags)


def scout(home="sfMuster", reach=True, explore=1400, conv="sf_lighttank", max_hp=150, heal=4, kind="move"):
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
    s.append(section("s5_rejoin", "Вернулся с данными -> снова в строй (в резерв)",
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
    s.append(escort_section("h4b_escort", free))
    s.append(convoy_section("h4c_convoy", free, reach=False))
    at_home = f"{free} and {none_near('sfContact', 600)} and {near('sfAirFactory', 450)}"
    s.append(section("h5_raid", "РЕЙД: звено >= 3 бьёт слабую цель (экономика врага), обходя крупные силы",
                     f"{at_home} and {exists('sfContactWeak')} and numberOfUnitsInTeam(withTag='sfHeli', withinRange=350, greaterThan=2)",
                     move_to("sfContactWeak", kind="attackMove", reach=False, max_time=120)))
    s.append(section("h6_support", "Звено >= 4 -> поддержка ударной дивизии (держится над её тяжёлыми танками)",
                     f"{at_home} and {exists('sfStrikeHeavy')} and numberOfUnitsInTeam(withTag='sfHeli', withinRange=350, greaterThan=3)",
                     ["addWaypoint_type: guard", "addWaypoint_target_nearestUnit_tagged: sfStrikeHeavy",
                      "addWaypoint_target_nearestUnit_team: own", "addWaypoint_target_nearestUnit_maxRange: 9000",
                      "addWaypoint_maxTime: 60s"]))
    s.append(section("h7_regroup", "Нет задачи -> сбор у авиазавода",
                     f"{free} and {none_near('sfContact', 600)} and {none_near('sfAirFactory', 400)} and {exists('sfAirFactory')}",
                     move_to("sfAirFactory", reach=False)))
    return s


def jet():
    """Истребитель бьёт ТОЛЬКО авиацию: перехват и прикрытие; наземные контакты не его цель."""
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
    r = enemy_ref(400)
    s.append(section("j3_air_near", "Вражеская авиация рядом -> атаковать её",
                     f"{free} and {r} != null and {r}.isFlying()",
                     attack_ref(r)))
    s.append(section("j4_intercept", "Замечена вражеская авиация -> перехват",
                     f"{free} and {exists('sfAirWarn')}",
                     move_to("sfAirWarn", kind="attackMove", reach=False, max_time=40)))
    s.append(escort_section("j4b_escort", free))
    s.append(convoy_section("j4c_convoy", free, reach=False))
    s.append(section("j5_escort", "Прикрытие вертолётов от авиации",
                     f"{free} and {exists('sfHeli')} and {none_near('sfHeli', 200)}",
                     ["addWaypoint_type: guard", "addWaypoint_target_nearestUnit_tagged: sfHeli",
                      "addWaypoint_target_nearestUnit_team: own", "addWaypoint_target_nearestUnit_maxRange: 9000",
                      "addWaypoint_maxTime: 30s"]))
    s.append(section("j6_cover", "Вертолётов нет -> прикрытие ударной дивизии от авиации",
                     f"{free} and {missing('sfHeli')} and {exists('sfStrikeHeavy')} and {none_near('sfStrikeHeavy', 250)}",
                     ["addWaypoint_type: guard", "addWaypoint_target_nearestUnit_tagged: sfStrikeHeavy",
                      "addWaypoint_target_nearestUnit_team: own", "addWaypoint_target_nearestUnit_maxRange: 9000",
                      "addWaypoint_maxTime: 30s"]))
    s.append(section("j7_regroup", "Нет задачи -> сбор у авиазавода",
                     f"{free} and {none_near('sfAirFactory', 400)} and {exists('sfAirFactory')}",
                     move_to("sfAirFactory", reach=False)))
    return s


def heli_scout():
    """Разведывательный вертолёт: облетает СВОБОДНЫЕ месторождения (метки sf_pool_unscouted —
    «давно не проверяли»), ищет у них врага (метка контакта -> месторождение «опасно», инженеры
    туда не едут), отмечает базы врага. Боя избегает. Месторождения проверены -> разведка местности."""
    s = []
    s += intel_blocks(CFG["sight"])
    s.append(section("k0_intel", "Видим много врагов вдали от своих баз -> отметить базу врага",
                     f"numberOfUnitsInEnemyTeam(withinRange={CFG['sight']}, greaterThan=3) and {none_near('sfIntel', 500)} and {none_near('sfBase', 700)}",
                     ["spawnUnits: sf_intel"]))
    s += repair_blocks(170, 4, repair_tag="sfRepairAir", reach=False)
    s.append(section("k1_evade", "Под огнём вдали от баз -> не ввязываться: уходить к авиазаводу",
                     f"self.hasTakenDamage(withinSeconds=1) and not self.hasFlag(id=3) and not self.hasFlag(id=4) and {none_near('sfBase', 400)}",
                     ["addResources: setFlag=4"] + move_to("sfAirFactory", reach=False, clear=True)))
    s.append(section("k2_evade_end", "Оторвались / дома -> снова в поиск",
                     f"self.hasFlag(id=4) and ({near('sfAirFactory', 300)} or {near('sfBase', 300)} or numberOfUnitsInEnemyTeam(withinRange=500, lessThan=1) and self.hp(greaterThan=110))",
                     ["addResources: unsetFlag=4"]))
    free = "not self.hasActiveWaypoint() and not self.hasFlag(id=3) and not self.hasFlag(id=4)"
    unscouted = "numberOfUnitsInTeam(withTag='sfPoolUnscouted', greaterThan=0, allTeams=true)"
    s.append(section("k3_pool", "К ближайшему непроверенному свободному месторождению",
                     f"{free} and {unscouted}",
                     move_to("sfPoolUnscouted", team="any", reach=False, max_time=60)))
    s.append(section("k4_explore", "Все свободные месторождения проверены -> разведка местности (ищем новые и врага)",
                     f"{free} and numberOfUnitsInTeam(withTag='sfPoolUnscouted', lessThan=1, allTeams=true)",
                     ["addWaypoint_type: move", "addWaypoint_position_offsetFromSelf: 0,0",
                      "addWaypoint_position_randomOffsetFromSelf: 1500,1500", "addWaypoint_maxTime: 40s"]))
    return s


def convoy_section(name, free, reach=True):
    """Охрана десантного корабля в рейсе (метка sf_convoy_call)."""
    return section(name, "Десантный корабль в рейсе (метка вызова) -> охранять его (guard)",
                   f"{free} and {exists('sfConvoyCall')} and ({near('sfSeaTransport', 1000)} or {near('sfShipyard', 900)} or {near('sfConvoyCall', 900)})",
                   ["addWaypoint_type: guard", "addWaypoint_target_nearestUnit_tagged: sfSeaTransport",
                    "addWaypoint_target_nearestUnit_team: own", "addWaypoint_target_nearestUnit_maxRange: 9000",
                    f"addWaypoint_target_mapMustBeReachable: {'true' if reach else 'false'}", "addWaypoint_maxTime: 20s"])


# ============================ ПАРОМ ИНЖЕНЕРОВ ============================
# Инженер ходит только по суше. Если свободные месторождения на карте есть, а по суше ни одно
# не достижимо, инженер ставит себе флаг 8 «нужна переброска» и ждёт у штаба (sf_builder.ini).
# Схема:
#  1. Ждущий инженер ставит у штаба метку sf_need_ferry (живёт 20 с, инженер обновляет).
#     Есть метка -> штаб заказывает авиазавод раньше обычного (p3b_air), авиазавод у штаба
#     строит паром sf_cargoheli_ferry (тег sfFerry, 2 места, берёт только sfBuilder): 1 паром,
#     второй — если первый в рейсе и денег много.
#  2. Паром стоит над штабом. Инженер с флагом 8 в 500 от парома сам садится (loadInto).
#  3. Паром с грузом вызывает охрану (метки sf_ferry_call: свободные вертолёты и истребители
#     у авиазавода/штаба/парома встают в guard на паром), ждёт второго инженера (10-25 с) и сбора
#     охраны (до 60 с), затем летит к ближайшему СВОБОДНОМУ месторождению (sfPoolFree: не занятому
#     точкой, не опасному). Метки вызова ставятся весь рейс — охрана идёт с паромом.
#  4. Над месторождением (врагов в 300 нет, под нами суша) — высадка. Инженеры дальше сами:
#     точка экспансии (турели + ПВО -> экстракторы -> аванпост -> заводы).
#  5. Паром с охраной висит над высадкой, пока не встанут 2 турели (до 90 с), потом домой.
#  6. Отбой (урон до 50%, перевес врага, рейс > 150 с, цели нет): с грузом к штабу (нет штаба —
#     к своей базе), ждёт там 60 с (ремонт, охрана) и пробует снова; свободных месторождений не осталось —
#     высаживает инженеров у базы.
# Флаги парома: 2 — рейс (летит / висит над высадкой), 5 — отбой. customTimer — секундомер этапа.

def escort_section(name, free):
    """Охрана парома: свободные вертолёты/истребители у авиазавода, штаба или самого парома."""
    return section(name, "Паром инженеров в рейсе (метка вызова) -> охранять его (guard), пока рейс не окончен",
                   f"{free} and {exists('sfFerryCall')} and ({near('sfFerry', 450)} or {near('sfAirFactory', 450)} or {near('sfHQ', 600)})",
                   ["addWaypoint_type: guard", "addWaypoint_target_nearestUnit_tagged: sfFerry",
                    "addWaypoint_target_nearestUnit_team: own", "addWaypoint_target_nearestUnit_maxRange: 9000",
                    "addWaypoint_maxTime: 20s"])


def ferry():
    s = []
    s += intel_blocks(CFG["sight"])
    s.append(section("r1_heal", "Ремонт у своей базы / авиазавода",
                     f"self.hp(lessThan=249) and ({near('sfRepair', 240)} or {near('sfRepairAir', 240)})",
                     ["addResources: hp=6"]))
    loaded = "self.transportingCount(greaterThan=0)"
    empty = "self.transportingCount(lessThan=1)"
    unloading = "self.isTransportUnloading()"
    timer = "self.customTimer(laterThanSeconds={})".format
    pool_free = "numberOfUnitsInTeam(withTag='sfPoolFree', greaterThan=0, allTeams=true)"
    # только СВОБОДНОЕ месторождение: над своими экстракторами (sfPoolBusy) у штаба не высаживаем;
    # цель по пути стала занятой/опасной -> f5 перенацелит на другое свободное
    at_pool = "numberOfUnitsInTeam(withTag='sfPoolFree', withinRange=110, greaterThan=0, allTeams=true)"
    to_pool = (move_to("sfPoolFree", team="any", reach=False, max_time=120)
               + ["addWaypoint_triggerActionIfFailed: f_abort"])
    # отбой — к штабу (там ремонт и ждут инженеры); штаба нет -> f10b к любой своей базе
    abort = ["addResources: setFlag=5, unsetFlag=2", "resetCustomTimer: true"] + move_to("sfHQ", reach=False, clear=True)
    air_near = "(numberOfUnitsInTeam(withTag='sfHeli', withinRange=260) + numberOfUnitsInTeam(withTag='sfJet', withinRange=260))"
    air_all = "(numberOfUnitsInTeam(withTag='sfHeli') + numberOfUnitsInTeam(withTag='sfJet'))"
    escort_ok = (f"({air_near} > 1 or {air_near} >= {air_all}) and "
                 f"({missing('sfAirWarn')} or {near('sfJet', 260)} or {missing('sfJet')})")
    s.append(section("f1_call", "С грузом или в рейсе -> метка вызова охраны (обновляется по пути)",
                     f"({loaded} or self.hasFlag(id=2)) and {none_near('sfFerryCall', 450)}",
                     ["spawnUnits: sf_ferry_call"]))
    s.append(section("f2_idle", "Пустой и не в рейсе -> секундомер стоит (после посадки считает время ожидания)",
                     f"{empty} and not self.hasFlag(id=2) and not self.hasFlag(id=5)",
                     ["resetCustomTimer: true"]))
    s.append(section("f3_abort", f"Рейс с грузом: урон до 50%, перевес врага или рейс > {CFG['ferry_flight']} с -> отбой, к своей базе",
                     f"self.hasFlag(id=2) and {loaded} and not {unloading} and (self.hp(lessThan=125) or {timer(CFG['ferry_flight'])} or {enemy_power(260)} > {own_power(260, AIR_KINDS)} + 1)",
                     abort))
    s.append(section("f4_drop", "Над свободным месторождением, врагов рядом нет, под нами суша -> высадка инженеров",
                     f"self.hasFlag(id=2) and {loaded} and not {unloading} and {at_pool} and numberOfUnitsInEnemyTeam(withinRange=300, lessThan=1) and not self.isOverLiquid()",
                     ["clearAllWaypoints: true", "startUnloadingTransport: true", "resetCustomTimer: true"]))
    s.append(section("f5_route", "Рейс с грузом, маршрута нет, а свободного месторождения под нами нет -> к ближайшему свободному (нет такого -> отбой)",
                     f"self.hasFlag(id=2) and {loaded} and not self.hasActiveWaypoint() and not {unloading} and numberOfUnitsInTeam(withTag='sfPoolFree', withinRange=110, lessThan=1, allTeams=true)",
                     to_pool))
    s.append(section("f6_hold_end", f"Высадили: висим над точкой с охраной, пока не встанут 2 турели (до {CFG['ferry_hold']} с) -> домой",
                     f"self.hasFlag(id=2) and {empty} and not {unloading} and ({timer(CFG['ferry_hold'])} or numberOfUnitsInTeam(withTag='sfTurret', withinRange=400, greaterThan=1) or self.hp(lessThan=125))",
                     ["addResources: unsetFlag=2"] + move_to("sfHQ", reach=False, clear=True)))
    s.append(section("f7_depart", f"Вылет: инженер на борту ({CFG['ferry_wait']} с на посадку второго), охрана собралась (или ждали {CFG['ferry_escort_wait']} с), паром цел",
                     f"not self.hasFlag(id=2) and not self.hasFlag(id=5) and {loaded} and not {unloading} and self.hp(greaterThan=200) and {pool_free} and (self.transportingCount(greaterThan=1) and {timer(10)} or {timer(CFG['ferry_wait'])}) and ({escort_ok} or {timer(CFG['ferry_escort_wait'])})",
                     ["addResources: setFlag=2", "resetCustomTimer: true"] + to_pool))
    s.append(section("f8_unload_home", "Свободных месторождений не осталось, а инженеры на борту -> высадить у своей базы",
                     f"not self.hasFlag(id=2) and {loaded} and not {unloading} and {near('sfBase', 250)} and numberOfUnitsInTeam(withTag='sfPoolFree', lessThan=1, allTeams=true)",
                     ["clearAllWaypoints: true", "startUnloadingTransport: true"]))
    s.append(section("f9_abort_end", "Отбой: у базы переждали 60 с (ремонт, охрана) -> снова можно вылетать",
                     f"self.hasFlag(id=5) and ({empty} or {near('sfBase', 250)} and {timer(60)})",
                     ["addResources: unsetFlag=5"]))
    s.append(section("f10_abort_go", "Отбой, маршрут потерян -> к штабу",
                     f"self.hasFlag(id=5) and not self.hasActiveWaypoint() and {none_near('sfBase', 250)} and {exists('sfHQ')}",
                     move_to("sfHQ", reach=False)))
    s.append(section("f10b_abort_base", "Отбой, штаба нет -> к ближайшей своей базе",
                     f"self.hasFlag(id=5) and not self.hasActiveWaypoint() and {none_near('sfBase', 250)} and {missing('sfHQ')} and {exists('sfBase')}",
                     move_to("sfBase", reach=False)))
    s.append(section("f11_park", "Пустой, без рейса -> стоянка над штабом (там ждут инженеры)",
                     f"{empty} and not self.hasFlag(id=2) and not self.hasFlag(id=5) and not self.hasActiveWaypoint() and {exists('sfHQ')} and {none_near('sfHQ', 150)}",
                     move_to("sfHQ", reach=False)))
    s.append("# Цель рейса не найдена (свободных месторождений нет) -> отбой\n[hiddenAction_f_abort]\n" + "\n".join(abort) + "\n")
    return s


# ============================ ФЛОТ ============================
# Верфь строится СРАЗУ, если у штаба есть вода (пробы sf_site_ship_probe). Состав:
#  * катер (ПВО) и подлодка — сразу: разведка и патруль акватории (подлодка — единственная
#    защита от вражеских подлодок: торпеды бьют подводные и надводные цели);
#  * десантный корабль sf_seatransport (воздушная подушка: выезжает на берег) — сразу третьим:
#    высадки на острова. Два вида рейса:
#      ОСТРОВ (флаг 7): инженер не может доехать ни до одного свободного месторождения (метка
#        sf_need_ferry) -> корабль у сборного пункта забирает инженеров и резерв, высаживает у
#        ближайшего свободного месторождения; резерв после высадки -> поисковая дивизия (зачистка
#        острова, прикрытие инженеров), инженеры ставят точку экспансии;
#      ДЕСАНТ (флаг 6): ударная дивизия не может дойти до базы врага по суше (метка
#        sf_need_landing) -> корабль забирает ударную дивизию и резерв, высаживает у базы врага.
#    В рейсе корабль ставит метки sf_convoy_call: катера, подлодки, фрегаты, вертолёты и
#    истребители охраняют его.
#  * дальше фрегаты (флагманы), катера эскорта, подлодки — по пропорциям.
# Флаги десантного корабля: 2 — рейс, 5 — отбой (возврат), 6 — десант на базу врага, 7 — остров.

NAVAL_KINDS = ["sfBoat", "sfFrigate", "sfSub", "sfTurret"]


def naval_patrol(prefix, free, rng=800):
    """Патруль/разведка акватории: случайные точки вокруг себя; ушли от верфи дальше 1000
    дольше patrol_home с -> домой. Секундомер сбрасывается у верфи."""
    ph = CFG["patrol_home"]
    return [section(f"{prefix}_ptimer", "У верфи -> секундомер патруля сброшен",
                    f"{near('sfShipyard', 1000)}", ["resetCustomTimer: true"]),
            section(f"{prefix}_phome", f"Патрулируем далеко от верфи дольше {ph} с -> домой (ремонт, доклад)",
                    f"{free} and self.customTimer(laterThanSeconds={ph}) and {exists('sfShipyard')}",
                    move_to("sfShipyard", max_time=90)),
            section(f"{prefix}_patrol", "Нет задачи -> патруль и разведка акватории (случайная точка рядом)",
                    f"{free}",
                    ["addWaypoint_type: attackMove", "addWaypoint_position_offsetFromSelf: 0,0",
                     f"addWaypoint_position_randomOffsetFromSelf: {rng},{rng}", "addWaypoint_maxTime: 35s"])]


def naval_intel(name):
    return section(name, "Видим много врагов вдали от своих баз -> отметить базу врага",
                   f"numberOfUnitsInEnemyTeam(withinRange={CFG['sight']}, greaterThan=3) and {none_near('sfIntel', 500)} and {none_near('sfBase', 700)}",
                   ["spawnUnits: sf_intel"])


def boat():
    """Зенитный катер: бьёт только авиацию -> охрана десантного корабля, эскорт фрегата,
    без фрегата — патруль и разведка акватории."""
    s = []
    s += intel_blocks(CFG["sight"])
    s.append(naval_intel("n0_intel"))
    s += repair_blocks(160, 4, repair_tag="sfRepairSea")
    s += micro_blocks(190, 160, aa=True, ground=False, kite=False, rotate=False, kinds=NAVAL_KINDS, rally="sfShipyard")
    free = "not self.hasActiveWaypoint() and not self.hasFlag(id=3) and not self.hasFlag(id=4)"
    s.append(section("n0_fallback", "Бьют с воды/земли, фрегата и подлодки рядом нет -> к верфи (катер по ним не стреляет)",
                     f"self.hasTakenDamage(withinSeconds=1) and not self.hasFlag(id=3) and not self.hasFlag(id=4) and self.lastDamagedBy() != null and not self.lastDamagedBy().isFlying() and {none_near('sfFrigate', 250)} and {none_near('sfSub', 250)} and {none_near('sfBase', 400)}",
                     ["addResources: setFlag=4"] + move_to("sfShipyard", clear=True)))
    s.append(section("n0_fallback_end", "Отход окончен",
                     f"self.hasFlag(id=4) and ({near('sfShipyard', 300)} or numberOfUnitsInEnemyTeam(withinRange=450, lessThan=1))",
                     ["addResources: unsetFlag=4"]))
    s.append(section("n1_intercept", "Авиация врага рядом -> перехват",
                     f"{free} and {near('sfAirWarn', 700)}",
                     move_to("sfAirWarn", kind="attackMove", rng=700, max_time=20)))
    s.append(convoy_section("n2_convoy", free))
    s.append(section("n3_escort", "Есть флагман -> ПВО-эскорт фрегата",
                     f"{free} and {exists('sfFrigate')}",
                     ["addWaypoint_type: guard", "addWaypoint_target_nearestUnit_tagged: sfFrigate",
                      "addWaypoint_target_nearestUnit_team: own", "addWaypoint_target_nearestUnit_maxRange: 9000",
                      "addWaypoint_target_mapMustBeReachable: true", "addWaypoint_maxTime: 20s"]))
    s += naval_patrol("n4", f"{free} and {missing('sfFrigate')}", rng=900)
    return s


def sub():
    """Подлодка: торпеды по подводным и надводным целям. Охота на вражеские подлодки и корабли,
    охрана десантного корабля, патруль и разведка акватории."""
    s = []
    s += intel_blocks(CFG["sight"], aa_spotter=False)
    s.append(naval_intel("u0_intel"))
    s += repair_blocks(420, 10, repair_tag="sfRepairSea")
    s += micro_blocks(240, 420, aa=False, ground=True, kite=False, rotate=False, kinds=NAVAL_KINDS, rally="sfShipyard")
    free = "not self.hasActiveWaypoint() and not self.hasFlag(id=3) and not self.hasFlag(id=4)"
    fr, er = CFG["fallback_ratio"], CFG["engage_ratio"]
    s.append(section("u1_fallback", "Враг рядом сильнее -> отход к верфи",
                     f"not self.hasFlag(id=3) and not self.hasFlag(id=4) and {none_near('sfBase', CFG['base_safe'])} and {enemy_power(320)} > {own_power(320, NAVAL_KINDS)} * {fr} + 1",
                     ["addResources: setFlag=4"] + move_to("sfShipyard", clear=True)))
    s.append(section("u2_fallback_end", "Оторвались или дошли до своих -> отход окончен",
                     f"self.hasFlag(id=4) and ({near('sfShipyard', 300)} or numberOfUnitsInEnemyTeam(withinRange=450, lessThan=1))",
                     ["addResources: unsetFlag=4"]))
    s.append(section("u3_defend", "Атакована верфь/постройка у воды -> на защиту",
                     f"{free} and {near('sfAlarm', 900)}",
                     move_to("sfAlarm", kind="attackMove", rng=900, max_time=40)))
    s.append(convoy_section("u4_convoy", free))
    s.append(section("u5_engage", "Контакт рядом и своих не меньше -> атака",
                     f"{free} and {near('sfContact', 450)} and ({near('sfShipyard', 700)} or {own_power(300, NAVAL_KINDS)} >= {enemy_power(450)} * {er})",
                     move_to("sfContact", kind="attackMove", rng=450, max_time=30)))
    s += naval_patrol("u6", free, rng=800)
    return s


def frigate():
    s = []
    s += intel_blocks(CFG["sight"])
    s.append(naval_intel("n0_intel"))
    s += repair_blocks(850, 21, repair_tag="sfRepairSea")
    s += micro_blocks(330, 850, aa=False, ground=True, kite=True, rotate=True, kinds=NAVAL_KINDS, rally="sfShipyard")
    s += naval_tactics(NAVAL_KINDS, rally="sfShipyard", contact_r=500, wave=4, wave_big=7)
    return s


def seatransport():
    """Десантный корабль (см. «ФЛОТ»)."""
    s = []
    s += intel_blocks(CFG["sight"])
    cap = CFG["sea_cap"]
    s.append(section("r1_heal", "Ремонт у верфи / своей базы",
                     f"self.hp(lessThan={SEA_HP - 1}) and ({near('sfRepairSea', 260)} or {near('sfRepair', 260)})",
                     [f"addResources: hp={max(6, SEA_HP // 60)}"]))
    loaded = "self.transportingCount(greaterThan=0)"
    empty = "self.transportingCount(lessThan=1)"
    unloading = "self.isTransportUnloading()"
    timer = "self.customTimer(laterThanSeconds={})".format
    pool_free = "numberOfUnitsInTeam(withTag='sfPoolFree', greaterThan=0, allTeams=true)"
    no_pool = "numberOfUnitsInTeam(withTag='sfPoolFree', lessThan=1, allTeams=true)"
    at_pool = "numberOfUnitsInTeam(withTag='sfPoolFree', withinRange=160, greaterThan=0, allTeams=true)"
    home = "not self.hasFlag(id=2) and not self.hasFlag(id=5)"
    hp_ok = f"self.hp(greaterThan={int(SEA_HP * 0.6)})"
    hp_bad = f"self.hp(lessThan={int(SEA_HP * 0.4)})"
    abort = ["addResources: setFlag=5, unsetFlag=2", "resetCustomTimer: true"] + move_to("sfShipyard", reach=False, clear=True)
    need_island = f"({exists('sfNeedFerry')} or self.hasFlag(id=7))"
    need_enemy = f"({exists('sfNeedLanding')} or self.hasFlag(id=6)) and {exists('sfIntel')}"
    s.append(section("c1_convoy", "В рейсе -> метка вызова охраны (флот и авиация идут с нами)",
                     f"self.hasFlag(id=2) and {none_near('sfConvoyCall', 400)}",
                     ["spawnUnits: sf_convoy_call"]))
    s.append(section("c2_timer", "Пустой и не в рейсе -> секундомер стоит (после первой посадки считает ожидание)",
                     f"{empty} and {home}",
                     ["resetCustomTimer: true"]))
    # --- погрузка у сборного пункта ---
    s.append(section("c3_island_call", "Инженер не может доехать до свободных месторождений (острова) -> погрузка: зовём на борт",
                     f"{home} and {near('sfMuster', 300)} and {need_island} and {pool_free} and self.transportingCount(lessThan={cap}) and {none_near('sfBoardCall', 200)}",
                     ["spawnUnits: sf_board_call", "addResources: setFlag=7, unsetFlag=6"]))
    s.append(section("c4_enemy_call", "Ударной дивизии не дойти до базы врага по суше -> погрузка десанта",
                     f"{home} and not self.hasFlag(id=7) and {near('sfMuster', 300)} and {need_enemy} and self.transportingCount(lessThan={cap}) and {none_near('sfBoardCall', 200)}",
                     ["spawnUnits: sf_board_call", "addResources: setFlag=6"]))
    s.append(section("c5_to_muster", "Нужна высадка -> к сборному пункту танкового завода (там резерв и инженеры)",
                     f"{home} and not self.hasActiveWaypoint() and ({need_island} and {pool_free} or {need_enemy}) and {none_near('sfMuster', 200)} and {exists('sfMuster')}",
                     move_to("sfMuster", reach=False, max_time=90)))
    depart = f"({count_t('greaterThan', CFG['sea_full'] - 1)} or {count_t('greaterThan', 2)} and {timer(CFG['sea_wait'])} or {timer(CFG['sea_wait_max'])})"
    s.append(section("c6_go_island", "ОТПЛЫТИЕ на остров: на борту 8+ (или 3+ и ждали 45 с, или ждали 90 с) -> к ближайшему свободному месторождению",
                     f"{home} and self.hasFlag(id=7) and {loaded} and not {unloading} and {hp_ok} and {pool_free} and {depart}",
                     ["addResources: setFlag=2", "resetCustomTimer: true"]
                     + move_to("sfPoolFree", team="any", reach=False, max_time=150, clear=True) + ["addWaypoint_triggerActionIfFailed: c_abort"]))
    s.append(section("c7_go_enemy", "ОТПЛЫТИЕ десанта: на борту 8+ (или 3+ и ждали 45 с, или ждали 90 с) -> к базе врага",
                     f"{home} and self.hasFlag(id=6) and not self.hasFlag(id=7) and {loaded} and not {unloading} and {hp_ok} and {exists('sfIntel')} and {depart}",
                     ["addResources: setFlag=2", "resetCustomTimer: true"]
                     + move_to("sfIntel", reach=False, max_time=180, clear=True) + ["addWaypoint_triggerActionIfFailed: c_abort"]))
    # --- рейс ---
    s.append(section("c8_drop_pool", "Остров: у свободного месторождения на суше -> высадка",
                     f"self.hasFlag(id=2) and self.hasFlag(id=7) and {loaded} and not {unloading} and {at_pool} and not self.isOverLiquid()",
                     ["clearAllWaypoints: true", "startUnloadingTransport: true", "resetCustomTimer: true"]))
    s.append(section("c9_drop_enemy", "Десант: у базы врага на суше -> высадка",
                     f"self.hasFlag(id=2) and {loaded} and not {unloading} and not self.isOverLiquid() and {near('sfIntel', 450)}",
                     ["clearAllWaypoints: true", "startUnloadingTransport: true", "resetCustomTimer: true"]))
    s.append(section("c10_drop_fight", "На суше и враг рядом -> высадка: техника примет бой (в трюме она бесполезна)",
                     f"self.hasFlag(id=2) and {loaded} and not {unloading} and not self.isOverLiquid() and numberOfUnitsInEnemyTeam(withinRange=320, greaterThan=0)",
                     ["clearAllWaypoints: true", "startUnloadingTransport: true", "resetCustomTimer: true"]))
    s.append(section("c11_abort", f"Рейс: корабль разбит (HP < 40%) над водой или рейс > {CFG['sea_flight']} с -> отбой, к верфи",
                     f"self.hasFlag(id=2) and {loaded} and not {unloading} and self.isOverLiquid() and ({hp_bad} or {timer(CFG['sea_flight'])})",
                     abort))
    s.append(section("c12_abort_land", "Рейс: корабль разбит, но мы на суше -> высадить технику (пусть дерётся)",
                     f"self.hasFlag(id=2) and {loaded} and not {unloading} and not self.isOverLiquid() and {hp_bad}",
                     ["clearAllWaypoints: true", "startUnloadingTransport: true", "resetCustomTimer: true"]))
    s.append(section("c13_route_island", "Остров: маршрут потерян -> к ближайшему свободному месторождению",
                     f"self.hasFlag(id=2) and self.hasFlag(id=7) and {loaded} and not self.hasActiveWaypoint() and not {unloading} and numberOfUnitsInTeam(withTag='sfPoolFree', withinRange=160, lessThan=1, allTeams=true)",
                     move_to("sfPoolFree", team="any", reach=False, max_time=120) + ["addWaypoint_triggerActionIfFailed: c_abort"]))
    s.append(section("c14_route_enemy", "Десант: маршрут потерян -> к базе врага (её нет -> отбой)",
                     f"self.hasFlag(id=2) and self.hasFlag(id=6) and not self.hasFlag(id=7) and {loaded} and not self.hasActiveWaypoint() and not {unloading} and {none_near('sfIntel', 450)}",
                     move_to("sfIntel", reach=False, max_time=120) + ["addWaypoint_triggerActionIfFailed: c_abort"]))
    s.append(section("c15_done", "Высадили всех -> рейс окончен, к верфи",
                     f"self.hasFlag(id=2) and {empty} and not {unloading} and {timer(3)}",
                     ["addResources: unsetFlag=2, unsetFlag=6, unsetFlag=7", "resetCustomTimer: true"] + move_to("sfShipyard", reach=False, clear=True)))
    # --- возврат / ожидание ---
    s.append(section("c16_abort_end", "Отбой: дома (верфь / сборный пункт) -> можно снова",
                     f"self.hasFlag(id=5) and ({near('sfShipyard', 300)} or {near('sfMuster', 300)} or {empty} and {timer(30)})",
                     ["addResources: unsetFlag=5"]))
    s.append(section("c17_abort_go", "Отбой, маршрут потерян -> к верфи",
                     f"self.hasFlag(id=5) and not self.hasActiveWaypoint() and {none_near('sfShipyard', 300)} and {exists('sfShipyard')}",
                     move_to("sfShipyard", reach=False)))
    s.append(section("c18_unload_home", "Цели больше нет (месторождения заняты / базу врага забыли) -> высадить всех у сборного пункта",
                     f"{home} and {loaded} and not {unloading} and {near('sfMuster', 300)} and (self.hasFlag(id=7) and {no_pool} or not self.hasFlag(id=7) and {missing('sfIntel')})",
                     ["clearAllWaypoints: true", "startUnloadingTransport: true", "addResources: unsetFlag=6, unsetFlag=7"]))
    s.append(section("c19_mode_clear", "Пустой, высадка больше не нужна -> режим рейса сброшен",
                     f"{home} and {empty} and not {need_island} and not ({exists('sfNeedLanding')} and {exists('sfIntel')})",
                     ["addResources: unsetFlag=6, unsetFlag=7"]))
    s.append(section("c20_park", "Пустой, без задачи -> стоянка у верфи (ремонт)",
                     f"{home} and {empty} and not self.hasActiveWaypoint() and not {need_island} and not ({exists('sfNeedLanding')} and {exists('sfIntel')}) and {none_near('sfShipyard', 250)} and {exists('sfShipyard')}",
                     move_to("sfShipyard", reach=False)))
    s.append("# Цель рейса не найдена -> отбой\n[hiddenAction_c_abort]\n" + "\n".join(abort) + "\n")
    return s


def count_t(op, n):
    return f"self.transportingCount({op}={n})"


def unit_price(unit, sub=None):
    """Цена из [core] .ini юнита: заводы списывают её сами (produceUnits из hiddenAction бесплатен)."""
    path = os.path.join(UNITS, unit, (sub or unit) + ".ini")
    m = re.search(r"^price:\s*(\d+)", open(path, encoding="utf-8").read(), re.M)
    return int(m.group(1))


def unit_hp(unit):
    m = re.search(r"^maxHp:\s*(\d+)", open(os.path.join(UNITS, unit, unit + ".ini"), encoding="utf-8").read(), re.M)
    return int(m.group(1))


SEA_HP = 1100   # уточняется в main() по units/sf_seatransport/sf_seatransport.ini


def shipyard():
    """Верфь: сразу катер + подлодка (разведка/патруль) -> десантный корабль -> флот по пропорциям."""
    base = army_limit()
    pb, ps, pf, pt = (unit_price("sf_boat"), unit_price("sf_sub"), unit_price("sf_frigate"), unit_price("sf_seatransport"))
    naval_ok = f"{base} and numberOfUnitsInTeam(withTag='sfNaval', lessThan={CFG['naval_cap']}) and self.queueSize(lessThan=2)"
    boats, subs, frig = (f"numberOfUnitsInTeam(withTag='{t}')" for t in ("sfBoat", "sfSub", "sfFrigate"))
    tr = "numberOfUnitsInTeam(withTag='sfSeaTransport')"
    eco = f"({count('sfExtractor', 'greaterThan', 3)} or {credits(1500)})"
    s = []
    def make(name, comment, cond, unit, price, t):
        s.append(section(name, comment, f"self.customTimer(laterThanSeconds={t}) and {naval_ok} and {cond} and {credits(price + 30)}",
                         [f"addResources: credits=-{price}", f"produceUnits: {unit}", "resetCustomTimer: true"]))
    make("y1_boat", "Первый катер — сразу: разведка и патруль акватории, ПВО", f"{boats} < 1", "sf_boat", pb, 2)
    make("y2_sub", "Первая подлодка — сразу: патруль, защита от вражеских подлодок", f"{subs} < 1", "sf_sub", ps, 2)
    make("y3_transport", "Десантный корабль — сразу (захват островов, высадки к врагу)",
         f"{tr} < 1 and self.queueSize(lessThan=1)", "sf_seatransport", pt, 2)
    make("y3b_transport", "Второй десантный корабль: высадка к врагу при большой армии",
         f"{tr} < 2 and self.queueSize(lessThan=1) and {exists('sfNeedLanding')} and numberOfUnitsInTeam(withTag='sfArmy', greaterThan=25) and {credits(3000)}",
         "sf_seatransport", pt, 5)
    make("y4_sub", "Подлодки: 2 на патруль, до 4 при большом флоте/запасе",
         f"({subs} < 2 and {eco} or {subs} < 4 and {subs} < {frig} + 2 and {credits(2500)})", "sf_sub", ps, 12)
    make("y5_boat", "Катера: 2 на патруль, дальше 2-3 на фрегат (ПВО-эскорт)",
         f"({boats} < 2 or {frig} > {boats} - 3 and {boats} < 8) and {eco}", "sf_boat", pb, 9)
    make("y6_frigate", "Фрегат-флагман: когда есть эскорт (катеров больше фрегатов на 2)",
         f"{boats} > 1 and {frig} < {boats} - 1 and {frig} < 4 and {eco}", "sf_frigate", pf, 20)
    s += building_intel()
    return s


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
    # Главная цель экономики — экспансия (логика инженера: units/sf_builder/sf_builder.ini,
    # точки экспансии: units/sf_site/sf_point*.ini). Штаб: инженеры, минимальный старт
    # (1 танковый завод + 3 турели + ПВО), остальные заводы — когда экспансия уже идёт.
    # Счёт заводов/турелей — с недостроенными (incompleteBuildings=true): площадка удаляется,
    # как только на ней началась стройка, и без этого штаб заказал бы второй такой же завод.
    def cnt_all(tag, op, n, r=None):
        rng = f", withinRange={r}" if r else ""
        return f"numberOfUnitsInTeam(withTag='{tag}'{rng}, {op}={n}, incompleteBuildings=true)"
    # allTeams=true вместо numberOfUnitsInNeutralTeam: запросы по нейтральной команде в 1.15p11 ненадёжны
    pools_free = "numberOfUnitsInTeam(withTag='sfPoolFree', greaterThan=0, allTeams=true)"
    s.append(section("e1_builder", "Инженеры №1-2 сразу: быстрее встают заводы и турели",
                     f"{count('sfBuilder','lessThan',3)} and {credits(260)}",
                     ["addResources: credits=-250", "produceUnits: sf_builder"]))
    s.append(section("e2_builder", "Инженер №3 — сразу, пока есть свободные месторождения (захват месторождений — главная цель)",
                     f"{count('sfBuilder','lessThan',4)} and ({pools_free} or {count('sfExtractor','greaterThan',1)} or {credits(1200)}) and {credits(400)}",
                     ["addResources: credits=-250", "produceUnits: sf_builder"]))
    s.append(section("e3_builder", "Инженеры №4-6 — экспансия: пока на карте есть свободные месторождения",
                     f"{count('sfBuilder','lessThan',6)} and {pools_free} and ({count('sfExtractor','greaterThan',1)} or {credits(1500)}) and {credits(600)}",
                     ["addResources: credits=-250", "produceUnits: sf_builder"]))
    s.append(section("e4_builder", "Инженеры №7-8: огромный запас -> строить заводы быстрее",
                     f"{count('sfBuilder','lessThan',8)} and {credits(8000)}",
                     ["addResources: credits=-250", "produceUnits: sf_builder"]))
    # Заводы. Общие лимиты с аванпостами (они заказывают по 1 танковому, авиазавод — у части):
    # танковых всего <= 8, авиазаводов <= 3; одна площадка каждого типа на команду за раз.
    land = "sfLandFactory"
    site_land = "numberOfUnitsInTeam(withTag='sfSiteLand', lessThan=1)"
    site_air = "numberOfUnitsInTeam(withTag='sfSiteAir', lessThan=1)"
    land_cap = cnt_all(land, "lessThan", 8)
    air_cap = cnt_all("sfAirFactory", "lessThan", 3)
    outposts = "numberOfUnitsInTeam(withTag='sfOutpost', greaterThan=0)"
    army_n = "numberOfUnitsInTeam(withTag='sfArmy', greaterThan={})".format
    s.append(section("p1_land", "Танковый завод №1 — сразу после штаба (защита от раннего раша)",
                     f"{site_land} and {cnt_all(land,'lessThan',1)} and {credits(620)}",
                     ["spawnUnits: sf_site_land(offsetY=110, offsetRandomX=60, offsetRandomY=30)"]))
    s.append(section("p2_land", "Танковый завод №2 — когда экспансия пошла (есть аванпост) или денег с запасом",
                     f"{site_land} and {cnt_all(land,'lessThan',2)} and {count(land,'greaterThan',0)} and ({outposts} and {credits(900)} or {credits(1600)})",
                     ["spawnUnits: sf_site_land(offsetX=-130, offsetRandomX=40, offsetRandomY=90)"]))
    s.append(section("p3_air", "Авиазавод №1 — СРАЗУ после танкового: разведвертолёт ищет месторождения, паром возит инженеров",
                     f"{site_air} and {cnt_all('sfAirFactory','lessThan',1)} and {cnt_all(land,'greaterThan',0)} and {credits(750)}",
                     ["spawnUnits: sf_site_air(offsetX=140, offsetRandomX=60, offsetRandomY=120)"]))
    s.append(section("p3b_air", "Инженер ждёт переброску (острова / месторождения за водой) -> авиазавод №1 сразу (паром)",
                     f"{site_air} and {cnt_all('sfAirFactory','lessThan',1)} and {count(land,'greaterThan',0)} and {exists('sfNeedFerry')} and {credits(800)}",
                     ["spawnUnits: sf_site_air(offsetX=140, offsetRandomX=60, offsetRandomY=120)"]))
    s.append(section("p4_land", "Танковые заводы №3-5 у штаба — только когда армия уже есть (сначала юниты, потом заводы)",
                     f"{site_land} and {land_cap} and {count(land,'greaterThan',1)} and ({cnt_all(land,'lessThan',3,600)} and {credits(3000)} and {army_n(11)} or {cnt_all(land,'lessThan',4,600)} and {credits(5000)} and {army_n(19)} or {cnt_all(land,'lessThan',5,600)} and {credits(7000)} and {army_n(29)})",
                     ["spawnUnits: sf_site_land(offsetY=-150, offsetRandomX=170, offsetRandomY=60)"]))
    s.append(section("p6_land", "Огромный запас (10000+) -> заводы у штаба до общего лимита 8: деньги должны стать армией",
                     f"{site_land} and {land_cap} and {count(land,'greaterThan',4)} and {credits(10000)}",
                     ["spawnUnits: sf_site_land(offsetX=-220, offsetY=-60, offsetRandomX=200, offsetRandomY=220)"]))
    s.append(section("p5_air", "Авиазавод №2 — при очень большом запасе",
                     f"{site_air} and {cnt_all('sfAirFactory','lessThan',2)} and {count('sfAirFactory','greaterThan',0)} and {credits(6000)} and {army_n(25)}",
                     ["spawnUnits: sf_site_air(offsetX=-150, offsetY=-150, offsetRandomX=80, offsetRandomY=80)"]))
    s.append(section("p7_air", "Огромный запас (15000+) -> до 3 авиазаводов (общий лимит с аванпостами)",
                     f"{site_air} and {air_cap} and {count('sfAirFactory','greaterThan',1)} and {credits(15000)}",
                     ["spawnUnits: sf_site_air(offsetX=230, offsetY=120, offsetRandomX=150, offsetRandomY=200)"]))
    # Верфь — СРАЗУ, если у штаба есть вода: 5 проб «здесь вода?» в радиусе ~500 (проба на воде
    # станет площадкой sf_site_ship, на суше — меткой sf_noship на 90 с). Строит инженер (b2_build_shipyard).
    s.append(section("p8_ship", "Верфь сразу после авиазавода: ищем воду у штаба (пробы)",
                     f"{cnt_all('sfAirFactory','greaterThan',0)} and {cnt_all('sfShipyard','lessThan',1)} and numberOfUnitsInTeam(withTag='sfSiteShip', lessThan=1) and numberOfUnitsInTeam(withTag='sfShipProbe', lessThan=1) and {none_near('sfNoShip', 450)} and {credits(650)}",
                     ["spawnUnits: " + ", ".join(["sf_site_ship_probe(offsetRandomX=500, offsetRandomY=500)"] * 5)]))
    # Оборона штаба: 3 наземные турели + 1 ПВО (как на точках экспансии) — к ним отходит армия
    no_site_t = "numberOfUnitsInTeam(withTag='sfSiteTurret', withinRange=300, lessThan=1)"
    no_site_aa = "numberOfUnitsInTeam(withTag='sfSiteTurretAA', withinRange=300, lessThan=1)"
    s.append(section("d1_turret", "Турели у штаба: 3 сразу (лучший ответ на ранний раш)",
                     f"{cnt_all('sfTurret','lessThan',3,260)} and {no_site_t} and {credits(250)}",
                     ["spawnUnits: sf_site_turret(offsetY=-85, offsetRandomX=110, offsetRandomY=30)"]))
    s.append(section("d1_aa", "Зенитная турель у штаба — после трёх наземных",
                     f"{cnt_all('sfTurret','greaterThan',2,260)} and {cnt_all('sfTurretAA','lessThan',1,260)} and {no_site_aa} and {credits(300)}",
                     ["spawnUnits: sf_site_turret_aa(offsetX=-95, offsetY=45, offsetRandomX=25, offsetRandomY=25)"]))
    s.append(section("d2_turret", "Враг у штаба или его авиация -> до 4 наземных турелей",
                     f"{cnt_all('sfTurret','lessThan',4,260)} and {no_site_t} and ({near('sfAlarm', 700)} or {exists('sfAirWarn')} or {near('sfContact', 700)}) and {credits(350)}",
                     ["spawnUnits: sf_site_turret(offsetX=-90, offsetRandomY=90)"]))
    s.append(section("d2_aa", "Замечена авиация врага -> 2-я зенитная турель у штаба",
                     f"{exists('sfAirWarn')} and {cnt_all('sfTurretAA','lessThan',2,260)} and {count('sfTurretAA','greaterThan',0)} and {no_site_aa} and {credits(600)}",
                     ["spawnUnits: sf_site_turret_aa(offsetX=95, offsetY=-45, offsetRandomX=25, offsetRandomY=25)"]))
    s.append(section("x1_danger", "Врагов у штаба больше, чем защитников -> метка «база в опасности» (отзыв ударной группы)",
                     f"{enemy_power(550)} > {own_power(550)} + 2 and numberOfUnitsInTeam(withTag='sfDanger', withinRange=300, lessThan=1)",
                     ["spawnUnits: sf_danger"]))
    s.append(section("g_post", "Пост гарнизона штаба: ставится у самого штаба (а не у сборного пункта завода)",
                     f"self.timeAlive(laterThanSeconds=2) and {none_near('sfPost', 300)}",
                     ["spawnUnits: sf_post_need(offsetY=80)"]))
    s += building_intel()
    return s

def ship_hold():
    """Верфь заказана (площадка ждёт инженера) -> заводы не тратят последние деньги: верфь — сразу."""
    return f"({missing('sfSiteShip')} or {credits(1300)})"


def land_factory():
    base = army_limit()
    # в самом начале — деньги на экстракторы; заказана верфь (площадка ждёт) — копим на неё
    reserve = f"({count('sfExtractor','greaterThan',1)} or {credits(700)}) and {ship_hold()}"
    tanks = "(numberOfUnitsInTeam(withTag='sfHeavy') + numberOfUnitsInTeam(withTag='sfLight'))"
    aa_n = "numberOfUnitsInTeam(withTag='sfAA')"
    air = exists("sfAirWarn")
    aa_air = f"{air} and {aa_n} * 5 < {tanks} * 2 + 2 and {aa_n} < 24"   # угроза с воздуха: 1 ПВО на 2-3 танка
    aa_norm = f"{aa_n} * 5 + 3 < {tanks}"                                  # всегда: 1 ПВО на 5 танков (с 4-го)
    s = []
    s.append(section("f0_muster", "Сборный пункт завода: здесь собирается резерв и формируются дивизии (у каждого завода свой)",
                     none_near("sfMuster", 350),
                     ["spawnUnits: sf_muster(offsetY=130, offsetRandomX=40)"]))
    ea = enemy_ref(650)
    s.append(section("f1_emergency_aa", "Вражеская авиация у завода -> срочно зенитный танк",
                     f"self.customTimer(laterThanSeconds=5) and {base} and {ea} != null and {ea}.isFlying() and numberOfUnitsInTeam(withTag='sfAA', withinRange=500, lessThan=3) and {credits(290)}",
                     ["addResources: credits=-260", "produceUnits: sf_aatank", "resetCustomTimer: true"]))
    s.append(section("f1_emergency", "Враг у завода -> срочно тяжёлый танк (или лёгкий, если денег мало)",
                     f"self.customTimer(laterThanSeconds=8) and {base} and numberOfUnitsInEnemyTeam(withinRange=650, greaterThan=2) and {credits(560)}",
                     ["addResources: credits=-520", "produceUnits: sf_heavytank", "resetCustomTimer: true"]))
    s.append(section("f2_emergency_light", "Враг у завода, денег мало -> лёгкий танк",
                     f"self.customTimer(laterThanSeconds=6) and {base} and numberOfUnitsInEnemyTeam(withinRange=650, greaterThan=2) and {credits(240)}",
                     ["addResources: credits=-230", "produceUnits: sf_lighttank", "resetCustomTimer: true"]))
    calm = "numberOfUnitsInEnemyTeam(withinRange=650, lessThan=3)"
    s.append(section("f3_light_first", "Первые лёгкие танки: разведка и первая поисковая дивизия",
                     f"self.customTimer(laterThanSeconds=8) and {base} and {calm} and {count('sfLight','lessThan',3)} and {credits(240)}",
                     ["addResources: credits=-230", "produceUnits: sf_lighttank", "resetCustomTimer: true"]))
    s.append(section("f4_aa_air", "Замечена авиация врага -> зенитные танки (1 на 2-3 танка), а не пехота",
                     f"self.customTimer(laterThanSeconds=5) and {base} and {calm} and {aa_air} and {credits(290)} and {reserve}",
                     ["addResources: credits=-260", "produceUnits: sf_aatank", "resetCustomTimer: true"]))
    s.append(section("f4b_aa", "ПВО в каждую дивизию: 1 зенитный танк на 5 танков всегда",
                     f"self.customTimer(laterThanSeconds=9) and {base} and {calm} and {aa_norm} and {credits(290)} and {reserve}",
                     ["addResources: credits=-260", "produceUnits: sf_aatank", "resetCustomTimer: true"]))
    s.append(section("f5_heavy", "Основа армии — тяжёлые танки (1 тяжёлый на 1 лёгкий)",
                     f"self.customTimer(laterThanSeconds=12) and {base} and {calm} and numberOfUnitsInTeam(withTag='sfHeavy') <= numberOfUnitsInTeam(withTag='sfLight') and {credits(560)} and {reserve}",
                     ["addResources: credits=-520", "produceUnits: sf_heavytank", "resetCustomTimer: true"]))
    inf = "numberOfUnitsInTeam(withTag='sfInfantry')"
    s.append(section("f6_infantry", "Стрелки — гарнизоны баз и заслон (1 на 3 танка; больше, если базе нужен гарнизон). Не ПВО!",
                     f"self.customTimer(laterThanSeconds=4) and {base} and {calm} and {missing('sfAirWarn')} and ({inf} * 3 < {tanks} or {exists('sfPostNeed')} and {inf} * 2 < {tanks} + 2) and {credits(80)} and {reserve}",
                     ["addResources: credits=-70", "produceUnits: sf_infantry", "resetCustomTimer: true"]))
    s.append(section("f7_light", "Лёгкие танки — если тяжёлых больше",
                     f"self.customTimer(laterThanSeconds=8) and {base} and {calm} and numberOfUnitsInTeam(withTag='sfHeavy') > numberOfUnitsInTeam(withTag='sfLight') and {credits(240)} and {reserve}",
                     ["addResources: credits=-230", "produceUnits: sf_lighttank", "resetCustomTimer: true"]))
    rich = f"{credits(2500)} and self.queueSize(lessThan=3) and {base}"
    s.append(section("f8_rich_aa", "Запас > 2500 -> очередь без пауз: ПВО по пропорции",
                     f"self.customTimer(laterThanSeconds=2) and {rich} and ({aa_norm} or {aa_air})",
                     ["addResources: credits=-260", "produceUnits: sf_aatank", "resetCustomTimer: true"]))
    s.append(section("f8_rich_heavy", "Запас > 2500 -> очередь без пауз: тяжёлые",
                     f"self.customTimer(laterThanSeconds=2) and {rich} and numberOfUnitsInTeam(withTag='sfHeavy') <= numberOfUnitsInTeam(withTag='sfLight') + 2",
                     ["addResources: credits=-520", "produceUnits: sf_heavytank", "resetCustomTimer: true"]))
    s.append(section("f9_rich_light", "Запас > 2500 -> очередь без пауз: лёгкие",
                     f"self.customTimer(laterThanSeconds=2) and {rich} and numberOfUnitsInTeam(withTag='sfHeavy') > numberOfUnitsInTeam(withTag='sfLight') + 2",
                     ["addResources: credits=-230", "produceUnits: sf_lighttank", "resetCustomTimer: true"]))
    s += building_intel()
    return s


def air_factory():
    base = army_limit()
    s = []
    pools_free = "numberOfUnitsInTeam(withTag='sfPoolFree', greaterThan=0, allTeams=true)"
    ps = unit_price("sf_helicopter", "sf_helicopter_scout")
    # Разведвертолёт — первым: облетает свободные месторождения (опасно ли), ищет врага
    s.append(section("a0_scout", "Разведвертолёт — сразу: поиск и проверка месторождений",
                     f"{missing('sfHeliScout')} and self.queueSize(lessThan=1) and {credits(ps + 30)}",
                     [f"addResources: credits=-{ps}", "produceUnits: sf_helicopter_scout", "resetCustomTimer: true"]))
    s.append(section("a0_scout2", "Второй разведвертолёт: много месторождений / большая армия",
                     f"{count('sfHeliScout', 'lessThan', 2)} and self.queueSize(lessThan=1) and (numberOfUnitsInTeam(withTag='sfPoolFree', greaterThan=5, allTeams=true) or numberOfUnitsInTeam(withTag='sfArmy', greaterThan=20)) and {credits(1500)}",
                     [f"addResources: credits=-{ps}", "produceUnits: sf_helicopter_scout", "resetCustomTimer: true"]))
    # Паром инженеров: только завод у штаба (там ждут инженеры). 1 паром СРАЗУ, пока есть свободные
    # месторождения (инженеры летят на дальние месторождения, не дожидаясь, что по суше не доехать);
    # второй — если инженер ждёт переброску, а первый в рейсе
    s.append(section("a0_ferry", "Свободные месторождения есть -> паром инженеров сразу (второй — если ждут переброску, а первый в рейсе)",
                     f"{pools_free} and {near('sfHQ', 700)} and self.queueSize(lessThan=1) and ({missing('sfFerry')} and {credits(350)} or {count('sfFerry', 'lessThan', 2)} and {exists('sfNeedFerry')} and {none_near('sfFerry', 900)} and {credits(1500)})",
                     ["addResources: credits=-300", "produceUnits: sf_cargoheli_ferry", "resetCustomTimer: true"]))
    s.append(section("a1_jet_aa", "Вражеская авиация -> истребители-перехватчики (до 8)",
                     f"self.customTimer(laterThanSeconds=14) and {base} and {exists('sfAirWarn')} and numberOfUnitsInTeam(withTag='sfJetAll', lessThan=8) and {credits(480)}",
                     ["addResources: credits=-450", "produceUnits: sf_jet", "resetCustomTimer: true"]))
    s.append(section("a2_heli", "Ударные вертолёты — рейды по экономике врага (до 10)",
                     f"self.customTimer(laterThanSeconds=12) and {base} and {ship_hold()} and numberOfUnitsInTeam(withTag='sfHeli', lessThan=10) and {credits(420)}",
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
    hdr = ("Метка КРУПНЫХ сил врага (6+ юнитов рядом). Цель только для сильных ударных дивизий."
           if big else "Метка контакта с врагом (слабая точка). Цель дивизий и рейдов. Живёт до 90 с.")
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
    return marker("sf_intel", "sfIntel", "Разведданные: база или укреплённая позиция врага. Цель ударных дивизий. До 6 минут.", a)


def airwarn_marker():
    a = [section("expire", "Срок жизни", "self.timeAlive(laterThanSeconds=60)", ["deleteSelf: true"])]
    return marker("sf_airwarn", "sfAirWarn", "Замечена авиация врага: заводы строят ПВО, истребители и зенитки идут на перехват. 60 с.", a)


def danger_marker():
    a = [section("seen", "Враг ещё у базы -> держим тревогу", "numberOfUnitsInEnemyTeam(withinRange=600, greaterThan=2)",
                 ["resetCustomTimer: true"]),
         section("gone", "Угроза снята 10 с -> отбой", "self.customTimer(laterThanSeconds=10)", ["deleteSelf: true"]),
         section("expire", "Срок жизни", "self.timeAlive(laterThanSeconds=120)", ["deleteSelf: true"])]
    return marker("sf_danger", "sfDanger", "База в опасности: дивизии поиска и удара возвращаются. Держится, пока враг у штаба.", a)


def muster_marker():
    a = [section("lost", "Завода рядом нет -> сборного пункта тоже",
                 "self.timeAlive(laterThanSeconds=5) and numberOfUnitsInTeam(withTag='sfLandFactory', withinRange=400, lessThan=1)",
                 ["deleteSelf: true"])]
    return marker("sf_muster", "sfMuster", "Сборный пункт танкового завода: тут ждёт резерв и формируются дивизии (вместо общей точки сбора у штаба).", a)


def order_marker(role):
    tag = {"patrol": "sfOrderPatrol", "strike": "sfOrderStrike"}[role]
    a = [section("expire", "Приказ действует 3 с", "self.timeAlive(laterThanSeconds=3)", ["deleteSelf: true"])]
    return marker(f"sf_order_{role}", f"sfOrder, {tag}",
                  f"Приказ «{ROLE_LABEL[role]}»: все резервисты рядом разом становятся одной дивизией. Дубли безвредны.", a)


def post_marker(need):
    g = "numberOfUnitsInTeam(withTag='sfGarrison', withinRange=300"
    a = [section("lost", "Базы (штаба/аванпоста/точки экспансии) рядом нет -> поста тоже",
                 "self.timeAlive(laterThanSeconds=5) and numberOfUnitsInTeam(withTag='sfHQ', withinRange=350, lessThan=1) and numberOfUnitsInTeam(withTag='sfOutpost', withinRange=350, lessThan=1, incompleteBuildings=true) and numberOfUnitsInTeam(withTag='sfPoint', withinRange=350, lessThan=1)",
                 ["deleteSelf: true"])]
    full = CFG["post_full"]
    if need:
        a.append(section("dup", "Рядом уже есть укомплектованный пост -> дубль не нужен",
                         "numberOfUnitsInTeam(withTag='sfPostOk', withinRange=350, greaterThan=0)", ["deleteSelf: true"]))
        a.append(section("full", f"Гарнизон >= {full} -> укомплектован", f"{g}, greaterThan={full - 1})", ["convertTo: sf_post"]))
        return marker("sf_post_need", "sfPost, sfPostNeed",
                      "Пост гарнизона базы: гарнизона не хватает -> резервисты идут сюда.", a)
    a.append(section("short", f"Гарнизон < {full - 1} -> снова нужен", f"{g}, lessThan={full - 1})", ["convertTo: sf_post_need"]))
    return marker("sf_post", "sfPost, sfPostOk", "Пост гарнизона базы: укомплектован.", a)


def explore_marker():
    a = [section("reached", "Наши дошли -> точка разведана",
                 "self.timeAlive(laterThanSeconds=2) and numberOfUnitsInTeam(withTag='sfArmy', withinRange=250, greaterThan=0)",
                 ["deleteSelf: true"]),
         section("expire", "Срок жизни (точка могла оказаться недостижимой)", "self.timeAlive(laterThanSeconds=45)", ["deleteSelf: true"])]
    return marker("sf_explore", "sfExplore", "Точка разведки: общая цель дивизии поиска (чтобы юниты не разбредались). 45 с.", a)


def need_ferry_marker():
    a = [section("expire", "Срок жизни (ждущий инженер обновляет метку)", "self.timeAlive(laterThanSeconds=20)", ["deleteSelf: true"])]
    return marker("sf_need_ferry", "sfNeedFerry",
                  "Инженер ждёт у штаба переброску (флаг 8): авиазавод строит паром, штаб — авиазавод. 20 с.", a)


def ferry_call_marker():
    a = [section("expire", "Срок жизни (паром ставит новые по пути)", "self.timeAlive(laterThanSeconds=20)", ["deleteSelf: true"])]
    return marker("sf_ferry_call", "sfFerryCall",
                  "Паром инженеров с грузом / в рейсе: свободная авиация охраняет его (guard на sfFerry). 20 с.", a)


def board_call_marker():
    a = [section("expire", "Приказ действует 6 с (корабль ставит новый, пока есть места)", "self.timeAlive(laterThanSeconds=6)", ["deleteSelf: true"])]
    return marker("sf_board_call", "sfBoardCall",
                  "Десантный корабль у сборного пункта зовёт на борт: резерв рядом, ударная дивизия с флагом 8 и инженеры с флагом 8 садятся.", a)


def convoy_call_marker():
    a = [section("expire", "Срок жизни (корабль ставит новые по пути)", "self.timeAlive(laterThanSeconds=20)", ["deleteSelf: true"])]
    return marker("sf_convoy_call", "sfConvoyCall",
                  "Десантный корабль в рейсе: флот и авиация охраняют его (guard на sfSeaTransport). 20 с.", a)


def need_landing_marker():
    a = [section("expire", "Срок жизни (ждущая дивизия обновляет метку)", "self.timeAlive(laterThanSeconds=25)", ["deleteSelf: true"])]
    return marker("sf_need_landing", "sfNeedLanding",
                  "Ударная дивизия не может дойти до базы врага по суше (остров): нужен десантный корабль. 25 с.", a)


def pool_scout_marker(scouted):
    """Метки разведки месторождений (нейтральные, как маркеры месторождений; ищутся с allTeams/team: any).
    sf_pool_unscouted — свободное месторождение давно не проверяли (цель разведвертолёта);
    sf_pool_scouted — проверено, через 150 с снова «не проверено»."""
    a = [section("gone", "Месторождение больше не свободно (занято/опасно) -> метка не нужна",
                 "self.timeAlive(laterThanSeconds=1) and numberOfUnitsInTeam(withTag='sfPoolFree', withinRange=45, lessThan=1, allTeams=true)",
                 ["deleteSelf: true"])]
    if scouted:
        a.append(section("stale", "Проверяли давно (150 с) -> снова нужна разведка", "self.timeAlive(laterThanSeconds=150)",
                         ["convertTo: sf_pool_unscouted"]))
        return marker("sf_pool_scouted", "sfPoolScout, sfPoolScouted", "Свободное месторождение недавно проверено разведкой. 150 с.", a)
    a.append(section("seen", "Разведвертолёт или армия суб-фракции рядом -> проверено",
                     "numberOfUnitsInTeam(withTag='sfHeliScout', withinRange=150, greaterThan=0, allTeams=true) or numberOfUnitsInTeam(withTag='sfArmy', withinRange=150, greaterThan=0, allTeams=true)",
                     ["convertTo: sf_pool_scouted"]))
    return marker("sf_pool_unscouted", "sfPoolScout, sfPoolUnscouted",
                  "Свободное месторождение давно не проверяли: цель разведывательного вертолёта.", a)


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


def write_heli_scout():
    """Разведвертолёт = копия ударного вертолёта (графика, оружие) с другим именем, тегами, скоростью и ИИ."""
    body = strip_ai(open(os.path.join(UNITS, "sf_helicopter", "sf_helicopter.ini"), encoding="utf-8").read())
    for k, v in (("name", "sf_helicopter_scout"), ("displayText", "Разведывательный вертолёт отряда"),
                 ("displayDescription", "Облетает месторождения: ищет свободные и проверяет, нет ли там врага. Боя избегает."),
                 ("tags", "sfUnit, sfArmy, sfAir, sfScout, sfHeliScout"), ("price", "300"), ("maxHp", "170"),
                 ("fogOfWarSightRange", "18"), ("moveSpeed", "2.3")):
        body = set_core(body, k, v)
    head = ("# СГЕНЕРИРОВАНО tools/gen_ai.py из sf_helicopter.ini: разведывательный вертолёт.\n"
            "# Не править вручную: python3 tools/gen_ai.py\n")
    text = head + body + "\n# ===================== ИИ (сгенерировано tools/gen_ai.py) =====================\n" + "\n".join(heli_scout())
    write_new("sf_helicopter/sf_helicopter_scout.ini", text)


def main():
    global SEA_HP
    SEA_HP = unit_hp("sf_seatransport")
    for unit, p in GROUND.items():
        write_ground(unit, p)   # резерв (базовый тип) + ролевые варианты
    write_unit("sf_scout/sf_scout.ini", scout())
    write_unit("sf_helicopter/sf_helicopter.ini", helicopter())
    write_unit("sf_jet/sf_jet.ini", jet())
    write_unit("sf_jet_scout/sf_jet_scout.ini",
               scout(home="sfAirFactory", reach=False, explore=1800, conv="sf_jet", max_hp=150, heal=4))
    write_unit("sf_cargoheli/sf_cargoheli_ferry.ini", ferry())
    write_heli_scout()
    write_unit("sf_boat/sf_boat.ini", boat())
    write_unit("sf_sub/sf_sub.ini", sub())
    write_unit("sf_seatransport/sf_seatransport.ini", seatransport())
    write_unit("sf_shipyard/sf_shipyard.ini", shipyard())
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
    write_new("sf_muster/sf_muster.ini", muster_marker())
    write_new("sf_order/sf_order_patrol.ini", order_marker("patrol"))
    write_new("sf_order/sf_order_strike.ini", order_marker("strike"))
    write_new("sf_post/sf_post.ini", post_marker(need=False))
    write_new("sf_post/sf_post_need.ini", post_marker(need=True))
    write_new("sf_explore/sf_explore.ini", explore_marker())
    write_new("sf_ferry/sf_need_ferry.ini", need_ferry_marker())
    write_new("sf_ferry/sf_ferry_call.ini", ferry_call_marker())
    write_new("sf_landing/sf_board_call.ini", board_call_marker())
    write_new("sf_landing/sf_convoy_call.ini", convoy_call_marker())
    write_new("sf_landing/sf_need_landing.ini", need_landing_marker())
    write_new("sf_pool_marker/sf_pool_unscouted.ini", pool_scout_marker(scouted=False))
    write_new("sf_pool_marker/sf_pool_scouted.ini", pool_scout_marker(scouted=True))
    print("ok")


if __name__ == "__main__":
    main()
