import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  recordSignals, scoreSignals, pendingTickers, BENCH_NOTE, buildStats, statsLines, statsHasContent, emptySignals, kindOf, measure, MAX_RECORDS,
} from '../../scanner/signals.mjs';

const dayStr = (i) => new Date(Date.UTC(2026, 0, 1) + i * 86400000).toISOString().slice(0, 10);
const series = (n, f = (i) => 100 + i) => {
  const close = Array.from({ length: n }, (_, i) => f(i));
  return {
    date: Array.from({ length: n }, (_, i) => dayStr(i)),
    open: close.slice(), high: close.map((x) => x * 1.01), low: close.map((x) => x * 0.99), close, volume: close.map(() => 1e6),
  };
};
const TRADE = { name: 'Breakout T+', conditions: [{ id: 'a', on: true, type: 'rs', min: 60 }] };
const INV = { name: 'Chat luong', conditions: [{ id: 'a', on: true, type: 'fund', metric: 'roe', op: '>', value: 10 }, { id: 'b', on: true, type: 'rs', min: 60 }] };
const rows = (...t) => t.map((x) => ({ t: x, price: 50000 }));

test('kindOf: co dieu kien fund -> invest, con lai -> trade', () => {
  assert.equal(kindOf(INV), 'invest');
  assert.equal(kindOf(TRADE), 'trade');
});

test('recordSignals: dang gon {s,p,t,c}, trung (s,p,t) khong ghi hai lan', () => {
  const vn = series(100);
  const a = recordSignals(emptySignals(), { session: dayStr(50), preset: TRADE, rows: rows('AAA', 'BBB'), vnindex: vn });
  assert.equal(a.recorded, 2);
  assert.deepEqual(a.file.list[0], { s: dayStr(50), p: 'Breakout T+', t: 'AAA', c: 50000, kd: 'trade' });
  const b = recordSignals(a.file, { session: dayStr(50), preset: TRADE, rows: rows('AAA', 'CCC'), vnindex: vn });
  assert.equal(b.recorded, 1);
  assert.equal(b.overlap, 0);
  assert.equal(b.file.list.length, 3);
  assert.equal(a.file.list.length, 2, 'khong sua file cu');
});

test('recordSignals: trade bo qua tin hieu lap trong 15 phien (overlap), du 15 thi ghi', () => {
  const vn = series(100);
  let f = recordSignals(emptySignals(), { session: dayStr(10), preset: TRADE, rows: rows('AAA'), vnindex: vn }).file;
  const r14 = recordSignals(f, { session: dayStr(24), preset: TRADE, rows: rows('AAA'), vnindex: vn });
  assert.equal(r14.recorded, 0);
  assert.equal(r14.overlap, 1);
  assert.equal(r14.file.overlap['Breakout T+'], 1);
  const r15 = recordSignals(f, { session: dayStr(25), preset: TRADE, rows: rows('AAA'), vnindex: vn });
  assert.equal(r15.recorded, 1);
});

test('recordSignals: invest dung 63 phien; khac bo thi khong chan nhau', () => {
  const vn = series(200);
  const f = recordSignals(emptySignals(), { session: dayStr(10), preset: INV, rows: rows('AAA'), vnindex: vn }).file;
  assert.equal(recordSignals(f, { session: dayStr(72), preset: INV, rows: rows('AAA'), vnindex: vn }).overlap, 1);
  assert.equal(recordSignals(f, { session: dayStr(73), preset: INV, rows: rows('AAA'), vnindex: vn }).recorded, 1);
  assert.equal(recordSignals(f, { session: dayStr(11), preset: TRADE, rows: rows('AAA'), vnindex: vn }).recorded, 1);
});

