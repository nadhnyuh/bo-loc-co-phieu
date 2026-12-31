// Ke hoach cho moi luot chay (spec 7.1). Ham thuan: khong I/O, thoi gian do nowMs truyen vao.
// Gio cron tinh theo UTC: 7 7 = 14:07 VN (dat som vi GitHub hay tre, scan.yml cho toi 15:05 moi quet), 7 12 = 19:07 VN,
// 5 0 = 07:05 VN thu 3-7 (cho toi 07:45 VN): cap nhat khoi ngoai toan thi truong + bu ma thieu.
export const CRON_MAIN = '7 7 * * 1-5';
const MAIN_START = '5 8'; // 15:05 VN: gio quet that cua luot chinh, moc de tinh tre
export const CRON_BACKUP = '7 12 * * 1-5';
export const CRON_FOREIGN = '5 0 * * 2-6';
const FOREIGN_START = '45 0'; // 07:45 VN: gio quet that cua luot sang khoi ngoai
export const CRON_FUND = '23 2 * * 6';
export const CRON_FUND_BACKUP = '23 2 * * 0';

const MIN_MS = 60000;
const DAY_MS = 86400000;
export const LATE_AFTER_MS = 30 * MIN_MS;
export const FUND_STALE_MS = 6 * DAY_MS;
export const COMPLETE_RATIO = 0.98;

const plan = (reason, o = {}) => ({
  renewOnly: false, doDaily: false, doFund: false, doForeign: false, catchUp: false, late: false, reason, ...o,
});

// Gio bat dau theo lich (ms) cua cron trong ngay UTC cua nowMs; null neu cron khong co gio co dinh.
function scheduledMs(cron, nowMs) {
  const c = String(cron || '').trim();
  const [min, hour] = (c === CRON_MAIN ? MAIN_START : c === CRON_FOREIGN ? FOREIGN_START : c).split(/\s+/);
  if (!/^\d+$/.test(min ?? '') || !/^\d+$/.test(hour ?? '')) return null;
  const day = Math.floor(nowMs / DAY_MS) * DAY_MS;
  return day + Number(hour) * 3600000 + Number(min) * MIN_MS;
}

// closed = false: goi quet giua phien (chay tay), nen ngay chua chot. fresh = so ma co nen cua dung phien nay (goi cu chua co thi bo qua):
// thieu nhieu thi luot bu hoi lai cac ma do, vi nen co the chi ve tre.
const isComplete = (m, today) => Boolean(m) && m.session === today && m.closed !== false
  && Number(m.universe) > 0 && Number(m.loaded) / Number(m.universe) >= COMPLETE_RATIO
  && (!Number.isFinite(m.fresh) || m.fresh / Number(m.universe) >= COMPLETE_RATIO)
  && (!(Number.isFinite(m.fgnOk) && Number.isFinite(m.fgnTotal) && m.fgnTotal > 0) || m.fgnOk / Number(m.fgnTotal) >= COMPLETE_RATIO)
  && (!(Number.isFinite(m.fgnFresh) && Number.isFinite(m.fgnTotal) && m.fgnTotal > 0) || m.fgnFresh / Number(m.fgnTotal) >= COMPLETE_RATIO);

// event: 'schedule' | 'workflow_dispatch'; cron: chuoi cron cua lich (khi event=schedule);
// mode: daily | foreign | fund | all (khi dispatch); manifest: manifest nhanh data hoac null;
// sessionIso: ngay phien VN-Index moi nhat (null neu chua biet); today: ngay VN hom nay (YYYY-MM-DD).
export function planRun({ event, cron, mode, nowMs, manifest = null, sessionIso = null, today }) {
  if (event === 'workflow_dispatch') {
    if (mode === 'daily') return plan('dispatch_daily', { doDaily: true });
    if (mode === 'foreign') return plan('dispatch_foreign', { doForeign: true });
    if (mode === 'fund') return plan('dispatch_fund', { doFund: true });
    if (mode === 'all') return plan('dispatch_all', { doDaily: true, doFund: true });
    return plan('unknown_mode', { renewOnly: true });
  }
  if (event !== 'schedule') return plan('unknown_event', { renewOnly: true });

  const at = scheduledMs(cron, nowMs);
  const late = at !== null && nowMs - at > LATE_AFTER_MS;
  const c = String(cron || '').trim();

  if (c === CRON_MAIN || c === CRON_BACKUP) {
    if (sessionIso && sessionIso !== today) return plan('holiday', { renewOnly: true, late });
    if (c === CRON_MAIN) return plan('main', { doDaily: true, late });
    if (isComplete(manifest, today)) {
      return plan('backup_already_done', { renewOnly: true, late });
    }
    return plan('backup_catch_up', { doDaily: true, catchUp: true, late });
  }
  if (c === CRON_FOREIGN) return plan('foreign_morning', { doForeign: true, late });
  if (c === CRON_FUND) return plan('fund', { doFund: true, late });
  if (c === CRON_FUND_BACKUP) {
    const fundAt = Number(manifest?.fundAt);
    const stale = !Number.isFinite(fundAt) || fundAt <= 0 || nowMs - fundAt > FUND_STALE_MS;
    // Co ban con moi (quet thu 7 da xong): chi gia han ma, khong quet them.
    return stale ? plan('fund_backup_stale', { doFund: true, late }) : plan('fund_backup_fresh', { renewOnly: true, late });
  }
  return plan('unknown_cron', { renewOnly: true, late });
}
