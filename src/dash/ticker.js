// Numbers of the "Mã" tab. Pure: no DOM, no network. Anything that cannot be computed is null, never 0.
import { fin, last, median, pctChange, vsIndex, quoteOf, pricePosition, overMa } from './stats.js';
import { rrgForStock } from './rrg.js';
import { riskFlags, kindOf, peakRatio, receivableSurge } from './flags.js';
import { sectorRows, GROUPS as SECTOR_GROUPS } from './sector.js';
import { avgTradedValue } from '../indicators/indicators.js';
import { fmtNum, fmtPct, fmtDate } from '../shared/format.js';
import { sumLast } from '../shared/foreign.js';
import { divYield, listedSince, formatQuarter, quarterLabels as realQuarterLabels, closedDivYear } from '../shared/fund.js';
import { normName } from '../shared/state-own.js';
import { chartAssessment } from './chart-analysis.js';

export const MIN_PEERS = 4; // fewer finite values than this: no industry median (the viewed stock counts: itself and 3 others)
// A zero or negative multiple means a loss or negative equity, not a low valuation.
const POSITIVE_ONLY = new Set(['pe', 'pb', 'evEbitda', 'peg']);
export const usableMetric = (metric, v) => fin(v) && (!POSITIVE_ONLY.has(metric) || v > 0);

// Medians over all scanned stocks of one industry, the viewed stock included, so every stock of the industry is held against the same number.
// -> { count: stocks with fundamentals, medians: { [metric]: number | null } }
export function peerMedians(dataset, indId, metrics) {
  const peers = indId ? (dataset?.stocks ?? []).filter((s) => s?.f?.indId === indId) : [];
  const medians = {};
  for (const m of metrics) {
    const v = peers.map((s) => s.f[m]).filter((x) => usableMetric(m, x));
    medians[m] = v.length >= MIN_PEERS ? median(v) : null;
  }
  return { count: peers.length, medians };
}

// Distance of a stock's value to the industry median: % of the median, or percentage points for a metric that is itself in %.
export function peerGap(metric, value, med) {
  if (!usableMetric(metric, value) || !usableMetric(metric, med)) return null;
  if (!POSITIVE_ONLY.has(metric)) return { diff: value - med, points: true };
  return { diff: (value / med - 1) * 100, points: false };
}

// Largest first; a stock without a market cap goes last, then by ticker.
const byCap = (a, b) => (fin(b.mc) ? b.mc : -1) - (fin(a.mc) ? a.mc : -1) || (a.t < b.t ? -1 : 1);

// Typed text -> { stock } when it is a ticker, or { matches, total }: tickers that start with it, or company names with a word that starts with it.
// `stock` is also set when a text of 4 or more characters fits one company only; a shorter one may be a mistyped ticker.
export function searchTickers(dataset, raw, limit = 6) {
  const typed = String(raw ?? '').trim();
  const t = typed.toUpperCase();
  const known = (dataset?.stocks ?? []).filter((s) => s.d);
  const exact = known.find((s) => s.t === t);
  if (exact) return { stock: exact, matches: [exact], total: 1 };
  const q = normName(typed);
  if (q.length < 2) return { stock: null, matches: [], total: 0 };
  const found = known.filter((s) => s.t.startsWith(t) || ` ${normName(s.f?.name)}`.includes(` ${q}`)).sort(byCap);
  return { stock: found.length === 1 && q.length >= 4 ? found[0] : null, matches: found.slice(0, limit), total: found.length };
}

// The largest companies of the viewed stock's industry. The viewed one is always listed, last if it is not among them.
// -> { total, list: [{ stock, rank }], all: [{ stock, rank }] }, rank by market cap from 1
export function industryPeers(dataset, stock, limit = 8) {
  const indId = stock?.f?.indId;
  if (!indId) return { total: 0, list: [], all: [] };
  const all = dataset.stocks.filter((s) => s.d && s.f?.indId === indId).sort(byCap).map((s, i) => ({ stock: s, rank: i + 1 }));
  const list = all.slice(0, limit);
  if (!list.some((x) => x.stock.t === stock.t)) {
    const own = all.find((x) => x.stock.t === stock.t);
    if (own) list[list.length === limit ? limit - 1 : list.length] = own;
  }
  return { total: all.length, list, all };
}

const PEER_SORT_KEYS = new Set(['mc', 'pe', 'pb', 'roe']);
const peerVal = (s, key) => {
  if (key === 'mc') return fin(s.mc) && s.mc > 0 ? s.mc : null;
  if (key === 'roe') return fin(s.f?.roe) ? s.f.roe : null;
  return usableMetric(key, s.f?.[key]) ? s.f[key] : null;
};

// Filter and sort peer entries [{ stock, rank }] without mutating the input. Unusable values always sort last.
export function filterSortPeers(all, { sortKey = 'mc', sortDir = 'desc', maxPe = null, maxPb = null, minRoe = null } = {}) {
  if (!Array.isArray(all)) return [];
  const key = PEER_SORT_KEYS.has(sortKey) ? sortKey : 'mc';
  const asc = sortDir === 'asc';
  return all.filter(({ stock: s }) => {
    if (fin(maxPe) && !(usableMetric('pe', s.f?.pe) && s.f.pe <= maxPe)) return false;
    if (fin(maxPb) && !(usableMetric('pb', s.f?.pb) && s.f.pb <= maxPb)) return false;
    if (fin(minRoe) && !(fin(s.f?.roe) && s.f.roe >= minRoe)) return false;
    return true;
  }).sort((a, b) => {
    const va = peerVal(a.stock, key);
    const vb = peerVal(b.stock, key);
    if (va === null && vb === null) return a.stock.t < b.stock.t ? -1 : a.stock.t > b.stock.t ? 1 : 0;
    if (va === null) return 1;
    if (vb === null) return -1;
    return (asc ? va - vb : vb - va) || (a.stock.t < b.stock.t ? -1 : a.stock.t > b.stock.t ? 1 : 0);
  });
}

// Trading pace over the last `sessions` bars (objective: traded value and up/down/flat split, not money-flow labels).
export function tickerFlow(stock, { sessions = 20 } = {}) {
  const d = stock?.d;
  if (!Array.isArray(d?.close) || !Array.isArray(d?.volume) || !Array.isArray(d?.date) || !(sessions > 0)) return null;
  const { close, volume, date } = d;
  const len = Math.min(close.length, volume.length, date.length);
  if (len < sessions + 1) return null;
  const start = len - sessions - 1;
  for (let i = start; i < len; i++) {
    if (!fin(close[i]) || !fin(volume[i]) || volume[i] < 0 || !date[i]) return null;
  }
  const last = len - 1;
  const lastValue = close[last] * volume[last];
  let prevSum = 0;
  for (let i = start; i < last; i++) prevSum += close[i] * volume[i];
  const avg20 = prevSum / sessions;
  const ratio = avg20 > 0 ? lastValue / avg20 : null;
  const vsAvg = ratio !== null ? (ratio - 1) * 100 : null;
  const a5 = avgTradedValue(close, volume, 5);
  const a20 = avgTradedValue(close, volume, 20);
  const flow5v20 = fin(a5) && fin(a20) && a20 > 0 ? a5 / a20 : null;
  let upValue = 0, downValue = 0, flatValue = 0, upN = 0, downN = 0, flatN = 0;
  for (let i = len - sessions; i < len; i++) {
    const tv = close[i] * volume[i];
    if (close[i] > close[i - 1]) { upValue += tv; upN++; }
    else if (close[i] < close[i - 1]) { downValue += tv; downN++; }
    else { flatValue += tv; flatN++; }
  }
  const total = upValue + downValue + flatValue;
  const up = total > 0 ? (upValue / total) * 100 : null;
  const down = total > 0 ? (downValue / total) * 100 : null;
  const flat = total > 0 ? (flatValue / total) * 100 : null;
  const tilt = total > 0 ? (up - down >= 10 ? 'up' : down - up >= 10 ? 'down' : 'even') : null;
  return { date: date[last], lastValue, avg20, ratio, vsAvg, flow5v20, upValue, downValue, flatValue, upN, downN, flatN, up, down, flat, tilt };
}

