# Steel Front — контракт модулей

Оригинальная RTS в браузере (HTML5 Canvas 2D + DOM-интерфейс, чистый ES-модульный JS без сборщика и без внешних зависимостей/CDN).
Жанр: классическая RTS с экономикой на экстракторах, строителями, наземными/воздушными/морскими заводами, улучшением тиров, турелями, транспортами и экспериментальной техникой.

**Правила оригинальности (обязательно):** вся графика рисуется кодом с нуля в реалистичном стиле (вид сверху, современная военная техника), названия — общие военные термины, характеристики, карты и визуальный стиль — свои. Не копировать внешний вид, спрайты, карты, точные цифры, тексты или звуки какой-либо существующей игры.

Язык интерфейса — русский. Код и комментарии — можно по-русски или по-английски.

## Запуск
- `cd web && python3 -m http.server 8080` → http://localhost:8080
- Headless-проверка: `node tests/smoke.mjs <mapId> <ticks>`
- Онлайн (статика + WebSocket на одном порту): `cd web && npm run online` → http://localhost:8080
- Playwright и Chromium установлены (`require('playwright')`, `chromium.launch()` без опций).

## Структура и владельцы
| Путь | Владелец |
|---|---|
| `js/core/constants.js`, `js/core/util.js` | Координатор (менять только добавлением, не ломая) |
| `js/core/game.js` | «Симуляция» (публичный API ниже не ломать) |
| `js/world/*` (map, maps, mapgen, pathfinding, fog, terrainRender) | «Мир» |
| `js/data/units.js`, `js/sim/*`, `js/render/sprites.js`, `js/render/effects*.js` | «Симуляция» |
| `js/ai/*` | «ИИ» |
| `index.html`, `css/*`, `js/main.js`, `js/ui/*`, `js/render/renderer.js`, `js/render/camera.js`, `js/audio/*`, `manifest.webmanifest`, `sw.js`, `icons/*` | «Интерфейс» |
| `js/bots/*`, `bots/*`, `tools/gen-bot-docs.mjs`, `tools/BOT_API.template.md`, `BOT_API.md` (генерируется) | «Боты» |
| `js/net/*` (без DOM), `server/*` (Node, без npm-зависимостей), `js/ui/online.js`, `js/ui/netplay.js` | «Онлайн» |
| `tests/*` | все (свои файлы с префиксом: `tests/world-*.mjs`, `tests/sim-*.mjs`, `tests/ai-*.mjs`, `tests/ui-*.mjs`) |

Агенты работают одновременно в одном дереве. Правьте только свои файлы. Код всегда держите загружаемым (без синтаксических ошибок) — другие тестируют на живом дереве. Нужна правка чужого API — опишите её в итоговом отчёте, а у себя сделайте защитный код (`?.`, проверки).

