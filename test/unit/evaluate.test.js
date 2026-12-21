import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { toSeries } from '../../src/data/parse.js';
import { sma, ema, wma, vwma, rsiWilder } from '../../src/indicators/indicators.js';
import { PRESETS, DEFAULT_BASE } from '../../src/screener/model.js';
import { evalCondition, screen, inScope, maCondOf, rsnContext } from '../../src/screener/evaluate.js';

const fx = (n) => JSON.parse(readFileSync(new URL(`../fixtures/${n}`, import.meta.url), 'utf8'));
const FPT = toSeries(fx('candles-FPT-D.json'));
const FPTW = toSeries(fx('candles-FPT-W.json'));
const VCB = toSeries(fx('candles-VCB-D.json'));
const HPG = toSeries(fx('candles-HPG-D.json'));

const cut = (s, date) => {
  const n = s.date.indexOf(date) + 1;
  assert.ok(n > 0, `date ${date} not in series`);
  return Object.fromEntries(Object.entries(s).map(([k, v]) => [k, v.slice(0, n)]));
};
const stock = (t, d, avgrs = 50, extra = {}) => ({ t, ex: 'HOSE', avgrs, d, w: null, ...extra });
const cond = (c) => ({ id: 'x', on: true, ...c });
const BASE = { exchanges: ['HOSE'], minValueBn: 1 };
const tickers = (r) => r.rows.map((x) => x.t);

const above50 = cond({ type: 'priceMa', op: 'above', n: 50, unit: 'D', k: 3 });

test('cut at 2026-12-14: above MA50 fails for all, rsi 0-35 passes only VCB', () => {
  const set = [stock('FPT', cut(FPT, '2026-12-14'), 30.2), stock('VCB', cut(VCB, '2026-12-14'), 10),
    stock('HPG', cut(HPG, '2026-12-14'), 50)];
  const ds = { stocks: set };
  assert.deepEqual(tickers(screen(ds, [above50], BASE)), []);
  assert.deepEqual(tickers(screen(ds, [cond({ type: 'rsiRange', min: 0, max: 35 })], BASE)), ['VCB']);
  const oversold = PRESETS.find((p) => p.id === 'rsiOversold').conditions;
  assert.equal(screen(ds, oversold, BASE).rows.length, 0);
});

test('crossUp MA50 on HPG: k=1 at 2026-11-10 passes, k=3 on full series fails', () => {
  const up = (k) => cond({ type: 'priceMa', op: 'crossUp', n: 50, unit: 'D', k });
  assert.equal(evalCondition(up(1), stock('HPG', cut(HPG, '2026-11-10'))).pass, true);
  assert.equal(evalCondition(up(3), stock('HPG', HPG)).pass, false);
});

test('volSpike on FPT full', () => {
  const vs = (mult) => evalCondition(cond({ type: 'volSpike', mult }), stock('FPT', FPT));
  assert.deepEqual(vs(1.5), { pass: false, missing: false });
  assert.deepEqual(vs(0.8), { pass: true, missing: false });
});

test('row fields for FPT full', () => {
  const [row] = screen({ stocks: [stock('FPT', FPT, 30.2)] }, [], BASE).rows;
  const n = FPT.close.length;
  assert.equal(row.t, 'FPT');
  assert.equal(row.ex, 'HOSE');
  assert.equal(row.price, 48650);
  assert.ok(Math.abs(row.tb20Bn - 618.306) < 0.01, `tb20Bn ${row.tb20Bn}`);
  assert.ok(Math.abs(row.rsi - 52.57) < 0.01, `rsi ${row.rsi}`);
  assert.equal(row.maLabel, 'MA50');
  assert.equal(row.rs, 30.2);
  assert.ok(Math.abs(row.chgPct - (48650 / FPT.close[n - 2] - 1) * 100) < 1e-9);
  assert.ok(Number.isFinite(row.maPct));
});

test('maLabel follows the first enabled priceMa condition', () => {
  const off = cond({ id: 'off', on: false, type: 'priceMa', op: 'above', n: 20, unit: 'D', k: 3 });
  const rsi = cond({ type: 'rsiRange', min: 0, max: 100 });
  const ma150 = cond({ type: 'priceMa', op: 'below', n: 150, unit: 'D', k: 3 });
  const ds = { stocks: [stock('FPT', FPT)] };
  const [row] = screen(ds, [off, rsi, ma150], BASE).rows;
  assert.equal(row.maLabel, 'MA150');
  const expected = (FPT.close.at(-1) / (FPT.close.slice(-150).reduce((a, b) => a + b, 0) / 150) - 1) * 100;
  assert.ok(Math.abs(row.maPct - expected) < 1e-9);
});

test('weekly MA label is MA30 tuần and uses stock.w', () => {
  const st = stock('FPT', FPT, 30, { w: FPTW });
  const run = (op) => screen({ stocks: [st] },
    [cond({ type: 'priceMa', op, n: 30, unit: 'W', k: 3 })], BASE).rows;
  const [row] = [...run('above'), ...run('below')]; // exactly one of the two passes
  assert.equal(row.maLabel, 'MA30 tuần');
  const expected = (FPT.close.at(-1) / (FPTW.close.slice(-30).reduce((a, b) => a + b, 0) / 30) - 1) * 100;
  assert.ok(Math.abs(row.maPct - expected) < 1e-9);
});

test('unit W with null w is missing', () => {
  const c = cond({ type: 'priceMa', op: 'above', n: 30, unit: 'W', k: 3 });
  assert.deepEqual(evalCondition(c, stock('FPT', FPT)), { pass: false, missing: true });
  const r = screen({ stocks: [stock('FPT', FPT)] }, [c], BASE);
  assert.equal(r.rows.length, 0);
  assert.equal(r.missing, 0);
  assert.equal(r.notLoaded, 1); // weekly series not loaded yet
});

test('base filter minValueBn 700 excludes FPT', () => {
  const ds = { stocks: [stock('FPT', FPT)] };
  assert.equal(screen(ds, [], { ...BASE, minValueBn: 700 }).rows.length, 0);
  assert.equal(screen(ds, [], { ...BASE, minValueBn: 600 }).rows.length, 1);
});

test('base filter by exchange', () => {
  const ds = { stocks: [stock('FPT', FPT), stock('VCB', VCB, 10, { ex: 'HNX' })] };
  assert.deepEqual(tickers(screen(ds, [], BASE)), ['FPT']);
});

test('short series is missing not crash', () => {
  const short = Object.fromEntries(Object.entries(FPT).map(([k, v]) => [k, v.slice(-10)]));
  const r = screen({ stocks: [stock('NEW', short), stock('NIL', null), stock('FPT', FPT)] }, [above50], BASE);
  assert.deepEqual(tickers(r), []);
  assert.equal(r.missing, 1);
  assert.equal(r.notLoaded, 1);
});

test('series shorter than barsNeeded is missing, not fail', () => {
  const s = cut(FPT, FPT.date[60]); // 61 bars: enough for base, not for MA150
  const c = cond({ type: 'priceMa', op: 'above', n: 150, unit: 'D', k: 3 });
  assert.deepEqual(evalCondition(c, stock('X', s)), { pass: false, missing: true });
  const r = screen({ stocks: [stock('X', s)] }, [c], { ...BASE, minValueBn: 0 });
  assert.equal(r.missing, 1);
  assert.equal(r.rows.length, 0);
});

test('missing plus a real fail is a plain fail; missing plus pass is not a row', () => {
  const s = cut(FPT, FPT.date[60]);
  const miss = cond({ type: 'priceMa', op: 'above', n: 150, unit: 'D', k: 3 });
  const fail = cond({ type: 'rs', min: 99 });
  const ok = cond({ type: 'rs', min: 1 });
  const ds = { stocks: [stock('X', s)] };
  const b = { ...BASE, minValueBn: 0 };
  assert.equal(screen(ds, [miss, fail], b).missing, 0);
  assert.equal(screen(ds, [miss, ok], b).missing, 1);
  assert.equal(screen(ds, [fail, miss], b).missing, 0);
});

test('rs condition', () => {
  const rs = cond({ type: 'rs', min: 30 });
  assert.deepEqual(evalCondition(rs, stock('A', FPT, 30)), { pass: true, missing: false });
  assert.deepEqual(evalCondition(rs, stock('A', FPT, 29.9)), { pass: false, missing: false });
  assert.deepEqual(evalCondition(rs, stock('A', FPT, null)), { pass: false, missing: true });
  assert.deepEqual(evalCondition(rs, stock('A', FPT, NaN)), { pass: false, missing: true });
});

test('null MA at last bar is missing, not fail', () => {
  const s = { ...FPT, close: FPT.close.slice() };
  // series long enough for barsNeeded but a non-finite close poisons the MA
  s.close[s.close.length - 1] = NaN;
  const r = evalCondition(above50, stock('X', s));
  assert.deepEqual(r, { pass: false, missing: true });
});

test('disabled condition ignored; invalid condition listed and skipped', () => {
  const off = { ...above50, id: 'off', on: false };
  const bad = cond({ id: 'bad', type: 'priceMa', op: 'above', n: 0, unit: 'D', k: 3 });
  const r = screen({ stocks: [stock('FPT', FPT)] }, [off, bad], BASE);
  assert.equal(r.rows.length, 0); // an invalid enabled condition blocks the result
  assert.equal(r.invalid.length, 1);
  assert.equal(r.invalid[0].id, 'bad');
  assert.equal(typeof r.invalid[0].msg, 'string');
});

