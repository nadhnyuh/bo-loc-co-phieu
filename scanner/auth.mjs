// Renews the TCBS OAuth refresh token once per run (TCBS rotates it: the old one dies on use).
// Saves the new refresh token (encrypted) BEFORE writing the access token, so a later failure never loses it.
// Token values are never logged except through ::add-mask::; errors carry only status codes.
import fs from 'node:fs/promises';
import path from 'node:path';
import { AS, BROWSER_UA, RESOURCE } from './tcbs.mjs';
import { fingerprint, jwtExpiry, load, save } from './token-store.mjs';

const fail = (code, message, extra = {}) => Object.assign(new Error(message), { code, ...extra });
const defaultSleep = (ms) => new Promise((r) => setTimeout(r, ms));
const RETRY_DELAYS_MS = [5000, 15000, 30000];
const RETRYABLE_STATUS = new Set([502, 503, 504]);
const RETRYABLE_NET = new Set(['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN']);

export async function renew({
  env, tokenFile, tokenEndpoint = AS + '/token', fetchImpl = fetch, tmpDir, timeoutMs = 60000, sleep = defaultSleep, retryDelaysMs = RETRY_DELAYS_MS,
}) {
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
  const refreshToken = (useSecret ? secret : saved.rt)?.trim();
  if (!refreshToken) throw fail('missing_secret', 'Thiếu secret TCBS_REFRESH_TOKEN (mã rỗng)');

  let res;
  let attempts = 0;
  for (let attempt = 0; ; attempt++) {
    attempts = attempt + 1;
    try {
      res = await fetchImpl(tokenEndpoint, {
        method: 'POST',
        signal: AbortSignal.timeout(timeoutMs), // het gio khong thu lai: co the may chu van dang xu ly xoay ma
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Accept: 'application/json',
          'User-Agent': BROWSER_UA,
          'Accept-Language': 'vi-VN,vi;q=0.9,en;q=0.8',
        },
        body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: refreshToken, client_id: id, client_secret: clientSecret, resource: RESOURCE }),
      });
    } catch (e) {
      if (RETRYABLE_NET.has(e?.cause?.code) && attempt < retryDelaysMs.length) {
        await sleep(retryDelaysMs[attempt]);
        continue;
      }
      throw fail('renew_failed', `Không gọi được endpoint token: ${e.cause?.code || e.name || 'lỗi mạng'}`, { source, attempts });
    }
    if (res.ok) break;
    if (RETRYABLE_STATUS.has(res.status) && attempt < retryDelaysMs.length) {
      try { await res.body?.cancel?.(); } catch { /* ignore body cancel errors */ }
      await sleep(retryDelaysMs[attempt]);
      continue;
    }
    const contentType = String(res.headers?.get?.('content-type') || '').split(';')[0].trim().slice(0, 60) || undefined;
    let errDetail;
    if (contentType === 'application/json') {
      try {
        const j = await res.json();
        const parts = [j?.error, j?.error_name, j?.code, j?.error_description, j?.message, j?.title]
          .filter((v) => typeof v === 'string' && v.trim());
        const clean = parts.join(': ').replace(/[^a-zA-Z0-9_.: -]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
        if (clean) errDetail = clean;
        else if (j?.cloudflare_error === true) errDetail = 'cloudflare_error';
      } catch { /* ignore unparseable error body */ }
    }
    throw fail('renew_failed', `Gia hạn mã thất bại (HTTP ${res.status}, nguồn mã: ${source})`, { status: res.status, contentType, source, errDetail, attempts });
  }
  let body;
  try { body = await res.json(); } catch { body = null; }
  const nextAccess = typeof body?.access_token === 'string' ? body.access_token.trim() : '';
  const nextRefresh = typeof body?.refresh_token === 'string' ? body.refresh_token.trim() : '';
  if (!nextAccess || !nextRefresh) throw fail('renew_failed', 'Phản hồi token thiếu access_token/refresh_token', { status: res.status, source, attempts });

  console.log(`::add-mask::${nextAccess}`);
  console.log(`::add-mask::${nextRefresh}`);

  try {
    save(tokenFile, { rt: nextRefresh, seed: useSecret ? fingerprint(secret) : saved.seed }, key);
  } catch {
    throw fail('save_failed', 'Gia hạn xong nhưng không lưu được mã mới; mã gia hạn mới đã mất, cần đăng nhập lại lấy TCBS_REFRESH_TOKEN');
  }

  const accessPath = path.join(tmpDir, 'tcbs-access');
  await fs.writeFile(accessPath, nextAccess, { mode: 0o600 });
  await fs.chmod(accessPath, 0o600);
  return { accessPath, refreshExpiry: jwtExpiry(nextRefresh), source, attempts };
}
