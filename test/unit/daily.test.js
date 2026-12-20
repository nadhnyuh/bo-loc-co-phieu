import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runDaily } from '../../scanner/daily.mjs';
import { createMcp, createTcbsClient } from '../../scanner/tcbs.mjs';
import { startFakeTcbs } from '../helpers/fake-tcbs.mjs';

const NOW = Date.parse('2026-12-16T09:00:00Z'); // 16:00 VN, phien da dong
const SESSION = '2026-12-16';
const noSleep = async () => {};
const bars = (res, n = 3) => Array.from({ length: n }, (_, i) => ({
  open: 10 + i, high: 12 + i, low: 9 + i, close: 11 + i, volume: 1000, tradingDate: `2026-12-${String(14 + i).padStart(2, '0')}T00:00:00.000Z`,
}));
const row = (t, valPerDay) => ({ t, val: valPerDay * 22, avgrs: 50, mc: 1e12 });
const SNAP = {
  HOSE: [row('AAA', 1e9), row('BBB', 2e9), row('LOW', 0.1e9), row('DUP', 1e9)],
  HNX: [row('CCC', 0.25e9), row('DUP', 5e9)],
  UPCOM: [row('DDD', 0.3e9)],
};
const fixtures = {
  getMarketVolatility: (a) => ({ data: [{ data: SNAP[a.exchange] }] }),
  getLongTermCandleChart: (a) => ({ ticker: a.ticker, data: bars(a.resolution) }),
};

async function setup() {
  const fake = await startFakeTcbs({ fixtures });
  const client = createTcbsClient(createMcp({ accessToken: 'fake-access', endpoint: fake.url + '/mcp/' }));
  return { fake, client };
}
const stockCalls = (fake) => fake.calls.filter((c) => c.tool === 'getLongTermCandleChart' && c.args.ticker !== 'VNINDEX');
// Boc client: ma `bad` luon loi 500 (co the thu lai) o moi lan goi nen.
const flaky = (client, bad) => ({
  snapshot: (ex) => client.snapshot(ex),
  async candles(t, ...rest) {
    if (t === bad) throw Object.assign(new Error('boom'), { code: 'http_5xx', retryable: true });
    return client.candles(t, ...rest);
  },
});

test('vu tru: loai val/22 < 0.25 ti, bo trung, tra market.vnindex', async () => {
  const { fake, client } = await setup();
  try {
    const r = await runDaily({ client, nowMs: NOW, sleep: noSleep });
    assert.deepEqual(r.stocks.map((s) => s.t), ['AAA', 'BBB', 'DUP', 'CCC', 'DDD']);
    assert.equal(r.universe, 5);
    assert.equal(r.loaded, 5);
    assert.equal(r.complete, true);
    assert.equal(r.session.date, SESSION);
    assert.equal(r.session.closed, true);
    assert.equal(r.stocks.find((s) => s.t === 'DUP').ex, 'HOSE'); // ban dau thang
    assert.ok(r.market.vnindex.close.length > 0);
    assert.ok(r.stocks.every((s) => s.d && s.w && s.m));
    assert.equal(stockCalls(fake).length, 15); // 5 ma x D/W/M
    assert.ok(stockCalls(fake).every((c) => c.args.countBack === 250));
  } finally { await fake.close(); }
});

test('mot ma loi 500 hai lan -> failed, complete:false; chay lai voi prev chi goi nen cho ma loi', async () => {
  const { fake, client } = await setup();
  try {
    const r1 = await runDaily({ client: flaky(client, 'BBB'), nowMs: NOW, sleep: noSleep });
    assert.deepEqual(r1.failed, [{ t: 'BBB', code: 'http_5xx' }]);
    assert.equal(r1.complete, false);
    assert.equal(r1.loaded, 4);
    const before = stockCalls(fake).length;
    const r2 = await runDaily({ client, prev: { session: r1.session, stocks: r1.stocks }, nowMs: NOW, sleep: noSleep });
    const later = stockCalls(fake).slice(before);
    assert.deepEqual([...new Set(later.map((c) => c.args.ticker))], ['BBB']);
    assert.equal(later.length, 3);
    assert.equal(r2.complete, true);
    assert.equal(r2.loaded, 5);
  } finally { await fake.close(); }
});

test('prev khac phien thi tai lai tu dau', async () => {
  const { fake, client } = await setup();
  try {
    const r1 = await runDaily({ client, nowMs: NOW, sleep: noSleep });
    const before = stockCalls(fake).length;
    await runDaily({ client, prev: { session: '2026-12-15', stocks: r1.stocks }, nowMs: NOW, sleep: noSleep });
    assert.equal(stockCalls(fake).length - before, 15);
  } finally { await fake.close(); }
});

test('deadlineMs da qua -> dung som, khong goi nen ma nao, complete:false', async () => {
  const { fake, client } = await setup();
  try {
    const r = await runDaily({ client, nowMs: NOW, deadlineMs: 1, sleep: noSleep });
    assert.equal(stockCalls(fake).length, 0);
    assert.equal(r.complete, false);
    assert.equal(r.loaded, 0);
    assert.equal(r.universe, 5);
    assert.equal(r.aborted, true);
  } finally { await fake.close(); }
});

test('25 loi lien tiep -> dung som', async () => {
  const many = Array.from({ length: 40 }, (_, i) => row(`X${String(i).padStart(2, '0')}`, 1e9));
  const calls = [];
  const client = {
    async snapshot(ex) { return ex === 'HOSE' ? many : [row('Y', 1e9)]; },
    async candles(t, res) {
      if (t === 'VNINDEX') return { date: [SESSION], open: [1], high: [1], low: [1], close: [1], volume: [1] };
      calls.push(t);
      throw Object.assign(new Error('x'), { code: 'http_error' });
    },
  };
  const r = await runDaily({ client, nowMs: NOW, sleep: noSleep, concurrency: 1 });
  assert.equal(r.aborted, true);
  assert.equal(r.fatal.code, 'too_many_errors');
  assert.equal(calls.length, 25);
  assert.equal(r.complete, false);
});

test('stock cua daily mang bp tu snapshot, mac dinh null', async () => {
  const snap = { HOSE: [{ ...row('AAA', 1e9), bp: 0.6 }, row('BBB', 2e9)], HNX: [], UPCOM: [] };
  const fake = await startFakeTcbs({ fixtures: { ...fixtures, getMarketVolatility: (a) => ({ data: [{ data: snap[a.exchange] }] }) } });
  const client = createTcbsClient(createMcp({ accessToken: 'fake-access', endpoint: fake.url + '/mcp/' }));
  try {
    const r = await runDaily({ client, nowMs: NOW, sleep: noSleep });
    assert.deepEqual(r.stocks.map((s) => [s.t, s.bp]), [['AAA', 0.6], ['BBB', null]]);
  } finally { await fake.close(); }
});
