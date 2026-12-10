// Значки юнитов и зданий для мини-карты и стратегического обзора.
//
// Правила набора (их проверяет tests/icons-test.mjs):
//  • значок одного цвета — цвета игрока; никаких обводок, вторых цветов и теней;
//  • никаких мелких деталей: только крупный силуэт, по которому сразу ясен тип техники;
//  • юниты — силуэты-пиктограммы (техника, флот и вертолёты — сбоку, самолёты и дрон — сверху), носом вправо;
//  • здания — сплошная плашка (квадрат; турели — круг; ЦК — звезда) с вырезанным знаком: «дырки» — это
//    прозрачность, а не второй цвет;
//  • выделение значок не перекрашивает — вокруг него рисуется кольцо (renderer.js, minimap.js).
// Значки рисуются векторно один раз и кэшируются по (тип, цвет, размер).
import { settings } from './settings.js';
import { UNITS } from '../data/units.js';

const TAU = Math.PI * 2;
const cache = new Map();

// ---------------------------------------------------------------- примитивы
// Все примитивы дописывают подпуть в текущий путь и обходят контур по часовой стрелке, поэтому
// пересекающиеся фигуры в одном пути сливаются в единый силуэт без швов.
function rr(c, x, y, w, h, r = 0) {
  r = Math.min(r, w / 2, h / 2);
  c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath();
}
function ci(c, x, y, r) { c.moveTo(x + r, y); c.arc(x, y, r, 0, TAU); c.closePath(); }
function el(c, x, y, rx, ry) { c.moveTo(x + rx, y); c.ellipse(x, y, rx, ry, 0, 0, TAU); c.closePath(); }
function pg(c, p) {
  let a = 0;
  for (let i = 0; i < p.length; i += 2) { const j = (i + 2) % p.length; a += p[i] * p[j + 1] - p[j] * p[i + 1]; }
  const n = p.length / 2;
  const at = a >= 0 ? (k) => k : (k) => n - 1 - k;                  // всегда по часовой
  c.moveTo(p[at(0) * 2], p[at(0) * 2 + 1]);
  for (let k = 1; k < n; k++) c.lineTo(p[at(k) * 2], p[at(k) * 2 + 1]);
  c.closePath();
}
function mir(c, p) {                                                 // фигура и её зеркало относительно оси X
  pg(c, p);
  const m = []; for (let i = 0; i < p.length; i += 2) m.push(p[i], -p[i + 1]);
  pg(c, m);
}
function bar(c, x1, y1, x2, y2, w) {                                 // толстый отрезок
  const dx = x2 - x1, dy = y2 - y1, l = Math.hypot(dx, dy) || 1, nx = (-dy / l) * (w / 2), ny = (dx / l) * (w / 2);
  pg(c, [x1 + nx, y1 + ny, x2 + nx, y2 + ny, x2 - nx, y2 - ny, x1 - nx, y1 - ny]);
}
function star(c, R, r, cx = 0, cy = 0) {
  const p = [];
  for (let k = 0; k < 10; k++) { const a = -Math.PI / 2 + (k / 10) * TAU, q = k % 2 ? r : R; p.push(cx + Math.cos(a) * q, cy + Math.sin(a) * q); }
  pg(c, p);
}

// ---------------------------------------------------------------- юниты
// Координаты в квадрате [-1, 1], x вправо, y вниз. U[имя](c, o): c — контекст, o.add() — залить цветом,
// o.cut() — вырезать (прозрачность), o.line(w)/o.cutLine(w) — то же для линий.
const U = {};

