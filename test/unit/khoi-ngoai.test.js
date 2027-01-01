import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseForeign, sumLast, clampSessions } from '../../src/shared/foreign.js';
import { foreignRows, industryNames, renderForeign } from '../../src/ui/view.js';
import { runDaily, ICB2 } from '../../scanner/daily.mjs';
import { createMcp, createTcbsClient } from '../../scanner/tcbs.mjs';
import { packStocks, unpackStocks } from '../../src/shared/pack.js';
import { startFakeTcbs } from '../helpers/fake-tcbs.mjs';

const pl = (data) => ({ e: 'HOSE', i: 'ALL', t: '1M', data });

test('parseForeign: sap xep lai, bo gio, nam 2 so, v/1e9 lam tron 2 so le', () => {
  const r = parseForeign(pl([
    { v: 3e9, av: 1, t: '03/02/26' },
    { v: -1.234567e9, av: 9, t: '01/02/26' },
    { v: 5e9, av: 2, t: '02/02/26 14:45' },
    { v: 2e9, t: '31/12/25' },
  ]));
  assert.deepEqual(r, [[20251231, 2], [20260201, -1.23], [20260202, 5], [20260203, 3]]);
});

test('parseForeign: trung ngay cong don cac cot trong cung phien; ban ghi hong bi bo', () => {
  const r = parseForeign(pl([
    { v: 1e9, t: '05/03/26' },
    { v: 2e9, t: '05/03/26 10:00' },
    { v: 290e9, t: '31/12/26' },
    { v: 131.3e9, t: '31/12/26' },
    { v: 'x', t: '06/03/26' },
    { v: NaN, t: '07/03/26' },
    { v: 1e9, t: '31/02/26' },
    { v: 1e9, t: 'abc' },
    { v: 1e9 },
    null,
    { v: 4e9, t: '04/03/26' },
  ]));
  assert.deepEqual(r, [[20260304, 4], [20260305, 3], [20261231, 421.3]]);
});

test('parseForeign: chi giu 120 phien moi nhat; payload hong -> []', () => {
  const data = [];
  for (let i = 0; i < 150; i++) {
    const d = new Date(Date.UTC(2026, 0, 1 + i));
    data.push({ v: (i + 1) * 1e9, t: `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/26` });
  }
  data.reverse();
  const r = parseForeign(pl(data));
  assert.equal(r.length, 120);
  assert.equal(r[119][1], 150);
  assert.equal(r[0][1], 31);
  for (const bad of [null, undefined, 5, {}, { data: 3 }, []]) assert.deepEqual(parseForeign(bad), []);
});

test('sumLast: du phien -> tong; thieu -> null', () => {
  const s = [[1, 1.5], [2, -2], [3, 4], [4, 0.25]];
  assert.equal(sumLast(s, 2), 4.25);
  assert.equal(sumLast(s, 4), 3.75);
  assert.equal(sumLast(s, 5), null);
  assert.equal(sumLast([], 5), null);
  assert.equal(sumLast(null, 5), null);
});

const series = (n, v) => Array.from({ length: n }, (_, i) => [20260101 + i, v]);
test('foreignRows: 3 san truoc, nganh theo tong n tang dan, null cuoi, ten nganh hoac ma', () => {
  const foreign = {
    ex: { HNX: series(60, 1), HOSE: series(60, -1), UPCOM: series(3, 1) },
    ind: { 8300: series(60, 2), 5300: series(60, -3), 1300: series(10, 5), 9500: series(60, 0) },
  };
  const names = { 8300: 'Ngân hàng', 5300: 'Bán lẻ' };
  const r20 = foreignRows(foreign, names, 20);
  assert.deepEqual(r20.map((r) => r.label), ['HOSE', 'HNX', 'UPCOM', 'Bán lẻ', 'Ngành 9500', 'Ngân hàng', 'Ngành 1300']);
  assert.deepEqual(r20.map((r) => r.sum), [-20, 20, null, -60, 0, 40, null]);
  assert.deepEqual(Object.keys(r20[0]), ['label', 'sum']);
  // doi n: thu tu va null thay doi (1300 chi co 10 phien)
  const r5 = foreignRows(foreign, names, 5);
  assert.deepEqual(r5.map((r) => r.sum), [-5, 5, null, -15, 0, 10, 25]);
  assert.deepEqual(r5.map((r) => r.label).slice(3), ['Bán lẻ', 'Ngành 9500', 'Ngân hàng', 'Ngành 1300']);
  assert.equal(foreignRows(foreign, names, 120)[0].sum, null); // thieu phien
  assert.equal(foreignRows(foreign, new Map([['8300', 'Ngân hàng']]), 5).find((r) => r.label === 'Ngân hàng').sum, 10);
  assert.equal(foreignRows(foreign, names).length, 7); // n mac dinh 20
  assert.deepEqual(foreignRows(null, {}, 20), []);
  assert.deepEqual(foreignRows({}, {}, 20), []);
});

