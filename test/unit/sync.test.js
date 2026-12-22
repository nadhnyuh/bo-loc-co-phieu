import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGithub, createSyncer, SYNC_KEY, GIST_FILE, API, statusText } from '../../src/ui/sync.js';
import { savePreset, deletePreset, listPresets, readSyncData, exportPresets, PRESETS_KEY } from '../../src/ui/presets.js';
import { PRESETS } from '../../src/screener/model.js';

const TOKEN = 'ghp_SECRETtokenSECRETtokenSECRET0123456789';
const memStore = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); }, m }; };
const stateOf = (i = 0) => ({ base: { exchanges: ['HOSE'], minValueBn: 2 }, conditions: structuredClone(PRESETS[i].conditions) });
const names = (s) => listPresets(s).filter((p) => !p.builtIn).map((p) => p.name).sort();

// Fake api.github.com. `fault(req)` may return a status number (or 'throw') to fail a request.
function fakeGithub({ token = TOKEN, fault = () => null } = {}) {
  const gists = new Map(); // id -> { public, files: { name: { content } } }
  const calls = [];
  let n = 0;
  const reply = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body });
  const fetch = async (url, init = {}) => {
    const req = { method: init.method ?? 'GET', url: String(url), headers: init.headers ?? {}, body: init.body ? JSON.parse(init.body) : null };
    calls.push(req);
    const f = fault(req);
    if (f === 'throw') throw new Error(`socket hang up ${token}`);
    if (typeof f === 'number') return reply(f, { message: `bad ${token}` });
    if (!req.url.startsWith(`${API}/`)) return reply(500, {});
    if (req.headers.Authorization !== `Bearer ${token}`) return reply(401, { message: 'Bad credentials' });
    const path = req.url.slice(API.length);
    const id = path.split('?')[0].split('/')[2];
    if (req.method === 'GET' && path.startsWith('/gists?')) return reply(200, [...gists].reverse().map(([gid, g]) => ({ id: gid, public: g.public, files: Object.fromEntries(Object.keys(g.files).map((k) => [k, { filename: k }])) })));
    if (req.method === 'POST' && path === '/gists') { const gid = `g${++n}`; gists.set(gid, { public: req.body.public, files: structuredClone(req.body.files) }); return reply(201, { id: gid }); }
    if (!gists.has(id)) return reply(404, { message: 'Not Found' });
    if (req.method === 'GET') return reply(200, { id, files: structuredClone(gists.get(id).files) });
    if (req.method === 'PATCH') { const { files } = gists.get(id); for (const [k, f] of Object.entries(req.body.files)) { if (f) files[k] = structuredClone(f); else delete files[k]; } return reply(200, { id }); }
    return reply(405, {});
  };
  const fileOf = (id) => JSON.parse(gists.get(id).files[GIST_FILE].content);
  return { fetch, gists, calls, fileOf };
}
const syncerOf = (store, gh, extra = {}) => {
  const log = { status: [], changes: 0, timers: [] };
  const sy = createSyncer({
    store, fetch: gh.fetch, now: () => Date.now(), debounceMs: 5, visibleGapMs: 60000, retryMs: 5,
    onStatus: (s) => log.status.push(s), onChange: () => { log.changes++; }, ...extra,
  });
  return { sy, log };
};
const connected = (store) => { store.setItem(SYNC_KEY, JSON.stringify({ v: 1, token: TOKEN })); };

test('kết nối lần đầu: không có gist -> tạo gist BÍ MẬT với tệp bo-loc-presets.json chứa bộ lọc của máy', async () => {
  const s = memStore(); savePreset(s, 'A', stateOf());
  const gh = fakeGithub();
  const { sy } = syncerOf(s, gh);
  assert.deepEqual(await sy.connect(`  ${TOKEN}\n`), { ok: true });
  assert.equal(gh.gists.size, 1);
  const [[id, g]] = [...gh.gists];
  assert.equal(g.public, false);
  assert.deepEqual(Object.keys(g.files), [GIST_FILE]);
  const file = gh.fileOf(id);
  assert.equal(file.v, 1);
  assert.deepEqual(file.presets.map((p) => p.name), ['A']);
  assert.ok(file.presets[0].updatedAt > 0);
  assert.equal(JSON.parse(s.getItem(SYNC_KEY)).gistId, id);
  assert.equal(JSON.parse(s.getItem(SYNC_KEY)).token, TOKEN);
  assert.ok(gh.calls.every((c) => c.url.startsWith(`${API}/`) && !c.url.includes(TOKEN) && c.headers.Authorization === `Bearer ${TOKEN}`));
});

