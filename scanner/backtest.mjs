// Backtest hai bo Breakout tren hist.bin (spec 6.8, 12.2). Ham thuan: khong mang, khong fs, khong Date.now.
// Tin hieu: chay chinh screen() tren chuoi cat toi phien t (chi them mot cong loc re, chac chan chi loai bo).
// Lenh: simulateTrade() theo quy tac 12.2.
import { screen } from '../src/screener/evaluate.js';
import { barsNeeded, normalizeCondition, validateCondition } from '../src/screener/model.js';
import { sma } from '../src/indicators/indicators.js';

const fin = (x) => typeof x === 'number' && Number.isFinite(x);
const EPS = 1e-12;
const MAX_HOLD = 15;
const BAND = { HOSE: 0.07, HNX: 0.10, UPCOM: 0.15 };

// limits = { ex, band }. Chap nhan ca chuoi ten san.
export function limitsFor(ex) {
  return { ex, band: BAND[ex] ?? BAND.HOSE };
}

function tickOf(ex, px) {
  if (ex !== 'HOSE') return 100;
  if (px < 10000) return 10;
  if (px < 50000) return 50;
  return 100;
}

// Gia tran = dong cua phien tin hieu * (1 + bien), lam tron XUONG theo buoc gia.
export function ceilingPrice(close, limits) {
  const raw = close * (1 + limits.band);
  const tick = tickOf(limits.ex, raw);
  return Math.floor(raw / tick + 1e-9) * tick;
}

const resolveLimits = (limits) => {
  if (typeof limits === 'string') return limitsFor(limits);
  const ex = limits?.ex ?? 'HOSE';
  return { ex, band: fin(limits?.band) ? limits.band : (BAND[ex] ?? BAND.HOSE) };
};

// Ket qua rong cua mot nua vi the: (ban*(1-phi) - mua*(1+phi)) / (mua*(1+phi)).
const legNet = (buy, sell, fee) => (sell * (1 - fee) - buy * (1 + fee)) / (buy * (1 + fee));

// Mo phong mot lenh tu tin hieu o phien t. `ma10` (tuy chon) la sma(close,10) tinh san de khoi tinh lai.
export function simulateTrade({ series, t, feePct, limits, ma10 }) {
  const lim = resolveLimits(limits);
  const fee = (feePct ?? 0) / 100;
  const { open, low, close } = series;
  const n = close.length;
  const b = t + 1;
  if (b >= n || !fin(open[b]) || !fin(close[t])) return { entered: false, reason: 'noData' };
  const buy = open[b];
  if (buy >= ceilingPrice(close[t], lim)) return { entered: false, reason: 'ceiling' };
  if (buy > close[t] * 1.03 * (1 + EPS)) return { entered: false, reason: 'gap' };

  const stop = fin(low[t]) ? Math.min(low[t], buy * 0.94) : buy * 0.94;
  const ma = ma10 ?? sma(close, 10);
  const out = { entered: true, buyIdx: b, buy, stop };

  // W2 / W3 chi phu thuoc gia mua va cac nen dong cua, khong phu thuoc duong di cua lenh.
  const i5 = t + 5;
  out.w2 = i5 < n && fin(close[i5]) ? legNet(buy, close[i5], fee) > 0 : null;
  out.w3 = null;
  let seen = 0;
  for (let j = t + 1; j <= t + 10 && j < n; j++) {
    seen++;
    if (close[j] >= buy * 1.05 * (1 - EPS)) { out.w3 = true; break; }
    if (close[j] <= buy * 0.95 * (1 + EPS)) { out.w3 = false; break; }
  }
  if (out.w3 === null && seen === 10) out.w3 = false;

  const sells = []; // { w, px, idx }
  let half = false;
  let early = false;
  let gap = false;
  let sold = 0;
  for (let j = b; j <= t + MAX_HOLD && sold < 1 - EPS; j++) {
    if (j >= n || !fin(close[j])) break; // chuoi het (hoac nen hong) truoc khi lenh dong
    const k = j - t;
    if (k <= 2) { if (close[j] < stop) early = true; continue; }
    if (early) { sells.push({ w: 1 - sold, px: close[j], idx: j }); sold = 1; break; }
    if (k === MAX_HOLD) { sells.push({ w: 1 - sold, px: close[j], idx: j }); sold = 1; break; }
    if (close[j] < stop) {
      if (j + 1 >= n || !fin(open[j + 1])) break;
      gap = open[j + 1] < stop;
      sells.push({ w: 1 - sold, px: open[j + 1], idx: j + 1 });
      sold = 1;
      break;
    }
    if (half) {
      if (fin(ma[j]) && close[j] < ma[j]) { sells.push({ w: 1 - sold, px: close[j], idx: j }); sold = 1; break; }
    } else if (close[j] >= buy * 1.1 * (1 - EPS)) {
      sells.push({ w: 0.5, px: close[j], idx: j });
      sold = 0.5;
      half = true;
    }
  }
  if (sold < 1 - EPS) return { ...out, open: true, net: null, w1: null, exitIdx: null, hold: null, gapThroughStop: false };
  const net = sells.reduce((a, s) => a + s.w * legNet(buy, s.px, fee), 0);
  const exitIdx = Math.max(...sells.map((s) => s.idx));
  return { ...out, open: false, net, w1: net > 0, exitIdx, hold: exitIdx - b + 1, gapThroughStop: gap };
}

