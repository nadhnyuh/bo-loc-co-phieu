import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createLoader, DATA_BASE, marketOf } from '../../src/ui/loader.js';
import { fakeIndexedDB } from '../helpers/fake-idb.js';
import { deriveKey, encryptJson, makeCheck, newSalt } from '../../src/shared/crypto.js';
import { packStocks } from '../../src/shared/pack.js';
import { screen } from '../../src/screener/evaluate.js';
import { PRESETS } from '../../src/screener/model.js';
import { journalHead } from '../../src/shared/journal.js';

const ITER = 1000;
const PASS = 'mat khau thu nghiem';
const SESSION = '2026-12-16';

// Synthetic series: 260 bars, gently rising, so MA conditions are decidable.
function series(seed, n = 260) {
  const date = []; const open = []; const high = []; const low = []; const close = []; const volume = [];
  const t0 = Date.UTC(2025, 0, 1);
  for (let i = 0; i < n; i++) {
    const c = 10000 + seed * 100 + i * 20 + (i % 7) * 15;
    date.push(new Date(t0 + i * 86400000).toISOString().slice(0, 10));
    open.push(c - 10); high.push(c + 30); low.push(c - 30); close.push(c); volume.push(1e6 + i * 1000);
  }
  return { date, open, high, low, close, volume };
}
const mk = (t, ex, seed) => ({ t, ex, avgrs: 60 + seed, mc: 5e12, d: series(seed), w: series(seed, 120), m: series(seed, 60) });
const STOCKS = [mk('AAA', 'HOSE', 1), mk('BBB', 'HNX', 2), mk('CCC', 'HOSE', 3)];
const VN = series(9);
const FUND = { AAA: { pe: 10, roe: 20, at: 1 }, BBB: { pe: 30, roe: 5, at: 1 }, CCC: { pe: 12, roe: 18, at: 1 } };

async function build({ scannedAt = 1000, fundAt = 900, stats = null } = {}) {
  const salt = newSalt();
  const key = await deriveKey(PASS, salt, ITER);
  const files = {
    d: await encryptJson(key, packStocks(STOCKS, ['d'], { vnindex: VN })),
    wm: await encryptJson(key, packStocks(STOCKS, ['w', 'm'])),
    f: await encryptJson(key, FUND),
  };
  if (stats) files.stats = await encryptJson(key, stats);
  const manifest = {
    v: 1, kdf: { salt, iter: ITER }, check: await makeCheck(key),
    session: SESSION, closed: true, scannedAt, universe: 3, loaded: 3, fundAt,
    files: Object.fromEntries(Object.entries(files).map(([k, v]) => [k, { bytes: v.length }])),
  };
  if (stats) manifest.statsAt = 777;
  return { manifest, files, key };
}

// Fake network keyed by file name. opts.stale[name] = number of times the first answers return `staleBytes`.
function fakeFetch(pkg, { stale = {}, offline = false } = {}) {
  const calls = [];
  const left = { ...stale };
  const impl = async (url) => {
    calls.push(url);
    if (offline) throw new TypeError('network down');
    const name = url.slice(DATA_BASE.length).split('?')[0];
    if (name === 'manifest.json') return new Response(JSON.stringify(pkg.manifest));
    const key = name.replace('.bin', '');
    if (!pkg.files[key]) return new Response('nope', { status: 404 });
    if (left[key] > 0) { left[key]--; return new Response(pkg.files[key].slice(0, pkg.files[key].length - 3)); }
    return new Response(pkg.files[key]);
  };
  return { impl, calls };
}
const bins = (calls) => calls.filter((u) => u.includes('.bin')).map((u) => u.slice(DATA_BASE.length).split('?')[0]);

test('DATA_BASE is the raw data branch', () => {
  assert.equal(DATA_BASE, 'https://raw.githubusercontent.com/nadhnyuh/bo-loc-co-phieu/data/');
});

test('unlock: wrong passphrase -> false and nothing is stored; right one -> true', async () => {
  const pkg = await build();
  const { impl } = fakeFetch(pkg);
  const { indexedDB, data } = fakeIndexedDB();
  const loader = createLoader({ fetchImpl: impl, idb: indexedDB });
  assert.equal(await loader.hasKey(), false);
  assert.equal(await loader.unlock('sai mat khau'), false);
  assert.equal(await loader.hasKey(), false);
  assert.equal(data.size, 0);
  assert.equal(await loader.unlock(`  ${PASS}  `), true); // trim like the scanner
  assert.equal(await loader.hasKey(), true);
});

