import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseTickerForeign, sumLast, TICKER_FOREIGN_KEEP } from '../../src/shared/foreign.js';
import { evalCondition, screen } from '../../src/screener/evaluate.js';
import { validateCondition, newCondition, barsNeeded, PRESETS, DEFAULT_BASE } from '../../src/screener/model.js';
import { describeCondition, condLabel, condColumns, formatCondValue, rowNote, tickerForeignRows } from '../../src/ui/view.js';
import { packStocks, unpackStocks } from '../../src/shared/pack.js';
import { runDaily, runForeign } from '../../scanner/daily.mjs';
import { createMcp, createTcbsClient } from '../../scanner/tcbs.mjs';
import { startFakeTcbs } from '../helpers/fake-tcbs.mjs';

// ---- parseTickerForeign ----
// Nen D: gia theo dong (nhu scanner luu), 3 phien lien tiep.
const D = (dates, close) => ({ date: dates, open: close, high: close, low: close, close, volume: close.map(() => 1000) });
const dseries = D(['2026-03-02', '2026-03-03', '2026-03-04'], [50000, 51000, 52000]);
const rec = (dateReport, netForeignVol) => ({ ticker: 'AAA', foreignBuy: 1, foreignSell: -1, netForeignVol, accNetFVol: 0, totalVolume: 1, rsRank: 1, dateReport });
const pl = (...r) => ({ listVolumeForeignInfoDto: r });

test('parseTickerForeign: don vi ti dong = KL x gia (dong) / 1e9, lam tron 2 so le', () => {
  // 2.000.000 cp x 50.000 d = 100 ti; -1.234.567 x 51.000 = -62,962... ti
  assert.deepEqual(parseTickerForeign(pl(rec('02/03/2026', 2e6), rec('03/03/2026', -1234567)), dseries), [[20260302, 100], [20260303, -62.96]]);
});

test('parseTickerForeign: thu tu lon, trung ngay ban sau thang, chap nhan ngay kem gio', () => {
  const r = parseTickerForeign(pl(rec('04/03/2026 15:00', 1e6), rec('02/03/2026', 1e6), rec('03/03/2026', 1e6), rec('03/03/2026', 2e6)), dseries);
  assert.deepEqual(r, [[20260302, 50], [20260303, 102], [20260304, 52]]);
});

test('parseTickerForeign: ngay thieu trong nen dung gia dong cua truoc do; khong co gia truoc -> bo', () => {
  const r = parseTickerForeign(pl(rec('01/03/2026', 1e6), rec('06/03/2026', 1e6), rec('02/03/2026', 1e6)), dseries);
  assert.deepEqual(r, [[20260302, 50], [20260306, 52]]); // 01/03 khong co gia truoc -> bo; 06/03 dung gia 04/03
});

test('parseTickerForeign: payload hong/rong -> null; ban ghi hong bi bo', () => {
  for (const bad of [null, undefined, 5, {}, { listVolumeForeignInfoDto: 3 }, { listVolumeForeignInfoDto: [] }]) assert.equal(parseTickerForeign(bad, dseries), null);
  assert.equal(parseTickerForeign(pl(rec('02/03/2026', 1)), null), null);
  assert.equal(parseTickerForeign(pl(rec('02/03/2026', 1)), { date: [], close: [] }), null); // khong co gia nao -> het phien -> null
  assert.equal(parseTickerForeign(pl(rec('02/03/26', 1), rec('31/02/2026', 1), rec('abc', 1), null, rec('02/03/2026', 'x'), rec('02/03/2026', NaN)), dseries), null);
  assert.deepEqual(parseTickerForeign(pl(rec('02/03/2026', 'x'), rec('03/03/2026', 1e6)), dseries), [[20260303, 51]]);
});

test('parseTickerForeign: chi giu 60 phien moi nhat', () => {
  const dates = []; const close = []; const list = [];
  for (let i = 0; i < 80; i++) {
    const dt = new Date(Date.UTC(2026, 0, 1 + i));
    dates.push(dt.toISOString().slice(0, 10)); close.push(10000);
    list.push(rec(`${String(dt.getUTCDate()).padStart(2, '0')}/${String(dt.getUTCMonth() + 1).padStart(2, '0')}/2026`, (i + 1) * 1e5));
  }
  const r = parseTickerForeign(pl(...list.reverse()), D(dates, close));
  assert.equal(TICKER_FOREIGN_KEEP, 60);
  assert.equal(r.length, 60);
  assert.equal(r[59][1], 80 * 1e5 * 10000 / 1e9);
  assert.equal(r[0][1], 21 * 1e5 * 10000 / 1e9);
  assert.ok(r.every((p, i) => i === 0 || p[0] > r[i - 1][0]));
});

