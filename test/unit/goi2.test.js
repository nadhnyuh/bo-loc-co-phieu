import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { computeFund, overviewFields } from '../../src/shared/fund.js';
import { fundRows, ownershipRows } from '../../src/ui/view.js';

const fx = (n) => JSON.parse(readFileSync(new URL(`../fixtures/fund/${n}.json`, import.meta.url), 'utf8'));
const NOW = 1_800_000_000_000;
const base = { ratio: fx('ratio-nonbank'), fin: fx('fin-nonbank'), cash: fx('cash'), div: fx('div') };
const inc = (vals, key = 'revenue') => vals.map((v, i) => ({ year: 2026 - Math.floor((i + 1) / 4), quarter: ((3 - i) % 4 + 4) % 4 || 4, [key]: v }));
const rowOf = (rows, label) => rows.find((r) => r[0] === label)?.[1];

test('overviewFields: foreignPercent (ratio 0-1) -> % ; bad values -> null', () => {
  assert.equal(overviewFields({ foreignPercent: 0.196 }).foreign, 19.6);
  assert.equal(overviewFields({ foreignPercent: 0 }).foreign, 0);
  for (const bad of [null, 'x', -0.1, 1.2, NaN]) assert.equal(overviewFields({ foreignPercent: bad }).foreign, null, String(bad));
});

test('computeFund: eps from the newest quarterly ratio row, revenue = sum of 4 newest quarters', () => {
  const quarters = inc([1000, 900, 800, 700, 600]);
  assert.deepEqual(quarters.slice(0, 4).map((r) => [r.year, r.quarter]), [[2026, 3], [2026, 2], [2026, 1], [2025, 4]]);
  const f = computeFund({ ...base, inc: quarters, ov: { foreignPercent: 0.26 } }, NOW);
  assert.equal(f.eps, 4000);
  assert.equal(f.revenue, 3400);
  assert.equal(f.foreign, 26);
});

test('computeFund: revenue null when a quarter is missing (no guessing); bank uses totalOperationIncome', () => {
  const gap = inc([1000, 900, 800, 700]).filter((r) => r.quarter !== 1);
  assert.equal(computeFund({ ...base, inc: gap }, NOW).revenue, null);
  assert.equal(computeFund(base, NOW).revenue, null);
  const bank = computeFund({ ratio: fx('ratio-bank'), fin: fx('fin-bank'), inc: inc([50, 50, 50, 50], 'totalOperationIncome') }, NOW);
  assert.equal(bank.revenue, 200);
});

test('fundRows: EPS and revenue filled; EBIT/lãi vay capped above 100 in the display only', () => {
  const rows = fundRows({ f: { eps: 4000, revenue: 3400, ebitInt: 111090 }, mc: null });
  assert.equal(rowOf(rows, 'EPS'), '4.000');
  assert.equal(rowOf(rows, 'Doanh thu 4 quý (tỉ)'), '3.400');
  assert.equal(rowOf(rows, 'EBIT/lãi vay'), '> 100');
  assert.equal(rowOf(fundRows({ f: { ebitInt: 8.5 } }), 'EBIT/lãi vay'), '8,5');
  assert.equal(rowOf(fundRows({ f: { ebitInt: 100 } }), 'EBIT/lãi vay'), '100,0');
});

test('ownershipRows: foreign % shown, — when missing', () => {
  assert.equal(ownershipRows({ foreign: 19.6 }).foreign, '19,6%');
  assert.equal(ownershipRows({}).foreign, '—');
});
