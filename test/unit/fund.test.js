import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { isBank, computeFund, overviewFields, parseDivDate, divYield, shareDiv, listedSince, formatQuarter, quarterLabels } from '../../src/shared/fund.js';

const fx = (n) => JSON.parse(readFileSync(new URL(`../fixtures/fund/${n}.json`, import.meta.url), 'utf8'));
const NOW = 1_800_000_000_000;
const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);
const row = (year, quarter, o = {}) => ({ year, quarter, ...o });

test('isBank dua tren loanOnDeposit/badDebtPercentage', () => {
  assert.equal(isBank(fx('ratio-bank')), true);
  assert.equal(isBank(fx('ratio-nonbank')), false);
  assert.equal(isBank({ loanOnDeposit: 0.8 }), true);
  assert.equal(isBank({ badDebtPercentage: 0.01 }), true);
  assert.equal(isBank(null), false);
});

test('doanh nghiep thuong: day du chi so', () => {
  const f = computeFund({ ratio: fx('ratio-nonbank'), fin: fx('fin-nonbank'), cash: fx('cash'), div: fx('div') }, NOW);
  near(f.pe, 15.5); near(f.pb, 3.1); near(f.evEbitda, 9.2); near(f.roe, 20); near(f.growth5y, 15);
  near(f.de, 0.7); near(f.ebitInt, 8.5); near(f.netProfit, 400);
  near(f.roa, 12); near(f.grossMargin, 35); near(f.netMargin, 13); near(f.debtEq, 0.4);
  near(f.epsGrowth, 25);
  near(f.cfo, 500); near(f.fcf, 400); near(f.cfoProfit, 1.25);
  for (const k of ['npl', 'coverage', 'nim', 'cir', 'ldr', 'loanGrowth']) assert.equal(f[k], null, k);
  assert.deepEqual(f.div, [{ date: '2026-06-20', pct: 0.1 }, { date: '2025-12-10', pct: 0.1 }]);
  assert.equal(f.at, NOW);
});

test('epsGrowth: nam truoc <=0, thieu quy, ghep theo nam/quy', () => {
  const ratio = fx('ratio-nonbank');
  const base = fx('fin-nonbank').result;
  const g = (fin) => computeFund({ ratio, fin, cash: null, div: null }, NOW).epsGrowth;
  near(g(base), 25);
  near(g(base.slice().reverse().reverse()), 25);
  assert.equal(g(base.map((r) => (r.year === 2025 && r.quarter === 3 ? { ...r, earningPerShare: 0 } : r))), null);
  assert.equal(g(base.map((r) => (r.year === 2025 && r.quarter === 3 ? { ...r, earningPerShare: -5 } : r))), null);
  assert.equal(g(base.slice(0, 4)), null);
  assert.equal(g(base.filter((r) => !(r.year === 2025 && r.quarter === 3))), null);
  assert.equal(g([]), null);
  assert.equal(g(null), null);
});

test('cfo/fcf/cfoProfit', () => {
  const ratio = fx('ratio-nonbank');
  const cash = fx('cash').result;
  const c = (rows, r = ratio) => computeFund({ ratio: r, fin: null, cash: rows, div: null }, NOW);
  const f = c(cash);
  assert.deepEqual([f.cfo, f.fcf, f.cfoProfit], [500, 400, 1.25]);
  const z = c(cash, { ...ratio, netProfit: 0 });
  assert.deepEqual([z.cfo, z.fcf, z.cfoProfit], [500, 400, null]);
  assert.equal(c(cash, { ...ratio, netProfit: -10 }).cfoProfit, null);
  const three = c(cash.slice(0, 3));
  assert.deepEqual([three.cfo, three.fcf, three.cfoProfit], [null, null, null]);
  // khong lien tiep (thieu 2026Q2)
  const gap = c([cash[0], cash[2], cash[3], cash[4]]);
  assert.deepEqual([gap.cfo, gap.fcf, gap.cfoProfit], [null, null, null]);
  // gia tri khong hop le
  const bad = c(cash.map((r, i) => (i === 1 ? { ...r, investCost: null } : r)));
  assert.deepEqual([bad.cfo, bad.fcf, bad.cfoProfit], [null, null, null]);
  // mang tran (khong boc)
  assert.equal(c(cash).cfo, 500);
});

test('ngan hang', () => {
  const f = computeFund({ ratio: fx('ratio-bank'), fin: fx('fin-bank'), cash: null, div: null }, NOW);
  near(f.npl, 1.2); near(f.coverage, 140); near(f.nim, 3.1); near(f.cir, 32); near(f.ldr, 85); near(f.loanGrowth, 14);
  near(f.roa, 1.8); near(f.epsGrowth, 25);
  for (const k of ['de', 'debtEq', 'grossMargin', 'netMargin', 'cfo', 'fcf', 'cfoProfit']) assert.equal(f[k], null, k);
  near(f.roe, 22); near(f.pe, 9); assert.equal(f.evEbitda, null); assert.equal(f.ebitInt, null);
});

