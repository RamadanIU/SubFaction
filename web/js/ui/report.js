// Итоговый отчёт боя: вкладки с графиками и таблицами по данным StatsRecorder.
import { UNITS } from '../data/units.js';
import { lineChart, barList, stackList, keySvg, SHAPES, CAT, fmtFull, fmtCompact, fmtClock } from './charts.js';
import { iconURL } from './unitInfo.js';

const TABS = [
  { id: 'sum', name: 'Итоги' },
  { id: 'eco', name: 'Экономика' },
  { id: 'army', name: 'Армия' },
  { id: 'fight', name: 'Бой' },
  { id: 'prod', name: 'Производство' },
  { id: 'log', name: 'Хроника' },
];
const KIND_NAMES = { build: 'Здания', tech: 'Технологии', army: 'Армия', eco: 'Экономика', loss: 'Потери' };

function el(tag, cls, text) { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);

export class Report {
  constructor(root, session, { win, spectator }) {
    this.root = root;
    this.s = session;
    this.game = session.game;
    this.st = session.stats.finish();
    this.win = win;
    this.spectator = spectator;
    this.charts = [];
    const P = this.st.players;
    P.forEach((p, i) => { p.shape = SHAPES[i % SHAPES.length]; });
    const g = this.game;
    // «главный» игрок отчёта: вы, а в режиме наблюдения — победитель (или лучший по счёту)
    this.focus = spectator
      ? (P.find((p) => g.winnerTeam != null && p.team === g.winnerTeam) || [...P].sort((a, b) => b.score - a.score)[0]).id
      : g.localPlayer;
    this.tab = 'sum';
  }

  render() {
    const r = this.root;
    r.textContent = '';
    const tabs = el('div', 'rp-tabs');
    tabs.setAttribute('role', 'tablist');
    for (const t of TABS) {
      const b = el('button', 'rp-tab' + (t.id === this.tab ? ' on' : ''), t.name);
      b.setAttribute('role', 'tab');
      b.setAttribute('aria-selected', t.id === this.tab ? 'true' : 'false');
      b.addEventListener('click', () => { this.tab = t.id; this.s.audio?.ui('click'); this.render(); });
      tabs.append(b);
    }
    const body = el('div', 'rp-body');
    r.append(tabs, body);
    for (const c of this.charts) c.destroy?.();
    this.charts = [];
    this['tab_' + this.tab](body);
    body.scrollTop = 0;
  }
  destroy() { for (const c of this.charts) c.destroy?.(); this.charts = []; this.root.textContent = ''; }

  // ---------- общие помощники ----------
  get P() { return this.st.players; }
  series(key, map = null) {
    return this.P.map((p) => ({ name: p.name, color: p.color, shape: p.shape, values: map ? p.series[key].map(map) : p.series[key], end: p.defeatedAt ?? undefined }));
  }
  line(parent, title, sub, key, extra = {}) {
    const c = lineChart(parent, { title, sub, times: this.st.times, series: this.series(key), ...extra });
    this.charts.push(c);
    return c;
  }
  section(parent, title) {
    const s = el('section', 'rp-sec');
    if (title) s.append(el('h3', null, title));
    parent.append(s);
    return s;
  }
  grid(parent) { const d = el('div', 'rp-grid'); parent.append(d); return d; }
  playerRows(fn) { return this.P.map((p) => ({ label: p.name, color: p.color, shape: p.shape, ...fn(p) })); }
  playerPicker(parent, onPick) {
    const row = el('div', 'rp-picker');
    for (const p of this.P) {
      const b = el('button', 'rp-pp' + (p.id === this.focus ? ' on' : ''));
      b.insertAdjacentHTML('beforeend', keySvg(p.color, p.shape, false));
      b.append(el('span', null, p.name));
      b.addEventListener('click', () => { this.focus = p.id; this.s.audio?.ui('click'); this.render(); });
      row.append(b);
    }
    parent.append(row);
    onPick?.();
  }

