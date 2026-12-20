import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  simulateTrade, runBacktest, findSignals, marketAtFactory, limitsFor, ceilingPrice, floorPrice,
  summarize, describeSims, medianDate, controlPreset,
} from '../../scanner/backtest.mjs';
import { PRESETS } from '../../src/screener/model.js';
import { screen } from '../../src/screener/evaluate.js';
import { rankReturnsByDate } from '../../src/screener/rank.js';
import { scanSignals } from '../../scanner/backtest.mjs';

const FEE = 0.005;
const RT = (buy, sell) => (sell * (1 - FEE) - buy * (1 + FEE)) / (buy * (1 + FEE));

// Chuoi tong hop: 30 nen di ngang 20000, nen tin hieu t = 29 (dong 20000, day 19800), sau do cac nen cho truoc.
// Moi phan tu `after` = [open, close] hoac [open, close, low].
const T = 29;
function build(after, { signalLow = 19800, signalClose = 20000 } = {}) {
  const s = { date: [], open: [], high: [], low: [], close: [], volume: [] };
  const push = (o, c, l) => {
    const i = s.date.length;
    s.date.push(`2026-01-${String(1 + (i % 28)).padStart(2, '0')}#${i}`);
    s.open.push(o); s.close.push(c);
    s.high.push(Math.max(o, c)); s.low.push(l ?? Math.min(o, c)); s.volume.push(1000);
  };
  for (let i = 0; i < T; i++) push(20000, 20000);
  push(signalClose, signalClose, signalLow);
  for (const [o, c, l] of after) push(o, c, l);
  return s;
}
const flat = (n, px = 20000) => Array.from({ length: n }, () => [px, px]);
const sim = (after, over = {}) => simulateTrade({ series: build(after, over.build), t: T, feePct: 0.5, limits: limitsFor('HOSE'), ...over.args });

test('limitsFor: bien theo san', () => {
  assert.equal(limitsFor('HOSE').band, 0.07);
  assert.equal(limitsFor('HNX').band, 0.10);
  assert.equal(limitsFor('UPCOM').band, 0.15);
});

test('gap +3,5% -> khong vao (gap); +3% dung van vao', () => {
  const r = sim([[20700, 20700], ...flat(15)]);
  assert.equal(r.entered, false);
  assert.equal(r.reason, 'gap');
  const ok = sim([[20600, 20600], ...flat(15)]);
  assert.equal(ok.entered, true);
});

test('ccham tran -> khong vao (ceiling) theo tung san, ceiling xet truoc gap', () => {
  // HOSE: 20000*1.07 = 21400 (buoc 50)
  let r = sim([[21400, 21400], ...flat(15)]);
  assert.equal(r.reason, 'ceiling');
  // 21350 < tran nhung > +3% -> gap
  r = sim([[21350, 21350], ...flat(15)]);
  assert.equal(r.reason, 'gap');
  // HNX: tran 22000
  r = simulateTrade({ series: build([[22000, 22000], ...flat(15)]), t: T, feePct: 0.5, limits: limitsFor('HNX') });
  assert.equal(r.reason, 'ceiling');
  // UPCOM: tran 23000
  r = simulateTrade({ series: build([[23000, 23000], ...flat(15)]), t: T, feePct: 0.5, limits: limitsFor('UPCOM') });
  assert.equal(r.reason, 'ceiling');
  // tran lam tron xuong theo buoc gia: HOSE 10000 -> 10700 -> buoc 50 -> 10700
  // (gia 10120*1.07=10828.4 -> 10800)
  const s = build([[10800, 10800], ...flat(15, 10800)], { build: undefined });
  for (let i = 0; i <= T; i++) { s.open[i] = 10120; s.close[i] = 10120; s.high[i] = 10120; s.low[i] = 10120; }
  r = simulateTrade({ series: s, t: T, feePct: 0.5, limits: limitsFor('HOSE') });
  assert.equal(r.reason, 'ceiling');
});

test('thieu nen t+1 -> noData', () => {
  const r = simulateTrade({ series: build([]), t: T, feePct: 0.5, limits: limitsFor('HOSE') });
  assert.deepEqual([r.entered, r.reason], [false, 'noData']);
});

test('dong cua t+1 duoi cat lo -> ban dong cua t+3', () => {
  // cat lo = min(19800, 20000*0.94=18800) = 18800
  const r = sim([[20000, 18700], [18800, 18900], [18900, 18600], [18500, 18000], ...flat(12, 18000)]);
  assert.equal(r.entered, true);
  assert.equal(r.buyIdx, T + 1);
  assert.equal(r.exitIdx, T + 3);
  assert.equal(r.hold, 3);
  assert.equal(r.gapThroughStop, false);
  assert.ok(Math.abs(r.net - RT(20000, 18600)) < 1e-12);
});

test('dong cua t+2 duoi cat lo cung ban dong cua t+3', () => {
  const r = sim([[20000, 20000], [20000, 18700], [18700, 19500], ...flat(12)]);
  assert.equal(r.exitIdx, T + 3);
  assert.ok(Math.abs(r.net - RT(20000, 19500)) < 1e-12);
});

test('cat lo = day phien tin hieu khi thap hon buy*0.94', () => {
  // day 18000 < 18800 -> cat lo 18000; dong 18500 khong cat lo
  const r = sim([[20000, 20000], [20000, 18500], [18500, 18500], [18500, 18500], ...flat(12, 18500)], { build: { signalLow: 18000 } });
  assert.equal(r.entered, true);
  assert.equal(r.stop, 18000);
  assert.equal(r.exitIdx, T + 15); // khong cat lo, giu het 15 phien
});

test('dong cua t+5 duoi cat lo -> ban mo cua t+6, gapThroughStop khi mo cua duoi cat lo', () => {
  let r = sim([...flat(4), [20000, 18000], [18500, 18500], ...flat(10, 18500)]);
  assert.equal(r.exitIdx, T + 6);
  assert.equal(r.hold, 6);
  assert.equal(r.gapThroughStop, true);
  assert.ok(Math.abs(r.net - RT(20000, 18500)) < 1e-12);
  r = sim([...flat(4), [20000, 18000], [18900, 18900], ...flat(10, 18900)]);
  assert.equal(r.gapThroughStop, false);
  assert.ok(Math.abs(r.net - RT(20000, 18900)) < 1e-12);
});

test('dong cua phien 15 duoi cat lo -> van ban dong cua phien 15 (khong cho mo cua sau)', () => {
  const r = sim([...flat(14), [20000, 18000], [17000, 17000]]);
  assert.equal(r.exitIdx, T + 15);
  assert.equal(r.gapThroughStop, false);
  assert.ok(Math.abs(r.net - RT(20000, 18000)) < 1e-12);
});