export const RETURN_SESSIONS = [5, 20, 60];
// [{ n, ret, rel }]: the stock's change over n of its sessions, and its lead over VN-Index in percentage points.
// The index is read on the stock's own two dates, so a halted stock is not compared with other days;
// series without dates are taken as aligned.
export function returnsVsIndex(stock, market) {
  const d = stock?.d;
  const ix = market?.vnindex;
  return RETURN_SESSIONS.map((n) => {
    const ret = pctChange(d?.close, n);
    if (ret === null) return { n, ret, rel: null };
    if (!Array.isArray(d.date) || !Array.isArray(ix?.date)) return { n, ret, rel: vsIndex(d.close, ix?.close, n) };
    const at = (iso) => { const i = ix.date.lastIndexOf(iso); return i < 0 ? null : ix.close[i]; };
    const now = at(d.date[d.date.length - 1]);
    const then = at(d.date[d.date.length - 1 - n]);
    return { n, ret, rel: fin(now) && fin(then) && then > 0 ? ret - (now / then - 1) * 100 : null };
  });
}

// P/E on the average profit of the last 5 years: shows a low P/E that rests on one unusually good year.
// null without 5 known years or without an average profit. f.yr.profit is in billion VND, mc in VND.
export function averagePe(stock) {
  const years = (Array.isArray(stock?.f?.yr?.profit) ? stock.f.yr.profit : []).slice(0, 5);
  if (years.length < 5 || !years.every(fin) || !fin(stock.mc) || !(stock.mc > 0)) return null;
  const mean = years.reduce((a, v) => a + v, 0) / 5;
  return mean > 0 ? stock.mc / 1e9 / mean : null;
}
const PEAK_RATIO = 1.5;
// The remark for the case above, or null.
export function peakProfitNote(stock) {
  const avg = averagePe(stock);
  const pe = stock?.f?.pe;
  if (avg === null || !usableMetric('pe', pe) || avg < pe * PEAK_RATIO) return null;
  return `P/E hiện tại ${fmtNum(pe, 1)}, nhưng tính trên lãi bình quân 5 năm là ${fmtNum(avg, 1)}: lãi gần đây cao hơn hẳn bình thường. Ngành chu kỳ hay trông rẻ nhất đúng lúc lãi ở đỉnh.`;
}

// [[ymd, net]] -> [[ymd, running total]]; broken entries are dropped.
export function cumulative(series) {
  let sum = 0;
  return (Array.isArray(series) ? series : []).filter((p) => Array.isArray(p) && fin(p[0]) && fin(p[1]))
    .map(([ymd, v]) => { sum += v; return [ymd, Math.round(sum * 100) / 100 + 0]; });
}

// The package keeps the 8 quarters without their names, so they are only counted back from the newest one.
export const quarterLabels = (n = 8) => Array.from({ length: n }, (_, i) => (i === 0 ? 'Mới nhất' : `−${i} quý`));
export const GROWTH_KEYS = ['profit', 'revenue', 'eps', 'roe', 'roic', 'cfo', 'fcf'];
export const MONEY_KEYS = ['cfo', 'fcf']; // 4-quarter totals in billion VND
export const LEVEL_KEYS = ['roe', 'roic', ...MONEY_KEYS]; // levels (ROE and ROIC in %); the others are changes on the year in %
export const MARGIN_KEYS = ['gm', 'nm', 'dInv', 'dRec']; // margins in %, then days
export const BANK_KEYS = ['npl', 'coverage', 'nim', 'cir', 'provRate', 'writeoff']; // all in %
export const hasQuarters = (gq, key) => Array.isArray(gq?.[key]) && gq[key].some(fin);
// Bars for a chart, oldest quarter first. Uses real quarter labels from gq.last when present.
export function growthBars(gq, key) {
  if (!hasQuarters(gq, key)) return [];
  const len = gq[key].length;
  const real = realQuarterLabels(gq.last, len);
  if (real) return gq[key].map((v, i) => ({ label: real[len - 1 - i], value: fin(v) ? v : null })).reverse();
  const names = quarterLabels(len);
  return gq[key].map((v, i) => ({ label: names[i], value: fin(v) ? v : null })).reverse();
}

const isBankRec = (f) => Boolean(f) && (f.type === 'bank' || kindOf(f) === 'bank');
const EMPTY_COMPARE = { tickers: [], isAllBanks: false, groups: [], rows: [] };

// Normalize arguments so callers can pass:
// - compareTickers(dataset, stocks, opts)    (new canonical form)
// - compareTickers(stocks, dataset, opts)    (convenience)
// - compareTickers(dataset, stockA, stockB)  (legacy 2-stock form)
// - compareTickers(stockA, stockB, dataset)  (previous repo form)
function normalizeCompareArgs(arg1, arg2, arg3) {
  let dataset = null;
  let raw = [];
  let opts = {};
  if (Array.isArray(arg2)) {
    dataset = arg1;
    raw = arg2;
    opts = arg3 && typeof arg3 === 'object' ? arg3 : {};
  } else if (Array.isArray(arg1)) {
    raw = arg1;
    dataset = arg2;
    opts = arg3 && typeof arg3 === 'object' ? arg3 : {};
  } else if (arg1 && Array.isArray(arg1.stocks)) {
    dataset = arg1;
    raw = [arg2, arg3];
  } else {
    raw = [arg1, arg2];
    dataset = arg3;
  }
  const stocks = [];
  const seen = new Set();
  for (const s of raw) {
    if (!s || !s.t || seen.has(s.t)) continue;
    seen.add(s.t);
    stocks.push(s);
    if (stocks.length === 3) break;
  }
  return { dataset, stocks, opts };
}

