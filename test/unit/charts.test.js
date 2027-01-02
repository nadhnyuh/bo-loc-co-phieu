import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { scale, domainOf, niceTicks, linePath, areaPath, barPath, maSeries, dateTicks, isoOf, signedNum, fmtVol,
  clampViewport, zoomViewport, panViewport,
  sparkline, priceChart, barChart, areaChart, shareChart, peHistoryChart } from '../../src/ui/charts.js';
import { loadChartPrefs, saveChartPrefs } from '../../src/ui/chart-card.js';

// ---- a small DOM: enough for h() and the SVG builder ----
class N {
  constructor(tag = '') { this.tag = tag; this.kids = []; this.attrs = {}; this.on = {}; this.className = ''; }
  append(...k) { this.kids.push(...k); }
  replaceChildren(...k) { this.kids = [...k]; }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return this.attrs[k] ?? null; }
  addEventListener(k, f) { this.on[k] = f; }
  getBoundingClientRect() { return { left: 0, width: 360 }; }
  get textContent() { return this.kids.map((k) => k.textContent).join(''); }
  set textContent(t) { this.kids = [new T(t)]; }
  all(f, out = []) { if (f(this)) out.push(this); for (const k of this.kids) if (k.all) k.all(f, out); return out; }
}
class T extends N { constructor(t) { super('#text'); this.t = String(t); } get textContent() { return this.t; } set textContent(t) { this.t = t; } }
before(() => {
  globalThis.Node = N;
  globalThis.document = { createElement: (t) => new N(t), createElementNS: (_, t) => new N(t), createTextNode: (t) => new T(t) };
});
after(() => { delete globalThis.Node; delete globalThis.document; });
const cls = (c) => (n) => ` ${n.attrs.class ?? n.className} `.includes(` ${c} `);
const svgOf = (el) => (el.tag === 'svg' ? el : el.all((n) => n.tag === 'svg')[0]);
function sound(el) {
  const svg = svgOf(el);
  assert.equal(svg.attrs.role, 'img');
  assert.ok(svg.attrs['aria-label']);
  for (const n of el.all(() => true)) {
    for (const [k, v] of Object.entries(n.attrs)) assert.doesNotMatch(v, /NaN|Infinity|undefined|null/, `${n.tag} ${k}`);
    for (const k of ['fill', 'stroke']) assert.ok([undefined, 'none', 'transparent'].includes(n.attrs[k]), 'colours belong to the CSS');
    assert.equal(n.attrs.style, undefined);
  }
  assert.doesNotMatch(el.textContent, /NaN|undefined|Infinity/);
  return el;
}
const days = (n, from = Date.UTC(2026, 0, 1)) => Array.from({ length: n }, (_, i) => new Date(from + i * 86400000).toISOString().slice(0, 10));
const series = (close, volume = close.map(() => 1000)) => ({ date: days(close.length), close, volume });
const ramp = (n) => Array.from({ length: n }, (_, i) => 1000 + i * 10);

test('scale and domainOf stay finite on flat and empty input', () => {
  assert.equal(scale(0, 10, 100, 0)(5), 50);
  assert.equal(scale(3, 3, 0, 100)(3), 50);
  assert.equal(domainOf([null, NaN]), null);
  const flat = domainOf([5, 5]);
  assert.ok(flat[0] < 5 && flat[1] > 5);
  assert.deepEqual(domainOf([0, 0], { zero: true }), [-1, 1]);
  assert.equal(domainOf([10, 20], { zero: true })[0], 0);
  assert.equal(domainOf([-10, -20], { zero: true })[1], 0);
});

test('niceTicks gives 3-5 round values inside the domain', () => {
  assert.deepEqual(niceTicks(0, 100), [0, 50, 100]);
  assert.deepEqual(niceTicks(10, 10), []);
  assert.deepEqual(niceTicks(NaN, 1), []);
  for (let k = 0; k < 400; k++) {
    const lo = (k - 200) * 37.3; const hi = lo + 1.7 ** (k % 30);
    const t = niceTicks(lo, hi);
    assert.ok(t.length >= 3 && t.length <= 5, `${lo} ${hi} -> ${t}`);
    assert.ok(t.every((v) => v >= lo - 1e-6 && v <= hi + 1e-6));
    assert.ok(t.every((v) => !Object.is(v, -0)));
  }
});

