// DOM rendering helpers. Connector data only ever reaches the DOM through textContent.
import { fmtNum, fmtPct, fmtDate } from '../shared/format.js';
import { UNITS_BY_TYPE, FUND_GROUPS, FUND_HIDDEN, FUND_N, clampN, withDefaults, fundDefaults, validateCondition, maLabel, maLines } from '../screener/model.js';
import { maCondOf, POSITIVE_ONLY, OVER_EQUITY } from '../screener/evaluate.js';
import { FOOTNOTE } from '../screener/comment.js';
import { sumLast, FOREIGN_KEEP, FOREIGN_DEFAULT_N, TICKER_FOREIGN_KEEP } from '../shared/foreign.js';

export function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === false || v == null) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  for (const kid of kids.flat()) {
    if (kid == null || kid === false) continue;
    el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
  return el;
}

// ---- formatting (vi-VN): shared with the scanner via src/shared/format.js ----
const fin = (x) => typeof x === 'number' && Number.isFinite(x);

// Strict number parsing for inputs. A blank field is NaN (never 0), so it validates as an error.
export function parseNum(text) {
  const s = String(text).trim().replace(',', '.');
  return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : NaN;
}

// ---- "Thêm điều kiện" picker ----
export function addTypeGroups() {
  const tech = Object.keys(TYPE_LABELS).filter((t) => t !== 'fund' && t !== 'vnindexMa').map((t) => [t, TYPE_LABELS[t]]);
  return [
    { label: 'Kỹ thuật', items: tech },
    ...FUND_GROUPS.map((g) => ({ label: `Cơ bản · ${g.label}`, items: g.metrics.map((m) => [`fund:${m}`, FUND_INFO[m].label]) })),
    { label: 'Thị trường', items: [['vnindexMa', TYPE_LABELS.vnindexMa]] },
  ];
}

// ---- grouping of the condition cards (display only: the saved list keeps its order) ----
const METRIC_GROUP = new Map(FUND_GROUPS.flatMap((g) => g.metrics.map((m) => [m, `Cơ bản · ${g.label}`])));
METRIC_GROUP.set('stockDiv3y', 'Cơ bản · Cổ tức'); // hidden from the picker, still evaluated
const GROUP_ORDER = ['Kỹ thuật', ...FUND_GROUPS.map((g) => `Cơ bản · ${g.label}`), 'Cơ bản · Khác', 'Thị trường', 'Khác'];
/** The same groups as a folder tree: Kỹ thuật, Chỉ số cơ bản (one sub-folder per metric group), Thị trường. */
export function addTree() {
  const PREFIX = 'Cơ bản · ';
  const tree = [];
  for (const g of addTypeGroups()) {
    if (!g.label.startsWith(PREFIX)) { tree.push(g); continue; }
    let fund = tree.find((x) => x.groups);
    if (!fund) tree.push(fund = { label: 'Chỉ số cơ bản', groups: [] });
    fund.groups.push({ label: g.label.slice(PREFIX.length), items: g.items });
  }
  return tree;
}

export function condGroupLabel(c) {
  if (c.type === 'fund') return METRIC_GROUP.get(c.metric) ?? 'Cơ bản · Khác';
  if (c.type === 'vnindexMa') return 'Thị trường';
  return Object.hasOwn(TYPE_LABELS, c.type) ? 'Kỹ thuật' : 'Khác';
}
// -> [{ label, conds }] in the fixed group order; inside a group the conditions keep their relative order.
export function groupConds(list) {
  const by = new Map();
  for (const c of list) {
    const k = condGroupLabel(c);
    if (!by.has(k)) by.set(k, []);
    by.get(k).push(c);
  }
  return GROUP_ORDER.filter((k) => by.has(k)).map((k) => ({ label: k, conds: by.get(k) }));
}
// Quick clear: 'all' empties the list, 'off' keeps only conditions that are switched on, 'group' drops one heading's cards.
// Returns a new array; an unknown mode or group changes nothing.
export function removeConds(list, { mode, group } = {}) {
  if (mode === 'all') return [];
  if (mode === 'off') return list.filter((c) => c.on);
  if (mode === 'group') return list.filter((c) => condGroupLabel(c) !== group);
  return list.slice();
}
// Card title: the full name of the chosen fundamental (it wraps; a <select> cannot), else the type name.
export const condTitle = (c) => (c.type === 'fund' && FUND_INFO[c.metric]?.label) || TYPE_LABELS[c.type];

export function parseAddValue(v) {
  const i = v.indexOf(':');
  if (i < 0) return { type: v, overrides: {} };
  const type = v.slice(0, i);
  return { type, overrides: type === 'fund' ? { metric: v.slice(i + 1) } : {} };
}

