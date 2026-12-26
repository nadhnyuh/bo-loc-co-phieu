// Market-wide numbers of the "Ngành" tab. All data is made up.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { marketPe, breadthMa, moneyFlow, recentFlow, flowStatus } from '../../src/dash/market.js';

// mc in VND, profit of the 4 newest quarters in billion VND.
const S = (t, mcBn, profit, o = {}) => ({ t, ex: o.ex ?? 'HOSE', mc: mcBn === null ? null : mcBn * 1e9, f: profit === undefined ? o.f : { yr: { profit: [profit, 1, 1] } } });

test('marketPe: total cap over total profit, losses included; median of positive P/E only', () => {
  const r = marketPe([S('A', 1000, 100), S('B', 3000, 150, { ex: 'HNX' }), S('C', 500, -50), S('D', 900, 30)]);
  assert.equal(r.v, 5400 / 230);
  assert.equal(r.n, 4);
  assert.equal(r.total, 4);
  assert.equal(r.share, 1);
  assert.equal(r.median, 20); // 10, 20, 30
  assert.equal(r.nMedian, 3);
});

test('marketPe: UPCOM is left out, a missing side drops the stock and lowers the share', () => {
  const r = marketPe([S('A', 1000, 100), S('U', 9000, 1, { ex: 'UPCOM' }), S('N', 1000, null), S('M', 2000), S('X', null, 5), S('Z', 0, 5),
    S('Y', 1000, undefined, { f: { yr: {} } })]);
  assert.equal(r.v, 10);
  assert.equal(r.n, 1);
  assert.equal(r.total, 6);
  assert.equal(r.share, 1000 / 5000); // A of A, N, M, Y (those with a cap)
});

test('marketPe: nothing usable or total profit not positive is null, never 0', () => {
  assert.deepEqual(marketPe([]), { v: null, n: 0, total: 0, share: null, median: null, nMedian: 0 });
  assert.equal(marketPe([S('A', 100, -5), S('B', 100, 5)]).v, null);
  assert.equal(marketPe([S('A', 100, -5)]).median, null);
  assert.equal(marketPe(null).v, null);
});

const day = (i) => new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10);
const series = (close, days = close.map((_, i) => i)) => ({ d: { date: days.map(day), close } });

test('breadthMa: by date, own n candles, strictly above the average', () => {
  const stocks = [
    series([1, 2, 3, 4]), // above on every counted day
    series([4, 3, 2, 1]), // below
    series([5, 5, 5, 5]), // equal is not above
    series([1, 9, 2], [0, 1, 3]), // no candle on day 2
  ];
  const out = breadthMa(stocks, { n: 2 });
  assert.deepEqual(out, [
    { date: day(1), above: 2, total: 4, pct: 50 },
    { date: day(2), above: 1, total: 3, pct: 100 / 3 },
    { date: day(3), above: 1, total: 4, pct: 25 },
  ]);
});

test('breadthMa: thin days are dropped, nothing after the session, holes make the window unknown', () => {
  const full = Array.from({ length: 5 }, () => series([1, 2, 3, 4, 5]));
  const old = series([1, 2, 3], [-20, -19, -18]); // halted long ago: its days have 1 stock only
  const out = breadthMa([...full, old], { n: 2, session: day(3) });
  assert.deepEqual(out.map((p) => p.date), [day(1), day(2), day(3)]);
  assert.deepEqual(breadthMa([series([1, null, 3, 4])], { n: 2 }).map((p) => p.date), [day(3)]);
  assert.deepEqual(breadthMa([series([1, 2])], { n: 3 }), []);
  assert.deepEqual(breadthMa([{}, { d: { close: [1, 2] } }], { n: 2 }), []);
  assert.deepEqual(breadthMa(null), []);
});

test('breadthMa matches a plain recomputation and is quick on ~700 x 250 candles', () => {
  let x = 7;
  const rnd = () => (x = (x * 48271) % 2147483647) % 1000 + 1;
  const stocks = Array.from({ length: 700 }, () => series(Array.from({ length: 250 }, rnd)));
  const t0 = performance.now();
  const out = breadthMa(stocks, { n: 50 });
  assert.ok(performance.now() - t0 < 1000);
  assert.equal(out.length, 201);
  const last = stocks.filter((s) => s.d.close[249] > s.d.close.slice(-50).reduce((a, b) => a + b) / 50).length;
  assert.equal(out.at(-1).above, last);
});