test('doanh nghiep khong phai ngan hang: npl null', () => {
  const f = computeFund({ ratio: fx('ratio-nonbank'), fin: [row(2026, 3, { nonPerformingLoans: 0.012, earningPerShare: 1 })], cash: null, div: null }, NOW);
  assert.equal(f.npl, null);
});

test('gia tri rac thanh null', () => {
  const f = computeFund({ ratio: { priceToEarning: NaN, priceToBook: Infinity, roe: undefined, netProfit: 'x' }, fin: null, cash: null, div: null }, NOW);
  for (const k of ['pe', 'pb', 'roe', 'netProfit', 'roa', 'epsGrowth', 'cfo']) assert.equal(f[k], null, k);
  const empty = computeFund({}, NOW);
  assert.equal(empty.pe, null);
  assert.equal(empty.div, null);
});

test('div: boc wrapper, chi lay cash', () => {
  const f = computeFund({ ratio: null, fin: null, cash: null, div: fx('div') }, NOW);
  assert.equal(f.div.length, 2);
  assert.deepEqual(computeFund({ div: [] }, NOW).div, []);
  assert.equal(computeFund({ div: null }, NOW).div, null);
  assert.equal(computeFund({ div: { listDividendPaymentHis: [] } }, NOW).div.length, 0);
});

test('divYield', () => {
  // brief's example used 2025-12-10, which is 371 days before the session, so 2025-12-20 is used here.
  const d = [{ date: '2026-06-20', pct: 0.1 }, { date: '2025-12-20', pct: 0.1 }];
  assert.ok(Math.abs(divYield([{ date: '2026-06-20', pct: 0.1 }, { date: '2025-12-10', pct: 0.1 }], 48350, '2026-12-16') - 1000 / 48350 * 100) < 0.01);
  near(divYield(d, 48350, '2026-12-16'), 2000 / 48350 * 100, 0.01);
  // cua so 365 ngay tinh ca phien: 2025-12-17 (364 ngay truoc) tinh, 2025-12-16 (dung 1 nam) khong,
  // de co tuc hang nam cung ngay khong bi cong hai lan
  assert.equal(divYield([{ date: '2025-12-17', pct: 0.1 }], 10000, '2026-12-16'), 10);
  assert.equal(divYield([{ date: '2025-12-16', pct: 0.1 }], 10000, '2026-12-16'), 0);
  near(divYield([{ date: '2025-12-16', pct: 0.1 }, { date: '2026-12-16', pct: 0.1 }], 10000, '2026-12-16'), 10, 1e-9);
  assert.equal(divYield([{ date: '2026-12-17', pct: 0.1 }], 10000, '2026-12-16'), 0);
  assert.equal(divYield([], 10000, '2026-12-16'), 0);
  assert.equal(divYield(null, 10000, '2026-12-16'), null);
  assert.equal(divYield(d, 0, '2026-12-16'), null);
  assert.equal(divYield(d, -5, '2026-12-16'), null);
  assert.equal(divYield(d, NaN, '2026-12-16'), null);
  assert.equal(divYield(d, 48350, null), null);
});

test('divYield bo co tuc truoc ngay niem yet (TCBS ghi ngay gia 31/12)', () => {
  // Giong HPA: niem yet dau 2026; TCBS ghi cac dot chi truoc niem yet voi ngay 31/12/yy.
  const hpa = [
    { date: '2026-11-11', pct: 0.18 }, { date: '2026-05-18', pct: 0.21 },
    { date: '2025-12-31', pct: 0.536 }, { date: '2024-12-31', pct: 0.372 },
  ];
  near(divYield(hpa, 23350, '2026-12-18', '2026-03-01'), (0.18 + 0.21) * 10000 / 23350 * 100);
  // khong co ngay niem yet (du lich su): giu nguyen hanh vi cu
  near(divYield(hpa, 23350, '2026-12-18', null), (0.18 + 0.21 + 0.536) * 10000 / 23350 * 100);
  near(divYield(hpa, 23350, '2026-12-18'), (0.18 + 0.21 + 0.536) * 10000 / 23350 * 100);
  // co tuc dung ngay phien dau van tinh
  near(divYield([{ date: '2026-06-01', pct: 0.1 }], 10000, '2026-12-18', '2026-06-01'), 10);
});

test('listedSince: chi tra phien dau khi chuoi ngan hon cua so tai', () => {
  const mk = (n) => ({ date: Array.from({ length: n }, (_, i) => `d${i}`) });
  assert.equal(listedSince(mk(120)), 'd0');
  assert.equal(listedSince(mk(249)), 'd0');
  assert.equal(listedSince(mk(250)), null);
  assert.equal(listedSince(mk(0)), null);
  assert.equal(listedSince(null), null);
});

