// Лёгкие графики для итогового отчёта: линии (canvas, перекрестие + подсказка по наведению/касанию),
// горизонтальные полосы и сегментированные полосы (HTML). Без внешних библиотек.
// Правила: линии 2px, сетка — волосяные линии, маркеры с «кольцом» цвета подложки, у каждой серии — форма
// (цвет игрока + форма = идентичность не только цветом), текст — только текстовыми цветами.

const SURFACE = '#111823';
const GRID = 'rgba(170,190,220,0.10)';
const AXIS_TEXT = '#8d9bb0';
const TEXT = '#e8eef6';
export const SHAPES = ['circle', 'square', 'triangle', 'diamond', 'tri-down', 'hex', 'circle', 'square'];
// категориальная палитра (тёмная тема) для категорий, не являющихся игроками
export const CAT = ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23'];

export const fmtCompact = (v) => {
  const a = Math.abs(v);
  if (a >= 1e6) return (v / 1e6).toFixed(a >= 1e7 ? 0 : 1).replace('.', ',') + 'M';
  if (a >= 1e4) return Math.round(v / 1e3) + 'K';
  if (a >= 1000) return (v / 1e3).toFixed(1).replace('.', ',') + 'K';
  return String(Math.round(v * 10) / 10).replace('.', ',');
};
export const fmtFull = (v) => (Math.round(v * 10) / 10).toLocaleString('ru-RU');
export const fmtClock = (s) => { s = Math.max(0, Math.round(s)); const m = Math.floor(s / 60); return `${m}:${String(s % 60).padStart(2, '0')}`; };

function niceStep(range, target) {
  const raw = range / Math.max(1, target);
  const p = 10 ** Math.floor(Math.log10(raw || 1));
  const f = raw / p;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p;
}

export function drawShape(g, shape, x, y, r) {
  g.beginPath();
  switch (shape) {
    case 'square': g.rect(x - r * 0.85, y - r * 0.85, r * 1.7, r * 1.7); break;
    case 'triangle': g.moveTo(x, y - r * 1.1); g.lineTo(x + r, y + r * 0.75); g.lineTo(x - r, y + r * 0.75); g.closePath(); break;
    case 'tri-down': g.moveTo(x, y + r * 1.1); g.lineTo(x + r, y - r * 0.75); g.lineTo(x - r, y - r * 0.75); g.closePath(); break;
    case 'diamond': g.moveTo(x, y - r * 1.2); g.lineTo(x + r * 1.05, y); g.lineTo(x, y + r * 1.2); g.lineTo(x - r * 1.05, y); g.closePath(); break;
    case 'hex': for (let k = 0; k < 6; k++) { const a = Math.PI / 6 + k * Math.PI / 3; g[k ? 'lineTo' : 'moveTo'](x + Math.cos(a) * r * 1.05, y + Math.sin(a) * r * 1.05); } g.closePath(); break;
    default: g.arc(x, y, r, 0, Math.PI * 2);
  }
}

/** Ключ легенды: короткая линия + форма (SVG-строка; цвет — только у метки, не у текста). */
export function keySvg(color, shape, line = true) {
  const s = 7, cx = 12, cy = 6;
  let sh;
  switch (shape) {
    case 'square': sh = `<rect x="${cx - 3.5}" y="${cy - 3.5}" width="7" height="7"/>`; break;
    case 'triangle': sh = `<path d="M${cx} ${cy - 4.2}L${cx + 4} ${cy + 3}L${cx - 4} ${cy + 3}Z"/>`; break;
    case 'tri-down': sh = `<path d="M${cx} ${cy + 4.2}L${cx + 4} ${cy - 3}L${cx - 4} ${cy - 3}Z"/>`; break;
    case 'diamond': sh = `<path d="M${cx} ${cy - 4.6}L${cx + 4} ${cy}L${cx} ${cy + 4.6}L${cx - 4} ${cy}Z"/>`; break;
    case 'hex': sh = `<path d="M${cx + 3.6} ${cy + 2}L${cx} ${cy + 4.2}L${cx - 3.6} ${cy + 2}L${cx - 3.6} ${cy - 2}L${cx} ${cy - 4.2}L${cx + 3.6} ${cy - 2}Z"/>`; break;
    default: sh = `<circle cx="${cx}" cy="${cy}" r="${s / 2 + 0.3}"/>`;
  }
  return `<svg class="lg-key" width="24" height="12" viewBox="0 0 24 12" aria-hidden="true">${line ? `<path d="M1 6H23" stroke="${color}" stroke-width="2" stroke-linecap="round"/>` : ''}<g fill="${color}" stroke="${SURFACE}" stroke-width="1.5">${sh}</g></svg>`;
}

