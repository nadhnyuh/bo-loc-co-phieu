import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fmtNum } from '../../src/shared/format.js';
import { describeCondition, parseNum, TYPE_LABELS, unitOptions, renderMarket, editorFields, readField, rowNote, tableColumns, fundRows, renderTable, condColumns, condLabel, sortValue, resolveSort, detailTitle, checkText, industryOptions, industrySummary, addTypeGroups, parseAddValue } from '../../src/ui/view.js';

test('describeCondition formats numbers the Vietnamese way', () => {
  assert.equal(describeCondition({ type: 'volSpike', mult: 1.5 }), 'KL ≥ 1,5 × TB20 phiên trước');
  assert.equal(describeCondition({ type: 'range52', fromLow: 1.3, fromHigh: 0.75 }), 'Giá ≥ 1,3 × đáy 52t và ≥ 0,75 × đỉnh 52t');
  assert.equal(describeCondition({ type: 'rsiRange', min: 32.5, max: 70 }), 'RSI từ 32,5 đến 70');
  assert.equal(describeCondition({ type: 'rsiCrossUp', level: 30.5, k: 3 }), 'RSI vừa cắt lên mức 30,5 (trong 3 phiên)');
  assert.equal(describeCondition({ type: 'rs', min: 70.5 }), 'RS (TCBS avgrs) ≥ 70,5');
});

test('maRising says tuần for weekly and phiên for daily', () => {
  assert.equal(describeCondition({ type: 'maRising', n: 200, lookback: 22, unit: 'D' }), 'MA200 (ngày) cao hơn 22 phiên trước');
  assert.equal(describeCondition({ type: 'maRising', n: 30, lookback: 4, unit: 'W' }), 'MA30 (tuần) cao hơn 4 tuần trước');
});

test('other descriptions are unchanged', () => {
  assert.equal(describeCondition({ type: 'priceMa', op: 'crossUp', n: 50, unit: 'D', k: 3 }), 'Giá vừa cắt lên MA50 (ngày), trong 3 phiên');
  assert.equal(describeCondition({ type: 'maMa', a: 50, op: '>', b: 150, unit: 'W' }), 'MA50 > MA150 (tuần)');
  assert.equal(parseNum('1,5'), 1.5);
});

test('describeCondition for the phase 2a types', () => {
  assert.equal(describeCondition({ type: 'priceMaDist', n: 20, unit: 'D', min: -3, max: 0 }), 'Giá cách MA20 (ngày) từ −3% đến 0%');
  assert.equal(describeCondition({ type: 'priceMaDist', n: 10, unit: 'M', min: 0, max: 7.5 }), 'Giá cách MA10 (tháng) từ 0% đến 7,5%');
  assert.equal(describeCondition({ type: 'volSpike', op: '<=', mult: 1, n: 20 }), 'KL ≤ 1 × TB20 phiên trước');
  assert.equal(describeCondition({ type: 'volSpike', op: '>=', mult: 1.5, n: 20 }), 'KL ≥ 1,5 × TB20 phiên trước');
  assert.equal(describeCondition({ type: 'volSpike', mult: 1.5 }), 'KL ≥ 1,5 × TB20 phiên trước');
  assert.equal(describeCondition({ type: 'volHigh', n: 20 }), 'KL cao nhất 20 phiên');
  assert.equal(describeCondition({ type: 'breakHL', dir: 'high', scope: 'n', n: 20, k: 1, unit: 'D' }), 'Giá phá đỉnh 20 phiên (ngày), trong 1 phiên');
  assert.equal(describeCondition({ type: 'breakHL', dir: 'low', scope: 'n', n: 10, k: 2, unit: 'W' }), 'Giá phá đáy 10 tuần (tuần), trong 2 tuần');
  assert.equal(describeCondition({ type: 'breakHL', dir: 'high', scope: 'all', n: 20, k: 1, unit: 'D' }), 'Giá phá đỉnh lịch sử (~20 năm)');
  assert.equal(describeCondition({ type: 'breakHL', dir: 'low', scope: 'all', unit: 'D' }), 'Giá phá đáy lịch sử (~20 năm)');
  assert.equal(describeCondition({ type: 'priceChange', n: 5, unit: 'D', min: 5, max: 100 }), 'Giá tăng/giảm 5 phiên (ngày) từ 5% đến 100%');
  assert.equal(describeCondition({ type: 'closeNearHigh', min: 70 }), 'Đóng cửa ở ≥ 70% biên độ phiên');
});

