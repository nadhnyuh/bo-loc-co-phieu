// Shared numbers of the dashboards (Mã, Theo dõi, Danh mục, Ngành). Pure: no DOM, no network.
// Anything that cannot be computed is null (shown as "—"), never 0.
import { sma, rsiWilder, avgTradedValue } from '../indicators/indicators.js';
import { sumLast } from '../shared/foreign.js';

export const fin = (x) => typeof x === 'number' && Number.isFinite(x);
export const last = (a) => (Array.isArray(a) && a.length > 0 && fin(a[a.length - 1]) ? a[a.length - 1] : null);

// % change over the last n sessions.
export function pctChange(close, n) {
  if (!Array.isArray(close) || !Number.isInteger(n) || n < 1 || close.length <= n) return null;
  const now = close[close.length - 1];
  const then = close[close.length - 1 - n];
  return fin(now) && fin(then) && then > 0 ? (now / then - 1) * 100 : null;
}

// % change of a stock since the session that lies n sessions back on VN-Index's calendar, so every stock and the index
// are measured over the same days even when a stock skipped some. Null for a stock without a candle that old.
// Series without dates are taken as aligned.
export function changeSince(d, index, n) {
  if (!Array.isArray(d?.date) || !Array.isArray(index?.date)) return pctChange(d?.close, n);
  const ref = index.date[index.date.length - 1 - n];
  if (ref === undefined || !Array.isArray(d.close)) return null;
  let i = d.date.length - 1;
  while (i >= 0 && d.date[i] > ref) i -= 1;
  const now = d.close[d.close.length - 1];
  const then = d.close[i];
  return i >= 0 && fin(now) && fin(then) && then > 0 ? (now / then - 1) * 100 : null;
}
// The newest candle is not the package session's: halted, or not traded that day.
export const isStaleSeries = (d, session) => Boolean(session) && Array.isArray(d?.date) && d.date[d.date.length - 1] !== session;

// Median of the finite values; null when there is none.
export function median(values) {
  const v = values.filter(fin).sort((a, b) => a - b);
  if (v.length === 0) return null;
  const mid = v.length >> 1;
  return v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
}

export const maLast = (close, n) => (Array.isArray(close) && close.length >= n ? last(sma(close, n)) : null);
// Price relative to its SMA(n), in %.
export function overMa(close, n) {
  const p = last(close);
  const m = maLast(close, n);
  return p !== null && m !== null && m > 0 ? (p / m - 1) * 100 : null;
}

// Stock's n-session change minus VN-Index's, in percentage points.
export function vsIndex(close, indexClose, n) {
  const a = pctChange(close, n);
  const b = pctChange(indexClose, n);
  return a === null || b === null ? null : a - b;
}

export const SPARK_BARS = 30;
// Everything a list row needs about one stock of the dataset; null when the stock has no daily candles.
// `stale`: its newest candle is older than the package session (halted or not traded that day).
export function quoteOf(stock, session = null) {
  const d = stock?.d;
  if (!d || !Array.isArray(d.close) || last(d.close) === null) return null;
  const { close } = d;
  const prev = close.length > 1 && fin(close[close.length - 2]) ? close[close.length - 2] : null;
  const price = last(close);
  const tb20 = avgTradedValue(close, d.volume, 20);
  return {
    t: stock.t, ex: stock.ex ?? null, name: stock.f?.name ?? null, ind: stock.f?.ind ?? null, indId: stock.f?.indId ?? null,
    price, chg: prev === null ? null : price - prev, chgPct: pctChange(close, 1),
    c5: pctChange(close, 5), c20: pctChange(close, 20), c60: pctChange(close, 60),
    rsi: last(rsiWilder(close, 14)), ma20Pct: overMa(close, 20), ma50Pct: overMa(close, 50), ma200Pct: overMa(close, 200),
    tb20Bn: fin(tb20) ? tb20 / 1e9 : null, f5: sumLast(stock.fgn, 5), f20: sumLast(stock.fgn, 20),
    spark: close.slice(-SPARK_BARS), date: d.date[d.date.length - 1] ?? null,
    stale: isStaleSeries(d, session),
  };
}

// Map ticker -> quote for the whole dataset (stocks without candles are left out).
export function quotesOf(dataset) {
  const out = new Map();
  for (const s of dataset?.stocks ?? []) {
    const q = quoteOf(s, dataset.session?.date ?? null);
    if (q) out.set(s.t, q);
  }
  return out;
}

const posFin = (v) => fin(v) && v > 0;
const seriesVals = (s, field) => (Array.isArray(s?.[field]) && s[field].some(posFin) ? s[field] : s?.close);

// Distance (%) from daily MAs, weekly MA200, and highest high / lowest low across all available series.
// Returns null when the stock has no valid latest daily close.
export function pricePosition(stock) {
  const close = stock?.d?.close;
  const p = last(close);
  if (p === null || !(p > 0)) return null;

  const wClose = Array.isArray(stock?.w?.close) ? stock.w.close.filter(fin) : [];
  let ma200wPct = null;
  if (wClose.length >= 200) {
    let sum = 0;
    for (let i = wClose.length - 200; i < wClose.length; i++) sum += wClose[i];
    const ma200w = sum / 200;
    if (ma200w > 0) ma200wPct = ((p - ma200w) / ma200w) * 100;
  }

  let hi = -Infinity;
  let lo = Infinity;
  for (const s of [stock.m, stock.w, stock.d]) {
    if (!s) continue;
    const highs = seriesVals(s, 'high');
    const lows = seriesVals(s, 'low');
    if (Array.isArray(highs)) for (const v of highs) if (posFin(v) && v > hi) hi = v;
    if (Array.isArray(lows)) for (const v of lows) if (posFin(v) && v < lo) lo = v;
  }

  return {
    ma20Pct: overMa(close, 20),
    ma50Pct: overMa(close, 50),
    ma200Pct: overMa(close, 200),
    ma200wPct,
    fromHighPct: hi > 0 ? ((p - hi) / hi) * 100 : null,
    fromLowPct: Number.isFinite(lo) && lo > 0 ? ((p - lo) / lo) * 100 : null,
    hasHistory: Boolean(stock?.m?.close?.length > 0),
  };
}