// moneyFlow with a 3-session average: calendar = days 0..4, window = days 1..4, newest session = day 4.
const CAL = [0, 1, 2, 3, 4].map(day);
const M = (t, close, volume, o = {}) => ({ t, f: o.ind ? { indId: o.ind, ind: `Ngành ${o.ind}` } : null, d: { date: (o.days ?? close.map((_, i) => i)).map(day), close, volume } });
const flow = (stocks, o) => moneyFlow(stocks, { calendar: CAL, session: day(4), n: 3, ...o });

test('moneyFlow: this session over the average of the sessions before it, share in rising and falling stocks', () => {
  const r = flow([
    M('UP', [10, 10, 10, 10, 20], [999, 10, 10, 10, 30]), // 600 now, 300 before; day 0 is outside the window
    M('DN', [10, 10, 10, 10, 5], [999, 20, 20, 20, 60]), // 300 now, 600 before
    M('EQ', [10, 10, 10, 10, 10], [999, 10, 10, 10, 10]), // 100 now, 300 before
  ]);
  assert.equal(r.date, day(4));
  assert.deepEqual([r.value, r.ratio, r.up, r.down, r.n, r.total], [1000, 1000 / 400, 60, 30, 3, 3]);
  assert.deepEqual(r.sectors, []);
  assert.deepEqual(r.top, { t: 'UP', share: 60 });
});

test('moneyFlow: a day without a candle counts 0; no candle today, newly listed or a bad candle leaves the stock out', () => {
  const ok = M('OK', [10, 10, 10, 12], [10, 10, 10, 10], { days: [0, 1, 3, 4] }); // day 2 missing: 200 / 3 on average
  const out = [
    M('HALT', [10, 10, 10, 10], [10, 10, 10, 10]),
    M('NEW', [10, 10, 10], [10, 10, 10], { days: [2, 3, 4] }),
    M('BAD', [10, 10, 10, 10, 10], [10, 10, null, 10, 10]),
    { t: 'NONE' },
  ];
  const r = flow([ok, ...out]);
  assert.deepEqual([r.n, r.total, r.value], [1, 5, 120]);
  assert.ok(Math.abs(r.ratio - 120 / (200 / 3)) < 1e-12);
  const bad0 = M('B0', [null, 10, 10, 10, 10], [10, 10, 10, 10, 10]); // bad only before the window
  assert.equal(flow([bad0]).n, 1);
});

test('moneyFlow: sectors need 3 stocks, busiest first, one that never traded before is last', () => {
  const st = (ind, now, before) => [1, 2, 3].map((i) => M(`${ind}${i}`, [1, 1, 1, 1, 1], [before, before, before, before, now], { ind }));
  const r = flow([...st('A', 10, 10), ...st('B', 30, 10), ...st('Z', 5, 0), ...st('C', 99, 1).slice(1)]);
  assert.deepEqual(r.sectors.map((x) => [x.id, x.name, x.ratio, x.n]), [['B', 'Ngành B', 3, 3], ['A', 'Ngành A', 1, 3], ['Z', 'Ngành Z', null, 3]]);
  assert.equal(r.n, 11); // the small sector still counts in the whole market
});

test('moneyFlow: a sector under 1% of the usual value is ranked after the others, however high its ratio', () => {
  const st = (ind, now, before) => [1, 2, 3].map((i) => M(`${ind}${i}`, [1, 1, 1, 1, 1], [before, before, before, before, now], { ind }));
  const r = flow([...st('TINY', 90, 9), ...st('BIG', 900, 1000), ...st('EDGE', 10.2, 10.2), ...st('NEW', 5, 0)]);
  assert.deepEqual(r.sectors.map((x) => [x.id, x.small]), [['EDGE', false], ['BIG', false], ['TINY', true], ['NEW', true]]);
  assert.equal(r.sectors[2].ratio, 10);
  assert.ok(Math.abs(r.sectors[1].top.share - 100 / 3) < 1e-9);
});

test('recentFlow: the last sessions oldest first, null where the window is too short', () => {
  const s = [M('A', [1, 1, 1, 1, 1], [10, 10, 10, 20, 40])];
  const r = recentFlow(s, { calendar: CAL, session: day(4), n: 3 });
  assert.deepEqual(r.map((x) => x.date), CAL);
  assert.deepEqual(r.map((x) => x.ratio), [null, null, null, 2, 3]);
  assert.equal(r.at(-1).ratio, flow(s).ratio);
  assert.deepEqual(recentFlow(s, { calendar: CAL, session: day(3), n: 3, count: 1 }), [{ date: day(3), ratio: 2 }]);
  for (const o of [{}, { calendar: null }, { calendar: CAL, session: day(9) }]) assert.deepEqual(recentFlow(s, o), []);
});

