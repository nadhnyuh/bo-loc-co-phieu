// Reading the signal journal: what did the tickers that matched a filter do afterwards? Pure: no DOM, no network.
// Returns come from the ADJUSTED candles of the open package, never from the journal's own prices (`px`, not adjusted for later
// dividends and splits). Sessions are counted on VN-Index's calendar, so tickers, control group and index cover the same days.
// Unknown is null, never 0.
import { fin } from './stats.js';

export const HORIZONS = [5, 10, 20];
export const ENOUGH_SESSIONS = 40; // below about this many sessions the averages say nothing yet

const isObj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const words = (x) => (typeof x === 'string' ? x.split(' ').filter(Boolean) : []);
const num = (x) => (fin(x) ? x : null);
const mean = (list) => { const v = list.filter(fin); return v.length === 0 ? null : v.reduce((a, b) => a + b, 0) / v.length; };
const minus = (a, b) => (a === null || b === null ? null : a - b);

// Sound sessions only, newest first.
const daysOf = (journal) => (Array.isArray(journal?.days) ? journal.days : [])
  .filter((d) => isObj(d) && typeof d.s === 'string' && isObj(d.hits)).sort((a, b) => (a.s < b.s ? 1 : -1));
export const sessionList = (journal) => daysOf(journal).map((d) => d.s);

// The filters of a session. One whose conditions were edited since has another key; `old`: not in the newest session any more.
const setsOf = (journal, newest, day) => Object.keys(day.hits)
  .filter((key) => isObj(day.hits[key]) && isObj(journal.sets?.[key]))
  .map((key) => ({ key, name: String(journal.sets[key].name ?? '—'), group: journal.sets[key].group, old: !(key in newest.hits) }));

// % change between candles a and b; null when there is no newer candle (halted, or nothing traded since).
const move = (d, a, b) => {
  const then = d?.close?.[a]; const now = d?.close?.[b];
  return b > a && fin(then) && fin(now) && then > 0 ? (now / then - 1) * 100 : null;
};
// % change from the last candle on or before `day` to the newest one.
function since(d, day) {
  if (!Array.isArray(d?.date)) return null;
  let i = d.date.length - 1;
  while (i >= 0 && d.date[i] > day) i -= 1;
  return move(d, i, d.date.length - 1);
}
// For every session of the calendar: the position of the last candle on or before it, -1 when the series starts later.
function align(d, cal) {
  if (!Array.isArray(d?.date)) return null;
  let k = -1;
  return cal.map((day) => { while (k + 1 < d.date.length && d.date[k + 1] <= day) k += 1; return k; });
}
const seriesBy = (dataset) => new Map((dataset?.stocks ?? []).map((s) => [s.t, s.d]));

// One session: every filter with its tickers and their change since then. Null when the journal has no such session.
export function sessionView(journal, dataset, s) {
  const days = daysOf(journal);
  const day = days.find((d) => d.s === s);
  if (!day) return null;
  const by = seriesBy(dataset);
  const sets = setsOf(journal, days[0], day).map((set) => {
    const picks = words(day.hits[set.key].t).map((t) => ({ t, change: since(by.get(t), s), gone: !by.has(t) }));
    const group = mean(words(day.groups?.[set.group]).map((t) => since(by.get(t), s)));
    return { ...set, picks, missing: num(day.hits[set.key].x), mean: mean(picks.map((p) => p.change)), group };
  });
  return {
    s, loaded: num(day.n?.[0]), universe: num(day.n?.[1]), vni: num(day.vni), index: since(dataset?.market?.vnindex, s),
    pe: fin(day.pe?.v) ? { v: day.pe.v, n: num(day.pe.n) } : null, sets,
  };
}

// Every filter, n sessions after each match. One "pick" is one ticker in one session, so a ticker that matches several sessions in
// a row counts several times. Each pick is compared with the average of the control group (same exchanges and traded value) and with
// VN-Index over the same window. sessions: how many have a full n-session outcome; tooOld: older than the package's candles;
// gone / goneGroup: tickers the package no longer has; unknown: picks without a newer candle in the window.
export function journalStats(journal, dataset, n) {
  const days = daysOf(journal);
  const by = seriesBy(dataset);
  const index = dataset?.market?.vnindex;
  const cal = Array.isArray(index?.date) ? index.date : [];
  const bars = new Map([...by].map(([t, d]) => [t, align(d, cal)]));
  const after = (t, i) => { const at = bars.get(t); return at ? move(by.get(t), at[i], at[i + n]) : null; };
  const end = cal.length - (dataset?.session?.closed === false ? 2 : 1); // an unfinished last bar is not an outcome
  const rows = new Map();
  const goneHits = new Set(); const goneGroup = new Set();
  let sessions = 0; let tooOld = 0;
  for (const day of days) {
    const i = cal.indexOf(day.s);
    if (cal.length > 0 && day.s < cal[0]) tooOld += 1;
    const measurable = i >= 0 && i + n <= end;
    if (measurable) sessions += 1;
    const groups = new Map(); // filters share control groups
    const groupMean = (key) => {
      if (!groups.has(key)) {
        const list = words(day.groups?.[key]);
        for (const t of list) if (!by.has(t)) goneGroup.add(t);
        groups.set(key, mean(list.map((t) => after(t, i))));
      }
      return groups.get(key);
    };
    for (const set of setsOf(journal, days[0], day)) {
      const { key } = set;
      if (!rows.has(key)) rows.set(key, { ...set, changes: [], overGroup: [], overIndex: [], tickers: new Set(), sessions: 0, unknown: 0 });
      if (!measurable) continue;
      const row = rows.get(key);
      const vni = move(index, i, i + n);
      const before = row.changes.length;
      for (const t of words(day.hits[key].t)) {
        if (!by.has(t)) { goneHits.add(t); continue; }
        const c = after(t, i);
        if (c === null) { row.unknown += 1; continue; }
        row.tickers.add(t);
        row.changes.push(c);
        row.overGroup.push(minus(c, groupMean(row.group)));
        row.overIndex.push(minus(c, vni));
      }
      if (row.changes.length > before) row.sessions += 1;
    }
  }
  for (const t of goneHits) goneGroup.delete(t);
  return {
    n, days: days.length, sessions, tooOld, gone: goneHits.size, goneGroup: goneGroup.size,
    rows: [...rows.values()].map((r) => ({
      key: r.key, name: r.name, old: r.old, picks: r.changes.length, tickers: r.tickers.size, sessions: r.sessions, unknown: r.unknown,
      mean: mean(r.changes), vsGroup: mean(r.overGroup), vsIndex: mean(r.overIndex),
    })),
  };
}
