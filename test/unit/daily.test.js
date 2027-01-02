import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runDaily, runForeign } from '../../scanner/daily.mjs';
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
  HOSE: [row('AAA', 1e9), row('BBB', 2e9), row('LOW', 0.1e9), row('ZERO', 0), row('DUP', 1e9)],
  HNX: [row('CCC', 0.25e9), row('DUP', 5e9)],
  UPCOM: [row('DDD', 0.3e9), row('UP_LOW', 0.1e9)],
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

test('vu tru: HOSE lay du ma dang giao dich (loai val=0), UPCOM/HNX loai val/22 < 0.25 ti, bo trung, tra market.vnindex', async () => {
  const { fake, client } = await setup();
  try {
    const r = await runDaily({ client, nowMs: NOW, sleep: noSleep });
    assert.deepEqual(r.stocks.map((s) => s.t), ['AAA', 'BBB', 'LOW', 'DUP', 'CCC', 'DDD']);
    assert.equal(r.universe, 6);
    assert.equal(r.loaded, 6);
    assert.equal(r.complete, true);
    assert.equal(r.session.date, SESSION);
    assert.equal(r.session.closed, true);
    assert.equal(r.stocks.find((s) => s.t === 'DUP').ex, 'HOSE'); // ban dau thang
    assert.ok(r.market.vnindex.close.length > 0);
    assert.ok(r.stocks.every((s) => s.d && s.w && s.m));
    assert.equal(stockCalls(fake).length, 18); // 6 ma x D/W/M
    assert.ok(stockCalls(fake).every((c) => c.args.countBack === 250));
  } finally { await fake.close(); }
});

test('mot ma loi 500 hai lan -> failed, complete:false; chay lai voi prev chi goi nen cho ma loi', async () => {
  const { fake, client } = await setup();
  try {
    const r1 = await runDaily({ client: flaky(client, 'BBB'), nowMs: NOW, sleep: noSleep });
    assert.deepEqual(r1.failed, [{ t: 'BBB', code: 'http_5xx' }]);
    assert.equal(r1.complete, false);
    assert.equal(r1.loaded, 5);
    const before = stockCalls(fake).length;
    const r2 = await runDaily({ client, prev: { session: r1.session, stocks: r1.stocks }, nowMs: NOW, sleep: noSleep });
    const later = stockCalls(fake).slice(before);
    assert.deepEqual([...new Set(later.map((c) => c.args.ticker))], ['BBB']);
    assert.equal(later.length, 3);
    assert.equal(r2.complete, true);
    assert.equal(r2.loaded, 6);
  } finally { await fake.close(); }
});

test('prev khac phien thi tai lai tu dau', async () => {
  const { fake, client } = await setup();
  try {
    const r1 = await runDaily({ client, nowMs: NOW, sleep: noSleep });
    const before = stockCalls(fake).length;
    await runDaily({ client, prev: { session: '2026-12-15', stocks: r1.stocks }, nowMs: NOW, sleep: noSleep });
    assert.equal(stockCalls(fake).length - before, 18);
  } finally { await fake.close(); }
});

