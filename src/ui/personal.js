// Private data of this device (localStorage): watchlist, positions, closed trades.
// Pure over a `store` with getItem/setItem/removeItem. Never logged. Leaves the device
// only encrypted, and only when the owner turns that on (personal-sync.js).
import { MAX_BUYS, MAX_DIVS, mergeLots } from '../dash/portfolio.js';

export const PERSONAL_KEY = 'bo-loc:personal:v1';
export const PERSONAL_BAD_KEY = 'bo-loc:personal:bad';
export const MAX_NOTE = 1000; // roomy: merging the lots of one ticker joins their notes
// Free-commission account: 0,03% to the exchange each way, plus the 0,1% tax when selling.
export const DEFAULT_FEE = 0.03;
export const DEFAULT_SELL = 0.13;
export const TICKER_RE = /^[A-Z0-9]{2,10}$/;

const isObj = (x) => Boolean(x) && typeof x === 'object' && !Array.isArray(x);
const fail = (code, message) => Object.assign(new Error(message), { code });
const positive = (x) => typeof x === 'number' && Number.isFinite(x) && x > 0;
const optional = (x) => x == null || positive(x);
const note = (x) => (typeof x === 'string' ? x.slice(0, MAX_NOTE) : '');
const isFee = (x) => typeof x === 'number' && Number.isFinite(x) && x >= 0 && x <= 5;
// Data saved before the two sides were split has only feePct: it then counts for both, so sellPct stays absent.
const fees = (x) => (isFee(x?.feePct) ? { feePct: x.feePct, ...(isFee(x.sellPct) ? { sellPct: x.sellPct } : {}) } : { feePct: DEFAULT_FEE, sellPct: DEFAULT_SELL });
const cleanCash = (x) => (typeof x === 'number' && Number.isFinite(x) && x >= 0 ? Math.round(x) : 0);
const ticker = (x) => {
  const t = typeof x === 'string' ? x.toUpperCase() : '';
  return TICKER_RE.test(t) ? t : null;
};
// A real calendar day: 2026-02-31 does not survive the round trip.
const isDay = (s) => {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};

export const emptyPersonal = () => ({ v: 1, watch: [], positions: [], trades: [], settings: { feePct: DEFAULT_FEE, sellPct: DEFAULT_SELL, cash: 0 } });
export const newPid = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

function cleanWatch(w) {
  const t = ticker(w?.t);
  if (!t || !optional(w.above) || !optional(w.below)) return null;
  return { t, note: note(w.note), above: w.above ?? null, below: w.below ?? null, addedAt: Number.isFinite(w.addedAt) ? w.addedAt : 0 };
}
const amount = (x) => (positive(x) ? x : null);
const rate = (x) => (Number.isFinite(x) && x >= 0 && x < 100 ? x : null);
function cleanPosition(p) {
  const t = ticker(p?.t);
  if (!t || !positive(p.qty) || !positive(p.cost) || !isDay(p.date) || !optional(p.stop) || !optional(p.target)) return null;
  const buys = (Array.isArray(p.buys) ? p.buys : []).filter((b) => isDay(b?.date) && positive(b.qty) && positive(b.cost))
    .slice(-MAX_BUYS).map((b) => ({ date: b.date, qty: b.qty, cost: b.cost }));
  const divs = (Array.isArray(p.divs) ? p.divs : []).filter((d) => isDay(d?.date) && (positive(d.cash) || positive(d.pct)))
    .slice(-MAX_DIVS).map((d) => ({ date: d.date, cash: amount(d.cash), pct: amount(d.pct), tax: rate(d.tax) }));
  const skipDivs = (Array.isArray(p.skipDivs) ? p.skipDivs : []).filter(isDay).slice(-MAX_DIVS); // dividends the owner chose not to record
  return {
    id: p.id, t, qty: p.qty, cost: p.cost, date: p.date, stop: p.stop ?? null, target: p.target ?? null, note: note(p.note),
    ...(buys.length > 1 ? { buys } : {}),
    ...(divs.length ? { divs } : {}),
    ...(skipDivs.length ? { skipDivs } : {}),
  };
}
function cleanTrade(x) {
  const t = ticker(x?.t);
  if (!t || !positive(x.qty) || !positive(x.cost) || !positive(x.sell) || !isDay(x.date) || !isDay(x.sellDate)) return null;
  return { id: x.id, t, qty: x.qty, cost: x.cost, sell: x.sell, date: x.date, sellDate: x.sellDate, ...fees(x), note: note(x.note) };
}
function withId(entry, seen) {
  let { id } = entry;
  while (typeof id !== 'string' || id === '' || seen.has(id)) id = newPid();
  seen.add(id);
  return { ...entry, id };
}

