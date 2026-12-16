// Keeps the rotating TCBS refresh token between GitHub Actions runs.
// TCBS issues a new refresh token on every use and the old one stops working, so each run must
// save the new one. It is stored AES-256-GCM encrypted in the (public) repo; the key is the
// TOKEN_KEY secret. Without the key the file is useless, and every token in it expires within days.
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

const keyOf = (secret) => createHash('sha256').update(String(secret)).digest();

export function encrypt(plain, secret) {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', keyOf(secret), iv);
  const ct = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return JSON.stringify({ v: 1, iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), ct: ct.toString('base64') });
}

export function decrypt(text, secret) {
  const o = JSON.parse(text);
  if (o.v !== 1) throw new Error('unknown token file version');
  const d = createDecipheriv('aes-256-gcm', keyOf(secret), Buffer.from(o.iv, 'base64'));
  d.setAuthTag(Buffer.from(o.tag, 'base64'));
  return Buffer.concat([d.update(Buffer.from(o.ct, 'base64')), d.final()]).toString('utf8');
}

export const TOKEN_FILE = 'state/tcbs-token.enc';

// First 16 hex chars of sha256('tcbs-seed:' + secret) (same formula as the spike, so the saved file stays valid): says which secret a saved token was seeded from, without revealing it.
export const fingerprint = (secret) => createHash('sha256').update('tcbs-seed:' + secret).digest('hex').slice(0, 16);

// Returns the saved {rt, seed}, or null when there is no file or it cannot be decrypted/parsed with this key.
export function load(path, secret) {
  if (!existsSync(path)) return null;
  try {
    const o = JSON.parse(decrypt(readFileSync(path, 'utf8'), secret));
    return typeof o?.rt === 'string' && typeof o?.seed === 'string' ? { rt: o.rt, seed: o.seed } : null;
  } catch { return null; }
}

export function save(path, { rt, seed }, secret) {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.tmp`; // ghi file tam cung thu muc roi doi ten: file ma khong bao gio bi cut
  try {
    writeFileSync(tmp, encrypt(JSON.stringify({ rt, seed }), secret) + '\n');
    renameSync(tmp, path);
  } catch (e) {
    try { unlinkSync(tmp); } catch { /* best effort */ }
    throw e;
  }
}

// Expiry date of a JWT (not secret), or null when the token is not a JWT.
export function jwtExpiry(token) {
  try {
    const p = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
    return typeof p.exp === 'number' ? new Date(p.exp * 1000) : null;
  } catch { return null; }
}