// ---- condition editor ----
export const TYPE_LABELS = {
  priceMa: 'Giá so với MA',
  maMa: 'MA so với MA',
  maRising: 'MA đang dốc lên',
  rsiRange: 'RSI trong khoảng',
  rsiCrossUp: 'RSI vừa cắt lên mức',
  volSpike: 'Khối lượng so với TB',
  rs: 'RS (TCBS) tối thiểu',
  range52: 'Vị trí trong biên 52 tuần',
  priceMaDist: 'Giá cách MA (%)',
  volHigh: 'KL cao nhất N phiên',
  breakHL: 'Phá đỉnh/đáy',
  priceChange: 'Tăng/giảm N phiên (%)',
  closeNearHigh: 'Đóng cửa gần đỉnh phiên',
  fund: 'Chỉ số cơ bản',
  vnindexMa: 'VN-Index so với MA',
  rsN: 'RS n phiên (hạng %)',
  base: 'Nền tích luỹ',
  foreignNet: 'Khối ngoại ròng n phiên',
  foreignPct: 'Khối ngoại ròng / GTGD n phiên (%)',
  volRatio: 'Tỷ lệ KL TB ngắn / dài',
  foreignDays: 'Số phiên khối ngoại mua ròng',
};
const UNIT_LABEL = { D: 'Ngày', W: 'Tuần', M: 'Tháng' };
// The units a type offers, as [value, label] pairs; none for unit-less types.
export const unitOptions = (type) => (UNITS_BY_TYPE[type] || []).map((u) => [u, UNIT_LABEL[u]]);
const unitField = (c) => ({ key: 'unit', sel: unitOptions(c.type) });
// Structural fields change which inputs the row shows, so the row is rebuilt.
const STRUCTURAL = new Set(['op', 'scope', 'unit', 'metric']);
const MA_SEL = [['sma', 'SMA'], ['ema', 'EMA'], ['wma', 'WMA'], ['vwma', 'VWMA']];
const maSel = (key) => ({ key, sel: MA_SEL });
const COUNT_NOUN = { D: 'phiên', W: 'tuần', M: 'tháng' };
const nounOf = (c) => COUNT_NOUN[c.unit] || 'phiên';
const SEL_ARIA = {
  metric: 'Chỉ số', dir: 'Đỉnh hoặc đáy', scope: 'Phạm vi', unit: 'Khung thời gian', op: 'So sánh',
  ma: 'Loại MA', maA: 'Loại MA thứ nhất', maB: 'Loại MA thứ hai', unitA: 'Khung MA thứ nhất', unitB: 'Khung MA thứ hai',
};
const PRICE_OPS = [['above', 'Giá trên'], ['below', 'Giá dưới'], ['crossUp', 'Giá vừa cắt lên'], ['crossDown', 'Giá vừa cắt xuống']];
const isCross = (c) => c.op === 'crossUp' || c.op === 'crossDown';
// Fundamentals: label and unit per metric. A unit starting with % sits after each number.
export const FUND_INFO = {
  pe: { label: 'P/E', unit: 'lần' },
  pb: { label: 'P/B', unit: 'lần' },
  evEbitda: { label: 'EV/EBITDA', unit: 'lần' },
  capBn: { label: 'Vốn hoá', unit: 'tỉ đồng' },
  roe: { label: 'ROE', unit: '%' },
  roa: { label: 'ROA', unit: '%' }, roic: { label: 'ROIC', unit: '%' },
  grossMargin: { label: 'Biên lợi nhuận gộp', unit: '%' },
  netMargin: { label: 'Biên lợi nhuận ròng', unit: '%' },
  growth5y: { label: 'Tăng trưởng LN 5 năm', unit: '%/năm' },
  epsGrowth: { label: 'Tăng trưởng EPS', unit: '%' },
  de: { label: 'Nợ/Vốn chủ', unit: 'lần' },
  debtEq: { label: 'Nợ vay/Vốn chủ', unit: 'lần' },
  ebitInt: { label: 'EBIT/lãi vay', unit: 'lần' },
  cfo: { label: 'Dòng tiền kinh doanh (4 quý)', unit: 'tỉ đồng' },
  fcf: { label: 'Dòng tiền tự do (4 quý)', unit: 'tỉ đồng' },
  cfoProfit: { label: 'Dòng tiền KD/Lợi nhuận', unit: 'lần' },
  divYield: { label: 'Cổ tức', unit: '%' },
  stockDiv3y: { label: 'Cổ tức cổ phiếu 3 năm', unit: '%' },
  npl: { label: 'Nợ xấu', unit: '%' },
  coverage: { label: 'Bao phủ nợ xấu', unit: '%' },
  nim: { label: 'NIM', unit: '%' },
  cir: { label: 'CIR', unit: '%' },
  ldr: { label: 'LDR', unit: '%' },
  loanGrowth: { label: 'Tăng trưởng tín dụng', unit: '%' },
  // Step 4 (n quarters / n years). `col` is the short name used in the condition text and the result column.
  epsQ: { label: 'Tăng trưởng EPS cùng kỳ, n quý liên tiếp', col: 'TT EPS cùng kỳ', unit: '%' },
  profitQ: { label: 'Tăng trưởng LNST cùng kỳ, n quý liên tiếp', col: 'TT LNST cùng kỳ', unit: '%' },
  revenueQ: { label: 'Tăng trưởng doanh thu cùng kỳ, n quý liên tiếp', col: 'TT doanh thu cùng kỳ', unit: '%' },
  roeQ: { label: 'ROE n quý liên tiếp', col: 'ROE', unit: '%' },
  roicQ: { label: 'ROIC n quý liên tiếp', col: 'ROIC', unit: '%' },
  gmQ: { label: 'Biên lãi gộp n quý liên tiếp', col: 'Biên lãi gộp', unit: '%' },
  nmQ: { label: 'Biên lãi ròng n quý liên tiếp', col: 'Biên lãi ròng', unit: '%' },
  cashDivYears: { label: 'Cổ tức tiền mặt mỗi năm, n năm gần nhất (% mệnh giá)', col: 'Cổ tức tiền mặt mỗi năm', unit: '%' },
  stockDivYears: { label: 'Cổ tức cổ phiếu mỗi năm, n năm gần nhất (%)', col: 'Cổ tức cổ phiếu mỗi năm', unit: '%' },
  coreProfit: { label: 'LN cốt lõi 4 quý (trước thuế)', unit: 'tỉ đồng' },
  coreShare: { label: 'Tỉ trọng LN cốt lõi / LN trước thuế', unit: '%' },
  corePe: { label: 'P/E theo LN cốt lõi', unit: 'lần' },
  profitYears: { label: 'LNST mỗi năm (4 quý), n năm gần nhất', col: 'LNST mỗi năm', unit: 'tỉ đồng' },
  fcfYears: { label: 'FCF cộng dồn n năm gần nhất', col: 'FCF cộng dồn', unit: 'tỉ đồng' },
  peg: { label: 'PEG (P/E ÷ tăng trưởng EPS 3 năm)', unit: 'lần' },
  stateOwn: { label: 'Sở hữu nhà nước (ước tính, %)', unit: '%' },
  orgOwn: { label: 'Sở hữu tổ chức (ước tính, %)', unit: '%' },
  epsCagr: { label: 'Tăng trưởng kép EPS n năm', col: 'TT kép EPS', unit: '%/năm' },
  profitCagr: { label: 'Tăng trưởng kép LNST n năm', col: 'TT kép LNST', unit: '%/năm' },
  revenueCagr: { label: 'Tăng trưởng kép doanh thu n năm', col: 'TT kép doanh thu', unit: '%/năm' },
  netDebtEq: { label: 'Nợ vay ròng/Vốn chủ', unit: 'lần' },
  newCap: { label: 'Vốn mới / Vốn chủ (4 quý)', unit: '%' },
  provRate: { label: 'Dự phòng/LN trước dự phòng', unit: '%' },
  writeoff: { label: 'Tỷ lệ xoá nợ', unit: '%' },
};
const BANK_NOTE = 'Ngân hàng không có số liệu này — sẽ tính là thiếu dữ liệu';
const BANK_ONLY_NOTE = 'Chỉ có ở ngân hàng — mã khác sẽ tính là thiếu dữ liệu';
const NON_BANK = new Set(['de', 'debtEq', 'ebitInt', 'grossMargin', 'netMargin', 'cfo', 'fcf', 'cfoProfit', 'gmQ', 'nmQ', 'coreProfit', 'coreShare', 'corePe', 'roic', 'roicQ', 'fcfYears', 'netDebtEq']);
const LOWEST_NOTE = 'Cột kết quả hiện giá trị thấp nhất trong n quý';
const LOWEST_YEARS_NOTE = 'Cột kết quả hiện giá trị thấp nhất trong n năm; chỉ tính năm tài chính đã chốt cổ tức (không tính năm hiện tại; trước 1/7 cũng chưa tính năm ngoái vì nhiều công ty chưa chia xong), năm không chia = 0';
const YEARS_NOTE = 'Mỗi năm = 4 quý liền nhau tính lùi từ quý mới nhất; để ≥ 0 là không lỗ năm nào. Cột kết quả hiện năm thấp nhất';
const FCF_YEARS_NOTE = 'FCF (dòng tiền tự do) = dòng tiền kinh doanh trừ chi đầu tư. Cộng cả n năm, mỗi năm = 4 quý liền nhau tính lùi từ quý mới nhất; để ≥ 0 là tính chung cả giai đoạn công ty tự nuôi được mình, một năm đầu tư lớn có thể được các năm khác bù lại. Cột kết quả hiện tổng';
const CORE_NOTE = 'LN cốt lõi = LN gộp − chi phí bán hàng, quản lý − lãi vay (trước thuế, không tính thu nhập tài chính, công ty liên kết, thu nhập khác)';
const ROIC_NOTE = 'ROIC = LN hoạt động 4 quý sau thuế / vốn đầu tư bình quân (vốn chủ + nợ vay). Mình không trừ tiền mặt, nên công ty giữ nhiều tiền sẽ ra thấp hơn thực lực. Công ty chứng khoán, bảo hiểm cũng không có số liệu này';
const ROIC_Q_NOTE = 'Mỗi quý tính ROIC trên 4 quý liền trước nó, nên quý cạnh nhau chồng số liệu: đặt 4 quý là nhìn lại gần 2 năm. Quý nào thiếu số liệu thì không đạt. Công ty chứng khoán, bảo hiểm cũng không có số liệu này';
const NET_DEBT_NOTE = 'Nợ vay ròng/Vốn chủ = (nợ vay − tiền mặt − đầu tư ngắn hạn) / vốn chủ; số âm nghĩa là tiền mặt lớn hơn nợ vay. Công ty chứng khoán, bảo hiểm cũng không có số liệu này';
const NEW_CAP_NOTE = 'Ước tính vốn mới 4 quý (% vốn chủ đầu kỳ), ngoài phần lãi giữ lại. Cổ tức tiền mặt làm số này giảm; sáp nhập có thể làm tăng';
const PEG_NOTE = 'PEG = P/E ÷ tăng trưởng kép EPS 3 năm (%/năm; số EPS của TCBS chia theo số cổ phiếu hiện tại nên gần bằng tăng trưởng LNST, chưa tính pha loãng). Khác "TT EPS %" (EPS quý mới nhất so cùng kỳ), nên hai số có thể lệch nhau';
const EPS_CAGR_NOTE = 'Số EPS của TCBS chia theo số cổ phiếu hiện tại, nên gần bằng TT kép LNST';
const BANK_ONLY = new Set(['npl', 'coverage', 'nim', 'cir', 'ldr', 'loanGrowth', 'provRate', 'writeoff']);
const FOREIGN_NET_NOTE = `Ước tính = KL ròng khối ngoại × giá đóng cửa từng phiên. Tối đa ${TICKER_FOREIGN_KEEP} phiên.`;
const FOREIGN_PCT_NOTE = `Ước tính = KN ròng (KL ròng × giá đóng cửa) chia tổng GTGD cùng n phiên. Tối đa ${TICKER_FOREIGN_KEEP} phiên.`;
const FOREIGN_DAYS_NOTE = `Đếm số phiên có giá trị mua ròng khối ngoại > 0. Tối đa ${TICKER_FOREIGN_KEEP} phiên.`;
// A fixed hint under a row, or null.
export function rowNote(c) {
  if (c.type === 'foreignNet') return FOREIGN_NET_NOTE;
  if (c.type === 'foreignPct') return FOREIGN_PCT_NOTE;
  if (c.type === 'foreignDays') return FOREIGN_DAYS_NOTE;
  if (c.type !== 'fund') return null;
  if (c.metric === 'peg') return PEG_NOTE;
  if (c.metric === 'epsCagr') return EPS_CAGR_NOTE;
  if (c.metric === 'orgOwn') return 'Ước tính từ danh sách cổ đông lớn TCBS công bố (gồm cả tổ chức nhà nước/nước ngoài là cổ đông lớn)';
  const bank = NON_BANK.has(c.metric) ? BANK_NOTE : BANK_ONLY.has(c.metric) ? BANK_ONLY_NOTE : null;
  const kind = FUND_N[c.metric]?.kind;
  const note = c.metric === 'roicQ' ? `${LOWEST_NOTE}. ${ROIC_Q_NOTE}` : c.metric === 'fcfYears' ? FCF_YEARS_NOTE : kind === 'q' ? LOWEST_NOTE : kind === 'd' ? LOWEST_YEARS_NOTE : kind === 'a' ? YEARS_NOTE
    : ['coreProfit', 'coreShare', 'corePe'].includes(c.metric) ? CORE_NOTE : c.metric === 'roic' ? ROIC_NOTE : c.metric === 'netDebtEq' ? NET_DEBT_NOTE : c.metric === 'newCap' ? NEW_CAP_NOTE : null;
  return note ? (bank ? `${note}. ${bank}` : note) : bank;
}
// n written the way the condition reads it: clamped, '?' while mistyped.
const nText = (c) => { const n = withDefaults(c).n; return Number.isFinite(n) ? vn(n) : '?'; };
// Name of a growth condition inside its sentence: 'TT EPS cùng kỳ 4 quý liên tiếp', 'TT kép EPS 3 năm'.
const growthName = (c) => {
  const sp = FUND_N[c.metric];
  const base = `${FUND_INFO[c.metric].col} ${nText(c)} ${sp.noun}`;
  return sp.kind === 'q' ? `${base} liên tiếp` : ['d', 'a', 's'].includes(sp.kind) ? `${base} gần nhất` : base;
};
// On leaving the n box: a number is rounded and clamped into range (the box then shows it). Returns the n, or null when nothing was done.
export function commitN(c) {
  if (c.type !== 'fund' || !FUND_N[c.metric] || !Number.isFinite(c.n)) return null;
  c.n = clampN(c.metric, c.n);
  return c.n;
}
// Money fields (tỉ đồng) are written the vi-VN way: dots group thousands, a comma is the decimal;
// a leading minus is allowed (cash flows can be negative).
export function parseCapBn(text) {
  const s = String(text).trim();
  if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) return Number(s.replace(/\./g, '').replace(',', '.'));
  return /^-?\d+(,\d+)?$/.test(s) ? Number(s.replace(',', '.')) : NaN;
}
// Metrics whose input is an amount in tỉ đồng.
export const MONEY_METRICS = new Set(['capBn', 'cfo', 'fcf']);
// An input's text to a number; a field marked blank maps an empty input to null (no limit).
// Money metrics (capBn, cfo, fcf) use vi-VN grouping; every other field keeps parseNum.
export const readField = (f, text, metric) => {
  if (f.blank && String(text).trim() === '') return null;
  return MONEY_METRICS.has(metric) ? parseCapBn(text) : parseNum(text);
};
// What a row's input shows: the user's raw text while it is invalid, else the stored number.
const rawText = new WeakMap(); // condition -> { key: text }, in-session only
export function fieldText(c, key) {
  const raw = rawText.get(c)?.[key];
  if (raw !== undefined && !Number.isFinite(c[key])) return raw;
  return Number.isFinite(c[key]) ? String(c[key]).replace('.', ',') : '';
}
export function noteRaw(c, key, text) {
  const m = rawText.get(c) || {};
  m[key] = text;
  rawText.set(c, m);
}
// The metric picker of a fund row. A metric kept only for saved filters (FUND_HIDDEN) is listed only on the rows that already use it.
function metricField(c) {
  const shown = (g) => (FUND_HIDDEN.includes(c.metric) && g.label === 'Cổ tức' ? [...g.metrics, c.metric] : g.metrics);
  return { key: 'metric', sel: FUND_GROUPS.flatMap(shown).map((m) => [m, FUND_INFO[m].label]),
    groups: FUND_GROUPS.map((g) => ({ label: g.label, items: shown(g).map((m) => [m, FUND_INFO[m].label]) })) };
}
export const editorFields = (c) => SCHEMA[c.type](c);
const SCHEMA = {
  priceMa: (c) => [{ key: 'op', sel: PRICE_OPS }, maSel('ma'), { key: 'n', aria: 'Chu kỳ MA' }, unitField(c), ...(isCross(c) ? [{ key: 'k', label: 'trong' }, { text: nounOf(c) }] : [])],
  maMa: (c) => [
    maSel('maA'), { key: 'a', aria: 'Chu kỳ MA thứ nhất' }, { key: 'unitA', sel: unitOptions('maMa') },
    { key: 'op', sel: [['>', '>'], ['<', '<'], ['range', 'khoảng %']] },
    maSel('maB'), { key: 'b', aria: 'Chu kỳ MA thứ hai' }, { key: 'unitB', sel: unitOptions('maMa') },
    ...(c.op === 'range' ? [{ key: 'min', label: 'từ', blank: true, sign: true }, { text: '%' }, { key: 'max', label: 'đến', blank: true, sign: true }, { text: '%' }] : []),
  ],
  maRising: (c) => [maSel('ma'), { key: 'n', aria: 'Chu kỳ MA' }, { key: 'lookback', label: 'so với' }, { text: `${nounOf(c)} trước` }, unitField(c)],
  rsiRange: () => [{ key: 'period', label: 'chu kỳ' }, { key: 'min', label: 'Từ' }, { key: 'max', label: 'đến' }],
  rsiCrossUp: () => [{ key: 'period', label: 'chu kỳ' }, { key: 'level', label: 'Mức' }, { key: 'k', label: 'trong' }, { text: 'phiên' }],
  volSpike: () => [{ key: 'op', sel: [['>=', 'KL ≥'], ['<=', 'KL ≤']] }, { key: 'mult', aria: 'Hệ số khối lượng' }, { text: '× TB' }, { key: 'n', aria: 'Số phiên trung bình' }, { text: 'phiên trước' }],
  rs: () => [{ key: 'min', label: 'RS ≥' }],
  rsN: () => [{ key: 'n', aria: 'Số phiên' }, { text: 'phiên, hạng ≥' }, { key: 'min', aria: 'Hạng tối thiểu' }],
  base: (c) => [{ key: 'n', aria: 'Số nến của nền' }, unitField(c), { key: 'maxPct', label: 'biên độ ≤' }, { text: '%' }],
  range52: () => [{ key: 'fromLow', label: 'Giá ≥' }, { text: '× đáy 52t,' }, { key: 'fromHigh', label: '≥' }, { text: '× đỉnh 52t' }],
  priceMaDist: (c) => [maSel('ma'), { key: 'n', aria: 'Chu kỳ MA' }, unitField(c), { key: 'min', label: 'từ', blank: true, sign: true }, { text: '%' }, { key: 'max', label: 'đến', blank: true, sign: true }, { text: '%' }],
  volHigh: () => [{ key: 'n', label: 'KL cao nhất' }, { text: 'phiên' }],
  breakHL: (c) => [
    { key: 'dir', sel: [['high', 'Đỉnh'], ['low', 'Đáy']] },
    { key: 'scope', sel: [['n', 'N phiên'], ['all', 'Lịch sử (~20 năm)']] },
    ...(c.scope === 'all' ? [] : [{ key: 'n', label: 'N' }, unitField(c), { key: 'k', label: 'trong' }, { text: nounOf(c) }]),
  ],
  priceChange: (c) => [{ key: 'n', label: 'N' }, unitField(c), { key: 'min', label: 'từ', blank: true, sign: true }, { text: '%' }, { key: 'max', label: 'đến', blank: true, sign: true }, { text: '%' }],
  closeNearHigh: () => [{ key: 'min', label: 'Vị trí ≥' }, { text: '% biên độ phiên' }],
  foreignNet: () => [{ key: 'n', aria: 'Số phiên' }, { text: 'phiên, ròng' }, { key: 'op', sel: [['>=', '≥'], ['<=', '≤']] }, { key: 'value', aria: 'Giá trị tỉ đồng', sign: true }, { text: 'tỉ đồng' }],
  foreignPct: () => [{ key: 'n', aria: 'Số phiên' }, { text: 'phiên, ròng' }, { key: 'op', sel: [['>=', '≥'], ['<=', '≤']] }, { key: 'value', aria: 'Phần trăm GTGD', sign: true }, { text: '% GTGD' }],
  volRatio: () => [{ text: 'KL TB' }, { key: 'short', aria: 'Số phiên ngắn' }, { text: '/ TB' }, { key: 'long', aria: 'Số phiên dài' }, { key: 'op', sel: [['<=', '≤'], ['>=', '≥']] }, { key: 'value', aria: 'Tỷ lệ khối lượng' }, { text: 'lần' }],
  foreignDays: () => [{ text: 'Trong' }, { key: 'n', aria: 'Số phiên' }, { text: 'phiên, mua ròng' }, { key: 'op', sel: [['>=', '≥'], ['<=', '≤']] }, { key: 'value', aria: 'Số phiên mua ròng' }, { text: 'phiên' }],
  vnindexMa: () => [{ key: 'op', sel: [['above', 'VN-Index trên'], ['below', 'VN-Index dưới']] }, { key: 'n', label: 'MA' }, { text: '(ngày)' }],
  fund: (c) => [
    metricField(c),
    { key: 'min', label: 'Từ', blank: true, sign: true },
    { key: 'max', label: 'đến', blank: true, sign: true },
    ...(FUND_INFO[c.metric] ? [{ text: FUND_INFO[c.metric].unit }] : []),
    ...(FUND_N[c.metric] ? [{ key: 'n', label: 'trong', aria: `Số ${FUND_N[c.metric].noun}` }, { text: FUND_N[c.metric].noun }] : []),
  ],
};