test('recordSignals: thieu VN-Index -> dung ngay lich (21 / 91)', () => {
  let f = recordSignals(emptySignals(), { session: '2026-01-01', preset: TRADE, rows: rows('AAA'), vnindex: null }).file;
  assert.equal(recordSignals(f, { session: '2026-01-21', preset: TRADE, rows: rows('AAA'), vnindex: null }).overlap, 1);
  assert.equal(recordSignals(f, { session: '2026-01-22', preset: TRADE, rows: rows('AAA'), vnindex: null }).recorded, 1);
  f = recordSignals(emptySignals(), { session: '2026-01-01', preset: INV, rows: rows('AAA'), vnindex: null }).file;
  assert.equal(recordSignals(f, { session: '2026-04-01', preset: INV, rows: rows('AAA'), vnindex: null }).overlap, 1);
  assert.equal(recordSignals(f, { session: '2026-04-02', preset: INV, rows: rows('AAA'), vnindex: null }).recorded, 1);
});

test('recordSignals: tran 20000, bo ban ghi da cham xong cu nhat truoc', () => {
  const list = Array.from({ length: MAX_RECORDS }, (_, i) => ({ s: '2025-01-01', p: 'Breakout T+', t: `T${i}`, c: 1, ...(i === 5 ? { r: 1, x: '2025-02-01', k: 'time' } : {}) }));
  const f = { v: 1, list, overlap: {}, kinds: { 'Breakout T+': 'trade' } };
  const out = recordSignals(f, { session: '2026-06-01', preset: TRADE, rows: rows('NEW'), vnindex: null }).file;
  assert.equal(out.list.length, MAX_RECORDS);
  assert.ok(!out.list.some((r) => r.t === 'T5'), 'ban ghi da cham bi bo');
  assert.ok(out.list.some((r) => r.t === 'T0'), 'ban ghi chua cham duoc giu');
  assert.ok(out.list.some((r) => r.t === 'NEW'));
});

const UP = (i) => 20000 + i * 100;
const histOf = (n, f = UP) => new Map([['AAA', { t: 'AAA', ex: 'HOSE', d: series(n, f) }]]);
const sig = (i, extra = {}) => ({ v: 1, list: [{ s: dayStr(i), p: 'Breakout T+', t: 'AAA', c: 1, ...extra }], overlap: {}, kinds: { 'Breakout T+': 'trade' } });

test('scoreSignals trade: moi 10 phien -> open; du 15 phien -> scored voi r/x/k', () => {
  const vn = series(60);
  const open = scoreSignals(sig(20), histOf(31), vn, dayStr(30), { feePct: 0.5 });
  assert.deepEqual([open.scored, open.open, open.noData], [0, 1, 0]);
  assert.equal(open.file.list[0].r, undefined);
  const done = scoreSignals(sig(20), histOf(36), vn, dayStr(35), { feePct: 0.5 });
  assert.deepEqual([done.scored, done.open], [1, 0]);
  const r = done.file.list[0];
  assert.equal(typeof r.r, 'number');
  assert.ok(r.x >= dayStr(21));
  assert.ok(['time', 'stop', 'rule'].includes(r.k));
  // ban dau khong bi sua; cham lai khong tinh lai
  assert.equal(sig(20).list[0].r, undefined);
  const again = scoreSignals(done.file, histOf(40), vn, dayStr(39), {});
  assert.equal(again.scored, 0);
  assert.deepEqual(again.file.list[0], r);
});

test('scoreSignals trade: dung gia theo hist (khong theo c luu), khong vao duoc thi k=gap', () => {
  const vn = series(60);
  const h = histOf(36, (i) => (i === 21 ? 20800 : 20000)); // mo cua phien sau nhay 4% (< tran 7%)
  const out = scoreSignals(sig(20, { c: 999999 }), h, vn, dayStr(35), {});
  assert.equal(out.file.list[0].k, 'gap');
  assert.equal(out.file.list[0].r, undefined);
});

