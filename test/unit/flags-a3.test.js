import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  inventorySurge,
  riskFlags,
  INV_MIN_DAYS,
  INV_SURGE_PCT,
  INT_COVER_MIN,
  INT_DEBT_EQ_MIN,
} from '../../src/dash/flags.js';

const hasFlag = (f, id) => riskFlags({ t: 'AAA', f }).some((x) => x.id === id);

test('inventorySurge: flags regular company when dInv >= 90 and jumps >= 30% vs prior 4Q avg', () => {
  const f = { indId: '2700', gq: { dInv: [130, 100, 100, 100, 100] } };
  const hit = inventorySurge(f);
  assert.ok(hit);
  assert.equal(hit.now, 130);
  assert.equal(hit.base, 100);
  assert.equal(hit.pct, 30);

  const flag = riskFlags({ t: 'AAA', f }).find((x) => x.id === 'inv');
  assert.ok(flag);
  assert.equal(flag.label, 'Tồn kho tăng đột biến');
  assert.match(flag.text, /130 ngày/);
  assert.match(flag.text, /30%/);
  assert.match(flag.text, /100 ngày/);
  assert.ok(!/NaN|undefined|null|Infinity/.test(flag.text));
});

test('inventorySurge: respects thresholds and uses only valid positive prior quarters (min 2)', () => {
  // Below INV_MIN_DAYS -> no flag
  assert.equal(INV_MIN_DAYS, 90);
  assert.equal(INV_SURGE_PCT, 30);
  assert.equal(inventorySurge({ indId: '2700', gq: { dInv: [89, 50, 50, 50, 50] } }), null);

  // At 90 days with exact 30% surge (base ~69.23) -> flag
  assert.ok(inventorySurge({ indId: '2700', gq: { dInv: [90, 60, 60, 60, 60] } }));

  // Below 30% surge -> no flag
  assert.equal(inventorySurge({ indId: '2700', gq: { dInv: [129, 100, 100, 100, 100] } }), null);

  // Only 1 valid prior quarter -> null
  assert.equal(inventorySurge({ indId: '2700', gq: { dInv: [150, 80, null, 0, -5] } }), null);

  // Exactly 2 valid prior quarters -> uses their average
  const hit2 = inventorySurge({ indId: '2700', gq: { dInv: [150, 100, null, 100, 0] } });
  assert.ok(hit2);
  assert.equal(hit2.base, 100);
  assert.equal(hit2.pct, 50);

  // Missing / non-finite / malformed data -> null
  for (const f of [null, undefined, {}, { gq: {} }, { gq: { dInv: [] } }, { gq: { dInv: [NaN, 50, 50] } }]) {
    assert.equal(inventorySurge(f), null);
  }
});

test('inventorySurge: excludes real estate (8600), banks (8300 or bank metrics), and finance (8500, 8700)', () => {
  const surge = { dInv: [180, 100, 100, 100, 100] };
  for (const indId of ['8600', '8300', '8500', '8700']) {
    assert.equal(inventorySurge({ indId, gq: surge }), null, `indId ${indId}`);
    assert.equal(hasFlag({ indId, gq: surge }, 'inv'), false, `riskFlags indId ${indId}`);
  }
  // Detected as bank via metric even without indId
  assert.equal(inventorySurge({ npl: 1.5, gq: surge }), null);
  assert.equal(hasFlag({ npl: 1.5, gq: surge }, 'inv'), false);
});

test('interest coverage flag: triggers when ebitInt < 2 and debtEq >= 1 for regular companies', () => {
  assert.equal(INT_COVER_MIN, 2);
  assert.equal(INT_DEBT_EQ_MIN, 1);

  const f = { indId: '2700', ebitInt: 1.5, debtEq: 1.2 };
  const flag = riskFlags({ t: 'AAA', f }).find((x) => x.id === 'interest');
  assert.ok(flag);
  assert.equal(flag.label, 'Khả năng trả lãi vay mỏng');
  assert.ok(!/NaN|undefined|null|Infinity/.test(flag.text));

  // Negative ebitInt with high debt also triggers and formats minus sign cleanly
  const neg = riskFlags({ t: 'AAA', f: { indId: '2700', ebitInt: -0.8, debtEq: 2.0 } }).find((x) => x.id === 'interest');
  assert.ok(neg);
  assert.match(neg.text, /−0[.,]8/);
  assert.ok(!/NaN|undefined|null|Infinity/.test(neg.text));

  // Boundary: exact debtEq === 1 and ebitInt === 1.99 triggers
  assert.equal(hasFlag({ indId: '2700', ebitInt: 1.99, debtEq: 1 }, 'interest'), true);
  // Boundary: ebitInt === 2 does not trigger
  assert.equal(hasFlag({ indId: '2700', ebitInt: 2, debtEq: 1.5 }, 'interest'), false);
  // Boundary: debtEq < 1 does not trigger
  assert.equal(hasFlag({ indId: '2700', ebitInt: 1.2, debtEq: 0.99 }, 'interest'), false);
});

test('interest coverage flag: excludes banks/finance and missing data; applies to real estate companies', () => {
  // Banks and finance excluded
  for (const indId of ['8300', '8500', '8700']) {
    assert.equal(hasFlag({ indId, ebitInt: 0.5, debtEq: 3 }, 'interest'), false, `indId ${indId}`);
  }
  assert.equal(hasFlag({ coverage: 80, ebitInt: 0.5, debtEq: 3 }, 'interest'), false);

  // Real estate company is still a non-financial company for interest coverage
  assert.equal(hasFlag({ indId: '8600', ebitInt: 1.2, debtEq: 1.5 }, 'interest'), true);

  // Missing / non-finite data -> no flag
  for (const f of [
    { indId: '2700', ebitInt: null, debtEq: 2 },
    { indId: '2700', ebitInt: 1, debtEq: null },
    { indId: '2700', ebitInt: NaN, debtEq: 2 },
    { indId: '2700', ebitInt: 1, debtEq: Infinity },
    { indId: '2700' },
  ]) {
    assert.equal(hasFlag(f, 'interest'), false);
  }
});