test('row order follows dataset order', () => {
  const ds = { stocks: [stock('VCB', VCB), stock('FPT', FPT), stock('HPG', HPG)] };
  assert.deepEqual(tickers(screen(ds, [], BASE)), ['VCB', 'FPT', 'HPG']);
});

test('performance: 400 stocks x Minervini, second run < 200 ms', () => {
  const src = [['FPT', FPT], ['VCB', VCB], ['HPG', HPG]];
  const stocks = [];
  for (let i = 0; i < 400; i++) {
    const [t, s] = src[i % 3];
    const d = { ...s, date: s.date.slice(), open: s.open?.slice(), high: s.high.slice(), low: s.low.slice(), close: s.close.slice(), volume: s.volume.slice() };
    stocks.push(stock(t, d, 80));
  }
  const conds = PRESETS.find((p) => p.id === 'minervini').conditions;
  const first = screen({ stocks }, conds, DEFAULT_BASE);
  const t0 = performance.now();
  const r = screen({ stocks }, conds, DEFAULT_BASE);
  const ms = performance.now() - t0;
  assert.deepEqual(r.rows, first.rows);
  assert.equal(r.missing, first.missing);
  assert.ok(ms < 200, `second screen took ${ms.toFixed(1)} ms`);
});

// ---- fix wave ----------------------------------------------------------
const synth = (closes, volume = 1e7) => ({
  date: closes.map((_, i) => `d${i}`),
  open: closes.slice(),
  high: closes.map((c) => c * 1.01),
  low: closes.map((c) => c * 0.99),
  close: closes.slice(),
  volume: closes.map(() => volume),
});
const uptrend = synth(Array.from({ length: 250 }, (_, i) => 100 + i * 0.5));
const downtrend = synth(Array.from({ length: 250 }, (_, i) => 300 - i * 0.5));
const ev = (c, s, avgrs = 80) => evalCondition(cond(c), stock('S', s, avgrs));
const P = { pass: true, missing: false };
const F = { pass: false, missing: false };

test('I1: crossUp must still be above the MA at the last bar', () => {
  const c = cond({ type: 'priceMa', op: 'crossUp', n: 50, unit: 'D', k: 3 });
  assert.equal(evalCondition(c, stock('HPG', cut(HPG, '2026-10-23'))).pass, false);
  assert.equal(evalCondition({ ...c, k: 1 }, stock('HPG', cut(HPG, '2026-11-10'))).pass, true);
  assert.equal(evalCondition(c, stock('HPG', HPG)).pass, false);
});

test('I1: crossDown must still be below the MA at the last bar', () => {
  const dn = { type: 'priceMa', op: 'crossDown', n: 50, unit: 'D', k: 3 };
  const closes = uptrend.close.slice();
  closes[249] = 60; // sharp drop below MA50
  assert.deepEqual(ev(dn, synth(closes)), P);
  assert.deepEqual(ev(dn, uptrend), F);
  closes[248] = 60;
  closes[249] = 400; // dropped, then back above
  assert.deepEqual(ev(dn, synth(closes)), F);
});

test('I1: rsiCrossUp requires last RSI >= level', () => {
  const mk = (a) => { let c = 100; const o = [c]; for (const d of a) { c += d; o.push(c); } return o; };
  const base = Array(30).fill(-1);
  const rc = (level, k) => ({ type: 'rsiCrossUp', level, k });
  assert.deepEqual(ev(rc(30, 1), synth(mk([...base, 3, 3]))), P);
  // RSI path ... 32.4 42.8 50.9 44.1 38.6: crossed 40 within 4 bars but is now below
  assert.deepEqual(ev(rc(40, 4), synth(mk([...base, 3, 3, 3, 3, -3, -3]))), F);
  assert.deepEqual(ev(rc(30, 3), synth(mk(base))), F);
});

test('crossUp/crossDown with non-finite last close is missing', () => {
  const closes = uptrend.close.slice();
  closes[249] = NaN;
  const s = synth(closes);
  assert.deepEqual(ev({ type: 'priceMa', op: 'crossUp', n: 50, unit: 'D', k: 3 }, s), { pass: false, missing: true });
  assert.deepEqual(ev({ type: 'priceMa', op: 'crossDown', n: 50, unit: 'D', k: 3 }, s), { pass: false, missing: true });
});

test('maMa pass and fail', () => {
  const m = (op) => ({ type: 'maMa', a: 50, op, b: 200, unit: 'D' });
  assert.deepEqual(ev(m('>'), uptrend), P);
  assert.deepEqual(ev(m('<'), uptrend), F);
  assert.deepEqual(ev(m('<'), downtrend), P);
  assert.deepEqual(ev(m('>'), downtrend), F);
  assert.deepEqual(ev({ ...m('>'), b: 300 }, uptrend), { pass: false, missing: true });
});

test('maRising pass and fail', () => {
  const c = { type: 'maRising', n: 200, lookback: 22, unit: 'D' };
  assert.deepEqual(ev(c, uptrend), P);
  assert.deepEqual(ev(c, downtrend), F);
});

test('range52 pass and fail', () => {
  assert.deepEqual(ev({ type: 'range52', fromLow: 1.3, fromHigh: 0.75 }, uptrend), P);
  assert.deepEqual(ev({ type: 'range52', fromLow: 1.3, fromHigh: 0.75 }, downtrend), F);
  assert.deepEqual(ev({ type: 'range52', fromLow: 1.3, fromHigh: 1.1 }, uptrend), F);
  const short = synth(uptrend.close.slice(0, 100));
  assert.deepEqual(ev({ type: 'range52', fromLow: 1.3, fromHigh: 0.75 }, short), { pass: false, missing: true });
});

test('a steady uptrend passes the whole Minervini preset and is a row', () => {
  const conds = PRESETS.find((p) => p.id === 'minervini').conditions;
  const r = screen({ stocks: [stock('UP', uptrend, 80), stock('DN', downtrend, 80), stock('LOWRS', uptrend, 50)] }, conds, BASE);
  assert.deepEqual(tickers(r), ['UP']);
  assert.equal(r.rows[0].maLabel, 'MA150');
  assert.ok(r.rows[0].maPct > 0);
  assert.equal(r.missing, 0);
});

// Minervini: a stock that passes every leg but one must fail the whole preset.
const MIN = PRESETS.find((p) => p.id === 'minervini').conditions;
const legResults = (series, avgrs) => MIN.map((c) => evalCondition(c, stock('S', series, avgrs)));
const failedLegs = (series, avgrs) => legResults(series, avgrs).flatMap((r, i) => (r.pass ? [] : [i]));

test('Minervini: a single failing leg fails the preset (rs, above MA50, 52w range)', () => {
  assert.deepEqual(failedLegs(uptrend, 80), []);
  // rs leg only
  assert.deepEqual(failedLegs(uptrend, 50), [7]);
  assert.deepEqual(tickers(screen({ stocks: [stock('S', uptrend, 50)] }, MIN, BASE)), []);
  // price-above-MA50 leg only: last close pulled below MA50 but still above MA150
  const dip = uptrend.close.slice();
  dip[249] -= 20;
  assert.deepEqual(failedLegs(synth(dip), 80), [5]);
  assert.deepEqual(tickers(screen({ stocks: [stock('S', synth(dip), 80)] }, MIN, BASE)), []);
  // 52-week range leg only: one old spike far above the price
  const spike = synth(uptrend.close);
  spike.high = spike.high.slice();
  spike.high[100] = 1000;
  assert.deepEqual(failedLegs(spike, 80), [6]);
  assert.deepEqual(tickers(screen({ stocks: [stock('S', spike, 80)] }, MIN, BASE)), []);
});

test('I2: an invalid enabled condition blocks all rows', () => {
  const bad = cond({ id: 'bad', type: 'priceMa', op: 'above', n: 300, unit: 'D', k: 3 });
  const ds = { stocks: [stock('FPT', FPT), stock('NIL', null)] };
  const r = screen(ds, [bad], BASE);
  assert.deepEqual(r.rows, []);
  assert.equal(r.missing, 0);
  assert.equal(r.notLoaded, 1);
  assert.equal(r.invalid[0].id, 'bad');
});

test('I2: invalid base minValueBn blocks rows', () => {
  const ds = { stocks: [stock('FPT', FPT)] };
  for (const v of ['', NaN, undefined, -1, Infinity]) {
    const r = screen(ds, [], { ...BASE, minValueBn: v });
    assert.deepEqual(r.rows, [], `minValueBn ${String(v)}`);
    assert.deepEqual(r.invalid, [{ id: 'base', msg: 'Ngưỡng GTGD không hợp lệ' }]);
  }
});

test('I2: empty exchanges gives no rows, while the same data with an exchange does', () => {
  const ds = { stocks: [stock('FPT', FPT)] };
  assert.deepEqual(tickers(screen(ds, [], BASE)), ['FPT']); // control: the stock would be a row
  const r = screen(ds, [], { ...BASE, exchanges: [] });
  assert.deepEqual(r.rows, []);
  assert.equal(r.missing, 0);
  assert.equal(r.notLoaded, 0);
  // an exchange that does not match the stock's also yields nothing
  assert.deepEqual(screen(ds, [], { ...BASE, exchanges: ['HNX'] }).rows, []);
});

