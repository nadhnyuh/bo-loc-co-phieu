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

export const FLOW_SESSIONS = 20;
// A sector whose usual value is under this share of the list is ranked last: a few billion moves its ratio a lot.
export const SMALL_SECTOR = 0.01;

// How busy trading was in the newest session: close x volume against the average of the `n` sessions before it, and the
// share of that value in stocks that closed above (below) their previous close. Values in VND.
// Sessions come from VN-Index's own dates, so a day a stock did not trade counts as 0 and not as an older day.
// Left out of both sides: a stock without a candle in this session (halted, no match, or its download failed), one listed
// inside the window, one with a bad candle in it. Anything that cannot be computed is null, never 0.
export function moneyFlow(stocks, { calendar, session = null, n = FLOW_SESSIONS, minStocks = 3 } = {}) {
  const end = Array.isArray(calendar) ? (session ? calendar.lastIndexOf(session) : calendar.length - 1) : -1;
  const days = end >= n ? calendar.slice(end - n, end + 1) : null;
  const group = () => ({ value: 0, before: 0, up: 0, flat: 0, down: 0, upN: 0, flatN: 0, downN: 0, n: 0, top: null });
  const market = group();
  const byId = new Map();
  for (const s of days ? stocks ?? [] : []) {
    const one = valuesOf(s.d, days);
    if (!one) continue;
    const id = s.f?.indId;
    if (id && !byId.has(id)) byId.set(id, { ...group(), id, name: null });
    const sector = id ? byId.get(id) : null;
    if (sector) sector.name ??= s.f.ind ?? null;
    for (const g of sector ? [market, sector] : [market]) {
      g.n += 1; g.value += one.value; g.before += one.before;
      if (one.value > (g.top?.value ?? 0)) g.top = { t: s.t, value: one.value };
      if (one.move > 0) { g.up += one.value; g.upN += 1; }
      else if (one.move < 0) { g.down += one.value; g.downN += 1; }
      else { g.flat += one.value; g.flatN += 1; }
    }
  }
  const tiltOf = (avgUp, avgDown) => {
    if (avgUp !== null && avgDown !== null && (avgUp > 0 || avgDown > 0)) {
      if (avgUp >= avgDown * 1.1) return 'up';
      if (avgDown >= avgUp * 1.1) return 'down';
      return 'even';
    }
    if (avgUp > 0) return 'up';
    if (avgDown > 0) return 'down';
    return null;
  };
  const done = (g) => {
    const ratio = g.before > 0 ? g.value / (g.before / n) : null;
    const avgUp = g.upN > 0 ? g.up / g.upN : null;
    const avgDown = g.downN > 0 ? g.down / g.downN : null;
    return {
      n: g.n, upN: g.upN, flatN: g.flatN, downN: g.downN,
      value: g.n ? g.value : null, upValue: g.n ? g.up : null, flatValue: g.n ? g.flat : null, downValue: g.n ? g.down : null,
      ratio, vsAvg: ratio !== null ? (ratio - 1) * 100 : null,
      up: g.value > 0 ? (g.up * 100) / g.value : null,
      flat: g.value > 0 ? (g.flat * 100) / g.value : null,
      down: g.value > 0 ? (g.down * 100) / g.value : null,
      avgUp, avgDown, tilt: tiltOf(avgUp, avgDown),
      top: g.top ? { t: g.top.t, share: (g.top.value * 100) / g.value } : null, // the stock with the largest value
    };
  };
  return {
    date: days ? days[n] : null, total: (stocks ?? []).length, ...done(market),
    sectors: [...byId.values()].filter((g) => g.n >= minStocks).map((g) => ({ id: g.id, name: g.name ?? String(g.id), small: g.before < market.before * SMALL_SECTOR, ...done(g) }))
      .sort((a, b) => (a.ratio === null) - (b.ratio === null) || a.small - b.small || b.ratio - a.ratio || a.name.localeCompare(b.name, 'vi')),
  };
}

