// Nhận xét tự động theo quy tắc (bước 5). Module thuần: không DOM, không console, không mạng.
// Dùng chung cho trang (import trình duyệt) và máy quét Node. Mọi ngưỡng là hằng số đặt tên bên dưới.
// Thiếu dữ liệu -> bỏ dòng, không đoán, không ném lỗi.
import { PRESETS, withDefaults } from './model.js';
import { sma, rsiWilder, avgTradedValue } from '../indicators/indicators.js';
import { canonical } from '../ui/persist.js';
import { fmtNum, fmtPct, fmtPrice } from '../shared/format.js';

// ---- ngưỡng (đặc tả bước 5) ----
export const SMALL_SAMPLE = 30; // dưới ngưỡng này: chỉ ghi "chưa đủ mẫu", không ghi tỷ lệ thắng
export const SAME_AS_CONTROL_PTS = 0.5; // |kỳ vọng − kỳ vọng đối chứng| (điểm %) nhỏ hơn mức này thì coi là ngang nhóm đối chứng
export const STRETCH_MA20_PCT = 15; // giá cao hơn SMA20 từ mức này (%) là đã kéo căng
export const RSI_OVERBOUGHT = 75; // RSI14 từ mức này là vùng quá mua
export const LOW_LIQUIDITY_BN = 1; // GTGD TB20 dưới mức này (tỉ đồng/phiên) là thanh khoản thấp
export const STOP_FACTOR = 0.94; // cắt lỗ tham khảo: thấp hơn trong (đáy phiên, giá × STOP_FACTOR), như backtest
export const MAX_NOTES = 3; // số dòng nhận xét tối đa cho một mã
const STRETCH_MA_N = 20;
const RSI_PERIOD = 14;
const VOL_N = 20;

export const FOOTNOTE = 'Nhận xét tự động theo quy tắc, không phải khuyến nghị mua bán.';
export const EDITED_TEXT = 'Bộ lọc đã sửa — số liệu kiểm định không áp dụng';

const fin = (x) => typeof x === 'number' && Number.isFinite(x);
const isObj = (x) => Boolean(x) && typeof x === 'object' && !Array.isArray(x);
const last = (a) => (Array.isArray(a) && a.length ? a[a.length - 1] : null);
const NONE = Object.freeze({ level: 'none', text: '' });

// Giống scanner/signals.kindOf (chép lại để src/ không import ngược từ scanner/); có test đối chiếu.
const kindOf = (preset) => (preset.conditions.some((c) => c && c.on && c.type === 'fund') ? 'invest' : 'trade');

// Giá trần = đóng cửa phiên trước × (1 + biên sàn), làm tròn xuống bước giá. Chép từ scanner/backtest.mjs (có test đối chiếu).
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
  return Math.floor(raw / tick + 1e-9) * tick;
}

// ---------- bộ lọc mẫu hay đã sửa ----------

// preset: { name, base, conditions } (cấu hình Telegram, bộ lọc lưu...). -> { sample, edited }.
// sample = bộ lọc mẫu cùng tên (hoặc null); edited = khác bộ lọc mẫu đó về phạm vi hay điều kiện.
export function sampleOf(preset) {
  if (!isObj(preset) || typeof preset.name !== 'string') return { sample: null, edited: false };
  const sample = PRESETS.find((p) => p.name === preset.name) ?? null;
  if (!sample) return { sample: null, edited: false };
  let edited = true;
  try { edited = canonical({ base: preset.base, conditions: preset.conditions }) !== canonical(sample); } catch { edited = true; }
  return { sample, edited };
}

// ---------- dòng của bộ lọc ----------

const pctAbs = (x) => `${fmtNum(Math.abs(x), 2)}%`;

