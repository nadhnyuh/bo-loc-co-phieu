import test from 'node:test';
import assert from 'node:assert/strict';
import {
  validateCondition, barsNeeded, PRESETS, DEFAULT_BASE, newCondition,
  normalizeCondition, unitsNeeded, UNITS_BY_TYPE, FUND_METRICS, FUND_GROUPS, FUND_HIDDEN, fundDefaults,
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
  assert.deepEqual(PRESETS.map((p) => p.id), ['minervini', 'cross50', 'rsiOversold', 'breakoutT', 'pullbackT', 'quality', 'breakoutTA', 'bankQuality', 'cashDividend', 'profitAccel', 'garp', 'foreignBuy', 'tightBase', 'assetValue', 'cycleTurn', 'weakMarket', 'netCashDiv', 'cleanGrowth', 'vcp']);
  for (const p of PRESETS.slice(9)) assert.match(p.note, /Điểm yếu:.*Chưa kiểm chứng bằng dữ liệu quá khứ/s, p.id);
  assert.deepEqual(PRESETS.slice(9).map((p) => p.name), ['Lợi nhuận tăng tốc', 'Tăng trưởng giá hợp lý', 'Khối ngoại gom', 'Nền chặt gần đỉnh', 'Rẻ theo tài sản, lãi đều', 'Chu kỳ vừa hồi', 'Khoẻ khi thị trường yếu', 'Tiền mặt ròng & Cổ tức đều', 'Tăng trưởng sạch', 'VCP (Siết nền cạn vol)']);
  assert.deepEqual(PRESETS.slice(0, 9).map((p) => p.name), ['Xu hướng mạnh', 'Vừa cắt MA50', 'RSI quá bán trên MA200', 'Breakout T+', 'Pullback T+', 'Tăng trưởng chất lượng', 'Breakout T+ A+', 'Ngân hàng chất lượng', 'Cổ tức tiền mặt cao']);
  for (const p of PRESETS) assert.ok(p.note, `${p.id}: every preset explains itself`);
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
  for (const p of PRESETS) assert.deepEqual(unitsNeeded(p.conditions), ['quality', 'bankQuality', 'cashDividend', 'profitAccel', 'garp', 'assetValue', 'netCashDiv', 'cleanGrowth'].includes(p.id) ? ['F'] : p.id === 'cycleTurn' ? ['W', 'F'] : ['tightBase', 'vcp'].includes(p.id) ? ['W'] : [], p.id);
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
  assert.equal(shape.length, 14);
  assert.deepEqual(shape.slice(0, 9).map((c) => [c.metric, c.min, c.max]), [
    ['capBn', 3000, null], ['roe', 15, null], ['growth5y', 12, null], ['epsGrowth', 10, null], ['cfoProfit', 0.8, null],
    ['cfo', 0, null], ['debtEq', null, 2], ['ebitInt', 4, null], ['pe', 5, 20],
  ]);
  assert.deepEqual(shape[12], { type: 'rs', min: 55 });
  assert.deepEqual([shape[13].metric, shape[13].min, shape[13].max], ['roic', 12, null]);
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
  assert.equal(get('cashDividend').conditions.length, 5);
  assert.match(get('quality').note, /ROIC từ 12%/);
  assert.match(get('cashDividend').note, /FCF cộng dồn 3 năm/);
});

