#!/usr/bin/env python3
"""Тестовый стенд Rusted Warfare для мода SubFaction.

Запускает игру на виртуальном дисплее (Xvfb), проходит меню кликами (xdotool),
стартует скирмиш против встроенного ИИ, заказывает в штабе «Командира отряда»
и дальше НЕ вмешивается: игрок стоит, воюет только суб-фракция. Матч ускоряется
до максимума. Итог берётся из лога игры (строки "... was defeated" / "... has been wiped out");
ход матча — по скриншотам раз в --shot-every секунд (папка $RW_HOME/runs/...).
debugMessage/showMessageToAllPlayers в 1.15p11 в лог не попадают, поэтому
телеметрии из мода нет.

Примеры:
  python3 tools/rw.py match --map 4 --difficulty hard --minutes 25
  python3 tools/rw.py loadcheck          # только проверить, что мод грузится без ошибок
  python3 tools/rw.py shot out.png       # скриншот виртуального экрана
"""
import argparse
import json
import os
import re
import shutil
import signal
import subprocess
import sys
import time

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RW_HOME = os.environ.get("RW_HOME", "/home/user/rwgame")
GAME = os.path.join(RW_HOME, "Rusted Warfare - RTS")
DISPLAY = os.environ.get("RW_DISPLAY", ":99")
OUT_ROOT = os.environ.get("RW_OUT", os.path.join(RW_HOME, "runs"))

# Координаты элементов меню при экране 1280x720 (окно игры 1000x720 по центру)
MENU_SINGLE_PLAYER = (640, 360)
MENU_SKIRMISH_MAPS = (628, 250)
MAP_TILES = [(367, 168), (547, 168), (727, 168),
             (367, 368), (547, 368), (727, 368),
             (367, 548), (547, 548), (727, 548)]
DIALOG_START = (745, 611)
FOUNDER_BUTTON = (1076, 400)      # 4-я кнопка панели штаба (pos 9 в builtFrom)
DIFFICULTY = {"easy": -1, "medium": 0, "hard": 1, "insane": 2}


def env():
    e = dict(os.environ)
    e["DISPLAY"] = DISPLAY
    e["LIBGL_ALWAYS_SOFTWARE"] = "1"
    e["PATH"] = os.path.join(REPO, "tools", "bin") + os.pathsep + e["PATH"]
    return e


def sh(*args, check=True, **kw):
    return subprocess.run(args, check=check, env=env(), **kw)


def xdo(*args):
    sh("xdotool", *[str(a) for a in args])


def click(xy, button=1):
    xdo("mousemove", xy[0], xy[1])
    time.sleep(0.15)
    xdo("click", button)


def key(k, times=1, delay=0.12):
    for _ in range(times):
        xdo("key", k)
        time.sleep(delay)


def shot(path, crop=None):
    args = ["import", "-window", "root"]
    if crop:
        args += ["-crop", crop]
    sh(*args, path)
    return path


def ensure_xvfb():
    r = subprocess.run(["xdotool", "getdisplaygeometry"], env=env(), capture_output=True)
    if r.returncode == 0:
        return
    subprocess.Popen(["Xvfb", DISPLAY, "-screen", "0", "1280x720x24"],
                     stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                     start_new_session=True)
    for _ in range(50):
        time.sleep(0.2)
        if subprocess.run(["xdotool", "getdisplaygeometry"], env=env(), capture_output=True).returncode == 0:
            return
    raise RuntimeError("Xvfb не поднялся")


def kill_game():
    subprocess.run(["pkill", "-f", "com.corrodinggames.rts.java.Main"], capture_output=True)
    time.sleep(1.0)


def set_pref(name, value):
    path = os.path.join(GAME, "preferences.ini")
    lines = open(path, encoding="utf-8").read().splitlines()
    done = False
    for i, ln in enumerate(lines):
        if ln.startswith(name + ":"):
            lines[i] = f"{name}:{value}"
            done = True
    if not done:
        lines.insert(lines.index("[settings]") + 1, f"{name}:{value}")
    open(path, "w", encoding="utf-8").write("\n".join(lines) + "\n")


def enable_mod_pref():
    """Убирает запись SubFaction из modSettings: иначе после неудачной загрузки мод остаётся выключенным."""
    path = os.path.join(GAME, "preferences.ini")
    if not os.path.exists(path):
        return
    lines = open(path, encoding="utf-8").read().splitlines()
    for i, ln in enumerate(lines):
        if ln.startswith("modSettings:"):
            items = [x for x in ln[len("modSettings:"):].split(",") if x and not x.startswith("SubFaction|")]
            lines[i] = "modSettings:" + ",".join(items)
        # стенд закрывает игру через kill; после нескольких "аварийных" выходов
        # игра включает защитный режим и отключает моды — сбрасываем счётчики
        elif ln.startswith("numLoadsSinceRunningGameOrNormalExit:") or ln.startswith("numIncompleteLoadAttempts:"):
            lines[i] = ln.split(":")[0] + ":0"
    open(path, "w", encoding="utf-8").write("\n".join(lines) + "\n")


