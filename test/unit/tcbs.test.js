import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createMcp, createTcbsClient, RESOURCE, AS } from '../../scanner/tcbs.mjs';
import { startFakeTcbs } from '../helpers/fake-tcbs.mjs';

const fx = (n) => JSON.parse(readFileSync(new URL(`../fixtures/${n}`, import.meta.url), 'utf8'));
const TOKEN = 'secret-access-token-xyz';

async function setup(opts = {}, mcpOpts = {}) {
  const fake = await startFakeTcbs(opts);
  const mcp = createMcp({ accessToken: TOKEN, endpoint: fake.url + '/mcp/', ...mcpOpts });
  return { fake, client: createTcbsClient(mcp) };
}

test('constants', () => {
  assert.equal(RESOURCE, 'https://mcp.tcbs.com.vn/mcp/tcinvest');
  assert.equal(AS, 'https://mcp.tcbs.com.vn/tcinvest');
});

test('snapshot maps rows to {t,ex,val,avgrs,mc} and counts calls', async () => {
  const { fake, client } = await setup({ fixtures: { getMarketVolatility: fx('snapshot-HOSE-ALL.json') } });
  try {
    const rows = await client.snapshot('HOSE');
    assert.ok(rows.length > 100);
    assert.deepEqual(Object.keys(rows[0]), ['t', 'ex', 'val', 'avgrs', 'mc']);
    assert.equal(rows[0].ex, 'HOSE');
    assert.deepEqual(fake.calls[0], { tool: 'getMarketVolatility', args: { exchange: 'HOSE', industrys: 'ALL' } });
    assert.equal(client.calls, 1);
    assert.ok(fake.authHeaders.every((h) => h === `Bearer ${TOKEN}`));
  } finally { await fake.close(); }
});

test('candles returns ascending Series and sends unix day', async () => {
  const { fake, client } = await setup({ fixtures: { getLongTermCandleChart: fx('candles-FPT-D.json') } });
  try {
    const s = await client.candles('FPT', 'D', '2025-12-20', 100);
    assert.ok(s.close.length > 10);
    assert.deepEqual([...s.date], [...s.date].sort());
    assert.deepEqual(fake.calls[0].args, { type: 'stock', ticker: 'FPT', resolution: 'D', to: Date.UTC(2025, 11, 20) / 1000, countBack: 100 });
  } finally { await fake.close(); }
});

test('zero candles -> code empty', async () => {
  const { fake, client } = await setup({ fixtures: { getLongTermCandleChart: { ticker: 'XXX', data: [] } } });
  try { await assert.rejects(client.candles('XXX', 'D', '2025-12-20'), { code: 'empty' }); } finally { await fake.close(); }
});

test('ratio returns raw object; empty -> code empty', async () => {
  const { fake, client } = await setup({ fixtures: { getStockRatio: (a) => (a.ticker === 'FPT' ? { ticker: 'FPT', roe: 0.2 } : {}) } });
  try {
    assert.deepEqual(await client.ratio('FPT'), { ticker: 'FPT', roe: 0.2 });
    await assert.rejects(client.ratio('NOPE'), { code: 'empty' });
  } finally { await fake.close(); }
});