  // ---------- вкладки ----------
  tab_sum(body) {
    const g = this.game, P = this.P, me = P[this.focus];
    // плитки: ключевые числа главного игрока
    const tiles = el('div', 'rp-tiles');
    const tile = (label, value, sub) => {
      const t = el('div', 'rp-tile');
      t.append(el('span', 'tl', label), el('b', 'tv', value));
      if (sub) t.append(el('small', null, sub));
      tiles.append(t);
    };
    const head = el('div', 'rp-who');
    head.insertAdjacentHTML('beforeend', keySvg(me.color, me.shape, false));
    head.append(el('span', null, this.spectator ? `Лучший результат: ${me.name}` : 'Ваши показатели'));
    body.append(head);
    tile('Заработано', fmtCompact(me.earned), `пик дохода ${fmtFull(me.peakIncome)}/с`);
    tile('Юнитов построено', fmtFull(me.unitsBuilt), `зданий: ${fmtFull(me.buildingsBuilt)}`);
    tile('Уничтожено', fmtFull(me.kills), `на ${fmtCompact(me.killValue)} кр.`);
    tile('Потеряно', fmtFull(me.losses), `на ${fmtCompact(me.lossValue)} кр.`);
    tile('Пик армии', fmtCompact(me.peakArmy), `${fmtFull(me.peakUnits)} юнитов`);
    tile('Урон', fmtCompact(me.dmgDealt), `получено ${fmtCompact(me.dmgTaken)}`);
    tile('Приказов в минуту', fmtFull(Math.round(me.apm * 10) / 10), `всего ${fmtFull(me.orders)}`);
    body.append(tiles);

    // награды
    const awards = [
      ['Экономист', 'больше всех заработал', (p) => p.earned, fmtCompact],
      ['Разрушитель', 'нанёс больше всего урона', (p) => p.dmgDealt, fmtCompact],
      ['Полководец', 'самая большая армия', (p) => p.peakArmy, (v) => fmtCompact(v) + ' кр.'],
      ['Охотник', 'больше всех уничтожил', (p) => p.kills, fmtFull],
      ['Зодчий', 'больше всех построил зданий', (p) => p.buildingsBuilt, fmtFull],
      ['Стратег', 'лучшее соотношение побед и потерь', (p) => (p.kills + p.losses >= 5 ? p.kd : 0), (v) => v.toFixed(2).replace('.', ',')],
    ];
    const aw = el('div', 'rp-awards');
    for (const [name, desc, f, fm] of awards) {
      let best = null, bv = 0;
      for (const p of P) { const v = f(p); if (v > bv) { bv = v; best = p; } }
      if (!best) continue;
      const a = el('div', 'rp-award' + (best.id === this.focus ? ' me' : ''));
      const top = el('div', 'aw-top');
      top.append(el('b', null, name), el('span', 'aw-v', fm(bv)));
      const who = el('div', 'aw-who');
      who.insertAdjacentHTML('beforeend', keySvg(best.color, best.shape, false));
      who.append(el('span', null, best.name));
      a.append(top, who, el('small', null, desc));
      aw.append(a);
    }
    body.append(aw);

    // таблица по игрокам (табличный вид всех итоговых чисел)
    const sec = this.section(body, 'Сводная таблица');
    const wrap = el('div', 'rp-table');
    const tb = el('table');
    const cols = [
      ['Игрок', null], ['Ком.', (p) => p.team + 1], ['Счёт', (p) => p.score], ['Заработано', (p) => p.earned], ['Потрачено', (p) => p.spent],
      ['Юниты', (p) => p.unitsBuilt], ['Здания', (p) => p.buildingsBuilt], ['Уничтожено', (p) => p.kills], ['Потеряно', (p) => p.losses],
      ['Урон', (p) => Math.round(p.dmgDealt)], ['K/D', (p) => p.kd.toFixed(2).replace('.', ',')], ['Приказ./мин', (p) => (Math.round(p.apm * 10) / 10)],
    ];
    const thead = el('thead'), trh = el('tr');
    for (const [n] of cols) trh.append(el('th', null, n));
    thead.append(trh);
    const tbody = el('tbody');
    const sorted = [...P].sort((a, b) => b.score - a.score);
    for (const p of sorted) {
      const tr = el('tr', p.id === g.localPlayer ? 'me' : '');
      const td0 = el('td', 'pn');
      td0.insertAdjacentHTML('beforeend', keySvg(p.color, p.shape, false));
      td0.append(el('span', null, p.name + (g.winnerTeam != null && p.team === g.winnerTeam ? ' ★' : p.defeated ? ' ✕' : '')));
      tr.append(td0);
      for (const [, f] of cols.slice(1)) { const v = f(p); tr.append(el('td', null, typeof v === 'number' ? fmtFull(v) : String(v))); }
      tbody.append(tr);
    }
    tb.append(thead, tbody);
    wrap.append(tb);
    sec.append(wrap);
    // главный график — счёт по ходу боя (стоимость армии)
    const s2 = this.section(body, 'Ход боя');
    this.line(s2, 'Стоимость армии, кр.', 'Сумма цен боевых юнитов в строю', 'army');
  }

