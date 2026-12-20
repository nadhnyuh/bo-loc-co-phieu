import test from 'node:test';
import assert from 'node:assert/strict';
import {
  validateCondition, barsNeeded, PRESETS, DEFAULT_BASE, newCondition,
  normalizeCondition, unitsNeeded, UNITS_BY_TYPE, FUND_METRICS, FUND_GROUPS, fundDefaults, TELEGRAM_DEFAULTS,
  validBase, validPreset, normBase,
} from '../../src/screener/model.js';

const pm = (o = {}) => ({ id: 'x', on: true, type: 'priceMa', op: 'above', n: 50, unit: 'D', k: 3, ...o });

test('validateCondition rejects', () => {
  assert.ok(validateCondition(pm({ n: 0 })));
  assert.ok(validateCondition(pm({ n: 300 })));
  assert.equal(validateCondition(pm({ n: 248, op: 'crossUp', k: 3 })), 'Cần 251 nến, tối đa 250 — giảm N hoặc K');
  assert.ok(validateCondition({ id: 'x', on: true, type: 'rsiRange', min: 70, max: 50 }));
  assert.ok(validateCondition(pm({ n: NaN })));
  assert.ok(validateCondition({ id: 'x', on: true, type: 'volSpike', mult: -1 }));
});

test('validateCondition rejects wrong types and unknowns', () => {
  assert.ok(validateCondition(pm({ n: '50' })));
  assert.ok(validateCondition(pm({ n: null })));
  assert.ok(validateCondition(pm({ n: undefined })));
  assert.ok(validateCondition(pm({ n: Infinity })));
  assert.ok(validateCondition(pm({ n: 1.5 })));
  assert.ok(validateCondition(pm({ unit: 'X' })));
  assert.ok(validateCondition(pm({ op: 'sideways' })));
  assert.ok(validateCondition({ id: 'x', on: true, type: 'bogus' }));
  assert.ok(validateCondition(null));
  assert.ok(validateCondition({ id: 'x', on: true, type: 'rsiRange', min: -1, max: 50 }));
  assert.ok(validateCondition({ id: 'x', on: true, type: 'rsiRange', min: 10, max: 101 }));
  assert.ok(validateCondition({ id: 'x', on: true, type: 'rsiCrossUp', level: 101, k: 3 }));
  assert.ok(validateCondition({ id: 'x', on: true, type: 'rs', min: 101 }));
  assert.ok(validateCondition({ id: 'x', on: true, type: 'range52', fromLow: 0, fromHigh: 1 }));
  assert.ok(validateCondition({ id: 'x', on: true, type: 'maMa', a: 50, op: '=', b: 200, unit: 'D' }));
  assert.ok(validateCondition({ id: 'x', on: true, type: 'maRising', n: 200, lookback: 100, unit: 'D' }));
});

test('barsNeeded', () => {
  assert.equal(barsNeeded(pm()), 50);
  assert.equal(barsNeeded(pm({ op: 'crossDown', k: 3 })), 53);
  assert.equal(barsNeeded({ type: 'maMa', a: 50, b: 200, op: '>', unit: 'D' }), 200);
  assert.equal(barsNeeded({ type: 'maRising', n: 200, lookback: 22 }), 222);
  assert.equal(barsNeeded({ type: 'rsiRange', min: 0, max: 35 }), 15);
  assert.equal(barsNeeded({ type: 'rsiCrossUp', level: 30, k: 3 }), 18);
  assert.equal(barsNeeded({ type: 'volSpike', mult: 1.5 }), 21);
  assert.equal(barsNeeded({ type: 'range52', fromLow: 1.3, fromHigh: 0.75 }), 250);
  assert.equal(barsNeeded({ type: 'rs', min: 70 }), 0);
});

test('presets: order, ids, on, all valid', () => {
  assert.deepEqual(PRESETS.map((p) => p.id), ['minervini', 'cross50', 'rsiOversold', 'breakoutT', 'pullbackT', 'quality', 'breakoutTA', 'bankQuality', 'cashDividend']);
  assert.deepEqual(PRESETS.map((p) => p.name), ['Minervini', 'Vừa cắt MA50', 'RSI quá bán trên MA200', 'Breakout T+', 'Pullback T+', 'Tăng trưởng chất lượng', 'Breakout T+ A+', 'Ngân hàng chất lượng', 'Cổ tức tiền mặt bền']);
  assert.equal(PRESETS[0].conditions.length, 8);
  const ids = new Set();
  for (const p of PRESETS) for (const c of p.conditions) {
    assert.equal(validateCondition(c), null, `${p.id}/${c.type}`);
    assert.equal(c.on, true);
    assert.ok(c.id && !ids.has(c.id)); ids.add(c.id);
  }
  assert.equal(PRESETS[0].conditions[0].id, 'minervini-1');
  assert.deepEqual(DEFAULT_BASE, { exchanges: ['HOSE', 'HNX', 'UPCOM'], minValueBn: 1 });
});