test('paths leave a gap at null; a lone point is a dot', () => {
  assert.equal(linePath([[0, 1], [1, 2], [2, null], [3, 4]]), 'M0 1L1 2M3 4L3 4');
  assert.equal(linePath([]), '');
  assert.equal(areaPath([[0, 1], [1, 2], [2, null], [3, 4]], 9), 'M0 9L0 1L1 2L1 9Z');
  assert.match(barPath(0, 10, 50, 20), /^M0 50V24Q0 20 4 20H6Q10 20 10 24V50Z$/);
  assert.match(barPath(0, 10, 50, 80), /^M0 50V76Q0 80 4 80/);
});

test('maSeries: a window with a hole is null, not an average with 0', () => {
  assert.deepEqual(maSeries([1, 2, 3, 4], 2), [null, 1.5, 2.5, 3.5]);
  assert.deepEqual(maSeries([1, null, 3, 5], 2), [null, null, null, 4]);
  assert.deepEqual(maSeries([1, 2], 5), [null, null]);
});

test('dateTicks, isoOf, signedNum and fmtVol', () => {
  assert.deepEqual(dateTicks([]), []);
  assert.deepEqual(dateTicks(['2026-01-05']), [{ i: 0, label: '05/01' }]);
  const t = dateTicks(days(360), 4);
  assert.ok(t.length <= 4 && t.length >= 3);
  assert.match(t[t.length - 1].label, /^12\/2026$/);
  assert.equal(isoOf(20261222), '2026-12-22');
  assert.equal(signedNum(-1234.5), '−1.234,5');
  assert.equal(signedNum(null), '—');
  assert.equal(fmtVol(1234567), '1,23 triệu');
  assert.equal(fmtVol(null), '—');
});

test('sparkline: direction class, gist and odd series', () => {
  const up = sound(sparkline([1, 2, 3], { label: 'FPT' }));
  assert.ok(cls('up')(up));
  assert.match(up.attrs['aria-label'], /^FPT: \+200,0% trong 3 phiên$/);
  assert.ok(cls('down')(sparkline([3, 1])));
  for (const v of [[], [5], [5, 5], [null, null], [null, 5, null], null]) sound(sparkline(v));
});

test('priceChart: legend, warm-up from all candles, odd series', () => {
  const el = sound(priceChart(series(ramp(250)), { bars: 50, mas: [20, 200], label: 'Giá FPT' }));
  const legend = el.all(cls('ch-legend'))[0].textContent;
  assert.match(legend, /MA20 3\.395/);
  assert.match(legend, /MA200 2\.495/); // needs the 200 candles before the drawn window
  assert.match(svgOf(el).attrs['aria-label'], /Giá FPT: 50 phiên đến 07\/09\/2026, giá 3\.490/);
  assert.ok(cls('ch-touch')(svgOf(el)));
  assert.match(sound(priceChart(series(ramp(10)))).all(cls('ch-legend'))[0].textContent, /MA200 —/);
  for (const c of [[], [5000], [5000, 5000, 5000], [null, null], [null, 5000, null, 5100]]) sound(priceChart(series(c)));
  sound(priceChart(series([1, 2, 3], [0, 0, 0])));
  sound(priceChart({ date: days(2), close: [1, 2] }));
  sound(priceChart(null));
});

test('priceChart: candle mode, VSA volume, overlays and MACD/RSI sub-pane stay SVG-sound', () => {
  const c = ramp(80);
  const s = {
    date: days(80),
    open: c.map((v) => v - 5),
    high: c.map((v) => v + 12),
    low: c.map((v) => v - 12),
    close: c,
    volume: c.map((_, i) => (i === 79 ? 5000 : i === 78 ? 3000 : i === 77 ? 300 : 1000)),
  };
  const overlays = {
    window: 60,
    resistances: [{ price: 1760, strength: 'major' }, { price: 1720, strength: 'minor' }],
    supports: [{ price: 1500, strength: 'major' }],
    trendlines: [{ i1: 5, v1: 1200, i2: 59, v2: 1750, kind: 'sup', role: 'support', strength: 'major' }],
  };
  const elMacd = sound(priceChart(s, { bars: 60, mas: [20, 50], mode: 'candle', overlays, sub: 'macd', volMa: true, label: 'Giá FPT' }));
  assert.ok(elMacd.all(cls('ch-body')).length >= 1);
  assert.ok(elMacd.all(cls('ch-lv')).length >= 2);
  assert.ok(elMacd.all(cls('ch-tl')).length === 1);
  assert.ok(elMacd.all(cls('macd')).length >= 1);
  assert.ok(elMacd.all(cls('climax')).length >= 1);

  const elRsi = sound(priceChart(s, { bars: 60, mas: [50], mode: 'candle', overlays, sub: 'rsi', volMa: true, label: 'Giá FPT' }));
  assert.ok(elRsi.all(cls('rsi')).length >= 1);
});

