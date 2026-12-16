// Session date: which trading session the loaded data belongs to, and whether it is final.
const ICT_OFFSET_MS = 7 * 3600 * 1000; // UTC+7, no DST
const CLOSE_MINUTES = 15 * 60;
const OPEN_MINUTES = 9 * 60 + 15; // first candle of the day is expected from here
const DAY_MS = 24 * 3600 * 1000;

export function ictToday(nowMs) {
  return new Date(nowMs + ICT_OFFSET_MS).toISOString().slice(0, 10);
}

export function ictMinutes(nowMs) {
  const d = new Date(nowMs + ICT_OFFSET_MS);
  return d.getUTCHours() * 60 + d.getUTCMinutes();
}

// Whether the session dated `date` is final at nowMs.
const isClosedAt = (date, nowMs) => date < ictToday(nowMs) || ictMinutes(nowMs) >= CLOSE_MINUTES;
const isWeekday = (ms) => { const d = new Date(ms).getUTCDay(); return d >= 1 && d <= 5; };

// Date (YYYY-MM-DD) of the latest session expected at nowMs. Weekends only; exchange holidays are unknown.
export function lastSessionDate(nowMs) {
  let ms = Date.parse(`${ictToday(nowMs)}T00:00:00Z`);
  if (!(isWeekday(ms) && ictMinutes(nowMs) >= OPEN_MINUTES)) ms -= DAY_MS;
  while (!isWeekday(ms)) ms -= DAY_MS;
  return new Date(ms).toISOString().slice(0, 10);
}

// Is a loaded dataset still current at nowMs? Never triggers a scan, it only tells the UI to warn.
// scannedAtMs (optional): when the data was fetched. An older session date is not stale when the scan
// already ran after the expected session began (no newer candle exists: exchange holiday).
export function freshnessOf(session, nowMs, scannedAtMs) {
  if (!session) return { stale: false, reason: null };
  const expected = lastSessionDate(nowMs);
  if (session.date < expected) {
    const expectedStart = Date.parse(`${expected}T00:00:00Z`) - ICT_OFFSET_MS + OPEN_MINUTES * 60000;
    if (!(Number.isFinite(scannedAtMs) && scannedAtMs >= expectedStart)) return { stale: true, reason: 'old' };
  }
  if (!session.closed && isClosedAt(session.date, nowMs)) return { stale: true, reason: 'closed' };
  return { stale: false, reason: null };
}

export function resolveSession(vnindex, nowMs) {
  const dates = vnindex && Array.isArray(vnindex.date) ? vnindex.date : [];
  if (dates.length === 0) {
    throw Object.assign(new Error('Không xác định được phiên giao dịch: thiếu dữ liệu VNINDEX.'), {
      code: 'no_session',
      message: 'Không xác định được phiên giao dịch: thiếu dữ liệu VNINDEX.',
    });
  }
  const date = dates[dates.length - 1];
  const closed = isClosedAt(date, nowMs);
  return { date, closed, key: date + (closed ? '' : '~p') };
}