test('lai 10% o t+4 -> chot nua, nua sau ban khi dong cua duoi MA10', () => {
  // t+4 dong 22100 (>=22000) -> chot nua; t+5 22200; t+6 dong 19000 < MA10
  const r = sim([...flat(3), [20000, 22100], [22100, 22200], [22200, 19000], ...flat(9, 19000)]);
  assert.equal(r.exitIdx, T + 6);
  assert.equal(r.hold, 6);
  const expected = 0.5 * RT(20000, 22100) + 0.5 * RT(20000, 19000);
  assert.ok(Math.abs(r.net - expected) < 1e-12);
  assert.equal(r.w1, expected > 0);
});

test('sau chot nua van ap cat lo: dong cua duoi cat lo -> ban mo cua phien sau (uu tien hon MA10)', () => {
  const r = sim([...flat(3), [20000, 22100], [22100, 22200], [22200, 18000], [18400, 18400], ...flat(8, 18400)]);
  assert.equal(r.exitIdx, T + 7);
  assert.equal(r.gapThroughStop, true);
  const expected = 0.5 * RT(20000, 22100) + 0.5 * RT(20000, 18400);
  assert.ok(Math.abs(r.net - expected) < 1e-12);
});

test('lai 10% truoc t+3 khong chot nua (chi tu t+3)', () => {
  // t+2 dong 22500 nhung chi xet tu t+3; t+3 dong 20000 -> khong chot, giu het
  const r = sim([[20000, 20000], [20000, 22500], [22500, 20000], ...flat(12)]);
  assert.equal(r.exitIdx, T + 15);
  assert.ok(Math.abs(r.net - RT(20000, 20000)) < 1e-12);
});

test('di ngang 15 phien -> ban dong cua phien 15; net tru phi hai chieu', () => {
  const r = sim([...flat(17)]);
  assert.equal(r.entered, true);
  assert.equal(r.exitIdx, T + 15);
  assert.equal(r.hold, 15);
  assert.ok(Math.abs(r.net - RT(20000, 20000)) < 1e-12);
  assert.ok(Math.abs(r.net - (-0.01 / 1.005)) < 1e-12); // -0,995%
  assert.equal(r.w1, false);
  // phi 0 -> net 0
  const z = simulateTrade({ series: build(flat(17)), t: T, feePct: 0, limits: limitsFor('HOSE') });
  assert.equal(z.net, 0);
});

test('chuoi het truoc khi lenh dong -> open:true, khong net', () => {
  const r = sim([...flat(8)]);
  assert.equal(r.entered, true);
  assert.equal(r.open, true);
  assert.equal(r.net, null);
});

test('W2: lai rong neu ban dong cua t+5; null khi thieu nen t+5', () => {
  // t+5 dong 21000 -> W2 true; sau do roi manh -> W1 false
  let r = sim([...flat(4), [20000, 21000], [21000, 18000], [17000, 17000], ...flat(9, 17000)]);
  assert.equal(r.w2, true);
  assert.equal(r.w1, false);
  // dong 20050: lai gop 0,25% < phi 1% -> W2 false
  r = sim([...flat(4), [20000, 20050], ...flat(11)]);
  assert.equal(r.w2, false);
  r = sim([...flat(3)]);
  assert.equal(r.w2, null);
});

test('W3: +5% truoc -5% trong 10 phien theo dong cua', () => {
  // +5% (21000) o t+2, -5% (19000) o t+4 -> true
  let r = sim([[20000, 20000], [20000, 21000], [21000, 21000], [21000, 19000], ...flat(11, 19000)]);
  assert.equal(r.w3, true);
  // -5% truoc +5% -> false
  r = sim([[20000, 19000], [19000, 21000], ...flat(13, 21000)]);
  assert.equal(r.w3, false);
  // khong cham ca hai du 10 nen -> false
  r = sim([...flat(14)]);
  assert.equal(r.w3, false);
  // khong cham ca hai, chi co 7 nen -> null
  r = sim([...flat(7)]);
  assert.equal(r.w3, null);
  // cham +5% ngay ca khi it nen -> true
  r = sim([[20000, 21000], ...flat(3)]);
  assert.equal(r.w3, true);
});

// ---------- runBacktest ----------

// Bo sinh so gia ngau nhien co hat giong co dinh.
function rng(seed) {
  let x = seed >>> 0;
  return () => { x = (Math.imul(x, 1664525) + 1013904223) >>> 0; return x / 4294967296; };
}
function dateOf(i) { return new Date(Date.UTC(2024, 0, 1) + i * 86400000).toISOString().slice(0, 10); }
function genStock(t, ex, seed, n = 520, drift = 0.0025) {
  const r = rng(seed);
  const s = { date: [], open: [], high: [], low: [], close: [], volume: [] };
  let px = 30000;
  for (let i = 0; i < n; i++) {
    const o = px * (1 + (r() - 0.5) * 0.01);
    px = px * (1 + drift + (r() - 0.5) * 0.04);
    const hi = Math.max(o, px) * (1 + r() * 0.01);
    const lo = Math.min(o, px) * (1 - r() * 0.01);
    s.date.push(dateOf(i)); s.open.push(o); s.high.push(hi); s.low.push(lo); s.close.push(px);
    s.volume.push(Math.round(1e6 * (0.7 + r() * 0.6) * (r() < 0.1 ? 2.8 : 1)));
  }
  const rs = Array.from({ length: n }, (_, i) => (i >= 200 && i % 3 !== 0 ? 80 : null));
  return { t, ex, d: s, rs };
}
function genIndex(n = 520) {
  const s = { date: [], open: [], high: [], low: [], close: [], volume: [] };
  for (let i = 0; i < n; i++) {
    const c = 1000 + i * 1.5;
    s.date.push(dateOf(i)); s.open.push(c); s.high.push(c); s.low.push(c); s.close.push(c); s.volume.push(1);
  }
  return s;
}
function genHist() {
  const stocks = [];
  for (let k = 0; k < 8; k++) stocks.push(genStock(`H${k}`, k % 2 ? 'HOSE' : 'HNX', 100 + k));
  stocks.push(genStock('UP1', 'UPCOM', 999));
  return { stocks, market: { vnindex: genIndex() } };
}
const byId = (id) => PRESETS.find((p) => p.id === id);

