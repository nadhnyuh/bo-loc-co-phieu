import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runFund } from '../../scanner/fundscan.mjs';

const NOW = Date.parse('2026-12-16T09:00:00Z');
const noSleep = async () => {};
const quarters = (n, extra = {}) => Array.from({ length: n }, (_, i) => ({ year: 2026, quarter: 4 - i, fromSale: 100, investCost: -40, ...extra }));

function fake(overrides = {}) {
  const log = [];
  const rec = (name, fn) => async (t, ...a) => { log.push(`${name}:${t}`); return fn(t, ...a); };
  const client = {
    ratio: rec('ratio', async (t) => {
      if (t === 'VCB') return { ticker: t, loanOnDeposit: 0.8, roe: 0.2, priceToEarning: 12, netProfit: 30000 };
      if (t === 'BAD') throw Object.assign(new Error('boom'), { code: 'tool_error' });
      return { ticker: t, roe: 0.15, priceToEarning: 10, priceToBook: 2, netProfit: 400 };
    }),
    finRatio: rec('fin', async (t, bank) => {
      if (t === 'SSI') return [];
      return { result: [{ year: 2026, quarter: 4, roa: 0.05, grossProfitMargin: 0.3, postTaxMargin: 0.1, netInterestMargin: 0.03, ...(bank ? {} : {}) }] };
    }),
    cashFlow: rec('cash', async (t) => (t === 'SSI' ? [] : { result: quarters(4) })),
    incomeStatement: rec('inc', async (t, bank) => {
      if (t === 'SSI') return [];
      return { result: [{ year: 2026, quarter: 4, revenue: 200, totalOperationIncome: 900, shareHolderIncome: 50 }, { year: 2025, quarter: 4, revenue: 100, totalOperationIncome: 600, shareHolderIncome: 25 }] };
    }),
    balanceSheet: rec('bal', async () => []),
    dividends: rec('div', async () => ({ listDividendPaymentHis: [] })),
    largeHolders: rec('lh', async (t) => (t === 'SSI' ? [] : { listShareHolder: [{ ticker: 'SCIC', name: 'SCIC', ownPercent: 0.1 }, { ticker: t, name: 'Cá nhân', ownPercent: 0.2 }] })),
    overview: rec('ov', async (t) => ({ shortName: 'Tên ' + t, industry: 'Ngành A', industryIdLevel2: '1000' })),
    ...overrides,
  };
  return { client, log };
}

test('FPT NonBank: du bon loi goi theo thu tu; computeFund nhan nowMs', async () => {
  const { client, log } = fake();
  const r = await runFund({ client, tickers: ['FPT'], nowMs: NOW, sleep: noSleep });
  assert.deepEqual(log, ['ratio:FPT', 'fin:FPT', 'cash:FPT', 'inc:FPT', 'bal:FPT', 'div:FPT', 'lh:FPT', 'ov:FPT']);
  assert.equal(r.loaded, 1);
  assert.deepEqual(r.failed, []);
  assert.equal(r.f.FPT.at, NOW);
  assert.equal(r.f.FPT.pe, 10);
  assert.equal(r.f.FPT.cfo, 400);
  assert.equal(r.f.FPT.grossMargin, 30);
  // incomeStatement reaches computeFund: profit and revenue of the newest quarter vs the same quarter a year earlier.
  assert.equal(r.f.FPT.gq.profit[0], 100);
  assert.equal(r.f.FPT.gq.revenue[0], 100);
  // largeHolders reaches computeFund: SCIC 10%.
  assert.equal(r.f.FPT.stateOwn, 10);
  assert.deepEqual(r.f.FPT.stateHolders, [{ name: 'SCIC', pct: 10 }]);
});

test('VCB Bank: khong goi cash flow', async () => {
  const { client, log } = fake();
  const r = await runFund({ client, tickers: ['VCB'], nowMs: NOW, sleep: noSleep });
  assert.deepEqual(log, ['ratio:VCB', 'fin:VCB', 'inc:VCB', 'div:VCB', 'lh:VCB', 'ov:VCB']);
  assert.equal(r.f.VCB.grossMargin, null);
  assert.equal(r.f.VCB.cfo, null);
  assert.equal(r.f.VCB.nim, 3);
  assert.equal(r.f.VCB.gq.revenue[0], 50); // banks: totalOperationIncome
  assert.equal(r.f.VCB.gq.gm[0], null);
});

test('SSI NonBank rong: truong lien quan null nhung van tinh loaded', async () => {
  const { client } = fake();
  const r = await runFund({ client, tickers: ['SSI'], nowMs: NOW, sleep: noSleep });
  assert.equal(r.loaded, 1);
  assert.deepEqual(r.failed, []);
  assert.equal(r.f.SSI.grossMargin, null);
  assert.equal(r.f.SSI.cfo, null);
  assert.equal(r.f.SSI.pe, 10);
  assert.deepEqual(r.f.SSI.gq.profit, Array(8).fill(null));
  assert.deepEqual(r.f.SSI.cagr.eps, Array(5).fill(null));
});

