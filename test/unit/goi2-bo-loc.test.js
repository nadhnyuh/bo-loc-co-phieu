import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  FUND_METRICS, FUND_GROUPS, FUND_HIDDEN, UNITS_BY_TYPE, PRESETS, DEFAULT_BASE,
  fundDefaults, validateCondition, newCondition, barsNeeded, withDefaults,
} from '../../src/screener/model.js';
import { evalCondition, screen } from '../../src/screener/evaluate.js';
import {
  TYPE_LABELS, FUND_INFO, describeCondition, condLabel, condColumns,
  formatCondValue, condUnit, rowNote, editorFields,
} from '../../src/ui/view.js';
import { parseState, serializeState } from '../../src/ui/persist.js';
import { countPositiveLast } from '../../src/shared/foreign.js';
import { riskFlags, BANK_NPL_PCT, BANK_COV_PCT } from '../../src/dash/flags.js';
import {
  floorOf, tickerNotes, LONG_UPPER_WICK_RATIO, LONG_UPPER_WICK_PCT,
} from '../../src/screener/comment.js';

// Helper: daily candle series of n bars
function mkD(n, { close = 20000, vol = 500000, mut } = {}) {
  const arr = (v) => Array.from({ length: n }, () => v);
  const d = {
    date: Array.from({ length: n }, (_, i) => new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10)),
    open: arr(close), high: arr(close * 1.01), low: arr(close * 0.99), close: arr(close), volume: arr(vol),
  };
  mut?.(d);
  return d;
}

// ---------- 1. 4 new fundamental metrics ----------
test('new fund metrics: appended at end of FUND_METRICS, grouped, defaults valid, view info present', () => {
  const added = ['netDebtEq', 'newCap', 'provRate', 'writeoff'];
  assert.deepEqual(FUND_METRICS.slice(-5, -1), added);
  assert.deepEqual(FUND_GROUPS.flatMap((g) => g.metrics).concat(FUND_HIDDEN).sort(), [...FUND_METRICS].sort());
  for (const m of added) {
    const c = newCondition('fund', { metric: m });
    assert.equal(c.metric, m);
    assert.equal(validateCondition(c), null, m);
    assert.ok(FUND_INFO[m]?.label && FUND_INFO[m]?.unit, m);
    assert.ok(describeCondition(c).includes(FUND_INFO[m].label), m);
    assert.ok(condLabel(c).includes(FUND_INFO[m].label), m);
  }
  assert.match(rowNote({ type: 'fund', metric: 'netDebtEq' }), /Ngân hàng không có/);
  assert.match(rowNote({ type: 'fund', metric: 'provRate' }), /Chỉ có ở ngân hàng/);
  assert.match(rowNote({ type: 'fund', metric: 'writeoff' }), /Chỉ có ở ngân hàng/);
  assert.ok(rowNote({ type: 'fund', metric: 'newCap' }));
});

test('new fund metrics: evaluate pass, fail, missing, and negative equity for netDebtEq', () => {
  const ev = (metric, min, max, f) => evalCondition({ id: 'x', on: true, type: 'fund', metric, min, max }, { t: 'A', ex: 'HOSE', d: mkD(30), f }, {}, { withValue: true });
  assert.deepEqual(ev('netDebtEq', null, 0, { netDebtEq: -0.25 }), { pass: true, missing: false, value: -0.25 });
  assert.deepEqual(ev('netDebtEq', null, 0, { netDebtEq: 0 }), { pass: true, missing: false, value: 0 });
  assert.deepEqual(ev('netDebtEq', null, 0, { netDebtEq: 0.1 }), { pass: false, missing: false, value: 0.1 });
  assert.deepEqual(ev('netDebtEq', null, 0, { netDebtEq: null }), { pass: false, missing: true, value: null });
  // Negative equity rejects netDebtEq even if value <= 0
  assert.deepEqual(ev('netDebtEq', null, 0, { netDebtEq: -0.5, pb: -1 }), { pass: false, missing: false, value: -0.5 });

  assert.deepEqual(ev('newCap', null, 5, { newCap: 5 }), { pass: true, missing: false, value: 5 });
  assert.deepEqual(ev('newCap', null, 5, { newCap: -2 }), { pass: true, missing: false, value: -2 });
  assert.deepEqual(ev('newCap', null, 5, { newCap: 5.1 }), { pass: false, missing: false, value: 5.1 });
  assert.deepEqual(ev('newCap', null, 5, {}), { pass: false, missing: true, value: null });

  assert.deepEqual(ev('provRate', null, 35, { provRate: 25 }), { pass: true, missing: false, value: 25 });
  assert.deepEqual(ev('provRate', null, 35, { provRate: 40 }), { pass: false, missing: false, value: 40 });
  assert.deepEqual(ev('writeoff', null, 2, { writeoff: 1.2 }), { pass: true, missing: false, value: 1.2 });
  assert.deepEqual(ev('writeoff', null, 2, { writeoff: 2.5 }), { pass: false, missing: false, value: 2.5 });
});

