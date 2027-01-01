import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evalCondition } from '../../src/screener/evaluate.js';

const makeCandles = (dates, close = 10000, volume = 500000) => ({
  date: dates,
  open: dates.map(() => close),
  high: dates.map(() => close),
  low: dates.map(() => close),
  close: dates.map(() => close),
  volume: dates.map(() => volume),
});

const cond = (c) => ({ id: 'x', on: true, type: 'foreignPct', n: 5, op: '>=', value: 0, ...c });

test('B3: foreignPct truncates stock.d when foreign series ends earlier than candles', () => {
  // Candles up to 5 days, but fgn only has 5 days ending at day 3.
  const dates = ['2026-03-01', '2026-03-02', '2026-03-03', '2026-03-04', '2026-03-05'];
  const d = makeCandles(dates, 10000, 100000); // traded value per day = 1 tỷ
  // fgn ending at 2026-03-03 (3 days total in fgn window n=3 or n=5)
  // If not truncated, n=5 would use d from 03-01 to 03-05 (5 days, avg TV 1 tỷ).
  // With truncation to 2026-03-03, n=3 uses d from 03-01 to 03-03 (3 days).
  const fgn = [
    [20260301, 0.1],
    [20260302, 0.1],
    [20260303, 0.1],
  ];
  const stock = { t: 'TEST', ex: 'HOSE', d, fgn };
  const res = evalCondition(cond({ n: 3 }), stock, {}, { withValue: true });
  assert.equal(res.missing, false);
  assert.equal(res.pass, true);
  // Net sum = 0.3, avg traded value for 3 days = 1 tỷ -> 0.3 / (1 * 3) * 100 = 10%
  assert.ok(Math.abs(res.value - 10) < 1e-6, `value was ${res.value}`);
});

test('B3: fgn date formats (number YYYYMMDD vs string YYYY-MM-DD)', () => {
  const dates = ['2026-03-01', '2026-03-02', '2026-03-03'];
  const d = makeCandles(dates, 10000, 100000);
  const fgnStr = [
    ['2026-03-01', 0.1],
    ['2026-03-02', 0.1],
    ['2026-03-03', 0.1],
  ];
  const stock = { t: 'TEST', ex: 'HOSE', d, fgn: fgnStr };
  const res = evalCondition(cond({ n: 3 }), stock, {}, { withValue: true });
  assert.equal(res.missing, false);
  assert.equal(res.pass, true);
});

test('B3: edge cases - empty fgn, fgn older than all d, insufficient bars after cut', () => {
  const dates = ['2026-03-01', '2026-03-02', '2026-03-03'];
  const d = makeCandles(dates, 10000, 100000);

  // 1. empty fgn
  assert.equal(evalCondition(cond({ n: 3 }), { t: 'TEST', ex: 'HOSE', d, fgn: [] }).missing, true);
  assert.equal(evalCondition(cond({ n: 3 }), { t: 'TEST', ex: 'HOSE', d, fgn: null }).missing, true);

  // 2. fgn older than all d (fgn ends before d starts)
  const oldFgn = [[20251231, 0.1]];
  assert.equal(evalCondition(cond({ n: 1 }), { t: 'TEST', ex: 'HOSE', d, fgn: oldFgn }).missing, true);

  // 3. cut leaves fewer bars than n
  const shortFgn = [[20260301, 0.1]];
  assert.equal(evalCondition(cond({ n: 3 }), { t: 'TEST', ex: 'HOSE', d, fgn: shortFgn }).missing, true);
});