test('finRatio / cashFlow / dividends call the right tools with the right args', async () => {
  const { fake, client } = await setup({ fixtures: {
    getFinancialRatioForBank: { a: 1 }, getFinancialRatioForNonBank: { b: 2 },
    getCashFlowForNonBank: { c: 3 }, getDividendPaymentHistories: { d: 4 },
    getIncomeStatementForBank: { e: 5 }, getIncomeStatementForNonBank: { f: 6 },
    getBalanceSheetForNonBank: { g: 7 },
  } });
  try {
    const now = new Date().getFullYear(); // each window is one year longer than needed, for January (see january.test.js)
    assert.deepEqual(await client.finRatio('VCB', true), { a: 1 });
    assert.deepEqual(await client.finRatio('FPT', false), { b: 2 });
    assert.deepEqual(await client.cashFlow('FPT'), { c: 3 });
    assert.deepEqual(await client.dividends('FPT'), { d: 4 });
    assert.deepEqual(await client.incomeStatement('VCB', true), { e: 5 });
    assert.deepEqual(await client.incomeStatement('FPT', false), { f: 6 });
    assert.deepEqual(await client.balanceSheet('FPT'), { g: 7 });
    assert.deepEqual(fake.calls.map((c) => [c.tool, c.args]), [
      ['getFinancialRatioForBank', { ticker: 'VCB', yearly: 0, fromYear: now - 7 }],
      ['getFinancialRatioForNonBank', { ticker: 'FPT', yearly: 0, fromYear: now - 7 }],
      ['getCashFlowForNonBank', { ticker: 'FPT', yearly: 0, fromYear: now - 7 }],
      ['getDividendPaymentHistories', { ticker: 'FPT', size: 40 }],
      ['getIncomeStatementForBank', { ticker: 'VCB', yearly: 0, fromYear: now - 7 }],
      ['getIncomeStatementForNonBank', { ticker: 'FPT', yearly: 0, fromYear: now - 7 }],
      ['getBalanceSheetForNonBank', { ticker: 'FPT', yearly: 0, fromYear: now - 4 }],
    ]);
    assert.equal(client.calls, 7);
  } finally { await fake.close(); }
});

test('timeout -> code timeout, retryable, token not in message', async () => {
  const { fake, client } = await setup({ fixtures: { getStockRatio: { ticker: 'A' } }, failures: { getStockRatio: ['hang'] } }, { timeoutMs: 50 });
  try {
    await assert.rejects(client.ratio('A'), (e) => {
      assert.equal(e.code, 'timeout'); assert.equal(e.retryable, true); assert.ok(!e.message.includes(TOKEN)); return true;
    });
  } finally { await fake.close(); }
});

test('HTTP 401 -> unauthorized; HTTP 500 -> http_5xx retryable; no token in messages', async () => {
  const { fake, client } = await setup({ fixtures: { getStockRatio: { ticker: 'A' } }, failures: { getStockRatio: ['401', 'http500'] } });
  try {
    await assert.rejects(client.ratio('A'), (e) => { assert.equal(e.code, 'unauthorized'); assert.ok(!e.message.includes(TOKEN)); return true; });
    await assert.rejects(client.ratio('A'), (e) => { assert.equal(e.code, 'http_5xx'); assert.equal(e.retryable, true); assert.ok(!e.message.includes(TOKEN)); return true; });
    assert.deepEqual(await client.ratio('A'), { ticker: 'A' }); // recovers after the injected failures
  } finally { await fake.close(); }
});

test('tool isError -> code tool_error', async () => {
  const { fake, client } = await setup({ fixtures: {} });
  try {
    await assert.rejects(client.ratio('A'), (e) => { assert.equal(e.code, 'tool_error'); assert.ok(!e.message.includes(TOKEN)); return true; });
  } finally { await fake.close(); }
});

test('connection refused -> retryable network error without token', async () => {
  const fake = await startFakeTcbs({});
  const url = fake.url; await fake.close();
  const client = createTcbsClient(createMcp({ accessToken: TOKEN, endpoint: url + '/mcp/', timeoutMs: 500 }));
  await assert.rejects(client.ratio('A'), (e) => { assert.equal(e.code, 'network'); assert.equal(e.retryable, true); assert.ok(!e.message.includes(TOKEN)); return true; });
});