// ---------- 2. volRatio ----------
test('volRatio: model defaults, validation, barsNeeded, persistence', () => {
  assert.deepEqual(UNITS_BY_TYPE.volRatio, []);
  const c = newCondition('volRatio');
  assert.deepEqual({ op: c.op, short: c.short, long: c.long, value: c.value }, { op: '<=', short: 5, long: 20, value: 0.75 });
  assert.equal(validateCondition(c), null);
  assert.equal(barsNeeded(c), 20);
  // Missing short/long filled via withDefaults
  const d = withDefaults({ type: 'volRatio', op: '<=', value: 0.75 });
  assert.equal(d.short, 5);
  assert.equal(d.long, 20);
  assert.equal(validateCondition({ type: 'volRatio', op: '<=', value: 0.75 }), null);
  // Invalid cases
  assert.notEqual(validateCondition({ ...c, op: '>' }), null);
  assert.notEqual(validateCondition({ ...c, value: 0 }), null);
  assert.notEqual(validateCondition({ ...c, value: -1 }), null);
  assert.notEqual(validateCondition({ ...c, short: 0 }), null);
  assert.notEqual(validateCondition({ ...c, short: 20, long: 20 }), null); // short must be < long
  assert.notEqual(validateCondition({ ...c, short: 25, long: 20 }), null);
  assert.notEqual(validateCondition({ ...c, long: 251 }), null);
  // Persist roundtrip
  const parsed = parseState(serializeState({ base: DEFAULT_BASE, conditions: [c] }));
  assert.equal(parsed.conditions.length, 1);
  assert.equal(parsed.conditions[0].type, 'volRatio');
});

test('volRatio: evaluate pass, fail, boundary, missing data', () => {
  // 20 bars: first 15 have vol 1000, last 5 have vol 500
  // avg20 = (15*1000 + 5*500)/20 = 875; avg5 = 500; ratio = 500/875 = 0.5714...
  const d = mkD(25, { vol: 1000, mut: (s) => { for (let i = 20; i < 25; i++) s.volume[i] = 500; } });
  const c = { id: 'v', on: true, type: 'volRatio', op: '<=', short: 5, long: 20, value: 0.75 };
  const r = evalCondition(c, { t: 'A', ex: 'HOSE', d }, {}, { withValue: true });
  assert.equal(r.pass, true);
  assert.equal(r.missing, false);
  assert.ok(Math.abs(r.value - 500 / 875) < 1e-9);
  assert.equal(evalCondition({ ...c, op: '>=' }, { t: 'A', ex: 'HOSE', d }).pass, false);
  // Flat volume -> ratio = 1
  const flat = mkD(25, { vol: 1000 });
  assert.equal(evalCondition({ ...c, value: 1 }, { t: 'A', ex: 'HOSE', d: flat }).pass, true);
  assert.equal(evalCondition({ ...c, value: 0.99 }, { t: 'A', ex: 'HOSE', d: flat }).pass, false);
  // Missing / short / zero volume
  assert.deepEqual(evalCondition(c, { t: 'A', ex: 'HOSE', d: mkD(19, { vol: 1000 }) }), { pass: false, missing: true });
  assert.deepEqual(evalCondition(c, { t: 'A', ex: 'HOSE', d: mkD(25, { vol: 0 }) }), { pass: false, missing: true });
  const bad = mkD(25, { vol: 1000 }); bad.volume[10] = null;
  assert.deepEqual(evalCondition(c, { t: 'A', ex: 'HOSE', d: bad }), { pass: false, missing: true });
});

test('volRatio: view labels, description, columns, editor', () => {
  const c = newCondition('volRatio');
  assert.equal(TYPE_LABELS.volRatio, 'Tỷ lệ KL TB ngắn / dài');
  assert.equal(describeCondition(c), 'KL TB5 / TB20 ≤ 0,75 lần');
  assert.equal(condLabel(c), 'KL TB5/TB20 (lần)');
  assert.equal(formatCondValue(c, 0.753), '0,75');
  assert.equal(condUnit(c), ' lần');
  assert.deepEqual(condColumns([c]).map((x) => x.label), ['KL TB5/TB20 (lần)']);
  assert.ok(editorFields(c).some((f) => f.key === 'value'));
});