test('stored key is a non-extractable CryptoKey, never the passphrase', async () => {
  const pkg = await build();
  const { impl } = fakeFetch(pkg);
  const { indexedDB, data } = fakeIndexedDB();
  const loader = createLoader({ fetchImpl: impl, idb: indexedDB });
  await loader.unlock(PASS);
  const rec = data.get('key');
  assert.equal(rec.key.extractable, false);
  assert.equal(rec.key.type, 'secret');
  assert.ok(!JSON.stringify([...data.entries()].map(([k, v]) => [k, v && v.salt])).includes(PASS));
  await assert.rejects(() => crypto.subtle.exportKey('raw', rec.key));
});

test('wrong passphrase keeps the data already stored', async () => {
  const pkg = await build();
  const { impl } = fakeFetch(pkg);
  const { indexedDB, data } = fakeIndexedDB();
  const loader = createLoader({ fetchImpl: impl, idb: indexedDB });
  await loader.unlock(PASS);
  await loader.load({ needWM: false });
  const before = [...data.keys()].sort();
  assert.equal(await loader.unlock('khong dung'), false);
  assert.deepEqual([...data.keys()].sort(), before);
  assert.equal(await loader.hasKey(), true);
});

test('load: needWM false never requests wm.bin; manifest is fetched with a cache buster', async () => {
  const pkg = await build();
  const { impl, calls } = fakeFetch(pkg);
  const { indexedDB } = fakeIndexedDB();
  const loader = createLoader({ fetchImpl: impl, idb: indexedDB, now: () => 123456 });
  await loader.unlock(PASS);
  calls.length = 0;
  const r = await loader.load({ needWM: false });
  assert.equal(r.status, 'ok');
  assert.deepEqual(bins(calls).sort(), ['d.bin', 'f.bin']);
  assert.ok(calls[0].startsWith(`${DATA_BASE}manifest.json?t=123456`));
  assert.equal(r.dataset.stocks[0].w, undefined);
  const r2 = await loader.load({ needWM: true });
  assert.ok(bins(calls).includes('wm.bin'));
  assert.equal(r2.dataset.stocks[0].w.close.length, 120);
});

test('load: second load re-uses cached files whose stamp and size are unchanged', async () => {
  const pkg = await build();
  const { impl, calls } = fakeFetch(pkg);
  const { indexedDB } = fakeIndexedDB();
  const loader = createLoader({ fetchImpl: impl, idb: indexedDB });
  await loader.unlock(PASS);
  await loader.load({ needWM: true });
  calls.length = 0;
  const r = await loader.load({ needWM: true });
  assert.equal(r.status, 'ok');
  assert.deepEqual(bins(calls), []);
  assert.equal(r.dataset.stocks.length, 3);
});

test('byte count off once, right on the retry (fresh cache buster) -> ok', async () => {
  const pkg = await build();
  const { impl, calls } = fakeFetch(pkg, { stale: { d: 1 } });
  const { indexedDB } = fakeIndexedDB();
  const loader = createLoader({ fetchImpl: impl, idb: indexedDB });
  await loader.unlock(PASS);
  const r = await loader.load({ needWM: false });
  assert.equal(r.status, 'ok');
  const dCalls = calls.filter((u) => u.includes('/d.bin'));
  assert.equal(dCalls.length, 2);
  assert.notEqual(dCalls[0], dCalls[1]);
});

test('byte count off twice -> status updating, previous data kept and returned', async () => {
  const old = await build({ scannedAt: 1000 });
  const { indexedDB } = fakeIndexedDB();
  const l1 = createLoader({ fetchImpl: fakeFetch(old).impl, idb: indexedDB });
  await l1.unlock(PASS);
  const first = await l1.load({ needWM: false });
  assert.equal(first.status, 'ok');
  // New manifest, but d.bin keeps coming back with the old size.
  const next = { manifest: { ...old.manifest, scannedAt: 2000, files: { ...old.manifest.files, d: { bytes: old.manifest.files.d.bytes + 50 } } }, files: old.files };
  const l2 = createLoader({ fetchImpl: fakeFetch(next).impl, idb: indexedDB });
  const r = await l2.load({ needWM: false });
  assert.equal(r.status, 'updating');
  assert.equal(r.dataset.stocks.length, 3);
  assert.equal(r.manifest.scannedAt, 1000);
  // and nothing was thrown away: a later good manifest still loads
  const l3 = createLoader({ fetchImpl: fakeFetch(old).impl, idb: indexedDB });
  assert.equal((await l3.load({ needWM: false })).status, 'ok');
});