**Модули world/*, sim/*, ai/*, data/*, core/* — без DOM** (должны работать в Node). DOM/canvas только в `render/*`, `ui/*`, `audio/*`, `world/terrainRender.js`.

## Константы (`js/core/constants.js`)
- `TILE = 20` px. `TICK_RATE = 30`, `DT = 1/30`.
- Местность `T`: `DEEP 0, SHALLOW 1, SAND 2, GRASS 3, DIRT 4, ROCK 5`.
- Передвижение `MOVE`: `land, hover, sea, air, none`. Проходимость `PASS[move][tile]`.
- Слои `LAYER`: `sub, sea, ground, air`.
- `TEAM_COLORS[i] = {main, dark, name}`.

## Game (`js/core/game.js`)
```
new Game({ mapId, seed?, players:[{name, team?, colorIndex?, ai?: null|'easy'|'normal'|'hard'|'brutal'|'invincible'}],
           startCredits?, unitCap?, fog?, victory?: 'buildings'|'hq', localPlayer? })
game.map, game.pathfinder, game.fog, game.rng (детерминированный RNG — использовать вместо Math.random в симуляции)
game.players[i] = {id, name, team, colorIndex, color, credits, income, isAI, difficulty, defeated, start:{x,y}, stats}
game.list — живые сущности; game.entities — Map id->entity; game.get(id) -> entity|null
game.projectiles[], game.effects[] — заполняет симуляция
game.spawn(type, owner, x, y, opts) -> entity      opts: {angle, built}
game.kill(e, killer)
game.query(x, y, r, filterFn) -> entity[]  (учитывает радиус сущности)
game.canAfford(pid, cost), game.spend(pid, n), game.earn(pid, n), game.unitCount(pid)
game.issue(pid, cmd) -> bool        // единственный путь для игрока и ИИ отдавать приказы
game.isVisible(team, x, y), game.isExplored(team, x, y), game.areEnemies(pidA, pidB)
game.step()                          // один фиксированный тик
game.on(evt, fn) -> unsubscribe;  game.emit(evt, ...)
game.time (с), game.tick, game.over, game.winnerTeam, game.localPlayer
```
### События
| Событие | Аргументы | Кто шлёт |
|---|---|---|
| `spawn` | e | ядро |
| `destroyed` | e, killer | ядро (kill) |
| `damaged` | e, attacker, amount | симуляция |
| `constructed` | e (здание достроено) | симуляция |
| `produced` | e, factory | симуляция |
| `upgraded` | e | симуляция |
| `ammoReady` | silo (ракета/перехватчик загружены) | симуляция |
| `nukeLaunched` | projectile, silo | симуляция |
| `nukeIntercepted` | projectile, antinuke | симуляция |
| `nukeDetonated` | projectile | симуляция |
| `fire` | e, weaponIndex | симуляция (для звука/вспышек) |
| `notify` | playerId, text, kind ('attack'\|'info'\|'error'\|'done') | симуляция/ИИ |
| `playerDefeated` | player | ядро |
| `gameOver` | winnerTeam | ядро |

## Сущность (entity)
Базовые поля создаёт `game.spawn` (см. game.js): `id, type, def, owner, team, x, y, angle, turrets[], hp, built (0..1), dead, orders[], vx, vy, cooldowns[], target, queue[], rally, cargo[], carriedBy, lastDamagedAt, lastAttacker, kills, bornAt, ai{}`.
Симуляция может добавлять свои поля в `initEntity` (префикс не нужен, но документируйте их в начале `sim/index.js`).
- `queue` у заводов: `[{type, progress 0..1, paid}]`.
- `ai` — свободный объект для ИИ, симуляция его не трогает.

## UnitDef (`js/data/units.js` → `export const UNITS = {key: def}`)
```
{
  key, name, desc,                     // русские название и короткое описание роли
  category: 'building'|'land'|'air'|'sea'|'experimental',
  tier: 1|2|3,
  isBuilding?: true, isHQ?: true,
  move: 'land'|'hover'|'sea'|'air'|'none',
  layer: 'ground'|'sea'|'sub'|'air',
  radius,                              // px, для столкновений/выделения
  footprint?: [w,h],                   // клетки, для зданий
  placement?: 'land'|'water'|'pool',   // где можно строить (pool = на месторождении)
  hp, armor? (снижение урона, 0..), cost, buildTime (с при скорости 1),
  sight (px), speed (px/с), turnRate (рад/с), accel?,
  weapons: [{ name, range, minRange?, damage, reload (с), projectile:'bullet'|'shell'|'missile'|'artillery'|'bomb'|'torpedo'|'flak'|'laser',
              projSpeed, splash?, targets:['ground','sea','sub','air'], turret?: true, arc?, offset?:[x,y] }],
  builds?: [keys],                     // что производит (заводы/ЦК) — юниты появляются у здания
  constructs?: [keys],                 // какие здания может строить (строители)
  canBuild?: true, buildRate?,         // строитель: скорость строительства/ремонта
  income?,                             // кр./с (ЦК, экстрактор, генератор)
  upgradeTo?, upgradeCost?, upgradeTime?,
  requires?: [keys],                   // нужно иметь хотя бы одно из зданий
  transport?: { capacity, accepts:['land','hover'] },
  repairRate?, repairRadius?,          // ремонтный пункт / инженер
  ammoCap?, launcher?: 'nuke'|'antinuke', interceptRange?,  // ракетные шахты: ёмкость, тип, радиус защиты ПРО
  isAmmo?: true,                       // «боезапас» шахты (category 'ammo'): не юнит, увеличивает e.ammo шахты
  stealth?: true,                      // подлодка: видна только вблизи
  sprite: 'id для render/sprites.js',
}
```
### Обязательный состав (ключи фиксированы — по ним работают ИИ и интерфейс)
**Здания:** `hq` (ЦК, строит builder, доход, слабая самозащита), `extractor` → `extractor_t2` (на месторождении), `land_factory` → `land_factory_t2`, `air_factory` → `air_factory_t2`, `shipyard` → `shipyard_t2` (на воде), `exp_factory` (экспериментальный цех, requires любой завод T2), `turret_gun` → `turret_gun_t2` → `turret_gun_t3`, `turret_aa` → `turret_aa_t2` → `turret_aa_t3`, `turret_artillery` (T2) → `turret_artillery_t3`, `turret_naval` → `turret_naval_t2` → `turret_naval_t3` (на воде), `extractor_t2` → `extractor_t3`, `nuke_silo` (T3, requires `exp_factory`, 2 ракеты `nuke_missile`), `antinuke` (ПРО, T2, в 4 раза дешевле, 10 перехватчиков `antinuke_missile`), `fabricator` (дорогой генератор кредитов), `repair_bay`, `radar`.
**Наземные (land_factory):** `builder`, `scout_buggy`, `light_tank`, `artillery`, `aa_vehicle`, `hover_tank` (ховер, амфибия); **T2:** `heavy_tank`, `mlrs`, `heavy_hover`, `combat_engineer` (строитель+ремонт, с оружием), `apc` (наземный транспорт).
**Авиация (air_factory):** `air_scout`, `gunship`, `interceptor` (только по воздуху), `air_transport` (перевозит наземных); **T2:** `bomber`, `heavy_gunship`.
**Флот (shipyard):** `amph_builder` (строитель-амфибия), `gunboat`, `frigate`, `submarine` (скрытная, только по кораблям/подлодкам), `sea_transport`; **T2:** `missile_cruiser` (ПВО + ракеты по земле), `battleship`.
**Экспериментальные (exp_factory):** `exp_tank` (сверхтяжёлый танк), `exp_hover` (ховер-крепость, амфибия), `exp_airship` (летающая крепость).
Баланс: камень-ножницы-бумага (ПВО против авиации, артиллерия против зданий/турелей, ховеры быстрые и слабые, подлодки против флота, тяжёлые медленные и прочные).
Примерные масштабы: лёгкий танк ~45 px/с, ~250 HP, ~250 кр.; ЦК доход ~8 кр./с; экстрактор ~6 кр./с (T2 ~12); старт 4000 кр.

## Команды (`game.issue(pid, cmd)`) — реализует `sim/index.js` handleCommand
```
{type:'move',    ids:[...], x, y, queue?:bool, attackMove?:bool}   // строй/разброс точек назначения — на симуляции
{type:'attack',  ids, target}                                       // target — id
{type:'stop',    ids}
{type:'patrol',  ids, x, y, points?:[{x,y}], queue?}                // points — маршрут (до 32 точек, по кругу); без points — туда-обратно до x,y
{type:'guard',   ids, target}                                       // сопровождать/охранять
{type:'build',   ids, unit, x, y, queue?}                           // строители ставят здание unit (центр x,y, снап — симуляция через map.snapBuilding)
{type:'unplan',  ids, unit, x, y}                                   // убрать из очереди строителей ещё не начатую постройку (план)
{type:'assist',  ids, target}                                       // помочь строить / ремонтировать
{type:'produce', id, unit, count?:number}                           // count<0 — отмена из очереди; count по умолчанию 1
{type:'repeat',  id, on:bool}                                       // повтор очереди завода
{type:'upgrade', id}
{type:'rally',   id, x, y}
{type:'load',    ids, target}                                       // посадить ids в транспорт target
{type:'unload',  id, x, y}
{type:'sell',    id}                                                // продать/разобрать здание (возврат 50%)
{type:'launch',  id, x, y}                                          // пуск ядерной ракеты из шахты id в точку x,y (любое место карты)
```
Проверки владельца/денег/требований — в симуляции; при невозможности вернуть `false` и (для живого игрока) `emit('notify', pid, 'Недостаточно кредитов', 'error')`.
Экономика: стоимость списывается **постепенно** по ходу производства/строительства; нет денег — прогресс стоит.

## Симуляция (`js/sim/index.js`)
```
export function initSim(game)
export function initEntity(game, e, opts)
export function setupStart(game)            // у каждого игрока: hq + 1–2 builder у player.start
export function updateSim(game, dt)         // движение, бой, снаряды, производство, строительство, доход, транспорт, ремонт
export function handleCommand(game, pid, cmd) -> bool
```
Помощники, которые полезно экспортировать для ИИ/UI (из `sim/index.js`): `canConstruct(game, pid, unitKey)` (требования + доступность), `canProduce(game, factory, unitKey)`, `isIdle(e)`.

## Мир
### GameMap (`js/world/map.js`)
```
map.id, map.name, map.w, map.h (клетки), map.width, map.height (px), map.tiles: Uint8Array
map.starts: [{x,y}] (px), map.pools: [{id, x, y, extractor: id|null}]
map.occupied: Int32Array (id здания на клетке)
map.inBounds(tx,ty), map.tileAt(tx,ty), map.terrainAt(x,y)
map.passable(move, tx, ty), map.passableAt(move, x, y)
map.snapBuilding(def, x, y) -> {x,y}; map.canPlace(def, x, y) -> bool; map.setOccupied(def, x, y, id|0)
```
Симуляция при постройке/разрушении здания вызывает `map.setOccupied` и `pathfinder.onMapChanged(tx,ty,w,h)`; экстрактор ставит/снимает `pool.extractor`.
### Карты (`js/world/maps.js`)
`export const MAP_LIST = [{id, name, desc, players, size:'S'|'M'|'L'|'XL', theme}]`; `export function createMap(mapId, seed, playerCount) -> GameMap`.
### Pathfinder (`js/world/pathfinding.js`)
```
new Pathfinder(map)
findPath(move, sx, sy, tx, ty) -> [{x,y}, ...] px (сглаженный, без стартовой точки) | null
reachable(move, ax, ay, bx, by) -> bool      // компоненты связности
nearestPassable(move, x, y) -> {x,y}|null
onMapChanged(tx, ty, w, h)
```
### Fog (`js/world/fog.js`)
`new Fog(map, teams)`; `update(game)` (по `def.sight` живых и достроенных сущностей команды); `isVisible(team,x,y)`; `isExplored(team,x,y)`; доступ к сырому массиву для рисования.
### TerrainRenderer (`js/world/terrainRender.js`, DOM)
`new TerrainRenderer(map)`; `draw(ctx, camera)` (ctx уже в мировых координатах, рисовать только видимое, кешировать чанки); `drawFog(ctx, camera, game, team)`; `getMinimapCanvas()`; месторождения рисуются здесь.

## Рендер
Кадр (`render/renderer.js`, «Интерфейс»): очистка → `camera.applyTo(ctx)` → terrain.draw → сущности по слоям (sub → sea → ground-здания → ground-юниты) через `drawEntity` → `drawProjectiles` → air через `drawEntity` → `drawEffects` → terrain.drawFog → оверлеи выделения/HP/призрак постройки (UI).
Стратегический обзор (`renderStrategic`): при `camera.zoom <= camera.strategicZoom` (максимальное отдаление) сессия ставит `body.strategic-view` (HUD скрыт), рендер рисует обзорную карту, туман миникарты и иконки `ui/mapIcons.js` (`getMapIcon(type, color, size, dpr)`) вместо спрайтов. Значок — строго один цвет (цвет игрока), без обводки, теней и вторых цветов, с крупным силуэтом, по которому ясен тип (танк, самолёт, вертолёт, корабль…); у зданий — сплошная плашка с вырезанным знаком. Выделение значок не перекрашивает — вокруг него рисуется кольцо. Правила проверяет `tests/icons-test.mjs`.
Реплей (`ui/replay.js`, `ui/replayPlayer.js`): `ReplayRecorder` подписывается на события Game и после каждого `game.step()` (`session.replay.onStep()`) раз в 15 тиков пишет снимок живых сущностей (id, x, y, тип, владелец, HP, флаги) в типизированные массивы, плюс гибели, клетки боёв и ядерные ракеты; при большом объёме снимки прореживаются. Повтор приказов не используется: ИИ и поиск пути зависят от бюджета времени. `ReplayPlayer` рисует запись на `#game` без симуляции: вся карта, значки `getMapIcon`, ×4 по умолчанию, ≤30 кадров/с. Последний бой хранится в IndexedDB (`steelfront-replays`). Карту плеер пересоздаёт `createMap(mapCfgId, seed, players)` и сверяет `tilesHash` из заголовка; при несовпадении берёт сохранённую миниатюру. Файл `.sfreplay` (`encodeReplay`/`decodeReplay`, `replayToBlob`/`replayFromBlob`): «SFRP», u16 версия, u16 флаги, u32 длина JSON, JSON {header, nukes, lens}, затем массивы с выравниванием по 4 байта и PNG-миниатюра карты (`lens.ovPng`, запасная подложка); целиком сжат gzip, если браузер умеет `CompressionStream`. Чтение проверяет все размеры и границы, предел 256 МБ. Лог боя — `ui/gamelog.js` (`session.log`), выгрузка статистики JSON/CSV и скачивание — `ui/exports.js`. Проверка — `tests/ui-replay.mjs`.
`render/sprites.js` («Симуляция»):
```
preloadSprites(game)                         // предрендер спрайтов в offscreen canvas по типу и цвету
drawEntity(ctx, e, game)                     // ctx в мировых координатах; учитывает e.built (строящееся — каркас/прозрачность)
drawProjectiles(ctx, game); drawEffects(ctx, game)
getIcon(type, colorIndex, size) -> HTMLCanvasElement   // иконка для кнопок
```
Камера (`render/camera.js`): `x, y, zoom, viewW, viewH, dpr`, `toWorld, toScreen, bounds(), applyTo(ctx), centerOn`.

## Онлайн и детерминизм
Онлайн — детерминированный lockstep: все клиенты считают одну и ту же симуляцию, по сети идут только приказы.
**Правила для симуляции, мира, ИИ и ботов (иначе онлайн рассинхронизируется):**
- случайность только через `game.rng` / RNG с зерном от `game.seed` (не `Math.random`), время только через `game.tick`/`game.time`
  (не `Date.now`/`performance.now`; замеры времени допустимы лишь для статистики и не должны влиять на решения);
- бюджеты работы — в единицах работы (узлы A* и т.п.), не в миллисекундах; порядок обхода — по массивам/Map (порядок вставки);
- интерфейс, рендер и звук не меняют состояние игры и не трогают `game.rng`; все действия игрока — только `game.issue`
  (через `Controller.issue`, который в онлайне отправляет приказ на сервер);
- `game.localPlayer` влияет только на отображение (уведомления, `e.detected`), не на ход боя.

Модули:
- `server/online-server.mjs` — `startServer({port, host, root, turnMs, quiet}) -> {port, close(), stats()}`: статика папки `web/`,
  `/health`, WebSocket `/ws` (`server/ws.mjs` — RFC 6455 на `http`/`crypto`), комнаты и лобби, рассылка ходов, ожидание
  отстающих, сверка отпечатков. Симуляцию не считает. Протокол описан в шапке файла.
- `js/net/client.js` — `NetClient` (`connect(url, {name, version})`, `send`, `on(type, fn)`, `close`), `defaultServerUrl()`,
  `normalizeServerUrl(input)`, `onlineVersion()` (версия игры + отпечаток данных).
- `js/net/lockstep.js` — `Lockstep(game, {turnTicks, syncEvery, onSync, onStep, onError})`: `push(n, cmds)`, `available()`,
  `step()`, `drain()`; ход n — тики n·T+1…(n+1)·T, приказы хода выполняются перед его первым тиком.
  `applyNetCommand(game, pid, cmd)` — приказ из сети, включая служебные `_leave {mode:'ai'|'idle'}` и `_surrender`.
- `js/net/hash.js` — `stateHash(game)` (отпечаток состояния), `dataFingerprint(units, maps)`.
- `js/ui/online.js` — экран «Онлайн» (`OnlineLobby`), `js/ui/netplay.js` — `NetPlay`: цикл ходов в сессии.
  `new Session(app, cfg, {net: {client, you, turnTicks, onLeave}})` — онлайн-бой; без `net` поведение прежнее.
- Проверка: `tests/online-test.mjs`.

## ИИ (`js/ai/ai.js`)
`export class AIController { constructor(game, playerId, difficulty); update(dt) }` — вызывается каждый тик, сам себя троттлит. Читает состояние только через публичные поля и видимость своей команды (бонусов к доходу нет ни на одной сложности, «видеть всё» тоже нельзя). Приказы — только через `game.issue`.
Контроллер создаётся через `createAI(game, playerId, difficulty)` (`js/ai/factory.js`): для 'invincible' — `InvincibleAI` (`js/ai/invincible/`, наследник `AIController` со своими модулями экономики, укреплений, производства, технологий и армии; без бонусов к доходу), иначе `AIController`. Тестовая фора по доходу (`player.incomeMult`) задаётся только в `tests/ai-invincible.mjs`.

## Пользовательские боты (`js/bots/`)
Игрок `{ai: 'bot', bot: {name, code}}` в конфигурации `Game` получает `BotController` (`js/bots/runner.js`) через `createAI(game, pid, difficulty, playerCfg)`.
Код бота компилируется `new Function` (глобальные объекты затенены) и получает только `BotAPI` (`js/bots/api.js`): свои сущности,
видимые своей команде чужие, память о замеченных зданиях, справочник юнитов, помощники карты и приказы через `game.issue`.
Полное описание для авторов ботов — `BOT_API.md` (генерируется `node tools/gen-bot-docs.mjs`). Меняя API, баланс в `data/units.js`
или правила симуляции, обновите `tools/BOT_API.template.md` и перегенерируйте документацию.
