// Telegram messages: per-preset result text, operational alerts and the (quiet) HTTP sender.
// Public repo + public Action logs: nothing here ever prints the token, chat id, message text,
// preset conditions or Telegram API responses; failures give a generic ::warning:: only.
import { PRESETS, TELEGRAM_DEFAULTS, normalizeCondition, validateCondition } from '../src/screener/model.js';
import { evalCondition } from '../src/screener/evaluate.js';
import { serializeState } from '../src/ui/persist.js';
import { fmtPrice, fmtPct, fmtDate, fmtNum } from '../src/shared/format.js';

const MAX_ROWS = 15;
const EXCHANGES = ['HOSE', 'HNX', 'UPCOM'];
const API = 'https://api.telegram.org';

const isObj = (x) => Boolean(x) && typeof x === 'object' && !Array.isArray(x);

function defaultPresets() {
  return TELEGRAM_DEFAULTS.map((id) => {
    const p = PRESETS.find((x) => x.id === id);
    return { name: p.name, ...structuredClone(serializeState({ base: p.base, conditions: p.conditions })) };
  });
}

function validPreset(p) {
  if (!isObj(p) || typeof p.name !== 'string' || !p.name.trim()) return false;
  const b = p.base;
  if (!isObj(b) || !Array.isArray(b.exchanges) || b.exchanges.length === 0 || !b.exchanges.every((e) => EXCHANGES.includes(e))) return false;
  if (typeof b.minValueBn !== 'number' || !Number.isFinite(b.minValueBn) || b.minValueBn < 0) return false;
  if (!Array.isArray(p.conditions) || p.conditions.length === 0) return false;
  // An all-off list would match every stock: treat it as a broken config rather than widen the result.
  if (!p.conditions.some((c) => isObj(c) && c.on === true)) return false;
  return p.conditions.every((c) => isObj(c) && typeof c.id === 'string' && typeof c.on === 'boolean' && validateCondition(c) === null);
}

// text: content of config/telegram.json, or null when the file is missing.
// Broken JSON / wrong shape -> the two default presets. A broken preset is dropped; its warning names only the preset.
export function loadTelegramConfig(text) {
  let cfg = null;
  try { cfg = JSON.parse(text); } catch { cfg = null; }
  if (!isObj(cfg) || cfg.v !== 1 || !Array.isArray(cfg.presets)) {
    return { presets: defaultPresets(), warnings: text == null ? [] : ['Cấu hình Telegram lỗi: dùng hai bộ lọc mặc định'] };
  }
  const presets = [];
  const warnings = [];
  for (const p of cfg.presets) {
    if (validPreset(p)) {
      presets.push({ name: p.name, base: structuredClone(p.base), conditions: p.conditions.map(normalizeCondition) });
    } else {
      const name = isObj(p) && typeof p.name === 'string' && p.name.trim() ? p.name.trim() : '?';
      warnings.push(`Bỏ qua bộ lọc «${name}»: cấu hình lỗi`);
    }
  }
  if (presets.length === 0 && cfg.presets.length > 0) {
    warnings.push('Mọi bộ lọc Telegram đều lỗi: dùng hai bộ lọc mặc định');
    return { presets: defaultPresets(), warnings };
  }
  return { presets, warnings };
}

const PCT_METRICS = new Set(['roe', 'roa', 'growth5y', 'epsGrowth', 'grossMargin', 'netMargin', 'divYield',
  'npl', 'coverage', 'nim', 'cir', 'ldr', 'loanGrowth']);
const METRIC_LABEL = {
  pe: 'P/E', pb: 'P/B', roe: 'ROE', roa: 'ROA', growth5y: 'TT 5 năm', epsGrowth: 'TT EPS', de: 'D/E', debtEq: 'Nợ/VCSH',
  ebitInt: 'EBIT/lãi vay', divYield: 'Cổ tức', capBn: 'Vốn hóa', evEbitda: 'EV/EBITDA', grossMargin: 'Biên gộp',
  netMargin: 'Biên ròng', cfo: 'CFO', fcf: 'FCF', cfoProfit: 'CFO/LN', npl: 'Nợ xấu', coverage: 'Bao phủ nợ xấu',
  nim: 'NIM', cir: 'CIR', ldr: 'LDR', loanGrowth: 'TT tín dụng',
};

function keyText(key) {
  if (!key) return '';
  const v = key.value;
  if (key.label === 'KL') return `KL ×${fmtNum(v, 1)}`;
  const label = METRIC_LABEL[key.label] || key.label;
  if (PCT_METRICS.has(key.label)) return `${label} ${fmtNum(v, 1)}%`;
  if (key.label === 'capBn') return `${label} ${fmtNum(v, 0)} tỉ`;
  return `${label} ${fmtNum(v, 1)}`;
}

function rowLine(r) {
  const rsi = r.rsi === null || r.rsi === undefined ? '—' : fmtNum(r.rsi, 0);
  return `${r.t}  ${fmtPrice(r.price)}  ${fmtPct(r.chgPct)}  RSI ${rsi}  ${keyText(r.key)}`;
}

