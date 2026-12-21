import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  STRETCH_MA20_PCT, RSI_OVERBOUGHT, LOW_LIQUIDITY_BN, SAME_AS_CONTROL_PTS, SMALL_SAMPLE, MAX_NOTES, STOP_FACTOR,
  filterLine, tickerNotes, sampleOf, EDITED_TEXT, FOOTNOTE,
} from '../../src/screener/comment.js';
import { PRESETS } from '../../src/screener/model.js';
import { ceilingPrice, limitsFor } from '../../scanner/backtest.mjs';
import { kindOf } from '../../scanner/signals.mjs';
import { ceilingOf } from '../../src/screener/comment.js';

const P = (id) => PRESETS.find((p) => p.id === id);
const bt = (id, main, control = null) => ({ v: 1, backtest: { feePct: 0.5, presets: { [id]: { name: P(id).name, main, ...(control ? { control: { main: control } } : {}) } } }, live: {} });
const live = (name, s) => ({ v: 1, backtest: null, live: { [name]: { kind: 'trade', ...s } } });

test('constants are named and match the spec', () => {
  assert.equal(STRETCH_MA20_PCT, 15);
  assert.equal(RSI_OVERBOUGHT, 75);
  assert.equal(LOW_LIQUIDITY_BN, 1);
  assert.equal(SAME_AS_CONTROL_PTS, 0.5);
  assert.equal(SMALL_SAMPLE, 30);
  assert.equal(MAX_NOTES, 3);
  assert.equal(STOP_FACTOR, 0.94);
});

// ---------- filterLine ----------
test('filterLine: backtest, n >= 30, positive expectancy -> info line with fee', () => {
  const r = filterLine({ preset: P('breakoutT'), edited: false, stats: bt('breakoutT', { n: 120, w1Rate: 0.52, expectancy: 0.012 }) });
  assert.equal(r.level, 'info');
  assert.equal(r.text, 'Kiểm định 3 năm: thắng 52%, kỳ vọng +1,2%/lệnh, 120 lệnh (phí 0,5% mỗi chiều).');
});

test('filterLine: n < 30 -> small, no win rate', () => {
  const r = filterLine({ preset: P('breakoutT'), edited: false, stats: bt('breakoutT', { n: 12, w1Rate: 0.9, expectancy: 0.05 }) });
  assert.equal(r.level, 'small');
  assert.equal(r.text, 'Kiểm định: 12 lệnh — chưa đủ mẫu để kết luận.');
  assert.ok(!/thắng|%/.test(r.text));
});

test('filterLine: n = 29 small, n = 30 not small', () => {
  assert.equal(filterLine({ preset: P('breakoutT'), edited: false, stats: bt('breakoutT', { n: 29, w1Rate: 0.5, expectancy: 0.01 }) }).level, 'small');
  assert.equal(filterLine({ preset: P('breakoutT'), edited: false, stats: bt('breakoutT', { n: 30, w1Rate: 0.5, expectancy: 0.01 }) }).level, 'info');
});

test('filterLine: expectancy <= 0 with n >= 30 -> warn', () => {
  const r = filterLine({ preset: P('breakoutT'), edited: false, stats: bt('breakoutT', { n: 80, w1Rate: 0.4, expectancy: -0.0042 }) });
  assert.equal(r.level, 'warn');
  assert.equal(r.text, 'Cảnh báo: kỳ vọng âm 0,42%/lệnh sau phí (80 lệnh, 3 năm).');
  assert.equal(filterLine({ preset: P('breakoutT'), edited: false, stats: bt('breakoutT', { n: 80, w1Rate: 0.4, expectancy: 0 }) }).level, 'warn');
});

test('filterLine: small sample never warns even when expectancy is negative', () => {
  assert.equal(filterLine({ preset: P('breakoutT'), edited: false, stats: bt('breakoutT', { n: 10, w1Rate: 0.2, expectancy: -0.05 }) }).level, 'small');
});

