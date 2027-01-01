// Risk flags of one ticker (chips in the filter table and "Danh mục", explained in the "Mã" tab), and the profit rules shared with the score.
// Each flag is one fact read from the reports. Flags are never added up, cannot be filtered on, and a missing number raises none.
// The marks are conventions, not tested against price history. Pure: no DOM, no network.
import { fin } from './stats.js';
import { FINANCE } from '../shared/fund.js';
import { fmtNum } from '../shared/format.js';

export const PEAK = 2; // profit of the last 12 months, in times the 5-year average
export const STEADY = 0.6; // the worst of 5 years, as a share of their average
export const NEW_CAPITAL_PCT = 10; // new capital in 4 quarters, % of the equity at the start
export const CORE_PCT = 50; // core business, % of the profit before tax
export const BANK_NPL_PCT = 3; // bank non-performing loan ratio, %
export const BANK_COV_PCT = 60; // bank NPL coverage ratio, %
export const BANK_LDR_PCT = 85; // bank loan-to-deposit ratio threshold, %
export const BANK_PROV_PCT = 60; // bank provision rate threshold, %
export const FINANCE_DEBT_EQ = 2; // finance (securities/insurance) debt / equity threshold
export const REC_MIN_DAYS = 90; // receivable days threshold before flagging a surge
export const REC_SURGE_PCT = 30; // % jump vs prior 4-quarter average
export const INV_MIN_DAYS = 90; // inventory days threshold before flagging a surge
export const INV_SURGE_PCT = 30; // % jump vs prior 4-quarter average
export const INT_COVER_MIN = 2; // EBIT / interest expense threshold
export const INT_DEBT_EQ_MIN = 1; // debt / equity threshold to apply interest coverage flag
export const MAX_FLAGS = 2; // chips shown beside a ticker
const BANK = '8300';
const REAL_ESTATE = '8600'; // real estate: project cycles span years, inventory days say little

export const kindOf = (f) => (f.indId === BANK || [f.npl, f.coverage, f.nim, f.cir, f.ldr].some(fin) ? 'bank' : FINANCE.has(f.indId) ? 'finance' : 'company');

// The last 5 rolling years of profit (newest first), or null when one is unknown.
function years(f) {
  const list = Array.isArray(f?.yr?.profit) ? f.yr.profit.slice(0, 5) : [];
  return list.length === 5 && list.every(fin) ? list : null;
}
const mean = (list) => list.reduce((a, v) => a + v, 0) / list.length;

// Profit of the last 12 months in times the 5-year average. Null without 5 known years or without an average profit.
export function peakRatio(f) {
  const list = years(f);
  const avg = list ? mean(list) : 0;
  return avg > 0 ? list[0] / avg : null;
}
// 5 profitable years, none far below the average and the newest not at a peak.
export function steadyProfit(f) {
  const list = years(f);
  return Boolean(list) && list.every((v) => v > 0) && Math.min(...list) >= STEADY * mean(list) && list[0] < PEAK * mean(list);
}

// Receivable days jump: newest quarter >= REC_MIN_DAYS and >= REC_SURGE_PCT% above the average of the prior 4 quarters (at least 2 valid).
export function receivableSurge(f) {
  const list = Array.isArray(f?.gq?.dRec) ? f.gq.dRec : null;
  if (!list || !fin(list[0]) || list[0] < REC_MIN_DAYS) return null;
  const prior = list.slice(1, 5).filter((v) => fin(v) && v > 0);
  if (prior.length < 2) return null;
  const base = mean(prior);
  const pct = ((list[0] - base) / base) * 100;
  return pct >= REC_SURGE_PCT ? { now: list[0], base, pct } : null;
}

// Inventory days jump: newest quarter >= INV_MIN_DAYS and >= INV_SURGE_PCT% above the average of the prior 4 quarters (at least 2 valid).
// Excludes banks, finance, and real estate (8600) where multi-year project cycles distort inventory days.
export function inventorySurge(f) {
  if (!f || kindOf(f) !== 'company' || f.indId === REAL_ESTATE) return null;
  const list = Array.isArray(f?.gq?.dInv) ? f.gq.dInv : null;
  if (!list || !fin(list[0]) || list[0] < INV_MIN_DAYS) return null;
  const prior = list.slice(1, 5).filter((v) => fin(v) && v > 0);
  if (prior.length < 2) return null;
  const base = mean(prior);
  const pct = ((list[0] - base) / base) * 100;
  return pct >= INV_SURGE_PCT ? { now: list[0], base, pct } : null;
}

const n1 = (v) => fmtNum(v, 1).replace('-', '−');