// A select changed: store it, and reset what depends on it.
// An old maMa has no per-line kind/unit; the first edit writes them (from the read-time defaults) so both lines stay as they were shown.
function materializeMaMa(c) {
  if (c.type !== 'maMa') return;
  const d = withDefaults(c);
  for (const k of ['maA', 'maB', 'unitA', 'unitB']) if (c[k] === undefined) c[k] = d[k];
}
export function applySelect(c, key, value) {
  materializeMaMa(c);
  c[key] = value;
  if (c.type === 'maMa' && key === 'unitA') c.unit = value; // `unit` keeps following the first line
  if (c.type === 'maMa' && key === 'op' && value === 'range' && c.min == null && c.max == null) Object.assign(c, { min: 0, max: 5 });
  if (key === 'scope' && value === 'all') c.unit = 'D'; // all-time is daily only
  if (key === 'metric' && c.type === 'fund') { delete c.n; Object.assign(c, fundDefaults(value)); } // ends (and n, for the growth metrics) belong to the metric
}

// handlers: { change(cond, structural), toggle(cond), remove(cond) }
export function condRow(c, handlers) {
  const el = h('div', { class: `cond${c.on ? '' : ' off'}`, 'data-id': c.id, 'data-type': c.type });
  const on = h('input', { type: 'checkbox', class: 'on', 'aria-label': `Bật điều kiện ${condTitle(c)}` });
  on.checked = c.on;
  on.addEventListener('change', () => { c.on = on.checked; el.classList.toggle('off', !c.on); handlers.toggle(c); });
  const del = h('button', { class: 'btn del', type: 'button', 'aria-label': 'Xóa điều kiện', onclick: () => handlers.remove(c) }, 'Xóa');
  el.append(h('div', { class: 'name' }, h('label', { class: 'chk' }, on, condTitle(c))));

  const fields = h('div', { class: 'fields' });
  const shown = withDefaults(c); // what the row displays; never written back
  for (const f of editorFields(c)) {
    if (f.text) { fields.append(h('span', null, f.text)); continue; }
    let input;
    if (f.sel) {
      const opt = ([v, t]) => h('option', { value: v }, t);
      input = h('select', { 'data-key': f.key, 'aria-label': f.aria || SEL_ARIA[f.key] || f.key },
        f.groups ? f.groups.map((g) => h('optgroup', { label: g.label }, g.items.map(opt))) : f.sel.map(opt));
      input.value = String(shown[f.key]);
      input.addEventListener('change', () => {
        applySelect(c, f.key, input.value);
        handlers.change(c, STRUCTURAL.has(f.key));
      });
    } else {
      input = h('input', { type: 'text', inputmode: 'decimal', 'data-key': f.key, 'aria-label': f.label || f.aria });
      input.value = c[f.key] === undefined && shown[f.key] !== undefined ? String(shown[f.key]) : fieldText(c, f.key);
      input.addEventListener('input', () => {
        materializeMaMa(c);
        c[f.key] = readField(f, input.value, c.type === 'fund' ? c.metric : undefined);
        noteRaw(c, f.key, input.value);
        handlers.change(c, false);
      });
      if (f.key === 'n' && c.type === 'fund') {
        input.addEventListener('change', () => { // leaving the box: show the n that is actually used
          const n = commitN(c);
          if (n !== null) { input.value = String(n); noteRaw(c, 'n', input.value); handlers.change(c, false); }
        });
      }
    }
    fields.append(f.label && !f.sel ? h('label', null, f.label, input) : input);
    if (f.sign) fields.append(signButton(input, f.label || f.aria));
  }
  el.append(fields, del, h('p', { class: 'err', hidden: true }));
  const note = rowNote(c);
  if (note) el.append(h('p', { class: 'note' }, note));
  return el;
}

