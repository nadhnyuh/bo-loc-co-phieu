import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { peerMedians, peerGap, returnsVsIndex, cumulative, quarterLabels, growthBars, hasQuarters, averagePe, peakProfitNote, searchTickers, industryPeers, filterSortPeers, tickerFlow, compareTickers } from '../../src/dash/ticker.js';
import { mount, tone, gapText, peerRows, findStock } from '../../src/ui/dash-ticker.js';
import { quotesOf, pricePosition } from '../../src/dash/stats.js';
import { emptyPersonal, toggleWatch, hasWatch } from '../../src/ui/personal.js';

class N {
  constructor(tag = '') { this.tag = tag; this.kids = []; this.attrs = {}; this.on = {}; this.className = ''; this.value = ''; }
  append(...k) { this.kids.push(...k); }
  replaceChildren(...k) { this.kids = [...k]; }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return this.attrs[k] ?? null; }
  addEventListener(k, f) { this.on[k] = f; }
  querySelector() { return null; }
  get textContent() { return this.kids.map((k) => k.textContent).join(''); }
  set textContent(t) { this.kids = [new T(t)]; }
  all(f, out = []) { if (f(this)) out.push(this); for (const k of this.kids) if (k.all) k.all(f, out); return out; }
}
class T extends N { constructor(t) { super('#text'); this.t = String(t); } get textContent() { return this.t; } set textContent(t) { this.t = t; } }
before(() => {
  globalThis.Node = N;
  globalThis.document = { createElement: (t) => new N(t), createElementNS: (_, t) => new N(t), createTextNode: (t) => new T(t) };
});
after(() => { delete globalThis.Node; delete globalThis.document; });

const SESSION = '2026-09-07';
const days = (n) => Array.from({ length: n }, (_, i) => new Date(Date.parse(SESSION) - (n - 1 - i) * 86400000).toISOString().slice(0, 10));
const candles = (n, step = 10) => { const close = Array.from({ length: n }, (_, i) => 10000 + i * step); return { date: days(n), open: close, high: close, low: close, close, volume: close.map(() => 200000) }; };
const fund = (o = {}) => ({ name: 'Công ty', ind: 'Công nghệ', indId: '9500', pe: 10, pb: 2, evEbitda: 8, roe: 20,
  gq: { profit: [1, 2, null, 4, 5, 6, 7, 8], revenue: Array(8).fill(3), eps: Array(8).fill(null) }, ...o });
const stock = (t, o = {}) => ({ t, ex: 'HOSE', mc: 1e12, fgn: [], d: candles(250), f: fund(), ...o });
const data = (stocks) => ({ session: { date: SESSION, closed: true }, market: { vnindex: candles(250, 5) }, stocks });

test('peerMedians counts every ticker of the industry, needs 4 usable values and drops non-positive multiples', () => {
  const ds = data([
    stock('AAA', { f: fund({ pe: 10, pb: 1, roe: 10 }) }), stock('BBB', { f: fund({ pe: 20, pb: -1, roe: -5 }) }),
    stock('CCC', { f: fund({ pe: 12, pb: 3, roe: 30 }) }), stock('DDD', { f: fund({ pe: -4, pb: 0, roe: null }) }),
    stock('EEE', { f: fund({ indId: '8300', pe: 99 }) }), stock('FFF', { f: undefined }), stock('GGG', { f: fund({ pe: 16, pb: 4, roe: 20 }) }),
  ]);
  assert.deepEqual(peerMedians(ds, '9500', ['pe', 'pb', 'roe']), { count: 5, medians: { pe: 14, pb: null, roe: 15 } });
  assert.deepEqual(peerMedians(ds, null, ['pe']), { count: 0, medians: { pe: null } });
  assert.deepEqual(peerMedians(null, '9500', ['pe']), { count: 0, medians: { pe: null } });
});

test('the gap to the industry: % for multiples, points for ROE, nothing for losses', () => {
  assert.equal(gapText(peerGap('pe', 8, 10)), 'thấp hơn ngành 20%');
  assert.equal(gapText(peerGap('pb', 3, 2)), 'cao hơn ngành 50%');
  assert.equal(gapText(peerGap('pe', 10.01, 10)), 'ngang ngành');
  assert.equal(gapText(peerGap('pe', -5, 10)), '—');
  assert.equal(gapText(peerGap('pe', 5, null)), '—');
  assert.equal(gapText(peerGap('roe', 20, 15)), 'cao hơn ngành 5,0 điểm %');
  assert.equal(gapText(peerGap('roe', -5, 2.5)), 'thấp hơn ngành 7,5 điểm %');
  const rows = peerRows({ pe: 8, pb: 2, evEbitda: null, roe: 9 }, { pe: 10, pb: null, evEbitda: null, roe: 9 });
  assert.deepEqual(rows.map((r) => r.label), ['P/E', 'P/B', 'ROE %']); // a bank has no EV/EBITDA row
  assert.equal(rows[1].med, '—');
});

test('averagePe and its remark: five known years only, and only when it is far above the current P/E', () => {
  const s = (profit, pe = 5, mc = 1000e9) => ({ mc, f: { pe, yr: { profit } } });
  assert.equal(averagePe(s([200, 100, 100, 50, 50])), 10);
  assert.match(peakProfitNote(s([200, 100, 100, 50, 50])), /P\/E hiện tại 5,0, nhưng tính trên lãi bình quân 5 năm là 10,0/);
  assert.equal(peakProfitNote(s([200, 190, 180, 170, 160])), null);
  for (const bad of [[200, 100, 100, 50], [200, 100, null, 50, 50], [200, -300, -300, 50, 50], null]) assert.equal(peakProfitNote(s(bad)), null);
  assert.equal(peakProfitNote(s([200, 100, 100, 50, 50], -5)), null);
  assert.equal(peakProfitNote(s([200, 100, 100, 50, 50], 5, null)), null);
  assert.equal(averagePe(null), null);
});

test('returnsVsIndex reads the index on the same dates and is null-safe', () => {
  const close = (n, f) => ({ date: days(n), close: Array.from({ length: n }, (_, i) => f(i)) });
  const s = { d: close(21, (i) => (i === 20 ? 110 : 100)) };
  const r = returnsVsIndex(s, { vnindex: close(40, (i) => (i === 39 ? 105 : 100)) });
  assert.deepEqual(r.map((x) => x.n), [5, 20, 60]);
  assert.ok(Math.abs(r[0].ret - 10) < 1e-9 && Math.abs(r[0].rel - 5) < 1e-9);
  assert.deepEqual(r[2], { n: 60, ret: null, rel: null });
  assert.equal(returnsVsIndex(s, null)[0].rel, null);
  assert.equal(returnsVsIndex(s, { vnindex: { date: days(40).map((x) => x.replace('2026', '2020')), close: Array(40).fill(1) } })[0].rel, null);
  assert.equal(returnsVsIndex(undefined, null)[0].ret, null);
});

test('cumulative, quarter labels and growth bars', () => {
  assert.deepEqual(cumulative([[20260101, 1.1], [20260102, -3], [20260103, null], [20260104, 2]]), [[20260101, 1.1], [20260102, -1.9], [20260104, 0.1]]);
  assert.deepEqual(cumulative(undefined), []);
  assert.deepEqual(quarterLabels(3), ['Mới nhất', '−1 quý', '−2 quý']);
  const bars = growthBars({ profit: [5, null, -2] }, 'profit');
  assert.deepEqual(bars, [{ label: '−2 quý', value: -2 }, { label: '−1 quý', value: null }, { label: 'Mới nhất', value: 5 }]);
  assert.deepEqual(growthBars({ profit: [5, null, -2], last: { y: 2026, q: 3 } }, 'profit'), [
    { label: 'Q1/26', value: -2 }, { label: 'Q2/26', value: null }, { label: 'Q3/26', value: 5 },
  ]);
  assert.deepEqual(growthBars({ eps: [null, null] }, 'eps'), []);
  assert.equal(hasQuarters(undefined, 'eps'), false);
});

test('tone follows the rounded number; findStock explains a failure', () => {
  assert.deepEqual([tone(0.04), tone(0.06), tone(-1), tone(null)], [null, 'up', 'down', null]);
  const ds = data([stock('FPT'), stock('XXX', { d: null })]);
  assert.equal(findStock(ds, ' fpt ').stock.t, 'FPT');
  assert.match(findStock(ds, 'xxx').error, /Không có mã XXX/);
  assert.match(findStock(null, 'FPT').error, /Mở khoá/);
});

// ---- drawing ----
function tab(ds, personal = emptyPersonal(), { recent = [], steps = null, back = null } = {}) {
  const el = new N('div');
  const opened = [];
  let mine = personal;
  const ctx = { dataset: () => ds, quotes: () => quotesOf(ds), personal: () => mine, savePersonal: (d) => { mine = d; return true; }, toggleWatch: (t) => { mine = toggleWatch(mine, t); return true; }, openTicker: (t) => opened.push(t), backName: () => back, back: () => opened.push('back'), filterIndustry() {}, message() {},
    recent: () => recent, seen: (t) => { recent = [t, ...recent.filter((x) => x !== t)]; }, forgetRecent: () => { recent = []; }, stepsOf: () => steps, step: (t) => opened.push(`step ${t}`) };
  return { el, opened, mine: () => mine, view: mount(el, ctx) };
}
const button = (el, name) => el.all((n) => n.tag === 'button' && n.textContent === name)[0];
const titles = (el) => el.all((n) => n.tag === 'h3').map((n) => n.textContent);
const sound = (el) => {
  assert.doesNotMatch(el.textContent, /NaN|undefined|null|Infinity/);
  for (const n of el.all(() => true)) for (const v of Object.values(n.attrs)) assert.doesNotMatch(v, /NaN|undefined|Infinity/);
};

