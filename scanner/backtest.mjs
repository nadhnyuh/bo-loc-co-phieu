// Backtest hai bo Breakout tren hist.bin (spec 6.8, 12.2). Ham thuan: khong mang, khong fs, khong Date.now.
// Tin hieu: chay chinh screen() tren chuoi cat toi phien t (chi them mot cong loc re, chac chan chi loai bo).
// Lenh: simulateTrade() theo quy tac 12.2.
import { screen, inScope } from '../src/screener/evaluate.js';
import { barsNeeded, validateCondition, withDefaults, unitsNeeded } from '../src/screener/model.js';
import { rankReturnsByDate } from '../src/screener/rank.js';
import { sma } from '../src/indicators/indicators.js';

export const BACKTEST_YEARS = 3;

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

// Gia san = dong cua phien truoc * (1 - bien), lam tron LEN theo buoc gia.
export function floorPrice(prevClose, limits) {
  const raw = prevClose * (1 - limits.band);
  const tick = tickOf(limits.ex, raw);
  return Math.ceil(raw / tick - 1e-9) * tick;
}

// Ket qua rong cua mot nua vi the: (ban*(1-phi) - mua*(1+phi)) / (mua*(1+phi)).
const legNet = (buy, sell, fee) => (sell * (1 - fee) - buy * (1 + fee)) / (buy * (1 + fee));

// SMA10 an toan: nen hong (khong huu han) trong cua so cho null thay vi lam hong ca chuoi.
export function sma10Safe(close) {
  const out = new Array(close.length).fill(null);
  for (let i = 9; i < close.length; i++) {
    let sum = 0;
    let ok = true;
    for (let j = i - 9; j <= i; j++) { if (!fin(close[j])) { ok = false; break; } sum += close[j]; }
    if (ok) out[i] = sum / 10;
  }
  return out;
}

const NODATA = Object.freeze({ entered: false, reason: 'noData' });

