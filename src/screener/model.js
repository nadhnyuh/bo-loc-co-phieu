// Condition model: shapes, validation, presets. Pure logic, no I/O.
import { TICKER_FOREIGN_KEEP } from '../shared/foreign.js';

const MAX_BARS = 250;
const PRICE_OPS = ['above', 'below', 'crossUp', 'crossDown'];
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const isInt1 = (v) => isNum(v) && Number.isInteger(v) && v >= 1;
const isCross = (c) => c.op === 'crossUp' || c.op === 'crossDown';

export const MA_KINDS = ['sma', 'ema', 'wma', 'vwma'];
// Bars an MA of this kind needs: EMA needs 3n to converge, the others n.
export const maNeed = (kind, n) => (kind === 'ema' ? 3 * n : n);
// 'MA20' for sma (or missing kind), else 'EMA20'/'WMA20'/'VWMA20'; ' tuần'/' tháng' for W/M.
export function maLabel({ ma, n, unit }) {
  const kind = ma === undefined || ma === 'sma' ? 'MA' : String(ma).toUpperCase();
  return `${kind}${n}${unit === 'W' ? ' tuần' : unit === 'M' ? ' tháng' : ''}`;
}
// The two lines of a normalized maMa condition.
export const maLines = (c) => [{ ma: c.maA, n: c.a, unit: c.unitA }, { ma: c.maB, n: c.b, unit: c.unitB }];

export const UNITS_BY_TYPE = {
  priceMa: ['D', 'W', 'M'],
  maMa: ['D', 'W', 'M'],
  maRising: ['D', 'W', 'M'],
  priceMaDist: ['D', 'W', 'M'],
  priceChange: ['D', 'W', 'M'],
  breakHL: ['D', 'W', 'M'],
  rsiRange: [],
  rsiCrossUp: [],
  rsN: [],
  base: ['W', 'M'],
  volSpike: [],
  volHigh: [],
  closeNearHigh: [],
  rs: [],
  range52: [],
  fund: [],
  vnindexMa: ['D'],
  foreignNet: [],
  foreignPct: ['D'],
  volRatio: [],
  foreignDays: [],
};

// Growth conditions over n quarters / n years (step 4). `kind` q: the first n entries of f.gq[field] must all be in range;
// y: f.cagr[field][n - 1] is in range; a: the first n entries of f.yr[field] (4-quarter totals, newest year first) are all in range;
// s: the sum of those n entries is in range. n is an integer in [min, max] (stored as typed, clamped when read).
export const FUND_N = {
  epsQ: { kind: 'q', field: 'eps', noun: 'quý', min: 1, max: 8, def: 4 },
  profitQ: { kind: 'q', field: 'profit', noun: 'quý', min: 1, max: 8, def: 4 },
  revenueQ: { kind: 'q', field: 'revenue', noun: 'quý', min: 1, max: 8, def: 4 },
  roeQ: { kind: 'q', field: 'roe', noun: 'quý', min: 1, max: 8, def: 4 },
  gmQ: { kind: 'q', field: 'gm', noun: 'quý', min: 1, max: 8, def: 4 },
  nmQ: { kind: 'q', field: 'nm', noun: 'quý', min: 1, max: 8, def: 4 },
  epsCagr: { kind: 'y', field: 'eps', noun: 'năm', min: 1, max: 5, def: 3 },
  profitCagr: { kind: 'y', field: 'profit', noun: 'năm', min: 1, max: 5, def: 3 },
  revenueCagr: { kind: 'y', field: 'revenue', noun: 'năm', min: 1, max: 5, def: 3 },
  // Dividends by financial year: the n newest settled years (closedDivYear: up to Y-1 from July, up to Y-2 before), each in range; a year without a row counts as 0.
  cashDivYears: { kind: 'd', field: 'cash', noun: 'năm', min: 1, max: 5, def: 3 },
  stockDivYears: { kind: 'd', field: 'stock', noun: 'năm', min: 1, max: 5, def: 3 },
  profitYears: { kind: 'a', field: 'profit', noun: 'năm', min: 1, max: 5, def: 5 },
  roicQ: { kind: 'q', field: 'roic', noun: 'quý', min: 1, max: 8, def: 4 },
  fcfYears: { kind: 's', field: 'fcf', noun: 'năm', min: 1, max: 5, def: 3 },
};
const NEW_GROWTH = ['epsQ', 'profitQ', 'revenueQ', 'roeQ', 'gmQ', 'nmQ', 'epsCagr', 'profitCagr', 'revenueCagr']; // a fixed list: FUND_METRICS below is append-only
// n as the evaluator reads it: missing -> default, a number -> rounded and clamped; anything else (NaN, null, text) stays, so it shows as invalid.
export function clampN(metric, n) {
  const sp = FUND_N[metric];
  if (!sp) return n;
  if (n === undefined) return sp.def;
  return isNum(n) ? Math.min(sp.max, Math.max(sp.min, Math.round(n))) : n;
}