// The iPhone decimal keypad has no minus key: a small button flips the sign of the field's text.
export function flipSign(text) {
  const t = String(text).trim();
  if (t === '' || t === '-') return t === '-' ? '' : '-';
  return t.startsWith('-') ? t.slice(1) : `-${t}`;
}
function signButton(input, label) {
  return h('button', {
    class: 'btn sign', type: 'button', 'aria-label': `Đổi dấu âm/dương ô ${label}`, title: 'Đổi dấu âm/dương',
    onclick: () => { input.value = flipSign(input.value); input.dispatchEvent(new Event('input')); },
  }, '±');
}

export function setRowError(el, msg) {
  const p = el.querySelector('.err');
  p.hidden = !msg;
  p.textContent = msg || '';
  el.querySelectorAll('input[data-key]').forEach((i) => i.classList.toggle('bad', Boolean(msg)));
}

const numVi = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 4 });
const vn = (x) => (fin(x) ? numVi.format(x) : String(x));

// 'MA20' / 'EMA20' without any timeframe (the caller words the unit); and the RSI name, with its period unless it is 14.
const plainMa = ({ ma, n }) => maLabel({ ma, n });
const rsiName = (c) => (c.period === 14 || c.period === undefined ? 'RSI' : `RSI(${vn(c.period)})`);
const UNIT_NOUN = { D: 'ngày', W: 'tuần', M: 'tháng' };
const pct = (x) => vn(x).replace('-', '−'); // the typographic minus, as in the spec examples
// A signed % range; an empty end (null) is "no limit", an invalid one shows '?'.
const pctSpan = (c) => {
  const p = (x) => (fin(x) ? `${pct(x)}%` : '?%');
  if (c.min != null && c.max != null) return `từ ${p(c.min)} đến ${p(c.max)}`;
  if (c.min == null && c.max == null) return '(chưa nhập)';
  return c.min != null ? `≥ ${p(c.min)}` : `≤ ${p(c.max)}`;
};