test('fake /token: refresh token is single-use, reuse -> 502, new JWT with exp', async () => {
  const fake = await startFakeTcbs({ refreshTokens: ['seed-rt'] });
  try {
    const post = (rt) => fetch(fake.url + '/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: rt, client_id: 'id', client_secret: 'sec', resource: RESOURCE }) });
    const r1 = await post('seed-rt');
    assert.equal(r1.status, 200);
    const b = await r1.json();
    assert.ok(JSON.parse(Buffer.from(b.access_token.split('.')[1], 'base64url')).exp > Date.now() / 1000);
    assert.equal((await post('seed-rt')).status, 502);
    assert.equal((await post('unknown')).status, 502);
    assert.equal((await post(b.refresh_token)).status, 200);
    assert.equal(fake.issuedRefreshTokens.length, 2);
  } finally { await fake.close(); }
});


function fakeStatus(status, headers = {}) {
  return async () => ({ status, ok: false, headers: new Headers(headers), text: async () => '' });
}
const rpcErr = async (fetchImpl) => {
  const mcp = createMcp({ accessToken: TOKEN, fetchImpl });
  try { await mcp.call('getStockRatio', {}); } catch (e) { return e; }
  assert.fail('expected an error');
};

test('HTTP 429/408 are retryable and honour Retry-After (seconds, capped at 60)', async () => {
  let e = await rpcErr(fakeStatus(429, { 'retry-after': '7' }));
  assert.equal(e.code, 'rate_limited');
  assert.equal(e.retryable, true);
  assert.equal(e.retryAfterMs, 7000);
  e = await rpcErr(fakeStatus(429, { 'retry-after': '9999' }));
  assert.equal(e.retryAfterMs, 60000);
  e = await rpcErr(fakeStatus(408));
  assert.equal(e.retryable, true);
  assert.equal(e.retryAfterMs, 0);
  e = await rpcErr(fakeStatus(429, { 'retry-after': 'Wed, 21 Oct 2026 07:28:00 GMT' }));
  assert.equal(e.retryAfterMs, 0);
  e = await rpcErr(fakeStatus(400));
  assert.equal(e.code, 'http_error');
  assert.equal(e.retryable, undefined);
});

test('largeHolders goi getLargeShareHolders {ticker, size: 20}', async () => {
  const { fake, client } = await setup({ fixtures: { getLargeShareHolders: { listShareHolder: [{ no: 1 }] } } });
  try {
    assert.deepEqual(await client.largeHolders('FPT'), { listShareHolder: [{ no: 1 }] });
    assert.deepEqual(fake.calls.map((c) => [c.tool, c.args]), [['getLargeShareHolders', { ticker: 'FPT', size: 20 }]]);
  } finally { await fake.close(); }
});

test('finRatio: khi TCBS cat 8 quy moi lan goi, tu noi chang den quy moi nhat va xep moi nhat truoc', async () => {
  const now = new Date().getFullYear();
  const all = [];
  for (let y = now - 7; y <= now; y++) {
    for (let q = 1; q <= (y === now ? 3 : 4); q++) all.push({ year: y, quarter: q, grossProfitMargin: y / 100 });
  }
  const { fake, client } = await setup({
    fixtures: {
      getFinancialRatioForNonBank: (a) => {
        const chunk = all.filter((r) => r.year >= a.fromYear).slice(0, 8).reverse();
        return { result: chunk };
      },
    },
  });
  try {
    const out = await client.finRatio('REE', false);
    assert.equal(out.length, all.length);
    assert.deepEqual([out[0].year, out[0].quarter], [now, 3]);
    assert.deepEqual([out.at(-1).year, out.at(-1).quarter], [now - 7, 1]);
    assert.equal(fake.calls.length, 4);
    assert.deepEqual(fake.calls.map((c) => c.args.fromYear), [now - 7, now - 5, now - 3, now - 1]);
  } finally { await fake.close(); }
});

test('finRatio: khi TCBS cat le nam (6 quy), khong bo sot Q3/Q4 va khong trung lap', async () => {
  const now = new Date().getFullYear();
  const all = [];
  for (let y = now - 3; y <= now; y++) {
    for (let q = 1; q <= (y === now ? 3 : 4); q++) all.push({ year: y, quarter: q });
  }
  const { fake, client } = await setup({
    fixtures: {
      getFinancialRatioForNonBank: (a) => all.filter((r) => r.year >= a.fromYear).slice(0, 6).reverse(),
    },
  });
  try {
    const out = await client.finRatio('AAA', false);
    assert.equal(out.length, all.length);
    assert.deepEqual([out[0].year, out[0].quarter], [now, 3]);
    assert.deepEqual([out.at(-1).year, out.at(-1).quarter], [now - 3, 1]);
    assert.ok(fake.calls.length >= 3);
  } finally { await fake.close(); }
});

test('finRatio: tra du trong 1 lan thi khong goi them; ma ngung bao cao dung sach se', async () => {
  const now = new Date().getFullYear();
  const full = [{ year: now, quarter: 3 }, { year: now - 7, quarter: 1 }];
  const stale = [{ year: now - 4, quarter: 4 }, { year: now - 5, quarter: 1 }];
  const { fake, client } = await setup({
    fixtures: {
      getFinancialRatioForNonBank: (a) => {
        if (a.ticker === 'FULL') return { result: full };
        return { result: stale.filter((r) => r.year >= a.fromYear) };
      },
    },
  });
  try {
    const a = await client.finRatio('FULL', false);
    assert.equal(a.length, 2);
    assert.equal(fake.calls.length, 1);
    const b = await client.finRatio('STALE', false);
    assert.equal(b.length, 2);
    assert.equal(fake.calls.length, 3); // 1 lan lay stale + 1 lan hoi tiep rong -> dung
  } finally { await fake.close(); }
});

test('candlesFull: noi nhieu chang 250 nen, khu trung ngay, dung khi het lich su va ton trong maxCalls', async () => {
  // Tao 320 thang lien tiep (2000-05 -> 2026-12)
  const all = [];
  for (let i = 0; i < 320; i++) {
    const y = 2000 + Math.floor((4 + i) / 12);
    const m = ((4 + i) % 12) + 1;
    const d = `${y}-${String(m).padStart(2, '0')}-28`;
    all.push({ open: 100 + i, high: 110 + i, low: 90 + i, close: 105 + i, volume: 1000 + i, tradingDate: `${d}T00:00:00.000Z` });
  }
  const { fake, client } = await setup({
    fixtures: {
      getLongTermCandleChart: (a) => {
        const toIso = new Date(a.to * 1000).toISOString().slice(0, 10);
        const eligible = all.filter((b) => b.tradingDate.slice(0, 10) <= toIso);
        // Gia lap TCBS co the tra du 250 nen va cham 1 ngay trung o ranh gioi
        const chunk = eligible.slice(-a.countBack);
        return { ticker: a.ticker, data: chunk };
      },
    },
  });
  try {
    const s = await client.candlesFull('VNINDEX', 'M', '2026-12-31', 'index', { maxCalls: 3 });
    assert.equal(s.close.length, 320);
    assert.equal(s.date[0], '2000-05-28');
    assert.equal(s.date.at(-1), '2026-12-28');
    assert.equal(fake.calls.length, 2); // 250 + 70 -> dung vi chang 2 < 250

    // Khi maxCalls = 1 thi chi goi 1 lan (250 nen)
    const capped = await client.candlesFull('VNINDEX', 'M', '2026-12-31', 'index', { maxCalls: 1 });
    assert.equal(capped.close.length, 250);
  } finally { await fake.close(); }
});

test('candlesFull: khong dung som khi TCBS tra 248 nen (< 250 do loc trung/rong)', async () => {
  const all = [];
  for (let i = 0; i < 310; i++) {
    const y = 2001 + Math.floor(i / 12);
    const m = (i % 12) + 1;
    all.push({ open: 100, high: 110, low: 90, close: 105, volume: 1000, tradingDate: `${y}-${String(m).padStart(2, '0')}-28T00:00:00.000Z` });
  }
  const { fake, client } = await setup({
    fixtures: {
      getLongTermCandleChart: (a) => {
        const toIso = new Date(a.to * 1000).toISOString().slice(0, 10);
        const eligible = all.filter((b) => b.tradingDate.slice(0, 10) <= toIso);
        // Gia lap TCBS chi tra 248 nen thay vi 250 nen
        const chunk = eligible.slice(-Math.min(248, a.countBack));
        return { ticker: a.ticker, data: chunk };
      },
    },
  });
  try {
    const s = await client.candlesFull('REE', 'M', '2026-12-31', 'stock', { maxCalls: 3, countBack: 250 });
    assert.equal(s.close.length, 310);
    assert.equal(s.date[0], '2001-01-28');
    assert.equal(fake.calls.length, 2);
  } finally { await fake.close(); }
});