const sliceS = (s, n) => Object.fromEntries(Object.keys(s).map((k) => [k, s[k].slice(0, n)]));
// Doi chung: chay chinh screen() tren chuoi cat toi t cho tung t.
function naiveSignals(stock, market, preset) {
  const out = [];
  const hasRs = preset.conditions.some((c) => c.type === 'rs' && c.on);
  for (let t = 0; t < stock.d.close.length; t++) {
    const rsv = stock.rs?.[t];
    const useRs = typeof rsv === 'number' && Number.isFinite(rsv);
    const conds = useRs || !hasRs ? preset.conditions : preset.conditions.filter((c) => c.type !== 'rs');
    const vn = market.vnindex;
    let m = 0;
    while (m < vn.date.length && vn.date[m] <= stock.d.date[t]) m++;
    const ds = { stocks: [{ t: stock.t, ex: stock.ex, d: sliceS(stock.d, t + 1), avgrs: useRs ? rsv : null }], market: { vnindex: m ? sliceS(vn, m) : null } };
    if (screen(ds, conds, preset.base).rows.length === 1) out.push(t);
  }
  return out;
}

for (const id of ['breakoutT', 'breakoutTA']) {
  test(`tinh truoc/chan loc khop screen() tren chuoi cat (${id})`, () => {
    const hist = genHist();
    const preset = byId(id);
    let total = 0;
    for (const st of hist.stocks) {
      const got = findSignals(st, marketAtFactory(hist.market), preset).map((x) => x.t);
      const want = naiveSignals(st, hist.market, preset);
      assert.deepEqual(got, want, `${id} ${st.t}`);
      total += want.length;
    }
    if (id === 'breakoutT') assert.ok(total > 0, 'du lieu tong hop phai sinh ra tin hieu');
  });
}

test('khop screen() voi bo dieu kien long hon, kiem tra nhieu loai chi bao', () => {
  const hist = genHist();
  const loose = {
    id: 'loose', name: 'loose', base: { exchanges: ['HOSE', 'HNX'], minValueBn: 1 },
    conditions: [
      { id: 'a', on: true, type: 'priceMa', op: 'above', n: 50, unit: 'D', k: 3 },
      { id: 'b', on: true, type: 'rsiRange', min: 50, max: 80 },
      { id: 'c', on: true, type: 'volSpike', op: '>=', mult: 1.5, n: 20 },
      { id: 'd', on: true, type: 'rs', min: 70 },
    ],
  };
  let total = 0;
  for (const st of hist.stocks) {
    const got = findSignals(st, marketAtFactory(hist.market), loose).map((x) => x.t);
    const want = naiveSignals(st, hist.market, loose);
    assert.deepEqual(got, want);
    total += want.length;
  }
  assert.ok(total > 5);
});

test('khong nhin truoc: doi cac nen sau t khong doi tin hieu tai t', () => {
  const hist = genHist();
  const loose = {
    id: 'loose', name: 'loose', base: { exchanges: ['HOSE', 'HNX'], minValueBn: 1 },
    conditions: [
      { id: 'a', on: true, type: 'priceMa', op: 'above', n: 50, unit: 'D', k: 3 },
      { id: 'c', on: true, type: 'volSpike', op: '>=', mult: 1.5, n: 20 },
    ],
  };
  const st = hist.stocks[0];
  const base = findSignals(st, marketAtFactory(hist.market), loose).map((x) => x.t);
  assert.ok(base.length > 3);
  const cut = 300;
  const d2 = JSON.parse(JSON.stringify(st.d));
  for (let i = cut + 1; i < d2.close.length; i++) {
    for (const k of ['open', 'high', 'low', 'close']) d2[k][i] = d2[k][i] * 3.7;
    d2.volume[i] = 1;
  }
  const alt = findSignals({ ...st, d: d2 }, marketAtFactory(hist.market), loose).map((x) => x.t);
  assert.deepEqual(alt.filter((t) => t <= cut), base.filter((t) => t <= cut));
});

test('runBacktest: bao cao co cac truong, noRs, canh bao, chia san va hai nua', () => {
  const hist = genHist();
  const rep = runBacktest({ hist, presets: [byId('breakoutT'), byId('breakoutTA')], feePct: 0.5, sensitivity: [0.3, 0.8] });
  assert.equal(rep.noRs, true);
  assert.ok(rep.warnings.some((w) => w.includes('chưa tính RS')));
  assert.ok(rep.warnings.some((w) => w.includes('niêm yết')));
  assert.ok(rep.warnings.some((w) => w.includes('tương quan')));
  assert.ok(rep.warnings.some((w) => w.includes('trạng thái thị trường')));
  const p = rep.presets.breakoutT;
  assert.ok(p.signals > 0 && p.signalDays > 0 && p.signalDays <= p.signals);
  assert.ok(p.noRsSignals >= 0 && p.noRsSignals <= p.signals);
  assert.equal(p.entered + p.skipped.ceiling + p.skipped.gap + p.skipped.noData + p.overlap, p.signals);
  assert.equal(p.openTrades, p.open);
  assert.equal(p.entered, p.closed + p.open);
  const m = p.main;
  assert.equal(m.n, p.closed);
  assert.ok(m.w1Rate >= 0 && m.w1Rate <= 1);
  assert.ok('w2Rate' in m && 'w3Rate' in m && 'avgWin' in m && 'avgLoss' in m && 'ratio' in m);
  assert.ok('expectancy' in m && 'profitFactor' in m && 'worst' in m && 'gapRate' in m && 'medianHold' in m);
  assert.deepEqual(Object.keys(p.byFee).sort(), ['0.3', '0.5', '0.8']);
  assert.ok(p.byFee['0.3'].expectancy > p.byFee['0.8'].expectancy);
  assert.deepEqual(Object.keys(p.byExchange).every((k) => ['HOSE', 'HNX'].includes(k)), true);
  assert.equal(p.byHalf.first.n + p.byHalf.second.n, m.n);
  assert.ok(p.control.signals >= 0);
  assert.equal(p.control.noRsSignals, undefined);
  assert.ok(rep.warnings.includes('chưa giới hạn số mã nắm cùng lúc'));
  assert.ok(p.warnings.includes('chưa tính RS'));
  if (m.n < 30) assert.ok(p.warnings.includes('mẫu nhỏ, chưa kết luận được'));
  JSON.stringify(rep); // phai serialize duoc (khong Infinity/BigInt)
});

