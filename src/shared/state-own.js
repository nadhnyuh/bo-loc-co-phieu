// Ước tính sở hữu nhà nước từ danh sách cổ đông lớn TCBS (getLargeShareHolders.listShareHolder).
// Hàm thuần, không mạng. Đây là ước tính theo tên cổ đông, không phải số liệu chính thức.

// Mã tổ chức (trường `ticker` của cổ đông) chắc chắn là nhà nước. Giữ ngắn; thêm mã ở đây.
export const STATE_TICKERS = ['SCIC', 'PETROVN', 'EVN', 'VNPT', 'VIETTEL', 'VINACOMIN', 'TKV', 'VINACHEM', 'PLX_HOLD'];
// Tên (đã chuẩn hoá) chứa một trong các cụm này là nhà nước.
export const STATE_NAME_PARTS = [
  'nha nuoc', 'bo tai chinh', 'bo quoc phong', 'bo cong an', 'bo cong thuong', 'bo giao thong', 'bo xay dung',
  'bo nong nghiep', 'uy ban nhan dan', 'ubnd', 'quan doi', 'quoc gia viet nam',
];
// Tên bắt đầu bằng một trong các cụm này, kết thúc bằng "viet nam", và không chứa cụm loại trừ: nhà nước.
export const STATE_NAME_STARTS = ['tap doan ', 'tong cong ty '];
export const STATE_NAME_ENDS = 'viet nam';
export const STATE_NAME_EXCLUDE = ['co phan', ' cp ', 'jsc'];
export const MAX_HOLDERS = 5;

const fin = (x) => typeof x === 'number' && Number.isFinite(x);
const round2 = (x) => Math.round(x * 100) / 100;

// Bỏ dấu tiếng Việt (đ -> d), chữ thường, dấu gạch thành khoảng trắng, gộp khoảng trắng.
export function normName(s) {
  if (typeof s !== 'string') return '';
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').toLowerCase()
    .replace(/[-\u2010-\u2015\u2212]/g, ' ').replace(/\s+/g, ' ').trim();
}

function isState(row, name) {
  if (typeof row.ticker === 'string' && STATE_TICKERS.includes(row.ticker.trim().toUpperCase())) return true;
  if (STATE_NAME_PARTS.some((p) => name.includes(p))) return true;
  return STATE_NAME_STARTS.some((p) => name.startsWith(p)) && name.endsWith(STATE_NAME_ENDS)
    && !STATE_NAME_EXCLUDE.some((x) => name.includes(x));
}

// Tên bị TCBS MCP che ẩn danh (vd "<SENSITIVE_ENTITY>").
export function isMaskedName(s) {
  return typeof s === 'string' && /^<[^>]+>$/.test(s.trim());
}

// listShareHolder: [{no, ticker, name, ownPercent}] (ownPercent là tỉ lệ: 0.0567 = 5,67%).
// -> { pct, holders: [{name, pct}] } (pct theo %), hoặc null khi không có dữ liệu dùng được.
export function stateOwnership(listShareHolder) {
  if (!Array.isArray(listShareHolder)) return null;
  let valid = 0;
  let sum = 0;
  const holders = [];
  for (const row of listShareHolder) {
    if (!row || typeof row !== 'object' || typeof row.name !== 'string' || !fin(row.ownPercent) || row.ownPercent < 0) continue;
    if (isMaskedName(row.name)) continue;
    const name = normName(row.name);
    if (name === 'khac') continue;
    valid++;
    if (!isState(row, name)) continue;
    const pct = row.ownPercent * 100;
    sum += pct;
    holders.push({ name: row.name.trim(), pct: round2(pct) });
  }
  if (valid === 0) return null;
  return { pct: round2(sum), holders };
}

export const MAX_ORG_HOLDERS = 8;
export const PERSON_NAME_STARTS = ['ong ', 'ba ', 'mr ', 'mr. ', 'mrs ', 'mrs. ', 'ms ', 'ms. ', 'dr ', 'dr. '];
export const ORG_NAME_PARTS = [
  'cong ty', 'ctcp', 'tnhh', 'tap doan', 'tong cong ty', 'ngan hang', 'quy', 'fund', 'etf', 'bank',
  'ltd', 'llc', 'inc', 'corp', 'jsc', 'group', 'holding', 'holdings', 'capital', 'asset', 'management',
  'investment', 'investments', 'securities', 'insurance', 'trust', 'partners', 'ventures', 'limited',
  'pte', 'plc', 'co.,', 'co', 's.a', 'gmbh', 'ag', 'b.v', 'n.v', 'nha nuoc', 'bo', 'ubnd',
  'uy ban nhan dan', 'scic', 'vien', 'truong dai hoc', 'dai hoc', 'hiep hoi',
];
const ORG_WORD_RE = new RegExp(`(?:^|[\\s.,()/-])(${ORG_NAME_PARTS.map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})(?:$|[\\s.,()/-])`);

function isOrg(row, name, stock) {
  if (PERSON_NAME_STARTS.some((p) => name.startsWith(p))) return false;
  const t = typeof row.ticker === 'string' ? row.ticker.trim().toUpperCase() : '';
  if (t !== '' && t !== stock) return true;
  if (isState(row, name)) return true;
  return ORG_WORD_RE.test(name);
}

// Ước tính sở hữu tổ chức (gồm cả tổ chức nhà nước/nước ngoài là cổ đông lớn) từ getLargeShareHolders.listShareHolder.
// stockTicker: mã cổ phiếu đang xét (TCBS điền chính mã này cho cổ đông cá nhân, nên không coi là mã tổ chức).
// -> { pct, holders: [{name, pct}] } (tối đa MAX_ORG_HOLDERS, sắp giảm dần, tên cắt 100 ký tự), hoặc null khi không có dữ liệu hợp lệ.
export function orgOwnership(listShareHolder, stockTicker = null) {
  if (!Array.isArray(listShareHolder)) return null;
  const stock = typeof stockTicker === 'string' ? stockTicker.trim().toUpperCase() : '';
  let valid = 0;
  let sum = 0;
  const holders = [];
  for (const row of listShareHolder) {
    if (!row || typeof row !== 'object' || typeof row.name !== 'string' || !fin(row.ownPercent) || row.ownPercent < 0) continue;
    if (isMaskedName(row.name)) continue;
    const name = normName(row.name);
    if (name === 'khac') continue;
    valid++;
    if (!isOrg(row, name, stock)) continue;
    const pct = row.ownPercent * 100;
    sum += pct;
    holders.push({ name: row.name.trim().slice(0, 100), pct: round2(pct) });
  }
  if (valid === 0) return null;
  holders.sort((a, b) => b.pct - a.pct);
  return { pct: round2(sum), holders: holders.slice(0, MAX_ORG_HOLDERS) };
}