// Metric groups for the picker (spec 6.6). The 8 phase-2b codes keep their meaning.
export const FUND_GROUPS = [
  { label: 'Định giá', metrics: ['pe', 'pb', 'evEbitda', 'capBn', 'peg'] },
  { label: 'Hiệu quả', metrics: ['roe', 'roa', 'roic', 'grossMargin', 'netMargin'] },
  { label: 'Tăng trưởng', metrics: ['growth5y', 'epsGrowth', ...NEW_GROWTH, 'roicQ'] },
  { label: 'Chất lượng lợi nhuận', metrics: ['coreProfit', 'coreShare', 'corePe', 'profitYears'] },
  { label: 'Sức khoẻ tài chính', metrics: ['de', 'debtEq', 'ebitInt', 'netDebtEq', 'newCap'] },
  { label: 'Dòng tiền', metrics: ['cfo', 'fcf', 'cfoProfit', 'fcfYears'] },
  { label: 'Cổ tức', metrics: ['divYield', 'cashDivYears', 'stockDivYears'] },
  { label: 'Sở hữu', metrics: ['stateOwn', 'orgOwn'] },
  { label: 'Ngân hàng', metrics: ['npl', 'coverage', 'nim', 'cir', 'ldr', 'loanGrowth', 'provRate', 'writeoff'] },
];

// Metrics that still evaluate (saved filters use them) but are no longer offered when adding a condition.
export const FUND_HIDDEN = ['stockDiv3y'];

export const FUND_METRICS = [
  'pe', 'pb', 'roe', 'growth5y', 'de', 'ebitInt', 'divYield', 'capBn',
  'evEbitda', 'roa', 'epsGrowth', 'debtEq', 'grossMargin', 'netMargin', 'cfo', 'fcf', 'cfoProfit',
  'npl', 'coverage', 'nim', 'cir', 'ldr', 'loanGrowth', 'stockDiv3y',
  ...NEW_GROWTH, 'stateOwn', 'cashDivYears', 'stockDivYears', 'peg',
  'coreProfit', 'coreShare', 'corePe', 'profitYears', 'roic', 'roicQ', 'fcfYears',
  'netDebtEq', 'newCap', 'provRate', 'writeoff', 'orgOwn',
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
  epsQ: { min: 10, max: null }, profitQ: { min: 10, max: null }, revenueQ: { min: 10, max: null },
  roeQ: { min: 15, max: null }, gmQ: { min: 20, max: null }, nmQ: { min: 8, max: null },
  stateOwn: { min: null, max: 50 }, orgOwn: { min: null, max: 50 }, peg: { min: null, max: 1 }, cashDivYears: { min: 10, max: null }, stockDivYears: { min: 5, max: null },
  coreProfit: { min: 0, max: null }, coreShare: { min: 70, max: null }, corePe: { min: null, max: 15 }, profitYears: { min: 0, max: null }, roic: { min: 12, max: null }, roicQ: { min: 12, max: null }, fcfYears: { min: 0, max: null },
  epsCagr: { min: 15, max: null }, profitCagr: { min: 15, max: null }, revenueCagr: { min: 10, max: null },
  netDebtEq: { min: null, max: 0.5 }, newCap: { min: null, max: 5 }, provRate: { min: null, max: 35 }, writeoff: { min: null, max: 2 },
};
// The new growth metrics also start with their n; the old metrics never carry one.
export const fundDefaults = (metric) => ({
  ...(FUND_DEFAULT_ENDS[metric] || { min: null, max: null }),
  ...(FUND_N[metric] ? { n: FUND_N[metric].def } : {}),
});

