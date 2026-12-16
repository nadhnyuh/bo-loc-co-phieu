// Doc/ghi goi du lieu ma hoa (manifest.json + *.bin). Chi chay tren Node.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { deriveKey, encryptJson, decryptJson, makeCheck, verifyCheck, newSalt } from '../src/shared/crypto.js';

export const FILE_NAMES = ['d', 'wm', 'f', 'hist', 'signals', 'stats'];
const DEFAULT_ITER = 600000;

const emptyFiles = () => Object.fromEntries(FILE_NAMES.map((n) => [n, null]));

async function readManifest(dir) {
  try {
    const m = JSON.parse(await readFile(join(dir, 'manifest.json'), 'utf8'));
    return m && typeof m === 'object' && m.kdf && typeof m.kdf.salt === 'string' && typeof m.check === 'string' ? m : null;
  } catch {
    return null;
  }
}

// iter chi de test chay nhanh; mac dinh 600000 (hoac iter ghi trong manifest da co).
export async function openPackage({ dir, passphrase, iter }) {
  const old = await readManifest(dir);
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
    next.files[name] = { ...(next.files[name] || {}), bytes: bytes.length };
  }
  next.check = await makeCheck(key);
  await writeFile(join(dir, 'manifest.json'), JSON.stringify(next, null, 2) + '\n');
  return next;
}
