import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PRESETS, validateCondition, TELEGRAM_DEFAULTS } from '../../src/screener/model.js';
import { evalCondition, screen } from '../../src/screener/evaluate.js';

const get = (id) => PRESETS.find((p) => p.id === id);
const N = 250;

// Synthetic uptrend: +30/-27 alternating (RSI mid-band), last bar a +2.5% breakout on double volume.
function build({ steps = (i) => (i % 2 ? 30 : -27), lift = 0, lastMult = 1.025, lastVol = 2e6, lastHigh = 10, lastLow = 100, spikeAt = -1 } = {}) {
  const close = [10000];
  for (let i = 1; i < N - 1; i++) close.push(close[i - 1] + steps(i));
  close.push(close[N - 2] * lastMult);
  for (let i = 0; i < lift; i++) close[i] += 3000;
  const last = N - 1;
  return {
    date: close.map((_, i) => `d${i}`),
    open: close,
    close,
    high: close.map((c, i) => (i === last ? c + lastHigh : i === spikeAt ? c + 500 : c + 20)),
    low: close.map((c, i) => (i === last ? c - lastLow : c - 20)),
    volume: close.map((_, i) => (i === last ? lastVol : 1e6)),
  };
}
const rising = build();
const falling = { ...rising, close: rising.close.map((_, i) => 20000 - 10 * i) };
const stockOf = (d, avgrs = 70) => ({ t: 'T', ex: 'HOSE', avgrs, d });
const ctxOf = (vn) => ({ market: { vnindex: vn }, session: '2026-12-16' });
const failedIdx = (conds, st, ctx) => conds.flatMap((c, i) => {
  const r = evalCondition(c, st, ctx);
  assert.equal(r.missing, false, `${c.id} missing`);
  return r.pass ? [] : [i];
});

test('every preset passes validateCondition and carries base and note', () => {
  for (const p of PRESETS) {
    assert.ok(p.base && Array.isArray(p.base.exchanges), p.id);
    for (const c of p.conditions) assert.equal(validateCondition(c), null, `${p.id}/${c.id}`);
  }
  for (const id of TELEGRAM_DEFAULTS) assert.ok(get(id), id);
});

test('breakoutT: clean stock passes all, each condition broken in turn fails that condition', () => {
  const conds = get('breakoutT').conditions;
  const ctx = ctxOf(rising);
  assert.deepEqual(failedIdx(conds, stockOf(rising), ctx), []);
  const res = screen({ stocks: [stockOf(rising)], market: ctx.market, session: ctx.session }, conds, { exchanges: ['HOSE'], minValueBn: 1 });
  assert.deepEqual(res.rows.map((r) => r.t), ['T']);

  // [index, stock, vnindex, must the failure be the only one]
  const cases = [
    [0, stockOf(rising), falling, true],
    [1, stockOf(build({ lastMult: 0.9 })), rising, false],
    [2, stockOf(build({ lift: 150 })), rising, true],
    [3, stockOf(rising, 50), rising, true],
    [4, stockOf(build({ spikeAt: N - 2 })), rising, true],
    [5, stockOf(build({ lastVol: 1e6 })), rising, true],
    [6, stockOf(build({ lastHigh: 400 })), rising, true],
    [7, stockOf(build({ lastMult: 1.09 })), rising, false],
    [8, stockOf(build({ lastMult: 0.995 })), rising, false],
    [9, stockOf(build({ steps: (i) => (i % 2 ? 40 : -5) })), rising, false],
  ];
  assert.equal(cases.length, conds.length);
  for (const [i, st, vn, only] of cases) {
    const failed = failedIdx(conds, st, ctxOf(vn));
    assert.ok(failed.includes(i), `condition ${i} should fail, failed: ${failed}`);
    if (only) assert.deepEqual(failed, [i], `condition ${i} alone`);
  }
});

test('breakoutTA: clean stock passes all fourteen conditions', () => {
  const conds = get('breakoutTA').conditions;
  assert.equal(conds.length, 14);
  assert.deepEqual(failedIdx(conds, stockOf(rising), ctxOf(rising)), []);
  const weak = failedIdx(conds, stockOf(rising, 65), ctxOf(rising));
  assert.deepEqual(weak, [5]);
});