test('priceChart: crosshair by pointer and by keyboard', () => {
  const el = priceChart(series(ramp(100)), { mas: [20] });
  const svg = svgOf(el);
  const read = () => el.all(cls('ch-read'))[0];
  const hair = () => el.all(cls('ch-hair')).length;
  const key = (k) => svg.on.keydown({ key: k, preventDefault() {} });
  assert.equal(hair(), 0);
  svg.on.pointermove({ clientX: 0 });
  assert.match(read().textContent, /^01\/01\/2026Giá 1\.000KL 1 nghìnMA20 —$/);
  assert.equal(hair(), 1);
  sound(el);
  svg.on.pointerleave({ pointerType: 'mouse' });
  assert.equal(hair(), 0);
  key('ArrowLeft');
  assert.match(read().textContent, /Giá 1\.990/); // first press lands on the newest session
  key('ArrowLeft');
  assert.match(read().textContent, /Giá 1\.980/);
  assert.equal(read().attrs['aria-live'], 'polite');
  key('Home'); key('ArrowLeft');
  assert.match(read().textContent, /Giá 1\.000/);
  key('Escape');
  assert.equal(hair(), 0);
  svg.on.pointermove({ clientX: 5000 });
  assert.match(read().textContent, /Giá 1\.990/);
});

test('barChart: signs, gaps and odd series', () => {
  const el = sound(barChart([{ label: '−2 quý', value: 12.34 }, { label: '−1 quý', value: null }, { label: 'Mới nhất', value: -5 }], { unit: '%', label: 'LNST' }));
  assert.deepEqual(el.all(cls('ch-val')).map((n) => n.textContent), ['+12,3%', '—', '−5,0%']);
  const plain = sound(barChart([{ label: 'a', value: 5 }, { label: 'b', value: -5 }], { unit: 'ngày', signed: false, plain: true }));
  assert.equal(plain.all(cls('pos')).length + plain.all(cls('neg')).length, 0); // a level is neither good nor bad
  assert.equal(el.all(cls('pos')).length, 1);
  assert.equal(el.all(cls('neg')).length, 1);
  assert.match(svgOf(el).attrs['aria-label'], /−1 quý chưa có số liệu/);
  const item = (value) => ({ label: 'a', value });
  for (const v of [[], [item(null), item(null)], [item(0)], [item(-3)], [item(5), item(5)], [item(1e-9), item(1e9)], null]) sound(barChart(v, { unit: '%' }));
});

test('areaChart: gist, both sides of zero, unique clip ids, odd series', () => {
  const s = [[20260105, 5], [20260106, -3.5], [20260107, 12]];
  const [a, b] = [areaChart(s, { label: 'KN', unit: 'tỉ' }), areaChart(s)].map(sound);
  assert.equal(svgOf(a).attrs['aria-label'], 'KN: +12,0 tỉ đến 07/01/2026, 3 phiên');
  const ids = [a, b].flatMap((x) => x.all((n) => n.tag === 'clipPath').map((n) => n.attrs.id));
  assert.equal(new Set(ids).size, 4);
  for (const v of [[], [[20260105, 0]], [[20260105, 4]], [[20260105, 0], [20260106, 0]], [[20260105, null], [20260106, null]], [[20260105, -2], [20260106, null], [20260107, -4]], null]) sound(areaChart(v));
});

test('labels are text, never markup', () => {
  const el = barChart([{ label: '<b>x</b>', value: 1 }], { label: '<i>' });
  assert.equal(el.all((n) => n.tag === 'b').length, 0);
  assert.match(el.textContent, /<b>x<\/b>/);
});