function el(tag, cls, text) { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }

/**
 * Линейный график по времени.
 * opts: { title, sub?, times:[s], series:[{name, color, shape, values:[], end?: s}], fmt?, height?, step?:bool }
 * Возвращает {el, destroy}.
 */
export function lineChart(parent, opts) {
  const root = el('figure', 'chart');
  const head = el('figcaption', 'ch-head');
  head.append(el('b', 'ch-title', opts.title));
  if (opts.sub) head.append(el('span', 'ch-sub', opts.sub));
  root.append(head);
  const legend = el('div', 'ch-legend');
  if (opts.series.length > 1) {
    for (const s of opts.series) {
      const it = el('span', 'lg-item');
      it.innerHTML = keySvg(s.color, s.shape);
      it.append(el('span', null, s.name));
      legend.append(it);
    }
    root.append(legend);
  }
  const box = el('div', 'ch-box');
  const cv = el('canvas');
  cv.setAttribute('role', 'img');
  cv.setAttribute('aria-label', opts.title);
  const tip = el('div', 'ch-tip');
  tip.hidden = true;
  box.append(cv, tip);
  root.append(box);
  parent.append(root);

  const fmt = opts.fmt || fmtCompact;
  const times = opts.times;
  const series = opts.series;
  let W = 0, H = 0, pad = null, hover = -1, xmax = 1, ymax = 1, yStep = 1;
  const g = cv.getContext('2d');

  function layout() {
    const w = Math.max(240, Math.floor(box.clientWidth));
    const h = opts.height || (w < 420 ? 168 : 200);
    if (w === W && h === H) return false;
    W = w; H = h;
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    cv.width = W * dpr; cv.height = H * dpr;
    cv.style.width = W + 'px'; cv.style.height = H + 'px';
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    return true;
  }
  function scales() {
    xmax = Math.max(1, times[times.length - 1] || 1);
    let m = 0;
    for (const s of series) for (const v of s.values) if (v > m) m = v;
    yStep = niceStep(m || 1, 4);
    ymax = Math.max(yStep, Math.ceil((m || 1) / yStep) * yStep);
    g.font = '11px system-ui, sans-serif';
    let lw = 0;
    for (let v = 0; v <= ymax + 1e-9; v += yStep) lw = Math.max(lw, g.measureText(fmt(v)).width);
    pad = { l: Math.ceil(lw) + 10, r: 12, t: 10, b: 22 };
  }
  const X = (t) => pad.l + (t / xmax) * (W - pad.l - pad.r);
  const Y = (v) => H - pad.b - (v / ymax) * (H - pad.t - pad.b);
  const lastIdx = (s) => {
    if (s.end == null) return times.length - 1;
    let i = times.length - 1;
    while (i > 0 && times[i] > s.end + 0.01) i--;
    return i;
  };

  function draw() {
    g.clearRect(0, 0, W, H);
    g.font = '11px system-ui, sans-serif';
    g.lineWidth = 1;
    // сетка и ось Y
    g.textAlign = 'right'; g.textBaseline = 'middle';
    for (let v = 0; v <= ymax + 1e-9; v += yStep) {
      const y = Math.round(Y(v)) + 0.5;
      g.strokeStyle = GRID; g.beginPath(); g.moveTo(pad.l, y); g.lineTo(W - pad.r, y); g.stroke();
      g.fillStyle = AXIS_TEXT; g.fillText(fmt(v), pad.l - 6, y);
    }
    // ось X (время)
    const xs = [30, 60, 120, 180, 300, 600, 900, 1200, 1800, 3600];
    const avail = W - pad.l - pad.r;
    let st = xs.find((q) => (xmax / q) * 52 <= avail) || 3600;
    g.textAlign = 'center'; g.textBaseline = 'top';
    for (let t = 0; t <= xmax + 1e-6; t += st) {
      const x = X(t);
      g.fillStyle = AXIS_TEXT; g.fillText(fmtClock(t), Math.min(W - pad.r - 12, Math.max(pad.l + 10, x)), H - pad.b + 6);
    }
    // линии
    g.lineJoin = 'round'; g.lineCap = 'round';
    for (const s of series) {
      const li = lastIdx(s);
      g.strokeStyle = s.color; g.lineWidth = 2;
      g.beginPath();
      for (let i = 0; i <= li; i++) {
        const x = X(times[i]), y = Y(s.values[i] || 0);
        if (!i) g.moveTo(x, y);
        else if (opts.step) { g.lineTo(x, Y(s.values[i - 1] || 0)); g.lineTo(x, y); }
        else g.lineTo(x, y);
      }
      g.stroke();
    }
    // концевые маркеры (с кольцом подложки)
    for (const s of series) {
      const li = lastIdx(s);
      const x = X(times[li]), y = Y(s.values[li] || 0);
      g.fillStyle = s.color; g.strokeStyle = SURFACE; g.lineWidth = 2;
      drawShape(g, s.shape, x, y, 4.2); g.fill(); g.stroke();
    }
    // перекрестие
    if (hover >= 0) {
      const x = Math.round(X(times[hover])) + 0.5;
      g.strokeStyle = 'rgba(230,238,246,0.45)'; g.lineWidth = 1;
      g.beginPath(); g.moveTo(x, pad.t); g.lineTo(x, H - pad.b); g.stroke();
      for (const s of series) {
        if (hover > lastIdx(s)) continue;
        g.fillStyle = s.color; g.strokeStyle = SURFACE; g.lineWidth = 2;
        drawShape(g, s.shape, X(times[hover]), Y(s.values[hover] || 0), 4.2); g.fill(); g.stroke();
      }
    }
  }

  function showTip() {
    if (hover < 0) { tip.hidden = true; return; }
    tip.textContent = '';
    tip.append(el('div', 'tt-t', fmtClock(times[hover])));
    const rows = series.map((s) => ({ s, v: hover <= lastIdx(s) ? (s.values[hover] || 0) : null }))
      .sort((a, b) => (b.v ?? -1) - (a.v ?? -1));
    for (const { s, v } of rows) {
      const r = el('div', 'tt-r');
      const key = el('i', 'tt-k'); key.style.background = s.color;
      r.append(key, el('b', null, v == null ? '—' : fmtFull(v)), el('span', null, s.name));
      tip.append(r);
    }
    tip.hidden = false;
    const x = X(times[hover]);
    const tw = tip.offsetWidth;
    tip.style.left = Math.round(x + 12 + tw > W ? x - tw - 12 : x + 12) + 'px';
    tip.style.top = pad.t + 'px';
  }

  function pick(ev) {
    if (!pad || !times.length) return -1; // ещё не отрисован (первое событие раньше разметки)
    const r = cv.getBoundingClientRect();
    const px = ev.clientX - r.left;
    if (px < pad.l - 10 || px > W - pad.r + 10) return -1;
    const t = ((px - pad.l) / (W - pad.l - pad.r)) * xmax;
    let best = 0, bd = Infinity;
    for (let i = 0; i < times.length; i++) { const d = Math.abs(times[i] - t); if (d < bd) { bd = d; best = i; } }
    return best;
  }
  const move = (ev) => { const i = pick(ev); if (i !== hover) { hover = i; draw(); showTip(); } };
  const leave = () => { if (hover !== -1) { hover = -1; draw(); showTip(); } };
  cv.addEventListener('pointermove', move);
  cv.addEventListener('pointerdown', move);
  cv.addEventListener('pointerleave', leave);
  cv.tabIndex = 0;
  cv.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      hover = Math.max(0, Math.min(times.length - 1, (hover < 0 ? times.length - 1 : hover) + (e.key === 'ArrowRight' ? 1 : -1)));
      draw(); showTip();
    }
  });
  cv.addEventListener('blur', leave);

  const render = () => { if (!box.isConnected) return; layout(); scales(); draw(); if (hover >= 0) showTip(); };
  let ro = null;
  if (typeof ResizeObserver !== 'undefined') { ro = new ResizeObserver(() => { if (layout()) { scales(); draw(); } }); ro.observe(box); }
  requestAnimationFrame(render);
  return { el: root, render, destroy: () => ro?.disconnect() };
}

