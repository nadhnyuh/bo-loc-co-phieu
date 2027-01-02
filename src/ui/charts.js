// SVG charts of the dashboards. No library, no colours: every colour comes from the CSS classes named here (ch-*).
// One viewBox unit is one CSS pixel: a chart is drawn at 360 units, then redrawn at the real container width, so text never stretches.
// The geometry helpers are pure and exported for the tests. Data text goes in through text nodes only.
import { h } from './view.js';
import { sma, rsiWilder, macd } from '../indicators/indicators.js';
import { heikinAshiSeries, buildOverlaysRange, detectDivergenceRange, detectMoneyFlowSignals } from '../dash/chart-analysis.js';
import { fmtNum, fmtPct, fmtDate } from '../shared/format.js';

const NS = 'http://www.w3.org/2000/svg';
export const BASE_W = 360;
const MIN_W = 280;
const MAX_W = 1100;
const MIN_BARS = 24;
const FONT = 11;
const CHAR_W = 6.8; // average glyph width at FONT px, only used to reserve room
const DASH = '—';
const NO_DATA = 'Chưa có số liệu';

const fin = (x) => typeof x === 'number' && Number.isFinite(x);
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const r1 = (x) => Math.round(x * 10) / 10 + 0;
const arr = (x) => (Array.isArray(x) ? x : []);

// ---------- pure geometry ----------
// Viewport helpers for interactive zoom/pan over a series of `total` bars.
export function clampViewport(total, start, count, minBars = MIN_BARS) {
  if (!(total > 0)) return { start: 0, count: 0 };
  const minC = Math.min(total, Math.max(1, Math.round(minBars)));
  const c = clamp(Math.round(count), minC, total);
  const s = clamp(Math.round(start), 0, total - c);
  return { start: s, count: c };
}

export function zoomViewport(total, vp, factor, anchorRatio = 0.5, minBars = MIN_BARS) {
  if (!(total > 0) || !vp || !(vp.count > 0)) return clampViewport(total, 0, total, minBars);
  const r = clamp(anchorRatio, 0, 1);
  const minC = Math.min(total, Math.max(1, Math.round(minBars)));
  const nextCount = clamp(Math.round(vp.count * factor), minC, total);
  const anchor = vp.start + vp.count * r;
  const nextStart = Math.round(anchor - nextCount * r);
  return clampViewport(total, nextStart, nextCount, minBars);
}

export function panViewport(total, vp, deltaBars) {
  if (!(total > 0) || !vp || !(vp.count > 0)) return clampViewport(total, 0, total, 1);
  return clampViewport(total, vp.start + Math.round(deltaBars), vp.count, 1);
}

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
  const el = typeof document.createElementNS === 'function' ? document.createElementNS(NS, tag) : document.createElement(tag);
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