test('parseDivDate: nam 2 chu so la 20yy', () => {
  assert.equal(parseDivDate('15/06/26'), '2026-06-15');
  assert.equal(parseDivDate('01/01/99'), '2099-01-01');
  assert.equal(parseDivDate('5/6/26'), '2026-06-05');
  assert.equal(parseDivDate('15/06/2026'), '2026-06-15');
  assert.equal(parseDivDate('xx'), null);
  assert.equal(parseDivDate(null), null);
});

test('overviewFields: trims and caps, rejects bad industry ids', () => {
  assert.deepEqual(overviewFields({ shortName: '  FPT Corp ', industry: 'Công nghệ Thông tin', industryIdLevel2: '9500' }),
    { name: 'FPT Corp', ind: 'Công nghệ Thông tin', indId: '9500', foreign: null });
  assert.equal(overviewFields({ shortName: 'x'.repeat(90) }).name.length, 80);
  assert.equal(overviewFields({ industry: 'y'.repeat(70) }).ind.length, 60);
  for (const bad of ['95', '95000', 9500, 'abcd', '', null]) assert.equal(overviewFields({ industryIdLevel2: bad }).indId, null);
  // TCBS drops the leading zero of ICB 0500 (Dầu khí): '500' must become '0500', not be lost.
  assert.equal(overviewFields({ industry: 'Dầu khí', industryIdLevel2: '500' }).indId, '0500');
  assert.deepEqual(overviewFields({ shortName: '   ', industry: 42 }), { name: null, ind: null, indId: null, foreign: null });
  assert.deepEqual(overviewFields(null), { name: null, ind: null, indId: null, foreign: null });
});
test('computeFund carries name/ind/indId from ov, nulls without ov', () => {
  const inputs = { ratio: fx('ratio-nonbank'), fin: fx('fin-nonbank'), cash: fx('cash'), div: fx('div') };
  const r = computeFund({ ...inputs, ov: { shortName: 'FPT Corp', industry: 'Công nghệ Thông tin', industryIdLevel2: '9500' } }, NOW);
  assert.deepEqual([r.name, r.ind, r.indId], ['FPT Corp', 'Công nghệ Thông tin', '9500']);
  const n = computeFund({ ...inputs }, NOW);
  assert.deepEqual([n.name, n.ind, n.indId], [null, null, null]);
  assert.equal(n.pe, r.pe);
});

test('divShare: chi lay dong chia co phieu (TCBS ghi share, tai lieu ghi stock); div van chi tien mat', () => {
  const raw = { listDividendPaymentHis: [
    { exerciseDate: '27/11/26', cashDividendPercentage: 0.1, issueMethod: 'cash' },
    { exerciseDate: '05/07/23', cashDividendPercentage: 0.15, issueMethod: 'share' },
    { exerciseDate: '13/06/22', cashDividendPercentage: 0.2, issueMethod: 'stock' },
    { exerciseDate: 'xx', cashDividendPercentage: 0.2, issueMethod: 'share' },
  ] };
  const f = computeFund({ div: raw }, NOW);
  assert.deepEqual(f.div, [{ date: '2026-11-27', pct: 0.1 }]);
  assert.deepEqual(f.divShare, [{ date: '2023-07-05', pct: 0.15 }, { date: '2022-06-13', pct: 0.2 }]);
  assert.equal(computeFund({ div: null }, NOW).divShare, null);
  assert.deepEqual(computeFund({ div: [] }, NOW).divShare, []);
});

test('shareDiv: tong % chia co phieu trong 3 nam (1095 ngay) den phien', () => {
  const rows = [{ date: '2023-12-22', pct: 0.15 }, { date: '2023-12-21', pct: 0.2 }, { date: '2026-06-01', pct: 0.1 }, { date: '2026-12-21', pct: 0.3 }];
  // 2023-12-22 counts; 2023-12-21 is exactly 1095 days back and drops out (same edge rule as divYield); 2026-12-21 is after the session
  near(shareDiv(rows, '2026-12-20'), 25);
  assert.equal(shareDiv([], '2026-12-20'), 0);
  assert.equal(shareDiv(null, '2026-12-20'), null);
  assert.equal(shareDiv(undefined, '2026-12-20'), null); // fund data scanned before this field existed
  assert.equal(shareDiv(rows, null), null);
  // listed inside the window: placeholder rows before the first bar are dropped
  near(shareDiv([{ date: '2025-12-31', pct: 0.5 }, { date: '2026-10-01', pct: 0.1 }], '2026-12-18', '2026-08-01'), 10);
});

// ---------- Tang truong theo quy / theo nam: gq, cagr ----------

