// Reading the signal journal: what did the tickers that matched a filter do afterwards? Pure: no DOM, no network.
// Returns come from the ADJUSTED candles of the open package, never from the journal's own prices (`px`, not adjusted for later
// dividends and splits). Sessions are counted on VN-Index's calendar, so tickers, control group and index cover the same days.
// Unknown is null, never 0. The package only holds about 250 sessions, so every scan stores each session's outcomes in the journal
// (settleJournal, `day.out`): older sessions stay measurable, and so do tickers that left the package.
import { fin, median } from './stats.js';
import { normBase, normalizeCondition } from '../screener/model.js';

export const HORIZONS = [5, 10, 20];
// Outcomes of neighbouring sessions overlap: 40 sessions measured 20 sessions ahead are only 2 separate stretches of the market. Below
// about 8 separate stretches (a convention) the averages say nothing yet, so a longer horizon needs more sessions: 40, 80, 160.
const ENOUGH_STRETCHES = 8;
export const enoughSessions = (n) => ENOUGH_STRETCHES * n;

const isObj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const words = (x) => (typeof x === 'string' ? x.split(' ').filter(Boolean) : []);
const num = (x) => (fin(x) ? x : null);
const mean = (list) => { const v = list.filter(fin); return v.length === 0 ? null : v.reduce((a, b) => a + b, 0) / v.length; };
const round2 = (x) => Math.round(x * 100) / 100;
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

// What a filter is, apart from its name and its on/off history. The journal's keys are hashes of filterText (scanner/journal.mjs), so
// a change here starts every filter over under a new key.
const sorted = (x) => (Array.isArray(x) ? x.map(sorted)
  : isObj(x) ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, sorted(x[k])])) : x);
export const essence = (filter) => ({
  base: normBase(filter.base),
  conditions: filter.conditions.filter((c) => c.on).map((c) => { const { id, on, ...rest } = normalizeCondition(c); return rest; }),
});
export const canonical = (x) => JSON.stringify(sorted(x));
export const filterText = (filter) => canonical(essence(filter));

// Did `t` newly match filter `key`, compared with `prev`, the session recorded just before? null = cannot tell: no such session, the
// filter was not recorded then, or the ticker had no candle in it (not loaded, halted, or outside every control group).
function newly(prev, key, t) {
  if (!prev || !isObj(prev.hits[key])) return null;
  if (words(prev.hits[key].t).includes(t)) return false;
  return isObj(prev.px) && t in prev.px ? true : null;
}
// The filter on screen against the newest session recorded before `date`: { s, test(ticker) }, null when that session did not record
// exactly this filter.
export function newSince(journal, filter, date) {
  const prev = daysOf(journal).find((d) => d.s < date);
  if (!prev) return null;
  const text = filterText(filter);
  const key = Object.keys(prev.hits).find((k) => {
    const set = journal.sets?.[k];
    return isObj(set) && canonical({ base: set.base, conditions: set.conditions }) === text;
  });
  return key === undefined ? null : { s: prev.s, test: (t) => newly(prev, key, t) };
}

// Changes over n sessions, counted on VN-Index's calendar.
function measure(dataset) {
  const by = seriesBy(dataset);
  const index = dataset?.market?.vnindex;
  const cal = Array.isArray(index?.date) ? index.date : [];
  const bars = new Map([...by].map(([t, d]) => [t, align(d, cal)]));
  const end = cal.length - (dataset?.session?.closed === false ? 2 : 1); // an unfinished last bar is not an outcome
  return {
    by, cal,
    ready: (i, n) => i >= 0 && i + n <= end,
    index: (i, n) => move(index, i, i + n),
    after: (t, i, n) => { const at = bars.get(t); return at ? move(by.get(t), at[i], at[i + n]) : null; },
  };
}
// The stored outcome of a session n sessions later: { v: VN-Index %, g: { group: [mean %, tickers measured] }, t: { ticker: % } }.
const storedOf = (day, n) => { const o = day.out?.[n]; return isObj(o) && isObj(o.t) && isObj(o.g) ? o : null; };