// Side-by-side comparison for 2 or 3 stocks, split into 3 groups:
// "Giá & Giao dịch", "Định giá & An toàn", and "Hiệu quả" (auto-switches to bank metrics when all stocks are banks).
// Pure: no DOM. Returns { tickers, isAllBanks, groups, rows }.
export function compareTickers(arg1, arg2, arg3) {
  const { dataset, stocks, opts } = normalizeCompareArgs(arg1, arg2, arg3);
  if (stocks.length < 2) return EMPTY_COMPARE;
  const session = dataset?.session?.date ?? null;
  const ix = dataset?.market?.vnindex ?? null;
  const isAllBanks = stocks.every((s) => isBankRec(s.f));
  const scoreFn = typeof opts.scoreFn === 'function' ? opts.scoreFn : null;

  const picked = stocks.map((s) => {
    const f = s.f ?? {};
    const q = quoteOf(s, session);
    const pos = pricePosition(s);
    const flow = tickerFlow(s);
    const avgTv = fin(flow?.avg20) ? flow.avg20 : avgTradedValue(s.d?.close, s.d?.volume, 20);
    const rrgD = rrgForStock(s, ix, { timeframe: 'd', trail: 1 });
    const rrgW = rrgForStock(s, ix, { timeframe: 'w', trail: 1 });
    const scores = scoreFn ? scoreFn({ stock: s, dataset }) : null;
    const flags = s.f ? riskFlags(s) : null;
    return {
      price: q?.price ?? null,
      chgPct: q?.chgPct ?? null,
      capBn: fin(s.mc) ? s.mc / 1e9 : null,
      avgTvBn: fin(avgTv) ? avgTv / 1e9 : null,
      ma50Pct: pos?.ma50Pct ?? null,
      ma200Pct: pos?.ma200Pct ?? null,
      ma200wPct: pos?.ma200wPct ?? null,
      rrgD: rrgD?.label ?? null,
      rrgW: rrgW?.label ?? null,
      period: formatQuarter(f.gq?.last),
      pe: usableMetric('pe', f.pe) ? f.pe : null,
      pb: usableMetric('pb', f.pb) ? f.pb : null,
      divYield: divYield(f.div, last(s.d?.close), session, listedSince(s.d)),
      scoreVal: scores?.valuation?.score ?? null,
      scoreQual: scores?.quality?.score ?? null,
      scoreTech: scores?.technical?.score ?? null,
      riskFlags: flags === null ? null : (flags.length ? flags.map((x) => x.label).join(', ') : 'Không'),
      roe: fin(f.roe) ? f.roe : null,
      roic: fin(f.roic) ? f.roic : null,
      grossMargin: fin(f.grossMargin) ? f.grossMargin : null,
      netMargin: fin(f.netMargin) ? f.netMargin : null,
      profitCagr3y: fin(f.cagr?.profit?.[2]) ? f.cagr.profit[2] : null,
      netDebtEq: fin(f.netDebtEq) ? f.netDebtEq : null,
      nim: fin(f.nim) ? f.nim : null,
      npl: fin(f.npl) ? f.npl : null,
      coverage: fin(f.coverage) ? f.coverage : null,
      cir: fin(f.cir) ? f.cir : null,
      loanGrowth: fin(f.loanGrowth) ? f.loanGrowth : null,
    };
  });

  const row = (label, key, fmt, useTone = false, wrap = false) => {
    const values = picked.map((p) => p[key]);
    return { label, values, a: values[0] ?? null, b: values[1] ?? null, fmt, tone: useTone, ...(wrap ? { wrap: true } : {}) };
  };

  const groups = [
    {
      title: 'Giá & Giao dịch',
      rows: [
        row('Giá đóng cửa', 'price', 'num0'),
        row('% phiên', 'chgPct', 'pct', true),
        row('Vốn hoá (tỉ)', 'capBn', 'num0'),
        row('GTGD TB20 (tỉ)', 'avgTvBn', 'num1'),
        row('Cách MA50 %', 'ma50Pct', 'pct', true),
        row('Cách MA200 %', 'ma200Pct', 'pct', true),
        row('Cách MA200 tuần %', 'ma200wPct', 'pct', true),
        row('RRG Ngày', 'rrgD', 'text'),
        row('RRG Tuần', 'rrgW', 'text'),
      ],
    },
    {
      title: 'Định giá & An toàn',
      rows: [
        row('Kỳ BCTC', 'period', 'text'),
        row('P/E', 'pe', 'num1'),
        row('P/B', 'pb', 'num2'),
        row('Cổ tức %', 'divYield', 'num1'),
        row('Điểm Định giá', 'scoreVal', 'num1'),
        row('Điểm Chất lượng', 'scoreQual', 'num1'),
        row('Điểm Kỹ thuật', 'scoreTech', 'num1'),
        row('Cờ rủi ro', 'riskFlags', 'text', false, true),
      ],
    },
    {
      title: 'Hiệu quả',
      rows: isAllBanks
        ? [
          row('ROE %', 'roe', 'num1'),
          row('NIM %', 'nim', 'num1'),
          row('Nợ xấu (NPL) %', 'npl', 'num1'),
          row('Bao phủ nợ xấu %', 'coverage', 'num0'),
          row('CIR %', 'cir', 'num1'),
          row('Tăng trưởng tín dụng %', 'loanGrowth', 'num1'),
        ]
        : [
          row('ROE %', 'roe', 'num1'),
          row('ROIC %', 'roic', 'num1'),
          row('Biên LN gộp %', 'grossMargin', 'num1'),
          row('Biên LN ròng %', 'netMargin', 'num1'),
          row('Tăng trưởng LNST 3 năm %/năm', 'profitCagr3y', 'num1'),
          row('Nợ vay ròng/Vốn chủ', 'netDebtEq', 'num2'),
        ],
    },
  ];

  return {
    tickers: stocks.map((s) => s.t),
    isAllBanks,
    groups,
    rows: groups.flatMap((g) => g.rows),
  };
}

const SECTOR_GROUP_LABEL = Object.fromEntries(SECTOR_GROUPS);
const sectorCache = new WeakMap();

function sectorRowOf(dataset, indId) {
  if (!dataset || !indId || !Array.isArray(dataset.stocks)) return null;
  let map = sectorCache.get(dataset);
  if (!map) {
    map = new Map(sectorRows(dataset).map((r) => [r.id, r]));
    sectorCache.set(dataset, map);
  }
  return map.get(indId) ?? null;
}

function avgPe5y(stock) {
  const ys = stock?.f?.yr?.profit;
  if (!fin(stock?.mc) || stock.mc <= 0 || !Array.isArray(ys)) return null;
  const vals = ys.slice(0, 5).filter(fin);
  if (vals.length < 3) return null;
  const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
  return avg > 0 ? stock.mc / (avg * 1e9) : null;
}

function invSurge(f) {
  const a = f?.gq?.dInv;
  if (!Array.isArray(a) || a.length < 3 || !fin(a[0]) || a[0] < 90) return null;
  const prev = a.slice(1, 5).filter(fin);
  if (prev.length < 2) return null;
  const avg = prev.reduce((s, x) => s + x, 0) / prev.length;
  if (!(avg > 0)) return null;
  const pct = (a[0] / avg - 1) * 100;
  return pct >= 30 ? { cur: a[0], pct } : null;
}

function steadyCashDivYears(f, session) {
  const by = f?.divByYear && typeof f.divByYear === 'object' ? f.divByYear : null;
  if (!by) return 0;
  const end = closedDivYear(session) ?? Math.max(...Object.keys(by).map(Number).filter(Number.isInteger), 0);
  if (!end) return 0;
  let streak = 0;
  for (let y = end; y >= end - 4; y--) {
    const row = by[y];
    if (row && fin(row.cash) && row.cash > 0) streak++;
    else break;
  }
  return streak;
}

function divYearSummary(f) {
  const by = f?.divByYear && typeof f.divByYear === 'object' ? f.divByYear : null;
  if (!by) return [];
  return Object.keys(by)
    .map(Number)
    .filter(Number.isInteger)
    .sort((a, b) => b - a)
    .slice(0, 4)
    .map((y) => {
      const r = by[y];
      const parts = [];
      if (fin(r?.cash) && r.cash > 0) parts.push(`${fmtNum(r.cash, 1)}% TM`);
      if (fin(r?.stock) && r.stock > 0) parts.push(`${fmtNum(r.stock, 1)}% CP`);
      return parts.length ? `${y}: ${parts.join(', ')}` : `${y}: không chia`;
    });
}

function scoreTone(score) {
  if (!fin(score)) return '';
  return score >= 7 ? 'good' : score >= 5 ? 'warn' : 'bad';
}

function rrgTone(phase) {
  if (phase === 'lead') return 'good';
  if (phase === 'improve') return 'accent';
  if (phase === 'weaken') return 'warn';
  if (phase === 'lag') return 'bad';
  return '';
}

function marketContextOf(stock, dataset) {
  const ix = dataset?.market?.vnindex ?? null;
  const vniClose = last(ix?.close);
  const vni20 = pctChange(ix?.close, 20);
  const vniMa50 = overMa(ix?.close, 50);
  const vniMa200 = overMa(ix?.close, 200);
  const peHist = dataset?.market?.peHist;
  const mktPe = Array.isArray(peHist) && peHist.length ? peHist[peHist.length - 1]?.v : null;
  const sec = sectorRowOf(dataset, stock?.f?.indId);
  return { ix, vniClose, vni20, vniMa50, vniMa200, mktPe: fin(mktPe) ? mktPe : null, sec };
}