test('kết nối: tìm gist có sẵn (bỏ qua gist khác tệp) và gộp, không tạo gist mới', async () => {
  const gh = fakeGithub();
  gh.gists.set('khac', { public: false, files: { 'ghi-chu.txt': { content: 'x' } } });
  // một máy khác đã đẩy trước
  const other = memStore(); savePreset(other, 'Từ máy khác', stateOf(1));
  const s1 = syncerOf(other, gh);
  await s1.sy.connect(TOKEN);
  const before = gh.gists.size;
  const mine = memStore(); savePreset(mine, 'Của máy này', stateOf());
  const s2 = syncerOf(mine, gh);
  assert.deepEqual(await s2.sy.connect(TOKEN), { ok: true });
  assert.equal(gh.gists.size, before);
  assert.deepEqual(names(mine), ['Của máy này', 'Từ máy khác']);
  assert.equal(s2.log.changes, 1); // máy này nhận thêm bộ lọc -> giao diện vẽ lại
  const id = JSON.parse(mine.getItem(SYNC_KEY)).gistId;
  assert.deepEqual(gh.fileOf(id).presets.map((p) => p.name).sort(), ['Của máy này', 'Từ máy khác']);
  assert.ok(gh.calls.some((c) => c.method === 'PATCH'));
});

test('đẩy dùng PATCH; không đổi gì thì không gọi PATCH', async () => {
  const s = memStore(); connected(s);
  const gh = fakeGithub();
  const { sy } = syncerOf(s, gh);
  await sy.syncNow();
  const id = JSON.parse(s.getItem(SYNC_KEY)).gistId;
  const patches = () => gh.calls.filter((c) => c.method === 'PATCH');
  await sy.syncNow();
  assert.equal(patches().length, 0);
  savePreset(s, 'Mới', stateOf());
  await sy.syncNow();
  assert.equal(patches().length, 1);
  assert.equal(patches()[0].url, `${API}/gists/${id}`);
  assert.deepEqual(gh.fileOf(id).presets.map((p) => p.name), ['Mới']);
});

test('xoá ở một máy lan sang máy kia (bia mộ), cả hai hội tụ', async () => {
  const gh = fakeGithub();
  const a = memStore(); const b = memStore();
  savePreset(a, 'Chung', stateOf());
  const A = syncerOf(a, gh); const B = syncerOf(b, gh);
  await A.sy.connect(TOKEN); await B.sy.connect(TOKEN);
  assert.deepEqual(names(b), ['Chung']);
  deletePreset(b, listPresets(b).find((p) => !p.builtIn).id);
  await B.sy.syncNow();
  await A.sy.syncNow();
  assert.deepEqual(names(a), []);
  assert.equal(readSyncData(a).deleted.length, 1);
});

test('không đẩy danh sách rỗng khi chưa kéo thành công; lỗi mạng giữ nguyên bản trên máy', async () => {
  const gh0 = fakeGithub();
  const a = memStore(); savePreset(a, 'A', stateOf());
  await syncerOf(a, gh0).sy.connect(TOKEN);
  const id = JSON.parse(a.getItem(SYNC_KEY)).gistId;
  // máy mới trống, kéo hỏng (5xx) -> không được PATCH/POST gì cả
  const b = memStore(); connected(b); b.setItem(SYNC_KEY, JSON.stringify({ v: 1, token: TOKEN, gistId: id }));
  const down = fakeGithub({ fault: (r) => (r.method === 'GET' ? 503 : null) });
  down.gists = gh0.gists;
  const { sy, log } = syncerOf(b, down);
  await sy.syncNow();
  assert.deepEqual(down.calls.filter((c) => c.method !== 'GET'), []);
  assert.deepEqual(gh0.fileOf(id).presets.map((p) => p.name), ['A']);
  assert.equal(log.status.at(-1).kind, 'error');
  assert.equal(log.status.at(-1).message, 'Chưa đồng bộ được, sẽ thử lại.');
  sy.disconnect(); // stops the retry timer
});

