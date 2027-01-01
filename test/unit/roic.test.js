// ROIC = LN hoat dong 4 quy sau thue / von dau tu binh quan (von chu + no vay ngan + no vay dai). So lieu trong file nay la bia.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeFund } from '../../src/shared/fund.js';
import { runFund } from '../../scanner/fundscan.mjs';
import { FUND_METRICS, FUND_GROUPS, fundDefaults } from '../../src/screener/model.js';
import { evalCondition } from '../../src/screener/evaluate.js';
import { FUND_INFO, rowNote, fundRows, describeCondition } from '../../src/ui/view.js';

const NOW = Date.UTC(2026, 11, 21);
const NB = { ticker: 'AAA', priceToEarning: 10 };
const BK = { ticker: 'BBB', loanOnDeposit: 0.8, priceToEarning: 10 };
const quarters = (n, fn, endY = 2026, endQ = 3) => Array.from({ length: n }, (_, i) => {
  const k = endY * 4 + endQ - 1 - i;
  return { year: Math.floor(k / 4), quarter: (k % 4) + 1, ...fn(i) };
});
// 4 quarters: operating 400, pre-tax 500, post-tax 400 -> tax 20%, after-tax operating profit 320.
const INC = { operationProfit: 100, preTaxProfit: 125, postTaxProfit: 100 };
const inc = (extra = {}, n = 8) => quarters(n, () => ({ ...INC, ...extra }));
// Capital 2000 now, 1200 four quarters ago -> average 1600.
const bal = (now = {}, then = {}) => quarters(7, (i) => (i < 4
  ? { totalEquity: 1500, shortDebt: 300, longDebt: 200, ...now }
  : { totalEquity: 1000, shortDebt: 100, longDebt: 100, ...then }));
const roic = (o) => computeFund({ ratio: NB, inc: inc(), bal: bal(), ...o }, NOW).roic;

test('roic: LN hoat dong sau thue chia von binh quan', () => {
  assert.equal(roic(), 20); // 320 / 1600
  assert.equal(roic({ bal: { result: bal() } }), 20);
});

test('roic: khong tru tien mat, khong cong no phai tra khac', () => {
  assert.equal(roic({ bal: bal({ cash: 900, shortInvest: 500, payable: 700 }, { cash: 900 }) }), 20);
});

test('roic: khong vay (0) van tinh', () => {
  const none = { totalEquity: 1600, shortDebt: 0, longDebt: 0 };
  assert.equal(roic({ bal: bal(none, none) }), 20);
});

test('roic: thue thuc te kep 0-50%; thieu so hoac lo truoc thue thi lay 20%; LN hoat dong am thi khong tru thue', () => {
  assert.equal(roic({ inc: inc({ postTaxProfit: 130 }) }), 25); // refund -> 0%
  assert.equal(roic({ inc: inc({ postTaxProfit: 25 }) }), 12.5); // 80% -> 50%
  assert.equal(roic({ inc: inc({ postTaxProfit: null }) }), 20);
  assert.equal(roic({ inc: inc({ preTaxProfit: -10, postTaxProfit: -10 }) }), 20);
  assert.equal(roic({ inc: inc({ operationProfit: -100 }) }), -25);
});

test('roic: ghep theo dung quy; thieu quy can dung hay thieu so -> null', () => {
  const b = bal();
  assert.equal(roic({ bal: [...b].reverse() }), 20);
  assert.equal(roic({ bal: b.filter((_, i) => i !== 0) }), null); // newest quarter not published
  assert.equal(roic({ bal: b.filter((_, i) => i !== 4) }), null); // base quarter missing
  assert.equal(roic({ bal: b.filter((_, i) => i !== 2) }), 20); // a quarter in between does not matter
  // Balance sheet one quarter ahead of the income statement: still the income statement's quarters.
  assert.equal(roic({ bal: [{ year: 2026, quarter: 4, totalEquity: 9, shortDebt: 0, longDebt: 0 }, ...b] }), 20);
  assert.equal(roic({ bal: bal({ longDebt: null }) }), 21.33); // A2: longDebt null -> 0 khi totalEquity hop le
  assert.equal(roic({ bal: bal({}, { totalEquity: null }) }), null);
  assert.equal(roic({ inc: quarters(8, (i) => ({ ...INC, operationProfit: i === 2 ? null : 100 })) }), null);
  assert.equal(roic({ bal: null }), null);
  assert.equal(roic({ inc: null }), null);
});