// Instant on-device 4-lens deep assessment built strictly from verified dataset numbers (no buy/sell advice, no real investor names).
export function quickAssessment(stock, dataset, { scores = null, flags = null, history = null } = {}) {
  if (!stock || !stock.t) return null;
  const f = stock.f ?? {};
  const session = dataset?.session?.date ?? null;
  const q = quoteOf(stock, session);
  const pos = pricePosition(stock);
  const mkt = marketContextOf(stock, dataset);
  const rrgD = mkt.ix ? rrgForStock(stock, mkt.ix, { timeframe: 'd', trail: 1 }) : null;
  const rrgW = mkt.ix ? rrgForStock(stock, mkt.ix, { timeframe: 'w', trail: 1 }) : null;
  const fList = Array.isArray(flags) ? flags : riskFlags(stock);
  const fgn20 = Array.isArray(stock.fgn) ? sumLast(stock.fgn, 20) : null;
  const kind = kindOf(f);
  const bank = kind === 'bank';
  const pm = f.indId && dataset ? peerMedians(dataset, f.indId, ['pe', 'pb', 'roe']) : { count: 0, medians: {} };
  const med = pm.count >= MIN_PEERS ? pm.medians : {};
  const peGap = peerGap('pe', f.pe, med.pe);
  const pbGap = peerGap('pb', f.pb, med.pb);
  const roeGap = peerGap('roe', f.roe, med.roe);
  const pk = peakRatio(f);
  const recS = receivableSurge(f);
  const invS = invSurge(f);
  const dy = divYield(f.div, last(stock.d?.close), session, listedSince(stock.d));
  const divStreak = steadyCashDivYears(f, session);
  const peAvg5 = avgPe5y(stock);

  // 1. Summary chips (5-second scan, 3 separate scores — never summed)
  const chips = [];
  if (scores) {
    for (const [k, label] of [['valuation', 'Định giá'], ['quality', 'Chất lượng'], ['technical', 'Kỹ thuật']]) {
      const s = scores[k];
      if (s && fin(s.score)) chips.push({ text: `${label} ${fmtNum(s.score, 1)}`, tone: scoreTone(s.score) });
    }
  }
  if (rrgD?.label) chips.push({ text: `RRG ngày: ${rrgD.label}`, tone: rrgTone(rrgD.phase) });
  if (rrgW?.label && rrgW.label !== rrgD?.label) chips.push({ text: `RRG tuần: ${rrgW.label}`, tone: rrgTone(rrgW.phase) });

  // 2. Concise context overview (price position, RRG alignment, VN-Index, sector)
  const ovBits = [];
  if (!stock.f) {
    ovBits.push(`${stock.t} chưa có số liệu cơ bản để chấm đủ 3 trụ cột.`);
  } else if (scores?.quality && fin(scores.quality.score) && scores?.technical && fin(scores.technical.score)) {
    const qS = scores.quality.score;
    const tS = scores.technical.score;
    const vS = scores.valuation?.score;
    if (qS >= 6.5 && tS < 5) ovBits.push(`${stock.t} có nền tảng kinh doanh khá/tốt nhưng xu hướng giá đang yếu.`);
    else if (qS < 5 && fin(vS) && vS >= 6.5) ovBits.push(`${stock.t} trông rẻ về định giá nhưng chất lượng kinh doanh còn mỏng.`);
    else if (qS >= 6.5 && tS >= 6.5) ovBits.push(`${stock.t} đang đồng thuận cả chất lượng kinh doanh lẫn xu hướng giá.`);
  }
  if (pos && (fin(pos.ma50Pct) || fin(pos.ma200Pct))) {
    const pBits = [];
    if (fin(pos.ma50Pct)) pBits.push(`${pos.ma50Pct >= 0 ? 'trên' : 'dưới'} MA50 (${fmtPct(pos.ma50Pct)})`);
    if (fin(pos.ma200Pct)) pBits.push(`${pos.ma200Pct >= 0 ? 'trên' : 'dưới'} MA200 (${fmtPct(pos.ma200Pct)})`);
    ovBits.push(`Giá đang ${pBits.join(', ')}.`);
  }
  if (rrgW?.label && rrgD?.label && rrgW.label !== rrgD.label) {
    ovBits.push(`RRG tuần ở pha ${rrgW.label} nhưng RRG ngày đã chuyển sang ${rrgD.label}.`);
  }
  if (fin(mkt.vniMa50) || fin(mkt.vniMa200)) {
    const vState = fin(mkt.vniMa50) && fin(mkt.vniMa200)
      ? (mkt.vniMa50 >= 0 && mkt.vniMa200 >= 0 ? 'trên cả MA50 và MA200' : mkt.vniMa50 < 0 && mkt.vniMa200 < 0 ? 'dưới cả MA50 và MA200' : mkt.vniMa50 >= 0 ? 'trên MA50, dưới MA200' : 'dưới MA50, trên MA200')
      : (fin(mkt.vniMa50) ? (mkt.vniMa50 >= 0 ? 'trên MA50' : 'dưới MA50') : (mkt.vniMa200 >= 0 ? 'trên MA200' : 'dưới MA200'));
    ovBits.push(`VN-Index đang ${vState}.`);
  }
  if (mkt.sec) {
    const gLbl = SECTOR_GROUP_LABEL[mkt.sec.group];
    const secParts = [];
    if (gLbl) secParts.push(`nhóm ${gLbl}`);
    if (fin(mkt.sec.breadth)) secParts.push(`${fmtNum(mkt.sec.breadth, 0)}% mã trên MA50`);
    if (secParts.length) ovBits.push(`Ngành ${mkt.sec.name}: ${secParts.join(', ')}.`);
  }
  if (ovBits.length === 0) {
    ovBits.push(fList.length > 0 ? `${stock.t} đang bật ${fList.length} cờ rủi ro cần kiểm chứng kỹ.` : `${stock.t} chưa ghi nhận cờ rủi ro tự động nào.`);
  }

  // 3. Lens 1: Lợi thế & Chất lượng kinh doanh (Moat & Quality)
  const moat = [];
  const pushUnique = (arr, text, max) => {
    if (!text || arr.length >= max) return;
    if (!arr.includes(text)) arr.push(text);
  };
  const qGood = scores?.quality?.reasons?.find((r) => r?.ok === true && r.text)?.text;
  pushUnique(moat, qGood, 4);

  if (bank) {
    if (fin(f.roe) && fin(f.nim) && !qGood) {
      pushUnique(moat, `ROE ${fmtNum(f.roe, 1)}%, NIM ${fmtNum(f.nim, 1)}%${fin(f.cir) ? `, tỷ lệ chi phí/thu nhập CIR ${fmtNum(f.cir, 1)}%` : ''}.`, 4);
    } else if (fin(f.cir) && f.cir <= 40) {
      pushUnique(moat, `Kiểm soát chi phí tốt với CIR ${fmtNum(f.cir, 1)}%${fin(f.coverage) && f.coverage >= 100 ? ` và bộ đệm bao phủ nợ xấu ${fmtNum(f.coverage, 0)}%` : ''}.`, 4);
    }
    if (fin(f.coverage) && f.coverage >= 120 && !moat.some((m) => /bao phủ/.test(m))) {
      pushUnique(moat, `Bộ đệm dự phòng dày: bao phủ nợ xấu ${fmtNum(f.coverage, 0)}% (NPL ${fin(f.npl) ? `${fmtNum(f.npl, 2)}%` : '—'}).`, 4);
    }
    if (fin(f.loanGrowth) && f.loanGrowth >= 12) {
      pushUnique(moat, `Tăng trưởng tín dụng đạt ${fmtNum(f.loanGrowth, 1)}%${fin(f.ldr) ? ` (LDR ${fmtNum(f.ldr, 1)}%)` : ''}.`, 4);
    }
  } else if (stock.f) {
    const gm = f.gq?.gm;
    if (Array.isArray(gm) && fin(gm[0]) && fin(gm[4]) && gm[0] - gm[4] >= 3 && (!fin(gm[1]) || !fin(gm[5]) || gm[1] - gm[5] >= 1)) {
      pushUnique(moat, `Biên lợi nhuận gộp đang mở rộng (${fmtNum(gm[4], 1)}% → ${fmtNum(gm[0], 1)}% so cùng kỳ), dấu hiệu cải thiện sức mạnh định giá.`, 4);
    }
    if (kind === 'company' && fin(f.netDebtEq) && f.netDebtEq < 0) {
      pushUnique(moat, `Bảng cân đối tiền mặt ròng dương (Nợ vay ròng/VCSH ${fmtNum(f.netDebtEq, 2)} lần), ít áp lực lãi vay.`, 4);
    }
    if (fin(f.cfoProfit) && f.cfoProfit >= 0.9 && fin(f.cfo) && f.cfo > 0) {
      pushUnique(moat, `Lợi nhuận chuyển hoá tốt thành tiền thật (CFO/LNST ${fmtNum(f.cfoProfit, 2)} lần${fin(f.fcf) && f.fcf > 0 ? `, FCF 4Q +${fmtNum(f.fcf, 0)} tỉ` : ''}).`, 4);
    }
  }
  if (divStreak >= 3) {
    pushUnique(moat, `Trả cổ tức tiền mặt đều đặn ${divStreak} năm tài chính liên tiếp${fin(dy) ? ` (tỷ suất 12T: ${fmtNum(dy, 1)}%)` : ''}.`, 4);
  } else if (fin(dy) && dy >= 5) {
    pushUnique(moat, `Tỷ suất cổ tức tiền mặt 12 tháng đạt ${fmtNum(dy, 1)}%.`, 4);
  }
  if (fin(fgn20) && fgn20 >= 10) {
    pushUnique(moat, `Khối ngoại mua ròng 20 phiên gần nhất ước tính +${fmtNum(fgn20, 1)} tỉ đồng.`, 4);
  }
  if (history?.entries?.length > 0) {
    const latest = history.entries[0];
    pushUnique(moat, `Gần đây lọt bộ lọc ${latest.sets.slice(0, 2).join(', ')} (${fmtDate(latest.date)}).`, 4);
  }

  // 4. Lens 2: Biên an toàn & Định giá (Margin of Safety & Valuation)
  const valuation = [];
  const vGood = scores?.valuation?.reasons?.find((r) => r?.ok === true && r.text)?.text;
  pushUnique(valuation, vGood, 3);
  if (peGap && !valuation.some((x) => /P\/E/.test(x))) {
    const dir = peGap.diff <= -10 ? 'thấp hơn' : peGap.diff >= 10 ? 'cao hơn' : 'tương đương';
    valuation.push(`P/E ${fmtNum(f.pe, 1)} đang ${dir} trung vị ngành (${fmtNum(med.pe, 1)}, ${fmtPct(peGap.diff, 0)})${fin(peAvg5) ? `; P/E theo lãi TB 5 năm là ${fmtNum(peAvg5, 1)}` : ''}.`);
  } else if (usableMetric('pe', f.pe) && fin(peAvg5) && valuation.length < 3) {
    valuation.push(`P/E hiện tại ${fmtNum(f.pe, 1)} so với P/E theo lợi nhuận bình quân 5 năm là ${fmtNum(peAvg5, 1)}.`);
  }
  if (pbGap && valuation.length < 3) {
    const dir = pbGap.diff <= -10 ? 'thấp hơn' : pbGap.diff >= 10 ? 'cao hơn' : 'gần bằng';
    const roeNote = roeGap ? ` trong khi ROE ${roeGap.diff >= 0 ? 'cao hơn' : 'thấp hơn'} ngành ${fmtNum(Math.abs(roeGap.diff), 1)} đ%` : '';
    valuation.push(`P/B ${fmtNum(f.pb, 2)} ${dir} trung vị ngành (${fmtNum(med.pb, 2)})${roeNote}.`);
  }
  if (pos && fin(pos.ma200wPct) && valuation.length < 3) {
    valuation.push(`Vị thế dài hạn: giá cách MA200 tuần ${fmtPct(pos.ma200wPct)}${fin(pos.fromHighPct) ? `, cách đỉnh lịch sử ${fmtPct(pos.fromHighPct)}` : ''}.`);
  } else {
    const tGood = scores?.technical?.reasons?.find((r) => r?.ok === true && r.text)?.text;
    pushUnique(valuation, tGood, 3);
  }

  // 5. Lens 3: Phản biện ngược — Mâu thuẫn thực sự & Rủi ro (Invert: Where can we lose money?)
  const contradictions = [];
  const addContra = (msg) => { if (msg && !contradictions.includes(msg)) contradictions.push(msg); };

  // C1: Cơ bản tốt vs Giá gãy MA200 / RRG suy yếu
  if (scores?.quality && fin(scores.quality.score) && scores.quality.score >= 6.5) {
    const below200 = pos && fin(pos.ma200Pct) && pos.ma200Pct < 0;
    const bothLag = rrgW?.phase === 'lag' && rrgD?.phase === 'lag';
    if (below200 || bothLag) {
      addContra(`Mâu thuẫn cơ bản – xu hướng: chất lượng chấm ${fmtNum(scores.quality.score, 1)}/10 nhưng ${below200 ? `giá vẫn dưới MA200 (${fmtPct(pos.ma200Pct)})` : 'RRG ngày và tuần cùng suy yếu'} — thị trường có thể đang phản ánh rủi ro chưa hiện trên BCTC.`);
    }
  }
  // C2: Giá kéo căng gặp lực xả / cơ bản hụt hơi
  const stretched = (pos && fin(pos.ma20Pct) && pos.ma20Pct >= 15) || (fin(q?.rsi) && q.rsi >= 75);
  const gmShrink = Array.isArray(f.gq?.gm) && fin(f.gq.gm[0]) && fin(f.gq.gm[4]) && f.gq.gm[0] - f.gq.gm[4] <= -3;
  const profDrop = Array.isArray(f.gq?.profit) && fin(f.gq.profit[0]) && f.gq.profit[0] < 0;
  if (stretched && ((fin(fgn20) && fgn20 <= -10) || gmShrink || profDrop)) {
    const why = [];
    if (fin(fgn20) && fgn20 <= -10) why.push(`khối ngoại bán ròng ${fmtNum(fgn20, 1)} tỉ/20p`);
    if (gmShrink) why.push('biên gộp thu hẹp');
    if (profDrop) why.push(`LNST quý mới giảm ${fmtNum(Math.abs(f.gq.profit[0]), 1)}%`);
    addContra(`Giá kéo căng (${pos && fin(pos.ma20Pct) ? `cách MA20 ${fmtPct(pos.ma20Pct)}` : `RSI ${fmtNum(q.rsi, 0)}`}) trong khi ${why.join(', ')} — biên an toàn ngắn hạn mỏng.`);
  }
  // C3: Bẫy giá trị (P/E rẻ hơn ngành nhưng lãi giảm / đỉnh chu kỳ)
  const cagr3Neg = fin(f.cagr?.profit?.[2]) && f.cagr.profit[2] < 0;
  const qProfSharpDrop = Array.isArray(f.gq?.profit) && fin(f.gq.profit[0]) && f.gq.profit[0] < -10;
  if (peGap && peGap.diff <= -20 && (cagr3Neg || qProfSharpDrop || (fin(pk) && pk >= 2))) {
    addContra(`Coi chừng bẫy giá trị: P/E thấp hơn ngành ${fmtNum(Math.abs(peGap.diff), 0)}% nhưng lợi nhuận đang suy giảm hoặc ở vùng đỉnh chu kỳ.`);
  }
  // C4: P/B đắt hơn ngành nhưng ROE kém ngành
  if (pbGap && pbGap.diff >= 20 && roeGap && roeGap.diff <= -2) {
    addContra(`Định giá lệch chất lượng: P/B cao hơn trung vị ngành ${fmtNum(pbGap.diff, 0)}% nhưng ROE lại thấp hơn ngành ${fmtNum(Math.abs(roeGap.diff), 1)} đ%.`);
  }
  // C5: Lợi nhuận sổ sách tăng nhưng dòng tiền CFO yếu / phải thu phình
  if (!bank && Array.isArray(f.gq?.profit) && fin(f.gq.profit[0]) && f.gq.profit[0] > 10 && ((fin(f.cfo) && f.cfo < 0) || (fin(f.cfoProfit) && f.cfoProfit < 0.5) || recS !== null)) {
    addContra(`Lợi nhuận sổ sách tăng (+${fmtNum(f.gq.profit[0], 1)}% YoY) nhưng dòng tiền kinh doanh yếu${fin(f.cfoProfit) ? ` (CFO/LN ${fmtNum(f.cfoProfit, 2)})` : ''}${recS ? ' và phải thu phình nhanh' : ''} — cần kiểm tra chất lượng lợi nhuận.`);
  }
  // C6: Đòn bẩy cao + khả năng trả lãi vay mỏng
  if (!bank && fin(f.debtEq) && f.debtEq >= 1.5 && fin(f.ebitInt) && f.ebitInt < 3) {
    addContra(`Đòn bẩy cao (Nợ vay/VCSH ${fmtNum(f.debtEq, 2)} lần) trong khi hệ số trả lãi EBIT/lãi vay chỉ ${fmtNum(f.ebitInt, 1)} lần — nhạy cảm khi lãi suất tăng hoặc doanh thu chững.`);
  }
  // C7: Ngân hàng tăng trưởng tín dụng nhanh đánh đổi chất lượng tài sản
  const nplJump = Array.isArray(f.gq?.npl) && fin(f.gq.npl[0]) && fin(f.gq.npl[2]) && f.gq.npl[0] - f.gq.npl[2] >= 0.3;
  if (bank && fin(f.loanGrowth) && f.loanGrowth >= 18 && ((fin(f.npl) && f.npl >= 2.5) || (fin(f.coverage) && f.coverage < 80) || nplJump)) {
    addContra(`Tăng trưởng tín dụng nhanh (${fmtNum(f.loanGrowth, 1)}%) đi kèm ${fin(f.npl) && f.npl >= 2.5 ? `nợ xấu cao (${fmtNum(f.npl, 2)}%)` : nplJump ? 'nợ xấu tăng nhanh' : 'bao phủ nợ xấu mỏng'} — rủi ro chi phí dự phòng dồn về các quý tới.`);
  }

  const risks = [];
  for (const fl of fList.slice(0, 2)) pushUnique(risks, `${fl.label}: ${fl.text}`, 5);
  for (const c of contradictions) pushUnique(risks, c, 5);
  const avgTvBn = fin(q?.tb20Bn)
    ? q.tb20Bn
    : (Array.isArray(stock.d?.close) && stock.d.close.length > 0
      ? (() => { const v = avgTradedValue(stock.d.close, stock.d.volume, stock.d.close.length); return fin(v) ? v / 1e9 : null; })()
      : null);
  if (fin(avgTvBn) && avgTvBn < 1) {
    pushUnique(risks, `Thanh khoản mỏng (bình quân chỉ ${fmtNum(avgTvBn, 2)} tỉ/phiên), khó thoát vị thế khi thị trường biến động.`, 5);
  }
  if (fin(fgn20) && fgn20 <= -10 && !risks.some((r) => /khối ngoại bán ròng/i.test(r))) {
    pushUnique(risks, `Khối ngoại bán ròng 20 phiên gần nhất ước tính ${fmtNum(fgn20, 1)} tỉ đồng.`, 5);
  }
  if (scores) {
    for (const k of ['quality', 'valuation', 'technical']) {
      const bad = scores[k]?.reasons?.find((r) => r?.ok === false && r.text)?.text;
      pushUnique(risks, bad, 5);
    }
  }

  // 6. Lens 4: Câu hỏi cần tự kiểm (tailored to exact flags & contradictions)
  const checks = [];
  const addCheck = (msg) => { if (msg && checks.length < 3 && !checks.includes(msg)) checks.push(msg); };
  if (q?.stale) addCheck('Kiểm tra lý do mã chưa có giao dịch ở phiên mới nhất (tạm ngừng, thanh khoản thấp hay đang chuyển sàn).');
  if (recS || invS) {
    const qLbl = formatQuarter(f.gq?.last);
    addCheck(`Mở thuyết minh Khoản phải thu${invS ? ' và Tồn kho' : ''}${qLbl ? ` kỳ ${qLbl}` : ''}: tăng do mở rộng đơn hàng, chậm thu hồi công nợ hay ứ đọng hàng?`);
  }
  if (fList.some((x) => x.id === 'core') || (fin(f.coreShare) && f.coreShare < 50)) {
    addCheck('Tách nguồn lợi nhuận ngoài kinh doanh chính (bán tài sản, cổ tức công ty liên kết, hoàn nhập) xem có lặp lại trong năm tới không.');
  }
  if (fList.some((x) => x.id === 'peak') || (fin(pk) && pk >= 2)) {
    addCheck('Kiểm tra giá đầu ra và chu kỳ ngành: biên lãi hiện tại là mặt bằng mới bền vững hay đang ở đỉnh chu kỳ?');
  }
  if (fList.some((x) => x.id === 'capital') || (fin(f.newCap) && f.newCap >= 10)) {
    addCheck('Xem phương án sử dụng vốn đợt phát hành gần nhất và tiến độ giải ngân — vốn mới bao giờ tạo ra lợi nhuận bù pha loãng?');
  }
  if (!bank && ((fin(f.cfo) && f.cfo < 0) || (fin(f.cfoProfit) && f.cfoProfit < 0.5))) {
    addCheck('Soi bảng lưu chuyển tiền tệ: dòng tiền kinh doanh yếu do kẹt vốn lưu động (phải thu, tồn kho) hay do chi đầu tư mở rộng?');
  }
  if (contradictions.some((c) => /Mâu thuẫn cơ bản – xu hướng/.test(c))) {
    addCheck('Tìm tin tức nội bộ/ngành gần đây (kế hoạch ĐHCĐ, pháp lý, biến động cổ đông lớn, đơn hàng) lý giải vì sao giá chưa phản ánh cơ bản.');
  }
  if (contradictions.some((c) => /Giá kéo căng/.test(c))) {
    addCheck('Kiểm tra biên an toàn kỹ thuật (khoảng cách tới MA20/MA50) và nguyên nhân lực bán khối ngoại (cơ cấu quỹ hay chốt lời cơ bản).');
  }
  if (bank && ((fin(f.npl) && f.npl >= 2) || (fin(f.coverage) && f.coverage < 100) || nplJump)) {
    addCheck('Soi thuyết minh BCTC về nợ nhóm 2 (nợ cần chú ý), trái phiếu doanh nghiệp và tốc độ trích lập/xoá nợ các quý tới.');
  }
  if (bank && fin(f.ldr) && f.ldr >= 85) {
    addCheck(`Kiểm tra áp lực huy động vốn (LDR đang ở ${fmtNum(f.ldr, 1)}%) và xu hướng NIM 4 quý gần nhất.`);
  }
  if (fin(f.stateOwn) && f.stateOwn >= 35) {
    addCheck(`Theo dõi kế hoạch thoái vốn và chính sách cổ tức tiền mặt của cổ đông nhà nước (ước tính ${fmtNum(f.stateOwn, 0)}%).`);
  }
  if (checks.length === 0) {
    if (!stock.f) addCheck('Bổ sung kết quả kinh doanh, nợ vay và dòng tiền thực tế vì mã này chưa có dữ liệu cơ bản.');
    else if (bank) addCheck('Soi thêm chất lượng nợ nhóm 2–5, bộ đệm dự phòng và tốc độ tăng trưởng tín dụng theo quý.');
    else addCheck('Đối chiếu kế hoạch lợi nhuận ĐHCĐ, lợi thế cạnh tranh so đối thủ cùng ngành và dòng tiền tự do FCF các quý tới.');
  }
  if (checks.length < 2 && stock.f) {
    addCheck('Kiểm tra lịch cổ tức, kế hoạch phát hành tăng vốn và vị thế ngành so với chu kỳ kinh tế hiện tại.');
  }

  const moatOut = moat.length ? moat.slice(0, 4) : ['Chưa thấy lợi thế hoặc điểm tựa nổi bật rõ rệt trong dữ liệu hiện có.'];
  const valOut = valuation.length ? valuation.slice(0, 3) : ['Chưa đủ số liệu định giá hoặc trung vị ngành để đánh giá biên an toàn.'];
  const riskOut = risks.length ? risks.slice(0, 5) : ['Chưa ghi nhận cờ rủi ro hay mâu thuẫn lớn trong dữ liệu hiện có.'];

  return {
    overview: ovBits.join(' '),
    chips,
    flagCount: fList.length,
    moat: moatOut,
    valuation: valOut,
    risks: riskOut,
    contradictions,
    checks: checks.slice(0, 3),
    // Backwards-compatible aliases
    strengths: [...moat, ...valuation].slice(0, 4).length ? [...moat, ...valuation].slice(0, 4) : moatOut,
    cautions: riskOut,
  };
}