test('newCondition defaults valid, unique ids', () => {
  const types = ['priceMa', 'maMa', 'maRising', 'rsiRange', 'rsiCrossUp', 'volSpike', 'rs', 'range52',
    'priceMaDist', 'volHigh', 'breakHL', 'priceChange', 'closeNearHigh'];
  const ids = new Set();
  for (const t of types) {
    const c = newCondition(t);
    assert.equal(c.type, t); assert.equal(c.on, true);
    assert.equal(validateCondition(c), null, t);
    ids.add(c.id);
    ids.add(newCondition(t).id);
  }
  assert.equal(ids.size, types.length * 2);
  const { id, ...rest } = newCondition('priceMa');
  assert.deepEqual(rest, { on: true, type: 'priceMa', op: 'above', n: 50, unit: 'D', k: 3 });
  assert.equal(newCondition('maMa').b, 200);
  assert.equal(newCondition('range52').fromLow, 1.3);
  assert.throws(() => newCondition('nope'));
});

const cc = (o) => ({ id: 'x', on: true, ...o });
const UNIT_ERR = 'Khung thời gian không hợp lệ cho điều kiện này';

test('new presets match spec', () => {
  const strip = (p) => p.conditions.map(({ id, on, ...r }) => r);
  const get = (id) => PRESETS.find((p) => p.id === id);
  assert.deepEqual(strip(get('breakoutT')), [
    { type: 'vnindexMa', op: 'above', n: 50, unit: 'D' },
    { type: 'priceMa', op: 'above', n: 50, unit: 'D', k: 3 },
    { type: 'maMa', a: 50, op: '>', b: 200, unit: 'D' },
    { type: 'rs', min: 60 },
    { type: 'breakHL', dir: 'high', scope: 'n', n: 20, k: 1, unit: 'D' },
    { type: 'volSpike', op: '>=', mult: 1.5, n: 20 },
    { type: 'closeNearHigh', min: 75 },
    { type: 'priceMaDist', n: 20, unit: 'D', min: 0, max: 8 },
    { type: 'priceChange', n: 1, unit: 'D', min: 0, max: 6 },
    { type: 'rsiRange', min: 50, max: 75 },
  ]);
  assert.deepEqual(strip(get('pullbackT')), [
    { type: 'maMa', a: 20, op: '>', b: 50, unit: 'D' },
    { type: 'maRising', n: 50, lookback: 10, unit: 'D' },
    { type: 'priceMaDist', n: 20, unit: 'D', min: -2, max: 3 },
    { type: 'volSpike', op: '<=', mult: 1, n: 20 },
    { type: 'rsiRange', min: 40, max: 65 },
  ]);
  assert.deepEqual(strip(get('cross50'))[1], { type: 'volSpike', op: '>=', mult: 1.5, n: 20 });
});

test('volHigh needs an integer n >= 2 (n=1 would be trivially true)', () => {
  const MSG = 'Nhập số nguyên ≥ 2';
  assert.equal(validateCondition(cc({ type: 'volHigh', n: 1, unit: 'D' })), MSG);
  assert.equal(validateCondition(cc({ type: 'volHigh', n: 0, unit: 'D' })), MSG);
  assert.equal(validateCondition(cc({ type: 'volHigh', n: 2.5, unit: 'D' })), MSG);
  assert.equal(validateCondition(cc({ type: 'volHigh', n: 2, unit: 'D' })), null);
});

