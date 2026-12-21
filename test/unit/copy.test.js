import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STALE_TEXT, statusCopy, freshnessLabel, isStale, fundNote, ACTIONS_URL } from '../../src/ui/copy.js';

const ict = (y, mo, d, hh, mm) => Date.UTC(y, mo - 1, d, hh - 7, mm); // an ICT wall-clock time as epoch ms

test('freshnessLabel: session date and ICT update time, vi-VN', () => {
  const m = { session: '2026-12-16', closed: true, scannedAt: ict(2026, 12, 16, 16, 12) };
  assert.equal(freshnessLabel(m), 'Dữ liệu phiên 16/12/2026 · cập nhật 16:12');
  assert.match(freshnessLabel({ ...m, closed: false }), /chưa đóng cửa/);
  assert.equal(freshnessLabel(null), '');
});

test('isStale: not stale before 20:30 ICT the next trading day, stale after, weekends skipped', () => {
  const wed = { session: '2026-12-16', closed: true, scannedAt: ict(2026, 12, 16, 16, 12) };
  assert.equal(isStale(wed, ict(2026, 12, 16, 20, 0)), false);
  assert.equal(isStale(wed, ict(2026, 12, 17, 10, 0)), false); // next trading day, morning: yesterday's package is current
  assert.equal(isStale(wed, ict(2026, 12, 17, 15, 0)), false);
  assert.equal(isStale(wed, ict(2026, 12, 17, 20, 29)), false);
  assert.equal(isStale(wed, ict(2026, 12, 17, 21, 0)), true); // the 17th should be packaged by now
  const fri = { session: '2026-12-18', closed: true, scannedAt: ict(2026, 12, 18, 16, 0) };
  assert.equal(isStale(fri, ict(2026, 12, 21, 10, 0)), false); // Monday morning, Friday's package
  assert.equal(isStale(fri, ict(2026, 12, 20, 10, 0)), false); // Sunday
  assert.equal(isStale(fri, ict(2026, 12, 21, 21, 0)), true);
  assert.equal(isStale(wed, ict(2026, 12, 21, 10, 0)), true); // Monday with Wednesday's package: Friday is missing
  assert.equal(isStale(null, Date.now()), false);
});

test('isStale: an open session that was never finalised', () => {
  const open = { session: '2026-12-16', closed: false, scannedAt: ict(2026, 12, 16, 11, 0) };
  assert.equal(isStale(open, ict(2026, 12, 16, 15, 30)), false); // the 15:47 scan is about to finalise it
  assert.equal(isStale(open, ict(2026, 12, 16, 21, 0)), true);
  assert.equal(isStale(open, ict(2026, 12, 17, 10, 0)), true);
});

test('fundNote: silent within 9 days, a note beyond, a different one when missing', () => {
  const now = ict(2026, 12, 16, 12, 0);
  assert.equal(fundNote({ fundAt: now - 8 * 86400000 }, now), null);
  assert.match(fundNote({ fundAt: ict(2026, 12, 1, 9, 0) }, now), /01\/12\/2026/);
  assert.match(fundNote({}, now), /Chưa có chỉ số cơ bản/);
  assert.equal(fundNote(null, now), null);
});

test('statusCopy and the Actions link', () => {
  assert.match(statusCopy('updating'), /đang cập nhật, thử lại sau ít phút/);
  assert.doesNotMatch(statusCopy('updating', false), /hiển thị dữ liệu đã lưu/);
  assert.match(statusCopy('offline', false), /chưa có bản dữ liệu đã lưu/);
  assert.equal(statusCopy('offline_first'), 'Không tải được dữ liệu — kiểm tra mạng rồi thử lại');
  assert.equal(statusCopy('ok'), null);
  assert.equal(ACTIONS_URL, 'https://github.com/nadhnyuh/bo-loc-co-phieu/actions');
});

test('stale banner uses the spec wording', () => {
  assert.equal(STALE_TEXT, 'Dữ liệu chưa được cập nhật — có thể GitHub đã dừng lịch chạy hoặc mất kết nối TCBS');
});

test('isStale: a holiday check that confirmed the same session clears the banner, but only for that session', () => {
  const wed = { session: '2026-12-16', closed: true };
  assert.equal(isStale(wed, ict(2026, 12, 17, 21, 0)), true); // no mark: looks stale
  const checked = { ...wed, checkedAt: ict(2026, 12, 17, 15, 47), checkedSession: '2026-12-16' }; // Thursday holiday
  assert.equal(isStale(checked, ict(2026, 12, 17, 21, 0)), false);
  assert.equal(isStale(checked, ict(2026, 12, 18, 10, 0)), false); // next morning still current
  assert.equal(isStale(checked, ict(2026, 12, 18, 21, 0)), true); // the 18th is missing and unchecked
  assert.equal(isStale({ ...checked, checkedSession: '2026-12-15' }, ict(2026, 12, 17, 21, 0)), true);
  const early = { ...wed, checkedAt: ict(2026, 12, 16, 15, 47), checkedSession: '2026-12-16' }; // checked the day before
  assert.equal(isStale(early, ict(2026, 12, 17, 21, 0)), true);
});
