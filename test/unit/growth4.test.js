// Buoc 4: dieu kien tang truong theo n quy / n nam (epsQ, profitQ, revenueQ, roeQ, gmQ, nmQ, epsCagr, profitCagr, revenueCagr).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { toSeries } from '../../src/data/parse.js';
import {
  PRESETS, FUND_METRICS, FUND_GROUPS, FUND_HIDDEN, FUND_N, fundDefaults, validateCondition, withDefaults, newCondition, unitsNeeded, validPreset,
} from '../../src/screener/model.js';
import { evalCondition, screen } from '../../src/screener/evaluate.js';
import { parseState, serializeState, canonical, isDirty } from '../../src/ui/persist.js';

const FPT = toSeries(JSON.parse(readFileSync(new URL('../fixtures/candles-FPT-D.json', import.meta.url), 'utf8')));
const Q_METRICS = ['epsQ', 'profitQ', 'revenueQ', 'roeQ', 'gmQ', 'nmQ'];
const Y_METRICS = ['epsCagr', 'profitCagr', 'revenueCagr'];
const NEW_METRICS = [...Q_METRICS, ...Y_METRICS];
const OLD_24 = ['pe', 'pb', 'roe', 'growth5y', 'de', 'ebitInt', 'divYield', 'capBn', 'evEbitda', 'roa', 'epsGrowth', 'debtEq', 'grossMargin', 'netMargin',
  'cfo', 'fcf', 'cfoProfit', 'npl', 'coverage', 'nim', 'cir', 'ldr', 'loanGrowth', 'stockDiv3y'];

const fc = (metric, o = {}) => ({ id: 'x', on: true, type: 'fund', metric, min: 10, max: null, ...o });
const st = (f) => ({ t: 'X', ex: 'HOSE', d: FPT, w: null, m: null, f });
const gq = (o = {}) => ({ eps: Array(8).fill(null), profit: Array(8).fill(null), revenue: Array(8).fill(null), roe: Array(8).fill(null), gm: Array(8).fill(null), nm: Array(8).fill(null), ...o });
const ev = (c, f) => evalCondition(c, st(f), {}, { withValue: true });

// ---------- model ----------

test('model: 9 metric moi nam sau 24 metric cu, nhom Tang truong giu growth5y/epsGrowth', () => {
  assert.equal(createHash('sha256').update(JSON.stringify(FUND_METRICS.slice(0, 24))).digest('hex'), '3b02fd7cb7ec169e4eab9ada29ac5ceb96142d49506f7ea2ed7cdbd7fd717bf0');
  assert.deepEqual(FUND_METRICS.slice(0, 24), OLD_24);
  assert.deepEqual(FUND_METRICS.slice(24, 33), NEW_METRICS);
  const g = FUND_GROUPS.find((x) => x.label === 'Tăng trưởng');
  assert.deepEqual(g.metrics.slice(0, 2), ['growth5y', 'epsGrowth']);
  for (const m of NEW_METRICS) assert.ok(g.metrics.includes(m), m);
  assert.deepEqual(FUND_GROUPS.flatMap((x) => x.metrics).concat(FUND_HIDDEN).sort(), [...FUND_METRICS].sort());
});

test('model: mac dinh theo brief, chi metric moi co n', () => {
  const exp = {
    epsQ: [10, 4], profitQ: [10, 4], revenueQ: [10, 4], roeQ: [15, 4], gmQ: [20, 4], nmQ: [8, 4],
    epsCagr: [15, 3], profitCagr: [15, 3], revenueCagr: [10, 3],
  };
  for (const [m, [min, n]] of Object.entries(exp)) {
    assert.deepEqual(fundDefaults(m), { min, max: null, n }, m);
    assert.equal(validateCondition(fc(m, fundDefaults(m))), null, m);
  }
  for (const m of OLD_24) assert.equal('n' in fundDefaults(m), false, m);
  assert.deepEqual([FUND_N.epsQ.min, FUND_N.epsQ.max, FUND_N.epsCagr.min, FUND_N.epsCagr.max], [1, 8, 1, 5]);
  assert.equal(FUND_N.epsQ.noun, 'quý');
  assert.equal(FUND_N.epsCagr.noun, 'năm');
  assert.equal(FUND_N.roe, undefined);
});