test('scoreSignals: ma mat khoi hist hoac ngay khong co -> open; qua 300 phien -> noData', () => {
  const vn = series(400);
  const none = scoreSignals(sig(20), new Map(), vn, dayStr(100), {});
  assert.deepEqual([none.scored, none.open, none.noData], [0, 1, 0]);
  const old = scoreSignals(sig(20), new Map(), vn, dayStr(330), {});
  assert.deepEqual([old.open, old.noData], [0, 1]);
  assert.equal(old.file.list[0].k, 'noData');
  const s = buildStats({ signals: old.file, presets: [{ name: 'Breakout T+', kind: 'trade' }] });
  assert.equal(s.live['Breakout T+'].n, 0);
  assert.equal(s.live['Breakout T+'].noData, 1);
  const missingDate = scoreSignals({ ...sig(20), list: [{ s: dayStr(45), p: 'Breakout T+', t: 'AAA', c: 1 }] }, histOf(40), vn, dayStr(39), {});
  assert.equal(missingDate.open, 1);
});

const invSig = (i, extra = {}) => ({ v: 1, list: [{ s: dayStr(i), p: 'Chat luong', t: 'AAA', c: 1, ...extra }], overlap: {}, kinds: { 'Chat luong': 'invest' } });

test('scoreSignals invest: 3 thang (63 phien) so VN-Index ra hieu so dung, co phi', () => {
  const vn = series(120, (i) => 1000 + i * 10); // idx: +63*10/ (1000+ 10*10)
  const h = histOf(120, (i) => 100 + i * 2);
  const out = scoreSignals(invSig(10), h, vn, dayStr(119), { feePct: 0.5 });
  const rec = out.file.list[0];
  const fee = 0.005;
  const entry = 100 + 11 * 2; // mo cua phien sau tin hieu (open[idx+1]), khong phai close[idx]
  const stockRet = (((100 + 73 * 2) * (1 - fee) - entry * (1 + fee)) / (entry * (1 + fee))) * 100;
  const idxRet = ((1000 + 730) / (1000 + 100) - 1) * 100;
  assert.ok(Math.abs(rec.h3.ret - stockRet) < 0.01);
  assert.ok(Math.abs(rec.h3.idx - idxRet) < 0.01);
  assert.equal(rec.h6, undefined);
  assert.equal(out.scored, 1);
  assert.equal(out.open, 1, 'con cho 6T/12T');
  // khong tinh lai moc da luu
  const kept = scoreSignals({ ...invSig(10), list: [{ ...rec, h3: { ret: 1, idx: 2 } }] }, h, vn, dayStr(119), {});
  assert.deepEqual(kept.file.list[0].h3, { ret: 1, idx: 2 });
  const s = buildStats({ signals: out.file, presets: [{ name: 'Chat luong', kind: 'invest' }] });
  assert.equal(s.live['Chat luong'].h.h3.n, 1);
  assert.equal(s.live['Chat luong'].h.h3.beatPct, rec.h3.ret - rec.h3.idx > 0 ? 100 : 0);
  assert.equal(s.live['Chat luong'].h.h6.n, 0);
});

test('scoreSignals invest: thieu VN-Index -> van cho', () => {
  const out = scoreSignals(invSig(10), histOf(120), null, dayStr(119), {});
  assert.equal(out.file.list[0].h3, undefined);
  assert.equal(out.open, 1);
});

test('buildStats trade: n, w1, avgWin, avgLoss, expectancy, pf, small', () => {
  const list = [5, -2, 3, -4, 6].map((r, i) => ({ s: dayStr(i), p: 'Breakout T+', t: `T${i}`, c: 1, r, x: dayStr(i + 5), k: 'time' }));
  list.push({ s: dayStr(9), p: 'Breakout T+', t: 'OPEN', c: 1 });
  const s = buildStats({ signals: { v: 1, list, overlap: { 'Breakout T+': 4 }, kinds: { 'Breakout T+': 'trade' } }, presets: [{ name: 'Breakout T+', kind: 'trade' }], at: 123, session: dayStr(20) });
  const l = s.live['Breakout T+'];
  assert.equal(s.v, 1);
  assert.equal(s.at, 123);
  assert.equal(s.backtest, null);
  assert.deepEqual([l.n, l.open, l.overlap, l.small], [5, 1, 4, true]);
  assert.equal(l.w1, 60);
  assert.equal(l.avgWin, 4.67);
  assert.equal(l.avgLoss, -3);
  assert.equal(l.expectancy, 1.6);
  assert.equal(l.pf, 2.33);
  const noLoss = buildStats({ signals: { v: 1, list: [list[0]], overlap: {}, kinds: { 'Breakout T+': 'trade' } }, presets: [] });
  assert.equal(noLoss.live['Breakout T+'].pf, null);
  assert.equal(noLoss.live['Breakout T+'].avgLoss, null);
});

