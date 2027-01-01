// Numbers of the "Mã" tab. Pure: no DOM, no network. Anything that cannot be computed is null, never 0.
import { fin, last, median, pctChange, vsIndex, quoteOf, pricePosition } from './stats.js';
import { rrgForStock } from './rrg.js';
import { riskFlags, kindOf } from './flags.js';
import { avgTradedValue } from '../indicators/indicators.js';
import { fmtNum, fmtPct, fmtDate } from '../shared/format.js';
import { sumLast } from '../shared/foreign.js';
import { divYield, listedSince, formatQuarter, quarterLabels as realQuarterLabels } from '../shared/fund.js';
import { normName } from '../shared/state-own.js';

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

// Structured Markdown dossier of one ticker + critical-review prompt for external AI assistants (ChatGPT/Gemini/Claude).
// Pure: uses only verified numbers from the package, never invents data or gives buy/sell advice.
export function aiBriefText(stock, dataset, { scores = null, flags = null, notes = null, history = null } = {}) {
  if (!stock || !stock.t) return '';
  const f = stock.f ?? {};
  const session = dataset?.session?.date ?? null;
  const q = quoteOf(stock, session);
  const pos = pricePosition(stock);
  const flow = tickerFlow(stock);
  const ix = dataset?.market?.vnindex ?? null;
  const rrgD = ix ? rrgForStock(stock, ix, { timeframe: 'd', trail: 1 }) : null;
  const rrgW = ix ? rrgForStock(stock, ix, { timeframe: 'w', trail: 1 }) : null;
  const rets = returnsVsIndex(stock, dataset?.market);
  const kind = kindOf(f);
  const bank = kind === 'bank';
  const n = (v, d = 1, unit = '') => (fin(v) ? `${fmtNum(v, d)}${unit}` : '—');
  const p = (v, d = 1) => (fin(v) ? fmtPct(v, d) : '—');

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

  if (Array.isArray(notes) && notes.length > 0) {
    lines.push('', '## Lưu ý tự động');
    for (const nt of notes) lines.push(`- ${nt}`);
  }

  if (history?.entries?.length > 0) {
    lines.push('', `## Lịch sử lọt bộ lọc (${history.checked} phiên gần nhất)`);
    for (const e of history.entries.slice(0, 5)) lines.push(`- ${fmtDate(e.date)}: ${e.sets.join(', ')}`);
  }

  const qLabel = formatQuarter(f.gq?.last);
  const dy = divYield(f.div, last(stock.d?.close), session, listedSince(stock.d));
  lines.push('', `## Chỉ số cơ bản${qLabel ? ` (BCTC ${qLabel})` : ''}`);
  if (bank) {
    lines.push(`- P/E: ${n(f.pe, 1)} · P/B: ${n(f.pb, 2)} · Cổ tức tiền mặt 12T: ${n(dy, 1, '%')}`);
    lines.push(`- ROE: ${n(f.roe, 1, '%')} · NIM: ${n(f.nim, 1, '%')} · CIR: ${n(f.cir, 1, '%')} · LDR: ${n(f.ldr, 1, '%')} · TT tín dụng: ${n(f.loanGrowth, 1, '%')}`);
    lines.push(`- Nợ xấu (NPL): ${n(f.npl, 2, '%')} · Bao phủ nợ xấu: ${n(f.coverage, 0, '%')} · Dự phòng/LN trước DP: ${n(f.provRate, 1, '%')} · Xoá nợ: ${n(f.writeoff, 2, '%')}`);
  } else {
    lines.push(`- P/E: ${n(f.pe, 1)} · P/E cốt lõi: ${n(f.corePe, 1)} · P/B: ${n(f.pb, 2)} · EV/EBITDA: ${n(f.evEbitda, 1)} · PEG: ${n(f.peg, 2)} · Cổ tức TM 12T: ${n(dy, 1, '%')}`);
    lines.push(`- ROE: ${n(f.roe, 1, '%')} · ROA: ${n(f.roa, 1, '%')} · ROIC: ${n(f.roic, 1, '%')} · Biên gộp: ${n(f.grossMargin, 1, '%')} · Biên ròng: ${n(f.netMargin, 1, '%')}`);
    lines.push(`- LNST 4Q: ${n(f.yr?.profit?.[0], 0, ' tỉ')} · LNST kép 3N: ${n(f.cagr?.profit?.[2], 1, '%/năm')} · Tỷ trọng LN cốt lõi: ${n(f.coreShare, 0, '%')}`);
    lines.push(`- Nợ vay/VCSH: ${n(f.debtEq, 2)} · Nợ vay ròng/VCSH: ${n(f.netDebtEq, 2)} · CFO 4Q: ${n(f.cfo, 0, ' tỉ')} · FCF 4Q: ${n(f.fcf, 0, ' tỉ')} · CFO/LN: ${n(f.cfoProfit, 2)}`);
  }

  if (f.indId && dataset) {
    const pm = peerMedians(dataset, f.indId, ['pe', 'pb', 'roe']);
    if (pm.count >= MIN_PEERS) {
      lines.push(`- **Trung vị ngành (${pm.count} mã):** P/E ${n(pm.medians.pe, 1)} · P/B ${n(pm.medians.pb, 2)} · ROE ${n(pm.medians.roe, 1, '%')}`);
    }
  }

  if (f.gq) {
    const qRow = (label, key, unit = '%') => {
      const vals = Array.isArray(f.gq[key]) ? f.gq[key].slice(0, 4) : [];
      if (!vals.some(fin)) return null;
      return `${label} (mới → cũ): ${vals.map((v) => n(v, 1, unit)).join(' | ')}`;
    };
    const qLines = [
      qRow('TT LNST YoY', 'profit'),
      qRow('TT Doanh thu YoY', 'revenue'),
      qRow('ROE', 'roe'),
      bank ? qRow('Nợ xấu', 'npl') : qRow('Biên gộp', 'gm'),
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
    `Dựa DUY NHẤT vào số liệu thực tế của ${stock.t} ở trên (không bịa thêm số liệu ngoài bảng, thiếu gì thì nói rõ là thiếu), hãy đóng vai chuyên gia phân tích đầu tư phản biện và trả lời ngắn gọn theo 3 mục:`,
    '1. **3 điểm sáng đáng chú ý nhất** (gắn thẳng với con số cụ thể).',
    '2. **3 rủi ro hoặc điểm mù BCTC / kỹ thuật lớn nhất** cần kiểm chứng thêm (đặc biệt soi kỹ các cờ rủi ro nếu có).',
    '3. **3 câu hỏi then chốt** nhà đầu tư cần tự trả lời trước khi hành động.',
    'Lưu ý: Không đưa giá mục tiêu, không đoán xác suất thắng, không khuyến nghị mua/bán.',
  );
  return lines.join('\n');
}

// Instant on-device 4-part structured summary built strictly from verified dataset numbers (no buy/sell advice).
export function quickAssessment(stock, dataset, { scores = null, flags = null, history = null } = {}) {
  if (!stock || !stock.t) return null;
  const f = stock.f ?? {};
  const session = dataset?.session?.date ?? null;
  const q = quoteOf(stock, session);
  const ix = dataset?.market?.vnindex ?? null;
  const rrgD = ix ? rrgForStock(stock, ix, { timeframe: 'd', trail: 1 }) : null;
  const fList = Array.isArray(flags) ? flags : riskFlags(stock);
  const fgn20 = Array.isArray(stock.fgn) ? sumLast(stock.fgn, 20) : null;
  const bank = kindOf(f) === 'bank';

  const scoreParts = [];
  if (scores) {
    for (const [k, label] of [['valuation', 'Định giá'], ['quality', 'Chất lượng'], ['technical', 'Kỹ thuật']]) {
      const s = scores[k];
      if (s && fin(s.score)) scoreParts.push(`${label} ${s.label.toLowerCase()} (${fmtNum(s.score, 1)}/10)`);
    }
  }
  const overviewBits = [];
  if (scoreParts.length) overviewBits.push(`${stock.t}: ${scoreParts.join(' · ')}.`);
  else overviewBits.push(`${stock.t}: chưa đủ số liệu cơ bản để chấm đủ 3 nhóm điểm.`);
  if (rrgD?.label) overviewBits.push(`Xu hướng so VN-Index (RRG ngày) đang ở pha ${rrgD.label}.`);
  overviewBits.push(fList.length > 0 ? `Đang bật ${fList.length} cờ rủi ro cần kiểm kỹ.` : 'Chưa ghi nhận cờ rủi ro tự động nào.');

  const strengths = [];
  const cautions = [];
  if (scores) {
    for (const k of ['quality', 'valuation', 'technical']) {
      for (const r of scores[k]?.reasons ?? []) {
        if (!r?.text) continue;
        if (r.ok === true && strengths.length < 3) strengths.push(r.text);
        else if (r.ok === false && cautions.length < 3) cautions.push(r.text);
      }
    }
  }
  if (fin(fgn20) && fgn20 >= 10 && strengths.length < 4) {
    strengths.push(`Khối ngoại mua ròng 20 phiên gần nhất ước tính +${fmtNum(fgn20, 1)} tỉ đồng.`);
  }
  if (history?.entries?.length > 0 && strengths.length < 4) {
    const latest = history.entries[0];
    strengths.push(`Gần đây lọt bộ lọc ${latest.sets.slice(0, 2).join(', ')} (${fmtDate(latest.date)}).`);
  }

  for (const fl of fList) {
    if (cautions.length >= 4) break;
    cautions.unshift(`${fl.label}: ${fl.text}`);
  }
  if (fin(fgn20) && fgn20 <= -10 && cautions.length < 4) {
    cautions.push(`Khối ngoại bán ròng 20 phiên gần nhất ước tính ${fmtNum(fgn20, 1)} tỉ đồng.`);
  }

  const checks = [];
  if (q?.stale) checks.push('Kiểm tra lý do mã chưa có giao dịch ở phiên mới nhất (tạm ngừng, thanh khoản thấp hay đang chuyển sàn).');
  if (fList.length > 0) checks.push('Đọc thuyết minh BCTC gần nhất để kiểm chứng trực tiếp các cờ rủi ro đang bật.');
  if (bank) checks.push('Soi thêm chất lượng nợ nhóm 2–5, bộ đệm dự phòng và tốc độ tăng trưởng tín dụng theo quý.');
  else if (!stock.f) checks.push('Bổ sung thông tin kết quả kinh doanh và dòng tiền vì mã này chưa có dữ liệu cơ bản.');
  else checks.push('Đối chiếu kế hoạch lợi nhuận, dòng tiền kinh doanh (CFO) và câu chuyện ngành trong các quý tới.');
  if (checks.length < 2) checks.push('So sánh định giá P/E, P/B với các mã cùng ngành và kiểm tra lịch cổ tức/phát hành sắp tới.');

  return {
    overview: overviewBits.join(' '),
    strengths: strengths.length ? strengths.slice(0, 4) : ['Chưa có điểm nổi bật rõ rệt theo các tiêu chí đang chấm.'],
    cautions: cautions.length ? cautions.slice(0, 4) : ['Chưa ghi nhận cờ rủi ro hay điểm yếu lớn trong dữ liệu hiện có.'],
    checks: checks.slice(0, 3),
  };
}