// Structured Markdown dossier of one ticker + deep critical-review prompt for external AI assistants (ChatGPT/Gemini/Claude).
// Pure: uses only verified numbers from the package, never invents data, never names real investors, never gives buy/sell advice.
export function aiBriefText(stock, dataset, { scores = null, flags = null, notes = null, history = null } = {}) {
  if (!stock || !stock.t) return '';
  const f = stock.f ?? {};
  const session = dataset?.session?.date ?? null;
  const q = quoteOf(stock, session);
  const pos = pricePosition(stock);
  const flow = tickerFlow(stock);
  const mkt = marketContextOf(stock, dataset);
  const rrgD = mkt.ix ? rrgForStock(stock, mkt.ix, { timeframe: 'd', trail: 1 }) : null;
  const rrgW = mkt.ix ? rrgForStock(stock, mkt.ix, { timeframe: 'w', trail: 1 }) : null;
  const rets = returnsVsIndex(stock, dataset?.market);
  const kind = kindOf(f);
  const bank = kind === 'bank';
  const n = (v, d = 1, unit = '') => (fin(v) ? `${fmtNum(v, d)}${unit}` : '—');
  const p = (v, d = 1) => (fin(v) ? fmtPct(v, d) : '—');
  const qa = quickAssessment(stock, dataset, { scores, flags, history });

  const lines = [];
  const meta = [f.name, f.ind, stock.ex].filter(Boolean).join(' · ');
  lines.push(`# Hồ sơ cổ phiếu ${stock.t}${meta ? ` (${meta})` : ''}`);
  if (q?.date) {
    lines.push(`- **Ngày dữ liệu:** ${fmtDate(q.date)}${q.stale ? ' (chưa có giá phiên mới)' : ''} · **Giá đóng cửa:** ${fmtNum(q.price)} đ (${p(q.chgPct)})`);
  }
  if (fin(stock.mc) && stock.mc > 0) lines.push(`- **Vốn hoá:** ${fmtNum(stock.mc / 1e9, 0)} tỉ đồng · **GTGD TB20:** ${n(q?.tb20Bn, 1, ' tỉ/phiên')}`);

  const retText = rets.filter((r) => fin(r.ret)).map((r) => `${r.n}p: ${p(r.ret)}${fin(r.rel) ? ` (so VNI: ${fmtPct(r.rel).replace('%', '')} đ%)` : ''}`).join(' | ');
  if (retText) lines.push(`- **Diễn biến giá:** ${retText}`);
  if (pos) {
    lines.push(`- **Vị trí giá:** MA20 ${p(pos.ma20Pct)} · MA50 ${p(pos.ma50Pct)} · MA200 ${p(pos.ma200Pct)} · MA200 tuần ${p(pos.ma200wPct)} · Cách đỉnh ${p(pos.fromHighPct)} · Cách đáy ${p(pos.fromLowPct)}`);
  }
  if (rrgD || rrgW) {
    const rPart = [
      rrgD ? `Ngày: ${rrgD.label} (Ratio ${fmtNum(rrgD.ratio, 2)}, Mom ${fmtNum(rrgD.mom, 2)})` : null,
      rrgW ? `Tuần: ${rrgW.label} (Ratio ${fmtNum(rrgW.ratio, 2)}, Mom ${fmtNum(rrgW.mom, 2)})` : null,
    ].filter(Boolean).join(' | ');
    lines.push(`- **RRG so VN-Index:** ${rPart}`);
  }
  if (flow) {
    lines.push(`- **Nhịp giao dịch:** GTGD phiên ${n(flow.ratio, 2, 'x')} TB20 · 5p/20p ${n(flow.flow5v20, 2, 'x')} · Tăng/giảm ${n(flow.up, 0, '%')} / ${n(flow.down, 0, '%')}`);
  }
  if (Array.isArray(stock.fgn) && stock.fgn.length > 0) {
    const fgnParts = [5, 20, 60].map((k) => { const v = sumLast(stock.fgn, k); return fin(v) ? `${k}p: ${v > 0 ? '+' : ''}${fmtNum(v, 1)} tỉ` : null; }).filter(Boolean);
    if (fgnParts.length) lines.push(`- **Khối ngoại ước tính:** ${fgnParts.join(' · ')}`);
  }

  // Bối cảnh thị trường & ngành
  const ctxLines = [];
  if (fin(mkt.vniClose)) {
    const vBits = [`VN-Index ${fmtNum(mkt.vniClose, 1)}`];
    if (fin(mkt.vni20)) vBits.push(`20p: ${p(mkt.vni20)}`);
    if (fin(mkt.vniMa50)) vBits.push(`MA50: ${p(mkt.vniMa50)}`);
    if (fin(mkt.vniMa200)) vBits.push(`MA200: ${p(mkt.vniMa200)}`);
    if (fin(mkt.mktPe)) vBits.push(`P/E thị trường: ${fmtNum(mkt.mktPe, 1)}`);
    ctxLines.push(`- **Thị trường chung:** ${vBits.join(' · ')}`);
  }
  if (mkt.sec) {
    const sBits = [];
    if (SECTOR_GROUP_LABEL[mkt.sec.group]) sBits.push(`Nhóm ${SECTOR_GROUP_LABEL[mkt.sec.group]}`);
    if (fin(mkt.sec.rel20)) sBits.push(`20p so VNI: ${fmtPct(mkt.sec.rel20).replace('%', '')} đ%`);
    if (fin(mkt.sec.rel60)) sBits.push(`60p so VNI: ${fmtPct(mkt.sec.rel60).replace('%', '')} đ%`);
    if (fin(mkt.sec.breadth)) sBits.push(`${fmtNum(mkt.sec.breadth, 0)}% mã trên MA50`);
    if (fin(mkt.sec.f20)) sBits.push(`Khối ngoại ngành 20p: ${mkt.sec.f20 > 0 ? '+' : ''}${fmtNum(mkt.sec.f20, 1)} tỉ`);
    if (sBits.length) ctxLines.push(`- **Ngành ${mkt.sec.name}:** ${sBits.join(' · ')}`);
  }
  if (ctxLines.length) {
    lines.push('', '## Bối cảnh thị trường & ngành', ...ctxLines);
  }

  if (scores) {
    lines.push('', '## Chấm điểm theo quy tắc (thang 10)');
    for (const [k, label] of [['valuation', 'Định giá'], ['quality', 'Chất lượng'], ['technical', 'Kỹ thuật']]) {
      const s = scores[k];
      if (!s) continue;
      const topReasons = (s.reasons ?? []).slice(0, 3).map((r) => r.text).join('; ');
      lines.push(`- **${label}:** ${fin(s.score) ? `${fmtNum(s.score, 1)}/10` : '—'} (${s.label})${topReasons ? ` — ${topReasons}` : ''}`);
    }
  }

  const fList = Array.isArray(flags) ? flags : riskFlags(stock);
  if (fList.length > 0) {
    lines.push('', '## Cờ rủi ro');
    for (const fl of fList) lines.push(`- **${fl.label}:** ${fl.text}`);
  }

  if (qa?.contradictions?.length > 0) {
    lines.push('', '## Mâu thuẫn tự động phát hiện');
    for (const c of qa.contradictions) lines.push(`- ${c}`);
  }

  if (Array.isArray(notes) && notes.length > 0) {
    lines.push('', '## Lưu ý tự động');
    for (const nt of notes) lines.push(`- ${nt}`);
  }

  const ca = chartAssessment(stock, dataset);
  if (ca) {
    lines.push('', '## Phân tích biểu đồ kỹ thuật');
    if (ca.overview) lines.push(`- **Tổng quan:** ${ca.overview}`);
    for (const t of ca.priceVol.slice(0, 2)) lines.push(`- **Giá & KL:** ${t}`);
    for (const t of ca.structure.slice(0, 3)) lines.push(`- **Cấu trúc & Mốc:** ${t}`);
    for (const t of ca.momentum.slice(0, 2)) lines.push(`- **Động lượng & RS:** ${t}`);
  }

  if (history?.entries?.length > 0) {
    lines.push('', `## Lịch sử lọt bộ lọc (${history.checked} phiên gần nhất)`);
    for (const e of history.entries.slice(0, 5)) lines.push(`- ${fmtDate(e.date)}: ${e.sets.join(', ')}`);
  }

  const qLabel = formatQuarter(f.gq?.last);
  const dy = divYield(f.div, last(stock.d?.close), session, listedSince(stock.d));
  const peAvg5 = avgPe5y(stock);
  lines.push('', `## Chỉ số cơ bản${qLabel ? ` (BCTC ${qLabel})` : ''}`);
  if (bank) {
    lines.push(`- P/E: ${n(f.pe, 1)} · P/E lãi TB 5N: ${n(peAvg5, 1)} · P/B: ${n(f.pb, 2)} · Cổ tức tiền mặt 12T: ${n(dy, 1, '%')}`);
    lines.push(`- ROE: ${n(f.roe, 1, '%')} · NIM: ${n(f.nim, 1, '%')} · CIR: ${n(f.cir, 1, '%')} · LDR: ${n(f.ldr, 1, '%')} · TT tín dụng: ${n(f.loanGrowth, 1, '%')}`);
    lines.push(`- Nợ xấu (NPL): ${n(f.npl, 2, '%')} · Bao phủ nợ xấu: ${n(f.coverage, 0, '%')} · Dự phòng/LN trước DP: ${n(f.provRate, 1, '%')} · Xoá nợ: ${n(f.writeoff, 2, '%')}`);
  } else {
    lines.push(`- P/E: ${n(f.pe, 1)} · P/E cốt lõi: ${n(f.corePe, 1)} · P/E lãi TB 5N: ${n(peAvg5, 1)} · P/B: ${n(f.pb, 2)} · EV/EBITDA: ${n(f.evEbitda, 1)} · PEG: ${n(f.peg, 2)} · Cổ tức TM 12T: ${n(dy, 1, '%')}`);
    lines.push(`- ROE: ${n(f.roe, 1, '%')} · ROA: ${n(f.roa, 1, '%')} · ROIC: ${n(f.roic, 1, '%')} · Biên gộp: ${n(f.grossMargin, 1, '%')} · Biên ròng: ${n(f.netMargin, 1, '%')}`);
    lines.push(`- Doanh thu 4Q: ${n(f.revenue, 0, ' tỉ')} · DT kép 3N: ${n(f.cagr?.revenue?.[2], 1, '%/năm')} · LNST 4Q: ${n(f.yr?.profit?.[0], 0, ' tỉ')} · LNST kép 3N: ${n(f.cagr?.profit?.[2], 1, '%/năm')} · Tỷ trọng LN cốt lõi: ${n(f.coreShare, 0, '%')}`);
    lines.push(`- Nợ vay/VCSH: ${n(f.debtEq, 2)} · Nợ vay ròng/VCSH: ${n(f.netDebtEq, 2)} · EBIT/lãi vay: ${n(f.ebitInt, 1)} · Gọi vốn mới 4Q: ${n(f.newCap, 1, '%')}`);
    lines.push(`- CFO 4Q: ${n(f.cfo, 0, ' tỉ')} · FCF 4Q: ${n(f.fcf, 0, ' tỉ')} · CFO/LN: ${n(f.cfoProfit, 2)}`);
  }

  if (f.indId && dataset) {
    const pm = peerMedians(dataset, f.indId, ['pe', 'pb', 'roe']);
    if (pm.count >= MIN_PEERS) {
      lines.push(`- **Trung vị ngành (${pm.count} mã):** P/E ${n(pm.medians.pe, 1)} · P/B ${n(pm.medians.pb, 2)} · ROE ${n(pm.medians.roe, 1, '%')}`);
    }
  }

  // Cơ cấu sở hữu & Cổ tức theo năm
  const ownParts = [];
  if (fin(f.foreign)) ownParts.push(`Nước ngoài: ${fmtNum(f.foreign, 1)}%`);
  if (fin(f.stateOwn)) ownParts.push(`Nhà nước (ước tính): ${fmtNum(f.stateOwn, 1)}%`);
  if (fin(f.orgOwn)) ownParts.push(`Tổ chức (ước tính): ${fmtNum(f.orgOwn, 1)}%`);
  if (ownParts.length) lines.push(`- **Cơ cấu sở hữu:** ${ownParts.join(' · ')}`);
  const divRows = divYearSummary(f);
  if (divRows.length) lines.push(`- **Cổ tức theo năm:** ${divRows.join(' | ')}`);

  if (f.gq) {
    const qRow = (label, key, unit = '%', d = 1) => {
      const vals = Array.isArray(f.gq[key]) ? f.gq[key].slice(0, 4) : [];
      if (!vals.some(fin)) return null;
      return `${label} (mới → cũ): ${vals.map((v) => n(v, d, unit)).join(' | ')}`;
    };
    const qLines = bank
      ? [
        qRow('TT LNST YoY', 'profit'),
        qRow('TT Doanh thu YoY', 'revenue'),
        qRow('ROE', 'roe'),
        qRow('NIM', 'nim'),
        qRow('Nợ xấu (NPL)', 'npl', '%', 2),
        qRow('Bao phủ nợ xấu', 'coverage', '%', 0),
        qRow('CIR', 'cir'),
        qRow('Dự phòng/LN trước DP', 'provRate'),
      ].filter(Boolean)
      : [
        qRow('TT LNST YoY', 'profit'),
        qRow('TT Doanh thu YoY', 'revenue'),
        qRow('ROE', 'roe'),
        qRow('ROIC', 'roic'),
        qRow('Biên gộp', 'gm'),
        qRow('Biên ròng', 'nm'),
        qRow('CFO 4Q', 'cfo', ' tỉ', 0),
        qRow('Ngày tồn kho', 'dInv', ' ngày', 0),
        qRow('Ngày phải thu', 'dRec', ' ngày', 0),
      ].filter(Boolean);
    if (qLines.length) {
      lines.push('', '## Xu hướng 4 quý gần nhất');
      for (const l of qLines) lines.push(`- ${l}`);
    }
  }

  lines.push(
    '',
    '---',
    '## Yêu cầu phân tích phản biện',
    `Dựa DUY NHẤT vào số liệu thực tế của ${stock.t} ở trên (không bịa thêm số liệu ngoài bảng, thiếu gì thì nói rõ là thiếu), hãy đóng vai chuyên gia đầu tư giá trị & phản biện ngược, trả lời sắc bén theo 4 mục:`,
    '1. **Lợi thế & chất lượng kinh doanh:** Lợi nhuận có bền vững và chuyển hoá thành tiền thật không? Biên lãi, ROE/ROIC, đòn bẩy và chính sách cổ tức nói lên điều gì?',
    '2. **Biên an toàn & định giá:** Mức định giá hiện tại so với ngành và lãi bình quân nhiều năm đang có biên an toàn hay đang phản ánh kỳ vọng cao?',
    '3. **Phản biện ngược — rủi ro mất tiền lớn nhất nằm ở đâu?** Soi thẳng cờ rủi ro, điểm mù BCTC và rủi ro kỹ thuật/thanh khoản.',
    '4. **Phân tích các mâu thuẫn lớn nhất trong số liệu & 3 câu hỏi then chốt** (chỉ rõ dữ liệu nào còn thiếu ngoài bảng mà nhà đầu tư phải tự đọc thuyết minh/tin tức trước khi hành động).',
    'Lưu ý: Không đưa giá mục tiêu, không đoán xác suất thắng, không khuyến nghị mua/bán.',
  );
  return lines.join('\n');
}


