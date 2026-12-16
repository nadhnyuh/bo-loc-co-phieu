import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { toSeries } from '../../src/data/parse.js';
import { ictToday, ictMinutes, resolveSession } from '../../src/data/session.js';

const vn = toSeries(JSON.parse(readFileSync(new URL('../fixtures/candles-VNINDEX-D.json', import.meta.url), 'utf8')));
// ICT = UTC+7
const ict = (y, m, d, h, mi) => Date.UTC(y, m - 1, d, h - 7, mi);

test('ictToday and ictMinutes use UTC+7', () => {
  assert.equal(ictToday(Date.UTC(2026, 11, 14, 17, 30)), '2026-12-15');
  assert.equal(ictMinutes(Date.UTC(2026, 11, 15, 8, 0)), 900);
});

test('sessionKey changes after 15:00', () => {
  assert.equal(vn.date.at(-1), '2026-12-15');
  assert.deepEqual(resolveSession(vn, ict(2026, 12, 15, 14, 33)),
    { date: '2026-12-15', closed: false, key: '2026-12-15~p' });
  assert.deepEqual(resolveSession(vn, ict(2026, 12, 15, 15, 0)),
    { date: '2026-12-15', closed: true, key: '2026-12-15' });
  assert.equal(resolveSession(vn, ict(2026, 12, 16, 9, 0)).closed, true);
});

test('resolveSession on empty series throws no_session', () => {
  const empty = { date: [], open: [], high: [], low: [], close: [], volume: [] };
  assert.throws(() => resolveSession(empty, Date.now()), (e) => e.code === 'no_session' && typeof e.message === 'string' && e.message.length > 0);
  assert.throws(() => resolveSession(null, Date.now()), (e) => e.code === 'no_session');
});

import { lastSessionDate, freshnessOf } from '../../src/data/session.js';

test('lastSessionDate: weekday after 09:15 is today, otherwise the previous weekday', () => {
  assert.equal(lastSessionDate(ict(2026, 12, 15, 10, 0)), '2026-12-15'); // Tue
  assert.equal(lastSessionDate(ict(2026, 12, 15, 8, 0)), '2026-12-14');  // Tue before open -> Mon
  assert.equal(lastSessionDate(ict(2026, 12, 14, 8, 0)), '2026-12-11');  // Mon before open -> Fri
  assert.equal(lastSessionDate(ict(2026, 12, 12, 12, 0)), '2026-12-11'); // Sat -> Fri
  assert.equal(lastSessionDate(ict(2026, 12, 13, 12, 0)), '2026-12-11'); // Sun -> Fri
});

test('freshnessOf: current closed data is fresh, also over the weekend', () => {
  const closedTue = { date: '2026-12-15', closed: true, key: '2026-12-15' };
  assert.deepEqual(freshnessOf(closedTue, ict(2026, 12, 15, 16, 0)), { stale: false, reason: null });
  const closedFri = { date: '2026-12-11', closed: true, key: '2026-12-11' };
  assert.equal(freshnessOf(closedFri, ict(2026, 12, 13, 12, 0)).stale, false);
  assert.equal(freshnessOf(closedFri, ict(2026, 12, 14, 8, 0)).stale, false);
});

test('freshnessOf: an older session than the last one is stale', () => {
  const closedTue = { date: '2026-12-15', closed: true, key: '2026-12-15' };
  assert.deepEqual(freshnessOf(closedTue, ict(2026, 12, 16, 10, 0)), { stale: true, reason: 'old' });
});

test('freshnessOf: old date is not stale when the scan already ran after the last session began (holiday)', () => {
  const closedFri = { date: '2026-12-11', closed: true, key: '2026-12-11' };
  const scannedMon = ict(2026, 12, 14, 11, 0);
  assert.equal(freshnessOf(closedFri, ict(2026, 12, 14, 16, 0), scannedMon).stale, false);
  const scannedFri = ict(2026, 12, 11, 16, 0);
  assert.equal(freshnessOf(closedFri, ict(2026, 12, 14, 16, 0), scannedFri).stale, true);
});

test('freshnessOf: an open session is stale from 15:00 ICT', () => {
  const open = { date: '2026-12-15', closed: false, key: '2026-12-15~p' };
  assert.equal(freshnessOf(open, ict(2026, 12, 15, 14, 59)).stale, false);
  assert.deepEqual(freshnessOf(open, ict(2026, 12, 15, 15, 0)), { stale: true, reason: 'closed' });
  assert.equal(freshnessOf(null, Date.now()).stale, false);
});
