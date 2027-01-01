// Scores of one ticker for the "Mã" tab: valuation, quality, technical, each 0-10. Plain rules, no AI. Pure: no DOM, no network.
// Every criterion turns one number into 0..1 along a straight line, so a small change moves the score a little.
// A part's score is the average over the criteria that HAVE data; with too few of them there is no score.
// The marks are conventions (mostly the defaults of the filter), not tested against price history.
import { fin, last, maLast, overMa, isStaleSeries } from './stats.js';
import { peerMedians, usableMetric, returnsVsIndex, MIN_PEERS } from './ticker.js';
import { sma, avgTradedValue } from '../indicators/indicators.js';
import { STRETCH_MA20_PCT } from '../screener/comment.js';
import { PEAK, CORE_PCT, kindOf, peakRatio, steadyProfit } from './flags.js';
import { divYield, listedSince, negativeEquity } from '../shared/fund.js';
import { fmtNum, fmtPct, fmtDate } from '../shared/format.js';

export const NO_SCORE = 'Chưa đủ dữ liệu';
const LABELS = [[7.5, 'Tốt'], [6, 'Khá'], [4, 'Trung bình'], [0, 'Yếu']];
export const labelOf = (score) => (score === null ? NO_SCORE : LABELS.find(([min]) => score >= min)[1]);
const MIN_USED = 3;
const MIN_BARS = 50; // shorter series have no trend to speak of
const LOW_ROE = 8; // below this ROE (%) a low P/B counts for nothing
const ROIC_MARK = 12; // %, near what capital costs in Vietnam; a convention like the other marks
const YEAR_BARS = 240; // shorter series have no 52-week high

// ---- number -> 0..1 ----
const clamp = (x) => Math.min(1, Math.max(0, x));
const ramp = (v, from, to) => (Number.isNaN(v) || typeof v !== 'number' ? null : clamp((v - from) / (to - from)));
// 0 at `zero`, 0.6 at `mark`, 1 at `full`, straight in between; works downwards too (zero > full).
export function grade(v, zero, mark, full) {
  const a = ramp(v, zero, mark);
  return a === null ? null : a < 1 ? 0.6 * a : 0.6 + 0.4 * ramp(v, mark, full);
}
// 1 at half the industry median, 0.5 at the median, 0 at one and a half times it.
const cheaper = (v, med) => ramp(v / med, 1.5, 0.5);
const okOf = (pts) => (pts > 0.6 - 1e-9 ? true : pts < 0.4 + 1e-9 ? false : null);

// ---- wording: both sides of a comparison are rounded first, so the words agree with the numbers shown ----
const round = (v, d) => Number(v.toFixed(d)) + 0;
const num = (v, d = 1) => fmtNum(round(v, d), d).replace('-', '−');
const money = (v) => `${num(v, v < 10 ? 1 : 0)} tỉ`; // billion VND
const side = (v, ref, d, [less, same, more]) => { const x = round(v, d) - round(ref, d); return x < 0 ? less : x > 0 ? more : same; };
const vsMark = (v, mark, d = 1, unit = '%') => `${num(v, d)}${unit}, ${side(v, mark, d, ['dưới', 'bằng', 'trên'])} mốc ${num(mark, 0)}${unit}`;
const vsMedian = (v, med, d = 1, unit = '') => `${num(v, d)}${unit}, ${side(v, med, d, ['thấp hơn', 'bằng', 'cao hơn'])} trung vị ngành ${num(med, d)}${unit}`;

// ---- criteria: { pts: 0..1, text } or, without a usable number, { miss: name, why } ----
const NO_DATA = 'Chưa có số liệu';
const NO_PEERS = `Chưa đủ ${MIN_PEERS} mã trong ngành để so`;
const NOT_POSITIVE = 'Số không dương nên không dùng được';
const NO_BARS = 'Chưa đủ phiên giá';
const miss = (name, why = NO_DATA) => ({ miss: name, why });
const hit = (pts, text) => ({ pts, text });
const marked = (name, v, text, ...marks) => (fin(v) ? hit(grade(v, ...marks), text(v)) : miss(name));