test('missing volume (null) is missing, never zero: liquidity and volume conditions', () => {
  const vol = uptrend.volume.slice();
  vol[240] = null;
  const s = { ...uptrend, volume: vol };
  const r = screen({ stocks: [stock('S', s)] }, [], BASE);
  assert.deepEqual(r.rows, []);
  assert.equal(r.missing, 1);
  const bad = uptrend.volume.slice();
  bad[249] = null;
  assert.deepEqual(ev({ type: 'volSpike', op: '<=', mult: 1, n: 20 }, { ...uptrend, volume: bad }), { pass: false, missing: true });
  assert.deepEqual(ev({ type: 'volHigh', n: 20 }, { ...uptrend, volume: bad }), { pass: false, missing: true });
  const old = uptrend.volume.slice();
  old[240] = null;
  assert.deepEqual(ev({ type: 'volSpike', op: '>=', mult: 1, n: 20 }, { ...uptrend, volume: old }), { pass: false, missing: true });
  assert.deepEqual(ev({ type: 'volHigh', n: 20 }, { ...uptrend, volume: old }), { pass: false, missing: true });
});

test('weekly condition: d present but w null is notLoaded, not missing', () => {
  const c = cond({ type: 'priceMa', op: 'above', n: 30, unit: 'W', k: 3 });
  const r = screen({ stocks: [stock('FPT', FPT)] }, [c], BASE);
  assert.equal(r.notLoaded, 1);
  assert.equal(r.missing, 0);
  assert.deepEqual(r.rows, []);
  const off = screen({ stocks: [stock('FPT', FPT)] }, [{ ...c, on: false }], BASE);
  assert.equal(off.notLoaded, 0);
  assert.equal(off.rows.length, 1);
});

test('NaN TB20 with >= 20 bars is missing', () => {
  const v = FPT.volume.slice();
  v[v.length - 5] = NaN;
  const r = screen({ stocks: [stock('FPT', { ...FPT, volume: v })] }, [], BASE);
  assert.equal(r.missing, 1);
  assert.deepEqual(r.rows, []);
});

// ---- phase 2a ----------------------------------------------------------
const mkS = ({ close, high, low, volume, date }) => ({
  date: date || close.map((_, i) => `2026-01-${String(i + 1).padStart(2, '0')}`),
  open: close.slice(),
  high: high || close.slice(),
  low: low || close.slice(),
  close,
  volume: volume || close.map(() => 1000),
});
const flat = (n, v) => Array(n).fill(v);

test('priceMaDist: -3..0 band', () => {
  const c = { type: 'priceMaDist', n: 5, unit: 'D', min: -3, max: 0 };
  // MA5 of [100,100,100,100,98] = 99.6 -> pct -1.6
  assert.deepEqual(ev(c, mkS({ close: [...flat(4, 100), 98] })), P);
  // [100,100,100,100,101] MA 100.2 -> +0.8
  assert.deepEqual(ev(c, mkS({ close: [...flat(4, 100), 101] })), F);
  assert.deepEqual(ev(c, mkS({ close: [100, 98] })), { pass: false, missing: true });
});

test('volSpike op <= and legacy normalisation', () => {
  const vol = [...flat(20, 1000), 500];
  const s = mkS({ close: flat(21, 10), volume: vol });
  assert.deepEqual(ev({ type: 'volSpike', op: '<=', mult: 1, n: 20 }, s), P);
  assert.deepEqual(ev({ type: 'volSpike', op: '>=', mult: 1, n: 20 }, s), F);
  const s2 = mkS({ close: flat(21, 10), volume: [...flat(20, 1000), 1600] });
  assert.deepEqual(ev({ type: 'volSpike', mult: 1.5 }, s2), ev({ type: 'volSpike', op: '>=', n: 20, mult: 1.5 }, s2));
  assert.deepEqual(ev({ type: 'volSpike', mult: 1.5 }, s2), P);
  assert.deepEqual(ev({ type: 'volSpike', mult: 1.5 }, mkS({ close: flat(21, 10), volume: [...flat(20, 1000), 1400] })), F);
  assert.deepEqual(ev({ type: 'volSpike', mult: 1.5 }, FPT_SHORT()), { pass: false, missing: true });
});
function FPT_SHORT() { return mkS({ close: flat(5, 10) }); }

test('volSpike n=10 uses only the 10 bars before t', () => {
  const vol = [...flat(10, 100), ...flat(10, 1000), 1500];
  const s = mkS({ close: flat(21, 10), volume: vol });
  assert.deepEqual(ev({ type: 'volSpike', op: '>=', mult: 1.5, n: 10 }, s), P); // avg 1000
  assert.deepEqual(ev({ type: 'volSpike', op: '>=', mult: 1.5, n: 20 }, s), P); // avg 550 -> 1500>=825
  assert.deepEqual(ev({ type: 'volSpike', op: '>=', mult: 2, n: 10 }, s), F);
  assert.deepEqual(ev({ type: 'volSpike', op: '>=', mult: 2, n: 20 }, s), P); // 1500 >= 1100
});

test('volHigh is strict', () => {
  const c = { type: 'volHigh', n: 5 };
  assert.deepEqual(ev(c, mkS({ close: flat(5, 10), volume: [10, 50, 20, 30, 50] })), F);
  assert.deepEqual(ev(c, mkS({ close: flat(5, 10), volume: [10, 50, 20, 30, 51] })), P);
  assert.deepEqual(ev(c, mkS({ close: flat(3, 10) })), { pass: false, missing: true });
});

test('breakHL scope n: k=1, k=3 held, k=3 fell back, low', () => {
  const hi = flat(10, 10);
  const bh = (k, dir = 'high') => ({ type: 'breakHL', dir, scope: 'n', n: 3, k, unit: 'D' });
  const mkc = (close) => mkS({ close, high: hi, low: close.map((x) => x - 1) });
  assert.deepEqual(ev(bh(1), mkc([9, 9, 9, 9, 9, 9, 9, 9, 9, 11])), P);
  assert.deepEqual(ev(bh(1), mkc([9, 9, 9, 9, 9, 9, 9, 9, 9, 10])), F);
  assert.deepEqual(ev(bh(3), mkc([9, 9, 9, 9, 9, 9, 9, 11, 11, 10.5])), P);
  assert.deepEqual(ev(bh(3), mkc([9, 9, 9, 9, 9, 9, 9, 11, 9.5, 9.8])), F);
  assert.deepEqual(ev(bh(3), mkS({ close: [9, 9, 9] })), { pass: false, missing: true });
  const lows = flat(10, 10);
  const lc = [11, 11, 11, 11, 11, 11, 11, 11, 11, 9];
  assert.deepEqual(ev(bh(1, 'low'), mkS({ close: lc, high: lc, low: lows })), P);
});

const monthly = (highs, lows) => ({
  date: highs.map((_, i) => `2026-${String(i + 1).padStart(2, '0')}-01`),
  open: highs, close: highs, high: highs, low: lows || highs, volume: highs.map(() => 1),
});
const dailyIn = (dates, highs, close, lows) => ({
  date: dates, open: close, close, high: highs, low: lows || highs, volume: dates.map(() => 1000),
});
const ALL = { type: 'breakHL', dir: 'high', scope: 'all', n: 20, k: 1, unit: 'D' };
const evS = (c, st) => evalCondition(cond(c), st);

test('breakHL all-time: current-month daily highs raise the level', () => {
  const m = monthly([100, 120, 150]);
  const dates = ['2026-02-27', '2026-03-02', '2026-03-03', '2026-03-04'];
  const mk2 = (todayClose) => stock('S', dailyIn(dates, [200, 130, 140, 145], [1, 135, 138, todayClose]), 50, { m });
  assert.deepEqual(evS(ALL, mk2(145)), P);
  assert.deepEqual(evS(ALL, mk2(139)), F);
});

test('breakHL all-time: first trading day of a month uses monthly highs only', () => {
  const m = monthly([100, 120, 150]);
  const dates = ['2026-02-27', '2026-03-02'];
  const st = (c) => stock('S', dailyIn(dates, [500, c], [1, c]), 50, { m });
  assert.deepEqual(evS(ALL, st(121)), P);
  assert.deepEqual(evS(ALL, st(119)), F);
});

test('breakHL all-time: missing without monthly, or with < 2 monthly bars', () => {
  const d = dailyIn(['2026-03-02'], [10], [10]);
  assert.deepEqual(evS(ALL, stock('S', d, 50, { m: null })), { pass: false, missing: true });
  assert.deepEqual(evS(ALL, stock('S', d, 50, { m: monthly([5]) })), { pass: false, missing: true });
});

test('breakHL all-time low', () => {
  const m = monthly([100, 120, 150], [50, 40, 30]);
  const dates = ['2026-02-27', '2026-03-02', '2026-03-03'];
  const c = { ...ALL, dir: 'low' };
  const st = (px) => stock('S', dailyIn(dates, [9, 9, 9], [9, 9, px], [9, 35, px]), 50, { m });
  assert.deepEqual(evS(c, st(34)), P); // prior low = min(50,40,35)=35
  assert.deepEqual(evS(c, st(36)), F);
});

