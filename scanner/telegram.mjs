// Telegram: operational alerts and the (quiet) HTTP sender. Screening results are read on the page, never sent.
// Public repo + public Action logs: nothing here ever prints the token, chat id, message text
// or Telegram API responses; failures give a generic ::warning:: only.
import { fmtNum } from '../src/shared/format.js';

const API = 'https://api.telegram.org';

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
