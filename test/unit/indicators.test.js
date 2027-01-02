import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  sma, ema, wma, vwma, maSeries, rsiWilder, crossedUp, crossedDown, crossedAboveLevel,
  highest, lowest, avgTradedValue, avgVolumeBefore,
  brokeHigh, brokeLow, allTimePrior, cmf, obv,
} from '../../src/indicators/indicators.js';

const load = (name) => {
  const { data } = JSON.parse(readFileSync(new URL(`../fixtures/${name}`, import.meta.url)));
  return {
    date: data.map((r) => r.tradingDate.slice(0, 10)),
    high: data.map((r) => r.high),
    low: data.map((r) => r.low),
    close: data.map((r) => r.close),
    volume: data.map((r) => r.volume),
  };
};
const near = (actual, expected, msg) =>
  assert.ok(Math.abs(actual - expected) <= 0.01, `${msg}: ${actual} vs ${expected}`);

const fpt = load('candles-FPT-D.json');
const vcb = load('candles-VCB-D.json');
const hpg = load('candles-HPG-D.json');

test('sma basic', () => {
  assert.deepEqual(sma([1, 2, 3, 4, 5], 3), [null, null, 2, 3, 4]);
});

test('rsiWilder textbook', () => {
  const closes = [44.34, 44.09, 44.15, 43.61, 44.33, 44.83, 45.10, 45.42, 45.84, 46.08,
    45.89, 46.03, 45.61, 46.28, 46.28, 46.00, 46.03, 46.41, 46.22, 45.64];
  const r = rsiWilder(closes);
  assert.equal(r[13], null);
  const exp = [70.46, 66.25, 66.48, 69.35, 66.29, 57.92];
  r.slice(14).forEach((v, i) => near(v, exp[i], `rsi[${14 + i}]`));
});

test('rsiWilder flat loss gives 100', () => {
  const r = rsiWilder(Array.from({ length: 20 }, (_, i) => i + 1));
  assert.equal(r[14], 100);
});

test('rsiWilder flat series gives 50', () => {
  const r = rsiWilder(Array.from({ length: 20 }, () => 10));
  assert.equal(r[14], 50);
  assert.equal(r[19], 50);
});

test('FPT indicators', () => {
  assert.equal(fpt.date[248], '2026-12-14');
  assert.equal(fpt.date[249], '2026-12-15');
  const c = fpt.close;
  near(sma(c, 20)[248], 46233.05, 'sma20');
  near(sma(c, 50)[248], 50829.96, 'sma50');
  near(sma(c, 150)[248], 59100.36, 'sma150');
  near(sma(c, 200)[248], 61148.21, 'sma200');
  const rsi = rsiWilder(c);
  near(rsi[248], 48.29, 'rsi 248');
  near(rsi[249], 52.57, 'rsi 249');
  near(sma(c, 50)[249], 50592.82, 'sma50 249');
  near(sma(c, 200)[249], 60984.29, 'sma200 249');
});

test('VCB and HPG indicators at 248', () => {
  near(sma(vcb.close, 50)[248], 53328.0, 'vcb sma50');
  near(sma(vcb.close, 200)[248], 57991.47, 'vcb sma200');
  near(rsiWilder(vcb.close)[248], 32.88, 'vcb rsi');
  near(sma(hpg.close, 50)[248], 20603.0, 'hpg sma50');
  near(sma(hpg.close, 150)[248], 21808.23, 'hpg sma150');
  near(rsiWilder(hpg.close)[248], 41.42, 'hpg rsi');
});

test('FPT range and averages', () => {
  assert.equal(highest(fpt.high, 250), 95282);
  assert.equal(lowest(fpt.low, 250), 43059);
  near(avgTradedValue(fpt.close, fpt.volume, 20) / 1e9, 618.306, 'gtgd');
  near(fpt.volume[249] / avgVolumeBefore(fpt.volume, 20), 0.839, 'vol ratio');
});

test('HPG cross above SMA50', () => {
  const i = hpg.date.indexOf('2026-11-10');
  assert.ok(i > 0);
  const s50 = sma(hpg.close, 50);
  assert.equal(crossedUp(hpg.close.slice(0, i + 1), s50.slice(0, i + 1), 1), true);
  assert.equal(crossedUp(hpg.close, s50, 3), false);
});