export function describeCondition(raw) {
  const c = withDefaults(raw);
  const u = UNIT_NOUN[c.unit] || 'ngày';
  const noun = COUNT_NOUN[c.unit] || 'phiên';
  const opTxt = { above: 'Giá trên', below: 'Giá dưới', crossUp: 'Giá vừa cắt lên', crossDown: 'Giá vừa cắt xuống' };
  switch (c.type) {
    case 'priceMa': return `${opTxt[c.op]} ${plainMa(c)} (${u})${isCross(c) ? `, trong ${c.k} ${noun}` : ''}`;
    case 'maMa': {
      const [A, B] = maLines(c);
      const uA = UNIT_NOUN[A.unit] || 'ngày'; const uB = UNIT_NOUN[B.unit] || 'ngày';
      const same = A.unit === B.unit;
      const left = `${plainMa(A)}${same ? '' : ` (${uA})`}`;
      const right = `${plainMa(B)} (${uB})`;
      return c.op === 'range'
        ? `${left} cách ${right} ${pctSpan(c)}`
        : `${left} ${c.op} ${right}`;
    }
    case 'maRising': return `${plainMa(c)} (${u}) cao hơn ${vn(c.lookback)} ${noun} trước`;
    case 'rsiRange': return `${rsiName(c)} từ ${vn(c.min)} đến ${vn(c.max)}`;
    case 'rsiCrossUp': return `${rsiName(c)} vừa cắt lên mức ${vn(c.level)} (trong ${c.k} phiên)`;
    case 'rsN': return `RS ${vn(c.n)} phiên ≥ ${vn(c.min)}`;
    case 'base': return `Nền ${vn(c.n)} ${noun} biên độ ≤ ${vn(c.maxPct)}%`;
    case 'volSpike': return `KL ${c.op === '<=' ? '≤' : '≥'} ${vn(c.mult)} × TB${vn(c.n)} phiên trước`;
    case 'rs': return `RS (TCBS) ≥ ${vn(c.min)}`;
    case 'range52': return `Giá ≥ ${vn(c.fromLow)} × đáy 52t và ≥ ${vn(c.fromHigh)} × đỉnh 52t`;
    case 'priceMaDist': return `Giá cách ${plainMa(c)} (${u}) ${pctSpan(c)}`;
    case 'volHigh': return `KL cao nhất ${vn(c.n)} phiên`;
    case 'breakHL': {
      const side = c.dir === 'low' ? 'đáy' : 'đỉnh';
      return c.scope === 'all'
        ? `Giá phá ${side} lịch sử (~20 năm)`
        : `Giá phá ${side} ${vn(c.n)} ${noun} (${u}), trong ${vn(c.k)} ${noun}`;
    }
    case 'priceChange': return `Giá tăng/giảm ${vn(c.n)} ${noun} (${u}) ${pctSpan(c)}`;
    case 'closeNearHigh': return `Đóng cửa ở ≥ ${vn(c.min)}% biên độ phiên`;
    case 'foreignNet': return `KN ròng ${vn(c.n)} phiên ${c.op === '<=' ? '≤' : '≥'} ${pct(c.value)} tỉ`;
    case 'foreignPct': return `KN ròng ${vn(c.n)} phiên ${c.op === '<=' ? '≤' : '≥'} ${pct(c.value)}% GTGD`;
    case 'volRatio': return `KL TB${vn(c.short)} / TB${vn(c.long)} ${c.op === '<=' ? '≤' : '≥'} ${vn(c.value)} lần`;
    case 'foreignDays': return `KN mua ròng ${c.op === '<=' ? '≤' : '≥'} ${vn(c.value)}/${vn(c.n)} phiên`;
    case 'vnindexMa': return `VN-Index ${c.op === 'below' ? 'dưới' : 'trên'} MA${vn(c.n)} (ngày)`;
    case 'fund': {
      const info = FUND_INFO[c.metric];
      if (!info) return c.type;
      const perNum = info.unit === '%';
      const num = (x) => `${vn(x)}${perNum ? '%' : ''}`;
      const tail = perNum ? '' : info.unit.startsWith('%') ? info.unit : ` ${info.unit}`;
      // An invalid end (NaN, 'invalid') shows as '?', never 'null' or 'NaN'.
      const lo = c.min != null; const hi = c.max != null;
      const n2 = (x) => (Number.isFinite(x) ? num(x) : `?${perNum ? '%' : ''}`);
      const name = FUND_N[c.metric] ? growthName(c) : info.label;
      if (lo && hi) return `${name} từ ${n2(c.min)} đến ${n2(c.max)}${tail}`;
      if (!lo && !hi) return name;
      return `${name} ${lo ? '≥' : '≤'} ${n2(lo ? c.min : c.max)}${tail}`;
    }
    default: return c.type;
  }
}

// VN-Index line. Colour from MA50 and MA200 (the ones known): green above all, red above none, amber in between.
// An average with too few bars is left out. Always has text, never colour alone.
export function renderMarket(el, market) {
  if (!market) { el.hidden = true; el.textContent = ''; el.className = ''; return; }
  const side = (want) => [20, 50, 200].filter((n) => market.over?.[n] === want).map((n) => `MA${n}`).join(', ');
  const [below, above] = [side(false), side(true)];
  el.textContent = [`VN-Index ${fmtNum(market.close)}`, below && `dưới ${below}`, above && `trên ${above}`].filter(Boolean).join(' · ');
  const slow = [50, 200].map((n) => market.over?.[n]).filter((x) => typeof x === 'boolean');
  el.className = !slow.length ? '' : slow.every(Boolean) ? 'good' : slow.some(Boolean) ? 'warn' : 'bad';
  el.hidden = false;
}

// ---- foreign net buy/sell (below the VN-Index strip) ----
// ICB level-2 id -> industry name, from the stocks' own fundamentals (an id with no name is simply absent).
export function industryNames(stocks) {
  const out = {};
  for (const s of stocks || []) {
    const id = s?.f?.indId;
    if (id && s.f.ind && out[id] === undefined) out[id] = s.f.ind;
  }
  return out;
}
// Rows { label, sum } (billion VND, net of the last n sessions): the 3 exchanges first, then industries by `sum` ascending
// (strongest net selling first); sum is null when a series has fewer than n sessions, and those rows go last.
export function foreignRows(foreign, names, n = FOREIGN_DEFAULT_N) {
  if (!foreign || typeof foreign !== 'object') return [];
  const nameOf = (id) => (names instanceof Map ? names.get(id) : names?.[id]) || `Ngành ${id}`;
  const row = (label, series) => ({ label, sum: sumLast(series, n) });
  const ex = ['HOSE', 'HNX', 'UPCOM'].filter((k) => foreign.ex?.[k]).map((k) => row(k, foreign.ex[k]));
  const ind = Object.entries(foreign.ind || {}).map(([id, series]) => row(nameOf(id), series));
  ind.sort((a, b) => (a.sum === null) - (b.sum === null) || (a.sum ?? 0) - (b.sum ?? 0));
  return [...ex, ...ind];
}
const tenth = (n) => Math.round(n * 10); // tenths of a billion: a value that shows as 0,0 has no sign and no colour
const signed = (n) => (fin(n) ? (tenth(n) === 0 ? fmtNum(0, 1) : `${n < 0 ? '−' : '+'}${fmtNum(Math.abs(n), 1)}`) : '—');
const signClass = (n) => (fin(n) && tenth(n) !== 0 ? (n > 0 ? 'good' : 'bad') : null);
// onN(rawText) is called when the user commits a new session count (change event); the caller re-renders.
export function renderForeign(el, rows, n = FOREIGN_DEFAULT_N, onN = null) {
  if (!Array.isArray(rows) || rows.length === 0) { el.hidden = true; el.replaceChildren(); return; }
  const wasOpen = Boolean(el.querySelector && el.querySelector('details')?.open);
  const input = h('input', { type: 'number', id: 'foreign-n', min: 1, max: FOREIGN_KEEP, step: 1, inputmode: 'numeric', value: n, 'aria-label': 'Số phiên' });
  input.value = String(n);
  if (onN) input.addEventListener('change', () => onN(input.value));
  el.replaceChildren(h('details', { open: wasOpen },
    h('summary', null, 'Khối ngoại mua/bán ròng (tỉ đồng)'),
    h('label', { class: 'fn' }, 'Số phiên ', input),
    h('div', { class: 'fscroll' }, h('table', null,
      h('thead', null, h('tr', null, h('th', null, 'Sàn/Ngành'), h('th', null, `Ròng ${n} phiên`))),
      h('tbody', null, rows.map((r) => h('tr', null, h('td', null, r.label), h('td', { class: signClass(r.sum) }, signed(r.sum))))))),
  ));
  el.hidden = false;
}

