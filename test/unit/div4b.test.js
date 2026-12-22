// Dot 4b phan F: co tuc theo tung nam tai chinh (divByYear), metric cashDivYears / stockDivYears, bang chi tiet.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { toSeries } from '../../src/data/parse.js';
import { computeFund, closedDivYear } from '../../src/shared/fund.js';
import {
  PRESETS, FUND_METRICS, FUND_GROUPS, FUND_HIDDEN, FUND_N, fundDefaults, clampN, validateCondition, withDefaults, newCondition,
} from '../../src/screener/model.js';
import { evalCondition, screen } from '../../src/screener/evaluate.js';
import {
  FUND_INFO, editorFields, describeCondition, condLabel, condColumns, rowNote, addTypeGroups, renderDetail, divYearRows,
} from '../../src/ui/view.js';
import { parseState, serializeState } from '../../src/ui/persist.js';

const FPT = toSeries(JSON.parse(readFileSync(new URL('../fixtures/candles-FPT-D.json', import.meta.url), 'utf8')));
const SESSION = '2026-12-16';
const fc = (metric, o = {}) => ({ id: 'x', on: true, type: 'fund', metric, min: 10, max: null, n: 3, ...o });
const st = (f) => ({ t: 'X', ex: 'HOSE', d: FPT, w: null, m: null, f });
const ev = (c, f, ctx = { session: SESSION }) => evalCondition(c, st(f), ctx, { withValue: true });
const row = (cashYear, issueMethod, pct, exerciseDate = '01/12/25') => ({ cashYear, issueMethod, cashDividendPercentage: pct, exerciseDate });

// FPT that: 2025 = 10% (01/12/25) + 10% (28/05/26) tien mat; 2023 co phieu 15%; 2022 tien mat 20% + co phieu 20%.
const FPT_DIV = { listDividendPaymentHis: [
  row(2025, 'cash', 0.1, '01/12/25'), row(2025, 'cash', 0.1, '28/05/26'),
  row(2023, 'share', 0.15, '05/07/23'),
  row(2022, 'cash', 0.2, '10/06/22'), row(2022, 'share', 0.2, '10/06/22'),
] };

// ---------- computeFund: divByYear ----------
test('divByYear: FPT that (2025 cash 20, 2023 stock 15, 2022 cash 20 + stock 20)', () => {
  const f = computeFund({ ratio: {}, div: FPT_DIV }, 1);
  assert.deepEqual(f.divByYear, { 2025: { cash: 20, stock: 0 }, 2023: { cash: 0, stock: 15 }, 2022: { cash: 20, stock: 20 } });
});

test('divByYear: dong thieu/sai cashYear bi bo; stock va share deu la co phieu; phuong thuc la bo qua', () => {
  const f = computeFund({ ratio: {}, div: { listDividendPaymentHis: [
    { issueMethod: 'cash', cashDividendPercentage: 0.5 }, row(null, 'cash', 0.5), row('abc', 'cash', 0.5), row(NaN, 'cash', 0.5), row(2024.5, 'cash', 0.5),
    row(2024, 'stock', 0.1), row(2024, 'share', 0.05), row('2024', 'cash', 0.07), row(2024, 'other', 0.9), row(2024, 'cash', 'x'), row(2024, 'cash', null),
  ] } }, 1);
  assert.deepEqual(f.divByYear, { 2024: { cash: 7, stock: 15 } });
});

test('divByYear: chi 7 nam gan nhat; nam truoc khi niem yet giu nguyen; null khi khong co du lieu, {} khi danh sach rong', () => {
  const list = [2017, 2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025].map((y) => row(y, 'cash', 0.1, '31/12/18'));
  const f = computeFund({ ratio: {}, div: { listDividendPaymentHis: list } }, 1);
  assert.deepEqual(Object.keys(f.divByYear).map(Number), [2019, 2020, 2021, 2022, 2023, 2024, 2025]);
  for (const d of [undefined, null, 'x']) assert.equal(computeFund({ ratio: {}, div: d }, 1).divByYear, null);
  assert.deepEqual(computeFund({ ratio: {}, div: { listDividendPaymentHis: [] } }, 1).divByYear, {});
  assert.deepEqual(computeFund({ ratio: {}, div: [] }, 1).divByYear, {});
});