// Close (or OHLC / Hollow / Heikin Ashi candles) + clickable MA toggles over volume bars,
// optional S/R & trendline overlays, MACD/RSI sub-pane with divergence lines, and interactive zoom/pan.
// series = { date, open?, high?, low?, close, volume }, oldest first.
export function priceChart(series, {
  bars = 250, mas = [20, 50, 200], label = 'Giá', mode = 'line', overlays = null, sub = 'none', volMa = false,
  divergences = null, dynamicOverlays = false, dynamicDivergence = false, hiddenMas = null, onToggleMa = null,
  onViewportChange = null, inspectMode = false,
} = {}) {
  const allClose = arr(series?.close);
  const total = allClose.length;
  const allDates = arr(series?.date).slice(-total);
  if (total === 0 || allDates.length !== total || !allClose.some(fin)) return emptyChart(label);

  const isCandleMode = mode === 'candle' || mode === 'hollow' || mode === 'ha';
  const rawHasOhlc = arr(series?.open).length === total
    && arr(series?.high).length === total
    && arr(series?.low).length === total;
  const hasOhlc = isCandleMode && rawHasOhlc;

  const allOpen = rawHasOhlc ? series.open : allClose;
  const allHigh = rawHasOhlc ? series.high : allClose;
  const allLow = rawHasOhlc ? series.low : allClose;
  const ha = (mode === 'ha' && hasOhlc) ? heikinAshiSeries(series) : null;
  const drawOpen = ha ? ha.open : allOpen;
  const drawHigh = ha ? ha.high : allHigh;
  const drawLow = ha ? ha.low : allLow;
  const drawClose = ha ? ha.close : allClose;

  const allVol = arr(series.volume).length === total ? series.volume : Array(total).fill(null);
  const allVolMa = volMa ? maSeries(allVol, 20) : null;
  const allMa = mas.map((k, j) => ({ period: k, name: `MA${k}`, cls: `ma${j + 1}`, v: maSeries(allClose, k) }));
  const hiddenSet = new Set(hiddenMas ?? []);

  const allMacd = sub === 'macd' ? macd(allClose, 12, 26, 9) : null;
  const allRsi = sub === 'rsi' ? rsiWilder(allClose, 14) : null;
  const allFlow = sub === 'flow' ? detectMoneyFlowSignals(series) : null;

  const defaultVp = clampViewport(total, total - Math.min(bars, total), Math.min(bars, total), Math.min(MIN_BARS, total));
  let vp = { ...defaultVp };
  let inspect = Boolean(inspectMode);

  const initGood = allClose.slice(vp.start, vp.start + vp.count).filter(fin);
  const [a0, z0] = [initGood[0], initGood[initGood.length - 1]];
  const aria = `${label}: ${vp.count} phiên đến ${fmtDate(allDates[vp.start + vp.count - 1])}, giá ${fmtNum(z0)}`
    + `${initGood.length > 1 && a0 > 0 ? `, ${fmtPct((z0 / a0 - 1) * 100)} cả kỳ` : ''}, cao nhất ${fmtNum(Math.max(...initGood))}, thấp nhất ${fmtNum(Math.min(...initGood))}`;
  const svg = svgRoot(`ch-svg ch-touch${inspect ? ' is-inspect' : ''}`, aria, { tabindex: 0 });

  // Readout and legend: newest visible session by default, or the session under the crosshair.
  const cell = (key, name) => {
    const b = h('b', null);
    return { b, el: h('span', { class: 'ch-item' }, key && h('i', { class: `ch-key ${key}`, 'aria-hidden': 'true' }), `${name} `, b) };
  };
  const maCell = (m) => {
    const b = h('b', null);
    const btn = h('button', {
      type: 'button',
      class: `ch-item ch-ma-btn${hiddenSet.has(m.period) ? ' is-off' : ''}`,
      'aria-pressed': String(!hiddenSet.has(m.period)),
      title: `Bấm để ẩn/hiện ${m.name}`,
      onclick: () => {
        if (hiddenSet.has(m.period)) hiddenSet.delete(m.period);
        else hiddenSet.add(m.period);
        const on = !hiddenSet.has(m.period);
        btn.setAttribute('aria-pressed', String(on));
        btn.className = `ch-item ch-ma-btn${on ? '' : ' is-off'}`;
        onToggleMa?.(m.period, on);
        redraw();
      },
    }, h('i', { class: `ch-key ${m.cls}`, 'aria-hidden': 'true' }), `${m.name} `, b);
    return { b, el: btn, period: m.period };
  };

  const date = h('span', { class: 'ch-date' });
  const chgEl = h('span', { class: 'ch-chg' });
  const px = cell(hasOhlc ? null : 'px', hasOhlc ? 'Đ' : 'Giá');
  const oCell = hasOhlc ? cell(null, 'M') : null;
  const hCell = hasOhlc ? cell(null, 'C') : null;
  const lCell = hasOhlc ? cell(null, 'T') : null;
  const vol = cell('vol', 'KL');
  const legend = allMa.map((m) => maCell(m));
  const subCell1 = sub === 'macd' ? cell('macd', 'MACD')
    : sub === 'rsi' ? cell('rsi', 'RSI')
      : sub === 'flow' ? cell('cmf', 'CMF') : null;
  const subCell2 = sub === 'macd' ? cell('sig', 'Sig')
    : sub === 'flow' ? cell('obv', 'OBV') : null;

  const row1 = hasOhlc
    ? h('div', { class: 'ch-row' }, date, chgEl, oCell.el, hCell.el, lCell.el, px.el, vol.el)
    : h('div', { class: 'ch-row' }, date, chgEl, px.el, vol.el);
  const row2Items = [...legend.map((l) => l.el), ...(subCell1 ? [subCell1.el] : []), ...(subCell2 ? [subCell2.el] : [])];
  const read = h('div', { class: 'ch-read' }, row1, h('div', { class: 'ch-row ch-legend' }, row2Items));

  const root = h('div', { class: 'chart' }, read, svg);
  const cross = s('g', { class: 'ch-cross' });
  let curW = BASE_W;
  let g = null;
  let crossAt = null; // local index inside [0..vp.count - 1] or null

  const fill = (localI) => {
    const idx = clamp(vp.start + localI, 0, total - 1);
    date.textContent = fmtDate(allDates[idx]);
    const cCur = allClose[idx];
    const cPrev = idx > 0 ? allClose[idx - 1] : null;
    if (fin(cCur) && fin(cPrev) && cPrev > 0) {
      const pct = ((cCur - cPrev) / cPrev) * 100;
      chgEl.textContent = fmtPct(pct);
      chgEl.className = `ch-chg ${pct > 0 ? 'up' : pct < 0 ? 'down' : ''}`.trim();
    } else {
      chgEl.textContent = '';
      chgEl.className = 'ch-chg';
    }
    if (hasOhlc) {
      oCell.b.textContent = fmtNum(allOpen[idx]);
      hCell.b.textContent = fmtNum(allHigh[idx]);
      lCell.b.textContent = fmtNum(allLow[idx]);
    }
    px.b.textContent = fmtNum(cCur);
    vol.b.textContent = fmtVol(allVol[idx]);
    allMa.forEach((m, j) => { legend[j].b.textContent = fmtNum(m.v[idx]); });
    if (sub === 'macd' && allMacd) {
      subCell1.b.textContent = fin(allMacd.macd[idx]) ? fmtNum(allMacd.macd[idx], 2) : DASH;
      subCell2.b.textContent = fin(allMacd.signal[idx]) ? fmtNum(allMacd.signal[idx], 2) : DASH;
    } else if (sub === 'rsi' && allRsi) {
      subCell1.b.textContent = fin(allRsi[idx]) ? fmtNum(allRsi[idx], 1) : DASH;
    } else if (sub === 'flow' && allFlow) {
      const cv = allFlow.cmf[idx];
      const ov = allFlow.obv[idx];
      subCell1.b.textContent = fin(cv) ? `${cv >= 0 ? '+' : '−'}${fmtNum(Math.abs(cv), 2)}` : DASH;
      subCell2.b.textContent = fin(ov) ? `${ov < 0 ? '−' : ''}${fmtVol(Math.abs(ov))}` : DASH;
    }
  };

  const show = (localI) => {
    if (!g) return;
    const n = vp.count;
    const i = localI === null ? null : clamp(localI, 0, n - 1);
    fill(i ?? n - 1);
    if (i === null) { cross.replaceChildren(); return; }
    const absI = vp.start + i;
    const pts = [
      ...allMa.filter((m) => !hiddenSet.has(m.period)).map((m) => [m.v[absI], m.cls]),
      [drawClose[absI], 'px'],
    ].filter(([v]) => fin(v));
    const cVal = drawClose[absI];
    const hLineEls = [];
    if (fin(cVal) && fin(allClose[absI])) {
      const yc = clamp(g.y(cVal), g.top + 7, g.bottom - 7);
      const tagW = Math.max(32, g.right - 2);
      const tagH = 15;
      hLineEls.push(
        s('line', { class: 'ch-hair-h', x1: 0, y1: r1(yc), x2: r1(g.plotW), y2: r1(yc), 'stroke-width': 1 }),
        s('rect', { class: 'ch-cross-bg', x: r1(g.plotW + 2), y: r1(yc - tagH / 2), width: r1(tagW), height: tagH, rx: 3 }),
        text(g.w - 2, r1(yc + 3.5), 'end', fmtNum(allClose[absI], g.digits), 'ch-cross-txt'),
      );
    }
    cross.replaceChildren(
      rule('ch-hair', g.x(i), g.top, g.x(i), g.crossEnd),
      ...hLineEls,
      ...pts.map(([v, cls]) => s('circle', { class: `ch-pt ${cls}`, cx: r1(g.x(i)), cy: r1(g.y(v)), r: 3.5, 'stroke-width': 2 })),
    );
  };

  const setCross = (i, byKey) => {
    if (i === crossAt) return;
    crossAt = i;
    read.setAttribute('aria-live', byKey ? 'polite' : 'off');
    show(i);
  };

  const setViewport = (nextVp) => {
    if (nextVp.start === vp.start && nextVp.count === vp.count) return;
    vp = nextVp;
    crossAt = null;
    redraw();
    onViewportChange?.({
      ...vp,
      total,
      isDefault: vp.start === defaultVp.start && vp.count === defaultVp.count,
      isFull: vp.start === 0 && vp.count === total,
    });
  };

  // Expose imperative controls on root element so chart-card toolbar can reset / zoom / toggle inspect cleanly.
  root._chartCtrl = {
    reset: () => setViewport({ ...defaultVp }),
    showAll: () => setViewport(clampViewport(total, 0, total, 1)),
    showCount: (n) => {
      const cnt = Math.min(total, Math.max(Math.min(MIN_BARS, total), Math.floor(n)));
      setViewport(clampViewport(total, total - cnt, cnt, 1));
    },
    setInspect: (on) => {
      inspect = Boolean(on);
      svg.setAttribute('class', `ch-svg ch-touch${inspect ? ' is-inspect' : ''}`);
      if (!inspect) setCross(null, false);
    },
    zoomIn: () => setViewport(zoomViewport(total, vp, 0.72, 1, Math.min(MIN_BARS, total))),
    zoomOut: () => setViewport(zoomViewport(total, vp, 1.38, 1, Math.min(MIN_BARS, total))),
    pan: (deltaBars) => setViewport(panViewport(total, vp, deltaBars)),
  };

  // Pointer & keyboard crosshair + desktop wheel zoom + touch pinch/pan (FireAnt / TradingView style)
  const localIndexFromClientX = (clientX) => {
    const box = svg.getBoundingClientRect();
    if (!(box.width > 0) || !g) return 0;
    return clamp(Math.floor((((clientX - box.left) / box.width) * g.w - g.x0) / g.slot), 0, vp.count - 1);
  };
  const ratioFromClientX = (clientX) => {
    const box = svg.getBoundingClientRect();
    if (!(box.width > 0) || !g || !(g.plotW > 0)) return 0.5;
    return clamp((((clientX - box.left) / box.width) * g.w) / g.plotW, 0, 1);
  };

  svg.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'touch') return; // touch handled by dedicated pinch/pan/tap listeners
    setCross(localIndexFromClientX(e.clientX), false);
  });
  svg.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch') return;
    setCross(localIndexFromClientX(e.clientX), false);
  });
  svg.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') setCross(null, false); });
  svg.addEventListener('blur', () => setCross(null, false));
  svg.addEventListener('keydown', (e) => {
    const n = vp.count;
    const from = crossAt ?? n;
    const to = { ArrowLeft: from - 1, ArrowRight: from + 1, PageUp: from - 20, PageDown: from + 20, Home: 0, End: n - 1 }[e.key];
    if (e.key === 'Escape') { setCross(null, true); return; }
    if (to === undefined || e.ctrlKey || e.metaKey || e.altKey) return;
    e.preventDefault();
    setCross(clamp(to, 0, n - 1), true);
  });
  svg.addEventListener('wheel', (e) => {
    if (total <= MIN_BARS) return;
    e.preventDefault();
    const factor = e.deltaY > 0 ? 1.18 : 0.85;
    setViewport(zoomViewport(total, vp, factor, ratioFromClientX(e.clientX), Math.min(MIN_BARS, total)));
  }, { passive: false });

  // Touch gestures: 2-finger pinch zoom, 1-finger pan (or smooth crosshair scrub when inspect mode or long-press ~250ms), tap crosshair, double-tap reset
  let touchState = null;
  let lastTapAt = 0;
  let holdTimer = null;
  const clearHold = () => { if (holdTimer) { clearTimeout(holdTimer); holdTimer = null; } };

  svg.addEventListener('touchstart', (e) => {
    clearHold();
    const ts = e.touches;
    if (!ts || ts.length === 0) return;
    if (ts.length >= 2) {
      const dx = ts[1].clientX - ts[0].clientX;
      const dy = ts[1].clientY - ts[0].clientY;
      const midX = (ts[0].clientX + ts[1].clientX) / 2;
      touchState = {
        kind: 'pinch',
        dist0: Math.hypot(dx, dy) || 1,
        anchor: ratioFromClientX(midX),
        vp0: { ...vp },
      };
    } else if (ts.length === 1) {
      const x0 = ts[0].clientX;
      const y0 = ts[0].clientY;
      if (inspect) {
        touchState = { kind: 'inspect', x0, y0, vp0: { ...vp }, moved: false, viaHold: false };
        setCross(localIndexFromClientX(x0), false);
      } else {
        const st = { kind: 'pending', x0, y0, vp0: { ...vp }, moved: false, viaHold: false };
        touchState = st;
        holdTimer = setTimeout(() => {
          if (touchState === st && st.kind === 'pending' && !st.moved) {
            st.kind = 'inspect';
            st.viaHold = true;
            setCross(localIndexFromClientX(st.x0), false);
          }
        }, 250);
      }
    }
  }, { passive: true });

  svg.addEventListener('touchmove', (e) => {
    const ts = e.touches;
    if (!touchState || !ts || ts.length === 0) return;
    if (ts.length >= 2) {
      clearHold();
      if (touchState.kind !== 'pinch') {
        const dx = ts[1].clientX - ts[0].clientX;
        const dy = ts[1].clientY - ts[0].clientY;
        touchState = {
          kind: 'pinch',
          dist0: Math.hypot(dx, dy) || 1,
          anchor: ratioFromClientX((ts[0].clientX + ts[1].clientX) / 2),
          vp0: { ...vp },
        };
      }
      const dist = Math.hypot(ts[1].clientX - ts[0].clientX, ts[1].clientY - ts[0].clientY) || 1;
      e.preventDefault();
      const factor = touchState.dist0 / dist;
      setViewport(zoomViewport(total, touchState.vp0, factor, touchState.anchor, Math.min(MIN_BARS, total)));
      return;
    }
    if (touchState.kind === 'inspect') {
      touchState.moved = true;
      e.preventDefault();
      setCross(localIndexFromClientX(ts[0].clientX), false);
      return;
    }
    if (touchState.kind === 'pending') {
      const dx = ts[0].clientX - touchState.x0;
      const dy = ts[0].clientY - touchState.y0;
      if (Math.abs(dx) > 8 || Math.abs(dy) > 8) {
        clearHold();
        touchState.moved = true;
        touchState.kind = Math.abs(dx) > Math.abs(dy) * 1.15 ? 'pan' : 'scroll';
      }
    }
    if (touchState.kind === 'pan' && g && g.slot > 0) {
      const box = svg.getBoundingClientRect();
      if (!(box.width > 0)) return;
      e.preventDefault();
      const dxCss = ts[0].clientX - touchState.x0;
      const dxSvg = (dxCss / box.width) * g.w;
      const deltaBars = -Math.round(dxSvg / g.slot);
      setViewport(panViewport(total, touchState.vp0, deltaBars));
    }
  }, { passive: false });

  svg.addEventListener('touchend', (e) => {
    clearHold();
    if (!touchState) return;
    const st = touchState;
    if (!e.touches || e.touches.length === 0) touchState = null;
    if (st.kind === 'pending' && !st.moved) {
      const now = Date.now();
      if (now - lastTapAt <= 300) {
        lastTapAt = 0;
        setCross(null, false);
        setViewport({ ...defaultVp });
      } else {
        lastTapAt = now;
        setCross(localIndexFromClientX(st.x0), false);
      }
    }
  }, { passive: true });

  svg.addEventListener('touchcancel', () => { clearHold(); touchState = null; }, { passive: true });

  function redraw(width = curW) {
    curW = width;
    const w = curW;
    const { start, count: n } = vp;
    const end = start + n;
    const close = drawClose.slice(start, end);
    const open = hasOhlc ? drawOpen.slice(start, end) : null;
    const high = hasOhlc ? drawHigh.slice(start, end) : null;
    const low = hasOhlc ? drawLow.slice(start, end) : null;
    const rawCloseSlice = allClose.slice(start, end);
    const dates = allDates.slice(start, end);
    const volume = allVol.slice(start, end);
    const volMaArr = allVolMa ? allVolMa.slice(start, end) : null;
    const ma = allMa.map((m) => ({ ...m, v: m.v.slice(start, end), on: !hiddenSet.has(m.period) }));

    const activeMaVals = ma.filter((m) => m.on).flatMap((m) => m.v);
    const domVals = hasOhlc
      ? [...high, ...low, ...close, ...activeMaVals]
      : [...close, ...activeMaVals];
    const dom = domainOf(domVals) ?? [0, 1];
    const ticks = niceTicks(dom[0], dom[1]);
    const digits = stepDigits(ticks);
    const names = ticks.map((t) => fmtNum(t, digits));
    const lastRealClose = rawCloseSlice[n - 1];
    const lastTagTxt = fin(lastRealClose) ? fmtNum(lastRealClose, digits) : '';
    const maxLblLen = Math.max(0, ...names.map((t) => t.length), lastTagTxt.length);
    const right = maxLblLen * CHAR_W + 14;
    const vMax = Math.max(0, ...volume.filter(fin), ...(volMaArr ? volMaArr.filter(fin) : []));

    const top = 8;
    const ph = w < 600 ? 196 : 260;
    const vh = w < 600 ? 42 : 56;
    const bottom = top + ph;
    const base = bottom + 10 + vh;
    const sh = sub !== 'none' ? (w < 600 ? 68 : 82) : 0;
    const subTop = base + 12;
    const subBase = sh > 0 ? subTop + sh : base;
    const plotW = w - right;
    const slot = plotW / n;
    const x = (i) => (i + 0.5) * slot;
    const y = scale(dom[0], dom[1], bottom, top);
    g = { w, x0: 0, plotW, right, digits, slot, x, y, top, bottom, base, crossEnd: subBase };
    const bw = Math.min(24, slot > 4 ? slot - 2 : slot * 0.72);
    const yv = scale(0, vMax || 1, 0, vh);

    // Volume bars: VSA-tiered coloring
    let volEls;
    if (hasOhlc || volMa) {
      let upD = '';
      let dnD = '';
      let upSurge = '';
      let dnSurge = '';
      let dryD = '';
      let climaxD = '';
      for (let i = 0; i < n; i++) {
        const v = volume[i];
        if (!fin(v) || v <= 0) continue;
        const absI = start + i;
        const up = hasOhlc && fin(allOpen[absI]) ? allClose[absI] >= allOpen[absI]
          : (absI > 0 && fin(allClose[absI - 1]) ? allClose[absI] >= allClose[absI - 1] : true);
        const seg = `M${(x(i) - bw / 2).toFixed(2)} ${r1(base)}v${r1(-Math.max(0.5, yv(v)))}h${bw.toFixed(2)}V${r1(base)}Z`;
        const maV = volMaArr ? volMaArr[i] : null;
        const ratio = fin(maV) && maV > 0 ? v / maV : null;
        if (fin(ratio) && ratio >= 3.5) climaxD += seg;
        else if (fin(ratio) && ratio >= 2.2) { if (up) upSurge += seg; else dnSurge += seg; }
        else if (fin(ratio) && ratio < 0.5) dryD += seg;
        else if (up) upD += seg;
        else dnD += seg;
      }
      volEls = [
        dryD ? s('path', { class: 'ch-vol dry', d: dryD }) : null,
        upD ? s('path', { class: 'ch-vol up', d: upD }) : null,
        dnD ? s('path', { class: 'ch-vol down', d: dnD }) : null,
        upSurge ? s('path', { class: 'ch-vol up surge', d: upSurge }) : null,
        dnSurge ? s('path', { class: 'ch-vol down surge', d: dnSurge }) : null,
        climaxD ? s('path', { class: 'ch-vol climax', d: climaxD }) : null,
        volMaArr ? line('ch-line volma', linePath(volMaArr.map((v, i) => [x(i), fin(v) ? base - yv(v) : null])), 1.2) : null,
      ];
    } else {
      const bar = volume.map((v, i) => (fin(v) && v > 0 ? `M${(x(i) - bw / 2).toFixed(2)} ${r1(base)}v${r1(-Math.max(0.5, yv(v)))}h${bw.toFixed(2)}V${r1(base)}Z` : '')).join('');
      volEls = [s('path', { class: 'ch-vol vol', d: bar })];
    }

    // Price series: solid candles, hollow candles, Heikin Ashi, or line
    let priceEls;
    if (hasOhlc) {
      let upWick = '';
      let dnWick = '';
      let upSolid = '';
      let dnSolid = '';
      let upHollow = '';
      let dnHollow = '';
      const cw = Math.max(1.2, Math.min(10, slot * 0.68));
      for (let i = 0; i < n; i++) {
        const o = open[i]; const hi = high[i]; const lo = low[i]; const c = close[i];
        if (!fin(o) || !fin(hi) || !fin(lo) || !fin(c)) continue;
        const cx = x(i);
        const yHi = y(hi); const yLo = y(lo);
        const yTop = y(Math.max(o, c));
        const yBot = y(Math.min(o, c));
        const bh = Math.max(1, yBot - yTop);
        const wSeg = `M${r1(cx)} ${r1(yHi)}V${r1(yLo)}`;
        const splitWick = () => `${yHi < yTop ? `M${r1(cx)} ${r1(yHi)}V${r1(yTop)}` : ''}${yLo > yBot ? `M${r1(cx)} ${r1(yBot)}V${r1(yLo)}` : ''}`;
        const bSeg = `M${(cx - cw / 2).toFixed(2)} ${r1(yTop)}h${cw.toFixed(2)}v${r1(bh)}h${(-cw).toFixed(2)}Z`;
        if (mode === 'hollow') {
          const absI = start + i;
          const prevC = absI > 0 && fin(allClose[absI - 1]) ? allClose[absI - 1] : o;
          const isUpColor = c >= prevC;
          const isHollow = c >= o;
          const wk = isHollow ? splitWick() : wSeg;
          if (isUpColor) {
            upWick += wk;
            if (isHollow) upHollow += bSeg; else upSolid += bSeg;
          } else {
            dnWick += wk;
            if (isHollow) dnHollow += bSeg; else dnSolid += bSeg;
          }
        } else {
          const up = c >= o;
          if (up) { upWick += wSeg; upSolid += bSeg; } else { dnWick += wSeg; dnSolid += bSeg; }
        }
      }
      priceEls = [
        upWick ? s('path', { class: 'ch-wick up', d: upWick, fill: 'none', 'stroke-width': 1 }) : null,
        dnWick ? s('path', { class: 'ch-wick down', d: dnWick, fill: 'none', 'stroke-width': 1 }) : null,
        upSolid ? s('path', { class: 'ch-body up', d: upSolid }) : null,
        dnSolid ? s('path', { class: 'ch-body down', d: dnSolid }) : null,
        upHollow ? s('path', { class: 'ch-body hollow up', d: upHollow, fill: 'none', 'stroke-width': 1.25 }) : null,
        dnHollow ? s('path', { class: 'ch-body hollow down', d: dnHollow, fill: 'none', 'stroke-width': 1.25 }) : null,
      ];
    } else {
      const pts = close.map((v, i) => [x(i), fin(v) ? y(v) : null]);
      priceEls = [
        s('path', { class: 'ch-wash px', d: areaPath(pts, bottom) }),
        line('ch-line px', linePath(pts)),
      ];
    }

    // Last price tag Y coordinate (computed early so S/R labels avoid colliding with it)
    const hasLastTag = fin(lastRealClose) && lastRealClose >= dom[0] && lastRealClose <= dom[1] && end === total;
    const yLast = hasLastTag ? clamp(y(lastRealClose), top + 7, bottom - 7) : null;

    // Optional overlays: hierarchical horizontal S/R + diagonal trendlines mapped to current viewport
    const activeOv = dynamicOverlays ? buildOverlaysRange(series, start, n) : overlays;
    const ovEls = [];
    const ovLblEls = [];
    if (activeOv) {
      const usedY = [];
      if (yLast !== null) usedY.push(yLast);
      const addHoriz = (list, side) => {
        for (const lv of arr(list)) {
          if (!fin(lv?.price) || lv.price < dom[0] || lv.price > dom[1]) continue;
          const yy = y(lv.price);
          const isMaj = lv.strength === 'major';
          ovEls.push(s('line', {
            class: `ch-lv ${side} ${isMaj ? 'major' : 'minor'}`,
            x1: 0, y1: r1(yy), x2: r1(plotW), y2: r1(yy),
            'stroke-width': isMaj ? 1.5 : 1,
          }));
          let ly = clamp(yy - 3, top + 10, bottom - 3);
          if (usedY.some((uy) => Math.abs(uy - ly) < 14)) {
            const alt = clamp(yy + 11, top + 10, bottom - 3);
            if (usedY.every((uy) => Math.abs(uy - alt) >= 14)) ly = alt;
            else continue;
          }
          usedY.push(ly);
          const txt = fmtNum(lv.price, digits);
          const bgW = Math.max(24, txt.length * 6.2 + 6);
          const bgH = 12;
          ovLblEls.push(
            s('rect', { class: 'ch-lv-bg', x: r1(plotW - bgW - 1), y: r1(ly - bgH + 2.5), width: r1(bgW), height: bgH, rx: 2.5 }),
            text(plotW - 4, ly, 'end', txt, `ch-lv-lbl ${side} ${isMaj ? 'major' : 'minor'}`),
          );
        }
      };
      addHoriz(activeOv.resistances, 'res');
      addHoriz(activeOv.supports, 'sup');

      const ovBase = Number.isInteger(activeOv.start) ? activeOv.start : (total - (activeOv.window || total));
      for (const tl of arr(activeOv.trendlines)) {
        if (!fin(tl?.v1) || !fin(tl?.v2)) continue;
        const idx1 = ovBase + tl.i1 - start;
        const idx2 = ovBase + tl.i2 - start;
        if (idx2 <= 0 || idx1 >= n - 1) continue;
        const slope = (tl.v2 - tl.v1) / Math.max(1, idx2 - idx1);
        const c1 = Math.max(0, idx1);
        const c2 = Math.min(n - 1, idx2);
        const v1 = tl.v1 + slope * (c1 - idx1);
        const v2 = tl.v1 + slope * (c2 - idx1);
        const y1 = clamp(y(v1), top, bottom);
        const y2 = clamp(y(v2), top, bottom);
        const isMaj = tl.strength === 'major';
        const roleCls = tl.role === 'broken_support' || tl.role === 'broken_resistance' ? 'broken' : tl.kind === 'res' ? 'res' : 'sup';
        ovEls.push(s('line', {
          class: `ch-tl ${roleCls} ${isMaj ? 'major' : 'minor'}`,
          x1: r1(x(c1)), y1: r1(y1), x2: r1(x(c2)), y2: r1(y2),
          'stroke-width': isMaj ? 1.8 : 1.15,
        }));
      }
    }

    // Last price tag on Y-axis (like FireAnt / TradingView)
    const lastPriceEls = [];
    if (hasLastTag && yLast !== null) {
      const prevC = total >= 2 && fin(allClose[total - 2]) ? allClose[total - 2] : lastRealClose;
      const toneCls = lastRealClose >= prevC ? 'up' : 'down';
      const tagW = Math.max(32, right - 2);
      const tagH = 15;
      lastPriceEls.push(
        s('line', { class: `ch-last-line ${toneCls}`, x1: 0, y1: r1(yLast), x2: r1(plotW), y2: r1(yLast), 'stroke-width': 1 }),
        s('g', { class: `ch-last-tag ${toneCls}` },
          s('rect', { class: `ch-last-bg ${toneCls}`, x: r1(plotW + 2), y: r1(yLast - tagH / 2), width: r1(tagW), height: tagH, rx: 3 }),
          text(w - 2, r1(yLast + 3.5), 'end', lastTagTxt, 'ch-last-txt')),
      );
    }

    // Smart-money inflow diamond markers on price pane when "Dòng tiền" sub-pane is active
    const flowMarkerEls = [];
    if (sub === 'flow' && allFlow?.signals?.length) {
      for (const sig of allFlow.signals) {
        const li = sig.i - start;
        if (li < 0 || li >= n) continue;
        const baseVal = hasOhlc && fin(low[li]) ? low[li] : close[li];
        if (!fin(baseVal)) continue;
        const cx = x(li);
        const cy = clamp(y(baseVal) + 7, top + 5, bottom - 4);
        const r = 3.6;
        flowMarkerEls.push(s('polygon', {
          class: `ch-flow-mk ${sig.kind}`,
          points: `${r1(cx)},${r1(cy - r)} ${r1(cx + r)},${r1(cy)} ${r1(cx)},${r1(cy + r)} ${r1(cx - r)},${r1(cy)}`,
        }));
      }
    }

    // Optional sub-pane: MACD, RSI (with prominent divergence lines) or Money Flow (CMF 20 + OBV)
    const activeDiv = dynamicDivergence
      ? (sub === 'macd' && allMacd ? (detectDivergenceRange(series, allMacd.macd, start, n) ?? detectDivergenceRange(series, allMacd.hist, start, n))
        : sub === 'rsi' && allRsi ? detectDivergenceRange(series, allRsi, start, n) : null)
      : (sub === 'macd' ? divergences?.macd : sub === 'rsi' ? divergences?.rsi : null);

    const divLabelText = (div) => {
      if (!div) return '';
      if (div.kind === 'hidden') return div.type === 'bullish' ? 'PK ẩn tăng' : 'PK ẩn giảm';
      return div.type === 'bullish' ? 'Phân kỳ tăng' : 'Phân kỳ giảm';
    };

    const divPriceEls = [];
    if (activeDiv && fin(activeDiv.i1) && fin(activeDiv.i2) && fin(activeDiv.p1) && fin(activeDiv.p2)) {
      const l1 = activeDiv.i1 - start;
      const l2 = activeDiv.i2 - start;
      if (l2 >= 0 && l1 <= n - 1) {
        const px1 = x(clamp(l1, 0, n - 1));
        const px2 = x(clamp(l2, 0, n - 1));
        const py1 = clamp(y(activeDiv.p1), top + 2, bottom - 2);
        const py2 = clamp(y(activeDiv.p2), top + 2, bottom - 2);
        const tone = activeDiv.type === 'bullish' ? 'bull' : 'bear';
        divPriceEls.push(s('g', { class: 'ch-div-px-grp' },
          s('line', { class: `ch-div-px ${tone}${activeDiv.kind === 'hidden' ? ' hidden' : ''}`, x1: r1(px1), y1: r1(py1), x2: r1(px2), y2: r1(py2), 'stroke-width': 2.4 }),
          s('circle', { class: `ch-div-pt ${tone}`, cx: r1(px1), cy: r1(py1), r: 3.3 }),
          s('circle', { class: `ch-div-pt ${tone}`, cx: r1(px2), cy: r1(py2), r: 3.3 })));
      }
    }

    const subEls = [];
    const drawDivLine = (div, yScale) => {
      if (!div || !fin(div.i1) || !fin(div.i2) || !fin(div.ind1) || !fin(div.ind2)) return null;
      const l1 = div.i1 - start;
      const l2 = div.i2 - start;
      if (l2 < 0 || l1 > n - 1) return null;
      const x1 = x(clamp(l1, 0, n - 1));
      const x2 = x(clamp(l2, 0, n - 1));
      const y1 = clamp(yScale(div.ind1), subTop + 2, subBase - 2);
      const y2 = clamp(yScale(div.ind2), subTop + 2, subBase - 2);
      const tone = div.type === 'bullish' ? 'bull' : 'bear';
      const cls = `ch-div ${tone}${div.kind === 'hidden' ? ' hidden' : ''}`;
      const lbl = divLabelText(div);
      const pillW = Math.max(54, lbl.length * 6.2 + 10);
      return s('g', { class: 'ch-div-grp' },
        s('line', { class: cls, x1: r1(x1), y1: r1(y1), x2: r1(x2), y2: r1(y2), 'stroke-width': 2.4 }),
        s('circle', { class: `ch-div-pt ${tone}`, cx: r1(x1), cy: r1(y1), r: 3.3 }),
        s('circle', { class: `ch-div-pt ${tone}`, cx: r1(x2), cy: r1(y2), r: 3.3 }),
        s('rect', { class: `ch-div-pill ${tone}`, x: 2, y: r1(subTop + 1), width: r1(pillW), height: 15, rx: 4 }),
        text(7, r1(subTop + 11.5), 'start', lbl, `ch-div-lbl ${tone}`));
    };

    if (sub === 'macd' && allMacd) {
      const mM = allMacd.macd.slice(start, end);
      const mS = allMacd.signal.slice(start, end);
      const mH = allMacd.hist.slice(start, end);
      const mDom = domainOf([...mM, ...mS, ...mH], { zero: true, pad: 0.1 }) ?? [-1, 1];
      const ym = scale(mDom[0], mDom[1], subBase, subTop);
      const y0 = ym(0);
      let posD = '';
      let negD = '';
      for (let i = 0; i < n; i++) {
        const hv = mH[i];
        if (!fin(hv) || hv === 0) continue;
        const yh = ym(hv);
        const topY = Math.min(y0, yh);
        const bh = Math.max(0.5, Math.abs(yh - y0));
        const seg = `M${(x(i) - bw / 2).toFixed(2)} ${r1(topY)}h${bw.toFixed(2)}v${r1(bh)}h${(-bw).toFixed(2)}Z`;
        if (hv > 0) posD += seg; else negD += seg;
      }
      subEls.push(
        rule('ch-zero', 0, y0, plotW, y0),
        posD ? s('path', { class: 'ch-hist pos', d: posD }) : null,
        negD ? s('path', { class: 'ch-hist neg', d: negD }) : null,
        line('ch-line macd', linePath(mM.map((v, i) => [x(i), fin(v) ? ym(v) : null])), 1.4),
        line('ch-line sig', linePath(mS.map((v, i) => [x(i), fin(v) ? ym(v) : null])), 1.2),
        drawDivLine(activeDiv, ym),
        rule('ch-grid', 0, subBase, plotW, subBase),
        text(w, clamp(y0 + 3, subTop + 9, subBase - 2), 'end', '0'),
      );
    } else if (sub === 'rsi' && allRsi) {
      const rSlice = allRsi.slice(start, end);
      const yr = scale(0, 100, subBase, subTop);
      subEls.push(
        rule('ch-mid', 0, yr(70), plotW, yr(70)),
        rule('ch-grid', 0, yr(50), plotW, yr(50)),
        rule('ch-mid', 0, yr(30), plotW, yr(30)),
        line('ch-line rsi', linePath(rSlice.map((v, i) => [x(i), fin(v) ? yr(v) : null])), 1.5),
        drawDivLine(activeDiv, yr),
        rule('ch-grid', 0, subBase, plotW, subBase),
        text(w, clamp(yr(70) + 3, subTop + 9, subBase - 2), 'end', '70'),
        text(w, clamp(yr(30) + 3, subTop + 9, subBase - 2), 'end', '30'),
      );
    } else if (sub === 'flow' && allFlow) {
      const cSlice = allFlow.cmf.slice(start, end);
      const oSlice = allFlow.obv.slice(start, end);
      const maxCmf = Math.max(0.25, ...cSlice.filter(fin).map((v) => Math.abs(v)));
      const yc = scale(-maxCmf, maxCmf, subBase, subTop);
      const y0 = yc(0);
      let posD = '';
      let negD = '';
      for (let i = 0; i < n; i++) {
        const cv = cSlice[i];
        if (!fin(cv) || cv === 0) continue;
        const yh = yc(cv);
        const topY = Math.min(y0, yh);
        const bh = Math.max(0.5, Math.abs(yh - y0));
        const seg = `M${(x(i) - bw / 2).toFixed(2)} ${r1(topY)}h${bw.toFixed(2)}v${r1(bh)}h${(-bw).toFixed(2)}Z`;
        if (cv > 0) posD += seg; else negD += seg;
      }
      const oDom = domainOf(oSlice, { pad: 0.08 });
      const yo = oDom ? scale(oDom[0], oDom[1], subBase - 3, subTop + 3) : null;
      subEls.push(
        rule('ch-zero', 0, y0, plotW, y0),
        posD ? s('path', { class: 'ch-cmf pos', d: posD }) : null,
        negD ? s('path', { class: 'ch-cmf neg', d: negD }) : null,
        yo ? line('ch-line obv', linePath(oSlice.map((v, i) => [x(i), fin(v) ? yo(v) : null])), 1.5) : null,
        rule('ch-grid', 0, subBase, plotW, subBase),
        text(w, clamp(y0 + 3, subTop + 9, subBase - 2), 'end', '0'),
      );
    }

    put(svg, w, subBase + 18,
      ticks.map((t) => rule('ch-grid', 0, y(t), plotW, y(t))),
      volEls,
      rule('ch-grid', 0, base, plotW, base),
      ovEls,
      ma.filter((m) => m.on).map((m) => line(`ch-line ${m.cls}`, linePath(m.v.map((v, i) => [x(i), fin(v) ? y(v) : null])), 1.4)),
      priceEls,
      flowMarkerEls,
      divPriceEls,
      ovLblEls,
      ticks.map((t, i) => text(w, clamp(y(t) + 4, 10, bottom), 'end', names[i])),
      lastPriceEls,
      subEls,
      xTicks(dateTicks(dates, w < 600 ? 4 : 8), x, subBase + 14, plotW),
      cross);
    show(crossAt);
  }

  responsive(root, (w) => redraw(w));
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

