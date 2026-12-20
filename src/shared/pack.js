// Dong goi chuoi gia dang mang cot gon, dung chung scanner (Node) va trang (trinh duyet).
// Khong import module Node. Series: { date:['YYYY-MM-DD'], open, high, low, close, volume } (nhu toSeries).
// Packed: { date:[ngay ke tu 1970], o, h, l, c, v } gia lam tron thanh so nguyen, volume giu null.

const DAY_MS = 86400000;
const PRICE = [['o', 'open'], ['h', 'high'], ['l', 'low'], ['c', 'close']];

const toDay = (s) => {
  const [y, m, d] = s.split('-').map(Number);
  return Math.round(Date.UTC(y, m - 1, d) / DAY_MS);
};
const fromDay = (n) => new Date(n * DAY_MS).toISOString().slice(0, 10);

export function packSeries(series) {
  const p = { date: series.date.map(toDay) };
  for (const [k, long] of PRICE) p[k] = series[long].map((x) => Math.round(x));
  p.v = series.volume.map((x) => (x === null || x === undefined ? null : Math.round(x)));
  return p;
}

export function unpackSeries(p) {
  const s = { date: p.date.map(fromDay) };
  for (const [k, long] of PRICE) s[long] = p[k].slice();
  s.volume = p.v.slice();
  return s;
}

// units: ['d'] cho d.bin, ['w','m'] cho wm.bin. market (tuy chon, d.bin): { vnindex: Series }.
export function packStocks(stocks, units, market) {
  const out = {
    stocks: stocks.map((s) => {
      const o = {};
      if (units.includes('d')) Object.assign(o, { t: s.t, ex: s.ex, avgrs: s.avgrs, mc: s.mc, bp: s.bp ?? null });
      else o.t = s.t;
      for (const u of units) if (s[u]) o[u] = packSeries(s[u]);
      return o;
    }),
  };
  if (market) out.market = { vnindex: market.vnindex ? packSeries(market.vnindex) : null };
  return out;
}

export function unpackStocks(json) {
  const out = {
    stocks: json.stocks.map((s) => {
      const o = { ...s };
      if (s.ex !== undefined) o.bp = s.bp ?? null; // d.bin stock; an old pack has no bp
      for (const u of ['d', 'w', 'm']) if (s[u]) o[u] = unpackSeries(s[u]);
      return o;
    }),
  };
  if (json.market) out.market = { vnindex: json.market.vnindex ? unpackSeries(json.market.vnindex) : null };
  return out;
}
