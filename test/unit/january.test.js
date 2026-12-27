// Dau nam: quy moi nhat van la Q3 nam truoc cho toi khi co bao cao Q4, nen khoang nam hoi TCBS phai lui them mot nam.
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { createTcbsClient } from '../../scanner/tcbs.mjs';
import { runFund } from '../../scanner/fundscan.mjs';

const quarters = (year, quarter) => {
  const out = [];
  for (let i = year * 4 + quarter - 1; i >= 2015 * 4; i--) {
    const g = 1.02 ** (i - 8060);
    out.push({
      year: Math.floor(i / 4), quarter: (i % 4) + 1,
      earningPerShare: 1000 * g, roe: 0.2, bookValuePerShare: 15000 * g, shareHolderIncome: 100 * g,
      revenue: 1000 * g, operationProfit: 130 * g, preTaxProfit: 125 * g, postTaxProfit: 100 * g, interestExpense: -5,
      fromSale: 120 * g, investCost: -30 * g, totalEquity: 2000 * g, shortDebt: 100, longDebt: 100,
    });
  }
  return out;
};

// Like TCBS: only rows from `fromYear` on.
const mcp = (all) => ({
  async call(tool, args) {
    let p = {};
    if (tool === 'getStockRatio') p = { ticker: args.ticker, netProfit: 400, priceToEarning: 10, priceToBook: 2, roe: 0.2 };
    else if (/ForNonBank$/.test(tool)) p = all.filter((r) => r.year >= args.fromYear);
    else if (tool === 'getTickerOverview') p = { shortName: 'X', industry: 'Y', industryIdLevel2: '1700' };
    return { content: [{ type: 'text', text: JSON.stringify(p) }] };
  },
});

for (const [day, year, quarter] of [['2026-12-19', 2026, 3], ['2027-01-09', 2026, 3], ['2027-02-13', 2026, 4], ['2027-05-01', 2027, 1], ['2028-01-08', 2027, 3]]) {
  test(`fund scan ${day}, newest report Q${quarter}/${year}: cash flow, 5-year growth and ROIC all have data`, async () => {
    const nowMs = Date.parse(`${day}T03:00:00Z`);
    mock.timers.enable({ apis: ['Date'], now: nowMs });
    try {
      const { f, failed } = await runFund({ client: createTcbsClient(mcp(quarters(year, quarter))), tickers: ['AAA'], nowMs, prev: {} });
      assert.equal(failed.length, 0);
      const r = f.AAA;
      for (const k of ['cfo', 'fcf', 'cfoProfit', 'roic']) assert.ok(Number.isFinite(r[k]), `${k}=${r[k]}`);
      for (const k of ['eps', 'profit', 'revenue']) assert.ok(r.cagr[k].length === 5 && r.cagr[k].every(Number.isFinite), `cagr.${k}=${r.cagr[k]}`);
      for (const k of ['roic', 'cfo', 'fcf']) assert.ok(r.gq[k].length === 8 && r.gq[k].every(Number.isFinite), `gq.${k}=${r.gq[k]}`);
      for (const k of ['profit', 'cfo', 'fcf']) assert.ok(r.yr[k].length === 5 && r.yr[k].every(Number.isFinite), `yr.${k}=${r.yr[k]}`);
    } finally { mock.timers.reset(); }
  });
}

test('fund scan khi TCBS cat finRatio 8 quy tu fromYear: van lay du den Q3/2026 (khong ket Q4/2020)', async () => {
  const nowMs = Date.parse('2026-12-27T03:00:00Z');
  mock.timers.enable({ apis: ['Date'], now: nowMs });
  try {
    const all = quarters(2026, 3);
    const cappedMcp = {
      async call(tool, args) {
        let p = {};
        if (tool === 'getStockRatio') p = { ticker: args.ticker, netProfit: 400, priceToEarning: 10, priceToBook: 2, roe: 0.2 };
        else if (tool === 'getFinancialRatioForNonBank') {
          const asc = all.filter((r) => r.year >= args.fromYear).reverse();
          p = { result: asc.slice(0, 8).reverse() };
        } else if (/ForNonBank$/.test(tool)) p = all.filter((r) => r.year >= args.fromYear);
        else if (tool === 'getTickerOverview') p = { shortName: 'X', industry: 'Y', industryIdLevel2: '1700' };
        return { content: [{ type: 'text', text: JSON.stringify(p) }] };
      },
    };
    const { f, failed } = await runFund({ client: createTcbsClient(cappedMcp), tickers: ['AAA'], nowMs, prev: {} });
    assert.equal(failed.length, 0);
    assert.deepEqual(f.AAA.gq.last, { y: 2026, q: 3 });
    assert.ok(f.AAA.cagr.eps.every(Number.isFinite));
    assert.ok(f.AAA.gq.roe.every(Number.isFinite));
  } finally { mock.timers.reset(); }
});