// --- наземная техника (вид сбоку: гусеницы/колёса, корпус, башня, ствол) ---
U.tank = (c, o) => {
  c.beginPath();
  rr(c, -0.92, 0.04, 1.84, 0.46, 0.23);                              // гусеницы
  pg(c, [-0.8, 0.1, -0.7, -0.16, 0.6, -0.16, 0.84, 0.1]);            // корпус со скошенным лбом
  rr(c, -0.42, -0.5, 0.74, 0.38, 0.15);                              // башня
  rr(c, 0.2, -0.42, 0.76, 0.13, 0.05);                               // ствол
  o.add();
};
U.heavy_tank = (c, o) => {
  c.beginPath();
  rr(c, -0.96, 0.02, 1.92, 0.5, 0.25);
  pg(c, [-0.86, 0.1, -0.76, -0.2, 0.68, -0.2, 0.92, 0.1]);
  rr(c, -0.54, -0.54, 0.96, 0.42, 0.12);                             // широкая башня
  rr(c, 0.3, -0.46, 0.62, 0.19, 0.04);                               // толстый ствол
  rr(c, 0.8, -0.52, 0.17, 0.31, 0.04);                               // дульный тормоз
  o.add();
};
U.exp_tank = (c, o) => {
  c.beginPath();
  rr(c, -0.98, 0.1, 1.96, 0.5, 0.25);
  pg(c, [-0.9, 0.18, -0.8, -0.14, 0.72, -0.14, 0.96, 0.18]);
  rr(c, -0.8, -0.44, 0.46, 0.34, 0.1);                               // кормовая башенка
  rr(c, -0.38, -0.66, 0.84, 0.54, 0.12);                             // главная башня
  rr(c, 0.34, -0.6, 0.64, 0.13, 0.04);                               // два ствола
  rr(c, 0.34, -0.4, 0.64, 0.13, 0.04);
  o.add();
};
U.arty = (c, o) => {
  c.beginPath();
  rr(c, -0.92, 0.1, 1.7, 0.42, 0.21);
  pg(c, [-0.82, 0.16, -0.74, -0.1, 0.5, -0.1, 0.68, 0.16]);
  pg(c, [-0.74, -0.1, -0.62, -0.46, 0.12, -0.46, 0.3, -0.1]);        // рубка
  bar(c, -0.12, -0.34, 0.84, -0.86, 0.17);                           // ствол под большим углом
  o.add();
};
U.mlrs = (c, o) => {
  c.beginPath();
  rr(c, -0.94, -0.02, 1.88, 0.3, 0.1);                               // шасси
  pg(c, [0.32, -0.02, 0.4, -0.3, 0.66, -0.3, 0.94, -0.02]);          // кабина
  for (const x of [-0.62, -0.12, 0.64]) ci(c, x, 0.32, 0.22);        // колёса
  pg(c, [-0.92, -0.04, -0.72, 0.2, 0.08, -0.34, -0.12, -0.58]);      // наклонная пусковая рама
  pg(c, [-0.12, -0.58, 0.08, -0.34, 0.2, -0.38, 0.0, -0.64]);
  o.add();
};
U.aa = (c, o) => {
  c.beginPath();
  rr(c, -0.9, 0.12, 1.8, 0.42, 0.21);
  pg(c, [-0.78, 0.18, -0.68, -0.08, 0.58, -0.08, 0.8, 0.18]);
  rr(c, -0.46, -0.36, 0.78, 0.3, 0.12);
  bar(c, -0.1, -0.26, 0.2, -0.94, 0.12);                             // два стоящих стволов
  bar(c, 0.16, -0.26, 0.46, -0.94, 0.12);
  o.add();
};
const hoverBase = (c) => {
  rr(c, -0.96, 0.3, 1.92, 0.22, 0.11);                               // юбка на воздушной подушке
  pg(c, [-0.84, 0.22, -0.74, -0.04, 0.62, -0.04, 0.86, 0.22]);       // корпус
  el(c, -0.68, -0.12, 0.1, 0.3);                                     // кольцо нагнетающего вентилятора
};
U.hover = (c, o) => {
  c.beginPath(); hoverBase(c);
  rr(c, -0.3, -0.44, 0.66, 0.4, 0.14); rr(c, 0.2, -0.36, 0.76, 0.13, 0.05);
  o.add();
  c.beginPath(); rr(c, -0.9, 0.2, 1.8, 0.06, 0.03); o.cut();         // зазор между подушкой и корпусом
};
U.heavy_hover = (c, o) => {
  c.beginPath(); hoverBase(c);
  rr(c, -0.38, -0.54, 0.86, 0.5, 0.14); rr(c, 0.34, -0.5, 0.62, 0.14, 0.04); rr(c, 0.34, -0.3, 0.62, 0.14, 0.04);
  o.add();
  c.beginPath(); rr(c, -0.9, 0.2, 1.8, 0.06, 0.03); o.cut();
};
U.apc = (c, o) => {
  c.beginPath();
  pg(c, [-0.94, 0.34, -0.94, -0.06, 0.46, -0.06, 0.96, 0.16, 0.96, 0.34]);   // коробка со скосом лба
  pg(c, [-0.6, -0.06, -0.5, -0.4, 0.26, -0.4, 0.5, -0.06]);                  // рубка
  rr(c, 0.0, -0.56, 0.4, 0.12, 0.04);                                         // пулемёт
  for (const x of [-0.62, -0.06, 0.58]) ci(c, x, 0.36, 0.22);                 // колёса
  o.add();
};
U.buggy = (c, o) => {
  c.beginPath();
  rr(c, -0.86, -0.14, 1.72, 0.36, 0.15);
  pg(c, [-0.36, -0.14, -0.22, -0.46, 0.18, -0.46, 0.34, -0.14]);
  ci(c, -0.56, 0.26, 0.28); ci(c, 0.56, 0.26, 0.28);                 // крупные колёса
  o.add();
};
// строитель: гусеничное шасси, кабина и стрела с ковшом
const digger = (c) => {
  rr(c, -0.92, 0.14, 1.5, 0.42, 0.21);
  rr(c, -0.8, -0.32, 0.64, 0.52, 0.1);
  bar(c, -0.2, -0.16, 0.34, -0.62, 0.15);
  bar(c, 0.34, -0.62, 0.74, -0.06, 0.13);
  pg(c, [0.66, -0.1, 0.96, 0.0, 0.86, 0.28, 0.6, 0.14]);
};
U.builder = (c, o) => { c.beginPath(); digger(c); o.add(); };
U.engineer = (c, o) => {                                             // бронированная машина с орудием и краном на корме
  c.beginPath();
  rr(c, -0.92, 0.1, 1.84, 0.46, 0.23);
  pg(c, [-0.8, 0.16, -0.7, -0.1, 0.6, -0.1, 0.84, 0.16]);
  rr(c, -0.14, -0.46, 0.66, 0.38, 0.13);
  rr(c, 0.4, -0.38, 0.54, 0.13, 0.05);
  bar(c, -0.62, -0.06, -0.78, -0.7, 0.15);                                   // мачта крана
  bar(c, -0.78, -0.7, -0.3, -0.5, 0.13);                                     // стрела
  o.add();
};
U.amph = (c, o) => {
  c.beginPath();
  rr(c, -0.94, 0.3, 1.88, 0.24, 0.12);
  pg(c, [-0.82, 0.24, -0.74, 0.0, 0.58, 0.0, 0.82, 0.24]);
  rr(c, -0.62, -0.4, 0.52, 0.44, 0.1);
  bar(c, -0.14, -0.22, 0.34, -0.64, 0.14);
  bar(c, 0.34, -0.64, 0.72, -0.06, 0.12);
  pg(c, [0.64, -0.1, 0.94, 0.0, 0.84, 0.26, 0.58, 0.14]);
  o.add();
  c.beginPath(); rr(c, -0.88, 0.22, 1.76, 0.06, 0.03); o.cut();
};