def launch(logpath, install=True):
    if install:
        subprocess.run(["bash", os.path.join(REPO, "tools", "install_mod.sh")], check=True)
    ensure_xvfb()
    kill_game()
    enable_mod_pref()
    logf = open(logpath, "w")
    subprocess.Popen(["sh", "./run.sh"], cwd=GAME, env=env(), stdout=logf, stderr=subprocess.STDOUT,
                     start_new_session=True)
    t0 = time.time()
    while time.time() - t0 < 120:
        time.sleep(1)
        txt = read(logpath)
        if "Game init finished" in txt:
            time.sleep(3)
            return txt
        if "uncaughtException" in txt:
            raise RuntimeError("Игра упала при запуске, см. " + logpath)
    raise RuntimeError("Игра не загрузилась за 120 с, см. " + logpath)


def read(path):
    with open(path, encoding="utf-8", errors="replace") as f:
        return f.read()


MOD_ERR_RE = re.compile(r"(Error loading mod[^\n]*|RuntimeException: [^\n]*|BooleanParseException[^\n]*|"
                        r"[^\n]*(?:SubFaction|sf_)[^\n]*(?:[Ee]rror|[Ff]ailed|[Uu]nknown)[^\n]*)")


def mod_status(logtxt):
    errs = sorted(set(m.group(0).strip() for m in MOD_ERR_RE.finditer(logtxt)))
    m = re.search(r"enableAll: Sub-Faction[^(]*\(unitCount: (\d+)\)", logtxt)
    return {"loaded": bool(m), "units": int(m.group(1)) if m else 0, "errors": errs}


def _green_mask(img):
    """Пиксели цвета своей команды (зелёный): не зависят от фона карты."""
    px = img.convert("RGB").load()
    w, h = img.size
    return [[1 if (px[x, y][1] > 140 and px[x, y][0] < 110 and px[x, y][2] < 110) else 0
             for x in range(w)] for y in range(h)]


