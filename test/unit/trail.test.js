import test from 'node:test';
import assert from 'node:assert/strict';
import { around, addRecent, readRecent, MAX_RECENT } from '../../src/dash/trail.js';

test('around: position and neighbours, none past the ends', () => {
  assert.deepEqual(around(['AAA', 'BBB', 'CCC'], 'BBB'), { pos: 2, total: 3, prev: 'AAA', next: 'CCC' });
  assert.deepEqual(around(['AAA', 'BBB'], 'AAA'), { pos: 1, total: 2, prev: null, next: 'BBB' });
  assert.deepEqual(around(['AAA', 'BBB'], 'BBB'), { pos: 2, total: 2, prev: 'AAA', next: null });
});

test('around: nothing to step through', () => {
  assert.equal(around(['AAA'], 'AAA'), null);
  assert.equal(around(['AAA', 'BBB'], 'XXX'), null);
  assert.equal(around(null, 'AAA'), null);
  assert.equal(around(undefined, 'AAA'), null);
});

test('addRecent: newest first, no doubles, capped', () => {
  assert.deepEqual(addRecent(['AAA', 'BBB'], 'BBB'), ['BBB', 'AAA']);
  let list = [];
  for (let i = 0; i < 20; i++) list = addRecent(list, `T${i}`);
  assert.equal(list.length, MAX_RECENT);
  assert.equal(list[0], 'T19');
});

test('readRecent: bad storage reads as empty, bad entries are dropped', () => {
  for (const bad of [null, '', '{', '{}', '"AAA"', '5']) assert.deepEqual(readRecent(bad), []);
  assert.deepEqual(readRecent('["AAA",5,"<b>","AAA","bbb","VN30"]'), ['AAA', 'VN30']);
  assert.equal(readRecent(JSON.stringify(Array.from({ length: 30 }, (_, i) => `T${i}`))).length, MAX_RECENT);
});