test('statsLines: dinh dang vi-VN, dau tru U+2212, mau nho, khong lenh lo, chua co tin hieu', () => {
  const bt = { presets: { breakoutT: { name: 'Breakout T+', noRsBars: 3, main: { n: 42, w1Rate: 0.52, avgWin: 0.061, avgLoss: -0.034, expectancy: 0.008 } },
    breakoutTA: { name: 'Breakout T+ A+', noRsBars: 0, main: { n: 12, w1Rate: 1, avgWin: 0.05, avgLoss: null, expectancy: 0.05 } } } };
  const live = { 'Breakout T+': { kind: 'trade', n: 5, open: 2, w1: 60, avgWin: 4.7, avgLoss: -3, expectancy: 1.6, small: true },
    'Chat luong': { kind: 'invest', open: 0, h: { h3: { n: 12, beatPct: 58, avgExcess: 2.1, small: true }, h6: { n: 0 }, h12: { n: 0 } } },
    Khac: { kind: 'invest', open: 1, h: { h3: { n: 0 }, h6: { n: 0 }, h12: { n: 0 } } },
    Moi: { kind: 'trade', n: 0, open: 0 } };
  const lines = statsLines({ session: '2026-12-13', backtest: bt, live });
  assert.equal(lines[0], '📊 Hiệu quả bộ lọc (tuần đến 13/12/2026)');
  assert.ok(lines.includes('Backtest 3 năm:'));
  assert.ok(lines.includes('Breakout T+: 42 lệnh · thắng 52% · lãi TB +6,1% / lỗ TB −3,4% · kỳ vọng +0,8%/lệnh (chưa tính RS)'));
  assert.ok(lines.includes('Breakout T+ A+: 12 lệnh · thắng 100% · lãi TB +5,0% / không có lệnh lỗ · kỳ vọng +5,0%/lệnh (mẫu nhỏ)'));
  assert.ok(lines.includes('Theo dõi thực tế:'));
  assert.ok(lines.includes('Breakout T+: 5 lệnh · thắng 60% · lãi TB +4,7% / lỗ TB −3,0% · kỳ vọng +1,6%/lệnh (mẫu nhỏ) · còn mở 2'));
  assert.ok(lines.includes('Chat luong: 3T 12 tín hiệu · hơn VN-Index 58% · vượt TB +2,1% (mẫu nhỏ)'));
  assert.ok(lines.includes('Khac: chưa có tín hiệu đủ hạn'));
  assert.ok(lines.includes('Moi: chưa có tín hiệu đủ hạn'));
  assert.equal(lines.at(-1), 'Mẫu < 30 lệnh: chưa kết luận được. Quá khứ không bảo đảm tương lai.');
  assert.ok(!lines.join('\n').includes('PF'));
});

test('statsLines: gioi han 4096 ky tu, khong cat giua dong, giu dong cuoi', () => {
  const live = {};
  for (let i = 0; i < 400; i++) live[`Bo loc so ${i}`] = { kind: 'trade', n: 0, open: 0 };
  const lines = statsLines({ session: '2026-12-13', backtest: null, live });
  const text = lines.join('\n');
  assert.ok(text.length <= 4096);
  assert.ok(lines.at(-1).startsWith('Mẫu < 30'));
  assert.ok(lines.every((l) => l.startsWith('Bo loc so') || !l.includes('Bo loc so') ));
});

