// Market-wide numbers of the "Ngành" tab. All data is made up.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { marketPe, breadthMa, peHistory, backfillPeHistory, foreignByStock } from '../../src/dash/market.js';

// mc in VND, profit of the 4 newest quarters in billion VND.
const S = (t, mcBn, profit, o = {}) => ({ t, ex: o.ex ?? 'HOSE', mc: mcBn === null ? null : mcBn * 1e9, f: profit === undefined ? o.f : { yr: { profit: [profit, 1, 1] } } });

test('marketPe: total cap over total profit, losses included; median of positive P/E only', () => {
  const r = marketPe([S('A', 1000, 100), S('B', 3000, 150, { ex: 'HNX' }), S('C', 500, -50), S('D', 900, 30)]);
  assert.equal(r.v, 5400 / 230);
  assert.equal(r.n, 4);
  assert.equal(r.total, 4);
  assert.equal(r.share, 1);
  assert.equal(r.median, 20); // 10, 20, 30
  assert.equal(r.nMedian, 3);
});

test('marketPe: UPCOM is left out, a missing side drops the stock and lowers the share', () => {
  const r = marketPe([S('A', 1000, 100), S('U', 9000, 1, { ex: 'UPCOM' }), S('N', 1000, null), S('M', 2000), S('X', null, 5), S('Z', 0, 5),
    S('Y', 1000, undefined, { f: { yr: {} } })]);
  assert.equal(r.v, 10);
  assert.equal(r.n, 1);
  assert.equal(r.total, 6);
  assert.equal(r.share, 1000 / 5000); // A of A, N, M, Y (those with a cap)
});

test('marketPe: nothing usable or total profit not positive is null, never 0', () => {
  assert.deepEqual(marketPe([]), { v: null, n: 0, total: 0, share: null, median: null, nMedian: 0 });
  assert.equal(marketPe([S('A', 100, -5), S('B', 100, 5)]).v, null);
  assert.equal(marketPe([S('A', 100, -5)]).median, null);
  assert.equal(marketPe(null).v, null);
});

const day = (i) => new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10);
const series = (close, days = close.map((_, i) => i)) => ({ d: { date: days.map(day), close } });

test('breadthMa: by date, own n candles, strictly above the average', () => {
  const stocks = [
    series([1, 2, 3, 4]), // above on every counted day
    series([4, 3, 2, 1]), // below
    series([5, 5, 5, 5]), // equal is not above
    series([1, 9, 2], [0, 1, 3]), // no candle on day 2
  ];
  const out = breadthMa(stocks, { n: 2 });
  assert.deepEqual(out, [
    { date: day(1), above: 2, total: 4, pct: 50 },
    { date: day(2), above: 1, total: 3, pct: 100 / 3 },
    { date: day(3), above: 1, total: 4, pct: 25 },
  ]);
});

test('breadthMa: thin days are dropped, nothing after the session, holes make the window unknown', () => {
  const full = Array.from({ length: 5 }, () => series([1, 2, 3, 4, 5]));
  const old = series([1, 2, 3], [-20, -19, -18]); // halted long ago: its days have 1 stock only
  const out = breadthMa([...full, old], { n: 2, session: day(3) });
  assert.deepEqual(out.map((p) => p.date), [day(1), day(2), day(3)]);
  assert.deepEqual(breadthMa([series([1, null, 3, 4])], { n: 2 }).map((p) => p.date), [day(3)]);
  assert.deepEqual(breadthMa([series([1, 2])], { n: 3 }), []);
  assert.deepEqual(breadthMa([{}, { d: { close: [1, 2] } }], { n: 2 }), []);
  assert.deepEqual(breadthMa(null), []);
});

test('breadthMa matches a plain recomputation and is quick on ~700 x 250 candles', () => {
  let x = 7;
  const rnd = () => (x = (x * 48271) % 2147483647) % 1000 + 1;
  const stocks = Array.from({ length: 700 }, () => series(Array.from({ length: 250 }, rnd)));
  const t0 = performance.now();
  const out = breadthMa(stocks, { n: 50 });
  assert.ok(performance.now() - t0 < 1000);
  assert.equal(out.length, 201);
  const last = stocks.filter((s) => s.d.close[249] > s.d.close.slice(-50).reduce((a, b) => a + b) / 50).length;
  assert.equal(out.at(-1).above, last);
});