test('without a ticker: chips of the watched and held tickers that are in the data', () => {
  let p = toggleWatch(emptyPersonal(), 'FPT');
  p = { ...p, positions: [{ t: 'VCB' }, { t: 'VCB' }, { t: 'ZZZ' }] };
  const { el, view, opened } = tab(data([stock('FPT'), stock('VCB')]), p);
  view.render(null);
  assert.deepEqual(titles(el), ['Chọn một mã', 'Đang theo dõi', 'Đang giữ']);
  assert.equal(button(el, 'ZZZ'), undefined);
  button(el, 'VCB').on.click();
  assert.deepEqual(opened, ['VCB']);
  view.render('NOPE');
  assert.match(el.textContent, /Không có mã NOPE/);
  const none = tab(null);
  none.view.render('FPT');
  assert.deepEqual(titles(none.el), ['Chưa có dữ liệu']);
});

test('recently viewed: known tickers without the open one, newest first; "Xoá" empties the row', () => {
  const { el, view, opened } = tab(data([stock('FPT'), stock('VCB'), stock('HPG')]), emptyPersonal(), { recent: ['VCB', 'ZZZ', 'FPT'] });
  const row = () => el.all((n) => n.attrs.class === 'recent' || n.className === 'recent')[0];
  const chips = () => row().all((n) => n.tag === 'button').map((n) => n.textContent);
  view.render('FPT');
  assert.deepEqual(chips(), ['VCB', 'Xoá']);
  view.render('HPG');
  assert.deepEqual(chips(), ['FPT', 'VCB', 'Xoá']);
  row().all((n) => n.textContent === 'VCB' && n.tag === 'button')[0].on.click();
  assert.deepEqual(opened, ['VCB']);
});

test('the back button names the place the ticker was opened from, and is hidden without one', () => {
  const btn = (el) => el.all((n) => n.className === 'btn ma-back' || n.attrs.class === 'btn ma-back')[0];
  const from = tab(data([stock('FPT')]), emptyPersonal(), { back: 'Theo dõi' });
  from.view.render(null);
  assert.equal(btn(from.el).hidden, true);
  from.view.render('FPT');
  assert.equal(btn(from.el).hidden, false);
  assert.equal(btn(from.el).textContent, '‹ Theo dõi');
  assert.equal(btn(from.el).attrs['aria-label'], 'Quay lại Theo dõi');
  btn(from.el).on.click();
  assert.deepEqual(from.opened, ['back']);
  const none = tab(data([stock('FPT')]));
  none.view.render('FPT');
  assert.equal(btn(none.el).hidden, true);
});

test('opened from a list: one bar with previous and next in the pinned top, dead at the ends, naming the open ticker', () => {
  const steps = { name: 'Đang giữ', pos: 1, total: 3, prev: null, next: 'VCB' };
  const { el, view, opened } = tab(data([stock('FPT'), stock('VCB')]), emptyPersonal(), { steps });
  view.render('FPT');
  const bars = el.all((n) => n.tag === 'nav');
  assert.equal(bars.length, 1);
  assert.equal(el.all((n) => n.className === 'ma-top')[0].all((n) => n.tag === 'nav').length, 1);
  assert.match(bars[0].textContent, /FPT1\/3 · Đang giữ/);
  const [prev, next] = bars[0].all((n) => n.tag === 'button');
  assert.equal('disabled' in prev.attrs, true);
  next.on.click();
  assert.deepEqual(opened, ['step VCB']);
  sound(el);
});

test('opened by hand: the pinned top names the ticker without a step bar, and is empty with no ticker', () => {
  const { el, view } = tab(data([stock('FPT')]));
  const at = () => el.all((n) => n.className === 'ma-top')[0].all((n) => n.className === 'steps-at');
  view.render('FPT');
  assert.deepEqual(at().map((n) => n.textContent), ['FPT']);
  assert.equal(el.all((n) => n.tag === 'nav').length, 0);
  view.render(null);
  assert.equal(at().length, 0);
});

test('the search form opens a known ticker and explains an unknown one', () => {
  const { el, view, opened } = tab(data([stock('FPT')]));
  view.render(null);
  const form = el.all((n) => n.tag === 'form')[0];
  const input = el.all((n) => n.tag === 'input')[0];
  assert.equal(input.attrs.list, 'lookup-list');
  input.value = 'abc';
  form.on.submit({ preventDefault() {} });
  assert.match(el.textContent, /Không có mã ABC trong dữ liệu/);
  input.value = 'fpt';
  form.on.submit({ preventDefault() {} });
  assert.deepEqual(opened, ['FPT']);
});

test('one ticker: sections in order, data stays text, follow, growth choice is kept', () => {
  const fgn = days(60).map((d, i) => [Number(d.replaceAll('-', '')), i % 2 ? -1 : 2]);
  const ds = data([stock('FPT', { fgn, f: fund({ name: '<b>x</b>', divByYear: { 2026: { cash: 10, stock: 0 } } }) }), stock('AAA'), stock('BBB'), stock('CCC')]);
  const { el, view, mine } = tab(ds);
  view.render('fpt');
  sound(el);
  const gotTitles = titles(el);
  assert.match(gotTitles[2], /^Sức mạnh tương đối \(RRG\) · \d{2}\/\d{2}\/\d{4}$/);
  assert.match(gotTitles[5], /^Khối ngoại ròng cộng dồn 60 phiên · đến \d{2}\/\d{2}\/\d{4}$/);
  assert.deepEqual(gotTitles.map((t, i) => (i === 2 ? 'Sức mạnh tương đối (RRG)' : i === 5 ? 'Khối ngoại ròng cộng dồn 60 phiên' : t)), ['Giá 120 phiên', 'Nhận xét', 'Sức mạnh tương đối (RRG)', 'Tăng trưởng và ROE theo quý', 'Mã cùng ngành', 'Khối ngoại ròng cộng dồn 60 phiên', 'Chỉ số cơ bản', 'Sở hữu', 'Cổ tức']);
  assert.match(el.textContent, /<b>x<\/b>/);
  assert.match(el.textContent, /So với trung vị ngành/);
  assert.match(el.textContent, /Trung vị tính trên 4 mã cùng ngành đã quét, gồm cả FPT/);
  assert.doesNotMatch(el.textContent, /Chưa có giá phiên mới/);
  const follow = button(el, 'Theo dõi');
  assert.equal(follow.attrs['aria-pressed'], 'false');
  follow.on.click();
  assert.ok(hasWatch(mine(), 'FPT'));
  assert.equal(follow.attrs['aria-pressed'], 'true');
  assert.equal(button(el, 'LNST').attrs['aria-pressed'], 'true');
  button(el, 'Doanh thu').on.click();
  view.render('AAA');
  assert.equal(button(el, 'Doanh thu').attrs['aria-pressed'], 'true');
});

test('a stale stock, a new listing and a stock without fundamentals still draw', () => {
  const old = candles(250); old.date = old.date.map((d) => d.replace('2026', '2025'));
  const one = candles(1);
  const { el, view } = tab(data([stock('OLD', { d: old }), stock('NEW', { d: one, f: undefined, fgn: undefined }), stock('BNK', { f: { indId: null, npl: 1 }, fgn: null })]));
  view.render('OLD'); sound(el);
  assert.match(el.textContent, /Chưa có giá phiên mới/);
  view.render('NEW'); sound(el);
  assert.match(el.textContent, /Chưa có số liệu cơ bản/);
  view.render('BNK'); sound(el);
  assert.match(el.textContent, /Chưa rõ ngành|Chưa có số liệu/);
});

test('basic figures keep a few tiles in view, ownership and dividends show one line, an opened fold stays open', () => {
  const f = fund({ stateOwn: 12.5, foreign: 30, divByYear: { 2026: { cash: 10, stock: 0 } } });
  const { el, view } = tab(data([stock('FPT', { f }), stock('BNK', { f: fund({ npl: 1, nim: 3, ldr: 80 }) })]));
  const cardOf = (title) => el.all((n) => n.tag === 'section' && n.kids[0] && n.all((k) => k.tag === 'h3')[0]?.textContent === title)[0];
  const folds = (box) => box.all((n) => n.tag === 'details');
  const tiles = (n) => n.kids.find((k) => k.className === 'kv fund').kids.length;
  const summary = (d) => d.kids[0].textContent;
  for (const [t, shown, rest] of [['FPT', 8, 17], ['BNK', 5, 8]]) {
    view.render(t); sound(el);
    const basic = cardOf('Chỉ số cơ bản');
    const [more] = folds(basic);
    assert.deepEqual([tiles(basic), tiles(more), summary(more)], [shown, rest, `Xem thêm ${rest} chỉ số`], t);
    assert.ok(!basic.textContent.includes('EPS kép 3 năm'), t);
    assert.ok(basic.textContent.includes('LNST kép 3 năm'), t);
    assert.ok(more.textContent.includes('chưa tính pha loãng'), t);
  }
  view.render('FPT');
  const own = () => folds(cardOf('Sở hữu'))[0];
  assert.match(summary(own()), /^Sở hữuNhà nước 12,5% · Nước ngoài 30%$/);
  assert.match(summary(folds(cardOf('Cổ tức'))[0]), /^Cổ tứcTiền mặt 12 tháng .+ · Cổ phiếu 3 năm /);
  assert.ok(!('open' in own().attrs));
  own().on.toggle({ currentTarget: { open: true } });
  view.render('BNK');
  assert.ok('open' in own().attrs, 'kept for the next ticker');
  assert.ok(!('open' in folds(cardOf('Cổ tức'))[0].attrs));
  own().on.toggle({ currentTarget: { open: false } });
  view.render('FPT');
  assert.ok(!('open' in own().attrs));
});

