#!/usr/bin/env bash
# Серия матчей: bash tools/series.sh <метка> "карта сложность" ["карта сложность" ...]
# Пример: bash tools/series.sh v8 "4 hard" "4 insane" "1 hard"
# Итог по строке на матч — в $RW_HOME/runs/series_<метка>.txt
set -u
tag=$1; shift
out="${RW_HOME:-/home/user/rwgame}/runs/series_$tag.txt"
mkdir -p "$(dirname "$out")"; : > "$out"
cd "$(dirname "$0")/.."
for spec in "$@"; do
  set -- $spec
  res=$(python3 tools/rw.py match --map "$1" --difficulty "$2" --minutes "${MINUTES:-22}" --shot-every 45 --tag "${tag}_m$1_$2" 2>&1)
  w=$(echo "$res" | grep -o '"winner": "[a-z_]*"' | cut -d'"' -f4)
  t=$(echo "$res" | grep -o '"wall_seconds": [0-9]*' | grep -o '[0-9]*$')
  e=$(echo "$res" | grep -q 'ВНИМАНИЕ: у противника' && echo "ДА" || echo "нет")
  echo "map=$1 difficulty=$2 winner=${w:-error} wall_s=${t:-?} enemy_subfaction=$e" | tee -a "$out"
done
echo "--- побед суб-фракции: $(grep -c 'winner=subfaction' "$out") из $(wc -l < "$out")" | tee -a "$out"