// n quarters, newest first, ending at 2026 Q3; fn(i) = fields of the quarter i steps back.
const quarters = (n, fn, endY = 2026, endQ = 3) => Array.from({ length: n }, (_, i) => {
  const k = endY * 4 + (endQ - 1) - i;
  return { year: Math.floor(k / 4), quarter: (k % 4) + 1, ...fn(i) };
});
const NB = { ticker: 'AAA', priceToEarning: 10 };
const BK = { ticker: 'BBB', loanOnDeposit: 0.8 };
const OLD_KEYS = ['pe', 'pb', 'roe', 'growth5y', 'de', 'ebitInt', 'evEbitda', 'roa', 'epsGrowth', 'debtEq', 'grossMargin', 'netMargin',
  'cfo', 'fcf', 'cfoProfit', 'npl', 'coverage', 'nim', 'cir', 'ldr', 'loanGrowth', 'netProfit'];

test('gq/cagr: cac truong cu ra y het khi fin dai 24 quy hay ngan 7 quy', () => {
  const short = fx('fin-nonbank').result;
  const long = [...short, ...quarters(17, (i) => ({ earningPerShare: 500 + i, roa: 0.02, grossProfitMargin: 0.1, postTaxMargin: 0.05, debtOnEquity: 9 }), 2025, 0)];
  const a = computeFund({ ratio: fx('ratio-nonbank'), fin: short, cash: fx('cash'), div: fx('div') }, NOW);
  const b = computeFund({ ratio: fx('ratio-nonbank'), fin: long, cash: fx('cash'), div: fx('div') }, NOW);
  assert.equal(long.length, 24);
  for (const k of OLD_KEYS) assert.deepEqual(b[k], a[k], k);
  assert.deepEqual(b.div, a.div);
  assert.equal(b.epsGrowth, 25);
});

test('gq/cagr: du lieu day du, tang deu', () => {
  const g = 1.1;
  const fin = quarters(24, (i) => ({ earningPerShare: 1000 * g ** -i, roe: 0.2, grossProfitMargin: 0.3, postTaxMargin: 0.1 }));
  const inc = quarters(24, (i) => ({ revenue: i < 4 ? 400 : 200, shareHolderIncome: i < 4 ? 200 : 100 }));
  const f = computeFund({ ratio: NB, fin, inc }, NOW);
  assert.deepEqual(Object.keys(f.gq), ['eps', 'profit', 'revenue', 'roe', 'gm', 'nm', 'roic', 'cfo', 'fcf', 'dInv', 'dRec', 'last']);
  for (const k of Object.keys(f.gq)) if (k !== 'last') assert.equal(f.gq[k].length, 8, k);
  for (const k of Object.keys(f.cagr)) assert.equal(f.cagr[k].length, 5, k);
  for (let i = 0; i < 8; i++) {
    near(f.gq.eps[i], 46.41, 0.006);
    near(f.gq.profit[i], i < 4 ? 100 : 0);
    near(f.gq.revenue[i], i < 4 ? 100 : 0);
    near(f.gq.roe[i], 20); near(f.gq.gm[i], 30); near(f.gq.nm[i], 10);
  }
  for (let n = 1; n <= 5; n++) near(f.cagr.eps[n - 1], 46.41, 0.006);
  // TTM now 800; TTM 4 quarters back 400; 8 back and further 400 each.
  near(f.cagr.profit[0], 100);
  near(f.cagr.profit[1], (Math.sqrt(2) - 1) * 100, 0.006);
  near(f.cagr.profit[2], ((2 ** (1 / 3)) - 1) * 100, 0.006);
  near(f.cagr.revenue[0], 100);
  near(f.cagr.revenue[4], ((2 ** (1 / 5)) - 1) * 100, 0.006);
});

test('gq/cagr: ghep theo (year, quarter), khong theo vi tri mang', () => {
  const fin = quarters(24, (i) => ({ earningPerShare: 1000 * 1.1 ** -i, roe: 0.2 }));
  const inc = quarters(24, (i) => ({ revenue: 100 + i, shareHolderIncome: i < 4 ? 200 : 100 }));
  const a = computeFund({ ratio: NB, fin, inc }, NOW);
  const b = computeFund({ ratio: NB, fin: fin.slice().reverse(), inc: inc.slice().reverse() }, NOW);
  assert.deepEqual(b.gq, a.gq);
  assert.deepEqual(b.cagr, a.cagr);
  // A missing quarter is a hole, not a shift: dropping quarter 4 back leaves later quarters where they were.
  const hole = computeFund({ ratio: NB, fin: fin.filter((_, i) => i !== 4), inc }, NOW);
  assert.equal(hole.gq.eps[4], null);   // the quarter itself
  assert.equal(hole.gq.eps[0], null);   // its year-earlier partner for the newest quarter
  assert.equal(hole.gq.roe[4], null);
  near(hole.gq.eps[1], 46.41, 0.006);
  near(hole.gq.eps[5], 46.41, 0.006);
  assert.equal(hole.cagr.eps[0], null); // needs quarter 4
  near(hole.cagr.eps[1], 46.41, 0.006);
  // TTM with a hole: the 4 quarters ending 4 back include quarter 5.
  const h2 = computeFund({ ratio: NB, fin, inc: inc.filter((_, i) => i !== 5) }, NOW);
  assert.equal(h2.cagr.profit[0], null);
  assert.equal(h2.cagr.revenue[0], null);
  near(h2.cagr.profit[1], (Math.sqrt(2) - 1) * 100, 0.006);
  assert.equal(h2.gq.profit[5], null);
  assert.equal(h2.gq.profit[2], 100);
});