test('runBacktest: khong co rs o bat ky phien nao -> noRs; co rs day du -> noRs false', () => {
  const hist = genHist();
  const loose = {
    id: 'loose', name: 'loose', base: { exchanges: ['HOSE', 'HNX'], minValueBn: 1 },
    conditions: [
      { id: 'a', on: true, type: 'priceMa', op: 'above', n: 50, unit: 'D', k: 3 },
      { id: 'c', on: true, type: 'volSpike', op: '>=', mult: 1.5, n: 20 },
      { id: 'd', on: true, type: 'rs', min: 70 },
    ],
  };
  const full = { stocks: hist.stocks.map((s) => ({ ...s, rs: s.d.close.map(() => 90) })), market: hist.market };
  const r1 = runBacktest({ hist: full, presets: [loose], feePct: 0.5, sensitivity: [] });
  assert.equal(r1.noRs, false);
  assert.ok(!r1.warnings.some((w) => w.includes('chưa tính RS')));
  const none = { stocks: hist.stocks.map((s) => ({ ...s, rs: undefined })), market: hist.market };
  const r2 = runBacktest({ hist: none, presets: [loose], feePct: 0.5, sensitivity: [] });
  assert.equal(r2.noRs, true);
  assert.equal(r2.presets.loose.noRsSignals, r2.presets.loose.signals);
});

test('runBacktest: it lenh -> canh bao mau nho', () => {
  const hist = { stocks: [genStock('A', 'HOSE', 5, 300)], market: { vnindex: genIndex(300) } };
  const rep = runBacktest({ hist, presets: [byId('breakoutTA')], feePct: 0.5, sensitivity: [] });
  assert.ok(rep.presets.breakoutTA.warnings.includes('mẫu nhỏ, chưa kết luận được'));
});

// ---------- Vong sua 1 ----------
const near = (a, b, e = 1e-12) => assert.ok(Math.abs(a - b) < e, `${a} != ${b}`);

test('ceilingPrice / floorPrice: buoc gia HOSE 10, 50, 100 va HNX 100', () => {
  assert.equal(ceilingPrice(9000, limitsFor('HOSE')), 9630); // buoc 10
  assert.equal(ceilingPrice(9500, limitsFor('HOSE')), 10150); // 10165 -> buoc 50
  assert.equal(ceilingPrice(60000, limitsFor('HOSE')), 64200); // buoc 100
  assert.equal(ceilingPrice(60050, limitsFor('HOSE')), 64200); // 64253.5 -> 64200
  assert.equal(ceilingPrice(20010, limitsFor('HNX')), 22000); // 22011 -> 22000
  assert.equal(floorPrice(20000, limitsFor('HOSE')), 18600);
  assert.equal(floorPrice(20010, limitsFor('HOSE')), 18650); // 18609.3 -> lam tron LEN 50
  assert.equal(floorPrice(9000, limitsFor('HOSE')), 8370); // buoc 10
  assert.equal(floorPrice(60050, limitsFor('HOSE')), 55900); // 55846.5 -> 55900
});

test('khoa san: cat lo o nen khoa san -> ban mo cua nen chua khoa ke tiep', () => {
  // t+5 dong 18000 < cat lo 18800; t+6 khoa san (prev 18000 -> san 16740, high = 16740); t+7 mo 16000
  const r = sim([...flat(4), [20000, 18000], [16740, 16740], [16000, 16000], ...flat(8, 16000)]);
  assert.equal(r.exitIdx, T + 7);
  assert.equal(r.floorLocked, true);
  assert.equal(r.gapThroughStop, true);
  near(r.net, RT(20000, 16000));
});

test('khoa san: khong khoa san thi khong danh dau floorLocked', () => {
  const r = sim([...flat(4), [20000, 18000], [18500, 18500], ...flat(10, 18500)]);
  assert.equal(r.floorLocked, false);
});

test('khoa san: ban som dong cua t+3 bi khoa san -> mo cua t+4', () => {
  // t+1 dong 18700 < 18800 -> ban dong cua t+3; t+2 dong 19000; t+3 khoa san (san 17670 -> 17700)
  const r = sim([[20000, 18700], [18800, 19000], [17700, 17700], [17500, 17500], ...flat(11, 17500)]);
  assert.equal(r.exitIdx, T + 4);
  assert.equal(r.floorLocked, true);
  near(r.net, RT(20000, 17500));
});

test('khoa san: ban dong cua phien 15 bi khoa san -> mo cua phien 16; het chuoi -> lenh mo', () => {
  const body = [...flat(13), [20000, 20000]]; // t+1..t+14 (gia 20000)
  // t+15: san = 18600, high = 18600 (khoa)
  let r = sim([...body, [18600, 18600], [18000, 18000]]);
  assert.equal(r.exitIdx, T + 16);
  assert.equal(r.hold, 16);
  assert.equal(r.floorLocked, true);
  near(r.net, RT(20000, 18000));
  r = sim([...body, [18600, 18600]]);
  assert.equal(r.open, true);
  assert.equal(r.net, null);
});

test('khoa san: chot nua o nen khoa san -> khop mo cua nen ke tiep', () => {
  // t+2 dong 24000 (chua xet chot truoc t+3); t+3 khoa san 22320 >= +10% -> chot nua o mo cua t+4 (22500)
  const r = sim([[20000, 20000], [20000, 24000], [22320, 22320], [22500, 22500], ...flat(11, 23000).map(([o, c]) => [o, c])]);
  assert.equal(r.floorLocked, true);
  assert.equal(r.exitIdx, T + 15);
  near(r.net, 0.5 * RT(20000, 22500) + 0.5 * RT(20000, 23000));
});

test('khoa san: chot nua lui sang nen ke tiep, phan con lai ban dong cua CHINH nen do (cung nen)', () => {
  // t+3 khoa san 22320 (>= +10%) -> chot nua o mo cua t+4 (22500); t+4 dong 20500 < MA10 -> ban not o dong cua t+4
  const r = sim([[20000, 20000], [20000, 24000], [22320, 22320], [22500, 20500], ...flat(11)]);
  assert.equal(r.entered, true);
  assert.equal(r.floorLocked, true);
  assert.equal(r.exitIdx, T + 4);
  assert.equal(r.hold, 4);
  near(r.net, 0.5 * RT(20000, 22500) + 0.5 * RT(20000, 20500));
});

test('thoat som (dong cua t+3) + close[t+8] = null: W3 da quyet dinh tu truoc (false), khong thanh null/noData', () => {
  // t+1 dong 18000 < cat lo 18800 -> thoat som; W3 = false ngay o t+1 (-10% <= -5%) truoc khi toi nen null o t+8
  const s = build([[20000, 18000], ...flat(14, 18000)]);
  s.close[T + 8] = null;
  const r = simulateTrade({ series: s, t: T, feePct: 0.5, limits: limitsFor('HOSE') });
  assert.equal(r.entered, true);
  assert.equal(r.exitIdx, T + 3);
  assert.equal(r.w3, false);
  // Lenh khong thoat som: nen null o t+8 nam trong cua so giu nen khong mo phong duoc -> noData
  const s2 = build([...flat(14)]);
  s2.close[T + 8] = null; s2.high[T + 8] = null;
  const r2 = simulateTrade({ series: s2, t: T, feePct: 0.5, limits: limitsFor('HOSE') });
  assert.equal(r2.reason, 'noData'); // nen hong nam trong cua so giu cua lenh: khong mo phong duoc
});