test('priceChange', () => {
  const c = (min, max) => ({ type: 'priceChange', n: 5, unit: 'D', min, max });
  const up = mkS({ close: [100, 1, 1, 1, 1, 110] });
  const dn = mkS({ close: [100, 1, 1, 1, 1, 90] });
  assert.deepEqual(ev(c(5, 100), up), P);
  assert.deepEqual(ev(c(5, 100), dn), F);
  assert.deepEqual(ev(c(-20, -5), dn), P);
  assert.deepEqual(ev(c(5, 100), mkS({ close: [100, 110] })), { pass: false, missing: true });
});

test('closeNearHigh', () => {
  const c = { type: 'closeNearHigh', min: 70 };
  assert.deepEqual(ev(c, mkS({ close: [108], high: [110], low: [100] })), P);
  assert.deepEqual(ev(c, mkS({ close: [105], high: [110], low: [100] })), F);
  assert.deepEqual(ev(c, mkS({ close: [100], high: [100], low: [100] })), P);
  assert.deepEqual(ev(c, mkS({ close: [NaN], high: [110], low: [100] })), { pass: false, missing: true });
});

test('monthly priceMa uses stock.m; label says tháng', () => {
  const m = monthly([10, 10, 10, 10, 20]);
  const c = cond({ type: 'priceMa', op: 'above', n: 5, unit: 'M', k: 3 });
  const st = stock('S', mkS({ close: flat(30, 25) }), 50, { m });
  assert.deepEqual(evalCondition(c, st), P);
  const [row] = screen({ stocks: [st] }, [c], { ...BASE, minValueBn: 0 }).rows;
  assert.equal(row.maLabel, 'MA5 tháng');
  assert.ok(Math.abs(row.maPct - (25 / 12 - 1) * 100) < 1e-9);
});

test('screen: monthly condition with m null is notLoaded', () => {
  const c = cond({ type: 'priceMa', op: 'above', n: 5, unit: 'M', k: 3 });
  const r = screen({ stocks: [stock('S', mkS({ close: flat(30, 25) }))] }, [c], BASE);
  assert.equal(r.notLoaded, 1);
  assert.equal(r.missing, 0);
  assert.deepEqual(r.rows, []);
  const r2 = screen({ stocks: [stock('S', mkS({ close: flat(30, 25) }))] }, [cond(ALL)], BASE);
  assert.equal(r2.notLoaded, 1);
});

test('maCond falls back to the first priceMaDist', () => {
  const c = cond({ type: 'priceMaDist', n: 5, unit: 'D', min: -50, max: 50 });
  const [row] = screen({ stocks: [stock('S', mkS({ close: flat(30, 25) }))] }, [c], { ...BASE, minValueBn: 0 }).rows;
  assert.equal(row.maLabel, 'MA5');
});

test('legacy saved volSpike evaluates exactly as before', () => {
  const legacy = { type: 'volSpike', mult: 1.5 };
  const full = { type: 'volSpike', op: '>=', n: 20, mult: 1.5 };
  assert.deepEqual(ev(legacy, FPT), ev(full, FPT));
  const r = screen({ stocks: [stock('FPT', FPT)] }, [cond(legacy)], BASE);
  assert.equal(r.invalid.length, 0);
});

test('breakHL n: breaking bar high 11.5, k=2, level held from s', () => {
  const c = { type: 'breakHL', dir: 'high', scope: 'n', n: 3, k: 2, unit: 'D' };
  const hi = [10, 10, 10, 10, 11.5, 10];
  assert.deepEqual(ev(c, mkS({ close: [9, 9, 9, 9, 11, 10.5], high: hi })), P);
  assert.deepEqual(ev(c, mkS({ close: [9, 9, 9, 9, 11, 9.9], high: hi })), F);
});

test('breakHL n: NaN in the window with no break is missing', () => {
  const c = { type: 'breakHL', dir: 'high', scope: 'n', n: 3, k: 1, unit: 'D' };
  assert.deepEqual(ev(c, mkS({ close: [9, 9, 9, 9, 11], high: [10, NaN, 10, 10, 10] })), { pass: false, missing: true });
});

test('unit-less type with a stray unit evaluates on d', () => {
  const d = mkS({ close: flat(5, 10), volume: [10, 50, 20, 30, 51] });
  const st = stock('S', d, 50, { m: null, w: null });
  assert.deepEqual(evS({ type: 'volHigh', n: 5, unit: 'M' }, st), P);
});

// Hand-built daily series for the T+ presets (no fixtures involved).
const handSeries = (closes, { hi = 10, lo = 10, vol = () => 1e6 } = {}) => ({
  date: closes.map((_, i) => `2026-01-${String(i + 1).padStart(2, '0')}`),
  open: closes, close: closes, high: closes.map((c) => c + hi), low: closes.map((c) => c - lo), volume: closes.map((_, i) => vol(i)),
});
const presetConds = (id) => PRESETS.find((p) => p.id === id).conditions;

test('Pullback T+ passes on a shallow dip in an uptrend on light volume', () => {
  // up 30 / down 20 alternately: MA20 > MA50, MA50 rising, RSI in the middle band
  const closes = [10000];
  for (let i = 1; i < 120; i++) closes.push(closes[i - 1] + (i % 2 ? 30 : -20));
  const mk = (lastVol) => handSeries(closes, { vol: (i) => (i === 119 ? lastVol : 1e6) });
  const conds = presetConds('pullbackT');
  assert.deepEqual(tickers(screen({ stocks: [stock('PB', mk(5e5), 50)] }, conds, BASE)), ['PB']);
  assert.deepEqual(tickers(screen({ stocks: [stock('PB', mk(2e6), 50)] }, conds, BASE)), []);
});

// ---- fund conditions ----
const fund = (metric, min, max) => cond({ type: 'fund', metric, min: min ?? null, max: max ?? null });
const fst = (f, extra = {}) => ({ t: 'X', ex: 'HOSE', d: FPT, w: null, m: null, f, ...extra });
const evF = (c, s) => evalCondition(c, s);
const MISS = { pass: false, missing: true };

test('fund: loss-making P/E fails whatever the range', () => {
  assert.deepEqual(evF(fund('pe', null, 15), fst({ pe: -6.8 })), F);
  assert.deepEqual(evF(fund('pe', 5, 15), fst({ pe: -6.8 })), F);
  assert.deepEqual(evF(fund('pe', null, 15), fst({ pe: 0 })), F);
  assert.deepEqual(evF(fund('pb', null, 15), fst({ pb: 0 })), F);
  assert.deepEqual(evF(fund('pe', null, 20), fst({ pe: 8.9 })), P);
});

test('fund: ranges, inclusive ends, missing values', () => {
  assert.deepEqual(evF(fund('roe', 15), fst({ roe: 26.2 })), P);
  assert.deepEqual(evF(fund('roe', 15), fst({ roe: 12 })), F);
  assert.deepEqual(evF(fund('roe', 15, 15), fst({ roe: 15 })), P);
  assert.deepEqual(evF(fund('growth5y', 15), fst({ growth5y: null })), MISS);
  assert.deepEqual(evF(fund('de', null, 2), fst({ de: null })), MISS);
  assert.deepEqual(evF(fund('roe', 15), fst(null)), MISS);
  assert.deepEqual(evF(fund('roe', 15), fst(undefined)), MISS);
});

test('fund capBn: reads mc / 1e9; absent or null mc is missing', () => {
  assert.deepEqual(evF(fund('capBn', 50), fst(null, { mc: 77019985749 })), P);
  assert.deepEqual(evF(fund('capBn', 100), fst(null, { mc: 77019985749 })), F);
  assert.deepEqual(evF(fund('capBn', 50), fst(null, { mc: undefined })), MISS);
  assert.deepEqual(evF(fund('capBn', 50), fst(null, { mc: null })), MISS);
});

test('screen: F needed and f missing is notLoaded; capBn alone is evaluated without F', () => {
  const s = { ...stock('FPT', FPT, 50), f: null, mc: 77019985749 };
  const withF = screen({ units: ['F'], stocks: [s] }, [fund('roe', 15)], BASE);
  assert.equal(withF.notLoaded, 1);
  assert.deepEqual(withF.rows, []);
  const cap = screen({ units: [], stocks: [s] }, [fund('capBn', 50)], BASE);
  assert.equal(cap.notLoaded, 0);
  assert.deepEqual(tickers(cap), ['FPT']);
});

test('screen rows carry name/ind/indId from f, else null', () => {
  const s = { ...stock('FPT', FPT, 50), f: { pe: 8.9, roe: 26.2, name: 'Cong ty A', ind: 'Cong nghe', indId: '8300' }, mc: 1e11 };
  const [r1] = screen({ stocks: [s] }, [fund('roe', 15)], BASE).rows;
  assert.deepEqual([r1.name, r1.ind, r1.indId], ['Cong ty A', 'Cong nghe', '8300']);
  assert.ok(!('pe' in r1) && !('roe' in r1) && !('growth5y' in r1));
  // old-style f record (no name) and no f at all
  const old = { ...stock('FPT', FPT, 50), f: { pe: 8.9 }, mc: 1e11 };
  const [r2] = screen({ stocks: [old] }, [fund('pe', 1)], BASE).rows;
  assert.deepEqual([r2.name, r2.ind, r2.indId], [null, null, null]);
  const [r3] = screen({ stocks: [stock('FPT', FPT, 50)] }, [], BASE).rows;
  assert.deepEqual([r3.name, r3.ind, r3.indId], [null, null, null]);
});

