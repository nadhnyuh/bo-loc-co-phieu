// Condition model: shapes, validation, presets. Pure logic, no I/O.

const MAX_BARS = 250;
const PRICE_OPS = ['above', 'below', 'crossUp', 'crossDown'];
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const isInt1 = (v) => isNum(v) && Number.isInteger(v) && v >= 1;
const isCross = (c) => c.op === 'crossUp' || c.op === 'crossDown';

export const UNITS_BY_TYPE = {
  priceMa: ['D', 'W', 'M'],
  maMa: ['D', 'W', 'M'],
  maRising: ['D', 'W', 'M'],
  priceMaDist: ['D', 'W', 'M'],
  priceChange: ['D', 'W', 'M'],
  breakHL: ['D', 'W', 'M'],
  rsiRange: [],
  rsiCrossUp: [],
  volSpike: [],
  volHigh: [],
  closeNearHigh: [],
  rs: [],
  range52: [],
  fund: [],
};

export const FUND_METRICS = ['pe', 'pb', 'roe', 'growth5y', 'de', 'ebitInt', 'divYield', 'capBn'];

// Starting ends per fund metric (kept in step with the quality preset: ROE/growth min 15, P/E max 20).
const FUND_DEFAULT_ENDS = {
  pe: { min: null, max: 20 }, pb: { min: null, max: 3 }, roe: { min: 15, max: null }, growth5y: { min: 15, max: null },
  de: { min: null, max: 1 }, ebitInt: { min: 3, max: null }, divYield: { min: 3, max: null }, capBn: { min: 1000, max: null },
};
export const fundDefaults = (metric) => ({ ...(FUND_DEFAULT_ENDS[metric] || { min: null, max: null }) });

// Old saved volSpike (milestone 1) has no op/n: means op '>=', n 20.
export function normalizeCondition(c) {
  if (c && typeof c === 'object' && c.type === 'volSpike') {
    return { ...c, op: c.op === undefined ? '>=' : c.op, n: c.n === undefined ? 20 : c.n };
  }
  return c && typeof c === 'object' ? { ...c } : c;
}

export function barsNeeded(raw) {
  const c = normalizeCondition(raw);
  switch (c.type) {
    case 'priceMa': return c.n + (isCross(c) ? c.k : 0);
    case 'maMa': return Math.max(c.a, c.b);
    case 'maRising': return c.n + c.lookback;
    case 'rsiRange': return 15;
    case 'rsiCrossUp': return 15 + c.k;
    case 'volSpike': return c.n + 1;
    case 'range52': return 250;
    case 'priceMaDist': return c.n;
    case 'volHigh': return c.n;
    case 'breakHL': return c.scope === 'all' ? 2 : c.n + c.k;
    case 'priceChange': return c.n + 1;
    case 'closeNearHigh': return 1;
    case 'rs': return 0;
    default: return 0;
  }
}

const UNIT_ERR = 'Khung thời gian không hợp lệ cho điều kiện này';
const RANGE_ERR = 'Cần min ≤ max';

