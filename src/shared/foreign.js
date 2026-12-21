// Foreign net buy/sell (TCBS getMarketForeignVal): pure parsing and summing, shared by the scanner and the UI.
export const FOREIGN_KEEP = 120;
export const FOREIGN_DEFAULT_N = 20;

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
// one entry per day (the later record wins), broken records dropped, the newest 120 sessions only.
export function parseForeign(payload) {
  const data = payload && Array.isArray(payload.data) ? payload.data : [];
  const byDay = new Map();
  for (const r of data) {
    if (!r || typeof r !== 'object') continue;
    const ymd = ymdOf(r.t);
    if (ymd === null || typeof r.v !== 'number' || !Number.isFinite(r.v)) continue;
    byDay.set(ymd, Math.round(r.v / 1e9 * 100) / 100 + 0); // + 0 turns -0 into 0
  }
  return [...byDay].sort((a, b) => a[0] - b[0]).slice(-FOREIGN_KEEP);
}

// Sum of the last n sessions; null when the series is shorter than n.
export function sumLast(series, n) {
  if (!Array.isArray(series) || series.length < n) return null;
  let s = 0;
  for (const p of series.slice(-n)) s += p[1];
  return Math.round(s * 100) / 100 + 0;
}
