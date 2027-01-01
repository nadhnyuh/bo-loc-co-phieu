// Relative Rotation Graph (RRG) calculations vs VN-Index. Pure: no DOM, no network.
// Anything that cannot be computed is null (never 0, NaN, or Infinity).
import { sma } from '../indicators/indicators.js';
import { fin, isStaleSeries, median } from './stats.js';

export const RRG_PHASES = [
  ['lead', 'Dẫn sóng'],
  ['improve', 'Tăng nhiệt'],
  ['weaken', 'Hạ nhiệt'],
  ['lag', 'Suy yếu'],
];

const PHASE_LABEL = Object.fromEntries(RRG_PHASES);
const round2 = (x) => Math.round(x * 100) / 100;

export function phaseOf(ratio, mom) {
  if (!fin(ratio) || !fin(mom)) return null;
  if (ratio >= 100) return mom >= 100 ? 'lead' : 'weaken';
  return mom >= 100 ? 'improve' : 'lag';
}

export const phaseLabel = (phase) => PHASE_LABEL[phase] ?? null;

// ISO week key (YYYY-Www) for a YYYY-MM-DD date string; null if invalid.
function isoWeek(dateStr) {
  if (typeof dateStr !== 'string') return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateStr);
  if (!m) return null;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  if (Number.isNaN(d.getTime())) return null;
  const day = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((d - yearStart) / 86400000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}

function dateMs(dateStr) {
  if (typeof dateStr !== 'string') return NaN;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateStr);
  return m ? Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : NaN;
}

// Detect weekly spacing by median gap >= 5 days between consecutive dates.
function isWeeklyDates(dates) {
  const gaps = [];
  for (let i = 1; i < dates.length; i++) {
    const a = dateMs(dates[i - 1]);
    const b = dateMs(dates[i]);
    if (fin(a) && fin(b) && b > a) gaps.push((b - a) / 86400000);
  }
  const med = median(gaps);
  return med !== null && med >= 5;
}

// Group ascending daily candles by ISO week, keeping the last date & close of each week.
export function resampleWeekly(series) {
  const dates = series?.date;
  const closes = series?.close;
  if (!Array.isArray(dates) || !Array.isArray(closes)) return { date: [], close: [] };
  const len = Math.min(dates.length, closes.length);
  const byWeek = new Map();
  for (let i = 0; i < len; i++) {
    const dt = dates[i];
    const c = closes[i];
    const wk = isoWeek(dt);
    if (!wk || !fin(c)) continue;
    const prev = byWeek.get(wk);
    if (!prev || dt >= prev.date) byWeek.set(wk, { date: dt, close: c });
  }
  const rows = [...byWeek.values()].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  return { date: rows.map((r) => r.date), close: rows.map((r) => r.close) };
}

// Rolling JdK-style normalization around 100: 100 + (x - mean) / std; 100 when flat.
function rollingZ(values, window) {
  const out = [];
  for (let i = window - 1; i < values.length; i++) {
    let sum = 0;
    for (let j = i - window + 1; j <= i; j++) sum += values[j];
    const mean = sum / window;
    let sq = 0;
    for (let j = i - window + 1; j <= i; j++) {
      const diff = values[j] - mean;
      sq += diff * diff;
    }
    const std = Math.sqrt(sq / window);
    // Tolerance guards repeating-decimal flat ratios (e.g. 10/3) from producing ±1 jitter.
    const z = std <= 1e-12 * Math.max(1, Math.abs(mean)) ? 0 : (values[i] - mean) / std;
    out.push(100 + z);
  }
  return out;
}

const hasSeries = (s) => Array.isArray(s?.date) && Array.isArray(s?.close) && s.date.length > 0 && s.close.length > 0;

export function rrgSeries(dates, closes, indexSeries, { window = 10, trail = 5, weekly = false } = {}) {
  if (!Array.isArray(dates) || !Array.isArray(closes) || !hasSeries(indexSeries)) return null;
  if (!Number.isInteger(window) || window < 2 || !Number.isInteger(trail) || trail < 1) return null;

  const useWeek = weekly || isWeeklyDates(dates);
  const ixByDate = new Map();
  const ixByWeek = useWeek ? new Map() : null;
  const ixLen = Math.min(indexSeries.date.length, indexSeries.close.length);
  for (let i = 0; i < ixLen; i++) {
    const dt = indexSeries.date[i];
    const c = indexSeries.close[i];
    if (typeof dt !== 'string' || !fin(c) || c <= 0) continue;
    ixByDate.set(dt, c);
    if (ixByWeek) {
      const wk = isoWeek(dt);
      if (wk) ixByWeek.set(wk, c);
    }
  }

  const alignedDates = [];
  const rs = [];
  const len = Math.min(dates.length, closes.length);
  for (let i = 0; i < len; i++) {
    const dt = dates[i];
    const c = closes[i];
    if (typeof dt !== 'string' || !fin(c) || c <= 0) continue;
    let ix = ixByDate.get(dt);
    if (ix === undefined && ixByWeek) {
      const wk = isoWeek(dt);
      if (wk) ix = ixByWeek.get(wk);
    }
    if (fin(ix) && ix > 0) {
      alignedDates.push(dt);
      rs.push((100 * c) / ix);
    }
  }

  const momSmooth = window;
  const minBars = (window - 1) + (window - 1) + 1 + (momSmooth - 1) + (window - 1) + 1;
  if (rs.length < minBars) return null;

  const rsSm = sma(rs, window).slice(window - 1);
  const ratioVals = rollingZ(rsSm, window);
  const ratioDates = alignedDates.slice(2 * (window - 1));

  const momRaw = [];
  for (let i = 1; i < ratioVals.length; i++) {
    const prev = ratioVals[i - 1];
    momRaw.push(prev > 0 ? (100 * ratioVals[i]) / prev : 100);
  }
  const momSm = sma(momRaw, momSmooth).slice(momSmooth - 1);
  const momVals = rollingZ(momSm, window);

  const offset = momSmooth + window - 1;
  const start = Math.max(0, momVals.length - trail);
  const points = [];
  for (let i = start; i < momVals.length; i++) {
    const ratio = round2(ratioVals[i + offset]);
    const mom = round2(momVals[i]);
    const date = ratioDates[i + offset];
    if (!fin(ratio) || !fin(mom) || !date) continue;
    points.push({ date, ratio, mom });
  }
  if (points.length === 0) return null;

  const latest = points[points.length - 1];
  const phase = phaseOf(latest.ratio, latest.mom);
  return { phase, label: phaseLabel(phase), ratio: latest.ratio, mom: latest.mom, points };
}