// Returns a Vietnamese error message, or null when the condition is valid.
export function validateCondition(raw) {
  if (!raw || typeof raw !== 'object') return 'Điều kiện không hợp lệ';
  const c = normalizeCondition(raw);
  const ints = (...names) => names.every((k) => isInt1(c[k])) ? null : 'Nhập số nguyên ≥ 1';
  const unit = () => (UNITS_BY_TYPE[c.type] || []).includes(c.unit) ? null : UNIT_ERR;
  const range = () => {
    if (!isNum(c.min) || !isNum(c.max)) return 'Nhập số hợp lệ';
    return c.min <= c.max ? null : RANGE_ERR;
  };
  let err;
  switch (c.type) {
    case 'priceMa':
      if (!PRICE_OPS.includes(c.op)) return 'Phép so sánh không hợp lệ';
      err = unit() || ints('n', ...(isCross(c) ? ['k'] : []));
      break;
    case 'maMa':
      if (c.op !== '>' && c.op !== '<') return 'Phép so sánh không hợp lệ';
      err = unit() || ints('a', 'b');
      break;
    case 'maRising':
      err = unit() || ints('n', 'lookback');
      break;
    case 'priceMaDist':
    case 'priceChange':
      err = unit() || ints('n') || range();
      break;
    case 'breakHL':
      if (c.dir !== 'high' && c.dir !== 'low') return 'Hướng phá không hợp lệ';
      if (c.scope !== 'n' && c.scope !== 'all') return 'Phạm vi không hợp lệ';
      err = unit() || (c.scope === 'all' ? (c.unit === 'D' ? null : UNIT_ERR) : ints('n', 'k'));
      break;
    case 'rsiRange':
      if (!isNum(c.min) || !isNum(c.max)) return 'Nhập số hợp lệ';
      if (c.min < 0 || c.max > 100 || c.min > c.max) return 'RSI cần 0 ≤ min ≤ max ≤ 100';
      return null;
    case 'rsiCrossUp':
      if (!isNum(c.level) || c.level < 0 || c.level > 100) return 'Mức RSI phải từ 0 đến 100';
      err = ints('k');
      break;
    case 'volSpike':
      if (c.op !== '>=' && c.op !== '<=') return 'Phép so sánh không hợp lệ';
      if (!(isNum(c.mult) && c.mult > 0)) return 'Hệ số khối lượng phải > 0';
      err = ints('n');
      break;
    case 'volHigh':
      // n = 1 compares against no prior bar at all, which would always pass.
      err = isInt1(c.n) && c.n >= 2 ? null : 'Nhập số nguyên ≥ 2';
      break;
    case 'closeNearHigh':
      return isNum(c.min) && c.min >= 0 && c.min <= 100 ? null : 'Vị trí đóng cửa phải từ 0 đến 100';
    case 'rs':
      return isNum(c.min) && c.min >= 0 && c.min <= 100 ? null : 'RS phải từ 0 đến 100';
    case 'fund': {
      if (!FUND_METRICS.includes(c.metric)) return 'Chỉ số không hợp lệ';
      const ok = (v) => v === null || Number.isFinite(v);
      if (!ok(c.min) || !ok(c.max)) return 'Nhập số hợp lệ';
      if (c.min === null && c.max === null) return 'Nhập ít nhất một đầu';
      return c.min !== null && c.max !== null && c.min > c.max ? RANGE_ERR : null;
    }
    case 'range52':
      return isNum(c.fromLow) && isNum(c.fromHigh) && c.fromLow > 0 && c.fromHigh > 0
        ? null : 'Hệ số 52 tuần phải > 0';
    default:
      return 'Loại điều kiện không hợp lệ';
  }
  if (err) return err;
  const need = barsNeeded(c);
  return need > MAX_BARS ? `Cần ${need} nến, tối đa ${MAX_BARS} — giảm N hoặc K` : null;
}

const mk = (pid, i, c) => ({ id: `${pid}-${i + 1}`, on: true, ...c });
const preset = (id, name, list) => ({ id, name, conditions: list.map((c, i) => mk(id, i, c)) });
const above = (n) => ({ type: 'priceMa', op: 'above', n, unit: 'D', k: 3 });