test('updating with nothing cached -> dataset null', async () => {
  const old = await build();
  const bad = { manifest: { ...old.manifest, files: { ...old.manifest.files, d: { bytes: 1 } } }, files: old.files };
  const { indexedDB } = fakeIndexedDB();
  const loader = createLoader({ fetchImpl: fakeFetch(bad).impl, idb: indexedDB });
  await loader.unlock(PASS);
  const r = await loader.load({ needWM: false });
  assert.equal(r.status, 'updating');
  assert.equal(r.dataset, null);
});

test('offline: cached data is returned with status offline', async () => {
  const pkg = await build();
  const { indexedDB } = fakeIndexedDB();
  const loader = createLoader({ fetchImpl: fakeFetch(pkg).impl, idb: indexedDB });
  await loader.unlock(PASS);
  await loader.load({ needWM: false });
  const off = createLoader({ fetchImpl: fakeFetch(pkg, { offline: true }).impl, idb: indexedDB });
  const r = await off.load({ needWM: false });
  assert.equal(r.status, 'offline');
  assert.equal(r.dataset.stocks.length, 3);
});

test('load without a key -> status locked; forget removes key and data', async () => {
  const pkg = await build();
  const { impl } = fakeFetch(pkg);
  const { indexedDB, data } = fakeIndexedDB();
  const loader = createLoader({ fetchImpl: impl, idb: indexedDB });
  assert.equal((await loader.load({ needWM: false })).status, 'locked');
  await loader.unlock(PASS);
  await loader.load({ needWM: false });
  await loader.forget();
  assert.equal(await loader.hasKey(), false);
  assert.equal(data.size, 0);
});

test('passphrase changed on the scanner side -> status locked, stored data kept', async () => {
  const pkg = await build();
  const { indexedDB, data } = fakeIndexedDB();
  const loader = createLoader({ fetchImpl: fakeFetch(pkg).impl, idb: indexedDB });
  await loader.unlock(PASS);
  await loader.load({ needWM: false });
  const other = await build(); // new salt and key
  const l2 = createLoader({ fetchImpl: fakeFetch(other).impl, idb: indexedDB });
  const r = await l2.load({ needWM: false });
  assert.equal(r.status, 'locked');
  assert.ok(data.has('pack'));
});

test('dataset shape and screen() equals the pre-pack dataset', async () => {
  const pkg = await build();
  const { indexedDB } = fakeIndexedDB();
  const loader = createLoader({ fetchImpl: fakeFetch(pkg).impl, idb: indexedDB });
  await loader.unlock(PASS);
  const { dataset, manifest } = await loader.load({ needWM: true });
  assert.equal(manifest.session, SESSION);
  assert.deepEqual(dataset.session, { date: SESSION, closed: true });
  assert.equal(dataset.universe, 3);
  assert.equal(dataset.loaded, 3);
  assert.deepEqual(Object.keys(dataset.stocks[0]).sort(), ['avgrs', 'd', 'ex', 'f', 'm', 'mc', 't', 'w']);
  assert.ok(dataset.market.vnindex.close.length === 260);
  const orig = {
    session: { date: SESSION, closed: true },
    market: { vnindex: VN },
    stocks: STOCKS.map((s) => ({ ...s, f: FUND[s.t] })),
  };
  for (const p of PRESETS) {
    const a = screen(dataset, p.conditions, p.base);
    const b = screen(orig, p.conditions, p.base);
    assert.deepEqual(a.rows.map((r) => r.t), b.rows.map((r) => r.t), p.id);
    assert.deepEqual([a.missing, a.notLoaded], [b.missing, b.notLoaded], p.id);
  }
});