test('monthly unit words', () => {
  assert.equal(describeCondition({ type: 'priceMa', op: 'above', n: 10, unit: 'M', k: 3 }), 'Giá trên MA10 (tháng)');
  assert.equal(describeCondition({ type: 'maRising', n: 10, lookback: 3, unit: 'M' }), 'MA10 (tháng) cao hơn 3 tháng trước');
});

test('TYPE_LABELS keeps the old order and appends the new types', () => {
  assert.deepEqual(Object.keys(TYPE_LABELS), ['priceMa', 'maMa', 'maRising', 'rsiRange', 'rsiCrossUp', 'volSpike', 'rs', 'range52',
    'priceMaDist', 'volHigh', 'breakHL', 'priceChange', 'closeNearHigh', 'fund', 'vnindexMa']);
  assert.equal(TYPE_LABELS.volSpike, 'Khối lượng so với TB');
  assert.equal(TYPE_LABELS.priceMaDist, 'Giá cách MA (%)');
  assert.equal(TYPE_LABELS.volHigh, 'KL cao nhất N phiên');
  assert.equal(TYPE_LABELS.breakHL, 'Phá đỉnh/đáy');
  assert.equal(TYPE_LABELS.priceChange, 'Tăng/giảm N phiên (%)');
  assert.equal(TYPE_LABELS.closeNearHigh, 'Đóng cửa gần đỉnh phiên');
  assert.equal(TYPE_LABELS.fund, 'Chỉ số cơ bản');
});

test('unitOptions follows UNITS_BY_TYPE', () => {
  assert.deepEqual(unitOptions('volHigh'), []);
  assert.deepEqual(unitOptions('priceMa').map(([v]) => v), ['D', 'W', 'M']);
  assert.deepEqual(unitOptions('priceMa').map(([, t]) => t), ['Ngày', 'Tuần', 'Tháng']);
  assert.deepEqual(unitOptions('rs'), []);
});

test('renderMarket text, class and hiding', () => {
  const el = { hidden: true, textContent: '', className: '' };
  renderMarket(el, { close: 1234, ma20: 1200, above: true, rising: true });
  assert.equal(el.textContent, 'VN-Index 1.234 · trên MA20 · MA20 đi lên');
  assert.equal(el.hidden, false);
  assert.equal(el.className, 'good');
  renderMarket(el, { close: 1234, ma20: 1300, above: false, rising: true });
  assert.equal(el.textContent, 'VN-Index 1.234 · dưới MA20 · MA20 đi lên');
  assert.equal(el.className, 'warn');
  renderMarket(el, { close: 1000, ma20: 1100, above: false, rising: false });
  assert.equal(el.textContent, 'VN-Index 1.000 · dưới MA20 · MA20 đi xuống');
  assert.equal(el.className, 'bad');
  renderMarket(el, null);
  assert.equal(el.hidden, true);
  assert.equal(el.textContent, '');
  assert.equal(el.className, '');
});

