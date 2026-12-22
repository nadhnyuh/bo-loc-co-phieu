// Industry view of the dataset ("Ngành" tab). Pure: no DOM, no network.
// Anything that cannot be computed is null, never 0.
import { fin, pctChange, changeSince, isStaleSeries, median, overMa } from './stats.js';
import { sumLast } from '../shared/foreign.js';
import { avgTradedValue } from '../indicators/indicators.js';

export const GROUPS = [['lead', 'Dẫn dắt'], ['improve', 'Đang lên'], ['weaken', 'Suy yếu'], ['lag', 'Tụt lại']];

// Stocks with no industry id: left out of sectorRows, counted here.
export const unknownCount = (dataset) => (dataset?.stocks ?? []).filter((s) => !s.f?.indId).length;

const groupOf = (rel20, rel60) => {
  if (rel20 === null || rel60 === null) return null;
  if (rel20 >= 0) return rel60 >= 0 ? 'lead' : 'improve';
  return rel60 >= 0 ? 'weaken' : 'lag';
};

// Traded value of the last 5 sessions over that of the last 20, on the stocks that have both.
function flowOf(stocks) {
  let s5 = 0;
  let s20 = 0;
  for (const { d } of stocks) {
    if (!Array.isArray(d?.close) || !Array.isArray(d.volume)) continue;
    const a = avgTradedValue(d.close, d.volume, 5);
    const b = avgTradedValue(d.close, d.volume, 20);
    if (!fin(a) || !fin(b)) continue;
    s5 += a;
    s20 += b;
  }
  return s20 > 0 ? s5 / s20 : null;
}

export function sectorRows(dataset, { minStocks = 3 } = {}) {
  const byId = new Map();
  for (const s of dataset?.stocks ?? []) {
    const id = s.f?.indId;
    if (!id) continue;
    if (!byId.has(id)) byId.set(id, { name: null, stocks: [] });
    const g = byId.get(id);
    g.name ??= s.f.ind ?? null;
    g.stocks.push(s);
  }
  const index = dataset?.market?.vnindex;
  const session = dataset?.session?.date ?? null;
  const foreign = dataset?.market?.foreign?.ind;
  return [...byId].map(([id, { name, stocks: all }]) => {
    // A halted stock's last candles belong to other days: it counts in `count` and `stale`, not in the numbers.
    const stocks = all.filter((s) => !isStaleSeries(s.d, session));
    const mid = (n) => {
      const v = stocks.map((s) => changeSince(s.d, index, n)).filter(fin);
      return v.length >= minStocks ? median(v) : null;
    };
    const c20 = mid(20);
    const c60 = mid(60);
    const rel = (c, n) => {
      const i = pctChange(index?.close, n);
      return c === null || i === null ? null : c - i;
    };
    const rel20 = rel(c20, 20);
    const rel60 = rel(c60, 60);
    const vsMa = stocks.map((s) => overMa(s.d?.close, 50)).filter(fin);
    return {
      id, name: name ?? String(id), count: all.length, stale: all.length - stocks.length,
      c1: mid(1), c5: mid(5), c20, c60, rel20, rel60,
      breadth: vsMa.length >= minStocks ? (vsMa.filter((x) => x > 0).length / vsMa.length) * 100 : null,
      flow: flowOf(stocks),
      f5: sumLast(foreign?.[id], 5), // TCBS's own series of the industry, the same numbers as the foreign-flow table
      f20: sumLast(foreign?.[id], 20),
      group: groupOf(rel20, rel60),
      tickers: all.map((s) => s.t),
    };
  });
}

// New array, descending by `key`, nulls last; ties by name.
export function sortSectors(rows, key) {
  return [...rows].sort((a, b) => {
    const x = fin(a[key]) ? a[key] : null;
    const y = fin(b[key]) ? b[key] : null;
    if (x !== y) {
      if (x === null) return 1;
      if (y === null) return -1;
      return y - x;
    }
    return String(a.name).localeCompare(String(b.name), 'vi');
  });
}