test('new type validation', () => {
  assert.equal(validateCondition(cc({ type: 'priceMaDist', n: 20, unit: 'D', min: 2, max: 1 })), 'Cần min ≤ max');
  assert.equal(validateCondition(cc({ type: 'breakHL', dir: 'high', scope: 'all', n: 20, k: 1, unit: 'W' })), UNIT_ERR);
  assert.equal(validateCondition(cc({ type: 'breakHL', dir: 'high', scope: 'all', unit: 'D' })), null);
  assert.equal(validateCondition(cc({ type: 'breakHL', dir: 'up', scope: 'n', n: 20, k: 1, unit: 'D' })) !== null, true);
  assert.equal(validateCondition(cc({ type: 'breakHL', dir: 'low', scope: 'x', n: 20, k: 1, unit: 'D' })) !== null, true);
  assert.equal(validateCondition(cc({ type: 'breakHL', dir: 'low', scope: 'n', n: 20, k: 0, unit: 'M' })) !== null, true);
  assert.equal(validateCondition(cc({ type: 'breakHL', dir: 'low', scope: 'n', n: 20, k: 2, unit: 'M' })), null);
  assert.equal(validateCondition(cc({ type: 'volHigh', n: 20, unit: 'M' })), null);
  assert.equal(validateCondition(pm({ unit: 'M' })), null);
  assert.equal(validateCondition(cc({ type: 'priceChange', n: 250, unit: 'D', min: 0, max: 1 })), 'Cần 251 nến, tối đa 250 — giảm N hoặc K');
  assert.ok(validateCondition(cc({ type: 'closeNearHigh', min: 101 })));
  assert.ok(validateCondition(cc({ type: 'closeNearHigh', min: -1 })));
  assert.ok(validateCondition(cc({ type: 'volSpike', op: '==', mult: 1, n: 20 })));
  assert.ok(validateCondition(cc({ type: 'volSpike', op: '>=', mult: 1, n: 0 })));
  assert.ok(validateCondition(cc({ type: 'priceMaDist', n: 20, unit: 'D', min: NaN, max: 1 })));
});

test('new type barsNeeded', () => {
  assert.equal(barsNeeded(cc({ type: 'priceMaDist', n: 20, unit: 'D', min: 0, max: 1 })), 20);
  assert.equal(barsNeeded(cc({ type: 'volSpike', op: '>=', mult: 1, n: 30 })), 31);
  assert.equal(barsNeeded(cc({ type: 'volHigh', n: 20 })), 20);
  assert.equal(barsNeeded(cc({ type: 'breakHL', dir: 'high', scope: 'n', n: 20, k: 3, unit: 'D' })), 23);
  assert.equal(barsNeeded(cc({ type: 'breakHL', dir: 'high', scope: 'all', unit: 'D' })), 2);
  assert.equal(barsNeeded(cc({ type: 'priceChange', n: 5, unit: 'D', min: 0, max: 1 })), 6);
  assert.equal(barsNeeded(cc({ type: 'closeNearHigh', min: 70 })), 1);
});

test('normalizeCondition and saved volSpike compat', () => {
  const old = { id: 'x', on: true, type: 'volSpike', mult: 1.5 };
  assert.deepEqual(normalizeCondition(old), { id: 'x', on: true, type: 'volSpike', mult: 1.5, op: '>=', n: 20 });
  assert.deepEqual(old, { id: 'x', on: true, type: 'volSpike', mult: 1.5 }, 'input not mutated');
  assert.equal(validateCondition(old), null);
  assert.equal(barsNeeded(old), 21);
  assert.deepEqual(normalizeCondition(pm()), pm());
});

test('UNITS_BY_TYPE', () => {
  assert.deepEqual(UNITS_BY_TYPE.priceMa, ['D', 'W', 'M']);
  assert.deepEqual(UNITS_BY_TYPE.breakHL, ['D', 'W', 'M']);
  assert.deepEqual(UNITS_BY_TYPE.volSpike, []);
  assert.deepEqual(UNITS_BY_TYPE.rs, []);
});

test('unitsNeeded', () => {
  for (const p of PRESETS) assert.deepEqual(unitsNeeded(p.conditions), ['quality', 'bankQuality', 'cashDividend'].includes(p.id) ? ['F'] : []);
  const m = pm({ unit: 'M', n: 10 });
  const w = pm({ unit: 'W', n: 10 });
  assert.deepEqual(unitsNeeded([m]), ['M']);
  assert.deepEqual(unitsNeeded([m, w]), ['W', 'M']);
  assert.deepEqual(unitsNeeded([cc({ type: 'breakHL', dir: 'high', scope: 'all', unit: 'D' })]), ['M']);
  assert.deepEqual(unitsNeeded([{ ...m, on: false }]), []);
  assert.deepEqual(unitsNeeded([{ ...m, n: NaN }]), []);
  assert.deepEqual(unitsNeeded([cc({ type: 'volHigh', n: 20, unit: 'M' })]), []);
});

