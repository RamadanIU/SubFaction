#!/usr/bin/env bash
# Собирает SubFaction.rwmod (zip без сжатия, как исходный) из рабочей копии.
#   bash tools/build_rwmod.sh
set -euo pipefail
cd "$(dirname "$0")/.."
rm -f SubFaction.rwmod
python3 -I - <<'PY'
import os, zipfile
items = ["mod-info.txt", "all-units.template", "README_RU.txt", "effects", "units"]
with zipfile.ZipFile("SubFaction.rwmod", "w", zipfile.ZIP_STORED) as z:
    for it in items:
        if os.path.isfile(it):
            z.write(it); continue
        for root, dirs, files in os.walk(it):
            dirs.sort()
            z.write(root + "/")
            for f in sorted(files):
                z.write(os.path.join(root, f))
print("SubFaction.rwmod:", os.path.getsize("SubFaction.rwmod"), "bytes")
PY