// ---- vnindexMa, divYield, missing data (phase 3) ----
const vnSeries = (closes) => ({ date: closes.map((_, i) => `d${i}`), open: closes, close: closes, high: closes, low: closes, volume: closes.map(() => 1) });
const vnc = (o = {}) => cond({ type: 'vnindexMa', op: 'above', n: 50, unit: 'D', ...o });
const upVn = vnSeries(Array.from({ length: 60 }, (_, i) => 1000 + i));
const downVn = vnSeries(Array.from({ length: 60 }, (_, i) => 1000 - i));

test('vnindexMa: above/below the MA; missing market or too few bars is MISSING', () => {
  const s = stock('S', FPT);
  assert.deepEqual(evalCondition(vnc(), s, { market: { vnindex: upVn } }), P);
  assert.deepEqual(evalCondition(vnc(), s, { market: { vnindex: downVn } }), F);
  assert.deepEqual(evalCondition(vnc({ op: 'below' }), s, { market: { vnindex: downVn } }), P);
  assert.deepEqual(evalCondition(vnc({ op: 'below' }), s, { market: { vnindex: upVn } }), F);
  assert.deepEqual(evalCondition(vnc(), s), MISS);
  assert.deepEqual(evalCondition(vnc(), s, {}), MISS);
  assert.deepEqual(evalCondition(vnc(), s, { market: {} }), MISS);
  assert.deepEqual(evalCondition(vnc(), s, { market: { vnindex: vnSeries(upVn.close.slice(0, 49)) } }), MISS);
  assert.deepEqual(evalCondition(vnc(), s, { market: { vnindex: vnSeries(upVn.close.slice(0, 50)) } }), P);
});

test('vnindexMa through screen: market filter gives all or nothing', () => {
  const stocks = [stock('FPT', FPT), stock('VCB', VCB)];
  assert.equal(screen({ stocks, market: { vnindex: upVn } }, [vnc()], BASE).rows.length, 2);
  assert.equal(screen({ stocks, market: { vnindex: downVn } }, [vnc()], BASE).rows.length, 0);
  const none = screen({ stocks }, [vnc()], BASE);
  assert.equal(none.rows.length, 0);
  assert.equal(none.missing, 2);
});

test('divYield computed at screen time from f.div and the last close', () => {
  // FPT last close 48650 in the fixture; use a series ending at 48350 as in the spec example.
  const n = FPT.close.length;
  const d = { ...FPT, close: FPT.close.map((c, i) => (i === n - 1 ? 48350 : c)) };
  const f = { div: [{ date: '2026-03-01', pct: 0.1 }, { date: '2026-09-01', pct: 0.1 }] };
  const dy = (min) => cond({ type: 'fund', metric: 'divYield', min, max: null });
  const ds = (st) => ({ stocks: [st], session: '2026-12-16' });
  const st = { ...stock('FPT', d), f };
  assert.deepEqual(tickers(screen(ds(st), [dy(4)], BASE)), ['FPT']);
  assert.deepEqual(tickers(screen(ds(st), [dy(5)], BASE)), []);
  assert.deepEqual(tickers(screen({ stocks: [st], session: { date: '2026-12-16' } }, [dy(4)], BASE)), ['FPT']);
  // key column shows the fund value
  const [row] = screen(ds(st), [dy(4)], BASE).rows;
  assert.equal(row.key.label, 'divYield');
  assert.ok(Math.abs(row.key.value - 4.1365) < 0.01);
  // no f at all: not loaded (never a pass); f present without div: missing
  assert.deepEqual(evalCondition(dy(4), { ...stock('FPT', d), f: null }, { session: '2026-12-16' }), MISS);
  assert.deepEqual(evalCondition(dy(4), { ...stock('FPT', d), f: {} }, { session: '2026-12-16' }), MISS);
  assert.deepEqual(evalCondition(dy(4), st), MISS); // no session in ctx
  // div older than 365 days sums to 0, so it fails rather than missing
  assert.deepEqual(evalCondition(dy(1), { ...stock('FPT', d), f: { div: [{ date: '2025-01-01', pct: 0.1 }] } }, { session: '2026-12-16' }), F);
});

test('divYield: stock listed inside the window drops pre-listing placeholder dividends', () => {
  // 100 bars from 2026-08-01 (listed then); TCBS placeholder 31/12/25 before listing.
  const d = mkSeries(Array.from({ length: 100 }, () => 10000), { start: '2026-08-01', volume: Array(100).fill(1e6) });
  const f = { div: [{ date: '2025-12-31', pct: 0.5 }, { date: '2026-10-01', pct: 0.1 }] };
  const st = { ...stock('HPA', d), f };
  const ctx = { session: '2026-12-18' };
  const dy = cond({ type: 'fund', metric: 'divYield', min: 0, max: null });
  assert.ok(Math.abs(evalCondition(dy, st, ctx, { withValue: true }).value - 10) < 1e-9);
  const [row] = screen({ stocks: [st], session: '2026-12-18' }, [dy], BASE).rows;
  assert.ok(Math.abs(row.key.value - 10) < 1e-9);
  // full 250-bar history: every payment in the 365-day window counts
  const full = { ...stock('HPA', mkSeries(Array.from({ length: 250 }, () => 10000), { start: '2026-01-01' })), f };
  assert.ok(Math.abs(evalCondition(dy, full, ctx, { withValue: true }).value - 60) < 1e-9);
});

test('stockDiv3y: % chia co phieu 3 nam tinh luc loc; ket hop divYield loc ma co ca hai', () => {
  const both = { ...stock('FPT', FPT), f: { div: [{ date: '2026-09-01', pct: 0.2 }], divShare: [{ date: '2024-07-05', pct: 0.15 }] } };
  const cashOnly = { ...stock('VCB', VCB), f: { div: [{ date: '2026-09-01', pct: 0.2 }], divShare: [] } };
  const old = { ...stock('HPG', FPT), f: { div: [{ date: '2026-09-01', pct: 0.2 }] } }; // scanned before divShare existed
  const sd = (min) => cond({ type: 'fund', metric: 'stockDiv3y', min, max: null });
  const ctx = { session: '2026-12-16' };
  assert.ok(Math.abs(evalCondition(sd(10), both, ctx, { withValue: true }).value - 15) < 1e-9);
  assert.deepEqual(evalCondition(sd(10), cashOnly, ctx), F);
  assert.deepEqual(evalCondition(sd(10), old, ctx), MISS);
  const conds = [sd(1), cond({ type: 'fund', metric: 'divYield', min: 1, max: null })];
  const r = screen({ stocks: [both, cashOnly], session: '2026-12-16' }, conds, BASE);
  assert.deepEqual(tickers(r), ['FPT']);
  const [row] = screen({ stocks: [both], session: '2026-12-16' }, [sd(1)], BASE).rows;
  assert.equal(row.key.label, 'stockDiv3y');
  assert.ok(Math.abs(row.key.value - 15) < 1e-9);
});

test('stock with d but no f never lands in rows for a fund condition', () => {
  const r = screen({ stocks: [stock('FPT', FPT)] }, [fund('roe', 15)], BASE);
  assert.deepEqual(r.rows, []);
  assert.equal(r.notLoaded, 1);
  // f loaded but metric absent: counted as missing
  const r2 = screen({ stocks: [{ ...stock('FPT', FPT), f: {} }] }, [fund('roe', 15)], BASE);
  assert.deepEqual(r2.rows, []);
  assert.equal(r2.missing, 1);
});

test('120 bars: maMa 50>200 is MISSING', () => {
  const short = Object.fromEntries(Object.entries(FPT).map(([k, v]) => [k, v.slice(-120)]));
  assert.deepEqual(evalCondition(cond({ type: 'maMa', a: 50, op: '>', b: 200, unit: 'D' }), stock('S', short)), MISS);
  const r = screen({ stocks: [stock('S', short)] }, [cond({ type: 'maMa', a: 50, op: '>', b: 200, unit: 'D' })], BASE);
  assert.deepEqual([r.rows.length, r.missing], [0, 1]);
});

test('row key: first enabled fund condition, else volume ratio', () => {
  const s = { ...stock('FPT', FPT), f: { roe: 26.2 } };
  const [a] = screen({ stocks: [s] }, [fund('roe', 15)], BASE).rows;
  assert.deepEqual(a.key, { label: 'roe', value: 26.2 });
  const [b] = screen({ stocks: [stock('FPT', FPT)] }, [], BASE).rows;
  assert.equal(b.key.label, 'KL');
  assert.ok(Number.isFinite(b.key.value) && b.key.value > 0);
});

