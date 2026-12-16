// Ma hoa dung chung Node 20 + trinh duyet: chi dung globalThis.crypto.subtle,
// CompressionStream/DecompressionStream, TextEncoder/TextDecoder, btoa/atob (khong Buffer).
// Khung byte: [1] || IV(12) || AES-GCM(ciphertext || tag16).

const VERSION = 1;
const IV_LEN = 12;
const TAG_LEN = 16;
const CHECK_TEXT = 'bo-loc-ok';
const enc = new TextEncoder();
const dec = new TextDecoder();

function fail(code, message, cause) {
  const e = new Error(message, cause ? { cause } : undefined);
  e.code = code;
  return e;
}

export function normalizePass(p) {
  return p.normalize('NFC').trim();
}

export function b64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  }
  return btoa(s);
}

export function unb64(str) {
  const bin = atob(str);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function newSalt() {
  return b64(globalThis.crypto.getRandomValues(new Uint8Array(16)));
}

export async function deriveKey(pass, saltB64, iter = 600000) {
  const subtle = globalThis.crypto.subtle;
  const material = await subtle.importKey('raw', enc.encode(normalizePass(pass)), 'PBKDF2', false, ['deriveKey']);
  return subtle.deriveKey(
    { name: 'PBKDF2', salt: unb64(saltB64), iterations: iter, hash: 'SHA-256' },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

async function pipe(bytes, stream) {
  const out = new Blob([bytes]).stream().pipeThrough(stream);
  return new Uint8Array(await new Response(out).arrayBuffer());
}

async function seal(key, plain) {
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(IV_LEN));
  const ct = new Uint8Array(await globalThis.crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plain));
  const out = new Uint8Array(1 + IV_LEN + ct.length);
  out[0] = VERSION;
  out.set(iv, 1);
  out.set(ct, 1 + IV_LEN);
  return out;
}

async function open(key, bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 1) throw fail('bad_key', 'du lieu ma hoa khong hop le');
  if (bytes[0] !== VERSION) throw fail('bad_version', 'phien ban dinh dang khong ho tro');
  if (bytes.length < 1 + IV_LEN + TAG_LEN) throw fail('bad_key', 'du lieu ma hoa khong hop le');
  try {
    const iv = bytes.subarray(1, 1 + IV_LEN);
    const ct = bytes.subarray(1 + IV_LEN);
    return new Uint8Array(await globalThis.crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, ct));
  } catch (e) {
    if (e && e.name === 'OperationError') {
      throw fail('bad_key', 'giai ma that bai (sai mat khau hoac du lieu hong)', e);
    }
    throw e;
  }
}

export async function encryptJson(key, obj) {
  const gz = await pipe(enc.encode(JSON.stringify(obj)), new CompressionStream('gzip'));
  return seal(key, gz);
}

export async function decryptJson(key, bytes) {
  const gz = await open(key, bytes);
  let text;
  try {
    text = dec.decode(await pipe(gz, new DecompressionStream('gzip')));
    return JSON.parse(text);
  } catch (e) {
    throw fail('bad_key', 'noi dung giai ma khong hop le', e);
  }
}

export async function makeCheck(key) {
  return b64(await seal(key, enc.encode(CHECK_TEXT)));
}

export async function verifyCheck(key, checkB64) {
  try {
    return dec.decode(await open(key, unb64(checkB64))) === CHECK_TEXT;
  } catch (e) {
    if (e && e.code === 'bad_key') return false;
    throw e;
  }
}