test('statsHasContent', () => {
  assert.equal(statsHasContent({ live: { A: { kind: 'trade', n: 0 } }, backtest: null }), false);
  assert.equal(statsHasContent({ live: { A: { kind: 'trade', n: 1 } }, backtest: null }), true);
  assert.equal(statsHasContent({ live: {}, backtest: { presets: { x: { main: { n: 2 } } } } }), true);
});

test('measure: cham diem + thong ke; backtest hong -> backtest null, live van co', () => {
  const vn = series(60);
  const hist = { stocks: [{ t: 'AAA', ex: 'HOSE', d: series(36, UP), rs: [] }], market: { vnindex: vn } };
  const ok = measure({ file: sig(20), hist, presets: [TRADE], session: dayStr(35), at: 1, backtestPresets: [] });
  assert.equal(ok.counts.scored, 1);
  assert.equal(ok.stats.live['Breakout T+'].n, 1);
  const bad = measure({ file: sig(20), hist, presets: [TRADE], session: dayStr(35), at: 1, backtestPresets: [{ id: 'x', name: 'x', base: {}, conditions: [{}] }].map((p) => { Object.defineProperty(p, 'conditions', { get() { throw new Error('boom'); } }); return p; }) });
  assert.equal(bad.stats.backtest, null);
  assert.equal(bad.backtestFailed, true);
  assert.equal(bad.stats.live['Breakout T+'].n, 1);
});

// ---------- Fix round 1 ----------

test('kindOf: dieu kien fund da tat -> trade', () => {
  assert.equal(kindOf({ name: 'x', conditions: [{ id: 'a', on: false, type: 'fund' }, { id: 'b', on: true, type: 'rs', min: 1 }] }), 'trade');
  assert.equal(kindOf({ name: 'x', conditions: [{ id: 'a', on: true, type: 'fund' }] }), 'invest');
});

test('buildStats: bench price + ghi chu; tin chi co ghi chu khi co dong invest', () => {
  const inv = buildStats({ signals: emptySignals(), presets: [{ name: 'Chat luong', kind: 'invest' }], session: '2026-12-13' });
  assert.equal(inv.bench, 'price');
  assert.equal(inv.benchNote, 'VN-Index chưa cộng cổ tức nên mức vượt có thể cao hơn thực tế khoảng 1–2%/năm');
  assert.ok(statsLines(inv).includes(BENCH_NOTE));
  assert.equal(statsLines(inv).filter((l) => l === BENCH_NOTE).length, 1);
  const tr = buildStats({ signals: emptySignals(), presets: [{ name: 'Breakout T+', kind: 'trade' }], session: '2026-12-13' });
  assert.ok(!statsLines(tr).includes(BENCH_NOTE));
  assert.equal(tr.benchNote, BENCH_NOTE);
});

test('buildStats invest: dem theo cua so khong chong lan (63 phien x4 -> h3 4, h6 2, h12 1)', () => {
  const vn = series(400);
  const list = [0, 63, 126, 189].map((i) => ({ s: dayStr(i), p: 'Chat luong', t: 'AAA', c: 1, kd: 'invest', h3: { ret: 5, idx: 1 }, h6: { ret: 5, idx: 1 }, h12: { ret: 5, idx: 1 } }));
  const f = { v: 1, list, overlap: {}, kinds: { 'Chat luong': 'invest' } };
  const s = buildStats({ signals: f, presets: [{ name: 'Chat luong', kind: 'invest' }], vnindex: vn });
  assert.deepEqual([s.live['Chat luong'].h.h3.n, s.live['Chat luong'].h.h6.n, s.live['Chat luong'].h.h12.n], [4, 2, 1]);
  const nv = buildStats({ signals: f, presets: [{ name: 'Chat luong', kind: 'invest' }] });
  assert.deepEqual([nv.live['Chat luong'].h.h3.n, nv.live['Chat luong'].h.h6.n, nv.live['Chat luong'].h.h12.n], [2, 2, 1], 'ngay lich du phong (91/182/364 ngay)');
});