test('gq/cagr: goc <= 0 va cuoi <= 0 thi null; chuoi qua ngan thi null', () => {
  const inc = (fn) => quarters(24, (i) => ({ revenue: 100, shareHolderIncome: fn(i) }));
  const eps = (fn) => quarters(24, (i) => ({ earningPerShare: fn(i) }));
  // Base (year earlier) not positive.
  let f = computeFund({ ratio: NB, fin: eps((i) => (i < 4 ? 100 : i < 8 ? 0 : -5)), inc: inc((i) => (i < 4 ? 100 : -50)) }, NOW);
  assert.equal(f.gq.eps[0], null); assert.equal(f.gq.eps[4], null);
  assert.equal(f.gq.profit[0], null);
  assert.equal(f.cagr.eps[0], null); assert.equal(f.cagr.profit[0], null);
  // End not positive: the quarterly rate is a real (negative) number, the compound rate is null.
  f = computeFund({ ratio: NB, fin: eps((i) => (i < 4 ? -10 : 100)), inc: inc((i) => (i < 4 ? -10 : 100)) }, NOW);
  near(f.gq.eps[0], -110); near(f.gq.profit[0], -110);
  for (let n = 0; n < 5; n++) assert.equal(f.cagr.eps[n], null);
  for (let n = 0; n < 5; n++) assert.equal(f.cagr.profit[n], null);
  // 7 quarters: a year-earlier comparison exists for the 3 newest only; n = 1 reaches quarter 4, n >= 2 does not.
  f = computeFund({ ratio: NB, fin: eps((i) => 100 + i).slice(0, 7), inc: null }, NOW);
  assert.deepEqual(f.gq.eps.map((x) => x !== null), [true, true, true, false, false, false, false, false]);
  assert.deepEqual(f.cagr.eps.map((x) => x !== null), [true, false, false, false, false]);
  assert.ok(f.gq.profit.every((x) => x === null));
});

test('gq/cagr: ngan hang: gm/nm null, doanh thu = totalOperationIncome, roe co', () => {
  const fin = quarters(24, (i) => ({ earningPerShare: 2000 * 1.05 ** -i, roe: 0.18, grossProfitMargin: 0.9, postTaxMargin: 0.4 }));
  const inc = quarters(24, (i) => ({ totalOperationIncome: i < 4 ? 300 : 200, revenue: 7, shareHolderIncome: 50 }));
  const f = computeFund({ ratio: BK, fin, inc }, NOW);
  assert.deepEqual(f.gq.gm, Array(8).fill(null));
  assert.deepEqual(f.gq.nm, Array(8).fill(null));
  near(f.gq.roe[0], 18);
  near(f.gq.revenue[0], 50); near(f.gq.revenue[4], 0);
  near(f.gq.profit[0], 0);
  near(f.cagr.revenue[0], 50); // TTM 1200 vs 800
  assert.equal(f.grossMargin, null);
});

test('gq/cagr: khong co du lieu -> mang null, khong bia so', () => {
  for (const arg of [{ ratio: NB }, { ratio: NB, fin: [], inc: [] }, { ratio: NB, fin: null, inc: { result: [] } }, undefined]) {
    const f = computeFund(arg, NOW);
    for (const k of Object.keys(f.gq)) assert.deepEqual(f.gq[k], Array(8).fill(null), k);
    for (const k of Object.keys(f.cagr)) assert.deepEqual(f.cagr[k], Array(5).fill(null), k);
  }
  // Non-numeric values never leak through.
  const f = computeFund({ ratio: NB, fin: quarters(24, () => ({ earningPerShare: 'x', roe: null })), inc: quarters(24, () => ({ revenue: NaN, shareHolderIncome: undefined })) }, NOW);
  assert.ok(Object.entries(f.gq).filter(([k]) => k !== 'last').every(([, a]) => a.every((x) => x === null)));
});

test('gq/cagr: lam tron 2 chu so thap phan', () => {
  const fin = quarters(24, (i) => ({ earningPerShare: 1000 * (i < 4 ? 1.23456 : 1), roe: 0.123456 }));
  const f = computeFund({ ratio: NB, fin }, NOW);
  assert.equal(f.gq.eps[0], 23.46);
  assert.equal(f.gq.roe[0], 12.35);
});

