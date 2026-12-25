// Buoc 4: giao dien cho dieu kien tang truong n quy / n nam (view.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  FUND_INFO, editorFields, describeCondition, condLabel, condUnit, formatCondValue, condColumns, rowNote, readField, applySelect, commitN,
} from '../../src/ui/view.js';
import { FUND_METRICS, FUND_N, fundDefaults, newCondition } from '../../src/screener/model.js';

const fc = (metric, o = {}) => ({ id: `i-${metric}`, on: true, type: 'fund', metric, min: 10, max: null, ...o });
const NEW = Object.keys(FUND_N);

test('FUND_INFO: moi metric moi co nhan, nhan cot, don vi', () => {
  for (const m of NEW) {
    assert.ok(FUND_INFO[m].label && FUND_INFO[m].col && FUND_INFO[m].unit, m);
    assert.ok(FUND_METRICS.includes(m));
  }
  assert.equal(FUND_INFO.epsCagr.unit, '%/năm');
  assert.equal(FUND_INFO.epsQ.unit, '%');
  assert.equal('col' in FUND_INFO.roe, false, 'old metrics unchanged');
});

test('editor: o n va don vi quy/nam chi cho metric moi', () => {
  const q = editorFields(fc('epsQ', { n: 4 }));
  const i = q.findIndex((f) => f.key === 'n');
  assert.ok(i > 0);
  assert.equal(q[i].aria, 'Số quý');
  assert.deepEqual(q[i + 1], { text: 'quý' });
  assert.deepEqual(q.filter((f) => f.key === 'min' || f.key === 'max').map((f) => [f.blank, f.sign]), [[true, true], [true, true]]);
  const y = editorFields(fc('epsCagr', { n: 3 }));
  assert.equal(y.find((f) => f.key === 'n').aria, 'Số năm');
  assert.deepEqual(y.at(-1), { text: 'năm' });
  assert.equal(editorFields(fc('roe')).some((f) => f.key === 'n'), false);
  assert.equal(readField({ key: 'n' }, '4', 'epsQ'), 4);
  assert.ok(Number.isNaN(readField({ key: 'n' }, '', 'epsQ')));
  assert.ok(Number.isNaN(readField({ key: 'n' }, 'abc', 'epsQ')));
});

test('applySelect: doi metric dat min/max/n cua metric, metric cu bo n', () => {
  const c = { type: 'fund', metric: 'roe', min: 15, max: null };
  applySelect(c, 'metric', 'profitQ');
  assert.deepEqual([c.metric, c.min, c.max, c.n], ['profitQ', 10, null, 4]);
  c.n = 6;
  applySelect(c, 'metric', 'epsCagr');
  assert.deepEqual([c.min, c.n], [15, 3]);
  applySelect(c, 'metric', 'roe');
  assert.deepEqual(c, { type: 'fund', metric: 'roe', min: 15, max: null });
  assert.equal('n' in c, false);
});

test('commitN: ket n ve khoang khi roi o, giu nguyen khi chua hop le', () => {
  const c = fc('epsQ', { n: 99 });
  assert.equal(commitN(c), 8);
  assert.equal(c.n, 8);
  const d = fc('epsCagr', { n: 0 });
  assert.equal(commitN(d), 1);
  const bad = fc('epsQ', { n: NaN });
  assert.equal(commitN(bad), null);
  assert.ok(Number.isNaN(bad.n));
  const old = fc('roe');
  assert.equal(commitN(old), null);
  assert.equal('n' in old, false);
});