// P/E and PEG on the core business when part of the profit came from elsewhere: >= 1, Infinity without core profit.
function coreFactor(f) {
  if (fin(f.coreShare) && f.coreShare <= 0) return Infinity;
  return fin(f.corePe) && usableMetric('pe', f.pe) ? (f.corePe > 0 ? Math.max(1, f.corePe / f.pe) : Infinity) : 1;
}
const NOTABLE = 1.1; // the core multiple is written out from 10% above the plain one
// How much dearer P/E and PEG are read, and why. The larger of two reasons counts, never their product:
// - 'core': part of the profit is not from the core business, unless 5 years in a row were profitable (then it is taken as repeating);
// - 'peak': the last 12 months earned at least twice the 5-year average.
function profitFactor(f, kind) {
  const core = kind === 'finance' ? 1 : coreFactor(f); // investment income is the business of an insurer or broker
  const steady = core > 1 && steadyProfit(f);
  const ratio = peakRatio(f);
  const peak = ratio !== null && ratio >= PEAK ? ratio : 1;
  const value = Math.max(steady ? 1 : core, peak);
  return { value, why: value > 1 && value === peak ? 'peak' : 'core', forgiven: steady && core >= NOTABLE };
}
const REPEATS = '5 năm liền đều có lãi khá đều';
const GUESS = 'Đây là suy đoán phần lãi đó lặp lại được: TCBS không tách lãi từ công ty liên kết.';

function lossOf(f) {
  const year = f.yr?.profit?.[0];
  if (fin(year) && year < 0) return `Lỗ ${money(-year)} trong 4 quý gần nhất`;
  return (fin(f.netProfit) && f.netProfit < 0) || (fin(f.pe) && f.pe < 0) ? 'Đang lỗ' : null;
}

function multiple(f, metric, name, digits, med) {
  if (!usableMetric(metric, f[metric])) return miss(name, fin(f[metric]) ? NOT_POSITIVE : NO_DATA);
  return med === null ? miss(name, NO_PEERS) : hit(cheaper(f[metric], med), `${name} ${vsMedian(f[metric], med, digits)}`);
}

// A low P/B next to a poor ROE is usually a fair price, not a bargain: it can no longer count for the stock.
function pbCriterion(f, med, kind) {
  if (fin(f.pb) && f.pb < 0) return hit(0, `Vốn chủ âm nên P/B (${num(f.pb, 2)}) không có nghĩa`);
  const c = multiple(f, 'pb', 'P/B', 2, med);
  if (!fin(c.pts)) return c;
  if (c.pts > 0.4 && fin(f.roe) && f.roe < LOW_ROE) {
    return hit(0.4, `${c.text}, nhưng ROE chỉ ${num(f.roe)}% nên chưa chắc là rẻ`);
  }
  if (kind === 'bank' && c.pts < 0.6 && fin(f.roe) && f.roe >= 15) {
    return hit(0.6, `${c.text}, nhưng ROE cao (${num(f.roe)}%) nên P/B cao hơn được bù đắp`);
  }
  return c;
}

function peCriterion(f, med, loss, { value: factor, why }) {
  if (loss) return hit(0, `${loss} nên P/E không có nghĩa, không tính là rẻ`);
  if (!usableMetric('pe', f.pe)) return miss('P/E');
  if (factor === Infinity) return hit(0, `P/E ${num(f.pe)} nhưng kinh doanh chính không có lãi, không tính là rẻ`);
  if (med === null) return miss('P/E', NO_PEERS);
  const core = f.pe * factor;
  if (why === 'peak') return hit(cheaper(core, med), `P/E ${num(f.pe)} nhưng tính theo lãi bình quân 5 năm là ${vsMedian(core, med)}`);
  return hit(cheaper(core, med), factor >= NOTABLE
    ? `P/E ${num(f.pe)} nhưng riêng kinh doanh chính là ${vsMedian(core, med)}` : `P/E ${vsMedian(f.pe, med)}`);
}

