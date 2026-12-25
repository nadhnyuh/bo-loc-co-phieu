import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { peerMedians, peerGap, returnsVsIndex, cumulative, quarterLabels, growthBars, hasQuarters, averagePe, peakProfitNote, searchTickers, industryPeers } from '../../src/dash/ticker.js';
import { mount, tone, gapText, peerRows, findStock } from '../../src/ui/dash-ticker.js';
import { quotesOf } from '../../src/dash/stats.js';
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
  assert.deepEqual(titles(el), ['Giá 250 phiên', 'Nhận xét', 'Tăng trưởng và ROE theo quý', 'Định giá so với ngành', 'Mã cùng ngành', 'Khối ngoại ròng cộng dồn 60 phiên', 'Chỉ số cơ bản', 'Sở hữu', 'Cổ tức']);
  assert.match(el.textContent, /<b>x<\/b>/);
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

test('industryPeers: by market cap, the viewed stock always listed with its real rank', () => {
  const ds = data([...'ABCDE'].map((c, i) => stock(c.repeat(3), { mc: c === 'B' ? null : (i + 1) * 1e12 })).concat(stock('XXX', { f: fund({ indId: '1' }) })));
  const get = (t, n) => { const r = industryPeers(ds, ds.stocks.find((s) => s.t === t), n); return [r.total, r.list.map((x) => `${x.rank}${x.stock.t}`)]; };
  assert.deepEqual(get('EEE', 3), [5, ['1EEE', '2DDD', '3CCC']]);
  assert.deepEqual(get('BBB', 3), [5, ['1EEE', '2DDD', '5BBB']]);
  assert.deepEqual(get('XXX', 3), [1, ['1XXX']]);
  assert.deepEqual(industryPeers(ds, stock('NEW', { f: undefined })), { total: 0, list: [] });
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
  assert.ok(buttons.includes('dinh-gia') && !buttons.includes('ngan-hang') && !buttons.includes('cung-nganh')); // no other stock in the industry
  view.render('BBB');
  [buttons, sections] = keys();
  assert.deepEqual(buttons, ['gia', 'nhan-xet', 'co-ban', 'khoi-ngoai']);
  assert.deepEqual(sections, buttons);
});
