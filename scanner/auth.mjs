// Renews the TCBS OAuth refresh token once per run (TCBS rotates it: the old one dies on use).
// Saves the new refresh token (encrypted) BEFORE writing the access token, so a later failure never loses it.
// Token values are never logged except through ::add-mask::; errors carry only status codes.
import fs from 'node:fs/promises';
import path from 'node:path';
import { AS, BROWSER_UA, RESOURCE } from './tcbs.mjs';
import { fingerprint, jwtExpiry, load, save } from './token-store.mjs';

const fail = (code, message, extra = {}) => Object.assign(new Error(message), { code, ...extra });

export async function renew({ env, tokenFile, tokenEndpoint = AS + '/token', fetchImpl = fetch, tmpDir, timeoutMs = 60000 }) {
  const id = env.TCBS_CLIENT_ID?.trim();
  const clientSecret = env.TCBS_CLIENT_SECRET?.trim();
  const secret = env.TCBS_REFRESH_TOKEN?.trim();
  const key = env.TOKEN_KEY;
  if (!tmpDir) throw fail('missing_input', 'Thiếu tmpDir');
  if (!key) throw fail('missing_secret', 'Thiếu secret TOKEN_KEY');
  if (!id) throw fail('missing_secret', 'Thiếu secret TCBS_CLIENT_ID');
  if (!clientSecret) throw fail('missing_secret', 'Thiếu secret TCBS_CLIENT_SECRET');
  const saved = load(tokenFile, key);
  if (!saved && !secret) throw fail('missing_secret', 'Thiếu secret TCBS_REFRESH_TOKEN (chưa có mã đã lưu)');

  const useSecret = !saved || (!!secret && saved.seed !== fingerprint(secret));
  const source = useSecret ? 'secret' : 'saved';
  const refreshToken = useSecret ? secret : saved.rt;

  let res;
  try {
    res = await fetchImpl(tokenEndpoint, {
      method: 'POST',
      signal: AbortSignal.timeout(timeoutMs), // dung mot lan, khong thu lai: het gio van tinh la da dung ma
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json',
        'User-Agent': BROWSER_UA,
        'Accept-Language': 'vi-VN,vi;q=0.9,en;q=0.8',
      },
      body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: refreshToken, client_id: id, client_secret: clientSecret, resource: RESOURCE }),
    });
  } catch (e) {
    throw fail('renew_failed', `Không gọi được endpoint token: ${e.cause?.code || e.name || 'lỗi mạng'}`);
  }
  if (!res.ok) {
    const contentType = String(res.headers?.get?.('content-type') || '').split(';')[0].trim().slice(0, 60) || undefined;
    let errDetail;
    if (contentType === 'application/json') {
      try {
        const j = await res.json();
        const parts = [j?.error, j?.code, j?.error_description, j?.message].filter((v) => typeof v === 'string' && v.trim());
        const clean = parts.join(': ').replace(/[^a-zA-Z0-9_.: -]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
        if (clean) errDetail = clean;
      } catch { /* ignore unparseable error body */ }
    }
    throw fail('renew_failed', `Gia hạn mã thất bại (HTTP ${res.status}, nguồn mã: ${source})`, { status: res.status, contentType, source, errDetail });
  }
  let body;
  try { body = await res.json(); } catch { body = null; }
  if (!body?.access_token || !body?.refresh_token) throw fail('renew_failed', 'Phản hồi token thiếu access_token/refresh_token', { status: res.status });

  console.log(`::add-mask::${body.access_token}`);
  console.log(`::add-mask::${body.refresh_token}`);

  try {
    save(tokenFile, { rt: body.refresh_token, seed: useSecret ? fingerprint(secret) : saved.seed }, key);
  } catch {
    throw fail('save_failed', 'Gia hạn xong nhưng không lưu được mã mới; mã gia hạn mới đã mất, cần đăng nhập lại lấy TCBS_REFRESH_TOKEN');
  }

  const accessPath = path.join(tmpDir, 'tcbs-access');
  await fs.writeFile(accessPath, body.access_token, { mode: 0o600 });
  await fs.chmod(accessPath, 0o600);
  return { accessPath, refreshExpiry: jwtExpiry(body.refresh_token), source };
}
