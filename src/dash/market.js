// Market-wide numbers of the "Ngành" tab and the signal journal. Pure: no DOM, no network.
import { fin, median } from './stats.js';

// HNX merges into HOSE on 28/12/2026: both are counted so the number does not jump when stocks change exchange.
const PE_EXCHANGES = new Set(['HOSE', 'HNX']);
const MIN_SHARE_OF_STOCKS = 0.5;

// Cap-weighted P/E: total market cap / total profit of the 4 newest quarters, loss makers included.
// Units: stock.mc is VND; f.yr.profit[0] is billion VND, profit of the parent's shareholders — the same
// profit TCBS divides by for the P/E of one stock. Only stocks that have both count.
export function marketPe(stocks) {
  const pool = (stocks ?? []).filter((s) => PE_EXCHANGES.has(s.ex));
  let cap = 0; let profit = 0; let poolCap = 0; let n = 0;
  const each = [];
  for (const s of pool) {
    if (!fin(s.mc) || s.mc <= 0) continue;
    poolCap += s.mc;
    const p = s.f?.yr?.profit?.[0];
    if (!fin(p)) continue;
    n += 1; cap += s.mc; profit += p * 1e9;
    if (p > 0) each.push(s.mc / (p * 1e9));
  }
  return {
    v: profit > 0 ? cap / profit : null, n, total: pool.length, share: poolCap > 0 ? cap / poolCap : null,
    median: median(each), nMedian: each.length,
  };
}

// Per date, oldest first: how many of the stocks that traded that day closed above their SMA(n).
// A stock counts on a date only with a candle on it and n finite closes ending there. Days with under half
// of the busiest day's stocks are dropped (old candles of halted stocks). One pass per series.
export function breadthMa(stocks, { n = 50, session = null } = {}) {
  const days = new Map();
  for (const s of stocks ?? []) {
    const { date, close } = s.d ?? {};
    if (!Array.isArray(date) || !Array.isArray(close)) continue;
    let sum = 0; let run = 0; // run: finite closes in a row
    for (let i = 0; i < close.length; i++) {
      const c = close[i];
      if (!fin(c)) { sum = 0; run = 0; continue; }
      sum += c; run += 1;
      if (run > n) sum -= close[i - n];
      if (run < n || (session && date[i] > session)) continue;
      let day = days.get(date[i]);
      if (!day) days.set(date[i], day = { date: date[i], above: 0, total: 0 });
      day.total += 1;
      if (c * n > sum) day.above += 1;
    }
  }
  const all = [...days.values()];
  const min = all.reduce((m, d) => Math.max(m, d.total), 0) * MIN_SHARE_OF_STOCKS;
  return all.filter((d) => d.total >= min).sort((a, b) => (a.date < b.date ? -1 : 1))
    .map((d) => ({ ...d, pct: (d.above * 100) / d.total }));
}

export const FLOW_SESSIONS = 20;
// A sector whose usual value is under this share of the list is ranked last: a few billion moves its ratio a lot.
export const SMALL_SECTOR = 0.01;

// How busy trading was in the newest session: close x volume against the average of the `n` sessions before it, and the
// share of that value in stocks that closed above (below) their previous close. Values in VND.
// Sessions come from VN-Index's own dates, so a day a stock did not trade counts as 0 and not as an older day.
// Left out of both sides: a stock without a candle in this session (halted, no match, or its download failed), one listed
// inside the window, one with a bad candle in it. Anything that cannot be computed is null, never 0.
export function moneyFlow(stocks, { calendar, session = null, n = FLOW_SESSIONS, minStocks = 3 } = {}) {
  const end = Array.isArray(calendar) ? (session ? calendar.lastIndexOf(session) : calendar.length - 1) : -1;
  const days = end >= n ? calendar.slice(end - n, end + 1) : null;
  const group = () => ({ value: 0, before: 0, up: 0, down: 0, n: 0, top: null });
  const market = group();
  const byId = new Map();
  for (const s of days ? stocks ?? [] : []) {
    const one = valuesOf(s.d, days);
    if (!one) continue;
    const id = s.f?.indId;
    if (id && !byId.has(id)) byId.set(id, { ...group(), id, name: null });
    const sector = id ? byId.get(id) : null;
    if (sector) sector.name ??= s.f.ind ?? null;
    for (const g of sector ? [market, sector] : [market]) {
      g.n += 1; g.value += one.value; g.before += one.before;
      if (one.value > (g.top?.value ?? 0)) g.top = { t: s.t, value: one.value };
      if (one.move > 0) g.up += one.value; else if (one.move < 0) g.down += one.value;
    }
  }
  const done = (g) => ({
    n: g.n, value: g.n ? g.value : null, ratio: g.before > 0 ? g.value / (g.before / n) : null,
    up: g.value > 0 ? (g.up * 100) / g.value : null, down: g.value > 0 ? (g.down * 100) / g.value : null,
    top: g.top ? { t: g.top.t, share: (g.top.value * 100) / g.value } : null, // the stock with the largest value
  });
  return {
    date: days ? days[n] : null, total: (stocks ?? []).length, ...done(market),
    sectors: [...byId.values()].filter((g) => g.n >= minStocks).map((g) => ({ id: g.id, name: g.name ?? String(g.id), small: g.before < market.before * SMALL_SECTOR, ...done(g) }))
      .sort((a, b) => (a.ratio === null) - (b.ratio === null) || a.small - b.small || b.ratio - a.ratio || a.name.localeCompare(b.name, 'vi')),
  };
}

// The whole-market ratio of the last `count` sessions, oldest first, each against the `n` sessions before it.
export function recentFlow(stocks, { calendar, session = null, count = 5, ...rest } = {}) {
  const end = Array.isArray(calendar) ? (session ? calendar.lastIndexOf(session) : calendar.length - 1) : -1;
  return end < 0 ? [] : calendar.slice(Math.max(0, end - count + 1), end + 1)
    .map((date) => ({ date, ratio: moneyFlow(stocks, { calendar, session: date, ...rest }).ratio }));
}

// days: the window, oldest first, the newest session last.
function valuesOf(d, days) {
  if (![d?.date, d?.close, d?.volume].every(Array.isArray)) return null;
  const t = d.date.lastIndexOf(days[days.length - 1]);
  if (t < 1 || !fin(d.close[t - 1]) || d.date[0] > days[0]) return null;
  const inside = new Set(days);
  let before = 0; let value = 0;
  for (let i = t; i >= 0 && d.date[i] >= days[0]; i--) {
    if (!inside.has(d.date[i])) continue;
    if (!fin(d.close[i]) || !fin(d.volume[i])) return null;
    if (i === t) value = d.close[i] * d.volume[i]; else before += d.close[i] * d.volume[i];
  }
  return { value, before, move: d.close[t] - d.close[t - 1] };
}