test('marketOf: needs 25 bars; an average without enough bars is null, equal is not above', () => {
  assert.equal(marketOf(null), null);
  assert.equal(marketOf({ close: [1, 2, 3] }), null);
  const up = { close: Array.from({ length: 40 }, (_, i) => 1000 + i * 10) };
  const m = marketOf(up);
  assert.deepEqual(m, { close: 1390, over: { 20: true, 50: null, 200: null } });
  const long = (last) => ({ close: [...Array(150).fill(2000), ...Array(49).fill(1000), last] });
  assert.deepEqual(marketOf(long(1100)).over, { 20: true, 50: true, 200: false });
  assert.deepEqual(marketOf({ close: Array(200).fill(1000) }).over, { 20: false, 50: false, 200: false });
  assert.equal(marketOf({ close: [...Array(40).fill(1000), null] }), null);
});

test('an old package with stats.bin / signals.bin / hist.bin loads fine and never fetches them', async () => {
  const OLD = { v: 1, at: 5, session: SESSION, backtest: null, live: {} };
  const pkg = await build({ stats: OLD });
  const f = fakeFetch(pkg);
  const l = createLoader({ fetchImpl: f.impl, idb: fakeIndexedDB().indexedDB });
  await l.unlock(PASS);
  const r = await l.load({ needWM: true });
  assert.equal(r.status, 'ok');
  assert.equal(r.dataset.stocks.length, 3);
  for (const n of ['stats.bin', 'signals.bin', 'hist.bin']) assert.ok(!bins(f.calls).includes(n), n);
  assert.equal(l.loadStats, undefined);
});

// ---- fix round 1 ----
const hang = (signalAware = true) => (url, init) => new Promise((_, reject) => {
  if (signalAware) init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
});

test('NFD-typed passphrase unlocks a pack made with NFC', async () => {
  const pkg = await build(); // PASS has no accents; build one with accents
  const salt = newSalt();
  const key = await deriveKey('Mật khẩu 123', salt, ITER); // normalized to NFC inside
  const m = { ...pkg.manifest, kdf: { salt, iter: ITER }, check: await makeCheck(key) };
  const loader = createLoader({ fetchImpl: fakeFetch({ manifest: m, files: pkg.files }).impl, idb: fakeIndexedDB().indexedDB });
  assert.equal(await loader.unlock('Mật khẩu 123'.normalize('NFD')), true);
});

test('never-resolving fetch: cached data is still served, ends offline; fetch that ignores abort too', async () => {
  const pkg = await build();
  const { indexedDB } = fakeIndexedDB();
  const l1 = createLoader({ fetchImpl: fakeFetch(pkg).impl, idb: indexedDB });
  await l1.unlock(PASS);
  await l1.load({ needWM: false });
  for (const aware of [true, false]) {
    const l = createLoader({ fetchImpl: hang(aware), idb: indexedDB, timeouts: { manifest: 20, bin: 20 } });
    const cached = await l.loadCached({ needWM: false });
    assert.equal(cached.status, 'cached');
    assert.equal(cached.dataset.stocks.length, 3);
    const r = await l.load({ needWM: false });
    assert.equal(r.status, 'offline');
    assert.equal(r.dataset.stocks.length, 3);
  }
});

test('manifest ok but a .bin hangs -> updating with cached data', async () => {
  const old = await build({ scannedAt: 1000 });
  const { indexedDB } = fakeIndexedDB();
  const l1 = createLoader({ fetchImpl: fakeFetch(old).impl, idb: indexedDB });
  await l1.unlock(PASS);
  await l1.load({ needWM: false });
  const next = { manifest: { ...old.manifest, scannedAt: 2000 }, files: old.files };
  const f = fakeFetch(next);
  const impl = (url, init) => (url.includes('.bin') ? hang(false)(url, init) : f.impl(url, init));
  const l2 = createLoader({ fetchImpl: impl, idb: indexedDB, timeouts: { manifest: 50, bin: 20 } });
  const r = await l2.load({ needWM: false });
  assert.equal(r.status, 'updating');
  assert.equal(r.dataset.stocks.length, 3);
});

