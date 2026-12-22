// Saved pre-3b filters (no ma/period/maA/unitA…) must keep their results. EXPECTED was produced by
// running screen() at commit 08573b4 (before evaluate.js learned MA kinds / RSI period / mixed-unit maMa)
// and is hard-coded here: tickers, missing, notLoaded, maLabel, maPct/rsi/cv rounded to 6 digits.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { toSeries } from '../../src/data/parse.js';
import { PRESETS } from '../../src/screener/model.js';
import { screen } from '../../src/screener/evaluate.js';

const fx = (n) => toSeries(JSON.parse(readFileSync(new URL(`../fixtures/${n}`, import.meta.url), 'utf8')));
const FPT = fx('candles-FPT-D.json');
const VCB = fx('candles-VCB-D.json');
const HPG = fx('candles-HPG-D.json');
const FPTW = fx('candles-FPT-W.json');
const FPTM = fx('candles-FPT-M.json');
const VNI = fx('candles-VNINDEX-D.json');
const cut = (s, date) => {
  const n = s.date.indexOf(date) + 1;
  return Object.fromEntries(Object.entries(s).map(([k, v]) => [k, v.slice(0, n)]));
};
const F1 = { pe: 8.9, pb: 2, roe: 26.2, growth5y: 18, de: 0.9, ebitInt: 9, capBn: 77000 };
const F2 = { pe: 25, pb: 4, roe: 10, growth5y: 5, de: 2.5, ebitInt: 2, capBn: 900 };
const dataset = {
  market: { vnindex: VNI },
  session: '2026-12-18',
  stocks: [
    { t: 'FPT', ex: 'HOSE', avgrs: 80, d: FPT, w: FPTW, m: FPTM, f: F1, mc: 77e12 },
    { t: 'FPT2', ex: 'HNX', avgrs: 30, d: cut(FPT, '2026-12-14'), w: FPTW, m: FPTM, f: F2, mc: 9e11 },
    { t: 'VCB', ex: 'HOSE', avgrs: 10, d: cut(VCB, '2026-12-14'), w: null, m: null, f: F1, mc: 5e12 },
    { t: 'VCB2', ex: 'UPCOM', avgrs: 75, d: VCB, w: null, m: null, f: null, mc: null },
    { t: 'HPG', ex: 'HOSE', avgrs: 55, d: HPG, w: null, m: null, f: F2, mc: 1e12 },
    { t: 'HPG2', ex: 'HOSE', avgrs: 90, d: cut(HPG, '2026-11-10'), w: null, m: null, f: F1, mc: 1e12 },
  ],
};
const BASES = { all: { exchanges: ['HOSE', 'HNX', 'UPCOM'], minValueBn: 0 }, hose: { exchanges: ['HOSE'], minValueBn: 1 } };
const LEGACY = [
  { type: 'priceMa', op: 'crossUp', n: 20, unit: 'D', k: 3 },
  { type: 'maMa', a: 20, op: '>', b: 50, unit: 'D' },
  { type: 'maRising', n: 50, lookback: 10, unit: 'W' },
  { type: 'rsiRange', min: 40, max: 70 },
  { type: 'rsiCrossUp', level: 50, k: 3 },
  { type: 'priceMaDist', n: 20, unit: 'D', min: -3, max: 3 },
];
// Extra legacy state (maRising on daily 'D') and a preset-like combination whose fixture gives non-empty rows.
// Their EXPECTED values were produced by the BASE code (commit ec5354a, separate worktree), same fixtures.
const LEGACY_D = { type: 'maRising', n: 20, lookback: 5, unit: 'D' };
const TREND_LIKE = [
  { type: 'priceMa', op: 'above', n: 50, unit: 'D', k: 3 },
  { type: 'maMa', a: 20, op: '>', b: 50, unit: 'D' },
  { type: 'rsiRange', min: 40, max: 75 },
];
const STATES = [
  ...PRESETS.slice(0, 9).map((p) => [p.id, p.conditions]),
  ...LEGACY.map((c, i) => [`legacy-${i}`, [c]]),
  ['legacy-all', LEGACY],
  ['legacy-6', [LEGACY_D]],
  ['trend-like', TREND_LIKE],
];
const r6 = (x) => (x === null ? null : +x.toFixed(6));

