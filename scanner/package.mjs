// Doc/ghi goi du lieu ma hoa (manifest.json + *.bin). Chi chay tren Node.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { deriveKey, encryptJson, decryptJson, makeCheck, verifyCheck, newSalt } from '../src/shared/crypto.js';

export const FILE_NAMES = ['d', 'wm', 'f'];
// File cu cua he thong do hieu qua da bo: khong doc, khong ghi; chi don khi doi mat khau (khoa cu khong con giai ma duoc).
export const LEGACY_FILE_NAMES = ['hist', 'signals', 'stats'];
export const DEFAULT_ITER = 600000;

const emptyFiles = () => Object.fromEntries(FILE_NAMES.map((n) => [n, null]));
const sha256Hex = (bytes) => createHash('sha256').update(bytes).digest('hex');

const fail = (code, message) => Object.assign(new Error(message), { code });

// { m, exists }: m is the manifest or null; exists tells a missing file from an unreadable/malformed one.
async function readManifest(dir) {
  let text;
  try { text = await readFile(join(dir, 'manifest.json'), 'utf8'); } catch { return { m: null, exists: false }; }
  try {
    const m = JSON.parse(text);
    return { m: m && typeof m === 'object' && m.kdf && typeof m.kdf.salt === 'string' && typeof m.check === 'string' ? m : null, exists: true };
  } catch {
    return { m: null, exists: true };
  }
}

const hasData = async (dir) => {
  for (const n of FILE_NAMES) { try { await readFile(join(dir, `${n}.bin`)); return true; } catch { /* next */ } }
  return false;
};

// iter chi de test chay nhanh; mac dinh 600000 (hoac iter ghi trong manifest da co).
// allowRotate=false: khong giai duoc du lieu cu bang mat khau hien tai thi nem loi 'pass_mismatch'
// (khong xoa, khong ghi de); chi khi allowRotate=true moi tao muoi moi va bo du lieu cu.
export async function openPackage({ dir, passphrase, iter, allowRotate = true }) {
  const { m: old, exists } = await readManifest(dir);
  if (exists && !old) console.log('::warning::manifest_unreadable manifest.json khong doc duoc hoac sai cau truc');
  if (old) {
    let key = null;
    let ok = false;
    try {
      key = await deriveKey(passphrase, old.kdf.salt, old.kdf.iter ?? DEFAULT_ITER);
      ok = await verifyCheck(key, old.check);
    } catch {
      ok = false; // salt/iter/check hong hoac khong doc duoc: coi nhu mat khau doi
    }
    if (ok) {
      const files = emptyFiles();
      for (const name of FILE_NAMES) {
        let bytes;
        try {
          bytes = new Uint8Array(await readFile(join(dir, `${name}.bin`)));
        } catch {
          continue; // chua co file: rong, khong canh bao
        }
        try {
          files[name] = await decryptJson(key, bytes);
        } catch {
          console.log(`::warning::${name}.bin khong giai ma duoc, coi nhu rong va quet lai`);
        }
      }
      return { manifest: old, key, salt: old.kdf.salt, files, rotated: false, hadManifest: true };
    }
  }
  if (!allowRotate && (old || exists) && await hasData(dir)) {
    throw fail('pass_mismatch', 'Mat khau du lieu khong mo duoc goi du lieu cu (hoac manifest hong). Khong xoa/ghi de. Neu chu y doi mat khau: chay lai voi ROTATE_DATA=1.');
  }
  const it = iter ?? DEFAULT_ITER;
  const salt = newSalt();
  const key = await deriveKey(passphrase, salt, it);
  const manifest = { v: 1, kdf: { salt, iter: it }, files: {} };
  return { manifest, key, salt, files: emptyFiles(), rotated: true, hadManifest: old !== null };
}

export async function writePackage({ dir, key, salt, manifest, files }) {
  await mkdir(dir, { recursive: true });
  const next = {
    ...manifest,
    v: 1,
    kdf: { salt, iter: manifest.kdf?.iter ?? DEFAULT_ITER },
    files: { ...(manifest.files || {}) },
  };
  for (const name of FILE_NAMES) {
    if (files[name] === undefined || files[name] === null) continue;
    const bytes = await encryptJson(key, files[name]);
    await writeFile(join(dir, `${name}.bin`), bytes);
    next.files[name] = { ...(next.files[name] || {}), bytes: bytes.length, sha256: sha256Hex(bytes) };
  }
  next.check = await makeCheck(key);
  await writeFile(join(dir, 'manifest.json'), JSON.stringify(next, null, 2) + '\n');
  return next;
}
