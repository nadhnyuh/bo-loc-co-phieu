import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { isBank, computeFund, overviewFields, parseDivDate, divYield, shareDiv, listedSince } from '../../src/shared/fund.js';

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
    { name: 'FPT Corp', ind: 'Công nghệ Thông tin', indId: '9500' });
  assert.equal(overviewFields({ shortName: 'x'.repeat(90) }).name.length, 80);
  assert.equal(overviewFields({ industry: 'y'.repeat(70) }).ind.length, 60);
  for (const bad of ['95', '95000', 9500, 'abcd', '', null]) assert.equal(overviewFields({ industryIdLevel2: bad }).indId, null);
  // TCBS drops the leading zero of ICB 0500 (Dầu khí): '500' must become '0500', not be lost.
  assert.equal(overviewFields({ industry: 'Dầu khí', industryIdLevel2: '500' }).indId, '0500');
  assert.deepEqual(overviewFields({ shortName: '   ', industry: 42 }), { name: null, ind: null, indId: null });
  assert.deepEqual(overviewFields(null), { name: null, ind: null, indId: null });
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
