// Throwaway feasibility check: can a GitHub Actions runner reach TCBS MCP with a stored refresh token?
// Logs of a public repo are public: this script never prints tokens, ids or personal data.
import { appendFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { load, save, jwtExpiry } from './token-store.mjs';

const AS = 'https://mcp.tcbs.com.vn/tcinvest';
const RESOURCE = 'https://mcp.tcbs.com.vn/mcp/tcinvest';
const MCP = RESOURCE + '/';
const TOKEN_FILE = 'state/tcbs-token.enc';
const { TCBS_CLIENT_ID, TCBS_CLIENT_SECRET, TCBS_REFRESH_TOKEN, TOKEN_KEY, TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID } = process.env;

const mask = (v) => { if (v) console.log(`::add-mask::${v}`); };
const summary = (line) => { console.log(line); if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, line + '\n'); };

const fingerprint = (v) => createHash('sha256').update('tcbs-seed:' + v).digest('hex').slice(0, 16);
const fmtDate = (d) => d ? d.toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }) : 'không rõ';

async function refresh(refreshToken) {
  const r = await fetch(AS + '/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: refreshToken,
      client_id: TCBS_CLIENT_ID, client_secret: TCBS_CLIENT_SECRET, resource: RESOURCE }),
  });
  const body = await r.json().catch(() => ({}));
  if (!r.ok || !body.access_token) {
    const e = new Error(`refresh failed: HTTP ${r.status} ${body.error || ''} ${body.error_description || ''}`);
    e.status = r.status; throw e;
  }
  mask(body.access_token); mask(body.refresh_token);
  return body;
}

