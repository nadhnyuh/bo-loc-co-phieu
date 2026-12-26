import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planRun } from '../../scanner/schedule.mjs';

const DAY = 86400000;
const MAIN = '7 7 * * 1-5';
const BACKUP = '7 12 * * 1-5';
const at = (iso, h, m) => Date.parse(`${iso}T00:00:00Z`) + (h * 60 + m) * 60000;
const TODAY = '2026-12-16'; // thu tu
const full = { session: TODAY, universe: 450, loaded: 450, closed: true };

test('chinh: phien = hom nay -> doDaily, dung gio', () => {
  const p = planRun({ event: 'schedule', cron: MAIN, nowMs: at(TODAY, 8, 6), manifest: null, sessionIso: TODAY, today: TODAY });
  assert.equal(p.doDaily, true);
  assert.equal(p.renewOnly, false);
  assert.equal(p.catchUp, false);
  assert.equal(p.late, false);
});

test('late: luot chinh tinh tu 15:05 VN (gio quet that), khong tu gio cron dat som', () => {
  const base = { event: 'schedule', cron: MAIN, manifest: null, sessionIso: TODAY, today: TODAY };
  assert.equal(planRun({ ...base, nowMs: at(TODAY, 8, 35) }).late, false);
  assert.equal(planRun({ ...base, nowMs: at(TODAY, 8, 36) }).late, true);
});

test('bu: phien du -> chi gia han', () => {
  const p = planRun({ event: 'schedule', cron: BACKUP, nowMs: at(TODAY, 12, 9), manifest: full, sessionIso: TODAY, today: TODAY });
  assert.deepEqual([p.renewOnly, p.doDaily, p.doFund, p.catchUp], [true, false, false, false]);
});

test('bu: manifest cu con telegramSentFor -> khong anh huong ke hoach', () => {
  const m = { session: TODAY, universe: 450, loaded: 450, telegramSentFor: '2026-12-15' };
  const p = planRun({ event: 'schedule', cron: BACKUP, nowMs: at(TODAY, 12, 9), manifest: m, sessionIso: TODAY, today: TODAY });
  assert.equal(p.reason, 'backup_already_done');
});

test('bu: goi du nhung quet giua phien (closed = false) -> quet bu', () => {
  const m = { ...full, closed: false };
  const p = planRun({ event: 'schedule', cron: BACKUP, nowMs: at(TODAY, 12, 9), manifest: m, sessionIso: TODAY, today: TODAY });
  assert.equal(p.doDaily, true);
  assert.equal(p.catchUp, true);
});

test('bu: loaded/universe < 0.98 -> doDaily + catchUp; dung 0.98 thi coi la du', () => {
  const base = { event: 'schedule', cron: BACKUP, nowMs: at(TODAY, 12, 9), sessionIso: TODAY, today: TODAY };
  const low = planRun({ ...base, manifest: { ...full, loaded: 440 } });
  assert.equal(low.doDaily, true);
  assert.equal(low.catchUp, true);
  const edge = planRun({ ...base, manifest: { ...full, universe: 500, loaded: 490 } });
  assert.equal(edge.renewOnly, true);
});

test('bu: du ma nhung nhieu ma chua co nen cua phien nay (fresh) -> quet bu; goi cu khong co fresh thi nhu truoc', () => {
  const base = { event: 'schedule', cron: BACKUP, nowMs: at(TODAY, 12, 9), sessionIso: TODAY, today: TODAY };
  assert.equal(planRun({ ...base, manifest: { ...full, fresh: 440 } }).catchUp, true);
  assert.equal(planRun({ ...base, manifest: { ...full, fresh: 441 } }).renewOnly, true);
  assert.equal(planRun({ ...base, manifest: full }).renewOnly, true);
});

test('bu: nen du nhung khoi ngoai theo ma thieu (< 98%) -> quet bu; du 98% hoac goi cu khong co fgnOk -> chi gia han', () => {
  const base = { event: 'schedule', cron: BACKUP, nowMs: at(TODAY, 12, 9), sessionIso: TODAY, today: TODAY };
  assert.equal(planRun({ ...base, manifest: { ...full, fgnOk: 101, fgnTotal: 398 } }).catchUp, true);
  assert.equal(planRun({ ...base, manifest: { ...full, fgnOk: 0, fgnTotal: 398 } }).catchUp, true);
  assert.equal(planRun({ ...base, manifest: { ...full, fgnOk: 441, fgnTotal: 450 } }).renewOnly, true);
  assert.equal(planRun({ ...base, manifest: full }).renewOnly, true);
});

