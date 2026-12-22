// Market-wide numbers of the "Ngành" tab. All data is made up.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { marketPe, breadthMa } from '../../src/dash/market.js';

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
