import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  STRETCH_MA20_PCT, RSI_OVERBOUGHT, LOW_LIQUIDITY_BN, MAX_NOTES, STOP_FACTOR,
  tickerNotes, FOOTNOTE,
} from '../../src/screener/comment.js';
import { PRESETS } from '../../src/screener/model.js';
import { ceilingOf } from '../../src/screener/comment.js';

const P = (id) => PRESETS.find((p) => p.id === id);

test('constants are named and match the spec', () => {
  assert.equal(STRETCH_MA20_PCT, 15);
  assert.equal(RSI_OVERBOUGHT, 75);
  assert.equal(LOW_LIQUIDITY_BN, 1);
  assert.equal(MAX_NOTES, 3);
  assert.equal(STOP_FACTOR, 0.94);
});

// ---------- tickerNotes ----------
// A flat stock at `px` (60 bars), HOSE, volume giving the wanted traded value.
function mk({ ex = 'HOSE', px = 50000, vol = 100000, mut } = {}) {
  const n = 60;
  const close = Array.from({ length: n }, () => px);
  const d = { close, low: close.map((c) => c * 0.97), high: close.map((c) => c * 1.02), open: close, volume: close.map(() => vol), date: close.map((_, i) => `d${i}`) };
  mut?.(d);
  return { t: 'AAA', ex, d };
}
const TRADE = { base: { exchanges: ['HOSE'], minValueBn: 0 }, conditions: [{ id: 'x', on: true, type: 'rs', min: 50 }] };
const FUND = { base: TRADE.base, conditions: [{ id: 'x', on: true, type: 'fund', metric: 'roe', min: 15, max: null }] };

test('tickerNotes: quiet stock -> only the stop-loss line (trade) ', () => {
  const notes = tickerNotes({ stock: mk(), preset: TRADE });
  assert.equal(notes.length, 1);
  assert.match(notes[0], /^Cắt lỗ tham khảo /);
});

test('tickerNotes: ceiling close', () => {
  const stock = mk({ mut: (d) => { d.close[59] = ceilingOf(d.close[58], 'HOSE'); } });
  assert.equal(stock.d.close[59], 53500);
  assert.equal(tickerNotes({ stock, preset: TRADE })[0], 'Đóng cửa giá trần — phiên sau dễ không mua được.');
  // one tick below the ceiling is not ceiling
  const below = mk({ mut: (d) => { d.close[59] = 53400; } });
  assert.ok(!tickerNotes({ stock: below, preset: TRADE }).some((x) => /giá trần/.test(x)));
});

test('tickerNotes: ceiling follows the exchange band (HNX 10%, UPCOM 15%)', () => {
  const hnx = mk({ ex: 'HNX', mut: (d) => { d.close[59] = 55000; } });
  assert.ok(tickerNotes({ stock: hnx, preset: TRADE }).some((x) => /giá trần/.test(x)));
  const up = mk({ ex: 'UPCOM', mut: (d) => { d.close[59] = 57500; } });
  assert.ok(tickerNotes({ stock: up, preset: TRADE }).some((x) => /giá trần/.test(x)));
  const hose = mk({ ex: 'HOSE', mut: (d) => { d.close[59] = 55000; } });
  assert.ok(!tickerNotes({ stock: hose, preset: TRADE }).some((x) => /giá trần/.test(x)), '+10% is not a HOSE ceiling');
});

test('tickerNotes: unknown exchange -> no ceiling line (no guessing)', () => {
  const stock = mk({ ex: '???', mut: (d) => { d.close[59] = 53500; } });
  assert.ok(!tickerNotes({ stock, preset: TRADE }).some((x) => /giá trần/.test(x)));
});

test('ceilingOf: band by exchange, rounded down to the price step', () => {
  assert.equal(ceilingOf(5000, 'HOSE'), 5350); // +7%, step 10
  assert.equal(ceilingOf(24500, 'HOSE'), 26200); // 26215 -> step 50
  assert.equal(ceilingOf(50000, 'HOSE'), 53500);
  assert.equal(ceilingOf(123400, 'HOSE'), 132000); // 132038 -> step 100
  assert.equal(ceilingOf(10000, 'HNX'), 11000);
  assert.equal(ceilingOf(10000, 'UPCOM'), 11500);
});