test('roic: von <= 0 o mot trong hai dau -> null', () => {
  assert.equal(roic({ bal: bal({ totalEquity: -500 }) }), null);
  assert.equal(roic({ bal: bal({}, { totalEquity: -200 }) }), null);
});

test('roic: ngan hang, bao hiem, chung khoan -> null; nganh khac van tinh', () => {
  assert.equal(roic({ ratio: BK }), null);
  assert.equal(roic({ ov: { industryIdLevel2: '8500' } }), null);
  assert.equal(roic({ ov: { industryIdLevel2: '8700' } }), null);
  assert.equal(roic({ ov: { industryIdLevel2: '8600' } }), 20);
});

// ---------- scanner ----------

test('gq.roic: 8 quy, moi quy tinh nhu ROIC hien tai, o dau la ROIC hien tai', () => {
  // Quarter i: operating 100 for the newest 4, 50 before; capital 2000 for the newest 4, 1000 before.
  const o = {
    inc: quarters(12, (i) => (i < 4 ? INC : { operationProfit: 50, preTaxProfit: 50, postTaxProfit: 40 })),
    bal: quarters(12, (i) => ({ totalEquity: i < 4 ? 1500 : 800, shortDebt: i < 4 ? 300 : 100, longDebt: i < 4 ? 200 : 100 })),
  };
  const f = computeFund({ ratio: NB, ...o }, NOW);
  assert.equal(f.gq.roic.length, 8);
  assert.equal(f.gq.roic[0], f.roic);
  assert.equal(f.roic, 21.33); // 400 x 0.8 / 1500
  // One quarter back: operating 350, tax 20%, capital 2000 and 1000.
  assert.equal(f.gq.roic[1], 18.67);
  // From 4 quarters back: 200 x 0.8 / 1000.
  assert.deepEqual(f.gq.roic.slice(4), [16, 16, 16, 16]);
});

test('gq.roic: thieu mot quy thi chi cac quy can no bi trong; thieu lich su thi phan cu trong', () => {
  const flat = () => quarters(12, () => ({ totalEquity: 1000, shortDebt: 0, longDebt: 0 }));
  const f = computeFund({ ratio: NB, inc: quarters(12, () => INC), bal: flat().filter((_, i) => i !== 5) }, NOW);
  // The balance sheet 5 back is the end of quarter 5 and the start of quarter 1.
  assert.deepEqual(f.gq.roic.map((v) => v === null), [false, true, false, false, false, true, false, false]);
  const g = computeFund({ ratio: NB, inc: quarters(12, () => INC), bal: flat().slice(0, 7) }, NOW);
  assert.deepEqual(g.gq.roic.map((v) => v === null), [false, false, false, true, true, true, true, true]);
  assert.deepEqual(computeFund({ ratio: NB }, NOW).gq.roic, Array(8).fill(null));
});

test('gq.roic: ngan hang, chung khoan -> trong het, ke ca khi nganh lay tu ban cu', async () => {
  const none = Array(8).fill(null);
  assert.deepEqual(computeFund({ ratio: BK, inc: inc(), bal: bal() }, NOW).gq.roic, none);
  const old = (await scan()).f.AAA;
  const r = await scan({ overview: err('tool_error') }, { AAA: { ...old, indId: '8700' } });
  assert.equal(r.f.AAA.roic, null);
  assert.deepEqual(r.f.AAA.gq.roic, none);
});

const client = (o = {}) => ({
  ratio: async (t) => ({ ...(t === 'BBB' ? BK : NB), ticker: t }),
  finRatio: async () => [], cashFlow: async () => [], dividends: async () => [], largeHolders: async () => [],
  incomeStatement: async () => inc(), balanceSheet: async () => bal(), overview: async () => ({ industryIdLevel2: '2000' }), ...o,
});
const scan = (o, prev, t = 'AAA') => runFund({ client: client(o), tickers: [t], prev, nowMs: NOW, sleep: async () => {} });
const err = (code) => async () => { throw Object.assign(new Error('x'), { code }); };