function pegCriterion(f, loss, { value: factor, why }) {
  if (loss) return hit(0, 'Đang lỗ nên PEG không có nghĩa, không tính là rẻ');
  if (!usableMetric('peg', f.peg)) {
    const g = f.cagr?.eps?.[2];
    return fin(g) && g <= 0 ? hit(0, `EPS 3 năm không tăng (${fmtPct(g)}/năm) nên không có PEG`) : miss('PEG');
  }
  if (factor === Infinity) return hit(0, `PEG ${num(f.peg, 2)} không dùng được vì kinh doanh chính không có lãi`);
  const core = f.peg * factor;
  return hit(grade(core, 2, 1, 0.4), `PEG ${factor >= NOTABLE ? `${num(f.peg, 2)} nhưng ${why === 'peak' ? 'tính theo lãi bình quân 5 năm' : 'riêng kinh doanh chính'} là ` : ''}${vsMark(core, 1, 2, '')}`);
}

function dividendCriterion(stock, session) {
  const y = divYield(stock.f.div, last(stock.d?.close), session, listedSince(stock.d));
  if (!fin(y)) return miss('cổ tức tiền mặt');
  return hit(grade(y, 0, 3, 8), y > 0 ? `Cổ tức tiền mặt 12 tháng ${num(y)}% giá, ${side(y, 3, 1, ['dưới', 'bằng', 'trên'])} mốc 3%` : 'Không thấy cổ tức tiền mặt trong 12 tháng qua');
}

function valuationCriteria(stock, session, kind, med, factor) {
  const { f } = stock;
  const loss = lossOf(f);
  return [
    peCriterion(f, med.pe, loss, factor),
    pbCriterion(f, med.pb, kind),
    ...(kind === 'company' ? [multiple(f, 'evEbitda', 'EV/EBITDA', 1, med.evEbitda)] : []), // no meaning for lenders, insurers, brokers
    pegCriterion(f, loss, factor),
    dividendCriterion(stock, session),
  ];
}

function longGrowth(f, loss) {
  if (loss) return hit(0, `${loss} nên tăng trưởng nhiều năm tính 0 điểm`);
  const three = f.cagr?.profit?.[2];
  const [g, years] = fin(three) ? [three, 3] : [f.growth5y, 5];
  return marked('tăng trưởng nhiều năm', g, () => `LNST ${years} năm ${fmtPct(g)}/năm, ${side(g, 12, 1, ['dưới', 'bằng', 'trên'])} mốc 12%`, -5, 12, 25);
}

function quarterGrowth(f) {
  const q = (Array.isArray(f.gq?.profit) ? f.gq.profit : []).slice(0, 4);
  const known = q.filter(fin);
  if (known.length < 3) return miss('tăng trưởng theo quý');
  const pts = known.reduce((a, g) => a + grade(g, -30, 5, 30), 0) / known.length;
  return hit(pts, `LNST so cùng kỳ tăng ở ${known.filter((g) => g > 0).length}/${known.length} quý gần nhất${fin(q[0]) ? `, mới nhất ${fmtPct(q[0])}` : ''}`);
}

function marginCriterion(f, med) {
  const v = f.netMargin;
  if (!fin(v)) return miss('biên lãi ròng');
  if (v <= 0) return hit(0, `Biên lãi ròng ${num(v)}%, không có lãi`);
  if (med === null) return miss('biên lãi ròng', NO_PEERS);
  // Distance to the median relative to its size; a margin near 0 is never good, whatever the industry earns.
  return hit(Math.min(ramp(v, 0, 5), ramp((v - med) / Math.max(Math.abs(med), 5), -0.6, 0.6)), `Biên lãi ròng ${vsMedian(v, med, 1, '%')}`);
}