test('PEG is compared as a ratio and left out when nobody has one', () => {
  const [row] = peerRows({ peg: 0.5 }, { peg: 1 });
  assert.deepEqual(row, { label: 'PEG', own: '0,50', med: '1,00', text: 'thấp hơn ngành 50%' });
  assert.deepEqual(peerRows({ peg: null }, { peg: null }), []);
});

test('the comment card scores three parts in words and numbers; the rest of the reasons are folded', () => {
  const peers = ['P1', 'P2', 'P3'].map((t) => stock(t, { f: fund({ pe: 13.2 }) }));
  const { el, view } = tab(data([stock('FPT', { f: fund({ pe: 9.8, peg: 0.7, debtEq: 0.4, cfoProfit: 1 }) }), ...peers, stock('NEW', { d: candles(20), f: undefined })]));
  const box = () => el.all((n) => n.className === 'card scores-card')[0];
  const rows = () => box().all((n) => n.className === 'score');
  view.render('FPT'); sound(el);
  assert.deepEqual(rows().map((r) => r.all((n) => n.tag === 'h4')[0].textContent), ['Định giá', 'Chất lượng', 'Kỹ thuật']);
  for (const r of rows()) {
    assert.match(r.textContent, /(Tốt|Khá|Trung bình|Yếu)\d+,\d\/10/);
    assert.match(r.all((n) => n.className === 'wbar')[0].attrs.style, /^--x:\d+(\.\d)?%$/);
    assert.ok(r.all((n) => n.tag === 'li').length <= 2);
  }
  assert.match(box().textContent, /P\/E 9,8, thấp hơn trung vị ngành 13,2/);
  const fold = box().all((n) => n.tag === 'details')[0];
  assert.match(fold.textContent, /Dòng tiền kinh doanh/);
  assert.match(box().textContent, /quy ước, chưa kiểm chứng bằng lịch sử.*không phải khuyến nghị mua bán/);
  view.render('NEW'); sound(el);
  for (const r of rows()) {
    assert.match(r.textContent, /Chưa đủ dữ liệu—/);
    assert.equal(r.all((n) => n.className === 'wbar-fill').length, 0); // an empty bar would read as 0
  }
  assert.match(box().textContent, /Mới có 20 phiên giá/);
});

test('a bank gets its own ratios against other banks, and no debt or core profit rows', () => {
  const bank = (o = {}) => fund({ npl: 1.2, coverage: 150, nim: 3, cir: 32, ldr: 95, loanGrowth: 12, ...o });
  const ds = data([stock('VCB', { f: bank({ npl: 0.7 }) }), stock('AAA', { f: bank() }), stock('BBB', { f: bank() }), stock('CCC', { f: bank() })]);
  const { el, view } = tab(ds);
  view.render('VCB');
  sound(el);
  assert.ok(titles(el).includes('Chỉ số ngân hàng'));
  assert.match(el.textContent, /Nợ xấu %0,71,2thấp hơn ngành 0,5 điểm %/);
  assert.match(el.textContent, /CASA và CAR: TCBS không cung cấp/);
  assert.doesNotMatch(el.textContent, /Nợ\/Vốn chủ|EBIT\/lãi vay|LN cốt lõi/);
  assert.equal(el.textContent.split('Bao phủ nợ xấu %').length, 2); // once on the page
  view.render('FPT');
  assert.ok(!titles(tab(data([stock('FPT')])).el).includes('Chỉ số ngân hàng'));
});

test('quarterly ROE is drawn as a level: no plus sign, its own note', () => {
  const ds = data([stock('FPT', { f: fund({ gq: { profit: [5], revenue: [5], eps: [5], roe: [26.2, 27.3] } }) })]);
  const { el, view } = tab(ds);
  view.render('FPT');
  assert.match(el.textContent, /\+5,0%/);
  button(el, 'ROE').on.click();
  assert.match(el.textContent, /26,2%/);
  assert.doesNotMatch(el.textContent, /\+26,2/);
  assert.match(el.textContent, /lợi nhuận 4 quý gần nhất/);
});

test('quarterly ROIC sits next to ROE as a level; hidden without data, and the choice survives such a ticker', () => {
  const gq = { profit: [5], revenue: [5], eps: [5], roe: [26.2, 27.3] };
  const ds = data([stock('FPT', { f: fund({ gq: { ...gq, roic: [14.4, null] } }) }), stock('HPG', { f: fund({ gq: { ...gq, roic: [null, null] } }) }), stock('VNM', { f: fund({ gq }) })]);
  const { el, view } = tab(ds);
  view.render('FPT');
  assert.match(el.textContent, /Tăng trưởng, ROE và ROIC theo quý/);
  button(el, 'ROIC').on.click();
  assert.match(el.textContent, /14,4%/);
  assert.doesNotMatch(el.textContent, /\+14,4/);
  assert.match(el.textContent, /ROIC tại từng quý/);
  for (const t of ['HPG', 'VNM']) {
    view.render(t);
    assert.match(el.textContent, /Tăng trưởng và ROE theo quý/, t);
    assert.equal(button(el, 'ROIC'), undefined, t);
    assert.match(el.textContent, /ROE tại từng quý/, t);
  }
  view.render('FPT');
  assert.match(el.textContent, /ROIC tại từng quý/);
});

test('quarterly CFO and FCF tabs show money with its sign; hidden for a ticker without cash-flow data', () => {
  const gq = { profit: [5], revenue: [5], eps: [5], roe: [26.2], roic: [14.4] };
  const ds = data([stock('FPT', { f: fund({ gq: { ...gq, cfo: [1234, -50], fcf: [-567, 20] } }) }), stock('HPG', { f: fund({ gq }) })]);
  const { el, view } = tab(ds);
  view.render('FPT');
  assert.match(el.textContent, /Tăng trưởng, ROE, ROIC và dòng tiền theo quý/);
  button(el, 'CFO').on.click();
  assert.match(el.textContent, /1\.234/);
  assert.doesNotMatch(el.textContent, /1\.234(,0)?%/);
  button(el, 'FCF').on.click();
  assert.match(el.textContent, /[-−]567/);
  assert.doesNotMatch(el.textContent, /nghìn tỉ/);
  view.render('HPG');
  assert.equal(button(el, 'CFO'), undefined);
  assert.equal(button(el, 'FCF'), undefined);
});

test('cash flow from 10.000 tỉ up is drawn in nghìn tỉ, so the numbers fit above the bars', () => {
  const gq = { profit: [5], revenue: [5], eps: [5], roe: [26.2], cfo: [-12345, null, 900], fcf: [10, 20, 30] };
  const { el, view } = tab(data([stock('FPT', { f: fund({ gq }) })]));
  view.render('FPT');
  button(el, 'CFO').on.click();
  assert.match(el.textContent, /[-−]12,3/);
  assert.match(el.textContent, /tính bằng nghìn tỉ đồng/);
  button(el, 'FCF').on.click();
  assert.doesNotMatch(el.textContent, /nghìn tỉ/);
});

test('the comparison agrees with the two numbers as shown', () => {
  const [pe, pb] = peerRows({ pe: 10.04, pb: 0.004 }, { pe: 9.96, pb: 1 });
  assert.deepEqual([pe.own, pe.med, pe.text], ['10,0', '10,0', 'ngang ngành']);
  assert.notEqual(pb.text, '—'); // rounds to 0 but is still a number
});

test('margins, inventory and receivable days: one chart with buttons, the choice survives another ticker', () => {
  const gq = { ...fund().gq, gm: [30, 31, 32, 33, 34, 35, 36, 37], nm: Array(8).fill(10), dInv: [90, 91, null, 93, 94, 95, 96, 97], dRec: Array(8).fill(40) };
  const { el, view } = tab(data([stock('FPT', { f: fund({ gq }) }), stock('AAA', { f: fund({ gq: { ...gq, dInv: Array(8).fill(null), dRec: Array(8).fill(0) } }) }), stock('BBB')]));
  view.render('FPT');
  sound(el);
  assert.ok(titles(el).includes('Biên lợi nhuận, tồn kho và phải thu theo quý'));
  assert.equal(button(el, 'Biên gộp').attrs['aria-pressed'], 'true');
  button(el, 'Tồn kho').on.click();
  assert.equal(button(el, 'Tồn kho').attrs['aria-pressed'], 'true');
  assert.ok(el.all((n) => n.attrs?.['aria-label']?.startsWith('Số ngày tồn kho theo quý')).length > 0);
  view.render('AAA'); // no days at all
  sound(el);
  assert.equal(button(el, 'Tồn kho'), undefined);
  assert.equal(button(el, 'Biên gộp').attrs['aria-pressed'], 'true');
  view.render('FPT');
  assert.equal(button(el, 'Tồn kho').attrs['aria-pressed'], 'true');
  view.render('BBB'); // scanned before these numbers existed
  sound(el);
  assert.equal(titles(el).some((t) => t.startsWith('Biên lợi nhuận')), false);
});