/**
 * Горизонтальные полосы: строки [{label, color, shape, value, note?}].
 * Значение — у конца полосы; полоса ≤ 14px, скруглённый конец, общая базовая линия.
 */
export function barList(parent, { title, sub, rows, fmt = fmtFull, max }) {
  const root = el('figure', 'chart bars');
  const head = el('figcaption', 'ch-head');
  head.append(el('b', 'ch-title', title));
  if (sub) head.append(el('span', 'ch-sub', sub));
  root.append(head);
  const m = max ?? Math.max(1, ...rows.map((r) => r.value));
  for (const r of rows) {
    const row = el('div', 'br-row');
    const lab = el('span', 'br-l');
    if (r.icon) { const im = el('img'); im.src = r.icon; im.alt = ''; lab.append(im); }
    else if (r.color) lab.insertAdjacentHTML('beforeend', keySvg(r.color, r.shape || 'circle', false));
    lab.append(el('span', null, r.label));
    const track = el('span', 'br-t');
    const bar = el('i');
    bar.style.width = Math.max(r.value > 0 ? 1.5 : 0, (r.value / m) * 100) + '%';
    bar.style.background = r.color || CAT[0];
    const v = el('b', 'br-v', fmt(r.value));
    track.append(bar, v);
    row.append(lab, track);
    row.title = `${r.label}: ${fmt(r.value)}${r.note ? ' · ' + r.note : ''}`;
    root.append(row);
  }
  parent.append(root);
  return root;
}