// Condition types that no longer exist (removed from the app); saved filters may still carry them.
const REMOVED_TYPES = new Set(['bp']);
// -> { conditions, removed }: the list without removed-type conditions, and how many were dropped.
export function stripRemoved(list) {
  if (!Array.isArray(list)) return { conditions: list, removed: 0 };
  const conditions = list.filter((c) => !(c && typeof c === 'object' && REMOVED_TYPES.has(c.type)));
  return { conditions, removed: list.length - conditions.length };
}

// Old saved volSpike (milestone 1) has no op/n: means op '>=', n 20. Persisted shape: no other field is added.
export function normalizeCondition(c) {
  if (c && typeof c === 'object' && c.type === 'volSpike') {
    return { ...c, op: c.op === undefined ? '>=' : c.op, n: c.n === undefined ? 20 : c.n };
  }
  return c && typeof c === 'object' ? { ...c } : c;
}

// Normalized copy with the 3b read-time defaults filled in (missing ma = sma, period = 14, maMa per-line kind/unit).
// For validation and evaluation only: never store the result, so old saved conditions stay as the user left them.
export function withDefaults(raw) {
  const c = normalizeCondition(raw);
  if (!c || typeof c !== 'object') return c;
  switch (c.type) {
    case 'priceMa': case 'maRising': case 'priceMaDist':
      if (c.ma === undefined) c.ma = 'sma';
      break;
    case 'rsiRange': case 'rsiCrossUp':
      if (c.period === undefined) c.period = 14;
      break;
    case 'fund':
      if (FUND_N[c.metric]) c.n = clampN(c.metric, c.n);
      break;
    case 'maMa':
      if (c.maA === undefined) c.maA = 'sma';
      if (c.maB === undefined) c.maB = 'sma';
      if (c.unitA === undefined) c.unitA = c.unit;
      if (c.unitB === undefined) c.unitB = c.unit;
      break;
    case 'volRatio':
      if (c.short === undefined) c.short = 5;
      if (c.long === undefined) c.long = 20;
      break;
    default:
  }
  return c;
}