// ROE and ROIC are one criterion (they overlap): the average of the two grades. ROIC alone tells whether a high ROE is borrowed.
function returnCriterion(f, withRoic) {
  if (negativeEquity(f) && fin(f.roe)) return hit(0, 'Vốn chủ âm nên ROE không có nghĩa');
  const roe = marked('ROE', f.roe, (v) => `ROE ${vsMark(v, 15)}`, 0, 15, 25);
  if (!withRoic || negativeEquity(f) || !fin(f.roic)) return roe;
  const pts = grade(f.roic, 0, ROIC_MARK, 20);
  const text = `ROIC ${vsMark(f.roic, ROIC_MARK)}`;
  if (roe.miss) return hit(pts, text);
  const borrowed = round(f.roe, 1) >= 15 && round(f.roic, 1) < ROIC_MARK && fin(f.debtEq) && f.debtEq >= 1;
  return hit((roe.pts + pts) / 2, `${roe.text}; ${text}${borrowed ? ' (ROE cao một phần nhờ vay nợ)' : ''}`);
}
// The newest 3 to 5 years in a row where both the profit and this cash flow are known -> totals, or null.
function cashYears(f, field) {
  const own = Array.isArray(f.yr?.[field]) ? f.yr[field] : [];
  const profit = Array.isArray(f.yr?.profit) ? f.yr.profit : [];
  let n = 0;
  while (n < 5 && fin(own[n]) && fin(profit[n])) n++;
  if (n < 3) return null;
  const sum = (xs) => xs.slice(0, n).reduce((a, b) => a + b, 0);
  return { n, cash: sum(own), profit: sum(profit), positive: own.slice(0, n).filter((x) => x > 0).length };
}
// One good year can be luck or late payments, so the 4 newest quarters count half and the years together the other half.
function cashCriterion(f) {
  const now = fin(f.cfo) && f.cfo < 0
    ? hit(0, `Dòng tiền kinh doanh âm ${money(-f.cfo)} trong 4 quý gần nhất`)
    : marked('dòng tiền kinh doanh', f.cfoProfit, (v) => `Dòng tiền kinh doanh bằng ${num(v)} lần lợi nhuận, ${side(v, 0.8, 1, ['dưới', 'bằng', 'trên'])} mốc 0,8`, 0, 0.8, 1.2);
  const y = cashYears(f, 'cfo');
  if (now.miss || !y || y.profit <= 0) return now;
  const ratio = y.cash / y.profit;
  return hit((now.pts + grade(ratio, 0, 0.8, 1.2)) / 2, `${now.text}; cộng ${y.n} năm ${y.cash < 0 ? `âm ${money(-y.cash)}` : `bằng ${num(ratio)} lần`}`);
}
function fcfCriterion(f) {
  const y = cashYears(f, 'fcf');
  if (!y) return miss('dòng tiền tự do nhiều năm');
  if (y.profit <= 0 && y.cash >= 0) return miss('dòng tiền tự do nhiều năm', 'Lợi nhuận cộng dồn không dương nên không so được');
  const ratio = y.cash / y.profit;
  const invests = y.cash < 0 && cashYears(f, 'cfo')?.cash > 0;
  const what = y.cash < 0 ? `âm ${money(-y.cash)}` : `bằng ${num(ratio)} lần lợi nhuận, ${side(ratio, 0.3, 1, ['dưới', 'bằng', 'trên'])} mốc 0,3`;
  return hit(y.profit <= 0 ? 0 : grade(ratio, -0.5, 0.3, 1), `Dòng tiền tự do (FCF) cộng ${y.n} năm ${what}, dương ${y.positive}/${y.n} năm${invests ? '; tiền kinh doanh vẫn dương nên có thể do đang đầu tư lớn' : ''}`);
}