// --- авиация: самолёты и дрон — сверху, вертолёты и дирижабль — сбоку ---
U.scout_plane = (c, o) => {                                          // лёгкий разведчик: прямое длинное крыло, Т-образный хвост
  c.beginPath();
  pg(c, [1, 0, 0.72, -0.1, -0.6, -0.08, -0.97, -0.04, -0.97, 0.04, -0.6, 0.08, 0.72, 0.1]);
  mir(c, [0.2, -0.07, 0.1, -0.98, -0.22, -0.98, -0.18, -0.07]);
  mir(c, [-0.68, -0.05, -0.78, -0.44, -0.97, -0.44, -0.92, -0.05]);
  o.add();
};
const jetPath = (c) => {
  pg(c, [1, 0, 0.62, -0.1, 0.1, -0.12, -0.6, -0.12, -0.97, -0.08, -0.97, 0.08, -0.6, 0.12, 0.1, 0.12, 0.62, 0.1]);
  mir(c, [0.24, -0.1, -0.5, -0.94, -0.76, -0.94, -0.62, -0.1]);     // стреловидные крылья
  mir(c, [-0.66, -0.1, -0.84, -0.44, -1.0, -0.44, -0.97, -0.1]);    // стабилизаторы
};
U.jet = (c, o) => { c.beginPath(); jetPath(c); o.add(); };
U.bomber = (c, o) => {
  c.beginPath();
  pg(c, [0.98, 0, 0.72, -0.17, -0.7, -0.16, -0.96, -0.08, -0.96, 0.08, -0.7, 0.16, 0.72, 0.17]);
  mir(c, [0.3, -0.15, -0.22, -1.0, -0.62, -1.0, -0.56, -0.15]);
  mir(c, [-0.7, -0.15, -0.78, -0.5, -0.97, -0.5, -0.93, -0.15]);
  rr(c, -0.14, -0.5, 0.52, 0.16, 0.08); rr(c, -0.14, 0.34, 0.52, 0.16, 0.08);  // двигатели
  rr(c, -0.32, -0.82, 0.5, 0.16, 0.08); rr(c, -0.32, 0.66, 0.5, 0.16, 0.08);
  o.add();
};
// вертолёт сбоку: фонарь, хвостовая балка, несущий винт на мачте, рулевой винт
const heliBody = (c, bx = 0.2, ry = 0.28) => {
  el(c, bx, 0.02, 0.56, ry);
  pg(c, [bx - 0.35, -0.08, -0.96, -0.1, -0.96, 0.0, bx - 0.35, 0.16]);       // хвостовая балка
  pg(c, [-0.96, -0.1, -0.84, -0.44, -0.72, -0.44, -0.74, -0.06]);            // киль
  rr(c, -0.98, -0.5, 0.07, 0.4, 0.03);                                       // рулевой винт
  rr(c, bx - 0.04, -0.54, 0.08, 0.34, 0);                                    // мачта
  rr(c, -0.66, -0.62, 1.7, 0.09, 0.045);                                     // несущий винт
};
U.heli = (c, o) => {
  c.save(); c.scale(0.93, 0.93); c.beginPath(); heliBody(c);
  rr(c, -0.1, 0.36, 0.86, 0.06, 0.03); bar(c, 0.0, 0.2, 0.0, 0.38, 0.06); bar(c, 0.56, 0.2, 0.56, 0.38, 0.06);   // лыжи
  o.add(); c.restore();
};
U.heli_heavy = (c, o) => {
  c.save(); c.scale(0.93, 0.93); c.beginPath(); heliBody(c, 0.2, 0.32);
  rr(c, -0.2, 0.2, 0.9, 0.08, 0.04);                                         // короткие крылья
  ci(c, 0.0, 0.38, 0.13); ci(c, 0.46, 0.38, 0.13);                           // ракетные блоки
  ci(c, 0.78, 0.22, 0.1);                                                    // подкрыльевая турель
  o.add(); c.restore();
};
U.heli_transport = (c, o) => {                                       // тандем: два винта над длинным фюзеляжем
  c.beginPath();
  rr(c, -0.92, -0.16, 1.84, 0.52, 0.22);
  pg(c, [-0.92, -0.1, -0.8, -0.5, -0.5, -0.5, -0.5, -0.1]);                  // задний пилон
  rr(c, 0.3, -0.5, 0.09, 0.4, 0);                                            // передняя мачта
  rr(c, -0.04, -0.58, 0.96, 0.09, 0.045);                                    // передний винт
  rr(c, -0.98, -0.66, 0.9, 0.09, 0.045);                                     // задний винт
  ci(c, 0.52, 0.42, 0.1); ci(c, -0.45, 0.42, 0.1);                           // стойки шасси
  o.add();
};
U.drone = (c, o) => {                                                // квадрокоптер: рама-крест и четыре винта
  c.beginPath();
  bar(c, -0.6, -0.6, 0.6, 0.6, 0.14); bar(c, 0.6, -0.6, -0.6, 0.6, 0.14);
  ci(c, 0, 0, 0.26);
  for (const [x, y] of [[0.62, 0.62], [-0.62, 0.62], [0.62, -0.62], [-0.62, -0.62]]) ci(c, x, y, 0.33);
  o.add();
  c.beginPath(); for (const [x, y] of [[0.62, 0.62], [-0.62, 0.62], [0.62, -0.62], [-0.62, -0.62]]) ci(c, x, y, 0.17); o.cut();
};
U.airship = (c, o) => {                                              // дирижабль: баллон, оперение, гондола
  c.beginPath();
  el(c, 0.02, -0.08, 0.96, 0.44);
  pg(c, [-0.96, -0.14, -0.7, -0.6, -0.5, -0.5, -0.56, -0.14]);               // верхний стабилизатор
  pg(c, [-0.96, -0.02, -0.7, 0.44, -0.5, 0.34, -0.56, -0.02]);               // нижний
  rr(c, -0.3, 0.3, 0.64, 0.26, 0.12);                                        // гондола
  o.add();
};