export function riskFlags(stock) {
  const f = stock?.f;
  if (!f) return [];
  const kind = kindOf(f);
  const company = kind === 'company';
  const bank = kind === 'bank';
  const finance = kind === 'finance';
  const peak = peakRatio(f);
  const rec = company ? receivableSurge(f) : null;
  const inv = company ? inventorySurge(f) : null;
  return [
    company && fin(f.cfo) && f.cfo < 0 && { id: 'cash', label: 'Dòng tiền âm',
      text: 'Kinh doanh 12 tháng qua chi ra nhiều hơn tiền thu về. Hay gặp ở công ty đang tăng tồn kho hoặc bán chịu nhiều; kéo dài thì phải vay thêm hoặc gọi thêm vốn.' },
    peak !== null && peak >= PEAK && { id: 'peak', label: 'Lãi ở đỉnh',
      text: `Lãi 12 tháng qua gấp ${n1(peak)} lần bình quân 5 năm. P/E dễ trông rẻ đúng lúc lãi cao bất thường. Công ty tăng trưởng rất nhanh cũng bị gắn cờ này.` },
    fin(f.newCap) && f.newCap >= NEW_CAPITAL_PCT && { id: 'capital', label: 'Vừa gọi thêm vốn',
      text: `Ước tính 4 quý qua có thêm vốn mới bằng khoảng ${n1(f.newCap)}% vốn chủ đầu kỳ, ngoài phần lãi giữ lại. Vốn mới cần thời gian mới sinh lãi. Sáp nhập công ty cũng có thể làm số này tăng.` },
    company && fin(f.coreShare) && f.coreShare < CORE_PCT && { id: 'core', label: 'Ít lãi cốt lõi',
      text: `Kinh doanh chính góp ${f.coreShare <= 0 ? 'không đáng kể' : `${n1(f.coreShare)}%`} lợi nhuận trước thuế 12 tháng qua. Xem phần còn lại từ đâu và có lặp lại được không.` },
    rec && { id: 'rec', label: 'Phải thu tăng nhanh',
      text: `Số ngày phải thu quý mới nhất lên ${fmtNum(rec.now, 0)} ngày (tăng ${fmtNum(rec.pct, 0)}% so với bình quân ${fmtNum(rec.base, 0)} ngày của 4 quý trước). Cần kiểm tra xem công ty có bán chịu nhiều hoặc khó thu tiền không.` },
    inv && { id: 'inv', label: 'Tồn kho tăng đột biến',
      text: `Số ngày tồn kho quý mới nhất lên ${fmtNum(inv.now, 0)} ngày (tăng ${fmtNum(inv.pct, 0)}% so với bình quân ${fmtNum(inv.base, 0)} ngày của 4 quý trước). Hàng nằm kho lâu có thể cho thấy tiêu thụ chậm hoặc rủi ro phải trích lập giảm giá tồn kho.` },
    company && fin(f.ebitInt) && f.ebitInt < INT_COVER_MIN && fin(f.debtEq) && f.debtEq >= INT_DEBT_EQ_MIN && { id: 'interest', label: 'Khả năng trả lãi vay mỏng',
      text: `Hệ số EBIT/lãi vay chỉ ở mức ${n1(f.ebitInt)} lần (dưới ${INT_COVER_MIN} lần) trong khi Nợ vay/VCSH ở mức ${fmtNum(f.debtEq, 2)} lần (từ ${INT_DEBT_EQ_MIN} lần trở lên). Chi phí lãi vay cao dễ bào mòn lợi nhuận khi doanh thu chững hoặc lãi suất tăng.` },
    bank && fin(f.npl) && f.npl >= BANK_NPL_PCT && { id: 'npl', label: 'Nợ xấu cao',
      text: `Tỷ lệ nợ xấu ở mức ${n1(f.npl)}% (từ ${BANK_NPL_PCT}% trở lên). Chất lượng tài sản yếu làm tăng áp lực trích lập dự phòng và bào mòn lợi nhuận.` },
    bank && fin(f.coverage) && f.coverage < BANK_COV_PCT && { id: 'coverage', label: 'Bao phủ nợ xấu thấp',
      text: `Tỷ lệ bao phủ nợ xấu chỉ còn ${n1(f.coverage)}% (dưới ${BANK_COV_PCT}%). Bộ đệm dự phòng mỏng khiến lợi nhuận dễ biến động mạnh nếu nợ xấu tiếp tục tăng.` },
    bank && fin(f.ldr) && f.ldr >= BANK_LDR_PCT && { id: 'ldr', label: 'Thanh khoản căng',
      text: `Tỷ lệ cho vay trên huy động (LDR) ở mức ${n1(f.ldr)}% (từ ${BANK_LDR_PCT}% trở lên). Thanh khoản eo hẹp tạo áp lực lên huy động vốn và chi phí vốn.` },
    bank && fin(f.provRate) && f.provRate >= BANK_PROV_PCT && { id: 'provRate', label: 'Trích lập dự phòng cao',
      text: `Tỷ lệ chi phí dự phòng trên LN trước dự phòng (provRate) ở mức ${n1(f.provRate)}% (từ ${BANK_PROV_PCT}% trở lên). Áp lực trích lập dự phòng lớn đang ăn mòn đáng kể lợi nhuận hoạt động.` },
    finance && fin(f.debtEq) && f.debtEq > FINANCE_DEBT_EQ && { id: 'leverage', label: 'Đòn bẩy tài chính cao',
      text: `Hệ số nợ vay trên vốn chủ sở hữu (Debt/Equity) ở mức ${n1(f.debtEq)} lần (trên ${FINANCE_DEBT_EQ} lần). Đòn bẩy cao làm tăng tính nhạy cảm với biến động thị trường tài chính và thanh khoản.` },
  ].filter(Boolean);
}
