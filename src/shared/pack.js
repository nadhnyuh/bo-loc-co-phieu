// Dong goi chuoi gia dang mang cot gon, dung chung scanner (Node) va trang (trinh duyet).
// Khong import module Node. Series: { date:['YYYY-MM-DD'], open, high, low, close, volume } (nhu toSeries).
// Packed: { date:[ngay ke tu 1970], o, h, l, c, v } gia va volume lam tron thanh so nguyen, giu null.

const DAY_MS = 86400000;
const PRICE = [['o', 'open'], ['h', 'high'], ['l', 'low'], ['c', 'close']];
const roundOrNull = (x) => (x === null || x === undefined ? null : Math.round(x));

const toDay = (s) => {
  const [y, m, d] = s.split('-').map(Number);
  return Math.round(Date.UTC(y, m - 1, d) / DAY_MS);
};
const fromDay = (n) => new Date(n * DAY_MS).toISOString().slice(0, 10);

export function packSeries(series) {
  const p = { date: series.date.map(toDay) };
  for (const [k, long] of PRICE) p[k] = series[long].map(roundOrNull);
  p.v = series.volume.map(roundOrNull);
  return p;
}

export function unpackSeries(p) {
  const s = { date: p.date.map(fromDay) };
  for (const [k, long] of PRICE) s[long] = p[k].slice();
  s.volume = p.v.slice();
  return s;
}

// units: ['d'] cho d.bin, ['w','m'] cho wm.bin. market (tuy chon, d.bin): { vnindex: Series, foreign?: { ex, ind } }.
export function packStocks(stocks, units, market) {
  const out = {
    stocks: stocks.map((s) => {
      const o = {};
      if (units.includes('d')) {
        Object.assign(o, { t: s.t, ex: s.ex, avgrs: s.avgrs, mc: s.mc });
        if (Array.isArray(s.fgn) && s.fgn.length > 0) o.fgn = s.fgn; // foreign net per session [[yyyymmdd, billions]], plain JSON (not `f`: that is the fundamentals)
      }
      else o.t = s.t;
      for (const u of units) if (s[u]) o[u] = packSeries(s[u]);
      return o;
    }),
  };
  if (market) {
    out.market = { vnindex: market.vnindex ? packSeries(market.vnindex) : null };
    if (market.vnindexW) out.market.vnindexW = packSeries(market.vnindexW);
    if (market.vnindexM) out.market.vnindexM = packSeries(market.vnindexM);
    if (market.foreign && typeof market.foreign === 'object') out.market.foreign = market.foreign; // plain JSON: { ex: {HOSE:[[ymd, ti]]}, ind: {...} }
    if (Array.isArray(market.peHist) && market.peHist.length > 0) out.market.peHist = market.peHist;
  }
  return out;
}

export function unpackStocks(json) {
  const out = {
    stocks: json.stocks.map((s) => {
      const o = { ...s };
      delete o.bp; // an old pack still carries bp: ignored
      for (const u of ['d', 'w', 'm']) if (s[u]) o[u] = unpackSeries(s[u]);
      return o;
    }),
  };
  if (json.market) {
    out.market = { vnindex: json.market.vnindex ? unpackSeries(json.market.vnindex) : null };
    if (json.market.vnindexW) out.market.vnindexW = unpackSeries(json.market.vnindexW);
    if (json.market.vnindexM) out.market.vnindexM = unpackSeries(json.market.vnindexM);
    const f = json.market.foreign; // an old pack has none
    if (f && typeof f === 'object' && !Array.isArray(f)) out.market.foreign = f;
    const ph = json.market.peHist; // an old pack has none
    if (Array.isArray(ph)) out.market.peHist = ph;
  }
  return out;
}