// ---------- 3. foreignDays ----------
test('countPositiveLast & foreignDays: model, validation, evaluation, safe missing fgn', () => {
  const fgn = [[20260101, 1], [20260102, -2], [20260103, 0], [20260104, 3], [20260105, 0.1]];
  assert.equal(countPositiveLast(fgn, 5), 3); // > 0 only; 0 does not count as net buy
  assert.equal(countPositiveLast(fgn, 2), 2);
  assert.equal(countPositiveLast(fgn, 6), null);
  assert.equal(countPositiveLast(null, 5), null);
  assert.equal(countPositiveLast(undefined, 5), null);
  assert.equal(countPositiveLast([[20260101, NaN]], 1), null);

  assert.deepEqual(UNITS_BY_TYPE.foreignDays, []);
  const c = newCondition('foreignDays');
  assert.deepEqual({ n: c.n, op: c.op, value: c.value }, { n: 10, op: '>=', value: 7 });
  assert.equal(validateCondition(c), null);
  assert.equal(barsNeeded(c), 0);
  // Validation edge cases
  assert.equal(validateCondition({ ...c, n: 10, value: 0 }), null);
  assert.equal(validateCondition({ ...c, n: 10, value: 10 }), null);
  assert.notEqual(validateCondition({ ...c, n: 10, value: 11 }), null);
  assert.notEqual(validateCondition({ ...c, n: 10, value: -1 }), null);
  assert.notEqual(validateCondition({ ...c, n: 10, value: 2.5 }), null);
  assert.notEqual(validateCondition({ ...c, n: 0, value: 0 }), null);
  assert.notEqual(validateCondition({ ...c, n: 61, value: 5 }), null);
  assert.notEqual(validateCondition({ ...c, op: '>' }), null);

  const c5 = { id: 'fd', on: true, type: 'foreignDays', n: 5, op: '>=', value: 3 };
  assert.deepEqual(evalCondition(c5, { t: 'A', ex: 'HOSE', d: mkD(25), fgn }, {}, { withValue: true }), { pass: true, missing: false, value: 3 });
  assert.deepEqual(evalCondition({ ...c5, value: 4 }, { t: 'A', ex: 'HOSE', d: mkD(25), fgn }, {}, { withValue: true }), { pass: false, missing: false, value: 3 });
  assert.deepEqual(evalCondition({ ...c5, op: '<=', value: 3 }, { t: 'A', ex: 'HOSE', d: mkD(25), fgn }, {}, { withValue: true }), { pass: true, missing: false, value: 3 });
  // Safe when fgn missing / null / short
  for (const badFgn of [undefined, null, [], fgn.slice(0, 4)]) {
    assert.deepEqual(evalCondition(c5, { t: 'A', ex: 'HOSE', d: mkD(25), fgn: badFgn }), { pass: false, missing: true });
  }
  // Persist roundtrip
  const parsed = parseState(serializeState({ base: DEFAULT_BASE, conditions: [c] }));
  assert.equal(parsed.conditions[0].type, 'foreignDays');
});

test('foreignDays: view labels, description, columns, unit, note', () => {
  const c = newCondition('foreignDays');
  assert.equal(Object.keys(TYPE_LABELS).at(-2), 'volRatio');
  assert.equal(Object.keys(TYPE_LABELS).at(-1), 'foreignDays');
  assert.equal(describeCondition(c), 'KN mua ròng ≥ 7/10 phiên');
  assert.equal(describeCondition({ ...c, op: '<=', value: 2, n: 5 }), 'KN mua ròng ≤ 2/5 phiên');
  assert.equal(condLabel(c), 'KN mua ròng / 10 phiên');
  assert.equal(formatCondValue(c, 7), '7');
  assert.equal(condUnit(c), ' phiên');
  assert.ok(rowNote(c));
});

// ---------- 4. 3 new presets ----------
test('3 new presets appended at the end of PRESETS with valid conditions and notes', () => {
  assert.deepEqual(PRESETS.slice(-3).map((p) => p.id), ['netCashDiv', 'cleanGrowth', 'vcp']);
  assert.deepEqual(PRESETS.slice(-3).map((p) => p.name), ['Tiền mặt ròng & Cổ tức đều', 'Tăng trưởng sạch', 'VCP (Siết nền cạn vol)']);
  for (const p of PRESETS.slice(-3)) {
    assert.match(p.note, /Điểm yếu:.*Chưa kiểm chứng bằng dữ liệu quá khứ/s, p.id);
    for (const c of p.conditions) assert.equal(validateCondition(c), null, `${p.id}/${c.id}`);
  }
});