// ---- foreignNet: evaluate / validate ----
const ser = (n, v) => Array.from({ length: n }, (_, i) => [20260101 + i, v]);
const fx = (c) => ({ id: 'x', on: true, type: 'foreignNet', n: 20, op: '>=', value: 0, ...c });
const D1 = D(['2026-03-02'], [1]);
const ev = (c, fgn, o = {}) => evalCondition(fx(c), { t: 'S', ex: 'HOSE', d: D1, fgn }, {}, o);

test('foreignNet: dat / khong dat / <= / am', () => {
  assert.deepEqual(ev({}, ser(30, 1)), { pass: true, missing: false });
  assert.deepEqual(ev({}, ser(30, -1)), { pass: false, missing: false });
  assert.deepEqual(ev({ op: '<=', value: -10 }, ser(30, -1)), { pass: true, missing: false }); // -20 <= -10
  assert.deepEqual(ev({ op: '<=', value: -30 }, ser(30, -1)), { pass: false, missing: false });
  assert.deepEqual(ev({ n: 5, value: 5 }, ser(30, 1)), { pass: true, missing: false }); // = 5, bien
  assert.deepEqual(ev({ n: 5, value: -7.5 }, ser(30, -1)), { pass: true, missing: false });
  assert.deepEqual(ev({ n: 5, value: 0 }, [...ser(25, 100), ...ser(5, -1)].map((p, i) => [i, p[1]])), { pass: false, missing: false }); // chi 5 phien cuoi
});

test('foreignNet: thieu fgn hoac it hon n phien -> missing; withValue tra tong', () => {
  assert.deepEqual(ev({}, undefined), { pass: false, missing: true });
  assert.deepEqual(ev({}, null), { pass: false, missing: true });
  assert.deepEqual(ev({}, ser(19, 1)), { pass: false, missing: true });
  assert.deepEqual(ev({}, ser(20, 1)), { pass: true, missing: false });
  assert.deepEqual(ev({ n: 3 }, ser(10, 1.5), { withValue: true }), { pass: true, missing: false, value: 4.5 });
  assert.deepEqual(ev({}, ser(5, 1), { withValue: true }), { pass: false, missing: true, value: null });
});

test('foreignNet: screen khong can nen w/m, thieu du lieu dem la missing', () => {
  const stocks = [
    { t: 'A', ex: 'HOSE', avgrs: 50, d: bigD(), fgn: ser(30, 1) },
    { t: 'B', ex: 'HOSE', avgrs: 50, d: bigD(), fgn: ser(30, -1) },
    { t: 'C', ex: 'HOSE', avgrs: 50, d: bigD() },
  ];
  const r = screen({ stocks, session: { date: '2026-03-04' } }, [fx({})], { ...DEFAULT_BASE, minValueBn: 0 });
  assert.deepEqual(r.rows.map((x) => x.t), ['A']);
  assert.equal(r.missing, 1);
  assert.equal(r.notLoaded, 0);
  assert.equal(r.rows[0].cv.x, 20);
});
function bigD() {
  const n = 30;
  return D(Array.from({ length: n }, (_, i) => new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10)), Array.from({ length: n }, () => 20000));
}

test('foreignNet: validate n 1..60 nguyen, op, value', () => {
  assert.equal(validateCondition(fx({})), null);
  assert.equal(validateCondition(fx({ n: 1 })), null);
  assert.equal(validateCondition(fx({ n: 60, value: -3.5 })), null);
  for (const n of [0, 61, 2.5, -1, NaN, '20', null, undefined]) assert.notEqual(validateCondition(fx({ n })), null, `n=${n}`);
  for (const op of ['>', '<', 'above', undefined, '']) assert.notEqual(validateCondition(fx({ op })), null, `op=${op}`);
  for (const value of [NaN, '5', null, undefined, Infinity]) assert.notEqual(validateCondition(fx({ value })), null, `value=${value}`);
  assert.equal(barsNeeded(fx({ n: 60 })), 0);
});