function qualityCriteria(f, kind, med) {
  const hollow = negativeEquity(f);
  const roe = returnCriterion(f, kind === 'company');
  const growth = [longGrowth(f, lossOf(f)), quarterGrowth(f)];
  if (kind === 'bank') {
    return [
      marked('nợ xấu', f.npl, (v) => `Nợ xấu ${vsMark(v, 2)}`, 4, 2, 0.5),
      marked('dự phòng nợ xấu', f.coverage, (v) => `Dự phòng bằng ${vsMark(v, 100, 0)} nợ xấu`, 40, 100, 200),
      roe,
      marked('NIM', f.nim, (v) => `Biên lãi cho vay (NIM) ${vsMark(v, 3)}`, 1.5, 3, 4.5),
      marked('CIR', f.cir, (v) => `Chi phí trên thu nhập (CIR) ${vsMark(v, 45)}`, 60, 45, 30),
      ...growth,
    ];
  }
  if (kind === 'finance') return [roe, ...growth, marginCriterion(f, med.netMargin)];
  return [
    roe, ...growth,
    hollow && fin(f.debtEq) ? hit(0, 'Vốn chủ âm nên không đo được nợ vay trên vốn') : marked('nợ vay', f.debtEq, (v) => `Nợ vay bằng ${num(v)} lần vốn chủ, ${side(v, 1, 1, ['dưới', 'bằng', 'trên'])} mốc 1`, 2, 1, 0),
    cashCriterion(f),
    fcfCriterion(f),
    marginCriterion(f, med.netMargin),
    marked('tỷ trọng kinh doanh chính', f.coreShare, (v) => (v > 100 ? 'Lợi nhuận trước thuế đến trọn từ kinh doanh chính' : v <= 0 ? 'Kinh doanh chính không có lãi, lợi nhuận đến từ nguồn khác' : `Kinh doanh chính góp ${num(v, 0)}% lợi nhuận trước thuế, ${side(v, 70, 0, ['dưới', 'bằng', 'trên'])} mốc 70%`), 30, 70, 100),
  ];
}

// ---- technical ----
const gapText = (gap, name) => { const s = side(gap, 0, 1, ['thấp hơn', '', 'cao hơn']); return s ? `Giá ${s} ${name} ${num(Math.abs(gap))}%` : `Giá ngang ${name}`; };
const maCriterion = (close, n, width) => {
  const gap = overMa(close, n);
  return fin(gap) ? hit(ramp(gap, -width, width), gapText(gap, `MA${n}`)) : miss(`MA${n}`, NO_BARS);
};
// MA20 also has a "too far above" end: full points up to +10%, none from STRETCH_MA20_PCT on.
function nearMaCriterion(close) {
  const gap = overMa(close, 20);
  if (!fin(gap) || gap <= 10) return maCriterion(close, 20, 5);
  return hit(ramp(gap, STRETCH_MA20_PCT, 10), `${gapText(gap, 'MA20')}, ${gap >= STRETCH_MA20_PCT ? 'đã kéo căng' : 'bắt đầu xa đường trung bình'}`);
}
// The highest technical score a stock can get when it is stretched or thinly traded, whatever the other criteria say.
function technicalCaps(d) {
  const gap = overMa(d.close, 20);
  const vnd = avgTradedValue(d.close, d.volume ?? [], 20);
  const bn = fin(vnd) && vnd >= 0 ? vnd / 1e9 : null;
  return [
    fin(gap) && gap >= STRETCH_MA20_PCT && { max: 6, text: `Giá đã cao hơn MA20 từ ${STRETCH_MA20_PCT}% nên phần này tối đa 6 điểm: dễ mua đuổi` },
    bn !== null && bn < 1 && { max: 4, text: 'Giao dịch dưới 1 tỉ mỗi phiên nên phần này tối đa 4 điểm: khó mua bán' },
    bn !== null && bn >= 1 && bn < 5 && { max: 6, text: 'Giao dịch dưới 5 tỉ mỗi phiên nên phần này tối đa 6 điểm' },
  ];
}

function slopeCriterion(close) {
  const now = maLast(close, 50);
  const then = maLast(close.slice(0, -20), 50);
  if (now === null || !(then > 0)) return miss('hướng MA50', NO_BARS);
  const g = (now / then - 1) * 100;
  return hit(ramp(g, -4, 4), `MA50 ${side(g, 0, 1, ['đi xuống', 'đi ngang', 'đi lên'])}: ${fmtPct(g)} sau 20 phiên`);
}

