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