// Mo phong mot lenh tu tin hieu o phien t. `ma10` (tuy chon) la sma10Safe(close) tinh san de khoi tinh lai.
// Moi lenh ban (mo cua hoac dong cua) o nen bi khoa san (high <= gia san) khong khop duoc:
// chuyen sang gia mo cua cua nen ke tiep chua khoa san; neu chuoi het thi lenh con mo.
// gapThroughStop chi bat cho lenh cat lo khop o gia mo cua phien sau (khong bat cho lenh ban dong cua t+3).
export function simulateTrade({ series, t, feePct, limits, ma10 }) {
  const lim = resolveLimits(limits);
  const fee = (feePct ?? 0) / 100;
  const { open, high, low, close } = series;
  const n = close.length;
  const b = t + 1;
  if (b >= n || !fin(open[b]) || !fin(close[t])) return NODATA;
  const buy = open[b];
  if (buy >= ceilingPrice(close[t], lim)) return { entered: false, reason: 'ceiling' };
  if (buy > close[t] * 1.03 * (1 + EPS)) return { entered: false, reason: 'gap' };

  const stop = fin(low[t]) ? Math.min(low[t], buy * 0.94) : buy * 0.94;
  const ma = ma10 ?? sma10Safe(close);
  const out = { entered: true, buyIdx: b, buy, stop };

  // W2 / W3 chi phu thuoc gia mua va cac nen dong cua, khong phu thuoc duong di cua lenh.
  const i5 = t + 5;
  out.w2 = i5 < n && fin(close[i5]) ? legNet(buy, close[i5], fee) > 0 : null;
  out.w3 = null;
  let seen = 0;
  for (let j = t + 1; j <= t + 10 && j < n; j++) {
    if (!fin(close[j])) continue; // nen hong khong tinh la da quan sat
    seen++;
    if (close[j] >= buy * 1.05 * (1 - EPS)) { out.w3 = true; break; }
    if (close[j] <= buy * 0.95 * (1 + EPS)) { out.w3 = false; break; }
  }
  if (out.w3 === null && seen === 10) out.w3 = false;

  const bad = (j) => !(fin(open[j]) && fin(high[j]) && fin(low[j]) && fin(close[j]));
  const locked = (j) => fin(close[j - 1]) && high[j] <= floorPrice(close[j - 1], lim) + 1e-9;
  // Khop o gia mo cua cua nen m, hoac nen ke tiep chua khoa san. { open:true } khi het chuoi.
  const fillAtOpen = (m0, moved) => {
    for (let m = m0; ; m++) {
      if (m >= n) return { open: true };
      if (bad(m) || !fin(close[m - 1])) return { noData: true };
      if (!locked(m)) return { idx: m, px: open[m], moved: moved || m !== m0 };
    }
  };
  const fillAtClose = (j) => (locked(j) ? fillAtOpen(j + 1, true) : { idx: j, px: close[j], moved: false });

  const sells = []; // { w, px, idx }
  let sold = 0;
  let half = false;
  let early = false;
  let gap = false;
  let movedAny = false;
  const sell = (w, f) => { sells.push({ w, px: f.px, idx: f.idx }); sold += w; if (f.moved) movedAny = true; };
  for (let j = b; j <= t + MAX_HOLD && sold < 1 - EPS; j++) {
    if (j >= n) break; // chuoi het truoc khi lenh dong
    if (bad(j)) return NODATA;
    const k = j - t;
    if (k <= 2) { if (close[j] < stop) early = true; continue; }
    if (early || k === MAX_HOLD) {
      const f = fillAtClose(j);
      if (f.noData) return NODATA;
      if (!f.open) sell(1 - sold, f);
      break;
    }
    if (close[j] < stop) {
      const f = fillAtOpen(j + 1, false);
      if (f.noData) return NODATA;
      if (!f.open) { gap = f.px < stop; sell(1 - sold, f); }
      break;
    }
    if (half) {
      if (ma[j] === null || ma[j] === undefined) { if (j >= 9) return NODATA; continue; }
      if (close[j] < ma[j]) {
        const f = fillAtClose(j);
        if (f.noData) return NODATA;
        if (!f.open) sell(1 - sold, f);
        break;
      }
    } else if (close[j] >= buy * 1.1 * (1 - EPS)) {
      const f = fillAtClose(j);
      if (f.noData) return NODATA;
      if (f.open) break;
      sell(0.5, f);
      half = true;
    }
  }
  if (sold < 1 - EPS) return { ...out, open: true, net: null, w1: null, exitIdx: null, hold: null, gapThroughStop: false, floorLocked: movedAny };
  const net = sells.reduce((a, x) => a + x.w * legNet(buy, x.px, fee), 0);
  const exitIdx = Math.max(...sells.map((x) => x.idx));
  return { ...out, open: false, net, w1: net > 0, exitIdx, hold: exitIdx - b + 1, gapThroughStop: gap, floorLocked: movedAny };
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
// trung tung bit voi gia tri cuoi cua chuoi cat toi t. Chi nhan SMA (ma thieu = sma): EMA/WMA/VWMA khong dung sma().
function gateConds(conds) {
  return conds.filter((c) => c.on && validateCondition(c) === null)
    .map(withDefaults)
    .filter((c) => c.type === 'priceMa' && c.op === 'above' && c.unit === 'D' && c.ma === 'sma');
}

// Quet cac phien tin hieu cua mot ma: { signals: [{ t, noRs }], noRsBars }.
// noRsBars = so phien da chay screen() ma phai bo dieu kien rs (rs[t] khong phai so). `minT`: phien dau duoc xet.
// `fromDate` (YYYY-MM-DD): chi xet phien tu ngay nay; nen truoc do van dung de khoi dong chi bao.
// `ranks`: Map<n, Map<ticker, (hang|null)[]>> tu rankReturnsByDate; thieu -> dieu kien rsN thieu du lieu.
export function scanSignals(stock, marketAt, preset, minT = 0, fromDate = null, ranks = null) {
  const base = preset.base;
  preset = { ...preset, conditions: preset.conditions.filter((c) => c.type !== 'bp') }; // bp khong co lich su
  const res = { signals: [], noRsBars: 0 };
  // Khong con dieu kien bat nao (vd bp la dieu kien duy nhat): bo loc se khop moi ma o moi phien -> khong tin hieu.
  if (!preset.conditions.some((c) => c.on)) return res;
  if (!stock.d || !inScope(stock, base)) return res;
  const d = stock.d;
  const n = d.close.length;
  const hasRs = preset.conditions.some((c) => c.on && c.type === 'rs');
  const noRsConds = preset.conditions.filter((c) => c.type !== 'rs');
  const rsNs = [...new Set(preset.conditions.filter((c) => c.type === 'rsN' && Number.isInteger(c.n)).map((c) => c.n))];
  const gates = gateConds(preset.conditions).map((c) => ({ ma: sma(d.close, c.n) }));
  let startT = 0;
  if (fromDate) while (startT < n && d.date[startT] < fromDate) startT++;
  for (let t = Math.max(warmupOf(preset) - 1, minT, startT); t < n; t++) {
    let pass = true;
    for (const g of gates) if (!(fin(g.ma[t]) && d.close[t] > g.ma[t])) { pass = false; break; }
    if (!pass) continue;
    const rv = stock.rs?.[t];
    const useRs = fin(rv);
    const conds = useRs || !hasRs ? preset.conditions : noRsConds;
    const sd = { t: stock.t, ex: stock.ex, d: sliceSeries(d, t + 1), avgrs: useRs ? rv : null };
    if (rsNs.length) sd.rsn = Object.fromEntries(rsNs.map((k) => [k, ranks?.get(k)?.get(stock.t)?.[t] ?? null]));
    const ds = {
      stocks: [sd],
      market: marketAt(d.date[t]),
    };
    if (hasRs && !useRs) res.noRsBars++;
    if (screen(ds, conds, base).rows.length === 1) res.signals.push({ t, noRs: hasRs && !useRs });
  }
  return res;
}

export const findSignals = (stock, marketAt, preset, minT = 0) => scanSignals(stock, marketAt, preset, minT).signals;

// So nen toi thieu truoc khi bo co the cho tin hieu (do dieu kien dai nhat, toi thieu 20 cho GTGD).
export function warmupOf(preset) {
  const active = preset.conditions.filter((c) => c.on && validateCondition(c) === null);
  return Math.max(20, ...active.map(barsNeeded));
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

// Nhom doi chung: giong dieu kien thi truong va thanh khoan cua bo, chi can gia > MA50 va VN-Index > MA50.
export const controlPreset = (base) => ({
  id: 'control',
  name: 'control',
  base,
  conditions: [
    { id: 'control-1', on: true, type: 'priceMa', op: 'above', n: 50, unit: 'D', k: 3 },
    { id: 'control-2', on: true, type: 'vnindexMa', op: 'above', n: 50, unit: 'D' },
  ],
});

// Phien giua cua cac ngay tin hieu (trung vi tren; chan -> phan tu thu n/2). Cac tin hieu dung ngay nay
// thuoc NUA SAU (nua dau: ngay < moc; nua sau: ngay >= moc), nen tach luon xac dinh.
export const medianDate = (dates) => {
  if (!dates.length) return null;
  const s = [...dates].sort();
  return s[s.length >> 1];
};

// Mo phong moi tin hieu, moi ma chi giu mot vi the: tin hieu nam trong [t, nen thoat cuoi] cua lenh dang mo
// bi bo va dem la overlap. Lenh khong vao duoc (tran/gap/noData) khong chan tin hieu sau.
// Tra ve { signals, signalDays, overlap, noRsSignals, noRsBars, sims: [{ex,date,byFee}] }.
function runGroup(stocks, marketAt, preset, fees, ma10Of, minT = 0, fromDate = null, ranks = null) {
  const sims = [];
  let signals = 0;
  let overlap = 0;
  let noRsSignals = 0;
  let noRsBars = 0;
  const days = new Set();
  for (const st of stocks) {
    const scan = scanSignals(st, marketAt, preset, minT, fromDate, ranks);
    noRsBars += scan.noRsBars;
    if (!scan.signals.length) continue;
    const ma10 = ma10Of(st);
    const limits = limitsFor(st.ex);
    let blockedUntil = -1;
    for (const s of scan.signals) {
      signals++;
      if (s.noRs) noRsSignals++;
      const date = st.d.date[s.t];
      days.add(date);
      if (s.t <= blockedUntil) { overlap++; continue; }
      const first = simulateTrade({ series: st.d, t: s.t, feePct: fees[0], limits, ma10 });
      if (first.entered) blockedUntil = first.open ? Infinity : first.exitIdx;
      const rest = first.entered
        ? fees.slice(1).map((f) => simulateTrade({ series: st.d, t: s.t, feePct: f, limits, ma10 }))
        : fees.slice(1).map(() => first);
      sims.push({ ex: st.ex, date, byFee: [first, ...rest] });
    }
  }
  return { signals, signalDays: days.size, overlap, noRsSignals, noRsBars, sims };
}

// Gom ket qua mot nhom tin hieu da mo phong thanh bao cao (fees[0] la muc phi chinh).
export function describeSims(g, fees, splitDate) {
  const at = (sel) => g.sims.filter(sel).map((s) => s.byFee[0]).filter((x) => x.entered);
  const entered = at(() => true);
  const skipped = { ceiling: 0, gap: 0, noData: 0 };
  for (const s of g.sims) if (!s.byFee[0].entered) skipped[s.byFee[0].reason]++;
  const byFee = {};
  fees.forEach((f, i) => { byFee[String(f)] = summarize(g.sims.map((s) => s.byFee[i]).filter((x) => x.entered)); });
  const byExchange = {};
  for (const ex of [...new Set(g.sims.map((s) => s.ex))].sort()) byExchange[ex] = summarize(at((s) => s.ex === ex));
  const main = byFee[String(fees[0])];
  const warnings = [];
  if (main.n < 30) warnings.push('mẫu nhỏ, chưa kết luận được');
  if (entered.length > 0 && main.open / entered.length > 0.1) warnings.push('lệnh còn mở ở cuối dữ liệu bị loại khỏi thống kê');
  return {
    signals: g.signals,
    signalDays: g.signalDays,
    overlap: g.overlap,
    entered: entered.length,
    skipped,
    closed: main.n,
    open: main.open,
    openTrades: main.open,
    floorLocked: entered.filter((x) => x.floorLocked).length,
    main,
    byFee,
    byExchange,
    byHalf: {
      splitDate,
      first: summarize(at((s) => splitDate !== null && s.date < splitDate)),
      second: summarize(at((s) => splitDate !== null && s.date >= splitDate)),
    },
    warnings,
  };
}

// Ngay cach `date` (YYYY-MM-DD) dung `years` nam lich ve truoc (29/02 -> 28/02).
export function yearsBefore(date, years) {
  const y = String(Number(date.slice(0, 4)) - years).padStart(4, '0');
  const md = date.slice(4) === '-02-29' ? '-02-28' : date.slice(4);
  return `${y}${md}`;
}

// `years`: chi xet tin hieu trong ngan ay nam lich gan nhat (0/null: toan bo lich su).
export function runBacktest({ hist, presets, feePct = 0.5, sensitivity = [0.3, 0.8], years = BACKTEST_YEARS }) {
  const stocks = (hist?.stocks ?? []).filter((s) => s.d && s.d.close && s.d.close.length);
  let first = null;
  let to = null;
  for (const s of stocks) {
    const a = s.d.date[0];
    const z = s.d.date[s.d.date.length - 1];
    if (first === null || a < first) first = a;
    if (to === null || z > to) to = z;
  }
  const fromDate = years > 0 && to ? yearsBefore(to, years) : null;
  const marketAt = marketAtFactory(hist?.market);
  const fees = [feePct, ...sensitivity.filter((f) => f !== feePct)];
  const ma10Cache = new WeakMap();
  const ma10Of = (st) => {
    let m = ma10Cache.get(st);
    if (!m) { m = sma10Safe(st.d.close); ma10Cache.set(st, m); }
    return m;
  };

  const controlCache = new Map(); // theo (base, khoi dong): giong nhau giua cac bo cung base va cung do dai khoi dong
  const out = {};
  let noRs = false;
  let usesVn = false;
  // bp (% mua chu dong) khong co lich su: bo khoi bo truoc khi bat ky buoc nao nhin thay no.
  // Phong thu (phòng thủ): scanSignals cũng tự bỏ bp; ở đây bỏ sớm để warmupOf/rankReturnsByDate không thấy bp.
  const cleaned = presets.map((p) => ({
    preset: { ...p, conditions: p.conditions.filter((c) => c.type !== 'bp') },
    hadBp: p.conditions.some((c) => c.on && c.type === 'bp'),
  }));
  const ranks = new Map(); // n -> Map<ticker, hang theo ngay>, chi tinh khi co rsN dang bat
  for (const { preset } of cleaned) {
    for (const c of preset.conditions) {
      if (c.on && c.type === 'rsN' && validateCondition(c) === null && !ranks.has(c.n)) {
        ranks.set(c.n, rankReturnsByDate(stocks, c.n));
      }
    }
  }
  for (const { preset, hadBp } of cleaned) {
    if (preset.conditions.some((c) => c.on && c.type === 'vnindexMa')) usesVn = true;
    const g = runGroup(stocks, marketAt, preset, fees, ma10Of, 0, fromDate, ranks);
    const minT = warmupOf(preset) - 1; // nhom doi chung chi xet tu phien bo co the cho tin hieu
    const key = `${JSON.stringify(preset.base)}|${minT}`;
    let cg = controlCache.get(key);
    if (!cg) {
      cg = runGroup(stocks, marketAt, controlPreset(preset.base), fees, ma10Of, minT, fromDate);
      controlCache.set(key, cg);
    }
    const split = medianDate(g.sims.map((s) => s.date)) ?? medianDate(cg.sims.map((s) => s.date));
    const desc = describeSims(g, fees, split);
    desc.name = preset.name;
    desc.noRsSignals = g.noRsSignals;
    desc.noRsBars = g.noRsBars;
    if (g.noRsBars > 0) { noRs = true; desc.warnings.push('chưa tính RS'); }
    if (hadBp) desc.warnings.push('Bỏ qua % mua chủ động (không có lịch sử)');
    if (unitsNeeded(preset.conditions).some((u) => u === 'W' || u === 'M')) desc.warnings.push('Chưa backtest được điều kiện khung tuần/tháng');
    desc.control = describeSims(cg, fees, split);
    out[preset.id] = desc;
  }

  const from = fromDate && first !== null && first < fromDate ? fromDate : first;
  const warnings = [
    'chỉ có mã còn niêm yết hiện nay, nên kết quả đẹp hơn thực tế (thiếu mã đã huỷ niêm yết)',
    'giai đoạn 3 năm có thể chỉ gồm một hai trạng thái thị trường',
    'các lệnh cùng ngày tương quan với nhau, không phải các mẫu độc lập',
    'chưa giới hạn số mã nắm cùng lúc',
  ];
  if (noRs) warnings.unshift('chưa tính RS');
  if (usesVn && !hist?.market?.vnindex) warnings.push('thiếu dữ liệu VN-Index nên bộ có điều kiện VN-Index không có tín hiệu');
  return { feePct, sensitivity, noRs, years: years > 0 ? years : null, range: { from, to }, stocks: stocks.length, presets: out, warnings };
}