  tab_eco(body) {
    const gr = this.grid(body);
    this.line(gr, 'Доход, кр./с', 'Командный центр, экстракторы, синтезаторы', 'income');
    this.line(gr, 'Заработано всего, кр.', 'Накопительно', 'earned');
    this.line(gr, 'Экстракторы', 'Достроенные, в строю', 'extractors', { step: true, fmt: (v) => String(Math.round(v)) });
    this.line(gr, 'Кредиты в запасе', 'Неистраченные средства', 'credits');
    const sec = this.section(body, 'Расходы');
    stackList(sec, {
      title: 'На что потрачено', sub: 'Цены построенного: войска, здания, улучшения',
      cats: [{ name: 'Войска', color: CAT[0] }, { name: 'Здания', color: CAT[1] }, { name: 'Улучшения', color: CAT[2] }],
      rows: this.playerRows((p) => ({ parts: [p.spentUnits, p.spentBuildings, p.spentUpgrades] })),
      fmt: (v) => fmtFull(Math.round(v)) + ' кр.',
    });
    barList(sec, { title: 'Эффективность', sub: 'Заработано на каждый потраченный кредит, %', rows: this.playerRows((p) => ({ value: pct(p.earned, p.spent) })), fmt: (v) => v + '%' });
  }

  tab_army(body) {
    const gr = this.grid(body);
    this.line(gr, 'Стоимость армии, кр.', 'Сумма цен боевых юнитов в строю', 'army');
    this.line(gr, 'Юниты', 'Все подвижные, включая строителей', 'units', { fmt: (v) => String(Math.round(v)) });
    this.line(gr, 'Здания', 'Достроенные', 'buildings', { step: true, fmt: (v) => String(Math.round(v)) });
    const sec = this.section(body, 'Состав');
    stackList(sec, {
      title: 'Произведено по родам войск', sub: 'Число выпущенных юнитов',
      cats: [{ name: 'Наземные', color: CAT[0] }, { name: 'Авиация', color: CAT[1] }, { name: 'Флот', color: CAT[2] }, { name: 'Экспериментальные', color: CAT[3] }],
      rows: this.playerRows((p) => ({ parts: [p.producedCat.land, p.producedCat.air, p.producedCat.sea, p.producedCat.exp] })),
    });
    barList(sec, { title: 'Пиковая армия, кр.', rows: this.playerRows((p) => ({ value: p.peakArmy })), fmt: fmtCompact });
  }

  tab_fight(body) {
    const gr = this.grid(body);
    this.line(gr, 'Нанесённый урон', 'Накопительно, по противникам', 'dmgDealt');
    this.line(gr, 'Уничтожено противников', 'Юниты и здания, накопительно', 'kills', { step: true, fmt: (v) => String(Math.round(v)) });
    const sec = this.section(body, 'Сравнение');
    const g2 = this.grid(sec);
    barList(g2, { title: 'Уничтожено', sub: 'Юниты и здания', rows: this.playerRows((p) => ({ value: p.kills, note: `здания: ${p.buildingsKilled}` })) });
    barList(g2, { title: 'Потеряно', sub: 'Юниты и здания', rows: this.playerRows((p) => ({ value: p.losses, note: `здания: ${p.buildingsLost}` })) });
    barList(g2, { title: 'Ценность уничтоженного, кр.', rows: this.playerRows((p) => ({ value: Math.round(p.killValue) })), fmt: fmtCompact });
    barList(g2, { title: 'Ценность потерь, кр.', rows: this.playerRows((p) => ({ value: Math.round(p.lossValue) })), fmt: fmtCompact });
    const s2 = this.section(body, 'По типам');
    this.playerPicker(s2);
    const me = this.P[this.focus];
    const g3 = this.grid(s2);
    const typeRows = (obj) => Object.entries(obj).sort((a, b) => b[1] - a[1]).slice(0, 8)
      .map(([k, v]) => ({ label: UNITS[k]?.name || k, value: v, icon: iconURL(k, me.colorIndex, 48), color: me.color }));
    const killed = typeRows(me.killedTypes);
    const lost = typeRows(me.lostTypes);
    if (killed.length) barList(g3, { title: 'Кого уничтожил', rows: killed.map((r) => ({ ...r, icon: r.icon })) });
    else g3.append(el('p', 'rp-empty', 'Уничтоженных противников нет'));
    if (lost.length) barList(g3, { title: 'Чего лишился', rows: lost });
    else g3.append(el('p', 'rp-empty', 'Потерь нет'));
  }