// Each entry is checked on its own: a broken one is dropped and counted, the others stay.
export function cleanPersonal(raw) {
  const data = emptyPersonal();
  let dropped = 0;
  const src = isObj(raw) ? raw : {};
  const each = (key, clean, add) => {
    if (src[key] === undefined) return;
    if (!Array.isArray(src[key])) { dropped += 1; return; }
    for (const item of src[key]) {
      const entry = isObj(item) ? clean(item) : null;
      if (!entry || !add(entry)) dropped += 1;
    }
  };
  const tickers = new Set();
  each('watch', cleanWatch, (w) => {
    if (tickers.has(w.t)) return false;
    tickers.add(w.t);
    data.watch.push(w);
    return true;
  });
  for (const [key, clean] of [['positions', cleanPosition], ['trades', cleanTrade]]) {
    const ids = new Set();
    each(key, clean, (e) => data[key].push(withId(e, ids)));
  }
  // One position per ticker; data saved before that rule had one per purchase.
  data.positions = mergeLots(data.positions).map((p) => ({ ...p, note: note(p.note) }));
  data.settings = { ...fees(src.settings), cash: cleanCash(src.settings?.cash) };
  return { data, dropped };
}

// Raw copies of stored data that had broken entries, so the next save cannot lose them: the main bad key, then ":2"…
const MAX_BAD = 5;
const badKeys = Array.from({ length: MAX_BAD }, (_, i) => (i === 0 ? PERSONAL_BAD_KEY : `${PERSONAL_BAD_KEY}:${i + 1}`));
export function badCopies(store) {
  try { return badKeys.map((k) => store.getItem(k)).filter((x) => x != null); } catch { return []; }
}
export function dropBadCopies(store) {
  try { for (const k of badKeys) store.removeItem(k); } catch { /* blocked: nothing there */ }
}
// -> whether a copy is safely stored
function backup(store, text) {
  try {
    if (badCopies(store).includes(text)) return true;
    const free = badKeys.find((k) => store.getItem(k) == null);
    if (!free) return false;
    store.setItem(free, text);
    return store.getItem(free) === text;
  } catch { return false; }
}

// -> { data, dropped, unsaved }: `dropped` counts the broken entries; `unsaved` is the raw text when it holds broken entries and no copy could be put aside;
// saving now would destroy it, so the page must hand it to the user first.
export function loadPersonal(store) {
  let text = null;
  try { text = store.getItem(PERSONAL_KEY); } catch { /* blocked */ }
  if (text == null) return { data: emptyPersonal(), unsaved: null, dropped: 0 };
  let raw = null;
  try { raw = JSON.parse(text); } catch { /* handled below */ }
  const { data, dropped } = isObj(raw) && raw.v === 1 ? cleanPersonal(raw) : { data: emptyPersonal(), dropped: 1 };
  return { data, dropped, unsaved: dropped > 0 && !backup(store, text) ? text : null };
}
export const readPersonal = (store) => loadPersonal(store).data;

export function writePersonal(store, data) {
  try {
    store.setItem(PERSONAL_KEY, JSON.stringify(data));
  } catch {
    throw fail('storage', 'Không lưu được trên máy này.');
  }
}

export function hasWatch(data, t) {
  const key = ticker(t);
  return key !== null && data.watch.some((w) => w.t === key);
}

export function toggleWatch(data, t) {
  const key = ticker(t);
  if (key === null) return { ...data };
  const watch = hasWatch(data, key)
    ? data.watch.filter((w) => w.t !== key)
    : [...data.watch, { t: key, note: '', above: null, below: null, addedAt: Date.now() }];
  return { ...data, watch };
}

// Puts back an entry that was just removed, note and alert prices included. Followed again meanwhile: nothing changes.
export function restoreWatch(data, entry, index) {
  if (hasWatch(data, entry.t)) return data;
  const watch = [...data.watch];
  watch.splice(index, 0, entry);
  return { ...data, watch };
}

// Only note, above and below can change; an invalid value leaves that field as it was.
export function updateWatch(data, t, patch) {
  const key = ticker(t);
  const next = {};
  if (typeof patch?.note === 'string') next.note = note(patch.note);
  for (const k of ['above', 'below']) {
    if (patch?.[k] === null || positive(patch?.[k])) next[k] = patch[k];
  }
  return { ...data, watch: data.watch.map((w) => (w.t === key ? { ...w, ...next } : w)) };
}

// Moves `fromTicker` to the position of `toTicker` without mutating input.
export function moveWatch(data, fromTicker, toTicker) {
  const from = ticker(fromTicker);
  const to = ticker(toTicker);
  if (!from || !to || from === to) return data;
  const fromIdx = data.watch.findIndex((w) => w.t === from);
  const toIdx = data.watch.findIndex((w) => w.t === to);
  if (fromIdx < 0 || toIdx < 0) return data;
  const watch = [...data.watch];
  const [item] = watch.splice(fromIdx, 1);
  watch.splice(toIdx, 0, item);
  return { ...data, watch };
}

export const exportPersonal = (data) => JSON.stringify(cleanPersonal(data).data, null, 2);

export function importPersonal(text) {
  let raw = null;
  try { raw = JSON.parse(text); } catch { /* handled below */ }
  if (!isObj(raw) || raw.v !== 1 || !['watch', 'positions', 'trades'].every((k) => Array.isArray(raw[k]))) {
    throw fail('bad_format', 'File sao lưu không đúng định dạng.');
  }
  return cleanPersonal(raw);
}