test('foreignNet: mac dinh va chi nam trong preset foreignBuy', () => {
  const c = newCondition('foreignNet');
  assert.deepEqual({ n: c.n, op: c.op, value: c.value }, { n: 20, op: '>=', value: 0 });
  assert.equal(validateCondition(c), null);
  assert.ok(PRESETS.every((p) => p.id === 'foreignBuy' || p.conditions.every((x) => x.type !== 'foreignNet')));
});

// ---- UI text ----
test('foreignNet: mo ta, nhan cot, so 1 chu so le, ghi chu', () => {
  assert.equal(describeCondition(fx({})), 'KN ròng 20 phiên ≥ 0 tỉ');
  assert.equal(describeCondition(fx({ op: '<=', value: -12.5, n: 5 })), 'KN ròng 5 phiên ≤ −12,5 tỉ');
  assert.equal(condLabel(fx({ n: 60 })), 'KN ròng 60 phiên (tỉ)');
  assert.equal(formatCondValue(fx({}), 1234.56), '1.234,6');
  assert.equal(formatCondValue(fx({}), null), '—');
  assert.deepEqual(condColumns([fx({ id: 'k' })]).map((c) => c.label), ['KN ròng 20 phiên (tỉ)']);
  assert.equal(rowNote(fx({})), 'Ước tính = KL ròng khối ngoại × giá đóng cửa từng phiên. Tối đa 60 phiên.');
});

test('tickerForeignRows: 5/20/60 phien, bo muc thieu', () => {
  assert.deepEqual(tickerForeignRows(ser(60, 1)), [{ n: 5, sum: 5 }, { n: 20, sum: 20 }, { n: 60, sum: 60 }]);
  assert.deepEqual(tickerForeignRows(ser(25, 1)), [{ n: 5, sum: 5 }, { n: 20, sum: 20 }]);
  assert.deepEqual(tickerForeignRows(undefined), []);
});

// ---- pack ----
test('pack: d.bin mang fgn; khong co thi khong them truong; wm.bin khong mang; du lieu cu van doc', () => {
  const s = (extra) => ({ t: 'A', ex: 'HOSE', avgrs: 1, mc: 2, d: D1, w: D1, m: D1, ...extra });
  const f = [[20260302, 1.5], [20260303, -2]];
  const dj = JSON.parse(JSON.stringify(packStocks([s({ fgn: f }), s({ t: 'B' })], ['d'])));
  assert.deepEqual(dj.stocks[0].fgn, f);
  assert.equal('fgn' in dj.stocks[1], false);
  const u = unpackStocks(dj);
  assert.deepEqual(u.stocks[0].fgn, f);
  assert.equal(u.stocks[1].fgn, undefined);
  const wj = JSON.parse(JSON.stringify(packStocks([s({ fgn: f })], ['w', 'm'])));
  assert.equal('fgn' in wj.stocks[0], false);
});

// ---- daily ----
const NOW = Date.parse('2026-12-16T09:00:00Z');
const noSleep = async () => {};
const bars = () => Array.from({ length: 3 }, (_, i) => ({ open: 10, high: 12, low: 9, close: 11000 + i, volume: 1000, tradingDate: `2026-12-${14 + i}T00:00:00.000Z` }));
const row = (t) => ({ t, val: 22e9, avgrs: 50, mc: 1e12 });
const SNAP = { HOSE: [row('AAA')], HNX: [row('BBB')], UPCOM: [row('CCC')] };
const vf = () => ({ listVolumeForeignInfoDto: [{ dateReport: '15/12/2026', netForeignVol: 1e6 }, { dateReport: '16/12/2026', netForeignVol: -2e6 }] });
async function setup(extra = {}) {
  const fake = await startFakeTcbs({
    fixtures: {
      getMarketVolatility: (a) => ({ data: [{ data: SNAP[a.exchange] }] }),
      getLongTermCandleChart: (a) => ({ ticker: a.ticker, data: bars() }),
      getVolumeAndForeign: vf,
      ...extra,
    },
  });
  return { fake, client: createTcbsClient(createMcp({ accessToken: 'fake-access', endpoint: fake.url + '/mcp/' })) };
}
const vfCalls = (fake) => fake.calls.filter((c) => c.tool === 'getVolumeAndForeign');