test('charts are redrawn at the container width', () => {
  let cb = null;
  globalThis.ResizeObserver = class { constructor(f) { cb = f; } observe() {} };
  try {
    const el = priceChart(series(ramp(250)));
    assert.match(svgOf(el).attrs.viewBox, /^0 0 360 /);
    cb([{ contentRect: { width: 800.4 } }]);
    assert.match(svgOf(el).attrs.viewBox, /^0 0 800 /);
    cb([{ contentRect: { width: 0 } }]);
    assert.match(svgOf(el).attrs.viewBox, /^0 0 800 /);
    sound(el);
  } finally { delete globalThis.ResizeObserver; }
});

test('shareChart: 0-100 scale with the 50% mark, newest day in the readout, odd input', () => {
  const p = [{ date: '2026-01-05', above: 3, total: 10, pct: 30 }, { date: '2026-01-06', above: 312, total: 690, pct: 312 * 100 / 690 }];
  const el = sound(shareChart(p, { label: 'Số mã trên MA50' }));
  assert.equal(svgOf(el).attrs['aria-label'], 'Số mã trên MA50: 45% (312/690 mã) ngày 06/01/2026, 2 phiên');
  assert.equal(el.all(cls('ch-mid')).length, 1);
  assert.match(el.textContent, /06\/01\/2026.*312\/690 mã.*45%/);
  for (const v of [[], null, p.slice(0, 1)]) sound(shareChart(v));
});

test('peHistoryChart: line, wash, dashed average, crosshair readout and odd input', () => {
  const pts = [
    { s: '2026-12-22', v: 12.4, n: 310 },
    { s: '2026-12-23', v: 13.0, n: 315 },
    { s: '2026-12-24', v: 13.6, n: 320 },
  ];
  const el = sound(peHistoryChart(pts, { avg: 13.0, label: 'Lịch sử P/E thị trường' }));
  const svg = svgOf(el);
  assert.match(svg.attrs['aria-label'], /Lịch sử P\/E thị trường: 13,6 \(320 mã\) ngày 24\/12\/2026, 3 phiên, TB 13,0/);
  assert.equal(el.all(cls('ch-mid')).length, 1);
  assert.equal(el.all(cls('ch-wash')).length, 1);
  assert.equal(el.all(cls('ch-line')).length, 1);
  const read = () => el.all(cls('ch-read'))[0];
  assert.match(read().textContent, /24\/12\/2026.*P\/E 13,6.*320 mã.*TB 13,0/);
  svg.on.pointermove({ clientX: 0 });
  assert.match(read().textContent, /22\/12\/2026.*P\/E 12,4.*310 mã/);
  assert.equal(el.all(cls('ch-hair')).length, 1);
  svg.on.keydown({ key: 'ArrowRight', preventDefault() {} });
  assert.match(read().textContent, /23\/12\/2026.*P\/E 13,0.*315 mã/);
  svg.on.keydown({ key: 'Escape', preventDefault() {} });
  assert.equal(el.all(cls('ch-hair')).length, 0);
  for (const v of [[], null, pts.slice(0, 1), [{ s: '2026-12-22', v: 0, n: 1 }]]) sound(peHistoryChart(v));
});

test('viewport helpers: clamp, zoom around anchor and pan stay within [0..total]', () => {
  assert.deepEqual(clampViewport(250, 200, 100), { start: 150, count: 100 });
  assert.deepEqual(clampViewport(250, -10, 10), { start: 0, count: 24 });
  assert.deepEqual(clampViewport(15, 0, 100), { start: 0, count: 15 });
  const zIn = zoomViewport(250, { start: 130, count: 120 }, 0.5, 0.5);
  assert.equal(zIn.count, 60);
  assert.equal(zIn.start, 160);
  const zOut = zoomViewport(250, { start: 130, count: 120 }, 3, 1);
  assert.deepEqual(zOut, { start: 0, count: 250 });
  assert.deepEqual(panViewport(250, { start: 130, count: 120 }, -30), { start: 100, count: 120 });
  assert.deepEqual(panViewport(250, { start: 130, count: 120 }, 999), { start: 130, count: 120 });
});