// ---------- Tin hieu ----------

const sliceSeries = (s, n) => ({
  date: s.date.slice(0, n), open: s.open.slice(0, n), high: s.high.slice(0, n),
  low: s.low.slice(0, n), close: s.close.slice(0, n), volume: s.volume.slice(0, n),
});

// market(date) -> { vnindex } cat theo NGAY (khong theo chi so) va dung lai cung doi tuong
// cho cung so nen de screen() tan dung bo nho dem chi bao.
export function marketAtFactory(market) {
  const vn = market?.vnindex ?? null;
  const cache = new Map();
  return (date) => {
    if (!vn || !vn.date || !vn.close) return { vnindex: null };
    let lo = 0;
    let hi = vn.date.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (vn.date[mid] <= date) lo = mid + 1; else hi = mid; }
    if (lo === 0) return { vnindex: null };
    let m = cache.get(lo);
    if (!m) { m = { vnindex: sliceSeries(vn, lo) }; cache.set(lo, m); }
    return m;
  };
}

// Cac dieu kien "gia dong cua > MA(n) ngay" dung lam cong loc re: neu khong qua thi screen() chac chan
// khong tra ve dong nao (fail hoac thieu). sma() la tong chay nen gia tri tai t cua chuoi day du
// trung tung bit voi gia tri cuoi cua chuoi cat toi t.
function gateConds(conds) {
  return conds.filter((c) => c.on && validateCondition(c) === null)
    .map(normalizeCondition)
    .filter((c) => c.type === 'priceMa' && c.op === 'above' && c.unit === 'D');
}

// Tra ve [{ t, noRs }]: cac phien tin hieu cua mot ma.
export function findSignals(stock, marketAt, preset) {
  const base = preset.base;
  if (!stock.d || !base.exchanges.includes(stock.ex)) return [];
  const d = stock.d;
  const n = d.close.length;
  const active = preset.conditions.filter((c) => c.on && validateCondition(c) === null);
  const hasRs = preset.conditions.some((c) => c.on && c.type === 'rs');
  const noRsConds = preset.conditions.filter((c) => c.type !== 'rs');
  const need = Math.max(20, ...active.map(barsNeeded));
  const gates = gateConds(preset.conditions).map((c) => ({ ma: sma(d.close, c.n) }));
  const out = [];
  for (let t = need - 1; t < n; t++) {
    let pass = true;
    for (const g of gates) if (!(fin(g.ma[t]) && d.close[t] > g.ma[t])) { pass = false; break; }
    if (!pass) continue;
    const rv = stock.rs?.[t];
    const useRs = fin(rv);
    const conds = useRs || !hasRs ? preset.conditions : noRsConds;
    const ds = {
      stocks: [{ t: stock.t, ex: stock.ex, d: sliceSeries(d, t + 1), avgrs: useRs ? rv : null }],
      market: marketAt(d.date[t]),
    };
    if (screen(ds, conds, base).rows.length === 1) out.push({ t, noRs: hasRs && !useRs });
  }
  return out;
}

// ---------- Thong ke ----------