function mcpClient(token) {
  const headers = { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', Authorization: `Bearer ${token}` };
  let id = 0;
  const parse = (t) => {
    const line = t.split('\n').filter((l) => l.startsWith('data:')).pop();
    return JSON.parse(line ? line.slice(5) : t);
  };
  async function rpc(method, params, notify = false) {
    const r = await fetch(MCP, { method: 'POST', headers, body: JSON.stringify(notify ? { jsonrpc: '2.0', method, params } : { jsonrpc: '2.0', id: ++id, method, params }) });
    if (method === 'initialize') { const sid = r.headers.get('mcp-session-id'); if (sid) { mask(sid); headers['mcp-session-id'] = sid; } }
    if (notify) return null;
    const text = await r.text();
    if (!r.ok) throw new Error(`${method}: HTTP ${r.status} ${text.slice(0, 200)}`);
    const msg = parse(text);
    if (msg.error) throw new Error(`${method}: ${JSON.stringify(msg.error).slice(0, 200)}`);
    return msg.result;
  }
  return { rpc };
}

const payload = (res) => JSON.parse((res.content || []).filter((c) => c.type === 'text').map((c) => c.text).join(''));

async function main() {
  for (const k of ['TCBS_CLIENT_ID', 'TCBS_CLIENT_SECRET']) if (!process.env[k]) throw new Error(`missing secret ${k}`);
  mask(TCBS_CLIENT_SECRET); mask(TCBS_REFRESH_TOKEN); mask(TOKEN_KEY); mask(TELEGRAM_BOT_TOKEN); mask(TELEGRAM_CHAT_ID);
  // Without the key the new token cannot be kept, so refreshing would burn the only valid token. Stop first.
  if (!TOKEN_KEY) throw new Error('chưa có secret TOKEN_KEY. Thêm TOKEN_KEY (nút chép ở trang login.html) rồi chạy lại. Mã gia hạn chưa bị dùng.');

  // The file keeps the newest token plus a fingerprint of the secret it descends from. A different secret
  // means the user logged in again, so the secret is the fresh one; otherwise the secret is already used up.
  // Exactly one token is tried: TCBS answers 502 for a rejected token, the same code as an outage, so
  // "try another on failure" cannot tell the cases apart.
  const raw = load(TOKEN_FILE, TOKEN_KEY);
  let saved = null; try { saved = raw && JSON.parse(raw); } catch { saved = null; }
  if (saved) mask(saved.rt);
  const seed = TCBS_REFRESH_TOKEN ? fingerprint(TCBS_REFRESH_TOKEN) : null;
  const useSecret = !saved || (seed && saved.seed !== seed);
  const used = useSecret ? 'secret TCBS_REFRESH_TOKEN (lần đầu hoặc vừa đăng nhập lại)' : 'mã đã lưu trong repo';
  const usedToken = useSecret ? TCBS_REFRESH_TOKEN : saved.rt;
  if (!usedToken) throw new Error('chưa có secret TCBS_REFRESH_TOKEN.');
  let tok;
  try { tok = await refresh(usedToken); }
  catch (e) {
    throw new Error(`TCBS không nhận ${used} (${e.message}). Nếu TCBS không bảo trì thì mã đã hết hiệu lực: đăng nhập lại ở login.html, cập nhật secret TCBS_REFRESH_TOKEN rồi chạy lại.`);
  }

  const rotated = !!tok.refresh_token && tok.refresh_token !== usedToken;
  if (tok.refresh_token) save(TOKEN_FILE, JSON.stringify({ rt: tok.refresh_token, seed: useSecret ? seed : saved.seed }), TOKEN_KEY);
  const oldExp = jwtExpiry(usedToken);
  const newExp = jwtExpiry(tok.refresh_token || usedToken) || (tok.refresh_expires_in ? new Date(Date.now() + tok.refresh_expires_in * 1000) : null);
  summary(`- Gia hạn từ GitHub: OK, dùng ${used} (truy cập ${tok.expires_in ? Math.round(tok.expires_in / 60) + ' phút' : 'không rõ'}; mã gia hạn đổi mới: ${rotated ? 'CÓ' : 'KHÔNG'}; đã lưu mã mới vào repo)`);
  summary(`- Hạn mã gia hạn: cũ ${fmtDate(oldExp)} → mới ${fmtDate(newExp)} (${oldExp && newExp ? (newExp > oldExp ? 'hạn được kéo dài' : 'hạn KHÔNG kéo dài, phải đăng nhập lại trước ngày này') : 'không đọc được'})`);

  const mcp = mcpClient(tok.access_token);
  await mcp.rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'screener-spike', version: '0.1' } });
  await mcp.rpc('notifications/initialized', undefined, true);
  const tools = (await mcp.rpc('tools/list')).tools.map((t) => t.name);
  summary(`- MCP: ${tools.length} công cụ: ${tools.join(', ')}`);

  const pick = (suffix) => tools.find((n) => n.endsWith(suffix));
  const t0 = Date.now();
  const ratio = payload(await mcp.rpc('tools/call', { name: pick('getStockRatio'), arguments: { ticker: 'FPT' } }));
  summary(`- getStockRatio FPT: P/E ${ratio.pe ?? ratio.priceToEarning ?? '?'}, ROE ${ratio.roe ?? '?'} (${Date.now() - t0} ms)`);
  const t1 = Date.now();
  const to = Math.floor(Date.now() / 1000);
  const candles = payload(await mcp.rpc('tools/call', { name: pick('getLongTermCandleChart'),
    arguments: { type: 'stock', ticker: 'FPT', resolution: 'D', to, countBack: 5 } }));
  const last = (candles.data || []).at(-1) || {};
  summary(`- Nến FPT: ${(candles.data || []).length} phiên, đóng cửa gần nhất ${last.close ?? '?'} ngày ${String(last.tradingDate || '').slice(0, 10)} (${Date.now() - t1} ms)`);

  if (TELEGRAM_BOT_TOKEN) {
    let chat = TELEGRAM_CHAT_ID;
    if (!chat) {
      const u = await (await fetch(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/getUpdates`)).json();
      chat = u.result && u.result.length ? String(u.result.at(-1).message?.chat?.id ?? '') : '';
      mask(chat);
    }
    if (!chat) summary('- Telegram: chưa thấy tin nhắn nào gửi tới bot. Mở bot trên Telegram, bấm Start rồi chạy lại.');
    else {
      const r = await fetch(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: chat, text: `Bộ lọc cổ phiếu (bản thử): GitHub đã gọi được TCBS. FPT đóng cửa ${last.close ?? '?'}.` }),
      });
      summary(`- Telegram: ${r.ok ? 'đã gửi tin thử' : 'gửi lỗi HTTP ' + r.status}`);
    }
  } else summary('- Telegram: chưa cài (bỏ qua)');
}

main().catch((e) => { summary(`- LỖI: ${e.message}`); process.exit(1); });
