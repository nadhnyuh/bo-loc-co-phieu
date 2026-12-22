// Rows and input parsing of the "Theo dõi" tab. Pure: no DOM.
import { fin } from './stats.js';

export const WATCH_SORTS = [['t', 'Mã'], ['chgPct', '% ngày'], ['c20', '% 20 phiên'], ['rsi', 'RSI']];

const isHit = (r) => r.hitAbove || r.hitBelow;

// Rows that reached an alert price come first, then the chosen order. `flip` turns it round (numbers start descending,
// tickers A–Z). A row without a number is last either way.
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
      missing: q === null,
    };
  });
  const byTicker = (a, b) => (a.t < b.t ? -1 : a.t > b.t ? 1 : 0);
  const byKey = (a, b) => {
    if (sort === 't' || !WATCH_SORTS.some(([k]) => k === sort)) return flip ? -byTicker(a, b) : 0;
    const x = fin(a[sort]) ? a[sort] : null;
    const y = fin(b[sort]) ? b[sort] : null;
    if (x === null || y === null) return (x === null) - (y === null);
    return flip ? x - y : y - x;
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
