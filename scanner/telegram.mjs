// Telegram messages: per-preset result text, operational alerts and the (quiet) HTTP sender.
// Public repo + public Action logs: nothing here ever prints the token, chat id, message text,
// preset conditions or Telegram API responses; failures give a generic ::warning:: only.
import { PRESETS, TELEGRAM_DEFAULTS, normalizeCondition, validPreset, normBase, stripRemoved } from '../src/screener/model.js';
import { evalCondition, inScope } from '../src/screener/evaluate.js';
import { serializeState } from '../src/ui/persist.js';
import { fmtPrice, fmtPct, fmtDate, fmtNum } from '../src/shared/format.js';
import { tickerNotes } from '../src/screener/comment.js';

const MAX_ROWS = 15;
const NOTE_ROWS = 3; // chỉ vài mã đầu có nhận xét
const NOTE_LINES = 2; // tối đa mỗi mã
const MAX_LEN = 4000; // dưới giới hạn 4096 của Telegram; cắt nhận xét trước, không cắt bảng mã
const API = 'https://api.telegram.org';

const isObj = (x) => Boolean(x) && typeof x === 'object' && !Array.isArray(x);

function defaultPresets() {
  return TELEGRAM_DEFAULTS.map((id) => {
    const p = PRESETS.find((x) => x.id === id);
    return { name: p.name, ...structuredClone(serializeState({ base: p.base, conditions: p.conditions })) };
  });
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
  for (const raw of cfg.presets) {
    const p = isObj(raw) && Array.isArray(raw.conditions) ? { ...raw, conditions: stripRemoved(raw.conditions).conditions } : raw;
    if (validPreset(p)) {
      presets.push({ name: p.name, base: normBase(p.base), conditions: p.conditions.map(normalizeCondition) });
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

const PCT_METRICS = new Set(['roe', 'roa', 'growth5y', 'epsGrowth', 'grossMargin', 'netMargin', 'divYield', 'stockDiv3y',
  'npl', 'coverage', 'nim', 'cir', 'ldr', 'loanGrowth']);
const METRIC_LABEL = {
  pe: 'P/E', pb: 'P/B', roe: 'ROE', roa: 'ROA', growth5y: 'TT 5 năm', epsGrowth: 'TT EPS', de: 'D/E', debtEq: 'Nợ/VCSH',
  ebitInt: 'EBIT/lãi vay', divYield: 'Cổ tức', stockDiv3y: 'CT cổ phiếu 3 năm', capBn: 'Vốn hóa', evEbitda: 'EV/EBITDA', grossMargin: 'Biên gộp',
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
// notes (tuỳ chọn, mặc định false): true thì thêm vài dòng nhận xét thụt lề dưới 3 mã đầu (bước 5).
export function formatPresetMessage({ preset, result, dataset, session, pageUrl, notes: withNotes = false }) {
  const rows = result.rows;
  const comment = withNotes === true;
  const head = [];
  const body = []; // { line, notes: [] }
  const tail = [];
  if (rows.length === 0) {
    const why = vnindexBlock(preset, dataset);
    head.push(`${preset.name} — không có mã nào khớp${why ? ` — ${why}` : ''}`);
  } else {
    head.push(`📊 ${preset.name} — ${rows.length} mã khớp (phiên ${fmtDate(session)})`);
    const byT = comment ? new Map((dataset.stocks || []).map((s) => [s.t, s])) : null;
    rows.slice(0, MAX_ROWS).forEach((r, i) => {
      const notes = comment && i < NOTE_ROWS ? tickerNotes({ stock: byT.get(r.t), preset }).slice(0, NOTE_LINES).map((x) => `  ${x}`) : [];
      body.push({ line: rowLine(r), notes });
    });
    if (rows.length > MAX_ROWS) tail.push(`(+ ${rows.length - MAX_ROWS} mã khác)`);
  }
  const lacking = (result.notLoaded || 0) + (result.missing || 0);
  if (lacking > 0) {
    const universe = dataset.stocks.filter((s) => inScope(s, preset.base)).length;
    tail.push(`⚠️ Thiếu dữ liệu ${lacking}/${universe} mã`);
  }
  tail.push(`Mở bộ lọc: ${pageUrl}`);
  const build = () => [head[0], ...body.flatMap((b) => [b.line, ...b.notes]), ...tail].join('\n');
  let text = build();
  // Quá dài: bỏ nhận xét từ mã cuối lên. Dòng mã và liên kết giữ nguyên.
  while (comment && text.length > MAX_LEN) {
    const b = [...body].reverse().find((x) => x.notes.length > 0);
    if (b) b.notes = [];
    else break;
    text = build();
  }
  return text;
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
    case 'renew_rejected':
      // TCBS answers HTTP 502 both for a dead refresh token and for its own outages, so one failure is not proof.
      return `⚠️ TCBS từ chối gia hạn mã${Number.isInteger(data.status) ? ` (HTTP ${data.status})` : ''}. TCBS trả cùng lỗi này cho cả mã hết hiệu lực lẫn lúc máy chủ trục trặc, nên chưa chắc đã mất kết nối. Chạy lại workflow «Quet co phieu» một lần (chế độ daily); nếu lượt đó vẫn báo lỗi này thì mới đăng nhập lại ở trang login.html, rồi cập nhật cả ba secret TCBS_CLIENT_ID, TCBS_CLIENT_SECRET, TCBS_REFRESH_TOKEN (không đổi TOKEN_KEY).${data.pageUrl ? `\n${data.pageUrl}login.html` : ''}`;
    case 'refresh_expiring':
      return `⚠️ Mã gia hạn TCBS còn dưới 2 ngày${data.daysLeft !== undefined ? ` (còn ${fmtNum(data.daysLeft, 1)} ngày)` : ''} — mở trang login.html đăng nhập lại, rồi cập nhật cả ba secret TCBS_CLIENT_ID, TCBS_CLIENT_SECRET, TCBS_REFRESH_TOKEN (không đổi TOKEN_KEY).${data.pageUrl ? `\n${data.pageUrl}login.html` : ''}`;
    case 'missing_secret':
      return `⚠️ Thiếu secret ${(data.names || []).join(', ') || 'cấu hình'} — thêm vào Settings → Secrets của repo rồi chạy lại.`;
    case 'catchup_incomplete':
      return `⚠️ Lượt bù đã chạy xong nhưng dữ liệu vẫn chưa đủ${data.loaded !== undefined && data.universe ? ` (${data.loaded}/${data.universe} mã)` : ''}.`;
    case 'pass_rotated':
      return '🔑 Mật khẩu dữ liệu đã được đổi — nhập lại mật khẩu mới trên trang.';
    case 'pass_mismatch':
      return '⛔ DATA_PASSPHRASE không mở được dữ liệu cũ — bộ quét đã DỪNG, không xoá gì. Nếu gõ nhầm: sửa lại secret. Nếu cố ý đổi mật khẩu: chạy tay workflow với rotate_data = true.';
    case 'keepalive':
      return '✅ Bộ quét vẫn đang chạy (tin giữ kết nối).';
    default:
      return '⚠️ Cảnh báo từ bộ quét.';
  }
}
