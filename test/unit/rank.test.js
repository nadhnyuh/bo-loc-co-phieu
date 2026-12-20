import test from 'node:test';
import assert from 'node:assert/strict';
import { rankReturns, rankFromReturns } from '../../src/screener/rank.js';

// n = 2: needs 3 closes; return = last / close[last-2] - 1.
const st = (t, closes) => ({ t, d: { close: closes } });
const ret = (r) => [100, 100, 100 * (1 + r)];

test('three stocks -> ranks 1, 50, 99', () => {
  const m = rankReturns([st('A', ret(-0.1)), st('B', ret(0)), st('C', ret(0.1))], 2);
  assert.equal(m.get('A'), 1);
  assert.equal(m.get('B'), 50);
  assert.equal(m.get('C'), 99);
});

test('equal returns share a rank', () => {
  const m = rankReturns([st('A', ret(-0.1)), st('B', ret(0.05)), st('C', ret(0.05))], 2);
  assert.equal(m.get('B'), 75);
  assert.equal(m.get('C'), 75);
  assert.equal(m.get('A'), 1);
});

test('only one stock with enough bars -> empty map', () => {
  const m = rankReturns([st('A', ret(0.1)), st('B', [100, 110])], 2);
  assert.equal(m.size, 0);
});

test('stock one bar short is skipped and not counted in N', () => {
  const m = rankReturns([st('A', ret(-0.1)), st('B', ret(0.1)), st('S', [100, 130])], 2);
  assert.equal(m.has('S'), false);
  assert.equal(m.get('A'), 1);
  assert.equal(m.get('B'), 99);
});

test('bad bar at last-n drops the stock; missing d is skipped', () => {
  const m = rankReturns([
    st('A', ret(-0.1)), st('B', ret(0.1)),
    st('X', [NaN, 100, 120]), st('Z', [0, 100, 120]), { t: 'N', d: null },
  ], 2);
  assert.deepEqual([...m.keys()].sort(), ['A', 'B']);
});

test('rankFromReturns is the shared core', () => {
  const m = rankFromReturns([['A', -1], ['B', 0], ['C', 1]]);
  assert.deepEqual([m.get('A'), m.get('B'), m.get('C')], [1, 50, 99]);
  assert.equal(rankFromReturns([['A', 1]]).size, 0);
});
