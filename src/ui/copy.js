// User-facing copy for the loader statuses and the freshness notes. Pure, unit tested.
import { fmtDate, fmtTimeIct } from '../shared/format.js';
import { freshnessOf } from '../data/session.js';

export const ACTIONS_URL = 'https://github.com/nadhnyuh/bo-loc-co-phieu/actions';
export const FUND_STALE_DAYS = 9;
const DAY_MS = 86400000;

export const statusCopy = (status) => ({
  updating: 'Dữ liệu đang cập nhật, thử lại sau ít phút. Đang hiển thị dữ liệu đã lưu trước đó.',
  offline: 'Không tải được dữ liệu mới (mất mạng hoặc GitHub không phản hồi). Đang dùng dữ liệu đã lưu trên máy.',
  empty: 'Chưa có gói dữ liệu — chờ lượt quét đầu tiên chạy xong trên GitHub Actions.',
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

// Yellow banner: the package is more than one working day behind (or the open session was never finalised).
export function isStale(manifest, nowMs) {
  if (!manifest?.session) return false;
  return freshnessOf({ date: manifest.session, closed: manifest.closed !== false }, nowMs, manifest.scannedAt).stale;
}

// Note when the fundamentals are older than 9 days (or missing); null when fine.
export function fundNote(manifest, nowMs) {
  if (!manifest) return null;
  if (!Number.isFinite(manifest.fundAt)) return 'Chưa có chỉ số cơ bản — sẽ có sau lượt quét chủ nhật.';
  if (nowMs - manifest.fundAt <= FUND_STALE_DAYS * DAY_MS) return null;
  return `Chỉ số cơ bản cập nhật lần cuối ${fmtDate(ictDate(manifest.fundAt))}, đã hơn ${FUND_STALE_DAYS} ngày.`;
}