// Stores what can be measured now. Runs at every scan, so a session is measured again (dividends and splits adjust the old candles)
// until its candles leave the package; the last values stay. A ticker or control group that lost its candles keeps the older, fuller
// value. Returns the same object when nothing changed.
export function settleJournal(journal, dataset) {
  const m = measure(dataset);
  const sound = new Set(daysOf(journal));
  let changed = false;
  const days = (Array.isArray(journal?.days) ? journal.days : []).map((day) => {
    const i = sound.has(day) ? m.cal.indexOf(day.s) : -1;
    if (i < 0) return day;
    const out = { ...(isObj(day.out) ? day.out : {}) };
    for (const n of HORIZONS) {
      if (!m.ready(i, n)) continue;
      const old = storedOf(day, n);
      const v = m.index(i, n);
      const next = { v: v === null ? num(old?.v) : round2(v), g: { ...old?.g }, t: { ...old?.t } };
      for (const [key, list] of Object.entries(isObj(day.groups) ? day.groups : {})) {
        const got = words(list).map((t) => m.after(t, i, n)).filter(fin);
        if (got.length > 0 && got.length >= (next.g[key]?.[1] ?? 0)) next.g[key] = [round2(mean(got)), got.length];
      }
      for (const t of new Set(Object.values(day.hits).flatMap((h) => words(h?.t)))) {
        const c = m.after(t, i, n);
        if (c !== null) next.t[t] = round2(c);
      }
      out[n] = next;
    }
    if (JSON.stringify(out) === JSON.stringify(day.out ?? {})) return day;
    changed = true;
    return { ...day, out };
  });
  return changed ? { ...journal, days } : journal;
}

// One session: every filter with its tickers and their change since then. Null when the journal has no such session.
// after: null, or the number of sessions behind the stored outcomes shown for a session older than the package's candles.
// fresh: newly matched compared with the session before (true / false / null = cannot tell).
export function sessionView(journal, dataset, s) {
  const days = daysOf(journal);
  const at = days.findIndex((d) => d.s === s);
  if (at < 0) return null;
  const day = days[at];
  const by = seriesBy(dataset);
  const first = dataset?.market?.vnindex?.date?.[0];
  const after = first !== undefined && s < first ? HORIZONS.findLast((n) => storedOf(day, n)) ?? null : null;
  const kept = after === null ? null : storedOf(day, after);
  const change = (t) => (kept ? num(kept.t[t]) : since(by.get(t), s));
  const sets = setsOf(journal, days[0], day).map((set) => {
    const picks = words(day.hits[set.key].t).map((t) => ({ t, change: change(t), gone: !by.has(t), fresh: newly(days[at + 1], set.key, t) }));
    const group = kept ? num(kept.g[set.group]?.[0]) : mean(words(day.groups?.[set.group]).map((t) => since(by.get(t), s)));
    return { ...set, picks, missing: num(day.hits[set.key].x), mean: mean(picks.map((p) => p.change)), group };
  });
  return {
    s, loaded: num(day.n?.[0]), universe: num(day.n?.[1]), vni: num(day.vni), after,
    index: kept ? num(kept.v) : since(dataset?.market?.vnindex, s),
    pe: fin(day.pe?.v) ? { v: day.pe.v, n: num(day.pe.n) } : null, sets,
  };
}