test('a bank gets the bank chart and never the margin card; old bank data keeps the table alone', () => {
  const series = { npl: [1.5, 1.4, 1.3, 1.2, 1.1, 1, 0.9, 0.8], coverage: Array(8).fill(120), nim: Array(8).fill(3.5), cir: Array(8).fill(33), provRate: Array(8).fill(-4.5), writeoff: Array(8).fill(0.2) };
  const bank = { npl: 1.5, coverage: 120, nim: 3.5, cir: 33, provRate: -4.5, writeoff: 0.2, indId: '8300' };
  const { el, view } = tab(data([stock('AAA', { f: fund({ ...bank, gq: { ...fund().gq, ...series, gm: Array(8).fill(5) } }) }), stock('BBB', { f: fund(bank) })]));
  view.render('AAA');
  sound(el);
  for (const b of ['Nợ xấu', 'Bao phủ', 'NIM', 'CIR', 'Dự phòng/LN', 'Xoá nợ']) assert.ok(button(el, b), b);
  assert.equal(button(el, 'Biên gộp'), undefined);
  button(el, 'Dự phòng/LN').on.click();
  assert.match(el.textContent, /−4,5%/);
  view.render('BBB');
  sound(el);
  assert.ok(titles(el).includes('Chỉ số ngân hàng'));
  assert.equal(button(el, 'Bao phủ'), undefined);
});

test('searchTickers: a ticker wins, then tickers and name words that start with the text, largest first', () => {
  const named = (t, name, mc) => stock(t, { mc, f: fund({ name }) });
  const ds = data([named('AAA', 'CTCP Thép Đông Á', 3e12), named('AAB', 'CTCP Thép Miền Nam', 9e12), named('THE', 'CTCP Cảng Xanh', 1e12), named('CCC', 'Ngân hàng Đại Dương', null), stock('DDD', { f: undefined })]);
  const find = (q, n) => { const r = searchTickers(ds, q, n); return [r.stock?.t ?? null, r.matches.map((s) => s.t), r.total]; };
  assert.deepEqual(find(' the '), ['THE', ['THE'], 1]); // a full ticker is never a name search
  assert.deepEqual(find('thép'), [null, ['AAB', 'AAA'], 2]);
  assert.deepEqual(find('dong a'), ['AAA', ['AAA'], 1]); // no accents needed
  assert.deepEqual(find('ĐẠI DƯƠNG'), ['CCC', ['CCC'], 1]);
  assert.deepEqual(find('xan'), [null, ['THE'], 1]); // short text: offered, not opened
  assert.deepEqual(find('AA'), [null, ['AAB', 'AAA'], 2]);
  assert.deepEqual(find('ctcp', 2), [null, ['AAB', 'AAA'], 3]);
  for (const q of ['', ' ', 'a', 'hep', 'zzzz', null]) assert.deepEqual(find(q), [null, [], 0]);
  assert.deepEqual(searchTickers(null, 'AAA'), { stock: null, matches: [], total: 0 });
});

test('industryPeers: by market cap, the viewed stock always listed with its real rank, and all holds full list', () => {
  const ds = data([...'ABCDE'].map((c, i) => stock(c.repeat(3), { mc: c === 'B' ? null : (i + 1) * 1e12 })).concat(stock('XXX', { f: fund({ indId: '1' }) })));
  const get = (t, n) => { const r = industryPeers(ds, ds.stocks.find((s) => s.t === t), n); return [r.total, r.list.map((x) => `${x.rank}${x.stock.t}`), r.all.map((x) => `${x.rank}${x.stock.t}`)]; };
  assert.deepEqual(get('EEE', 3), [5, ['1EEE', '2DDD', '3CCC'], ['1EEE', '2DDD', '3CCC', '4AAA', '5BBB']]);
  assert.deepEqual(get('BBB', 3), [5, ['1EEE', '2DDD', '5BBB'], ['1EEE', '2DDD', '3CCC', '4AAA', '5BBB']]);
  assert.deepEqual(get('XXX', 3), [1, ['1XXX'], ['1XXX']]);
  assert.deepEqual(industryPeers(ds, stock('NEW', { f: undefined })), { total: 0, list: [], all: [] });
});

test('search box: several companies are offered as buttons, a clear one opens, an unknown one is an error', () => {
  const ds = data([stock('AAA', { f: fund({ name: 'Thép Một <i>' }) }), stock('BBB', { f: fund({ name: 'Thép Hai' }) })]);
  const { el, view, opened } = tab(ds);
  view.render();
  const input = el.all((n) => n.attrs.id === 'ticker-q')[0];
  const box = el.all((n) => n.className === 'matches')[0];
  const submit = (q) => { input.value = q; el.all((n) => n.tag === 'form')[0].on.submit({ preventDefault() {} }); };
  submit('thep');
  assert.equal(box.hidden, false);
  assert.match(box.textContent, /Có 2 mã khớp, chọn một mã:/);
  assert.match(box.textContent, /AAAThép Một <i>/); // text, not markup
  box.all((n) => n.tag === 'button')[1].on.click();
  assert.equal(opened.length, 1);
  assert.equal(box.hidden, true);
  submit('thep mot');
  assert.equal(opened.length, 2);
  submit('khong co');
  assert.equal(opened.length, 2);
  assert.match(el.all((n) => n.attrs.id === 'ticker-err')[0].textContent, /Không có mã KHONG CO trong dữ liệu/);
});

test('jump row: one button per section that is on the page', () => {
  const ds = data([stock('AAA'), stock('BBB', { f: undefined })]);
  const { el, view } = tab(ds);
  const keys = () => [el.all((n) => n.attrs['data-jump']).map((n) => n.attrs['data-jump']), el.all((n) => n.attrs['data-sec']).map((n) => n.attrs['data-sec'])];
  view.render('AAA');
  let [buttons, sections] = keys();
  assert.deepEqual(buttons, sections);
  assert.ok(!buttons.includes('dinh-gia') && !buttons.includes('ngan-hang') && !buttons.includes('cung-nganh')); // no other stock in the industry
  view.render('BBB');
  [buttons, sections] = keys();
  assert.deepEqual(buttons, ['gia', 'nhan-xet', 'rrg', 'co-ban', 'khoi-ngoai']);
  assert.deepEqual(sections, buttons);
});

test('filterSortPeers: filters by maxPe, maxPb, minRoe, sorts without mutating, keeps unusable values last and breaks ties by ticker', () => {
  const peer = (t, mc, f, rank) => ({ stock: { t, mc, f }, rank });
  const all = [
    peer('BBB', 5e12, { pe: 12, pb: 1.5, roe: 15 }, 1),
    peer('AAA', 5e12, { pe: 8, pb: 2.0, roe: 25 }, 2),
    peer('CCC', 3e12, { pe: -5, pb: 0, roe: 20 }, 3), // negative P/E and zero P/B are unusable
    peer('DDD', null, { pe: 8, pb: 1.0, roe: null }, 4), // null mc and null roe are unusable
    peer('EEE', 0, { pe: null, pb: null, roe: -3 }, 5), // mc 0 is unusable; negative ROE is usable
  ];
  const snap = all.map((x) => x.stock.t);
  const names = (arr) => arr.map((x) => x.stock.t);

  // Default: mc desc, tie broken by ticker asc, unusable mc (null, 0) last
  assert.deepEqual(names(filterSortPeers(all)), ['AAA', 'BBB', 'CCC', 'DDD', 'EEE']);
  assert.deepEqual(names(filterSortPeers(all, { sortKey: 'mc', sortDir: 'asc' })), ['CCC', 'AAA', 'BBB', 'DDD', 'EEE']);
  // P/E asc/desc: negative and null always last, ties (AAA=8, DDD=8) by ticker
  assert.deepEqual(names(filterSortPeers(all, { sortKey: 'pe', sortDir: 'asc' })), ['AAA', 'DDD', 'BBB', 'CCC', 'EEE']);
  assert.deepEqual(names(filterSortPeers(all, { sortKey: 'pe', sortDir: 'desc' })), ['BBB', 'AAA', 'DDD', 'CCC', 'EEE']);
  // P/B asc/desc: zero and null always last
  assert.deepEqual(names(filterSortPeers(all, { sortKey: 'pb', sortDir: 'asc' })), ['DDD', 'BBB', 'AAA', 'CCC', 'EEE']);
  // ROE asc/desc: negative is usable, null always last
  assert.deepEqual(names(filterSortPeers(all, { sortKey: 'roe', sortDir: 'asc' })), ['EEE', 'BBB', 'CCC', 'AAA', 'DDD']);
  assert.deepEqual(names(filterSortPeers(all, { sortKey: 'roe', sortDir: 'desc' })), ['AAA', 'CCC', 'BBB', 'EEE', 'DDD']);
  // Filters
  assert.deepEqual(names(filterSortPeers(all, { maxPe: 10 })), ['AAA', 'DDD']);
  assert.deepEqual(names(filterSortPeers(all, { maxPb: 1.5 })), ['BBB', 'DDD']);
  assert.deepEqual(names(filterSortPeers(all, { minRoe: 20 })), ['AAA', 'CCC']);
  assert.deepEqual(names(filterSortPeers(all, { maxPe: 12, maxPb: 1.5, minRoe: 15 })), ['BBB']);
  // Original array not mutated
  assert.deepEqual(all.map((x) => x.stock.t), snap);
  assert.deepEqual(filterSortPeers(null), []);
});

