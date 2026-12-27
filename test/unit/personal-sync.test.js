import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPersonalSync, mergePersonal, samePersonal, PSYNC_KEY, PSYNC_MESSAGES } from '../../src/ui/personal-sync.js';
import { addBuy, applyDividend, removeBuy } from '../../src/dash/portfolio.js';
import { createSyncer, PRIVATE_FILE, API } from '../../src/ui/sync.js';
import { badCopies, emptyPersonal, loadPersonal, writePersonal, PERSONAL_KEY } from '../../src/ui/personal.js';

const PASS = 'mat khau thu nghiem';
const pos = (t, o = {}) => ({ id: `id-${t}`, t, qty: 100, cost: 20000, date: '2026-12-01', stop: null, target: null, note: '', ...o });
const watch = (t, o = {}) => ({ t, note: '', above: null, below: null, addedAt: '2026-12-01', ...o });
const data = (o = {}) => ({ ...emptyPersonal(), ...o });
const clone = structuredClone;
const tickers = (l) => l.map((x) => x.t).sort();

// One gist shared by every device; `hook(method)` runs before each request and may return a status to fail it.
function cloud() {
  const c = { files: { 'bo-loc-presets.json': { content: '{"v":1,"presets":[],"deleted":[]}' } }, bodies: [], hook: null };
  const reply = (status, body) => ({ ok: status < 300, status, json: async () => body });
  c.fetch = async (url, init = {}) => {
    const method = init.method ?? 'GET';
    const bad = await c.hook?.(method, init.body ?? '');
    if (bad) return reply(bad, {});
    if (init.body) c.bodies.push(init.body);
    if (String(url).startsWith(`${API}/gists?`)) return reply(200, [{ id: 'g1', public: false, files: Object.fromEntries(Object.keys(c.files).map((k) => [k, {}])) }]);
    if (method === 'PATCH') for (const [k, f] of Object.entries(JSON.parse(init.body).files)) { if (f) c.files[k] = f; else delete c.files[k]; }
    return reply(200, { id: 'g1', files: clone(c.files) });
  };
  return c;
}
let clock = 1_800_000_000_000;
async function device(c, start = emptyPersonal()) {
  const m = new Map();
  const store = { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); } };
  const kv = new Map();
  writePersonal(store, start);
  // Fast stand-in for PBKDF2: a real AES-GCM key from the same inputs.
  const derive = async (pass, salt) => crypto.subtle.importKey('raw', await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${pass}|${Array.from(salt)}`)), 'AES-GCM', false, ['encrypt', 'decrypt']);
  const now = () => (clock += 1000);
  const ps = createPersonalSync({ store, keys: async () => ({ get: async (k) => kv.get(k), set: async (k, v) => { kv.set(k, v); }, del: async (k) => { kv.delete(k); } }), now, onChange: () => {}, onStatus: () => {}, derive });
  const sy = createSyncer({ store, fetch: c.fetch, onStatus: () => {}, onChange: () => {}, extra: (ctx) => ps.round(ctx), onDisconnect: () => { ps.disable(); } });
  assert.equal((await sy.connect('ghp_fakeTokenForTests0123456789')).ok, true);
  return {
    ps, sy, store, kv,
    get: () => loadPersonal(store).data,
    edit(fn) { const d = clone(loadPersonal(store).data); fn(d); writePersonal(store, d); ps.markLocal(); },
    on: (pass = PASS) => ps.enable(pass, () => sy.syncNow()),
    sync: () => sy.syncNow(),
  };
}
async function pair(c, a = emptyPersonal(), b = emptyPersonal()) {
  const [x, y] = [await device(c, a), await device(c, b)];
  assert.equal((await x.on()).ok, true);
  assert.equal((await y.on()).ok, true);
  await x.sync();
  return [x, y];
}

test('off by default: nothing private is read or sent', async () => {
  const c = cloud();
  const d = await device(c, data({ positions: [pos('AAA', { note: 'GHI-CHU-RIENG' })] }));
  d.edit((p) => { p.watch.push(watch('BBB')); });
  await d.sync();
  assert.equal(d.ps.isOn(), false);
  assert.equal(d.ps.markLocal(), false);
  assert.equal(c.files[PRIVATE_FILE], undefined);
  assert.ok(!c.bodies.join().includes('GHI-CHU-RIENG'));
});

test('only ciphertext reaches the gist, and the passphrase is not stored', async () => {
  const c = cloud();
  const d = await device(c, data({ positions: [pos('AAA', { note: 'GHI-CHU-RIENG' })] }));
  assert.deepEqual(await d.on('ngan'), { ok: false, message: PSYNC_MESSAGES.short });
  assert.equal((await d.on()).ok, true);
  const text = c.files[PRIVATE_FILE].content;
  assert.deepEqual(Object.keys(JSON.parse(text)).sort(), ['data', 'salt', 'v']);
  for (const s of ['GHI-CHU-RIENG', 'AAA', 'positions', PASS]) assert.ok(!c.bodies.join().includes(s), s);
  for (const k of [PSYNC_KEY, PERSONAL_KEY]) assert.ok(!(d.store.getItem(k) ?? '').includes(PASS));
});

test('two devices end up with the union, then follow edits and deletes', async () => {
  const c = cloud();
  const [a, b] = await pair(c, data({ watch: [watch('AAA')], positions: [pos('VVV')] }), data({ watch: [watch('BBB')] }));
  assert.deepEqual(a.get(), { ...b.get(), watch: a.get().watch, positions: a.get().positions });
  assert.deepEqual([tickers(a.get().watch), tickers(b.get().watch), tickers(b.get().positions)], [['AAA', 'BBB'], ['AAA', 'BBB'], ['VVV']]);
  b.edit((p) => { p.positions[0].stop = 18000; p.watch = p.watch.filter((w) => w.t !== 'AAA'); });
  await b.sync(); await a.sync();
  assert.equal(a.get().positions[0].stop, 18000);
  assert.deepEqual(tickers(a.get().watch), ['BBB']);
  assert.deepEqual([a.ps.conflicts(), b.ps.conflicts(), a.ps.error()], [[], [], null]);
});

test('a round with nothing new does not write to the gist', async () => {
  const c = cloud();
  const [a] = await pair(c, data({ watch: [watch('AAA')] }));
  const n = c.bodies.length;
  await a.sync(); await a.sync();
  assert.equal(c.bodies.length, n);
});

test('edits to different fields on both devices are both kept; the same field reports a conflict', async () => {
  const c = cloud();
  const [a, b] = await pair(c, data({ positions: [pos('VVV')] }));
  a.edit((p) => { p.positions[0].stop = 18000; p.positions[0].target = 30000; });
  b.edit((p) => { p.positions[0].note = 'b'; p.positions[0].target = 31000; });
  await a.sync(); await b.sync(); await a.sync();
  for (const d of [a, b]) {
    const [p] = d.get().positions;
    assert.deepEqual([p.stop, p.note, p.target], [18000, 'b', 31000]);
  }
  assert.equal(b.ps.conflicts().length, 1);
  assert.match(b.ps.conflicts()[0].text, /VVV/);
  b.ps.clearConflicts();
  assert.deepEqual(b.ps.conflicts(), []);
});

test('deleted on one device, changed on the other: kept, and said', async () => {
  const c = cloud();
  const [a, b] = await pair(c, data({ positions: [pos('VVV')] }));
  a.edit((p) => { p.positions = []; });
  b.edit((p) => { p.positions[0].qty = 300; });
  await a.sync(); await b.sync(); await a.sync();
  assert.equal(a.get().positions[0].qty, 300);
  assert.equal(b.get().positions[0].qty, 300);
  assert.equal(b.ps.conflicts().length, 1);
});

test('two uploads crossing: the overwritten device repairs it on its next round', async () => {
  const c = cloud();
  const [a, b] = await pair(c, data({ watch: [watch('AAA')] }));
  a.edit((p) => { p.watch.push(watch('XXX')); });
  b.edit((p) => { p.watch.push(watch('YYY')); });
  // b reads before a writes, and writes after it
  let release; const gate = new Promise((r) => { release = r; });
  c.hook = async (m, body) => { if (m === 'PATCH' && body.includes(PRIVATE_FILE)) { c.hook = null; await gate; } };
  const late = b.sync();
  while (c.hook) await new Promise((r) => { setTimeout(r, 1); });
  await a.sync(); release(); await late;
  await a.sync(); await b.sync();
  assert.deepEqual(tickers(a.get().watch), ['AAA', 'XXX', 'YYY']);
  assert.deepEqual(tickers(b.get().watch), ['AAA', 'XXX', 'YYY']);
});

test('an edit made during the upload is not lost', async () => {
  const c = cloud();
  const [a, b] = await pair(c, data({ watch: [watch('AAA')] }));
  a.edit((p) => { p.watch.push(watch('XXX')); });
  c.hook = (m, body) => { if (m === 'PATCH' && body.includes(PRIVATE_FILE)) { c.hook = null; a.edit((p) => { p.watch.push(watch('ZZZ')); }); } };
  await a.sync(); await a.sync(); await b.sync();
  assert.deepEqual(tickers(a.get().watch), ['AAA', 'XXX', 'ZZZ']);
  assert.deepEqual(tickers(b.get().watch), ['AAA', 'XXX', 'ZZZ']);
});

test('a wrong passphrase changes nothing on either side', async () => {
  const c = cloud();
  const a = await device(c, data({ watch: [watch('AAA')] }));
  await a.on();
  const file = c.files[PRIVATE_FILE].content;
  const b = await device(c, data({ watch: [watch('BBB')] }));
  assert.deepEqual(await b.on('sai mat khau roi'), { ok: false, message: PSYNC_MESSAGES.bad_pass });
  assert.equal(b.ps.isOn(), false);
  assert.equal(c.files[PRIVATE_FILE].content, file);
  assert.deepEqual(tickers(b.get().watch), ['BBB']);
  assert.equal((await b.on()).ok, true);
});

test('first upload fails: still on, retried, and not mistaken for a deleted file', async () => {
  const c = cloud();
  const a = await device(c, data({ watch: [watch('AAA')] }));
  c.hook = (m, body) => (m === 'PATCH' && body.includes(PRIVATE_FILE) ? 500 : null);
  const r = await a.on();
  assert.equal(r.ok, true, r.message);
  assert.match(r.message, /chưa gửi/);
  c.hook = null;
  await a.sync();
  assert.equal(a.ps.isOn(), true);
  assert.ok(c.files[PRIVATE_FILE]);
});

test('forgotten passphrase: the file goes, the other device switches off, all data stays, a new one works', async () => {
  const c = cloud();
  const [a, b] = await pair(c, data({ watch: [watch('AAA')] }));
  await a.ps.disable();
  assert.deepEqual(await a.sy.dropPrivate(), { ok: true });
  assert.equal(c.files[PRIVATE_FILE], undefined);
  await b.sync();
  assert.equal(b.ps.isOn(), false);
  assert.equal(b.ps.error(), PSYNC_MESSAGES.gone);
  assert.equal((await a.on('mat khau hoan toan moi')).ok, true);
  assert.equal((await b.on('mat khau hoan toan moi')).ok, true);
  assert.equal(b.ps.error(), null);
  assert.deepEqual([tickers(a.get().watch), tickers(b.get().watch)], [['AAA'], ['AAA']]);
});

test('key lost or passphrase replaced elsewhere: asks again, touches nothing', async () => {
  const c = cloud();
  const [a, b] = await pair(c, data({ watch: [watch('AAA')] }));
  a.kv.clear();
  a.edit((p) => { p.watch.push(watch('XXX')); });
  const file = c.files[PRIVATE_FILE].content;
  await a.sync();
  assert.deepEqual([a.ps.needsPass(), a.ps.error(), c.files[PRIVATE_FILE].content === file], [true, PSYNC_MESSAGES.need_pass, true]);
  assert.equal((await a.on()).ok, true);
  await b.sync();
  assert.deepEqual(tickers(b.get().watch), ['AAA', 'XXX']);
  await b.ps.disable(); await b.sy.dropPrivate(); await b.on('mat khau hoan toan moi');
  await a.sync();
  assert.equal(a.ps.needsPass(), true);
});

test('a damaged file on the gist stops the sync; damaged data here deletes nothing and is refilled from the gist', async () => {
  const c = cloud();
  const [a, b] = await pair(c, data({ watch: [watch('AAA')] }));
  const good = c.files[PRIVATE_FILE].content;
  c.files[PRIVATE_FILE] = { content: '{oops' };
  await a.sync();
  assert.equal(a.ps.error(), PSYNC_MESSAGES.bad_file);
  assert.equal(c.files[PRIVATE_FILE].content, '{oops');
  assert.deepEqual(tickers(a.get().watch), ['AAA']);
  c.files[PRIVATE_FILE] = { content: good };
  a.store.setItem(PERSONAL_KEY, '{oops');
  await a.sync();
  assert.deepEqual([tickers(a.get().watch), badCopies(a.store).length, a.ps.error()], [['AAA'], 1, null]);
  await b.sync();
  assert.deepEqual(tickers(b.get().watch), ['AAA']);
  // No room for the backup copy: nothing at all is written.
  a.store.setItem(PERSONAL_KEY, '{oops again');
  const now = c.files[PRIVATE_FILE].content;
  const set = a.store.setItem;
  a.store.setItem = (k, v) => { if (k.startsWith('bo-loc:personal:bad')) throw new Error('quota'); set(k, v); };
  await a.sync();
  assert.deepEqual([a.ps.error(), a.store.getItem(PERSONAL_KEY), c.files[PRIVATE_FILE].content === now], [PSYNC_MESSAGES.broken_local, '{oops again', true]);
});

test('disconnecting switches it off here and keeps the data', async () => {
  const c = cloud();
  const [a] = await pair(c, data({ watch: [watch('AAA')] }));
  a.sy.disconnect();
  await new Promise((r) => { setTimeout(r, 5); });
  assert.deepEqual([a.ps.isOn(), a.kv.size, tickers(a.get().watch)], [false, 0, ['AAA']]);
  assert.ok(c.files[PRIVATE_FILE]);
});

test('mergePersonal: a removed purchase stays removed, unless the other device changed the same position', () => {
  const two = addBuy(pos('AAA'), pos('AAA', { qty: 300, cost: 24000, date: '2026-12-05' }));
  const base = data({ positions: [addBuy(two, pos('AAA', { qty: 50, cost: 30000, date: '2026-12-09' }))] });
  for (const from of [base.positions[0], two]) { // 3 -> 2 lines, and 2 -> 1 (the history goes away)
    const shared = data({ positions: [from] });
    const gone = data({ positions: [removeBuy(from, from.buys.at(-1)).position] });
    for (const [local, remote] of [[gone, shared], [shared, gone]]) {
      const r = mergePersonal(shared, local, clone(remote), { localNewer: local === shared });
      assert.deepEqual(r.data.positions, gone.positions);
      assert.deepEqual(r.conflicts, []);
    }
  }
  // limit: the other side bought more from the old list, so one side wins whole and the owner is told
  const gone = data({ positions: [removeBuy(base.positions[0], base.positions[0].buys[2]).position] });
  const more = data({ positions: [addBuy(base.positions[0], pos('AAA', { qty: 10, cost: 21000, date: '2026-12-11' }))] });
  const r = mergePersonal(base, gone, more, { localNewer: false });
  assert.equal(r.data.positions[0].buys.length, 4);
  assert.equal(r.conflicts.length, 1);
});

test('mergePersonal: closed trades and the fee follow the same rules', () => {
  const tr = (id, o = {}) => ({ id, t: 'AAA', qty: 100, cost: 1, sell: 2, date: '2026-12-01', sellDate: '2026-12-02', feePct: 0.5, note: '', ...o });
  const base = data({ trades: [tr('1'), tr('2', { qty: 5 })], settings: { feePct: 0.5 } });
  const local = data({ trades: [tr('1')], settings: { feePct: 0.5 } });
  const remote = data({ trades: [tr('1'), tr('2', { qty: 5 }), tr('3', { qty: 7 })], settings: { feePct: 0.2 } });
  const r = mergePersonal(base, local, remote, { localNewer: true });
  assert.deepEqual([r.data.trades.map((x) => x.id).sort(), r.data.settings.feePct, r.conflicts], [['1', '3'], 0.2, []]);
});

test('mergePersonal: buying and selling fees stay together; any default gives way', () => {
  const set = (settings) => data({ settings });
  const free = { feePct: 0.03, sellPct: 0.13 };
  const run = (b, l, r, localNewer = true) => { const m = mergePersonal(b && set(b), set(l), set(r), { localNewer }); return [m.data.settings, m.conflicts.length]; };
  assert.deepEqual(run({ feePct: 0.08 }, { feePct: 0.08 }, free), [free, 0]);
  assert.deepEqual(run(null, free, { feePct: 0.08 }), [{ feePct: 0.08 }, 1]);
  assert.deepEqual(run(null, { feePct: 0.08 }, { feePct: 0.5 }, false), [{ feePct: 0.08 }, 1]);
  assert.deepEqual(run({ feePct: 0.5 }, { feePct: 0.03, sellPct: 0.2 }, { feePct: 0.2, sellPct: 0.13 }), [{ feePct: 0.03, sellPct: 0.2 }, 1]);
});

const failUpload = (c, land = false) => {
  c.hook = (m, body) => {
    if (m !== 'PATCH' || !body.includes(PRIVATE_FILE)) return null;
    c.hook = null;
    if (land) Object.assign(c.files, JSON.parse(body).files);
    return 500;
  };
};
const drop = (t) => (p) => { p.positions = p.positions.filter((x) => x.t !== t); };

test('two uploads crossing over a sale: the sold ticker stays gone, without a false notice', async () => {
  const c = cloud();
  const [a, b] = await pair(c, data({ positions: [pos('VVV'), pos('HHH')] }));
  a.edit(drop('VVV'));
  b.edit((p) => { p.watch.push(watch('YYY')); });
  let release; const gate = new Promise((r) => { release = r; });
  c.hook = async (m, body) => { if (m === 'PATCH' && body.includes(PRIVATE_FILE)) { c.hook = null; await gate; } };
  const late = b.sync();
  while (c.hook) await new Promise((r) => { setTimeout(r, 1); });
  await a.sync(); release(); await late;
  await a.sync(); await b.sync(); await a.sync();
  for (const d of [a, b]) {
    assert.deepEqual([tickers(d.get().positions), tickers(d.get().watch)], [['HHH'], ['YYY']]);
    assert.deepEqual(d.ps.conflicts(), []);
  }
});

for (const land of [false, true]) {
  test(`upload answered with an error (${land ? 'but stored' : 'and not stored'}): a later delete still counts as a delete`, async () => {
    const c = cloud();
    const [a, b] = await pair(c, data({ positions: [pos('VVV')] }));
    a.edit((p) => { p.positions.push(pos('HHH')); });
    await a.sync();
    b.edit((p) => { p.watch.push(watch('YYY')); });
    failUpload(c, land);
    await b.sync();
    assert.equal(c.hook, null);
    b.edit(drop('HHH'));
    await b.sync(); await a.sync(); await b.sync();
    for (const d of [a, b]) {
      assert.deepEqual([tickers(d.get().positions), tickers(d.get().watch)], [['VVV'], ['YYY']]);
      assert.deepEqual(d.ps.conflicts(), []);
    }
  });
}

test('a device away for more than 50 changes still learns about a delete', async () => {
  const c = cloud();
  const [a, b] = await pair(c, data({ positions: [pos('VVV'), pos('HHH')] }));
  a.edit(drop('VVV'));
  for (let i = 0; i < 60; i++) { a.edit((p) => { p.positions[0].qty = 100 + i; }); await a.sync(); }
  await b.sync();
  assert.deepEqual(tickers(b.get().positions), ['HHH']);
  assert.deepEqual(b.ps.conflicts(), []);
});

test('no shared history left: everything is kept and the doubtful tickers are named', async () => {
  const c = cloud();
  const [a, b] = await pair(c, data({ positions: [pos('VVV'), pos('HHH')] }));
  a.edit(drop('VVV'));
  await a.sync();
  b.ps.forgetHistory();
  await b.sync();
  assert.deepEqual(tickers(b.get().positions), ['HHH', 'VVV']);
  assert.equal(b.ps.conflicts().length, 1);
  assert.match(b.ps.conflicts()[0].text, /VVV/);
  assert.doesNotMatch(b.ps.conflicts()[0].text, /HHH/);
});

test('an entry lost to damage and saved over afterwards is not deleted elsewhere', async () => {
  const c = cloud();
  const [a, b] = await pair(c, data({ positions: [pos('VVV'), pos('HHH')] }));
  const raw = JSON.parse(b.store.getItem(PERSONAL_KEY));
  raw.positions.find((p) => p.t === 'VVV').qty = 'hong';
  b.store.setItem(PERSONAL_KEY, JSON.stringify(raw));
  const { data: left, dropped } = loadPersonal(b.store);
  assert.ok(dropped > 0);
  b.ps.forgetHistory(); // what the app does on such a load
  left.watch.push(watch('YYY'));
  writePersonal(b.store, left); b.ps.markLocal();
  await b.sync(); await a.sync();
  for (const d of [a, b]) assert.deepEqual(tickers(d.get().positions), ['HHH', 'VVV']);
});

test('first setup: a fee the owner set beats the default, on whichever device', async () => {
  for (const flip of [false, true]) {
    const c = cloud();
    const own = data({ settings: { feePct: 0.15 } });
    const [a, b] = await pair(c, flip ? emptyPersonal() : own, flip ? own : emptyPersonal());
    assert.deepEqual([a.get().settings.feePct, b.get().settings.feePct], [0.15, 0.15]);
  }
});

test('storage full in the middle: the data is not replaced silently, and the notice comes with the retry', async () => {
  for (const key of [PERSONAL_KEY, PSYNC_KEY]) {
    const c = cloud();
    const [a, b] = await pair(c, data({ positions: [pos('VVV')] }));
    b.edit((p) => { p.positions[0].target = 30000; });
    a.edit((p) => { p.positions[0].target = 31000; });
    await a.sync();
    const set = b.store.setItem;
    b.store.setItem = (k, v) => { if (k === key) throw new Error('full'); set(k, v); };
    await b.sync();
    assert.equal(b.get().positions[0].target, 30000, key);
    assert.equal(b.ps.error(), PSYNC_MESSAGES.storage, key);
    b.store.setItem = set;
    await b.sync();
    assert.equal(b.get().positions[0].target, 31000, key);
    assert.equal(b.ps.conflicts().length, 1, key);
    assert.match(b.ps.conflicts()[0].text, /VVV/);
  }
});

test('passphrase accepted but the upload failed: it does not claim to be finished', async () => {
  const c = cloud();
  const d = await device(c, data({ positions: [pos('VVV')] }));
  failUpload(c);
  const r = await d.on();
  assert.equal(r.ok, true);
  assert.match(r.message, /chưa gửi/);
  await d.sync();
  assert.ok(c.files[PRIVATE_FILE]);
});

test('a passphrase typed while a round is failing is used by the next one', async () => {
  const c = cloud();
  const [, b] = await pair(c, data({ positions: [pos('VVV')] }));
  b.kv.clear();
  let typed;
  c.hook = () => { c.hook = null; typed = b.on(); };
  await b.sync();
  assert.equal((await typed).ok, true);
  assert.equal(b.ps.error(), null);
});

test('two lots of one ticker become one: both long notes survive the trip', async () => {
  const c = cloud();
  const [n1, n2] = ['a'.repeat(190), 'b'.repeat(190)];
  const [a, b] = await pair(c, data({ positions: [pos('VVV', { note: n1 }), pos('VVV', { id: 'id-2', note: n2, date: '2026-12-02' })] }));
  for (const d of [a, b]) {
    assert.equal(d.get().positions.length, 1);
    for (const n of [n1, n2]) assert.ok(d.get().positions[0].note.includes(n));
  }
});

test('mergePersonal: co tuc ghi tren mot may di cung so luong va gia von sang may kia', () => {
  const base = data({ positions: [pos('AAA')] });
  const done = data({ positions: [applyDividend(base.positions[0], { date: '2026-12-31', cash: null, pct: 10 }).position] });
  for (const [local, remote] of [[done, base], [base, done]]) {
    const r = mergePersonal(base, local, clone(remote), { localNewer: local === base });
    assert.deepEqual([r.data.positions, r.conflicts], [done.positions, []]);
  }
  // hoan tac: ca ba muc cung ve nhu cu
  const back = mergePersonal(done, base, clone(done), { localNewer: false });
  assert.deepEqual([back.data.positions, back.conflicts], [base.positions, []]);
});

test('mergePersonal: "Bo qua" co tuc o hai may thi gop lai, khong hoi', () => {
  const base = data({ positions: [pos('AAA', { skipDivs: ['2026-12-03'] })] });
  const at = (...skipDivs) => data({ positions: [pos('AAA', { skipDivs })] });
  const r = mergePersonal(base, at('2026-12-03', '2026-12-09'), at('2026-12-03', '2026-12-05'), { localNewer: true });
  assert.deepEqual([r.data.positions[0].skipDivs, r.conflicts], [['2026-12-03', '2026-12-05', '2026-12-09'], []]);
});

test('mergePersonal & samePersonal: tien mat cho mua (settings.cash) theo dung quy tac gop', () => {
  const set = (cash, feePct = 0.03, sellPct = 0.13) => data({ settings: { feePct, sellPct, cash } });
  // One side changed relative to base -> take the changed side without conflict
  const r1 = mergePersonal(set(0), set(0), set(50000000), { localNewer: true });
  assert.deepEqual([r1.data.settings.cash, r1.conflicts.length], [50000000, 0]);
  // Both sides changed differently -> newer wins and conflict is reported
  const r2 = mergePersonal(set(10000000), set(20000000), set(30000000), { localNewer: false });
  assert.deepEqual([r2.data.settings.cash, r2.conflicts.length], [30000000, 1]);
  assert.match(r2.conflicts[0], /Tiền mặt/);
  // No base: non-zero cash beats default 0
  const r3 = mergePersonal(null, set(0), set(40000000), { localNewer: true });
  assert.deepEqual([r3.data.settings.cash, r3.conflicts.length], [40000000, 1]);
  // Fee edited on one device, cash edited on the other -> both kept
  const r4 = mergePersonal(set(0, 0.03, 0.13), set(0, 0.15, 0.25), set(60000000, 0.03, 0.13), { localNewer: true });
  assert.deepEqual([r4.data.settings.feePct, r4.data.settings.sellPct, r4.data.settings.cash, r4.conflicts.length], [0.15, 0.25, 60000000, 0]);
  // samePersonal sees cash difference, treats missing cash and 0 as equal
  assert.equal(samePersonal(set(0), data({ settings: { feePct: 0.03, sellPct: 0.13 } })), true);
  assert.equal(samePersonal(set(1000000), set(0)), false);
});
