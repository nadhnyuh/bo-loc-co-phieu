// Nhận xét từng mã theo quy tắc (bước 5). Module thuần: không DOM, không console, không mạng.
// Dùng chung cho trang (import trình duyệt) và máy quét Node. Mọi ngưỡng là hằng số đặt tên bên dưới.
// Thiếu dữ liệu -> bỏ dòng, không đoán, không ném lỗi.
import { withDefaults } from './model.js';
import { sma, rsiWilder, avgTradedValue } from '../indicators/indicators.js';
import { rrgForStock } from '../dash/rrg.js';
import { pricePosition } from '../dash/stats.js';
import { tickerFlow } from '../dash/ticker.js';
import { kindOf } from '../dash/flags.js';
import { fmtNum } from '../shared/format.js';

// ---- ngưỡng (đặc tả bước 5) ----
export const STRETCH_MA20_PCT = 15; // giá cao hơn SMA20 từ mức này (%) là đã kéo căng
export const RSI_OVERBOUGHT = 75; // RSI14 từ mức này là vùng quá mua
export const LOW_LIQUIDITY_BN = 1; // GTGD TB20 dưới mức này (tỉ đồng/phiên) là thanh khoản thấp
export const LONG_UPPER_WICK_RATIO = 0.6; // râu trên chiếm từ mức này trở lên của biên độ nến là dài
export const LONG_UPPER_WICK_PCT = 2; // râu trên dài ít nhất chừng này % giá đóng cửa (tránh nhiễu nến biên độ siêu nhỏ)
export const FLOW_SURGE_RATIO = 1.8; // GTGD phiên / TB20 từ mức này kèm giá tăng là tiền vào mạnh
export const FLOW_DRY_RATIO = 0.5; // GTGD TB5 / TB20 từ mức này trở xuống là thanh khoản co hẹp rõ
export const NEAR_HIGH_PCT = 5; // cách đỉnh lịch sử trong vòng (%)
export const NEAR_LOW_PCT = 15; // cách đáy lịch sử trong vòng (%)
export const ORG_OWN_HIGH_PCT = 50; // tổ chức nắm từ mức này (%) thì ghi chú tham khảo
export const GM_TREND_PTS = 3; // biên gộp quý mới nhất chênh cùng kỳ từ mức này (điểm %) là mở rộng/thu hẹp rõ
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
// Giá sàn = đóng cửa phiên trước × (1 − biên sàn), làm tròn lên bước giá.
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
export function floorOf(prevClose, ex) {
  if (!fin(prevClose) || !Object.hasOwn(BAND, ex)) return null;
  const raw = prevClose * (1 - BAND[ex]);
  const tick = tickOf(ex, raw);
  const floor = Math.ceil(raw / tick - 1e-9) * tick;
  return floor < prevClose && floor > 0 ? floor : null;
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

// stock: { ex, d: { open, high, low, close, volume }, w, m, f } (một mã của dataset); preset: { base, conditions }; dataset?: toàn bộ dữ liệu (cho RRG).
// -> mảng ≤ MAX_NOTES chuỗi, theo thứ tự ưu tiên.
export function tickerNotes({ stock = null, preset = null, dataset = null, max = MAX_NOTES } = {}) {
  const limit = Number.isInteger(max) && max > 0 ? max : MAX_NOTES;
  const out = [];
  try {
    const d = stock?.d;
    if (!isObj(d) || !Array.isArray(d.close) || d.close.length === 0) return out;
    const conds = activeConds(preset);
    const n = d.close.length;
    const price = d.close[n - 1];
    if (!fin(price)) return out;

    // 1. Đóng cửa bằng giá trần hoặc giá sàn
    const prevClose = n >= 2 && !bandUnsure(stock.ex, d.date?.[n - 1]) ? d.close[n - 2] : null;
    const ceil = prevClose !== null ? ceilingOf(prevClose, stock.ex) : null;
    const floor = prevClose !== null ? floorOf(prevClose, stock.ex) : null;
    if (ceil !== null && Math.abs(price - ceil) < 1e-6) out.push('Đóng cửa giá trần — phiên sau dễ không mua được.');
    else if (floor !== null && Math.abs(price - floor) < 1e-6) out.push('Đóng cửa giá sàn — áp lực bán mạnh, phiên sau dễ mất thanh khoản.');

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

    // 4. Nến râu trên dài (áp lực bán ở vùng giá cao)
    const open = Array.isArray(d.open) ? d.open[n - 1] : null;
    const high = Array.isArray(d.high) ? d.high[n - 1] : null;
    const low = Array.isArray(d.low) ? d.low[n - 1] : null;
    if (fin(open) && fin(high) && fin(low) && high > low && price > 0) {
      const upperWick = high - Math.max(open, price);
      const wickRatio = upperWick / (high - low);
      const wickPct = (upperWick / price) * 100;
      if (wickRatio >= LONG_UPPER_WICK_RATIO && wickPct >= LONG_UPPER_WICK_PCT) {
        out.push(`Nến có râu trên dài (${fmtNum(wickRatio * 100, 0)}% biên độ phiên) — có áp lực bán ở vùng giá cao.`);
      }
    }

    // 5–10. Nhận xét mở rộng cho tab Mã (chỉ chạy khi truyền dataset, giữ tấm xem nhanh ở tab Lọc gọn)
    if (dataset) {
      // 5. RRG (ưu tiên khung Tuần, sau đó Ngày) khi ở vùng Dẫn sóng hoặc Suy yếu
      const ix = dataset?.market?.vnindex;
      if (ix) {
        const rrgW = rrgForStock(stock, ix, { timeframe: 'w', trail: 1 });
        const rrgD = rrgForStock(stock, ix, { timeframe: 'd', trail: 1 });
        const hit = rrgW && (rrgW.phase === 'lead' || rrgW.phase === 'lag')
          ? { tf: 'Tuần', ...rrgW }
          : rrgD && (rrgD.phase === 'lead' || rrgD.phase === 'lag')
            ? { tf: 'Ngày', ...rrgD }
            : null;
        if (hit) {
          out.push(hit.phase === 'lead'
            ? `RRG ${hit.tf} ở vùng Dẫn sóng — mạnh hơn VN-Index và đà vẫn tăng.`
            : `RRG ${hit.tf} ở vùng Suy yếu — yếu hơn VN-Index và đà còn giảm.`);
        }
      }

      // 6. Nhịp giao dịch nổi bật (tickerFlow)
      const flow = tickerFlow(stock);
      if (flow) {
        const priceUp = n >= 2 && fin(d.close[n - 2]) && price > d.close[n - 2];
        if (fin(flow.ratio) && flow.ratio >= FLOW_SURGE_RATIO && priceUp) {
          out.push(`GTGD phiên gấp ${fmtNum(flow.ratio, 1)} lần TB20 kèm giá tăng — thanh khoản tăng mạnh.`);
        } else if (fin(flow.flow5v20) && flow.flow5v20 <= FLOW_DRY_RATIO) {
          out.push(`GTGD TB5 bằng ${fmtNum(flow.flow5v20, 2)} lần TB20 — thanh khoản co hẹp rõ.`);
        }
      }

      // 7. Vị trí dài hạn (pricePosition)
      const pos = pricePosition(stock);
      if (pos) {
        if (pos.hasHistory && fin(pos.fromHighPct) && pos.fromHighPct >= -NEAR_HIGH_PCT && pos.fromHighPct <= 0) {
          out.push(`Giá sát đỉnh lịch sử (cách ${fmtNum(Math.abs(pos.fromHighPct), 1)}%).`);
        } else if (pos.hasHistory && fin(pos.fromLowPct) && pos.fromLowPct >= 0 && pos.fromLowPct <= NEAR_LOW_PCT) {
          out.push(`Giá gần đáy lịch sử (cách ${fmtNum(pos.fromLowPct, 1)}%).`);
        } else if (fin(pos.ma200wPct) && pos.ma200wPct < 0) {
          out.push(`Giá đang dưới MA200 tuần (${fmtNum(pos.ma200wPct, 1)}%).`);
        }
      }

      // 8. Xu hướng biên lợi nhuận gộp (doanh nghiệp thường)
      const f = stock?.f;
      if (isObj(f) && kindOf(f) === 'company') {
        const gm = Array.isArray(f.gq?.gm) ? f.gq.gm : null;
        if (gm && fin(gm[0]) && fin(gm[1]) && fin(gm[4]) && fin(gm[5])) {
          const diff0 = gm[0] - gm[4];
          const diff1 = gm[1] - gm[5];
          if (diff0 >= GM_TREND_PTS && diff1 >= 1) {
            out.push(`Biên gộp đang mở rộng (+${fmtNum(diff0, 1)} điểm % so với cùng kỳ năm trước) — sức định giá hoặc đầu vào cải thiện.`);
          } else if (diff0 <= -GM_TREND_PTS && diff1 <= -1) {
            out.push(`Biên gộp đang thu hẹp (−${fmtNum(Math.abs(diff0), 1)} điểm % so với cùng kỳ năm trước) — cần kiểm tra sức cạnh tranh hoặc giá vốn.`);
          }
        }

        // 9. Bóc tách nguồn gốc ROE (tư duy DuPont)
        if (fin(f.roe) && f.roe >= 15) {
          if (fin(f.debtEq) && f.debtEq >= 1.5 && fin(f.roa) && f.roa < 6) {
            out.push(`ROE cao (${fmtNum(f.roe, 1)}%) chủ yếu nhờ đòn bẩy nợ lớn (Nợ vay/VCSH ${fmtNum(f.debtEq, 1)} lần, ROA ${fmtNum(f.roa, 1)}%).`);
          } else if (fin(f.netMargin) && f.netMargin >= 15 && fin(f.debtEq) && f.debtEq < 0.8) {
            out.push(`ROE cao (${fmtNum(f.roe, 1)}%) đi cùng biên ròng dày (${fmtNum(f.netMargin, 1)}%) và nợ thấp — chất lượng sinh lời bền.`);
          } else if (fin(f.netMargin) && f.netMargin > 0 && f.netMargin < 8 && fin(f.roa) && f.roa >= 10 && (!fin(f.debtEq) || f.debtEq < 1)) {
            out.push(`ROE cao (${fmtNum(f.roe, 1)}%) nhờ vòng quay tài sản nhanh dù biên ròng mỏng (${fmtNum(f.netMargin, 1)}%).`);
          }
        }
      }

      // 10. Sở hữu tổ chức (chỉ thông tin, không phán tốt/xấu)
      const orgOwn = stock?.f?.orgOwn;
      if (fin(orgOwn) && orgOwn >= ORG_OWN_HIGH_PCT) {
        out.push(`Tổ chức nắm ước tính ${fmtNum(orgOwn, 1)}% cổ phần (thông tin tham khảo).`);
      }
    }
  } catch { return out.slice(0, limit); }
  return out.slice(0, limit);
}
