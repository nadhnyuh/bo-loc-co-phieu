import test from 'node:test';
import assert from 'node:assert/strict';
import { summarize } from '../../src/dash/portfolio.js';
import { quotesOf } from '../../src/dash/stats.js';
import { mount } from '../../src/ui/dash-portfolio.js';

const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} !== ${b}`);

const pos = (o = {}) => ({
  id: 'p1', t: 'AAA', qty: 1000, cost: 50000, date: '2026-01-02', stop: 45000, target: null, note: '', ...o,
});

function makeClose(n, base, lastVal) {
  const close = Array.from({ length: n }, () => base);
  close[n - 1] = lastVal;
  const date = Array.from({ length: n }, (_, i) => {
    const d = new Date(Date.UTC(2025, 0, 1) + i * 864e5);
    return d.toISOString().slice(0, 10);
  });
  return { close, date, volume: Array.from({ length: n }, () => 100000) };
}

function makeDataset(stocks, sessionDate = '2026-12-24') {
  return { session: { date: sessionDate }, stocks, market: { vnindex: { date: [] } } };
}

test('summarize: atStopsPct tinh theo tong von (gom tien mat) va giu dung dau', () => {
  // 1000 cp * gia 50.000 = 50tr; cash = 50tr -> totalCapital = 100tr
  // stop = 45.000, fee = 0 -> atStops = -5tr -> atStopsPct = -5%
  const q = new Map([['AAA', { t: 'AAA', price: 50000, chg: 0, ind: 'Tech', stale: false }]]);
  const s1 = summarize([pos({ stop: 45000 })], q, { feePct: 0, sellPct: 0, cash: 50000000 });
  assert.equal(s1.atStops, -5000000);
  near(s1.atStopsPct, -5);

  // Khong co cash -> chia cho value (50tr) -> -10%
  const s2 = summarize([pos({ stop: 45000 })], q, { feePct: 0, sellPct: 0, cash: 0 });
  near(s2.atStopsPct, -10);

  // Trailing stop tren gia von -> atStops duong -> atStopsPct duong
  const s3 = summarize([pos({ cost: 40000, stop: 45000 })], q, { feePct: 0, sellPct: 0, cash: 50000000 });
  assert.equal(s3.atStops, 5000000);
  near(s3.atStopsPct, 5);

  // Khong dat cat lo hoac danh muc rong -> atStopsPct = null
  const noStop = summarize([pos({ stop: null })], q, { feePct: 0, sellPct: 0, cash: 50000000 });
  assert.equal(noStop.atStops, null);
  assert.equal(noStop.atStopsPct, null);

  const empty = summarize([], q, { feePct: 0, sellPct: 0, cash: 50000000 });
  assert.equal(empty.atStops, null);
  assert.equal(empty.atStopsPct, null);
});

test('summarize: tuong thich nguoc khi khong truyen dataset (3 tham so)', () => {
  const q = new Map([['AAA', { t: 'AAA', price: 50000, chg: 0, ind: 'Tech', stale: false }]]);
  const s = summarize([pos()], q, { feePct: 0, sellPct: 0 });
  assert.equal(s.belowMa200Count, null);
  assert.equal(s.belowMa200Pct, null);
  assert.equal(s.flaggedCount, null);
  assert.equal(s.flaggedPct, null);
  near(s.atStopsPct, -10);
});

test('summarize: tinh belowMa200 va flagged theo ty trong gia tri co phieu (totalValue)', () => {
  // AAA: gia 40.000 (< MA200 ~50.000), cfo am -> 1 co rui ro; 1000 cp = 40tr
  // BBB: gia 60.000 (> MA200 ~50.000), sach -> 0 co rui ro; 500 cp = 30tr
  // CCC: chi co 50 phien (chua du MA200), bank npl=4.5% -> 1 co rui ro; 1000 cp = 30tr
  // Tong gia tri CP = 100tr; cash = 100tr (totalCapital = 200tr, nhung ty trong MA200/co rui ro tinh tren 100tr CP)
  const ds = makeDataset([
    { t: 'AAA', d: makeClose(205, 50000, 40000), f: { ind: 'Công nghệ', cfo: -50 } },
    { t: 'BBB', d: makeClose(205, 50000, 60000), f: { ind: 'Bán lẻ', cfo: 200 } },
    { t: 'CCC', d: makeClose(50, 30000, 30000), f: { ind: 'Ngân hàng', indId: '8300', npl: 4.5 } },
  ]);
  const quotes = quotesOf(ds);
  const positions = [
    pos({ id: 'p1', t: 'AAA', qty: 1000, cost: 45000, stop: 38000 }),
    pos({ id: 'p2', t: 'BBB', qty: 500, cost: 55000, stop: 50000 }),
    pos({ id: 'p3', t: 'CCC', qty: 1000, cost: 28000, stop: 25000 }),
  ];
  const s = summarize(positions, quotes, { feePct: 0, sellPct: 0, cash: 100000000 }, ds);
  assert.equal(s.value, 100000000);
  assert.equal(s.totalCapital, 200000000);
  assert.equal(s.belowMa200Count, 1);
  near(s.belowMa200Pct, 40); // AAA 40tr / 100tr
  assert.equal(s.flaggedCount, 2);
  near(s.flaggedPct, 70); // (AAA 40tr + CCC 30tr) / 100tr
});

test('summarize: truong hop bien — gop nhieu lot cung ma, ma thieu gia, danh muc sach, danh muc rong', () => {
  const ds = makeDataset([
    { t: 'AAA', d: makeClose(205, 50000, 40000), f: { cfo: -10 } },
    { t: 'BBB', d: makeClose(205, 50000, 60000), f: { cfo: 100 } },
    { t: 'NO_PRICE', f: { cfo: -99 } }, // khong co nen gia
  ]);
  const quotes = quotesOf(ds);

  // 2 lot cung ma AAA + 1 ma missing -> khong dem trung AAA, bo qua NO_PRICE
  const dup = summarize([
    pos({ id: 'p1', t: 'AAA', qty: 500, cost: 45000 }),
    pos({ id: 'p2', t: 'AAA', qty: 500, cost: 45000 }),
    pos({ id: 'p3', t: 'BBB', qty: 1000, cost: 55000 }),
    pos({ id: 'p4', t: 'NO_PRICE', qty: 1000, cost: 10000 }),
  ], quotes, { feePct: 0, sellPct: 0 }, ds);
  // AAA = 40tr, BBB = 60tr -> value = 100tr
  assert.equal(dup.belowMa200Count, 1);
  near(dup.belowMa200Pct, 40);
  assert.equal(dup.flaggedCount, 1);
  near(dup.flaggedPct, 40);

  // Toan bo sach
  const clean = summarize([pos({ id: 'p1', t: 'BBB', qty: 1000, cost: 55000 })], quotes, { feePct: 0, sellPct: 0 }, ds);
  assert.equal(clean.belowMa200Count, 0);
  assert.equal(clean.belowMa200Pct, 0);
  assert.equal(clean.flaggedCount, 0);
  assert.equal(clean.flaggedPct, 0);

  // Danh muc rong (co cash)
  const empty = summarize([], quotes, { feePct: 0, sellPct: 0, cash: 50000000 }, ds);
  assert.equal(empty.belowMa200Count, 0);
  assert.equal(empty.belowMa200Pct, null);
  assert.equal(empty.flaggedCount, 0);
  assert.equal(empty.flaggedPct, null);
});

// ---- UI tests ----
function fakeDom() {
  class N {
    constructor(tag) {
      Object.assign(this, { tag, children: [], attrs: {}, className: '', on: {}, parentNode: null, value: '', hidden: false, open: false });
      this.classList = { add: (c) => { this.className += ` ${c}`; }, toggle() {} };
    }
    setAttribute(k, v) { this.attrs[k] = v; }
    getAttribute(k) { return this.attrs[k] ?? null; }
    removeAttribute(k) { delete this.attrs[k]; }
    addEventListener(k, f) { (this.on[k] ??= []).push(f); }
    append(...k) { for (const c of k) { c.parentNode = this; this.children.push(c); } }
    replaceChildren(...k) { this.children = []; this.append(...k); }
    contains(n) { return all(this).includes(n); }
    querySelectorAll() { return all(this).filter((n) => 'data-key' in n.attrs); }
    scrollIntoView() {}
    focus() { document.activeElement = this; }
    fire(k, e = { preventDefault() {}, target: this }) { for (const f of this.on[k] ?? []) f(e); }
    get isConnected() { return true; }
  }
  class T extends N { constructor(t) { super(); this.text = t; } }
  globalThis.Node = N;
  globalThis.document = { activeElement: null, createElement: (tag) => new N(tag), createTextNode: (t) => new T(t) };
  globalThis.window = { confirm: () => true };
}
const all = (n) => [n, ...n.children.flatMap(all)];
const textOf = (n) => all(n).map((x) => x.text ?? '').join('');
const find = (root, cls) => all(root).filter((n) => n.className.split(' ').includes(cls));
const byKey = (root, key) => all(root).find((n) => n.attrs['data-key'] === key);

function renderTab(positions, ds, settings = { feePct: 0, sellPct: 0, cash: 0 }) {
  fakeDom();
  const el = document.createElement('div');
  const q = ds ? quotesOf(ds) : new Map();
  const state = { data: { v: 1, watch: [], positions, trades: [], settings } };
  const ctx = {
    dataset: () => ds, quotes: () => q, personal: () => state.data,
    savePersonal: (d) => { state.data = d; return true; },
    message() {}, storageNote: () => document.createElement('p'), syncOn: () => false, openTicker() {},
  };
  const tab = mount(el, ctx);
  tab.render();
  return el;
}

test('UI: hien atStopsPct, Duoi MA200, Co co rui ro khi co danh muc; khong hien thua khi trong hoac chi co tien mat', () => {
  const ds = makeDataset([
    { t: 'AAA', d: makeClose(205, 50000, 40000), f: { ind: 'Công nghệ', cfo: -50 } },
    { t: 'BBB', d: makeClose(205, 50000, 60000), f: { ind: 'Bán lẻ', cfo: 200 } },
  ]);

  // 1. Danh muc trong -> khong hien khoi rui ro
  const emptyEl = renderTab([], ds, { feePct: 0, sellPct: 0, cash: 0 });
  assert.equal(byKey(emptyEl, 'risk-ma200'), undefined);
  assert.equal(byKey(emptyEl, 'risk-flags'), undefined);

  // 2. Chi co tien mat, 0 co phieu -> khong hien khoi rui ro
  const cashOnlyEl = renderTab([], ds, { feePct: 0, sellPct: 0, cash: 50000000 });
  assert.equal(byKey(cashOnlyEl, 'risk-ma200'), undefined);
  assert.equal(byKey(cashOnlyEl, 'risk-flags'), undefined);

  // 3. Co vi the + cash -> hien du % cat lo tren tong von + khoi kv rui ro
  // AAA 1000 cp * 40k = 40tr (cost 45k, stop 35k -> pnlAtStop = -10tr)
  // BBB 1000 cp * 60k = 60tr (cost 55k, stop 55k -> pnlAtStop = 0)
  // value = 100tr, cash = 100tr -> totalCapital = 200tr -> atStops = -10tr (-5,00% tong von)
  const el = renderTab([
    pos({ id: 'p1', t: 'AAA', qty: 1000, cost: 45000, stop: 35000 }),
    pos({ id: 'p2', t: 'BBB', qty: 1000, cost: 55000, stop: 55000 }),
  ], ds, { feePct: 0, sellPct: 0, cash: 100000000 });

  const stopKpi = find(el, 'kpi').find((n) => textOf(find(n, 'k')[0]) === 'Nếu chạm mọi cắt lỗ');
  assert.ok(stopKpi);
  const stopSub = textOf(find(stopKpi, 's')[0]);
  assert.match(stopSub, /−5,00% tổng vốn/);

  const maBox = byKey(el, 'risk-ma200');
  const flBox = byKey(el, 'risk-flags');
  assert.ok(maBox, 'phai hien o Duoi MA200');
  assert.ok(flBox, 'phai hien o Co co rui ro');
  assert.match(textOf(maBox), /Dưới MA200/);
  assert.match(textOf(maBox), /1 mã · 40,0% giá trị CP/);
  assert.ok(find(maBox, 'bad').length === 1);
  assert.match(textOf(flBox), /Có cờ rủi ro/);
  assert.match(textOf(flBox), /1 mã · 40,0% giá trị CP/);
  assert.ok(find(flBox, 'bad').length === 1);

  // 4. Danh muc sach (0 ma duoi MA200, 0 ma co co) -> khong gan class bad
  const cleanEl = renderTab([
    pos({ id: 'p2', t: 'BBB', qty: 1000, cost: 55000, stop: 55000 }),
  ], ds, { feePct: 0, sellPct: 0, cash: 0 });
  const maClean = byKey(cleanEl, 'risk-ma200');
  const flClean = byKey(cleanEl, 'risk-flags');
  assert.ok(maClean && flClean);
  assert.match(textOf(maClean), /0 mã · 0,0% giá trị CP/);
  assert.equal(find(maClean, 'bad').length, 0);
  assert.equal(find(flClean, 'bad').length, 0);
});