// --- флот: вид сбоку, нос вправо ---
function hull(c, x0, x1, deck, keel, rake) {
  pg(c, [x0, deck, x1 - 0.4, deck, x1, deck - 0.12, x1 - rake, keel, x0 + 0.08, keel]);
}
U.gunboat = (c, o) => {
  c.beginPath();
  hull(c, -0.78, 0.86, 0.04, 0.36, 0.2);
  pg(c, [-0.5, 0.04, -0.44, -0.3, 0.0, -0.3, 0.12, 0.04]);                   // рубка
  rr(c, 0.3, -0.14, 0.26, 0.2, 0.08); rr(c, 0.44, -0.1, 0.42, 0.09, 0.03);   // орудие
  o.add();
};
U.frigate = (c, o) => {
  c.beginPath();
  hull(c, -0.96, 0.98, 0.06, 0.38, 0.26);
  pg(c, [-0.3, 0.06, -0.24, -0.32, 0.2, -0.32, 0.32, 0.06]);                 // надстройка
  rr(c, -0.02, -0.76, 0.07, 0.46, 0.02); rr(c, -0.12, -0.62, 0.27, 0.06, 0.02);   // мачта
  rr(c, 0.46, -0.1, 0.26, 0.18, 0.07); rr(c, 0.6, -0.06, 0.38, 0.09, 0.03);  // носовое орудие
  rr(c, -0.76, -0.1, 0.26, 0.18, 0.07); rr(c, -0.62, -0.06, 0.3, 0.09, 0.03); // кормовое
  o.add();
};
U.cruiser = (c, o) => {
  c.beginPath();
  hull(c, -1.0, 1.0, 0.1, 0.42, 0.3);
  pg(c, [-0.42, 0.1, -0.36, -0.28, 0.3, -0.28, 0.44, 0.1]);
  rr(c, -0.2, -0.54, 0.44, 0.28, 0.06);
  rr(c, 0.01, -0.9, 0.07, 0.4, 0.02);
  bar(c, -0.8, 0.1, -0.6, -0.34, 0.2);                                       // наклонные пусковые установки
  bar(c, 0.58, 0.1, 0.78, -0.34, 0.2);
  o.add();
};
U.battleship = (c, o) => {
  c.beginPath();
  hull(c, -1.0, 1.0, 0.14, 0.46, 0.32);
  pg(c, [-0.18, 0.14, -0.12, -0.16, 0.2, -0.16, 0.28, 0.14]);                // башенная надстройка
  rr(c, -0.1, -0.42, 0.26, 0.3, 0.05); rr(c, -0.04, -0.66, 0.14, 0.26, 0.03); rr(c, 0.02, -0.94, 0.05, 0.3, 0.02);
  pg(c, [-0.52, 0.14, -0.48, -0.26, -0.3, -0.26, -0.28, 0.14]);              // труба
  rr(c, 0.62, -0.16, 0.3, 0.3, 0.09); rr(c, 0.8, -0.1, 0.2, 0.1, 0.03); rr(c, 0.8, 0.02, 0.2, 0.1, 0.03);   // носовая башня
  rr(c, 0.3, -0.18, 0.28, 0.32, 0.09);                                       // вторая башня
  rr(c, -0.9, -0.14, 0.3, 0.28, 0.09);                                       // кормовая башня
  o.add();
};
U.sub = (c, o) => {
  c.beginPath();
  el(c, 0.0, 0.14, 0.98, 0.28);                                              // корпус-сигара
  rr(c, -0.24, -0.26, 0.42, 0.44, 0.1);                                      // рубка
  rr(c, 0.0, -0.56, 0.07, 0.34, 0.02); rr(c, 0.0, -0.56, 0.24, 0.07, 0.03);  // перископ
  pg(c, [-0.84, 0.14, -0.98, -0.22, -0.74, -0.22, -0.62, 0.1]);              // оперение
  o.add();
};
U.ferry = (c, o) => {
  c.beginPath();
  hull(c, -0.96, 0.98, 0.08, 0.38, 0.12);                                    // плоскодонный десантный катер
  rr(c, -0.9, -0.38, 0.4, 0.5, 0.06);                                        // рубка
  rr(c, -0.4, -0.26, 0.38, 0.38, 0.04); rr(c, 0.04, -0.26, 0.38, 0.38, 0.04); // грузовые контейнеры
  pg(c, [0.5, 0.08, 0.98, -0.1, 1.0, 0.0, 0.62, 0.12]);                      // носовая аппарель
  o.add();
};
U.exp_hover = (c, o) => {
  c.beginPath();
  rr(c, -0.98, 0.32, 1.96, 0.24, 0.12);
  pg(c, [-0.88, 0.26, -0.78, -0.08, 0.68, -0.08, 0.9, 0.26]);
  rr(c, -0.5, -0.46, 0.36, 0.4, 0.12); rr(c, -0.4, -0.38, 0.5, 0.1, 0.04);   // кормовая башня и ствол
  rr(c, -0.06, -0.7, 0.34, 0.66, 0.08);                                      // командная рубка
  rr(c, 0.34, -0.5, 0.4, 0.44, 0.13); rr(c, 0.6, -0.4, 0.38, 0.12, 0.04); rr(c, 0.6, -0.22, 0.38, 0.12, 0.04);
  o.add();
  c.beginPath(); rr(c, -0.92, 0.22, 1.84, 0.06, 0.03); o.cut();
};
U.nuke = (c, o) => {                                                 // ракета: корпус, боеголовка, стабилизаторы (под 45°)
  c.save(); c.translate(0.1, -0.1); c.scale(0.86, 0.86); c.rotate(-Math.PI / 4); c.beginPath();
  rr(c, -0.7, -0.2, 1.1, 0.4, 0.14);
  pg(c, [0.32, -0.2, 0.98, 0, 0.32, 0.2]);
  mir(c, [-0.7, -0.18, -0.98, -0.5, -0.4, -0.18]);
  o.add(); c.restore();
};
U.interceptor_missile = (c, o) => {
  c.save(); c.translate(0.06, -0.06); c.scale(0.9, 0.9); c.rotate(-Math.PI / 4); c.beginPath();
  rr(c, -0.7, -0.12, 1.1, 0.24, 0.1);
  pg(c, [0.32, -0.12, 1.0, 0, 0.32, 0.12]);
  mir(c, [-0.7, -0.1, -0.96, -0.34, -0.42, -0.1]);
  o.add(); c.restore();
};

