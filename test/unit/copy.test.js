import { test } from 'node:test';
import assert from 'node:assert/strict';
import { statusCopy, freshnessLabel, isStale, fundNote, ACTIONS_URL } from '../../src/ui/copy.js';

const ict = (y, mo, d, hh, mm) => Date.UTC(y, mo - 1, d, hh - 7, mm); // an ICT wall-clock time as epoch ms

test('freshnessLabel: session date and ICT update time, vi-VN', () => {
  const m = { session: '2026-12-16', closed: true, scannedAt: ict(2026, 12, 16, 16, 12) };
  assert.equal(freshnessLabel(m), 'Dữ liệu phiên 16/12/2026 · cập nhật 16:12');
  assert.match(freshnessLabel({ ...m, closed: false }), /chưa đóng cửa/);
  assert.equal(freshnessLabel(null), '');
});

test('isStale: current after close, stale a working day later, not stale across a weekend', () => {
  const m = { session: '2026-12-16', closed: true, scannedAt: ict(2026, 12, 16, 16, 12) }; // Wednesday
  assert.equal(isStale(m, ict(2026, 12, 16, 20, 0)), false);
  assert.equal(isStale(m, ict(2026, 12, 17, 8, 0)), false); // Thursday before the open: still the latest session
  assert.equal(isStale(m, ict(2026, 12, 17, 12, 0)), true);
  assert.equal(isStale({ session: '2026-12-18', closed: true, scannedAt: ict(2026, 12, 18, 16, 0) }, ict(2026, 12, 20, 10, 0)), false); // Fri data on Sunday
  assert.equal(isStale(null, Date.now()), false);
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
  assert.equal(statusCopy('ok'), null);
  assert.equal(ACTIONS_URL, 'https://github.com/nadhnyuh/bo-loc-co-phieu/actions');
});
