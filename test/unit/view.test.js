import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fmtNum } from '../../src/shared/format.js';
import { nearLabel } from '../../src/ui/near-ui.js';
import { refusedNote } from '../../src/ui/view.js';
import { describeCondition, parseNum, TYPE_LABELS, unitOptions, renderMarket, editorFields, readField, rowNote, tableColumns, fundRows, renderTable, condColumns, condLabel, sortValue, resolveSort, detailTitle, checkText, industryOptions, industrySummary, addTypeGroups, parseAddValue, renderDetail } from '../../src/ui/view.js';

test('describeCondition formats numbers the Vietnamese way', () => {
  assert.equal(describeCondition({ type: 'volSpike', mult: 1.5 }), 'KL ≥ 1,5 × TB20 phiên trước');
  assert.equal(describeCondition({ type: 'range52', fromLow: 1.3, fromHigh: 0.75 }), 'Giá ≥ 1,3 × đáy 52t và ≥ 0,75 × đỉnh 52t');
  assert.equal(describeCondition({ type: 'rsiRange', min: 32.5, max: 70 }), 'RSI từ 32,5 đến 70');
  assert.equal(describeCondition({ type: 'rsiCrossUp', level: 30.5, k: 3 }), 'RSI vừa cắt lên mức 30,5 (trong 3 phiên)');
  assert.equal(describeCondition({ type: 'rs', min: 70.5 }), 'RS (TCBS) ≥ 70,5');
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
    'priceMaDist', 'volHigh', 'breakHL', 'priceChange', 'closeNearHigh', 'fund', 'vnindexMa', 'rsN', 'base', 'foreignNet', 'foreignPct', 'volRatio', 'foreignDays']);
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
  const show = (close, a, b, c) => { renderMarket(el, { close, over: { 20: a, 50: b, 200: c } }); return [el.textContent, el.className]; };
  assert.deepEqual(show(1234, true, true, true), ['VN-Index 1.234 · trên MA20, MA50, MA200', 'good']);
  assert.equal(el.hidden, false);
  assert.deepEqual(show(1234, false, false, true), ['VN-Index 1.234 · dưới MA20, MA50 · trên MA200', 'warn']);
  assert.deepEqual(show(1234, false, true, true), ['VN-Index 1.234 · dưới MA20 · trên MA50, MA200', 'good']); // MA20 does not colour
  assert.deepEqual(show(1234, true, false, false), ['VN-Index 1.234 · dưới MA50, MA200 · trên MA20', 'bad']);
  assert.deepEqual(show(1234, true, false, null), ['VN-Index 1.234 · dưới MA50 · trên MA20', 'bad']);
  assert.deepEqual(show(1234, true, null, null), ['VN-Index 1.234 · trên MA20', '']);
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
  assert.deepEqual(sel.groups.flatMap((g) => g.items.map(([v]) => v)).sort(), FUND_METRICS.filter((m) => m !== 'stockDiv3y').sort()); // every metric once; the retired stockDiv3y only on rows that use it
  assert.deepEqual(sel.groups[0].items.map(([, t]) => t), ['P/E', 'P/B', 'EV/EBITDA', 'Vốn hoá', 'PEG (P/E ÷ tăng trưởng EPS 3 năm)']);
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

