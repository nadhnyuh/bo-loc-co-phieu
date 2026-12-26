import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evalCondition, screen } from '../../src/screener/evaluate.js';
import { validateCondition, newCondition, barsNeeded, PRESETS, DEFAULT_BASE, UNITS_BY_TYPE } from '../../src/screener/model.js';
import { describeCondition, condLabel, condColumns, formatCondValue, condUnit, rowNote, addTypeGroups, TYPE_LABELS } from '../../src/ui/view.js';

// Nen D: gia theo dong, moi phien close x volume = 5 ti (10000 x 500000).
const D = (n, close = 10000, volume = 500000) => ({
  date: Array.from({ length: n }, (_, i) => new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10)),
  open: Array(n).fill(close), high: Array(n).fill(close), low: Array(n).fill(close),
  close: Array(n).fill(close), volume: Array(n).fill(volume),
});
const ser = (n, v) => Array.from({ length: n }, (_, i) => [20260101 + i, v]);
const fx = (c) => ({ id: 'x', on: true, type: 'foreignPct', n: 20, op: '>=', value: 5, ...c });
const ev = (c, fgn, d = D(30), o = {}) => evalCondition(fx(c), { t: 'S', ex: 'HOSE', d, fgn }, {}, o);

test('foreignPct: tinh dung so: fgn 20 phien tong 10 ti / GTGD 100 ti = 10%', () => {
  // 20 phien x 0,5 ti = 10 ti; GTGD 20 phien = 20 x 5 = 100 ti
  assert.deepEqual(ev({}, ser(30, 0.5), D(30), { withValue: true }), { pass: true, missing: false, value: 10 });
  assert.deepEqual(ev({ n: 5 }, ser(30, 0.25), D(30), { withValue: true }), { pass: true, missing: false, value: 5 }); // 1,25 / 25
});

test('foreignPct: dat / khong dat / <= / am / bien', () => {
  assert.equal(ev({}, ser(30, 0.5)).pass, true); // 10 >= 5
  assert.equal(ev({ value: 10 }, ser(30, 0.5)).pass, true); // bien
  assert.equal(ev({ value: 10.5 }, ser(30, 0.5)).pass, false);
  assert.deepEqual(ev({}, ser(30, -0.5)), { pass: false, missing: false });
  assert.deepEqual(ev({ op: '<=', value: -5 }, ser(30, -0.5)), { pass: true, missing: false }); // -10 <= -5
  assert.deepEqual(ev({ op: '<=', value: -15 }, ser(30, -0.5)), { pass: false, missing: false });
  assert.deepEqual(ev({ op: '<=', value: 20 }, ser(30, 0.5)), { pass: true, missing: false });
  assert.deepEqual(ev({ value: -20 }, ser(30, -0.5)), { pass: true, missing: false });
});

test('foreignPct: thieu fgn / it hon n phien / volume 0 / thieu nen -> missing', () => {
  assert.deepEqual(ev({}, undefined), { pass: false, missing: true });
  assert.deepEqual(ev({}, null), { pass: false, missing: true });
  assert.deepEqual(ev({}, ser(19, 0.5)), { pass: false, missing: true });
  assert.deepEqual(ev({}, ser(20, 0.5)), { pass: true, missing: false });
  assert.deepEqual(ev({}, ser(30, 0.5), D(30, 10000, 0)), { pass: false, missing: true });
  assert.deepEqual(ev({}, ser(30, 0.5), D(10)), { pass: false, missing: true }); // it nen hon n
  assert.deepEqual(ev({}, ser(5, 0.5), D(30), { withValue: true }), { pass: false, missing: true, value: null });
  const bad = D(30); bad.volume[29] = null;
  assert.deepEqual(ev({}, ser(30, 0.5), bad), { pass: false, missing: true });
});

test('foreignPct: screen dung cung ket qua, thieu du lieu dem la missing', () => {
  const stocks = [
    { t: 'A', ex: 'HOSE', avgrs: 50, d: D(30), fgn: ser(30, 0.5) },
    { t: 'B', ex: 'HOSE', avgrs: 50, d: D(30), fgn: ser(30, -0.5) },
    { t: 'C', ex: 'HOSE', avgrs: 50, d: D(30) },
  ];
  const r = screen({ stocks, session: { date: '2026-03-04' } }, [fx({})], { ...DEFAULT_BASE, minValueBn: 0 });
  assert.deepEqual(r.rows.map((x) => x.t), ['A']);
  assert.equal(r.missing, 1);
  assert.equal(r.rows[0].cv.x, 10);
});

test('foreignPct: validate n 1..60 nguyen, op, value (cho phep am)', () => {
  assert.equal(validateCondition(fx({})), null);
  assert.equal(validateCondition(fx({ n: 1 })), null);
  assert.equal(validateCondition(fx({ n: 60, value: -3.5 })), null);
  for (const n of [0, 61, 2.5, -1, NaN, '20', null, undefined]) assert.notEqual(validateCondition(fx({ n })), null, `n=${n}`);
  for (const op of ['>', '<', 'above', undefined, '']) assert.notEqual(validateCondition(fx({ op })), null, `op=${op}`);
  for (const value of [NaN, '5', null, undefined, Infinity]) assert.notEqual(validateCondition(fx({ value })), null, `value=${value}`);
  assert.match(validateCondition(fx({ value: NaN })), /Nhập số % hợp lệ/);
  assert.equal(barsNeeded(fx({ n: 60 })), 0);
  assert.deepEqual(UNITS_BY_TYPE.foreignPct, ['D']);
});

test('foreignPct: mac dinh va chi nam trong preset foreignBuy', () => {
  const c = newCondition('foreignPct');
  assert.deepEqual({ n: c.n, op: c.op, value: c.value }, { n: 20, op: '>=', value: 5 });
  assert.equal(validateCondition(c), null);
  assert.ok(PRESETS.every((p) => p.id === 'foreignBuy' || p.conditions.every((x) => x.type !== 'foreignPct')));
});

test('foreignPct: ten loai them vao cuoi, cung nhom voi foreignNet', () => {
  const keys = Object.keys(TYPE_LABELS);
  assert.equal(keys.indexOf('foreignPct'), keys.indexOf('foreignNet') + 1);
  assert.equal(TYPE_LABELS.foreignPct, 'Khối ngoại ròng / GTGD n phiên (%)');
  const tech = addTypeGroups().find((g) => g.label === 'Kỹ thuật').items.map((i) => i[0]);
  assert.equal(tech.indexOf('foreignPct'), tech.indexOf('foreignNet') + 1);
});

test('foreignPct: mo ta, nhan cot, don vi %, so 1 chu so le, ghi chu', () => {
  assert.equal(describeCondition(fx({})), 'KN ròng 20 phiên ≥ 5% GTGD');
  assert.equal(describeCondition(fx({ op: '<=', value: -12.5, n: 5 })), 'KN ròng 5 phiên ≤ −12,5% GTGD');
  assert.equal(condLabel(fx({ n: 60 })), 'KN ròng/GTGD 60 phiên (%)');
  assert.equal(formatCondValue(fx({}), 12.34), '12,3');
  assert.equal(formatCondValue(fx({}), null), '—');
  assert.equal(condUnit(fx({})), '%');
  assert.deepEqual(condColumns([fx({ id: 'k' })]).map((c) => c.label), ['KN ròng/GTGD 20 phiên (%)']);
  assert.equal(rowNote(fx({})), 'Ước tính = KN ròng (KL ròng × giá đóng cửa) chia tổng GTGD cùng n phiên. Tối đa 60 phiên.');
});
