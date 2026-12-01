#!/usr/bin/env bash
# Копирует мод из рабочей копии репозитория в игру и включает его.
# Вызывается из setup_game.sh и перед каждым матчем (rw.py), чтобы тест шёл на свежих .ini.
set -euo pipefail
REPO_DIR="$(cd "$(dirname "$0")/.." && pwd)"
RW_HOME="${RW_HOME:-/home/user/rwgame}"
GAME_DIR="$RW_HOME/Rusted Warfare - RTS"
DST="$GAME_DIR/mods/units/SubFaction"

[ -f "$GAME_DIR/game-lib.jar" ] || { echo "Игра не установлена: bash tools/setup_game.sh" >&2; exit 1; }
rm -rf "$DST"
mkdir -p "$DST"
cp -r "$REPO_DIR/units" "$REPO_DIR/effects" "$REPO_DIR/all-units.template" "$REPO_DIR/mod-info.txt" "$DST/"
# Кэш модов игры, иначе может подхватить старые .ini
rm -rf "$GAME_DIR/cache"

python3 -I - "$GAME_DIR/preferences.ini" <<'PY'
import sys, os
path = sys.argv[1]
want = {
    # облегчённая графика: игра рендерится программно, это главный потребитель CPU
    "highGraphics": "false", "renderAntiAlias": "false", "renderClouds": "false",
    "renderExtraShadows": "false", "renderExtraLayers": "false", "shaderEffects": "false",
    "showFps": "true", "enableSounds": "false", "masterVolume": "0.0", "musicVolume": "0.0",
    "autosaving": "false", "hasPlayedGameOrSeenHelp": "true", "sendReports": "false",
    "showActionInfoHoverNearMouse": "false",
}
lines = open(path, encoding="utf-8").read().splitlines() if os.path.exists(path) else ["[settings]"]
seen = set()
out = []
for ln in lines:
    k, sep, v = ln.partition(":")
    if sep and k in want:
        out.append(f"{k}:{want[k]}"); seen.add(k); continue
    if sep and k == "modSettings":
        # убираем запись SubFaction: новая сборка мода -> мод включён по умолчанию
        items = [i for i in v.split(",") if i and not i.startswith("SubFaction|")]
        out.append("modSettings:" + ",".join(items)); continue
    out.append(ln)
idx = out.index("[settings]") + 1 if "[settings]" in out else 0
for k, v in want.items():
    if k not in seen:
        out.insert(idx, f"{k}:{v}")
open(path, "w", encoding="utf-8").write("\n".join(out) + "\n")
PY
echo "[install_mod] мод установлен в $DST"
