// Dot 4b phan E: so huu nha nuoc (uoc tinh) trong FundRecord, metric stateOwn, trang chi tiet.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { toSeries } from '../../src/data/parse.js';
import { computeFund } from '../../src/shared/fund.js';
import {
  PRESETS, FUND_METRICS, FUND_GROUPS, FUND_N, fundDefaults, validateCondition, newCondition,
} from '../../src/screener/model.js';
import { evalCondition, screen } from '../../src/screener/evaluate.js';
import { FUND_INFO, editorFields, describeCondition, condColumns, addTypeGroups, renderDetail, ownershipRows } from '../../src/ui/view.js';
import { parseState, serializeState } from '../../src/ui/persist.js';

const FPT = toSeries(JSON.parse(readFileSync(new URL('../fixtures/candles-FPT-D.json', import.meta.url), 'utf8')));
const fc = (metric, o = {}) => ({ id: 'x', on: true, type: 'fund', metric, min: null, max: null, ...o });
const st = (f) => ({ t: 'X', ex: 'HOSE', d: FPT, w: null, m: null, f });
const ev = (c, f) => evalCondition(c, st(f), {}, { withValue: true });

const HOLDERS = { listShareHolder: [
  { no: 1, ticker: 'SCIC', name: 'Tổng Công ty Đầu Tư Và Kinh Doanh Vốn Nhà Nước - Công ty TNHH', ownPercent: 0.0567 },
  { no: 2, ticker: 'FPT', name: 'Trương Gia Bình', ownPercent: 0.0602 },
  { no: 3, ticker: 'FPT', name: 'Khác', ownPercent: 0.8 },
] };

test('computeFund: stateOwn + stateHolders tu holders (payload hoac mang)', () => {
  const f = computeFund({ ratio: { ticker: 'FPT' }, holders: HOLDERS }, 1);
  assert.equal(f.stateOwn, 5.67);
  assert.deepEqual(f.stateHolders, [{ name: 'Tổng Công ty Đầu Tư Và Kinh Doanh Vốn Nhà Nước - Công ty TNHH', pct: 5.67 }]);
  assert.deepEqual(computeFund({ ratio: {}, holders: HOLDERS.listShareHolder }, 1).stateOwn, 5.67);
});

test('computeFund: khong co du lieu -> null; co du lieu khong ai khop -> 0 va mang rong', () => {
  for (const holders of [undefined, null, {}, [], { listShareHolder: [] }, { listShareHolder: [{ name: 'Khác', ownPercent: 1 }] }]) {
    const f = computeFund({ ratio: {}, holders }, 1);
    assert.equal(f.stateOwn, null);
    assert.equal(f.stateHolders, null);
  }
  const f = computeFund({ ratio: {}, holders: { listShareHolder: [{ ticker: 'NAWA', name: 'Nan Yang', ownPercent: 0.2 }] } }, 1);
  assert.equal(f.stateOwn, 0);
  assert.deepEqual(f.stateHolders, []);
});

test('computeFund: toi da 5 co dong nha nuoc, lon nhat truoc; ten cat 100 ky tu', () => {
  const list = Array.from({ length: 7 }, (_, i) => ({ ticker: 'SCIC', name: `Bộ Tài chính ${i}${'x'.repeat(i === 6 ? 200 : 0)}`, ownPercent: (i + 1) / 100 }));
  const f = computeFund({ ratio: {}, holders: { listShareHolder: list } }, 1);
  assert.equal(f.stateHolders.length, 5);
  assert.deepEqual(f.stateHolders.map((h) => h.pct), [7, 6, 5, 4, 3]);
  assert.ok(f.stateHolders.every((h) => h.name.length <= 100));
  assert.equal(f.stateOwn, 28);
});

test('model: stateOwn trong nhom "Sở hữu", mac dinh max 50, khong co n', () => {
  assert.ok(FUND_METRICS.includes('stateOwn'));
  const g = FUND_GROUPS.find((x) => x.label === 'Sở hữu');
  assert.deepEqual(g.metrics, ['stateOwn', 'orgOwn']);
  assert.deepEqual(fundDefaults('stateOwn'), { min: null, max: 50 });
  assert.equal(FUND_N.stateOwn, undefined);
  const c = newCondition('fund', { metric: 'stateOwn' });
  assert.deepEqual([c.min, c.max, 'n' in c], [null, 50, false]);
  assert.equal(validateCondition(c), null);
  assert.ok(validateCondition({ ...c, min: 60 }));
});