test('model: newCondition fund moi co n, metric cu thi khong them n', () => {
  const c = newCondition('fund', { metric: 'profitQ' });
  assert.deepEqual([c.metric, c.min, c.max, c.n], ['profitQ', 10, null, 4]);
  assert.equal('n' in newCondition('fund'), false);
  assert.equal('n' in newCondition('fund', { metric: 'roe' }), false);
});

test('model: withDefaults ket n ve khoang hop le, khong sua ban goc, khong them n cho metric cu', () => {
  const w = (metric, n) => withDefaults({ ...fc(metric), n });
  assert.equal(w('epsQ', 0).n, 1);
  assert.equal(w('epsQ', -3).n, 1);
  assert.equal(w('epsQ', 99).n, 8);
  assert.equal(w('epsQ', 4.6).n, 5);
  assert.equal(w('epsCagr', 9).n, 5);
  assert.equal(w('epsCagr', 3).n, 3);
  assert.equal(w('epsQ', undefined).n, 4);
  assert.equal(w('epsCagr', undefined).n, 3);
  const raw = fc('epsQ', { n: 99 });
  withDefaults(raw);
  assert.equal(raw.n, 99);
  assert.equal('n' in withDefaults(fc('roe')), false);
  // A mistyped n stays visibly invalid instead of being replaced by the default.
  assert.ok(Number.isNaN(w('epsQ', NaN).n));
  assert.equal(w('epsQ', null).n, null);
});

test('model: validateCondition fund moi', () => {
  assert.equal(validateCondition(fc('epsQ', { n: 4 })), null);
  assert.equal(validateCondition(fc('epsQ')), null, 'n missing = default');
  assert.equal(validateCondition(fc('epsQ', { n: 99 })), null, 'out of range is clamped');
  assert.equal(validateCondition(fc('epsQ', { n: 0 })), null);
  assert.ok(validateCondition(fc('epsQ', { n: NaN })));
  assert.ok(validateCondition(fc('epsQ', { n: null })));
  assert.ok(validateCondition(fc('epsQ', { n: 'x' })));
  assert.equal(validateCondition(fc('epsQ', { n: 2, min: -5 })), null, 'negative ends allowed');
  assert.equal(validateCondition(fc('epsQ', { n: 2, min: null, max: -5 })), null);
  assert.equal(validateCondition(fc('epsQ', { n: 2, min: null, max: null })), 'Nhập ít nhất một đầu');
  assert.equal(validateCondition(fc('epsQ', { n: 2, min: 20, max: 10 })), 'Cần min ≤ max');
  assert.ok(validateCondition(fc('epsQ', { n: 4, min: NaN })));
});

test('model: unitsNeeded dong F cho metric moi; preset hop le voi metric moi', () => {
  assert.deepEqual(unitsNeeded([fc('epsQ', { n: 4 })]), ['F']);
  const p = { name: 'T', base: { exchanges: ['HOSE'], minValueBn: 1 }, conditions: [fc('profitQ', { n: 4 })] };
  assert.equal(validPreset(p), true);
  assert.equal(validPreset({ ...p, conditions: [fc('profitQ', { n: NaN })] }), false);
});

