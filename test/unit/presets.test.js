import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PRESETS, validateCondition } from '../../src/screener/model.js';
import { evalCondition, screen } from '../../src/screener/evaluate.js';

const get = (id) => PRESETS.find((p) => p.id === id);
const N = 250;

// Synthetic uptrend: +30/-27 alternating (RSI mid-band), last bar a +2.5% breakout on double volume.
function build({ steps = (i) => (i % 2 ? 30 : -27), lift = 0, lastMult = 1.025, lastVol = 2e6, lastHigh = 10, lastLow = 100, spikeAt = -1 } = {}) {
  const close = [10000];
  for (let i = 1; i < N - 1; i++) close.push(close[i - 1] + steps(i));
  close.push(close[N - 2] * lastMult);
  for (let i = 0; i < lift; i++) close[i] += 3000;
  const last = N - 1;
  return {
    date: close.map((_, i) => `d${i}`),
    open: close,
    close,
    high: close.map((c, i) => (i === last ? c + lastHigh : i === spikeAt ? c + 500 : c + 20)),
    low: close.map((c, i) => (i === last ? c - lastLow : c - 20)),
    volume: close.map((_, i) => (i === last ? lastVol : 1e6)),
  };
}
const rising = build();
const falling = { ...rising, close: rising.close.map((_, i) => 20000 - 10 * i) };
const stockOf = (d, avgrs = 70) => ({ t: 'T', ex: 'HOSE', avgrs, d });
const ctxOf = (vn) => ({ market: { vnindex: vn }, session: '2026-12-16' });
const failedIdx = (conds, st, ctx) => conds.flatMap((c, i) => {
  const r = evalCondition(c, st, ctx);
  assert.equal(r.missing, false, `${c.id} missing`);
  return r.pass ? [] : [i];
});

test('every preset passes validateCondition and carries base and note', () => {
  for (const p of PRESETS) {
    assert.ok(p.base && Array.isArray(p.base.exchanges), p.id);
    for (const c of p.conditions) assert.equal(validateCondition(c), null, `${p.id}/${c.id}`);
  }
});

test('breakoutT: clean stock passes all, each condition broken in turn fails that condition', () => {
  const conds = get('breakoutT').conditions;
  const ctx = ctxOf(rising);
  assert.deepEqual(failedIdx(conds, stockOf(rising), ctx), []);
  const res = screen({ stocks: [stockOf(rising)], market: ctx.market, session: ctx.session }, conds, { exchanges: ['HOSE'], minValueBn: 1 });
  assert.deepEqual(res.rows.map((r) => r.t), ['T']);

  // [index, stock, vnindex, must the failure be the only one]
  const cases = [
    [0, stockOf(rising), falling, true],
    [1, stockOf(build({ lastMult: 0.9 })), rising, false],
    [2, stockOf(build({ lift: 150 })), rising, true],
    [3, stockOf(rising, 50), rising, true],
    [4, stockOf(build({ spikeAt: N - 2 })), rising, true],
    [5, stockOf(build({ lastVol: 1e6 })), rising, true],
    [6, stockOf(build({ lastHigh: 400 })), rising, true],
    [7, stockOf(build({ lastMult: 1.09 })), rising, false],
    [8, stockOf(build({ lastMult: 0.995 })), rising, false],
    [9, stockOf(build({ steps: (i) => (i % 2 ? 40 : -5) })), rising, false],
  ];
  assert.equal(cases.length, conds.length);
  for (const [i, st, vn, only] of cases) {
    const failed = failedIdx(conds, st, ctxOf(vn));
    assert.ok(failed.includes(i), `condition ${i} should fail, failed: ${failed}`);
    if (only) assert.deepEqual(failed, [i], `condition ${i} alone`);
  }
});

test('breakoutTA: clean stock passes all fourteen conditions', () => {
  const conds = get('breakoutTA').conditions;
  assert.equal(conds.length, 14);
  assert.deepEqual(failedIdx(conds, stockOf(rising), ctxOf(rising)), []);
  const weak = failedIdx(conds, stockOf(rising, 65), ctxOf(rising));
  assert.deepEqual(weak, [5]);
});