test('ma loi -> failed (chi code), giu prev; ma khac van chay', async () => {
  const { client } = fake();
  const prev = { BAD: { pe: 1, at: 1 }, OLD: { pe: 2, at: 1 } };
  const r = await runFund({ client, tickers: ['BAD', 'FPT'], prev, nowMs: NOW, sleep: noSleep });
  assert.deepEqual(r.failed, [{ t: 'BAD', code: 'tool_error' }]);
  assert.equal(r.loaded, 1);
  assert.deepEqual(r.f.BAD, prev.BAD);
  assert.equal(r.f.OLD, undefined);
  assert.equal(r.f.FPT.pe, 10);
});

test('qua han: khong goi ma nao, skipped, giu prev', async () => {
  const { client, log } = fake();
  const prev = { FPT: { pe: 9, at: 1 } };
  const r = await runFund({ client, tickers: ['FPT', 'VCB'], prev, nowMs: NOW, deadlineMs: 1, clock: () => 5, sleep: noSleep });
  assert.equal(log.length, 0);
  assert.deepEqual(r.skipped, ['FPT', 'VCB']);
  assert.equal(r.aborted, true);
  assert.deepEqual(r.f, { FPT: prev.FPT });
  assert.equal(r.loaded, 0);
});

test('overview: plain error keeps fresh numbers and falls back to prev name/ind/indId', async () => {
  const prev = { FPT: { pe: 1, name: 'Cũ', ind: 'Ngành cũ', indId: '9500', at: 0 } };
  const { client } = fake({ overview: async () => { throw { code: 'empty' }; } });
  const r = await runFund({ client, tickers: ['FPT'], prev, nowMs: NOW, sleep: noSleep });
  assert.deepEqual([r.f.FPT.name, r.f.FPT.ind, r.f.FPT.indId], ['Cũ', 'Ngành cũ', '9500']);
  assert.equal(r.f.FPT.at, NOW);
  assert.notEqual(r.f.FPT.pe, 1);
  assert.deepEqual(r.failed, []);
});
test('overview: plain error without prev writes nulls and still counts the record', async () => {
  const { client } = fake({ overview: async () => { throw { code: 'empty' }; } });
  const r = await runFund({ client, tickers: ['FPT'], nowMs: NOW, sleep: noSleep });
  assert.deepEqual([r.f.FPT.name, r.f.FPT.ind, r.f.FPT.indId], [null, null, null]);
  assert.equal(r.loaded, 1);
});
test('overview: prev record from before 3a falls back to nulls, never undefined', async () => {
  const { client } = fake({ overview: async () => { throw { code: 'empty' }; } });
  const r = await runFund({ client, tickers: ['FPT'], prev: { FPT: { pe: 1, at: 0 } }, nowMs: NOW, sleep: noSleep });
  assert.deepEqual([r.f.FPT.name, r.f.FPT.ind, r.f.FPT.indId], [null, null, null]);
});
test('overview: unauthorized stays fatal', async () => {
  const { client } = fake({ overview: async () => { throw { code: 'unauthorized' }; } });
  const r = await runFund({ client, tickers: ['FPT'], nowMs: NOW, sleep: noSleep });
  assert.equal(r.fatal.code, 'unauthorized');
  assert.equal(r.f.FPT, undefined);
});
test('overview: retryable error is retried by the queue, not swallowed', async () => {
  let n = 0;
  const { client } = fake({ overview: async (t) => {
    if (n++ === 0) throw { code: 'rate', retryable: true };
    return { shortName: 'Tên ' + t, industry: 'Ngành A', industryIdLevel2: '1000' };
  } });
  const r = await runFund({ client, tickers: ['FPT'], nowMs: NOW, sleep: noSleep });
  assert.equal(r.f.FPT.name, 'Tên FPT');
  assert.equal(n, 2);
});

test('overview ok but empty: keeps prev name/ind/indId; new values win when present', async () => {
  const prev = { FPT: { pe: 1, name: 'Cũ', ind: 'Ngành cũ', indId: '9500', at: 0 } };
  const empty = fake({ overview: async () => ({}) });
  const r = await runFund({ client: empty.client, tickers: ['FPT'], prev, nowMs: NOW, sleep: noSleep });
  assert.deepEqual([r.f.FPT.name, r.f.FPT.ind, r.f.FPT.indId], ['Cũ', 'Ngành cũ', '9500']);
  const full = fake();
  const r2 = await runFund({ client: full.client, tickers: ['FPT'], prev, nowMs: NOW, sleep: noSleep });
  assert.deepEqual([r2.f.FPT.name, r2.f.FPT.ind, r2.f.FPT.indId], ['Tên FPT', 'Ngành A', '1000']);
});