test('3 new presets: matching stocks pass and breaking each condition fails', () => {
  // Rising daily series (250 bars) above MA50 and MA200
  const risingD = mkD(250, {
    vol: 1e6,
    mut: (s) => {
      for (let i = 0; i < 250; i++) {
        const px = 10000 + i * 50;
        s.open[i] = px; s.close[i] = px; s.high[i] = px + 100; s.low[i] = px - 100;
      }
    },
  });
  const ctx = { market: { vnindex: risingD }, session: '2026-08-01' };

  // Preset 1: netCashDiv
  const p1 = PRESETS.find((p) => p.id === 'netCashDiv');
  const good1 = {
    t: 'DIV', ex: 'HOSE', avgrs: 60, d: risingD,
    f: {
      netDebtEq: -0.2, coreShare: 85,
      div: [{ date: '2026-05-01', pct: 0.2 }], // 2000 / 22450 = 8.9% >= 5%
      divByYear: { 2025: { cash: 15, stock: 0 }, 2024: { cash: 12, stock: 0 }, 2023: { cash: 10, stock: 0 } },
      yr: { fcf: [50, 30, 20, null, null] },
    },
  };
  assert.deepEqual(screen({ stocks: [good1], ...ctx }, p1.conditions, p1.base).rows.map((r) => r.t), ['DIV']);
  const failNetDebt = { ...good1, f: { ...good1.f, netDebtEq: 0.2 } };
  assert.deepEqual(screen({ stocks: [failNetDebt], ...ctx }, p1.conditions, p1.base).rows, []);

  // Preset 2: cleanGrowth
  const p2 = PRESETS.find((p) => p.id === 'cleanGrowth');
  const good2 = {
    t: 'GRW', ex: 'HOSE', avgrs: 70, d: risingD,
    f: {
      roic: 16, cfoProfit: 1.0, coreShare: 90, newCap: 2,
      gq: { profit: [20, 18, 10, 10, 10, 10, 10, 10], revenue: [15, 12, 10, 10, 10, 10, 10, 10] },
    },
  };
  assert.deepEqual(screen({ stocks: [good2], ...ctx }, p2.conditions, p2.base).rows.map((r) => r.t), ['GRW']);
  const failDilute = { ...good2, f: { ...good2.f, newCap: 8 } };
  assert.deepEqual(screen({ stocks: [failDilute], ...ctx }, p2.conditions, p2.base).rows, []);

  // Preset 3: vcp
  const p3 = PRESETS.find((p) => p.id === 'vcp');
  const vcpD = mkD(250, {
    vol: 1e6,
    mut: (s) => {
      for (let i = 0; i < 250; i++) {
        const px = i < 220 ? 10000 + i * 50 : 21000;
        s.open[i] = px; s.close[i] = px; s.high[i] = px + 100; s.low[i] = px - 100;
      }
      // Dry up last 5 bars volume
      for (let i = 245; i < 250; i++) s.volume[i] = 4e5;
    },
  });
  const vcpW = mkD(20, { close: 21000, vol: 5e6 }); // tight 2% weekly range <= 15%
  const good3 = { t: 'VCP', ex: 'HOSE', avgrs: 85, d: vcpD, w: vcpW, rsn: { 63: 85 } };
  assert.deepEqual(screen({ stocks: [good3], ...ctx }, p3.conditions, p3.base).rows.map((r) => r.t), ['VCP']);
  const failVol = { ...good3, d: mkD(250, { close: 21000, vol: 1e6 }) };
  assert.deepEqual(screen({ stocks: [failVol], ...ctx }, p3.conditions, p3.base).rows, []);
});

// ---------- 5. Bank risk flags ----------
test('flags: bank risk flags (npl, coverage) trigger only for banks with data', () => {
  assert.equal(BANK_NPL_PCT, 3);
  assert.equal(BANK_COV_PCT, 60);
  const ids = (f) => riskFlags({ t: 'BNK', f }).map((x) => x.id);
  // Healthy bank -> no flags
  assert.deepEqual(ids({ indId: '8300', npl: 1.5, coverage: 120 }), []);
  // Boundary checks
  assert.deepEqual(ids({ indId: '8300', npl: 2.99, coverage: 60 }), []);
  assert.deepEqual(ids({ indId: '8300', npl: 3, coverage: 59.9 }), ['npl', 'coverage']);
  // Detected as bank via bank metrics even without indId
  assert.deepEqual(ids({ npl: 3.5, coverage: 50 }), ['npl', 'coverage']);
  // Missing fields -> no flag
  assert.deepEqual(ids({ indId: '8300', npl: null, coverage: null }), []);
  // Non-bank company / finance -> never bank flags
  assert.deepEqual(ids({ indId: '9500', cfo: 10, coreShare: 90 }), []);
  assert.deepEqual(ids({ indId: '8700' }), []);
  // Flag text formatting clean
  for (const x of riskFlags({ t: 'BNK', f: { indId: '8300', npl: 4.2, coverage: 45.5 } })) {
    assert.ok(x.label && x.text && !/NaN|undefined|null|Infinity/.test(x.text));
  }
});