test('daily: gan fgn cho moi ma co nen D, dem tickerForeignOk/Total', async () => {
  const { fake, client } = await setup();
  try {
    const r = await runDaily({ client, nowMs: NOW, sleep: noSleep });
    assert.equal(r.complete, true);
    assert.equal(r.tickerForeignOk, 3);
    assert.equal(r.tickerForeignTotal, 3);
    assert.deepEqual(r.stocks[0].fgn, [[20261215, 11], [20261216, -22]]); // 1e6 x 11.001 d = 11,001 ti; -2e6 x 11.002 d = -22,004 ti
    assert.equal(vfCalls(fake).length, 3);
    assert.deepEqual(vfCalls(fake).map((c) => c.args.ticker).sort(), ['AAA', 'BBB', 'CCC']);
  } finally { await fake.close(); }
});

test('daily: loi thuong o luot khoi ngoai khong lam ma failed / complete=false; ma do khong co fgn', async () => {
  const { fake, client } = await setup();
  try {
    const bad = { ...client, snapshot: client.snapshot, candles: client.candles, async volumeForeign(t) {
      if (t === 'BBB') throw Object.assign(new Error('boom'), { code: 'tool_error' });
      if (t === 'CCC') return { listVolumeForeignInfoDto: [] };
      return client.volumeForeign(t);
    } };
    const r = await runDaily({ client: bad, nowMs: NOW, sleep: noSleep });
    assert.deepEqual(r.failed, []);
    assert.equal(r.complete, true);
    assert.equal(r.tickerForeignOk, 1);
    assert.equal(r.tickerForeignTotal, 3);
    assert.ok(Array.isArray(r.stocks.find((s) => s.t === 'AAA').fgn));
    assert.equal('fgn' in r.stocks.find((s) => s.t === 'BBB'), false);
    assert.equal('fgn' in r.stocks.find((s) => s.t === 'CCC'), false);
  } finally { await fake.close(); }
});

test('daily: loi 5xx duoc thu lai mot lan', async () => {
  const fake = await startFakeTcbs({
    fixtures: { getMarketVolatility: (a) => ({ data: [{ data: SNAP[a.exchange] }] }), getLongTermCandleChart: (a) => ({ ticker: a.ticker, data: bars() }), getVolumeAndForeign: vf },
    failures: { getVolumeAndForeign: ['http500'] },
  });
  try {
    const client = createTcbsClient(createMcp({ accessToken: 'fake-access', endpoint: fake.url + '/mcp/' }));
    const r = await runDaily({ client, nowMs: NOW, sleep: noSleep, concurrency: 1 });
    assert.equal(r.tickerForeignOk, 3);
    assert.equal(vfCalls(fake).length, 4);
  } finally { await fake.close(); }
});

test('daily: FATAL o luot khoi ngoai dung luot do, khong doi complete/fatal cua nen', async () => {
  const { fake, client } = await setup();
  try {
    let calls = 0;
    const wrap = { ...client, snapshot: client.snapshot, candles: client.candles, foreignVal: client.foreignVal, async volumeForeign() {
      calls++;
      throw Object.assign(new Error('x'), { code: 'unauthorized' });
    } };
    const r = await runDaily({ client: wrap, nowMs: NOW, sleep: noSleep, concurrency: 1 });
    assert.equal(calls, 1); // dung ngay
    assert.equal(r.fatal, null);
    assert.equal(r.aborted, false);
    assert.equal(r.complete, true);
    assert.equal(r.loaded, 3);
    assert.deepEqual(r.failed, []);
    assert.equal(r.tickerForeignOk, 0);
    assert.ok(r.stocks.every((s) => s.d && s.w && s.m && !('fgn' in s)));
  } finally { await fake.close(); }
});

test('daily: dung lai fgn cua prev cung phien, khong goi lai; khac phien thi goi lai', async () => {
  const { fake, client } = await setup();
  try {
    const r1 = await runDaily({ client, nowMs: NOW, sleep: noSleep });
    const prev = { session: r1.session.date, stocks: r1.stocks.map((s) => ({ ...s, fgn: s.t === 'AAA' ? [[20261216, 99]] : s.fgn })) };
    const before = vfCalls(fake).length;
    const r2 = await runDaily({ client, prev, nowMs: NOW, sleep: noSleep });
    assert.equal(vfCalls(fake).length, before); // ca 3 ma da co fgn
    assert.deepEqual(r2.stocks.find((s) => s.t === 'AAA').fgn, [[20261216, 99]]);
    assert.equal(r2.tickerForeignOk, 3);
    // ma chua co fgn thi duoc goi
    const prev2 = { session: r1.session.date, stocks: r1.stocks.map((s) => (s.t === 'BBB' ? { ...s, fgn: undefined } : s)) };
    await runDaily({ client, prev: prev2, nowMs: NOW, sleep: noSleep });
    assert.equal(vfCalls(fake).length, before + 1);
    // phien khac: bo du lieu cu
    const prev3 = { session: '2026-12-15', stocks: r1.stocks };
    await runDaily({ client, prev: prev3, nowMs: NOW, sleep: noSleep });
    assert.equal(vfCalls(fake).length, before + 1 + 3);
  } finally { await fake.close(); }
});