// ---- results table ----
const MA_UNIT = { D: '', W: ' tuần', M: ' tháng' };
const BAR_UNIT = { D: ' phiên', W: ' tuần', M: ' tháng' };
const PCT_TYPES = new Set(['priceMa', 'priceMaDist', 'maMa', 'maRising', 'base', 'range52', 'breakHL', 'priceChange', 'closeNearHigh', 'foreignPct']);
const TIMES_TYPES = new Set(['volSpike', 'volHigh', 'volRatio']);
// Column header of a condition's value.
export function condLabel(raw) {
  const c = withDefaults(raw);
  const ub = BAR_UNIT[c.unit] ?? BAR_UNIT.D;
  switch (c.type) {
    case 'priceMa': case 'priceMaDist': return `Giá vs ${maLabel(c)} %`;
    case 'maMa': {
      const [A, B] = maLines(c);
      // Same timeframe on both lines keeps the old wording: the unit once, after the second line.
      return A.unit === B.unit ? `${plainMa(A)} vs ${plainMa(B)}${MA_UNIT[B.unit] ?? ''} %` : `${maLabel(A)} vs ${maLabel(B)} %`;
    }
    case 'maRising': return `${maLabel(c)} dốc ${c.lookback}${ub} %`;
    case 'rsN': return `RS ${c.n} phiên (hạng)`;
    case 'base': return `Nền ${c.n}${ub} %`;
    case 'volSpike': return `KL/TB${c.n} (lần)`;
    case 'volRatio': return `KL TB${c.short}/TB${c.long} (lần)`;
    case 'volHigh': return `KL/đỉnh KL ${c.n}${ub}`;
    case 'foreignNet': return `KN ròng ${c.n} phiên (tỉ)`;
    case 'foreignPct': return `KN ròng/GTGD ${c.n} phiên (%)`;
    case 'foreignDays': return `KN mua ròng / ${c.n} phiên`;
    case 'range52': return 'So đỉnh 52 tuần %';
    case 'breakHL': {
      const side = c.dir === 'low' ? 'đáy' : 'đỉnh';
      return c.scope === 'all' ? `So ${side} lịch sử %` : `So ${side} ${c.n}${ub} %`;
    }
    case 'priceChange': return `Thay đổi ${c.n}${ub} %`;
    case 'closeNearHigh': return 'Đóng cửa trong biên %';
    case 'fund': {
      const i = FUND_INFO[c.metric];
      if (i && FUND_N[c.metric]) {
        const kind = FUND_N[c.metric].kind;
        return kind === 'q' ? `${i.col}, thấp nhất ${nText(c)} quý %` : kind === 'd' ? `${i.col}, thấp nhất ${nText(c)} năm %` : kind === 'a' ? `${i.col}, thấp nhất ${nText(c)} năm (tỉ đồng)` : `${i.col} ${nText(c)} năm (${i.unit})`;
      }
      return !i ? c.type : i.unit === '%' ? `${i.label} %` : `${i.label} (${i.unit})`;
    }
    default: return c.type;
  }
}
export function formatCondValue(c, v) {
  if (!fin(v)) return '—';
  if (c.type === 'fund') return fmtNum(v, c.metric === 'capBn' ? 0 : 1);
  if (c.type === 'rsN' || c.type === 'foreignDays') return fmtNum(v, 0); // whole number, no %
  return fmtNum(v, TIMES_TYPES.has(c.type) ? 2 : 1);
}
export function condUnit(c) {
  if (PCT_TYPES.has(c.type)) return '%';
  if (TIMES_TYPES.has(c.type)) return ' lần';
  if (c.type === 'foreignNet') return ' tỉ đồng';
  if (c.type === 'foreignDays') return ' phiên';
  const u = c.type === 'fund' ? FUND_INFO[c.metric]?.unit : null;
  return !u ? '' : u === '%' ? '%' : ` ${u}`;
}
const NO_COL = new Set(['rsiRange', 'rsiCrossUp', 'rs', 'vnindexMa']);
// One column per active condition that has a number to show (not RSI/RS/VN-Index, not the %so MA one).
export function condColumns(conditions) {
  const active = conditions.filter((c) => c.on && !validateCondition(c));
  const maId = maCondOf(active)?.id;
  const seen = new Map();
  const out = [];
  for (const c of active) {
    if (NO_COL.has(c.type) || c.id === maId) continue;
    const base = condLabel(c);
    const n = (seen.get(base) || 0) + 1;
    seen.set(base, n);
    out.push({ key: `c:${c.id}`, id: c.id, label: n === 1 ? base : `${base} #${n}`, cond: c });
  }
  return out;
}
export const sortValue = (row, key) => (key.startsWith('c:') ? (row.cv?.[key.slice(2)] ?? null)
  : key.startsWith('s:') ? (row.score?.[key.slice(2)]?.score ?? null) : row[key]);
export const resolveSort = (sort, condCols, scoreCols = []) =>
  (sort.key.startsWith('c:') && !condCols.some((c) => c.key === sort.key))
  || (sort.key.startsWith('s:') && !scoreCols.some(([k]) => `s:${k}` === sort.key)) ? { key: 'rs', dir: 'desc' } : sort;