test('cross helpers and edge cases', () => {
  assert.equal(crossedDown([3, 1], [2, 2], 1), true);
  assert.equal(crossedUp([3, 1], [2, 2], 1), false);
  assert.equal(crossedAboveLevel([25, 31], 30, 1), true);
  assert.equal(crossedAboveLevel([31, 32], 30, 1), false);
  assert.equal(crossedUp([null, 3], [2, 2], 1), false);
  assert.equal(highest([1, 2], 3), null);
  assert.equal(lowest([1, 2], 3), null);
  assert.equal(avgVolumeBefore([1, 2, 3], 20), null);
  assert.equal(avgTradedValue([1], [1], 20), null);
  assert.deepEqual(sma([1, 2], 3), [null, null]);
});

test('avgVolumeBefore with variable n uses only the n bars before the last', () => {
  assert.equal(avgVolumeBefore([100, 100, 2, 4, 999], 2), 3);
  assert.equal(avgVolumeBefore([1, 2], 2), null);
});

test('brokeHigh: k=1, k=3 held, k=3 fallen back', () => {
  const H = [10, 10, 10, 10, 10, 10, 10];
  assert.deepEqual(brokeHigh([9, 9, 9, 9, 9, 9, 11], H, 3, 1), { level: 10 });
  assert.equal(brokeHigh([9, 9, 9, 9, 9, 9, 9], H, 3, 1), null);
  // broke at t-2 (close 11 > 10), still above 10 at t
  assert.deepEqual(brokeHigh([9, 9, 9, 9, 11, 11, 10.5], [10, 10, 10, 10, 10, 10, 10], 3, 3), { level: 10 });
  // broke at t-2 then fell back below the level
  assert.equal(brokeHigh([9, 9, 9, 9, 11, 9.5, 9.8], [10, 10, 10, 10, 10, 10, 10], 3, 3), null);
  assert.equal(brokeHigh([9, 9], [10, 10], 3, 1), null);
});

test('brokeLow is symmetric', () => {
  const L = [10, 10, 10, 10, 10, 10, 10];
  assert.deepEqual(brokeLow([11, 11, 11, 11, 9, 9, 9.5], L, 3, 3), { level: 10 });
  assert.equal(brokeLow([11, 11, 11, 11, 9, 10.5, 10.2], L, 3, 3), null);
});

test('allTimePrior combines earlier months and same-month daily bars before the last', () => {
  const m = { date: ['2026-09-01', '2026-10-01', '2026-11-01'], high: [100, 120, 150], low: [50, 40, 30] };
  const d = { date: ['2026-10-30', '2026-11-03', '2026-11-04', '2026-11-05'], high: [999, 130, 140, 145], low: [1, 35, 33, 34] };
  assert.equal(allTimePrior(m, d, 'high'), 140);
  assert.equal(allTimePrior(m, d, 'low'), 33);
  const first = { date: ['2026-10-30', '2026-11-03'], high: [999, 145], low: [1, 34] };
  assert.equal(allTimePrior(m, first, 'high'), 120);
  assert.equal(allTimePrior(m, first, 'low'), 40);
  assert.equal(allTimePrior({ date: ['2026-11-01'], high: [1], low: [1] }, d, 'high'), null);
  assert.equal(allTimePrior(null, d, 'high'), null);
});

test('allTimePrior: stale monthly series (new month not yet published)', () => {
  const m = { date: ['2026-11-01', '2026-12-01'], high: [100, 150], low: [50, 40] };
  const d = { date: ['2026-12-30', '2027-01-04'], high: [10, 10], low: [1, 1] };
  assert.equal(allTimePrior(m, d, 'high'), 150);
});

test('brokeHigh: held level is the one at s, not recomputed at t', () => {
  const H = [10, 10, 10, 10, 11.5, 10];
  assert.deepEqual(brokeHigh([9, 9, 9, 9, 11, 10.5], H, 3, 2), { level: 10 });
  assert.equal(brokeHigh([9, 9, 9, 9, 11, 9.9], H, 3, 2), null);
});

test('brokeHigh: non-finite input and no qualifying bar is missing', () => {
  const H = [10, 10, 10, 10, 10];
  assert.deepEqual(brokeHigh([9, 9, 9, 9, NaN], H, 3, 1), { missing: true });
  assert.deepEqual(brokeHigh([9, 9, 9, 9, 11], [10, NaN, 10, 10, 10], 3, 1), { missing: true });
  assert.deepEqual(brokeHigh([9, 9, 9, 9, 11], [10, 10, 10, 10, 10], 3, 1), { level: 10 });
});

