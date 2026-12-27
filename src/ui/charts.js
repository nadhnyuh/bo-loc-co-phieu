// SVG charts of the dashboards. No library, no colours: every colour comes from the CSS classes named here (ch-*).
// One viewBox unit is one CSS pixel: a chart is drawn at 360 units, then redrawn at the real container width, so text never stretches.
// The geometry helpers are pure and exported for the tests. Data text goes in through text nodes only.
import { h } from './view.js';
import { sma } from '../indicators/indicators.js';
import { fmtNum, fmtPct, fmtDate } from '../shared/format.js';

const NS = 'http://www.w3.org/2000/svg';
export const BASE_W = 360;
const MIN_W = 280;
const MAX_W = 1100;
const FONT = 11;
const CHAR_W = 6.8; // average glyph width at FONT px, only used to reserve room
const DASH = '—';
const NO_DATA = 'Chưa có số liệu';

const fin = (x) => typeof x === 'number' && Number.isFinite(x);
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const r1 = (x) => Math.round(x * 10) / 10 + 0;
const arr = (x) => (Array.isArray(x) ? x : []);

// ---------- pure geometry ----------
// Linear scale; a flat domain maps everything to the middle of the range.
export function scale(d0, d1, r0, r1_) {
  const span = d1 - d0;
  return (v) => (span === 0 ? (r0 + r1_) / 2 : r0 + ((v - d0) / span) * (r1_ - r0));
}

// [lo, hi] of the finite values with some air; never flat. null when there is nothing to show.
export function domainOf(values, { zero = false, pad = 0.05 } = {}) {
  let lo = Infinity; let hi = -Infinity;
  for (const v of values) if (fin(v)) { if (v < lo) lo = v; if (v > hi) hi = v; }
  if (lo > hi) return null;
  if (zero) { lo = Math.min(lo, 0); hi = Math.max(hi, 0); }
  const air = hi > lo ? (hi - lo) * pad : Math.abs(hi) * 0.02 || 1;
  // around zero, only the sides that hold data get air
  return [zero && lo === 0 && hi > 0 ? 0 : lo - air, zero && hi === 0 && lo < 0 ? 0 : hi + air];
}

// Round values inside [lo, hi]: 3-4 of them, 5 when the rounder step would leave fewer than 3.
export function niceTicks(lo, hi, max = 4) {
  if (!fin(lo) || !fin(hi) || hi <= lo) return [];
  const count = (s) => Math.floor(hi / s + 1e-9) - Math.ceil(lo / s - 1e-9) + 1;
  const base = 10 ** (Math.floor(Math.log10(hi - lo)) - 1);
  const steps = [1, 10, 100].flatMap((k) => [1, 2, 2.5, 5].map((m) => m * k * base));
  let i = steps.findIndex((s) => count(s) <= max);
  if (i < 0) i = steps.length - 1;
  if (i > 0 && count(steps[i]) < 3) i -= 1;
  const s = steps[i];
  const first = Math.ceil(lo / s - 1e-9);
  return Array.from({ length: count(s) }, (_, k) => Number(((first + k) * s).toPrecision(12)) + 0);
}
const stepDigits = (ticks) => {
  const s = ticks.length > 1 ? ticks[1] - ticks[0] : 1;
  return s >= 1 && Number.isInteger(Number(s.toPrecision(6))) ? 0 : s >= 0.1 && Number.isInteger(Number((s * 10).toPrecision(6))) ? 1 : 2;
};

// Runs of consecutive drawable points; a null y ends a run.
function runs(points) {
  const out = []; let cur = null;
  for (const [x, y] of points) {
    if (!fin(x) || !fin(y)) { cur = null; continue; }
    if (!cur) out.push(cur = []);
    cur.push(`${r1(x)} ${r1(y)}`);
  }
  return out;
}
// Line with gaps. A lone point becomes a zero-length segment, which round caps draw as a dot.
export const linePath = (points) => runs(points).map((r) => `M${(r.length === 1 ? [r[0], r[0]] : r).join('L')}`).join('');
// The same runs closed down to the baseline y0.
export const areaPath = (points, y0) => runs(points).filter((r) => r.length > 1)
  .map((r) => `M${r[0].split(' ')[0]} ${r1(y0)}L${r.join('L')}L${r[r.length - 1].split(' ')[0]} ${r1(y0)}Z`).join('');

