import { test } from 'node:test';
import assert from 'node:assert/strict';
import { genPassphrase, ALPHABET } from '../../src/shared/passgen.js';
import { normalizePass } from '../../src/shared/crypto.js';

const RE = /^[a-km-z2-9]{4}(-[a-km-z2-9]{4}){3}$/;

// Stub rand: fills the array in place from a byte list (cycling), returns it.
const stub = (bytes) => { let i = 0; return (a) => { for (let k = 0; k < a.length; k++) a[k] = bytes[i++ % bytes.length]; return a; }; };

test('khop dinh dang xxxx-xxxx-xxxx-xxxx', () => {
  assert.match(genPassphrase(), RE);
});

test('1000 lan khong trung', () => {
  const s = new Set();
  for (let i = 0; i < 1000; i++) s.add(genPassphrase());
  assert.equal(s.size, 1000);
});

test('khong co ky tu de nham va khong ngoai bang chu', () => {
  for (let i = 0; i < 200; i++) {
    const p = genPassphrase();
    assert.doesNotMatch(p, /[0O1lI]/);
    for (const c of p.replaceAll('-', '')) assert.ok(ALPHABET.includes(c), c);
  }
});

test('dai 19 ky tu, qua chuan hoa van >= 12', () => {
  const p = genPassphrase();
  assert.equal(p.length, 19);
  assert.ok(normalizePass(p).length >= 12);
});

test('rand gia lap cho ra chuoi chinh xac', () => {
  assert.equal(genPassphrase(stub([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15])), 'abcd-efgh-ijkm-nopq');
});

test('byte >= 231 bi bo qua, khong gap bang modulo', () => {
  const clean = genPassphrase(stub([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]));
  const withJunk = genPassphrase(stub([255, 231, 250, 240, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]));
  assert.equal(withJunk, clean);
  assert.equal(withJunk, 'abcd-efgh-ijkm-nopq');
  // 230 la byte hop le cuoi cung: 230 % 33 = 32 -> '9'
  assert.equal(genPassphrase(stub([230])), '9999-9999-9999-9999');
});

test('bang chu 33 ky tu, khong trung', () => {
  assert.equal(ALPHABET, 'abcdefghijkmnopqrstuvwxyz23456789');
  assert.equal(ALPHABET.length, 33);
  assert.equal(new Set(ALPHABET).size, 33);
});