test('peHistory: filters invalid entries, sorts ascending, deduplicates, caps at 500 and computes avg', () => {
  const raw = [
    { s: '2026-01-03', v: 14, n: 310 },
    { s: '2026-01-01', v: 12, n: 300 },
    { s: 'bad-date', v: 10, n: 100 },
    { s: '2026-01-02', v: 0, n: 100 },
    { s: '2026-01-02', v: -5, n: 100 },
    { s: '2026-01-02', v: NaN, n: 100 },
    { s: '2026-01-03', v: 15, n: 312 }, // later entry overwrites duplicate date
  ];
  const r = peHistory({ peHist: raw });
  assert.deepEqual(r.points, [
    { s: '2026-01-01', v: 12, n: 300 },
    { s: '2026-01-03', v: 15, n: 312 },
  ]);
  assert.equal(r.avg, 13.5);

  const many = Array.from({ length: 505 }, (_, i) => ({ s: day(i), v: 10 + i * 0.01, n: 200 }));
  const capped = peHistory({ peHist: many });
  assert.equal(capped.points.length, 500);
  assert.equal(capped.points[0].s, day(5));
  assert.equal(capped.points.at(-1).s, day(504));
});

test('peHistory: merges livePe for newer or missing sessionDate, ignores invalid inputs', () => {
  assert.deepEqual(peHistory(null), { points: [], avg: null });
  assert.deepEqual(peHistory({}), { points: [], avg: null });
  assert.deepEqual(peHistory({ peHist: [] }, { v: null, n: 0 }, '2026-01-05'), { points: [], avg: null });

  const base = { peHist: [{ s: '2026-01-01', v: 12, n: 300 }, { s: '2026-01-03', v: 14, n: 310 }] };
  // Newer sessionDate appends
  const added = peHistory(base, { v: 16, n: 315 }, '2026-01-04');
  assert.equal(added.points.length, 3);
  assert.deepEqual(added.points.at(-1), { s: '2026-01-04', v: 16, n: 315 });
  assert.equal(added.avg, 14);
  // Same newest sessionDate updates
  const updated = peHistory(base, { v: 15, n: 312 }, '2026-01-03');
  assert.equal(updated.points.length, 2);
  assert.deepEqual(updated.points[1], { s: '2026-01-03', v: 15, n: 312 });
  // Missing older date inserts without dropping newer
  const gap = peHistory(base, { v: 13, n: 305 }, '2026-01-02');
  assert.deepEqual(gap.points.map((p) => p.s), ['2026-01-01', '2026-01-02', '2026-01-03']);
  // Already-present older date does NOT overwrite historical record
  const old = peHistory(base, { v: 99, n: 1 }, '2026-01-01');
  assert.equal(old.points[0].v, 12);
});


const F = (t, fgn, ind) => ({ t, f: ind ? { ind } : null, fgn });
const fSeries = (vals, endDay = 20260420) => {
  const end = Date.UTC(Math.floor(endDay / 10000), Math.floor((endDay % 10000) / 100) - 1, endDay % 100);
  return vals.map((v, i) => {
    const dt = new Date(end - (vals.length - 1 - i) * 86400000);
    const ymd = dt.getUTCFullYear() * 10000 + (dt.getUTCMonth() + 1) * 100 + dt.getUTCDate();
    return [ymd, v];
  });
};

test('foreignByStock: 1 session only counts stocks matching latestYmd and rounds net', () => {
  const r = foreignByStock([
    F('AAA', [[20260419, 10], [20260420, 12.345]], 'Ngân hàng'),
    F('BBB', [[20260419, 5], [20260420, -4.112]], 'Thép'),
    F('OLD', [[20260419, 99]]), // stale by 1 day: skipped in 1-session mode
    F('ZER', [[20260420, 0]]),
  ]);
  assert.equal(r.date, '2026-04-20');
  assert.equal(r.n, 3);
  assert.equal(r.total, 4);
  assert.equal(r.net, 8.23);
  assert.deepEqual(r.buys, [{ t: 'AAA', ind: 'Ngân hàng', v: 12.345 }]);
  assert.deepEqual(r.sells, [{ t: 'BBB', ind: 'Thép', v: -4.112 }]);
  assert.equal(r.buyCount, 1);
  assert.equal(r.sellCount, 1);
});