test('tickerFlow: computes lastValue, avg20 (prior 20), ratio, vsAvg, flow5v20, up/down/flat split and tilt', () => {
  // 21 bars: bar 0 = 100, bars 1..19 = 100 (flat), vol = 1000 each -> prior avg20 = 100000
  // bar 20 (last) = 110 (up), vol = 2000 -> lastValue = 220000, ratio = 2.2, vsAvg = 120%
  const close = Array(21).fill(100); close[20] = 110;
  const volume = Array(21).fill(1000); volume[20] = 2000;
  const date = days(21);
  const f = tickerFlow({ d: { close, volume, date } });
  assert.equal(f.date, date[20]);
  assert.equal(f.lastValue, 220000);
  assert.equal(f.avg20, 100000);
  assert.ok(Math.abs(f.ratio - 2.2) < 1e-9);
  assert.ok(Math.abs(f.vsAvg - 120) < 1e-9);
  // flow5v20: last 5 = (4*100000 + 220000)/5 = 124000; last 20 = (19*100000 + 220000)/20 = 106000
  assert.ok(Math.abs(f.flow5v20 - 124000 / 106000) < 1e-9);
  assert.equal(f.upN, 1); assert.equal(f.downN, 0); assert.equal(f.flatN, 19);
  assert.equal(f.upValue, 220000); assert.equal(f.downValue, 0); assert.equal(f.flatValue, 1900000);
  const total = 2120000;
  assert.ok(Math.abs(f.up - (220000 / total) * 100) < 1e-9);
  assert.equal(f.down, 0);
  assert.ok(Math.abs(f.flat - (1900000 / total) * 100) < 1e-9);
  assert.equal(f.tilt, 'up'); // up - down > 10

  // Tilt 'down' and 'even'
  const cDown = Array(21).fill(100); cDown[20] = 90;
  const vDown = Array(21).fill(1000); vDown[20] = 3000;
  assert.equal(tickerFlow({ d: { close: cDown, volume: vDown, date } }).tilt, 'down');

  const cEven = Array(21).fill(100); cEven[19] = 101; cEven[20] = 100;
  assert.equal(tickerFlow({ d: { close: cEven, volume: Array(21).fill(1000), date } }).tilt, 'even');
});

test('tickerFlow: edge cases — missing candles, bad tail bar, zero volume', () => {
  assert.equal(tickerFlow(null), null);
  assert.equal(tickerFlow({ d: { close: Array(20).fill(100), volume: Array(20).fill(100), date: days(20) } }), null);
  const badVol = Array(21).fill(100); badVol[5] = null;
  assert.equal(tickerFlow({ d: { close: Array(21).fill(100), volume: badVol, date: days(21) } }), null);
  // Zero volume across all bars: avg20 = 0, total = 0 -> ratio/vsAvg/flow5v20/up/down/flat/tilt all null
  const z = tickerFlow({ d: { close: Array(21).fill(100), volume: Array(21).fill(0), date: days(21) } });
  assert.equal(z.lastValue, 0);
  assert.equal(z.avg20, 0);
  assert.equal(z.ratio, null);
  assert.equal(z.vsAvg, null);
  assert.equal(z.flow5v20, null);
  assert.equal(z.up, null);
  assert.equal(z.down, null);
  assert.equal(z.flat, null);
  assert.equal(z.tilt, null);
});

const cardByTitle = (el, title) => el.all((n) => n.tag === 'section' && n.all((k) => k.tag === 'h3')[0]?.textContent === title)[0];

test('sameIndustryCard: collapsed on ticker switch, shows all peers (>8), sorts by column, filters without losing input nodes, resets on switch', () => {
  const specs = [
    ['P01', 100e12, 18, 3.0, 22],
    ['P02', 90e12, 9, 1.4, 18],
    ['P03', 80e12, -5, 0, 12],
    ['P04', 70e12, 12, 2.0, 28],
    ['P05', 60e12, 7, 1.1, null],
    ['P06', 50e12, 15, 2.5, -4],
    ['P07', 40e12, 10, 1.2, 20],
    ['P08', 30e12, 25, 4.0, 14],
    ['P09', 20e12, 8, 1.5, 19],
    ['P10', 10e12, null, 0.9, 16],
  ];
  const ds = data(specs.map(([t, mc, pe, pb, roe]) => stock(t, { mc, f: fund({ pe, pb, roe }) })));
  const { el, view } = tab(ds);

  view.render('P01');
  sound(el);
  const peersBox = () => cardByTitle(el, 'Mã cùng ngành');
  const peersFold = () => peersBox().all((n) => n.tag === 'details')[0];
  const sameTbl = () => peersBox().all((n) => n.tag === 'table' && n.className === 'peers same-ind')[0];
  const rowTickers = () => sameTbl().all((n) => n.tag === 'tbody')[0].all((n) => n.tag === 'tr').map((tr) => tr.all((n) => n.tag === 'th')[0].textContent);
  const sortThs = () => sameTbl().all((n) => n.tag === 'thead')[0].all((n) => n.tag === 'th' && n.all((b) => b.tag === 'button').length > 0);
  const sortBtn = (label) => peersBox().all((n) => n.tag === 'button' && n.className === 'sort-th' && n.textContent.startsWith(label))[0];
  const filterInput = (label) => peersBox().all((n) => n.tag === 'input' && (n.attrs['aria-label'] ?? '').includes(label))[0];
  const countText = () => peersBox().all((n) => n.className === 'sub peer-count')[0].textContent;

  // Default collapsed, all 10 peers rendered, filter-industry button kept for >8 peers
  assert.ok(!('open' in peersFold().attrs));
  assert.equal(rowTickers().length, 10);
  assert.equal(countText(), 'Hiện 10/10 mã');
  assert.ok(button(peersBox(), 'Lọc trong ngành này'));
  assert.equal(peersBox().all((n) => n.tag === 'tr' && n.className === 'me')[0].all((n) => n.tag === 'th')[0].textContent, 'P01');
  assert.equal(sortThs()[0].attrs['aria-sort'], 'descending');
  assert.match(sortBtn('Vốn hoá (tỉ)').textContent, /↓/);

  // Open fold, then sort by P/E (defaults to asc, unusable P/E last), toggle to desc
  peersFold().on.toggle({ currentTarget: { open: true } });
  sortBtn('P/E').on.click();
  assert.equal(sortThs()[1].attrs['aria-sort'], 'ascending');
  assert.match(sortBtn('P/E').textContent, /↑/);
  assert.deepEqual(rowTickers(), ['P05', 'P09', 'P02', 'P07', 'P04', 'P06', 'P01', 'P08', 'P03', 'P10']);
  sortBtn('P/E').on.click();
  assert.equal(sortThs()[1].attrs['aria-sort'], 'descending');
  assert.match(sortBtn('P/E').textContent, /↓/);
  assert.deepEqual(rowTickers(), ['P08', 'P01', 'P06', 'P04', 'P07', 'P02', 'P09', 'P05', 'P03', 'P10']);

  // Switching to ROE defaults to desc
  sortBtn('ROE %').on.click();
  assert.equal(sortThs()[3].attrs['aria-sort'], 'descending');
  assert.equal(rowTickers()[0], 'P04');
  assert.equal(rowTickers().at(-1), 'P05'); // null ROE last

  // Quick filters update tbody and count in place without replacing input nodes
  const peIn = filterInput('P/E');
  const pbIn = filterInput('P/B');
  const roeIn = filterInput('ROE');
  const clearBtn = button(peersBox(), 'Xoá lọc');
  assert.equal(clearBtn.hidden, true);
  peIn.value = '12';
  peIn.on.input();
  assert.equal(filterInput('P/E'), peIn, 'input node kept so focus is not lost');
  assert.equal(clearBtn.hidden, false);
  assert.equal(countText(), 'Hiện 5/10 mã');
  assert.deepEqual(rowTickers(), ['P04', 'P07', 'P09', 'P02', 'P05']);
  pbIn.value = '1.5';
  pbIn.on.input();
  roeIn.value = '19';
  roeIn.on.input();
  assert.equal(countText(), 'Hiện 2/10 mã');
  assert.deepEqual(rowTickers(), ['P07', 'P09']);
  clearBtn.on.click();
  assert.equal(clearBtn.hidden, true);
  assert.equal(peIn.value, '');
  assert.equal(countText(), 'Hiện 10/10 mã');

  // Re-apply filter and switch ticker: fold collapses, sort and filters reset
  peIn.value = '10';
  peIn.on.input();
  view.render('P02');
  assert.ok(!('open' in peersFold().attrs), 'fold always collapses on another ticker');
  assert.equal(sortThs()[0].attrs['aria-sort'], 'descending');
  assert.equal(filterInput('P/E').value, '');
  assert.equal(countText(), 'Hiện 10/10 mã');
  assert.equal(rowTickers()[0], 'P01');
  assert.equal(peersBox().all((n) => n.tag === 'tr' && n.className === 'me')[0].all((n) => n.tag === 'th')[0].textContent, 'P02');
});

test('flowStrip: shows compact summary strip and flow-bar inside price card; no standalone card; hidden without 21 bars; safe at zero volume', () => {
  const close = Array(25).fill(10000); close[24] = 10500; close[23] = 9800;
  const vol = Array(25).fill(100000); vol[24] = 200000;
  const dActive = { date: days(25), open: close, high: close, low: close, close, volume: vol };
  const dShort = candles(20);
  const dZero = { date: days(25), open: Array(25).fill(10000), high: Array(25).fill(10000), low: Array(25).fill(10000), close: Array(25).fill(10000), volume: Array(25).fill(0) };
  const ds = data([
    stock('ACT', { d: dActive }),
    stock('SHRT', { d: dShort }),
    stock('ZERO', { d: dZero }),
  ]);
  const { el, view } = tab(ds);

  view.render('ACT');
  sound(el);
  assert.equal(cardByTitle(el, 'Nhịp giao dịch'), undefined);
  assert.equal(el.all((n) => n.attrs['data-jump'] === 'nhip-gd').length, 0);
  const priceCard = cardByTitle(el, 'Giá 25 phiên');
  const strip = priceCard.all((n) => n.className === 'flow-strip')[0];
  assert.ok(strip);
  assert.match(strip.textContent, /GTGD phiên/);
  assert.match(strip.textContent, /so TB20/);
  assert.match(strip.textContent, /5p \/ 20p/);
  assert.match(strip.textContent, /Tăng \/ giảm/);
  assert.ok(strip.all((n) => n.className === 'flow-bar').length === 1);
  assert.ok(strip.all((n) => n.className.startsWith('flow-seg ')).length >= 2);

  view.render('SHRT');
  sound(el);
  assert.equal(cardByTitle(el, 'Nhịp giao dịch'), undefined);
  assert.equal(el.all((n) => n.className === 'flow-strip').length, 0);

  view.render('ZERO');
  sound(el);
  const zeroStrip = cardByTitle(el, 'Giá 25 phiên').all((n) => n.className === 'flow-strip')[0];
  assert.ok(zeroStrip);
  assert.match(zeroStrip.textContent, /—/);
});