test('khoa san o nen cuoi chuoi khi cat lo -> lenh mo, khong chot gia', () => {
  const r = sim([...flat(4), [20000, 18000], [16740, 16740]]);
  assert.equal(r.open, true);
});

test('cat lo khi khong co nen ke tiep -> lenh mo', () => {
  const r = sim([...flat(4), [20000, 18000]]);
  assert.equal(r.entered, true);
  assert.equal(r.open, true);
});

test('phien 15 co lai >= 10% -> ban het dong cua phien 15', () => {
  const r = sim([...flat(14), [20000, 22100]]);
  assert.equal(r.exitIdx, T + 15);
  near(r.net, RT(20000, 22100));
});

test('nen null trong cua so giu -> noData; SMA10 khong bi nen hong lam sai', () => {
  const s = build([...flat(3), [20000, 20000], ...flat(11)]);
  s.close[T + 4] = null; s.high[T + 4] = null;
  assert.deepEqual(sim([]).reason, 'noData');
  const r = simulateTrade({ series: s, t: T, feePct: 0.5, limits: limitsFor('HOSE') });
  assert.deepEqual([r.entered, r.reason], [false, 'noData']);
  // nen hong trong 10 nen cua MA10 sau khi chot nua
  const s2 = build([...flat(3), [20000, 22100], [22100, 22200], [22200, 22200], ...flat(9, 22200)]);
  s2.close[25] = null;
  const r2 = simulateTrade({ series: s2, t: T, feePct: 0.5, limits: limitsFor('HOSE') });
  assert.equal(r2.reason, 'noData');
});

test('W3: it hon 10 nen sau tin hieu va khong cham nguong nao -> null', () => {
  const s = build([...flat(14)]);
  assert.equal(simulateTrade({ series: s, t: T, feePct: 0.5, limits: limitsFor('HOSE') }).w3, false);
  for (const k of Object.keys(s)) s[k].length = T + 1 + 9; // chi con 9 nen sau tin hieu
  assert.equal(simulateTrade({ series: s, t: T, feePct: 0.5, limits: limitsFor('HOSE') }).w3, null);
});

// ---- thong ke co gia tri tay ----
const tr = (net, o) => ({ entered: true, open: false, net, w1: net > 0, w2: null, w3: null, hold: 5, gapThroughStop: false, ...o });

test('summarize: gia tri tinh tay', () => {
  const trades = [
    tr(0.10, { w2: true, w3: false, hold: 3 }),
    tr(0.04, { w2: true, w3: true, hold: 15, gapThroughStop: true }),
    tr(-0.02, { w2: false, w3: true, hold: 6 }),
    tr(-0.06, { w2: null, w3: true, hold: 4, gapThroughStop: true }),
    tr(-0.01, { w2: false, w3: null, hold: 10 }),
    { entered: true, open: true, net: null, w1: null, w2: true, w3: null, hold: null, gapThroughStop: false },
  ];
  const s = summarize(trades);
  assert.equal(s.n, 5);
  assert.equal(s.open, 1);
  near(s.w1Rate, 2 / 5);
  assert.equal(s.w2n, 5); // 3 true, 2 false (null bi loai, lenh mo van co W2)
  near(s.w2Rate, 3 / 5);
  assert.equal(s.w3n, 4);
  near(s.w3Rate, 3 / 4);
  near(s.avgWin, 0.07);
  near(s.avgLoss, -0.03);
  near(s.ratio, 0.07 / 0.03); // duong, = avgWin / |avgLoss|
  near(s.expectancy, 0.05 / 5);
  near(s.profitFactor, 0.14 / 0.09);
  near(s.worst, -0.06);
  near(s.gapRate, 2 / 5);
  assert.equal(s.medianHold, 6); // trung vi cua [3,4,6,10,15]; trung binh la 7,6
});

test('summarize: trung vi so chan, khong co lo -> profitFactor/ratio null, khong co lenh -> null', () => {
  const s = summarize([tr(0.05, { hold: 4 }), tr(0.02, { hold: 7 })]);
  assert.equal(s.medianHold, 5.5);
  assert.equal(s.profitFactor, null);
  assert.equal(s.ratio, null);
  assert.equal(s.avgLoss, null);
  const e = summarize([]);
  assert.equal(e.n, 0);
  assert.equal(e.w1Rate, null);
  assert.equal(e.worst, null);
  assert.equal(e.medianHold, null);
});

test('medianDate + describeSims: tach nua dau/sau, theo san', () => {
  const sims = [
    ['HOSE', '2026-01-05', 0.10], ['HOSE', '2026-01-06', -0.04], ['HNX', '2026-01-07', 0.02],
    ['HNX', '2026-01-07', -0.02], ['HOSE', '2026-01-08', -0.06],
  ].map(([ex, date, net]) => ({ ex, date, byFee: [tr(net)] }));
  const split = medianDate(sims.map((x) => x.date));
  assert.equal(split, '2026-01-07');
  assert.equal(medianDate(['b', 'a', 'd', 'c']), 'c'); // so chan: phan tu thu n/2 (tu 0)
  assert.equal(medianDate([]), null);
  const d = describeSims({ signals: 6, signalDays: 4, overlap: 1, sims }, [0.5], split);
  assert.equal(d.signals, 6);
  assert.equal(d.overlap, 1);
  assert.equal(d.entered, 5);
  // nua dau: ngay < moc (01-05, 01-06); nua sau: ngay >= moc (hai lenh 01-07 vao nua sau)
  assert.equal(d.byHalf.first.n, 2);
  near(d.byHalf.first.expectancy, 0.03);
  assert.equal(d.byHalf.second.n, 3);
  near(d.byHalf.second.expectancy, -0.02);
  assert.equal(d.byExchange.HOSE.n, 3);
  near(d.byExchange.HOSE.avgWin, 0.10);
  near(d.byExchange.HOSE.avgLoss, -0.05);
  near(d.byExchange.HOSE.profitFactor, 1);
  assert.equal(d.byExchange.HNX.n, 2);
  near(d.byExchange.HNX.expectancy, 0);
  near(d.byExchange.HNX.worst, -0.02);
  assert.deepEqual(Object.keys(d.byExchange).sort(), ['HNX', 'HOSE']);
});