test('foreignByStock: 5 sessions sums last 5 via sumLast and skips shorter series', () => {
  const r = foreignByStock([
    F('AAA', fSeries([100, 1, 2, 3, 4, 5]), 'Bank'),
    F('BBB', fSeries([-2, -3, -1, 0, -4]), 'Tech'),
    F('SHORT', fSeries([10, 20, 30, 40])), // only 4 sessions
  ], { sessions: 5 });
  assert.equal(r.date, '2026-04-20');
  assert.equal(r.n, 2);
  assert.equal(r.total, 3);
  assert.equal(r.net, 5);
  assert.deepEqual(r.buys, [{ t: 'AAA', ind: 'Bank', v: 15 }]);
  assert.deepEqual(r.sells, [{ t: 'BBB', ind: 'Tech', v: -10 }]);
});

test('foreignByStock: 20 sessions sums last 20', () => {
  const r = foreignByStock([
    F('AAA', fSeries(Array.from({ length: 25 }, () => 1.5))),
    F('BBB', fSeries(Array.from({ length: 20 }, () => -2))),
  ], { sessions: 20 });
  assert.equal(r.n, 2);
  assert.equal(r.net, -10);
  assert.deepEqual(r.buys, [{ t: 'AAA', ind: null, v: 30 }]);
  assert.deepEqual(r.sells, [{ t: 'BBB', ind: null, v: -40 }]);
});

test('foreignByStock: multi-session skips stocks older than 14 calendar days, keeps exactly 14', () => {
  const r = foreignByStock([
    F('NOW', fSeries([1, 2, 3, 4, 5], 20260420)),
    F('EDGE', fSeries([1, 1, 1, 1, 1], 20260406)), // exactly 14 days older -> kept
    F('OLD', fSeries([9, 9, 9, 9, 9], 20260405)), // 15 days older -> skipped
  ], { sessions: 5 });
  assert.equal(r.date, '2026-04-20');
  assert.equal(r.n, 2);
  assert.equal(r.net, 20);
  assert.deepEqual(r.buys.map((x) => x.t), ['NOW', 'EDGE']);
});

test('foreignByStock: missing fgn returns empty structure and non-finite values are skipped', () => {
  const empty = { date: null, n: 0, total: 2, net: null, buys: [], sells: [], buyCount: 0, sellCount: 0 };
  assert.deepEqual(foreignByStock([{ t: 'A' }, { t: 'B', fgn: [] }]), empty);
  assert.deepEqual(foreignByStock(null), { ...empty, total: 0 });
  const r = foreignByStock([
    F('BAD1', [[20260420, NaN]]),
    F('BAD2', [[20260420, Infinity]]),
    F('OK', [[20260420, 5]]),
  ]);
  assert.equal(r.n, 1);
  assert.equal(r.net, 5);
  assert.deepEqual(r.buys, [{ t: 'OK', ind: null, v: 5 }]);
});

test('foreignByStock: limit caps buys/sells while preserving buyCount and sellCount', () => {
  const r = foreignByStock([
    F('B1', [[20260420, 10]]),
    F('B2', [[20260420, 30]]),
    F('B3', [[20260420, 20]]),
    F('S1', [[20260420, -5]]),
    F('S2', [[20260420, -25]]),
    F('S3', [[20260420, -15]]),
  ], { limit: 2 });
  assert.equal(r.buyCount, 3);
  assert.equal(r.sellCount, 3);
  assert.deepEqual(r.buys.map((x) => x.t), ['B2', 'B3']);
  assert.deepEqual(r.sells.map((x) => x.t), ['S2', 'S3']);
  assert.equal(r.net, 15);
});

test('foreignByStock: ties sort alphabetically by ticker in both buys and sells', () => {
  const r = foreignByStock([
    F('VNM', [[20260420, 10]]),
    F('ACB', [[20260420, 10]]),
    F('FPT', [[20260420, 10]]),
    F('SSI', [[20260420, -8]]),
    F('BID', [[20260420, -8]]),
  ]);
  assert.deepEqual(r.buys.map((x) => x.t), ['ACB', 'FPT', 'VNM']);
  assert.deepEqual(r.sells.map((x) => x.t), ['BID', 'SSI']);
});