// ---- Bo dau tu: ma khop va ma truot dung tung dieu kien (spec 13) ----
const withF = (f, { mc = 5000e9, d = rising, avgrs = 70 } = {}) => ({ t: 'T', ex: 'HOSE', avgrs, mc, f, d });
const GOOD_QUALITY = { roe: 20, growth5y: 15, epsGrowth: 12, cfoProfit: 1, cfo: 100, debtEq: 1, ebitInt: 6, pe: 12, roic: 15 };
const GOOD_BANK = { npl: 1, coverage: 150, roe: 18, cir: 35, nim: 4, loanGrowth: 15, pb: 1.5 };
const GOOD_DIV = { div: [{ date: '2026-06-01', pct: 0.1 }], cfoProfit: 1, fcf: 50, debtEq: 0.5, yr: { fcf: [50, -20, 10, null, null] } };
const CTX = ctxOf(rising);

// cases: [condition index, stock]; the stock must fail that condition (and only it when only !== false).
function checkPreset(id, good, cases, { onlyIdx = null } = {}) {
  const conds = get(id).conditions;
  assert.deepEqual(failedIdx(conds, good, CTX), [], `${id}: good stock passes all`);
  const res = screen({ stocks: [good], market: CTX.market, session: CTX.session }, conds, get(id).base);
  assert.deepEqual(res.rows.map((r) => r.t), ['T'], `${id}: matches in screen()`);
  assert.deepEqual(cases.map(([i]) => i).sort((a, b) => a - b), conds.map((_, i) => i), `${id}: one miss case per condition`);
  for (const [i, st, only = true] of cases) {
    const failed = failedIdx(conds, st, CTX);
    assert.ok(failed.includes(i), `${id}: condition ${i} should fail, failed: ${failed}`);
    if (only) assert.deepEqual(failed, [i], `${id}: condition ${i} alone`);
    const miss = screen({ stocks: [st], market: CTX.market, session: CTX.session }, conds, get(id).base);
    assert.deepEqual(miss.rows, [], `${id}: condition ${i} excludes the stock from screen()`);
  }
}

test('quality: ma khop qua het, moi dieu kien pha rieng thi truot dung dieu kien do', () => {
  const g = GOOD_QUALITY;
  const f = (o) => withF({ ...g, ...o });
  checkPreset('quality', withF(g), [
    [0, withF(g, { mc: 2999e9 })],
    [1, f({ roe: 14.9 })],
    [2, f({ growth5y: 11.9 })],
    [3, f({ epsGrowth: 9.9 })],
    [4, f({ cfoProfit: 0.79 })],
    [5, f({ cfo: -1 })],
    [6, f({ debtEq: 2.1 })],
    [7, f({ ebitInt: 3.9 })],
    [8, f({ pe: 21 })],
    [9, withF(g, { d: falling }), false], // ma50 > ma200
    [10, withF(g, { d: falling }), false], // ma200 dang len
    [11, withF(g, { d: build({ lastMult: 1.3 }) })], // gia tren MA50 qua 20%
    [12, withF(g, { avgrs: 54 })],
    [13, f({ roic: 11.9 })],
  ]);
  // Bien: dung nguong thi van khop; PE <= 0 truot.
  assert.deepEqual(failedIdx(get('quality').conditions, withF({ ...g, roe: 15, pe: 20, debtEq: 2, roic: 12 }), CTX), []);
  assert.deepEqual(failedIdx(get('quality').conditions, withF({ ...g, pe: 5 }), CTX), []);
  assert.ok(failedIdx(get('quality').conditions, withF({ ...g, pe: -3 }), CTX).includes(8));
  assert.ok(failedIdx(get('quality').conditions, withF({ ...g, pe: 4.9 }), CTX).includes(8));
});

test('bankQuality: ma khop qua het, moi dieu kien pha rieng thi truot dung dieu kien do', () => {
  const g = GOOD_BANK;
  const f = (o) => withF({ ...g, ...o }, { mc: 20000e9 });
  checkPreset('bankQuality', f({}), [
    [0, f({ npl: 2.1 })],
    [1, f({ coverage: 99 })],
    [2, f({ roe: 14.9 })],
    [3, f({ cir: 46 })],
    [4, f({ nim: 2.4 })],
    [5, f({ loanGrowth: 7 })],
    [6, f({ pb: 2.1 })],
    [7, withF(g, { mc: 14000e9 })],
    [8, withF(g, { mc: 20000e9, d: falling }), false],
    [9, withF(g, { mc: 20000e9, d: falling }), false],
  ]);
  assert.ok(failedIdx(get('bankQuality').conditions, f({ loanGrowth: 31 }), CTX).includes(5)); // tran 30
  assert.ok(failedIdx(get('bankQuality').conditions, f({ pb: -1 }), CTX).includes(6)); // PB <= 0 truot
});