// ---------------------------------------------------------------- здания
// Знак рисуется в квадрате [-1, 1] и вырезается из плашки. o.cut()/o.cutLine(w) — прозрачность.
const G = {};
G.extractor = (c, o) => {                                            // капля
  c.beginPath(); ci(c, 0, 0.28, 0.64); pg(c, [0, -0.92, 0.541, -0.061, -0.541, -0.061]); o.cut();
};
G.fabricator = (c, o) => { c.beginPath(); pg(c, [0.16, -0.92, -0.58, 0.12, -0.08, 0.12, -0.24, 0.92, 0.58, -0.14, 0.06, -0.14]); o.cut(); };
G.land_factory = (c, o) => {                                         // цех с пилообразной крышей и трубой
  c.beginPath();
  pg(c, [-0.8, 0.8, -0.8, -0.04, -0.8, -0.44, -0.3, -0.04, -0.3, -0.44, 0.2, -0.04, 0.8, -0.04, 0.8, 0.8]);
  rr(c, 0.36, -0.86, 0.3, 0.9, 0);
  o.cut();
};
G.air_factory = (c, o) => { c.save(); c.rotate(-Math.PI / 2); c.scale(0.95, 0.95); c.beginPath(); jetPath(c); o.cut(); c.restore(); };
G.shipyard = (c, o) => {                                             // якорь
  c.beginPath(); c.arc(0, -0.58, 0.19, 0, TAU); o.cutLine(0.17);
  c.beginPath(); c.moveTo(0, -0.38); c.lineTo(0, 0.72); c.moveTo(-0.42, -0.14); c.lineTo(0.42, -0.14); o.cutLine(0.19);
  c.beginPath(); c.arc(0, 0.06, 0.68, 0.32, Math.PI - 0.32); o.cutLine(0.19);
};
G.exp_factory = (c, o) => { c.beginPath(); pg(c, [0, -0.96, 0.2, -0.2, 0.96, 0, 0.2, 0.2, 0, 0.96, -0.2, 0.2, -0.96, 0, -0.2, -0.2]); o.cut(); };
G.repair_bay = (c, o) => { c.beginPath(); rr(c, -0.2, -0.86, 0.4, 1.72, 0.08); rr(c, -0.86, -0.2, 1.72, 0.4, 0.08); o.cut(); };
G.radar = (c, o) => {
  c.beginPath(); ci(c, -0.5, 0.5, 0.2); o.cut();
  for (const r of [0.55, 1.0]) { c.beginPath(); c.arc(-0.5, 0.5, r, -Math.PI / 2, 0); o.cutLine(0.2); }
};
G.nuke_silo = (c, o) => {                                            // знак радиации
  for (let k = 0; k < 3; k++) {
    const a = -Math.PI / 2 + (k / 3) * TAU, h = 0.52;
    c.beginPath(); c.moveTo(Math.cos(a - h) * 0.3, Math.sin(a - h) * 0.3); c.arc(0, 0, 0.94, a - h, a + h); c.arc(0, 0, 0.3, a + h, a - h, true); c.closePath(); o.cut();
  }
  c.beginPath(); ci(c, 0, 0, 0.16); o.cut();
};
G.antinuke = (c, o) => {                                             // щит с ракетой-перехватчиком
  c.beginPath(); c.moveTo(0, -0.94); c.lineTo(0.8, -0.62); c.lineTo(0.8, 0.0); c.quadraticCurveTo(0.74, 0.64, 0, 0.96); c.quadraticCurveTo(-0.74, 0.64, -0.8, 0.0); c.lineTo(-0.8, -0.62); c.closePath(); o.cut();
  c.beginPath(); rr(c, -0.12, -0.34, 0.24, 0.8, 0.1); pg(c, [-0.12, -0.34, 0, -0.66, 0.12, -0.34]); pg(c, [-0.12, 0.3, -0.34, 0.5, -0.12, 0.46]); pg(c, [0.12, 0.3, 0.34, 0.5, 0.12, 0.46]); o.add();
};
G.turret_gun = (c, o) => { c.beginPath(); ci(c, -0.22, 0.02, 0.48); rr(c, -0.1, -0.18, 1.0, 0.36, 0.07); o.cut(); };
G.turret_aa = (c, o) => {
  c.beginPath(); c.moveTo(-0.64, 0.02); c.lineTo(0, -0.58); c.lineTo(0.64, 0.02); o.cutLine(0.26);
  c.beginPath(); c.moveTo(-0.64, 0.64); c.lineTo(0, 0.04); c.lineTo(0.64, 0.64); o.cutLine(0.26);
};
G.turret_artillery = (c, o) => { c.beginPath(); ci(c, -0.34, 0.4, 0.36); bar(c, -0.34, 0.4, 0.56, -0.56, 0.3); o.cut(); };
G.turret_naval = (c, o) => {
  c.beginPath(); ci(c, -0.2, -0.2, 0.32); rr(c, 0.0, -0.32, 0.92, 0.24, 0.06); o.cut();
  c.beginPath(); c.moveTo(-0.86, 0.5); c.quadraticCurveTo(-0.58, 0.22, -0.29, 0.5); c.quadraticCurveTo(0, 0.78, 0.29, 0.5); c.quadraticCurveTo(0.58, 0.22, 0.86, 0.5); o.cutLine(0.2);
};
// Сдвиг по вертикали: высокие мачты и стволы тянут габарит вверх, а масса силуэта внизу — выравниваем по массе.
const DY = {
  arty: 0.17, aa: 0.17, frigate: 0.12, cruiser: 0.16, battleship: 0.16, heli: 0.08, heli_heavy: 0.04, heli_transport: 0.05,
  sub: 0.06, amph: 0.06, exp_hover: 0.05, builder: 0.04, engineer: 0.04, mlrs: 0.03, gunboat: -0.02, nuke: 0, interceptor_missile: 0,
};
const ROUND = new Set(['turret_gun', 'turret_aa', 'turret_artillery', 'turret_naval']);