test('ngan hang: chuoi quy, du phong tren loi nhuan cong 4 quy, xoa no', () => {
  const fin = quarters(12, (i) => ({ nonPerformingLoans: 0.01 + i / 1000, provisionOnNonPerformingLoans: 1.2, netInterestMargin: 0.03, costToIncome: 0.35, writeoffDebt: 0.004 }));
  const inc = quarters(12, (i) => ({ provisionExpense: i === 0 ? -40 : -20, preProvisionOperatingProfit: 100 }));
  const f = computeFund({ ratio: BK, fin, inc }, NOW);
  for (const k of ['npl', 'coverage', 'nim', 'cir', 'provRate', 'writeoff']) assert.equal(f.gq[k].length, 8, k);
  near(f.gq.npl[0], 1); near(f.gq.npl[3], 1.3); near(f.gq.coverage[0], 120); near(f.gq.nim[0], 3); near(f.gq.cir[0], 35);
  near(f.provRate, 25); // 100 / 400, not the 40 % of the last quarter
  near(f.gq.provRate[1], 20);
  near(f.writeoff, 0.4);
  assert.equal(f.gq.dInv, undefined);
  assert.equal(f.netDebtEq, null);
  const rate = (o) => computeFund({ ratio: BK, fin, inc: quarters(12, () => o) }, NOW).provRate;
  near(rate({ provisionExpense: 5, preProvisionOperatingProfit: 100 }), -5); // provisions released
  for (const p of [0, -10, null]) assert.equal(rate({ provisionExpense: -5, preProvisionOperatingProfit: p }), null);
  assert.equal(rate({ preProvisionOperatingProfit: 100 }), null);
});

test('so ngay ton kho/phai thu va no vay rong; bo theo nganh', () => {
  const fin = quarters(9, (i) => ({ daysInventory: i === 1 ? -3 : 90 + i, daysReceivable: 40 }));
  const run = (bal, indId) => computeFund({ ratio: NB, fin, bal: bal && quarters(2, (i) => (i ? { cash: 1, shortInvest: 1, shortDebt: 1, longDebt: 1, totalEquity: 1 } : bal)), ov: { industryIdLevel2: indId, industry: 'x' } }, NOW);
  const bal = { cash: 100, shortInvest: 200, shortDebt: 400, longDebt: 100, totalEquity: 1000 };
  const f = run(bal, '2700');
  assert.deepEqual(f.gq.dInv.slice(0, 3), [90, null, 92]);
  assert.equal(f.gq.dRec[7], 40);
  near(f.netDebtEq, 0.2);
  near(run({ ...bal, cash: 600 }, '2700').netDebtEq, -0.3); // more cash than debt
  // debt and shortInvest null/undefined are treated as 0 when totalEquity is valid
  near(run({ ...bal, longDebt: undefined }, '2700').netDebtEq, 0.1);
  near(run({ ...bal, shortDebt: null }, '2700').netDebtEq, -0.2);
  near(run({ ...bal, shortInvest: undefined }, '2700').netDebtEq, 0.4);
  near(run({ cash: 300, shortInvest: null, shortDebt: null, longDebt: undefined, totalEquity: 1000 }, '2700').netDebtEq, -0.3);
  for (const o of [{ cash: null }, { longDebt: 'x' }, { totalEquity: 0 }, { totalEquity: -5 }, { totalEquity: null }]) assert.equal(run({ ...bal, ...o }, '2700').netDebtEq, null);
  assert.equal(run(null, '2700').netDebtEq, null);
  for (const id of ['8500', '8700', '8600']) {
    const g = run(bal, id);
    assert.equal(g.indId, id);
    assert.ok([...g.gq.dInv, ...g.gq.dRec].every((v) => v === null), id);
    assert.equal(g.netDebtEq === null, id !== '8600', id);
  }
});

test('gq.last, formatQuarter, quarterLabels', () => {
  const f = computeFund({ ratio: NB, fin: quarters(8, () => ({ roe: 0.15 })) }, NOW);
  assert.deepEqual(f.gq.last, { y: 2026, q: 3 });

  // No valid quarter -> gq.last omitted
  const empty = computeFund({ ratio: NB, fin: [], inc: [] }, NOW);
  assert.equal(empty.gq.last, undefined);
  assert.equal(Object.hasOwn(empty.gq, 'last'), false);

  // formatQuarter
  assert.equal(formatQuarter({ y: 2026, q: 3 }), 'Q3/26');
  assert.equal(formatQuarter({ y: 2025, q: 4 }), 'Q4/25');
  assert.equal(formatQuarter({ y: 2026, q: 1 }), 'Q1/26');
  assert.equal(formatQuarter(null), null);
  assert.equal(formatQuarter(undefined), null);
  assert.equal(formatQuarter({ y: 2026, q: 5 }), null);
  assert.equal(formatQuarter({ y: '2026', q: 3 }), null);

  // quarterLabels (oldest -> newest)
  assert.deepEqual(quarterLabels({ y: 2026, q: 3 }, 8), [
    'Q4/24', 'Q1/25', 'Q2/25', 'Q3/25', 'Q4/25', 'Q1/26', 'Q2/26', 'Q3/26',
  ]);
  assert.deepEqual(quarterLabels({ y: 2026, q: 1 }, 3), ['Q3/25', 'Q4/25', 'Q1/26']);
  assert.equal(quarterLabels(null, 8), null);
  assert.equal(quarterLabels({ y: 2026, q: 0 }, 8), null);
  assert.equal(quarterLabels({ y: 2026, q: 3 }, 0), null);
});