test('daily: het gio thi khong goi khoi ngoai theo ma', async () => {
  const { fake, client } = await setup();
  try {
    let t = 0;
    // clock: nen chay duoc (deadline xa), nhung toi luot khoi ngoai da het gio
    const clock = () => t;
    const c2 = { ...client, snapshot: client.snapshot, foreignVal: client.foreignVal, async candles(...a) { const r = await client.candles(...a); t = 1000; return r; } };
    const r = await runDaily({ client: c2, nowMs: NOW, sleep: noSleep, clock, deadlineMs: 500, concurrency: 1 });
    assert.equal(vfCalls(fake).length, 0);
    assert.equal(r.tickerForeignOk, 0);
  } finally { await fake.close(); }
});

test('daily: client khong co volumeForeign -> khong loi', async () => {
  const { fake, client } = await setup();
  try {
    const old = { snapshot: (e) => client.snapshot(e), candles: (...a) => client.candles(...a) };
    const r = await runDaily({ client: old, nowMs: NOW, sleep: noSleep });
    assert.equal(r.complete, true);
    assert.equal(r.tickerForeignOk, 0);
  } finally { await fake.close(); }
});

test('daily: loi hoac het gio o luot khoi ngoai giu lai fgn phien truoc, nhung khong dem vao tickerForeignOk', async () => {
  const { fake, client } = await setup();
  try {
    const prevFgn = [[20261214, 5], [20261215, -3]];
    const r0 = await runDaily({ client, nowMs: NOW, sleep: noSleep });
    const prev = { session: '2026-12-15', stocks: r0.stocks.map((s) => ({ ...s, fgn: prevFgn })) };
    // Phien moi 16/12: AAA lay duoc moi, BBB loi, CCC rong -> BBB va CCC giu fgn cu 15/12, ok chi dem AAA (1/3).
    const bad = { ...client, snapshot: client.snapshot, candles: client.candles, foreignVal: client.foreignVal, async volumeForeign(t) {
      if (t === 'BBB') throw Object.assign(new Error('boom'), { code: 'tool_error' });
      if (t === 'CCC') return { listVolumeForeignInfoDto: [] };
      return client.volumeForeign(t);
    } };
    const r1 = await runDaily({ client: bad, prev, nowMs: NOW, sleep: noSleep });
    assert.equal(r1.tickerForeignOk, 1);
    assert.equal(r1.tickerForeignTotal, 3);
    assert.deepEqual(r1.stocks.find((s) => s.t === 'AAA').fgn, [[20261215, 11], [20261216, -22]]);
    assert.deepEqual(r1.stocks.find((s) => s.t === 'BBB').fgn, prevFgn);
    assert.deepEqual(r1.stocks.find((s) => s.t === 'CCC').fgn, prevFgn);
    // Luot bu cung phien 16/12: AAA da co fgn 16/12 nen khong goi lai; BBB va CCC chi co fgn 15/12 nen duoc goi bu.
    const before = vfCalls(fake).length;
    const r2 = await runDaily({ client, prev: { session: r1.session.date, stocks: r1.stocks }, nowMs: NOW, sleep: noSleep });
    assert.equal(r2.tickerForeignOk, 3);
    assert.deepEqual(vfCalls(fake).slice(before).map((c) => c.args.ticker).sort(), ['BBB', 'CCC']);
    assert.deepEqual(r2.stocks.find((s) => s.t === 'BBB').fgn, [[20261215, 11], [20261216, -22]]);
  } finally { await fake.close(); }
});