// ---------------------------------------------------------------- соответствие типов символам
const UNIT_SYM = {
  builder: 'builder', combat_engineer: 'engineer', scout_buggy: 'buggy', light_tank: 'tank', heavy_tank: 'heavy_tank',
  artillery: 'arty', mlrs: 'mlrs', aa_vehicle: 'aa', hover_tank: 'hover', heavy_hover: 'heavy_hover', apc: 'apc',
  air_scout: 'scout_plane', interceptor: 'jet', bomber: 'bomber', gunship: 'heli', heavy_gunship: 'heli_heavy',
  air_transport: 'heli_transport', recon_drone: 'drone',
  amph_builder: 'amph', gunboat: 'gunboat', frigate: 'frigate', submarine: 'sub', sea_transport: 'ferry',
  missile_cruiser: 'cruiser', battleship: 'battleship',
  exp_tank: 'exp_tank', exp_hover: 'exp_hover', exp_airship: 'airship', nuke_missile: 'nuke', antinuke_missile: 'interceptor_missile',
};
function bldSym(key) {
  const base = key.replace(/_t[23]$/, '');
  if (base === 'hq') return 'hq';
  if (G[base]) return base;
  if (key.startsWith('extractor')) return 'extractor';
  return null;
}
/** Какой символ рисовать для типа: { building, sym, pips } (pips — число отметок уровня T2/T3 у зданий). */
export function symbolOf(type) {
  const d = UNITS[type];
  if (!d) return { building: false, sym: 'tank' };
  if (d.isBuilding) {
    const m = /_t([23])$/.exec(type);
    return { building: true, sym: bldSym(type), pips: m ? Number(m[1]) - 1 : 0 };
  }
  let sym = UNIT_SYM[type];
  if (!sym) sym = d.move === 'air' ? 'jet' : d.move === 'sea' ? 'gunboat' : d.move === 'hover' ? 'hover' : 'tank';
  return { building: false, sym };
}

