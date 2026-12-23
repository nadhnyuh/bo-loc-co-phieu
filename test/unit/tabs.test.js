import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseRoute, placeName, routeHash, TABS } from '../../src/ui/tabs.js';

test('parseRoute: tab, tham so, dia chi la hoac hong ve tab Loc', () => {
  assert.deepEqual(parseRoute('#ma/FPT'), { tab: 'ma', arg: 'FPT' });
  assert.deepEqual(parseRoute('#theo-doi'), { tab: 'theo-doi', arg: null });
  for (const bad of ['', null, undefined, '#', '#la', '#constructor', '#__proto__/x']) assert.deepEqual(parseRoute(bad), { tab: 'loc', arg: null }, String(bad));
  assert.deepEqual(parseRoute('#ma/%E0%A4%A'), { tab: 'ma', arg: null });
});

test('routeHash <-> parseRoute', () => {
  for (const tab of TABS) for (const arg of [null, 'FPT', 'a/b ă']) assert.deepEqual(parseRoute(routeHash(tab, arg)), { tab, arg });
});

test('placeName: nut quay lai goi dung ten tab, hoac ma truoc do', () => {
  assert.deepEqual(['#loc', '#theo-doi', '#danh-muc', '#nganh', '#ma/fpt', '#ma', ''].map(placeName), ['Lọc', 'Theo dõi', 'Danh mục', 'Ngành', 'FPT', 'Quay lại', 'Lọc']);
});
