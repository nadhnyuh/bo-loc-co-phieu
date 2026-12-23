// Numbers of the "Mã" tab. Pure: no DOM, no network. Anything that cannot be computed is null, never 0.
import { fin, median, pctChange, vsIndex } from './stats.js';
import { fmtNum } from '../shared/format.js';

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
// Bars for a chart, oldest quarter first.
export function growthBars(gq, key) {
  if (!hasQuarters(gq, key)) return [];
  const names = quarterLabels(gq[key].length);
  return gq[key].map((v, i) => ({ label: names[i], value: fin(v) ? v : null })).reverse();
}