test('editor count words follow the unit', () => {
  const texts = (c) => editorFields(c).filter((f) => f.text).map((f) => f.text);
  const b = { type: 'breakHL', dir: 'high', scope: 'n', n: 20, k: 1 };
  assert.deepEqual(texts({ ...b, unit: 'D' }), ['phiên']);
  assert.deepEqual(texts({ ...b, unit: 'W' }), ['tuần']);
  assert.deepEqual(texts({ ...b, unit: 'M' }), ['tháng']);
  assert.deepEqual(texts({ type: 'maRising', n: 10, lookback: 3, unit: 'M' }), ['tháng trước']);
  assert.deepEqual(texts({ type: 'maRising', n: 10, lookback: 3, unit: 'D' }), ['phiên trước']);
});

test('cross window follows the unit', () => {
  const c = (unit, op = 'crossUp') => ({ type: 'priceMa', op, n: 10, unit, k: 3 });
  assert.equal(describeCondition(c('D')), 'Giá vừa cắt lên MA10 (ngày), trong 3 phiên');
  assert.equal(describeCondition(c('W', 'crossDown')), 'Giá vừa cắt xuống MA10 (tuần), trong 3 tuần');
  assert.equal(describeCondition(c('M')), 'Giá vừa cắt lên MA10 (tháng), trong 3 tháng');
  const texts = (x) => editorFields({ id: 'a', on: true, ...x }).filter((f) => f.text).map((f) => f.text);
  assert.deepEqual(texts(c('M')), ['tháng']);
  assert.deepEqual(texts(c('D')), ['phiên']);
});

test('describeCondition for fund conditions', () => {
  assert.equal(describeCondition({ type: 'fund', metric: 'roe', min: 15, max: null }), 'ROE ≥ 15%');
  assert.equal(describeCondition({ type: 'fund', metric: 'pe', min: null, max: 20 }), 'P/E ≤ 20 lần');
  assert.equal(describeCondition({ type: 'fund', metric: 'divYield', min: 2, max: 6 }), 'Cổ tức từ 2% đến 6%');
  assert.equal(describeCondition({ type: 'fund', metric: 'capBn', min: 1000, max: null }), 'Vốn hoá ≥ 1.000 tỉ đồng');
  assert.equal(describeCondition({ type: 'fund', metric: 'growth5y', min: 15, max: null }), 'Tăng trưởng LN 5 năm ≥ 15%/năm');
});

test('fund editor: metric select, blank ends, bank note', () => {
  const c = { type: 'fund', metric: 'roe', min: 15, max: null };
  const [sel, min, max] = editorFields(c);
  assert.deepEqual(sel.groups.map((g) => g.label), FUND_GROUPS.map((g) => g.label));
  assert.deepEqual(sel.groups.flatMap((g) => g.items.map(([v]) => v)).sort(), [...FUND_METRICS].sort()); // every metric exactly once
  assert.deepEqual(sel.groups[0].items.map(([, t]) => t), ['P/E', 'P/B', 'EV/EBITDA', 'Vốn hoá']);
  assert.ok(FUND_METRICS.every((m) => FUND_INFO[m].label && FUND_INFO[m].unit));
  assert.equal(sel.key, 'metric');
  assert.equal(max.label, 'đến');
  assert.equal(readField(max, ''), null);
  assert.equal(readField(max, '  '), null);
  assert.ok(Number.isNaN(readField(max, 'abc')));
  assert.equal(readField(min, '12,5'), 12.5);
  assert.ok(Number.isNaN(readField({ key: 'min' }, ''))); // other fields keep blank = NaN
  assert.equal(rowNote({ ...c, metric: 'de' }), 'Ngân hàng không có số liệu này — sẽ tính là thiếu dữ liệu');
  assert.equal(rowNote({ ...c, metric: 'ebitInt' }), 'Ngân hàng không có số liệu này — sẽ tính là thiếu dữ liệu');
  assert.equal(rowNote(c), null);
});