test('divByYear them vao: div / divShare giu nguyen nhu cu', () => {
  const f = computeFund({ ratio: {}, div: FPT_DIV }, 1);
  assert.deepEqual(f.div, [{ date: '2025-12-01', pct: 0.1 }, { date: '2026-05-28', pct: 0.1 }, { date: '2022-06-10', pct: 0.2 }]);
  assert.deepEqual(f.divShare, [{ date: '2023-07-05', pct: 0.15 }, { date: '2022-06-10', pct: 0.2 }]);
});

// ---------- model ----------
test('model: cashDivYears / stockDivYears: nhom Co tuc, n 1-5 mac dinh 3, min 10 / 5; stockDiv3y an khoi danh sach nhom nhung van hop le', () => {
  assert.deepEqual(FUND_GROUPS.find((g) => g.label === 'Cổ tức').metrics, ['divYield', 'cashDivYears', 'stockDivYears']);
  assert.deepEqual(FUND_HIDDEN, ['stockDiv3y']);
  assert.ok(FUND_METRICS.includes('stockDiv3y'));
  assert.deepEqual(FUND_GROUPS.flatMap((g) => g.metrics).concat(FUND_HIDDEN).sort(), [...FUND_METRICS].sort());
  assert.deepEqual(fundDefaults('cashDivYears'), { min: 10, max: null, n: 3 });
  assert.deepEqual(fundDefaults('stockDivYears'), { min: 5, max: null, n: 3 });
  assert.deepEqual(fundDefaults('stockDiv3y'), { min: 10, max: null }); // cu: khong co n
  assert.equal(clampN('cashDivYears', 99), 5);
  assert.equal(clampN('cashDivYears', 0), 1);
  assert.equal(clampN('stockDivYears', undefined), 3);
  assert.equal(validateCondition(fc('cashDivYears')), null);
  assert.ok(validateCondition(fc('cashDivYears', { n: NaN })));
  assert.equal(withDefaults(fc('stockDivYears', { n: 9 })).n, 5);
  const c = newCondition('fund', { metric: 'cashDivYears' });
  assert.deepEqual([c.min, c.max, c.n], [10, null, 3]);
});

// ---------- evaluate ----------
const DBY = { 2026: { cash: 50, stock: 50 }, 2025: { cash: 20, stock: 0 }, 2024: { cash: 10, stock: 5 }, 2023: { cash: 12, stock: 0 }, 2022: { cash: 20, stock: 20 } };

test('evaluate cashDivYears: n=3 dat khi moi nam Y-1..Y-3 trong [min, max]; Y (nam hien tai) khong tinh', () => {
  const r = ev(fc('cashDivYears', { n: 3, min: 10 }), { divByYear: DBY });
  assert.deepEqual([r.pass, r.missing, r.value], [true, false, 10]);
  assert.equal(ev(fc('cashDivYears', { n: 3, min: 11 }), { divByYear: DBY }).pass, false);
  assert.equal(ev(fc('cashDivYears', { n: 1, min: 20 }), { divByYear: DBY }).pass, true);
  assert.equal(ev(fc('cashDivYears', { n: 1, min: 20 }), { divByYear: { 2026: { cash: 99, stock: 0 }, 2025: { cash: 5, stock: 0 } } }).pass, false);
  assert.equal(ev(fc('cashDivYears', { n: 3, min: 10, max: 15 }), { divByYear: DBY }).pass, false); // 2025 = 20 > 15
  assert.equal(ev(fc('cashDivYears', { n: 5, min: 0 }), { divByYear: DBY }).value, 0); // 2021: khong chia -> 0
});