/** Масштаб значков из настроек («Значки на карте»). */
export function iconScale() {
  const k = Number(settings.mapIcons);
  return k > 0 && k <= 2 ? k : 0.4;
}
const rnd = (v) => Math.max(2.5, Math.round(v * 2) / 2);
/** Размер значка в CSS-пикселях для обзора с базовым размером base (обычный юнит). */
export function iconSizeFor(def, base) {
  if (!def) return base;
  if (def.isBuilding) {
    const f = Math.max(def.footprint?.[0] || 2, def.footprint?.[1] || 2);
    return rnd(base * (0.95 + f * 0.16));
  }
  if (def.category === 'experimental') return rnd(base * 1.6);
  if (def.tier >= 2 || (def.radius || 10) >= 18) return rnd(base * 1.18);
  return rnd(base);
}

// ---------------------------------------------------------------- рисование
/**
 * Значок типа type цветом color (#rrggbb), размер size CSS-px при плотности dpr. Возвращает canvas (size*dpr),
 * в котором нарисован ровно один цвет (меняется только прозрачность на краях для сглаживания).
 * Выделение значок не меняет — кольцо рисует вызывающий код.
 */
export function getMapIcon(type, color, size, dpr = 1) {
  const px = Math.max(4, Math.round(size * dpr));
  const key = `${type}|${color}|${px}`;
  let cv = cache.get(key);
  if (cv) return cv;
  cv = typeof document !== 'undefined' ? document.createElement('canvas') : new OffscreenCanvas(px, px);
  cv.width = cv.height = px;
  const c = cv.getContext('2d');
  const half = px / 2;
  c.translate(half, half);
  const s = half - 0.5;                                              // поле в полпикселя, чтобы края не обрезались
  c.scale(s, s);
  c.lineJoin = 'round'; c.lineCap = 'round';
  c.fillStyle = color; c.strokeStyle = color;
  const o = {
    add() { c.globalCompositeOperation = 'source-over'; c.fill(); },
    cut() { c.globalCompositeOperation = 'destination-out'; c.fill(); c.globalCompositeOperation = 'source-over'; },
    cutLine(w) { c.globalCompositeOperation = 'destination-out'; c.lineWidth = w; c.stroke(); c.globalCompositeOperation = 'source-over'; },
  };
  const info = symbolOf(type);
  if (info.building) {
    if (info.sym === 'hq') {                                         // ЦК — крупная звезда
      c.beginPath(); star(c, 1, 0.5, 0, 0.04); o.add();
    } else {
      c.beginPath();
      if (ROUND.has(info.sym)) ci(c, 0, 0, 0.97); else rr(c, -0.97, -0.97, 1.94, 1.94, 0.3);
      o.add();
      if (info.sym && px >= 7) {
        const k = info.pips ? 0.54 : 0.62;
        c.save(); c.translate(info.pips ? -0.1 : 0, 0); c.scale(k, k);
        G[info.sym](c, o);
        c.restore();
        if (info.pips && px >= 12) {                                 // уровень T2/T3: одна или две отметки у правого края
          c.beginPath();
          for (let i = 0; i < info.pips; i++) ci(c, 0.72, (i - (info.pips - 1) / 2) * 0.34, 0.1);
          o.cut();
        }
      }
    }
  } else {
    if (DY[info.sym]) c.translate(0, DY[info.sym]);
    (U[info.sym] || U.tank)(c, o);
  }
  cache.set(key, cv);
  return cv;
}

export function clearMapIcons() { cache.clear(); }