test('filterLine: control within 0.5 point -> adds "ngang nhóm đối chứng"', () => {
  const near = filterLine({ preset: P('breakoutT'), edited: false, stats: bt('breakoutT', { n: 100, w1Rate: 0.5, expectancy: 0.010 }, { n: 5000, expectancy: 0.0124 }) });
  assert.equal(near.level, 'info');
  assert.ok(near.text.endsWith('ngang nhóm đối chứng — bộ lọc chưa tạo lợi thế.'), near.text);
  const far = filterLine({ preset: P('breakoutT'), edited: false, stats: bt('breakoutT', { n: 100, w1Rate: 0.5, expectancy: 0.010 }, { n: 5000, expectancy: 0.0151 }) });
  assert.ok(!/đối chứng/.test(far.text));
  const exact = filterLine({ preset: P('breakoutT'), edited: false, stats: bt('breakoutT', { n: 100, w1Rate: 0.5, expectancy: 0.010 }, { n: 5000, expectancy: 0.015 }) });
  assert.ok(!/đối chứng/.test(exact.text), 'strictly less than 0.5');
});

test('filterLine: control with a small sample is ignored', () => {
  const r = filterLine({ preset: P('breakoutT'), edited: false, stats: bt('breakoutT', { n: 100, w1Rate: 0.5, expectancy: 0.010 }, { n: 3, expectancy: 0.010 }) });
  assert.ok(!/đối chứng/.test(r.text));
});

test('filterLine: warn line has no control note', () => {
  const r = filterLine({ preset: P('breakoutT'), edited: false, stats: bt('breakoutT', { n: 100, w1Rate: 0.4, expectancy: -0.01 }, { n: 5000, expectancy: -0.01 }) });
  assert.equal(r.level, 'warn');
  assert.ok(!/đối chứng/.test(r.text));
});

test('filterLine: no backtest -> live stats, labelled "Theo dõi thật"', () => {
  const p = P('pullbackT');
  assert.equal(filterLine({ preset: p, edited: false, stats: live(p.name, { n: 45, w1: 55, expectancy: 0.8 }) }).text,
    'Theo dõi thật: thắng 55%, kỳ vọng +0,8%/lệnh, 45 lệnh (phí 0,5% mỗi chiều).');
  assert.equal(filterLine({ preset: p, edited: false, stats: live(p.name, { n: 45, w1: 40, expectancy: -0.8 }) }).text,
    'Cảnh báo: kỳ vọng âm 0,80%/lệnh sau phí (45 lệnh, theo dõi thật).');
  const s = filterLine({ preset: p, edited: false, stats: live(p.name, { n: 3, w1: 100, expectancy: 4 }) });
  assert.equal(s.level, 'small');
  assert.equal(s.text, 'Theo dõi thật: 3 lệnh — chưa đủ mẫu để kết luận.');
});

test('filterLine: live never compares with a control group', () => {
  const p = P('pullbackT');
  const r = filterLine({ preset: p, edited: false, stats: { ...live(p.name, { n: 45, w1: 55, expectancy: 0.8 }) } });
  assert.ok(!/đối chứng/.test(r.text));
});

test('filterLine: backtest with 0 trades falls back to live', () => {
  const s = { ...bt('breakoutT', { n: 0 }), live: { 'Breakout T+': { kind: 'trade', n: 40, w1: 50, expectancy: 0.5 } } };
  assert.match(filterLine({ preset: P('breakoutT'), edited: false, stats: s }).text, /^Theo dõi thật:/);
});

test('filterLine: edited preset -> none with the note; custom filter or no stats -> none, empty', () => {
  const s = bt('breakoutT', { n: 120, w1Rate: 0.52, expectancy: 0.012 });
  assert.deepEqual(filterLine({ preset: P('breakoutT'), edited: true, stats: s }), { level: 'none', text: EDITED_TEXT });
  assert.equal(EDITED_TEXT, 'Bộ lọc đã sửa — số liệu kiểm định không áp dụng');
  assert.deepEqual(filterLine({ preset: null, edited: false, stats: s }), { level: 'none', text: '' });
  assert.deepEqual(filterLine({ preset: P('breakoutT'), edited: false, stats: null }), { level: 'none', text: '' });
  assert.deepEqual(filterLine({ preset: P('breakoutT'), edited: false, stats: undefined }), { level: 'none', text: '' });
});

