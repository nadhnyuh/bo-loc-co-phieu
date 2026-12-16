import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { encrypt, decrypt, load, save, jwtExpiry } from './token-store.mjs';

test('encrypt/decrypt round trip, ciphertext hides the token', () => {
  const enc = encrypt('refresh-abc', 'key1');
  assert.ok(!enc.includes('refresh-abc'));
  assert.equal(decrypt(enc, 'key1'), 'refresh-abc');
});

test('each encryption uses a fresh IV', () => {
  assert.notEqual(encrypt('x', 'k'), encrypt('x', 'k'));
});

test('wrong key or tampered file fails to decrypt', () => {
  const enc = encrypt('refresh-abc', 'key1');
  assert.throws(() => decrypt(enc, 'key2'));
  const o = JSON.parse(enc); o.ct = Buffer.from('zzzz').toString('base64');
  assert.throws(() => decrypt(JSON.stringify(o), 'key1'));
});

test('load: missing file, wrong key and garbage all give null', () => {
  const dir = mkdtempSync(join(tmpdir(), 'tok-'));
  const p = join(dir, 'state', 't.enc');
  assert.equal(load(p, 'k'), null);
  save(p, 'tok-1', 'k');
  assert.equal(load(p, 'k'), 'tok-1');
  assert.equal(load(p, 'other'), null);
  writeFileSync(p, 'not json');
  assert.equal(load(p, 'k'), null);
});

test('save overwrites with the newest token', () => {
  const p = join(mkdtempSync(join(tmpdir(), 'tok-')), 't.enc');
  save(p, 'tok-1', 'k'); save(p, 'tok-2', 'k');
  assert.equal(load(p, 'k'), 'tok-2');
  assert.ok(readFileSync(p, 'utf8').endsWith('\n'));
});

test('jwtExpiry reads exp, null for non-JWT', () => {
  const payload = Buffer.from(JSON.stringify({ exp: 1797841252 })).toString('base64url');
  assert.equal(jwtExpiry(`h.${payload}.s`).getTime(), 1797841252000);
  assert.equal(jwtExpiry('opaque-token'), null);
});