test('clampSessions: kep 1..120, sai thi mac dinh 20', () => {
  assert.equal(clampSessions('0'), 1);
  assert.equal(clampSessions(-5), 1);
  assert.equal(clampSessions('500'), 120);
  assert.equal(clampSessions('45'), 45);
  assert.equal(clampSessions('7,6'), 8);
  for (const bad of ['', 'abc', null, undefined, NaN, '   ']) assert.equal(clampSessions(bad), 20);
});

test('industryNames: lay ten tu f.ind/f.indId cua co phieu', () => {
  const n = industryNames([{ f: { indId: '8300', ind: 'Ngân hàng' } }, { f: { indId: '8300', ind: 'khác' } }, { f: {} }, {}, { f: { indId: '5300' } }]);
  assert.equal(n['8300'], 'Ngân hàng');
  assert.equal(n['5300'], undefined);
});

test('renderForeign: chi textContent, dau +/−, class good/bad, null la —, rong thi an', () => {
  // DOM toi gian
  const mk = (tag) => {
    const el = {
      tag, children: [], attrs: {}, className: '', hidden: false, _text: '',
      setAttribute(k, v) { this.attrs[k] = v; },
      addEventListener() {},
      append(...k) { this.children.push(...k); },
      replaceChildren(...k) { this.children = k; },
      get textContent() { return this._text + this.children.map((c) => c.textContent ?? String(c)).join(''); },
      set textContent(v) { this._text = v; this.children = []; },
    };
    return el;
  };
  globalThis.document = { createElement: mk, createTextNode: (t) => ({ textContent: String(t), nodeType: 3 }) };
  globalThis.Node = class {};
  // h() dung `instanceof Node`: bien mk thanh instance
  const origMk = mk;
  globalThis.document.createElement = (t) => Object.setPrototypeOf(origMk(t), globalThis.Node.prototype);
  globalThis.document.createTextNode = (t) => Object.setPrototypeOf({ textContent: String(t) }, globalThis.Node.prototype);
  try {
    const el = globalThis.document.createElement('div');
    renderForeign(el, [{ label: '<b>HOSE</b>', sum: 12.5 }, { label: 'X', sum: -3.4 }, { label: 'Y', sum: null }, { label: 'Z', sum: 1234.5 }, { label: 'W', sum: -0.04 }], 37);
    assert.equal(el.hidden, false);
    const walk = (n, out = []) => { out.push(n); for (const c of n.children || []) walk(c, out); return out; };
    const all = walk(el);
    const text = el.textContent;
    assert.match(text, /Khối ngoại mua\/bán ròng \(tỉ đồng\)/);
    assert.match(text, /Ròng 37 phiên/);
    assert.doesNotMatch(text, /5 phiên|60 phiên/);
    assert.ok(text.includes('<b>HOSE</b>')); // nguyen van, khong parse HTML
    assert.ok(text.includes('+12,5') && text.includes('−3,4') && text.includes('—') && text.includes('+1.234,5'));
    const tds = all.filter((n) => n.tag === 'td');
    const byText = (t) => tds.find((n) => n.textContent === t);
    assert.match(byText('+12,5').className, /good/);
    assert.match(byText('−3,4').className, /bad/);
    assert.doesNotMatch(byText('—').className, /good|bad/);
    assert.doesNotMatch(byText('0,0').className, /good|bad/); // -0,04 hien 0,0: khong dau, khong mau
    assert.ok(all.some((n) => n.tag === 'details'));
    const inp = all.find((n) => n.tag === 'input');
    assert.equal(inp.value, '37');
    assert.equal(all.filter((n) => n.tag === 'th').length, 2);
    assert.equal(all.filter((n) => n.tag === 'tr').every((tr) => tr.children.length === 2), true);
    renderForeign(el, []);
    assert.equal(el.hidden, true);
    renderForeign(el, null);
    assert.equal(el.hidden, true);
  } finally { delete globalThis.document; delete globalThis.Node; }
});

// ---- scanner ----
const NOW = Date.parse('2026-12-16T09:00:00Z');
const bars = (n = 3) => Array.from({ length: n }, (_, i) => ({ open: 10, high: 12, low: 9, close: 11 + i, volume: 1000, tradingDate: `2026-12-${String(14 + i).padStart(2, '0')}T00:00:00.000Z` }));
const noSleep = async () => {};
const row = (t) => ({ t, val: 22e9, avgrs: 50, mc: 1e12 });
const fixtures = (foreign) => ({
  getMarketVolatility: (a) => ({ data: [{ data: a.exchange === 'HOSE' ? [row('AAA')] : [] }] }),
  getLongTermCandleChart: (a) => ({ ticker: a.ticker, data: bars() }),
  ...(foreign ? { getMarketForeignVal: foreign } : {}),
});
const mkClient = async (fx, failures) => {
  const fake = await startFakeTcbs({ fixtures: fx, failures });
  return { fake, client: createTcbsClient(createMcp({ accessToken: 'fake-access', endpoint: fake.url + '/mcp/' })) };
};
const foreignCalls = (fake) => fake.calls.filter((c) => c.tool === 'getMarketForeignVal').map((c) => c.args);