// preset: bộ lọc mẫu (có name, id) hoặc null; edited: đã sửa so với mẫu; stats: nội dung stats.bin hoặc null.
// -> { level: 'warn'|'info'|'small'|'none', text }
export function filterLine({ preset = null, edited = false, stats = null } = {}) {
  try {
    if (!isObj(preset) || typeof preset.name !== 'string') return NONE;
    if (edited) return { level: 'none', text: EDITED_TEXT };
    if (!isObj(stats)) return NONE;
    const fee = fin(stats.backtest?.feePct) ? stats.backtest.feePct : 0.5;
    const bp = isObj(stats.backtest?.presets) ? stats.backtest.presets : null;
    const b = bp ? (bp[preset.id] ?? Object.values(bp).find((p) => isObj(p) && p.name === preset.name)) : null;
    let src = null;
    if (isObj(b) && isObj(b.main) && fin(b.main.n) && b.main.n > 0) {
      const m = b.main;
      const c = isObj(b.control?.main) ? b.control.main : null;
      src = {
        label: 'Kiểm định 3 năm', short: 'Kiểm định', tail: '3 năm', n: m.n, w1: fin(m.w1Rate) ? m.w1Rate * 100 : null,
        e: fin(m.expectancy) ? m.expectancy * 100 : null,
        ec: c && fin(c.n) && c.n >= SMALL_SAMPLE && fin(c.expectancy) ? c.expectancy * 100 : null,
      };
    } else {
      const s = stats.live?.[preset.name];
      if (isObj(s) && s.kind === 'trade' && fin(s.n)) {
        src = { label: 'Theo dõi thật', short: 'Theo dõi thật', tail: 'theo dõi thật', n: s.n, w1: fin(s.w1) ? s.w1 : null, e: fin(s.expectancy) ? s.expectancy : null, ec: null };
      }
    }
    if (!src) return NONE;
    if (src.n < SMALL_SAMPLE) return { level: 'small', text: `${src.short}: ${fmtNum(src.n, 0)} lệnh — chưa đủ mẫu để kết luận.` };
    if (!fin(src.e) || !fin(src.w1)) return NONE;
    if (src.e <= 0) return { level: 'warn', text: `Cảnh báo: kỳ vọng âm ${pctAbs(src.e)}/lệnh sau phí (${fmtNum(src.n, 0)} lệnh, ${src.tail}).` };
    let text = `${src.label}: thắng ${fmtNum(src.w1, 0)}%, kỳ vọng ${fmtPct(src.e)}/lệnh, ${fmtNum(src.n, 0)} lệnh (phí ${fmtNum(fee, 1)}% mỗi chiều)`;
    text += src.ec !== null && Math.abs(src.e - src.ec) < SAME_AS_CONTROL_PTS ? '; ngang nhóm đối chứng — bộ lọc chưa tạo lợi thế.' : '.';
    return { level: 'info', text };
  } catch { return NONE; }
}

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
    const ceil = n >= 2 ? ceilingOf(d.close[n - 2], stock.ex) : null;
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

    // 3. Cắt lỗ tham khảo (chỉ bộ lọc loại trade)
    const low = Array.isArray(d.low) ? d.low[d.low.length - 1] : null;
    if (preset && Array.isArray(preset.conditions) && kindOf(preset) === 'trade' && fin(low) && price > 0) {
      const stop = Math.min(low, price * STOP_FACTOR);
      out.push(`Cắt lỗ tham khảo ${fmtPrice(stop)} (${fmtPct((stop / price - 1) * 100)}).`);
    }

    // 4. Thanh khoản
    const minBn = preset?.base?.minValueBn;
    const tv = Array.isArray(d.volume) ? avgTradedValue(d.close, d.volume, VOL_N) : null;
    if (fin(tv) && !(fin(minBn) && minBn >= LOW_LIQUIDITY_BN) && tv / 1e9 < LOW_LIQUIDITY_BN) {
      out.push(`Thanh khoản thấp (${fmtNum(tv / 1e9, 1)} tỉ/phiên) — khó vào/ra.`);
    }
  } catch { return out.slice(0, MAX_NOTES); }
  return out.slice(0, MAX_NOTES);
}