// Short descriptive headline for the session's value distribution across rising and falling stocks. No advice.
export function flowStatus(f) {
  if (!f?.n || !fin(f.up) || !fin(f.down)) return null;
  const upShare = (f.upN ?? 0) / f.n;
  const downShare = (f.downN ?? 0) / f.n;
  if (f.down >= 70 && f.downN > f.upN) {
    return { tone: 'down', title: 'Giảm mạnh', sub: downShare >= 0.65 ? 'Áp lực bán lan rộng' : 'Giá trị dồn vào mã giảm' };
  }
  if (f.up >= 70 && f.upN > f.downN) {
    return { tone: 'up', title: 'Tăng mạnh', sub: upShare >= 0.65 ? 'Đà tăng lan rộng' : 'Giá trị dồn vào mã tăng' };
  }
  if (f.down >= 55 && f.down > f.up && f.downN >= f.upN) {
    return { tone: 'down', title: 'Nghiêng giảm', sub: downShare >= 0.55 ? 'Số mã giảm chiếm ưu thế' : 'Tiền nghiêng về mã giảm' };
  }
  if (f.up >= 55 && f.up > f.down && f.upN >= f.downN) {
    return { tone: 'up', title: 'Tăng tốt', sub: upShare >= 0.55 ? 'Tiền lan toả' : 'Tiền nghiêng về mã tăng' };
  }
  if (f.up - f.down >= 15) return { tone: 'up', title: 'Phân hoá', sub: 'Giá trị dồn vào nhóm mã tăng' };
  if (f.down - f.up >= 15) return { tone: 'down', title: 'Phân hoá', sub: 'Giá trị dồn vào nhóm mã giảm' };
  return { tone: 'flat', title: 'Giằng co', sub: 'Cung cầu khá cân bằng' };
}

// The whole-market ratio of the last `count` sessions, oldest first, each against the `n` sessions before it.
export function recentFlow(stocks, { calendar, session = null, count = 5, ...rest } = {}) {
  const end = Array.isArray(calendar) ? (session ? calendar.lastIndexOf(session) : calendar.length - 1) : -1;
  return end < 0 ? [] : calendar.slice(Math.max(0, end - count + 1), end + 1)
    .map((date) => ({ date, ratio: moneyFlow(stocks, { calendar, session: date, ...rest }).ratio }));
}

// Per-session trading value (billion VND) split by rising / flat / falling stocks vs previous close.
// Returns the last `days` sessions oldest first along VN-Index's calendar, plus avg20 and maxVal.
export function flowHistory(dataset, days = FLOW_SESSIONS) {
  const calendar = dataset?.market?.vnindex?.date;
  const session = dataset?.session?.date ?? null;
  const stocks = dataset?.stocks ?? [];
  const end = Array.isArray(calendar) ? (session ? calendar.lastIndexOf(session) : calendar.length - 1) : -1;
  if (end < 0 || !Number.isInteger(days) || days <= 0) return { days: [], avg20: null, maxVal: 0 };
  const windowDates = calendar.slice(Math.max(0, end - days + 1), end + 1);
  if (!windowDates.length) return { days: [], avg20: null, maxVal: 0 };

  const out = windowDates.map((date) => ({
    date, upVal: 0, flatVal: 0, downVal: 0, totalVal: 0, upN: 0, flatN: 0, downN: 0,
  }));
  const byDate = new Map(out.map((entry, idx) => [entry.date, idx]));
  const firstDate = windowDates[0];
  const lastDate = windowDates[windowDates.length - 1];

  for (const s of stocks) {
    const d = s?.d;
    if (![d?.date, d?.close, d?.volume].every(Array.isArray)) continue;
    for (let i = d.date.length - 1; i >= 1; i--) {
      const dt = d.date[i];
      if (dt < firstDate) break;
      if (dt > lastDate) continue;
      const idx = byDate.get(dt);
      if (idx === undefined) continue;
      const c = d.close[i];
      const prev = d.close[i - 1];
      const vol = d.volume[i];
      if (!fin(c) || !fin(prev) || !fin(vol)) continue;
      const val = (c * vol) / 1e9;
      const move = c - prev;
      const row = out[idx];
      if (move > 0) { row.upVal += val; row.upN += 1; }
      else if (move < 0) { row.downVal += val; row.downN += 1; }
      else { row.flatVal += val; row.flatN += 1; }
    }
  }

  let sum = 0;
  let maxVal = 0;
  for (const row of out) {
    row.totalVal = row.upVal + row.flatVal + row.downVal;
    sum += row.totalVal;
    if (row.totalVal > maxVal) maxVal = row.totalVal;
  }
  return {
    days: out,
    avg20: out.length ? sum / out.length : null,
    maxVal,
  };
}

// days: the window, oldest first, the newest session last.
function valuesOf(d, days) {
  if (![d?.date, d?.close, d?.volume].every(Array.isArray)) return null;
  const t = d.date.lastIndexOf(days[days.length - 1]);
  if (t < 1 || !fin(d.close[t - 1]) || d.date[0] > days[0]) return null;
  const inside = new Set(days);
  let before = 0; let value = 0;
  for (let i = t; i >= 0 && d.date[i] >= days[0]; i--) {
    if (!inside.has(d.date[i])) continue;
    if (!fin(d.close[i]) || !fin(d.volume[i])) return null;
    if (i === t) value = d.close[i] * d.volume[i]; else before += d.close[i] * d.volume[i];
  }
  return { value, before, move: d.close[t] - d.close[t - 1] };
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
  const latestYmd = isoToYmd(session) ?? maxYmd;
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