test('evaluate: stateOwn max 0 -> chi ma khong co co dong nha nuoc; null -> thieu du lieu', () => {
  const c = fc('stateOwn', { max: 0 });
  assert.deepEqual([ev(c, { stateOwn: 0 }).pass, ev(c, { stateOwn: 0 }).missing], [true, false]);
  assert.equal(ev(c, { stateOwn: 5.67 }).pass, false);
  assert.equal(ev(c, { stateOwn: 5.67 }).value, 5.67);
  assert.equal(ev(c, { stateOwn: null }).missing, true);
  assert.equal(ev(c, {}).missing, true);
  assert.equal(ev(c, undefined).missing, true);
  const lo = fc('stateOwn', { min: 50 });
  assert.equal(ev(lo, { stateOwn: 95.76 }).pass, true);
  assert.equal(ev(lo, { stateOwn: 49.99 }).pass, false);
  // screen(): dem vao missing, cot ket qua
  const ds = { stocks: [{ ...st({ stateOwn: 0 }), t: 'AAA', mc: 1e12, avgrs: 60 }, { ...st({ stateOwn: 30 }), t: 'BBB', mc: 1e12 }, { ...st({}), t: 'CCC', mc: 1e12 }], market: null, session: { date: '2026-12-16' } };
  const r = screen(ds, [c], { exchanges: ['HOSE'], minValueBn: 0 });
  assert.deepEqual(r.rows.map((x) => x.t), ['AAA']);
  assert.equal(r.rows[0].key.label, 'stateOwn');
  assert.equal(r.missing, 1);
});

test('persist: dieu kien stateOwn di qua luu/khoi phuc nguyen ven', () => {
  const conds = [fc('stateOwn', { id: 'a', max: 0 })];
  const base = { exchanges: ['HOSE'], minValueBn: 1 };
  const back = parseState(JSON.parse(JSON.stringify(serializeState({ base, conditions: conds }))));
  assert.deepEqual(back.conditions, conds);
});

test('compat: PRESETS khong dung stateOwn va cho cung ket qua khi f co them stateOwn/stateHolders', () => {
  for (const p of PRESETS) assert.ok(!p.conditions.some((c) => c.metric === 'stateOwn'), p.id);
  const F = { pe: 8.9, pb: 2, roe: 26.2, growth5y: 18, de: 0.9, ebitInt: 9, evEbitda: 6, roa: 10, epsGrowth: 20, debtEq: 0.5, grossMargin: 30, netMargin: 12,
    cfo: 500, fcf: 300, cfoProfit: 1.2, netProfit: 400, div: [], divShare: [] };
  const mk = (f) => ({ session: '2026-12-18', stocks: [{ t: 'A', ex: 'HOSE', avgrs: 80, d: FPT, w: FPT, m: FPT, f, mc: 77e12 }, { t: 'B', ex: 'HNX', avgrs: 30, d: FPT, w: FPT, m: FPT, f: { ...f, roe: 5 }, mc: 1e12 }] });
  for (const p of PRESETS) {
    const base = { exchanges: ['HOSE', 'HNX', 'UPCOM'], minValueBn: 0 };
    assert.deepEqual(screen(mk({ ...F, stateOwn: 80, stateHolders: [{ name: 'x', pct: 80 }] }), p.conditions, base), screen(mk(F), p.conditions, base), p.id);
  }
});

test('view: nhan, don vi, mo ta, cot, trong danh sach them', () => {
  assert.equal(FUND_INFO.stateOwn.label, 'Sở hữu nhà nước (ước tính, %)');
  assert.equal(FUND_INFO.stateOwn.unit, '%');
  const c = fc('stateOwn', { max: 0 });
  assert.equal(editorFields(c).some((f) => f.key === 'n'), false);
  assert.match(describeCondition(c), /Sở hữu nhà nước/);
  assert.equal(condColumns([c]).length, 1);
  const group = addTypeGroups().find((g) => g.label === 'Cơ bản · Sở hữu');
  assert.deepEqual(group.items[0], ['fund:stateOwn', 'Sở hữu nhà nước (ước tính, %)']);
  assert.equal(group.items.length, 2);
  assert.equal(group.items[1][0], 'fund:orgOwn');
});

// ---- trang chi tiet ----
function fakeDom() {
  class N { constructor() { this.children = []; this.attrs = {}; this.className = ''; this.text = ''; this.hidden = false; }
    setAttribute(k, v) { this.attrs[k] = v; }
    addEventListener() {}
    append(...k) { for (const x of k) this.children.push(x); }
    replaceChildren(...k) { this.children = k; } }
  class T extends N { constructor(t) { super(); this.text = t; } }
  globalThis.Node = N;
  globalThis.document = { createElement: (tag) => Object.assign(new N(), { tag }), createTextNode: (t) => new T(t), createDocumentFragment: () => new N() };
}
const textOf = (n) => (n.text ?? '') + n.children.map(textOf).join('|');
const detail = (f) => ({ t: 'FPT', ex: 'HOSE', close: 100, ma: {}, rsi: 50, hi52: 1, lo52: 1, bars: 250, checks: [], fund: { f, mc: 1e12 } });