// A bar from the zero line to y: square at the zero line, rounded at the data end.
export function barPath(x, w, y0, y, radius = 4) {
  const up = y <= y0;
  const r = Math.min(radius, w / 2, Math.abs(y - y0));
  const k = up ? 1 : -1; // direction back towards the zero line
  return `M${r1(x)} ${r1(y0)}V${r1(y + k * r)}Q${r1(x)} ${r1(y)} ${r1(x + r)} ${r1(y)}H${r1(x + w - r)}Q${r1(x + w)} ${r1(y)} ${r1(x + w)} ${r1(y + k * r)}V${r1(y0)}Z`;
}

// SMA aligned with `values`; a window that holds a missing value is null (sma() itself would count it as 0).
export function maSeries(values, n) {
  const out = sma(values.map((v) => (fin(v) ? v : 0)), n);
  let bad = -Infinity;
  return out.map((v, i) => { if (!fin(values[i])) bad = i; return i - bad < n ? null : v; });
}

// At most `max` date ticks [{ i, label }]: month starts (MM/YYYY), or evenly spaced days (DD/MM) on a short series.
export function dateTicks(dates, max = 4) {
  const n = dates.length;
  if (n === 0) return [];
  const months = [];
  for (let i = 1; i < n; i++) if (dates[i].slice(0, 7) !== dates[i - 1].slice(0, 7)) months.push(i);
  if (months.length >= 3) {
    const step = Math.ceil(months.length / max);
    const from = (months.length - 1) % step; // keeps the newest month labelled
    return months.filter((_, k) => k % step === from).map((i) => ({ i, label: `${dates[i].slice(5, 7)}/${dates[i].slice(0, 4)}` }));
  }
  const m = Math.min(max, n);
  const at = m === 1 ? [n - 1] : Array.from({ length: m }, (_, k) => Math.round((k * (n - 1)) / (m - 1)));
  return at.map((i) => ({ i, label: `${dates[i].slice(8, 10)}/${dates[i].slice(5, 7)}` }));
}