test('table columns: Ngành after Mã, no fund columns, condition columns appended', () => {
  const cols = tableColumns('MA50');
  assert.deepEqual(cols.slice(0, 3).map(([k]) => k), ['t', 'ind', 'ex']);
  assert.ok(!cols.some(([, l]) => l === 'P/E'));
  const cc = condColumns([{ id: 'a', on: true, type: 'fund', metric: 'npl', min: null, max: 2 }]);
  assert.deepEqual(tableColumns('MA50', cc).at(-1), ['c:a', 'Nợ xấu %']);
});
test('condColumns skips off/invalid, RSI/RS/VN-Index and the %so MA condition; dedupes labels', () => {
  const conds = [
    { id: 'm', on: true, type: 'priceMa', n: 50, unit: 'D', op: 'above', k: 1 },
    { id: 'v1', on: true, type: 'volSpike', n: 20, unit: 'D', op: '>=', mult: 1.5 },
    { id: 'v2', on: true, type: 'volSpike', n: 20, unit: 'D', op: '>=', mult: 2 },
    { id: 'r', on: true, type: 'rsiRange', min: 50, max: 70 },
    { id: 'x', on: false, type: 'priceChange', n: 5, unit: 'W', min: 0, max: 10 },
  ];
  assert.deepEqual(condColumns(conds).map((c) => c.label), ['KL/TB20 (lần)', 'KL/TB20 (lần) #2']);
});
test('condLabel examples from the spec', () => {
  assert.equal(condLabel({ type: 'priceMaDist', n: 20, unit: 'W', min: 0, max: 7 }), 'Giá vs MA20 tuần %');
  assert.equal(condLabel({ type: 'maMa', a: 50, b: 200, unit: 'D', op: '>' }), 'MA50 vs MA200 %');
  assert.equal(condLabel({ type: 'maRising', n: 200, lookback: 20, unit: 'D' }), 'MA200 dốc 20 phiên %');
  assert.equal(condLabel({ type: 'priceChange', n: 5, unit: 'W', min: 0, max: 10 }), 'Thay đổi 5 tuần %');
  assert.equal(condLabel({ type: 'breakHL', dir: 'high', n: 20, unit: 'D', k: 1, scope: 'n' }), 'So đỉnh 20 phiên %');
});
test('sortValue / resolveSort: condition key reads cv, vanished column falls back to RS desc', () => {
  assert.equal(sortValue({ cv: { a: 1.8 } }, 'c:a'), 1.8);
  assert.equal(sortValue({ cv: {} }, 'c:a'), null);
  assert.deepEqual(resolveSort({ key: 'c:gone', dir: 'asc' }, []), { key: 'rs', dir: 'desc' });
  assert.deepEqual(resolveSort({ key: 'price', dir: 'asc' }, []), { key: 'price', dir: 'asc' });
});
test('detailTitle drops missing parts; checkText appends the value', () => {
  assert.equal(detailTitle({ t: 'FPT', ex: 'HOSE', name: 'FPT Corp', ind: 'Công nghệ Thông tin' }), 'FPT · HOSE · FPT Corp · Công nghệ Thông tin');
  assert.equal(detailTitle({ t: 'AAA', ex: 'UPCOM', name: null, ind: null }), 'AAA · UPCOM');
  const npl = { type: 'fund', metric: 'npl', min: null, max: 2 };
  assert.ok(checkText(npl, 1.8).endsWith(' · hiện ' + fmtNum(1.8, 1) + '%'));
  assert.equal(checkText(npl, null), describeCondition(npl));
});

test('fund detail rows show dashes for nulls and ICT date', () => {
  const rows = Object.fromEntries(fundRows({ f: { pe: 8.9, roe: null, netProfit: 1234 }, mc: 2.5e12 }));
  assert.equal(rows['P/E'], '8,9');
  assert.equal(rows['ROE %'], '—');
  assert.equal(rows['LN sau thuế (tỉ)'], '1.234');
  assert.equal(rows['Vốn hoá (tỉ)'], '2.500');
  assert.equal(Object.fromEntries(fundRows({ f: {}, mc: null }))['Vốn hoá (tỉ)'], '—');
});