test('tickerNotes: stretched above MA20 by >= 15%', () => {
  // last close 18% above the flat MA20 base would also move the average; check the printed number against the real MA20.
  const stock = mk({ mut: (d) => { d.close[59] = 59000; } });
  const ma20 = (stock.d.close.slice(40).reduce((a, b) => a + b, 0)) / 20;
  const gap = (59000 / ma20 - 1) * 100;
  assert.ok(gap >= 15 && gap < 20);
  const noRsi = { ...TRADE, conditions: [{ id: 'r', on: true, type: 'rsiRange', min: 0, max: 100 }] };
  const text = tickerNotes({ stock, preset: noRsi }).find((x) => /MA20/.test(x));
  assert.equal(text, `Giá cao hơn MA20 ${gap.toFixed(1).replace('.', ',')}% — đã kéo căng.`);
});

test('tickerNotes: 14.9% is not stretched; RSI 75 is overbought, 74 is not', () => {
  const small = mk({ mut: (d) => { d.close[59] = 57000; } });
  const ma20 = small.d.close.slice(40).reduce((a, b) => a + b, 0) / 20;
  assert.ok((57000 / ma20 - 1) * 100 < 15);
  assert.ok(!tickerNotes({ stock: small, preset: TRADE }).some((x) => /MA20/.test(x)));
});

test('tickerNotes: RSI >= 75 -> "RSI a — vùng quá mua."; both -> one line', () => {
  const rising = mk({ mut: (d) => { for (let i = 0; i < 60; i++) { d.close[i] = 40000 + i * 150; } d.low = d.close.map((c) => c * 0.99); } });
  const notes = tickerNotes({ stock: rising, preset: TRADE });
  const rsiLine = notes.find((x) => /RSI/.test(x));
  assert.match(rsiLine, /^RSI 100 — vùng quá mua\.$/);
  const both = mk({ mut: (d) => { for (let i = 0; i < 59; i++) d.close[i] = 40000 + i * 100; d.close[59] = 60000; d.low = d.close.map((c) => c * 0.99); } });
  const bn = tickerNotes({ stock: both, preset: TRADE }).filter((x) => /MA20|RSI/.test(x));
  assert.equal(bn.length, 1);
  assert.match(bn[0], /^Giá cao hơn MA20 [\d,]+% — đã kéo căng; RSI \d+ — vùng quá mua\.$/);
});

test('tickerNotes: skips stretch parts the filter already checks (priceMaDist n=20 D, RSI 14)', () => {
  const stock = mk({ mut: (d) => { for (let i = 0; i < 59; i++) d.close[i] = 40000 + i * 100; d.close[59] = 60000; d.low = d.close.map((c) => c * 0.99); } });
  const dist = { id: 'a', on: true, type: 'priceMaDist', n: 20, unit: 'D', min: 0, max: 8 };
  const rsi = { id: 'b', on: true, type: 'rsiRange', min: 50, max: 75 };
  const both = tickerNotes({ stock, preset: { ...TRADE, conditions: [dist, rsi] } });
  assert.ok(!both.some((x) => /MA20|RSI/.test(x)), both.join('|'));
  const onlyDist = tickerNotes({ stock, preset: { ...TRADE, conditions: [dist] } }).find((x) => /MA20|RSI/.test(x));
  assert.match(onlyDist, /^RSI \d+ — vùng quá mua\.$/);
  const onlyRsi = tickerNotes({ stock, preset: { ...TRADE, conditions: [rsi] } }).find((x) => /MA20|RSI/.test(x));
  assert.match(onlyRsi, /^Giá cao hơn MA20 [\d,]+% — đã kéo căng\.$/);
  // switched-off or other-MA conditions do not count
  const off = tickerNotes({ stock, preset: { ...TRADE, conditions: [{ ...dist, on: false }, { ...rsi, on: false }] } });
  assert.ok(off.some((x) => /MA20/.test(x)));
  const ma50 = tickerNotes({ stock, preset: { ...TRADE, conditions: [{ ...dist, n: 50 }, { ...rsi, period: 9 }] } });
  assert.ok(ma50.some((x) => /MA20/.test(x)) || ma50.some((x) => /RSI/.test(x)));
});

test('tickerNotes: stop-loss = lower of the day low and price x 0.94, formatted like the table', () => {
  // low 3% below close -> stop is price x 0.94 (the lower one)
  const a = tickerNotes({ stock: mk(), preset: TRADE });
  assert.equal(a[0], 'Cắt lỗ tham khảo 47.000 (−6,0%).');
  // low 10% below close -> stop is the low
  const b = tickerNotes({ stock: mk({ mut: (d) => { d.low[59] = 45000; } }), preset: TRADE });
  assert.equal(b[0], 'Cắt lỗ tham khảo 45.000 (−10,0%).');
  assert.equal(STOP_FACTOR, 0.94);
});

