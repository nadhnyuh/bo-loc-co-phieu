// Xoa nhanh dieu kien: xoa tat ca, xoa cac dieu kien dang tat, xoa ca nhom.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { removeConds } from '../../src/ui/view.js';

const t = (type, id, on = true) => ({ id, on, type });
const f = (metric, id, on = true) => ({ id, on, type: 'fund', metric, min: 1, max: null });
const list = () => [t('priceMa', 'a'), f('pe', 'b', false), f('pb', 'c'), t('rsiRange', 'd', false), t('vnindexMa', 'e')];
const ids = (l) => l.map((c) => c.id);

test('xoa tat ca tra ve danh sach rong', () => {
  assert.deepEqual(removeConds(list(), { mode: 'all' }), []);
});

test('xoa dang tat chi giu dieu kien dang bat, giu nguyen thu tu va doi tuong', () => {
  const src = list();
  const out = removeConds(src, { mode: 'off' });
  assert.deepEqual(ids(out), ['a', 'c', 'e']);
  assert.equal(out[0], src[0]);
});

test('xoa nhom chi xoa the trong nhom do', () => {
  assert.deepEqual(ids(removeConds(list(), { mode: 'group', group: 'Cơ bản · Định giá' })), ['a', 'd', 'e']);
  assert.deepEqual(ids(removeConds(list(), { mode: 'group', group: 'Kỹ thuật' })), ['b', 'c', 'e']);
});

test('che do la hoac nhom khong co: khong doi gi, khong sua mang goc', () => {
  const src = list();
  assert.deepEqual(ids(removeConds(src, { mode: 'group', group: 'Không có' })), ids(src));
  assert.deepEqual(ids(removeConds(src, { mode: 'x' })), ids(src));
  removeConds(src, { mode: 'all' });
  assert.equal(src.length, 5);
});