test('rrgCard: shows phase chip, RS values, chart, sector comparison, help fold and toggles Ngày/Tuần', () => {
  const n = 320;
  const dsDays = days(n);
  const ixClose = Array.from({ length: n }, (_, i) => 1200 + i * 0.5 + Math.sin(i / 8) * 15);
  const makeClose = (amp, phase = 0) => Array.from({ length: n }, (_, i) => 10000 + i * (15 + amp) + Math.sin(i / 6 + phase) * 500);
  const mk = (t, amp, phase = 0) => {
    const close = makeClose(amp, phase);
    return stock(t, { d: { date: dsDays, open: close, high: close, low: close, close, volume: close.map(() => 200000) } });
  };
  const ds = {
    session: { date: SESSION, closed: true },
    market: { vnindex: { date: dsDays, open: ixClose, high: ixClose, low: ixClose, close: ixClose, volume: ixClose.map(() => 1e6) } },
    stocks: [mk('FPT', 10, 0), mk('AAA', 5, 0.2), mk('BBB', 4, 0.4), stock('SHRT', { d: candles(20) })],
  };
  const { el, view } = tab(ds);

  view.render('FPT');
  sound(el);
  const rc = () => el.all((n) => n.tag === 'section' && n.className?.includes('card') && n.kids?.[0]?.textContent?.startsWith('Sức mạnh tương đối (RRG)'))[0];
  assert.ok(rc());
  assert.match(rc().kids[0].textContent, /^Sức mạnh tương đối \(RRG\) · \d{2}\/\d{2}\/\d{4}$/);
  assert.equal(el.all((n) => n.attrs['data-jump'] === 'rrg').length, 1);
  assert.equal(button(rc(), 'Ngày').attrs['aria-pressed'], 'true');
  assert.equal(button(rc(), 'Tuần').attrs['aria-pressed'], 'false');
  assert.match(rc().textContent, /RS-Ratio/);
  assert.match(rc().textContent, /RS-Momentum/);
  assert.match(rc().textContent, /Dẫn sóng|Tăng nhiệt|Hạ nhiệt|Suy yếu/);
  assert.ok(rc().all((n) => typeof n.className === 'string' && n.className.includes('rrg-wrap')).length === 1);
  assert.match(rc().textContent, /Ngành Công nghệ/);
  const help = rc().all((n) => n.tag === 'details')[0];
  for (const word of ['Cách đọc', 'Dẫn sóng', 'Tăng nhiệt', 'Hạ nhiệt', 'Suy yếu']) assert.ok(help.textContent.includes(word), word);

  button(rc(), 'Tuần').on.click();
  sound(el);
  assert.equal(button(rc(), 'Tuần').attrs['aria-pressed'], 'true');
  assert.equal(button(rc(), 'Ngày').attrs['aria-pressed'], 'false');
  assert.match(rc().textContent, /RS-Ratio/);
  assert.match(rc().kids[0].textContent, /^Sức mạnh tương đối \(RRG\) · \d{2}\/\d{2}\/\d{4}$/);

  view.render('SHRT');
  sound(el);
  assert.equal(rc(), undefined);
  assert.equal(el.all((n) => n.attrs['data-jump'] === 'rrg').length, 0);
});

test('pricePosition: short-term MAs, weekly MA200, historical/250-session high & low, and missing/empty edge cases', () => {
  const close250 = Array.from({ length: 250 }, () => 100);
  close250[249] = 120;
  const d = { date: days(250), open: close250, high: close250.map((v) => v), low: close250.map((v) => v), close: close250, volume: Array(250).fill(1000) };

  // Full history: 200 weekly candles (mean 100) + monthly candles with older high 160 & low 60
  const wClose = Array(200).fill(100);
  const w = { close: wClose, high: Array(200).fill(150), low: Array(200).fill(80) };
  const m = { close: [90, 110], high: [160, 120], low: [60, 95] };
  const full = pricePosition({ d, w, m });
  assert.equal(full.hasHistory, true);
  assert.ok(Math.abs(full.ma20Pct - (120 / ((19 * 100 + 120) / 20) - 1) * 100) < 1e-9);
  assert.ok(Math.abs(full.ma50Pct - (120 / ((49 * 100 + 120) / 50) - 1) * 100) < 1e-9);
  assert.ok(Math.abs(full.ma200Pct - (120 / ((199 * 100 + 120) / 200) - 1) * 100) < 1e-9);
  assert.ok(Math.abs(full.ma200wPct - 20) < 1e-9);
  assert.ok(Math.abs(full.fromHighPct - ((120 - 160) / 160) * 100) < 1e-9); // -25%
  assert.ok(Math.abs(full.fromLowPct - ((120 - 60) / 60) * 100) < 1e-9); // +100%

  // High/low sitting on the newest daily candle rather than older monthly candles (also fallback to close when high/low missing)
  const dNew = { close: [100, 150], high: [100, 150], low: [50, 140] };
  const mOld = { close: [80, 100] }; // no high/low arrays -> falls back to close
  const posNew = pricePosition({ d: dNew, m: mOld });
  assert.equal(posNew.hasHistory, true);
  assert.equal(posNew.ma200wPct, null);
  assert.equal(posNew.ma20Pct, null);
  assert.equal(posNew.fromHighPct, 0);
  assert.equal(posNew.fromLowPct, 200);

  // Daily only (no weekly/monthly): hasHistory = false, ma200wPct = null
  const dailyOnly = pricePosition({ d });
  assert.equal(dailyOnly.hasHistory, false);
  assert.equal(dailyOnly.ma200wPct, null);
  assert.equal(dailyOnly.fromHighPct, 0);
  assert.ok(Math.abs(dailyOnly.fromLowPct - 20) < 1e-9);

  // Empty/invalid inputs
  assert.equal(pricePosition(null), null);
  assert.equal(pricePosition({ d: { close: [] } }), null);
  assert.equal(pricePosition({ d: { close: [null, NaN] } }), null);
  assert.equal(pricePosition({ d: { close: [100] }, w: { close: Array(199).fill(90) } }).ma200wPct, null);
});

test('price chart card displays short-term MA gaps and long-term/history gaps', () => {
  const dDaily = candles(250, 10);
  const sDaily = stock('DLY', { d: dDaily });
  const wFull = { close: Array(200).fill(10000), high: Array(200).fill(14000), low: Array(200).fill(7000) };
  const mFull = { close: [8000, 12000], high: [15000, 12500], low: [6000, 9000] };
  const sHist = stock('HST', { d: dDaily, w: wFull, m: mFull });
  const { el, view } = tab(data([sDaily, sHist]));

  view.render('DLY');
  sound(el);
  const dailyCard = cardByTitle(el, 'Giá 120 phiên');
  assert.ok(dailyCard);
  assert.match(dailyCard.textContent, /MA20/);
  assert.match(dailyCard.textContent, /MA50/);
  assert.match(dailyCard.textContent, /MA200/);
  assert.match(dailyCard.textContent, /MA200 tuần/);
  assert.match(dailyCard.textContent, /Cách đỉnh 250 phiên/);
  assert.match(dailyCard.textContent, /Cách đáy 250 phiên/);

  view.render('HST');
  sound(el);
  const histCard = cardByTitle(el, 'Giá 120 phiên');
  assert.ok(histCard);
  assert.match(histCard.textContent, /Cách đỉnh lịch sử/);
  assert.match(histCard.textContent, /Cách đáy lịch sử/);
  assert.match(histCard.textContent, /\+24,9%/); // last close 12490 vs ma200w 10000
});

test('ownership foldCard shows estimated org ownership and org holders when present, keeps legacy layout when absent', () => {
  const sWithOrg = stock('ORG', {
    f: fund({
      stateOwn: 36,
      stateHolders: [{ name: 'SCIC', pct: 36 }],
      orgOwn: 51.5,
      orgHolders: [{ name: 'SCIC', pct: 36 }, { name: 'Quỹ A', pct: 15.5 }],
      foreign: 12.3,
    }),
  });
  const sNoOrg = stock('OLD', {
    f: fund({ stateOwn: 20, stateHolders: [{ name: 'SCIC', pct: 20 }], foreign: 5 }),
  });
  const { el, view } = tab(data([sWithOrg, sNoOrg]));

  view.render('ORG');
  sound(el);
  const ownCard = cardByTitle(el, 'Sở hữu');
  assert.ok(ownCard);
  assert.match(ownCard.textContent, /Nhà nước 36% · Tổ chức 51,5% · Nước ngoài 12,3%/);
  assert.match(ownCard.textContent, /Tổ chức \(ước tính\)/);
  assert.match(ownCard.textContent, /Tổ chức lớn/);
  assert.match(ownCard.textContent, /Quỹ A — 15,5%/);

  view.render('OLD');
  sound(el);
  const oldCard = cardByTitle(el, 'Sở hữu');
  assert.ok(oldCard);
  assert.match(oldCard.textContent, /Nhà nước 20% · Nước ngoài 5%/);
  assert.doesNotMatch(oldCard.textContent, /Tổ chức/);
});

