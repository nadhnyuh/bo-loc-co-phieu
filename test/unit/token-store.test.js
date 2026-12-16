import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, readdirSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { encrypt, decrypt, load, save, jwtExpiry, fingerprint, TOKEN_FILE } from '../../scanner/token-store.mjs';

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
  save(p, { rt: 'tok-1', seed: 's' }, 'k');
  assert.deepEqual(load(p, 'k'), { rt: 'tok-1', seed: 's' });
  assert.equal(load(p, 'other'), null);
  writeFileSync(p, 'not json');
  assert.equal(load(p, 'k'), null);
});

test('save overwrites with the newest token', () => {
  const p = join(mkdtempSync(join(tmpdir(), 'tok-')), 't.enc');
  save(p, { rt: 'tok-1', seed: 's' }, 'k'); save(p, { rt: 'tok-2', seed: 's' }, 'k');
  assert.equal(load(p, 'k').rt, 'tok-2');
  assert.ok(readFileSync(p, 'utf8').endsWith('\n'));
});

test('save ghi qua file tam roi doi ten: khong de lai file tam, ban cu con nguyen neu ghi hong', () => {
  const dir = mkdtempSync(join(tmpdir(), 'tok-'));
  const p = join(dir, 't.enc');
  save(p, { rt: 'tok-1', seed: 's' }, 'k');
  assert.deepEqual(readdirSync(dir), ['t.enc']);
  const before = readFileSync(p, 'utf8');
  // ghi file tam hong (tmp la thu muc): save nem loi, file dich con nguyen ban cu
  mkdirSync(`${p}.tmp`);
  assert.throws(() => save(p, { rt: 'x', seed: 's' }, 'k'));
  assert.equal(readFileSync(p, 'utf8'), before);
  rmSync(`${p}.tmp`, { recursive: true });
  // rename hong (dich la thu muc): save nem loi, khong de lai file tam
  const dir2 = mkdtempSync(join(tmpdir(), 'tok-'));
  const q = join(dir2, 't.enc');
  mkdirSync(join(q, 'x'), { recursive: true });
  assert.throws(() => save(q, { rt: 'x', seed: 's' }, 'k'));
  assert.deepEqual(readdirSync(dir2), ['t.enc']);
});

test('jwtExpiry reads exp, null for non-JWT', () => {
  const payload = Buffer.from(JSON.stringify({ exp: 1797841252 })).toString('base64url');
  assert.equal(jwtExpiry(`h.${payload}.s`).getTime(), 1797841252000);
  assert.equal(jwtExpiry('opaque-token'), null);
});

test('fingerprint is 16 hex chars, stable, and differs per secret', () => {
  assert.match(fingerprint('a'), /^[0-9a-f]{16}$/);
  assert.equal(fingerprint('a'), fingerprint('a'));
  assert.notEqual(fingerprint('a'), fingerprint('b'));
});

test('TOKEN_FILE path', () => assert.equal(TOKEN_FILE, 'state/tcbs-token.enc'));

test('fingerprint is pinned to the spike formula sha256("tcbs-seed:" + secret)', () => {
  assert.equal(fingerprint('x'), '1ea11e3f9e21ce02');
});