export const isoOf = (ymd) => { const s = String(ymd); return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`; };
export const signedNum = (n, digits = 1) => (fin(n) ? fmtPct(n, digits).slice(0, -1) : DASH);
export function fmtVol(v) {
  if (!fin(v)) return DASH;
  return v >= 1e6 ? `${fmtNum(v / 1e6, 2)} triệu` : v >= 1e3 ? `${fmtNum(v / 1e3)} nghìn` : fmtNum(v);
}

// ---------- DOM helpers ----------
function s(tag, attrs, ...kids) {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs || {})) if (v != null && v !== false) el.setAttribute(k, String(v));
  for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(typeof kid === 'string' ? document.createTextNode(kid) : kid);
  return el;
}
const line = (cls, d, width = 2) => s('path', { class: cls, d, fill: 'none', 'stroke-width': width, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' });
const rule = (cls, x1, y1, x2, y2) => s('line', { class: cls, x1: r1(x1), y1: r1(y1), x2: r1(x2), y2: r1(y2), 'stroke-width': 1 });
const text = (x, y, anchor, t, cls = 'ch-ax') => s('text', { class: cls, x: r1(x), y: r1(y), 'text-anchor': anchor }, t);
const svgRoot = (cls, aria, more) => s('svg', { class: cls, role: 'img', 'aria-label': aria, 'font-size': FONT, ...more });
let seq = 0;
const uid = () => `ch${++seq}`;

// Draws at the base width now and again whenever the container has another width.
function responsive(root, draw) {
  let w = 0;
  const paint = (next) => {
    const v = Math.round(clamp(next, MIN_W, MAX_W));
    if (v !== w) { w = v; draw(v); }
  };
  paint(BASE_W);
  if (typeof ResizeObserver === 'function') {
    new ResizeObserver((entries) => {
      const cw = entries[entries.length - 1].contentRect.width;
      if (cw > 0) paint(cw);
    }).observe(root);
  }
}
function put(svg, w, ht, ...kids) {
  svg.setAttribute('viewBox', `0 0 ${w} ${ht}`);
  svg.replaceChildren(...kids.flat().filter(Boolean));
}
function emptyChart(label) {
  const svg = svgRoot('ch-svg', `${label ? `${label}: ` : ''}${NO_DATA.toLowerCase()}`);
  put(svg, BASE_W, 80, text(BASE_W / 2, 44, 'middle', NO_DATA));
  return h('div', { class: 'chart ch-none' }, svg);
}
// Tick labels stay inside the plot, whatever their position.
const xTicks = (ticks, x, y, w) => ticks.map(({ i, label }) => {
  const half = (label.length * CHAR_W) / 2;
  return text(clamp(x(i), half, w - half), y, 'middle', label);
});

// Crosshair by mouse, touch and keyboard. geom() -> { w, x0, slot } of the current drawing; show(i | null) paints it.
// The svg carries ch-touch (touch-action: pan-y), so a vertical swipe still scrolls the page.
function cursor(svg, n, geom, show, readout) {
  let at = null;
  const set = (i, byKey) => {
    if (i === at) return;
    at = i;
    readout.setAttribute('aria-live', byKey ? 'polite' : 'off'); // spoken for the keyboard only, a moving pointer would flood it
    show(i);
  };
  const point = (e) => {
    const box = svg.getBoundingClientRect();
    if (!(box.width > 0)) return;
    const { w, x0, slot } = geom();
    set(clamp(Math.floor((((e.clientX - box.left) / box.width) * w - x0) / slot), 0, n - 1), false);
  };
  svg.addEventListener('pointerdown', point);
  svg.addEventListener('pointermove', point);
  svg.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') set(null, false); });
  svg.addEventListener('blur', () => set(null, false));
  svg.addEventListener('keydown', (e) => {
    const from = at ?? n;
    const to = { ArrowLeft: from - 1, ArrowRight: from + 1, PageUp: from - 20, PageDown: from + 20, Home: 0, End: n - 1 }[e.key];
    if (e.key === 'Escape') { set(null, true); return; }
    if (to === undefined || e.ctrlKey || e.metaKey || e.altKey) return;
    e.preventDefault();
    set(clamp(to, 0, n - 1), true);
  });
  return () => at;
}

// ---------- charts ----------
// Small trend line for list rows. Class up/down follows first -> last value.
export function sparkline(values, { label = '' } = {}) {
  const v = arr(values);
  const W = 96; const H = 32; const P = 4;
  const good = v.filter(fin);
  const dom = domainOf(v, { pad: 0 });
  const head = label ? `${label}: ` : '';
  if (!dom) { const e = svgRoot('spark', `${head}${NO_DATA.toLowerCase()}`); put(e, W, H); return e; }
  const [a, z] = [good[0], good[good.length - 1]];
  const pct = good.length > 1 && a > 0 ? (z / a - 1) * 100 : null;
  const x = scale(0, v.length - 1, P, W - P);
  const y = scale(dom[0], dom[1], H - P, P);
  const pts = v.map((p, i) => [x(i), fin(p) ? y(p) : null]);
  const end = pts[v.lastIndexOf(z)];
  const svg = svgRoot(`spark${z > a ? ' up' : z < a ? ' down' : ''}`, `${head}${pct === null ? fmtNum(z) : `${fmtPct(pct)} trong ${good.length} phiên`}`);
  put(svg, W, H, s('path', { class: 'ch-wash', d: areaPath(pts, H) }), line('ch-trend', linePath(pts), 1.5),
    s('circle', { class: 'ch-dot', cx: r1(end[0]), cy: r1(end[1]), r: 2.5 }));
  return svg;
}

// Close + moving averages over volume bars. series = { date, close, volume }, oldest first.
export function priceChart(series, { bars = 250, mas = [20, 50, 200], label = 'Giá' } = {}) {
  const all = arr(series?.close);
  const n = Math.min(bars, all.length);
  const close = n > 0 ? all.slice(-n) : [];
  const dates = arr(series?.date).slice(-all.length).slice(-n);
  if (n === 0 || dates.length !== n || !close.some(fin)) return emptyChart(label);
  const volume = arr(series.volume).length === all.length ? series.volume.slice(-n) : Array(n).fill(null);
  const ma = mas.map((k, j) => ({ name: `MA${k}`, cls: `ma${j + 1}`, v: maSeries(all, k).slice(-n) }));

  const good = close.filter(fin);
  const [a, z] = [good[0], good[good.length - 1]];
  const aria = `${label}: ${n} phiên đến ${fmtDate(dates[n - 1])}, giá ${fmtNum(z)}`
    + `${good.length > 1 && a > 0 ? `, ${fmtPct((z / a - 1) * 100)} cả kỳ` : ''}, cao nhất ${fmtNum(Math.max(...good))}, thấp nhất ${fmtNum(Math.min(...good))}`;
  const svg = svgRoot('ch-svg ch-touch', aria, { tabindex: 0 });

  // Readout and legend: the newest session by default, the session under the crosshair otherwise.
  const cell = (key, name) => { const b = h('b', null); return { b, el: h('span', { class: 'ch-item' }, key && h('i', { class: `ch-key ${key}`, 'aria-hidden': 'true' }), `${name} `, b) }; };
  const date = h('span', { class: 'ch-date' });
  const px = cell('px', 'Giá');
  const vol = cell('vol', 'KL');
  const legend = ma.map((m) => cell(m.cls, m.name));
  const read = h('div', { class: 'ch-read' }, h('div', { class: 'ch-row' }, date, px.el, vol.el), h('div', { class: 'ch-row ch-legend' }, legend.map((l) => l.el)));
  const fill = (i) => {
    date.textContent = fmtDate(dates[i]);
    px.b.textContent = fmtNum(close[i]);
    vol.b.textContent = fmtVol(volume[i]);
    ma.forEach((m, j) => { legend[j].b.textContent = fmtNum(m.v[i]); });
  };

  const root = h('div', { class: 'chart' }, read, svg);
  const dom = domainOf([...close, ...ma.flatMap((m) => m.v)]);
  const ticks = niceTicks(dom[0], dom[1]);
  const digits = stepDigits(ticks);
  const names = ticks.map((t) => fmtNum(t, digits));
  const right = Math.max(0, ...names.map((t) => t.length)) * CHAR_W + 8;
  const vMax = Math.max(0, ...volume.filter(fin));
  let g = null;
  const cross = s('g', { class: 'ch-cross' });
  const show = (i) => {
    fill(i ?? n - 1);
    if (i === null) { cross.replaceChildren(); return; }
    cross.replaceChildren(rule('ch-hair', g.x(i), g.top, g.x(i), g.base),
      ...[...ma.map((m) => [m.v[i], m.cls]), [close[i], 'px']].filter(([v]) => fin(v))
        .map(([v, cls]) => s('circle', { class: `ch-pt ${cls}`, cx: r1(g.x(i)), cy: r1(g.y(v)), r: 4, 'stroke-width': 2 })));
  };
  const at = cursor(svg, n, () => g, show, read);
  responsive(root, (w) => {
    const top = 8;
    const ph = w < 600 ? 190 : 260;
    const vh = w < 600 ? 40 : 56;
    const bottom = top + ph;
    const base = bottom + 10 + vh;
    const slot = (w - right) / n;
    const x = (i) => (i + 0.5) * slot;
    const y = scale(dom[0], dom[1], bottom, top);
    g = { w, x0: 0, slot, x, y, top, base };
    const bw = Math.min(24, slot > 4 ? slot - 2 : slot * 0.7);
    const yv = scale(0, vMax || 1, 0, vh);
    const bar = volume.map((v, i) => (fin(v) && v > 0 ? `M${(x(i) - bw / 2).toFixed(2)} ${r1(base)}v${r1(-Math.max(0.5, yv(v)))}h${bw.toFixed(2)}V${r1(base)}Z` : '')).join('');
    const pts = close.map((v, i) => [x(i), fin(v) ? y(v) : null]);
    put(svg, w, base + 18,
      ticks.map((t) => rule('ch-grid', 0, y(t), w - right, y(t))),
      s('path', { class: 'ch-wash px', d: areaPath(pts, bottom) }),
      s('path', { class: 'ch-vol vol', d: bar }),
      rule('ch-grid', 0, base, w - right, base),
      ma.map((m) => line(`ch-line ${m.cls}`, linePath(m.v.map((v, i) => [x(i), fin(v) ? y(v) : null])), 1.5)),
      line('ch-line px', linePath(pts)),
      ticks.map((t, i) => text(w, clamp(y(t) + 4, 10, bottom), 'end', names[i])),
      xTicks(dateTicks(dates, w < 600 ? 4 : 8), x, base + 14, w - right),
      cross);
    show(at());
  });
  return root;
}

// Bars around a zero line, in the given order (left to right). null keeps its slot and shows "—".
// signed: false drops the "+" (levels, not changes). plain: one neutral colour, for numbers whose rise is not good news by itself.
export function barChart(items, { unit = '', label = '', signed = true, plain = false } = {}) {
  const list = arr(items);
  const n = list.length;
  if (n === 0) return emptyChart(label);
  const dom = domainOf(list.map((d) => d.value), { zero: true, pad: 0 }) ?? [0, 1];
  const tail = unit === '%' ? '%' : unit ? ` ${unit}` : '';
  const num = (v) => { const text = signedNum(v, Math.abs(v) >= 100 ? 0 : 1); return signed ? text : text.replace(/^\+/, ''); };
  const full = (d) => `${d.label} ${fin(d.value) ? `${num(d.value)}${tail}` : 'chưa có số liệu'}`;
  const svg = svgRoot('ch-svg', `${label ? `${label}: ` : ''}${list.map(full).join('; ')}`);
  const root = h('div', { class: 'chart' }, svg);
  responsive(root, (w) => {
    const slot = w / n;
    const wrap = list.some((d) => String(d.label).length * CHAR_W > slot - 4);
    const top = 18; const bottom = w < 600 ? 168 : 208;
    // room for the labels under negative bars only when there are any
    const y = scale(dom[0], dom[1], dom[0] < 0 ? bottom - 16 : bottom, dom[1] > 0 ? top : top + 4);
    const y0 = y(0);
    const bw = Math.min(24, slot - 2);
    put(svg, w, bottom + (wrap ? 34 : 20),
      list.map((d, i) => {
        const cx = (i + 0.5) * slot;
        const ok = fin(d.value);
        const val = ok ? num(d.value) : DASH;
        const shown = ok && unit === '%' && (val.length + 1) * CHAR_W <= slot - 4 ? `${val}%` : val;
        const neg = ok && d.value < 0;
        const ye = !ok || d.value === 0 ? y0 : neg ? Math.max(y(d.value), y0 + 1) : Math.min(y(d.value), y0 - 1);
        const words = wrap ? String(d.label).split(' ') : [String(d.label)];
        const lines = words.length > 1 ? [words[0], words.slice(1).join(' ')] : words;
        return s('g', { class: 'ch-bar' }, s('title', null, full(d)),
          s('rect', { class: 'ch-hit', x: r1(i * slot), y: 0, width: r1(slot), height: bottom, fill: 'transparent' }),
          ok && d.value !== 0 ? s('path', { class: `ch-fill ${plain ? 'px' : neg ? 'neg' : 'pos'}`, d: barPath(cx - bw / 2, bw, y0, ye) }) : null,
          text(cx, neg ? ye + 13 : ye - 5, 'middle', shown, 'ch-val'),
          lines.map((t, k) => text(cx, bottom + 14 + k * 13, 'middle', t)));
      }),
      rule('ch-zero', 0, y0, w, y0));
  });
  return root;
}

// Line with a wash down (or up) to the zero line. series = [[yyyymmdd, value]], values already cumulative, oldest first.
export function areaChart(series, { label = '', unit = '' } = {}) {
  const list = arr(series).filter((p) => Array.isArray(p) && fin(p[0]));
  const n = list.length;
  const vals = list.map((p) => (fin(p[1]) ? p[1] : null));
  const dom = domainOf(vals, { zero: true });
  if (!dom) return emptyChart(label);
  const dates = list.map((p) => isoOf(p[0]));
  const tail = unit ? ` ${unit}` : '';
  const say = (v) => (fin(v) ? `${signedNum(v)}${tail}` : DASH);
  const lastAt = vals.reduce((k, v, i) => (v === null ? k : i), 0);
  const svg = svgRoot('ch-svg ch-touch', `${label ? `${label}: ` : ''}${say(vals[lastAt])} đến ${fmtDate(dates[lastAt])}, ${n} phiên`, { tabindex: 0 });
  const date = h('span', { class: 'ch-date' });
  const value = h('b', null);
  const read = h('div', { class: 'ch-read' }, h('div', { class: 'ch-row' }, date, h('span', { class: 'ch-item' }, 'Cộng dồn ', value)));
  const root = h('div', { class: 'chart' }, read, svg);
  const ticks = niceTicks(dom[0], dom[1]);
  const names = ticks.map((t) => (t === 0 ? '0' : signedNum(t, stepDigits(ticks))));
  const right = Math.max(0, ...names.map((t) => t.length)) * CHAR_W + 8;
  const [idPos, idNeg] = [uid(), uid()];
  const cross = s('g', { class: 'ch-cross' });
  let g = null;
  const show = (i) => {
    const k = i ?? lastAt;
    date.textContent = fmtDate(dates[k]);
    value.textContent = say(vals[k]);
    const v = vals[k];
    const dot = v === null ? [] : [s('circle', { class: `ch-pt ${v < 0 ? 'neg' : 'pos'}`, cx: r1(g.x(k)), cy: r1(g.y(v)), r: 4, 'stroke-width': 2 })];
    cross.replaceChildren(...(i === null ? [] : [rule('ch-hair', g.x(k), g.top, g.x(k), g.bottom)]), ...dot);
  };
  const at = cursor(svg, n, () => g, show, read);
  responsive(root, (w) => {
    const top = 8; const bottom = w < 600 ? 158 : 208;
    const slot = (w - right) / n;
    const x = (i) => (i + 0.5) * slot;
    const y = scale(dom[0], dom[1], bottom, top);
    const y0 = clamp(y(0), top, bottom);
    g = { w, x0: 0, slot, x, y, top, bottom };
    const pts = vals.map((v, i) => [x(i), v === null ? null : y(v)]);
    const wash = areaPath(pts, y0); const path = linePath(pts);
    const clip = (id, from, to) => s('clipPath', { id }, s('rect', { x: 0, y: r1(from), width: w, height: r1(to - from) }));
    const half = (id, cls) => s('g', { 'clip-path': `url(#${id})` }, s('path', { class: `ch-wash ${cls}`, d: wash }), line(`ch-line ${cls}`, path));
    put(svg, w, bottom + 20,
      s('defs', null, clip(idPos, 0, y0), clip(idNeg, y0, bottom + 4)),
      ticks.map((t) => rule('ch-grid', 0, y(t), w - right, y(t))),
      rule('ch-zero', 0, y0, w - right, y0),
      half(idPos, 'pos'), half(idNeg, 'neg'),
      ticks.map((t, i) => text(w, clamp(y(t) + 4, 10, bottom), 'end', names[i])),
      xTicks(dateTicks(dates, w < 600 ? 4 : 6), x, bottom + 16, w - right),
      cross);
    show(at());
  });
  return root;
}