test('priceChart: hollow candles, Heikin Ashi, clickable MA toggle, last-price tag and divergence line', () => {
  const c = ramp(90);
  const s = {
    date: days(90),
    open: c.map((v, i) => (i % 2 === 0 ? v - 6 : v + 6)),
    high: c.map((v) => v + 14),
    low: c.map((v) => v - 14),
    close: c,
    volume: c.map(() => 1000),
  };

  // Hollow mode: has hollow body class and stays SVG-sound
  const elHollow = sound(priceChart(s, { bars: 60, mas: [20, 50], mode: 'hollow', label: 'Giá FPT' }));
  assert.ok(elHollow.all(cls('hollow')).length >= 1);
  assert.ok(elHollow.all(cls('ch-last-tag')).length >= 1);

  // Heikin Ashi mode: stays SVG-sound and renders candles
  const elHa = sound(priceChart(s, { bars: 60, mas: [20, 50], mode: 'ha', label: 'Giá FPT' }));
  assert.ok(elHa.all(cls('ch-body')).length >= 1);

  // MA toggle: click MA20 button hides ma1 line and sets aria-pressed="false"
  const maBtns = elHollow.all(cls('ch-ma-btn'));
  assert.equal(maBtns.length, 2);
  assert.equal(maBtns[0].attrs['aria-pressed'], 'true');
  assert.equal(elHollow.all((n) => n.tag === 'path' && cls('ma1')(n)).length, 1);
  maBtns[0].on.click();
  assert.equal(maBtns[0].attrs['aria-pressed'], 'false');
  assert.equal(elHollow.all((n) => n.tag === 'path' && cls('ma1')(n)).length, 0);
  maBtns[0].on.click();
  assert.equal(maBtns[0].attrs['aria-pressed'], 'true');
  assert.equal(elHollow.all((n) => n.tag === 'path' && cls('ma1')(n)).length, 1);

  // Divergence line on RSI sub-pane
  const div = { rsi: { type: 'bullish', kind: 'regular', i1: 50, i2: 75, ind1: 30, ind2: 45 } };
  const elDiv = sound(priceChart(s, { bars: 60, mas: [20], mode: 'candle', sub: 'rsi', divergences: div, label: 'Giá FPT' }));
  assert.equal(elDiv.all(cls('ch-div')).length, 1);
});

test('hollow candles: rau nen rong tach 2 doan tren/duoi than, khong xuyen qua than nen', () => {
  // 1 nen tang rong (open=100, close=120, high=130, low=90) -> phai co 2 doan M...V... trong ch-wick.up
  const s = {
    date: ['2026-01-02', '2026-01-05'],
    open: [100, 100],
    high: [110, 130],
    low: [95, 90],
    close: [105, 120],
    volume: [1000, 1000],
  };
  const el = sound(priceChart(s, { bars: 2, mas: [], mode: 'hollow', label: 'Giá FPT' }));
  const upWick = el.all((n) => n.tag === 'path' && cls('ch-wick')(n) && cls('up')(n))[0];
  assert.ok(upWick, 'phai co rau nen xanh');
  // 2 nen rong co ca rau tren va rau duoi -> 4 doan M...V... (thay vi 2 doan xuyen suot)
  const segments = (upWick.attrs.d.match(/M/g) || []).length;
  assert.equal(segments, 4, `rau nen rong phai tach tren/duoi than (tim thay ${segments} doan trong ${upWick.attrs.d})`);
});

test('priceChart dynamicOverlays & dynamicDivergence: tu cap nhat khi keo lich su va ve duong phan ky tren ca gia + RSI', () => {
  // 120 nen: 60 nen dau quanh gia 50, 60 nen sau quanh gia 120
  const c = Array.from({ length: 120 }, (_, i) => (i < 60
    ? 50 + Math.sin(i / 3) * 5
    : 120 + Math.sin(i / 3) * 8));
  const s = {
    date: days(120),
    open: c.map((v) => v - 0.5),
    high: c.map((v) => v + 1.5),
    low: c.map((v) => v - 1.5),
    close: c,
    volume: c.map(() => 1000),
  };
  const el = sound(priceChart(s, { bars: 60, mas: [], mode: 'candle', dynamicOverlays: true, label: 'Giá FPT' }));
  const readLvPrices = () => el.all(cls('ch-lv-lbl')).map((n) => Number(n.textContent.replace(/\./g, '').replace(',', '.')));
  const lateLvs = readLvPrices();
  assert.ok(lateLvs.length > 0 && lateLvs.every((p) => p > 90), 'ban dau moc S/R o vung 120');
  // Keo sang trai 60 nen ve vung gia 50
  el._chartCtrl.pan(-60);
  const earlyLvs = readLvPrices();
  assert.ok(earlyLvs.length > 0 && earlyLvs.every((p) => p < 80), 'sau khi keo trai moc S/R phai doi ve vung 50');

  // Ve phan ky tren ca khung gia (ch-div-px) va khung RSI (ch-div) + nhan (ch-div-lbl)
  const divBoth = { rsi: { type: 'bullish', kind: 'regular', i1: 70, i2: 100, p1: 112, p2: 110, ind1: 30, ind2: 45 } };
  const elDiv = sound(priceChart(s, { bars: 60, mas: [], mode: 'candle', sub: 'rsi', divergences: divBoth, label: 'Giá FPT' }));
  assert.equal(elDiv.all(cls('ch-div')).length, 1);
  assert.equal(elDiv.all(cls('ch-div-px')).length, 1);
  assert.ok(elDiv.all(cls('ch-div-lbl')).some((n) => /Phân kỳ tăng/.test(n.textContent)));
});

