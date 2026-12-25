// Dot 4b phan H: PEG = P/E chia cho tang truong kep EPS 3 nam.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { toSeries } from '../../src/data/parse.js';
import { computeFund } from '../../src/shared/fund.js';
import { PRESETS, FUND_METRICS, FUND_GROUPS, FUND_N, fundDefaults, validateCondition, newCondition } from '../../src/screener/model.js';
import { evalCondition, screen } from '../../src/screener/evaluate.js';
import { FUND_INFO, editorFields, describeCondition, fundRows, addTypeGroups, rowNote } from '../../src/ui/view.js';
import { parseState, serializeState } from '../../src/ui/persist.js';

const FPT = toSeries(JSON.parse(readFileSync(new URL('../fixtures/candles-FPT-D.json', import.meta.url), 'utf8')));
const q = (year, quarter, eps) => ({ year, quarter, earningPerShare: eps });
// EPS (TTM) 1000 -> 1728 over 12 quarters: CAGR 3 nam = 20%.
const FIN_20 = [q(2026, 3, 1728), q(2023, 3, 1000)];
const peg = (pe, fin) => computeFund({ ratio: { priceToEarning: pe }, fin: { result: fin } }, 1).peg;

test('computeFund: peg = P/E / cagr.eps[2], lam tron 2 chu so', () => {
  const f = computeFund({ ratio: { priceToEarning: 15 }, fin: { result: FIN_20 } }, 1);
  assert.equal(f.cagr.eps[2], 20);
  assert.equal(f.peg, 0.75);
  assert.equal(peg(10, FIN_20), 0.5);
  assert.equal(peg(17, FIN_20), 0.85);
  assert.equal(peg(13.37, FIN_20), 0.67); // 0.6685 -> 0.67
});

test('computeFund: peg null khi P/E <= 0 / thieu, hoac cagr EPS 3 nam <= 0 / null', () => {
  assert.equal(peg(-5, FIN_20), null);
  assert.equal(peg(0, FIN_20), null);
  assert.equal(peg(undefined, FIN_20), null);
  assert.equal(computeFund({ ratio: {}, fin: { result: FIN_20 } }, 1).peg, null);
  assert.equal(peg(15, [q(2026, 3, 1000), q(2023, 3, 1000)]), null); // cagr = 0
  assert.equal(peg(15, [q(2026, 3, 500), q(2023, 3, 1000)]), null); // cagr < 0 (cagr tra null khi am)
  assert.equal(peg(15, [q(2026, 3, 1728), q(2023, 3, -1000)]), null); // goc am -> cagr null
  assert.equal(peg(15, [q(2026, 3, 1728)]), null); // thieu quy goc
  assert.equal(peg(15, []), null);
  assert.equal(computeFund({ ratio: { priceToEarning: 15 } }, 1).peg, null);
  // cagr hop le nhung P/E la chuoi -> null
  assert.equal(peg('15', FIN_20), null);
});

test('computeFund: cac truong cu khong doi khi them peg', () => {
  const a = computeFund({ ratio: { priceToEarning: 15, roe: 0.2 }, fin: { result: FIN_20 } }, 1);
  const { peg: p, ...rest } = a;
  assert.equal(p, 0.75);
  assert.equal(rest.pe, 15);
  assert.equal(rest.roe, 20);
});

const fc = (o = {}) => ({ id: 'x', on: true, type: 'fund', metric: 'peg', min: null, max: 1, ...o });
const st = (f) => ({ t: 'X', ex: 'HOSE', d: FPT, w: null, m: null, f });
const ev = (c, f) => evalCondition(c, st(f), {}, { withValue: true });

test('model: peg nam nhom Dinh gia, mac dinh max 1, khong co n, hop le', () => {
  assert.ok(FUND_METRICS.includes('peg'));
  assert.ok(FUND_GROUPS.find((g) => g.label === 'Định giá').metrics.includes('peg'));
  assert.deepEqual(fundDefaults('peg'), { min: null, max: 1 });
  assert.equal(FUND_N.peg, undefined);
  const c = newCondition('fund', { metric: 'peg' });
  assert.deepEqual([c.min, c.max, 'n' in c], [null, 1, false]);
  assert.equal(validateCondition(c), null);
});