// ---- mot vi the moi ma + nhom doi chung ----
const flatStock = (t, ex, n, px = 20000) => ({
  t, ex, rs: undefined,
  d: {
    date: Array.from({ length: n }, (_, i) => dateOf(i)),
    open: Array(n).fill(px), high: Array(n).fill(px), low: Array(n).fill(px), close: Array(n).fill(px), volume: Array(n).fill(1e6),
  },
});
const risingIndex = (n) => {
  const s = { date: [], open: [], high: [], low: [], close: [], volume: [] };
  for (let i = 0; i < n; i++) { s.date.push(dateOf(i)); for (const k of ['open', 'high', 'low', 'close']) s[k].push(1000 + i); s.volume.push(1); }
  return s;
};
const ANY = { id: 'any', name: 'any', base: { exchanges: ['HOSE'], minValueBn: 1 }, conditions: [{ id: 'x', on: true, type: 'closeNearHigh', min: 0 }] };

test('mot vi the moi ma: tin hieu trong luc lenh dang mo -> overlap; nhom doi chung theo cung luat (so khop tay)', () => {
  const hist = { stocks: [flatStock('F', 'HOSE', 100), flatStock('G', 'HNX', 100)], market: { vnindex: risingIndex(100) } };
  const rep = runBacktest({ hist, presets: [ANY], feePct: 0.5, sensitivity: [] });
  const p = rep.presets.any;
  // t = 19..99 -> 81 tin hieu; lenh o t=19,35,51,67,83 (thoat t+15); t=99 khong co nen ke tiep (noData)
  assert.equal(p.signals, 81);
  assert.equal(p.entered, 5);
  assert.equal(p.closed, 5);
  assert.equal(p.skipped.noData, 1);
  assert.equal(p.overlap, 75);
  assert.equal(p.signalDays, 81);
  // doi chung: t >= 19, gia > MA50 (phai > nen t>=49 va gia tang?) gia phang -> khong bao gio > MA50
  assert.equal(p.control.signals, 0);
});

test('nhom doi chung: gia tang deu va VN-Index tang (so khop tay)', () => {
  // gia tang 10 dong/phien -> luon > MA50 tu t = 49; VN-Index tang -> > MA50 tu t = 49
  const n = 100;
  const st = flatStock('R', 'HOSE', n);
  for (let i = 0; i < n; i++) { const c = 20000 + i * 10; st.d.open[i] = st.d.high[i] = st.d.low[i] = st.d.close[i] = c; }
  const rep = runBacktest({ hist: { stocks: [st], market: { vnindex: risingIndex(n) } }, presets: [ANY], feePct: 0.5, sensitivity: [] });
  const c = rep.presets.any.control;
  // t = 49..99 -> 51 tin hieu; lenh o t=49, 65, 81 dong (thoat t+15), t=97 con mo (t+15 vuot chuoi); con lai overlap
  assert.equal(c.signals, 51);
  assert.equal(c.entered, 4);
  assert.equal(c.closed, 3);
  assert.equal(c.open, 1);
  assert.equal(c.openTrades, 1);
  assert.equal(c.overlap, 47);
  assert.ok(c.warnings.includes('lệnh còn mở ở cuối dữ liệu bị loại khỏi thống kê')); // 1/4 > 10%
  assert.ok(rep.presets.any.warnings.includes('mẫu nhỏ, chưa kết luận được'));
});

test('nhom doi chung: can ca VN-Index > MA50 (khong co tin hieu khi VN-Index giam)', () => {
  const n = 100;
  const st = flatStock('R', 'HOSE', n);
  for (let i = 0; i < n; i++) { const c = 20000 + i * 10; st.d.open[i] = st.d.high[i] = st.d.low[i] = st.d.close[i] = c; }
  const vn = risingIndex(n);
  for (let i = 0; i < n; i++) for (const k of ['open', 'high', 'low', 'close']) vn[k][i] = 2000 - i;
  const rep = runBacktest({ hist: { stocks: [st], market: { vnindex: vn } }, presets: [ANY], feePct: 0.5, sensitivity: [] });
  assert.equal(rep.presets.any.control.signals, 0);
  assert.ok(rep.presets.any.signals > 0);
});

test('nhom doi chung dung MA50, khong phai MA10', () => {
  const n = 330;
  const st = flatStock('D', 'HOSE', n);
  const px = (i) => (i < 300 ? 20000 : i < 310 ? 12000 : 12000 + (i - 309) * 50);
  for (let i = 0; i < n; i++) { const c = px(i); st.d.open[i] = st.d.high[i] = st.d.low[i] = st.d.close[i] = c; }
  const rep = runBacktest({ hist: { stocks: [st], market: { vnindex: risingIndex(n) } }, presets: [ANY], feePct: 0.5, sensitivity: [] });
  assert.equal(rep.presets.any.control.signals, 0);
  // dieu kien kiem tra: gia o cuoi chuoi > MA10 nhung < MA50
  const c = st.d.close;
  const ma = (k) => c.slice(n - k).reduce((a, b) => a + b, 0) / k;
  assert.ok(c[n - 1] > ma(10) && c[n - 1] < ma(50));
  assert.equal(controlPreset({ exchanges: ['HOSE'], minValueBn: 1 }).conditions.some((x) => x.type === 'priceMa' && x.n === 50), true);
});

// ---- khong nhin truoc: VN-Index va rs phai rang buoc ----
const dipIndex = (n) => {
  const s = { date: [], open: [], high: [], low: [], close: [], volume: [] };
  for (let i = 0; i < n; i++) {
    const c = i < 330 ? 1000 + i * 1.5 : i < 390 ? 1495 - (i - 330) * 8 : 1015 + (i - 390) * 2.5;
    s.date.push(dateOf(i)); for (const k of ['open', 'high', 'low', 'close']) s[k].push(c); s.volume.push(1);
  }
  return s;
};
function genBind() {
  const stocks = [];
  for (let k = 0; k < 16; k++) {
    const st = genStock(`B${k}`, k % 2 ? 'HOSE' : 'HNX', 300 + k, 560, 0.003);
    st.rs = st.d.close.map((_, i) => (i % 2 ? 85 : 50)); // rs[t] va rs[t+1] khac nhau, 50 < ngưỡng 60/70
    stocks.push(st);
  }
  return { stocks, market: { vnindex: dipIndex(560) } };
}
function naive2(stock, market, preset, { vnFull = false, rsShift = 0, dropRs = false } = {}) {
  const out = [];
  for (let t = 0; t < stock.d.close.length; t++) {
    const rsv = stock.rs?.[t + rsShift];
    const useRs = typeof rsv === 'number' && Number.isFinite(rsv) && !dropRs;
    const conds = useRs ? preset.conditions : preset.conditions.filter((c) => c.type !== 'rs');
    const vn = market.vnindex;
    let m = 0;
    while (m < vn.date.length && vn.date[m] <= stock.d.date[t]) m++;
    const ds = { stocks: [{ t: stock.t, ex: stock.ex, d: sliceS(stock.d, t + 1), avgrs: useRs ? rsv : null }], market: { vnindex: vnFull ? vn : (m ? sliceS(vn, m) : null) } };
    if (screen(ds, conds, preset.base).rows.length === 1) out.push(t);
  }
  return out;
}
const total = (hist, fn) => hist.stocks.map((st) => fn(st)).flat().length;