test('no cache and manifest fetch fails -> offline_first (load) / offline_first error (unlock)', async () => {
  const { indexedDB } = fakeIndexedDB();
  const down = createLoader({ fetchImpl: fakeFetch(null, { offline: true }).impl, idb: indexedDB });
  await assert.rejects(() => down.unlock(PASS), { code: 'offline_first' });
  const pkg = await build();
  const up = createLoader({ fetchImpl: fakeFetch(pkg).impl, idb: indexedDB });
  await up.unlock(PASS);
  const r = await createLoader({ fetchImpl: fakeFetch(null, { offline: true }).impl, idb: indexedDB }).load({ needWM: false });
  assert.equal(r.status, 'offline_first');
  assert.equal(r.dataset, null);
});

test('locked (passphrase rotated) keeps the old data visible', async () => {
  const pkg = await build();
  const { indexedDB } = fakeIndexedDB();
  const l1 = createLoader({ fetchImpl: fakeFetch(pkg).impl, idb: indexedDB });
  await l1.unlock(PASS);
  await l1.load({ needWM: false });
  const r = await createLoader({ fetchImpl: fakeFetch(await build()).impl, idb: indexedDB }).load({ needWM: false });
  assert.equal(r.status, 'locked');
  assert.equal(r.dataset.stocks.length, 3);
});

test('forget() during a load: the late result is dropped and nothing is written back', async () => {
  const pkg = await build();
  const { indexedDB, data } = fakeIndexedDB();
  let release;
  const gate = new Promise((r) => { release = r; });
  const f = fakeFetch(pkg);
  const impl = async (url, init) => { if (url.includes('.bin')) await gate; return f.impl(url, init); };
  const loader = createLoader({ fetchImpl: impl, idb: indexedDB });
  await loader.unlock(PASS);
  const p = loader.load({ needWM: false });
  await new Promise((r) => setTimeout(r, 30));
  await loader.forget();
  release();
  const r = await p;
  assert.equal(r.dataset, null);
  assert.equal(data.size, 0);
  assert.equal(await loader.hasKey(), false);
});

test('memoryOnly is true without IndexedDB', async () => {
  const l = createLoader({ fetchImpl: async () => new Response('{}'), idb: { open() { throw new Error('blocked'); } } });
  assert.equal(await l.memoryOnly(), true);
  assert.equal(await createLoader({ idb: fakeIndexedDB().indexedDB }).memoryOnly(), false);
});

test('resolveDataBase: ?data only on a localhost page and only to a loopback http(s) URL', async () => {
  const { resolveDataBase } = await import('../../src/ui/loader.js');
  const local = (search, hostname = '127.0.0.1') => resolveDataBase({ hostname, search });
  assert.equal(local('?data=http://127.0.0.1:8123/fx'), 'http://127.0.0.1:8123/fx/');
  assert.equal(local('?data=http://localhost:1/x/', 'localhost'), 'http://localhost:1/x/');
  assert.equal(local('?data=http://[::1]:9/x/'), 'http://[::1]:9/x/');
  assert.equal(local(''), DATA_BASE);
  assert.equal(local('?data=javascript:alert(1)'), DATA_BASE);
  assert.equal(local('?data=not a url'), DATA_BASE);
  // page host gate
  assert.equal(local('?data=http://127.0.0.1:8123/fx', 'nadhnyuh.github.io'), DATA_BASE);
  assert.equal(local('?data=http://127.0.0.1:8123/fx', 'evil-localhost.com'), DATA_BASE);
  // data URL gate
  assert.equal(local('?data=https://evil.example/x/'), DATA_BASE, 'remote data URL on a localhost page');
  assert.equal(local('?data=http://localhost.evil.com/x/'), DATA_BASE);
  assert.equal(local('?data=http://127.0.0.1@evil.com/'), DATA_BASE);
  assert.equal(local('?data=http://user:pw@127.0.0.1/x/'), DATA_BASE);
});

test('a .bin that answers HTTP 404 is "updating", never "offline": with cache the old data stays', async () => {
  const pkg = await build();
  const { indexedDB } = fakeIndexedDB();
  await createLoader({ fetchImpl: fakeFetch(pkg).impl, idb: indexedDB }).unlock(PASS);
  const seeded = createLoader({ fetchImpl: fakeFetch(pkg).impl, idb: indexedDB });
  assert.equal((await seeded.load({ needWM: false })).status, 'ok');
  const newer = { ...pkg, manifest: { ...pkg.manifest, scannedAt: 2000 }, files: { f: pkg.files.f } }; // d.bin now 404
  const r = await createLoader({ fetchImpl: fakeFetch(newer).impl, idb: indexedDB }).load({ needWM: false });
  assert.equal(r.status, 'updating');
  assert.equal(r.dataset.stocks.length, STOCKS.length);
});