test('priceChart: khung phu Dong tien (CMF + OBV + dau tien lon), vach giong ngang, % phien, setInspect va showCount', () => {
  const n = 45;
  const c = Array.from({ length: n }, (_, i) => (i < 42 ? 20 + (i % 3 === 0 ? -0.2 : 0.1) : 20 + (i - 41) * 0.7));
  const o = c.map((v, i) => (i === 42 ? v - 0.6 : v - 0.05));
  const h = c.map((v, i) => (i === 42 ? v + 0.05 : v + 0.2));
  const l = o.map((v, i) => (i === 42 ? v - 0.05 : v - 0.2));
  const vol = Array.from({ length: n }, (_, i) => (i === 42 ? 350000 : 100000));
  const s = { date: days(n), open: o, high: h, low: l, close: c, volume: vol };
  const el = sound(priceChart(s, { bars: 45, mas: [20], mode: 'candle', sub: 'flow', label: 'Giá REE' }));
  assert.ok(el.all(cls('ch-cmf')).length >= 1, 'phai ve cot CMF');
  assert.ok(el.all(cls('obv')).length >= 1, 'phai ve duong OBV');
  assert.ok(el.all(cls('ch-flow-mk')).length >= 1, 'phai co dau kim cuong tien lon tren khung gia');
  assert.match(el.all(cls('ch-read'))[0].textContent, /CMF.*OBV/);
  assert.ok(el.all(cls('ch-chg'))[0].textContent.includes('%'), 'phai hien % thay doi phien');

  // Crosshair ngang + hop gia truc Y + che do Soi nen + showCount
  const svg = svgOf(el);
  svg.on.pointermove({ clientX: 200 });
  assert.equal(el.all(cls('ch-hair-h')).length, 1);
  assert.equal(el.all(cls('ch-cross-txt')).length, 1);

  el._chartCtrl.setInspect(true);
  assert.match(svg.attrs.class, /is-inspect/);
  el._chartCtrl.setInspect(false);
  assert.doesNotMatch(svg.attrs.class, /is-inspect/);

  let lastCount = null;
  const el2 = sound(priceChart(s, { bars: 45, mas: [], mode: 'candle', onViewportChange: (vp) => { lastCount = vp.count; } }));
  el2._chartCtrl.showCount(30);
  assert.equal(lastCount, 30);
});

test('chart-card prefs: luu va khoi phuc cai dat bieu do an toan qua storage', () => {
  const mem = new Map();
  const store = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v) };
  assert.deepEqual(loadChartPrefs(store), { mode: 'candle', showOv: true, sub: 'none', hiddenMas: [] });
  saveChartPrefs({ mode: 'hollow', showOv: false, sub: 'flow', hiddenMas: new Set([20, 50, 200]) }, store);
  assert.deepEqual(loadChartPrefs(store), { mode: 'hollow', showOv: false, sub: 'flow', hiddenMas: [20, 50, 200] });
  // Du lieu hong -> fallback mac dinh khong nem loi
  store.setItem('bo-loc:chart-prefs:v1', '{bad-json');
  assert.deepEqual(loadChartPrefs(store), { mode: 'candle', showOv: true, sub: 'none', hiddenMas: [] });
});