test('moneyFlow: nothing to compute is null, never 0', () => {
  const s = [M('A', [1, 1, 1, 1, 1], [1, 1, 1, 1, 1])];
  for (const r of [flow([]), flow(null), flow(s, { calendar: null }), flow(s, { calendar: CAL.slice(2) }), flow(s, { session: day(9) })]) {
    assert.deepEqual([r.value, r.ratio, r.up, r.down, r.n, r.sectors], [null, null, null, null, 0, []]);
  }
  assert.equal(flow(s, { calendar: CAL.slice(2) }).date, null);
  const quiet = flow([M('Q', [1, 1, 1, 1, 1], [1, 1, 1, 1, 0])]);
  assert.deepEqual([quiet.value, quiet.ratio, quiet.up, quiet.vsAvg, quiet.flat, quiet.avgUp, quiet.avgDown, quiet.tilt], [0, 0, null, -100, null, null, null, null]);
});

test('moneyFlow: 3-way counts and values, vsAvg %, average per up/down stock and tilt', () => {
  const r = flow([
    M('U1', [10, 10, 10, 10, 20], [1, 10, 10, 10, 10]), // 200 up
    M('U2', [10, 10, 10, 10, 20], [1, 10, 10, 10, 10]), // 200 up -> avgUp = 200
    M('F1', [10, 10, 10, 10, 10], [1, 10, 10, 10, 10]), // 100 flat
    M('D1', [10, 10, 10, 10, 5], [1, 20, 20, 20, 100]), // 500 down -> avgDown = 500
  ]);
  assert.deepEqual([r.upN, r.flatN, r.downN], [2, 1, 1]);
  assert.deepEqual([r.upValue, r.flatValue, r.downValue], [400, 100, 500]);
  assert.deepEqual([r.up, r.flat, r.down], [40, 10, 50]);
  // before sum = (300 + 300 + 300 + 600) = 1500, avg = 500, value = 1000 -> ratio = 2, vsAvg = +100%
  assert.equal(r.ratio, 2);
  assert.equal(r.vsAvg, 100);
  assert.equal(r.avgUp, 200);
  assert.equal(r.avgDown, 500);
  assert.equal(r.tilt, 'down');

  const even = flow([
    M('U1', [10, 10, 10, 10, 20], [1, 10, 10, 10, 5]), // 100 up
    M('D1', [10, 10, 10, 10, 5], [1, 10, 10, 10, 21]), // 105 down (within 10%)
  ]);
  assert.equal(even.tilt, 'even');

  const upOnly = flow([M('U1', [10, 10, 10, 10, 20], [1, 10, 10, 10, 5])]);
  assert.deepEqual([upOnly.avgUp, upOnly.avgDown, upOnly.tilt], [100, null, 'up']);
});

test('flowStatus: classifies market breadth and value concentration without advice', () => {
  assert.equal(flowStatus(null), null);
  assert.equal(flowStatus({ n: 0, up: null, down: null }), null);
  assert.deepEqual(flowStatus({ n: 368, up: 8, down: 91, upN: 46, downN: 288 }), {
    tone: 'down', title: 'Giảm mạnh', sub: 'Áp lực bán lan rộng',
  });
  assert.deepEqual(flowStatus({ n: 360, up: 80, down: 15, upN: 260, downN: 80 }), {
    tone: 'up', title: 'Tăng mạnh', sub: 'Đà tăng lan rộng',
  });
  assert.deepEqual(flowStatus({ n: 360, up: 62, down: 30, upN: 210, downN: 120 }), {
    tone: 'up', title: 'Tăng tốt', sub: 'Tiền lan toả',
  });
  assert.deepEqual(flowStatus({ n: 360, up: 48, down: 46, upN: 160, downN: 160 }), {
    tone: 'flat', title: 'Giằng co', sub: 'Cung cầu khá cân bằng',
  });
  assert.deepEqual(flowStatus({ n: 360, up: 75, down: 20, upN: 50, downN: 250 }), {
    tone: 'up', title: 'Phân hoá', sub: 'Giá trị dồn vào nhóm mã tăng',
  });
});