test('incomeStatement rong (empty) -> chi so tang truong null, ma van duoc tinh', async () => {
  const { client } = fake({ incomeStatement: async () => { throw Object.assign(new Error('x'), { code: 'empty' }); } });
  const r = await runFund({ client, tickers: ['FPT'], nowMs: NOW, sleep: noSleep });
  assert.equal(r.loaded, 1);
  assert.deepEqual(r.failed, []);
  assert.deepEqual(r.f.FPT.gq.profit, Array(8).fill(null));
  assert.equal(r.f.FPT.pe, 10);
});

test('largeHolders: loi thuong -> stateOwn null (giu gia tri cu neu co), ma van duoc luu; fatal/retryable van nem', async () => {
  const boom = async () => { throw Object.assign(new Error('x'), { code: 'tool_error' }); };
  const a = fake({ largeHolders: boom });
  const r = await runFund({ client: a.client, tickers: ['FPT'], nowMs: NOW, sleep: noSleep });
  assert.deepEqual(r.failed, []);
  assert.equal(r.loaded, 1);
  assert.equal(r.f.FPT.stateOwn, null);
  assert.equal(r.f.FPT.stateHolders, null);
  assert.equal(r.f.FPT.pe, 10);
  const prev = { FPT: { pe: 1, stateOwn: 7.5, stateHolders: [{ name: 'SCIC', pct: 7.5 }], at: 0 } };
  const b = await runFund({ client: a.client, tickers: ['FPT'], prev, nowMs: NOW, sleep: noSleep });
  assert.deepEqual([b.f.FPT.stateOwn, b.f.FPT.stateHolders], [7.5, [{ name: 'SCIC', pct: 7.5 }]]);
  const fatal = fake({ largeHolders: async () => { throw { code: 'unauthorized' }; } });
  const c = await runFund({ client: fatal.client, tickers: ['FPT'], nowMs: NOW, sleep: noSleep });
  assert.equal(c.fatal.code, 'unauthorized');
  let n = 0;
  const retry = fake({ largeHolders: async () => { if (n++ === 0) throw { code: 'rate', retryable: true }; return { listShareHolder: [{ ticker: 'SCIC', name: 'SCIC', ownPercent: 0.3 }] }; } });
  const d = await runFund({ client: retry.client, tickers: ['FPT'], nowMs: NOW, sleep: noSleep });
  assert.equal(d.f.FPT.stateOwn, 30);
  assert.equal(n, 2);
});

test('incomeStatement: tool_error -> ma van duoc luu, gq/cagr toan null; fatal/retryable van nem', async () => {
  const { client } = fake({ incomeStatement: async () => { throw Object.assign(new Error('x'), { code: 'tool_error' }); } });
  const r = await runFund({ client, tickers: ['FPT', 'VCB'], nowMs: NOW, sleep: noSleep });
  assert.deepEqual(r.failed, []);
  assert.equal(r.loaded, 2);
  for (const t of ['FPT', 'VCB']) assert.equal(r.f[t].at, NOW);
  assert.deepEqual(r.f.FPT.gq.profit, Array(8).fill(null));
  assert.equal(r.f.FPT.pe, 10);
});

test('largeHolders: loi thuong -> stateOwn null (giu gia tri cu neu co), ma van duoc luu; fatal/retryable van nem', async () => {
  const boom = async () => { throw Object.assign(new Error('x'), { code: 'tool_error' }); };
  const a = fake({ largeHolders: boom });
  const r = await runFund({ client: a.client, tickers: ['FPT'], nowMs: NOW, sleep: noSleep });
  assert.deepEqual(r.failed, []);
  assert.equal(r.loaded, 1);
  assert.equal(r.f.FPT.stateOwn, null);
  assert.equal(r.f.FPT.stateHolders, null);
  assert.equal(r.f.FPT.pe, 10);
  const prev = { FPT: { pe: 1, stateOwn: 7.5, stateHolders: [{ name: 'SCIC', pct: 7.5 }], at: 0 } };
  const b = await runFund({ client: a.client, tickers: ['FPT'], prev, nowMs: NOW, sleep: noSleep });
  assert.deepEqual([b.f.FPT.stateOwn, b.f.FPT.stateHolders], [7.5, [{ name: 'SCIC', pct: 7.5 }]]);
  const fatal = fake({ largeHolders: async () => { throw { code: 'unauthorized' }; } });
  const c = await runFund({ client: fatal.client, tickers: ['FPT'], nowMs: NOW, sleep: noSleep });
  assert.equal(c.fatal.code, 'unauthorized');
  let n = 0;
  const retry = fake({ largeHolders: async () => { if (n++ === 0) throw { code: 'rate', retryable: true }; return { listShareHolder: [{ ticker: 'SCIC', name: 'SCIC', ownPercent: 0.3 }] }; } });
  const d = await runFund({ client: retry.client, tickers: ['FPT'], nowMs: NOW, sleep: noSleep });
  assert.equal(d.f.FPT.stateOwn, 30);
  assert.equal(n, 2);
});