// Every filter, n sessions after each match. One "pick" is one ticker in one session, so a ticker that matches several sessions in
// a row counts several times. Each pick is compared with the average of the control group (same exchanges and traded value) and with
// VN-Index over the same window. sessions: how many have a full n-session outcome; tooOld: older than the package's candles and
// without a stored outcome; gone / goneGroup: tickers the package no longer has and nothing stored either; unknown: picks without a
// newer candle in the window; beat: share of the picks that did better than their control group (0..1); won / judged: sessions whose
// picks did better than the control group on average, of those that could be compared (picks of one session move together).
// fresh: only the picks that newly matched, so a ticker staying in a filter counts once per stay.
export function journalStats(journal, dataset, n, { fresh = false } = {}) {
  const days = daysOf(journal);
  const m = measure(dataset);
  const rows = new Map();
  const goneHits = new Set(); const goneGroup = new Set();
  let sessions = 0; let tooOld = 0;
  for (const [k, day] of days.entries()) {
    const i = m.cal.indexOf(day.s);
    const live = m.ready(i, n);
    const kept = storedOf(day, n);
    if (!live && !kept && m.cal.length > 0 && day.s < m.cal[0]) tooOld += 1;
    if (live || kept) sessions += 1;
    const changeOf = (t) => (live ? m.after(t, i, n) : null) ?? num(kept?.t[t]);
    const groups = new Map(); // filters share control groups
    const groupMean = (key) => {
      if (!groups.has(key)) {
        const list = words(day.groups?.[key]);
        const got = live ? list.map((t) => m.after(t, i, n)).filter(fin) : [];
        const old = kept?.g[key];
        const useOld = Array.isArray(old) && fin(old[0]) && old[1] > got.length;
        if (!useOld) for (const t of list) if (!m.by.has(t)) goneGroup.add(t);
        groups.set(key, useOld ? old[0] : mean(got));
      }
      return groups.get(key);
    };
    for (const set of setsOf(journal, days[0], day)) {
      const { key } = set;
      if (!rows.has(key)) rows.set(key, { ...set, changes: [], overGroup: [], overIndex: [], tickers: new Set(), sessions: 0, unknown: 0, won: 0, judged: 0 });
      if (!live && !kept) continue;
      const row = rows.get(key);
      const vni = (live ? m.index(i, n) : null) ?? num(kept?.v);
      const before = row.changes.length;
      for (const t of words(day.hits[key].t)) {
        if (fresh && newly(days[k + 1], key, t) !== true) continue;
        const c = changeOf(t);
        if (c === null) { if (m.by.has(t)) row.unknown += 1; else goneHits.add(t); continue; }
        row.tickers.add(t);
        row.changes.push(c);
        row.overGroup.push(minus(c, groupMean(row.group)));
        row.overIndex.push(minus(c, vni));
      }
      if (row.changes.length > before) row.sessions += 1;
      const lead = mean(row.overGroup.slice(before));
      if (lead !== null) { row.judged += 1; if (lead > 0) row.won += 1; }
    }
  }
  for (const t of goneHits) goneGroup.delete(t);
  const share = (list) => mean(list.filter(fin).map((x) => (x > 0 ? 1 : 0)));
  return {
    n, days: days.length, sessions, tooOld, gone: goneHits.size, goneGroup: goneGroup.size,
    rows: [...rows.values()].map((r) => ({
      key: r.key, name: r.name, old: r.old, picks: r.changes.length, tickers: r.tickers.size, sessions: r.sessions, unknown: r.unknown,
      mean: mean(r.changes), median: median(r.changes), vsGroup: mean(r.overGroup), vsIndex: mean(r.overIndex),
      beat: share(r.overGroup), won: r.won, judged: r.judged,
    })),
  };
}

// Recent preset hits of one ticker across the newest `sessions` recorded days in the journal.
// -> { checked: number, entries: [{ date: 'YYYY-MM-DD', sets: string[] }] } (newest first), or null when journal has no days.
export function tickerJournalHistory(journal, ticker, { sessions = 30 } = {}) {
  if (!ticker || !journal) return null;
  const days = daysOf(journal);
  if (days.length === 0) return null;
  const slice = days.slice(0, Math.max(1, sessions));
  const entries = [];
  for (const day of slice) {
    const sets = [];
    for (const set of setsOf(journal, days[0], day)) {
      if (words(day.hits[set.key]?.t).includes(ticker)) {
        sets.push(set.old ? `${set.name} (bản cũ)` : set.name);
      }
    }
    if (sets.length > 0) entries.push({ date: day.s, sets });
  }
  return { checked: slice.length, entries };
}