for (const [status, code, message, halted] of [
  [401, 'auth', 'Token hết hạn hoặc thiếu quyền Gist.', true],
  [403, 'auth', 'Token hết hạn hoặc thiếu quyền Gist.', true],
  [404, 'gist_missing', 'Không thấy Gist đã lưu.', true],
  [500, 'network', 'Chưa đồng bộ được, sẽ thử lại.', false],
  [502, 'network', 'Chưa đồng bộ được, sẽ thử lại.', false],
  ['throw', 'network', 'Chưa đồng bộ được, sẽ thử lại.', false],
]) {
  test(`lỗi ${status}: thông báo đúng, không lộ token, ${halted ? 'dừng tự đồng bộ' : 'sẽ thử lại'}`, async () => {
    const s = memStore(); savePreset(s, 'Giữ', stateOf());
    s.setItem(SYNC_KEY, JSON.stringify({ v: 1, token: TOKEN, gistId: 'g1' }));
    const gh = fakeGithub({ fault: () => status });
    gh.gists.set('g1', { public: false, files: { [GIST_FILE]: { content: JSON.stringify({ v: 1, presets: [], deleted: [] }) } } });
    const { sy, log } = syncerOf(s, gh, { retryMs: 3600000 });
    const logged = [];
    const orig = console.log; const origE = console.error; const origW = console.warn;
    console.log = console.error = console.warn = (...a) => logged.push(a.join(' '));
    try { await sy.syncNow(); } finally { console.log = orig; console.error = origE; console.warn = origW; }
    const st = log.status.at(-1);
    assert.deepEqual([st.kind, st.code, st.message, st.text], ['error', code, message, message]);
    assert.equal(sy.isHalted(), halted);
    assert.deepEqual(names(s), ['Giữ']);
    assert.ok(!JSON.stringify(log.status).includes(TOKEN) && logged.length === 0);
    if (halted) { sy.schedule(); assert.equal(gh.calls.length, 1, 'đã dừng: schedule() không gọi mạng'); }
    sy.disconnect();
  });
}

test('token sai khi kết nối: báo lỗi, token không được giữ lại', async () => {
  const s = memStore();
  const gh = fakeGithub();
  const { sy } = syncerOf(s, gh);
  const r = await sy.connect('ghp_sai_token_sai');
  assert.deepEqual(r, { ok: false, code: 'auth', message: 'Token hết hạn hoặc thiếu quyền Gist.' });
  assert.equal(s.getItem(SYNC_KEY), null);
  assert.equal(sy.isConnected(), false);
  assert.deepEqual(await sy.connect('   '), { ok: false, code: 'empty', message: 'Dán token vào ô trước.' });
});

test('gist đã mất (404): "Tạo mới" tạo gist khác và đẩy bộ lọc của máy', async () => {
  const s = memStore(); savePreset(s, 'A', stateOf());
  s.setItem(SYNC_KEY, JSON.stringify({ v: 1, token: TOKEN, gistId: 'da-xoa' }));
  const gh = fakeGithub();
  const { sy } = syncerOf(s, gh);
  await sy.syncNow();
  assert.equal(sy.status.code, 'gist_missing');
  await sy.syncNow({ forceCreate: true });
  assert.equal(sy.status.kind, 'ok');
  assert.equal(gh.gists.size, 1);
  assert.deepEqual(gh.fileOf([...gh.gists.keys()][0]).presets.map((p) => p.name), ['A']);
});

test('gist đã mất (404): "Tìm lại" gặp gist khác có tệp thì dùng lại', async () => {
  const gh = fakeGithub();
  const other = memStore(); savePreset(other, 'Còn đó', stateOf());
  await syncerOf(other, gh).sy.connect(TOKEN);
  const s = memStore();
  s.setItem(SYNC_KEY, JSON.stringify({ v: 1, token: TOKEN, gistId: 'da-xoa' }));
  const { sy } = syncerOf(s, gh);
  await sy.syncNow();
  assert.equal(sy.status.code, 'gist_missing');
  await sy.findAgain();
  assert.deepEqual(names(s), ['Còn đó']);
  assert.equal(gh.gists.size, 1);
});