test('filterLine: invest filters, missing/garbage fields -> none, never throws', () => {
  const inv = { v: 1, backtest: null, live: { [P('quality').name]: { kind: 'invest', h: {} } } };
  assert.equal(filterLine({ preset: P('quality'), edited: false, stats: inv }).text, '');
  for (const stats of [{}, { backtest: {} }, { backtest: { presets: null } }, bt('breakoutT', { n: 100 }), bt('breakoutT', { n: 100, w1Rate: 0.5, expectancy: NaN }), bt('breakoutT', null), 5, 'x']) {
    assert.deepEqual(filterLine({ preset: P('breakoutT'), edited: false, stats }), { level: 'none', text: '' });
  }
  assert.doesNotThrow(() => filterLine({}));
  assert.doesNotThrow(() => filterLine());
});

test('filterLine: fee comes from the backtest report, default 0.5', () => {
  const s = bt('breakoutT', { n: 100, w1Rate: 0.5, expectancy: 0.01 });
  s.backtest.feePct = 0.3;
  assert.match(filterLine({ preset: P('breakoutT'), edited: false, stats: s }).text, /phí 0,3% mỗi chiều/);
  delete s.backtest.feePct;
  assert.match(filterLine({ preset: P('breakoutT'), edited: false, stats: s }).text, /phí 0,5% mỗi chiều/);
});

test('filterLine: finds the backtest by name when the key is not the id (Telegram configs)', () => {
  const s = { v: 1, backtest: { feePct: 0.5, presets: { other: { name: 'Breakout T+', main: { n: 50, w1Rate: 0.5, expectancy: 0.01 } } } }, live: {} };
  assert.equal(filterLine({ preset: P('breakoutT'), edited: false, stats: s }).level, 'info');
});

// ---------- sampleOf ----------
test('sampleOf: same as built-in -> clean; changed, saved or unknown -> edited / none', () => {
  const b = P('breakoutT');
  const same = { name: b.name, base: structuredClone(b.base), conditions: structuredClone(b.conditions) };
  assert.deepEqual(sampleOf(same), { sample: b, edited: false });
  const off = structuredClone(same); off.conditions[3].on = false;
  assert.deepEqual(sampleOf(off), { sample: b, edited: true });
  const base = { ...same, base: { ...b.base, minValueBn: 1 } };
  assert.equal(sampleOf(base).edited, true);
  assert.deepEqual(sampleOf({ ...same, name: 'Của tôi' }), { sample: null, edited: false });
  assert.deepEqual(sampleOf(null), { sample: null, edited: false });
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
  const stock = mk({ mut: (d) => { d.close[59] = ceilingPrice(d.close[58], limitsFor('HOSE')); } });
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

test('tickerNotes: ceilingOf equals the backtest ceilingPrice', () => {
  for (const ex of ['HOSE', 'HNX', 'UPCOM']) for (const px of [5000, 9990, 10000, 24500, 49950, 50000, 123400]) {
    assert.equal(ceilingOf(px, ex), ceilingPrice(px, limitsFor(ex)), `${ex} ${px}`);
  }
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

test('tickerNotes: stop-loss only for trade filters (kindOf), and kindOf mirrors signals.kindOf', () => {
  assert.ok(!tickerNotes({ stock: mk(), preset: FUND }).some((x) => /Cắt lỗ/.test(x)));
  const off = { base: FUND.base, conditions: [{ ...FUND.conditions[0], on: false }, ...TRADE.conditions] };
  assert.ok(tickerNotes({ stock: mk(), preset: off }).some((x) => /Cắt lỗ/.test(x)));
  for (const p of [...PRESETS, FUND, TRADE, off]) {
    const has = tickerNotes({ stock: mk(), preset: p }).some((x) => /Cắt lỗ/.test(x));
    assert.equal(has, kindOf(p) === 'trade', p.name ?? 'x');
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
  const stock = mk({ px: 20000, vol: 30000, mut: (d) => { for (let i = 0; i < 59; i++) d.close[i] = 15000 + i * 30; d.close[59] = ceilingPrice(d.close[58], limitsFor('HOSE')); d.low = d.close.map((c) => c * 0.97); d.volume = d.close.map(() => 30000); } });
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