test('compareTickers: returns 3 groups for 2 or 3 stocks, legacy call compatibility, null-safe', () => {
  assert.deepEqual(compareTickers(data([]), []).rows, []);
  assert.deepEqual(compareTickers(data([]), [stock('AAA')]).rows, []);
  assert.deepEqual(compareTickers(null, stock('AAA'), data([])).rows, []);
  assert.deepEqual(compareTickers(stock('AAA'), null, data([])).rows, []);

  const n = 320;
  const dsDays = days(n);
  const ixClose = Array.from({ length: n }, (_, i) => 1200 + i * 0.5 + Math.sin(i / 8) * 15);
  const makeCandles = (base, step) => {
    const close = Array.from({ length: n }, (_, i) => base + i * step);
    return { date: dsDays, open: close, high: close, low: close, close, volume: close.map(() => 200000) };
  };
  const a = stock('FPT', {
    mc: 500e12,
    d: makeCandles(50000, 100),
    f: fund({ pe: 14.5, pb: 2.8, roe: 21.3, roic: 16.4, grossMargin: 38.5, netMargin: 18.2, cagr: { eps: [10, 12, 15, 14, 13], profit: [12, 14, 18.4, 16, 15], revenue: [11, 13, 14, 12, 10] }, netDebtEq: -0.25, div: [{ date: '2026-06-01', pct: 0.1 }] }),
  });
  const b = stock('CMG', {
    mc: 200e12,
    d: makeCandles(20000, 50),
    f: fund({ pe: -3, pb: 0, roe: -2.1, roic: null, grossMargin: null, netMargin: 5.0, cagr: { eps: [], profit: [], revenue: [] }, netDebtEq: 0.4, div: null }),
  });
  const c = stock('ELC', {
    mc: 50e12,
    d: makeCandles(15000, 20),
    f: fund({ pe: 10.2, pb: 1.5, roe: 14.0, roic: 11.1, grossMargin: 22.0, netMargin: 9.5, cagr: { profit: [5, 8, -4.2] }, netDebtEq: 0.1, cfo: -50 }),
  });
  const ds = {
    session: { date: SESSION, closed: true },
    market: { vnindex: { date: dsDays, open: ixClose, high: ixClose, low: ixClose, close: ixClose, volume: ixClose.map(() => 1e6) } },
    stocks: [a, b, c],
  };

  // New API: (dataset, [a, b, c])
  const cmp3 = compareTickers(ds, [a, b, c]);
  assert.deepEqual(cmp3.tickers, ['FPT', 'CMG', 'ELC']);
  assert.equal(cmp3.isAllBanks, false);
  assert.deepEqual(cmp3.groups.map((g) => g.title), ['Giá & Giao dịch', 'Định giá & An toàn', 'Hiệu quả']);
  assert.deepEqual(cmp3.groups[0].rows.map((r) => r.label), [
    'Giá đóng cửa', '% phiên', 'Vốn hoá (tỉ)', 'GTGD TB20 (tỉ)', 'Cách MA50 %', 'Cách MA200 %', 'Cách MA200 tuần %', 'RRG Ngày', 'RRG Tuần',
  ]);
  assert.deepEqual(cmp3.groups[1].rows.map((r) => r.label), [
    'Kỳ BCTC', 'P/E', 'P/B', 'Cổ tức %', 'Điểm Định giá', 'Điểm Chất lượng', 'Điểm Kỹ thuật', 'Cờ rủi ro',
  ]);
  assert.deepEqual(cmp3.groups[2].rows.map((r) => r.label), [
    'ROE %', 'ROIC %', 'Biên LN gộp %', 'Biên LN ròng %', 'Tăng trưởng LNST 3 năm %/năm', 'Nợ vay ròng/Vốn chủ',
  ]);

  const byLabel = (l) => cmp3.rows.find((r) => r.label === l);
  assert.equal(byLabel('Giá đóng cửa').values[0], 50000 + (n - 1) * 100);
  assert.deepEqual(byLabel('Vốn hoá (tỉ)').values, [500000, 200000, 50000]);
  assert.ok(byLabel('GTGD TB20 (tỉ)').values[0] > 0);
  assert.equal(byLabel('P/E').values[0], 14.5);
  assert.equal(byLabel('P/E').values[1], null); // non-positive multiple blanked
  assert.equal(byLabel('P/B').values[0], 2.8);
  assert.equal(byLabel('P/B').values[1], null);
  assert.equal(byLabel('ROE %').values[1], -2.1); // negative ROE kept
  assert.equal(byLabel('ROIC %').values[0], 16.4);
  assert.equal(byLabel('Biên LN gộp %').values[0], 38.5);
  assert.equal(byLabel('Biên LN gộp %').values[1], null);
  assert.equal(byLabel('Biên LN ròng %').values[0], 18.2);
  assert.equal(byLabel('Tăng trưởng LNST 3 năm %/năm').values[0], 18.4);
  assert.equal(byLabel('Tăng trưởng LNST 3 năm %/năm').values[1], null);
  assert.equal(byLabel('Tăng trưởng LNST 3 năm %/năm').values[2], -4.2);
  assert.equal(byLabel('Nợ vay ròng/Vốn chủ').values[0], -0.25);
  assert.ok(byLabel('Cổ tức %').values[0] > 0);
  assert.equal(byLabel('Cổ tức %').values[1], null);
  assert.match(byLabel('RRG Ngày').values[0], /Dẫn sóng|Tăng nhiệt|Hạ nhiệt|Suy yếu/);
  assert.match(byLabel('RRG Tuần').values[0], /Dẫn sóng|Tăng nhiệt|Hạ nhiệt|Suy yếu/);
  assert.equal(byLabel('Cờ rủi ro').values[0], 'Không');
  assert.equal(byLabel('Cờ rủi ro').wrap, true);
  assert.match(byLabel('Cờ rủi ro').values[2], /Dòng tiền âm/);
  assert.equal(byLabel('% phiên').tone, true);
  assert.equal(byLabel('Cách MA50 %').tone, true);
  assert.equal(byLabel('Giá đóng cửa').tone, false);

  // Legacy call styles: (stockA, stockB, dataset) and (dataset, stockA, stockB)
  const leg1 = compareTickers(a, b, ds);
  assert.deepEqual(leg1.tickers, ['FPT', 'CMG']);
  assert.equal(leg1.rows.find((r) => r.label === 'Vốn hoá (tỉ)').a, 500000);
  assert.equal(leg1.rows.find((r) => r.label === 'Vốn hoá (tỉ)').b, 200000);
  const leg2 = compareTickers(ds, a, b);
  assert.deepEqual(leg2.tickers, ['FPT', 'CMG']);
});

test('compareTickers: auto-switches Hiệu quả group to bank metrics only when all compared stocks are banks', () => {
  const bankF = (o = {}) => fund({ indId: '8300', ind: 'Ngân hàng', roe: 20, nim: 3.5, npl: 1.2, coverage: 140, cir: 33, loanGrowth: 15, ...o });
  const vcb = stock('VCB', { f: bankF({ npl: 0.9, coverage: 220 }) });
  const tcb = stock('TCB', { f: bankF({ npl: 1.3, coverage: 110 }) });
  const fpt = stock('FPT', { f: fund({ indId: '9500', roe: 25, roic: 18, grossMargin: 36, netMargin: 19, cagr: { profit: [10, 12, 17] }, netDebtEq: -0.2 }) });
  const ds = data([vcb, tcb, fpt]);

  const bankCmp = compareTickers(ds, [vcb, tcb]);
  assert.equal(bankCmp.isAllBanks, true);
  assert.deepEqual(bankCmp.groups[2].rows.map((r) => r.label), [
    'ROE %', 'NIM %', 'Nợ xấu (NPL) %', 'Bao phủ nợ xấu %', 'CIR %', 'Tăng trưởng tín dụng %',
  ]);
  assert.deepEqual(bankCmp.groups[2].rows.find((r) => r.label === 'Bao phủ nợ xấu %').values, [220, 110]);

  const mixedCmp = compareTickers(ds, [vcb, fpt]);
  assert.equal(mixedCmp.isAllBanks, false);
  assert.deepEqual(mixedCmp.groups[2].rows.map((r) => r.label), [
    'ROE %', 'ROIC %', 'Biên LN gộp %', 'Biên LN ròng %', 'Tăng trưởng LNST 3 năm %/năm', 'Nợ vay ròng/Vốn chủ',
  ]);
});

test('Mã cùng ngành card includes valuation vs industry median at the top and no separate Định giá card exists', () => {
  const ds = data([
    stock('TCB', { mc: 200e12, f: fund({ pe: 8.5, pb: 1.3, roe: 16 }) }),
    stock('VCB', { mc: 500e12, f: fund({ pe: 14.0, pb: 2.8, roe: 21 }) }),
    stock('BID', { mc: 300e12, f: fund({ pe: 12.0, pb: 2.0, roe: 18 }) }),
    stock('CTG', { mc: 250e12, f: fund({ pe: 9.5, pb: 1.5, roe: 17 }) }),
  ]);
  const { el, view } = tab(ds);
  view.render('TCB');
  sound(el);
  assert.equal(cardByTitle(el, 'Định giá so với ngành'), undefined);
  assert.equal(el.all((n) => n.attrs['data-jump'] === 'dinh-gia').length, 0);
  const peersBox = cardByTitle(el, 'Mã cùng ngành');
  assert.ok(peersBox);
  assert.match(peersBox.textContent, /So với trung vị ngành/);
  assert.ok(peersBox.all((n) => n.tag === 'table' && n.className === 'peers').length === 1);
  assert.match(peersBox.textContent, /Trung vị tính trên 4 mã cùng ngành đã quét, gồm cả TCB/);
});