test('ownershipRows: "Nha nuoc (uoc tinh): X%", danh sach co dong va ghi chu nguyen van; renderDetail khong ve khoi so huu', () => {
  const o = ownershipRows({ stateOwn: 5.67, stateHolders: [{ name: 'SCIC <b>x</b>', pct: 5.67 }] });
  assert.equal(o.total, '5,67%');
  assert.deepEqual(o.holders, ['SCIC <b>x</b> — 5,67%']);
  assert.match(o.note, /Ước tính theo tên cổ đông lớn TCBS công bố/);
  fakeDom();
  const el = document.createElement('div');
  renderDetail(el, detail({ stateOwn: 5.67, stateHolders: [{ name: 'SCIC <b>x</b>', pct: 5.67 }] }), () => {});
  assert.ok(!/Nhà nước \(ước tính\)/.test(textOf(el)));
});

test('ownershipRows: 0% khong co danh sach; thieu du lieu -> dau gach; van co ghi chu', () => {
  const z = ownershipRows({ stateOwn: 0, stateHolders: [] });
  assert.equal(z.total, '0%');
  assert.deepEqual(z.holders, []);
  const m = ownershipRows({});
  assert.equal(m.total, '—');
  assert.match(m.note, /Ước tính theo tên cổ đông lớn TCBS công bố/);
});

test('computeFund: orgOwn + orgHolders tu holders, bao gom nha nuoc, toi da 8 (khong tinh ca nhan trung ma)', () => {
  const f = computeFund({ ratio: { ticker: 'FPT' }, holders: HOLDERS }, 1);
  assert.equal(f.orgOwn, 5.67); // chi SCIC; Truong Gia Binh co ticker FPT trung ma dang xem -> ca nhan
  assert.equal(f.orgHolders.length, 1);
  assert.equal(f.orgHolders[0].pct, 5.67);

  const many = Array.from({ length: 10 }, (_, i) => ({ ticker: '', name: `Quỹ Đầu tư ${i}${'z'.repeat(i === 9 ? 150 : 0)}`, ownPercent: (i + 1) / 100 }));
  const fm = computeFund({ ratio: {}, holders: { listShareHolder: many } }, 1);
  assert.equal(fm.orgHolders.length, 8);
  assert.deepEqual(fm.orgHolders.map((h) => h.pct), [10, 9, 8, 7, 6, 5, 4, 3]);
  assert.ok(fm.orgHolders.every((h) => h.name.length <= 100));
  assert.equal(fm.orgOwn, 55);
});

test('computeFund: khong co du lieu -> orgOwn/orgHolders null', () => {
  for (const holders of [undefined, null, {}, [], { listShareHolder: [] }, { listShareHolder: [{ name: 'Khác', ownPercent: 1 }] }]) {
    const f = computeFund({ ratio: {}, holders }, 1);
    assert.equal(f.orgOwn, null);
    assert.equal(f.orgHolders, null);
  }
});

test('ownershipRows: hien "To chuc (uoc tinh)" va danh sach to chuc nguyen van', () => {
  const f = {
    stateOwn: 5.67,
    stateHolders: [{ name: 'SCIC', pct: 5.67 }],
    orgOwn: 32.5,
    orgHolders: [{ name: 'Dragon Capital <img src=x>', pct: 12.5 }, { name: 'SCIC', pct: 5.67 }],
  };
  const o = ownershipRows(f);
  assert.equal(o.orgTotal, '32,5%');
  assert.deepEqual(o.orgHolders, ['Dragon Capital <img src=x> — 12,5%', 'SCIC — 5,67%']);
  assert.match(o.note, /nhà nước\/nước ngoài/);
  fakeDom();
  const el = document.createElement('div');
  renderDetail(el, detail(f), () => {});
  assert.ok(!/Tổ chức \(ước tính\)/.test(textOf(el)));
});

test('ownershipRows: loc phong thu ten bi che <SENSITIVE_ENTITY> tu goi du lieu cu', () => {
  const o = ownershipRows({
    stateOwn: 0,
    stateHolders: [{ name: '<SENSITIVE_ENTITY>', pct: 6.67 }],
    orgOwn: 77.28,
    orgHolders: [{ name: '<SENSITIVE_ENTITY>', pct: 41.67 }, { name: '<SENSITIVE_ENTITY>', pct: 12.86 }],
  });
  assert.equal(o.total, '—');
  assert.deepEqual(o.holders, []);
  assert.deepEqual(o.orgHolders, []);
  assert.equal(o.orgTotal, null);
});