test('a .bin that answers HTTP 404 with no cache: status updating, no dataset', async () => {
  const pkg = await build();
  const { indexedDB } = fakeIndexedDB();
  const l = createLoader({ fetchImpl: fakeFetch({ ...pkg, files: {} }).impl, idb: indexedDB });
  await l.unlock(PASS);
  const r = await l.load({ needWM: false });
  assert.equal(r.status, 'updating');
  assert.equal(r.dataset, null);
});

// ---- signal journal (journal.bin): read only when its panel is opened ----
const JOURNAL = { v: 1, sets: { k: { id: 'x', name: 'Bộ thử', group: 'g', base: {}, conditions: [] } }, days: [{ s: SESSION, at: 1, n: [3, 3], vni: 1, hits: { k: { t: 'AAA', x: 0 } }, groups: { g: 'AAA BBB' }, px: {} }] };
const journalFile = async (key, salt, journal = JOURNAL) => {
  const body = await encryptJson(key, journal);
  const head = new TextEncoder().encode(journalHead(salt, ITER));
  const out = new Uint8Array(head.length + body.length);
  out.set(head); out.set(body, head.length);
  return out;
};
async function journalSetup({ old = false } = {}) {
  const pkg = await build();
  const net = fakeFetch(pkg);
  const idb = fakeIndexedDB();
  const loader = createLoader({ fetchImpl: net.impl, idb: idb.indexedDB });
  if (old) {
    const salt = newSalt();
    pkg.files.journal = await journalFile(await deriveKey('mat khau cu', salt, ITER), salt);
  } else pkg.files.journal = await journalFile(pkg.key, pkg.manifest.kdf.salt);
  await loader.unlock(PASS);
  return { pkg, net, idb, loader };
}

test('journal: cùng salt thì mở bằng khoá đã nhớ, và load() không bao giờ tải journal.bin', async () => {
  const { net, loader } = await journalSetup();
  await loader.load();
  assert.ok(!net.calls.some((u) => u.includes('journal')));
  assert.deepEqual(await loader.journal(), { status: 'ok', journal: JOURNAL });
});

test('journal: chưa có file, mất mạng, chưa mở khoá, file hỏng', async () => {
  const { pkg, loader, idb } = await journalSetup();
  const good = pkg.files.journal;
  delete pkg.files.journal;
  assert.deepEqual(await loader.journal(), { status: 'none', journal: null });
  pkg.files.journal = good.slice(0, good.length - 4);
  assert.equal((await loader.journal()).status, 'broken');
  pkg.files.journal = new Uint8Array([1, 2, 3]);
  assert.equal((await loader.journal()).status, 'broken');
  pkg.files.journal = await journalFile(pkg.key, pkg.manifest.kdf.salt, { v: 2 });
  assert.equal((await loader.journal()).status, 'broken');
  const off = createLoader({ fetchImpl: fakeFetch(pkg, { offline: true }).impl, idb: idb.indexedDB });
  assert.equal((await off.journal()).status, 'offline');
  await loader.forget();
  assert.deepEqual(await loader.journal(), { status: 'locked', journal: null });
});

test('journal: ghi bằng mật khẩu cũ thì hỏi mật khẩu cũ; đúng thì chỉ nhớ khoá trong bộ nhớ trang', async () => {
  const { net, idb, loader } = await journalSetup({ old: true });
  assert.equal((await loader.journal()).status, 'other_pass');
  assert.equal((await loader.journal({ pass: 'sai' })).status, 'wrong_pass');
  assert.equal((await loader.journal()).status, 'other_pass', 'nhập sai thì không giữ lại gì');
  const before = [...idb.data.keys()];
  assert.deepEqual(await loader.journal({ pass: 'mat khau cu' }), { status: 'ok', journal: JOURNAL });
  assert.equal((await loader.journal()).status, 'ok', 'tải lại trong cùng lần mở trang thì không hỏi lại');
  assert.deepEqual([...idb.data.keys()], before);
  assert.equal(await loader.hasKey(), true);
  assert.equal((await createLoader({ fetchImpl: net.impl, idb: idb.indexedDB }).journal()).status, 'other_pass', 'mở trang lần khác phải nhập lại');
});

