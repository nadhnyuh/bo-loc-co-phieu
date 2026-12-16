import { test } from 'node:test';
import assert from 'node:assert/strict';
import { simulateTrade, runBacktest, findSignals, marketAtFactory, limitsFor } from '../../scanner/backtest.mjs';
import { PRESETS } from '../../src/screener/model.js';
import { screen } from '../../src/screener/evaluate.js';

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
  assert.equal(p.entered + p.skipped.ceiling + p.skipped.gap + p.skipped.noData, p.signals);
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
  assert.ok(p.control.signals >= p.signals);
  assert.ok(p.control.main.n > 0);
  assert.equal(p.control.noRsSignals, undefined);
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