export const PRESETS = [
  preset('minervini', 'Minervini', [
    above(150),
    above(200),
    { type: 'maMa', a: 150, op: '>', b: 200, unit: 'D' },
    { type: 'maRising', n: 200, lookback: 22, unit: 'D' },
    { type: 'maMa', a: 50, op: '>', b: 150, unit: 'D' },
    above(50),
    { type: 'range52', fromLow: 1.3, fromHigh: 0.75 },
    { type: 'rs', min: 70 },
  ]),
  preset('cross50', 'Vừa cắt MA50', [
    { type: 'priceMa', op: 'crossUp', n: 50, unit: 'D', k: 3 },
    { type: 'volSpike', op: '>=', mult: 1.5, n: 20 },
  ]),
  preset('rsiOversold', 'RSI quá bán trên MA200', [
    above(200),
    { type: 'rsiRange', min: 0, max: 35 },
  ]),
  preset('breakoutT', 'Breakout T+', [
    above(20),
    above(50),
    { type: 'breakHL', dir: 'high', scope: 'n', n: 20, k: 1, unit: 'D' },
    { type: 'volSpike', op: '>=', mult: 1.5, n: 20 },
    { type: 'priceMaDist', n: 20, unit: 'D', min: 0, max: 7 },
    { type: 'closeNearHigh', min: 70 },
  ]),
  preset('pullbackT', 'Pullback T+', [
    { type: 'maMa', a: 20, op: '>', b: 50, unit: 'D' },
    { type: 'maRising', n: 50, lookback: 10, unit: 'D' },
    { type: 'priceMaDist', n: 20, unit: 'D', min: -2, max: 3 },
    { type: 'volSpike', op: '<=', mult: 1, n: 20 },
    { type: 'rsiRange', min: 40, max: 65 },
  ]),
  preset('quality', 'Tăng trưởng chất lượng', [
    above(50),
    { type: 'maMa', a: 50, op: '>', b: 200, unit: 'D' },
    { type: 'fund', metric: 'roe', min: 15, max: null },
    { type: 'fund', metric: 'growth5y', min: 15, max: null },
    { type: 'fund', metric: 'pe', min: null, max: 20 },
  ]),
];

export const DEFAULT_BASE = { exchanges: ['HOSE', 'HNX', 'UPCOM'], minValueBn: 1 };

// Extra units to fetch ('W','M','F'), only for enabled, valid conditions.
export function unitsNeeded(conds) {
  const out = new Set();
  for (const raw of conds) {
    if (!raw.on || validateCondition(raw) !== null) continue;
    const c = normalizeCondition(raw);
    if (c.type === 'breakHL' && c.scope === 'all') out.add('M');
    else if (c.type === 'fund') { if (c.metric !== 'capBn') out.add('F'); }
    else if ((UNITS_BY_TYPE[c.type] || []).length && (c.unit === 'W' || c.unit === 'M')) out.add(c.unit);
  }
  return ['W', 'M', 'F'].filter((u) => out.has(u));
}

const DEFAULTS = {
  priceMa: () => ({ op: 'above', n: 50, unit: 'D', k: 3 }),
  maMa: () => ({ a: 50, op: '>', b: 200, unit: 'D' }),
  maRising: () => ({ n: 50, lookback: 20, unit: 'D' }),
  rsiRange: () => ({ min: 30, max: 70 }),
  rsiCrossUp: () => ({ level: 30, k: 3 }),
  volSpike: () => ({ op: '>=', mult: 1.5, n: 20 }),
  rs: () => ({ min: 70 }),
  range52: () => ({ fromLow: 1.3, fromHigh: 0.75 }),
  priceMaDist: () => ({ n: 20, unit: 'D', min: -3, max: 0 }),
  volHigh: () => ({ n: 20 }),
  breakHL: () => ({ dir: 'high', scope: 'n', n: 20, k: 1, unit: 'D' }),
  priceChange: () => ({ n: 5, unit: 'D', min: 5, max: 100 }),
  closeNearHigh: () => ({ min: 70 }),
  fund: () => ({ metric: 'roe', ...fundDefaults('roe') }),
};

let counter = 0;
function freshId() {
  if (globalThis.crypto && typeof globalThis.crypto.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  counter += 1;
  return `c-${Date.now().toString(36)}-${counter}`;
}

export function newCondition(type) {
  if (!Object.hasOwn(DEFAULTS, type)) throw new Error(`Loại điều kiện không hợp lệ: ${type}`);
  return { id: freshId(), on: true, type, ...DEFAULTS[type]() };
}
