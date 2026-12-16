import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  normalizePass, newSalt, deriveKey, encryptJson, decryptJson, makeCheck, verifyCheck, b64, unb64,
} from '../../src/shared/crypto.js';

const ITER = 1000;
const PASS = 'Mật khẩu-ABCD';

test('normalizePass: NFC + trim', () => {
  assert.equal(normalizePass('  Mật khẩu  '), 'Mật khẩu');
  assert.equal(normalizePass('Mật'.normalize('NFD')), 'Mật'.normalize('NFC'));
});

test('b64/unb64 round trip, kể cả mảng lớn', () => {
  const big = new Uint8Array(200000).map((_, i) => i % 256);
  assert.deepEqual(unb64(b64(big)), big);
  assert.equal(b64(new Uint8Array([104, 105])), 'aGk=');
});

test('newSalt: 16 byte base64, ngẫu nhiên', () => {
  const a = newSalt(), b = newSalt();
  assert.equal(unb64(a).length, 16);
  assert.notEqual(a, b);
});

test('round trip object tiếng Việt + 10.000 số', async () => {
  const key = await deriveKey(PASS, newSalt(), ITER);
  const obj = { ten: 'Cổ phiếu Việt Nam', nums: Array.from({ length: 10000 }, (_, i) => i * 1.5) };
  const bytes = await encryptJson(key, obj);
  assert.deepEqual(await decryptJson(key, bytes), obj);
});

test('khung byte: version 1, độ dài tối thiểu; version lạ → bad_version', async () => {
  const key = await deriveKey(PASS, newSalt(), ITER);
  const bytes = await encryptJson(key, {});
  assert.equal(bytes[0], 1);
  assert.ok(bytes.length >= 1 + 12 + 16);
  const bad = bytes.slice(); bad[0] = 2;
  await assert.rejects(decryptJson(key, bad), (e) => e.code === 'bad_version');
});

test('sai mật khẩu → bad_key; verifyCheck false; lỗi không lộ mật khẩu', async () => {
  const salt = newSalt();
  const k1 = await deriveKey(PASS, salt, ITER);
  const k2 = await deriveKey('mat-khau-sai-xyz', salt, ITER);
  const bytes = await encryptJson(k1, { a: 1 });
  await assert.rejects(decryptJson(k2, bytes), (e) => {
    assert.equal(e.code, 'bad_key');
    assert.ok(!e.message.includes('mat-khau-sai-xyz'));
    return true;
  });
  const check = await makeCheck(k1);
  assert.equal(await verifyCheck(k1, check), true);
  assert.equal(await verifyCheck(k2, check), false);
});

test('dữ liệu cắt ngắn → bad_key', async () => {
  const key = await deriveKey(PASS, newSalt(), ITER);
  await assert.rejects(decryptJson(key, new Uint8Array([1, 2, 3])), (e) => e.code === 'bad_key');
});

test('chuẩn hoá mật khẩu: khoảng trắng và NFD cho cùng khoá', async () => {
  const salt = newSalt();
  const kPlain = await deriveKey('Mật khẩu-ABCD', salt, ITER);
  const bytes = await encryptJson(kPlain, { ok: true });
  const kSpaced = await deriveKey('  Mật khẩu-ABCD  ', salt, ITER);
  const kNfd = await deriveKey('Mật khẩu-ABCD'.normalize('NFD'), salt, ITER);
  assert.deepEqual(await decryptJson(kSpaced, bytes), { ok: true });
  assert.deepEqual(await decryptJson(kNfd, bytes), { ok: true });
});

test('vector cố định tạo bằng node:crypto thuần giải được', async () => {
  const v = JSON.parse(readFileSync(new URL('../fixtures/crypto-vector.json', import.meta.url), 'utf8'));
  const key = await deriveKey(v.pass, v.salt, v.iter);
  assert.deepEqual(await decryptJson(key, unb64(v.data)), v.expected);
});

test('khoá không extractable', async () => {
  const key = await deriveKey(PASS, newSalt(), ITER);
  assert.equal(key.extractable, false);
});

test('iter mặc định 600000 hoạt động', async () => {
  const salt = newSalt();
  const key = await deriveKey(PASS, salt);
  const bytes = await encryptJson(key, { d: 1 });
  assert.deepEqual(await decryptJson(key, bytes), { d: 1 });
  const key2 = await deriveKey(PASS, salt, 600000);
  assert.deepEqual(await decryptJson(key2, bytes), { d: 1 });
});

test('khoá không hợp lệ (lỗi của người gọi) được ném lại, không thành bad_key', async () => {
  const key = await deriveKey(PASS, newSalt(), ITER);
  const bytes = await encryptJson(key, { a: 1 });
  const check = await makeCheck(key);
  await assert.rejects(decryptJson(undefined, bytes), (e) => e.code !== 'bad_key' && e instanceof Error);
  await assert.rejects(verifyCheck(undefined, check), (e) => e.code !== 'bad_key' && e instanceof Error);
});

test('gzip/JSON hỏng sau khi giải mã được → bad_key kèm cause', async () => {
  const key = await deriveKey(PASS, newSalt(), ITER);
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await globalThis.crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new Uint8Array([1, 2, 3, 4])));
  const framed = new Uint8Array(1 + 12 + ct.length);
  framed[0] = 1; framed.set(iv, 1); framed.set(ct, 13);
  await assert.rejects(decryptJson(key, framed), (e) => e.code === 'bad_key' && e.cause instanceof Error);
});
