// Foreign net buy/sell (TCBS getMarketForeignVal): pure parsing and summing, shared by the scanner and the UI.
export const FOREIGN_KEEP = 120;
export const FOREIGN_DEFAULT_N = 20;
export const TICKER_FOREIGN_KEEP = 60;

// Number of sessions typed by the user: whole number clamped to 1..120; anything unreadable is the default.
export function clampSessions(v) {
  const x = typeof v === 'number' ? v : Number(String(v ?? '').trim().replace(',', '.'));
  if (!Number.isFinite(x) || String(v ?? '').trim() === '') return FOREIGN_DEFAULT_N;
  return Math.min(FOREIGN_KEEP, Math.max(1, Math.round(x)));
}

// "dd/MM/yy" or "dd/MM/yy hh:mm" -> yyyymmdd (number) or null. Two-digit years are 20yy.
function ymdOf(t) {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{2})(?:\s.*)?$/.exec(typeof t === 'string' ? t.trim() : '');
  if (!m) return null;
  const [d, mo, y] = [Number(m[1]), Number(m[2]), 2000 + Number(m[3])];
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  return y * 10000 + mo * 100 + d;
}

// payload { data: [{ v, t }] } (any order, `av` ignored) -> [[yyyymmdd, v in billions VND (2 decimals)], ...] ascending,
// same-day records are summed (TCBS can split one session into multiple bars on the same date), broken records dropped, the newest 120 sessions only.
export function parseForeign(payload) {
  const data = payload && Array.isArray(payload.data) ? payload.data : [];
  const byDay = new Map();
  for (const r of data) {
    if (!r || typeof r !== 'object') continue;
    const ymd = ymdOf(r.t);
    if (ymd === null || typeof r.v !== 'number' || !Number.isFinite(r.v)) continue;
    byDay.set(ymd, (byDay.get(ymd) ?? 0) + r.v);
  }
  return [...byDay]
    .sort((a, b) => a[0] - b[0])
    .slice(-FOREIGN_KEEP)
    .map(([ymd, v]) => [ymd, Math.round(v / 1e9 * 100) / 100 + 0]); // + 0 turns -0 into 0
}

// Sum of the last n sessions; null when the series is shorter than n.
export function sumLast(series, n) {
  if (!Array.isArray(series) || series.length < n) return null;
  let s = 0;
  for (const p of series.slice(-n)) s += p[1];
  return Math.round(s * 100) / 100 + 0;
}

// Count of sessions with net buying (> 0) in the last n sessions; null when missing, shorter than n, or invalid.
export function countPositiveLast(series, n) {
  if (!Array.isArray(series) || !Number.isInteger(n) || n < 1 || series.length < n) return null;
  let count = 0;
  for (const p of series.slice(-n)) {
    if (!Array.isArray(p) || typeof p[1] !== 'number' || !Number.isFinite(p[1])) return null;
    if (p[1] > 0) count += 1;
  }
  return count;
}

// "dd/MM/yyyy" or "dd/MM/yyyy hh:mm" -> yyyymmdd (number) or null.
function ymdOfFull(t) {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s.*)?$/.exec(typeof t === 'string' ? t.trim() : '');
  if (!m) return null;
  const [d, mo, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  return y * 10000 + mo * 100 + d;
}

// One ticker's foreign net (getVolumeAndForeign): payload { listVolumeForeignInfoDto: [{ netForeignVol, dateReport: 'dd/MM/yyyy' }] }.
// netForeignVol is a share count; value of a session = netForeignVol x that day's close (dSeries, VND per share, as the scanner stores it),
// shown in billions of VND (2 decimals). A day missing from the candles uses the latest close BEFORE it; none before -> the session is dropped.
// Result [[yyyymmdd, billions]] ascending, one entry per day (the later record wins), newest TICKER_FOREIGN_KEEP sessions.
// Broken or empty payload -> null.
export function parseTickerForeign(payload, dSeries) {
  const list = payload && Array.isArray(payload.listVolumeForeignInfoDto) ? payload.listVolumeForeignInfoDto : null;
  if (!list || list.length === 0 || !dSeries || !Array.isArray(dSeries.date) || !Array.isArray(dSeries.close)) return null;
  const px = []; // [yyyymmdd, close] ascending
  for (let i = 0; i < dSeries.date.length; i++) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(dSeries.date[i]));
    const c = dSeries.close[i];
    if (m && typeof c === 'number' && Number.isFinite(c) && c > 0) px.push([Number(m[1]) * 10000 + Number(m[2]) * 100 + Number(m[3]), c]);
  }
  px.sort((a, b) => a[0] - b[0]);
  const closeAt = (ymd) => { // latest close on or before ymd
    let lo = 0; let hi = px.length - 1; let at = -1;
    while (lo <= hi) { const mid = (lo + hi) >> 1; if (px[mid][0] <= ymd) { at = mid; lo = mid + 1; } else hi = mid - 1; }
    return at < 0 ? null : px[at][1];
  };
  const byDay = new Map();
  for (const r of list) {
    if (!r || typeof r !== 'object') continue;
    const ymd = ymdOfFull(r.dateReport);
    if (ymd === null || typeof r.netForeignVol !== 'number' || !Number.isFinite(r.netForeignVol)) continue;
    byDay.delete(ymd); // the later record replaces the earlier one, whether or not it can be priced
    const close = closeAt(ymd);
    if (close === null) continue;
    byDay.set(ymd, Math.round(r.netForeignVol * close / 1e9 * 100) / 100 + 0);
  }
  if (byDay.size === 0) return null;
  return [...byDay].sort((a, b) => a[0] - b[0]).slice(-TICKER_FOREIGN_KEEP);
}