test('avgTradedValue / avgVolumeBefore are null when any volume in the window is not finite', () => {
  const close = Array(30).fill(10);
  const vol = Array(30).fill(100);
  assert.equal(avgTradedValue(close, vol, 20), 1000);
  assert.equal(avgVolumeBefore(vol, 20), 100);
  for (const bad of [null, NaN, undefined]) {
    const v = vol.slice(); v[15] = bad;
    assert.equal(avgTradedValue(close, v, 20), null, `tv ${String(bad)}`);
    assert.equal(avgVolumeBefore(v, 20), null, `av ${String(bad)}`);
  }
  const v = vol.slice(); v[5] = null; // outside both windows
  assert.equal(avgTradedValue(close, v, 20), 1000);
  assert.equal(avgVolumeBefore(v, 20), 100);
  const last = vol.slice(); last[29] = null; // the last bar is not part of avgVolumeBefore
  assert.equal(avgTradedValue(close, last, 20), null);
  assert.equal(avgVolumeBefore(last, 20), 100);
});

const closeArr = (actual, expected) => {
  assert.equal(actual.length, expected.length);
  expected.forEach((e, i) => {
    if (e === null) assert.equal(actual[i], null, `index ${i}`);
    else assert.ok(actual[i] !== null && Math.abs(actual[i] - e) < 1e-9, `index ${i}: ${actual[i]} vs ${e}`);
  });
};

test('ema seeds with SMA then smooths with alpha 2/(n+1)', () => {
  closeArr(ema([1, 2, 3, 4, 5], 3), [null, null, 2, 3, 4]);
});

test('ema turns null from a bad bar onwards', () => {
  closeArr(ema([1, 2, NaN, 4, 5, 6], 2), [null, 1.5, null, null, null, null]);
});

test('ema is all null when the seed holds a bad bar or data is short', () => {
  closeArr(ema([1, NaN, 3, 4], 3), [null, null, null, null]);
  closeArr(ema([1, 2], 3), [null, null]);
});

test('wma weights linearly, newest heaviest', () => {
  closeArr(wma([1, 2, 3, 4], 3), [null, null, (1 + 4 + 9) / 6, (2 + 6 + 12) / 6]);
});

test('wma nulls only windows containing a bad bar', () => {
  closeArr(wma([1, null, 3, 4], 2), [null, null, null, (3 + 8) / 3]);
});

test('vwma weights by volume; zero volume is unknown', () => {
  closeArr(vwma([10, 20, 30], [1, 1, 2], 2), [null, 15, (20 + 60) / 3]);
  assert.equal(vwma([10, 20], [0, 0], 2)[1], null);
});

test('maSeries picks the function by kind', () => {
  const s = { close: [10, 20, 30, 25, 15], volume: [1, 1, 2, 3, 1] };
  assert.deepEqual(maSeries('sma', s, 3), sma(s.close, 3));
  closeArr(maSeries('ema', s, 3), ema(s.close, 3));
  closeArr(maSeries('wma', s, 3), wma(s.close, 3));
  closeArr(maSeries('vwma', s, 2), vwma(s.close, s.volume, 2));
  assert.throws(() => maSeries('bogus', s, 2));
});

test('cmf: +1 khi dong cua o dinh, -1 khi dong cua o day, 0 khi high === low, null khi volume = 0', () => {
  const h = [12, 12, 12];
  const l = [10, 10, 10];
  const cTop = [12, 12, 12];
  const cBot = [10, 10, 10];
  const v = [100, 200, 300];
  closeArr(cmf(h, l, cTop, v, 2), [null, 1, 1]);
  closeArr(cmf(h, l, cBot, v, 2), [null, -1, -1]);
  closeArr(cmf([10, 10], [10, 10], [10, 10], [100, 100], 2), [null, 0]);
  assert.equal(cmf(h, l, cTop, [0, 0, 0], 2)[2], null);
});

test('obv: cong KL khi gia tang, tru KL khi gia giam, giu nguyen khi di ngang', () => {
  assert.deepEqual(obv([10, 11, 11, 9, 12], [100, 200, 150, 300, 400]), [0, 200, 200, -100, 300]);
  assert.deepEqual(obv([], []), []);
});