/**
 * Сегментированные полосы (доли): rows [{label, color?, shape?, parts:[values]}], cats [{name, color}].
 * Сегменты разделены зазором 2px; подписи внутри — только если помещаются; остальное — в подсказке и легенде.
 */
export function stackList(parent, { title, sub, rows, cats, fmt = fmtFull }) {
  const root = el('figure', 'chart bars stack');
  const head = el('figcaption', 'ch-head');
  head.append(el('b', 'ch-title', title));
  if (sub) head.append(el('span', 'ch-sub', sub));
  root.append(head);
  const legend = el('div', 'ch-legend');
  for (const c of cats) {
    const it = el('span', 'lg-item');
    const sw = el('i', 'lg-sw'); sw.style.background = c.color;
    it.append(sw, el('span', null, c.name));
    legend.append(it);
  }
  root.append(legend);
  for (const r of rows) {
    const tot = r.parts.reduce((a, b) => a + b, 0);
    const row = el('div', 'br-row');
    const lab = el('span', 'br-l');
    if (r.color) lab.insertAdjacentHTML('beforeend', keySvg(r.color, r.shape || 'circle', false));
    lab.append(el('span', null, r.label));
    const track = el('span', 'st-t');
    r.parts.forEach((v, i) => {
      if (!(v > 0)) return;
      const seg = el('i');
      seg.style.flexGrow = String(v);
      seg.style.background = cats[i].color;
      const pct = tot ? Math.round((v / tot) * 100) : 0;
      seg.title = `${cats[i].name}: ${fmt(v)} (${pct}%)`;
      if (pct >= 18) seg.textContent = pct + '%';
      track.append(seg);
    });
    if (!tot) track.append(el('em', null, 'нет данных'));
    row.append(lab, track);
    row.title = `${r.label}: ` + r.parts.map((v, i) => `${cats[i].name} ${fmt(v)}`).join(', ');
    root.append(row);
  }
  parent.append(root);
  return root;
}
