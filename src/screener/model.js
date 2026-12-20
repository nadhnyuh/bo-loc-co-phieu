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
  vnindexMa: ['D'],
};

// Metric groups for the picker (spec 6.6). The 8 phase-2b codes keep their meaning.
export const FUND_GROUPS = [
  { label: 'Định giá', metrics: ['pe', 'pb', 'evEbitda', 'capBn'] },
  { label: 'Hiệu quả', metrics: ['roe', 'roa', 'grossMargin', 'netMargin'] },
  { label: 'Tăng trưởng', metrics: ['growth5y', 'epsGrowth'] },
  { label: 'Sức khoẻ tài chính', metrics: ['de', 'debtEq', 'ebitInt'] },
  { label: 'Dòng tiền', metrics: ['cfo', 'fcf', 'cfoProfit'] },
  { label: 'Cổ tức', metrics: ['divYield', 'stockDiv3y'] },
  { label: 'Ngân hàng', metrics: ['npl', 'coverage', 'nim', 'cir', 'ldr', 'loanGrowth'] },
];

export const FUND_METRICS = [
  'pe', 'pb', 'roe', 'growth5y', 'de', 'ebitInt', 'divYield', 'capBn',
  'evEbitda', 'roa', 'epsGrowth', 'debtEq', 'grossMargin', 'netMargin', 'cfo', 'fcf', 'cfoProfit',
  'npl', 'coverage', 'nim', 'cir', 'ldr', 'loanGrowth', 'stockDiv3y',
];

