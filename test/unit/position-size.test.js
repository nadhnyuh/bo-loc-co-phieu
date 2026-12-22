// How many shares a loss limit allows: positionSize() and its form.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { positionSize, readSizeForm } from '../../src/dash/portfolio.js';

const FEES = { feePct: 0, sellPct: 0 };

test('the loss limit decides: rounded down to a lot of 100', () => {
  const r = positionSize({ capital: 100e6, riskPct: 1, entry: 50000, stop: 47000, fees: FEES });
  // 1.000.000 đ / 3.000 đ = 333 -> 300
  assert.deepEqual({ qty: r.qty, value: r.value, loss: r.loss, by: r.limitedBy }, { qty: 300, value: 15e6, loss: 900000, by: 'risk' });
  assert.equal(r.budget, 1e6);
  assert.equal(r.sharePct, 15);
  assert.equal(r.overLimit, false);
});

test('a stop close to the price: the money available decides, never more than the capital', () => {
  const r = positionSize({ capital: 100e6, riskPct: 5, entry: 50000, stop: 49500, fees: FEES });
  assert.equal(r.qty, 2000);
  assert.equal(r.limitedBy, 'cash');
  assert.equal(r.overLimit, true);
  const paid = positionSize({ capital: 100e6, riskPct: 5, entry: 50000, stop: 49500, fees: { feePct: 0.15, sellPct: 0.25 } });
  assert.equal(paid.qty, 1900); // the buying fee no longer fits
  assert.ok(paid.cost <= 100e6);
});

test('fees and tax count as part of the loss', () => {
  const r = positionSize({ capital: 100e6, riskPct: 1, entry: 50000, stop: 47000, fees: { feePct: 0.15, sellPct: 0.25 } });
  const each = 50000 * 1.0015 - 47000 * 0.9975;
  assert.ok(Math.abs(r.loss - r.qty * each) < 1e-6);
  assert.ok(r.loss <= r.budget);
});

test('exactly one lot is still one lot (no floating point loss); less than a lot is 0', () => {
  assert.equal(positionSize({ capital: 30e6, riskPct: 1, entry: 50000, stop: 47000, fees: FEES }).qty, 100);
  const none = positionSize({ capital: 29e6, riskPct: 1, entry: 50000, stop: 47000, fees: FEES });
  assert.deepEqual([none.qty, none.value, none.loss], [0, 0, 0]);
  assert.equal(none.needCapital, 30e6); // what one lot would take at this risk
});

test('unusable input -> null', () => {
  const ok = { capital: 1e8, riskPct: 1, entry: 50000, stop: 47000, fees: FEES };
  for (const bad of [{ capital: 0 }, { riskPct: 0 }, { riskPct: null }, { entry: NaN }, { stop: 50000 }, { stop: 51000 }, { stop: 0 }, { fees: { feePct: null } }]) {
    assert.equal(positionSize({ ...ok, ...bad }), null, JSON.stringify(bad));
  }
});

test('readSizeForm: messages per field, optional ticker, the stop must be under the price', () => {
  const f = { capital: '100.000.000', risk: '1', code: ' fpt ', entry: '50.000', stop: '47.000' };
  assert.deepEqual(readSizeForm(f), { value: { capital: 1e8, risk: 1, code: 'FPT', entry: 50000, stop: 47000 }, errors: {} });
  assert.equal(readSizeForm({ ...f, code: '' }).value.code, null);
  assert.equal(readSizeForm({ ...f, risk: '0.5' }).value.risk, 0.5);
  assert.deepEqual(Object.keys(readSizeForm({ capital: '', risk: '', code: 'F-1', entry: '', stop: '' }).errors).sort(), ['capital', 'code', 'entry', 'risk', 'stop']);
  assert.ok(readSizeForm({ ...f, stop: '50.000' }).errors.stop);
  for (const risk of ['0', '10,5', 'x']) assert.ok(readSizeForm({ ...f, risk }).errors.risk, risk);
});
