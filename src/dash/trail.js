// Stepping through a list one ticker at a time, and the tickers looked at lately. Pure, no I/O.

// Where `t` stands in `list` -> { pos, total, prev, next } (pos from 1; prev/next null at the ends), or null when there is nowhere to go.
export function around(list, t) {
  const i = Array.isArray(list) ? list.indexOf(t) : -1;
  if (i < 0 || list.length < 2) return null;
  return { pos: i + 1, total: list.length, prev: list[i - 1] ?? null, next: list[i + 1] ?? null };
}

export const RECENT_KEY = 'bo-loc:recent:v1'; // this device only: not synced, not in the exported file
export const MAX_RECENT = 9; // one is the open ticker itself, so eight show
const TICKER = /^[A-Z0-9]{1,10}$/;

export const addRecent = (list, t) => [t, ...list.filter((x) => x !== t)].slice(0, MAX_RECENT);

// The stored text -> list. Anything unreadable is an empty list: losing it costs nothing.
export function readRecent(text) {
  try {
    const x = JSON.parse(text);
    return Array.isArray(x) ? [...new Set(x.filter((t) => typeof t === 'string' && TICKER.test(t)))].slice(0, MAX_RECENT) : [];
  } catch { return []; }
}