// ---- final-review fixes ----
import { parseCapBn, applySelect, fieldText, noteRaw } from '../../src/ui/view.js';
import { readFileSync } from 'node:fs';
import { toSeries } from '../../src/data/parse.js';
import { screen } from '../../src/screener/evaluate.js';
import { fundDefaults, FUND_GROUPS, FUND_METRICS } from '../../src/screener/model.js';
import { FUND_INFO } from '../../src/ui/view.js';

test('I1: capBn reads vi-VN grouping, other fields keep dot = decimal', () => {
  const min = { key: 'min', blank: true };
  for (const [txt, v] of [['1.000', 1000], ['10.000', 10000], ['1.000,5', 1000.5], ['1000', 1000], ['500', 500], ['1,5', 1.5]]) {
    assert.equal(readField(min, txt, 'capBn'), v, txt);
    assert.equal(parseCapBn(txt), v, txt);
  }
  for (const txt of ['1.00', '1..000', '1.0000', '.5', 'abc', '1.000.', '']) assert.ok(Number.isNaN(parseCapBn(txt)), txt);
  assert.equal(readField(min, '', 'capBn'), null);
  assert.ok(Number.isNaN(readField(min, '1.00', 'capBn')));
  assert.equal(readField(min, '1.250'), 1.25); // other metrics unchanged
  assert.equal(readField(min, '1.250', 'roe'), 1.25);
  assert.equal(parseNum('1.250'), 1.25);
});

const FPT_D = toSeries(JSON.parse(readFileSync(new URL('../fixtures/candles-FPT-D.json', import.meta.url), 'utf8')));
test('I1: a capBn condition read from "1.000" does not pass a 500 tỉ stock', () => {
  const c = { id: 'x', on: true, type: 'fund', metric: 'capBn', min: readField({ key: 'min', blank: true }, '1.000', 'capBn'), max: null };
  const mk = (t, mcBn) => ({ t, ex: 'HOSE', avgrs: 50, d: FPT_D, w: null, mc: mcBn * 1e9 });
  const r = screen({ stocks: [mk('SMALL', 500), mk('BIG', 2000)] }, [c], { exchanges: ['HOSE'], minValueBn: 0 });
  assert.deepEqual(r.rows.map((x) => x.t), ['BIG']);
});

test('M2: changing the fund metric resets the ends to that metric defaults', () => {
  const c = { type: 'fund', metric: 'roe', min: 15, max: null };
  applySelect(c, 'metric', 'capBn');
  assert.deepEqual([c.metric, c.min, c.max], ['capBn', 1000, null]);
  applySelect(c, 'metric', 'pe');
  assert.deepEqual([c.metric, c.min, c.max], ['pe', null, 20]);
  applySelect(c, 'metric', 'roe');
  assert.deepEqual([c.min, c.max], [15, null]);
  const exp = { pb: [null, 3], growth5y: [15, null], de: [null, 1], ebitInt: [3, null], divYield: [3, null] };
  for (const [m, [lo, hi]] of Object.entries(exp)) assert.deepEqual([fundDefaults(m).min, fundDefaults(m).max], [lo, hi], m);
  const p = { type: 'priceMa', op: 'above', n: 50, unit: 'D', k: 3 };
  applySelect(p, 'op', 'below');
  assert.equal(p.op, 'below');
});

test('M4: describeCondition never prints null or NaN for an invalid fund end', () => {
  for (const bad of [NaN, 'invalid', undefined]) {
    for (const c of [{ min: null, max: bad }, { min: bad, max: null }, { min: 5, max: bad }, { min: bad, max: 9 }]) {
      const t = describeCondition({ type: 'fund', metric: 'roe', ...c });
      assert.ok(!/null|NaN|undefined/.test(t), t);
    }
  }
  assert.equal(describeCondition({ type: 'fund', metric: 'roe', min: null, max: NaN }), 'ROE ≤ ?%');
  assert.equal(describeCondition({ type: 'fund', metric: 'pe', min: NaN, max: 20 }), 'P/E từ ? đến 20 lần');
});