test('compat: PRESETS co san khong doi, tru NIM cua bankQuality 3 -> 2,5 (goi B) va hai dieu kien them 23/12 (ROIC, FCF 3 nam)', () => {
  // Notes and names are wording; id, scope and conditions decide the result (and the journal), so those are what the hash guards.
  // bankQuality asked for NIM 3 until package B; put back to 3 here, everything must hash as before.
  const nim = PRESETS.find((p) => p.id === 'bankQuality').conditions.filter((c) => c.metric === 'nim');
  assert.deepEqual(nim.map((c) => [c.min, c.max]), [[2.5, null]]);
  // 23/12 the owner approved one more condition at the end of two presets; take them off, everything must hash as before.
  const ADDED = { quality: { metric: 'roic', min: 12, max: null }, cashDividend: { metric: 'fcfYears', min: 0, max: null, n: 3 } };
  const old = PRESETS.slice(0, 13).map((p) => (ADDED[p.id] ? { ...p, conditions: p.conditions.slice(0, -1) } : p));
  for (const [id, want] of Object.entries(ADDED)) {
    const { id: cid, on, type, ...rest } = PRESETS.find((p) => p.id === id).conditions.at(-1);
    assert.deepEqual([type, on, rest], ['fund', true, want], id);
  }
  const shape = old.map(({ id, base, conditions }) => ({ id, base, conditions: conditions.map((c) => (c.metric === 'nim' ? { ...c, min: 3 } : c)) }));
  assert.equal(createHash('sha256').update(JSON.stringify(shape)).digest('hex'), '3054ee014ead34524d107e24460c9a5e9fcda0876b9f6e37e3d957dc577051c8');
  for (const p of old.slice(0, 9)) for (const c of p.conditions) if (c.type === 'fund') assert.equal('n' in c, false, `${p.id}/${c.metric}`);
});

// ---------- evaluate ----------

test('epsQ: n quy lien tiep deu trong khoang; gia tri hien thi la thap nhat', () => {
  const f = { gq: gq({ eps: [12, 15, 20, 11, 5, null, null, null] }) };
  assert.deepEqual(ev(fc('epsQ', { n: 4 }), f), { pass: true, missing: false, value: 11 });
  assert.deepEqual(ev(fc('epsQ', { n: 3 }), f), { pass: true, missing: false, value: 12 });
  assert.deepEqual(ev(fc('epsQ', { n: 1 }), f), { pass: true, missing: false, value: 12 });
  // The 5th quarter is 5: n = 5 fails, with the lowest as the shown value.
  assert.deepEqual(ev(fc('epsQ', { n: 5 }), f), { pass: false, missing: false, value: 5 });
  assert.equal(ev(fc('epsQ', { n: 4, min: 12 }), f).pass, false);
  assert.equal(ev(fc('epsQ', { n: 4, min: 11 }), f).pass, true, 'inclusive');
});

test('epsQ: max ap dung cho ca n quy, khong chi gia tri thap nhat', () => {
  const f = { gq: gq({ eps: [12, 15, 20, 11, 5, 5, 5, 5] }) };
  assert.equal(ev(fc('epsQ', { n: 4, min: 10, max: 18 }), f).pass, false, '20 is above max');
  assert.equal(ev(fc('epsQ', { n: 2, min: 10, max: 18 }), f).pass, true);
  assert.equal(ev(fc('epsQ', { n: 4, min: null, max: 30 }), f).pass, true);
});

test('epsQ: thieu du lieu = thieu (giong chi so co ban khi null)', () => {
  const MISS = { pass: false, missing: true, value: null };
  assert.deepEqual(ev(fc('epsQ', { n: 4 }), { gq: gq({ eps: [12, 15, null, 11, 1, 1, 1, 1] }) }), MISS);
  assert.deepEqual(ev(fc('epsQ', { n: 2 }), { gq: gq({ eps: [12, 15, null, 11, 1, 1, 1, 1] }) }).pass, true, 'null beyond n is ignored');
  assert.deepEqual(ev(fc('epsQ', { n: 4 }), { pe: 10 }), MISS, 'old f without gq');
  assert.deepEqual(ev(fc('epsQ', { n: 4 }), null), MISS);
  assert.deepEqual(ev(fc('epsQ', { n: 4 }), undefined), MISS);
  assert.deepEqual(ev(fc('epsQ', { n: 4 }), { gq: null }), MISS);
});