test('evaluate cashDivYears: nam khong chia = 0 -> khong dat voi min 10; min 0 thi dat; null chi khi khong co du lieu', () => {
  const gap = { 2025: { cash: 20, stock: 0 }, 2023: { cash: 12, stock: 0 } }; // thieu 2024
  const r = ev(fc('cashDivYears', { n: 3, min: 10 }), { divByYear: gap });
  assert.deepEqual([r.pass, r.missing, r.value], [false, false, 0]);
  assert.equal(ev(fc('cashDivYears', { n: 3, min: 0 }), { divByYear: gap }).pass, true);
  assert.equal(ev(fc('cashDivYears', { n: 3, min: 10 }), { divByYear: {} }).missing, false); // co du lieu, khong tra co tuc
  for (const f of [{ divByYear: null }, {}, undefined]) assert.equal(ev(fc('cashDivYears'), f).missing, true);
  assert.equal(ev(fc('cashDivYears'), { divByYear: DBY }, {}).missing, true); // khong biet phien -> khong biet nam
  assert.equal(ev(fc('cashDivYears'), { divByYear: DBY }, { session: 'x' }).missing, true);
});

test('closedDivYear: tu 1/7 tinh nam ngoai, truoc 1/7 lui them mot nam', () => {
  assert.deepEqual(['2026-12-31', '2027-01-04', '2027-06-30', '2027-07-01'].map(closedDivYear), [2025, 2025, 2025, 2026]);
  for (const s of [null, undefined, '', 'x', '2027']) assert.equal(closedDivYear(s), null);
});

test('cashDivYears: sang nam moi khong rot het ma vi nam ngoai chua chia', () => {
  const by = { 2025: { cash: 20, stock: 0 }, 2024: { cash: 10, stock: 0 }, 2023: { cash: 12, stock: 0 } }; // chua co dong nao cho 2026
  const at = (session) => ev(fc('cashDivYears', { n: 3, min: 10 }), { divByYear: by }, { session });
  assert.equal(at('2026-12-31').pass, true);
  assert.deepEqual([at('2027-01-04').pass, at('2027-01-04').value], [true, 10]);
  assert.deepEqual([at('2027-07-01').pass, at('2027-07-01').value], [false, 0]); // het thoi gian cho: 2026 khong chia
});

test('evaluate stockDivYears: n=3 min 5', () => {
  assert.equal(ev(fc('stockDivYears', { n: 3, min: 5 }), { divByYear: DBY }).pass, false); // 2025 = 0
  const ok = { 2025: { cash: 0, stock: 6 }, 2024: { cash: 0, stock: 5 }, 2023: { cash: 0, stock: 15 } };
  const r = ev(fc('stockDivYears', { n: 3, min: 5 }), { divByYear: ok });
  assert.deepEqual([r.pass, r.value], [true, 5]);
  assert.equal(ev(fc('stockDivYears', { n: 2, min: 5 }), { divByYear: DBY }).pass, false);
});

test('evaluate: ket hop tien mat + co phieu (bat ca hai dieu kien); cot ket qua la gia tri thap nhat', () => {
  const both = { 2025: { cash: 10, stock: 5 }, 2024: { cash: 12, stock: 8 }, 2023: { cash: 20, stock: 5 } };
  const mk = (t, dby) => ({ ...st({ divByYear: dby }), t, mc: 1e12, avgrs: 60 });
  const ds = { stocks: [mk('AAA', both), mk('BBB', { ...both, 2024: { cash: 12, stock: 0 } }), mk('CCC', null)], market: null, session: { date: SESSION } };
  const conds = [fc('cashDivYears', { id: 'c1', min: 10 }), fc('stockDivYears', { id: 'c2', min: 5 })];
  const r = screen(ds, conds, { exchanges: ['HOSE'], minValueBn: 0 });
  assert.deepEqual(r.rows.map((x) => x.t), ['AAA']);
  assert.equal(r.rows[0].cv.c1, 10);
  assert.equal(r.rows[0].cv.c2, 5);
  assert.equal(r.missing, 1);
  assert.equal(r.rows[0].key.label, 'cashDivYears');
});