test('journal: quên máy trong lúc đang tải thì bỏ kết quả', async () => {
  const { pkg, idb } = await journalSetup();
  let release;
  const gate = new Promise((r) => { release = r; });
  const { impl } = fakeFetch(pkg);
  const loader = createLoader({ fetchImpl: async (u) => { await gate; return impl(u); }, idb: idb.indexedDB });
  const p = loader.journal();
  await loader.forget();
  release();
  assert.deepEqual(await p, { status: 'locked', journal: null });
});

async function shaHex(bytes) {
  const d = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

test('sha256: dung hash thi tai ok; manifest cu khong co sha256 van mo binh thuong', async () => {
  const pkg = await build();
  const withHash = {
    ...pkg,
    manifest: {
      ...pkg.manifest,
      files: Object.fromEntries(await Promise.all(Object.entries(pkg.files).map(async ([k, v]) => [k, { bytes: v.length, sha256: await shaHex(v) }]))),
    },
  };
  const { indexedDB } = fakeIndexedDB();
  const l1 = createLoader({ fetchImpl: fakeFetch(withHash).impl, idb: indexedDB });
  await l1.unlock(PASS);
  assert.equal((await l1.load({ needWM: false })).status, 'ok');

  // Manifest cu khong co sha256 -> van ok (tuong thich nguoc)
  const { indexedDB: idb2 } = fakeIndexedDB();
  const l2 = createLoader({ fetchImpl: fakeFetch(pkg).impl, idb: idb2 });
  await l2.unlock(PASS);
  assert.equal((await l2.load({ needWM: false })).status, 'ok');
});

test('sha256: lech hash du cung kich thuoc bytes -> status hash_mismatch va giu cache cu', async () => {
  const old = await build({ scannedAt: 1000 });
  const { indexedDB } = fakeIndexedDB();
  const l1 = createLoader({ fetchImpl: fakeFetch(old).impl, idb: indexedDB });
  await l1.unlock(PASS);
  assert.equal((await l1.load({ needWM: false })).status, 'ok');

  const badHash = {
    ...old,
    manifest: {
      ...old.manifest,
      scannedAt: 2000,
      files: { ...old.manifest.files, d: { bytes: old.files.d.length, sha256: '0'.repeat(64) } },
    },
  };
  const l2 = createLoader({ fetchImpl: fakeFetch(badHash).impl, idb: indexedDB });
  const r = await l2.load({ needWM: false });
  assert.equal(r.status, 'hash_mismatch');
  assert.equal(r.dataset.stocks.length, 3);
  assert.equal(r.manifest.scannedAt, 1000);
});

test('buildDataset: giu nguyen vnindexW va vnindexM tu d.bin vao dataset.market', async () => {
  const vnW = series(11, 140);
  const vnM = series(12, 80);
  const salt = newSalt();
  const key = await deriveKey(PASS, salt, ITER);
  const files = {
    d: await encryptJson(key, packStocks(STOCKS, ['d'], { vnindex: VN, vnindexW: vnW, vnindexM: vnM })),
    wm: await encryptJson(key, packStocks(STOCKS, ['w', 'm'])),
    f: await encryptJson(key, FUND),
  };
  const manifest = {
    v: 1, kdf: { salt, iter: ITER }, check: await makeCheck(key),
    session: SESSION, closed: true, scannedAt: 1000, universe: 3, loaded: 3, fundAt: 900,
    files: Object.fromEntries(Object.entries(files).map(([k, v]) => [k, { bytes: v.length }])),
  };
  const { indexedDB } = fakeIndexedDB();
  const loader = createLoader({ fetchImpl: fakeFetch({ manifest, files, key }).impl, idb: indexedDB });
  await loader.unlock(PASS);
  const { status, dataset } = await loader.load({ needWM: false });
  assert.equal(status, 'ok');
  assert.equal(dataset.market.vnindexW?.close?.length, 140);
  assert.equal(dataset.market.vnindexM?.close?.length, 80);
});

