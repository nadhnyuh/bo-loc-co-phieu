// Nhac sao luu: chi nhac khi du muc, chua dong bo, chua hoan va ban cu qua 30 ngay.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BACKUP_KEY, readBackup, backupDue, exported, snoozed } from '../../src/dash/backup.js';

const D = 864e5;
const NOW = Date.parse('2026-12-24T05:00:00Z');
const none = { at: null, snooze: null };
const due = (o = {}) => backupDue({ entries: 3, syncOn: false, state: none, now: NOW, ...o });

test('readBackup: chu hong hoac sai kieu thi la null', () => {
  assert.equal(BACKUP_KEY, 'bo-loc:backup:v1');
  for (const x of [null, undefined, '', '{', 'null', '7', '"a"', '[]', '{"at":"1","snooze":true}', '{"at":-5,"snooze":0}', '{"at":1e999}']) {
    assert.deepEqual(readBackup(x), none, String(x));
  }
  assert.deepEqual(readBackup('{"at":5,"snooze":null,"la":1}'), { at: 5, snooze: null });
  assert.deepEqual(readBackup(JSON.stringify(snoozed(exported(NOW), NOW))), { at: NOW, snooze: NOW + 14 * D });
});

test('backupDue: du 3 muc, khong dong bo, chua sao luu', () => {
  assert.deepEqual(due(), { kind: 'never' });
  assert.equal(due({ entries: 2 }), null);
  assert.equal(due({ syncOn: true }), null);
});

test('backupDue: dung 30 ngay chua nhac, hon thi nhac', () => {
  const at = (ago) => due({ state: { at: NOW - ago, snooze: null } });
  assert.equal(at(0), null);
  assert.equal(at(30 * D), null);
  assert.deepEqual(at(30 * D + 1), { kind: 'old', days: 30 });
  assert.deepEqual(at(41.5 * D), { kind: 'old', days: 41 });
});

test('backupDue: De sau 14 ngay; gio tuong lai khong lam im mai', () => {
  const later = snoozed(none, NOW);
  assert.equal(due({ state: later }), null);
  assert.equal(due({ state: later, now: NOW + 14 * D - 1 }), null);
  assert.deepEqual(due({ state: later, now: NOW + 14 * D }), { kind: 'never' });
  assert.deepEqual(due({ state: { at: null, snooze: NOW + 400 * D } }), { kind: 'never' });
  assert.deepEqual(due({ state: { at: NOW + 400 * D, snooze: null } }), { kind: 'never' });
  assert.equal(due({ state: { at: NOW + 3600e3, snooze: null } }), null);
});