test('tệp trên gist hỏng: không ghi đè, báo lỗi', async () => {
  const s = memStore(); savePreset(s, 'A', stateOf());
  s.setItem(SYNC_KEY, JSON.stringify({ v: 1, token: TOKEN, gistId: 'g1' }));
  const gh = fakeGithub();
  gh.gists.set('g1', { public: false, files: { [GIST_FILE]: { content: '{không phải json' } } });
  const { sy } = syncerOf(s, gh);
  await sy.syncNow();
  assert.equal(sy.status.code, 'bad_file');
  assert.equal(gh.gists.get('g1').files[GIST_FILE].content, '{không phải json');
  assert.deepEqual(gh.calls.filter((c) => c.method !== 'GET'), []);
});

test('token không vào tệp xuất, không vào gist, không vào URL', async () => {
  const s = memStore(); savePreset(s, 'A', stateOf());
  const gh = fakeGithub();
  await syncerOf(s, gh).sy.connect(TOKEN);
  assert.ok(!exportPresets(s).includes(TOKEN));
  assert.ok(!s.getItem(PRESETS_KEY).includes(TOKEN));
  assert.ok(![...gh.gists.values()].some((g) => JSON.stringify(g).includes(TOKEN)));
  assert.ok(gh.calls.every((c) => !c.url.includes(TOKEN) && !JSON.stringify(c.body).includes(TOKEN)));
});

test('Ngắt đồng bộ xoá token và id gist khỏi máy, giữ bộ lọc', async () => {
  const s = memStore(); savePreset(s, 'A', stateOf());
  const { sy } = syncerOf(s, fakeGithub());
  await sy.connect(TOKEN);
  sy.disconnect();
  assert.equal(s.getItem(SYNC_KEY), null);
  assert.equal(sy.isConnected(), false);
  assert.equal(sy.status.kind, 'off');
  assert.deepEqual(names(s), ['A']);
});

test('schedule gom nhiều thay đổi thành một vòng; onVisible tối đa 1 lần mỗi 60 giây', async () => {
  const s = memStore(); connected(s);
  const gh = fakeGithub();
  let t = 1_000_000;
  const timers = [];
  const { sy } = syncerOf(s, gh, { now: () => t, setTimer: (fn) => { timers.push(fn); return timers.length; }, clearTimer: (id) => { timers[id - 1] = null; } });
  await sy.syncNow();
  const gets = () => gh.calls.length;
  const base = gets();
  savePreset(s, 'A', stateOf()); sy.schedule();
  savePreset(s, 'B', stateOf()); sy.schedule();
  savePreset(s, 'C', stateOf()); sy.schedule();
  assert.equal(timers.filter(Boolean).length, 1);
  timers.find(Boolean)(); await sy.syncNow();
  const id = JSON.parse(s.getItem(SYNC_KEY)).gistId;
  assert.deepEqual(gh.fileOf(id).presets.map((p) => p.name).sort(), ['A', 'B', 'C']);
  const afterPush = gets();
  assert.ok(afterPush > base);
  t += 10_000; sy.onVisible();
  assert.equal(gets(), afterPush, 'chưa đủ 60 giây');
  t += 60_000; sy.onVisible();
  await sy.syncNow(); // chờ vòng đang chạy
  assert.ok(gets() > afterPush);
});

test('statusText', () => {
  assert.equal(statusText({ kind: 'syncing' }), 'Đang đồng bộ…');
  assert.match(statusText({ kind: 'ok', at: new Date(2026, 11, 21, 9, 5).getTime() }), /^Đã đồng bộ lúc 09:05$/);
  assert.equal(statusText({ kind: 'off' }), '');
});

test('createGithub: findGist phân trang và tìm đúng tệp', async () => {
  let page = 0;
  const f = async (url) => {
    page++;
    const items = page === 1 ? Array.from({ length: 100 }, (_, i) => ({ id: `x${i}`, files: { 'a.txt': {} } })) : [{ id: 'dung', files: { [GIST_FILE]: {} } }];
    return { ok: true, status: 200, json: async () => items };
  };
  assert.equal(await createGithub({ fetch: f, token: TOKEN }).findGist(), 'dung');
  assert.equal(page, 2);
});
