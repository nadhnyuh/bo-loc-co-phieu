import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parsePayload, toSeries, toUnixDay } from '../../src/data/parse.js';

const fx = (n) => JSON.parse(readFileSync(new URL(`../fixtures/${n}`, import.meta.url), 'utf8'));

test('parsePayload accepts object, string and text content', () => {
  assert.deepEqual(parsePayload({ payload: { a: 1 } }), { a: 1 });
  assert.deepEqual(parsePayload({ payload: '{"a":1}' }), { a: 1 });
  assert.deepEqual(parsePayload({ content: [{ type: 'text', text: '{"a":' }, { type: 'text', text: '1}' }] }), { a: 1 });
});

test('parsePayload garbage rejects with bad_payload', () => {
  for (const bad of [{ payload: 'nope' }, { content: [{ type: 'text', text: 'x' }] }, {}, null, undefined, { payload: '5' }]) {
    assert.throws(() => parsePayload(bad), (e) => e.code === 'bad_payload');
  }
});

test('toUnixDay', () => {
  assert.equal(toUnixDay('2026-12-15'), 1797292800);
});

test('toSeries of FPT daily fixture', () => {
  const s = toSeries(fx('candles-FPT-D.json'));
  assert.equal(s.date.length, 250);
  assert.equal(s.date[249], '2026-12-15');
  assert.equal(s.close[249], 48650);
});

test('toSeries empty', () => {
  assert.equal(toSeries({ data: [] }).close.length, 0);
  assert.equal(toSeries({}).date.length, 0);
  assert.equal(toSeries(undefined).close.length, 0);
});

test('toSeries sorts ascending and drops bad closes, keeps arrays equal', () => {
  const bar = (d, c, extra = {}) => ({ open: c, high: c, low: c, close: c, volume: 10, tradingDate: `${d}T00:00:00.000Z`, ...extra });
  const s = toSeries({ data: [
    bar('2026-01-03', 3), bar('2026-01-01', 1), bar('2026-01-02', 0), bar('2026-01-04', -5),
    bar('2026-01-05', NaN), bar('2026-01-06', null), bar('2026-01-07', '7'), bar('2026-01-08', Infinity),
    bar('2026-01-09', 9, { volume: undefined, open: null }), { close: 5 },
  ] });
  assert.deepEqual(s.date, ['2026-01-01', '2026-01-03', '2026-01-09']);
  assert.deepEqual(s.close, [1, 3, 9]);
  for (const k of ['open', 'high', 'low', 'volume']) assert.equal(s[k].length, 3);
  assert.ok(s.close.every((c) => Number.isFinite(c) && c > 0));
  assert.equal(s.volume[2], null); // missing volume stays missing, never 0
  assert.deepEqual(s.volume.slice(0, 2), [10, 10]);
  assert.equal(s.open[2], 9);
});

test('toSeries keeps the last bar for a duplicated tradingDate', () => {
  const bar = (d, c) => ({ open: c, high: c, low: c, close: c, volume: c, tradingDate: `${d}T00:00:00.000Z` });
  const s = toSeries({ data: [bar('2026-01-02', 5), bar('2026-01-01', 1), bar('2026-01-02', 7), bar('2026-01-02', 9)] });
  assert.deepEqual(s.date, ['2026-01-01', '2026-01-02']);
  assert.deepEqual(s.close, [1, 9]);
});