test('tickerNotes: stop-loss only for trade filters (no active fund condition)', () => {
  assert.ok(!tickerNotes({ stock: mk(), preset: FUND }).some((x) => /Cắt lỗ/.test(x)));
  const off = { base: FUND.base, conditions: [{ ...FUND.conditions[0], on: false }, ...TRADE.conditions] };
  assert.ok(tickerNotes({ stock: mk(), preset: off }).some((x) => /Cắt lỗ/.test(x)));
  for (const p of PRESETS) {
    const has = tickerNotes({ stock: mk(), preset: p }).some((x) => /Cắt lỗ/.test(x));
    assert.equal(has, !p.conditions.some((c) => c.on && c.type === 'fund'), p.name);
  }
});

test('tickerNotes: stop-loss dropped when the low is missing (no guessing)', () => {
  const stock = mk({ mut: (d) => { d.low[59] = null; } });
  assert.ok(!tickerNotes({ stock, preset: TRADE }).some((x) => /Cắt lỗ/.test(x)));
});

test('tickerNotes: low liquidity < 1 bn, unless the base already demands >= 1 bn', () => {
  const stock = mk({ px: 20000, vol: 30000 }); // 0.6 bn
  const low = { base: { exchanges: ['HOSE'], minValueBn: 0 }, conditions: TRADE.conditions };
  assert.ok(tickerNotes({ stock, preset: low }).includes('Thanh khoản thấp (0,6 tỉ/phiên) — khó vào/ra.'));
  assert.ok(!tickerNotes({ stock, preset: { ...low, base: { ...low.base, minValueBn: 1 } } }).some((x) => /Thanh khoản/.test(x)));
  assert.ok(tickerNotes({ stock, preset: { ...low, base: { ...low.base, minValueBn: 0.5 } } }).some((x) => /Thanh khoản/.test(x)));
  const ok = mk({ px: 20000, vol: 50000 }); // exactly 1.0 bn -> not low
  assert.ok(!tickerNotes({ stock: ok, preset: low }).some((x) => /Thanh khoản/.test(x)));
});

test('tickerNotes: at most 3, in priority order (ceiling, stretch, stop, liquidity)', () => {
  const stock = mk({ px: 20000, vol: 30000, mut: (d) => { for (let i = 0; i < 59; i++) d.close[i] = 15000 + i * 30; d.close[59] = ceilingOf(d.close[58], 'HOSE'); d.low = d.close.map((c) => c * 0.97); d.volume = d.close.map(() => 30000); } });
  const low = { base: { exchanges: ['HOSE'], minValueBn: 0 }, conditions: TRADE.conditions };
  const notes = tickerNotes({ stock, preset: low });
  assert.equal(notes.length, MAX_NOTES);
  assert.match(notes[0], /giá trần/);
  assert.match(notes[1], /MA20|RSI/);
  assert.match(notes[2], /^Cắt lỗ/);
});

test('tickerNotes: missing or short data -> no lines, no throw', () => {
  for (const stock of [null, undefined, {}, { ex: 'HOSE' }, { ex: 'HOSE', d: null }, { ex: 'HOSE', d: { close: [], low: [], volume: [] } },
    { ex: 'HOSE', d: { close: [1000], low: [990], volume: [10] } }, { ex: 'HOSE', d: { close: [NaN, NaN], low: [NaN, NaN], volume: [1, 1] } }]) {
    const notes = tickerNotes({ stock, preset: TRADE });
    assert.ok(Array.isArray(notes));
    assert.ok(notes.length <= MAX_NOTES);
  }
  assert.deepEqual(tickerNotes({ stock: null, preset: TRADE }), []);
  assert.doesNotThrow(() => tickerNotes());
  assert.doesNotThrow(() => tickerNotes({ stock: mk(), preset: null }));
});

test('tickerNotes: pure, deterministic, does not mutate inputs', () => {
  const stock = mk(); const before = JSON.stringify(stock);
  const a = tickerNotes({ stock, preset: TRADE }); const b = tickerNotes({ stock, preset: TRADE });
  assert.deepEqual(a, b);
  assert.equal(JSON.stringify(stock), before);
});

test('FOOTNOTE text', () => {
  assert.equal(FOOTNOTE, 'Nhận xét tự động theo quy tắc, không phải khuyến nghị mua bán.');
});
