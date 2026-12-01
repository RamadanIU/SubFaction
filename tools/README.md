# Тестовый стенд

Поднимает Rusted Warfare 1.15p11 (Linux) в облачной сессии и гоняет матчи
суб-фракции против встроенного ИИ без участия человека.

```bash
bash tools/setup_game.sh                     # один раз за сессию: игра + пакеты + мод
python3 tools/rw.py loadcheck                # мод грузится? (игра строго проверяет ключи .ini)
python3 tools/rw.py match --map 4 --difficulty hard --minutes 25 --tag v7
```

- Игра скачивается из релиза `Game` этого репозитория и распаковывается в
  `/home/user/rwgame` (переменная `RW_HOME`). В git она не попадает.
- Игра запускается на виртуальном дисплее `:99` с облегчённой графикой.
- `tools/bin/xrandr` — обёртка для LWJGL 2: Xvfb отдаёт частоту `0.00`, и без
  неё игра падает с `ArrayIndexOutOfBoundsException` в `getAvailableDisplayModes`.
- В матче стенд заказывает в штабе «Командира отряда» и больше ничего не делает:
  воюет только суб-фракция. Скорость игры выставляется на максимум (5.0); с
  программной графикой реальный выигрыш примерно в 2–4 раза.
- Итоги и скриншоты складываются в `$RW_HOME/runs/<время>_<tag>/`
  (`result.json`, `s000.png`…, `99_end.png`).

Номера карт (`--map`) — позиция в списке «Skirmish Maps», с нуля:
0 Beach landing, 1 Big Island, 2 Dire Straight, 3 Fire Bridge, 4 Hills,
5 Ice Island, 6 Lake, 7 Small Island, 8 Two cold sides.