test('fundscan: bang can doi vao computeFund; loi thuong chi mat ROIC, ma van duoc luu', async () => {
  assert.equal((await scan()).f.AAA.roic, 20);
  for (const code of ['tool_error', 'empty']) {
    const r = await scan({ balanceSheet: err(code) });
    assert.equal(r.loaded, 1);
    assert.equal(r.f.AAA.roic, null);
    assert.equal(r.f.AAA.coreProfit, 400);
  }
});

test('fundscan: ngan hang khong goi bang can doi', async () => {
  let n = 0;
  const r = await scan({ balanceSheet: async () => { n++; return bal(); } }, undefined, 'BBB');
  assert.equal(n, 0);
  assert.equal(r.f.BBB.roic, null);
});

test('fundscan: tong quan loi, nganh lay tu ban cu -> chung khoan van khong co ROIC', async () => {
  const r = await scan({ overview: err('tool_error') }, { AAA: { indId: '8700' } });
  assert.equal(r.f.AAA.indId, '8700');
  assert.equal(r.f.AAA.roic, null);
});

// ---------- model, evaluate, view ----------

test('model + view: roic noi tiep danh sach, nhom Hieu qua, mac dinh tu 12%, co ghi chu', () => {
  assert.deepEqual(FUND_METRICS.slice(-8, -6), ['roic', 'roicQ']);
  assert.ok(FUND_GROUPS.find((g) => g.label === 'Hiệu quả').metrics.includes('roic'));
  assert.deepEqual(fundDefaults('roic'), { min: 12, max: null });
  assert.deepEqual(FUND_INFO.roic, { label: 'ROIC', unit: '%' });
  const note = rowNote({ type: 'fund', metric: 'roic', min: 12, max: null });
  assert.match(note, /không trừ tiền mặt/);
  assert.match(note, /Ngân hàng không có số liệu này/);
  assert.match(note, /chứng khoán, bảo hiểm/);
});

test('evaluate: dat/khong dat; ban du lieu cu chua co ROIC -> khong dat, khong vo', () => {
  const ev = (f) => evalCondition({ id: 'x', on: true, type: 'fund', metric: 'roic', min: 12, max: null }, { t: 'X', ex: 'HOSE', d: null, w: null, m: null, f }, {}, { withValue: true }).pass;
  assert.equal(ev({ roic: 12 }), true);
  assert.equal(ev({ roic: 11.9 }), false);
  assert.equal(ev({ roic: null }), false);
  assert.equal(ev({}), false);
});

test('roicQ: n quy lien tiep deu trong khoang, mac dinh tu 12% trong 4 quy', () => {
  const c = { id: 'x', on: true, type: 'fund', metric: 'roicQ', ...fundDefaults('roicQ') };
  assert.deepEqual(fundDefaults('roicQ'), { min: 12, max: null, n: 4 });
  assert.ok(FUND_GROUPS.find((g) => g.label === 'Tăng trưởng').metrics.includes('roicQ'));
  const ev = (f, o = {}) => evalCondition({ ...c, ...o }, { t: 'X', ex: 'HOSE', d: null, w: null, m: null, f }, {}, { withValue: true });
  const roic = [15, 14, 13, 12, 9, null, null, null];
  assert.deepEqual([ev({ gq: { roic } }).pass, ev({ gq: { roic } }).value], [true, 12]);
  assert.equal(ev({ gq: { roic } }, { n: 5 }).pass, false);
  assert.equal(ev({ gq: { roic: [15, null, 13, 12] } }).pass, false); // a gap never passes
  assert.equal(ev({ roic: 15, gq: { roe: [15, 15, 15, 15] } }).pass, false); // older data without the series
  assert.equal(ev({}).pass, false);
  assert.equal(describeCondition(c), 'ROIC 4 quý liên tiếp ≥ 12%');
  assert.match(rowNote(c), /thấp nhất trong n quý.*4 quý liền trước.*Ngân hàng không có số liệu này/);
});

test('fundRows: dong ROIC cho cong ty, gach ngang khi thieu, ngan hang khong co dong nay', () => {
  const row = (f) => fundRows({ f, mc: null }).find(([k]) => k === 'ROIC %')?.[1];
  assert.equal(row({ roic: 14.26 }), '14,3');
  assert.equal(row({}), row({ roic: null }));
  assert.doesNotMatch(row({}), /\d|NaN|undefined/);
  assert.equal(row({ npl: 1, nim: 3 }), undefined);
});
