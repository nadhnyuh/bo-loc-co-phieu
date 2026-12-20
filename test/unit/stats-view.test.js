import { test } from 'node:test';
import assert from 'node:assert/strict';
import { describeStats, EMPTY_STATS_TEXT } from '../../src/ui/stats-view.js';

const main = (o = {}) => ({ n: 40, open: 2, w1Rate: 0.55, avgWin: 0.06, avgLoss: -0.03, expectancy: 0.0125, profitFactor: 2.2, ...o });
const bt = (presets, extra = {}) => ({ feePct: 0.5, noRs: false, range: { from: '2023-12-01', to: '2026-12-15' }, warnings: ['chỉ có mã còn niêm yết hiện nay'], presets, ...extra });
const trade = (o = {}) => ({ kind: 'trade', n: 35, open: 1, w1: 54.3, avgWin: 5.5, avgLoss: -3.1, expectancy: 1.2, pf: 1.8, overlap: 2, small: false, ...o });
const stats = (o = {}) => ({ v: 1, at: 1, session: '2026-12-13', backtest: null, live: {}, ...o });
const text = (d) => JSON.stringify(d);

test('null stats -> the first-Sunday message', () => {
  assert.equal(describeStats(null).empty, EMPTY_STATS_TEXT);
  assert.match(EMPTY_STATS_TEXT, /Chưa có thống kê — sẽ có sau lượt chạy chủ nhật đầu tiên/);
});

test('backtest row: percentages in vi-VN, fractions scaled, profit factor shown', () => {
  const d = describeStats(stats({ backtest: bt({ a: { name: 'Breakout T+', main: main(), noRsBars: 0, warnings: [] } }) }));
  const row = d.backtest.rows[0];
  assert.equal(row.name, 'Breakout T+');
  const c = Object.fromEntries(row.cells);
  assert.equal(c['Số lệnh'], '40');
  assert.equal(c['Thắng'], '55%');
  assert.equal(c['Lãi TB'], '+6,0%');
  assert.equal(c['Lỗ TB'], '−3,0%');
  assert.equal(c['Kỳ vọng/lệnh'], '+1,3%');
  assert.equal(c['PF'], '2,20');
  assert.deepEqual(row.warnings, []);
  assert.match(d.backtest.range, /01\/12\/2023/);
});

test('null avgLoss / avgWin / pf use words, never "null" or "NaN"', () => {
  const d = describeStats(stats({ backtest: bt({ a: { name: 'A', main: main({ avgLoss: null, profitFactor: null }), noRsBars: 0, warnings: [] }, b: { name: 'B', main: main({ avgWin: null }), noRsBars: 0, warnings: [] } }) }));
  const [a, b] = d.backtest.rows.map((r) => Object.fromEntries(r.cells));
  assert.equal(a['Lỗ TB'], 'không có lệnh lỗ');
  assert.equal(a.PF, 'không có lệnh lỗ');
  assert.equal(b['Lãi TB'], 'không có lệnh lãi');
  assert.ok(!/null|NaN|undefined/.test(text(d.backtest)));
});

test('n < 30 warns "mẫu nhỏ"; noRs warns "chưa tính RS"', () => {
  const d = describeStats(stats({ backtest: bt({ a: { name: 'A', main: main({ n: 12 }), noRsBars: 3, warnings: [] }, b: { name: 'B', main: main({ n: 30 }), noRsBars: 0, warnings: [] } }, { noRs: true }) }));
  assert.ok(d.backtest.rows[0].warnings.includes('mẫu nhỏ'));
  assert.ok(d.backtest.rows[0].warnings.includes('chưa tính RS'));
  assert.deepEqual(d.backtest.rows[1].warnings, []);
  assert.ok(!d.backtest.notes.includes('chưa tính RS'));
  assert.ok(d.backtest.notes.some((n) => n.startsWith('chưa tính RS: ') && n.includes('lỏng hơn')));
});

test('nhan phi ghi ro moi chieu va khu hoi gap doi', () => {
  const d = describeStats(stats({ backtest: bt({ a: { name: 'A', main: main(), noRsBars: 0, warnings: [] } }) }));
  assert.equal(d.backtest.fee, 'Phí giả định 0,5% mỗi chiều (mua và bán), khứ hồi khoảng 1%');
});

test('backtest with no closed trades, and backtest null', () => {
  const d = describeStats(stats({ backtest: bt({ a: { name: 'A', main: main({ n: 0, w1Rate: null, avgWin: null, avgLoss: null, expectancy: null, profitFactor: null }), noRsBars: 0, warnings: [] } }) }));
  assert.equal(d.backtest.rows[0].cells.length, 0);
  assert.match(d.backtest.rows[0].empty, /chưa có lệnh/);
  assert.match(describeStats(stats()).backtest.missing, /chưa tính được/);
});