test('stockDiv3y cu: van tinh y het, gom ca khi f co them divByYear', () => {
  const f = { divShare: [{ date: '2026-03-01', pct: 0.1 }, { date: '2020-01-01', pct: 0.5 }], divByYear: DBY };
  const c = { id: 'x', on: true, type: 'fund', metric: 'stockDiv3y', min: 10, max: null };
  const r = ev(c, f);
  assert.deepEqual([r.pass, r.value], [true, 10]);
  assert.equal(validateCondition(c), null);
  assert.equal(ev({ ...c, min: 10.5 }, f).pass, false);
});

test('persist: n cua cashDivYears di qua luu/khoi phuc', () => {
  const conds = [fc('cashDivYears', { id: 'a', n: 4 }), fc('stockDivYears', { id: 'b', n: 2, min: 5 })];
  const base = { exchanges: ['HOSE'], minValueBn: 1 };
  const back = parseState(JSON.parse(JSON.stringify(serializeState({ base, conditions: conds }))));
  assert.deepEqual(back.conditions, conds);
});

test('compat: PRESETS cho cung ket qua khi f co them divByYear', () => {
  const F = { pe: 8.9, pb: 2, roe: 26.2, growth5y: 18, de: 0.9, ebitInt: 9, evEbitda: 6, roa: 10, epsGrowth: 20, debtEq: 0.5, grossMargin: 30, netMargin: 12,
    cfo: 500, fcf: 300, cfoProfit: 1.2, netProfit: 400, div: [{ date: '2026-03-01', pct: 0.1 }], divShare: [{ date: '2026-03-01', pct: 0.1 }] };
  const mk = (f) => ({ session: SESSION, stocks: [{ t: 'A', ex: 'HOSE', avgrs: 80, d: FPT, w: FPT, m: FPT, f, mc: 77e12 }, { t: 'B', ex: 'HNX', avgrs: 30, d: FPT, w: FPT, m: FPT, f: { ...f, roe: 5 }, mc: 1e12 }] });
  for (const p of PRESETS) {
    const base = { exchanges: ['HOSE', 'HNX', 'UPCOM'], minValueBn: 0 };
    assert.deepEqual(screen(mk({ ...F, divByYear: DBY }), p.conditions, base), screen(mk(F), p.conditions, base), p.id);
  }
});

// ---------- view ----------
test('view: nhan, don vi, mo ta, cot, ghi chu, editor co o n', () => {
  assert.equal(FUND_INFO.cashDivYears.label, 'Cổ tức tiền mặt mỗi năm, n năm gần nhất (% mệnh giá)');
  assert.equal(FUND_INFO.stockDivYears.label, 'Cổ tức cổ phiếu mỗi năm, n năm gần nhất (%)');
  const c = fc('cashDivYears', { n: 3, min: 10 });
  assert.equal(describeCondition(c), 'Cổ tức tiền mặt mỗi năm 3 năm gần nhất ≥ 10%');
  assert.match(condLabel(c), /thấp nhất 3 năm/);
  assert.match(rowNote(c), /thấp nhất trong n năm/);
  assert.match(rowNote(c), /không tính năm hiện tại/);
  const f = editorFields(c);
  assert.equal(f.find((x) => x.key === 'n').aria, 'Số năm');
  assert.equal(condColumns([c]).length, 1);
});

test('view: danh sach them khong con stockDiv3y; hang cu van co stockDiv3y de sua', () => {
  const items = addTypeGroups().flatMap((g) => g.items.map((i) => i[0]));
  assert.ok(items.includes('fund:cashDivYears') && items.includes('fund:stockDivYears') && items.includes('fund:divYield'));
  assert.ok(!items.includes('fund:stockDiv3y'));
  const metricField = (cond) => editorFields(cond).find((x) => x.key === 'metric');
  const old = metricField({ id: 'o', on: true, type: 'fund', metric: 'stockDiv3y', min: 10, max: null });
  assert.ok(old.sel.some(([m]) => m === 'stockDiv3y'));
  assert.ok(old.groups.find((g) => g.label === 'Cổ tức').items.some(([m]) => m === 'stockDiv3y'));
  const neu = metricField(fc('cashDivYears'));
  assert.ok(!neu.sel.some(([m]) => m === 'stockDiv3y'));
  assert.ok(!neu.groups.flatMap((g) => g.items).some(([m]) => m === 'stockDiv3y'));
  assert.equal(FUND_INFO.stockDiv3y.label, 'Cổ tức cổ phiếu 3 năm');
});