function highCriterion(d) {
  const n = d.close.length;
  const top = Math.max(...(Array.isArray(d.high) ? d.high : d.close).slice(-250).filter(fin), last(d.close));
  if (n < YEAR_BARS || !(top > 0)) return miss('đỉnh 52 tuần', NO_BARS);
  const below = (1 - last(d.close) / top) * 100;
  return hit(grade(below, 40, 15, 0), round(below, 1) === 0 ? 'Bằng đỉnh 52 tuần' : `Thấp hơn đỉnh 52 tuần ${num(below)}%, ${side(below, 15, 1, ['trong', 'bằng', 'quá'])} mốc 15%`);
}

function strengthCriterion(stock, market) {
  const { rel } = returnsVsIndex(stock, market).find((r) => r.n === 60);
  if (!fin(rel)) return miss('so với VN-Index', stock.d.close.length > 60 ? NO_DATA : NO_BARS);
  const s = side(rel, 0, 1, ['yếu hơn', '', 'mạnh hơn']);
  return hit(ramp(rel, -15, 15), s ? `60 phiên qua ${s} VN-Index ${num(Math.abs(rel))} điểm %` : '60 phiên qua ngang VN-Index');
}

function liquidityCriterion(d) {
  const vnd = avgTradedValue(d.close, d.volume ?? [], 20);
  if (!fin(vnd) || vnd < 0) return miss('giá trị giao dịch');
  const bn = vnd / 1e9;
  return hit(grade(Math.log10(Math.max(bn, 1e-3)), 0, Math.log10(5), Math.log10(50)), `Giao dịch bình quân 20 phiên ${num(bn)} tỉ, ${side(bn, 5, 1, ['dưới', 'bằng', 'trên'])} mốc 5 tỉ`);
}

// Share of the last 20 sessions' volume that was traded on days the price rose.
function volumeCriterion(d) {
  const name = 'khối lượng phiên tăng';
  let up = 0; let down = 0;
  for (let i = d.close.length - 20; i < d.close.length; i++) {
    const v = d.volume?.[i];
    if (!fin(v) || v < 0 || !fin(d.close[i]) || !fin(d.close[i - 1])) return miss(name);
    if (d.close[i] > d.close[i - 1]) up += v; else if (d.close[i] < d.close[i - 1]) down += v;
  }
  if (!(up + down > 0)) return miss(name);
  const share = up / (up + down) * 100;
  return hit(ramp(share, 30, 70), `${num(share, 0)}% khối lượng 20 phiên nằm ở phiên tăng giá, ${side(share, 50, 0, ['dưới', 'bằng', 'trên'])} mốc 50%`);
}

const TECH = 8; // criteria below
function technicalPart(stock, dataset) {
  const d = stock?.d;
  const refuse = (text) => ({ score: null, label: NO_SCORE, capped: false, used: 0, total: TECH, passed: 0, middling: 0, weak: 0, reasons: [{ ok: null, text }] });
  if (!Array.isArray(d?.close) || last(d.close) === null) return refuse('Chưa có dữ liệu giá của mã này.');
  const session = dataset?.session?.date ?? null;
  if (isStaleSeries(d, session)) return refuse(`Chưa có giá phiên ${fmtDate(session)}, giá mới nhất từ ${fmtDate(d.date[d.date.length - 1])}, nên không chấm.`);
  if (d.close.length < MIN_BARS) return refuse(`Mới có ${d.close.length} phiên giá, cần ít nhất ${MIN_BARS}.`);
  return summarize([
    maCriterion(d.close, 200, 15), maCriterion(d.close, 50, 8), nearMaCriterion(d.close), slopeCriterion(d.close),
    highCriterion(d), strengthCriterion(stock, dataset?.market), liquidityCriterion(d), volumeCriterion(d),
  ], null, technicalCaps(d));
}