test('live trade stats: raw percent values, small sample, still-open count', () => {
  const d = describeStats(stats({ live: { 'Breakout T+': trade({ n: 10, small: true, avgLoss: null, pf: null }) } }));
  const row = d.live.rows[0];
  const c = Object.fromEntries(row.cells);
  assert.equal(c['Thắng'], '54%');
  assert.equal(c['Lãi TB'], '+5,5%');
  assert.equal(c['Lỗ TB'], 'không có lệnh lỗ');
  assert.equal(c['Còn mở'], '1');
  assert.ok(row.warnings.includes('mẫu nhỏ'));
});

test('live with zero closed trades says no matured trades yet', () => {
  const d = describeStats(stats({ live: { A: trade({ n: 0, w1: null, avgWin: null, avgLoss: null, expectancy: null, pf: null, small: true, open: 4 }) } }));
  assert.match(d.live.rows[0].empty, /chưa có lệnh đủ hạn/);
  assert.match(d.live.rows[0].empty, /còn mở 4/);
});

test('live invest stats: horizons with beat percentage and excess return', () => {
  const h = (n) => ({ n, beatPct: n ? 60 : null, avgExcess: n ? 2.5 : null, small: n < 30 });
  const d = describeStats(stats({ live: { 'Đầu tư': { kind: 'invest', open: 3, noData: 0, overlap: 0, small: true, h: { h3: h(5), h6: h(0), h12: h(0) } } } }));
  const row = d.live.rows[0];
  assert.equal(row.kind, 'invest');
  assert.equal(row.horizons[0].label, '3 tháng');
  assert.match(row.horizons[0].text, /5 tín hiệu · hơn VN-Index 60% · vượt TB \+2,5%/);
  assert.match(row.horizons[1].text, /chưa có tín hiệu đủ hạn/);
  assert.ok(row.warnings.includes('mẫu nhỏ'));
});

test('footer warns about sample size and the past', () => {
  assert.match(describeStats(stats()).footer, /Mẫu < 30 lệnh/);
});

// ---- fix round 1: scanner caveats, fixture shaped like buildStats output ----
import { buildStats, BENCH_NOTE } from '../../scanner/signals.mjs';

test('per-preset backtest warnings, benchNote and noData counts are shown', () => {
  const s = stats({
    bench: 'price', benchNote: BENCH_NOTE,
    backtest: bt({ a: { name: 'A', main: main(), noRsBars: 0, warnings: ['lệnh còn mở ở cuối dữ liệu bị loại khỏi thống kê', 'mẫu nhỏ, chưa kết luận được', 'chưa tính RS'] } }),
    live: {
      T: trade({ noData: 3 }),
      Z: trade({ n: 0, open: 2, noData: 4, w1: null, avgWin: null, avgLoss: null, expectancy: null, pf: null }),
      I: { kind: 'invest', open: 1, noData: 2, overlap: 0, small: true, h: { h3: { n: 0, beatPct: null, avgExcess: null, small: true }, h6: { n: 0, beatPct: null, avgExcess: null, small: true }, h12: { n: 0, beatPct: null, avgExcess: null, small: true } } },
    },
  });
  const d = describeStats(s);
  assert.deepEqual(d.backtest.rows[0].notes, ['lệnh còn mở ở cuối dữ liệu bị loại khỏi thống kê']);
  assert.equal(d.benchNote, BENCH_NOTE);
  const [t, z, i] = d.live.rows;
  assert.equal(t.noData, 3);
  assert.match(z.empty, /thiếu dữ liệu 4/);
  assert.equal(i.noData, 2);
});

test('benchNote only when an invest entry exists; real buildStats output is accepted', () => {
  assert.equal(describeStats(stats({ benchNote: BENCH_NOTE, live: { T: trade() } })).benchNote, null);
  const real = buildStats({ backtest: null, signals: { v: 1, list: [], kinds: { P: 'trade', Q: 'invest' } }, presets: [{ name: 'P', kind: 'trade' }, { name: 'Q', kind: 'invest' }], at: 1, session: '2026-12-13' });
  const d = describeStats(real);
  assert.equal(d.live.rows.length, 2);
  assert.equal(d.benchNote, BENCH_NOTE);
  assert.ok(!/null|NaN|undefined/.test(JSON.stringify(d)));
});
