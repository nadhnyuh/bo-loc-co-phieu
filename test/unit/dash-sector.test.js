import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sectorRows, sortSectors, unknownCount, GROUPS } from '../../src/dash/sector.js';
import { mount } from '../../src/ui/dash-sector.js';

// 61 closes: base everywhere, except the last (now) and the close n sessions back.
const closes = ({ now = 100, c1 = 100, c5 = 100, c20 = 100, c60 = 100 } = {}) => {
  const a = Array(61).fill(100);
  a[60] = now; a[59] = c1; a[55] = c5; a[40] = c20; a[0] = c60;
  return a;
};
const series = (close, volume = close.map(() => 1000)) => ({ close, volume });
// A stock whose 20- and 60-session changes are exactly p20 and p60 %.
const S = (t, indId, p20, p60, extra = {}) => ({
  t, f: { indId, ind: `Ngành ${indId}` }, d: series(closes({ now: 100, c20: 100 / (1 + p20 / 100), c60: 100 / (1 + p60 / 100) })), ...extra,
});
const DS = (stocks, index = series(closes())) => ({ stocks, market: { vnindex: index } });
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} != ${b}`);
const byId = (rows) => Object.fromEntries(rows.map((r) => [r.id, r]));

test('medians per horizon, rel20 and rel60 against VN-Index', () => {
  const st = (t, c) => ({ t, f: { indId: 'A', ind: 'Ngân hàng' }, d: series(closes(c)) });
  const stocks = [
    st('A1', { now: 110, c1: 100, c5: 88, c20: 100, c60: 50 }),  // c1 10, c5 25, c20 10, c60 120
    st('A2', { now: 120, c1: 100, c5: 100, c20: 96, c60: 100 }), // c1 20, c5 20, c20 25, c60 20
    st('A3', { now: 90, c1: 100, c5: 100, c20: 120, c60: 75 }),  // c1 -10, c5 -10, c20 -25, c60 20
    st('A4', { now: 100, c1: 100, c5: 100, c20: 80, c60: 100 }), // c1 0, c5 0, c20 25, c60 0
  ];
  const index = series(closes({ now: 105, c20: 100, c60: 84 })); // c20 5, c60 25
  const [r] = sectorRows(DS(stocks, index));
  assert.equal(r.name, 'Ngân hàng');
  assert.equal(r.count, 4);
  assert.deepEqual(r.tickers, ['A1', 'A2', 'A3', 'A4']);
  near(r.c1, 5); near(r.c5, 10); near(r.c20, 17.5); near(r.c60, 20);
  near(r.rel20, 12.5); near(r.rel60, -5);
  assert.equal(r.group, 'improve');
  const [noIndex] = sectorRows(DS(stocks, null));
  assert.equal(noIndex.rel20, null);
  assert.equal(noIndex.group, null);
});

test('four groups, and 0 counts as not behind', () => {
  const ind = (id, p20, p60) => [1, 2, 3].map((i) => S(`${id}${i}`, id, p20, p60));
  const rows = byId(sectorRows(DS([
    ...ind('LE', 2, 3), ...ind('IM', 2, -3), ...ind('WE', -2, 3), ...ind('LA', -2, -3),
    ...ind('Z0', 0, 0), ...ind('Z1', 0, -3), ...ind('Z2', -2, 0),
  ])));
  assert.deepEqual(['LE', 'IM', 'WE', 'LA', 'Z0', 'Z1', 'Z2'].map((k) => rows[k].group),
    ['lead', 'improve', 'weaken', 'lag', 'lead', 'improve', 'weaken']);
  assert.deepEqual(GROUPS.map((g) => g[0]), ['lead', 'improve', 'weaken', 'lag']);
  assert.deepEqual(GROUPS, [['lead', 'Dẫn dắt'], ['improve', 'Đang lên'], ['weaken', 'Hạ nhiệt'], ['lag', 'Tụt lại']]);
});

test('under minStocks: medians, breadth and group are null; unknown industry is only counted', () => {
  const stocks = [S('A', 'X', 1, 1), S('B', 'X', 1, 1), { t: 'N', d: series(closes()) }, { t: 'O', f: {} }];
  const rows = sectorRows(DS(stocks));
  assert.equal(rows.length, 1);
  const [r] = rows;
  assert.equal(r.count, 2);
  for (const k of ['c1', 'c5', 'c20', 'c60', 'rel20', 'rel60', 'breadth', 'group']) assert.equal(r[k], null, k);
  assert.equal(unknownCount(DS(stocks)), 2);
  assert.equal(sectorRows(DS(stocks), { minStocks: 2 })[0].group, 'lead');
});

test('breadth counts only stocks with an MA50, strictly above it', () => {
  const st = (t, close) => ({ t, f: { indId: 'B', ind: 'B' }, d: series(close) });
  const up = closes({ now: 130 });
  const down = closes({ now: 70 });
  const [r] = sectorRows(DS([st('U', up), st('D', down), st('E', closes()), st('F', down), st('SHORT', [1, 2, 3])]));
  assert.equal(r.breadth, 25);
});

test('flow: sum of 5-session values over sum of 20-session values, only stocks with both', () => {
  const st = (t, close, volume) => ({ t, f: { indId: 'C', ind: 'C' }, d: { close, volume } });
  const flat = Array(20).fill(10);
  const a = st('A', flat, [...Array(15).fill(100), ...Array(5).fill(300)]); // tb5 3000, tb20 1500
  const b = st('B', flat, Array(20).fill(100)); // tb5 1000, tb20 1000
  const short = st('S', Array(10).fill(10), Array(10).fill(1e9));
  near(sectorRows(DS([a, b, short, { t: 'X', f: { indId: 'C' } }]))[0].flow, 4000 / 2500);
  assert.equal(sectorRows(DS([short]))[0].flow, null);
});

test('foreign net: the industry series of the dataset; too short or absent -> null', () => {
  const fgn = (n, v) => Array.from({ length: n }, (_, i) => [20260101 + i, v]);
  const ds = DS([S('A', 'D', 1, 1, { fgn: fgn(20, 99) }), S('B', 'E', 1, 1), S('C', 'F', 1, 1)]);
  ds.market.foreign = { ind: { D: fgn(20, -1.5), E: fgn(6, 2) } };
  const r = byId(sectorRows(ds));
  assert.deepEqual([r.D.f5, r.D.f20], [-7.5, -30]); // not the sum of the stocks' own series
  assert.deepEqual([r.E.f5, r.E.f20], [10, null]);
  assert.deepEqual([r.F.f5, r.F.f20], [null, null]);
});

test('stocks with no candles, and empty datasets', () => {
  const [r] = sectorRows(DS(['A', 'B', 'C'].map((t) => ({ t, f: { indId: 'E', ind: 'E' } }))));
  assert.equal(r.count, 3);
  for (const k of ['c1', 'c20', 'rel60', 'breadth', 'flow', 'f5', 'group']) assert.equal(r[k], null, k);
  for (const d of [null, undefined, {}, { stocks: [] }]) {
    assert.deepEqual(sectorRows(d), []);
    assert.equal(unknownCount(d), 0);
  }
});

test('sortSectors: descending, nulls last, input untouched', () => {
  const rows = [{ name: 'a', c20: null }, { name: 'b', c20: -1 }, { name: 'c', c20: 4 }, { name: 'd', c20: 0 }];
  assert.deepEqual(sortSectors(rows, 'c20').map((r) => r.name), ['c', 'd', 'b', 'a']);
  assert.equal(rows[0].name, 'a');
});

// A tiny DOM, just enough for h() and replaceChildren().
function fakeDom() {
  class N {
    constructor() { this.children = []; this.attrs = {}; this.className = ''; this.on = {}; }
    setAttribute(k, v) { this.attrs[k] = v; }
    addEventListener(k, f) { this.on[k] = f; }
    append(...k) { this.children.push(...k); }
    replaceChildren(...k) { this.children = k; }
  }
  class T extends N { constructor(t) { super(); this.text = t; } }
  globalThis.Node = N;
  globalThis.document = { createElement: (tag) => Object.assign(new N(), { tag }), createTextNode: (t) => new T(t) };
}
const all = (n) => [n, ...n.children.flatMap(all)];
const textOf = (n) => all(n).map((x) => x.text ?? '').join('');
const find = (root, cls) => all(root).filter((n) => n.className.split(' ').includes(cls));

test('render: empty states, data stays text, open row and horizon survive render(), actions', () => {
  fakeDom();
  const el = document.createElement('div');
  let dataset = null;
  const calls = [];
  const tab = mount(el, { dataset: () => dataset, openTicker: (t) => calls.push(t), filterIndustry: (id) => calls.push(id) });
  tab.render(null);
  assert.equal(el.children[0].className, 'empty');
  dataset = DS([{ t: 'A', d: series(closes()) }]);
  tab.render(null);
  assert.match(textOf(el), /lần quét cơ bản/);

  const many = Array.from({ length: 18 }, (_, i) => S(`M${i}`, '8300', i, -i));
  for (const s of many) s.f.ind = '<b>x</b>';
  dataset = DS(many);
  tab.render(null);
  const row = () => find(el, 'sec-row')[0];
  assert.equal(find(el, 'sec-name')[0].children[0].text, '<b>x</b>');
  assert.equal(all(el).some((n) => n.tag === 'b'), false);
  assert.equal(row().attrs['aria-expanded'], 'false');
  assert.equal(find(el, 'dbar-fill')[0].attrs.style, '--x:100%');
  row().on.click();
  find(el, 'seg')[0].children[3].on.click(); // 60 sessions
  tab.render(null);
  assert.equal(row().attrs['aria-expanded'], 'true');
  assert.equal(find(el, 'seg')[0].children[3].attrs['aria-pressed'], 'true');
  assert.match(find(el, 'dbar-fill')[0].className, /down/);
  assert.equal(find(el, 'sec-tkr').length, 15);
  assert.equal(textOf(find(el, 'sec-tkr')[0]), 'M00,0%'); // best over 60 sessions first
  find(el, 'ghost')[0].on.click();
  assert.equal(find(el, 'sec-tkr').length, 18);
  find(el, 'sec-tkr')[1].on.click();
  find(el, 'primary')[0].on.click();
  assert.deepEqual(calls, ['M1', '8300']);
});

// ---- halted stocks and skipped sessions ----
const days = Array.from({ length: 81 }, (_, i) => new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10));
const path = days.map((_, i) => 1000 + i * 7 + (i % 9) * 11); // a moving market
const like = (t, keep) => { // a stock that moves exactly like VN-Index, with candles only on the days `keep` accepts
  const at = days.map((_, i) => i).filter(keep);
  return { t, f: { indId: 'H', ind: 'Ngành H' }, d: { date: at.map((i) => days[i]), close: at.map((i) => path[i]), volume: at.map(() => 1000) } };
};
const market = { vnindex: { date: days, close: path } };

test('halted stocks are left out and counted, so an industry that moves like the index is level with it', () => {
  const live = [1, 2, 3].map((i) => like(`L${i}`, () => true));
  const halted = [1, 2, 3, 4].map((i) => like(`H${i}`, (k) => k < 72));
  const [r] = sectorRows({ stocks: [...live, ...halted], session: { date: days.at(-1) }, market });
  assert.deepEqual([r.count, r.stale], [7, 4]);
  near(r.rel20, 0); near(r.rel60, 0);
  near(r.c1, (path.at(-1) / path.at(-2) - 1) * 100);
  const [few] = sectorRows({ stocks: [live[0], ...halted], session: { date: days.at(-1) }, market });
  assert.deepEqual([few.c20, few.group, few.breadth], [null, null, null], 'one stock left is not a median');
});

test('a stock that skipped sessions is measured over the calendar of VN-Index, not over its own candles', () => {
  const gaps = [1, 2, 3].map((i) => like(`G${i}`, (k) => k < 62 || k === 80 || k === 60)); // 18 sessions without a trade, then back
  const [r] = sectorRows({ stocks: gaps, session: { date: days.at(-1) }, market });
  near(r.rel20, 0); // candle 60 is the reference day
});

// ---- windows and weighting ----
test('cap weighting follows market value, the median counts every stock the same', () => {
  const stocks = [S('BIG', 'A', -50, 0, { mc: 800 }), S('S1', 'A', 25, 0, { mc: 100 }), S('S2', 'A', 25, 0, { mc: 100 }), S('S3', 'A', 25, 0, { mc: null })];
  const [r] = sectorRows(DS(stocks));
  near(r.by.med.c[20], 25);
  near(r.by.cap.c[20], Math.round((1000 / (1600 + 80 + 80) - 1) * 1e11) / 1e9); // worth 1760 then, 1000 now
  assert.equal(r.by.med.group[20], 'lead');
  assert.equal(r.by.cap.group[20], 'weaken');
  assert.equal(sectorRows(DS(stocks.slice(0, 2).concat(stocks[3])))[0].by.cap.c[20], null); // only two with a market value
});

test('groups follow the chosen window: each is checked against its own longer one', () => {
  const st = (t) => ({ t, mc: 1, f: { indId: 'A', ind: 'A' }, d: series(closes({ now: 100, c1: 110, c5: 90, c20: 110, c60: 90 })) });
  const [r] = sectorRows(DS(['A1', 'A2', 'A3'].map(st)));
  assert.deepEqual([1, 5, 20].map((n) => r.by.med.group[n]), ['weaken', 'improve', 'weaken']);
  assert.equal(r.by.med.group[60], null); // 61 candles do not reach 120 sessions back
  assert.deepEqual(r.by.cap.group, r.by.med.group);
});

test('render: the group card names the chosen window and the weighting switch changes the list', () => {
  fakeDom();
  const el = document.createElement('div');
  const stocks = [S('BIG', 'A', -50, -50, { mc: 800 }), S('S1', 'A', 25, 25, { mc: 100 }), S('S2', 'A', 25, 25, { mc: 100 })];
  const ds = { ...DS(stocks), session: { date: '2026-12-31', closed: true } };
  mount(el, { dataset: () => ds, openTicker() {}, filterIndustry() {} }).render();
  assert.match(textOf(el), /Sức mạnh so VN-Index, 20 phiên · 31\/12\/2026/);
  assert.match(textOf(find(el, 'sec-row')[0]), /Dẫn dắt.*\+25,0%/);
  find(el, 'seg')[1].children[1].on.click();
  assert.match(textOf(find(el, 'sec-row')[0]), /Tụt lại.*−/);
  find(el, 'seg')[0].children[1].on.click();
  assert.match(textOf(el), /Sức mạnh so VN-Index, 5 phiên · 31\/12\/2026/);
  assert.match(textOf(el), /Xét 5 và 20 phiên/);
});

test('render: the market card sits first, shows P/E with its coverage and "—" when unknown, no MA breadth', () => {
  fakeDom();
  const el = document.createElement('div');
  const f = (indId, p) => ({ indId, ind: indId, yr: { profit: [p] } });
  const stocks = [S('A1', 'A', 1, 1, { ex: 'HOSE', mc: 1e12, f: f('A', 100) }), S('A2', 'A', 1, 1, { ex: 'HNX', mc: 1e12, f: f('A', 100) }), S('A3', 'A', 1, 1, { ex: 'UPCOM', mc: 1e12 })];
  let dataset = DS(stocks);
  const tab = mount(el, { dataset: () => dataset, openTicker() {}, filterIndustry() {} });
  tab.render();
  const card = () => find(el, 'mkt')[0];
  assert.equal(el.children[0].className, 'jump');
  assert.equal(el.children[1], card());
  assert.match(textOf(card()), /^Thị trường chung/);
  assert.match(textOf(card()), /P\/E thị trường10,0.*2\/2 mã HOSE và HNX/);
  assert.doesNotMatch(textOf(card()), /Số mã trên đường trung bình/);
  assert.equal(find(card(), 'seg').length, 0);
  dataset = DS([S('A1', 'A', 1, 1)]);
  tab.render();
  assert.match(textOf(card()), /P\/E thị trường—P\/E trung vị \(mã đứng giữa\)—/);
  assert.match(textOf(card()), /Đã ghi 0 phiên — cần ít nhất 2 phiên để vẽ biểu đồ lịch sử P\/E/);
  assert.doesNotMatch(textOf(el.children[2]), /^Dòng tiền/);
});

test('render: marketCard draws peHistoryChart when >= 2 sessions, note when < 2 sessions', () => {
  fakeSvgDom();
  const el = document.createElement('div');
  const f = (indId, p) => ({ indId, ind: indId, yr: { profit: [p] } });
  const stocks = [S('A1', 'A', 1, 1, { ex: 'HOSE', mc: 1e12, f: f('A', 100) })];
  const dataset = {
    stocks,
    session: { date: '2026-12-24', closed: true },
    market: { vnindex: series(closes()), peHist: [{ s: '2026-12-24', v: 10.0, n: 1 }] },
  };
  const tab = mount(el, { dataset: () => dataset, openTicker() {}, filterIndustry() {} });
  tab.render();
  const card = () => find(el, 'mkt')[0];
  assert.match(textOf(card()), /Đã ghi 1 phiên — cần ít nhất 2 phiên để vẽ biểu đồ lịch sử P\/E/);
  assert.equal(find(card(), 'ch-mid').length, 0);

  dataset.market.peHist = [
    { s: '2026-12-23', v: 9.5, n: 1 },
    { s: '2026-12-24', v: 10.0, n: 1 },
  ];
  tab.render();
  assert.doesNotMatch(textOf(card()), /cần ít nhất 2 phiên/);
  assert.ok(all(card()).some((n) => n.tag === 'svg' && String(n.attrs['aria-label'] || '').includes('Lịch sử P/E thị trường')));
  assert.equal(find(card(), 'ch-mid').length, 1);
});

test('the long explanations are in "Cách đọc" folds that stay open across redraws; units and counts stay outside', () => {
  fakeDom();
  const el = document.createElement('div');
  const stocks = [S('AAA', 'A', 1, 1), S('BBB', 'A', 1, 1), S('CCC', 'A', 1, 1)];
  const tab = mount(el, { dataset: () => DS(stocks), openTicker() {}, filterIndustry() {} });
  tab.render();
  const folds = () => find(el, 'fold');
  const outside = (n) => (n.className === 'fold' ? '' : (n.text ?? '') + n.children.map(outside).join(''));
  assert.equal(folds().length, 3); // market, groups, list: no prices here, so no money card
  for (const d of folds()) {
    assert.equal(d.tag, 'details');
    assert.equal(textOf(d.children[0]), 'Cách đọc');
    assert.equal(d.attrs.open, undefined);
  }
  assert.match(outside(el), /Tính trên 0\/0 mã HOSE và HNX.*Xét 20 và 60 phiên.*Tính trên 3 mã đang quét/);
  assert.doesNotMatch(outside(el), /P\/E = vốn hoá|Dẫn dắt: hơn|trung vị: mỗi mã/);
  assert.match(textOf(el), /P\/E = vốn hoá.*Dẫn dắt: hơn VN-Index cả hai.*Hạ nhiệt: chỉ hơn 60 phiên\..*trung vị: mỗi mã tính như nhau/);
  assert.doesNotMatch(textOf(folds()[1]), /Suy yếu/);
  folds()[1].on.toggle({ target: { open: true } });
  find(el, 'seg')[0].children[1].on.click(); // 5 sessions
  assert.deepEqual(folds().map((d) => d.attrs.open), [undefined, '', undefined]);
  folds()[1].on.toggle({ target: { open: false } });
  tab.render();
  assert.deepEqual(folds().map((d) => d.attrs.open), [undefined, undefined, undefined]);
});

function fakeSvgDom() {
  fakeDom();
  const baseCreate = globalThis.document.createElement;
  const withScroll = (tag) => {
    const n = baseCreate(tag);
    n.scrollCalls = [];
    n.scrollIntoView = (opts) => { n.scrollCalls.push(opts); };
    n.focus = () => {};
    const setAttr = n.setAttribute.bind(n);
    n.setAttribute = (k, v) => { setAttr(k, v); if (k === 'class') n.className = v; };
    return n;
  };
  globalThis.document.createElement = withScroll;
  globalThis.document.createElementNS = (_ns, tag) => withScroll(tag);
}

const makeDates = (n) => Array.from({ length: n }, (_, i) => new Date(Date.UTC(2025, 0, 1 + i)).toISOString().slice(0, 10));

test('summaryCard chips are buttons that open the matching sector detail and scroll to it', () => {
  fakeSvgDom();
  const prevMM = globalThis.matchMedia;
  delete globalThis.matchMedia;
  try {
    const el = document.createElement('div');
    const stocks = [
      ...['A1', 'A2', 'A3'].map((t) => S(t, 'A', 5, 5)),
      ...['B1', 'B2', 'B3'].map((t) => S(t, 'B', -5, -5)),
    ];
    mount(el, { dataset: () => DS(stocks), openTicker() {}, filterIndustry() {} }).render();
    const chips = find(el, 'sec-chip-btn');
    assert.equal(chips.length, 2);
    const chipB = chips.find((c) => textOf(c) === 'Ngành B');
    assert.equal(chipB.tag, 'button');
    assert.equal(chipB.attrs['aria-label'], 'Mở chi tiết ngành Ngành B');
    chipB.on.click();
    const rows = find(el, 'sec-row');
    assert.equal(rows[1].attrs['aria-expanded'], 'true');
    assert.equal(rows[0].attrs['aria-expanded'], 'false');
    assert.deepEqual(rows[1].scrollCalls, [{ block: 'start', behavior: 'smooth' }]);

    const backBtn = find(el, 'sec-back-btn')[0];
    assert.ok(backBtn, 'back button shown when opened from summaryCard');
    assert.equal(textOf(backBtn), '‹ Sức mạnh ngành');
    assert.equal(backBtn.attrs['aria-label'], 'Quay lại Sức mạnh so VN-Index');
    const summaryEl = find(el, 'card').find((c) => textOf(c).includes('Sức mạnh so VN-Index'));
    backBtn.on.click();
    assert.deepEqual(summaryEl.scrollCalls, [{ block: 'start', behavior: 'smooth' }]);

    globalThis.matchMedia = () => ({ matches: true });
    const chipA = find(el, 'sec-chip-btn').find((c) => textOf(c) === 'Ngành A');
    chipA.on.click();
    assert.deepEqual(find(el, 'sec-row')[0].scrollCalls, [{ block: 'start', behavior: 'auto' }]);
    const summaryEl2 = find(el, 'card').find((c) => textOf(c).includes('Sức mạnh so VN-Index'));
    find(el, 'sec-back-btn')[0].on.click();
    assert.deepEqual(summaryEl2.scrollCalls, [{ block: 'start', behavior: 'auto' }]);

    // Toggling the row manually hides the back button.
    find(el, 'sec-row')[0].on.click();
    find(el, 'sec-row')[0].on.click();
    assert.equal(find(el, 'sec-back-btn').length, 0);
  } finally {
    if (prevMM === undefined) delete globalThis.matchMedia;
    else globalThis.matchMedia = prevMM;
  }
});

test('rrgCard: renders timeframe switch, chart, selection summary, opens sector detail, and folds guide', () => {
  fakeSvgDom();
  const el = document.createElement('div');
  const n = 70;
  const date = makeDates(n);
  const ixClose = date.map((_, i) => 1000 + Math.sin(i / 5) * 10);
  const mk = (t, indId, ind, fn) => ({
    t,
    f: { indId, ind },
    d: { date, close: date.map((_, i) => fn(i)), volume: date.map(() => 1e5) },
  });
  const stocks = [
    ...['L1', 'L2', 'L3'].map((t) => mk(t, 'L', 'Thép', (i) => 100 + i * 1.2 + Math.sin(i / 4) * 3)),
    ...['W1', 'W2', 'W3'].map((t) => mk(t, 'W', 'Dệt may', (i) => 150 - i * 0.8 + Math.cos(i / 4) * 3)),
  ];
  const dataset = { stocks, market: { vnindex: { date, close: ixClose } }, session: { date: date.at(-1), closed: true } };
  mount(el, { dataset: () => dataset, openTicker() {}, filterIndustry() {} }).render();

  const card = () => find(el, 'rrg')[0];
  assert.ok(card(), 'rrg card rendered');
  assert.match(textOf(card()), /^Biểu đồ RRG ngành · \d{2}\/\d{2}\/\d{4}/);
  assert.match(textOf(card()), /Chạm vào một chấm ngành để xem vệt di chuyển và mở nhanh\./);
  assert.equal(find(card(), 'rrg-pick').length, 0);
  const rrgFold = find(card(), 'fold')[0];
  assert.ok(rrgFold, 'has howTo fold');
  assert.match(textOf(rrgFold), /Dẫn sóng.*Hạ nhiệt.*Suy yếu.*Tăng nhiệt/);

  // Clicking a dot selects it and displays summary bar with phase, RS-Ratio, RS-Momentum and detail button.
  const hits = find(card(), 'rrg-hit');
  assert.equal(hits.length, 2);
  const steelId = 'L';
  const hitL = hits.find((node) => node.attrs['data-id'] === steelId);
  assert.ok(hitL);
  hitL.on.click();
  const pick = find(card(), 'rrg-pick')[0];
  assert.ok(pick, 'rrg-pick shown after selecting');
  assert.match(textOf(pick), /Thép/);
  assert.match(textOf(pick), /Dẫn sóng|Tăng nhiệt|Hạ nhiệt|Suy yếu/);
  assert.match(textOf(pick), /RS-Ratio .* · RS-Momentum /);

  // Clicking "Xem chi tiết ngành" expands that sector row and scrolls to it.
  const openBtn = find(pick, 'btn')[0];
  assert.equal(textOf(openBtn), 'Xem chi tiết ngành');
  openBtn.on.click();
  const rowL = find(el, 'sec-row').find((r) => textOf(r).includes('Thép'));
  assert.equal(rowL.attrs['aria-expanded'], 'true');
  assert.equal(rowL.scrollCalls.length, 1);

  // Clicking same dot again clears selection.
  find(card(), 'rrg-hit').find((node) => node.attrs['data-id'] === steelId).on.click();
  assert.equal(find(card(), 'rrg-pick').length, 0);

  // Switching to Tuần with only 70 daily bars keeps the timeframe toggle accessible.
  const tfBar = find(card(), 'seg')[0];
  assert.equal(textOf(tfBar), 'NgàyTuần');
  tfBar.children[1].on.click();
  assert.equal(find(card(), 'seg')[0].children[1].attrs['aria-pressed'], 'true');
  assert.match(textOf(card()), /Chưa đủ dữ liệu để vẽ biểu đồ RRG\./);
});

test('foreignCard: empty state, 1/5/20 switch, net total, buys/sells, openTicker, footnote, and text safety', () => {
  fakeDom();
  const el = document.createElement('div');
  const calls = [];
  const fgnRow = (dates, vals) => dates.map((d, i) => [d, vals[i]]);
  const d5 = [20260116, 20260117, 20260118, 20260119, 20260120];
  let dataset = DS([S('A1', 'A', 1, 1)]);
  const tab = mount(el, { dataset: () => dataset, openTicker: (t, ctx) => calls.push({ t, ctx }), filterIndustry() {} });
  tab.render();
  const card = () => find(el, 'fgn')[0];
  assert.ok(card(), 'foreign card rendered');
  assert.match(textOf(card()), /Chưa có số liệu khối ngoại theo mã\./);
  assert.equal(find(card(), 'fgn-grid').length, 0);

  // Dataset with per-stock foreign data (plus one stale stock at 20260119 and an HTML-like industry name).
  const stocks = [
    { ...S('AAA', 'A', 1, 1), f: { indId: 'A', ind: '<b>Bank</b>' }, fgn: fgnRow(d5, [1, 2, 3, 4, 15]) },       // 1p: +15, 5p: +25
    { ...S('BBB', 'A', 1, 1), f: { indId: 'A', ind: 'Thép' }, fgn: fgnRow(d5, [10, 10, 10, 10, 5]) },          // 1p: +5, 5p: +45
    { ...S('CCC', 'A', 1, 1), f: { indId: 'A', ind: null }, fgn: fgnRow(d5, [-2, -2, -2, -2, -12]) },          // 1p: -12, 5p: -20
    { ...S('OLD', 'A', 1, 1), f: { indId: 'A', ind: 'Dầu khí' }, fgn: fgnRow([20260115, 20260116, 20260117, 20260118, 20260119], [-10, -10, -10, -10, -10]) }, // stale for 1p, included in 5p
    { ...S('NOF', 'A', 1, 1) },
  ];
  dataset = { stocks, session: { date: '2026-01-20', closed: true }, market: { vnindex: series(closes()) } };
  tab.render();

  const mktIdx = el.children.indexOf(find(el, 'mkt')[0]);
  const vniIdx = el.children.indexOf(find(el, 'ch-card')[0]);
  const fgnIdx = el.children.indexOf(card());
  assert.ok(mktIdx >= 1 && vniIdx > mktIdx && fgnIdx > vniIdx, 'thứ tự phải là Thị trường -> VN-Index -> Khối ngoại');
  assert.equal(find(card(), 'fgn-net').length, 0, 'Tổng ròng line removed');
  assert.doesNotMatch(textOf(card()), /Tổng ròng/);
  assert.match(textOf(card()), /Ước tính = KL ròng × giá đóng cửa trên 3\/5 mã đang quét, không phải toàn sàn\. Chưa có dữ liệu tự doanh\./);
  assert.equal(all(card()).some((n) => n.tag === 'b'), false, 'industry name stays text');

  const grid = find(card(), 'fgn-grid')[0];
  assert.ok(grid);
  const cols = find(grid, 'fgn-col');
  assert.equal(cols.length, 2);
  assert.ok(find(cols[0], 'fgn-h-up')[0], 'buy heading has fgn-h-up');
  assert.ok(find(cols[0], 'fgn-h')[0], 'buy heading has fgn-h');
  assert.match(textOf(cols[0]), /Mua ròng nhiều nhất/);
  assert.ok(find(cols[1], 'fgn-h-down')[0], 'sell heading has fgn-h-down');
  assert.ok(find(cols[1], 'fgn-h')[0], 'sell heading has fgn-h');
  assert.match(textOf(cols[1]), /Bán ròng nhiều nhất/);
  const buyBtns = find(cols[0], 'fgn-row');
  const sellBtns = find(cols[1], 'fgn-row');
  assert.equal(buyBtns.length, 2);
  assert.equal(textOf(buyBtns[0]), 'AAA<b>Bank</b>+15,0 tỉ');
  assert.equal(find(buyBtns[0], 'fgn-bar-track').length, 1);
  assert.equal(find(buyBtns[0], 'fgn-bar-up')[0].attrs.style, 'width:100%');
  assert.equal(find(buyBtns[1], 'fgn-bar-up')[0].attrs.style, 'width:33.3%');
  assert.equal(sellBtns.length, 1);
  assert.equal(textOf(sellBtns[0]), 'CCC−12,0 tỉ');
  assert.equal(find(sellBtns[0], 'fgn-bar-down')[0].attrs.style, 'width:80%');

  buyBtns[0].on.click();
  sellBtns[0].on.click();
  assert.deepEqual(calls, [
    { t: 'AAA', ctx: { name: 'Khối ngoại mua ròng', list: ['AAA', 'BBB'] } },
    { t: 'CCC', ctx: { name: 'Khối ngoại bán ròng', list: ['CCC'] } },
  ]);

  // Switch to 5 phiên: OLD is included (-50), BBB moves above AAA (+45 vs +25).
  find(card(), 'seg')[0].children[1].on.click();
  assert.equal(find(card(), 'seg')[0].children[1].attrs['aria-pressed'], 'true');
  assert.equal(find(card(), 'fgn-net').length, 0);
  const buy5 = find(find(card(), 'fgn-col')[0], 'fgn-row');
  const sell5 = find(find(card(), 'fgn-col')[1], 'fgn-row');
  assert.match(textOf(buy5[0]), /^BBB.*\+45,0 tỉ$/);
  assert.equal(find(buy5[0], 'fgn-bar-up')[0].attrs.style, 'width:90%');
  assert.match(textOf(sell5[0]), /^OLD.*−50,0 tỉ$/);
  assert.equal(find(sell5[0], 'fgn-bar-down')[0].attrs.style, 'width:100%');

  // Switch back to 1 phiên when session date is newer than max fgn date: falls back to 20/01/2026.
  dataset.session.date = '2026-01-21';
  find(card(), 'seg')[0].children[0].on.click();
  assert.match(textOf(card()), /Khối ngoại theo mã · 20\/01\/2026/);
  assert.equal(find(find(card(), 'fgn-col')[0], 'fgn-row').length, 2);
  // Switch to 60 phiên when no stock has 60 sessions: shows empty line AND keeps period switch.
  find(card(), 'seg')[0].children[3].on.click();
  assert.match(textOf(card()), /Chưa có số liệu khối ngoại theo mã\./);
  assert.equal(find(card(), 'seg').length, 1);
});

test('foreignCard: caps default list at 5 buys / 5 sells with Xem thêm / Thu gọn toggle, hides button when <= 5', () => {
  fakeDom();
  const el = document.createElement('div');
  const d = 20260120;
  const mk = (t, v) => ({ ...S(t, 'A', 1, 1), fgn: [[d, v]] });
  const makeDs = (nBuy, nSell) => ({
    stocks: [
      ...Array.from({ length: nBuy }, (_, i) => mk(`B${i + 1}`, (nBuy - i) * 10)),
      ...Array.from({ length: nSell }, (_, i) => mk(`S${i + 1}`, -(nSell - i) * 10)),
    ],
    session: { date: '2026-01-20', closed: true },
    market: { vnindex: series(closes()) },
  });

  let dataset = makeDs(8, 7);
  const tab = mount(el, { dataset: () => dataset, openTicker() {}, filterIndustry() {} });
  tab.render();

  const card = () => find(el, 'fgn')[0];
  const cols = () => find(card(), 'fgn-col');
  const toggleBtn = () => find(card(), 'ghost')[0];

  // Default: capped at 5 buys and 5 sells, with "Xem thêm" button.
  assert.equal(find(cols()[0], 'fgn-row').length, 5);
  assert.equal(find(cols()[1], 'fgn-row').length, 5);
  assert.ok(toggleBtn(), 'toggle button shown when > 5 items');
  assert.equal(toggleBtn().className, 'btn ghost');
  assert.equal(textOf(toggleBtn()), 'Xem thêm');
  assert.equal(toggleBtn().attrs['aria-expanded'], 'false');

  // Click "Xem thêm": expands to full list (8 buys, 7 sells) and switches to "Thu gọn".
  toggleBtn().on.click();
  assert.equal(find(cols()[0], 'fgn-row').length, 8);
  assert.equal(find(cols()[1], 'fgn-row').length, 7);
  assert.equal(textOf(toggleBtn()), 'Thu gọn');
  assert.equal(toggleBtn().attrs['aria-expanded'], 'true');

  // Click "Thu gọn": collapses back to 5 buys and 5 sells.
  toggleBtn().on.click();
  assert.equal(find(cols()[0], 'fgn-row').length, 5);
  assert.equal(find(cols()[1], 'fgn-row').length, 5);
  assert.equal(textOf(toggleBtn()), 'Xem thêm');
  assert.equal(toggleBtn().attrs['aria-expanded'], 'false');

  // Only one side > 5: still shows toggle and expands that side.
  dataset = makeDs(6, 2);
  tab.render();
  assert.equal(find(cols()[0], 'fgn-row').length, 5);
  assert.equal(find(cols()[1], 'fgn-row').length, 2);
  assert.ok(toggleBtn());
  toggleBtn().on.click();
  assert.equal(find(cols()[0], 'fgn-row').length, 6);
  assert.equal(find(cols()[1], 'fgn-row').length, 2);

  // <= 5 on both sides: no toggle button rendered.
  dataset = makeDs(5, 4);
  tab.render();
  assert.equal(find(cols()[0], 'fgn-row').length, 5);
  assert.equal(find(cols()[1], 'fgn-row').length, 4);
  assert.equal(find(card(), 'ghost').length, 0);
});

test('RRG: bam nganh -> Xem chi tiet nganh -> hien nut quay lai Bieu do RRG va cuon ve card RRG', () => {
  fakeSvgDom();
  const el = document.createElement('div');
  const d60 = Array.from({ length: 70 }, (_, i) => new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10));
  const ixC = d60.map((_, i) => 1200 + i * 2);
  const mkSt = (t, indId, mult) => ({
    t, f: { indId, ind: `Ngành ${indId}` },
    d: { date: d60, close: d60.map((_, i) => 20 + i * mult), volume: d60.map(() => 10000) },
  });
  const ds = {
    session: { date: d60.at(-1), closed: true },
    market: { vnindex: { date: d60, close: ixC, volume: d60.map(() => 1e7) } },
    stocks: [
      mkSt('A1', '8300', 0.2), mkSt('A2', '8300', 0.25), mkSt('A3', '8300', 0.22),
      mkSt('B1', '8600', 0.05), mkSt('B2', '8600', 0.06), mkSt('B3', '8600', 0.04),
    ],
  };
  const tab = mount(el, { dataset: () => ds, openTicker() {}, filterIndustry() {} });
  tab.render();

  const rrgHits = find(el, 'rrg-hit');
  assert.ok(rrgHits.length >= 1, 'phai co cham nganh tren RRG');
  rrgHits[0].on.click({ stopPropagation() {} });
  const detailBtn = find(find(el, 'rrg-pick')[0], 'ghost')[0];
  assert.equal(textOf(detailBtn), 'Xem chi tiết ngành');
  detailBtn.on.click();

  const backBtn = find(el, 'sec-back-btn')[0];
  assert.ok(backBtn, 'phai co nut quay lai RRG');
  assert.equal(textOf(backBtn), '‹ Biểu đồ RRG');
  let scrolled = false;
  find(el, 'rrg')[0].scrollIntoView = () => { scrolled = true; };
  backBtn.on.click();
  assert.equal(scrolled, true);
});

test('render: Tab Ngành có thanh shortcut đi nhanh và nút ‹ Lên đầu tại mục vừa nhảy tới', () => {
  fakeSvgDom();
  const el = document.createElement('div');
  const ds = DS([S('A1', '8300', 10, 5), S('A2', '8300', 12, 6), S('A3', '8300', 8, 4)]);
  mount(el, { dataset: () => ds, openTicker() {}, filterIndustry() {} }).render();

  const jump = find(el, 'jump')[0];
  assert.ok(jump, 'phải có thanh shortcut .jump');
  const labels = jump.children.map((b) => textOf(b));
  assert.deepEqual(labels, ['Thị trường', 'VN-Index', 'Khối ngoại', 'Sức mạnh', 'RRG', 'Danh sách']);

  // Bấm shortcut Khối ngoại -> chèn nút ‹ Lên đầu và cuộn tới thẻ Khối ngoại
  const fgnCard = find(el, 'fgn')[0];
  let jumpedToFgn = false;
  fgnCard.scrollIntoView = () => { jumpedToFgn = true; };
  let returnedTop = false;
  jump.scrollIntoView = () => { returnedTop = true; };

  jump.children[2].on.click();
  assert.equal(jumpedToFgn, true);
  const backBtn = find(fgnCard, 'jump-back')[0];
  assert.ok(backBtn, 'mục vừa nhảy tới phải có nút quay lại .jump-back');
  assert.equal(textOf(backBtn), '‹ Lên đầu');

  backBtn.on.click();
  assert.equal(returnedTop, true);
  assert.equal(find(fgnCard, 'jump-back').length, 0, 'sau khi quay lại nút tự ẩn');
});