test('M5: an invalid end keeps the raw text in the input, a valid one shows the number', () => {
  const c = { type: 'fund', metric: 'roe', min: 15, max: null };
  assert.equal(fieldText(c, 'min'), '15');
  assert.equal(fieldText(c, 'max'), '');
  c.max = readField({ key: 'max', blank: true }, '1.00', 'capBn'); noteRaw(c, 'max', '1.00');
  assert.ok(Number.isNaN(c.max));
  assert.equal(fieldText(c, 'max'), '1.00');
  c.max = 20.5; noteRaw(c, 'max', '20,5');
  assert.equal(fieldText(c, 'max'), '20,5');
  c.max = null; noteRaw(c, 'max', '');
  assert.equal(fieldText(c, 'max'), '');
  c.min = 12.5; // set without raw text: falls back to the number
  assert.equal(fieldText({ min: 12.5 }, 'min'), '12,5');
});

test('vnindexMa: label, description and editor', () => {
  const c = { type: 'vnindexMa', op: 'above', n: 50, unit: 'D' };
  assert.equal(TYPE_LABELS.vnindexMa, 'VN-Index so với MA');
  assert.equal(describeCondition(c), 'VN-Index trên MA50 (ngày)');
  assert.equal(describeCondition({ ...c, op: 'below' }), 'VN-Index dưới MA50 (ngày)');
  assert.deepEqual(editorFields(c).map((f) => f.key ?? f.text), ['op', 'n', '(ngày)']);
});

test('bank notes: non-bank-only metrics and bank-only metrics', () => {
  assert.match(rowNote({ type: 'fund', metric: 'cfo' }), /Ngân hàng không có/);
  assert.match(rowNote({ type: 'fund', metric: 'nim' }), /Chỉ có ở ngân hàng/);
  assert.equal(rowNote({ type: 'fund', metric: 'pe' }), null);
});

test('view.js uses only the shared formatters (no local fmtPct/fmtInt/ictClock copies)', () => {
  const src = readFileSync(new URL('../../src/ui/view.js', import.meta.url), 'utf8');
  assert.match(src, /from '..\/shared\/format.js'/);
  for (const name of ['fmtInt', 'fmt1', 'fmt2', 'ictClock', 'ictDdmm', 'ddmm']) assert.ok(!new RegExp(`\\b${name}\\b`).test(src), name);
  assert.ok(!/export const fmtPct/.test(src));
  assert.equal(fundRows({ f: { roe: 1.25 }, mc: null }).find(([l]) => l === 'ROE %')[1], '1,3');
});

// A tiny DOM, just enough for h() and renderTable().
function fakeDom() {
  class N { constructor() { this.children = []; this.attrs = {}; this.className = ''; this.text = ''; }
    setAttribute(k, v) { this.attrs[k] = v; }
    addEventListener() {}
    append(...k) { for (const x of k) this.children.push(x); }
    replaceChildren(...k) { this.children = k; } }
  class T extends N { constructor(t) { super(); this.text = t; } }
  globalThis.Node = N;
  globalThis.document = {
    createElement: (tag) => Object.assign(new N(), { tag }),
    createTextNode: (t) => new T(t),
    createDocumentFragment: () => new N(),
  };
}
test('renderTable Ngành cell: text and title are the industry; unknown shows chưa rõ without a title', () => {
  fakeDom();
  const table = { tHead: document.createElement('thead'), tBodies: [document.createElement('tbody')] };
  const base = { ex: 'HOSE', price: 1, chgPct: 0, rsi: 50, maPct: 0, rs: 80, tb20Bn: 5 };
  renderTable(table, [
    { ...base, t: 'AAA', name: 'Công ty AAA', ind: 'Công nghệ Thông tin' },
    { ...base, t: 'BBB', name: 'Công ty BBB', ind: null },
  ], { key: 'rs', dir: 'desc' }, 'MA50', () => {}, () => {}, []);
  const [a, b] = table.tBodies[0].children[0].children.map((tr) => tr.children[1]);
  assert.equal(a.attrs.class, undefined); assert.equal(a.className, 'ind');
  assert.equal(a.children[0].text, 'Công nghệ Thông tin');
  assert.equal(a.attrs.title, 'Công nghệ Thông tin');
  assert.equal(b.children[0].text, 'chưa rõ');
  assert.equal(b.attrs.title, undefined);
});

