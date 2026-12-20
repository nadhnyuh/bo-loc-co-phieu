// Saved phase-2b filters must keep their meaning: parse them with the current code and compare the
// result of screen() with the frozen phase-2b evaluator (test/fixtures/2b, commit f4bd16b).
// divYield is excluded: in 2b it read stock.f.divYield, now it is computed from f.div (no 2b preset uses it).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { toSeries } from '../../src/data/parse.js';
import { parseState, serializeState } from '../../src/ui/persist.js';
import { screen } from '../../src/screener/evaluate.js';
import * as old2b from '../fixtures/2b/screener/evaluate.js';
import * as model2b from '../fixtures/2b/screener/model.js';

const fx = (n) => toSeries(JSON.parse(readFileSync(new URL(`../fixtures/${n}`, import.meta.url), 'utf8')));
const FPT = fx('candles-FPT-D.json');
const VCB = fx('candles-VCB-D.json');
const HPG = fx('candles-HPG-D.json');
const FPTW = fx('candles-FPT-W.json');
const FPTM = fx('candles-FPT-M.json');

const cut = (s, date) => {
  const n = s.date.indexOf(date) + 1;
  return Object.fromEntries(Object.entries(s).map(([k, v]) => [k, v.slice(0, n)]));
};
const F1 = { pe: 8.9, pb: 2, roe: 26.2, growth5y: 18, de: 0.9, ebitInt: 9, capBn: 77000 };
const F2 = { pe: 25, pb: 4, roe: 10, growth5y: 5, de: 2.5, ebitInt: 2, capBn: 900 };
const dataset = {
  stocks: [
    { t: 'FPT', ex: 'HOSE', avgrs: 80, d: FPT, w: FPTW, m: FPTM, f: F1, mc: 77e9 * 1000 },
    { t: 'FPT2', ex: 'HNX', avgrs: 30, d: cut(FPT, '2026-12-14'), w: FPTW, m: FPTM, f: F2, mc: 9e11 },
    { t: 'VCB', ex: 'HOSE', avgrs: 10, d: cut(VCB, '2026-12-14'), w: null, m: null, f: F1, mc: 5e12 },
    { t: 'VCB2', ex: 'UPCOM', avgrs: 75, d: VCB, w: null, m: null, f: null, mc: null },
    { t: 'HPG', ex: 'HOSE', avgrs: 55, d: HPG, w: null, m: null, f: F2, mc: 1e12 },
    { t: 'HPG2', ex: 'HOSE', avgrs: 90, d: cut(HPG, '2026-11-10'), w: null, m: null, f: F1, mc: 1e12 },
    { t: 'NEW', ex: 'HOSE', avgrs: null, d: Object.fromEntries(Object.entries(FPT).map(([k, v]) => [k, v.slice(-30)])), w: null, m: null, f: F1, mc: 1e12 },
  ],
};
const BASES = [{ exchanges: ['HOSE', 'HNX', 'UPCOM'], minValueBn: 0 }, { exchanges: ['HOSE'], minValueBn: 1 }];

const f = (metric, min, max) => ({ type: 'fund', metric, min, max });
const legacy = [
  { type: 'volSpike', mult: 0.5 }, // milestone-1 shape: no op, no n
  f('pe', null, 20), f('pb', null, 3), f('roe', 15, null), f('growth5y', 15, null),
  f('de', null, 1), f('ebitInt', 3, null), f('capBn', 1000, null),
];
const states = [
  ...model2b.PRESETS.map((p) => ({ name: p.id, conditions: p.conditions })),
  ...legacy.map((c, i) => ({ name: `legacy-${i}`, conditions: [c] })),
  { name: 'all eight-minus-divYield', conditions: legacy.slice(1) },
];

for (const st of states) {
  for (const base of BASES) {
    test(`2b state "${st.name}" (${base.exchanges.join('+')}) gives the same result as 2b code`, () => {
      const conditions = st.conditions.map((c, i) => ({ id: `c${i}`, on: true, ...c }));
      const saved = JSON.parse(JSON.stringify(serializeState({ base, conditions })));
      const parsed = parseState(saved);
      assert.equal(parsed.conditions.length, conditions.length);
      const want = old2b.screen(dataset, parsed.conditions, parsed.base);
      const got = screen(dataset, parsed.conditions, parsed.base);
      // `key`, name/ind/indId and cv are later additions to the row; pe/roe/growth5y were dropped
      // in step 3a (the table shows each condition's own value in cv). Everything else must be identical.
      const strip = ({ key, name, ind, indId, cv, ...r }) => r;
      const dropped = ({ pe, roe, growth5y, ...r }) => r;
      assert.deepEqual({ ...got, rows: got.rows.map(strip) }, { ...want, rows: want.rows.map(dropped) });
    });
  }
}

test('compat check is not vacuous: some states match tickers, some do not', () => {
  const counts = states.map((st) => old2b.screen(dataset, st.conditions.map((c, i) => ({ id: `c${i}`, on: true, ...c })), BASES[0]).rows.length);
  assert.ok(counts.some((n) => n > 0), `counts ${counts}`);
  assert.ok(counts.some((n) => n === 0), `counts ${counts}`);
});