test('inScope: exchange and industry, unknown industry kept', () => {
  const base = { exchanges: ['HOSE'], minValueBn: 0, industries: ['8300'] };
  assert.equal(inScope({ ex: 'HOSE', f: { indId: '8300' } }, base), true);
  assert.equal(inScope({ ex: 'HOSE', f: { indId: '9500' } }, base), false);
  assert.equal(inScope({ ex: 'HOSE', f: { indId: null } }, base), true);
  assert.equal(inScope({ ex: 'HOSE' }, base), true);
  assert.equal(inScope({ ex: 'HNX', f: { indId: '8300' } }, base), false);
  assert.equal(inScope({ ex: 'HOSE', f: { indId: '9500' } }, { exchanges: ['HOSE'], minValueBn: 0 }), true);
  assert.equal(inScope({ ex: 'HOSE', f: { indId: '9500' } }, { exchanges: ['HOSE'], minValueBn: 0, industries: [] }), true);
});

test('screen with industries: other industry is out of scope, unknown industry passes and is not missing', () => {
  const ds = { stocks: [
    stock('AAA', FPT, 50, { f: { indId: '8300' } }),
    stock('BBB', FPT, 50, { f: { indId: '9500' } }),
    stock('CCC', FPT, 50),
    stock('DDD', null, 50, { f: { indId: '9500' } }),
  ] };
  const r = screen(ds, [cond({ type: 'rsiRange', min: 0, max: 100 })], { ...BASE, industries: ['8300'] });
  assert.deepEqual(tickers(r), ['AAA', 'CCC']);
  assert.equal(r.missing, 0);
  assert.equal(r.notLoaded, 0);
});

// ---- evalCondition value (step 3a) ----
const mkSeries = (close, { high, low, volume, start = '2025-01-01' } = {}) => {
  const date = close.map((_, i) => new Date(Date.parse(start) + i * 864e5).toISOString().slice(0, 10));
  return { date, open: close, close, high: high || close, low: low || close, volume: volume || close.map(() => 1000) };
};
const near0 = (a, b) => assert.ok(typeof a === 'number' && Math.abs(a - b) < 1e-9, `${a} vs ${b}`);
function checkValue(c, st, ctx, expected, pass) {
  const withV = evalCondition(c, st, ctx, { withValue: true });
  const plain = evalCondition(c, st, ctx);
  assert.equal(withV.pass, plain.pass, `${c.type} pass agrees`);
  assert.equal(withV.missing, plain.missing);
  if (pass !== undefined) assert.equal(withV.pass, pass);
  if (expected === null) assert.equal(withV.value, null);
  else near0(withV.value, expected);
}

test('evalCondition value matches what it compared, per type', () => {
  const pct = (a, b) => (a / b - 1) * 100;
  const c1 = [...flat(10, 100), 103];
  const s1 = stock('S', mkSeries(c1));
  const ma5 = (100 * 4 + 103) / 5;
  checkValue(cond({ type: 'priceMa', op: 'above', n: 5, unit: 'D', k: 3 }), s1, {}, pct(103, ma5), true);
  checkValue(cond({ type: 'priceMa', op: 'below', n: 5, unit: 'D', k: 3 }), s1, {}, pct(103, ma5), false);
  checkValue(cond({ type: 'priceMaDist', n: 5, unit: 'D', min: 0, max: 5 }), s1, {}, pct(103, ma5), true);
  checkValue(cond({ type: 'priceMaDist', n: 5, unit: 'D', min: 0, max: 2 }), s1, {}, pct(103, ma5), false);
  // maMa: MA2 vs MA4
  checkValue(cond({ type: 'maMa', a: 2, op: '>', b: 4, unit: 'D' }), s1, {}, pct((100 + 103) / 2, (300 + 103) / 4), true);
  // maRising n=3, lookback 2: closes ... 100 100 100 103 -> make rising tail
  const c2 = [...flat(6, 100), 101, 104, 110];
  const s2 = stock('S', mkSeries(c2));
  const m = (end) => (c2[end] + c2[end - 1] + c2[end - 2]) / 3;
  checkValue(cond({ type: 'maRising', n: 3, lookback: 2, unit: 'D' }), s2, {}, pct(m(8), m(6)), true);
  // volSpike n=3 (default op >=): v/avg of 3 prior bars
  const sv = stock('S', mkSeries(flat(10, 50), { volume: [10, 10, 10, 10, 10, 10, 10, 10, 10, 30] }));
  checkValue(cond({ type: 'volSpike', mult: 2, n: 3 }), sv, {}, 3, true);
  checkValue(cond({ type: 'volSpike', mult: 5, n: 3 }), sv, {}, 3, false);
  // volHigh n=4: max of the 3 bars before the last
  const sh = stock('S', mkSeries(flat(8, 50), { volume: [5, 5, 5, 5, 8, 6, 7, 10] }));
  checkValue(cond({ type: 'volHigh', n: 4 }), sh, {}, 10 / 8, true);
  const sh0 = stock('S', mkSeries(flat(8, 50), { volume: [0, 0, 0, 0, 0, 0, 0, 10] }));
  checkValue(cond({ type: 'volHigh', n: 4 }), sh0, {}, null, true);
  // range52
  const cr = flat(300, 100); cr[100] = 200;
  const hiArr = cr.map((x) => x + 1);
  const s52 = stock('S', mkSeries(cr, { high: hiArr, low: cr }));
  checkValue(cond({ type: 'range52', fromLow: 1, fromHigh: 0.4 }), s52, {}, pct(100, 201), true);
  checkValue(cond({ type: 'range52', fromLow: 1, fromHigh: 0.6 }), s52, {}, pct(100, 201), false);
  // breakHL n scope: ref = max high of n bars before the last
  const cb = [...flat(9, 100), 110];
  const hb = [...flat(4, 100), 108, 100, 100, 100, 100, 111];
  const sb = stock('S', mkSeries(cb, { high: hb, low: cb.map((x) => x - 5) }));
  checkValue(cond({ type: 'breakHL', dir: 'high', scope: 'n', n: 5, k: 1, unit: 'D' }), sb, {}, pct(110, 108), true);
  const sbl = stock('S', mkSeries([...flat(9, 100), 90], { high: flat(10, 101), low: [100, 100, 100, 100, 95, 100, 100, 100, 100, 88] }));
  checkValue(cond({ type: 'breakHL', dir: 'low', scope: 'n', n: 5, k: 1, unit: 'D' }), sbl, {}, pct(90, 95), true);
  // breakHL all-time: level from allTimePrior
  const dd = mkSeries([...flat(5, 100), 130], { high: [100, 100, 100, 100, 100, 130], start: '2026-03-01' });
  const mm = mkSeries([100, 120], { high: [150, 140], low: [90, 90], start: '2026-01-31' });
  const sa = { ...stock('S', dd), m: mm };
  checkValue(cond({ type: 'breakHL', dir: 'high', scope: 'all', unit: 'D' }), sa, {}, pct(130, 150), false);
  // priceChange n=2
  checkValue(cond({ type: 'priceChange', n: 2, unit: 'D', min: 0, max: 10 }), stock('S', mkSeries([100, 102, 105])), {}, 5, true);
  // closeNearHigh pos
  const sn = stock('S', mkSeries([100, 100, 106], { high: [100, 100, 110], low: [100, 100, 100] }));
  checkValue(cond({ type: 'closeNearHigh', min: 50 }), sn, {}, 60, true);
  // rsi on a monotone rise is 100
  const sr = stock('S', mkSeries(Array.from({ length: 40 }, (_, i) => 100 + i)));
  checkValue(cond({ type: 'rsiRange', min: 50, max: 100 }), sr, {}, 100, true);
  checkValue(cond({ type: 'rsiCrossUp', level: 50, k: 3 }), sr, {}, 100);
  // rs
  checkValue(cond({ type: 'rs', min: 70 }), stock('S', mkSeries(c1), 77), {}, 77, true);
  // vnindexMa: same inputs as pass logic
  const vn = vnSeries(Array.from({ length: 60 }, (_, i) => 1000 + i));
  const vma = (1000 + 10 + 1000 + 59) / 2;
  checkValue(vnc(), s1, { market: { vnindex: vn } }, pct(1059, vma), true);
  // fund incl. capBn and divYield
  const sf = { ...stock('S', mkSeries(c1)), f: { npl: 1.8, roe: 12, div: [{ date: '2026-03-01', pct: 0.1 }] }, mc: 5e11 };
  checkValue(cond({ type: 'fund', metric: 'npl', min: null, max: 2 }), sf, {}, 1.8, true);
  checkValue(cond({ type: 'fund', metric: 'roe', min: 15, max: null }), sf, {}, 12, false);
  checkValue(cond({ type: 'fund', metric: 'capBn', min: 100, max: null }), sf, {}, 500, true);
  checkValue(cond({ type: 'fund', metric: 'divYield', min: 1, max: null }), sf, { session: '2026-12-16' }, (0.1 * 10000 / 103) * 100, true);
});

test('value is null when missing, but pass/missing unchanged', () => {
  checkValue(cond({ type: 'rs', min: 70 }), stock('S', mkSeries([1, 2, 3]), null), {}, null, false);
  const r = evalCondition(cond({ type: 'priceMa', op: 'above', n: 50, unit: 'D', k: 3 }), stock('S', mkSeries([1, 2, 3])), {}, { withValue: true });
  assert.deepEqual(r, { pass: false, missing: true, value: null });
  // zero denominator: pe/pb <= 0 fails, value is still the metric
  const z = { ...stock('S', mkSeries(flat(10, 0))), f: {} };
  checkValue(cond({ type: 'priceMaDist', n: 5, unit: 'D', min: -5, max: 5 }), z, {}, null);
});

