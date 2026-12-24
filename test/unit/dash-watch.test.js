import test from 'node:test';
import assert from 'node:assert/strict';
import { watchRows, parsePrice, parseTicker } from '../../src/dash/watch.js';

const w = (t, o = {}) => ({ t, note: '', above: null, below: null, addedAt: 1, ...o });
const quotes = new Map([
  ['AAA', { t: 'AAA', price: 10000, chgPct: 1, c20: -5, rsi: 40 }],
  ['BBB', { t: 'BBB', price: 20000, chgPct: -2, c20: 8, rsi: null }],
  ['CCC', { t: 'CCC', price: 30000, chgPct: 3, c20: null, rsi: 70 }],
]);
const order = (rows) => rows.map((r) => r.t).join();

test('sorts: ticker, numbers descending, nulls and missing last', () => {
  const list = [w('CCC'), w('ZZZ'), w('AAA'), w('BBB')];
  assert.equal(order(watchRows(list, quotes)), 'AAA,BBB,CCC,ZZZ');
  assert.equal(order(watchRows(list, quotes, { sort: 'chgPct' })), 'CCC,AAA,BBB,ZZZ');
  assert.equal(order(watchRows(list, quotes, { sort: 'c20' })), 'BBB,AAA,CCC,ZZZ');
  assert.equal(order(watchRows(list, quotes, { sort: 'rsi' })), 'CCC,AAA,BBB,ZZZ');
  assert.equal(order(list), 'CCC,ZZZ,AAA,BBB'); // input untouched
});

test('alerts: equal price hits, null never hits, hit rows first', () => {
  const rows = watchRows([w('AAA'), w('BBB', { above: 25000, below: 20000 }), w('CCC', { above: 30000 })], quotes, { sort: 'chgPct' });
  assert.equal(order(rows), 'CCC,BBB,AAA');
  assert.deepEqual(rows.map((r) => [r.hitAbove, r.hitBelow]), [[true, false], [false, true], [false, false]]);
});

test('missing quote: flagged, no hits', () => {
  const [r] = watchRows([w('ZZZ', { above: 1, below: 1e9, note: 'n' })], quotes);
  assert.deepEqual([r.missing, r.hitAbove, r.hitBelow, r.price, r.note], [true, false, false, null, 'n']);
});

test('price typing', () => {
  assert.equal(parsePrice('48.350'), 48350);
  assert.equal(parsePrice(' 48350 '), 48350);
  assert.equal(parsePrice('1.250.000'), 1250000);
  assert.equal(parsePrice(''), null);
  for (const bad of ['48,350', '48.35', '48,5', '-5', '0', 'abc', '1e5', '9'.repeat(400)]) assert.ok(Number.isNaN(parsePrice(bad)), bad);
});

test('ticker typing', () => {
  assert.equal(parseTicker(' fpt '), 'FPT');
  for (const bad of ['', 'A', '__proto__', 'CONSTRUCTOR', 'FP T']) assert.equal(parseTicker(bad), null, bad);
});

test('flip turns the order round; missing numbers stay last and alerts stay first', () => {
  const list = [w('CCC'), w('ZZZ'), w('AAA'), w('BBB')];
  assert.equal(order(watchRows(list, quotes, { flip: true })), 'ZZZ,CCC,BBB,AAA');
  assert.equal(order(watchRows(list, quotes, { sort: 'chgPct', flip: true })), 'BBB,AAA,CCC,ZZZ');
  assert.equal(order(watchRows(list, quotes, { sort: 'c20', flip: true })), 'AAA,BBB,CCC,ZZZ');
  assert.equal(order(watchRows([w('AAA'), w('CCC', { above: 1 })], quotes, { sort: 'chgPct', flip: true })), 'CCC,AAA');
});

test('near: closest level not reached yet, in % of the price', () => {
  const near = (o, t = 'AAA') => watchRows([w(t, o)], quotes)[0].near; // AAA trades at 10000
  assert.deepEqual(near({ above: 11000 }), { side: 'above', level: 11000, pct: 10 });
  assert.deepEqual(near({ below: 9500 }), { side: 'below', level: 9500, pct: 5 });
  assert.equal(near({ above: 11000, below: 9500 }).side, 'below');
  assert.equal(near({ above: 10200, below: 9500 }).side, 'above');
  assert.equal(near({}), null);
  assert.equal(near({ above: 1, below: 1 }, 'ZZZ'), null); // no quote
  assert.equal(watchRows([w('AAA', { above: 11000 })], new Map([['AAA', { t: 'AAA', price: null }]]))[0].near, null);
  for (const hit of [{ above: 10000 }, { below: 10000 }, { above: 9000, below: 8000 }, { above: 12000, below: 10500 }]) assert.equal(near(hit), null, JSON.stringify(hit));
});

test('near sort: smallest distance first, flip reverses, rows without it last, alerts still first', () => {
  const list = [w('AAA', { above: 12000 }), w('BBB', { below: 19800 }), w('CCC'), w('ZZZ', { above: 5 })]; // 20%, 1%
  assert.equal(order(watchRows(list, quotes, { sort: 'near' })), 'BBB,AAA,CCC,ZZZ');
  assert.equal(order(watchRows(list, quotes, { sort: 'near', flip: true })), 'AAA,BBB,CCC,ZZZ');
  const hit = [w('AAA', { above: 12000 }), w('CCC', { above: 30000 })];
  assert.equal(order(watchRows(hit, quotes, { sort: 'near' })), 'CCC,AAA');
  assert.equal(order(watchRows(hit, quotes, { sort: 'near', flip: true })), 'CCC,AAA');
});