const EXPECTED = {
  "minervini|all": {"rows":[],"missing":0,"notLoaded":0,"invalid":[]},
  "minervini|hose": {"rows":[],"missing":0,"notLoaded":0,"invalid":[]},
  "cross50|all": {"rows":[],"missing":0,"notLoaded":0,"invalid":[]},
  "cross50|hose": {"rows":[],"missing":0,"notLoaded":0,"invalid":[]},
  "rsiOversold|all": {"rows":[],"missing":0,"notLoaded":0,"invalid":[]},
  "rsiOversold|hose": {"rows":[],"missing":0,"notLoaded":0,"invalid":[]},
  "breakoutT|all": {"rows":[],"missing":0,"notLoaded":0,"invalid":[]},
  "breakoutT|hose": {"rows":[],"missing":0,"notLoaded":0,"invalid":[]},
  "pullbackT|all": {"rows":[],"missing":0,"notLoaded":0,"invalid":[]},
  "pullbackT|hose": {"rows":[],"missing":0,"notLoaded":0,"invalid":[]},
  "quality|all": {"rows":[],"missing":0,"notLoaded":1,"invalid":[]},
  "quality|hose": {"rows":[],"missing":0,"notLoaded":0,"invalid":[]},
  "breakoutTA|all": {"rows":[],"missing":0,"notLoaded":0,"invalid":[]},
  "breakoutTA|hose": {"rows":[],"missing":0,"notLoaded":0,"invalid":[]},
  "bankQuality|all": {"rows":[],"missing":0,"notLoaded":1,"invalid":[]},
  "bankQuality|hose": {"rows":[],"missing":0,"notLoaded":0,"invalid":[]},
  "cashDividend|all": {"rows":[],"missing":5,"notLoaded":1,"invalid":[]},
  "cashDividend|hose": {"rows":[],"missing":4,"notLoaded":0,"invalid":[]},
  "legacy-0|all": {"rows":[{"t":"HPG2","maLabel":"MA20","maPct":1.070155,"rsi":53.070195,"cv":{"c0":1.070155}}],"missing":0,"notLoaded":0,"invalid":[]},
  "legacy-0|hose": {"rows":[{"t":"HPG2","maLabel":"MA20","maPct":1.070155,"rsi":53.070195,"cv":{"c0":1.070155}}],"missing":0,"notLoaded":0,"invalid":[]},
  "legacy-1|all": {"rows":[{"t":"HPG2","maLabel":"MA50","maPct":1.330409,"rsi":53.070195,"cv":{"c0":0.257498}}],"missing":0,"notLoaded":0,"invalid":[]},
  "legacy-1|hose": {"rows":[{"t":"HPG2","maLabel":"MA50","maPct":1.330409,"rsi":53.070195,"cv":{"c0":0.257498}}],"missing":0,"notLoaded":0,"invalid":[]},
  "legacy-2|all": {"rows":[],"missing":0,"notLoaded":4,"invalid":[]},
  "legacy-2|hose": {"rows":[],"missing":0,"notLoaded":3,"invalid":[]},
  "legacy-3|all": {"rows":[{"t":"FPT","maLabel":"MA50","maPct":-3.84011,"rsi":52.5719,"cv":{"c0":52.5719}},{"t":"FPT2","maLabel":"MA50","maPct":-6.157707,"rsi":48.290491,"cv":{"c0":48.290491}},{"t":"HPG","maLabel":"MA50","maPct":-2.403496,"rsi":46.981668,"cv":{"c0":46.981668}},{"t":"HPG2","maLabel":"MA50","maPct":1.330409,"rsi":53.070195,"cv":{"c0":53.070195}}],"missing":0,"notLoaded":0,"invalid":[]},
  "legacy-3|hose": {"rows":[{"t":"FPT","maLabel":"MA50","maPct":-3.84011,"rsi":52.5719,"cv":{"c0":52.5719}},{"t":"HPG","maLabel":"MA50","maPct":-2.403496,"rsi":46.981668,"cv":{"c0":46.981668}},{"t":"HPG2","maLabel":"MA50","maPct":1.330409,"rsi":53.070195,"cv":{"c0":53.070195}}],"missing":0,"notLoaded":0,"invalid":[]},
  "legacy-4|all": {"rows":[{"t":"FPT","maLabel":"MA50","maPct":-3.84011,"rsi":52.5719,"cv":{"c0":52.5719}},{"t":"HPG2","maLabel":"MA50","maPct":1.330409,"rsi":53.070195,"cv":{"c0":53.070195}}],"missing":0,"notLoaded":0,"invalid":[]},
  "legacy-4|hose": {"rows":[{"t":"FPT","maLabel":"MA50","maPct":-3.84011,"rsi":52.5719,"cv":{"c0":52.5719}},{"t":"HPG2","maLabel":"MA50","maPct":1.330409,"rsi":53.070195,"cv":{"c0":53.070195}}],"missing":0,"notLoaded":0,"invalid":[]},
  "legacy-5|all": {"rows":[{"t":"HPG","maLabel":"MA20","maPct":-0.124224,"rsi":46.981668,"cv":{"c0":-0.124224}},{"t":"HPG2","maLabel":"MA20","maPct":1.070155,"rsi":53.070195,"cv":{"c0":1.070155}}],"missing":0,"notLoaded":0,"invalid":[]},
  "legacy-5|hose": {"rows":[{"t":"HPG","maLabel":"MA20","maPct":-0.124224,"rsi":46.981668,"cv":{"c0":-0.124224}},{"t":"HPG2","maLabel":"MA20","maPct":1.070155,"rsi":53.070195,"cv":{"c0":1.070155}}],"missing":0,"notLoaded":0,"invalid":[]},
  "legacy-all|all": {"rows":[],"missing":0,"notLoaded":4,"invalid":[]},
  "legacy-all|hose": {"rows":[],"missing":0,"notLoaded":3,"invalid":[]},
  "legacy-6|all": {"rows":[{"t":"HPG2","maLabel":"MA50","maPct":1.330409,"rsi":53.070195,"cv":{"c0":1.154679}}],"missing":0,"notLoaded":0,"invalid":[]},
  "legacy-6|hose": {"rows":[{"t":"HPG2","maLabel":"MA50","maPct":1.330409,"rsi":53.070195,"cv":{"c0":1.154679}}],"missing":0,"notLoaded":0,"invalid":[]},
  "trend-like|all": {"rows":[{"t":"HPG2","maLabel":"MA50","maPct":1.330409,"rsi":53.070195,"cv":{"c0":1.330409,"c1":0.257498,"c2":53.070195}}],"missing":0,"notLoaded":0,"invalid":[]},
  "trend-like|hose": {"rows":[{"t":"HPG2","maLabel":"MA50","maPct":1.330409,"rsi":53.070195,"cv":{"c0":1.330409,"c1":0.257498,"c2":53.070195}}],"missing":0,"notLoaded":0,"invalid":[]},
};

for (const [name, conds] of STATES) {
  for (const bn of Object.keys(BASES)) {
    test(`3b compat: "${name}" (${bn}) is identical to the pre-3b result`, () => {
      const frozen = JSON.stringify(conds);
      const r = screen(dataset, conds.map((c, i) => ({ id: `c${i}`, on: true, ...c })), BASES[bn]);
      assert.equal(JSON.stringify(conds), frozen, 'conditions must not be modified');
      const got = {
        rows: r.rows.map((x) => ({
          t: x.t, maLabel: x.maLabel, maPct: r6(x.maPct), rsi: r6(x.rsi),
          cv: Object.fromEntries(Object.entries(x.cv).map(([k, v]) => [k, r6(v)])),
        })),
        missing: r.missing, notLoaded: r.notLoaded, invalid: r.invalid,
      };
      assert.deepEqual(got, EXPECTED[`${name}|${bn}`]);
    });
  }
}

test('3b compat is not vacuous: some states pass tickers, some do not', () => {
  const counts = Object.values(EXPECTED).map((v) => v.rows.length);
  assert.ok(counts.some((n) => n > 0));
  assert.ok(counts.some((n) => n === 0));
});