test('without withValue evalCondition returns the frozen PASS/FAIL/MISSING objects', () => {
  const st = stock('S', mkSeries([...flat(10, 100), 103]));
  const c = cond({ type: 'priceMa', op: 'above', n: 5, unit: 'D', k: 3 });
  assert.ok(Object.isFrozen(evalCondition(c, st, {})));
  assert.equal('value' in evalCondition(c, st, {}), false);
  assert.ok(Object.isFrozen(evalCondition(cond({ type: 'rs', min: 1 }), stock('S', mkSeries([1]), 5))));
  assert.ok(Object.isFrozen(evalCondition(cond({ type: 'rs', min: 1 }), stock('S', mkSeries([1]), null))));
  assert.equal(evalCondition(c, st, {}), evalCondition(c, st, {}));
});

test('maCondOf: first priceMa, else first priceMaDist, else null', () => {
  const ma = cond({ id: 'a', type: 'priceMa', op: 'above', n: 20, unit: 'D', k: 3 });
  const dist = cond({ id: 'b', type: 'priceMaDist', n: 30, unit: 'D', min: 0, max: 5 });
  assert.equal(maCondOf([dist, ma]), ma);
  assert.equal(maCondOf([cond({ type: 'rs', min: 1 }), dist]), dist);
  assert.equal(maCondOf([cond({ type: 'rs', min: 1 })]), null);
  assert.equal(maCondOf([]), null);
});

test('screen rows carry cv for every active valid condition, null when value missing', () => {
  const s = { ...stock('FPT', FPT, 50), f: { roe: 26.2 }, mc: 1e11 };
  const rsC = cond({ id: 'r1', type: 'rs', min: 10 });
  const roeC = cond({ id: 'f1', type: 'fund', metric: 'roe', min: 15, max: null });
  const off = cond({ id: 'off', on: false, type: 'rs', min: 99 });
  const { rows } = screen({ stocks: [s] }, [rsC, roeC, off], BASE);
  assert.equal(rows.length, 1);
  assert.deepEqual(Object.keys(rows[0].cv).sort(), ['f1', 'r1']);
  assert.equal(rows[0].cv.r1, 50);
  assert.equal(rows[0].cv.f1, 26.2);
  // volHigh with an all-zero history passes (v > 0) but has no ratio: cv is null, key present
  const vol = [...flat(59, 0), 10];
  const [r0] = screen({ stocks: [stock('Z', mkSeries(flat(60, 100), { volume: vol.map((x) => x * 1e6) }))] },
    [cond({ id: 'v', type: 'volHigh', n: 4 })], { exchanges: ['HOSE'], minValueBn: 0 }).rows;
  assert.ok(r0, 'row exists');
  assert.deepEqual(r0.cv, { v: null });
});

test('breakHL value uses the level of the bar that broke (k > 1), not the last bar level', () => {
  const pct = (a, b) => (a / b - 1) * 100;
  // high: break at bar 9 against max high[4..8] = 108; bar 10 raises the last-bar level to 120.
  const cH = [100, 100, 100, 100, 100, 100, 100, 100, 100, 109, 100, 110];
  const hH = [100, 100, 100, 100, 108, 100, 100, 100, 100, 100, 120, 111];
  const sH = stock('S', mkSeries(cH, { high: hH, low: cH.map((x) => x - 5) }));
  const cHigh = cond({ type: 'breakHL', dir: 'high', scope: 'n', n: 5, k: 3, unit: 'D' });
  checkValue(cHigh, sH, {}, pct(110, 108), true);
  // low: mirror. Break at bar 9 against min low[4..8] = 92; bar 10 lowers the last-bar level to 80.
  const cL = [100, 100, 100, 100, 100, 100, 100, 100, 100, 91, 100, 90];
  const lL = [100, 100, 100, 100, 92, 100, 100, 100, 100, 100, 80, 89];
  const sL = stock('S', mkSeries(cL, { high: cL.map((x) => x + 5), low: lL }));
  const cLow = cond({ type: 'breakHL', dir: 'low', scope: 'n', n: 5, k: 3, unit: 'D' });
  checkValue(cLow, sL, {}, pct(90, 92), true);
  // no break: value falls back to the n bars before the last bar (max high[6..10] = 120)
  const sF = stock('S', mkSeries([...cH.slice(0, 11), 100], { high: hH, low: cH.map((x) => x - 5) }));
  checkValue(cHigh, sF, {}, pct(100, 120), false);
});

// ---- step 3b: MA kinds, RSI period, mixed-unit maMa, labels -------------------
const lastOf = (a) => a[a.length - 1];
const pct = (a, b) => (a / b - 1) * 100;
const evv = (c, s) => evalCondition(cond(c), s, {}, { withValue: true });

test('3b: priceMa with ma:ema uses the EMA value; missing ma stays SMA', () => {
  const bumpy = synth(Array.from({ length: 250 }, (_, i) => 100 + i * 0.5 + (i % 5) * 4));
  const px = lastOf(bumpy.close);
  const base = { type: 'priceMa', op: 'above', n: 3, unit: 'D', k: 3 };
  const r = evv({ ...base, ma: 'ema' }, stock('S', bumpy));
  assert.ok(Math.abs(r.value - pct(px, lastOf(ema(bumpy.close, 3)))) < 1e-9);
  const old = evv(base, stock('S', bumpy));
  assert.ok(Math.abs(old.value - pct(px, lastOf(sma(bumpy.close, 3)))) < 1e-9);
  assert.notEqual(r.value, old.value);
});

test('3b: wma and vwma kinds are evaluated with their own series', () => {
  const px = lastOf(uptrend.close);
  const w = evv({ type: 'priceMaDist', ma: 'wma', n: 5, unit: 'D', min: -100, max: 100 }, stock('S', uptrend));
  assert.ok(Math.abs(w.value - pct(px, lastOf(wma(uptrend.close, 5)))) < 1e-9);
  const v = evv({ type: 'maRising', ma: 'vwma', n: 5, lookback: 2, unit: 'D' }, stock('S', uptrend));
  const vs = vwma(uptrend.close, uptrend.volume, 5);
  assert.ok(Math.abs(v.value - pct(lastOf(vs), vs[vs.length - 3])) < 1e-9);
});

test('3b: EMA needs 3n bars before it can judge', () => {
  const short = synth(Array.from({ length: 20 }, (_, i) => 100 + i));
  const c = { type: 'priceMa', ma: 'ema', op: 'above', n: 10, unit: 'D', k: 3 };
  assert.equal(evalCondition(cond(c), stock('S', short)).missing, true);
  assert.equal(evalCondition(cond({ ...c, ma: 'sma' }), stock('S', short)).missing, false);
});

test('3b: rsiRange/rsiCrossUp honour period; missing period means 14', () => {
  const closes = uptrend.close.map((v, i) => v + (i % 7) * 3);
  const s = synth(closes);
  const r7 = evv({ type: 'rsiRange', min: 0, max: 100, period: 7 }, stock('S', s));
  assert.ok(Math.abs(r7.value - lastOf(rsiWilder(closes, 7))) < 1e-9);
  const r14 = evv({ type: 'rsiRange', min: 0, max: 100 }, stock('S', s));
  assert.ok(Math.abs(r14.value - lastOf(rsiWilder(closes, 14))) < 1e-9);
  const x = evv({ type: 'rsiCrossUp', level: 50, k: 3, period: 7 }, stock('S', s));
  assert.ok(Math.abs(x.value - lastOf(rsiWilder(closes, 7))) < 1e-9);
  const tiny = synth(closes.slice(0, 10));
  assert.equal(evalCondition(cond({ type: 'rsiRange', min: 0, max: 100, period: 14 }), stock('S', tiny)).missing, true);
  assert.equal(evalCondition(cond({ type: 'rsiRange', min: 0, max: 100, period: 7 }), stock('S', tiny)).missing, false);
});

test('3b: maMa mixes units and kinds, compares in %, supports range', () => {
  const st = stock('FPT', FPT, 50, { w: FPTW });
  const c = { type: 'maMa', a: 5, unitA: 'D', b: 3, unitB: 'W', op: 'range', min: -100, max: 100, maA: 'sma', maB: 'ema' };
  const want = pct(lastOf(sma(FPT.close, 5)), lastOf(ema(FPTW.close, 3)));
  const r = evv(c, st);
  assert.equal(r.pass, true);
  assert.ok(Math.abs(r.value - want) < 1e-9);
  assert.equal(evv({ ...c, min: want + 1, max: want + 2 }, st).pass, false);
  assert.equal(evv({ ...c, min: want - 1, max: want + 1 }, st).pass, true);
  assert.equal(evv({ ...c, op: '>' }, st).pass, want > 0);
  assert.equal(evv({ ...c, op: '<' }, st).pass, want < 0);
});

