import test from 'node:test';
import assert from 'node:assert/strict';
import { tabAlerts } from '../../src/dash/alerts.js';
import { emptyPersonal, toggleWatch, updateWatch, restoreWatch } from '../../src/ui/personal.js';

const quotes = new Map([['AAA', { t: 'AAA', price: 100, chg: 1 }], ['BBB', { t: 'BBB', price: 50, chg: 1 }]]);

test('số trên tab: đếm mã chạm mức báo và mã chạm cắt lỗ hoặc mục tiêu, mỗi mã một lần', () => {
  let p = emptyPersonal();
  assert.deepEqual(tabAlerts(p, quotes), { 'theo-doi': 0, 'danh-muc': 0 });
  for (const t of ['AAA', 'BBB', 'CCC']) p = toggleWatch(p, t);
  p = updateWatch(p, 'AAA', { above: 100 });
  p = updateWatch(p, 'BBB', { below: 49 });
  p = updateWatch(p, 'CCC', { above: 1 }); // không có giá
  const lot = (id, t, stop, target) => ({ id, t, qty: 100, cost: 90, date: '2026-01-05', stop, target });
  p.positions = [lot('1', 'AAA', null, 99), lot('2', 'AAA', 101, null), lot('3', 'BBB', 40, 60), lot('4', 'CCC', 1, 1)];
  assert.deepEqual(tabAlerts(p, quotes), { 'theo-doi': 1, 'danh-muc': 1 });
  assert.deepEqual(tabAlerts(p, new Map()), { 'theo-doi': 0, 'danh-muc': 0 });
});

test('hoàn tác bỏ theo dõi: trả đúng chỗ cũ, đủ ghi chú và mức báo; đã theo dõi lại thì giữ nguyên', () => {
  let p = emptyPersonal();
  for (const t of ['AAA', 'BBB', 'CCC']) p = toggleWatch(p, t);
  p = updateWatch(p, 'BBB', { note: 'ghi', above: 60 });
  const entry = p.watch[1];
  const gone = toggleWatch(p, 'BBB');
  assert.deepEqual(restoreWatch(gone, entry, 1).watch, p.watch);
  assert.equal(restoreWatch(p, entry, 1), p);
});
