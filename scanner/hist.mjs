// Lich su nen ngay dai (hist.bin) cho backtest: tai theo trang, gop theo ngay, giu HIST_MAX nen moi nhat.
import { runQueue } from '../src/data/queue.js';
import { ictToday } from '../src/data/session.js';

export const HIST_MAX = 750;
export const PAGE = 250; // TCBS chan 250 nen moi lan goi
const KEYS = ['date', 'open', 'high', 'low', 'close', 'volume'];
const DAY_MS = 86400000;

const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const rows = (s) => (s && Array.isArray(s.date) ? s.date.map((date, i) => Object.fromEntries(KEYS.map((k) => [k, s[k]?.[i] ?? null]))) : []);
const dayBefore = (iso) => new Date(Date.parse(`${iso}T00:00:00Z`) - DAY_MS).toISOString().slice(0, 10);

// Gop cac trang nen (moi nhat truoc): trung ngay -> trang moi hon thang; sap tang dan; cat HIST_MAX nen moi nhat.
function mergePages(pages, max) {
  const byDate = new Map();
  for (const page of pages) for (const b of rows(page)) if (!byDate.has(b.date)) byDate.set(b.date, b);
  const bars = [...byDate.values()].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)).slice(-max);
  const s = Object.fromEntries(KEYS.map((k) => [k, []]));
  for (const b of bars) for (const k of KEYS) s[k].push(b[k]);
  return s;
}

// Tai toi da HIST_MAX nen ngay cho mot ma bang cach lat trang lui ve truoc.
export async function fetchHistPaged(client, t, toDate, max = HIST_MAX, type = 'stock') {
  const pages = [];
  let to = toDate;
  while (pages.length * PAGE < max) {
    let page;
    try { page = await client.candles(t, 'D', to, PAGE, type); } catch (e) {
      if (e?.code === 'empty' && pages.length > 0) break;
      throw e;
    }
    pages.push(page);
    const n = page.date.length;
    if (n < PAGE) break;
    to = dayBefore(page.date[0]);
  }
  return mergePages(pages, max);
}

// Tra Map<t, Series>; them thuoc tinh: failed [{t, code}], skipped [t] (chua lam do het gio), aborted, fatal, maxBars (so nen thuc te lon nhat, de ghi manifest.histMax).
export async function fetchHistAll({
  client, tickers, concurrency = 4, deadlineMs = Infinity, nowMs = Date.now(), max = HIST_MAX,
  sleep = defaultSleep, clock = Date.now,
}) {
  const to = ictToday(nowMs);
  const out = new Map();
  const worker = async (t) => {
    if (clock() >= deadlineMs) return;
    out.set(t, await fetchHistPaged(client, t, to, max));
  };
  const ctl = new AbortController();
  const remaining = deadlineMs - clock();
  const timer = Number.isFinite(remaining) ? setTimeout(() => ctl.abort(), Math.max(0, remaining)) : null;
  let q = { failed: [], aborted: false, fatal: null };
  try {
    if (remaining <= 0) ctl.abort();
    q = await runQueue(tickers, worker, { concurrency, sleep, signal: ctl.signal });
  } finally { if (timer) clearTimeout(timer); }
  const failed = q.failed.map((f) => ({ t: f.item, code: f.code }));
  const bad = new Set(failed.map((f) => f.t));
  out.failed = failed;
  out.skipped = tickers.filter((t) => !out.has(t) && !bad.has(t));
  out.aborted = q.aborted || Boolean(q.fatal);
  out.fatal = q.fatal ? { code: q.fatal.code } : null;
  out.maxBars = Math.max(0, ...[...out.values()].map((s) => s.date.length));
  return out;
}

// Nen TCBS da dieu chinh co tuc/chia tach theo ngay tai ve; luot ngay chi tai lai 250 nen cuoi nen nen cu hon
// van o co so gia cu (nhay gia gia). So close moi/cu tren cac ngay trung (bo 2 ngay cu gan nhat: nen cuoi co the la gia tam),
// du >= 5 ngay va |trung vi - 1| > 0.5% thi doi gia nen chi co o ban cu theo ti so do (khong goi them API).
const MIN_OVERLAP = 5;
const ADJ_TOLERANCE = 0.005;
function rescaleOldBars(byDate, old, today) {
  const oldDates = old?.d?.date || [];
  const nd = today?.d?.date || [];
  if (oldDates.length === 0 || nd.length === 0) return;
  const skip = new Set(oldDates.slice(-2));
  const newClose = new Map(nd.map((dt, i) => [dt, today.d.close?.[i]]));
  const ratios = [];
  for (const [i, dt] of oldDates.entries()) {
    if (skip.has(dt) || !newClose.has(dt)) continue;
    const o = old.d.close?.[i];
    const n = newClose.get(dt);
    if (Number.isFinite(o) && o > 0 && Number.isFinite(n) && n > 0) ratios.push(n / o);
  }
  if (ratios.length < MIN_OVERLAP) return;
  ratios.sort((x, y) => x - y);
  const mid = ratios.length >> 1;
  const median = ratios.length % 2 ? ratios[mid] : (ratios[mid - 1] + ratios[mid]) / 2;
  if (!(Math.abs(median - 1) > ADJ_TOLERANCE)) return;
  const newDates = new Set(nd);
  for (const [dt, e] of byDate) {
    if (newDates.has(dt)) continue;
    for (const k of ['open', 'high', 'low', 'close']) if (Number.isFinite(e.bar[k])) e.bar[k] = Math.round(e.bar[k] * median);
    if (Number.isFinite(e.bar.volume)) e.bar.volume /= median;
  }
}

// HistStock = { t, ex, d: Series, rs: [] } voi rs song song voi d.date (avgrs theo ngay, null khi chua biet).
// today = { t, ex?, d: Series (nen moi), avgrs? (cua nen cuoi) | rs? (mang song song voi d) }. Trung ngay: ban moi thang.
export function mergeHist(old, today, max = HIST_MAX) {
  const byDate = new Map();
  for (const [i, date] of (old?.d?.date || []).entries()) {
    const bar = Object.fromEntries(KEYS.map((k) => [k, old.d[k]?.[i] ?? null]));
    byDate.set(date, { bar, rs: old.rs?.[i] ?? null });
  }
  const nd = today?.d?.date || [];
  rescaleOldBars(byDate, old, today);
  for (const [i, date] of nd.entries()) {
    const bar = Object.fromEntries(KEYS.map((k) => [k, today.d[k]?.[i] ?? null]));
    let rs;
    if (Array.isArray(today.rs)) rs = today.rs[i];
    else if (i === nd.length - 1 && today.avgrs !== undefined) rs = today.avgrs;
    if (rs === undefined) rs = byDate.get(date)?.rs ?? null; // khong co thong tin moi: giu rs cu
    byDate.set(date, { bar, rs: Number.isFinite(rs) ? rs : null });
  }
  const dates = [...byDate.keys()].sort().slice(-max);
  const d = Object.fromEntries(KEYS.map((k) => [k, dates.map((dt) => byDate.get(dt).bar[k])]));
  return { t: today?.t ?? old?.t, ex: today?.ex ?? old?.ex ?? null, d, rs: dates.map((dt) => byDate.get(dt).rs) };
}
