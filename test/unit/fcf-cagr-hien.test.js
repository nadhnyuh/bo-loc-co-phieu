// The ticker tab and the detail panel show the cash-flow and 3-year growth figures that the filter already uses. Invented figures.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fundRows } from '../../src/ui/view.js';

const rowsOf = (f) => Object.fromEntries(fundRows({ f, mc: null }));
const cagr = { eps: [1, 2, 12.34, 4, 5], profit: [1, 2, -3.21, 4, 5], revenue: [1, 2, 8, 4, 5] };

test('fundRows: công ty có dòng tiền kinh doanh, FCF, tỉ lệ trên lợi nhuận và tăng trưởng kép 3 năm (bỏ EPS kép)', () => {
  const r = rowsOf({ cfo: 1500, fcf: -250, cfoProfit: 1.25, cagr });
  assert.equal(r['Dòng tiền KD 4 quý (tỉ)'], '1.500');
  assert.equal(r['FCF 4 quý (tỉ)'], '-250');
  assert.equal(r['Dòng tiền KD/LN'], '1,25');
  assert.equal('EPS kép 3 năm %/năm' in r, false);
  assert.equal(r['LNST kép 3 năm %/năm'], '-3,2');
  assert.equal(r['Doanh thu kép 3 năm %/năm'], '8,0');
});

test('fundRows: thiếu số thì gạch ngang, không lỗi', () => {
  for (const f of [{}, { cfo: null, fcf: null, cfoProfit: null, cagr: { eps: [null, null, null], profit: [], revenue: null } }]) {
    const r = rowsOf(f);
    assert.equal('EPS kép 3 năm %/năm' in r, false);
    for (const k of ['Dòng tiền KD 4 quý (tỉ)', 'FCF 4 quý (tỉ)', 'Dòng tiền KD/LN', 'LNST kép 3 năm %/năm', 'Doanh thu kép 3 năm %/năm']) assert.equal(r[k], '—', k);
  }
});

test('fundRows: ngân hàng có tăng trưởng kép LNST, không có EPS kép hay dòng tiền', () => {
  const r = rowsOf({ npl: 1.5, cagr });
  assert.equal('EPS kép 3 năm %/năm' in r, false);
  assert.equal(r['LNST kép 3 năm %/năm'], '-3,2');
  assert.ok(!Object.keys(r).some((k) => k.includes('Dòng tiền') || k.includes('FCF')));
});