  tab_prod(body) {
    this.playerPicker(body);
    const me = this.P[this.focus];
    const gr = this.grid(body);
    const rows = (obj) => Object.entries(obj).sort((a, b) => b[1] - a[1])
      .map(([k, v]) => ({ label: UNITS[k]?.name || k, value: v, icon: iconURL(k, me.colorIndex, 48), color: me.color, note: `${fmtFull(v * (UNITS[k]?.cost || 0))} кр.` }));
    const u = rows(me.produced), b = rows(me.built);
    if (u.length) barList(gr, { title: 'Выпущено юнитов', sub: `Всего ${fmtFull(me.unitsBuilt)}`, rows: u });
    else gr.append(el('p', 'rp-empty', 'Юниты не выпускались'));
    if (b.length) barList(gr, { title: 'Построено зданий', sub: `Всего ${fmtFull(me.buildingsBuilt)}`, rows: b });
    else gr.append(el('p', 'rp-empty', 'Здания не строились'));
  }

  tab_log(body) {
    const g = this.game, st = this.st, P = this.P;
    const T = Math.max(1, g.time);
    // дорожки: по игроку, отметки событий на шкале времени
    const tl = el('div', 'rp-timeline');
    const axis = el('div', 'tl-axis');
    const step = [60, 120, 300, 600, 900, 1800].find((q) => T / q <= 6) || 1800;
    for (let t = 0; t <= T; t += step) { const m = el('span', null, fmtClock(t)); m.style.left = (t / T) * 100 + '%'; axis.append(m); }
    const info = el('div', 'tl-info', 'Нажмите на отметку, чтобы увидеть событие');
    for (const p of P) {
      const lane = el('div', 'tl-lane');
      const lab = el('span', 'tl-l');
      lab.insertAdjacentHTML('beforeend', keySvg(p.color, p.shape, false));
      lab.append(el('span', null, p.name));
      const track = el('div', 'tl-t');
      const end = p.defeatedAt ?? T;
      const bar = el('i', 'tl-bar'); bar.style.width = (end / T) * 100 + '%'; bar.style.background = p.color;
      track.append(bar);
      for (const ev of st.events.filter((e) => e.pid === p.id)) {
        const m = el('button', 'tl-m k-' + ev.kind);
        m.style.left = (ev.t / T) * 100 + '%';
        m.title = `${fmtClock(ev.t)} · ${ev.text}`;
        m.setAttribute('aria-label', m.title);
        m.addEventListener('click', () => { info.textContent = `${fmtClock(ev.t)} · ${p.name}: ${ev.text}`; });
        track.append(m);
      }
      lane.append(lab, track);
      tl.append(lane);
    }
    const lg = el('div', 'ch-legend tl-legend');
    for (const k of Object.keys(KIND_NAMES)) { const it = el('span', 'lg-item'); it.append(el('i', 'tl-m k-' + k), el('span', null, KIND_NAMES[k])); lg.append(it); }
    const axRow = el('div', 'tl-lane tl-axrow');
    axRow.append(el('span', 'tl-l'), axis);
    tl.append(axRow);
    body.append(tl, lg, info);
    // список
    const sec = this.section(body, 'События');
    const list = el('ol', 'rp-log');
    for (const ev of [...st.events].sort((a, b) => a.t - b.t)) {
      const p = P[ev.pid];
      const li = el('li', 'k-' + ev.kind);
      li.append(el('time', null, fmtClock(ev.t)));
      const who = el('span', 'lw');
      who.insertAdjacentHTML('beforeend', keySvg(p.color, p.shape, false));
      who.append(el('span', null, p.name));
      li.append(who, el('span', 'lt', ev.text));
      list.append(li);
    }
    if (!st.events.length) list.append(el('li', null, 'Событий нет'));
    sec.append(list);
  }
}