// What a phone shows first: price, move and rank, then the columns the owner filtered on; the rest is a swipe away.
export const tableColumns = (maLabel, condCols = [], scoreCols = []) => [
  ['t', 'Mã'], ['price', 'Giá'], ['chgPct', '%ngày'], ['rs', 'RS'],
  ...condCols.map((c) => [c.key, c.label]),
  ...scoreCols.map(([k, label]) => [`s:${k}`, `Điểm ${label.toLowerCase()}`]),
  ['rsi', 'RSI'], ['maPct', `%so ${maLabel}`], ['tb20Bn', 'GTGD TB20 (tỷ)'], ['ind', 'Ngành'], ['ex', 'Sàn'],
];
const TEXT_COLS = new Set(['ind', 'ex']); // words, read from the left
export const EMPTY_ROWS_TEXT = 'Không có mã nào khớp — thử nới điều kiện.';
const headCache = new WeakMap();
// emptyText: shown as a single row when there are no rows (pass it only once data is loaded).
export function renderTable(table, rows, sort, maLabel, onSort, onPick, condCols = [], emptyText = null, scoreCols = []) {
  const cols = tableColumns(maLabel, condCols, scoreCols);
  const sig = cols.map(([k, label]) => `${k}\0${label}`).join('\n');
  const sortAttr = (k) => (sort.key === k ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none');
  const cached = headCache.get(table.tHead);
  if (cached && cached.sig === sig && table.tHead.children?.[0] === cached.tr) {
    cached.onSort = onSort;
    for (let i = 0; i < cols.length; i++) cached.ths[i].setAttribute('aria-sort', sortAttr(cols[i][0]));
  } else {
    const tr = h('tr');
    const entry = { sig, tr, ths: [], onSort };
    for (const [k, label] of cols) {
      const th = h('th', { scope: 'col', class: TEXT_COLS.has(k) ? 'txt' : null, 'aria-sort': sortAttr(k) },
        h('button', { type: 'button', 'data-sort': k, onclick: () => entry.onSort(k) }, label));
      entry.ths.push(th);
      tr.append(th);
    }
    table.tHead.replaceChildren(tr);
    headCache.set(table.tHead, entry);
  }

  const frag = document.createDocumentFragment();
  const cls = (x) => (x > 0 ? 'up' : x < 0 ? 'down' : '');
  if (rows.length === 0 && emptyText) frag.append(h('tr', { class: 'empty' }, h('td', { colspan: cols.length }, h('div', { class: 'empty-in' }, emptyText))));
  for (const r of rows) {
    const tk = h('td', { class: 'tk' }, h('button', { type: 'button', onclick: () => onPick(r.t) }, r.t),
      r.stale ? h('span', { class: 'chip warn' }, 'Chưa có giá phiên mới') : null,
      r.isNew ? h('span', { class: 'chip good', title: 'Phiên ghi liền trước chưa lọt bộ lọc này' }, 'Mới lọt') : null,
      (r.flags ?? []).map((x) => h('span', { class: 'chip warn', title: x.text }, x.label)));
    // The whole row is a tap target for a finger; the button stays the one for the keyboard. Dragging to select text opens nothing.
    const onRow = (e) => { if (!e.target.closest('button') && !String(getSelection() ?? '')) onPick(r.t); };
    frag.append(h('tr', { 'data-t': r.t, onclick: onRow },
      tk, h('td', null, fmtNum(r.price)), h('td', { class: cls(r.chgPct) }, fmtPct(r.chgPct)), h('td', null, fmtNum(r.rs)),
      ...condCols.map((col) => h('td', null, formatCondValue(col.cond, r.cv?.[col.id]))),
      ...scoreCols.map(([k]) => h('td', null, fmtNum(r.score?.[k]?.score ?? null, 1))),
      h('td', null, fmtNum(r.rsi, 1)), h('td', { class: cls(r.maPct) }, fmtPct(r.maPct)), h('td', null, fmtNum(r.tb20Bn, 1)),
      h('td', { class: 'ind', title: r.ind || null }, r.ind ?? 'chưa rõ'), h('td', { class: 'txt' }, r.ex)));
  }
  table.tBodies[0].replaceChildren(frag);
}

export const detailTitle = (d) => [d.t, d.ex, d.name, d.ind].filter(Boolean).join(' · ');
// Why a value that looks inside the limits still failed (evalCondition refuses it), '' when the number explains itself.
// Several quarters show only the lowest one, so with an upper limit the reason stays unsaid rather than guessed.
export function refusedNote(c, value) {
  if (!fin(value) || (fin(c.min) && value < c.min) || (fin(c.max) && value > c.max)) return '';
  if (c.type === 'fund' && POSITIVE_ONLY.has(c.metric) && value <= 0) return ' (số âm, không xét)';
  return OVER_EQUITY.has(c.metric) && !(FUND_N[c.metric] && fin(c.max)) ? ' (vốn chủ âm, không xét)' : '';
}
export const checkText = (c, value, pass = true) =>
  describeCondition(c) + (fin(value) ? ` · hiện ${formatCondValue(c, value)}${condUnit(c)}${pass ? '' : refusedNote(c, value)}` : '');

// Foreign net of one ticker for 5 / 20 / 60 sessions: [{ n, sum }], sessions it has too few of are left out.
export function tickerForeignRows(series) {
  return [5, 20, TICKER_FOREIGN_KEEP].map((n) => ({ n, sum: sumLast(series, n) })).filter((r) => r.sum !== null);
}

// ---- detail panel ----
// dd/mm of the ICT calendar day of a timestamp.
const ictDate = (ms) => fmtDate(new Date(ms + 7 * 3600 * 1000).toISOString().slice(0, 10));
// EBIT/interest above this reads as "> 100": near-zero interest makes the ratio huge and meaningless (display only; filters use the raw value).
const EBIT_INT_CAP = 100;
// Only banks carry these numbers.
export const isBank = (f) => [f?.npl, f?.coverage, f?.nim, f?.cir, f?.ldr].some(fin);
// The rows of the fundamentals block: [label, text]. A bank gets its own ratios instead of debt, interest cover, EV/EBITDA and core profit.
export function fundRows(fund) {
  const f = fund.f || {};
  const bn = fund.mc != null && Number.isFinite(fund.mc) ? fund.mc / 1e9 : null;
  const grown3 = (k) => fmtNum(f.cagr?.[k]?.[2], 1); // compound growth over 3 years, the span PEG and the scores use
  if (isBank(f)) return [
    ['P/E', fmtNum(f.pe, 1)], ['P/B', fmtNum(f.pb, 2)], ['ROE %', fmtNum(f.roe, 1)], ['ROA %', fmtNum(f.roa, 1)],
    ['Nợ xấu %', fmtNum(f.npl, 1)], ['Bao phủ nợ xấu %', fmtNum(f.coverage)], ['NIM %', fmtNum(f.nim, 1)], ['CIR %', fmtNum(f.cir, 1)],
    ['LDR %', fmtNum(f.ldr, 1)], ['TT tín dụng %', fmtNum(f.loanGrowth, 1)],
    ['Dự phòng/LN trước dự phòng %', fmtNum(f.provRate, 1)], ['Xoá nợ %', fmtNum(f.writeoff, 1)],
    ['LNST kép 3 năm %/năm', grown3('profit')],
    ['TT LN 5 năm %/năm', fmtNum(f.growth5y, 1)], ['TT EPS %', fmtNum(f.epsGrowth, 1)], ['PEG', fmtNum(f.peg, 2)], ['Cổ tức %', fmtNum(f.divYield, 1)],
    ['EPS', fmtNum(f.eps)], ['LN sau thuế 4 quý (tỉ)', fmtNum(f.netProfit)], ['Thu nhập hoạt động 4 quý (tỉ)', fmtNum(f.revenue)], ['Vốn hoá (tỉ)', fmtNum(bn)],
  ];
  return [
    ['P/E', fmtNum(f.pe, 1)], ['P/B', fmtNum(f.pb, 2)], ['ROE %', fmtNum(f.roe, 1)], ['TT LN 5 năm %/năm', fmtNum(f.growth5y, 1)],
    ['Nợ/Vốn chủ', fmtNum(f.de, 2)], ['Nợ vay ròng/Vốn chủ', fmtNum(f.netDebtEq, 2)], ['EBIT/lãi vay', fin(f.ebitInt) && f.ebitInt > EBIT_INT_CAP ? `> ${EBIT_INT_CAP}` : fmtNum(f.ebitInt, 1)], ['Cổ tức %', fmtNum(f.divYield, 1)],
    ['EPS', fmtNum(f.eps)], ['LN sau thuế 4 quý (tỉ)', fmtNum(f.netProfit)], ['Doanh thu 4 quý (tỉ)', fmtNum(f.revenue)],
    ['Vốn hoá (tỉ)', fmtNum(bn)],
    ['EV/EBITDA', fmtNum(f.evEbitda, 1)], ['PEG', fmtNum(f.peg, 2)], ['ROA %', fmtNum(f.roa, 1)], ['ROIC %', fmtNum(f.roic, 1)], ['TT EPS %', fmtNum(f.epsGrowth, 1)],
    ['LN cốt lõi 4 quý (tỉ)', fmtNum(f.coreProfit)], ['Tỉ trọng LN cốt lõi %', fmtNum(f.coreShare, 1)], ['P/E cốt lõi', fmtNum(f.corePe, 1)],
    ['Dòng tiền KD 4 quý (tỉ)', fmtNum(f.cfo)], ['FCF 4 quý (tỉ)', fmtNum(f.fcf)], ['Dòng tiền KD/LN', fmtNum(f.cfoProfit, 2)],
    ['LNST kép 3 năm %/năm', grown3('profit')], ['Doanh thu kép 3 năm %/năm', grown3('revenue')],
  ];
}
// "Nhà nước (ước tính)" block of the detail panel: the total, the matching holders (names as plain text) and the caveat.
const pct2 = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 });
export function ownershipRows(f) {
  const own = fin(f?.stateOwn) ? f.stateOwn : null;
  const holders = Array.isArray(f?.stateHolders) ? f.stateHolders.filter((x) => x && typeof x.name === 'string' && fin(x.pct)) : [];
  const org = fin(f?.orgOwn) ? f.orgOwn : null;
  const orgHolders = Array.isArray(f?.orgHolders) ? f.orgHolders.filter((x) => x && typeof x.name === 'string' && fin(x.pct)) : [];
  const foreign = fin(f?.foreign) ? `${pct2.format(f.foreign)}%` : '—';
  const fmtH = (x) => `${x.name} — ${pct2.format(x.pct)}%`;
  const note = org !== null
    ? 'Ước tính theo tên cổ đông lớn TCBS công bố (nhà nước; tổ chức gồm cả tổ chức nhà nước/nước ngoài là cổ đông lớn); nước ngoài là tỉ lệ TCBS công bố.'
    : 'Ước tính theo tên cổ đông lớn TCBS công bố (nhà nước); nước ngoài là tỉ lệ TCBS công bố.';
  return {
    total: own === null ? '—' : `${pct2.format(own)}%`,
    foreign,
    holders: holders.map(fmtH),
    orgTotal: org === null ? null : `${pct2.format(org)}%`,
    orgHolders: orgHolders.map(fmtH),
    note,
  };
}
// Dividend table of the detail panel: the 5 newest financial years from the session year, as text. null without a session year.
// closed: the newest settled year (closedDivYear); the years after it are still being paid.
const pct1 = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 });
export function divYearRows(f, year, closed = year - 1) {
  if (!Number.isInteger(year)) return null;
  const by = f?.divByYear && typeof f.divByYear === 'object' ? f.divByYear : null;
  const cell = (y, k) => (by ? pct1.format(fin(by[y]?.[k]) ? by[y][k] : 0) : '—');
  return [0, 1, 2, 3, 4].map((i) => ({ label: year - i > closed ? `${year - i} (đang chia)` : String(year - i), cash: cell(year - i, 'cash'), stock: cell(year - i, 'stock') }));
}
function divBlock(f, year, closed) {
  const rows = divYearRows(f, year, closed);
  if (!rows) return [];
  return [h('h3', { class: 'fund-h' }, 'Cổ tức theo năm'),
    h('table', { class: 'divy' },
      h('thead', null, h('tr', null, h('th', null, 'Năm'), h('th', null, 'Tiền mặt %'), h('th', null, 'Cổ phiếu %'))),
      h('tbody', null, rows.map((r) => h('tr', null, h('td', null, r.label), h('td', null, r.cash), h('td', null, r.stock))))),
    h('p', { class: 'foot' }, 'Theo năm tài chính được chia, % mệnh giá 10.000đ. Nguồn TCBS có thể thiếu đợt cổ phiếu thưởng từ vốn chủ sở hữu.')];
}
function ownBlock(f, kv) {
  const o = ownershipRows(f);
  const kvs = [kv('Nhà nước (ước tính)', o.total), ...(o.orgTotal !== null ? [kv('Tổ chức (ước tính)', o.orgTotal)] : []), kv('Nước ngoài', o.foreign)];
  return [h('h3', { class: 'fund-h' }, o.orgTotal !== null ? `Sở hữu · Tổ chức ${o.orgTotal}` : 'Sở hữu'),
    h('div', { class: 'kv fund' }, kvs),
    ...(o.holders.length ? [h('ul', { class: 'own' }, o.holders.map((x) => h('li', null, x)))] : []),
    ...(o.orgHolders.length ? [h('h4', { class: 'fund-h' }, 'Tổ chức lớn'),
      h('ul', { class: 'own' }, o.orgHolders.map((x) => h('li', null, x)))] : []),
    h('p', { class: 'foot' }, o.note)];
}
// ‹ the previous and next ticker of the list this one was opened from ›
// s: { name, pos, total, prev, next } (prev/next null at the ends)
// open: the ticker on the page, for a place whose title scrolls away. The detail sheet keeps its title in view and leaves it out.
export function stepBar(s, go, open = null) {
  const btn = (t, key, label, text) => h('button', { class: 'btn', type: 'button', 'data-key': key, disabled: t === null, 'aria-label': t === null ? `Không còn ${label}` : `${label}: ${t}`, onclick: () => go(t) }, text);
  return h('nav', { class: 'steps', 'aria-label': `Chuyển mã trong ${s.name}` },
    btn(s.prev, 'prev', 'mã trước', s.prev === null ? '‹' : `‹ ${s.prev}`),
    open === null
      ? h('span', { class: 'steps-at' }, h('b', { class: 'num' }, `${s.pos}/${s.total}`), h('span', null, s.name))
      : h('span', { class: 'steps-at' }, h('b', { class: 'steps-t' }, open), h('span', { class: 'num' }, `${s.pos}/${s.total} · ${s.name}`)),
    btn(s.next, 'next', 'mã sau', s.next === null ? '›' : `${s.next} ›`));
}
// d: { t, ex, close, ma: {20,50,150,200}, rsi, hi52, lo52, allHi?, allLo?, bars, checks: [{text, state: 'pass'|'fail'|'miss'}], notes?: string[] }
export function renderDetail(el, d, onClose) {
  const kv = (label, v) => h('div', null, h('b', null, label), v);
  const mark = { pass: ['✓', 'pass', 'Đạt'], fail: ['✗', 'fail', 'Không đạt'], miss: ['—', 'miss', 'Thiếu dữ liệu'] };
  el.replaceChildren(h('div', { class: 'in' },
    // Stays at the top while the sheet scrolls, so the next ticker is always one tap away.
    h('div', { class: 'dtop' }, h('div', { class: 'dhead' },
      h('h2', null, detailTitle(d)),
      h('button', { class: 'btn', type: 'button', onclick: onClose }, 'Đóng')),
    ...(d.step ? [stepBar(d.step, d.step.go)] : []),
    ...(d.actions?.length ? [h('div', { class: 'dacts' }, d.actions.map(([label, run]) => h('button', { class: 'btn', type: 'button', onclick: run }, label)))] : [])),
    h('h3', { class: 'fund-h first' }, 'Giá & kỹ thuật'),
    h('div', { class: 'kv' },
      kv('Giá đóng cửa', fmtNum(d.close)),
      ...[20, 50, 150, 200].map((n) => kv(`MA${n}`, fmtNum(d.ma[n]))),
      kv('RSI (14)', fmtNum(d.rsi, 1)),
      kv(`Đỉnh 52 tuần${d.bars < 250 ? ` (${d.bars} phiên)` : ''}`, fmtNum(d.hi52)),
      kv(`Đáy 52 tuần${d.bars < 250 ? ` (${d.bars} phiên)` : ''}`, fmtNum(d.lo52)),
      ...(d.allHi != null && d.allLo != null
        ? [kv('Đỉnh lịch sử (~20 năm)', fmtNum(d.allHi)), kv('Đáy lịch sử (~20 năm)', fmtNum(d.allLo))] : [])),
    d.checks.length
      ? h('ul', { class: 'checks' }, d.checks.map((c) => h('li', null,
        h('span', { class: mark[c.state][1], 'aria-label': mark[c.state][2] }, mark[c.state][0]), ` ${c.text}`)))
      : h('p', { class: 'foot' }, 'Chưa bật điều kiện nào.'),
    ...(d.foreignNet?.length ? [h('h3', { class: 'fund-h' }, 'Khối ngoại ròng (tỉ đồng, ước tính)'),
      h('div', { class: 'kv' }, d.foreignNet.map((r) => h('div', null, h('b', null, `${r.n} phiên`), h('span', { class: signClass(r.sum) }, signed(r.sum)))))] : []),
    ...(d.notes?.length ? [h('h3', { class: 'fund-h' }, 'Nhận xét'),
      h('ul', { class: 'foot-list auto-notes' }, d.notes.map((x) => h('li', null, x))),
      h('p', { class: 'foot' }, FOOTNOTE)] : []),
    ...(d.fund ? [h('h3', { class: 'fund-h' }, `Chỉ số cơ bản${d.fund.f?.at != null ? ` · cập nhật ${ictDate(d.fund.f.at)}` : ''}`),
      h('div', { class: 'kv fund' }, fundRows(d.fund).map(([l, v]) => kv(l, v))),
      h('p', { class: 'foot' }, 'PEG = P/E ÷ tăng trưởng kép EPS 3 năm (gần bằng LNST kép 3 năm, chưa tính pha loãng); TT EPS % = EPS quý mới nhất so cùng kỳ.'),
      ...ownBlock(d.fund.f, kv), ...divBlock(d.fund.f, d.fund.year, d.fund.closedYear)] : [])));
  el.hidden = false;
}