test('incomeStatement: tool_error -> ma van duoc luu, gq/cagr toan null; fatal/retryable van nem', async () => {
  const { client } = fake({ incomeStatement: async () => { throw Object.assign(new Error('x'), { code: 'tool_error' }); } });
  const r = await runFund({ client, tickers: ['FPT', 'VCB'], nowMs: NOW, sleep: noSleep });
  assert.deepEqual(r.failed, []);
  assert.equal(r.loaded, 2);
  for (const t of ['FPT', 'VCB']) assert.equal(r.f[t].at, NOW);
  assert.deepEqual(r.f.FPT.gq.profit, Array(8).fill(null));
  assert.deepEqual(r.f.FPT.gq.revenue, Array(8).fill(null));
  assert.deepEqual(r.f.FPT.cagr.profit, Array(5).fill(null));
  assert.deepEqual(r.f.FPT.cagr.revenue, Array(5).fill(null));
  assert.equal(r.f.FPT.pe, 10);
  // With no quarterly ratios and no cash flow report either, gq and cagr are all null.
  const bare = fake({ finRatio: async () => [], cashFlow: async () => [], incomeStatement: async () => { throw Object.assign(new Error('x'), { code: 'tool_error' }); } });
  const e = await runFund({ client: bare.client, tickers: ['FPT'], nowMs: NOW, sleep: noSleep });
  assert.equal(e.loaded, 1);
  for (const v of [...Object.values(e.f.FPT.gq), ...Object.values(e.f.FPT.cagr)]) assert.ok(v.every((x) => x === null));
  const fatal = fake({ incomeStatement: async () => { throw { code: 'unauthorized' }; } });
  const f = await runFund({ client: fatal.client, tickers: ['FPT'], nowMs: NOW, sleep: noSleep });
  assert.equal(f.fatal.code, 'unauthorized');
  assert.equal(f.f.FPT, undefined);
  let n = 0;
  const retry = fake({ incomeStatement: async () => { if (n++ === 0) throw { code: 'rate', retryable: true }; return { result: [] }; } });
  const g = await runFund({ client: retry.client, tickers: ['FPT'], nowMs: NOW, sleep: noSleep });
  assert.equal(g.loaded, 1);
  assert.equal(n, 2);
});

test('overview: khi loi, chi so khong hop nganh van bi bo theo nganh cua lan quet truoc', async () => {
  const days = { result: [{ year: 2026, quarter: 4, grossProfitMargin: 0.3, daysInventory: 50, daysReceivable: 20 }] };
  const money = [{ year: 2026, quarter: 4, cash: 1, shortInvest: 1, shortDebt: 30, longDebt: 12, totalEquity: 100 }];
  const scan = async (indId) => {
    const { client } = fake({ finRatio: async () => days, balanceSheet: async () => ({ result: money }), overview: async () => { throw { code: 'empty' }; } });
    const r = await runFund({ client, tickers: ['FPT'], prev: { FPT: { indId, at: 0 } }, nowMs: NOW, sleep: noSleep });
    return [r.f.FPT.gq.dInv[0], r.f.FPT.netDebtEq];
  };
  assert.deepEqual(await scan('2700'), [50, 0.4]);
  assert.deepEqual(await scan('8600'), [null, 0.4]);
  assert.deepEqual(await scan('8700'), [null, null]);
});

test('largeHolders: khong tai su dung prev.orgHolders/stateHolders chua <SENSITIVE_ENTITY>', async () => {
  const masked = { listShareHolder: [{ ticker: 'REE', name: '<SENSITIVE_ENTITY>', ownPercent: 0.4167 }] };
  const prevBad = {
    REE: {
      pe: 1, at: 0,
      stateOwn: 0, stateHolders: [{ name: '<SENSITIVE_ENTITY>', pct: 6.67 }],
      orgOwn: 77.28, orgHolders: [{ name: '<SENSITIVE_ENTITY>', pct: 41.67 }],
    },
  };
  const { client } = fake({ largeHolders: async () => masked });
  const r = await runFund({ client, tickers: ['REE'], prev: prevBad, nowMs: NOW, sleep: noSleep });
  assert.equal(r.f.REE.orgOwn, null);
  assert.equal(r.f.REE.orgHolders, null);
  assert.equal(r.f.REE.stateOwn, null);
  assert.equal(r.f.REE.stateHolders, null);
});

