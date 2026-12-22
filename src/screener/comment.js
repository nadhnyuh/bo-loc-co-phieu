// Nhận xét từng mã theo quy tắc (bước 5). Module thuần: không DOM, không console, không mạng.
// Dùng chung cho trang (import trình duyệt) và máy quét Node. Mọi ngưỡng là hằng số đặt tên bên dưới.
// Thiếu dữ liệu -> bỏ dòng, không đoán, không ném lỗi.
import { withDefaults } from './model.js';
import { sma, rsiWilder, avgTradedValue } from '../indicators/indicators.js';
import { fmtNum } from '../shared/format.js';

// ---- ngưỡng (đặc tả bước 5) ----
export const STRETCH_MA20_PCT = 15; // giá cao hơn SMA20 từ mức này (%) là đã kéo căng
export const RSI_OVERBOUGHT = 75; // RSI14 từ mức này là vùng quá mua
export const LOW_LIQUIDITY_BN = 1; // GTGD TB20 dưới mức này (tỉ đồng/phiên) là thanh khoản thấp
export const MAX_NOTES = 3; // số dòng nhận xét tối đa cho một mã
const STRETCH_MA_N = 20;
const RSI_PERIOD = 14;
const VOL_N = 20;

export const FOOTNOTE = 'Nhận xét tự động theo quy tắc, không phải khuyến nghị mua bán.';

const fin = (x) => typeof x === 'number' && Number.isFinite(x);
const isObj = (x) => Boolean(x) && typeof x === 'object' && !Array.isArray(x);
const last = (a) => (Array.isArray(a) && a.length ? a[a.length - 1] : null);
const NONE = Object.freeze({ level: 'none', text: '' });

// Bộ lọc có điều kiện cơ bản (fund) đang bật là loại đầu tư, còn lại là loại giao dịch.

// Giá trần = đóng cửa phiên trước × (1 + biên sàn), làm tròn xuống bước giá. 
const BAND = { HOSE: 0.07, HNX: 0.10, UPCOM: 0.15 };
function tickOf(ex, px) {
  if (ex !== 'HOSE') return 100;
  if (px < 10000) return 10;
  if (px < 50000) return 50;
  return 100;
}
export function ceilingOf(prevClose, ex) {
  if (!fin(prevClose) || !Object.hasOwn(BAND, ex)) return null;
  const raw = prevClose * (1 + BAND[ex]);
  const tick = tickOf(ex, raw);
  const ceiling = Math.floor(raw / tick + 1e-9) * tick;
  return ceiling > prevClose ? ceiling : null; // giá quá thấp: biên nhỏ hơn một bước giá, không nói được đâu là trần
}

// 23/12/2026 là phiên cuối của HNX trước khi các mã chuyển sang HOSE. Nến tới ngày đó mà mang nhãn HOSE thì có thể là
// nến HNX (biên 10%) của mã vừa đổi nhãn: không phân biệt được nên không nói gì về giá trần.
const HNX_LAST_SESSION = '2026-12-23';
const bandUnsure = (ex, date) => ex === 'HOSE' && typeof date === 'string' && date <= HNX_LAST_SESSION;

// ---------- nhận xét từng mã ----------

// Điều kiện đang bật của bộ lọc đã kiểm tra chính chỉ số đó chưa?
const activeConds = (preset) => (Array.isArray(preset?.conditions) ? preset.conditions.filter((c) => isObj(c) && c.on).map(withDefaults) : []);
const checksRsi = (conds) => conds.some((c) => (c.type === 'rsiRange' || c.type === 'rsiCrossUp') && c.period === RSI_PERIOD);
const checksMaGap = (conds) => conds.some((c) => c.type === 'priceMaDist' && c.unit === 'D' && c.n === STRETCH_MA_N && c.ma === 'sma');

// stock: { ex, d: { close, low, volume } } (một mã của dataset); preset: { base, conditions }.
// -> mảng ≤ MAX_NOTES chuỗi, theo thứ tự ưu tiên.
export function tickerNotes({ stock = null, preset = null } = {}) {
  const out = [];
  try {
    const d = stock?.d;
    if (!isObj(d) || !Array.isArray(d.close) || d.close.length === 0) return out;
    const conds = activeConds(preset);
    const n = d.close.length;
    const price = d.close[n - 1];
    if (!fin(price)) return out;

    // 1. Đóng cửa bằng giá trần
    const ceil = n >= 2 && !bandUnsure(stock.ex, d.date?.[n - 1]) ? ceilingOf(d.close[n - 2], stock.ex) : null;
    if (ceil !== null && Math.abs(price - ceil) < 1e-6) out.push('Đóng cửa giá trần — phiên sau dễ không mua được.');

    // 2. Kéo căng
    const parts = [];
    const ma20 = last(sma(d.close, STRETCH_MA_N));
    const gap = fin(ma20) && ma20 > 0 ? (price / ma20 - 1) * 100 : null;
    const stretched = gap !== null && gap >= STRETCH_MA20_PCT && !checksMaGap(conds);
    const rsi = last(rsiWilder(d.close, RSI_PERIOD));
    const hot = fin(rsi) && rsi >= RSI_OVERBOUGHT && !checksRsi(conds);
    if (stretched && hot) parts.push(`Giá cao hơn MA20 ${fmtNum(gap, 1)}% — đã kéo căng; RSI ${fmtNum(rsi, 0)} — vùng quá mua.`);
    else if (stretched) parts.push(`Giá cao hơn MA20 ${fmtNum(gap, 1)}% — đã kéo căng.`);
    else if (hot) parts.push(`RSI ${fmtNum(rsi, 0)} — vùng quá mua.`);
    out.push(...parts);

    // 3. Thanh khoản
    const minBn = preset?.base?.minValueBn;
    const tv = Array.isArray(d.volume) ? avgTradedValue(d.close, d.volume, VOL_N) : null;
    if (fin(tv) && !(fin(minBn) && minBn >= LOW_LIQUIDITY_BN) && tv / 1e9 < LOW_LIQUIDITY_BN) {
      out.push(`Thanh khoản thấp (${fmtNum(tv / 1e9, 1)} tỉ/phiên) — khó vào/ra.`);
    }
  } catch { return out.slice(0, MAX_NOTES); }
  return out.slice(0, MAX_NOTES);
}