test('fund metrics: 24 old codes + 9 growth codes + stateOwn + 2 dividend-year codes + peg + roic + roicQ + fcfYears + 4 new codes + orgOwn, groups cover each once, defaults valid', () => {
  assert.equal(FUND_METRICS.length, 49);
  assert.equal(FUND_METRICS[23], 'stockDiv3y');
  assert.equal(FUND_METRICS.at(-9), 'profitYears');
  assert.equal(FUND_METRICS.at(-8), 'roic');
  assert.equal(FUND_METRICS.at(-7), 'roicQ');
  assert.equal(FUND_METRICS.at(-6), 'fcfYears');
  assert.deepEqual(FUND_METRICS.slice(-5, -1), ['netDebtEq', 'newCap', 'provRate', 'writeoff']);
  assert.equal(FUND_METRICS.at(-1), 'orgOwn');
  assert.deepEqual(FUND_METRICS.slice(0, 8), ['pe', 'pb', 'roe', 'growth5y', 'de', 'ebitInt', 'divYield', 'capBn']);
  assert.deepEqual(FUND_GROUPS.map((g) => g.label), ['Định giá', 'Hiệu quả', 'Tăng trưởng', 'Chất lượng lợi nhuận', 'Sức khoẻ tài chính', 'Dòng tiền', 'Cổ tức', 'Sở hữu', 'Ngân hàng']);
  assert.deepEqual(FUND_GROUPS.flatMap((g) => g.metrics).concat(FUND_HIDDEN).sort(), [...FUND_METRICS].sort());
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

// ---- Step 3b task 2: MA kinds, RSI period, maMa mixed units, rsN, base ----
import * as M from '../../src/screener/model.js';
const V = M.validateCondition;
const EMA_ERR = (n) => `EMA ${n} cần ${3 * n} nến, tối đa 250 — dùng khung tuần hoặc giảm n`;

test('3b withDefaults fills defaults on a copy; normalizeCondition adds nothing', () => {
  const oldPm = { type: 'priceMa', op: 'above', n: 20, unit: 'D' };
  assert.deepEqual(M.normalizeCondition(oldPm), oldPm);
  for (const c of [{ type: 'priceMa', op: 'above', n: 20, unit: 'D' }, { type: 'maRising', n: 20, lookback: 5, unit: 'D' },
    { type: 'priceMaDist', n: 20, unit: 'D', min: 0, max: 5 }]) {
    const snap = structuredClone(c);
    assert.equal(M.withDefaults(c).ma, 'sma');
    assert.deepEqual(c, snap);
  }
  assert.equal(M.withDefaults({ type: 'rsiRange', min: 30, max: 70 }).period, 14);
  assert.equal(M.withDefaults({ type: 'rsiCrossUp', level: 30, k: 3 }).period, 14);
  const old = { type: 'maMa', a: 20, op: '>', b: 50, unit: 'W' };
  const n = M.withDefaults(old);
  assert.deepEqual([n.maA, n.maB, n.unitA, n.unitB], ['sma', 'sma', 'W', 'W']);
  assert.equal('maA' in old, false);
  const mixed = M.withDefaults({ type: 'maMa', a: 1, op: '>', b: 2, unit: 'D', unitA: 'D', unitB: 'W' });
  assert.deepEqual([mixed.unitA, mixed.unitB], ['D', 'W']);
});

test('3b validateCondition: ma, period, EMA cap, maMa range, rsN, base', () => {
  const pmE = (n, extra = {}) => ({ type: 'priceMa', op: 'above', n, unit: 'D', ma: 'ema', ...extra });
  assert.ok(V({ ...pmE(20), ma: 'hma' }));
  for (const p of [1, 51, 14.5]) assert.ok(V({ type: 'rsiRange', min: 30, max: 70, period: p }));
  for (const p of [2, 50]) assert.equal(V({ type: 'rsiRange', min: 30, max: 70, period: p }), null);
  assert.ok(V({ type: 'rsiCrossUp', level: 30, k: 3, period: 1 }));
  assert.equal(V(pmE(83)), null);
  assert.equal(V(pmE(84)), EMA_ERR(84));
  const mm = (x) => ({ type: 'maMa', a: 20, b: 50, op: '>', unit: 'D', ...x });
  assert.ok(V(mm({ op: 'range' })));
  assert.ok(V(mm({ op: 'range', min: 5, max: 0 })));
  assert.equal(V(mm({ op: 'range', min: 0, max: 5 })), null);
  assert.equal(V(mm({ maA: 'ema', a: 100, unitA: 'W' })), EMA_ERR(100));
  assert.equal(V(mm({ unitA: 'D', unitB: 'W' })), null);
  assert.ok(V(mm({ unitB: 'X' })));
  for (const n of [0, 1.5]) assert.ok(V({ type: 'rsN', n, min: 80 }));
  for (const min of [0, 100]) assert.ok(V({ type: 'rsN', n: 63, min }));
  assert.equal(V({ type: 'rsN', n: 63, min: 80 }), null);
  assert.ok(V({ type: 'base', n: 1, unit: 'W', maxPct: 15 }));
  assert.ok(V({ type: 'base', n: 6, unit: 'W', maxPct: 0 }));
  assert.ok(V({ type: 'base', n: 6, unit: 'D', maxPct: 15 }));
  assert.equal(V({ type: 'base', n: 6, unit: 'M', maxPct: 15 }), null);
  for (const p of M.PRESETS) for (const c of p.conditions) assert.equal(V(c), null);
});

test('3b barsNeeded', () => {
  const B = M.barsNeeded;
  assert.equal(B({ type: 'priceMa', op: 'above', n: 20, unit: 'D', ma: 'ema' }), 60);
  assert.equal(B({ type: 'priceMa', op: 'crossUp', n: 20, k: 3, unit: 'D', ma: 'ema' }), 63);
  assert.equal(B({ type: 'maRising', ma: 'ema', n: 20, lookback: 5, unit: 'D' }), 65);
  assert.equal(B({ type: 'rsiRange', min: 30, max: 70, period: 21 }), 22);
  assert.equal(B({ type: 'rsiRange', min: 30, max: 70 }), 15);
  assert.equal(B({ type: 'rsiCrossUp', level: 30, k: 3, period: 14 }), 18);
  assert.equal(B({ type: 'rsN', n: 63, min: 80 }), 64);
  assert.equal(B({ type: 'base', n: 6, unit: 'W', maxPct: 15 }), 6);
  assert.equal(B({ type: 'maMa', a: 20, b: 50, op: '>', unit: 'D' }), 50);
  assert.equal(B({ type: 'maMa', a: 20, b: 50, op: '>', unit: 'D', maA: 'ema' }), 60);
});

test('3b unitsNeeded, newCondition, maLabel, maLines', () => {
  const on = (c) => ({ id: 'x', on: true, ...c });
  assert.deepEqual(M.unitsNeeded([on({ type: 'maMa', a: 20, b: 10, op: '>', unit: 'D', unitA: 'D', unitB: 'W' })]), ['W']);
  assert.deepEqual(M.unitsNeeded([on({ type: 'base', n: 6, unit: 'M', maxPct: 15 })]), ['M']);
  const r = M.newCondition('rsN');
  assert.deepEqual([r.n, r.min], [63, 80]);
  assert.equal(V(r), null);
  assert.equal(V(M.newCondition('base')), null);
  assert.equal('maA' in M.newCondition('maMa'), false);
  assert.equal(M.maLabel({ ma: 'ema', n: 20, unit: 'D' }), 'EMA20');
  assert.equal(M.maLabel({ n: 10, unit: 'W' }), 'MA10 tuần');
  assert.equal(M.maLabel({ ma: 'wma', n: 10, unit: 'W' }), 'WMA10 tuần');
  assert.equal(M.maLabel({ ma: 'sma', n: 5, unit: 'M' }), 'MA5 tháng');
  assert.deepEqual(M.MA_KINDS, ['sma', 'ema', 'wma', 'vwma']);
  assert.equal(M.maNeed('ema', 7), 21);
  assert.equal(M.maNeed('vwma', 7), 7);
  const c = M.withDefaults({ type: 'maMa', a: 20, b: 10, op: '>', unit: 'D', unitB: 'W', maA: 'ema' });
  assert.deepEqual(M.maLines(c), [{ ma: 'ema', n: 20, unit: 'D' }, { ma: 'sma', n: 10, unit: 'W' }]);
});

test('rsN goes through the generic too-many-bars check', () => {
  assert.equal(validateCondition(cc({ type: 'rsN', n: 249, min: 80 })), null);
  assert.match(validateCondition(cc({ type: 'rsN', n: 250, min: 80 })), /Cần 251 nến, tối đa 250/);
  assert.ok(validateCondition(cc({ type: 'rsN', n: 300, min: 80 })));
});

test('open ends: signed ranges need one end, a null end is no limit, old two-ended filters unchanged', () => {
  const chg = (min, max) => ({ type: 'priceChange', n: 5, unit: 'D', min, max });
  assert.equal(validateCondition(chg(null, -5)), null);
  assert.equal(validateCondition(chg(-5, null)), null);
  assert.equal(validateCondition(chg(null, null)), 'Nhập ít nhất một đầu');
  assert.equal(validateCondition(chg(NaN, 5)), 'Nhập số hợp lệ');
  assert.equal(validateCondition(chg('invalid', 5)), 'Nhập số hợp lệ');
  assert.equal(validateCondition(chg(5, -5)), 'Cần min ≤ max');
  assert.equal(validateCondition(chg(-5, 5)), null);
  const mm = (min, max) => ({ type: 'maMa', a: 50, b: 200, unit: 'D', op: 'range', min, max });
  assert.equal(validateCondition(mm(null, 5)), null);
  assert.equal(validateCondition(mm(undefined, 5)), 'Nhập số hợp lệ');
  assert.equal(validateCondition({ type: 'priceMaDist', n: 20, unit: 'D', min: -3, max: null }), null);
});
