// Multi-year cash flow: data (yr.cfo, yr.fcf, gq.cfo, gq.fcf) and the condition fcfYears. Fake numbers only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeFund } from '../../src/shared/fund.js';
import { FUND_GROUPS, FUND_N, fundDefaults, validateCondition, withDefaults } from '../../src/screener/model.js';
import { evalCondition } from '../../src/screener/evaluate.js';
import { FUND_INFO, rowNote, condLabel } from '../../src/ui/view.js';

const NOW = Date.UTC(2026, 10, 1);
const NB = { ticker: 'AAA', priceToEarning: 10 };
const BK = { ticker: 'BNK', badDebtPercentage: 0.01, interestMargin: 0.03 };
const quarters = (n, fn) => ({ result: Array.from({ length: n }, (_, i) => {
  const k = 2026 * 4 + 2 - i;
  return { year: Math.floor(k / 4), quarter: (k % 4) + 1, ...fn(i) };
}) });

test('data: 5 years of 4 quarters and 8 rolling 4-quarter totals, newest first', () => {
  const f = computeFund({ ratio: NB, cash: quarters(24, (i) => ({ fromSale: 10 + i, investCost: i < 4 ? -20 : -5 })) }, NOW);
  assert.deepEqual(f.yr.cfo, [46, 62, 78, 94, 110]);
  assert.deepEqual(f.yr.fcf, [-34, 42, 58, 74, 90]);
  assert.deepEqual(f.gq.cfo, [46, 50, 54, 58, 62, 66, 70, 74]);
  assert.deepEqual(f.gq.fcf, [-34, -15, 4, 23, 42, 46, 50, 54]);
  assert.equal(f.gq.cfo[0], f.cfo);
  assert.equal(f.gq.fcf[0], f.fcf);
});

test('data: a missing quarter or missing investment spending leaves a hole, never a shift or a guess', () => {
  const all = quarters(24, (i) => ({ fromSale: 10, investCost: i === 5 ? null : -4 }));
  const f = computeFund({ ratio: NB, cash: all }, NOW);
  assert.deepEqual(f.yr.cfo, [40, 40, 40, 40, 40]);
  assert.deepEqual(f.yr.fcf, [24, null, 24, 24, 24]);
  const g = computeFund({ ratio: NB, cash: { result: all.result.filter((_, i) => i !== 9) } }, NOW);
  assert.deepEqual(g.yr.cfo, [40, 40, null, 40, 40]);
  const short = computeFund({ ratio: NB, cash: quarters(4, () => ({ fromSale: 10, investCost: -4 })) }, NOW);
  assert.deepEqual(short.yr.fcf, [24, null, null, null, null]);
});

test('data: banks and tickers without a cash flow report have none', () => {
  for (const f of [computeFund({ ratio: BK, cash: quarters(24, () => ({ fromSale: 10, investCost: -4 })) }, NOW), computeFund({ ratio: NB }, NOW)]) {
    for (const k of ['cfo', 'fcf']) {
      assert.deepEqual(f.yr[k], Array(5).fill(null));
      assert.deepEqual(f.gq[k], Array(8).fill(null));
    }
  }
});

const fc = (o = {}) => ({ id: 'x', on: true, type: 'fund', metric: 'fcfYears', ...fundDefaults('fcfYears'), ...o });
const ev = (c, f) => evalCondition(c, { t: 'X', ex: 'HOSE', d: null, w: null, m: null, f }, {}, { withValue: true });

test('condition: the total of the last n years must reach the bound; the result column is that total', () => {
  const f = { yr: { fcf: [40, 5, 120, -20, null] } };
  assert.deepEqual(ev(fc(), f), { pass: true, missing: false, value: 165 });
  assert.deepEqual(ev(fc({ n: 4 }), f), { pass: true, missing: false, value: 145 }); // a year of heavy spending is made up for
  assert.equal(ev(fc({ n: 2, min: 50 }), f).pass, false);
  assert.deepEqual(ev(fc(), { yr: { fcf: [10, -50, 20] } }), { pass: false, missing: false, value: -20 });
  assert.equal(ev(fc(), { yr: { fcf: [0.1, 0.2, -0.3] } }).pass, true); // rounding noise is not a loss
  assert.equal(ev(fc({ n: 5 }), f).missing, true);
  assert.equal(ev(fc(), { yr: { profit: [1, 2, 3, 4, 5] } }).missing, true); // scanned before cash flow history was added
  assert.equal(ev(fc(), {}).missing, true);
});

test('condition: defaults, limits, group, label, note', () => {
  assert.deepEqual(fundDefaults('fcfYears'), { min: 0, max: null, n: 3 });
  assert.equal(FUND_N.fcfYears.max, 5);
  assert.equal(withDefaults(fc({ n: 9 })).n, 5);
  assert.equal(validateCondition(fc()), null);
  assert.ok(FUND_GROUPS.find((g) => g.label === 'Dòng tiền').metrics.includes('fcfYears'));
  assert.equal(FUND_INFO.fcfYears.unit, 'tỉ đồng');
  assert.match(rowNote(fc()), /trừ chi đầu tư.*tính chung cả giai đoạn.*Ngân hàng/);
  assert.doesNotMatch(rowNote(fc()), /không lỗ|thấp nhất/);
  assert.equal(condLabel(fc()), 'FCF cộng dồn 3 năm (tỉ đồng)');
});
