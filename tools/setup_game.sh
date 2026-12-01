#!/usr/bin/env bash
# Поднимает Rusted Warfare (Linux) для тестов мода в облачной сессии одной командой:
#   bash tools/setup_game.sh
# Что делает:
#   1) ставит системные пакеты (Xvfb, xdotool, imagemagick, python3-pil);
#   2) скачивает установщик игры из релиза "Game" этого репозитория (gh api);
#   3) вынимает из него архив игры, НЕ запуская сам установщик;
#   4) ставит мод из рабочей копии репозитория в mods/units/SubFaction и включает его;
#   5) выставляет облегчённую графику (меньше нагрузка на процессор).
# Файлы игры в репозиторий не попадают (лежат в $RW_HOME).
set -euo pipefail

REPO_DIR="$(cd "$(dirname "$0")/.." && pwd)"
RW_HOME="${RW_HOME:-/home/user/rwgame}"
GAME_DIR="$RW_HOME/Rusted Warfare - RTS"
GH_REPO="${GH_REPO:-RamadanIU/subfaction}"
RELEASE_TAG="${RELEASE_TAG:-Game}"

log() { echo "[setup] $*"; }

# --- 1. Пакеты ---------------------------------------------------------------
need=()
for b in Xvfb xdotool import; do command -v "$b" >/dev/null || need+=("$b"); done
python3 -c 'import PIL' 2>/dev/null || need+=("pil")
if [ ${#need[@]} -gt 0 ]; then
  log "ставлю пакеты: ${need[*]}"
  export DEBIAN_FRONTEND=noninteractive
  apt-get update -q >/dev/null
  apt-get install -y -q xvfb xdotool imagemagick python3-pil x11-xserver-utils >/dev/null
fi

# --- 2-3. Игра -----------------------------------------------------------------
if [ ! -f "$GAME_DIR/game-lib.jar" ]; then
  mkdir -p "$RW_HOME/dl"
  run="$RW_HOME/dl/game.run"
  if [ ! -s "$run" ]; then
    asset_id=$(gh api "repos/$GH_REPO/releases/tags/$RELEASE_TAG" \
      -q '[.assets[] | select(.name | endswith(".run"))][0].id')
    [ -n "$asset_id" ] || { echo "Не найден .run в релизе $RELEASE_TAG" >&2; exit 1; }
    log "скачиваю установщик (asset $asset_id)"
    gh api -H "Accept: application/octet-stream" "repos/$GH_REPO/releases/assets/$asset_id" > "$run"
  fi
  # Установщик YAD Simple Installer: в конце файла лежит tar.xz размером arcsz байт.
  arcsz=$(head -c 4000 "$run" | grep -a -m1 '^arcsz=' | cut -d= -f2)
  [ -n "$arcsz" ] || { echo "Не удалось прочитать arcsz из установщика" >&2; exit 1; }
  log "распаковываю игру ($arcsz байт)"
  tail -c "$arcsz" "$run" | tar -xJf - -C "$RW_HOME"
fi

# --- 4. Мод --------------------------------------------------------------------
bash "$REPO_DIR/tools/install_mod.sh"

log "готово. Запуск матча: python3 tools/rw.py match --help"