def find_template(screen_png, tmpl_png, region=(140, 0, 890, 720)):
    """Ищет штаб по маске зелёного цвета команды (фон — бетон, песок, трава — не важен).
    Возвращает центр и ошибку: долю несовпавших пикселей маски, в процентах."""
    from PIL import Image
    scr = Image.open(screen_png)
    tpl = Image.open(tmpl_png)
    tw, th = tpl.size
    sm = _green_mask(scr)
    tm = _green_mask(tpl)
    ones = [(x, y) for y in range(th) for x in range(tw) if tm[y][x]]
    zeros = [(x, y) for y in range(0, th, 2) for x in range(0, tw, 2) if not tm[y][x]]
    n = len(ones) + len(zeros)
    x0, y0, x1, y1 = region
    best = (1e9, (x0, y0))
    for oy in range(y0, y1 - th):
        row_hits = sm[oy:oy + th]
        for ox in range(x0, x1 - tw, 2):
            if not any(row[ox + x] for row in row_hits[::6] for x in range(0, tw, 6)):
                continue
            e = 0
            for x, y in ones:
                if not sm[oy + y][ox + x]:
                    e += 1
            if e >= best[0]:
                continue
            for x, y in zeros:
                if sm[oy + y][ox + x]:
                    e += 1
            if e < best[0]:
                best = (e, (ox, oy))
    bx, by = best[1]
    return (bx + tw // 2, by + th // 2), 100.0 * best[0] / n


TELE_RE = re.compile(r"SFT\s+(.*)")


def parse_telemetry(logtxt):
    rows = []
    for m in TELE_RE.finditer(logtxt):
        row = {}
        for kv in m.group(1).split():
            k, _, v = kv.partition("=")
            try:
                row[k] = float(v)
            except ValueError:
                row[k] = v
        rows.append(row)
    return rows


def match(a):
    stamp = time.strftime("%Y%m%d-%H%M%S")
    out = os.path.join(OUT_ROOT, f"{stamp}_{a.tag}" if a.tag else stamp)
    os.makedirs(out, exist_ok=True)
    logpath = os.path.join(out, "game.log")
    if not a.no_install:
        subprocess.run(["bash", os.path.join(REPO, "tools", "install_mod.sh")], check=True)
    set_pref("aiDifficulty", DIFFICULTY[a.difficulty])
    launch(logpath, install=False)
    st = mod_status(read(logpath))
    if not st["loaded"]:
        print(json.dumps(st, ensure_ascii=False, indent=1))
        raise SystemExit("Мод не загрузился")

    # Меню -> скирмиш
    click(MENU_SINGLE_PLAYER); time.sleep(1.5)
    click(MENU_SKIRMISH_MAPS); time.sleep(2)
    for _ in range(a.map // 9):           # прокрутка списка карт
        xdo("mousemove", 640, 400); xdo("click", 5); time.sleep(0.3)
    click(MAP_TILES[a.map % 9]); time.sleep(2)
    shot(os.path.join(out, "00_dialog.png"))
    log_offset = len(read(logpath))       # всё, что раньше, — демо-бой в фоне меню
    click(DIALOG_START)
    time.sleep(8)
    shot(os.path.join(out, "01_start.png"))

    # Заказ командира (на обычной скорости), затем ускорение
    (cx, cy), err = find_template(os.path.join(out, "01_start.png"),
                                  os.path.join(REPO, "tools", "cc_template.png"))
    if err > 35:
        kill_game()
        raise SystemExit(f"Штаб на экране не найден (ошибка шаблона {err:.1f}), см. {out}/01_start.png")
    click((cx, cy)); time.sleep(0.8)
    click(FOUNDER_BUTTON); time.sleep(0.5)
    xdo("mousemove", 520, 420)
    shot(os.path.join(out, "02_founder.png"))
    key("KP_Add", 20)
    t_start = time.time()
    print(f"[match] штаб найден в ({cx},{cy}), ошибка шаблона {err:.1f}; лог: {logpath}", flush=True)

    result = {"map": a.map, "difficulty": a.difficulty, "tag": a.tag, "out": out}
    n = 0
    while True:
        time.sleep(5)
        el = time.time() - t_start
        txt = read(logpath)[log_offset:]
        wiped = re.findall(r"([^:\n]+?) (?:has been wiped out|was defeated)", txt)
        if el // a.shot_every >= n:
            shot(os.path.join(out, f"s{n:03d}.png"))
            n += 1
        if any("Player" in w for w in wiped):
            result["winner"] = "ai"; break
        if wiped and len(wiped) >= a.ais:
            result["winner"] = "subfaction"; break
        if "uncaughtException" in txt:
            result["winner"] = "crash"; break
        if el > a.minutes * 60:
            result["winner"] = "timeout"; break
    shot(os.path.join(out, "99_end.png"))
    txt = read(logpath)[log_offset:]
    tele = []
    result["wall_seconds"] = round(time.time() - t_start)
    result["wiped"] = re.findall(r"([^:\n]+?) (?:has been wiped out|was defeated)", txt)
    gm = re.findall(r"(\d\d:\d\d:\d\d)\.\d+: [^\n]*(?:has been wiped out|was defeated)", txt)
    result["end_clock"] = gm[-1] if gm else None
    result["mod"] = st
    # Юниты суб-фракции у ПРОТИВНИКА: игра пишет в лог перекраску текстур чужих команд
    # ("...units/sf_x/x.png team:N"); своя команда (0) и нейтральные маркеры не в счёт.
    enemy_sf = sorted({m.group(1) for m in re.finditer(r"units/(sf_[a-z0-9_]+)/[^ ]+\.png team:(-?\d+)", txt)
                       if m.group(2) != "0" and not m.group(1).startswith("sf_pool_marker")})
    result["enemy_subfaction_units"] = enemy_sf
    if enemy_sf:
        print("[match] ВНИМАНИЕ: у противника есть юниты суб-фракции: " + ", ".join(enemy_sf), flush=True)
    json.dump({"result": result, "telemetry": tele}, open(os.path.join(out, "result.json"), "w"),
              ensure_ascii=False, indent=1)
    if not a.keep:
        kill_game()
    print(json.dumps(result, ensure_ascii=False, indent=1))


def loadcheck(a):
    out = os.path.join(OUT_ROOT, "loadcheck")
    os.makedirs(out, exist_ok=True)
    logpath = os.path.join(out, "game.log")
    txt = launch(logpath)
    st = mod_status(txt)
    shot(os.path.join(out, "menu.png"))
    kill_game()
    print(json.dumps(st, ensure_ascii=False, indent=1))
    sys.exit(0 if st["loaded"] and not st["errors"] else 1)


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = p.add_subparsers(dest="cmd", required=True)
    m = sub.add_parser("match", help="сыграть матч суб-фракции против ИИ")
    m.add_argument("--map", type=int, default=4, help="номер карты в списке скирмиша (с 0); 4 = Hills (2p)")
    m.add_argument("--difficulty", choices=DIFFICULTY, default="hard")
    m.add_argument("--ais", type=int, default=1, help="сколько ИИ-противников должно быть уничтожено для победы")
    m.add_argument("--minutes", type=float, default=30, help="лимит реального времени")
    m.add_argument("--shot-every", type=int, default=60, help="скриншот каждые N секунд")
    m.add_argument("--tag", default="", help="метка прогона в имени папки")
    m.add_argument("--keep", action="store_true", help="не закрывать игру в конце")
    m.add_argument("--no-install", action="store_true", help="не переустанавливать мод")
    m.set_defaults(fn=match)
    l = sub.add_parser("loadcheck", help="проверить загрузку мода")
    l.set_defaults(fn=loadcheck)
    s = sub.add_parser("shot", help="скриншот экрана")
    s.add_argument("path")
    s.set_defaults(fn=lambda a: print(shot(a.path)))
    k = sub.add_parser("kill", help="закрыть игру")
    k.set_defaults(fn=lambda a: kill_game())
    a = p.parse_args()
    a.fn(a)


if __name__ == "__main__":
    main()