const S = (t, ex, indId, ind) => ({ t, ex, f: indId === undefined ? undefined : { indId, ind } });
test('industryOptions: counts within selected exchanges, unknown note, gone ids kept checked', () => {
  const stocks = [S('A', 'HOSE', '8300', 'Ngân hàng'), S('B', 'HNX', '8300', 'Ngân hàng'), S('C', 'HOSE', '9500', 'Công nghệ Thông tin'), S('D', 'HOSE'), S('E', 'HOSE', null, null)];
  const o = industryOptions(stocks, { exchanges: ['HOSE'], minValueBn: 0, industries: ['8300', '1234'] });
  assert.equal(o.hasData, true);
  assert.equal(o.unknown, 2);
  assert.deepEqual(o.items.map((i) => [i.id, i.count, i.checked, i.gone]),
    [['9500', 1, false, false], ['1234', 0, true, true], ['8300', 1, true, false]]);
});
test('industryOptions without any indId: hasData false (old f.bin)', () => {
  const base = { exchanges: ['HOSE'], minValueBn: 0 };
  const o = industryOptions([S('A', 'HOSE', undefined), { t: 'B', ex: 'HOSE', f: { pe: 9 } }], base);
  assert.equal(o.hasData, false);
  assert.equal(industrySummary(o, base), 'Ngành: chưa có dữ liệu (cập nhật sau lần quét cơ bản)');
});
test('industrySummary', () => {
  const stocks = [S('A', 'HOSE', '8300', 'Ngân hàng'), S('B', 'HOSE', '9500', 'Công nghệ Thông tin'), S('C', 'HOSE', '1000', 'Bất động sản')];
  const sum = (industries) => { const b = { exchanges: ['HOSE'], minValueBn: 0, industries }; return industrySummary(industryOptions(stocks, b), b); };
  assert.equal(sum(undefined), 'Ngành: Tất cả');
  assert.equal(sum(['8300']), 'Ngành: Ngân hàng');
  const three = sum(['8300', '9500', '1000']);
  assert.equal(three, 'Ngành: Bất động sản, Công nghệ Thông tin, Ngân hàng'.slice(0, 7 + 24) + '… (3)');
  assert.ok(three.endsWith('… (3)'));
});

test('addTypeGroups: Kỹ thuật first, one Cơ bản group per FUND_GROUPS, Thị trường last', () => {
  const g = addTypeGroups();
  assert.equal(g[0].label, 'Kỹ thuật');
  assert.ok(!g[0].items.some(([v]) => v === 'fund' || v === 'vnindexMa'));
  assert.deepEqual(g.slice(1, -1).map((x) => x.label), FUND_GROUPS.map((x) => `Cơ bản · ${x.label}`));
  assert.deepEqual(g.at(-1), { label: 'Thị trường', items: [['vnindexMa', TYPE_LABELS.vnindexMa]] });
  assert.deepEqual(g[1].items[0], ['fund:pe', FUND_INFO.pe.label]);
  assert.deepEqual(parseAddValue('fund:npl'), { type: 'fund', overrides: { metric: 'npl' } });
  assert.deepEqual(parseAddValue('rsiRange'), { type: 'rsiRange', overrides: {} });
});