// ---------- 6. Candle comments (floor + long upper wick) ----------
test('floorOf: band by exchange, rounded UP to the price step', () => {
  assert.equal(floorOf(5000, 'HOSE'), 4650); // -7%, step 10
  assert.equal(floorOf(24500, 'HOSE'), 22800); // 22785 -> step 50 -> ceil = 22800
  assert.equal(floorOf(50000, 'HOSE'), 46500); // 46500, step 50
  assert.equal(floorOf(100000, 'HOSE'), 93000); // step 100
  assert.equal(floorOf(10000, 'HNX'), 9000);
  assert.equal(floorOf(10000, 'UPCOM'), 8500);
  assert.equal(floorOf(500, 'HNX'), null); // 450 -> step 100 -> ceil = 500 = prevClose -> null
  assert.equal(floorOf(10000, '???'), null);
});

test('tickerNotes: floor close note respects exchange band and bandUnsure', () => {
  const TRADE = { base: { exchanges: ['HOSE'], minValueBn: 0 }, conditions: [] };
  const mkFloor = (ex, date = '2026-12-28') => {
    const d = mkD(60, { close: 50000, vol: 100000 });
    d.date[59] = date;
    const fl = floorOf(50000, ex);
    d.close[59] = fl; d.low[59] = fl; d.open[59] = 50000; d.high[59] = 50000;
    return { t: 'A', ex, d };
  };
  assert.match(tickerNotes({ stock: mkFloor('HOSE'), preset: TRADE })[0], /giá sàn/);
  assert.match(tickerNotes({ stock: mkFloor('HNX'), preset: TRADE })[0], /giá sàn/);
  assert.match(tickerNotes({ stock: mkFloor('UPCOM'), preset: TRADE })[0], /giá sàn/);
  // HOSE on 2026-12-23 -> bandUnsure -> no floor note
  assert.ok(!tickerNotes({ stock: mkFloor('HOSE', '2026-12-23'), preset: TRADE }).some((x) => /giá sàn/.test(x)));
});

test('tickerNotes: long upper wick note (selling pressure) and edge cases', () => {
  assert.equal(LONG_UPPER_WICK_RATIO, 0.6);
  assert.equal(LONG_UPPER_WICK_PCT, 2);
  const TRADE = { base: { exchanges: ['HOSE'], minValueBn: 0 }, conditions: [] };
  // Long upper wick: open 50000, close 50200, low 49800, high 52500 -> wick 2300 / range 2700 = 85.2%, wick/close = 4.6%
  const wickStock = {
    t: 'A', ex: 'HOSE',
    d: mkD(60, {
      close: 50000, vol: 100000,
      mut: (s) => { s.open[59] = 50000; s.close[59] = 50200; s.low[59] = 49800; s.high[59] = 52500; },
    }),
  };
  assert.ok(tickerNotes({ stock: wickStock, preset: TRADE }).some((x) => /râu trên dài/.test(x)));

  // Tiny candle (1 tick): wick/range = 100% but wick/close = 0.2% < 2% -> no note
  const tiny = {
    t: 'A', ex: 'HOSE',
    d: mkD(60, {
      close: 50000, vol: 100000,
      mut: (s) => { s.open[59] = 50000; s.close[59] = 50000; s.low[59] = 50000; s.high[59] = 50100; },
    }),
  };
  assert.ok(!tickerNotes({ stock: tiny, preset: TRADE }).some((x) => /râu trên dài/.test(x)));

  // Short upper wick (ratio < 0.6) -> no note
  const normal = {
    t: 'A', ex: 'HOSE',
    d: mkD(60, {
      close: 50000, vol: 100000,
      mut: (s) => { s.open[59] = 50000; s.close[59] = 51500; s.low[59] = 49500; s.high[59] = 52000; },
    }),
  };
  assert.ok(!tickerNotes({ stock: normal, preset: TRADE }).some((x) => /râu trên dài/.test(x)));

  // Missing open/high/low -> safe, no note
  const noOhl = { t: 'A', ex: 'HOSE', d: { close: Array(60).fill(50000), volume: Array(60).fill(100000) } };
  assert.deepEqual(tickerNotes({ stock: noOhl, preset: TRADE }), []);
});
