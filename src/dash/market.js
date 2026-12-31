// Market-wide numbers of the "Ngành" tab and the signal journal. Pure: no DOM, no network.
import { fin, median } from './stats.js';
import { sumLast } from '../shared/foreign.js';

// HNX merges into HOSE on 28/12/2026: both are counted so the number does not jump when stocks change exchange.
const PE_EXCHANGES = new Set(['HOSE', 'HNX']);
const MIN_SHARE_OF_STOCKS = 0.5;

// Cap-weighted P/E: total market cap / total profit of the 4 newest quarters, loss makers included.
// Units: stock.mc is VND; f.yr.profit[0] is billion VND, profit of the parent's shareholders — the same
// profit TCBS divides by for the P/E of one stock. Only stocks that have both count.
export function marketPe(stocks) {
  const pool = (stocks ?? []).filter((s) => PE_EXCHANGES.has(s.ex));
  let cap = 0; let profit = 0; let poolCap = 0; let n = 0;
  const each = [];
  for (const s of pool) {
    if (!fin(s.mc) || s.mc <= 0) continue;
    poolCap += s.mc;
    const p = s.f?.yr?.profit?.[0];
    if (!fin(p)) continue;
    n += 1; cap += s.mc; profit += p * 1e9;
    if (p > 0) each.push(s.mc / (p * 1e9));
  }
  return {
    v: profit > 0 ? cap / profit : null, n, total: pool.length, share: poolCap > 0 ? cap / poolCap : null,
    median: median(each), nMedian: each.length,
  };
}

// Per date, oldest first: how many of the stocks that traded that day closed above their SMA(n).
// A stock counts on a date only with a candle on it and n finite closes ending there. Days with under half
// of the busiest day's stocks are dropped (old candles of halted stocks). One pass per series.
export function breadthMa(stocks, { n = 50, session = null } = {}) {
  const days = new Map();
  for (const s of stocks ?? []) {
    const { date, close } = s.d ?? {};
    if (!Array.isArray(date) || !Array.isArray(close)) continue;
    let sum = 0; let run = 0; // run: finite closes in a row
    for (let i = 0; i < close.length; i++) {
      const c = close[i];
      if (!fin(c)) { sum = 0; run = 0; continue; }
      sum += c; run += 1;
      if (run > n) sum -= close[i - n];
      if (run < n || (session && date[i] > session)) continue;
      let day = days.get(date[i]);
      if (!day) days.set(date[i], day = { date: date[i], above: 0, total: 0 });
      day.total += 1;
      if (c * n > sum) day.above += 1;
    }
  }
  const all = [...days.values()];
  const min = all.reduce((m, d) => Math.max(m, d.total), 0) * MIN_SHARE_OF_STOCKS;
  return all.filter((d) => d.total >= min).sort((a, b) => (a.date < b.date ? -1 : 1))
    .map((d) => ({ ...d, pct: (d.above * 100) / d.total }));
}

export const PE_HIST_MAX = 500;

// Normalise market P/E history points [{ s: 'YYYY-MM-DD', v, n }], oldest first, capped at PE_HIST_MAX.
// If livePe is valid and sessionDate is newer than (or missing from) the recorded history, merge it in.
export function peHistory(market, livePe = null, sessionDate = null) {
  const byDate = new Map();
  const cleanN = (n) => (fin(n) && n >= 0 ? Math.round(n) : null);
  for (const p of Array.isArray(market?.peHist) ? market.peHist : []) {
    if (!p || isoToYmd(p.s) === null || !fin(p.v) || p.v <= 0) continue;
    byDate.set(p.s, { s: p.s, v: p.v, n: cleanN(p.n) });
  }
  if (livePe && fin(livePe.v) && livePe.v > 0 && isoToYmd(sessionDate) !== null) {
    let newest = null;
    for (const s of byDate.keys()) if (newest === null || s > newest) newest = s;
    if (!byDate.has(sessionDate) || sessionDate >= newest) {
      byDate.set(sessionDate, { s: sessionDate, v: livePe.v, n: cleanN(livePe.n) });
    }
  }
  const points = [...byDate.values()].sort((a, b) => (a.s < b.s ? -1 : a.s > b.s ? 1 : 0)).slice(-PE_HIST_MAX);
  const avg = points.length > 0 ? points.reduce((sum, p) => sum + p.v, 0) / points.length : null;
  return { points, avg };
}

export const PE_BACKFILL_MAX_DAYS = 10;