test('3b: maMa with an unloaded or short series is missing, never throws', () => {
  const c = { type: 'maMa', a: 5, unitA: 'D', b: 3, unitB: 'W', op: 'range', min: -100, max: 100, maA: 'sma', maB: 'sma' };
  assert.deepEqual(evalCondition(cond(c), stock('FPT', FPT, 50, { w: null })), { pass: false, missing: true });
  assert.equal(evv(c, stock('FPT', FPT)).missing, true);
  const shortW = Object.fromEntries(Object.entries(FPTW).map(([k, v]) => [k, v.slice(0, 2)]));
  assert.equal(evalCondition(cond(c), stock('FPT', FPT, 50, { w: shortW })).missing, true);
  assert.equal(evalCondition(cond({ ...c, maB: 'ema', b: 3 }), stock('FPT', FPT, 50, { w: FPTW.close.length >= 9 ? Object.fromEntries(Object.entries(FPTW).map(([k, v]) => [k, v.slice(0, 5)])) : FPTW })).missing, true);
});

test('3b: old maMa (only unit) behaves as before: sma vs sma on one unit', () => {
  const r = evv({ type: 'maMa', a: 20, op: '>', b: 50, unit: 'D' }, stock('FPT', FPT));
  assert.ok(Math.abs(r.value - pct(lastOf(sma(FPT.close, 20)), lastOf(sma(FPT.close, 50)))) < 1e-9);
});

test('3b: buildRow label and maPct follow the MA kind of the row condition', () => {
  const run = (extra, unit = 'D') => screen({ stocks: [stock('FPT', FPT, 50, { w: FPTW })] },
    [cond({ type: 'priceMa', op: 'above', n: 20, unit, k: 3, ...extra })], { exchanges: ['HOSE'], minValueBn: 0 });
  const e = run({ ma: 'ema' }).rows[0];
  assert.ok(e, 'FPT passes above EMA20');
  assert.equal(e.maLabel, 'EMA20');
  assert.ok(Math.abs(e.maPct - pct(lastOf(FPT.close), lastOf(ema(FPT.close, 20)))) < 1e-9);
  assert.equal(run({}).rows[0].maLabel, 'MA20');
  assert.equal(run({ ma: 'sma' }).rows[0].maLabel, 'MA20');
  const dist = screen({ stocks: [stock('FPT', FPT, 50, { w: FPTW })] },
    [cond({ type: 'priceMaDist', ma: 'wma', n: 20, unit: 'W', min: -100, max: 100 })], { exchanges: ['HOSE'], minValueBn: 0 });
  assert.equal(dist.rows[0].maLabel, 'WMA20 tuần');
});

// ---- rsN: cross-sectional rank ----------------------------------------
const rsnSeries = (r) => synth([...Array(24).fill(100), 100 * (1 + r)]);
const rsnSet = () => [stock('A', rsnSeries(-0.1)), stock('B', rsnSeries(0)), stock('C', rsnSeries(0.1))];

test('rsN screen: only the strongest passes, cv is its rank', () => {
  const r = screen({ stocks: rsnSet() }, [cond({ type: 'rsN', n: 5, min: 60 })], BASE);
  assert.deepEqual(tickers(r), ['C']);
  assert.equal(r.rows[0].cv.x, 99);
});

test('rsN: stock.rsn own field is used, no re-ranking', () => {
  const s = stock('A', rsnSeries(-0.1), 50, { rsn: { 5: 70 } });
  const r = evalCondition(cond({ type: 'rsN', n: 5, min: 60 }), s, {}, { withValue: true });
  assert.deepEqual([r.pass, r.missing, r.value], [true, false, 70]);
});

test('rsN: stock.rsn null is missing', () => {
  const s = stock('A', rsnSeries(0.1), 50, { rsn: { 5: null } });
  const r = evalCondition(cond({ type: 'rsN', n: 5, min: 60 }), s, { rsn: new Map([[5, new Map([['A', 99]])]]) });
  assert.equal(r.missing, true);
});

test('rsN: no rank available is missing', () => {
  assert.equal(evalCondition(cond({ type: 'rsN', n: 5, min: 60 }), stock('A', rsnSeries(0.1))).missing, true);
});

// ---- base: consolidation range ----------------------------------------
const baseW = (high, low) => ({ date: high.map((_, i) => `w${i}`), open: low, high, low, close: low, volume: high.map(() => 1e6) });
const baseStock = (extra = {}) => stock('A', synth([100, 100, 100]), 50, extra);
const baseC = (maxPct, n = 3) => cond({ type: 'base', n, unit: 'W', maxPct });

test('base: range (max high - min low)/min low on the last n bars', () => {
  const s = baseStock({ w: baseW([12, 11, 10.5], [10, 9.8, 10]) });
  const want = ((12 - 9.8) / 9.8) * 100;
  const ok = evalCondition(baseC(23), s, {}, { withValue: true });
  assert.equal(ok.pass, true);
  assert.ok(Math.abs(ok.value - want) < 1e-9);
  assert.equal(evalCondition(baseC(20), s).pass, false);
});

test('base: only the last n bars count, including the last bar', () => {
  const s = baseStock({ w: baseW([50, 12, 11, 10.5], [1, 10, 9.8, 10]) });
  const r = evalCondition(baseC(23), s, {}, { withValue: true });
  assert.equal(r.pass, true);
  assert.ok(Math.abs(r.value - ((12 - 9.8) / 9.8) * 100) < 1e-9);
});

test('base: missing when no series, too short, non-finite or low <= 0', () => {
  assert.equal(evalCondition(baseC(50), baseStock()).missing, true);
  assert.equal(evalCondition(baseC(50, 4), baseStock({ w: baseW([12, 11, 10.5], [10, 9.8, 10]) })).missing, true);
  assert.equal(evalCondition(baseC(50), baseStock({ w: baseW([12, NaN, 10.5], [10, 9.8, 10]) })).missing, true);
  assert.equal(evalCondition(baseC(50), baseStock({ w: baseW([12, 11, 10.5], [10, 0, 10]) })).missing, true);
});

test('base: weekly condition with w null is notLoaded', () => {
  const r = screen({ stocks: [baseStock()] }, [baseC(50)], BASE);
  assert.equal(r.notLoaded, 1);
  assert.equal(r.missing, 0);
});

test('bp: value = bp*100, dat khi trong [min,max]; khong phai so -> thieu du lieu', () => {
  const c = { id: 'b', on: true, type: 'bp', min: 55, max: 100 };
  const st = (bp) => ({ ...stock('FPT', FPT), bp });
  const r = evalCondition(c, st(0.6), {}, { withValue: true });
  assert.equal(r.pass, true);
  assert.ok(Math.abs(r.value - 60) < 1e-9);
  assert.deepEqual(evalCondition(c, st(0.5)), { pass: false, missing: false });
  assert.deepEqual(evalCondition(c, st(1.0)), { pass: true, missing: false });
  for (const bad of [null, undefined, NaN, 'x']) assert.deepEqual(evalCondition(c, st(bad)), { pass: false, missing: true });
  assert.deepEqual(evalCondition(c, stock('FPT', cut(FPT, FPT.date[3]))).missing, true); // khong co bp
  // chi can nen ngay ngan van danh gia duoc (bp khong can chuoi)
  assert.equal(evalCondition(c, { ...stock('X', cut(FPT, FPT.date[3])), bp: 0.7 }).pass, true);
});

test('rsnContext: one ranking per distinct n, only for on rsN conditions; skipped when stocks carry own rsn', () => {
  const set = rsnSet();
  const m = rsnContext(set, [cond({ type: 'rsN', n: 5, min: 60 }), cond({ id: 'y', type: 'rsN', n: 5, min: 10 }),
    cond({ id: 'z', type: 'rsN', n: 3, min: 10 }), cond({ id: 'o', type: 'rsN', n: 7, min: 10, on: false }), cond({ id: 'p', type: 'rsi' })]);
  assert.deepEqual([...m.keys()].sort(), [3, 5]);
  assert.equal(m.get(5).get('C'), 99);
  assert.equal(evalCondition(cond({ type: 'rsN', n: 5, min: 60 }), set[2], { rsn: m }).pass, true);
  const own = set.map((s) => ({ ...s, rsn: { 5: 50 } }));
  assert.equal(rsnContext(own, [cond({ type: 'rsN', n: 5, min: 60 })]).size, 0);
  assert.equal(rsnContext(set, []).size, 0);
});

// ---- open-ended signed ranges: an empty end (null) is "no limit" ----
test('open ends: priceChange, priceMaDist and maMa range accept a null end', () => {
  const dn = mkS({ close: [100, 1, 1, 1, 1, 90] }); // -10% over 5 sessions
  const chg = (min, max) => ({ type: 'priceChange', n: 5, unit: 'D', min, max });
  assert.deepEqual(ev(chg(null, -5), dn), P);
  assert.deepEqual(ev(chg(-5, null), dn), F);
  assert.deepEqual(ev(chg(-20, null), dn), P);
  const up = mkS({ close: [100, 110] }); // SMA1 110 vs SMA2 105: +4,76%
  const mm = (min, max) => ({ type: 'maMa', a: 1, b: 2, unit: 'D', op: 'range', min, max });
  assert.deepEqual(ev(mm(null, 5), up), P);
  assert.deepEqual(ev(mm(null, 4), up), F);
  assert.deepEqual(ev(mm(4, null), up), P);
  const dist = (min, max) => ({ type: 'priceMaDist', n: 2, unit: 'D', min, max });
  assert.deepEqual(ev(dist(null, 0), up), F);
  assert.deepEqual(ev(dist(0, null), up), P);
});