test('So sánh tối đa 3 mã: toggle button, max 5 peer chips, chip & form add/remove, 3 groups, error on 4th, close & reset on switch', () => {
  const peers = [
    stock('TCB', { mc: 200e12, f: fund({ pe: 8.5, pb: 1.3, roe: 16 }) }),
    stock('VCB', { mc: 500e12, f: fund({ pe: 14.0, pb: 2.8, roe: 21 }) }),
    stock('BID', { mc: 300e12, f: fund({ pe: 12.0, pb: 2.0, roe: 18 }) }),
    stock('CTG', { mc: 250e12, f: fund({ pe: 9.5, pb: 1.5, roe: 17 }) }),
    stock('MBB', { mc: 180e12, f: fund({ pe: 7.5, pb: 1.2, roe: 20 }) }),
    stock('VPB', { mc: 170e12, f: fund({ pe: 10.5, pb: 1.4, roe: 15 }) }),
    stock('ACB', { mc: 160e12, f: fund({ pe: 6.5, pb: 1.1, roe: 22 }) }),
    stock('FPT', { mc: 150e12, f: fund({ indId: '9501', ind: 'CNTT', pe: 20, pb: 5, roe: 28 }) }),
  ];
  const ds = data(peers);
  const { el, view } = tab(ds);

  view.render('TCB');
  sound(el);
  const toggleBtn = () => el.all((n) => n.tag === 'button' && n.className === 'btn cmp-toggle')[0];
  assert.ok(toggleBtn());
  assert.equal(toggleBtn().textContent, 'So sánh');
  assert.equal(toggleBtn().attrs['aria-expanded'], 'false');
  const cmpBox = () => el.all((n) => n.className === 'card cmp-box')[0];
  assert.equal(cmpBox().hidden, true);

  // Open compare box
  toggleBtn().on.click();
  assert.equal(toggleBtn().attrs['aria-expanded'], 'true');
  assert.equal(cmpBox().hidden, false);

  // At most 5 peer suggestion chips, largest first, excluding TCB
  const pickChips = () => cmpBox().all((n) => n.className === 'cmp-picks')[0].all((n) => n.tag === 'button');
  assert.deepEqual(pickChips().map((b) => b.textContent), ['VCB', 'BID', 'CTG', 'MBB', 'VPB']);

  // Click VCB chip -> 2-stock grouped table renders immediately
  pickChips()[0].on.click();
  sound(el);
  const tbl = () => cmpBox().all((n) => n.tag === 'table' && n.className === 'cmp-tbl')[0];
  assert.ok(tbl());
  assert.deepEqual(tbl().all((n) => n.tag === 'thead')[0].all((n) => n.tag === 'th').map((n) => n.textContent), ['Chỉ số', 'TCB', 'VCB']);
  assert.deepEqual(tbl().all((n) => n.className === 'cmp-group-h').map((n) => n.textContent), ['Giá & Giao dịch', 'Định giá & An toàn', 'Hiệu quả']);
  const flagRow = tbl().all((n) => n.tag === 'tr' && n.textContent.startsWith('Cờ rủi ro'))[0];
  assert.ok(flagRow);
  assert.equal(flagRow.className, 'cmp-wrap');
  assert.ok(flagRow.all((n) => n.tag === 'td').every((td) => td.className.includes('cmp-wrap')));
  assert.equal(pickChips()[0].attrs['aria-pressed'], 'true');

  // Add 3rd stock via form (another industry)
  const cmpForm = () => cmpBox().all((n) => n.tag === 'form')[0];
  const cmpInput = () => cmpBox().all((n) => n.tag === 'input')[0];
  cmpInput().value = 'fpt';
  cmpForm().on.submit({ preventDefault() {} });
  assert.deepEqual(tbl().all((n) => n.tag === 'thead')[0].all((n) => n.tag === 'th').map((n) => n.textContent), ['Chỉ số', 'TCB', 'VCB', 'FPT']);

  // Trying to add a 4th stock -> error
  cmpInput().value = 'BID';
  cmpForm().on.submit({ preventDefault() {} });
  assert.match(cmpBox().textContent, /tối đa 3 mã/);

  // Remove VCB via its × chip button
  const removeVcb = cmpBox().all((n) => n.tag === 'button' && n.attrs['aria-label'] === 'Gỡ VCB')[0];
  assert.ok(removeVcb);
  removeVcb.on.click();
  assert.deepEqual(tbl().all((n) => n.tag === 'thead')[0].all((n) => n.tag === 'th').map((n) => n.textContent), ['Chỉ số', 'TCB', 'FPT']);

  // Form submit with same ticker -> error
  cmpInput().value = 'TCB';
  cmpForm().on.submit({ preventDefault() {} });
  assert.match(cmpBox().textContent, /Chọn mã khác TCB/);

  // Form submit with unknown ticker -> error
  cmpInput().value = 'ZZZ';
  cmpForm().on.submit({ preventDefault() {} });
  assert.match(cmpBox().textContent, /Không có mã ZZZ/);

  // Close button hides compare box
  button(cmpBox(), 'Đóng').on.click();
  assert.equal(cmpBox().hidden, true);
  assert.equal(toggleBtn().attrs['aria-expanded'], 'false');

  // Switching ticker resets compare box
  toggleBtn().on.click();
  pickChips()[0].on.click();
  view.render('VCB');
  assert.equal(cmpBox().hidden, true);
  assert.equal(toggleBtn().attrs['aria-expanded'], 'false');
});

test('BCTC quarter label in Chỉ số cơ bản and clickable thead ticker buttons + Kỳ BCTC + Cách MA200 tuần % in compare table', () => {
  const n = 220;
  const dsDays = days(n);
  const makeC = (base, step) => {
    const close = Array.from({ length: n }, (_, i) => base + i * step);
    return { date: dsDays, open: close, high: close, low: close, close, volume: close.map(() => 200000) };
  };
  const makeW = (base, step) => ({ close: Array.from({ length: 210 }, (_, i) => base + i * step) });
  const vcb = stock('VCB', { mc: 500e12, d: makeC(50000, 10), w: makeW(40000, 50), f: fund({ gq: { ...fund().gq, profit: [10, 12, 8, 9, 11, 13, 14, 15], last: { y: 2026, q: 3 } } }) });
  const bid = stock('BID', { mc: 300e12, d: makeC(40000, -5), w: makeW(50000, -50), f: fund({ gq: { ...fund().gq, last: { y: 2026, q: 2 } } }) });
  const ctg = stock('CTG', { mc: 250e12, d: makeC(30000, 2), f: fund({ gq: { ...fund().gq } }) });
  const ds = { session: { date: dsDays[dsDays.length - 1], closed: true }, market: null, stocks: [vcb, bid, ctg] };

  const cmp = compareTickers(ds, [vcb, bid, ctg]);
  const ma200wRow = cmp.rows.find((r) => r.label === 'Cách MA200 tuần %');
  assert.ok(ma200wRow);
  assert.equal(ma200wRow.fmt, 'pct');
  assert.equal(ma200wRow.tone, true);
  assert.ok(ma200wRow.values[0] > 0);
  assert.ok(ma200wRow.values[1] < 0);
  assert.deepEqual(cmp.rows.find((r) => r.label === 'Kỳ BCTC').values, ['Q3/26', 'Q2/26', null]);

  // Capture openTicker args
  const calls = [];
  const el = new N('div');
  const ctx = {
    dataset: () => ds, quotes: () => quotesOf(ds), personal: () => emptyPersonal(),
    savePersonal: () => true, toggleWatch: () => true,
    openTicker: (t, opts) => calls.push({ t, opts }),
    backName: () => null, back: () => {}, filterIndustry() {}, message() {},
    recent: () => [], seen: () => {}, forgetRecent: () => {}, stepsOf: () => null, step: () => {},
  };
  const view = mount(el, ctx);

  // VCB has gq.last -> shows BCTC Q3/26 in Chỉ số cơ bản
  view.render('VCB');
  sound(el);
  assert.match(cardByTitle(el, 'Chỉ số cơ bản').textContent, /BCTC Q3\/26/);

  // Open compare, pick BID & CTG
  el.all((n) => n.tag === 'button' && n.className === 'btn cmp-toggle')[0].on.click();
  const cmpBox = el.all((n) => n.className === 'card cmp-box')[0];
  const pickBtns = cmpBox.all((n) => n.className === 'cmp-picks')[0].all((n) => n.tag === 'button');
  pickBtns[0].on.click();
  pickBtns[1].on.click();

  const tbl = cmpBox.all((n) => n.tag === 'table' && n.className === 'cmp-tbl')[0];
  assert.ok(tbl);
  const theadBtns = tbl.all((n) => n.tag === 'thead')[0].all((n) => n.tag === 'button' && n.className.includes('cmp-tkr-btn'));
  assert.deepEqual(theadBtns.map((b) => b.textContent), ['VCB', 'BID', 'CTG']);
  assert.equal(theadBtns[0].attrs['aria-current'], 'page');
  theadBtns[1].on.click();
  assert.deepEqual(calls, [{ t: 'BID', opts: { name: 'So sánh', list: ['VCB', 'BID', 'CTG'] } }]);

  // Kỳ BCTC row rendered in table body with Q3/26, Q2/26, —
  const periodRow = tbl.all((n) => n.tag === 'tr' && n.textContent.startsWith('Kỳ BCTC'))[0];
  assert.ok(periodRow);
  assert.deepEqual(periodRow.all((n) => n.tag === 'td').map((td) => td.textContent), ['Q3/26', 'Q2/26', '—']);

  // CTG without gq.last -> no BCTC label in Chỉ số cơ bản
  view.render('CTG');
  assert.doesNotMatch(cardByTitle(el, 'Chỉ số cơ bản').textContent, /BCTC Q/);
});
