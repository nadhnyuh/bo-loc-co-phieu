// Package B (23/12): peak profit, steady non-core profit, risk flags, new capital, debt-free interest cover, floor loss. Fake data only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { riskFlags, peakRatio, steadyProfit, MAX_FLAGS } from '../../src/dash/flags.js';
import { scoreTicker } from '../../src/dash/score.js';
import { floorLoss } from '../../src/dash/portfolio.js';
import { computeFund } from '../../src/shared/fund.js';
import { evalCondition } from '../../src/screener/evaluate.js';

const ids = (f) => riskFlags({ t: 'AAA', f }).map((x) => x.id);
const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} vs ${b}`);
// 5 years whose newest is `x` times their average
const peak = (x) => { const rest = (5 - x) / 4 * 100; return { profit: [x * 100, rest, rest, rest, rest] }; };
const CALM = { profit: [110, 100, 100, 95, 95] };
const co = (o = {}) => ({ indId: '9500', cfo: 10, coreShare: 90, newCap: 0, yr: CALM, ...o });

test('peak ratio: last 12 months over the 5-year average; null when a year is missing or there is no average profit', () => {
  near(peakRatio({ yr: peak(1.99) }), 1.99);
  near(peakRatio({ yr: { profit: [100, 100, 100, 100, 100] } }), 1);
  for (const yr of [undefined, null, {}, { profit: null }, { profit: [9, 1, 1, 1] }, { profit: [9, 1, null, 1, 1] }, { profit: [1, -9, 1, 1, 1] }, { profit: [0, 0, 0, 0, 0] }]) assert.equal(peakRatio({ yr }), null);
  assert.equal(peakRatio(null), null);
});

test('steady profit: 5 profitable years, the worst at least 60% of the average', () => {
  const yr = (low) => ({ yr: { profit: [(500 - low) / 4, (500 - low) / 4, (500 - low) / 4, (500 - low) / 4, low] } }); // average 100
  assert.deepEqual([59, 60, 61].map((v) => steadyProfit(yr(v))), [false, true, true]);
  assert.equal(steadyProfit({ yr: { profit: [100, 100, 100, 100] } }), false);
  assert.equal(steadyProfit({ yr: { profit: [100, 100, 100, 100, null] } }), false);
  assert.equal(steadyProfit({}), false);
  assert.equal(steadyProfit({ yr: peak(1.99) }), true);
  assert.equal(steadyProfit({ yr: peak(2) }), false); // at a peak is not steady
});

test('flags: each mark just below, at and above', () => {
  assert.deepEqual(ids(co()), []);
  assert.deepEqual([0.01, 0, -0.01].map((cfo) => ids(co({ cfo }))), [[], [], ['cash']]);
  assert.deepEqual([1.99, 2, 2.01].map((x) => ids(co({ yr: peak(x) }))), [[], ['peak'], ['peak']]);
  assert.deepEqual([9.99, 10, 10.01].map((newCap) => ids(co({ newCap }))), [[], ['capital'], ['capital']]);
  assert.deepEqual([50.01, 50, 49.99].map((coreShare) => ids(co({ coreShare }))), [[], [], ['core']]);
});

test('flags: fixed order; missing data raises none; banks and brokers only get the flags that fit them', () => {
  const all = { cfo: -5, coreShare: 10, newCap: 40, yr: peak(3) };
  assert.deepEqual(ids(co(all)), ['cash', 'peak', 'capital', 'core']);
  assert.equal(MAX_FLAGS, 2);
  assert.deepEqual(ids(co({ ...all, indId: '8300' })), ['peak', 'capital']);
  assert.deepEqual(ids(co({ ...all, indId: '8700' })), ['peak', 'capital']);
  assert.deepEqual(ids({ indId: '9500', cfo: null, coreShare: null, newCap: null, yr: { profit: [900, null, 1, 1, 1] } }), []);
  for (const s of [null, undefined, {}, { t: 'AAA', f: null }, { t: 'AAA', f: {} }]) assert.deepEqual(riskFlags(s), []);
  for (const x of riskFlags({ f: co({ ...all, coreShare: -3 }) })) assert.ok(x.label && x.text && !/NaN|undefined|null|Infinity/.test(x.text));
});

// ---- new capital ----
const quarters = (n, fn) => Array.from({ length: n }, (_, i) => { const k = 2026 * 4 + 2 - i; return { year: Math.floor(k / 4), quarter: (k % 4) + 1, ...fn(i) }; });
const newCap = (now, then, eps, n = 8) => computeFund({ ratio: { ticker: 'AAA', priceToEarning: 10 }, fin: quarters(n, (i) => ({ bookValuePerShare: i < 4 ? now : then, earningPerShare: eps })) }, 1_800_000_000_000).newCap;

test('new capital: growth of the book value beyond the profit kept, in % of the equity a year ago', () => {
  assert.equal(newCap(13000, 10000, 2000), 10);
  assert.equal(newCap(12990, 10000, 2000), 9.9);
  assert.equal(newCap(12000, 10000, 2000), 0);
  assert.equal(newCap(11000, 10000, 2000), -10); // a cash dividend
  assert.equal(newCap(13000, 10000, 2000, 4), null);
  assert.equal(newCap(13000, 0, 2000), null);
  assert.equal(newCap(13000, -500, 2000), null);
  assert.equal(newCap(13000, 10000, null), null);
  assert.equal(computeFund({}, 1_800_000_000_000).newCap, null);
});

// ---- interest cover without debt ----
test('interest cover: no figure and almost no debt passes a minimum; more or unknown debt stays missing data', () => {
  const run = (f, o = {}) => evalCondition({ id: 'x', on: true, type: 'fund', metric: 'ebitInt', min: 3, max: null, ...o }, { t: 'AAA', f, d: { date: [], close: [] } }, {}, { withValue: true });
  for (const debtEq of [0, 0.05]) { const r = run({ ebitInt: null, debtEq }); assert.deepEqual([r.pass, r.missing], [true, false], `debt ${debtEq}`); }
  for (const debtEq of [0.051, 1, null, undefined, -0.1]) { const r = run({ ebitInt: null, debtEq }); assert.deepEqual([r.pass, r.missing], [false, true], `debt ${debtEq}`); }
  assert.equal(run({ ebitInt: 2.9, debtEq: 0 }).pass, false); // a real figure always decides
  assert.equal(run({ ebitInt: 3, debtEq: 2 }).pass, true);
  assert.equal(run({ ebitInt: null, debtEq: 0 }, { max: 9 }).pass, false);
  assert.equal(run({ roe: null, debtEq: 0 }, { metric: 'roe' }).pass, false);
});

// ---- stuck at the floor ----
test('floor loss: 3 sessions at the limit of the exchange, fees included; unknown exchange reads 7% and says so', () => {
  const none = { feePct: 0, sellPct: 0 };
  const at = (ex, fees = none) => floorLoss({ qty: 1000, entry: 100000, ex, fees });
  near(at('HOSE').loss, 1e8 * (1 - 0.93 ** 3), 1e-3);
  near(at('HNX').loss, 1e8 * (1 - 0.9 ** 3), 1e-3);
  near(at('UPCOM').loss, 1e8 * (1 - 0.85 ** 3), 1e-3);
  assert.deepEqual(['HOSE', 'HNX', 'UPCOM', 'upcom'].map((x) => [at(x).band, at(x).known]), [[7, true], [10, true], [15, true], [15, true]]);
  for (const x of [null, undefined, '', 'XYZ', 'constructor']) assert.deepEqual([at(x).band, at(x).known], [7, false]);
  near(at('HOSE', { feePct: 0.1, sellPct: 0.2 }).loss, 1e8 * 1.001 - 1e8 * 0.93 ** 3 * 0.998, 1e-3);
  assert.equal(floorLoss({ qty: 0, entry: 1, fees: none }), null);
  assert.equal(floorLoss({ qty: 1, entry: null, fees: none }), null);
  assert.equal(floorLoss({ qty: 1, entry: 1, fees: { feePct: 'x' } }), null);
});

// ---- the score ----
const FIRM = {
  indId: '9500', pe: 10, pb: 1.2, evEbitda: 6, peg: 0.7, roe: 20, netMargin: 15, debtEq: 0.4, de: 0.8, cfoProfit: 1.1, cfo: 440, netProfit: 400, coreShare: 100, corePe: 10, growth5y: 14,
  gq: { profit: [18, 12, 9, 3, 5, 5, 5, 5] }, cagr: { eps: [10, 12, 14, null, null], profit: [10, 12, 15, null, null] }, yr: CALM,
};
const flat = { date: Array.from({ length: 260 }, (_, i) => new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10)) };
for (const k of ['open', 'high', 'low', 'close']) flat[k] = flat.date.map(() => 10000);
flat.volume = flat.date.map(() => 1e6);
const st = (t, o = {}) => ({ t, ex: 'HOSE', d: flat, f: { ...FIRM, ...o } });
const score = (o) => {
  const s = st('AAA', o);
  return scoreTicker({ stock: s, dataset: { session: { date: flat.date.at(-1), closed: true }, market: { vnindex: flat }, stocks: [s, ...['P1', 'P2', 'P3', 'P4'].map((t) => st(t, { pe: 14, pb: 2, evEbitda: 9, netMargin: 10 }))] } });
};
const line = (part, re) => part.reasons.find((r) => re.test(r.text))?.text ?? '';
const all = (part) => [...part.reasons.map((r) => r.text)].join('\n');

test('score: from twice the 5-year average, P/E and PEG are read on the average profit', () => {
  const [below, at, above] = [1.99, 2, 2.5].map((x) => score({ yr: peak(x) }).valuation);
  assert.match(line(below, /^P\/E/), /^P\/E 10,0/);
  assert.doesNotMatch(line(below, /^P\/E/), /bình quân/);
  assert.match(line(at, /^P\/E/), /P\/E 10,0 nhưng tính theo lãi bình quân 5 năm là 20,0/);
  assert.match(line(above, /^P\/E/), /là 25,0/);
  assert.match(line(at, /^PEG/), /tính theo lãi bình quân 5 năm là 1,40/);
  assert.ok(at.score < below.score && above.score <= at.score);
});

test('score: peak and non-core profit together use the larger factor, not the product', () => {
  const v = (corePe) => line(score({ yr: peak(2.5), corePe, coreShare: 60 }).valuation, /^P\/E/);
  assert.match(v(20), /bình quân 5 năm là 25,0/); // core x2, peak x2.5
  assert.match(v(40), /riêng kinh doanh chính là 40,0/); // core x4
});

test('score: steady profit from outside the core business keeps the plain P/E and drops the cap of 5', () => {
  const o = { corePe: 40, coreShare: 25 };
  const steady = score({ ...o, yr: CALM });
  const uneven = score({ ...o, yr: { profit: [110, 100, 100, 95, 20] } });
  assert.doesNotMatch(line(steady.valuation, /^P\/E/), /kinh doanh chính/);
  assert.match(line(uneven.valuation, /^P\/E/), /riêng kinh doanh chính là 40,0/);
  assert.ok(steady.valuation.score > uneven.valuation.score);
  assert.equal(uneven.quality.score, 5);
  assert.ok(steady.quality.score > 5);
  assert.match(all(steady.valuation), /TCBS không tách lãi từ công ty liên kết/);
  assert.match(all(steady.quality), /suy đoán/);
  const full = score({ yr: CALM });
  assert.ok(steady.quality.score < full.quality.score, 'the core share itself is still scored');
});

test('score: without 5 known years nothing is forgiven', () => {
  const r = score({ corePe: 40, coreShare: 25, yr: { profit: [110, 100, 100, 95, null] } });
  assert.match(line(r.valuation, /^P\/E/), /riêng kinh doanh chính/);
  assert.equal(r.quality.score, 5);
});
