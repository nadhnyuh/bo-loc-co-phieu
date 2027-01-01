// Loi nhuan cot loi (coreProfit, coreShare, corePe) va "khong lo nam nao trong n nam" (profitYears).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeFund } from '../../src/shared/fund.js';
import { FUND_METRICS, FUND_GROUPS, FUND_N, fundDefaults, validateCondition, withDefaults } from '../../src/screener/model.js';
import { evalCondition } from '../../src/screener/evaluate.js';
import { FUND_INFO, rowNote, describeCondition, fundRows } from '../../src/ui/view.js';

const NOW = Date.UTC(2026, 11, 21);
const NB = { ticker: 'AAA', priceToEarning: 10 };
const BK = { ticker: 'BBB', loanOnDeposit: 0.8, priceToEarning: 10 };
// n quarters, newest first, ending 2026 Q3.
const quarters = (n, fn, endY = 2026, endQ = 3) => Array.from({ length: n }, (_, i) => {
  const k = endY * 4 + endQ - 1 - i;
  return { year: Math.floor(k / 4), quarter: (k % 4) + 1, ...fn(i) };
});
const NEW = ['coreProfit', 'coreShare', 'corePe', 'profitYears'];

test('core: LN cot loi = LN tu HDKD tru lai vay, cong 4 quy; ti trong va P/E cot loi', () => {
  // Each quarter: operation 100, interest -20 -> core 80; pre-tax 200 (100 of it one-off).
  const inc = quarters(24, () => ({ operationProfit: 100, interestExpense: -20, preTaxProfit: 200, shareHolderIncome: 150 }));
  const f = computeFund({ ratio: NB, inc }, NOW);
  assert.equal(f.coreProfit, 320);
  assert.equal(f.coreShare, 40); // 320 / 800
  assert.equal(f.corePe, 25); // 10 * 800 / 320
});

test('core: lai vay duong hay thieu van tinh dung (tru gia tri tuyet doi, thieu = 0)', () => {
  const inc = quarters(4, (i) => ({ operationProfit: 100, interestExpense: i === 0 ? 20 : i === 1 ? null : -20, preTaxProfit: 100 }));
  const f = computeFund({ ratio: NB, inc }, NOW);
  assert.equal(f.coreProfit, 340);
});

test('core: thieu mot quy LN HDKD -> null ca ba; ngan hang -> null', () => {
  const hole = quarters(4, (i) => ({ operationProfit: i === 2 ? null : 100, preTaxProfit: 100 }));
  const a = computeFund({ ratio: NB, inc: hole }, NOW);
  assert.deepEqual([a.coreProfit, a.coreShare, a.corePe], [null, null, null]);
  const b = computeFund({ ratio: BK, inc: quarters(8, () => ({ operationProfit: 100, preTaxProfit: 100, shareHolderIncome: 80 })) }, NOW);
  assert.deepEqual([b.coreProfit, b.coreShare, b.corePe], [null, null, null]);
  const c = computeFund({ ratio: NB }, NOW);
  assert.deepEqual([c.coreProfit, c.coreShare, c.corePe], [null, null, null]);
});

test('core: LN truoc thue <= 0 -> khong co ti trong/P/E; cot loi am -> P/E cot loi null; P/E am -> null', () => {
  const lossPre = computeFund({ ratio: NB, inc: quarters(4, () => ({ operationProfit: 50, preTaxProfit: -10 })) }, NOW);
  assert.equal(lossPre.coreProfit, 200);
  assert.deepEqual([lossPre.coreShare, lossPre.corePe], [null, null]);
  const negCore = computeFund({ ratio: NB, inc: quarters(4, () => ({ operationProfit: -50, preTaxProfit: 100 })) }, NOW);
  assert.equal(negCore.coreShare, -50);
  assert.equal(negCore.corePe, null);
  const negPe = computeFund({ ratio: { ticker: 'AAA', priceToEarning: -3 }, inc: quarters(4, () => ({ operationProfit: 50, preTaxProfit: 100 })) }, NOW);
  assert.equal(negPe.corePe, null);
});

test('profitYears: 5 nam, moi nam = 4 quy lien nhau tinh lui tu quy moi nhat; co ca ngan hang', () => {
  // Year j (quarters 4j..4j+3): profit per quarter 10*(j+1), year 3 is a loss.
  const inc = quarters(24, (i) => { const j = Math.floor(i / 4); return { shareHolderIncome: j === 3 ? -5 : 10 * (j + 1) }; });
  const f = computeFund({ ratio: NB, inc }, NOW);
  assert.deepEqual(f.yr.profit, [40, 80, 120, -20, 200]);
  const b = computeFund({ ratio: BK, inc }, NOW);
  assert.deepEqual(b.yr.profit, [40, 80, 120, -20, 200]);
  const short = computeFund({ ratio: NB, inc: inc.slice(0, 10) }, NOW);
  assert.deepEqual(short.yr.profit, [40, 80, null, null, null]);
  assert.deepEqual(computeFund({ ratio: NB }, NOW).yr.profit, [null, null, null, null, null]);
});

// ---------- model ----------