// ---- industry picker (pure) ----
export function industryOptions(stocks, base) {
  const byId = new Map();
  let unknown = 0;
  for (const s of stocks) {
    const id = s.f?.indId;
    const inEx = base.exchanges.includes(s.ex);
    if (!id) { if (inEx) unknown++; continue; }
    let it = byId.get(id);
    if (!it) { it = { id, name: null, count: 0 }; byId.set(id, it); }
    if (it.name == null && s.f.ind) it.name = s.f.ind;
    if (inEx) it.count++;
  }
  const hasData = byId.size > 0;
  const chosen = base.industries || [];
  const items = [...byId.values()].map((it) => ({ id: it.id, name: it.name ?? `Ngành ${it.id}`, count: it.count, checked: chosen.includes(it.id), gone: false }));
  for (const id of chosen) if (!byId.has(id)) items.push({ id, name: `Ngành ${id} (không có mã nào)`, count: 0, checked: true, gone: true });
  items.sort((a, b) => a.name.localeCompare(b.name, 'vi'));
  return { hasData, unknown, items };
}

export function industrySummary(opts, base) {
  if (!opts.hasData) return 'Ngành: chưa có dữ liệu (cập nhật sau lần quét cơ bản)';
  const names = opts.items.filter((i) => i.checked).map((i) => i.name);
  if (!(base.industries?.length) || names.length === 0) return 'Ngành: Tất cả';
  let joined = names.join(', ');
  if (joined.length > 24) joined = `${joined.slice(0, 24)}…`;
  return `Ngành: ${joined}${names.length >= 2 ? ` (${names.length})` : ''}`;
}

// Companies that fit a typed name: a line and one button each. Empty when there is nothing to choose from.
export function matchList({ matches, total }, onpick) {
  if (matches.length === 0) return [];
  const more = total > matches.length ? `Có ${total} mã khớp, đây là ${matches.length} mã vốn hoá lớn nhất. Gõ thêm chữ để thu hẹp.` : total === 1 ? 'Có phải mã này không?' : `Có ${total} mã khớp, chọn một mã:`;
  return [h('p', { class: 'sub' }, more), h('div', { class: 'chips' },
    matches.map((s) => h('button', { class: 'chip match', type: 'button', onclick: () => onpick(s.t) }, h('b', null, s.t), s.f?.name ? h('span', null, s.f.name) : null)))];
}
