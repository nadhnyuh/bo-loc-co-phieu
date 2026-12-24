// Rows and input parsing of the "Theo dõi" tab. Pure: no DOM.
import { fin } from './stats.js';

export const WATCH_SORTS = [['t', 'Mã'], ['chgPct', '% ngày'], ['c20', '% 20 phiên'], ['rsi', 'RSI'], ['near', 'Gần mức báo']];

const isHit = (r) => r.hitAbove || r.hitBelow;

// The closest alert level not reached yet and how far the price is from it, in % of the price.
// Null once any level is reached: the hit chip already says so.
function nearest(price, above, below) {
  if (price === null || !(price > 0)) return null;
  if ((above !== null && price >= above) || (below !== null && price <= below)) return null;
  const gap = (side, level) => (level === null ? null : { side, level, pct: (Math.abs(level - price) / price) * 100 });
  const [a, b] = [gap('above', above), gap('below', below)];
  return a && b ? (b.pct < a.pct ? b : a) : (a ?? b);
}

// Rows that reached an alert price come first, then the chosen order. `flip` turns it round (numbers start descending,
// tickers A–Z, distance to an alert nearest first). A row without a number is last either way.
export function watchRows(watch, quotes, { sort = 't', flip = false } = {}) {
  const rows = (watch ?? []).map((w) => {
    const q = quotes?.get(w.t) ?? null;
    const price = q && fin(q.price) ? q.price : null;
    const above = w.above ?? null;
    const below = w.below ?? null;
    return {
      ...(q ?? { price: null, chgPct: null, c20: null, rsi: null }),
      t: w.t, note: w.note ?? '', above, below,
      hitAbove: price !== null && above !== null && price >= above,
      hitBelow: price !== null && below !== null && price <= below,
      near: nearest(price, above, below),
      missing: q === null,
    };
  });
  const byTicker = (a, b) => (a.t < b.t ? -1 : a.t > b.t ? 1 : 0);
  const byKey = (a, b) => {
    if (sort === 't' || !WATCH_SORTS.some(([k]) => k === sort)) return flip ? -byTicker(a, b) : 0;
    const value = (r) => { const v = sort === 'near' ? r.near?.pct : r[sort]; return fin(v) ? v : null; };
    const x = value(a);
    const y = value(b);
    if (x === null || y === null) return (x === null) - (y === null);
    return flip === (sort === 'near') ? y - x : x - y;
  };
  return rows.sort((a, b) => isHit(b) - isHit(a) || byKey(a, b) || byTicker(a, b));
}

// A typed ticker, upper-cased; null when malformed.
export function parseTicker(text) {
  const t = String(text ?? '').trim().toUpperCase();
  return /^[A-Z0-9]{2,10}$/.test(t) ? t : null;
}

// A price in đồng typed the Vietnamese way ("48.350" or "48350"). Blank -> null, anything else -> NaN.
// Not view.js parseCapBn: that one reads a comma as decimals, so "48,350" would silently become 48,35.
export function parsePrice(text) {
  const s = String(text ?? '').trim();
  if (s === '') return null;
  if (!/^(\d+|\d{1,3}(\.\d{3})+)$/.test(s)) return NaN;
  const n = Number(s.replace(/\./g, ''));
  return Number.isFinite(n) && n > 0 ? n : NaN;
}