test('epsQ: n vuot do dai chuoi -> khong dat; n ngoai khoang bi ket', () => {
  const short = { gq: { eps: [12, 15, 20] } };
  assert.equal(ev(fc('epsQ', { n: 4 }), short).pass, false);
  assert.equal(ev(fc('epsQ', { n: 3 }), short).pass, true);
  const f = { gq: gq({ eps: [12, 15, 20, 11, 30, 30, 30, 30] }) };
  assert.equal(ev(fc('epsQ', { n: 99 }), f).pass, true, 'n=99 -> 8 quarters, all >= 10');
  assert.equal(ev(fc('epsQ', { n: 99 }), { gq: gq({ eps: [12, 15, 20, 11, 30, 30, 30, 5] }) }).pass, false);
  assert.equal(ev(fc('epsQ', { n: 0 }), f).value, 12, 'n=0 -> 1');
  assert.equal(ev(fc('epsQ', {}), f).value, 11, 'n missing -> default 4');
  assert.deepEqual(ev(fc('epsQ', { n: NaN }), f), { pass: false, missing: true, value: null });
});

test('metric quy: moi metric doc dung chuoi; so am hop le', () => {
  const f = { gq: gq({ eps: Array(8).fill(1), profit: [20, 30, 40, 50, 0, 0, 0, 0], revenue: [-5, -3, -1, 0, 0, 0, 0, 0], roe: [18, 17, 16, 15.5, 0, 0, 0, 0], gm: [25, 24, 23, 22, 0, 0, 0, 0], nm: [9, 9, 9, 9, 0, 0, 0, 0] }) };
  assert.equal(ev(fc('profitQ', { n: 4 }), f).value, 20);
  assert.equal(ev(fc('revenueQ', { n: 4, min: -10 }), f).pass, true);
  assert.equal(ev(fc('revenueQ', { n: 4, min: -2 }), f).pass, false);
  assert.equal(ev(fc('roeQ', { n: 4, min: 15 }), f).value, 15.5);
  assert.equal(ev(fc('gmQ', { n: 4, min: 20 }), f).value, 22);
  assert.equal(ev(fc('nmQ', { n: 4, min: 8 }), f).value, 9);
});

test('metric nam: epsCagr/profitCagr/revenueCagr doc cagr[n-1]', () => {
  const f = { cagr: { eps: [10, 20, 30, 40, 50], profit: [5, null, 7, 8, 9], revenue: [-1, 2, 3, 4, 5] } };
  assert.deepEqual(ev(fc('epsCagr', { n: 3, min: 25 }), f), { pass: true, missing: false, value: 30 });
  assert.deepEqual(ev(fc('epsCagr', { n: 3, min: 35 }), f), { pass: false, missing: false, value: 30 });
  assert.equal(ev(fc('epsCagr', { n: 1, min: 10 }), f).pass, true);
  assert.equal(ev(fc('epsCagr', { n: 5, min: 50, max: 50 }), f).pass, true);
  assert.equal(ev(fc('epsCagr', { n: 5, min: null, max: 40 }), f).pass, false);
  assert.deepEqual(ev(fc('profitCagr', { n: 2 }), f), { pass: false, missing: true, value: null });
  assert.equal(ev(fc('profitCagr', { n: 3, min: 5 }), f).pass, true);
  assert.equal(ev(fc('revenueCagr', { n: 1, min: -5 }), f).pass, true);
  assert.equal(ev(fc('revenueCagr', { n: 99, min: 5 }), f).pass, true, 'clamped to 5');
  assert.equal(ev(fc('revenueCagr', { n: 0, min: 5 }), f).pass, false, 'clamped to 1: -1 < 5');
  assert.deepEqual(ev(fc('epsCagr', { n: 3 }), { pe: 1 }), { pass: false, missing: true, value: null });
  assert.deepEqual(ev(fc('epsCagr', { n: 3 }), { cagr: { eps: [1, 2] } }), { pass: false, missing: true, value: null });
});