test('buildStats: bo bi go khoi cau hinh van con trong thong ke khi con ban ghi', () => {
  const f = { v: 1, list: [{ s: dayStr(1), p: 'Cu', t: 'AAA', c: 1, r: 2, x: dayStr(9), k: 'time' }], overlap: {}, kinds: { Cu: 'trade' } };
  const s = buildStats({ signals: f, presets: [{ name: 'Moi', kind: 'trade' }] });
  assert.equal(s.live.Cu.n, 1);
  assert.ok(statsLines(s).some((l) => l.startsWith('Cu: 1 lệnh')));
});

test('buildStats: doi loai bo -> ban ghi trade cu khong bi dem la invest', () => {
  const f = { v: 1, list: [{ s: dayStr(1), p: 'X', t: 'AAA', c: 1, kd: 'trade', r: 2, x: dayStr(9), k: 'time' }, { s: dayStr(300), p: 'X', t: 'BBB', c: 1, kd: 'invest', h3: { ret: 3, idx: 1 } }], overlap: {}, kinds: { X: 'invest' } };
  const inv = buildStats({ signals: f, presets: [{ name: 'X', kind: 'invest' }] });
  assert.equal(inv.live.X.h.h3.n, 1);
  const tr = buildStats({ signals: f, presets: [{ name: 'X', kind: 'trade' }] });
  assert.equal(tr.live.X.n, 1);
  // cham diem: ban ghi trade cu da xong khong bi them moc invest
  const sc = scoreSignals(f, histOf(400), series(400), dayStr(399), {});
  assert.equal(sc.file.list[0].h3, undefined);
});

test('scoreSignals: qua 300 phien van chua cham -> noData (invest, thieu VN-Index; trade); dong live bao thieu du lieu', () => {
  const inv = scoreSignals(invSig(10), histOf(600), null, dayStr(599), {});
  assert.equal(inv.file.list[0].k, 'noData');
  assert.equal(inv.noData, 1);
  const inv2 = scoreSignals(invSig(10), histOf(400, (i) => (i > 10 ? NaN : 100 + i)), series(400), dayStr(399), {});
  assert.equal(inv2.file.list[0].h3, undefined);
  assert.equal(inv2.file.list[0].k, 'noData');
  const tr = scoreSignals(sig(20), histOf(30), series(400), dayStr(399), {});
  assert.equal(tr.file.list[0].k, 'noData');
  const st = buildStats({ signals: inv.file, presets: [{ name: 'Chat luong', kind: 'invest' }], session: dayStr(399) });
  assert.ok(statsLines(st).some((l) => l.endsWith(' · thiếu dữ liệu 1')));
  const st2 = buildStats({ signals: tr.file, presets: [{ name: 'Breakout T+', kind: 'trade' }], session: dayStr(399) });
  assert.ok(statsLines(st2).some((l) => l === 'Breakout T+: chưa có tín hiệu đủ hạn · thiếu dữ liệu 1'));
});

test('pendingTickers: chi ma co ban ghi chua cham xong', () => {
  const f = { v: 1, list: [{ s: 'a', p: 'P', t: 'DONE', c: 1, r: 1, k: 'time' }, { s: 'a', p: 'P', t: 'OPEN', c: 1 }], overlap: {}, kinds: { P: 'trade' } };
  assert.deepEqual([...pendingTickers(f)], ['OPEN']);
});

test('measure: skipBacktest giu backtest cu va khong chay backtest', () => {
  const vn = series(60);
  const hist = { stocks: [{ t: 'AAA', ex: 'HOSE', d: series(36, UP), rs: [] }], market: { vnindex: vn } };
  const prev = { presets: { x: { name: 'x', main: { n: 3 } } } };
  const m = measure({ file: sig(20), hist, presets: [TRADE], session: dayStr(35), at: 1, skipBacktest: true, prevBacktest: prev });
  assert.equal(m.stats.backtest, prev);
  assert.equal(measure({ file: sig(20), hist, presets: [TRADE], session: dayStr(35), at: 1, skipBacktest: true }).stats.backtest, null);
});
