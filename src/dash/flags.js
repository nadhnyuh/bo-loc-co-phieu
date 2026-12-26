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
export const MAX_FLAGS = 2; // chips shown beside a ticker
const BANK = '8300';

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

const n1 = (v) => fmtNum(v, 1).replace('-', '−');

export function riskFlags(stock) {
  const f = stock?.f;
  if (!f) return [];
  const kind = kindOf(f);
  const company = kind === 'company';
  const bank = kind === 'bank';
  const peak = peakRatio(f);
  return [
    company && fin(f.cfo) && f.cfo < 0 && { id: 'cash', label: 'Dòng tiền âm',
      text: 'Kinh doanh 12 tháng qua chi ra nhiều hơn tiền thu về. Hay gặp ở công ty đang tăng tồn kho hoặc bán chịu nhiều; kéo dài thì phải vay thêm hoặc gọi thêm vốn.' },
    peak !== null && peak >= PEAK && { id: 'peak', label: 'Lãi ở đỉnh',
      text: `Lãi 12 tháng qua gấp ${n1(peak)} lần bình quân 5 năm. P/E dễ trông rẻ đúng lúc lãi cao bất thường. Công ty tăng trưởng rất nhanh cũng bị gắn cờ này.` },
    fin(f.newCap) && f.newCap >= NEW_CAPITAL_PCT && { id: 'capital', label: 'Vừa gọi thêm vốn',
      text: `Ước tính 4 quý qua có thêm vốn mới bằng khoảng ${n1(f.newCap)}% vốn chủ đầu kỳ, ngoài phần lãi giữ lại. Vốn mới cần thời gian mới sinh lãi. Sáp nhập công ty cũng có thể làm số này tăng.` },
    company && fin(f.coreShare) && f.coreShare < CORE_PCT && { id: 'core', label: 'Ít lãi cốt lõi',
      text: `Kinh doanh chính góp ${f.coreShare <= 0 ? 'không đáng kể' : `${n1(f.coreShare)}%`} lợi nhuận trước thuế 12 tháng qua. Xem phần còn lại từ đâu và có lặp lại được không.` },
    bank && fin(f.npl) && f.npl >= BANK_NPL_PCT && { id: 'npl', label: 'Nợ xấu cao',
      text: `Tỷ lệ nợ xấu ở mức ${n1(f.npl)}% (từ ${BANK_NPL_PCT}% trở lên). Chất lượng tài sản yếu làm tăng áp lực trích lập dự phòng và bào mòn lợi nhuận.` },
    bank && fin(f.coverage) && f.coverage < BANK_COV_PCT && { id: 'coverage', label: 'Bao phủ nợ xấu thấp',
      text: `Tỷ lệ bao phủ nợ xấu chỉ còn ${n1(f.coverage)}% (dưới ${BANK_COV_PCT}%). Bộ đệm dự phòng mỏng khiến lợi nhuận dễ biến động mạnh nếu nợ xấu tiếp tục tăng.` },
  ].filter(Boolean);
}