const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
function median(a) {
  if (!a.length) return null;
  const s = [...a].sort((x, y) => x - y);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
const rate = (a) => (a.length ? a.filter(Boolean).length / a.length : null);

// trades: ket qua simulateTrade da vao lenh (entered:true), ca lenh dang mo.
export function summarize(trades) {
  const closed = trades.filter((x) => !x.open);
  const nets = closed.map((x) => x.net);
  const wins = nets.filter((x) => x > 0);
  const losses = nets.filter((x) => x <= 0);
  const avgWin = mean(wins);
  const avgLoss = mean(losses);
  const grossLoss = -losses.reduce((a, b) => a + b, 0);
  const w2 = trades.map((x) => x.w2).filter((x) => x !== null && x !== undefined);
  const w3 = trades.map((x) => x.w3).filter((x) => x !== null && x !== undefined);
  return {
    n: closed.length,
    open: trades.length - closed.length,
    w1Rate: nets.length ? wins.length / nets.length : null,
    w2Rate: rate(w2), w2n: w2.length,
    w3Rate: rate(w3), w3n: w3.length,
    avgWin, avgLoss,
    ratio: avgWin !== null && avgLoss !== null && avgLoss !== 0 ? avgWin / -avgLoss : null,
    expectancy: mean(nets),
    profitFactor: grossLoss > 0 ? wins.reduce((a, b) => a + b, 0) / grossLoss : null,
    worst: nets.length ? nets.reduce((a, b) => (b < a ? b : a), Infinity) : null,
    gapRate: closed.length ? closed.filter((x) => x.gapThroughStop).length / closed.length : null,
    medianHold: median(closed.map((x) => x.hold)),
  };
}

// ---------- Backtest ----------

const CONTROL_COND = { id: 'control-1', on: true, type: 'priceMa', op: 'above', n: 50, unit: 'D', k: 3 };
const medianDate = (dates) => {
  if (!dates.length) return null;
  const s = [...dates].sort();
  return s[s.length >> 1];
};

// Mo phong moi tin hieu o moi muc phi; tra ve { signals, days, noRsSignals, sims: [{ex,date,byFee}] }.
function runGroup(stocks, marketAt, preset, fees, ma10Of) {
  const sims = [];
  let signals = 0;
  let noRsSignals = 0;
  const days = new Set();
  for (const st of stocks) {
    const sig = findSignals(st, marketAt, preset);
    if (!sig.length) continue;
    const ma10 = ma10Of(st);
    const limits = limitsFor(st.ex);
    for (const s of sig) {
      signals++;
      if (s.noRs) noRsSignals++;
      const date = st.d.date[s.t];
      days.add(date);
      const byFee = fees.map((f) => simulateTrade({ series: st.d, t: s.t, feePct: f, limits, ma10 }));
      sims.push({ ex: st.ex, date, byFee });
    }
  }
  return { signals, signalDays: days.size, noRsSignals, sims };
}

function describeGroup(g, fees, mainFee, splitDate) {
  const at = (sel) => g.sims.filter(sel).map((s) => s.byFee[0]).filter((x) => x.entered);
  const entered = at(() => true);
  const skipped = { ceiling: 0, gap: 0, noData: 0 };
  for (const s of g.sims) if (!s.byFee[0].entered) skipped[s.byFee[0].reason]++;
  const byFee = {};
  fees.forEach((f, i) => { byFee[String(f)] = summarize(g.sims.map((s) => s.byFee[i]).filter((x) => x.entered)); });
  const byExchange = {};
  for (const ex of [...new Set(g.sims.map((s) => s.ex))].sort()) byExchange[ex] = summarize(at((s) => s.ex === ex));
  const main = byFee[String(mainFee)];
  const rep = {
    signals: g.signals,
    signalDays: g.signalDays,
    entered: entered.length,
    skipped,
    closed: main.n,
    open: main.open,
    main,
    byFee,
    byExchange,
    byHalf: {
      splitDate,
      first: summarize(at((s) => splitDate !== null && s.date < splitDate)),
      second: summarize(at((s) => splitDate !== null && s.date >= splitDate)),
    },
    warnings: main.n < 30 ? ['mẫu nhỏ, chưa kết luận được'] : [],
  };
  return rep;
}

export function runBacktest({ hist, presets, feePct = 0.5, sensitivity = [0.3, 0.8] }) {
  const stocks = (hist?.stocks ?? []).filter((s) => s.d && s.d.close && s.d.close.length);
  const marketAt = marketAtFactory(hist?.market);
  const fees = [feePct, ...sensitivity.filter((f) => f !== feePct)];
  const ma10Cache = new WeakMap();
  const ma10Of = (st) => {
    let m = ma10Cache.get(st);
    if (!m) { m = sma(st.d.close, 10); ma10Cache.set(st, m); }
    return m;
  };

  const controlCache = new Map(); // theo base: nhom doi chung giong nhau giua cac bo cung base
  const out = {};
  let noRs = false;
  let usesVn = false;
  for (const preset of presets) {
    if (preset.conditions.some((c) => c.on && c.type === 'vnindexMa')) usesVn = true;
    const g = runGroup(stocks, marketAt, preset, fees, ma10Of);
    const key = JSON.stringify(preset.base);
    let cg = controlCache.get(key);
    if (!cg) {
      cg = runGroup(stocks, marketAt, { id: 'control', name: 'control', base: preset.base, conditions: [CONTROL_COND] }, fees, ma10Of);
      controlCache.set(key, cg);
    }
    const split = medianDate(g.sims.map((s) => s.date)) ?? medianDate(cg.sims.map((s) => s.date));
    const desc = describeGroup(g, fees, feePct, split);
    desc.name = preset.name;
    desc.noRsSignals = g.noRsSignals;
    desc.control = describeGroup(cg, fees, feePct, split);
    if (g.noRsSignals > 0) noRs = true;
    out[preset.id] = desc;
  }

  let from = null;
  let to = null;
  for (const s of stocks) {
    const a = s.d.date[0];
    const z = s.d.date[s.d.date.length - 1];
    if (from === null || a < from) from = a;
    if (to === null || z > to) to = z;
  }
  const warnings = [
    'chỉ có mã còn niêm yết hiện nay, nên kết quả đẹp hơn thực tế (thiếu mã đã huỷ niêm yết)',
    'giai đoạn 3 năm có thể chỉ gồm một hai trạng thái thị trường',
    'các lệnh cùng ngày tương quan với nhau, không phải các mẫu độc lập',
  ];
  if (noRs) warnings.unshift('chưa tính RS');
  if (usesVn && !hist?.market?.vnindex) warnings.push('thiếu dữ liệu VN-Index nên bộ có điều kiện VN-Index không có tín hiệu');
  return { feePct, sensitivity, noRs, range: { from, to }, stocks: stocks.length, presets: out, warnings };
}