// Name of the VN-Index condition that failed (so an empty result can say why), or null.
function vnindexBlock(preset, dataset) {
  for (const raw of preset.conditions) {
    if (!raw.on) continue;
    const c = normalizeCondition(raw);
    if (c.type !== 'vnindexMa') continue;
    const r = evalCondition(c, {}, { market: dataset.market, session: dataset.session?.date ?? dataset.session });
    if (!r.missing && !r.pass) return `VN-Index ${c.op === 'above' ? 'dưới' : 'trên'} MA${c.n}`;
  }
  return null;
}

// result = screen(dataset, preset.conditions, preset.base); rows keep the same order the page shows.
export function formatPresetMessage({ preset, result, dataset, session, pageUrl }) {
  const rows = result.rows;
  const lines = [];
  if (rows.length === 0) {
    const why = vnindexBlock(preset, dataset);
    lines.push(`${preset.name} — không có mã nào khớp${why ? ` — ${why}` : ''}`);
  } else {
    lines.push(`📊 ${preset.name} — ${rows.length} mã khớp (phiên ${fmtDate(session)})`);
    for (const r of rows.slice(0, MAX_ROWS)) lines.push(rowLine(r));
    if (rows.length > MAX_ROWS) lines.push(`(+ ${rows.length - MAX_ROWS} mã khác)`);
  }
  const lacking = (result.notLoaded || 0) + (result.missing || 0);
  if (lacking > 0) {
    const universe = dataset.stocks.filter((s) => preset.base.exchanges.includes(s.ex)).length;
    lines.push(`⚠️ Thiếu dữ liệu ${lacking}/${universe} mã`);
  }
  lines.push(`Mở bộ lọc: ${pageUrl}`);
  return lines.join('\n');
}

// Once per session; catchUp = the make-up run. The caller records manifest.telegramSentFor = session
// only for a CLOSED session (never for a partial intraday one).
export function shouldSend({ manifest, loaded, universe, catchUp, session }) {
  if (manifest?.telegramSentFor === session) return false;
  const full = universe > 0 && loaded / universe >= 0.98;
  return full || Boolean(catchUp);
}

// Returns true on success. Logs only a generic warning: never the token, chat id, text or API response.
export async function sendTelegram({ token, chatId, text, fetchImpl = fetch }) {
  try {
    const res = await fetchImpl(`${API}/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text, disable_web_page_preview: true }),
    });
    if (res && res.ok) return true;
  } catch { /* fall through to the generic warning */ }
  console.log('::warning::Gửi Telegram không thành công');
  return false;
}

// Finds the chat id from the newest update when TELEGRAM_CHAT_ID is not set. Returns a string or null; prints nothing.
export async function resolveChatId({ token, fetchImpl = fetch }) {
  try {
    const res = await fetchImpl(`${API}/bot${token}/getUpdates`);
    if (!res || !res.ok) return null;
    const body = await res.json();
    const list = Array.isArray(body?.result) ? body.result : [];
    for (let i = list.length - 1; i >= 0; i--) {
      const u = list[i];
      const chat = u?.message?.chat ?? u?.channel_post?.chat ?? u?.my_chat_member?.chat;
      if (chat && chat.id !== undefined && chat.id !== null) return String(chat.id);
    }
  } catch { /* generic null */ }
  return null;
}

export function alertText(kind, data = {}) {
  switch (kind) {
    case 'renew_failed':
      return `⚠️ Mất kết nối TCBS — mở login.html đăng nhập lại ở trang login.html, rồi cập nhật cả ba secret TCBS_CLIENT_ID, TCBS_CLIENT_SECRET, TCBS_REFRESH_TOKEN (không đổi TOKEN_KEY).\n${data.pageUrl}login.html`;
    case 'refresh_expiring':
      return `⚠️ Mã gia hạn TCBS còn dưới 2 ngày${data.daysLeft !== undefined ? ` (còn ${fmtNum(data.daysLeft, 1)} ngày)` : ''} — mở trang login.html đăng nhập lại, rồi cập nhật cả ba secret TCBS_CLIENT_ID, TCBS_CLIENT_SECRET, TCBS_REFRESH_TOKEN (không đổi TOKEN_KEY).${data.pageUrl ? `\n${data.pageUrl}login.html` : ''}`;
    case 'missing_secret':
      return `⚠️ Thiếu secret ${(data.names || []).join(', ') || 'cấu hình'} — thêm vào Settings → Secrets của repo rồi chạy lại.`;
    case 'catchup_incomplete':
      return `⚠️ Lượt bù đã chạy xong nhưng dữ liệu vẫn chưa đủ${data.loaded !== undefined && data.universe ? ` (${data.loaded}/${data.universe} mã)` : ''}.`;
    case 'pass_rotated':
      return '🔑 Mật khẩu dữ liệu đã được đổi — nhập lại mật khẩu mới trên trang; lịch sử theo dõi tín hiệu bắt đầu lại.';
    case 'measure_failed':
      return '⚠️ Bước đo hiệu quả bộ lọc gặp lỗi và đã bị bỏ qua; quét hằng ngày không bị ảnh hưởng (xem nhật ký Actions).';
    case 'keepalive':
      return '✅ Bộ quét vẫn đang chạy (tin giữ kết nối).';
    default:
      return '⚠️ Cảnh báo từ bộ quét.';
  }
}
