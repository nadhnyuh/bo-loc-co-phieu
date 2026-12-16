import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fmtPrice, fmtPct, fmtNum, fmtDate, fmtTimeIct } from '../../src/shared/format.js';

test('fmtPrice groups thousands with dots, null is a dash', () => {
  assert.equal(fmtPrice(48350), '48.350');
  assert.equal(fmtPrice(1234567), '1.234.567');
  assert.equal(fmtPrice(null), '—');
  assert.equal(fmtPrice(NaN), '—');
});

test('fmtPct is signed with a decimal comma and U+2212 minus', () => {
  assert.equal(fmtPct(1.23), '+1,2%');
  assert.equal(fmtPct(-0.5), '−0,5%');
  assert.equal(fmtPct(0), '0,0%');
  assert.equal(fmtPct(2.346, 2), '+2,35%');
  assert.equal(fmtPct(null), '—');
});

test('fmtNum uses vi-VN separators', () => {
  assert.equal(fmtNum(1234.5, 1), '1.234,5');
  assert.equal(fmtNum(7, 2), '7,00');
  assert.equal(fmtNum(undefined, 1), '—');
});

test('fmtDate and fmtTimeIct', () => {
  assert.equal(fmtDate('2026-12-16'), '16/12/2026');
  assert.equal(fmtTimeIct(Date.UTC(2026, 11, 16, 9, 12)), '16:12');
  assert.equal(fmtTimeIct(Date.UTC(2026, 11, 16, 20, 5)), '03:05');
});