for (const id of ['breakoutT', 'breakoutTA']) {
  test(`rang buoc VN-Index/rs: findSignals khop screen() va nguy co nhin truoc bi bat (${id})`, () => {
    const hist = genBind();
    const preset = byId(id);
    const at = marketAtFactory(hist.market);
    let n = 0;
    for (const st of hist.stocks) {
      const got = findSignals(st, at, preset).map((x) => x.t);
      assert.deepEqual(got, naive2(st, hist.market, preset), st.t);
      n += got.length;
    }
    assert.ok(n > 0, `${id} phai co tin hieu`);
    if (id !== 'breakoutT') return;
    const dip = (d) => d >= dateOf(335) && d <= dateOf(389);
    // (a) VN-Index: bo dieu kien VN-Index thi co tin hieu trong dot VN-Index duoi MA50; co thi khong
    const noVn = { ...preset, conditions: preset.conditions.filter((c) => c.type !== 'vnindexMa') };
    let inDipWith = 0;
    let inDipWithout = 0;
    for (const st of hist.stocks) {
      inDipWith += findSignals(st, at, preset).filter((x) => dip(st.d.date[x.t])).length;
      inDipWithout += findSignals(st, at, noVn).filter((x) => dip(st.d.date[x.t])).length;
    }
    assert.equal(inDipWith, 0);
    assert.ok(inDipWithout > 0);
    assert.ok(total(hist, (st) => naive2(st, hist.market, preset, { vnFull: true })) !== n, 'VN-Index khong cat theo t phai cho ket qua khac');
    // (b) rs[t+1] cho ket qua khac
    assert.ok(total(hist, (st) => naive2(st, hist.market, preset, { rsShift: 1 })) !== n, 'rs[t+1] phai cho ket qua khac');
    // (c) bo rs khi rs[t] la so cho nhieu tin hieu hon
    assert.ok(total(hist, (st) => naive2(st, hist.market, preset, { dropRs: true })) > n, 'bo rs phai cho nhieu tin hieu hon');
  });
}

test('findSignals dung rs[t] khong dung rs[t+1] va khong bo rs khi la so', () => {
  // cac phan ung cua chinh findSignals: doi rs[t+1] (khong doi rs[t]) khong doi tin hieu tai t
  const hist = genBind();
  const preset = byId('breakoutT');
  const at = marketAtFactory(hist.market);
  const st = hist.stocks[0];
  const base = findSignals(st, at, preset).map((x) => x.t);
  const alt = { ...st, rs: st.rs.map((v, i) => (i % 2 ? 50 : 85)) }; // dao rs
  const flip = findSignals(alt, at, preset).map((x) => x.t);
  assert.notDeepEqual(base, flip);
  assert.ok(base.length > 0);
});

test('findSignals tra noRsBars: phien bo rs duoc dem du khong ra tin hieu', () => {
  const hist = { stocks: [{ ...genBind().stocks[0], rs: undefined }], market: { vnindex: dipIndex(560) } };
  const rep = runBacktest({ hist, presets: [byId('breakoutT')], feePct: 0.5, sensitivity: [] });
  assert.equal(rep.noRs, true);
  assert.ok(rep.presets.breakoutT.noRsBars > 0);
  assert.ok(rep.presets.breakoutT.warnings.includes('chưa tính RS'));
});

test('bao cao co floorLocked, overlap, openTrades', () => {
  const hist = genBind();
  const rep = runBacktest({ hist, presets: [byId('breakoutT')], feePct: 0.5, sensitivity: [0.3] });
  const p = rep.presets.breakoutT;
  assert.equal(typeof p.floorLocked, 'number');
  assert.equal(typeof p.overlap, 'number');
  assert.equal(typeof p.openTrades, 'number');
  assert.equal(typeof p.control.floorLocked, 'number');
});

test('runBacktest: chi xet tin hieu trong 3 nam lich gan nhat; range.from = moc cat', () => {
  // 1500 phien lich (~4,1 nam): ma A du lieu day du, khoi dong van dung nen truoc moc cat.
  const a = genStock('A', 'HOSE', 7, 1500, 0.003);
  const hist = { stocks: [a], market: { vnindex: genIndex(1500) } };
  const loose = {
    id: 'loose', name: 'loose', base: { exchanges: ['HOSE', 'HNX'], minValueBn: 1 },
    conditions: [{ id: 'a', on: true, type: 'priceMa', op: 'above', n: 50, unit: 'D', k: 3 }],
  };
  const to = a.d.date[a.d.date.length - 1];
  const cut = `${Number(to.slice(0, 4)) - 3}${to.slice(4)}`;
  const rep = runBacktest({ hist, presets: [loose], feePct: 0.5, sensitivity: [] });
  assert.equal(rep.range.from, cut);
  assert.equal(rep.range.to, to);
  assert.equal(rep.years, 3);
  const all = runBacktest({ hist, presets: [loose], feePct: 0.5, sensitivity: [], years: 0 });
  assert.equal(all.range.from, a.d.date[0]);
  assert.ok(all.presets.loose.signals > rep.presets.loose.signals);
  assert.ok(rep.presets.loose.signals > 0);
  // Nhom doi chung cung bi cat cung moc.
  assert.ok(all.presets.loose.control.signals > rep.presets.loose.control.signals);
  // Ma it du lieu hon 3 nam: range.from la ngay dau cua du lieu.
  const short = runBacktest({ hist: { stocks: [genStock('B', 'HOSE', 8, 400)], market: hist.market }, presets: [loose], feePct: 0.5, sensitivity: [] });
  assert.equal(short.range.from, '2024-01-01');
});

// ---------- Step 3b: rsN theo ngay, bo qua bp, ghi chu W/M, cong loc chi SMA ----------

const mk = (t, dates, close) => ({ t, ex: 'HOSE', d: { date: dates, open: close, high: close, low: close, close, volume: close.map(() => 1e6) } });