// Starting ends per fund metric (old eight kept in step with the quality preset: ROE/growth min 15, P/E max 20).
const FUND_DEFAULT_ENDS = {
  pe: { min: null, max: 20 }, pb: { min: null, max: 3 }, roe: { min: 15, max: null }, growth5y: { min: 15, max: null },
  de: { min: null, max: 1 }, ebitInt: { min: 3, max: null }, divYield: { min: 3, max: null }, stockDiv3y: { min: 10, max: null }, capBn: { min: 1000, max: null },
  evEbitda: { min: null, max: 12 }, roa: { min: 1, max: null }, epsGrowth: { min: 10, max: null },
  debtEq: { min: null, max: 1 }, grossMargin: { min: 20, max: null }, netMargin: { min: 8, max: null },
  cfo: { min: 0, max: null }, fcf: { min: 0, max: null }, cfoProfit: { min: 0.8, max: null },
  npl: { min: null, max: 2 }, coverage: { min: 100, max: null }, nim: { min: 3, max: null },
  cir: { min: null, max: 45 }, ldr: { min: null, max: 90 }, loanGrowth: { min: 8, max: 30 },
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
    case 'vnindexMa': return c.n;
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
    case 'vnindexMa':
      if (c.op !== 'above' && c.op !== 'below') return 'Phép so sánh không hợp lệ';
      err = unit() || ints('n');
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
const preset = (id, name, list, base = { exchanges: ['HOSE', 'HNX', 'UPCOM'], minValueBn: 1 }, note = null) => (
  { id, name, base, note, conditions: list.map((c, i) => mk(id, i, c)) });
const above = (n) => ({ type: 'priceMa', op: 'above', n, unit: 'D', k: 3 });
const fund = (metric, min, max) => ({ type: 'fund', metric, min, max });
const vnAbove50 = { type: 'vnindexMa', op: 'above', n: 50, unit: 'D' };
const ma50over200 = { type: 'maMa', a: 50, op: '>', b: 200, unit: 'D' };
const rising200 = { type: 'maRising', n: 200, lookback: 20, unit: 'D' };
const dist = (n, min, max) => ({ type: 'priceMaDist', n, unit: 'D', min, max });
const chg = (n, min, max) => ({ type: 'priceChange', n, unit: 'D', min, max });
const rsi = (min, max) => ({ type: 'rsiRange', min, max });
const vol = (mult) => ({ type: 'volSpike', op: '>=', mult, n: 20 });
const near = (min) => ({ type: 'closeNearHigh', min });
const rs = (min) => ({ type: 'rs', min });
const brk = (n) => ({ type: 'breakHL', dir: 'high', scope: 'n', n, k: 1, unit: 'D' });
const hnxHose = (minValueBn) => ({ exchanges: ['HOSE', 'HNX'], minValueBn });

const NOTE_BREAKOUT = 'Quy tắc giao dịch: vào lệnh phiên kế tiếp, giá mở cửa hoặc giới hạn tối đa +1,5% trên giá đóng cửa phiên tín hiệu; '
  + 'bỏ qua nếu mở cửa cao hơn +3% hoặc ở giá trần. Cắt lỗ ở mức thấp hơn trong đáy phiên tín hiệu và giá mua −6%; chỉ bán được từ chiều T+2 '
  + 'nên mỗi lệnh chỉ để mất tối đa 1% vốn nếu giá trượt −10%. Chốt một nửa khi lãi +10%, phần còn lại bán khi đóng cửa dưới MA10. '
  + 'Giữ tối đa 15 phiên. Tối đa khoảng 5 mã cùng lúc.';
const NOTE_INVEST = 'Giữ 6–12 tháng. Xem lại mỗi quý khi có báo cáo. Bán khi cơ bản xấu đi (CFO/lợi nhuận dưới 0,6, EPS âm 2 quý, '
  + 'nợ vay tăng vọt, ý kiến kiểm toán ngoại trừ), kèm giá đóng cửa tuần dưới MA40 tuần.';

export const PRESETS = [
  preset('minervini', 'Minervini', [
    above(150),
    above(200),
    { type: 'maMa', a: 150, op: '>', b: 200, unit: 'D' },
    { type: 'maRising', n: 200, lookback: 22, unit: 'D' },
    { type: 'maMa', a: 50, op: '>', b: 150, unit: 'D' },
    above(50),
    { type: 'range52', fromLow: 1.3, fromHigh: 0.75 },
    rs(70),
  ]),
  preset('cross50', 'Vừa cắt MA50', [
    { type: 'priceMa', op: 'crossUp', n: 50, unit: 'D', k: 3 },
    vol(1.5),
  ]),
  preset('rsiOversold', 'RSI quá bán trên MA200', [
    above(200),
    rsi(0, 35),
  ]),
  preset('breakoutT', 'Breakout T+', [
    vnAbove50,
    above(50),
    ma50over200,
    rs(60),
    brk(20),
    vol(1.5),
    near(75),
    dist(20, 0, 8),
    chg(1, 0, 6),
    rsi(50, 75),
  ], hnxHose(5), NOTE_BREAKOUT),
  preset('pullbackT', 'Pullback T+', [
    { type: 'maMa', a: 20, op: '>', b: 50, unit: 'D' },
    { type: 'maRising', n: 50, lookback: 10, unit: 'D' },
    dist(20, -2, 3),
    { type: 'volSpike', op: '<=', mult: 1, n: 20 },
    rsi(40, 65),
  ]),
  preset('quality', 'Tăng trưởng chất lượng', [
    fund('capBn', 3000, null),
    fund('roe', 15, null),
    fund('growth5y', 12, null),
    fund('epsGrowth', 10, null),
    fund('cfoProfit', 0.8, null),
    fund('cfo', 0, null),
    fund('debtEq', null, 2),
    fund('ebitInt', 4, null),
    fund('pe', 5, 20),
    ma50over200,
    rising200,
    dist(50, -5, 20),
    rs(55),
  ], hnxHose(3), NOTE_INVEST),
  preset('breakoutTA', 'Breakout T+ A+', [
    vnAbove50,
    above(50),
    ma50over200,
    { type: 'maMa', a: 20, op: '>', b: 50, unit: 'D' },
    rising200,
    rs(70),
    brk(50),
    vol(2),
    near(80),
    chg(1, 2, 6),
    dist(20, 0, 8),
    dist(50, 0, 15),
    chg(5, -3, 12),
    rsi(55, 75),
  ], hnxHose(5), NOTE_BREAKOUT),
  preset('bankQuality', 'Ngân hàng chất lượng', [
    fund('npl', null, 2),
    fund('coverage', 100, null),
    fund('roe', 15, null),
    fund('cir', null, 45),
    fund('nim', 3, null),
    fund('loanGrowth', 8, 30),
    fund('pb', null, 2),
    fund('capBn', 15000, null),
    above(50),
    ma50over200,
  ], hnxHose(3), NOTE_INVEST),
  preset('cashDividend', 'Cổ tức tiền mặt bền', [
    fund('divYield', 5, null),
    fund('cfoProfit', 0.8, null),
    fund('fcf', 0, null),
    fund('debtEq', null, 1),
  ], hnxHose(3), NOTE_INVEST),
];

// Presets sent to Telegram by default (spec 10).
export const TELEGRAM_DEFAULTS = ['breakoutT', 'quality'];

export const DEFAULT_BASE = { exchanges: ['HOSE', 'HNX', 'UPCOM'], minValueBn: 1 };

// Base (scope) and preset rules shared by the page, saved filter sets and the Telegram scanner.
export const EXCHANGES = ['HOSE', 'HNX', 'UPCOM'];
export const MAX_INDUSTRIES = 30;
const isObj = (x) => Boolean(x) && typeof x === 'object' && !Array.isArray(x);

// undefined = no industry filter. Otherwise a list of unique ICB level-2 codes (4 digits).
export const validIndustries = (x) => x === undefined
  || (Array.isArray(x) && x.length <= MAX_INDUSTRIES && x.every((v) => typeof v === 'string' && /^\d{4}$/.test(v)) && new Set(x).size === x.length);

export function validBase(b, { requireExchange = false } = {}) {
  return Boolean(b) && typeof b === 'object' && Array.isArray(b.exchanges) && b.exchanges.every((e) => EXCHANGES.includes(e))
    && (!requireExchange || b.exchanges.length > 0)
    && typeof b.minValueBn === 'number' && Number.isFinite(b.minValueBn) && b.minValueBn >= 0
    && validIndustries(b.industries);
}

// Same rules for saved sets and config/telegram.json, so what the page exports the scanner accepts.
export function validPreset(p) {
  if (!isObj(p) || typeof p.name !== 'string' || !p.name.trim()) return false;
  if (!validBase(p.base, { requireExchange: true })) return false;
  if (!Array.isArray(p.conditions) || p.conditions.length === 0) return false;
  // An all-off list would match every stock: treat it as a broken config rather than widen the result.
  if (!p.conditions.some((c) => isObj(c) && c.on === true)) return false;
  return p.conditions.every((c) => isObj(c) && typeof c.id === 'string' && typeof c.on === 'boolean' && validateCondition(c) === null);
}

// Fresh object from a validBase input: exchanges in EXCHANGES order, industries sorted, empty list dropped.
export function normBase(b) {
  const out = { exchanges: EXCHANGES.filter((e) => b.exchanges.includes(e)), minValueBn: b.minValueBn };
  if (Array.isArray(b.industries) && b.industries.length) out.industries = [...b.industries].sort();
  return out;
}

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
  vnindexMa: () => ({ op: 'above', n: 50, unit: 'D' }),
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

export function newCondition(type, overrides = {}) {
  if (!Object.hasOwn(DEFAULTS, type)) throw new Error(`Loại điều kiện không hợp lệ: ${type}`);
  const c = { id: freshId(), on: true, type, ...DEFAULTS[type]() };
  if (type === 'fund' && overrides && overrides.metric !== undefined) {
    if (!FUND_METRICS.includes(overrides.metric)) throw new Error(`Chỉ số không hợp lệ: ${overrides.metric}`);
    Object.assign(c, { metric: overrides.metric }, fundDefaults(overrides.metric));
  }
  return c;
}