// A share of stocks over time on a fixed 0-100 % scale, with the 50 % mark. points = breadthMa(): [{ date, above, total, pct }].
export function shareChart(points, { label = '' } = {}) {
  const list = arr(points);
  const n = list.length;
  if (n === 0) return emptyChart(label);
  const dates = list.map((p) => p.date);
  const count = (p) => `${fmtNum(p.above)}/${fmtNum(p.total)} mã`;
  const end = list[n - 1];
  const svg = svgRoot('ch-svg ch-touch', `${label ? `${label}: ` : ''}${fmtNum(end.pct)}% (${count(end)}) ngày ${fmtDate(end.date)}, ${n} phiên`, { tabindex: 0 });
  const date = h('span', { class: 'ch-date' });
  const share = h('b', null);
  const many = h('span', { class: 'ch-item' });
  const read = h('div', { class: 'ch-read' }, h('div', { class: 'ch-row' }, date, many, share));
  const root = h('div', { class: 'chart' }, read, svg);
  const ticks = [0, 25, 50, 75, 100];
  const right = 4 * CHAR_W + 8;
  const cross = s('g', { class: 'ch-cross' });
  let g = null;
  const show = (i) => {
    const k = i ?? n - 1;
    const p = list[k];
    date.textContent = fmtDate(p.date);
    many.textContent = count(p);
    share.textContent = `${fmtNum(p.pct)}%`;
    cross.replaceChildren(...(i === null ? [] : [rule('ch-hair', g.x(k), g.top, g.x(k), g.bottom)]),
      s('circle', { class: 'ch-pt px', cx: r1(g.x(k)), cy: r1(g.y(p.pct)), r: 4, 'stroke-width': 2 }));
  };
  const at = cursor(svg, n, () => g, show, read);
  responsive(root, (w) => {
    const top = 8; const bottom = w < 600 ? 158 : 208;
    const slot = (w - right) / n;
    const x = (i) => (i + 0.5) * slot;
    const y = scale(0, 100, bottom, top);
    g = { w, x0: 0, slot, x, y, top, bottom };
    const pts = list.map((p, i) => [x(i), y(p.pct)]);
    put(svg, w, bottom + 20,
      ticks.map((t) => rule(t === 50 ? 'ch-mid' : 'ch-grid', 0, y(t), w - right, y(t))),
      s('path', { class: 'ch-wash px', d: areaPath(pts, bottom) }),
      line('ch-line px', linePath(pts)),
      ticks.map((t) => text(w, clamp(y(t) + 4, 10, bottom), 'end', `${t}%`)),
      xTicks(dateTicks(dates, w < 600 ? 4 : 6), x, bottom + 16, w - right),
      cross);
    show(at());
  });
  return root;
}