test('daily: het gio truoc luot khoi ngoai van giu lai fgn cu cua prev', async () => {
  const { fake, client } = await setup();
  try {
    const prevFgn = [[20261215, 7]];
    const r0 = await runDaily({ client, nowMs: NOW, sleep: noSleep });
    const prev = { session: '2026-12-15', stocks: r0.stocks.map((s) => ({ ...s, fgn: prevFgn })) };
    let t = 0;
    const clock = () => t;
    const c2 = { ...client, snapshot: client.snapshot, foreignVal: client.foreignVal, async candles(...a) { const r = await client.candles(...a); t = 1000; return r; } };
    const r = await runDaily({ client: c2, prev, nowMs: NOW, sleep: noSleep, clock, deadlineMs: 500, concurrency: 1 });
    assert.equal(r.tickerForeignOk, 0);
    assert.ok(r.stocks.every((s) => s.fgn?.[0]?.[0] === 20261215 && s.fgn?.[0]?.[1] === 7));
  } finally { await fake.close(); }
});

test('runForeign: cap nhat khoi ngoai toan thi truong va bu ma thieu ma khong goi snapshot hay nen', async () => {
  const { fake, client } = await setup({
    getMarketForeignVal: () => ({ data: [{ t: '16/12/26', v: 123e9 }] }),
  });
  try {
    const r0 = await runDaily({ client, nowMs: NOW, sleep: noSleep });
    // AAA da co fgn 16/12 -> tai su dung; BBB chi co 15/12 -> goi bu; CCC khong co -> goi bu.
    const prevStocks = r0.stocks.map((s) => (
      s.t === 'AAA' ? { ...s, fgn: [[20261216, 88]] }
        : s.t === 'BBB' ? { ...s, fgn: [[20261215, 5]] }
          : { ...s, fgn: undefined }
    ));
    const before = fake.calls.length;
    const rf = await runForeign({ client, prev: { stocks: prevStocks, market: r0.market }, sleep: noSleep });
    const added = fake.calls.slice(before);
    assert.equal(added.some((c) => c.tool === 'getMarketVolatility' || c.tool === 'getLongTermCandleChart'), false);
    assert.equal(rf.updated, true);
    assert.equal(rf.foreignOk, 22);
    assert.equal(rf.foreignTotal, 22);
    assert.equal(rf.tickerForeignOk, 3);
    assert.equal(rf.tickerForeignTotal, 3);
    assert.deepEqual(added.filter((c) => c.tool === 'getVolumeAndForeign').map((c) => c.args.ticker).sort(), ['BBB', 'CCC']);
    assert.deepEqual(rf.stocks.find((s) => s.t === 'AAA').fgn, [[20261216, 88]]);
    assert.deepEqual(rf.stocks.find((s) => s.t === 'BBB').fgn, [[20261215, 11], [20261216, -22]]);
    assert.deepEqual(rf.stocks.find((s) => s.t === 'CCC').fgn, [[20261215, 11], [20261216, -22]]);
    assert.ok(rf.market.foreign?.ex?.HOSE?.length > 0);
  } finally { await fake.close(); }
});

test('runForeign: loi hoac het gio giu nguyen fgn cu va market.foreign cu; prev rong -> updated=false', async () => {
  const { fake, client } = await setup();
  try {
    const empty = await runForeign({ client, prev: null, sleep: noSleep });
    assert.equal(empty.updated, false);
    assert.deepEqual(empty.stocks, []);

    const r0 = await runDaily({ client, nowMs: NOW, sleep: noSleep });
    const oldMarket = { vnindex: r0.market.vnindex, foreign: { ex: { HOSE: [[20261215, 10]] }, ind: {} } };
    const oldFgn = [[20261215, 9]];
    const prevStocks = r0.stocks.map((s) => ({ ...s, fgn: oldFgn }));
    const failing = {
      foreignVal: async () => { throw Object.assign(new Error('fail'), { code: 'tool_error' }); },
      volumeForeign: async () => { throw Object.assign(new Error('fail'), { code: 'tool_error' }); },
    };
    const rf = await runForeign({ client: failing, prev: { stocks: prevStocks, market: oldMarket }, sleep: noSleep });
    assert.equal(rf.updated, false);
    assert.deepEqual(rf.market.foreign, oldMarket.foreign);
    assert.ok(rf.stocks.every((s) => s.fgn?.[0]?.[0] === 20261215 && s.fgn?.[0]?.[1] === 9));
  } finally { await fake.close(); }
});