test('computeFund: fin/cash dao nguoc thu tu van ra cung ket qua; gq.last lay quy moi nhat giua fin va inc', () => {
  const fin = quarters(8, (i) => ({ earningPerShare: 1000 - i * 50, grossProfitMargin: 0.3 - i * 0.01, postTaxMargin: 0.15, roa: 0.1 }));
  const cash = quarters(8, (i) => ({ fromSale: 100 + i, investCost: -20 }));
  const a = computeFund({ ratio: NB, fin, cash }, NOW);
  const b = computeFund({ ratio: NB, fin: fin.slice().reverse(), cash: cash.slice().reverse() }, NOW);
  assert.equal(b.grossMargin, a.grossMargin);
  assert.equal(b.epsGrowth, a.epsGrowth);
  assert.equal(b.cfo, a.cfo);
  assert.equal(b.fcf, a.fcf);
  assert.deepEqual(b.gq.last, a.gq.last);

  const staleFin = quarters(8, () => ({ roe: 0.15 }), 2020, 4);
  const freshInc = quarters(8, () => ({ revenue: 100, shareHolderIncome: 20 }), 2026, 3);
  const c = computeFund({ ratio: NB, fin: staleFin, inc: freshInc }, NOW);
  assert.deepEqual(c.gq.last, { y: 2026, q: 3 });
});

test('roicOf: shortDebt/longDebt null hoac undefined duoc coi la 0 khi totalEquity hop le', () => {
  const inc = quarters(12, () => ({ operationProfit: 25, preTaxProfit: 25, postTaxProfit: 20 }));
  const balNoDebt = quarters(12, () => ({ totalEquity: 1000, shortDebt: null, longDebt: undefined }));
  const f = computeFund({ ratio: NB, inc, bal: balNoDebt }, NOW);
  // TTM op = 100, effective tax = 20%, NOPAT = 80, avg capital = 1000 -> ROIC = 8%
  near(f.roic, 8);
  near(f.gq.roic[0], 8);
  // Garbage debt string still invalidates capital -> null
  const balBadDebt = quarters(12, () => ({ totalEquity: 1000, shortDebt: 'x', longDebt: 0 }));
  assert.equal(computeFund({ ratio: NB, inc, bal: balBadDebt }, NOW).roic, null);
  // Missing totalEquity still invalidates capital -> null
  const balNoEq = quarters(12, () => ({ totalEquity: null, shortDebt: 0, longDebt: 0 }));
  assert.equal(computeFund({ ratio: NB, inc, bal: balNoEq }, NOW).roic, null);
});

test('corePe: yeu cau core > 0 (khong tinh P/E cot loi am khi lai bat thuong keo preTax > 0)', () => {
  const ratio = { ticker: 'AAA', priceToEarning: 10 };
  const incLoss = quarters(4, () => ({ operationProfit: -10, interestExpense: -5, preTaxProfit: 20 }));
  const fLoss = computeFund({ ratio, inc: incLoss }, NOW);
  near(fLoss.coreProfit, -60);
  assert.equal(fLoss.corePe, null);

  const incZero = quarters(4, () => ({ operationProfit: 5, interestExpense: -5, preTaxProfit: 20 }));
  const fZero = computeFund({ ratio, inc: incZero }, NOW);
  assert.equal(fZero.coreProfit, 0);
  assert.equal(fZero.corePe, null);

  const incPos = quarters(4, () => ({ operationProfit: 30, interestExpense: -10, preTaxProfit: 40 }));
  const fPos = computeFund({ ratio, inc: incPos }, NOW);
  near(fPos.coreProfit, 80);
  near(fPos.corePe, 20); // pe 10 * preTax 160 / core 80
});