test('screen: hang co gia tri thap nhat, cot ket qua va key; mã thieu gq tinh la thieu', () => {
  const ds = { session: '2026-12-18', stocks: [
    { ...st({ gq: gq({ profit: [20, 30, 40, 50, 0, 0, 0, 0] }) }), t: 'A' },
    { ...st({ gq: gq({ profit: [20, 8, 40, 50, 0, 0, 0, 0] }) }), t: 'B' },
    { ...st({ gq: gq({ profit: [20, null, 40, 50, 0, 0, 0, 0] }) }), t: 'C' },
    { ...st({ pe: 10 }), t: 'D' },
  ] };
  const base = { exchanges: ['HOSE'], minValueBn: 0 };
  const r = screen(ds, [fc('profitQ', { id: 'c1', n: 4 })], base);
  assert.deepEqual(r.rows.map((x) => x.t), ['A']);
  assert.equal(r.missing, 2);
  assert.equal(r.rows[0].cv.c1, 20);
  assert.deepEqual(r.rows[0].key, { label: 'profitQ', value: 20 });
  assert.deepEqual(r.invalid, []);
});

test('compat: PRESETS cho ket qua nhu cu khi f co them gq/cagr', () => {
  const F = { pe: 8.9, pb: 2, roe: 26.2, growth5y: 18, de: 0.9, ebitInt: 9, evEbitda: 6, roa: 10, epsGrowth: 20, debtEq: 0.5, grossMargin: 30, netMargin: 12,
    cfo: 500, fcf: 300, cfoProfit: 1.2, npl: 1, coverage: 150, nim: 4, cir: 30, ldr: 80, loanGrowth: 12, netProfit: 400, div: [], divShare: [] };
  const extra = { gq: gq({ eps: Array(8).fill(30) }), cagr: { eps: Array(5).fill(30), profit: Array(5).fill(30), revenue: Array(5).fill(30) } };
  const mk = (f) => ({ session: '2026-12-18', stocks: [
    { t: 'A', ex: 'HOSE', avgrs: 80, d: FPT, w: FPT, m: FPT, f, mc: 77e12 },
    { t: 'B', ex: 'HNX', avgrs: 30, d: FPT, w: FPT, m: FPT, f: { ...f, roe: 5 }, mc: 1e12 },
  ] });
  const bases = [{ exchanges: ['HOSE', 'HNX', 'UPCOM'], minValueBn: 0 }, { exchanges: ['HOSE'], minValueBn: 1 }];
  for (const p of PRESETS) for (const b of bases) {
    const a = screen(mk(F), p.conditions, b);
    const c = screen(mk({ ...F, ...extra }), p.conditions, b);
    assert.deepEqual(c, a, p.id);
  }
});

// ---------- luu / khoi phuc ----------

test('persist: n duoc giu qua serialize -> parse, canonical, isDirty', () => {
  const conds = [fc('epsQ', { id: 'a', n: 6 }), fc('epsCagr', { id: 'b', n: 2, min: 15 }), fc('roe', { id: 'c', min: 15 })];
  const base = { exchanges: ['HOSE'], minValueBn: 1 };
  const json = JSON.parse(JSON.stringify(serializeState({ base, conditions: conds })));
  const back = parseState(json);
  assert.deepEqual(back.conditions, conds);
  assert.equal(back.conditions[0].n, 6);
  assert.equal(back.conditions[1].n, 2);
  assert.equal('n' in back.conditions[2], false, 'old metric gets no n');
  assert.equal(canonical({ base, conditions: back.conditions }), canonical({ base, conditions: conds }));
  const snapshot = { base, conditions: structuredClone(conds) };
  const state = { base, conditions: structuredClone(conds), open: { id: 'u1', builtIn: false, snapshot } };
  assert.equal(isDirty(state), false);
  state.conditions[0].n = 7;
  assert.equal(isDirty(state), true, 'n is part of the filter');
  // A mistyped n (NaN in memory -> null in JSON) comes back invalid, never silently defaulted.
  const bad = parseState(JSON.parse(JSON.stringify(serializeState({ base, conditions: [fc('epsQ', { id: 'a', n: NaN })] }))));
  assert.ok(validateCondition(bad.conditions[0]));
});
