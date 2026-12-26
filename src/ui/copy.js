// User-facing copy for the loader statuses and the freshness notes. Pure, unit tested.
import { fmtDate, fmtTimeIct } from '../shared/format.js';

export const ACTIONS_URL = 'https://github.com/nadhnyuh/bo-loc-co-phieu/actions';
export const FUND_STALE_DAYS = 9;
const DAY_MS = 86400000;

// hasData: whether a saved copy is on screen (the wording must not claim data that is not there).
export const statusCopy = (status, hasData = true) => (hasData ? {
  updating: 'Dữ liệu đang cập nhật, thử lại sau ít phút. Đang hiển thị dữ liệu đã lưu trước đó.',
  offline: 'Không tải được dữ liệu mới (mất mạng hoặc GitHub không phản hồi). Đang dùng dữ liệu đã lưu trên máy.',
  hash_mismatch: 'File dữ liệu tải về không khớp mã kiểm (SHA-256). Đang hiển thị dữ liệu đã lưu trước đó.',
} : {
  updating: 'Dữ liệu đang cập nhật, thử lại sau ít phút. Máy này chưa có bản dữ liệu đã lưu.',
  offline: 'Không tải được dữ liệu mới và máy này chưa có bản dữ liệu đã lưu — thử lại sau.',
  hash_mismatch: 'File dữ liệu tải về không khớp mã kiểm (SHA-256). Thử tải lại sau ít phút.',
})[status] ?? ({
  empty: 'Chưa có gói dữ liệu — chờ lượt quét đầu tiên chạy xong trên GitHub Actions.',
  offline_first: 'Không tải được dữ liệu — kiểm tra mạng rồi thử lại',
  locked: 'Mật khẩu dữ liệu đã đổi hoặc chưa nhập — nhập lại mật khẩu để mở khoá.',
}[status] ?? null);

const ictDate = (ms) => new Date(ms + 7 * 3600 * 1000).toISOString().slice(0, 10);

// "Dữ liệu phiên 16/12/2026 · cập nhật 16:12"
export function freshnessLabel(manifest) {
  if (!manifest?.session) return '';
  let t = `Dữ liệu phiên ${fmtDate(manifest.session)}`;
  if (Number.isFinite(manifest.scannedAt)) t += ` · cập nhật ${fmtTimeIct(manifest.scannedAt)}`;
  if (manifest.closed === false) t += ' · phiên chưa đóng cửa, tạm tính';
  return t;
}

// The scans run at 15:05 ICT with a 19:07 catch-up; by 20:30 the day's session should be packaged.
const CUTOFF_MIN = 20 * 60 + 30;
const ICT = 7 * 3600 * 1000;
const isWeekday = (ms) => { const d = new Date(ms).getUTCDay(); return d >= 1 && d <= 5; };

// Latest working day (YYYY-MM-DD) whose session should already be in the package at nowMs. Holidays are unknown.
export function expectedSession(nowMs) {
  const ict = new Date(nowMs + ICT);
  let ms = Date.UTC(ict.getUTCFullYear(), ict.getUTCMonth(), ict.getUTCDate());
  if (ict.getUTCHours() * 60 + ict.getUTCMinutes() < CUTOFF_MIN) ms -= DAY_MS;
  while (!isWeekday(ms)) ms -= DAY_MS;
  return new Date(ms).toISOString().slice(0, 10);
}

// Yellow banner: the package lacks the session that should be there, or an open session was never finalised.
export function isStale(manifest, nowMs) {
  if (!manifest?.session) return false;
  const expected = expectedSession(nowMs);
  if (manifest.session < expected) {
    // A holiday run (15:05 / 19:07 ICT, after the close) recorded that TCBS had no newer session than ours:
    // good if that check was made on or after the day whose session is expected now.
    const confirmed = Number.isFinite(manifest.checkedAt) && manifest.checkedSession === manifest.session
      && new Date(manifest.checkedAt + ICT).toISOString().slice(0, 10) >= expected;
    return !confirmed;
  }
  if (manifest.closed === false) {
    const ict = new Date(nowMs + ICT);
    const today = ict.toISOString().slice(0, 10);
    return manifest.session < today || ict.getUTCHours() * 60 + ict.getUTCMinutes() >= CUTOFF_MIN;
  }
  return false;
}

export const STALE_TEXT = 'Dữ liệu chưa được cập nhật — có thể GitHub đã dừng lịch chạy hoặc mất kết nối TCBS';

// Note when the fundamentals are older than 9 days (or missing); null when fine.
export function fundNote(manifest, nowMs) {
  if (!manifest) return null;
  if (!Number.isFinite(manifest.fundAt)) return 'Chưa có chỉ số cơ bản — sẽ có sau lượt quét chủ nhật.';
  if (nowMs - manifest.fundAt <= FUND_STALE_DAYS * DAY_MS) return null;
  return `Chỉ số cơ bản cập nhật lần cuối ${fmtDate(ictDate(manifest.fundAt))}, đã hơn ${FUND_STALE_DAYS} ngày.`;
}