test('cashDividend: ma khop qua het, moi dieu kien pha rieng thi truot dung dieu kien do', () => {
  const g = GOOD_DIV;
  const f = (o) => withF({ ...g, ...o });
  checkPreset('cashDividend', f({}), [
    [0, f({ div: [{ date: '2026-06-01', pct: 0.02 }] })], // ~1,9% < 5%
    [1, f({ cfoProfit: 0.79 })],
    [2, f({ fcf: -1 })],
    [3, f({ debtEq: 1.1 })],
    [4, f({ yr: { fcf: [50, -60, 5, 900, null] } })], // nam moi nhat duong, cong don 3 nam am
  ]);
  // Cong don 3 nam = 0 van khop; thieu mot nam thi khong khop.
  assert.deepEqual(failedIdx(get('cashDividend').conditions, f({ yr: { fcf: [50, -60, 10, null, null] } }), CTX), []);
  const short = f({ yr: { fcf: [50, 60, null, null, null] } });
  assert.deepEqual(screen({ stocks: [short], market: CTX.market, session: CTX.session }, get('cashDividend').conditions, get('cashDividend').base).rows, []);
  // Co tuc ngoai cua so 365 ngay khong tinh.
  assert.ok(failedIdx(get('cashDividend').conditions, f({ div: [{ date: '2025-06-01', pct: 0.1 }] }), CTX).includes(0));
});

test('breakoutT only=false: cac ca 1, 7, 8, 9 truot dieu kien do (cac dieu kien khac co the truot cung)', () => {
  const conds = get('breakoutT').conditions;
  const cases = [
    [1, build({ lastMult: 0.9 })],
    [7, build({ lastMult: 1.09 })],
    [8, build({ lastMult: 0.995 })],
    [9, build({ steps: (i) => (i % 2 ? 40 : -5) })],
  ];
  for (const [i, d] of cases) {
    const failed = failedIdx(conds, stockOf(d), ctxOf(rising));
    assert.ok(failed.includes(i), `condition ${i} should fail, failed: ${failed}`);
    const res = screen({ stocks: [stockOf(d)], market: CTX.market, session: CTX.session }, conds, { exchanges: ['HOSE'], minValueBn: 1 });
    assert.deepEqual(res.rows, [], `condition ${i}: stock excluded`);
  }
});

test('weakMarket: a strong stock passes while VN-Index is under MA50; each condition broken in turn fails', () => {
  const conds = get('weakMarket').conditions;
  assert.deepEqual(get('weakMarket').base, { exchanges: ['HOSE', 'HNX'], minValueBn: 5 });
  // +40/-20 a day from 10000: a year up about 25%, the last 20 sessions up less than 15%
  const up = (o) => build({ steps: (i) => (i % 2 ? 45 : -20), lastMult: 1, ...o });
  const strong = up();
  assert.deepEqual(failedIdx(conds, stockOf(strong, 85), ctxOf(falling)), []);
  const res = screen({ stocks: [stockOf(strong, 85)], market: { vnindex: rising }, session: '2026-12-16' }, conds, { exchanges: ['HOSE'], minValueBn: 1 });
  assert.deepEqual(res.rows, [], 'empty once VN-Index is back above MA50');
  const cases = [
    [0, strong, 85, rising, true],
    [1, up({ lastMult: 0.9 }), 85, falling, false],
    [2, up({ lift: 150 }), 85, falling, false],
    [3, strong, 79, falling, true],
    [4, rising, 85, falling, true],
    [5, up({ lastMult: 0.96 }), 85, falling, false],
    [6, up({ lastMult: 1.1 }), 85, falling, false],
  ];
  assert.equal(cases.length, conds.length);
  for (const [i, d, r, vn, only] of cases) {
    const failed = failedIdx(conds, stockOf(d, r), ctxOf(vn));
    assert.ok(failed.includes(i), `condition ${i} should fail, failed: ${failed}`);
    if (only) assert.deepEqual(failed, [i], `condition ${i} alone`);
  }
});
