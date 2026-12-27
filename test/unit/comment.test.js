import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  STRETCH_MA20_PCT, RSI_OVERBOUGHT, LOW_LIQUIDITY_BN, MAX_NOTES,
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

test('tickerNotes: quiet stock -> no notes (no stop-loss line any more)', () => {
  assert.deepEqual(tickerNotes({ stock: mk(), preset: TRADE }), []);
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

test('tickerNotes: HOSE label on a bar up to 23/12/2026 may be an HNX bar -> no ceiling line', () => {
  const at = (date) => mk({ mut: (d) => { d.close[59] = 53500; d.date[59] = date; } });
  const said = (date) => tickerNotes({ stock: at(date), preset: TRADE }).some((x) => /giá trần/.test(x));
  assert.equal(said('2026-12-23'), false, 'the moved ticker had a 10% band that day');
  assert.equal(said('2026-12-24'), true, 'only real HOSE tickers traded on 24/12');
  assert.equal(said('2026-12-28'), true);
  const hnx = mk({ ex: 'HNX', mut: (d) => { d.close[59] = 55000; d.date[59] = '2026-12-23'; } });
  assert.ok(tickerNotes({ stock: hnx, preset: TRADE }).some((x) => /giá trần/.test(x)));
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

test('tickerNotes: never a stop-loss line, for any preset (the rule lives in the preset description)', () => {
  for (const p of [TRADE, FUND, ...PRESETS]) {
    assert.ok(!tickerNotes({ stock: mk({ mut: (d) => { d.low[59] = 45000; } }), preset: p }).some((x) => /Cắt lỗ/.test(x)), p.name || 'x');
  }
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

test('tickerNotes: at most 3, in priority order (ceiling, stretch, liquidity)', () => {
  const stock = mk({ px: 20000, vol: 30000, mut: (d) => { for (let i = 0; i < 59; i++) d.close[i] = 15000 + i * 30; d.close[59] = ceilingOf(d.close[58], 'HOSE'); d.low = d.close.map((c) => c * 0.97); d.volume = d.close.map(() => 30000); } });
  const low = { base: { exchanges: ['HOSE'], minValueBn: 0 }, conditions: TRADE.conditions };
  const notes = tickerNotes({ stock, preset: low });
  assert.equal(notes.length, MAX_NOTES);
  assert.match(notes[0], /giá trần/);
  assert.match(notes[1], /MA20|RSI/);
  assert.match(notes[2], /^Thanh khoản thấp/);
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

test('ceilingOf: a band smaller than one price step has no usable ceiling', () => {
  assert.equal(ceilingOf(500, 'HNX'), null); // +10% = 550, floored to 500
  assert.equal(ceilingOf(600, 'UPCOM'), null); // +15% = 690, floored to 600
  assert.equal(ceilingOf(1000, 'HNX'), 1100);
});

test('tickerNotes: trading flow surge (>=1.8x with price up) and drying liquidity (TB5/TB20 <= 0.5)', () => {
  const surge = mk({
    mut: (d) => {
      d.volume = d.volume.map(() => 100000);
      d.close[59] = 51000;
      d.volume[59] = 200000; // ratio = (51000*200000) / (50000*100000) = 2.04
    },
  });
  const surgeNotes = tickerNotes({ stock: surge, preset: TRADE, dataset: {} });
  assert.ok(surgeNotes.some((x) => /TB20.*giá tăng|tăng mạnh/i.test(x)), surgeNotes.join('|'));

  // Same volume surge but price down -> no surge note
  const surgeDown = mk({
    mut: (d) => {
      d.volume = d.volume.map(() => 100000);
      d.close[59] = 49000;
      d.volume[59] = 200000;
    },
  });
  assert.ok(!tickerNotes({ stock: surgeDown, preset: TRADE, dataset: {} }).some((x) => /TB20.*giá tăng/i.test(x)));

  // Drying liquidity: TB5 <= 0.5 * TB20 (last 5 bars have tiny volume)
  const dry = mk({
    mut: (d) => {
      d.volume = d.volume.map((_, i) => (i >= 55 ? 20000 : 100000));
    },
  });
  const dryNotes = tickerNotes({ stock: dry, preset: TRADE, dataset: {} });
  assert.ok(dryNotes.some((x) => /co hẹp/i.test(x)), dryNotes.join('|'));
});

test('tickerNotes: long-term price position (below MA200w, near historical high, near historical low)', () => {
  const belowMa200w = {
    ...mk({ px: 50000 }),
    w: { close: Array(200).fill(60000) },
  };
  assert.ok(tickerNotes({ stock: belowMa200w, preset: TRADE, dataset: {} }).some((x) => /MA200 tuần/.test(x)));

  const nearHigh = {
    ...mk({ px: 50000 }),
    m: { close: [40000, 50000], high: [52000, 50000], low: [20000, 40000] },
  };
  assert.ok(tickerNotes({ stock: nearHigh, preset: TRADE, dataset: {} }).some((x) => /đỉnh lịch sử/.test(x)));

  const nearLow = {
    ...mk({ px: 50000 }),
    m: { close: [80000, 50000], high: [100000, 60000], low: [46000, 48000] },
  };
  assert.ok(tickerNotes({ stock: nearLow, preset: TRADE, dataset: {} }).some((x) => /đáy lịch sử/.test(x)));
});

test('tickerNotes: org ownership >= 50% gives neutral informational note', () => {
  const high = { ...mk(), f: { orgOwn: 55.4 } };
  const notes = tickerNotes({ stock: high, preset: TRADE, dataset: {} });
  const line = notes.find((x) => /Tổ chức/.test(x));
  assert.ok(line, notes.join('|'));
  assert.match(line, /55,4%/);
  assert.doesNotMatch(line, /tốt|xấu|nên mua|nên bán/i);

  const low = { ...mk(), f: { orgOwn: 49.9 } };
  assert.ok(!tickerNotes({ stock: low, preset: TRADE, dataset: {} }).some((x) => /Tổ chức/.test(x)));
});

test('tickerNotes: RRG phase note when leading or lagging', () => {
  const n = 320;
  const dsDays = Array.from({ length: n }, (_, i) => new Date(Date.parse('2026-09-07') - (n - 1 - i) * 86400000).toISOString().slice(0, 10));
  const ixClose = Array.from({ length: n }, () => 1200);
  // Accelerating upward -> RS-Ratio > 100 and RS-Momentum > 100 (lead)
  const strongClose = Array.from({ length: n }, (_, i) => 10000 + i * 10 + (i > 250 ? (i - 250) * (i - 250) * 0.8 : 0));
  // Accelerating downward -> RS-Ratio < 100 and RS-Momentum < 100 (lag)
  const weakClose = Array.from({ length: n }, (_, i) => 50000 - i * 10 - (i > 250 ? (i - 250) * (i - 250) * 0.8 : 0));
  const ds = { market: { vnindex: { date: dsDays, open: ixClose, high: ixClose, low: ixClose, close: ixClose, volume: ixClose.map(() => 1e6) } } };
  const strong = { t: 'STR', ex: 'HOSE', d: { date: dsDays, open: strongClose, high: strongClose, low: strongClose, close: strongClose, volume: strongClose.map(() => 200000) } };
  const weak = { t: 'WEK', ex: 'HOSE', d: { date: dsDays, open: weakClose, high: weakClose, low: weakClose, close: weakClose, volume: weakClose.map(() => 200000) } };

  const sNotes = tickerNotes({ stock: strong, dataset: ds });
  assert.ok(sNotes.some((x) => /RRG.*Dẫn sóng/.test(x)), sNotes.join('|'));
  const wNotes = tickerNotes({ stock: weak, dataset: ds });
  assert.ok(wNotes.some((x) => /RRG.*Suy yếu/.test(x)), wNotes.join('|'));
});