test('deadlineMs da qua -> dung som, khong goi nen ma nao, complete:false', async () => {
  const { fake, client } = await setup();
  try {
    const r = await runDaily({ client, nowMs: NOW, deadlineMs: 1, sleep: noSleep });
    assert.equal(stockCalls(fake).length, 0);
    assert.equal(r.complete, false);
    assert.equal(r.loaded, 0);
    assert.equal(r.universe, 6);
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

test('khoi ngoai san/nganh: loi toan bo -> giu nguyen prev.market.foreign', async () => {
  const prevForeign = {
    ex: { HOSE: [[20261215, 100]], HNX: [[20261215, -20]] },
    ind: { '8300': [[20261215, 50]] },
  };
  const client = {
    async snapshot() { return [row('AAA', 1e9)]; },
    async candles(t) { return { date: [SESSION], open: [1], high: [2], low: [1], close: [2], volume: [100] }; },
    async foreignVal() { throw Object.assign(new Error('net'), { code: 'http_error' }); },
  };
  const r = await runDaily({ client, prev: { session: '2026-12-15', stocks: [], market: { foreign: prevForeign } }, nowMs: NOW, sleep: noSleep });
  assert.deepEqual(r.market.foreign, prevForeign);
  assert.equal(r.foreignOk, 0);
});

test('khoi ngoai san/nganh: co phan moi va phan loi -> gop tung san/nganh, khong ghi de mat du lieu cu', async () => {
  const prevForeign = {
    ex: { HOSE: [[20261215, 100]], HNX: [[20261215, -20]] },
    ind: { '8300': [[20261215, 50]], '0500': [[20261215, 10]] },
  };
  const client = {
    async snapshot() { return [row('AAA', 1e9)]; },
    async candles() { return { date: [SESSION], open: [1], high: [2], low: [1], close: [2], volume: [100] }; },
    async foreignVal(ex, ind) {
      if (ex === 'HOSE') return { data: [{ t: '16/12/26', v: 250e9 }] };
      if (ind === '8300') return { data: [{ t: '16/12/26', v: 80e9 }] };
      return { data: [] };
    },
  };
  const r = await runDaily({ client, prev: { session: '2026-12-15', stocks: [], market: { foreign: prevForeign } }, nowMs: NOW, sleep: noSleep });
  assert.deepEqual(r.market.foreign, {
    ex: { HOSE: [[20261216, 250]], HNX: [[20261215, -20]] },
    ind: { '8300': [[20261216, 80]], '0500': [[20261215, 10]] },
  });
  assert.equal(r.foreignOk, 2);
});

test('khoi ngoai san/nganh: prev null va loi -> khong crash, market.foreign undefined', async () => {
  const client = {
    async snapshot() { return [row('AAA', 1e9)]; },
    async candles() { return { date: [SESSION], open: [1], high: [2], low: [1], close: [2], volume: [100] }; },
    async foreignVal() { return { data: [] }; },
  };
  const r = await runDaily({ client, prev: null, nowMs: NOW, sleep: noSleep });
  assert.equal(r.market.foreign, undefined);
});

test('khoi ngoai san/nganh: bi ngat (aborted) van giu prev.market.foreign', async () => {
  const prevForeign = { ex: { HOSE: [[20261215, 100]] }, ind: {} };
  const client = {
    async snapshot() { return [row('AAA', 1e9)]; },
    async candles() { return { date: [SESSION], open: [1], high: [2], low: [1], close: [2], volume: [100] }; },
    async foreignVal() { throw new Error('should not be called'); },
  };
  const r = await runDaily({ client, prev: { session: '2026-12-15', stocks: [], market: { foreign: prevForeign } }, nowMs: NOW, deadlineMs: 1, sleep: noSleep });
  assert.equal(r.aborted, true);
  assert.deepEqual(r.market.foreign, prevForeign);
});

test('runForeign: mot phan san/nganh loi -> giu phan cu tu prev.market.foreign', async () => {
  const prevForeign = {
    ex: { HOSE: [[20261215, 100]], HNX: [[20261215, -20]] },
    ind: { '8300': [[20261215, 50]] },
  };
  const client = {
    async foreignVal(ex) {
      if (ex === 'HOSE') return { data: [{ t: '16/12/26', v: 300e9 }] };
      return { data: [] };
    },
  };
  const d = { date: [SESSION], open: [1], high: [2], low: [1], close: [2], volume: [100] };
  const r = await runForeign({ client, prev: { stocks: [{ t: 'AAA', ex: 'HOSE', d }], market: { foreign: prevForeign } }, sleep: noSleep });
  assert.equal(r.updated, true);
  assert.deepEqual(r.market.foreign, {
    ex: { HOSE: [[20261216, 300]], HNX: [[20261215, -20]] },
    ind: { '8300': [[20261215, 50]] },
  });
});

test('runDaily: goi candlesFull cho VNINDEX W/M va co phieu W/M, giu 250 cho D', async () => {
  const fullCalls = [];
  const plainCalls = [];
  const mk = (d) => ({ date: [d], open: [10], high: [12], low: [9], close: [11], volume: [1000] });
  const client = {
    async snapshot() { return [row('AAA', 1e9)]; },
    async candles(t, res, to, n, type) {
      plainCalls.push({ t, res, n, type });
      return mk(SESSION);
    },
    async candlesFull(t, res, to, type, opts) {
      fullCalls.push({ t, res, type, maxCalls: opts?.maxCalls });
      return mk(SESSION);
    },
  };
  const r = await runDaily({ client, nowMs: NOW, sleep: noSleep });
  assert.equal(r.complete, true);
  assert.deepEqual(fullCalls, [
    { t: 'VNINDEX', res: 'W', type: 'index', maxCalls: 8 },
    { t: 'VNINDEX', res: 'M', type: 'index', maxCalls: 3 },
    { t: 'AAA', res: 'W', type: 'stock', maxCalls: 6 },
    { t: 'AAA', res: 'M', type: 'stock', maxCalls: 3 },
  ]);
  assert.deepEqual(plainCalls.map((c) => `${c.t}:${c.res}:${c.n}`), ['VNINDEX:D:250', 'AAA:D:250']);
  assert.ok(r.market.vnindexW && r.market.vnindexM);
});

test('runDaily: quet lai cung phien tu dong goi candlesFull cho ma co w/m bi cat dung 250 nen', async () => {
  const mkN = (n) => {
    const out = { date: [], open: [], high: [], low: [], close: [], volume: [] };
    for (let i = 0; i < n; i++) {
      out.date.push(SESSION);
      out.open.push(10); out.high.push(12); out.low.push(9); out.close.push(11); out.volume.push(1000);
    }
    return out;
  };
  const fullCalls = [];
  const client = {
    async snapshot() { return [row('REE', 1e9), row('NEW', 1e9)]; },
    async candles() { return mkN(1); },
    async candlesFull(t, res) {
      fullCalls.push(`${t}:${res}`);
      return mkN(res === 'W' ? 600 : 310);
    },
  };
  const prev = {
    session: SESSION,
    stocks: [
      { t: 'REE', ex: 'HOSE', d: mkN(250), w: mkN(250), m: mkN(250) }, // bi cat cu 250 -> phai nang cap
      { t: 'NEW', ex: 'HOSE', d: mkN(250), w: mkN(80), m: mkN(18) },   // ma moi niem yet < 250 -> giu nguyen
    ],
  };
  const r = await runDaily({ client, prev, nowMs: NOW, sleep: noSleep });
  assert.equal(r.complete, true);
  assert.deepEqual(fullCalls, ['VNINDEX:W', 'VNINDEX:M', 'REE:W', 'REE:M']);
  const ree = r.stocks.find((s) => s.t === 'REE');
  assert.equal(ree.w.close.length, 600);
  assert.equal(ree.m.close.length, 310);
});