test('divYearRows: 5 nam gan nhat tinh ca nam hien tai (dang chia), 0 khi khong co dong, dau gach khi khong co du lieu', () => {
  const rows = divYearRows({ divByYear: DBY }, 2026);
  assert.deepEqual(rows.map((r) => r.label), ['2026 (đang chia)', '2025', '2024', '2023', '2022']);
  assert.deepEqual(rows.map((r) => [r.cash, r.stock]), [['50', '50'], ['20', '0'], ['10', '5'], ['12', '0'], ['20', '20']]);
  assert.deepEqual(divYearRows({ divByYear: DBY }, 2027, 2025).map((r) => r.label), ['2027 (đang chia)', '2026 (đang chia)', '2025', '2024', '2023']);
  assert.deepEqual(divYearRows({ divByYear: {} }, 2026).map((r) => [r.cash, r.stock]), Array(5).fill(['0', '0']));
  for (const f of [{ divByYear: null }, {}, undefined]) assert.deepEqual(divYearRows(f, 2026).map((r) => [r.cash, r.stock]), Array(5).fill(['—', '—']));
  assert.equal(divYearRows({ divByYear: DBY }, null), null);
  assert.equal(divYearRows({ divByYear: { 2026: { cash: 12.5, stock: 0 } } }, 2026)[0].cash, '12,5');
});

function fakeDom() {
  class N { constructor() { this.children = []; this.attrs = {}; this.className = ''; this.text = ''; this.hidden = false; this.tag = ''; }
    setAttribute(k, v) { this.attrs[k] = v; }
    addEventListener() {}
    append(...k) { for (const x of k) this.children.push(x); }
    replaceChildren(...k) { this.children = k; } }
  class T extends N { constructor(t) { super(); this.text = t; } }
  globalThis.Node = N;
  globalThis.document = { createElement: (tag) => Object.assign(new N(), { tag }), createTextNode: (t) => new T(t), createDocumentFragment: () => new N() };
}
const textOf = (n) => (n.text ?? '') + n.children.map(textOf).join('|');
const find = (n, tag) => (n.tag === tag ? [n] : []).concat(n.children.flatMap((c) => find(c, tag)));
const detail = (f, year = 2026) => ({ t: 'FPT', ex: 'HOSE', close: 100, ma: {}, rsi: 50, hi52: 1, lo52: 1, bars: 250, checks: [], fund: { f, mc: 1e12, year } });

test('chi tiet: bang "Co tuc theo nam" (table that, 5 nam, 2 cot), khong con dong "CT co phieu 3 nam %"', () => {
  fakeDom();
  const el = document.createElement('div');
  renderDetail(el, detail({ divByYear: DBY, stockDiv3y: 10 }), () => {});
  const t = textOf(el);
  assert.match(t, /Cổ tức theo năm/);
  assert.ok(!/CT cổ phiếu 3 năm/.test(t));
  const [table] = find(el, 'table');
  assert.ok(table);
  assert.equal(find(table, 'tr').length, 6); // 1 tieu de + 5 nam
  assert.match(textOf(table), /2026 \(đang chia\)/);
  assert.match(textOf(table), /Tiền mặt %/);
  assert.match(textOf(table), /Cổ phiếu %/);
  assert.match(t, /Theo năm tài chính được chia, % mệnh giá 10\.000đ/);
});

test('chi tiet: khong biet phien -> khong ve bang nam; du lieu cu khong co divByYear -> dau gach', () => {
  fakeDom();
  const el = document.createElement('div');
  renderDetail(el, detail({ divByYear: DBY }, null), () => {});
  assert.equal(find(el, 'table').length, 0);
  renderDetail(el, detail({}), () => {});
  assert.match(textOf(find(el, 'table')[0]), /—/);
});
