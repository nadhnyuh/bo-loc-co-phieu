import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  RRG_PHASES,
  phaseOf,
  phaseLabel,
  resampleWeekly,
  rrgSeries,
  rrgForStock,
  rrgForSectors,
} from '../../src/dash/rrg.js';

// Generate n weekday dates (Mon-Fri) starting from startIso.
function weekdays(n, startIso = '2025-01-06') {
  const out = [];
  const d = new Date(`${startIso}T00:00:00Z`);
  while (out.length < n) {
    const day = d.getUTCDay();
    if (day !== 0 && day !== 6) out.push(d.toISOString().slice(0, 10));
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return out;
}

// Build a synthetic daily series where close follows fn(i).
function makeDaily(n, fn, startIso = '2025-01-06') {
  const date = weekdays(n, startIso);
  const close = date.map((_, i) => fn(i));
  return { date, close };
}

// Build weekly candles (Fridays) for w weeks starting from a Friday.
function weekDates(w, startFriday = '2025-01-10') {
  const out = [];
  const d = new Date(`${startFriday}T00:00:00Z`);
  for (let i = 0; i < w; i++) {
    out.push(d.toISOString().slice(0, 10));
    d.setUTCDate(d.getUTCDate() + 7);
  }
  return out;
}

const isRounded2 = (x) => Number.isFinite(x) && Math.abs(x * 100 - Math.round(x * 100)) < 1e-9;

test('RRG_PHASES and phaseLabel match specification', () => {
  assert.deepEqual(RRG_PHASES, [
    ['lead', 'Dẫn sóng'],
    ['improve', 'Tăng nhiệt'],
    ['weaken', 'Hạ nhiệt'],
    ['lag', 'Suy yếu'],
  ]);
  assert.equal(phaseLabel('lead'), 'Dẫn sóng');
  assert.equal(phaseLabel('improve'), 'Tăng nhiệt');
  assert.equal(phaseLabel('weaken'), 'Hạ nhiệt');
  assert.equal(phaseLabel('lag'), 'Suy yếu');
  assert.equal(phaseLabel('unknown'), null);
  assert.equal(phaseLabel(null), null);
});

test('phaseOf classifies all 4 quadrants, boundaries at 100, and non-finite inputs', () => {
  assert.equal(phaseOf(101.2, 100.5), 'lead');
  assert.equal(phaseOf(100, 100), 'lead');
  assert.equal(phaseOf(99.9, 100.5), 'improve');
  assert.equal(phaseOf(99.9, 100), 'improve');
  assert.equal(phaseOf(101.2, 99.9), 'weaken');
  assert.equal(phaseOf(100, 99.9), 'weaken');
  assert.equal(phaseOf(99.5, 99.5), 'lag');

  for (const bad of [NaN, Infinity, -Infinity, null, undefined, '100']) {
    assert.equal(phaseOf(bad, 100), null);
    assert.equal(phaseOf(100, bad), null);
  }
});

test('resampleWeekly groups daily candles by ISO week and keeps last bar per week', () => {
  const daily = {
    date: ['2024-12-30', '2024-12-31', '2025-01-02', '2025-01-06', '2025-01-08', '2025-01-10'],
    close: [10, 11, 12, 20, 21, 22],
  };
  const weekly = resampleWeekly(daily);
  // 2024-12-30 .. 2025-01-02 are all ISO week 2025-W01
  assert.deepEqual(weekly.date, ['2025-01-02', '2025-01-10']);
  assert.deepEqual(weekly.close, [12, 22]);

  // Ignores non-finite closes and invalid dates
  const messy = {
    date: ['2025-01-06', 'bad-date', '2025-01-08', '2025-01-10'],
    close: [20, 99, NaN, 25],
  };
  assert.deepEqual(resampleWeekly(messy), { date: ['2025-01-10'], close: [25] });
  assert.deepEqual(resampleWeekly(null), { date: [], close: [] });
  assert.deepEqual(resampleWeekly({ date: [], close: [] }), { date: [], close: [] });
});

test('rrgSeries returns null on insufficient or invalid data', () => {
  const short = makeDaily(15, (i) => 100 + i);
  assert.equal(rrgSeries(short.date, short.close, short), null);
  assert.equal(rrgSeries(null, null, short), null);
  assert.equal(rrgSeries(short.date, short.close, null), null);
  assert.equal(rrgSeries([], [], { date: [], close: [] }), null);
  const long = makeDaily(80, (i) => 100 + i);
  assert.equal(rrgSeries(long.date, long.close, long, { window: 0 }), null);
  assert.equal(rrgSeries(long.date, long.close, long, { trail: 0 }), null);
});

test('rrgSeries handles flat relative strength (std = 0) including repeating decimals', () => {
  const idx = makeDaily(80, () => 30);
  // Stock close = 10, index close = 30 -> RS = 1000 / 30 = 33.33333333...
  const stockCloses = idx.close.map(() => 10);
  const res = rrgSeries(idx.date, stockCloses, idx, { window: 10, trail: 5 });
  assert.ok(res);
  assert.equal(res.ratio, 100);
  assert.equal(res.mom, 100);
  assert.equal(res.phase, 'lead');
  assert.equal(res.label, 'Dẫn sóng');
  assert.equal(res.points.length, 5);
  for (const p of res.points) {
    assert.equal(p.ratio, 100);
    assert.equal(p.mom, 100);
  }
});

test('rrgSeries respects trail length, order, and 2-decimal rounding', () => {
  const idx = makeDaily(80, () => 1000);
  const closes = idx.date.map((_, i) => 100 + Math.sin(i / 5) * 10);
  const res = rrgSeries(idx.date, closes, idx, { window: 10, trail: 6 });
  assert.ok(res);
  assert.equal(res.points.length, 6);
  assert.equal(res.points.at(-1).date, idx.date.at(-1));
  assert.equal(res.points.at(-1).ratio, res.ratio);
  assert.equal(res.points.at(-1).mom, res.mom);
  for (let i = 0; i < res.points.length; i++) {
    assert.ok(isRounded2(res.points[i].ratio));
    assert.ok(isRounded2(res.points[i].mom));
    if (i > 0) assert.ok(res.points[i].date > res.points[i - 1].date);
  }
});

test('rrgSeries identifies all 4 RRG phases along a full relative-strength cycle', () => {
  const n = 200;
  const idx = makeDaily(n, () => 100);
  // Smooth periodic RS cycle with period 48 sessions -> visits all 4 quadrants clockwise.
  const closes = idx.date.map((_, i) => 100 + 20 * Math.sin((2 * Math.PI * i) / 48));
  const seen = new Set();
  for (let end = 60; end <= n; end++) {
    const res = rrgSeries(idx.date.slice(0, end), closes.slice(0, end), {
      date: idx.date.slice(0, end),
      close: idx.close.slice(0, end),
    }, { window: 10, trail: 5 });
    assert.ok(res);
    seen.add(res.phase);
  }
  assert.deepEqual([...seen].sort(), ['improve', 'lag', 'lead', 'weaken']);
});

test('rrgSeries rotates clockwise through lead, weaken, lag, improve', () => {
  const idx = makeDaily(160, () => 100);
  const closes = idx.date.map((_, i) => 100 + 20 * Math.sin((2 * Math.PI * i) / 48));
  const res = rrgSeries(idx.date, closes, idx, { window: 10, trail: 55 });
  assert.ok(res);
  const seq = [];
  for (const p of res.points) {
    const ph = phaseOf(p.ratio, p.mom);
    if (seq.at(-1) !== ph) seq.push(ph);
  }
  // Verify every transition follows clockwise order: lead -> weaken -> lag -> improve -> lead
  const nextOf = { lead: 'weaken', weaken: 'lag', lag: 'improve', improve: 'lead' };
  assert.ok(seq.length >= 4, `expected at least 4 phase transitions, got ${seq.join('->')}`);
  for (let i = 1; i < seq.length; i++) {
    assert.equal(seq[i], nextOf[seq[i - 1]], `unexpected transition ${seq[i - 1]} -> ${seq[i]}`);
  }
});

test('rrgSeries matches daily strictly by date and weekly by ISO week when holiday shifts date', () => {
  // Daily: stock on Mon/Wed/Fri (median gap 2 days -> daily), index on Tue/Thu (same ISO weeks, zero exact date overlap)
  const allDays = weekdays(200);
  const pickDays = (allowed) => allDays.filter((dt) => allowed.includes(new Date(`${dt}T00:00:00Z`).getUTCDay()));
  const stDailyDates = pickDays([1, 3, 5]);
  const ixDailyDates = pickDays([2, 4]);
  const idxDaily = { date: ixDailyDates, close: ixDailyDates.map(() => 100) };
  assert.equal(rrgSeries(stDailyDates, stDailyDates.map(() => 120), idxDaily, { window: 10, trail: 5 }), null);

  // Weekly: stock closes on Thursday while index closes on Friday of the same ISO week (holiday gap)
  const fridays = weekDates(60);
  const thursdays = fridays.map((dt) => {
    const d = new Date(`${dt}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() - 1);
    return d.toISOString().slice(0, 10);
  });
  const ixWeekly = { date: fridays, close: fridays.map(() => 1000) };
  const stWeeklyCloses = thursdays.map((_, i) => 50 + Math.sin(i / 4) * 5);
  const res = rrgSeries(thursdays, stWeeklyCloses, ixWeekly, { window: 10, trail: 5 });
  assert.ok(res);
  assert.equal(res.points.length, 5);
  assert.equal(res.points.at(-1).date, thursdays.at(-1));
});

test('rrgSeries ignores non-finite and non-positive prices', () => {
  const idx = makeDaily(80, () => 100);
  const closes = idx.date.map((_, i) => 100 + i);
  closes[10] = NaN;
  closes[20] = 0;
  closes[30] = -5;
  const res = rrgSeries(idx.date, closes, idx, { window: 10, trail: 5 });
  assert.ok(res);
  assert.ok(Number.isFinite(res.ratio));
  assert.ok(Number.isFinite(res.mom));
});

test('rrgForStock supports daily, stock.w weekly, and resampled stock.d weekly fallback', () => {
  const vnDaily = makeDaily(280, () => 1000, '2025-01-06');
  const stockDaily = {
    date: vnDaily.date,
    close: vnDaily.date.map((_, i) => 100 + 15 * Math.sin(i / 10)),
  };
  const stockRes = rrgForStock({ d: stockDaily }, vnDaily);
  assert.ok(stockRes);
  assert.equal(stockRes.points.length, 8); // default trail 8

  // Weekly using explicit stock.w (Thursdays, 1 day before VN-Index Fridays)
  const vnWeekly = resampleWeekly(vnDaily);
  const wDates = vnWeekly.date.map((dt) => {
    const d = new Date(`${dt}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() - 1);
    return d.toISOString().slice(0, 10);
  });
  const stockW = { date: wDates, close: wDates.map((_, i) => 80 + i) };
  const fromW = rrgForStock({ d: stockDaily, w: stockW }, vnDaily, { timeframe: 'w', trail: 6 });
  assert.ok(fromW);
  assert.equal(fromW.points.length, 6);
  assert.equal(fromW.points.at(-1).date, wDates.at(-1));

  // Weekly fallback to resampleWeekly(stock.d) when stock.w is missing
  const fromFallback = rrgForStock({ d: stockDaily }, vnDaily, { timeframe: 'w', trail: 6 });
  assert.ok(fromFallback);
  assert.equal(fromFallback.points.length, 6);
  assert.equal(fromFallback.points.at(-1).date, vnWeekly.date.at(-1));

  assert.equal(rrgForStock(null, vnDaily), null);
  assert.equal(rrgForStock({ d: stockDaily }, null), null);
  assert.equal(rrgForStock({}, vnDaily), null);
});

test('rrgForSectors groups by indId, skips stale/unknown/small sectors, builds median return index', () => {
  const vnDaily = makeDaily(280, () => 1000, '2025-01-06');
  const sessionDate = vnDaily.date.at(-1);

  const mkStock = (t, indId, ind, closeFn, dateSlice = vnDaily.date) => ({
    t,
    f: indId ? { indId, ind } : {},
    d: { date: dateSlice, close: dateSlice.map((_, i) => closeFn(i)) },
  });

  // Flat sector (matches index exactly) -> ratio = 100, mom = 100
  const flat = ['F1', 'F2', 'F3'].map((t) => mkStock(t, 'FLAT', 'Phẳng', () => 50));
  // One stale stock inside FLAT should be excluded from count and calculation
  const stale = mkStock('F_STALE', 'FLAT', 'Phẳng', (i) => 50 + i * 10, vnDaily.date.slice(0, -1));

  // Cycling sector
  const cyc = ['C1', 'C2', 'C3'].map((t) =>
    mkStock(t, 'CYC', 'Chu kỳ', (i) => 100 + 20 * Math.sin(i / 8)));

  // Small sector (only 2 live stocks, plus 1 stale) -> below minStocks = 3, skipped
  const small = [
    mkStock('S1', 'SMALL', 'Ít mã', () => 100),
    mkStock('S2', 'SMALL', 'Ít mã', () => 100),
    mkStock('S3', 'SMALL', 'Ít mã', () => 100, vnDaily.date.slice(0, -2)),
  ];

  // Stock with no indId -> skipped
  const noInd = mkStock('NOIND', null, null, () => 100);

  const dataset = {
    session: { date: sessionDate },
    market: { vnindex: vnDaily },
    stocks: [...flat, stale, ...cyc, ...small, noInd],
  };

  const rowsD = rrgForSectors(dataset, { timeframe: 'd', trail: 5, minStocks: 3 });
  assert.equal(rowsD.length, 2);
  const byId = Object.fromEntries(rowsD.map((r) => [r.id, r]));
  assert.ok(byId.FLAT);
  assert.ok(byId.CYC);
  assert.equal(byId.SMALL, undefined);

  assert.equal(byId.FLAT.name, 'Phẳng');
  assert.equal(byId.FLAT.count, 3);
  assert.equal(byId.FLAT.ratio, 100);
  assert.equal(byId.FLAT.mom, 100);
  assert.equal(byId.FLAT.phase, 'lead');
  assert.equal(byId.FLAT.points.length, 5);

  assert.equal(byId.CYC.name, 'Chu kỳ');
  assert.equal(byId.CYC.count, 3);
  assert.equal(byId.CYC.points.length, 5);
  assert.ok(['lead', 'improve', 'weaken', 'lag'].includes(byId.CYC.phase));

  // Weekly sectors
  const rowsW = rrgForSectors(dataset, { timeframe: 'w', trail: 4, minStocks: 3 });
  assert.equal(rowsW.length, 2);
  const byIdW = Object.fromEntries(rowsW.map((r) => [r.id, r]));
  assert.equal(byIdW.FLAT.ratio, 100);
  assert.equal(byIdW.FLAT.mom, 100);
  assert.equal(byIdW.CYC.points.length, 4);

  // Empty / missing inputs
  assert.deepEqual(rrgForSectors(null), []);
  assert.deepEqual(rrgForSectors({ stocks: [] }), []);
  assert.deepEqual(rrgForSectors({ stocks: flat, market: {} }), []);
});

test('rrgForSectors caches by dataset and options, returns shallow copy, and handles non-object datasets', () => {
  const vnDaily = makeDaily(280, () => 1000, '2025-01-06');
  const sessionDate = vnDaily.date.at(-1);
  let fReads = 0;

  const mkStock = (t, indId, ind, closeFn) => {
    const f = { indId, ind };
    const d = { date: vnDaily.date, close: vnDaily.date.map((_, i) => closeFn(i)) };
    return {
      t,
      get f() {
        fReads++;
        return f;
      },
      d,
    };
  };

  const stocks = [
    ...['A1', 'A2', 'A3'].map((t) => mkStock(t, 'SEC_A', 'Ngành A', () => 50)),
    ...['B1', 'B2'].map((t) => mkStock(t, 'SEC_B', 'Ngành B', (i) => 100 + 10 * Math.sin(i / 6))),
  ];
  const dataset = { session: { date: sessionDate }, market: { vnindex: vnDaily }, stocks };

  // First call computes and populates cache
  const r1 = rrgForSectors(dataset);
  const readsAfterFirst = fReads;
  assert.equal(r1.length, 1);
  assert.ok(readsAfterFirst > 0);

  // Second call with equivalent default options hits cache without re-iterating stocks
  const r2 = rrgForSectors(dataset, { timeframe: 'd', trail: 5, minStocks: 3 });
  assert.equal(fReads, readsAfterFirst);
  assert.notEqual(r2, r1); // shallow copy protects cached array
  assert.equal(r2[0], r1[0]); // same cached item object

  // Mutating returned array does not corrupt cache
  r1.pop();
  const r3 = rrgForSectors(dataset);
  assert.equal(r3.length, 1);
  assert.equal(r3[0], r2[0]);
  assert.equal(fReads, readsAfterFirst);

  // Different options compute fresh results and cache separately
  const rMin2 = rrgForSectors(dataset, { timeframe: 'd', trail: 5, minStocks: 2 });
  assert.equal(rMin2.length, 2);
  assert.ok(fReads > readsAfterFirst);
  const readsAfterMin2 = fReads;
  const rMin2Again = rrgForSectors(dataset, { timeframe: 'd', trail: 5, minStocks: 2 });
  assert.equal(fReads, readsAfterMin2);
  assert.equal(rMin2Again[0], rMin2[0]);

  const rTrail4 = rrgForSectors(dataset, { timeframe: 'd', trail: 4, minStocks: 3 });
  assert.equal(rTrail4[0].points.length, 4);
  assert.notEqual(rTrail4[0], r2[0]);

  const rWeekly = rrgForSectors(dataset, { timeframe: 'w', trail: 5, minStocks: 3 });
  assert.equal(rWeekly.length, 1);
  assert.notEqual(rWeekly[0], r2[0]);

  // Different dataset object computes fresh result
  const dataset2 = { session: { date: sessionDate }, market: { vnindex: vnDaily }, stocks };
  const readsBeforeDs2 = fReads;
  const rDs2 = rrgForSectors(dataset2);
  assert.ok(fReads > readsBeforeDs2);
  assert.notEqual(rDs2[0], r2[0]);

  // Null / undefined / primitive datasets safely return [] without touching WeakMap
  for (const bad of [null, undefined, 0, 123, '', 'abc', false, true]) {
    assert.deepEqual(rrgForSectors(bad), []);
  }
});