test('table columns: price, move and RS first, then the condition and score columns, the rest after', () => {
  const cols = tableColumns('MA50');
  assert.deepEqual(cols.map(([k]) => k), ['t', 'price', 'chgPct', 'rs', 'rsi', 'maPct', 'tb20Bn', 'ind', 'ex']);
  assert.ok(!cols.some(([, l]) => l === 'P/E'));
  const cc = condColumns([{ id: 'a', on: true, type: 'fund', metric: 'npl', min: null, max: 2 }]);
  const full = tableColumns('MA50', cc, [['technical', 'Kỹ thuật']]).map(([k]) => k);
  assert.deepEqual(full.slice(3, 7), ['rs', 'c:a', 's:technical', 'rsi']);
  assert.deepEqual(tableColumns('MA50', cc).find(([k]) => k === 'c:a'), ['c:a', 'Nợ xấu %']);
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
test('a value inside the range but refused says why; an ordinary miss does not', () => {
  const f = (metric, min, max) => ({ type: 'fund', metric, min, max });
  assert.equal(refusedNote(f('debtEq', null, 1), -3), ' (vốn chủ âm, không xét)');
  assert.equal(refusedNote(f('evEbitda', null, 10), -4), ' (số âm, không xét)');
  assert.equal(refusedNote(f('roe', 15, null), 45), ' (vốn chủ âm, không xét)');
  assert.equal(refusedNote(f('roe', 15, null), 9), '');
  assert.equal(refusedNote(f('debtEq', null, 1), 1.8), '');
  assert.equal(refusedNote({ ...f('roeQ', 10, null), n: 4 }, 12), ' (vốn chủ âm, không xét)');
  assert.equal(refusedNote({ ...f('roeQ', 10, 25), n: 4 }, 12), ''); // another quarter may be the one above 25
  assert.equal(refusedNote(f('debtEq', null, 1), null), '');
  assert.ok(checkText(f('debtEq', null, 1), -3, false).endsWith(' (vốn chủ âm, không xét)'));
  assert.ok(!checkText(f('debtEq', null, 1), 0.5).includes('không xét'));
  assert.ok(nearLabel(f('debtEq', null, 1), { t: 'AAA', value: -3 }).endsWith(' (vốn chủ âm, không xét)'));
  assert.equal(nearLabel(f('debtEq', null, 1), { t: 'AAA', value: null }), 'AAA');
});

test('fund detail rows show dashes for nulls and ICT date', () => {
  const rows = Object.fromEntries(fundRows({ f: { pe: 8.9, roe: null, netProfit: 1234 }, mc: 2.5e12 }));
  assert.equal(rows['P/E'], '8,9');
  assert.equal(rows['ROE %'], '—');
  assert.equal(rows['LN sau thuế 4 quý (tỉ)'], '1.234');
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
  const [a, b] = table.tBodies[0].children[0].children.map((tr) => tr.children.at(-2));
  assert.equal(a.attrs.class, undefined); assert.equal(a.className, 'ind');
  assert.equal(a.children[0].text, 'Công nghệ Thông tin');
  assert.equal(a.attrs.title, 'Công nghệ Thông tin');
  assert.equal(b.children[0].text, 'chưa rõ');
  assert.equal(b.attrs.title, undefined);
});

test('renderTable: a row without a bar of the package session says so next to the ticker', () => {
  fakeDom();
  const table = { tHead: document.createElement('thead'), tBodies: [document.createElement('tbody')] };
  const base = { ex: 'HNX', price: 1, chgPct: 0, rsi: 50, maPct: 0, rs: 80, tb20Bn: 5 };
  renderTable(table, [{ ...base, t: 'AAA', stale: true }, { ...base, t: 'BBB', stale: false }], { key: 'rs', dir: 'desc' }, 'MA50', () => {}, () => {}, []);
  const [a, b] = table.tBodies[0].children[0].children.map((tr) => tr.children[0]);
  assert.equal(a.children[1].className, 'chip warn');
  assert.equal(a.children[1].children[0].text, 'Chưa có giá phiên mới');
  assert.equal(b.children.length, 1);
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

// ---- step 3b: ma kinds, maMa range/mixed units, rsi period, rsN, base ----
import { formatCondValue, condUnit } from '../../src/ui/view.js';

test('3b editor fields: ma kind select, maMa range ends, rsi period', () => {
  const ma = editorFields({ type: 'priceMa', op: 'above', n: 50, unit: 'D', k: 3 }).find((f) => f.key === 'ma');
  assert.deepEqual(ma.sel.map(([v]) => v), ['sma', 'ema', 'wma', 'vwma']);
  assert.deepEqual(ma.sel.map(([, t]) => t), ['SMA', 'EMA', 'WMA', 'VWMA']);
  for (const t of [{ type: 'maRising', n: 5, lookback: 2, unit: 'D' }, { type: 'priceMaDist', n: 5, unit: 'D', min: 0, max: 5 }]) {
    assert.ok(editorFields(t).some((f) => f.key === 'ma'));
  }
  const keys = (c) => editorFields(c).map((f) => f.key ?? f.text);
  const mm = { type: 'maMa', a: 20, op: '>', b: 50, unit: 'D' };
  assert.ok(!keys(mm).includes('min'));
  assert.deepEqual(keys({ ...mm, op: 'range', min: 0, max: 5 }), ['maA', 'a', 'unitA', 'op', 'maB', 'b', 'unitB', 'min', '%', 'max', '%']);
  assert.equal(editorFields({ type: 'rsiRange', min: 30, max: 70 })[0].key, 'period');
  assert.equal(editorFields({ type: 'rsiCrossUp', level: 30, k: 3 })[0].key, 'period');
  assert.deepEqual(keys({ type: 'rsN', n: 63, min: 80 }), ['n', 'phiên, hạng ≥', 'min']);
  assert.deepEqual(keys({ type: 'base', n: 6, unit: 'W', maxPct: 15 }), ['n', 'unit', 'maxPct', '%']);
  assert.deepEqual(unitOptions('base').map(([v]) => v), ['W', 'M']);
});

test('3b labels and groups', () => {
  assert.equal(TYPE_LABELS.rs, 'RS (TCBS) tối thiểu');
  assert.equal(TYPE_LABELS.rsN, 'RS n phiên (hạng %)');
  assert.equal(TYPE_LABELS.base, 'Nền tích luỹ');
  const tech = addTypeGroups()[0].items.map(([v]) => v);
  assert.ok(tech.includes('rsN') && tech.includes('base'));
});

test('3b describeCondition', () => {
  assert.equal(describeCondition({ type: 'priceMa', op: 'above', n: 20, unit: 'D', k: 3, ma: 'ema' }), 'Giá trên EMA20 (ngày)');
  assert.equal(describeCondition({ type: 'priceMa', op: 'above', n: 20, unit: 'D', k: 3, ma: 'sma' }), 'Giá trên MA20 (ngày)');
  assert.equal(describeCondition({ type: 'maRising', n: 20, lookback: 5, unit: 'W', ma: 'wma' }), 'WMA20 (tuần) cao hơn 5 tuần trước');
  assert.equal(describeCondition({ type: 'priceMaDist', n: 20, unit: 'D', min: 0, max: 5, ma: 'vwma' }), 'Giá cách VWMA20 (ngày) từ 0% đến 5%');
  const mixed = { type: 'maMa', a: 20, op: '>', b: 10, unit: 'D', maA: 'ema', maB: 'sma', unitA: 'D', unitB: 'W' };
  assert.equal(describeCondition(mixed), 'EMA20 (ngày) > MA10 (tuần)');
  assert.equal(describeCondition({ ...mixed, op: 'range', min: 0, max: 5 }), 'EMA20 (ngày) cách MA10 (tuần) từ 0% đến 5%');
  assert.equal(describeCondition({ type: 'maMa', a: 20, op: '>', b: 50, unit: 'D' }), 'MA20 > MA50 (ngày)');
  assert.equal(describeCondition({ type: 'maMa', a: 20, op: 'range', b: 50, unit: 'D', min: 0, max: 5 }), 'MA20 cách MA50 (ngày) từ 0% đến 5%');
  assert.equal(describeCondition({ type: 'rsiRange', min: 30, max: 70, period: 21 }), 'RSI(21) từ 30 đến 70');
  assert.equal(describeCondition({ type: 'rsiRange', min: 30, max: 70, period: 14 }), 'RSI từ 30 đến 70');
  assert.equal(describeCondition({ type: 'rsiCrossUp', level: 30, k: 3, period: 9 }), 'RSI(9) vừa cắt lên mức 30 (trong 3 phiên)');
  assert.equal(describeCondition({ type: 'rsN', n: 63, min: 80 }), 'RS 63 phiên ≥ 80');
  assert.equal(describeCondition({ type: 'base', n: 6, unit: 'W', maxPct: 15 }), 'Nền 6 tuần biên độ ≤ 15%');
});

test('3b condLabel: sma and old maMa keep their wording', () => {
  assert.equal(condLabel({ type: 'priceMa', op: 'above', n: 20, unit: 'W', k: 3 }), 'Giá vs MA20 tuần %');
  assert.equal(condLabel({ type: 'priceMa', op: 'above', n: 20, unit: 'D', k: 3, ma: 'ema' }), 'Giá vs EMA20 %');
  assert.equal(condLabel({ type: 'priceMaDist', n: 20, unit: 'W', min: 0, max: 7, ma: 'wma' }), 'Giá vs WMA20 tuần %');
  assert.equal(condLabel({ type: 'maMa', a: 50, b: 200, unit: 'W', op: '>' }), 'MA50 vs MA200 tuần %');
  assert.equal(condLabel({ type: 'maMa', a: 20, b: 10, unit: 'D', op: '>', maA: 'ema', maB: 'sma', unitA: 'D', unitB: 'W' }), 'EMA20 vs MA10 tuần %');
  assert.equal(condLabel({ type: 'maRising', n: 20, lookback: 5, unit: 'D', ma: 'vwma' }), 'VWMA20 dốc 5 phiên %');
  assert.equal(condLabel({ type: 'rsN', n: 5, min: 50 }), 'RS 5 phiên (hạng)');
  assert.equal(condLabel({ type: 'base', n: 6, unit: 'W', maxPct: 15 }), 'Nền 6 tuần %');
});

test('3b columns: rsN and base get a column; rank is a whole number without %', () => {
  const conds = [{ id: 'a', on: true, type: 'rsN', n: 5, min: 50 }, { id: 'b', on: true, type: 'base', n: 6, unit: 'W', maxPct: 15 }];
  assert.deepEqual(condColumns(conds).map((c) => c.label), ['RS 5 phiên (hạng)', 'Nền 6 tuần %']);
  assert.equal(formatCondValue(conds[0], 73.4), fmtNum(73, 0));
  assert.equal(condUnit(conds[0]), '');
  assert.equal(condUnit(conds[1]), '%');
});

test('3b applySelect: only an edit writes the new fields', () => {
  const old = { id: 'x', on: true, type: 'maMa', a: 50, op: '>', b: 200, unit: 'D' };
  const snap = JSON.stringify(old);
  editorFields(old); describeCondition(old); condLabel(old);
  assert.equal(JSON.stringify(old), snap, 'reading never mutates');
  applySelect(old, 'unitA', 'W');
  assert.equal(old.unit, 'W');
  assert.equal(old.unitA, 'W');
  assert.equal(old.unitB, 'D', 'second line keeps its old timeframe');
  assert.equal(old.maA, 'sma');
  assert.equal(old.maB, 'sma');
  const r = { id: 'y', on: true, type: 'maMa', a: 50, op: '>', b: 200, unit: 'D' };
  applySelect(r, 'op', 'range');
  assert.equal(r.min, 0); assert.equal(r.max, 5);
  const keep = { id: 'z', on: true, type: 'maMa', a: 5, op: 'range', b: 9, unit: 'D', min: 1, max: 2 };
  applySelect(keep, 'op', 'range');
  assert.deepEqual([keep.min, keep.max], [1, 2]);
  const pm = { id: 'p', on: true, type: 'priceMa', op: 'above', n: 20, unit: 'D', k: 3 };
  applySelect(pm, 'ma', 'ema');
  assert.equal(pm.ma, 'ema');
  assert.ok(!('maA' in pm));
});

test('open ends: describe wording, blank + sign fields, flipSign', async () => {
  const { flipSign } = await import('../../src/ui/view.js');
  assert.equal(describeCondition({ type: 'priceChange', n: 5, unit: 'D', min: null, max: -5 }), 'Giá tăng/giảm 5 phiên (ngày) ≤ −5%');
  assert.equal(describeCondition({ type: 'priceMaDist', n: 20, unit: 'D', min: -3, max: null }), 'Giá cách MA20 (ngày) ≥ −3%');
  assert.equal(describeCondition({ type: 'maMa', a: 50, op: 'range', b: 200, unit: 'D', min: -10, max: 0 }), 'MA50 cách MA200 (ngày) từ −10% đến 0%');
  assert.equal(describeCondition({ type: 'maMa', a: 50, op: 'range', b: 200, unit: 'D', min: NaN, max: 5 }), 'MA50 cách MA200 (ngày) từ ?% đến 5%');
  for (const c of [{ type: 'priceChange', n: 5, unit: 'D' }, { type: 'priceMaDist', n: 20, unit: 'D' },
    { type: 'maMa', a: 50, op: 'range', b: 200, unit: 'D' }, { type: 'fund', metric: 'pe' }]) {
    const ends = editorFields(c).filter((f) => f.key === 'min' || f.key === 'max');
    assert.equal(ends.length, 2, c.type);
    assert.ok(ends.every((f) => f.blank && f.sign), c.type);
    assert.equal(readField(ends[0], '  '), null);
  }
  assert.equal(flipSign('5'), '-5');
  assert.equal(flipSign('-5,5'), '5,5');
  assert.equal(flipSign(''), '-');
  assert.equal(flipSign('-'), '');
});

test('I1b: cfo/fcf read vi-VN money, negatives allowed; ratios keep dot = decimal', () => {
  const f = { key: 'min', blank: true };
  for (const m of ['cfo', 'fcf', 'capBn']) {
    assert.equal(readField(f, '1.500', m), 1500, m);
    assert.equal(readField(f, '1,5', m), 1.5, m);
    assert.equal(readField(f, '-1.500', m), -1500, m);
    assert.equal(readField(f, '-2,5', m), -2.5, m);
    assert.equal(readField(f, '', m), null, m);
    assert.ok(Number.isNaN(readField(f, '1.50', m)), m);
  }
  assert.equal(readField(f, '1.500', 'roe'), 1.5);
  assert.equal(readField(f, '-1.5', 'pe'), -1.5);
});

test('renderTable: zero rows shows one message row (only when emptyText is given)', () => {
  fakeDom();
  const table = { tHead: document.createElement('thead'), tBodies: [document.createElement('tbody')] };
  renderTable(table, [], { key: 'rs', dir: 'desc' }, 'MA50', () => {}, () => {}, [], 'Không có mã nào khớp — thử nới điều kiện.');
  const rows = table.tBodies[0].children[0].children;
  assert.equal(rows.length, 1);
  assert.equal(rows[0].children[0].children[0].children[0].text, 'Không có mã nào khớp — thử nới điều kiện.'); // 4d: the text sits in a div.empty-in so it stays on screen when the table scrolls sideways
  assert.ok(Number(rows[0].children[0].attrs.colspan) >= 9);
  renderTable(table, [], { key: 'rs', dir: 'desc' }, 'MA50', () => {}, () => {}, []);
  assert.equal(table.tBodies[0].children[0].children.length, 0);
});

test('renderTable: reuses tHead tr/th/button when columns are unchanged and only updates aria-sort', () => {
  fakeDom();
  const table = { tHead: document.createElement('thead'), tBodies: [document.createElement('tbody')] };
  const base = { ex: 'HOSE', price: 1, chgPct: 0, rsi: 50, maPct: 0, rs: 80, tb20Bn: 5 };
  const rows = [{ ...base, t: 'AAA' }];
  renderTable(table, rows, { key: 'rs', dir: 'desc' }, 'MA50', () => {}, () => {}, []);
  const tr1 = table.tHead.children[0];
  const ths1 = tr1.children.slice();
  const btns1 = ths1.map((th) => th.children[0]);
  const rsIdx = ths1.findIndex((th) => th.children[0].attrs['data-sort'] === 'rs');
  const priceIdx = ths1.findIndex((th) => th.children[0].attrs['data-sort'] === 'price');
  assert.equal(ths1[rsIdx].attrs['aria-sort'], 'descending');
  assert.equal(ths1[priceIdx].attrs['aria-sort'], 'none');

  renderTable(table, rows, { key: 'price', dir: 'asc' }, 'MA50', () => {}, () => {}, []);
  const tr2 = table.tHead.children[0];
  assert.equal(tr2, tr1);
  assert.equal(tr2.children.length, ths1.length);
  for (let i = 0; i < ths1.length; i++) {
    assert.equal(tr2.children[i], ths1[i]);
    assert.equal(tr2.children[i].children[0], btns1[i]);
  }
  assert.equal(ths1[rsIdx].attrs['aria-sort'], 'none');
  assert.equal(ths1[priceIdx].attrs['aria-sort'], 'ascending');

  // Changing column label (e.g. maLabel) rebuilds the header.
  renderTable(table, rows, { key: 'price', dir: 'asc' }, 'MA20', () => {}, () => {}, []);
  assert.notEqual(table.tHead.children[0], tr1);
});

const textOfNode = (n) => (n?.text ?? '') + (n?.children ?? []).map(textOfNode).join('|');
const findNodes = (n, pred) => (pred(n) ? [n] : []).concat((n?.children ?? []).flatMap((c) => findNodes(c, pred)));

test('renderDetail gatekeeper: keeps sticky top, sparkline 60, checks, flags, 3 scores, notes and omits fund/own/div tables', () => {
  fakeDom();
  globalThis.document.createElementNS = (_ns, tag) => Object.assign(new globalThis.Node(), { tag, children: [], attrs: {}, className: '', text: '' });
  const el = document.createElement('div');
  let opened = 0;
  const spark = Array.from({ length: 80 }, (_, i) => 100 + i * 0.2);
  renderDetail(el, {
    t: 'FPT', ex: 'HOSE', name: 'FPT Corp', ind: 'CNTT',
    close: 115.8, chgPct: 2.3, rsi: 61.4, spark,
    ma: { 20: 110, 50: 105, 150: 95, 200: 90 }, hi52: 120, lo52: 80, bars: 250,
    checks: [{ text: 'Giá trên MA50', state: 'pass' }, { text: 'P/E ≤ 20', state: 'fail' }],
    flags: [{ id: 'peak', label: 'Lãi ở đỉnh', text: 'Gấp 2 lần bình quân 5 năm' }],
    scores: {
      valuation: { score: 6.2, label: 'Khá' },
      quality: { score: 8.1, label: 'Tốt' },
      technical: { score: 7.4, label: 'Khá' },
    },
    notes: ['Xu hướng tăng rõ ràng'],
    fund: { f: { pe: 12, roe: 25, stateOwn: 5.67, divByYear: { 2025: { cash: 20, stock: 0 } } }, mc: 100e12, year: 2026 },
    actions: [['Mở trang phân tích', () => { opened++; }], ['☆ Theo dõi', () => {}]],
    step: { name: 'Kết quả lọc', pos: 1, total: 3, prev: null, next: 'VNM', go: () => {} },
  }, () => {});

  const text = textOfNode(el);
  // Sticky top kept
  assert.equal(findNodes(el, (n) => n.className === 'dtop').length, 1);
  assert.equal(findNodes(el, (n) => n.className === 'steps').length, 1);
  assert.match(text, /Mở trang phân tích/);
  assert.match(text, /Theo dõi/);

  // (1) Price + 60-session sparkline + chgPct + RSI(14)
  assert.equal(findNodes(el, (n) => n.tag === 'svg' && String(n.attrs?.class ?? '').includes('spark')).length, 1);
  assert.match(text, /116/);
  assert.match(text, /\+2,3%/);
  assert.match(text, /RSI\(14\) 61,4/);

  // (2) Checks
  assert.equal(findNodes(el, (n) => n.className === 'checks').length, 1);
  assert.match(text, /Giá trên MA50/);
  assert.match(text, /P\/E ≤ 20/);

  // (3) Risk flags + 3 summary scores
  assert.equal(findNodes(el, (n) => n.className === 'dflags').length, 1);
  assert.match(text, /Lãi ở đỉnh/);
  assert.equal(findNodes(el, (n) => n.className === 'dscores').length, 1);
  assert.match(text, /Định giá.*6,2/);
  assert.match(text, /Chất lượng.*8,1/);
  assert.match(text, /Kỹ thuật.*7,4/);

  // (4) Short notes + lightweight full-analysis button
  assert.match(text, /Xu hướng tăng rõ ràng/);
  const moreBtns = findNodes(el, (n) => String(n.className).includes('dmore'));
  assert.equal(moreBtns.length, 1);

  // Heavy tables MUST be omitted from the quick sheet
  assert.ok(!/Chỉ số cơ bản/.test(text));
  assert.ok(!/Cổ tức theo năm/.test(text));
  assert.ok(!/Nhà nước \(ước tính\)/.test(text));
  assert.equal(findNodes(el, (n) => n.tag === 'table').length, 0);
  assert.equal(findNodes(el, (n) => String(n.className).includes('kv fund')).length, 0);
});

test('renderDetail gatekeeper: handles missing spark/flags/scores/notes cleanly', () => {
  fakeDom();
  const el = document.createElement('div');
  renderDetail(el, {
    t: 'AAA', ex: 'HNX', close: 10, ma: {}, rsi: null, hi52: 12, lo52: 8, bars: 20, checks: [],
  }, () => {});
  const text = textOfNode(el);
  assert.match(text, /AAA · HNX/);
  assert.match(text, /Chưa bật điều kiện nào\./);
  assert.equal(findNodes(el, (n) => n.className === 'dflags').length, 0);
  assert.equal(findNodes(el, (n) => n.className === 'dscores').length, 0);
  assert.equal(findNodes(el, (n) => n.tag === 'svg').length, 0);
});