test('describeCondition: nhac n quy/nam, so am, thieu n dung mac dinh, n loi hien ?', () => {
  assert.equal(describeCondition(fc('epsQ', { n: 4 })), 'TT EPS cùng kỳ 4 quý liên tiếp ≥ 10%');
  assert.equal(describeCondition(fc('profitQ', { n: 2, min: -5, max: 40 })), 'TT LNST cùng kỳ 2 quý liên tiếp từ -5% đến 40%');
  assert.equal(describeCondition(fc('roeQ', { n: 8, min: 15 })), 'ROE 8 quý liên tiếp ≥ 15%');
  assert.equal(describeCondition(fc('gmQ', { n: 99, min: 20 })), 'Biên lãi gộp 8 quý liên tiếp ≥ 20%');
  assert.equal(describeCondition(fc('epsCagr', { n: 3, min: 15 })), 'TT kép EPS 3 năm ≥ 15%/năm');
  assert.equal(describeCondition(fc('revenueCagr', { min: null, max: 30, n: 5 })), 'TT kép doanh thu 5 năm ≤ 30%/năm');
  assert.equal(describeCondition(fc('nmQ', { min: 8 })), 'Biên lãi ròng 4 quý liên tiếp ≥ 8%');
  const t = describeCondition(fc('epsQ', { n: NaN }));
  assert.ok(!/null|NaN|undefined/.test(t), t);
  assert.equal(t, 'TT EPS cùng kỳ ? quý liên tiếp ≥ 10%');
  assert.equal(describeCondition(fc('roe', { min: 15 })), 'ROE ≥ 15%', 'old wording unchanged');
});

test('condLabel/condUnit/formatCondValue: cot ket qua ghi thap nhat n quy', () => {
  assert.equal(condLabel(fc('epsQ', { n: 4 })), 'TT EPS cùng kỳ, thấp nhất 4 quý %');
  assert.equal(condLabel(fc('roeQ', { n: 2 })), 'ROE, thấp nhất 2 quý %');
  assert.equal(condLabel(fc('epsCagr', { n: 3 })), 'TT kép EPS 3 năm (%/năm)');
  assert.equal(condLabel(fc('profitQ', {})), 'TT LNST cùng kỳ, thấp nhất 4 quý %');
  assert.equal(condUnit(fc('epsQ')), '%');
  assert.equal(condUnit(fc('epsCagr')), ' %/năm');
  assert.equal(formatCondValue(fc('epsQ'), 12.34), '12,3');
  assert.equal(formatCondValue(fc('epsQ'), -5.55), '-5,6');
  assert.equal(formatCondValue(fc('epsQ'), null), '—');
  const cols = condColumns([fc('epsQ', { id: 'a', n: 4 }), fc('epsQ', { id: 'b', n: 2 }), fc('roe', { id: 'c' })]);
  assert.deepEqual(cols.map((c) => c.label), ['TT EPS cùng kỳ, thấp nhất 4 quý %', 'TT EPS cùng kỳ, thấp nhất 2 quý %', 'ROE %']);
});

test('rowNote: ghi chu thap nhat n quy; epsCagr co ghi chu TCBS; cac metric nam khac khong ghi chu; gm/nm them ghi chu ngan hang; metric cu giu nguyen', () => {
  assert.equal(rowNote(fc('epsQ')), 'Cột kết quả hiện giá trị thấp nhất trong n quý');
  assert.match(rowNote(fc('gmQ')), /^Cột kết quả hiện giá trị thấp nhất trong n quý\. Ngân hàng không có số liệu này/);
  assert.match(rowNote(fc('nmQ')), /Ngân hàng không có số liệu này/);
  assert.equal(rowNote(fc('epsCagr')), 'Số EPS của TCBS chia theo số cổ phiếu hiện tại, nên gần bằng TT kép LNST');
  assert.equal(rowNote(fc('profitCagr')), null);
  assert.equal(rowNote(fc('revenueCagr')), null);
  assert.equal(rowNote(fc('roe')), null);
  assert.equal(rowNote(fc('de')), 'Ngân hàng không có số liệu này — sẽ tính là thiếu dữ liệu');
});

test('newCondition fund moi: dung duoc trong editor', () => {
  for (const m of NEW) {
    const c = newCondition('fund', { metric: m });
    assert.deepEqual({ min: c.min, max: c.max, n: c.n }, fundDefaults(m), m);
    assert.ok(editorFields(c).some((f) => f.key === 'n'), m);
  }
});