test('evaluate: peg max 1 dat / khong dat; thieu du lieu giong chi so co ban', () => {
  assert.deepEqual([ev(fc(), { peg: 0.75 }).pass, ev(fc(), { peg: 0.75 }).missing, ev(fc(), { peg: 0.75 }).value], [true, false, 0.75]);
  assert.equal(ev(fc(), { peg: 1 }).pass, true); // bien: <= 1
  assert.equal(ev(fc(), { peg: 1.01 }).pass, false);
  assert.equal(ev(fc(), { peg: 1.8 }).missing, false);
  for (const f of [{ peg: null }, {}, undefined]) assert.equal(ev(fc(), f).missing, true);
  assert.equal(ev(fc({ min: 0.5, max: null }), { peg: 0.4 }).pass, false);
  const ds = { stocks: [{ ...st({ peg: 0.75 }), t: 'AAA', mc: 1e12, avgrs: 60 }, { ...st({ peg: 2 }), t: 'BBB', mc: 1e12 }, { ...st({ peg: null }), t: 'CCC', mc: 1e12 }], market: null, session: { date: '2026-12-16' } };
  const r = screen(ds, [fc()], { exchanges: ['HOSE'], minValueBn: 0 });
  assert.deepEqual(r.rows.map((x) => x.t), ['AAA']);
  assert.equal(r.rows[0].key.label, 'peg');
  assert.equal(r.missing, 1);
});

test('compat: chi preset garp dung peg, con lai cung ket qua khi f co them peg; luu/khoi phuc dieu kien peg', () => {
  const others = PRESETS.filter((p) => p.id !== 'garp');
  for (const p of PRESETS) assert.equal(p.conditions.some((c) => c.metric === 'peg'), p.id === 'garp', p.id);
  const F = { pe: 8.9, pb: 2, roe: 26.2, growth5y: 18, de: 0.9, ebitInt: 9, evEbitda: 6, roa: 10, epsGrowth: 20, debtEq: 0.5, grossMargin: 30, netMargin: 12, cfo: 500, fcf: 300, cfoProfit: 1.2, netProfit: 400 };
  const mk = (f) => ({ session: '2026-12-18', stocks: [{ t: 'A', ex: 'HOSE', avgrs: 80, d: FPT, w: FPT, m: FPT, f, mc: 77e12 }, { t: 'B', ex: 'HNX', avgrs: 30, d: FPT, w: FPT, m: FPT, f: { ...f, roe: 5 }, mc: 1e12 }] });
  for (const p of others) {
    const base = { exchanges: ['HOSE', 'HNX', 'UPCOM'], minValueBn: 0 };
    assert.deepEqual(screen(mk({ ...F, peg: 0.5 }), p.conditions, base), screen(mk(F), p.conditions, base), p.id);
  }
  const conds = [fc({ id: 'a' })];
  const back = parseState(JSON.parse(JSON.stringify(serializeState({ base: { exchanges: ['HOSE'], minValueBn: 1 }, conditions: conds }))));
  assert.deepEqual(back.conditions, conds);
});

test('view: nhan PEG, don vi lan, mo ta, danh sach them, trang chi tiet', () => {
  assert.equal(FUND_INFO.peg.label, 'PEG (P/E ÷ tăng trưởng EPS 3 năm)');
  assert.equal(FUND_INFO.peg.unit, 'lần');
  assert.equal(editorFields(fc()).some((f) => f.key === 'n'), false);
  assert.equal(describeCondition(fc()), 'PEG (P/E ÷ tăng trưởng EPS 3 năm) ≤ 1 lần');
  const val = (f) => Object.fromEntries(fundRows({ f, mc: null }))['PEG'];
  assert.equal(val({ peg: 0.75 }), '0,75');
  assert.equal(val({ peg: null }), '—');
  assert.equal(val({}), '—');
  assert.ok(addTypeGroups().find((g) => g.label === 'Cơ bản · Định giá').items.some(([v]) => v === 'fund:peg'));
});

test('view: rowNote giai thich PEG khac TT EPS % va luu y EPS TCBS, cac chi so khac khong doi', () => {
  const PEG_NOTE = 'PEG = P/E ÷ tăng trưởng kép EPS 3 năm (%/năm; số EPS của TCBS chia theo số cổ phiếu hiện tại nên gần bằng tăng trưởng LNST, chưa tính pha loãng). Khác "TT EPS %" (EPS quý mới nhất so cùng kỳ), nên hai số có thể lệch nhau';
  const note = rowNote({ type: 'fund', metric: 'peg', op: '<=', value: 1 });
  assert.equal(note, PEG_NOTE);
  assert.ok(note.includes('tăng trưởng kép EPS 3 năm'));
  assert.ok(note.includes('chưa tính pha loãng'));
  assert.equal(rowNote({ type: 'fund', metric: 'pe', op: '<=', value: 15 }), null);
});