export function rrgForStock(stock, vnindex, { timeframe = 'd', trail = 8 } = {}) {
  if (!stock || !hasSeries(vnindex)) return null;
  if (timeframe === 'w') {
    const s = hasSeries(stock.w) ? stock.w : resampleWeekly(stock.d);
    const ix = resampleWeekly(vnindex);
    return hasSeries(s) && hasSeries(ix) ? rrgSeries(s.date, s.close, ix, { trail, weekly: true }) : null;
  }
  if (!hasSeries(stock.d)) return null;
  return rrgSeries(stock.d.date, stock.d.close, vnindex, { trail, weekly: false });
}

function closeMap(series, useWeek) {
  const m = new Map();
  if (!hasSeries(series)) return m;
  const len = Math.min(series.date.length, series.close.length);
  for (let i = 0; i < len; i++) {
    const dt = series.date[i];
    const c = series.close[i];
    if (typeof dt !== 'string' || !fin(c) || c <= 0) continue;
    const k = useWeek ? isoWeek(dt) : dt;
    if (k) m.set(k, c);
  }
  return m;
}

const sectorRrgCache = new WeakMap();

function computeRrgForSectors(dataset, index, timeframe, trail, minStocks) {
  const isW = timeframe === 'w';
  const ixSeries = isW ? resampleWeekly(index) : index;
  if (!hasSeries(ixSeries)) return [];

  const session = dataset.session?.date ?? null;
  const byId = new Map();
  for (const s of dataset.stocks) {
    const id = s?.f?.indId;
    if (!id) continue;
    if (!byId.has(id)) byId.set(id, { name: null, stocks: [] });
    const g = byId.get(id);
    g.name ??= s.f.ind ?? null;
    if (!isStaleSeries(s.d, session)) g.stocks.push(s);
  }

  const ixKeys = isW ? ixSeries.date.map(isoWeek) : ixSeries.date;
  const out = [];
  for (const [id, { name, stocks }] of byId) {
    if (stocks.length < minStocks) continue;
    const maps = stocks.map((s) => closeMap(isW ? (hasSeries(s.w) ? s.w : resampleWeekly(s.d)) : s.d, isW));

    const idxDates = [ixSeries.date[0]];
    const idxCloses = [100];
    let level = 100;
    for (let i = 1; i < ixSeries.date.length; i++) {
      const kPrev = ixKeys[i - 1];
      const kCurr = ixKeys[i];
      if (!kPrev || !kCurr) continue;
      const rets = [];
      for (const m of maps) {
        const prev = m.get(kPrev);
        const curr = m.get(kCurr);
        if (fin(prev) && prev > 0 && fin(curr) && curr > 0) rets.push(curr / prev - 1);
      }
      if (rets.length < minStocks) continue;
      const med = median(rets);
      if (med === null) continue;
      const next = level * (1 + med);
      if (!fin(next) || next <= 0) continue;
      level = next;
      idxDates.push(ixSeries.date[i]);
      idxCloses.push(level);
    }

    const rrg = rrgSeries(idxDates, idxCloses, ixSeries, { trail, weekly: isW });
    if (!rrg) continue;
    out.push({ id, name: name ?? String(id), count: stocks.length, ...rrg });
  }
  return out;
}

export function rrgForSectors(dataset, { timeframe = 'd', trail = 5, minStocks = 3 } = {}) {
  if (!dataset || typeof dataset !== 'object') return [];
  const index = dataset.market?.vnindex;
  if (!Array.isArray(dataset.stocks) || !hasSeries(index)) return [];

  const key = `${timeframe}|${trail}|${minStocks}`;
  let byKey = sectorRrgCache.get(dataset);
  const cached = byKey?.get(key);
  if (cached) return cached.slice();

  const out = computeRrgForSectors(dataset, index, timeframe, trail, minStocks);
  if (!byKey) {
    byKey = new Map();
    sectorRrgCache.set(dataset, byKey);
  }
  byKey.set(key, out);
  return out.slice();
}