export function barsNeeded(raw) {
  const c = withDefaults(raw);
  switch (c.type) {
    case 'priceMa': return maNeed(c.ma, c.n) + (isCross(c) ? c.k : 0);
    case 'maMa': return Math.max(maNeed(c.maA, c.a), maNeed(c.maB, c.b));
    case 'maRising': return maNeed(c.ma, c.n) + c.lookback;
    case 'rsiRange': return c.period + 1;
    case 'rsiCrossUp': return c.period + 1 + c.k;
    case 'rsN': return c.n + 1;
    case 'base': return c.n;
    case 'volSpike': return c.n + 1;
    case 'volRatio': return c.long;
    case 'range52': return 250;
    case 'priceMaDist': return maNeed(c.ma, c.n);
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
  const c = withDefaults(raw);
  const ints = (...names) => names.every((k) => isInt1(c[k])) ? null : 'Nhập số nguyên ≥ 1';
  const unit = () => (UNITS_BY_TYPE[c.type] || []).includes(c.unit) ? null : UNIT_ERR;
  // Signed % range: an empty end (null) means "no limit"; at least one end is needed.
  const range = () => {
    const ok = (v) => v === null || isNum(v);
    if (!ok(c.min) || !ok(c.max)) return 'Nhập số hợp lệ';
    if (c.min === null && c.max === null) return 'Nhập ít nhất một đầu';
    return c.min === null || c.max === null || c.min <= c.max ? null : RANGE_ERR;
  };
  const kind = (v) => (MA_KINDS.includes(v) ? null : 'Loại MA không hợp lệ');
  const period = () => (isInt1(c.period) && c.period >= 2 && c.period <= 50 ? null : 'Chu kỳ RSI phải là số nguyên từ 2 đến 50');
  const emaErr = (v, n) => (v === 'ema' && isInt1(n) && 3 * n > MAX_BARS
    ? `EMA ${n} cần ${3 * n} nến, tối đa ${MAX_BARS} — dùng khung tuần hoặc giảm n` : null);
  let err;
  switch (c.type) {
    case 'priceMa':
      if (!PRICE_OPS.includes(c.op)) return 'Phép so sánh không hợp lệ';
      err = unit() || kind(c.ma) || ints('n', ...(isCross(c) ? ['k'] : [])) || emaErr(c.ma, c.n);
      break;
    case 'maMa': {
      if (c.op !== '>' && c.op !== '<' && c.op !== 'range') return 'Phép so sánh không hợp lệ';
      const units = UNITS_BY_TYPE.maMa;
      err = (units.includes(c.unitA) && units.includes(c.unitB) ? null : UNIT_ERR)
        || kind(c.maA) || kind(c.maB) || ints('a', 'b') || (c.op === 'range' ? range() : null)
        || emaErr(c.maA, c.a) || emaErr(c.maB, c.b);
      break;
    }
    case 'maRising':
      err = unit() || kind(c.ma) || ints('n', 'lookback') || emaErr(c.ma, c.n);
      break;
    case 'priceMaDist':
      err = unit() || kind(c.ma) || ints('n') || range() || emaErr(c.ma, c.n);
      break;
    case 'priceChange':
      err = unit() || ints('n') || range();
      break;
    case 'rsN':
      err = (isInt1(c.n) ? null : 'Nhập số nguyên ≥ 1')
        || (isNum(c.min) && c.min >= 1 && c.min <= 99 ? null : 'Hạng RS phải từ 1 đến 99');
      break;
    case 'base':
      err = unit() || (isInt1(c.n) && c.n >= 2 ? null : 'Nhập số nguyên ≥ 2')
        || (isNum(c.maxPct) && c.maxPct > 0 ? null : 'Biên độ nền phải > 0');
      break;
    case 'breakHL':
      if (c.dir !== 'high' && c.dir !== 'low') return 'Hướng phá không hợp lệ';
      if (c.scope !== 'n' && c.scope !== 'all') return 'Phạm vi không hợp lệ';
      err = unit() || (c.scope === 'all' ? (c.unit === 'D' ? null : UNIT_ERR) : ints('n', 'k'));
      break;
    case 'rsiRange':
      if (period()) return period();
      if (!isNum(c.min) || !isNum(c.max)) return 'Nhập số hợp lệ';
      if (c.min < 0 || c.max > 100 || c.min > c.max) return 'RSI cần 0 ≤ min ≤ max ≤ 100';
      return null;
    case 'rsiCrossUp':
      if (!isNum(c.level) || c.level < 0 || c.level > 100) return 'Mức RSI phải từ 0 đến 100';
      err = period() || ints('k');
      break;
    case 'volSpike':
      if (c.op !== '>=' && c.op !== '<=') return 'Phép so sánh không hợp lệ';
      if (!(isNum(c.mult) && c.mult > 0)) return 'Hệ số khối lượng phải > 0';
      err = ints('n');
      break;
    case 'volRatio':
      if (c.op !== '>=' && c.op !== '<=') return 'Phép so sánh không hợp lệ';
      if (!(isNum(c.value) && c.value > 0)) return 'Tỷ lệ khối lượng phải > 0';
      err = ints('short', 'long') || (c.short < c.long ? null : 'Số phiên ngắn phải nhỏ hơn số phiên dài');
      break;
    case 'volHigh':
      // n = 1 compares against no prior bar at all, which would always pass.
      err = isInt1(c.n) && c.n >= 2 ? null : 'Nhập số nguyên ≥ 2';
      break;
    case 'vnindexMa':
      if (c.op !== 'above' && c.op !== 'below') return 'Phép so sánh không hợp lệ';
      err = unit() || ints('n');
      break;
    case 'foreignNet':
      if (c.op !== '>=' && c.op !== '<=') return 'Phép so sánh không hợp lệ';
      if (!(isNum(c.n) && Number.isInteger(c.n) && c.n >= 1 && c.n <= TICKER_FOREIGN_KEEP)) return `Số phiên phải là số nguyên từ 1 đến ${TICKER_FOREIGN_KEEP}`;
      return isNum(c.value) ? null : 'Nhập số tỉ đồng hợp lệ';
    case 'foreignPct':
      if (c.op !== '>=' && c.op !== '<=') return 'Phép so sánh không hợp lệ';
      if (!(isNum(c.n) && Number.isInteger(c.n) && c.n >= 1 && c.n <= TICKER_FOREIGN_KEEP)) return `Số phiên phải là số nguyên từ 1 đến ${TICKER_FOREIGN_KEEP}`;
      return isNum(c.value) ? null : 'Nhập số % hợp lệ';
    case 'foreignDays':
      if (c.op !== '>=' && c.op !== '<=') return 'Phép so sánh không hợp lệ';
      if (!(isNum(c.n) && Number.isInteger(c.n) && c.n >= 1 && c.n <= TICKER_FOREIGN_KEEP)) return `Số phiên phải là số nguyên từ 1 đến ${TICKER_FOREIGN_KEEP}`;
      return isNum(c.value) && Number.isInteger(c.value) && c.value >= 0 && c.value <= c.n ? null : `Số phiên mua ròng phải là số nguyên từ 0 đến ${c.n}`;
    case 'closeNearHigh':
      return isNum(c.min) && c.min >= 0 && c.min <= 100 ? null : 'Vị trí đóng cửa phải từ 0 đến 100';
    case 'rs':
      return isNum(c.min) && c.min >= 0 && c.min <= 100 ? null : 'RS phải từ 0 đến 100';
    case 'fund': {
      if (!FUND_METRICS.includes(c.metric)) return 'Chỉ số không hợp lệ';
      const sp = FUND_N[c.metric];
      if (sp && !Number.isInteger(c.n)) return `Số ${sp.noun} phải từ ${sp.min} đến ${sp.max}`;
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
const vnBelow50 = { type: 'vnindexMa', op: 'below', n: 50, unit: 'D' };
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
  + 'nợ vay tăng vọt, ý kiến kiểm toán ngoại trừ), kèm giá đóng cửa tuần dưới MA40 tuần. Trang không có ý kiến kiểm toán: bạn tự xem trong báo cáo tài chính.';
// Every newer preset says what it looks for, where it is weak, and that it has no track record yet.
const UNTESTED = ' Chưa kiểm chứng bằng dữ liệu quá khứ: dùng để rút gọn danh sách cần xem, không phải tín hiệu mua.';

export const PRESETS = [
  preset('minervini', 'Xu hướng mạnh', [
    above(150),
    above(200),
    { type: 'maMa', a: 150, op: '>', b: 200, unit: 'D' },
    { type: 'maRising', n: 200, lookback: 22, unit: 'D' },
    { type: 'maMa', a: 50, op: '>', b: 150, unit: 'D' },
    above(50),
    { type: 'range52', fromLow: 1.3, fromHigh: 0.75 },
    rs(70),
  ], undefined, 'Tìm mã đang trong xu hướng tăng dài và khoẻ hơn phần lớn thị trường. Điểm yếu: không xét doanh nghiệp làm ăn ra sao, hay lọt mã đã tăng xa; '
    + 'phạm vi gồm cả UPCoM và mã chỉ giao dịch từ 1 tỉ/phiên, nên xem thanh khoản trước khi mua.'),
  preset('cross50', 'Vừa cắt MA50', [
    { type: 'priceMa', op: 'crossUp', n: 50, unit: 'D', k: 3 },
    vol(1.5),
  ], undefined, 'Tìm mã vừa vượt lên MA50 trong 3 phiên gần nhất. Điểm yếu: tín hiệu rất hay nhiễu khi giá đi ngang quanh MA50; khối lượng chỉ xét phiên cuối, '
    + 'có thể không phải phiên cắt lên; không xét xu hướng dài hay VN-Index.'),
  preset('rsiOversold', 'RSI quá bán trên MA200', [
    above(200),
    rsi(0, 35),
  ], undefined, 'Tìm mã bị bán mạnh trong ngắn hạn nhưng còn trên MA200. Điểm yếu: đây là mua lúc giá đang rơi, RSI thấp có thể còn thấp hơn; '
    + 'nên chờ giá ngừng giảm và tìm lý do bị bán trước khi xét.'),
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
  ], undefined, 'Tìm mã đang tăng, vừa nghỉ về gần MA20 với khối lượng nhỏ. Điểm yếu: không xét RS, MA200 hay VN-Index nên vẫn lọt mã yếu hơn thị trường; '
    + 'phạm vi gồm cả UPCoM và mã chỉ giao dịch từ 1 tỉ/phiên.'),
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
    fund('roic', 12, null),
  ], hnxHose(3), `${NOTE_INVEST} ROIC từ 12% để loại mã có ROE cao nhờ vay nợ. Lưu ý: bộ này không kiểm lãi có đến từ kinh doanh chính không; xem ô Chất lượng ở tab Mã để tránh mã lãi nhờ bán tài sản.`),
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
    fund('nim', 2.5, null),
    fund('loanGrowth', 8, 30),
    fund('pb', null, 2),
    fund('capBn', 15000, null),
    above(50),
    ma50over200,
  ], hnxHose(3), NOTE_INVEST),
  preset('cashDividend', 'Cổ tức tiền mặt cao', [
    fund('divYield', 5, null),
    fund('cfoProfit', 0.8, null),
    fund('fcf', 0, null),
    fund('debtEq', null, 1),
    { ...fund('fcfYears', 0, null), n: 3 },
  ], hnxHose(3), `${NOTE_INVEST} FCF cộng dồn 3 năm không âm để loại mã chia cổ tức nhờ vay hoặc nhờ một năm tốt; mã đang đầu tư lớn cũng có thể bị loại. Lưu ý: tỷ suất chỉ tính cổ tức 12 tháng gần nhất, chưa nói lên trả đều hay không. Muốn chắc hơn, thêm điều kiện "Cổ tức tiền mặt mỗi năm, n năm gần nhất".`),
  preset('profitAccel', 'Lợi nhuận tăng tốc', [
    { ...fund('profitQ', 20, null), n: 2 },
    { ...fund('revenueQ', 10, null), n: 2 },
    fund('coreShare', 70, null),
    fund('roe', 15, null),
    above(50),
    ma50over200,
    { type: 'range52', fromLow: 1.2, fromHigh: 0.8 },
    rs(70),
  ], hnxHose(3), 'Tìm doanh nghiệp tăng cả lợi nhuận lẫn doanh thu trong 2 quý liền, lãi chủ yếu từ kinh doanh chính, và giá đang khoẻ hơn '
    + 'phần lớn thị trường. Điểm yếu: ngành chu kỳ (thép, phân bón, chứng khoán) hay lọt vào đúng lúc lợi nhuận sắp đạt đỉnh. '
    + 'Không có ngân hàng, vì ngân hàng không có số liệu lợi nhuận cốt lõi.' + UNTESTED),
  preset('garp', 'Tăng trưởng giá hợp lý', [
    fund('peg', null, 1),
    fund('corePe', null, 15),
    fund('coreShare', 70, null),
    fund('roe', 15, null),
    fund('cfoProfit', 0.8, null),
    fund('debtEq', null, 1.5),
    above(200),
  ], hnxHose(3), 'Tìm mã có định giá thấp so với tốc độ tăng EPS 3 năm (PEG từ 1 trở xuống), lãi thật bằng tiền và nợ vừa phải. '
    + 'Điểm yếu: PEG dùng tăng trưởng đã qua, không phải dự báo; EPS 3 năm trước thấp bất thường sẽ làm PEG đẹp giả. '
    + 'Không có ngân hàng.' + UNTESTED),
  preset('foreignBuy', 'Khối ngoại gom', [
    { type: 'foreignNet', n: 20, op: '>=', value: 20 },
    { type: 'foreignPct', n: 20, op: '>=', value: 5 },
    chg(20, -5, 15),
    above(50),
  ], hnxHose(5), 'Tìm mã khối ngoại mua ròng 20 phiên từ 20 tỉ và từ 5% giá trị giao dịch, trong khi giá chưa chạy xa. '
    + 'Điểm yếu: khối ngoại ở Việt Nam thường mua theo đà giá, và một thoả thuận lớn hay đợt cơ cấu quỹ ETF cũng tạo ra con số này. '
    + 'Lúc khối ngoại bán ròng mạnh, bộ này có thể ra rất ít mã.' + UNTESTED),
  preset('tightBase', 'Nền chặt gần đỉnh', [
    { type: 'base', unit: 'W', n: 6, maxPct: 15 },
    { type: 'range52', fromLow: 1.25, fromHigh: 0.85 },
    { type: 'volSpike', op: '<=', mult: 1, n: 20 },
    ma50over200,
    rising200,
    rs(70),
  ], hnxHose(3), 'Tìm mã khoẻ đang đi ngang 6 tuần trong biên độ hẹp, gần đỉnh 52 tuần, khối lượng cạn dần. Đây là danh sách chờ: '
    + 'chờ giá vượt nền kèm khối lượng rồi mới xét. Điểm yếu: nền có thể gãy xuống, nhất là khi VN-Index yếu.' + UNTESTED),
  preset('assetValue', 'Rẻ theo tài sản, lãi đều', [
    fund('pb', null, 1),
    fund('roe', 8, null),
    { ...fund('profitYears', 0, null), n: 5 },
    fund('coreShare', 70, null),
    fund('cfo', 0, null),
    fund('debtEq', null, 0.8),
  ], hnxHose(3), 'Tìm doanh nghiệp giá thị trường không cao hơn giá trị sổ sách, 5 năm gần nhất không năm nào lỗ, nợ vay thấp và lãi từ kinh doanh chính. '
    + 'Điểm yếu: rẻ có thể rẻ mãi nếu không có gì thay đổi; giá trị sổ sách có thể gồm tồn kho hay phải thu khó thu hồi. '
    + 'Bộ này không nhìn giá, nên xem thêm điểm Kỹ thuật ở tab Mã. Không có ngân hàng.' + UNTESTED),
  preset('cycleTurn', 'Chu kỳ vừa hồi', [
    fund('pb', null, 1.5),
    fund('roe', null, 12),
    fund('coreShare', 70, null),
    { ...fund('profitQ', 20, null), n: 2 },
    { ...fund('revenueQ', 5, null), n: 2 },
    fund('debtEq', null, 1.5),
    { type: 'priceMa', op: 'above', n: 40, unit: 'W', k: 3 },
    { type: 'maRising', n: 50, lookback: 20, unit: 'D' },
  ], hnxHose(3), 'Tìm doanh nghiệp ngành chu kỳ (thép, hoá chất, vận tải…) có lợi nhuận và doanh thu vừa tăng lại 2 quý liền, ROE còn thấp và định giá theo sổ sách chưa cao, '
    + 'giá đã lên trên MA40 tuần. Điểm yếu: 2 quý tăng có thể chỉ do nền năm trước thấp; mã chuyển từ lỗ sang lãi có thể bị sót. '
    + 'P/E của nhóm này thường cao nhất lúc đáy, nên đừng loại chỉ vì P/E cao. Không có ngân hàng.' + UNTESTED),
  preset('weakMarket', 'Khoẻ khi thị trường yếu', [
    vnBelow50,
    above(50),
    ma50over200,
    rs(80),
    { type: 'range52', fromLow: 1.25, fromHigh: 0.85 },
    chg(20, 0, 15),
    dist(20, -3, 8),
  ], hnxHose(5), 'Tìm mã vẫn giữ xu hướng tăng trong lúc VN-Index nằm dưới MA50: giá trên MA50, gần đỉnh 52 tuần, 20 phiên qua không giảm. Khi thị trường hồi, '
    + 'nhóm này đáng xem trước. VN-Index lên lại trên MA50 thì bộ này trống, đó là cố ý. Điểm yếu: thị trường giảm sâu thì mã khoẻ thường giảm sau cùng chứ không thoát; '
    + 'giá có thể đứng vững chỉ vì ít người bán hoặc nhờ một tin riêng. Mua ngược thị trường nên đi tiền nhỏ hơn, hoặc chờ VN-Index ngừng giảm.' + UNTESTED),
  preset('netCashDiv', 'Tiền mặt ròng & Cổ tức đều', [
    fund('netDebtEq', null, 0),
    { ...fund('cashDivYears', 10, null), n: 3 },
    fund('divYield', 5, null),
    { ...fund('fcfYears', 0, null), n: 3 },
    fund('coreShare', 70, null),
    above(200),
  ], hnxHose(3), 'Tìm doanh nghiệp có tiền mặt nhiều hơn nợ vay, trả cổ tức tiền mặt đều 3 năm liền từ 10% mệnh giá, tỷ suất từ 5%, dòng tiền tự do 3 năm không âm, '
    + 'lãi từ kinh doanh chính và giá trên MA200. Điểm yếu: doanh nghiệp giữ nhiều tiền nhưng ít tái đầu tư có thể tăng trưởng chậm; cổ tức quá khứ không đảm bảo tương lai. '
    + 'Không có ngân hàng, chứng khoán, bảo hiểm.' + UNTESTED),
  preset('cleanGrowth', 'Tăng trưởng sạch', [
    { ...fund('profitQ', 15, null), n: 2 },
    { ...fund('revenueQ', 10, null), n: 2 },
    fund('roic', 12, null),
    fund('cfoProfit', 0.8, null),
    fund('coreShare', 70, null),
    fund('newCap', null, 5),
    above(50),
  ], hnxHose(3), 'Tìm doanh nghiệp tăng trưởng cả lợi nhuận và doanh thu 2 quý liên tiếp, ROIC từ 12%, lãi thu được bằng tiền thật, chủ yếu từ kinh doanh chính, '
    + 'ít pha loãng vốn mới và giá trên MA50. Điểm yếu: không giới hạn định giá P/E nên có thể lọt mã đã đắt; '
    + 'không có ngân hàng, chứng khoán, bảo hiểm.' + UNTESTED),
  preset('vcp', 'VCP (Siết nền cạn vol)', [
    { type: 'base', unit: 'W', n: 6, maxPct: 15 },
    { type: 'volRatio', op: '<=', short: 5, long: 20, value: 0.75 },
    { type: 'rsN', n: 63, min: 80 },
    dist(20, -2, 5),
    vnAbove50,
  ], hnxHose(3), 'Tìm mã khoẻ (RS 63 phiên từ 80) đang đi ngang siết nền 6 tuần trong biên độ ≤ 15%, khối lượng 5 phiên gần nhất cạn dưới 0,75 lần trung bình 20 phiên, '
    + 'giá bám sát MA20 khi thị trường trên MA50. Điểm yếu: nền chặt có thể gãy xuống nếu không có phiên bứt phá kèm khối lượng; chỉ dùng làm danh sách theo dõi chờ điểm nổ.' + UNTESTED),
];