test('gq: dong bo lastQ khi cac bang BCTC ve lech quy (pad null o dau chuoi)', () => {
  // inc at Q3/26, fin and cash lag by 1 quarter (Q2/26)
  const inc = quarters(12, (i) => ({
    revenue: 100,
    shareHolderIncome: i < 4 ? 200 : 100,
    operationProfit: 25,
    preTaxProfit: 25,
    postTaxProfit: 20,
  }), 2026, 3);
  const fin = quarters(12, (i) => ({
    earningPerShare: 1000,
    roe: 0.2 + i * 0.01,
    grossProfitMargin: 0.3,
    postTaxMargin: 0.1,
    daysInventory: 50 + i,
    daysReceivable: 30 + i,
  }), 2026, 2);
  const cash = quarters(12, () => ({ fromSale: 100, investCost: -20 }), 2026, 2);
  const bal = quarters(12, () => ({ totalEquity: 1000, shortDebt: 0, longDebt: 0 }), 2026, 3);

  const f = computeFund({ ratio: NB, fin, inc, cash, bal }, NOW);
  assert.deepEqual(f.gq.last, { y: 2026, q: 3 });
  // inc-based series are aligned at index 0
  near(f.gq.profit[0], 100);
  near(f.gq.revenue[0], 0);
  near(f.gq.roic[0], 8);
  // fin-based series padded with 1 null at index 0
  assert.equal(f.gq.roe[0], null);
  near(f.gq.roe[1], 20);
  assert.equal(f.gq.gm[0], null);
  near(f.gq.gm[1], 30);
  assert.equal(f.gq.nm[0], null);
  near(f.gq.nm[1], 10);
  assert.equal(f.gq.eps[0], null);
  near(f.gq.eps[1], 0);
  assert.equal(f.gq.dInv[0], null);
  assert.equal(f.gq.dInv[1], 50);
  assert.equal(f.gq.dRec[0], null);
  assert.equal(f.gq.dRec[1], 30);
  // cash-based series padded with 1 null at index 0
  assert.equal(f.gq.cfo[0], null);
  near(f.gq.cfo[1], 400);
  assert.equal(f.gq.fcf[0], null);
  near(f.gq.fcf[1], 320);

  // Reverse: fin at Q3/26, inc lags 1 quarter (Q2/26) and cash lags 2 quarters (Q1/26)
  const f2 = computeFund({
    ratio: NB,
    fin: quarters(12, () => ({ roe: 0.25 }), 2026, 3),
    inc: quarters(12, () => ({ revenue: 100, shareHolderIncome: 50, operationProfit: 25, preTaxProfit: 25, postTaxProfit: 20 }), 2026, 2),
    cash: quarters(12, () => ({ fromSale: 100, investCost: -20 }), 2026, 1),
    bal: quarters(12, () => ({ totalEquity: 1000, shortDebt: 0, longDebt: 0 }), 2026, 2),
  }, NOW);
  assert.deepEqual(f2.gq.last, { y: 2026, q: 3 });
  near(f2.gq.roe[0], 25);
  assert.equal(f2.gq.profit[0], null);
  near(f2.gq.profit[1], 0);
  assert.equal(f2.gq.roic[0], null);
  near(f2.gq.roic[1], 8);
  near(f2.roic, 8); // scalar keeps latest reported value
  assert.deepEqual(f2.gq.cfo.slice(0, 3), [null, null, 400]);

  // cash newer than fin and inc -> lastQ follows cash, fin/inc padded with 1 null
  const f3 = computeFund({
    ratio: NB,
    fin: quarters(12, () => ({ roe: 0.18 }), 2026, 2),
    inc: quarters(12, () => ({ revenue: 100, shareHolderIncome: 50 }), 2026, 2),
    cash: quarters(12, () => ({ fromSale: 100, investCost: -20 }), 2026, 3),
  }, NOW);
  assert.deepEqual(f3.gq.last, { y: 2026, q: 3 });
  near(f3.gq.cfo[0], 400);
  assert.equal(f3.gq.roe[0], null);
  near(f3.gq.roe[1], 18);
  assert.equal(f3.gq.profit[0], null);
  near(f3.gq.profit[1], 0);

  // stale fin (> GQ_LEN behind inc) -> all fin series null
  const fStale = computeFund({
    ratio: NB,
    fin: quarters(8, () => ({ roe: 0.15 }), 2020, 4),
    inc: quarters(8, () => ({ revenue: 100, shareHolderIncome: 20 }), 2026, 3),
  }, NOW);
  assert.deepEqual(fStale.gq.last, { y: 2026, q: 3 });
  assert.deepEqual(fStale.gq.roe, Array(8).fill(null));
});

test('gq: ngan hang dong bo lastQ khi inc ve cham hon fin', () => {
  const fin = quarters(12, () => ({ nonPerformingLoans: 0.015, roe: 0.18, writeoffDebt: 0.005 }), 2026, 3);
  const inc = quarters(12, () => ({ provisionExpense: -20, preProvisionOperatingProfit: 100, totalOperationIncome: 200, shareHolderIncome: 50 }), 2026, 2);
  const f = computeFund({ ratio: BK, fin, inc }, NOW);
  assert.deepEqual(f.gq.last, { y: 2026, q: 3 });
  near(f.gq.npl[0], 1.5);
  near(f.gq.writeoff[0], 0.5);
  assert.equal(f.gq.provRate[0], null);
  near(f.gq.provRate[1], 20);
  near(f.provRate, 20); // scalar keeps latest reported value
});