const fd = (o = {}) => ({ id: 'f', on: true, type: 'fund', metric: 'roe', min: 15, max: null, ...o });

test('fund validation', () => {
  assert.equal(validateCondition(fd({ metric: 'xx', min: 1 })), 'Chỉ số không hợp lệ');
  assert.equal(validateCondition(fd({ min: NaN })), 'Nhập số hợp lệ');
  assert.equal(validateCondition(fd({ min: 'invalid' })), 'Nhập số hợp lệ');
  assert.equal(validateCondition(fd({ min: null, max: null })), 'Nhập ít nhất một đầu');
  assert.equal(validateCondition(fd({ min: 20, max: 10 })), 'Cần min ≤ max');
  assert.equal(validateCondition(fd({ metric: 'pe', min: null, max: 20 })), null);
  assert.equal(validateCondition(fd()), null);
  assert.equal(barsNeeded({ type: 'fund' }), 0);
  assert.deepEqual(UNITS_BY_TYPE.fund, []);
  const n = newCondition('fund');
  assert.deepEqual([n.metric, n.min, n.max], ['roe', 15, null]);
});

test('unitsNeeded handles F', () => {
  assert.deepEqual(unitsNeeded([fd()]), ['F']);
  assert.deepEqual(unitsNeeded([fd({ metric: 'capBn' })]), []);
  assert.deepEqual(unitsNeeded([fd({ on: false })]), []);
  assert.deepEqual(unitsNeeded([fd({ min: null })]), []);
  assert.deepEqual(unitsNeeded([fd(), pm({ type: 'maMa', a: 50, op: '>', b: 200, unit: 'M' })]), ['M', 'F']);
});

test('PRESETS.quality', () => {
  const p = PRESETS.find((x) => x.id === 'quality');
  assert.equal(p.name, 'Tăng trưởng chất lượng');
  const shape = p.conditions.map(({ id, on, ...c }) => c);
  assert.equal(shape.length, 13);
  assert.deepEqual(shape.slice(0, 9).map((c) => [c.metric, c.min, c.max]), [
    ['capBn', 3000, null], ['roe', 15, null], ['growth5y', 12, null], ['epsGrowth', 10, null], ['cfoProfit', 0.8, null],
    ['cfo', 0, null], ['debtEq', null, 2], ['ebitInt', 4, null], ['pe', 5, 20],
  ]);
  assert.deepEqual(shape[12], { type: 'rs', min: 55 });
  for (const c of p.conditions) assert.equal(validateCondition(c), null);
  assert.deepEqual(unitsNeeded(p.conditions), ['F']);
});

test('presets: base and note per spec 6.8', () => {
  const get = (id) => PRESETS.find((p) => p.id === id);
  assert.deepEqual(get('breakoutT').base, { exchanges: ['HOSE', 'HNX'], minValueBn: 5 });
  assert.deepEqual(get('breakoutTA').base, { exchanges: ['HOSE', 'HNX'], minValueBn: 5 });
  for (const id of ['quality', 'bankQuality', 'cashDividend']) assert.deepEqual(get(id).base, { exchanges: ['HOSE', 'HNX'], minValueBn: 3 });
  assert.match(get('breakoutT').note, /1,5%/);
  assert.equal(get('breakoutT').note, get('breakoutTA').note);
  assert.match(get('quality').note, /6–12 tháng/);
  assert.match(get('bankQuality').note, /6–12 tháng/);
  assert.equal(get('breakoutTA').conditions.length, 14);
  assert.equal(get('bankQuality').conditions.length, 10);
  assert.equal(get('cashDividend').conditions.length, 4);
  assert.deepEqual(TELEGRAM_DEFAULTS, ['breakoutT', 'quality']);
});