test('rankReturnsByDate: ngay dau null, cac ngay sau dung cong thuc, ngay lech chi xep voi ma cung ngay', () => {
  const D = ['2024-01-01', '2024-01-02', '2024-01-03', '2024-01-04'];
  const a = mk('A', D, [10, 11, 12, 13]);
  const b = mk('B', D, [10, 10, 10, 10]);
  const c = mk('C', D, [10, 9, 8, 7]);
  const r = rankReturnsByDate([a, b, c], 1);
  assert.equal(r.get('A')[0], null);
  assert.equal(r.get('B')[0], null);
  for (let i = 1; i < 4; i++) {
    assert.equal(r.get('A')[i], 99);
    assert.equal(r.get('B')[i], 50);
    assert.equal(r.get('C')[i], 1);
  }
  // C thieu ngay 03 -> ngay do chi con A, B; ngay 04 C co lai (nhung thieu close[i-1] cung ngay -> theo chi so, van hop le)
  const c2 = mk('C', ['2024-01-01', '2024-01-02', '2024-01-04'], [10, 9, 8]);
  const r2 = rankReturnsByDate([a, b, c2], 1);
  assert.equal(r2.get('C').length, 3);
  assert.equal(r2.get('A')[2], 99); // 2024-01-03: chi A, B -> A cao nhat
  assert.equal(r2.get('B')[2], 1);
  assert.equal(r2.get('C')[2], 1); // 2024-01-04: C co loi suat -0.11 thap nhat
  // mot ma duy nhat -> null het
  assert.deepEqual(rankReturnsByDate([a], 1).get('A'), [null, null, null, null]);
});

const rsnPreset = (min = 90) => ({
  id: 'r', name: 'r', base: { exchanges: ['HOSE'], minValueBn: 0 },
  conditions: [{ id: 'x', on: true, type: 'rsN', n: 1, min }],
});

test('scanSignals rsN: tin hieu chi o phien hang >= min; ranks null -> khong tin hieu', () => {
  const st = genStock('Z1', 'HOSE', 5, 60);
  const hist = { market: { vnindex: genIndex(60) } };
  const arr = st.d.date.map((_, i) => (i % 4 === 0 ? 95 : i % 4 === 1 ? 50 : null));
  const ranks = new Map([[1, new Map([['Z1', arr]])]]);
  const mAt = marketAtFactory(hist.market);
  const got = scanSignals(st, mAt, rsnPreset(), 0, null, ranks).signals.map((x) => x.t);
  const want = arr.map((v, i) => (v >= 90 ? i : -1)).filter((i) => i >= 0 && i >= 19);
  assert.deepEqual(got, want);
  assert.ok(got.length > 0);
  assert.equal(scanSignals(st, mAt, rsnPreset(), 0, null, null).signals.length, 0);
});

test('runBacktest: preset co bp khong nem loi, bang preset bo bp, co canh bao; khong sua preset goc', () => {
  const hist = genHist();
  const core = { id: 'k', name: 'k', base: { exchanges: ['HOSE', 'HNX'], minValueBn: 1 }, conditions: [{ id: 'a', on: true, type: 'priceMa', op: 'above', n: 20, unit: 'D', k: 3 }] };
  const withBp = { ...core, id: 'kb', conditions: [...core.conditions, { id: 'b', on: true, type: 'bp', min: 50, max: 100 }] };
  const snap = JSON.stringify(withBp);
  const rep = runBacktest({ hist, presets: [core, withBp] });
  assert.equal(JSON.stringify(withBp), snap);
  assert.equal(rep.presets.kb.signals, rep.presets.k.signals);
  assert.ok(rep.presets.kb.signals > 0);
  assert.ok(rep.presets.kb.warnings.includes('Bỏ qua % mua chủ động (không có lịch sử)'));
  assert.ok(!rep.presets.k.warnings.includes('Bỏ qua % mua chủ động (không có lịch sử)'));
});

test('runBacktest: rsN dung hang theo ngay (khong nem loi, co tin hieu)', () => {
  const hist = genHist();
  const p = { ...rsnPreset(50), base: { exchanges: ['HOSE', 'HNX'], minValueBn: 1 } };
  const rep = runBacktest({ hist, presets: [p], years: 0 });
  assert.ok(rep.presets.r.signals > 0);
});

test('runBacktest: khung tuan/thang -> canh bao dung mot lan; khung ngay -> khong', () => {
  const hist = genHist();
  const mkp = (id, unit) => ({ id, name: id, base: { exchanges: ['HOSE'], minValueBn: 1 }, conditions: [
    { id: 'a', on: true, type: 'priceMa', op: 'above', n: 5, unit, k: 3 },
    { id: 'b', on: true, type: 'maMa', a: 5, op: '>', b: 10, unit: 'W' },
  ] });
  const msg = 'Chưa backtest được điều kiện khung tuần/tháng';
  const rep = runBacktest({ hist, presets: [mkp('w', 'W'), { ...mkp('d', 'D'), conditions: [{ id: 'a', on: true, type: 'priceMa', op: 'above', n: 5, unit: 'D', k: 3 }] }] });
  assert.equal(rep.presets.w.warnings.filter((w) => w === msg).length, 1);
  assert.ok(!rep.presets.d.warnings.includes(msg));
});

test('gateConds: priceMa EMA khong bi cong loc SMA loai; khop screen() tung phien', () => {
  const hist = genHist();
  const preset = { id: 'e', name: 'e', base: { exchanges: ['HOSE', 'HNX'], minValueBn: 0 }, conditions: [
    { id: 'a', on: true, type: 'priceMa', op: 'above', n: 5, unit: 'D', ma: 'ema', k: 3 },
  ] };
  let total = 0;
  for (const st of hist.stocks) {
    const got = findSignals(st, marketAtFactory(hist.market), preset).map((x) => x.t);
    const want = naiveSignals(st, hist.market, preset).filter((t) => t >= 19);
    assert.deepEqual(got, want, st.t);
    total += want.length;
  }
  assert.ok(total > 0);
});

test('bp la dieu kien bat duy nhat: sau khi bo bp khong con dieu kien nao -> khong tin hieu (khong khop moi ma), co canh bao bp', () => {
  const hist = genHist();
  const onlyBp = { id: 'ob', name: 'ob', base: { exchanges: ['HOSE', 'HNX'], minValueBn: 0 }, conditions: [{ id: 'b', on: true, type: 'bp', min: 50, max: 100 }] };
  const offPlusBp = { ...onlyBp, id: 'ob2', conditions: [{ id: 'a', on: false, type: 'priceMa', op: 'above', n: 20, unit: 'D', k: 3 }, ...onlyBp.conditions] };
  const st = genStock('Z1', 'HOSE', 5, 60);
  assert.equal(scanSignals(st, marketAtFactory({ vnindex: genIndex(60) }), onlyBp).signals.length, 0);
  const rep = runBacktest({ hist, presets: [onlyBp, offPlusBp] });
  for (const id of ['ob', 'ob2']) {
    assert.equal(rep.presets[id].signals, 0);
    assert.ok(rep.presets[id].warnings.includes('Bỏ qua % mua chủ động (không có lịch sử)'));
  }
});
