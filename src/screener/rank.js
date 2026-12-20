// Cross-sectional rank of n-bar returns. Pure, no I/O.

// entries: [ticker, return][] -> Map<ticker, rank 1..99>. Fewer than 2 entries -> empty map.
// rank = round(1 + 98 * (lower + 0.5 * ties) / (N - 1)); ties = other stocks with the same return.
export function rankFromReturns(entries) {
  const out = new Map();
  const N = entries.length;
  if (N < 2) return out;
  const sorted = entries.map((e) => e[1]).sort((a, b) => a - b);
  const first = new Map(); // return -> index of its first occurrence
  const count = new Map();
  sorted.forEach((r, i) => {
    if (!first.has(r)) first.set(r, i);
    count.set(r, (count.get(r) || 0) + 1);
  });
  for (const [t, r] of entries) {
    const lower = first.get(r);
    const ties = count.get(r) - 1;
    const rank = Math.round(1 + (98 * (lower + 0.5 * ties)) / (N - 1));
    out.set(t, Math.min(99, Math.max(1, rank)));
  }
  return out;
}

const ok = (x) => typeof x === 'number' && Number.isFinite(x) && x > 0;

// stocks: { t, d }[] -> Map<ticker, rank> over the stocks that have a valid n-bar return.
export function rankReturns(stocks, n) {
  const entries = [];
  for (const s of stocks) {
    const c = s.d?.close;
    if (!c || c.length < n + 1) continue;
    const now = c[c.length - 1];
    const then = c[c.length - 1 - n];
    if (!ok(now) || !ok(then)) continue;
    entries.push([s.t, now / then - 1]);
  }
  return rankFromReturns(entries);
}

// stocks: { t, d }[] -> Map<ticker, (rank|null)[]> parallel to each stock's d.date.
// Each date is ranked on its own across the stocks that have a valid n-bar return on that date.
export function rankReturnsByDate(stocks, n) {
  const byDate = new Map(); // date -> [ticker, return][]
  for (const s of stocks) {
    const c = s.d?.close;
    const dates = s.d?.date;
    if (!c || !dates) continue;
    for (let i = n; i < c.length; i++) {
      if (!ok(c[i]) || !ok(c[i - n])) continue;
      let list = byDate.get(dates[i]);
      if (!list) byDate.set(dates[i], (list = []));
      list.push([s.t, c[i] / c[i - n] - 1]);
    }
  }
  const ranked = new Map();
  for (const [date, entries] of byDate) ranked.set(date, rankFromReturns(entries));
  const out = new Map();
  for (const s of stocks) {
    const dates = s.d?.date;
    if (!dates) continue;
    out.set(s.t, dates.map((date) => ranked.get(date)?.get(s.t) ?? null));
  }
  return out;
}