test('bu: manifest cua phien cu hoac thieu -> quet bu', () => {
  const base = { event: 'schedule', cron: BACKUP, nowMs: at(TODAY, 12, 9), sessionIso: TODAY, today: TODAY };
  assert.equal(planRun({ ...base, manifest: { ...full, session: '2026-12-15' } }).catchUp, true);
  assert.equal(planRun({ ...base, manifest: null }).catchUp, true);
});

test('ngay le: phien moi nhat khac hom nay -> renewOnly o ca luot chinh va bu', () => {
  for (const cron of [MAIN, BACKUP]) {
    const p = planRun({ event: 'schedule', cron, nowMs: at(TODAY, 9, 0), manifest: full, sessionIso: '2026-12-15', today: TODAY });
    assert.equal(p.renewOnly, true);
    assert.equal(p.doDaily, false);
    assert.equal(p.reason, 'holiday');
  }
});

test('thu bay -> doFund', () => {
  const p = planRun({ event: 'schedule', cron: '23 2 * * 6', nowMs: at('2026-12-19', 2, 30), manifest: full, today: '2026-12-19' });
  assert.deepEqual([p.doFund, p.doDaily, p.renewOnly], [true, false, false]);
});

test('chu nhat: fundAt 3 ngay truoc -> chi gia han ma; 7 ngay truoc hoac thieu -> doFund', () => {
  const now = at('2026-12-20', 2, 30);
  const base = { event: 'schedule', cron: '23 2 * * 0', nowMs: now, today: '2026-12-20' };
  const fresh = planRun({ ...base, manifest: { fundAt: now - 3 * DAY } });
  assert.deepEqual([fresh.doFund, fresh.renewOnly, fresh.reason], [false, true, 'fund_backup_fresh']);
  assert.equal('doMeasure' in fresh, false);
  const old = planRun({ ...base, manifest: { fundAt: now - 7 * DAY } });
  assert.deepEqual([old.doFund, old.renewOnly], [true, false]);
  const none = planRun({ ...base, manifest: null });
  assert.deepEqual([none.doFund, none.renewOnly], [true, false]);
});

test('workflow_dispatch theo mode', () => {
  const base = { event: 'workflow_dispatch', nowMs: at(TODAY, 3, 0), manifest: null, today: TODAY };
  const pick = (mode) => { const p = planRun({ ...base, mode }); return [p.doDaily, p.doFund, p.doForeign]; };
  assert.deepEqual(pick('daily'), [true, false, false]);
  assert.deepEqual(pick('foreign'), [false, false, true]);
  assert.deepEqual(pick('fund'), [false, true, false]);
  assert.deepEqual(pick('all'), [true, true, false]);
  assert.equal(planRun({ ...base, mode: 'x' }).renewOnly, true);
});

test('lich sang khoi ngoai 7h45: doForeign, tinh tre tu 07:45 VN, khong bi coi la ngay le khi phien moi nhat la hom qua', () => {
  const base = { event: 'schedule', cron: '5 0 * * 2-6', manifest: full, sessionIso: '2026-12-15', today: TODAY };
  const onTime = planRun({ ...base, nowMs: at(TODAY, 1, 15) }); // 08:15 VN = tre dung 30 phut -> chua late
  assert.deepEqual([onTime.doForeign, onTime.doDaily, onTime.doFund, onTime.renewOnly, onTime.late, onTime.reason], [true, false, false, false, false, 'foreign_morning']);
  const late = planRun({ ...base, nowMs: at(TODAY, 1, 16) }); // 08:16 VN -> late
  assert.equal(late.late, true);
  assert.equal(late.doForeign, true);
});

test('cron la hoac su kien la: chi gia han', () => {
  assert.equal(planRun({ event: 'schedule', cron: '0 0 * * *', nowMs: 0, today: TODAY }).renewOnly, true);
  assert.equal(planRun({ event: 'push', nowMs: 0, today: TODAY }).renewOnly, true);
});