test('fund metrics: 23 codes, groups cover each once, defaults valid', () => {
  assert.equal(FUND_METRICS.length, 24);
  assert.equal(FUND_METRICS.at(-1), 'stockDiv3y');
  assert.deepEqual(FUND_METRICS.slice(0, 8), ['pe', 'pb', 'roe', 'growth5y', 'de', 'ebitInt', 'divYield', 'capBn']);
  assert.deepEqual(FUND_GROUPS.map((g) => g.label), ['Định giá', 'Hiệu quả', 'Tăng trưởng', 'Sức khoẻ tài chính', 'Dòng tiền', 'Cổ tức', 'Ngân hàng']);
  assert.deepEqual(FUND_GROUPS.flatMap((g) => g.metrics).sort(), [...FUND_METRICS].sort());
  for (const m of FUND_METRICS) assert.equal(validateCondition({ id: 'x', on: true, type: 'fund', metric: m, ...fundDefaults(m) }), null, m);
  assert.deepEqual(fundDefaults('npl'), { min: null, max: 2 });
  assert.deepEqual(fundDefaults('coverage'), { min: 100, max: null });
  assert.deepEqual(fundDefaults('grossMargin'), { min: 20, max: null });
  assert.deepEqual(fundDefaults('debtEq'), { min: null, max: 1 });
  assert.deepEqual(fundDefaults('cfoProfit'), { min: 0.8, max: null });
  assert.deepEqual(fundDefaults('fcf'), { min: 0, max: null });
});

test('validateCondition fund: npl needs an end, unknown metric rejected', () => {
  assert.equal(validateCondition({ id: 'x', on: true, type: 'fund', metric: 'npl', min: null, max: null }), 'Nhập ít nhất một đầu');
  assert.equal(validateCondition({ id: 'x', on: true, type: 'fund', metric: 'abc', min: 1, max: null }), 'Chỉ số không hợp lệ');
});

test('vnindexMa: model', () => {
  const v = (o = {}) => ({ id: 'x', on: true, type: 'vnindexMa', op: 'above', n: 50, unit: 'D', ...o });
  assert.equal(validateCondition(v()), null);
  assert.ok(validateCondition(v({ op: '>' })));
  assert.ok(validateCondition(v({ n: 0 })));
  assert.ok(validateCondition(v({ unit: 'W' })));
  assert.ok(validateCondition(v({ n: 300 })));
  assert.equal(barsNeeded(v({ n: 50 })), 50);
  assert.deepEqual(UNITS_BY_TYPE.vnindexMa, ['D']);
  assert.deepEqual(unitsNeeded([v()]), []);
  const c = newCondition('vnindexMa');
  assert.equal(validateCondition(c), null);
  assert.deepEqual([c.op, c.n, c.unit], ['above', 50, 'D']);
});

test('validBase: industries optional, capped, 4-digit, unique', () => {
  const b = { exchanges: ['HOSE'], minValueBn: 0 };
  assert.equal(validBase(b), true);
  assert.equal(validBase({ ...b, industries: [] }), true);
  assert.equal(validBase({ ...b, industries: ['8300', '9500'] }), true);
  for (const bad of [['830'], [8300], ['8300', '8300'], Array.from({ length: 31 }, (_, i) => String(1000 + i)), '8300', null])
    assert.equal(validBase({ ...b, industries: bad }), false);
  assert.equal(validBase({ exchanges: [], minValueBn: 0 }), true);
  assert.equal(validBase({ exchanges: [], minValueBn: 0 }, { requireExchange: true }), false);
});

test('normBase sorts industries and drops an empty list', () => {
  assert.deepEqual(normBase({ exchanges: ['UPCOM', 'HOSE'], minValueBn: 1, industries: ['9500', '8300'] }),
    { exchanges: ['HOSE', 'UPCOM'], minValueBn: 1, industries: ['8300', '9500'] });
  assert.equal('industries' in normBase({ exchanges: ['HOSE'], minValueBn: 1, industries: [] }), false);
  const src = { exchanges: ['HOSE'], minValueBn: 1, industries: ['8300'] };
  const out = normBase(src);
  assert.notEqual(out.industries, src.industries);
  assert.notEqual(out.exchanges, src.exchanges);
});

test('every built-in PRESET is still a validPreset', () => { for (const p of PRESETS) assert.equal(validPreset(p), true); });

test('newCondition fund with metric override; bad metric throws', () => {
  assert.equal(newCondition('fund', { metric: 'npl' }).metric, 'npl');
  assert.equal(validateCondition(newCondition('fund', { metric: 'npl' })), null);
  assert.throws(() => newCondition('fund', { metric: 'xyz' }), /Chỉ số không hợp lệ/);
  assert.equal(newCondition('rsiRange', { metric: 'npl' }).metric, undefined);
  assert.equal(newCondition('fund').metric, 'roe');
});