// ---- criteria -> one part ----
// caps: [{ max, text }] (falsy entries are skipped); the lowest one that really lowers the score is applied and named first.
// passed / middling / weak count the criteria with data, so passed + middling + weak = used.
// Reasons: the strongest plus, the strongest minus, the rest by strength; then what could not be scored.
function summarize(criteria, note = null, caps = []) {
  const have = criteria.filter((c) => fin(c.pts));
  const used = have.length;
  const total = criteria.length;
  const enough = used >= MIN_USED && used >= total / 2;
  const raw = enough ? Math.round(have.reduce((a, c) => a + c.pts, 0) / used * 100) / 10 : null;
  const cap = caps.filter((c) => c && raw !== null && raw > c.max).sort((a, b) => a.max - b.max)[0] ?? null;
  const score = cap ? cap.max : raw;
  const count = (v) => have.filter((c) => okOf(c.pts) === v).length;
  const facts = have.map((c) => ({ ok: okOf(c.pts), text: c.text, far: Math.abs(c.pts - 0.5) })).sort((a, b) => b.far - a.far);
  const first = [facts.find((x) => x.ok === true), facts.find((x) => x.ok === false)].filter(Boolean);
  const gaps = new Map();
  for (const c of criteria) if (!fin(c.pts)) gaps.set(c.why ?? NO_DATA, [...(gaps.get(c.why ?? NO_DATA) ?? []), c.miss]);
  return {
    score, label: labelOf(score), capped: Boolean(cap), used, total, passed: count(true), middling: count(null), weak: count(false),
    reasons: [
      ...(cap ? [{ ok: false, text: cap.text }] : []),
      ...(enough ? [] : [{ ok: null, text: `Chỉ ${used}/${total} tiêu chí có số liệu, chưa đủ để chấm.` }]),
      ...[...first, ...facts.filter((x) => !first.includes(x))].map(({ ok, text }) => ({ ok, text })),
      ...[...gaps].map(([why, names]) => ({ ok: null, text: `${why}: ${names.join(', ')}` })),
      ...(note ? [{ ok: null, text: note }] : []),
    ],
  };
}

const KIND_NOTE = { bank: 'Ngân hàng: không chấm nợ vay và dòng tiền vì đặc thù ngành.', finance: 'Công ty tài chính: không chấm nợ vay và dòng tiền vì đặc thù ngành.', company: null };

// -> { valuation, quality, technical }, each { score: 0..10 (one decimal) | null, label, capped, used, total, passed, middling, weak, reasons: [{ ok: true|false|null, text }] }
// ok: true speaks for the stock, false against it, null is in between or could not be scored.
export function scoreTicker({ stock = null, dataset = null } = {}) {
  const technical = technicalPart(stock, dataset);
  const f = stock?.f;
  if (!f) {
    const none = () => ({ score: null, label: NO_SCORE, used: 0, total: 0, passed: 0, middling: 0, weak: 0, reasons: [{ ok: null, text: 'Chưa có số liệu cơ bản của mã này.' }] });
    return { valuation: none(), quality: none(), technical };
  }
  const kind = kindOf(f);
  const factor = profitFactor(f, kind);
  const lowCore = kind === 'company' && fin(f.coreShare) && f.coreShare < CORE_PCT;
  const steady = lowCore && steadyProfit(f);
  const { medians } = peerMedians(dataset, f.indId, ['pe', 'pb', 'evEbitda', 'netMargin']);
  return {
    valuation: summarize(valuationCriteria(stock, dataset?.session?.date ?? null, kind, medians, factor),
      factor.forgiven && !lossOf(f) ? `Một phần lãi đến từ ngoài kinh doanh chính, nhưng ${REPEATS} nên P/E, PEG vẫn tính theo lãi thật. ${GUESS}` : null),
    quality: summarize(qualityCriteria(f, kind, medians), steady ? `Kinh doanh chính góp dưới ${CORE_PCT}% lợi nhuận nhưng ${REPEATS} nên không giới hạn điểm phần này. ${GUESS}` : KIND_NOTE[kind], [
      lowCore && !steady && { max: 5, text: `Kinh doanh chính góp ${f.coreShare <= 0 ? 'không đáng kể' : `chỉ ${num(f.coreShare, 0)}%`} lợi nhuận trước thuế nên phần này tối đa 5 điểm: cần xem nguồn lãi` },
    ]),
    technical,
  };
}