test('model: 4 metric moi o cuoi FUND_METRICS, nhom rieng "Chat luong loi nhuan", mac dinh hop ly', () => {
  assert.deepEqual(FUND_METRICS.slice(-12, -8), NEW);
  assert.deepEqual(FUND_GROUPS.find((g) => g.label === 'Chất lượng lợi nhuận').metrics, NEW);
  assert.deepEqual(fundDefaults('coreProfit'), { min: 0, max: null });
  assert.deepEqual(fundDefaults('coreShare'), { min: 70, max: null });
  assert.deepEqual(fundDefaults('corePe'), { min: null, max: 15 });
  assert.deepEqual(fundDefaults('profitYears'), { min: 0, max: null, n: 5 });
  assert.deepEqual([FUND_N.profitYears.kind, FUND_N.profitYears.min, FUND_N.profitYears.max], ['a', 1, 5]);
  for (const m of NEW) assert.equal(validateCondition({ id: 'x', on: true, type: 'fund', metric: m, ...fundDefaults(m) }), null, m);
  assert.equal(FUND_GROUPS.find((g) => g.label === 'Tăng trưởng').metrics.includes('profitYears'), false);
});

// ---------- evaluate ----------

const fc = (metric, o = {}) => ({ id: 'x', on: true, type: 'fund', metric, ...fundDefaults(metric), ...o });
const ev = (c, f) => evalCondition(c, { t: 'X', ex: 'HOSE', d: null, w: null, m: null, f }, {}, { withValue: true });

test('evaluate profitYears: moi nam trong n nam >= min; cot ket qua la nam thap nhat', () => {
  const f = { yr: { profit: [40, 80, 120, -20, 200] } };
  assert.deepEqual(ev(fc('profitYears', { n: 3 }), f), { pass: true, missing: false, value: 40 });
  assert.deepEqual(ev(fc('profitYears', { n: 4 }), f), { pass: false, missing: false, value: -20 });
  assert.equal(ev(fc('profitYears', { n: 5, min: 50 }), f).pass, false);
  // Not enough years -> missing; data from before this scan (no yr) -> missing.
  assert.equal(ev(fc('profitYears', { n: 3 }), { yr: { profit: [40, 80, null, null, null] } }).missing, true);
  assert.equal(ev(fc('profitYears'), {}).missing, true);
  assert.equal(withDefaults(fc('profitYears', { n: 9 })).n, 5);
});

test('evaluate corePe: am hoac 0 thi truot (nhu P/E), duong so voi max', () => {
  assert.equal(ev(fc('corePe'), { corePe: -20 }).pass, false);
  assert.equal(ev(fc('corePe'), { corePe: -20 }).missing, false);
  assert.equal(ev(fc('corePe'), { corePe: 12 }).pass, true);
  assert.equal(ev(fc('corePe'), { corePe: 16 }).pass, false);
  assert.equal(ev(fc('corePe'), {}).missing, true);
  assert.equal(ev(fc('coreShare'), { coreShare: 75 }).pass, true);
  assert.equal(ev(fc('coreProfit'), { coreProfit: -1 }).pass, false);
});

// ---------- view ----------

test('view: nhan, ghi chu ngan hang, cau dieu kien va dong chi tiet', () => {
  for (const m of NEW) assert.ok(FUND_INFO[m]?.label, m);
  for (const m of ['coreProfit', 'coreShare', 'corePe']) assert.match(rowNote(fc(m)), /Ngân hàng không có số liệu này/);
  assert.match(rowNote(fc('profitYears')), /4 quý/);
  assert.doesNotMatch(rowNote(fc('profitYears')), /Ngân hàng/);
  assert.match(describeCondition(fc('profitYears', { n: 3 })), /3 năm/);
  const rows = Object.fromEntries(fundRows({ f: { coreProfit: 800, coreShare: 66.4, corePe: 7.94 }, mc: null }));
  assert.equal(rows['LN cốt lõi 4 quý (tỉ)'], '800');
  assert.equal(rows['Tỉ trọng LN cốt lõi %'], '66,4');
  assert.equal(rows['P/E cốt lõi'], '7,9');
});

test('von chu am: ROE, no/von chu, no vay/von chu khong lot bo loc; EV/EBITDA am khong tinh la re', () => {
  const f = { de: -6, debtEq: -3, roe: 45, q: { roe: [45, 44, 43, 42] } };
  for (const c of [fc('de', { min: null, max: 1 }), fc('debtEq', { min: null, max: 1 }), fc('roe', { min: 15, max: null }), fc('roe', { min: null, max: 60 })]) {
    const r = ev(c, f);
    assert.deepEqual([c.metric, r.pass, r.missing], [c.metric, false, false]);
  }
  assert.equal(ev(fc('roe', { min: 15, max: null }), { pb: -0.4, roe: 45 }).pass, false);
  assert.equal(ev(fc('roe', { min: 15, max: null }), { pb: 1.2, de: 0.5, roe: 45 }).pass, true);
  assert.equal(ev(fc('de', { min: null, max: 1 }), { de: 0 }).pass, true);
  assert.equal(ev(fc('evEbitda', { min: null, max: 12 }), { evEbitda: -4 }).pass, false);
  assert.equal(ev(fc('evEbitda', { min: null, max: 12 }), { evEbitda: -4 }).missing, false);
  assert.equal(ev(fc('evEbitda', { min: null, max: 12 }), { evEbitda: 8 }).pass, true);
});