test('tcbs.foreignVal goi getMarketForeignVal voi {exchange, industry}', async () => {
  const { fake, client } = await mkClient(fixtures(() => pl([{ v: 1e9, t: '01/12/26' }])));
  try {
    const p = await client.foreignVal('HOSE', 'ALL');
    assert.equal(p.data.length, 1);
    assert.deepEqual(foreignCalls(fake), [{ exchange: 'HOSE', industry: 'ALL' }]);
  } finally { await fake.close(); }
});

test('daily: 3 san + 19 nganh tuan tu, market.foreign dung cau truc; mot khoa loi chi bo khoa do', async () => {
  const fx = fixtures((a) => {
    if (a.industry === '1700') return { e: 'ALL', i: '1700', data: [] }; // rong: khoa nay bi bo
    return pl([{ v: (a.exchange === 'HOSE' ? 2 : 1) * 1e9, t: '02/12/26' }, { v: 1e9, t: '01/12/26' }]);
  });
  const { fake, client } = await mkClient(fx);
  try {
    const r = await runDaily({ client, nowMs: NOW, sleep: noSleep });
    const calls = foreignCalls(fake);
    assert.equal(calls.length, 3 + ICB2.length);
    assert.equal(ICB2.length, 19);
    assert.deepEqual(calls.slice(0, 3), ['HOSE', 'HNX', 'UPCOM'].map((exchange) => ({ exchange, industry: 'ALL' })));
    assert.deepEqual(calls[3], { exchange: 'ALL', industry: '0500' });
    assert.deepEqual(Object.keys(r.market.foreign.ex), ['HOSE', 'HNX', 'UPCOM']);
    assert.equal(Object.keys(r.market.foreign.ind).length, 18);
    assert.equal(r.market.foreign.ind['1700'], undefined);
    assert.deepEqual(r.market.foreign.ex.HOSE, [[20261201, 1], [20261202, 2]]);
    assert.equal(r.foreignOk, 21);
    assert.equal(r.foreignTotal, 22);
    assert.equal(r.loaded, 1); // nen van ra
    assert.equal(r.fatal, null);
  } finally { await fake.close(); }
});

test('daily: loi FATAL o khoa khoi ngoai dung phan khoi ngoai, nen van ra, khong dat fatal', async () => {
  const fx = fixtures(() => pl([{ v: 1e9, t: '01/12/26' }]));
  const { fake, client } = await mkClient(fx, { getMarketForeignVal: ['ok', '401'] });
  try {
    const r = await runDaily({ client, nowMs: NOW, sleep: noSleep });
    assert.equal(foreignCalls(fake).length, 2); // dung sau lan loi FATAL
    assert.equal(r.loaded, 1);
    assert.equal(r.fatal, null);
    assert.equal(r.aborted, false);
    assert.deepEqual(Object.keys(r.market.foreign.ex), ['HOSE']);
    assert.equal(r.foreignOk, 1);
  } finally { await fake.close(); }
});

test('daily: khong lay duoc khoa nao -> khong co market.foreign', async () => {
  const { fake, client } = await mkClient(fixtures(null)); // tool khong co: tool_error
  try {
    const r = await runDaily({ client, nowMs: NOW, sleep: noSleep });
    assert.equal('foreign' in r.market, false);
    assert.equal(r.foreignOk, 0);
    assert.equal(r.loaded, 1);
  } finally { await fake.close(); }
});

test('daily: client giả thử lại một lần khi loi co the thu lai', async () => {
  let n = 0;
  const client = {
    candles: async () => ({ date: ['2026-12-16'], open: [1], high: [1], low: [1], close: [1], volume: [1] }),
    snapshot: async (ex) => (ex === 'HOSE' ? [row('AAA')] : [row('B' + ex)]),
    foreignVal: async () => {
      if (++n === 1) throw Object.assign(new Error('x'), { code: 'http_5xx', retryable: true });
      return pl([{ v: 1e9, t: '01/12/26' }]);
    },
  };
  const r = await runDaily({ client, nowMs: NOW, sleep: noSleep });
  assert.equal(r.foreignOk, 22);
  assert.equal(n, 23);
});

test('pack: market.foreign di qua packStocks/unpackStocks; goi cu khong co foreign van doc duoc', () => {
  const vn = { date: ['2026-12-16'], open: [1], high: [1], low: [1], close: [1], volume: [1] };
  const foreign = { ex: { HOSE: [[20261201, 1.5]] }, ind: { 8300: [[20261201, -2]] } };
  const j = JSON.parse(JSON.stringify(packStocks([{ t: 'AAA', ex: 'HOSE', avgrs: 1, mc: 1, d: vn }], ['d'], { vnindex: vn, foreign })));
  assert.deepEqual(unpackStocks(j).market.foreign, foreign);
  const old = JSON.parse(JSON.stringify(packStocks([{ t: 'AAA', ex: 'HOSE', avgrs: 1, mc: 1, d: vn }], ['d'], { vnindex: vn })));
  assert.equal('foreign' in old.market, false);
  assert.equal(unpackStocks(old).market.foreign, undefined);
  assert.equal(unpackStocks({ ...old, market: { vnindex: old.market.vnindex, foreign: 'rac' } }).market.foreign, undefined);
});
