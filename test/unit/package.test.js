import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openPackage, writePackage } from '../../scanner/package.mjs';

const ITER = 1000;
const PASS = 'mat-khau-gia-1';
const mk = () => mkdtemp(join(tmpdir(), 'pkg-'));

async function seed(dir) {
  const o = await openPackage({ dir, passphrase: PASS, iter: ITER });
  assert.equal(o.rotated, true);
  assert.equal(o.hadManifest, false);
  const files = { d: { a: 1 }, wm: { b: [1, 2] }, f: { c: 'Việt' } };
  const m = await writePackage({ dir, key: o.key, salt: o.salt, manifest: { ...o.manifest, session: '2026-12-16', telegramSentFor: '2026-12-16' }, files });
  return { o, files, m };
}

test('round trip voi mat khau dung, giu salt va cac khoa khac', async () => {
  const dir = await mk();
  const { o, files, m } = await seed(dir);
  const r = await openPackage({ dir, passphrase: PASS });
  assert.equal(r.rotated, false);
  assert.equal(r.salt, o.salt);
  assert.deepEqual(r.files, files);
  assert.equal(r.manifest.telegramSentFor, '2026-12-16');
  assert.equal(r.manifest.v, 1);
  assert.deepEqual(r.manifest.kdf, { salt: o.salt, iter: ITER });
  assert.deepEqual(r.manifest, m);
});

test('manifest.files[name].bytes va sha256 khop file that', async () => {
  const { createHash } = await import('node:crypto');
  const dir = await mk();
  const { m } = await seed(dir);
  for (const n of ['d', 'wm', 'f']) {
    const raw = await readFile(join(dir, `${n}.bin`));
    assert.equal(m.files[n].bytes, raw.length);
    assert.equal(m.files[n].sha256, createHash('sha256').update(raw).digest('hex'));
  }
});

test('mat khau khac: rotated, salt moi, files rong', async () => {
  const dir = await mk();
  const { o } = await seed(dir);
  const r = await openPackage({ dir, passphrase: 'mat-khau-gia-2', iter: ITER });
  assert.equal(r.rotated, true);
  assert.equal(r.hadManifest, true);
  assert.notEqual(r.salt, o.salt);
  assert.ok(Object.values(r.files).every((v) => v === null));
});

test('f.bin hong 1 byte: chi f rong, canh bao chi neu ten file', async () => {
  const dir = await mk();
  const { files } = await seed(dir);
  const p = join(dir, 'f.bin');
  const b = await readFile(p);
  b[b.length - 1] ^= 0xff;
  await writeFile(p, b);
  const logs = [];
  const orig = console.log;
  console.log = (...a) => logs.push(a.join(' '));
  let r;
  try { r = await openPackage({ dir, passphrase: PASS }); } finally { console.log = orig; }
  assert.equal(r.rotated, false);
  assert.equal(r.files.f, null);
  assert.deepEqual(r.files.d, files.d);
  assert.deepEqual(r.files.wm, files.wm);
  assert.equal(logs.length, 1);
  assert.match(logs[0], /^::warning::f\.bin/);
  assert.ok(!logs[0].includes(PASS));
});

test('writePackage chi ghi file co trong files, giu bytes cu cua file khac', async () => {
  const dir = await mk();
  const { o, m } = await seed(dir);
  const m2 = await writePackage({ dir, key: o.key, salt: o.salt, manifest: m, files: { f: { c: 'moi' } } });
  assert.equal(m2.files.d.bytes, m.files.d.bytes);
  assert.equal(m2.files.f.bytes, (await stat(join(dir, 'f.bin'))).size);
  const r = await openPackage({ dir, passphrase: PASS });
  assert.deepEqual(r.files.f, { c: 'moi' });
  assert.deepEqual(r.files.d, { a: 1 });
});

test('manifest co salt/iter hong: coi nhu doi mat khau, khong nem loi', async () => {
  const dir = await mk();
  await seed(dir);
  const mp = join(dir, 'manifest.json');
  const m = JSON.parse(await readFile(mp, 'utf8'));
  for (const kdf of [{ ...m.kdf, salt: '***khong-phai-base64***' }, { ...m.kdf, iter: -5 }, { ...m.kdf, iter: 'abc' }]) {
    await writeFile(mp, JSON.stringify({ ...m, kdf }));
    const r = await openPackage({ dir, passphrase: PASS, iter: ITER });
    assert.equal(r.rotated, true);
    assert.equal(r.hadManifest, true);
    assert.ok(Object.values(r.files).every((v) => v === null));
  }
});

test('allowRotate=false: mat khau sai hoac manifest hong thi nem pass_mismatch, khong ghi/xoa gi', async () => {
  const dir = await mk();
  await seed(dir);
  const before = await readFile(join(dir, 'd.bin'));
  await assert.rejects(openPackage({ dir, passphrase: 'mat-khau-gia-2', iter: ITER, allowRotate: false }), { code: 'pass_mismatch' });
  assert.deepEqual(await readFile(join(dir, 'd.bin')), before);
  // manifest hong nhung con file .bin: cung dung, va in canh bao (khong in du lieu)
  await writeFile(join(dir, 'manifest.json'), '{khong phai json');
  const logs = [];
  const orig = console.log;
  console.log = (...a) => logs.push(a.join(' '));
  let r;
  try {
    await assert.rejects(openPackage({ dir, passphrase: PASS, iter: ITER, allowRotate: false }), { code: 'pass_mismatch' });
    // co allowRotate thi van xoay nhu cu (van chan console: manifest con hong nen lai in canh bao,
    // khong de canh bao gia lot ra nhat ky Actions)
    r = await openPackage({ dir, passphrase: PASS, iter: ITER, allowRotate: true });
  } finally { console.log = orig; }
  assert.ok(logs.some((l) => l.startsWith('::warning::manifest_unreadable')));
  assert.ok(logs.every((l) => !l.includes(PASS) && !l.includes('khong phai json')));
  assert.equal(r.rotated, true);
  // goi trong (lan dau): khong nem loi du allowRotate=false
  const fresh = await openPackage({ dir: await mk(), passphrase: PASS, iter: ITER, allowRotate: false });
  assert.equal(fresh.rotated, true);
});

test('file cu hist/signals/stats.bin nam yen: bo qua, khong canh bao, khong co khoa trong files', async () => {
  const dir = await mk();
  const { files } = await seed(dir);
  for (const n of ['hist', 'signals', 'stats']) await writeFile(join(dir, `${n}.bin`), Buffer.from('cu-khong-doc-duoc'));
  const logs = [];
  const orig = console.log;
  console.log = (...a) => logs.push(a.join(' '));
  let r;
  try { r = await openPackage({ dir, passphrase: PASS }); } finally { console.log = orig; }
  assert.equal(r.rotated, false);
  assert.deepEqual(r.files, { d: files.d, wm: files.wm, f: files.f });
  assert.deepEqual(logs, []);
  assert.equal(await readFile(join(dir, 'stats.bin'), 'utf8'), 'cu-khong-doc-duoc'); // khong dong den
});
