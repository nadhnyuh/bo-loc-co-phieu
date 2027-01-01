// Industry view of the dataset ("Ngành" tab). Pure: no DOM, no network.
// Anything that cannot be computed is null, never 0.
import { fin, pctChange, changeSince, isStaleSeries, median, overMa } from './stats.js';
import { sumLast } from '../shared/foreign.js';
import { avgTradedValue } from '../indicators/indicators.js';

export const GROUPS = [['lead', 'Dẫn dắt'], ['improve', 'Đang lên'], ['weaken', 'Hạ nhiệt'], ['lag', 'Tụt lại']];

// Stocks with no industry id: left out of sectorRows, counted here.
export const unknownCount = (dataset) => (dataset?.stocks ?? []).filter((s) => !s.f?.indId).length;

// near = lead over VN-Index in the chosen window, far = in the longer window it is checked against.
const groupOf = (near, far) => {
  if (near === null || far === null) return null;
  if (near >= 0) return far >= 0 ? 'lead' : 'improve';
  return far >= 0 ? 'weaken' : 'lag';
};

// Chosen window -> the longer window its groups are checked against.
export const FAR = { 1: 5, 5: 20, 20: 60, 60: 120 };
const WINDOWS = [1, 5, 20, 60, 120];
// 'med': the typical stock, every stock counts the same. 'cap': weighted by market value, the way VN-Index is.
export const WEIGHTS = [['med', 'Mã điển hình'], ['cap', 'Theo vốn hoá']];

// Change of the group's total market value: today's value over the value n sessions back at today's share count.
function capChange(pairs) {
  let now = 0;
  let then = 0;
  for (const [mc, c] of pairs) { now += mc; then += mc / (1 + c / 100); }
  return then > 0 ? Math.round((now / then - 1) * 100 * 1e9) / 1e9 : null; // rounding: equal moves must read as equal
}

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
    const med = { c: {}, rel: {}, group: {} };
    const cap = { c: {}, rel: {}, group: {} };
    for (const n of WINDOWS) {
      const moves = stocks.map((s) => [s.mc, changeSince(s.d, index, n)]).filter(([, c]) => fin(c));
      const sized = moves.filter(([mc]) => fin(mc) && mc > 0);
      med.c[n] = moves.length >= minStocks ? median(moves.map(([, c]) => c)) : null;
      cap.c[n] = sized.length >= minStocks ? capChange(sized) : null;
      const i = pctChange(index?.close, n);
      for (const w of [med, cap]) w.rel[n] = w.c[n] === null || i === null ? null : w.c[n] - i;
    }
    for (const w of [med, cap]) for (const [n, far] of Object.entries(FAR)) w.group[n] = groupOf(w.rel[n], w.rel[far]);
    const vsMa = stocks.map((s) => overMa(s.d?.close, 50)).filter(fin);
    return {
      id, name: name ?? String(id), count: all.length, stale: all.length - stocks.length,
      c1: med.c[1], c5: med.c[5], c20: med.c[20], c60: med.c[60], rel20: med.rel[20], rel60: med.rel[60],
      by: { med, cap },
      breadth: vsMa.length >= minStocks ? (vsMa.filter((x) => x > 0).length / vsMa.length) * 100 : null,
      flow: flowOf(stocks),
      f5: sumLast(foreign?.[id], 5), // TCBS's own series of the industry, the same numbers as the foreign-flow table
      f20: sumLast(foreign?.[id], 20),
      group: med.group[20],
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