// Market P/E history over time: line + light wash + dashed average. points = peHistory().points: [{ s, v, n }].
export function peHistoryChart(points, { avg = null, label = 'Lịch sử P/E thị trường' } = {}) {
  const list = arr(points).filter((p) => p && typeof p.s === 'string' && p.s.length >= 10 && fin(p.v) && p.v > 0);
  const n = list.length;
  if (n === 0) return emptyChart(label);
  const vals = list.map((p) => p.v);
  const avgVal = fin(avg) && avg > 0 ? avg : vals.reduce((sum, v) => sum + v, 0) / n;
  const dates = list.map((p) => p.s);
  const countText = (p) => (fin(p.n) ? `${fmtNum(p.n)} mã` : DASH);
  const end = list[n - 1];
  const aria = `${label ? `${label}: ` : ''}${fmtNum(end.v, 1)} (${countText(end)}) ngày ${fmtDate(end.s)}, ${n} phiên, TB ${fmtNum(avgVal, 1)}`;
  const svg = svgRoot('ch-svg ch-touch', aria, { tabindex: 0 });
  const date = h('span', { class: 'ch-date' });
  const val = h('b', null);
  const many = h('span', { class: 'ch-item' });
  const avgEl = h('span', { class: 'ch-item' }, `TB ${fmtNum(avgVal, 1)}`);
  const read = h('div', { class: 'ch-read' },
    h('div', { class: 'ch-row' }, date, h('span', { class: 'ch-item' }, 'P/E ', val), many, avgEl));
  const root = h('div', { class: 'chart' }, read, svg);
  const dom = domainOf([...vals, avgVal]);
  const ticks = niceTicks(dom[0], dom[1]);
  const digits = stepDigits(ticks);
  const names = ticks.map((t) => fmtNum(t, digits));
  const right = Math.max(0, ...names.map((t) => t.length)) * CHAR_W + 8;
  const cross = s('g', { class: 'ch-cross' });
  let g = null;
  const show = (i) => {
    const k = i ?? n - 1;
    const p = list[k];
    date.textContent = fmtDate(p.s);
    val.textContent = fmtNum(p.v, 1);
    many.textContent = countText(p);
    cross.replaceChildren(...(i === null ? [] : [rule('ch-hair', g.x(k), g.top, g.x(k), g.bottom)]),
      s('circle', { class: 'ch-pt px', cx: r1(g.x(k)), cy: r1(g.y(p.v)), r: 4, 'stroke-width': 2 }));
  };
  const at = cursor(svg, n, () => g, show, read);
  responsive(root, (w) => {
    const top = 8; const bottom = w < 600 ? 158 : 208;
    const slot = (w - right) / n;
    const x = (i) => (i + 0.5) * slot;
    const y = scale(dom[0], dom[1], bottom, top);
    g = { w, x0: 0, slot, x, y, top, bottom };
    const pts = list.map((p, i) => [x(i), y(p.v)]);
    put(svg, w, bottom + 20,
      ticks.map((t) => rule('ch-grid', 0, y(t), w - right, y(t))),
      rule('ch-mid', 0, y(avgVal), w - right, y(avgVal)),
      s('path', { class: 'ch-wash px', d: areaPath(pts, bottom) }),
      line('ch-line px', linePath(pts)),
      ticks.map((t, i) => text(w, clamp(y(t) + 4, 10, bottom), 'end', names[i])),
      xTicks(dateTicks(dates, w < 600 ? 4 : 6), x, bottom + 16, w - right),
      cross);
    show(at());
  });
  return root;
}