// Estimate market P/E for recent missed closed sessions (up to maxDays) by scaling each stock's latest market cap
// with its adjusted daily close ratio close(s) / close(latest). Never overwrites existing points and never invents
// history before the oldest recorded point (or when peHist is empty).
export function backfillPeHistory(peHist, stocks, vnindex, { upto = null, maxDays = PE_BACKFILL_MAX_DAYS } = {}) {
  const { points: existing } = peHistory({ peHist });
  if (existing.length === 0 || !Array.isArray(vnindex?.date) || !Number.isInteger(maxDays) || maxDays <= 0) return existing;
  const byDate = new Map(existing.map((p) => [p.s, p]));
  const oldest = existing[0].s;
  const uptoValid = isoToYmd(upto) !== null ? upto : null;
  const cal = vnindex.date.filter((s) => isoToYmd(s) !== null && (!uptoValid || s <= uptoValid));
  const candidates = cal.slice(-maxDays).filter((s) => s > oldest && !byDate.has(s));
  if (candidates.length === 0) return existing;

  const pool = [];
  for (const s of stocks ?? []) {
    if (!PE_EXCHANGES.has(s.ex) || !fin(s.mc) || s.mc <= 0 || !fin(s.f?.yr?.profit?.[0])) continue;
    const dates = s.d?.date;
    const closes = s.d?.close;
    if (!Array.isArray(dates) || !Array.isArray(closes) || dates.length === 0) continue;
    let latestClose = null;
    for (let i = closes.length - 1; i >= 0; i--) {
      if (fin(closes[i]) && closes[i] > 0) { latestClose = closes[i]; break; }
    }
    if (latestClose === null) continue;
    pool.push({ ex: s.ex, mc: s.mc, f: s.f, dates, closes, latestClose });
  }
  const closeAt = (dates, closes, target) => {
    let lo = 0; let hi = dates.length - 1; let at = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (dates[mid] <= target) { at = mid; lo = mid + 1; } else hi = mid - 1;
    }
    while (at >= 0 && !(fin(closes[at]) && closes[at] > 0)) at -= 1;
    return at >= 0 ? closes[at] : null;
  };
  for (const target of candidates) {
    const scaled = [];
    for (const s of pool) {
      const c = closeAt(s.dates, s.closes, target);
      if (c === null) continue;
      scaled.push({ ex: s.ex, mc: s.mc * (c / s.latestClose), f: s.f });
    }
    const pe = marketPe(scaled);
    if (pe.v !== null && fin(pe.v) && pe.v > 0) byDate.set(target, { s: target, v: pe.v, n: pe.n });
  }
  return peHistory({ peHist: [...byDate.values()] }).points;
}

const MS_PER_DAY = 86400000;
const FOREIGN_STALE_DAYS = 14;
const ymdToMs = (ymd) => Date.UTC(Math.floor(ymd / 10000), Math.floor((ymd % 10000) / 100) - 1, ymd % 100);
const ymdToIso = (ymd) => `${Math.floor(ymd / 10000)}-${String(Math.floor((ymd % 10000) / 100)).padStart(2, '0')}-${String(ymd % 100).padStart(2, '0')}`;
const byTicker = (a, b) => (a.t < b.t ? -1 : a.t > b.t ? 1 : 0);

function isoToYmd(s) {
  const m = typeof s === 'string' && /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  return y * 10000 + mo * 100 + d;
}

// Per-stock foreign net buy/sell (billion VND), split into top net buys and top net sells.
export function foreignByStock(stocks, { sessions = 1, session = null, limit = 10 } = {}) {
  const list = stocks ?? [];
  let maxYmd = null;
  let hasFgn = false;
  for (const s of list) {
    if (!Array.isArray(s.fgn) || s.fgn.length === 0) continue;
    hasFgn = true;
    const ymd = s.fgn.at(-1)?.[0];
    if (fin(ymd) && (maxYmd === null || ymd > maxYmd)) maxYmd = ymd;
  }
  const sessionYmd = isoToYmd(session);
  const latestYmd = sessionYmd !== null && maxYmd !== null ? Math.min(sessionYmd, maxYmd) : (sessionYmd ?? maxYmd);
  if (!hasFgn || latestYmd === null) {
    return { date: null, n: 0, total: list.length, net: null, buys: [], sells: [], buyCount: 0, sellCount: 0 };
  }
  const latestMs = ymdToMs(latestYmd);
  const buys = [];
  const sells = [];
  let n = 0;
  let net = 0;
  for (const s of list) {
    if (!Array.isArray(s.fgn) || s.fgn.length === 0) continue;
    const last = s.fgn.at(-1);
    if (!Array.isArray(last) || !fin(last[0])) continue;
    let v;
    if (sessions === 1) {
      if (last[0] !== latestYmd) continue;
      v = last[1];
    } else {
      if (latestMs - ymdToMs(last[0]) > FOREIGN_STALE_DAYS * MS_PER_DAY) continue;
      v = sumLast(s.fgn, sessions);
    }
    if (!fin(v)) continue;
    n += 1;
    net += v;
    const row = { t: s.t, ind: s.f?.ind ?? null, v };
    if (v > 0) buys.push(row);
    else if (v < 0) sells.push(row);
  }
  buys.sort((a, b) => b.v - a.v || byTicker(a, b));
  sells.sort((a, b) => a.v - b.v || byTicker(a, b));
  return {
    date: ymdToIso(latestYmd),
    n,
    total: list.length,
    net: n ? Math.round(net * 100) / 100 + 0 : null,
    buys: buys.slice(0, limit),
    sells: sells.slice(0, limit),
    buyCount: buys.length,
    sellCount: sells.length,
  };
}