export const DEFAULT_BASE = { exchanges: ['HOSE', 'HNX', 'UPCOM'], minValueBn: 1 };

// Base (scope) and preset rules shared by the page, saved and synced filter sets.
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

// Same rules for saved, imported and synced sets.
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
    const c = withDefaults(raw);
    if (c.type === 'breakHL' && c.scope === 'all') out.add('M');
    else if (c.type === 'fund') { if (c.metric !== 'capBn') out.add('F'); }
    else if (c.type === 'maMa') {
      for (const u of [c.unitA, c.unitB]) if (u === 'W' || u === 'M') out.add(u);
    } else if ((UNITS_BY_TYPE[c.type] || []).length && (c.unit === 'W' || c.unit === 'M')) out.add(c.unit);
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
  rsN: () => ({ n: 63, min: 80 }),
  base: () => ({ n: 6, unit: 'W', maxPct: 15 }),
  range52: () => ({ fromLow: 1.3, fromHigh: 0.75 }),
  priceMaDist: () => ({ n: 20, unit: 'D', min: -3, max: 0 }),
  volHigh: () => ({ n: 20 }),
  breakHL: () => ({ dir: 'high', scope: 'n', n: 20, k: 1, unit: 'D' }),
  priceChange: () => ({ n: 5, unit: 'D', min: 5, max: 100 }),
  closeNearHigh: () => ({ min: 70 }),
  vnindexMa: () => ({ op: 'above', n: 50, unit: 'D' }),
  fund: () => ({ metric: 'roe', ...fundDefaults('roe') }),
  foreignNet: () => ({ n: 20, op: '>=', value: 0 }),
  foreignPct: () => ({ n: 20, op: '>=', value: 5 }),
  volRatio: () => ({ op: '<=', short: 5, long: 20, value: 0.75 }),
  foreignDays: () => ({ n: 10, op: '>=', value: 7 }),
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