test('foreignByStock: valid session overrides latestYmd; invalid session falls back to max ymd', () => {
  const stocks = [
    F('A', [[20260418, 5]]),
    F('B', [[20260420, 10]]),
  ];
  const r = foreignByStock(stocks, { session: '2026-04-18' });
  assert.equal(r.date, '2026-04-18');
  assert.equal(r.n, 1);
  assert.deepEqual(r.buys.map((x) => x.t), ['A']);
  const fb = foreignByStock(stocks, { session: 'bad-date' });
  assert.equal(fb.date, '2026-04-20');
  assert.deepEqual(fb.buys.map((x) => x.t), ['B']);
});
test('foreignByStock: 60 sessions sums last 60 and skips shorter series', () => {
  const r = foreignByStock([
    F('LONG', fSeries(Array.from({ length: 65 }, (_, i) => (i < 5 ? 999 : 1))), 'Bank'),
    F('EXACT', fSeries(Array.from({ length: 60 }, () => -0.5)), 'Steel'),
    F('SHORT', fSeries(Array.from({ length: 59 }, () => 10)), 'Tech'),
  ], { sessions: 60 });
  assert.equal(r.date, '2026-04-20');
  assert.equal(r.n, 2);
  assert.equal(r.total, 3);
  assert.equal(r.net, 30);
  assert.deepEqual(r.buys, [{ t: 'LONG', ind: 'Bank', v: 60 }]);
  assert.deepEqual(r.sells, [{ t: 'EXACT', ind: 'Steel', v: -30 }]);
});

test('foreignByStock: when session is newer than max fgn date (intraday), falls back to maxYmd instead of empty', () => {
  const stocks = [
    F('A', [[20261229, 5], [20261230, 12]], 'Ngân hàng'),
    F('B', [[20261229, -2], [20261230, -8]], 'Thép'),
  ];
  const r = foreignByStock(stocks, { sessions: 1, session: '2026-12-31' });
  assert.equal(r.date, '2026-12-30');
  assert.equal(r.n, 2);
  assert.equal(r.net, 4);
  assert.deepEqual(r.buys.map((x) => x.t), ['A']);
  assert.deepEqual(r.sells.map((x) => x.t), ['B']);
});

test('backfillPeHistory: fills missed closed sessions using scaled mc, preserves existing entries, respects empty/upto/maxDays', () => {
  const vnindex = { date: ['2026-12-25', '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31'] };
  const stocks = [
    {
      t: 'AAA', ex: 'HOSE', mc: 1200e9, f: { yr: { profit: [100] } }, // latest close 12 -> mc/12 = 100B per unit
      d: { date: ['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31'], close: [10, 11, 10.5, 12] },
    },
    {
      t: 'BBB', ex: 'HNX', mc: 600e9, f: { yr: { profit: [50] } }, // latest close 20 -> mc/20 = 30B per unit
      d: { date: ['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31'], close: [20, 18, 21, 20] },
    },
    {
      t: 'UPC', ex: 'UPCOM', mc: 500e9, f: { yr: { profit: [10] } },
      d: { date: ['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31'], close: [10, 10, 10, 10] },
    },
  ];
  // Empty existing peHist -> does not invent past history
  assert.deepEqual(backfillPeHistory([], stocks, vnindex, { upto: '2026-12-30' }), []);

  // Existing has 2026-12-28 (v=9.99, n=2): should backfill 29 and 30, NOT 25 (before oldest), NOT 31 (> upto), NOT overwrite 28
  const existing = [{ s: '2026-12-28', v: 9.99, n: 2 }];
  const filled = backfillPeHistory(existing, stocks, vnindex, { upto: '2026-12-30', maxDays: 10 });
  assert.deepEqual(filled.map((p) => p.s), ['2026-12-28', '2026-12-29', '2026-12-30']);
  assert.equal(filled[0].v, 9.99);
  // 2026-12-29: AAA mc = 1100B, BBB mc = 540B -> total 1640B / 150B = 10.9333...
  assert.ok(Math.abs(filled[1].v - 1640 / 150) < 1e-9);
  assert.equal(filled[1].n, 2);
  // 2026-12-30: AAA mc = 1050B, BBB mc = 630B -> total 1680B / 150B = 11.2
  assert.ok(Math.abs(filled[2].v - 1680 / 150) < 1e-9);
  assert.equal(filled[2].n, 2);

  // maxDays=1 -> only fills the newest missed closed session (2026-12-30)
  const limited = backfillPeHistory(existing, stocks, vnindex, { upto: '2026-12-30', maxDays: 1 });
  assert.deepEqual(limited.map((p) => p.s), ['2026-12-28', '2026-12-30']);
});



