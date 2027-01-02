// Browser e2e with fake data: scanner-built encrypted package -> static server -> real Chromium -> real WebCrypto.
// Run: npm run e2e. Needs Playwright with a Chromium already installed; adds no dependencies.
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, normalize, extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { makeFixture, PASSPHRASE, JOURNAL_PE } from './make-fixture.mjs';
import { saveJournal } from '../../scanner/journal.mjs';
import { deriveKey } from '../../src/shared/crypto.js';
import { screen } from '../../src/screener/evaluate.js';
import { PRESETS, DEFAULT_BASE } from '../../src/screener/model.js';
import { fmtNum, fmtPct, fmtDate } from '../../src/shared/format.js';
import { foreignRows, industryNames } from '../../src/ui/view.js';
import { quotesOf } from '../../src/dash/stats.js';
import { sectorRows } from '../../src/dash/sector.js';
import { marketPe, breadthMa } from '../../src/dash/market.js';
import { scoreTicker } from '../../src/dash/score.js';
import { filterByScore, normScoreFilter, createScorer } from '../../src/dash/score-filter.js';
import { summarize, positionSize, settleDay } from '../../src/dash/portfolio.js';
import { cleanPersonal, emptyPersonal } from '../../src/ui/personal.js';
import { nearMiss, passingSets } from '../../src/screener/near.js';
import { shownBuiltins, listPresets } from '../../src/ui/presets.js';
import { HORIZONS, sessionList, sessionView, journalStats, newSince } from '../../src/dash/journal.js';

const { chromium } = createRequire(import.meta.url)('playwright');
const ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json', '.css': 'text/css', '.woff2': 'font/woff2', '.png': 'image/png' };
const ROTATED_PASS = 'e2e-rotated-pass-456'; // fake, test-only
const LOOPBACK = ['127.0.0.1', 'localhost'];
const rowsSel = '#tbl tbody tr[data-t]';
const tickers = (page) => page.$$eval(rowsSel, (trs) => trs.map((tr) => tr.dataset.t).sort());
const sortedTickers = (res) => res.rows.map((r) => r.t).sort();
const preset = (page, name) => page.getByRole('button', { name, exact: true });
const presetOf = (id) => PRESETS.find((p) => p.id === id);


// Adds a condition through the folder tree, opening only the folders above it.
async function addCond(page, value) {
  if (await page.locator('#add-tree').isHidden()) await page.locator('#btn-add').click();
  const leaf = page.locator(`#add-tree [data-add="${value}"]`);
  const folders = page.locator('#add-tree details', { has: page.locator(`[data-add="${value}"]`) });
  for (let i = 0; i < await folders.count(); i++) {
    if (!(await folders.nth(i).evaluate((d) => d.open))) await folders.nth(i).locator(':scope > summary').click();
  }
  await leaf.click();
}

// Fake api.github.com for the sync scenario: secret gists in memory, bearer token checked, CORS answered like the real one.
const GH_TOKEN = 'ghp_e2eFakeTokenNotReal0123456789'; // fake, test-only
function fakeGithub() {
  const gists = new Map(); const seen = []; let n = 0;
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization,content-type,accept', 'access-control-allow-methods': 'GET,POST,PATCH,OPTIONS' };
  const json = (route, status, body) => route.fulfill({ status, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const handler = async (route) => {
    const req = route.request();
    const u = new URL(req.url());
    seen.push({ method: req.method(), url: req.url(), auth: req.headers().authorization ?? null, body: req.postData() ?? '' });
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    if (req.headers().authorization !== `Bearer ${GH_TOKEN}`) return json(route, 401, { message: 'Bad credentials' });
    const id = u.pathname.split('/')[2];
    if (req.method() === 'GET' && u.pathname === '/gists') return json(route, 200, [...gists].map(([gid, g]) => ({ id: gid, public: g.public, files: Object.fromEntries(Object.keys(g.files).map((k) => [k, {}])) })));
    if (req.method() === 'POST' && u.pathname === '/gists') {
      const b = JSON.parse(req.postData()); const gid = `fake${++n}`;
      gists.set(gid, { public: b.public, files: b.files });
      return json(route, 201, { id: gid });
    }
    if (!gists.has(id)) return json(route, 404, { message: 'Not Found' });
    if (req.method() === 'GET') return json(route, 200, { id, files: gists.get(id).files });
    if (req.method() === 'PATCH') { const { files } = gists.get(id); for (const [k, f] of Object.entries(JSON.parse(req.postData()).files)) { if (f) files[k] = f; else delete files[k]; } return json(route, 200, { id }); }
    return json(route, 405, {});
  };
  const file = () => { const g = [...gists.values()][0]; return g ? JSON.parse(g.files['bo-loc-presets.json'].content) : null; };
  return { handler, gists, seen, file };
}

let tmp = null; let server = null; let browser = null; let ok = 0; let total = 0;
try {
  tmp = await mkdtemp(join(tmpdir(), 'bo-loc-e2e-'));
  let dataDir = join(tmp, 'data'); // the server reads this; scenario 10 swaps it
  const fx = await makeFixture(dataDir);
  const hits = []; // every request path the server saw

  server = createServer(async (req, res) => {
    let path;
    try { path = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { res.writeHead(400).end(); return; }
    hits.push(path);
    const [base, rel] = path.startsWith('/__data/') ? [dataDir, path.slice(8)] : [ROOT, path === '/' ? 'index.html' : path.slice(1)];
    const file = normalize(join(base, rel));
    if (file !== base && !file.startsWith(base + sep)) { res.writeHead(403).end(); return; }
    try {
      const body = await readFile(file);
      res.writeHead(200, { 'content-type': MIME[extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }).end(body);
    } catch { res.writeHead(404).end(); }
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const url = `${origin}/index.html?data=${encodeURIComponent(`${origin}/__data/`)}`;
  const wmHits = () => hits.filter((p) => p.endsWith('/wm.bin')).length;

  browser = await chromium.launch();

  // Every scenario watches page errors, console errors, failed requests and any request leaving loopback.
  // `allow` lists the problems a scenario expects on purpose (regexes over the recorded text).
  // `folds: true` opens the foldable blocks, so a scenario can reach every control without unfolding first.
  async function newPage({ allow = [], folds = true, hash = '', init = null, ...opts } = {}) {
    const ctx = await browser.newContext({ acceptDownloads: true, ...opts });
    if (folds) await ctx.addInitScript(() => { localStorage.setItem('tcbs-screener:folds', '{"filter-box":true,"tools-box":true}');
      // On a phone the filter always starts folded, whatever was remembered.
      addEventListener('DOMContentLoaded', () => { const box = document.getElementById('filter-box'); if (box) box.open = true; });
    });
    if (init) await ctx.addInitScript(init);
    const issues = []; const external = [];
    await ctx.route((u) => !LOOPBACK.includes(u.hostname), (route) => { external.push(route.request().url()); route.abort(); });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => issues.push(`pageerror: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') issues.push(`console.error: ${m.text()}`); });
    page.on('requestfailed', (r) => issues.push(`requestfailed: ${r.url()} ${r.failure()?.errorText}`));
    await page.goto(url + hash);
    const done = async () => {
      const bad = issues.filter((i) => !allow.some((re) => re.test(i)));
      await ctx.close();
      assert.deepEqual(external, [], 'requests left loopback');
      assert.deepEqual(bad, [], 'unexpected page errors / failed requests');
    };
    return { ctx, page, done };
  }
  async function unlock(page, pass = PASSPHRASE) {
    await page.locator('#pass').fill(pass);
    await page.locator('#btn-unlock').click();
  }
  const rowsRendered = (page) => page.waitForFunction((s) => document.querySelectorAll(s).length > 0, rowsSel);
  async function unlockOk(page, pass) {
    await unlock(page, pass);
    await page.locator('#lock').waitFor({ state: 'hidden' });
    await rowsRendered(page);
    await page.waitForFunction(() => !document.querySelector('#btn-reload').disabled);
  }
  const idbRecord = (page, key) => page.evaluate((k) => new Promise((resolveP, reject) => {
    const req = indexedDB.open('bo-loc-co-phieu', 1);
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const r = req.result.transaction('kv', 'readonly').objectStore('kv').get(k);
      r.onsuccess = () => resolveP(r.result === undefined ? null : typeof r.result);
      r.onerror = () => reject(r.error);
    };
  }), key);
  const settled = (page) => page.waitForFunction(() => !document.querySelector('#btn-reload').disabled);

  const vi = async (fn, ms = 15000) => { const end = Date.now() + ms; while (Date.now() < end) { if (fn()) return; await new Promise((r) => setTimeout(r, 50)); } assert.fail(`condition not met: ${fn}`); };

  const scenarios = [
    ['Node-encrypted package opens in real WebCrypto and the table matches Node', async () => {
      const { page, done } = await newPage();
      await page.locator('#lock').waitFor({ state: 'visible' });
      await unlockOk(page);
      assert.match(await page.locator('#freshness').textContent(), /Dữ liệu phiên/);
      // The page opens with the first preset on the default base; the same screen in Node must agree.
      const node = sortedTickers(screen(fx.dataset, PRESETS[0].conditions, DEFAULT_BASE));
      assert.deepEqual(await tickers(page), node);
      assert.equal(await page.locator('#count').textContent(), `${node.length} mã`);
      await done();
    }],

    ['foreign net block sits under VN-Index, collapsed, rows equal Node foreignRows', async () => {
      const { page, done } = await newPage();
      await unlockOk(page);
      const box = page.locator('#foreign');
      assert.equal(await box.isVisible(), true);
      assert.equal(await page.locator('#foreign details').evaluate((d) => d.open), false);
      assert.equal(await page.evaluate(() => document.querySelector('#market').nextElementSibling.id), 'foreign');
      await page.locator('#foreign summary').click();
      assert.match(await page.locator('#foreign summary').textContent(), /^Khối ngoại mua\/bán ròng \(tỉ đồng\) · \d{2}\/\d{2}\/\d{4}$/);
      const names = industryNames(fx.dataset.stocks);
      const f = (n) => (n === null ? '—' : `${n < 0 ? '−' : '+'}${fmtNum(Math.abs(n), 1)}`);
      const table = async () => page.locator('#foreign tbody tr').evaluateAll((trs) => trs.map((tr) => [...tr.children].map((td) => td.textContent)));
      assert.equal(await page.locator('#foreign-n').inputValue(), '20');
      let want = foreignRows(fx.dataset.market.foreign, names, 20);
      assert.ok(want.length >= 5);
      assert.equal(await page.locator('#foreign thead th').nth(1).textContent(), 'Ròng 20 phiên');
      assert.equal(await page.locator('#foreign thead th').count(), 2);
      let got = await table();
      assert.deepEqual(got, want.map((r) => [r.label, f(r.sum)]));
      assert.deepEqual(got.slice(0, 3).map((r) => r[0]), ['HOSE', 'HNX', 'UPCOM']);
      assert.ok(got.some((r) => r[0] === 'Ngân hàng') && got.some((r) => r[0] === 'Công nghệ Thông tin'));
      assert.equal(await page.locator('#foreign tbody tr').first().locator('td').nth(1).getAttribute('class'), 'good');
      assert.equal(await page.locator('#foreign tbody tr').nth(1).locator('td').nth(1).getAttribute('class'), 'bad');
      // change n: re-rendered, details stays open, out-of-range is clamped, choice is remembered
      await page.locator('#foreign-n').fill('5');
      await page.locator('#foreign-n').dispatchEvent('change');
      assert.equal(await page.locator('#foreign thead th').nth(1).textContent(), 'Ròng 5 phiên');
      want = foreignRows(fx.dataset.market.foreign, names, 5);
      assert.deepEqual(await table(), want.map((r) => [r.label, f(r.sum)]));
      assert.equal(await page.locator('#foreign details').evaluate((d) => d.open), true);
      await page.locator('#foreign-n').fill('999');
      await page.locator('#foreign-n').dispatchEvent('change');
      assert.equal(await page.locator('#foreign-n').inputValue(), '120');
      assert.equal(await page.locator('#foreign thead th').nth(1).textContent(), 'Ròng 120 phiên');
      assert.equal(await page.evaluate(() => localStorage.getItem('tcbs-screener:foreign-n')), '120');
      await done();
    }],
    ['wrong passphrase errors, right one shows rows, reload does not ask again', async () => {
      const { page, done } = await newPage();
      await unlock(page, 'sai-mat-khau-123');
      await page.locator('#lock-err').waitFor({ state: 'visible' });
      assert.match(await page.locator('#lock-err').textContent(), /Sai mật khẩu/);
      assert.equal(await page.locator('#lock').isHidden(), false);
      assert.equal((await tickers(page)).length, 0);
      await unlockOk(page);
      await page.reload();
      await rowsRendered(page);
      assert.equal(await page.locator('#lock').isHidden(), true);
      await done();
    }],

    ['Breakout T+ applies its base and gives exactly the constructed set, equal to Node screen()', async () => {
      const { page, done } = await newPage();
      await unlockOk(page);
      await preset(page, 'Breakout T+').click();
      const p = presetOf('breakoutT');
      // The preset's own base must reach the controls: exchanges exactly HOSE+HNX, min value 5.
      const checked = await page.$$eval('[data-ex]', (cbs) => cbs.filter((c) => c.checked).map((c) => c.dataset.ex).sort());
      assert.deepEqual(checked, [...p.base.exchanges].sort());
      assert.equal(await page.locator('#min-value').inputValue(), String(p.base.minValueBn).replace('.', ','));
      const node = sortedTickers(screen(fx.dataset, p.conditions, p.base));
      assert.deepEqual(fx.expected, ['AAA', 'BBB']);
      assert.deepEqual(node, fx.expected, 'Node result differs from the constructed expectation');
      assert.deepEqual(await tickers(page), fx.expected, 'browser result differs from the constructed expectation');
      assert.equal(await page.locator('#count').textContent(), `${fx.expected.length} mã`);
      await done();
    }],

    ['wm.bin is fetched only once a weekly condition is added, and its data reaches screen()', async () => {
      const { page, done } = await newPage();
      await unlockOk(page);
      await preset(page, 'Breakout T+').click();
      await rowsRendered(page);
      assert.equal(wmHits(), 0, 'wm.bin requested before any weekly/monthly condition');
      const before = await tickers(page);
      await addCond(page, 'priceMa');
      await page.locator('.cond[data-type="priceMa"]').last().locator('select[data-key="unit"]').selectOption('W');
      await page.waitForFunction(() => document.querySelector('#count').textContent === '1 mã');
      await page.waitForFunction(() => !document.querySelector('#btn-reload').disabled);
      assert.equal(wmHits(), 1, 'wm.bin should be requested exactly once after the weekly condition');
      const p = presetOf('breakoutT');
      const weekly = { id: 'w1', on: true, type: 'priceMa', op: 'above', n: 50, unit: 'W', k: 3 };
      const node = sortedTickers(screen(fx.datasetWM, [...p.conditions, weekly], p.base));
      const rows = await tickers(page);
      assert.deepEqual(rows, node, 'page rows differ from Node screen() with weekly data attached');
      assert.ok(rows.length > 0, 'result must not be empty');
      assert.notDeepEqual(rows, before, 'weekly condition changed nothing: wm data is not proven to reach screen()');
      assert.doesNotMatch(await page.locator('#notes').textContent(), /chưa có dữ liệu/);
      await done();
    }],

    ['save filter, export, delete, import back: same base, conditions and rows', async () => {
      const { page, done } = await newPage();
      await unlockOk(page);
      await preset(page, 'Breakout T+').click();
      const rowsBefore = await tickers(page);
      assert.deepEqual(rowsBefore, fx.expected);
      // While a filter is open #btn-save is hidden (spec 4.4): drop `open` and reload so the same filter is on screen with none open.
      assert.equal(await page.locator('#btn-save').isHidden(), true);
      await page.evaluate(() => { const o = JSON.parse(localStorage.getItem('tcbs-screener:v1')); delete o.open; localStorage.setItem('tcbs-screener:v1', JSON.stringify(o)); });
      await page.reload();
      await rowsRendered(page);
      await settled(page);
      assert.deepEqual(await tickers(page), rowsBefore);
      page.once('dialog', (d) => d.accept('Bo loc thu nghiem'));
      await page.locator('#btn-save').click();
      await page.waitForFunction(() => document.querySelector('#btn-save').hidden); // the saved filter is now open (clean)
      assert.match(await page.locator('#open-bar .open-name').textContent(), /^Bộ lọc: Bo loc thu nghiem$/);
      const mine = page.locator('#userpresets .userpreset');
      await mine.first().waitFor();
      assert.equal(await mine.count(), 1);
      assert.match(await mine.first().textContent(), /Bo loc thu nghiem/);

      const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#btn-export').click()]);
      const file = join(tmp, 'export.json');
      await download.saveAs(file);
      const exported = JSON.parse(await readFile(file, 'utf8'));
      assert.equal(exported.presets.length, 1);
      assert.equal(exported.presets[0].name, 'Bo loc thu nghiem');
      const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('bo-loc:presets:v1')).presets[0]);

      page.once('dialog', (d) => d.accept());
      await page.getByRole('button', { name: 'Xoá Bo loc thu nghiem' }).click();
      await page.waitForFunction(() => document.querySelectorAll('#userpresets .userpreset').length === 0);
      await preset(page, 'Xu hướng mạnh').click(); // rows move away, so re-applying the import has to bring them back
      assert.notDeepEqual(await tickers(page), rowsBefore);

      await page.locator('#import-file').setInputFiles(file);
      await page.waitForFunction(() => document.querySelectorAll('#userpresets .userpreset').length === 1);
      assert.match(await page.locator('#preset-msg').textContent(), /Đã nhập 1 bộ lọc/);
      const imported = await page.evaluate(() => JSON.parse(localStorage.getItem('bo-loc:presets:v1')).presets[0]);
      assert.deepEqual(imported.base, saved.base);
      assert.deepEqual(imported.conditions, saved.conditions);
      assert.deepEqual(imported.base, presetOf('breakoutT').base);
      await mine.first().locator('button').first().click();
      assert.deepEqual(await tickers(page), rowsBefore);
      await done();
    }],

    ['edit a saved filter: chưa lưu, hoàn tác, cập nhật, lưu mới', async () => {
      const { page, done } = await newPage();
      await unlockOk(page);
      const bar = page.locator('#open-bar .open-name');
      const btn = (n) => page.getByRole('button', { name: n, exact: true });
      await preset(page, 'Breakout T+').click();
      assert.equal(await bar.textContent(), 'Bộ lọc: Breakout T+ (có sẵn)');
      const rows0 = await tickers(page);
      const toggle = () => page.locator('#conds .cond input[type=checkbox]').first().click();
      await toggle();
      assert.match(await bar.textContent(), /Breakout T\+ \(có sẵn\) • chưa lưu/);
      assert.equal(await btn('Cập nhật bộ lọc này').count(), 1);
      await toggle(); // edit back: clean again
      assert.equal(await bar.textContent(), 'Bộ lọc: Breakout T+ (có sẵn)');
      await toggle();
      await btn('Hoàn tác').click();
      assert.equal(await bar.textContent(), 'Bộ lọc: Breakout T+ (có sẵn)');
      assert.deepEqual(await tickers(page), rows0);
      // Save as new from a built-in, then edit it and update.
      await toggle();
      page.once('dialog', (d) => d.accept('Sua duoc'));
      await btn('Lưu thành bộ lọc mới').click();
      await page.waitForFunction(() => document.querySelector('#open-bar .open-name')?.textContent === 'Bộ lọc: Sua duoc');
      await toggle();
      assert.match(await bar.textContent(), /Sua duoc • chưa lưu/);
      await page.reload();
      await rowsRendered(page);
      await settled(page);
      assert.match(await bar.textContent(), /Sua duoc • chưa lưu/); // survives reload
      let msg = '';
      page.once('dialog', (d) => { msg = d.message(); d.accept(); });
      await btn('Cập nhật bộ lọc này').click();
      await page.waitForFunction(() => document.querySelector('#open-bar .open-name')?.textContent === 'Bộ lọc: Sua duoc');
      assert.equal(msg, 'Ghi đè bộ lọc «Sua duoc»?');
      const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('bo-loc:presets:v1')).presets[0].conditions[0].on);
      assert.equal(saved, true, 'update must store the re-enabled condition, not leave the old value');
      // Deleting the open filter closes the bar and shows #btn-save again.
      page.once('dialog', (d) => d.accept());
      await page.getByRole('button', { name: 'Xoá Sua duoc' }).click();
      await page.waitForFunction(() => document.querySelector('#open-bar').hidden);
      assert.equal(await page.locator('#btn-save').isVisible(), true);
      await done();
    }],

    ['sua bo loc da luu: chưa lưu, hoàn tác, cập nhật (confirm), giữ sau reload; GTGD NaN khoá nút', async () => {
      const { page, done } = await newPage();
      await unlockOk(page);
      const bar = page.locator('#open-bar');
      const btn = (n) => page.getByRole('button', { name: n, exact: true });
      const toggle = () => page.locator('#conds .cond input[type=checkbox]').first().click();
      page.once('dialog', (d) => d.accept('Thử sửa'));
      await page.locator('#btn-save').click();
      await page.waitForFunction(() => document.querySelector('#open-bar .open-name')?.textContent === 'Bộ lọc: Thử sửa');
      assert.doesNotMatch(await bar.textContent(), /chưa lưu/);
      await toggle();
      assert.match(await bar.textContent(), /Thử sửa • chưa lưu/);
      await btn('Hoàn tác').click();
      assert.doesNotMatch(await bar.textContent(), /chưa lưu/);
      await toggle();
      // Half-typed GTGD (NaN): still dirty, no error, both save buttons disabled.
      await page.locator('#min-value').fill('abc');
      await page.waitForFunction(() => document.querySelector('#btn-update')?.disabled === true); // input is debounced
      assert.match(await bar.textContent(), /chưa lưu/);
      assert.equal(await btn('Cập nhật bộ lọc này').isDisabled(), true);
      assert.equal(await btn('Lưu thành bộ lọc mới').isDisabled(), true);
      await page.locator('#min-value').fill(String(DEFAULT_BASE.minValueBn));
      await page.waitForFunction(() => document.querySelector('#btn-update')?.disabled === false);
      assert.equal(await btn('Cập nhật bộ lọc này').isDisabled(), false);
      let msg = '';
      page.once('dialog', (d) => { msg = d.message(); d.accept(); });
      await btn('Cập nhật bộ lọc này').click();
      await page.waitForFunction(() => document.querySelector('#open-bar .open-name')?.textContent === 'Bộ lọc: Thử sửa');
      assert.equal(msg, 'Ghi đè bộ lọc «Thử sửa»?');
      await page.reload();
      await rowsRendered(page);
      await settled(page);
      assert.equal(await bar.locator('.open-name').textContent(), 'Bộ lọc: Thử sửa');
      await done();
    }],

    ['sua bo co san: cap nhat, giu sau reload va khi mo lai, khoi phuc ban goc', async () => {
      const { page, done } = await newPage();
      await unlockOk(page);
      const bar = page.locator('#open-bar');
      const name = 'Breakout T+';
      const first = page.locator('#conds .cond input[type=checkbox]').first();
      const barIs = (t) => page.waitForFunction((x) => document.querySelector('#open-bar .open-name')?.textContent === x, t);
      await preset(page, name).click();
      const rows0 = await tickers(page);
      await page.locator('#min-value').fill('1');
      await page.waitForFunction(() => document.querySelector('#btn-update')?.disabled === false);
      const rows1 = await tickers(page);
      assert.notDeepEqual(rows1, rows0, 'the edit must change the result, or the scenario proves nothing');
      page.once('dialog', (d) => d.dismiss()); // cancel writes nothing
      await page.locator('#btn-update').click();
      assert.equal(await page.evaluate(() => localStorage.getItem('bo-loc:presets:v1')), null);
      page.once('dialog', (d) => d.accept());
      await page.locator('#btn-update').click();
      await barIs(`Bộ lọc: ${name} (có sẵn, đã sửa)`);
      assert.equal(await page.locator('#preset-msg').isHidden(), true, 'nothing more to say after an update');
      await page.reload();
      await rowsRendered(page); await settled(page);
      await preset(page, 'Xu hướng mạnh').click();
      await page.locator('#presets .edited').click(); // reopening gives the edited version
      assert.deepEqual(await tickers(page), rows1);
      assert.equal(await page.locator('#presets .btn').count(), PRESETS.length - 3, 'three built-in sets have no button of their own');
      page.once('dialog', (d) => d.accept());
      await page.locator('#btn-restore').click();
      await barIs(`Bộ lọc: ${name} (có sẵn)`);
      assert.deepEqual(await tickers(page), rows0);
      assert.equal(await page.locator('#presets .edited').count(), 0);
      assert.equal(await first.isChecked(), true);
      assert.match(await bar.textContent(), /có sẵn/);
      // a built-in can be renamed: same stocks, new name, still there after a reload, and it can go back
      page.once('dialog', (d) => d.accept('Tên của tôi'));
      await page.locator('#btn-rename').click();
      await barIs('Bộ lọc: Tên của tôi (có sẵn, đã đổi tên)');
      assert.deepEqual(await tickers(page), rows0);
      await page.reload();
      await rowsRendered(page); await settled(page);
      await preset(page, 'Tên của tôi').click();
      assert.deepEqual(await tickers(page), rows0);
      page.once('dialog', (d) => d.accept());
      await page.locator('#btn-restore').click();
      await barIs(`Bộ lọc: ${name} (có sẵn)`);
      await page.locator('#presets .btn', { hasText: 'Khối ngoại gom' }).click();
      await page.locator('.preset-note summary').click();
      assert.match(await page.locator('.preset-note p').textContent(), /Chưa kiểm chứng/);
      await done();
    }],

    ['Breakout T+: "Chặt hơn" đổi sang bộ chặt và ngược lại, hỏi trước khi bỏ thay đổi; bộ ẩn không có nút', async () => {
      const { page, done } = await newPage();
      await unlockOk(page);
      const bar = page.locator('#open-bar .open-name');
      const strict = page.locator('#strict');
      const ids = () => page.locator('#presets [data-preset]').evaluateAll((l) => l.map((b) => b.dataset.preset));
      const conds = () => page.locator('#conds .cond').count();
      const pressed = () => page.locator('#presets [aria-pressed="true"]').evaluateAll((l) => l.map((b) => b.dataset.preset));
      for (const id of ['cross50', 'rsiOversold', 'breakoutTA']) assert.ok(!(await ids()).includes(id), id);
      assert.equal(await strict.count(), 0, 'only for the Breakout pair');
      await preset(page, 'Breakout T+').click();
      assert.equal(await strict.isChecked(), false);
      assert.equal(await conds(), presetOf('breakoutT').conditions.length);
      await strict.click();
      assert.equal(await bar.textContent(), 'Bộ lọc: Breakout T+ A+ (có sẵn)');
      assert.equal(await strict.isChecked(), true);
      assert.equal(await conds(), presetOf('breakoutTA').conditions.length);
      assert.deepEqual(await pressed(), ['breakoutT']);
      await page.reload(); // the strict set may match no fixture stock, so wait for the data and not for rows
      await strict.waitFor(); await settled(page);
      assert.equal(await strict.isChecked(), true, 'still the strict one after a reload');
      assert.deepEqual(await pressed(), ['breakoutT']);
      // unsaved edits: refusing keeps them, accepting drops them
      await page.locator('#conds .cond input[type=checkbox]').first().click();
      page.once('dialog', (d) => d.dismiss());
      await strict.click();
      assert.equal(await strict.isChecked(), true);
      assert.match(await bar.textContent(), /A\+ \(có sẵn\) • chưa lưu/);
      page.once('dialog', (d) => d.accept());
      await strict.click();
      assert.equal(await bar.textContent(), 'Bộ lọc: Breakout T+ (có sẵn)');
      assert.equal(await strict.isChecked(), false);
      // edited, the strict set is the user's own and gets its button
      await strict.click();
      await page.locator('#conds .cond input[type=checkbox]').first().click();
      page.once('dialog', (d) => d.accept());
      await page.locator('#btn-update').click();
      assert.ok((await ids()).includes('breakoutTA'));
      assert.deepEqual(await pressed(), ['breakoutTA']);
      await done();
    }],

    ['luu bo co san thanh bo moi: goi y ten (2) luu duoc; go trung ten thi hoi lai', async () => {
      const { page, done } = await newPage();
      await unlockOk(page);
      const bar = page.locator('#open-bar');
      await preset(page, 'Xu hướng mạnh').click();
      await page.locator('#conds .cond input[type=checkbox]').first().click();
      let suggested = '';
      page.once('dialog', (d) => { suggested = d.defaultValue(); d.accept(suggested); }); // OK on the pre-filled name
      await page.getByRole('button', { name: 'Lưu thành bộ lọc mới', exact: true }).click();
      await page.waitForFunction(() => /\(2\)$/.test(document.querySelector('#open-bar .open-name')?.textContent));
      assert.match(suggested, /^.*Xu hướng mạnh.* \(2\)$/);
      assert.equal(await bar.locator('.open-name').textContent(), `Bộ lọc: ${suggested}`);
      // Typing a taken name re-prompts with the reason instead of silently doing nothing.
      await page.locator('#conds .cond input[type=checkbox]').first().click();
      const msgs = [];
      page.on('dialog', async (d) => {
        msgs.push(d.message());
        await d.accept(msgs.length === 1 ? suggested : 'Bộ thứ ba');
      });
      await page.getByRole('button', { name: 'Lưu thành bộ lọc mới', exact: true }).click();
      await page.waitForFunction(() => document.querySelector('#open-bar .open-name')?.textContent === 'Bộ lọc: Bộ thứ ba');
      assert.equal(msgs.length, 2);
      assert.match(msgs[1], /trùng tên/);
      await done();
    }],

    ['loc nganh: chỉ ngành đã chọn + mã chưa rõ ngành, khớp Node; bỏ tích trả lại đủ', async () => {
      const { page, done } = await newPage();
      await unlockOk(page);
      const all = await tickers(page);
      await page.locator('#ind-pick summary').click();
      await page.locator('#ind-list [data-ind="9500"]').check();
      const node = sortedTickers(screen(fx.dataset, PRESETS[0].conditions, { ...DEFAULT_BASE, industries: ['9500'] }));
      await page.waitForFunction((n) => document.querySelectorAll('#tbl tbody tr[data-t]').length === n, node.length);
      const rows = await tickers(page);
      assert.deepEqual(rows, node);
      assert.notDeepEqual(rows, all, 'industry filter changed nothing');
      assert.ok(!rows.includes('BBB'), 'BBB (1700) must be filtered out');
      assert.match(await page.locator('#ind-list').textContent(), /Chưa rõ ngành: \d+ mã/);
      assert.ok(rows.includes('AAA'), 'AAA (9500) must be in the result');
      assert.match(await page.locator('tr[data-t="AAA"] td.ind').textContent(), /Công nghệ Thông tin/);
      await page.locator('#ind-list [data-ind="9500"]').uncheck();
      await page.waitForFunction((n) => document.querySelectorAll('#tbl tbody tr[data-t]').length === n, all.length);
      assert.deepEqual(await tickers(page), all);
      await done();
    }],

    ['ma chua co nen cua phien: van trong ket qua, co nhan "Chưa có giá phiên mới", 360 px khong tran', async () => {
      const keep = dataDir;
      const dir = join(tmp, 'data-stale');
      const old = await makeFixture(dir, { stale: ['BBB'] });
      dataDir = dir;
      try {
        const { page, done } = await newPage({ viewport: { width: 360, height: 780 } });
        await unlockOk(page);
        const node = screen(old.dataset, PRESETS[0].conditions, DEFAULT_BASE);
        assert.deepEqual(await tickers(page), sortedTickers(node));
        assert.ok(node.rows.length > 1 && node.rows.some((r) => r.t === 'BBB'));
        assert.deepEqual(await page.$$eval('#tbl td.tk .chip', (els) => els.map((e) => [e.closest('tr').dataset.t, e.textContent])), [['BBB', 'Chưa có giá phiên mới'], ['BBB', 'Dòng tiền âm'], ['BBB', 'Ít lãi cốt lõi']]);
        const w = await page.evaluate(() => [document.documentElement.scrollWidth, document.querySelector('#tbl td.tk').getBoundingClientRect().width]);
        assert.ok(w[0] <= 360, `scrollWidth ${w[0]} > 360`);
        assert.ok(w[1] <= 110, `the sticky ticker column takes ${w[1]} px`);
        await done();
      } finally { dataDir = keep; }
    }],

    ['cot dieu kien co ban: ROE co cot, so khop fund, sap xep tang dan', async () => {
      const { page, done } = await newPage();
      await unlockOk(page);
      await addCond(page, 'fund:roe');
      await page.locator('.cond').last().locator('input[data-key="min"]').fill('0');
      const th = page.locator('#tbl thead th button', { hasText: 'ROE %' });
      await th.waitFor();
      const idx = await page.$$eval('#tbl thead th', (ths) => ths.findIndex((t) => t.textContent.includes('ROE %')));
      assert.ok(idx > 0);
      const cell = (t) => page.locator(`tr[data-t="${t}"] td`).nth(idx).textContent();
      const rows = await tickers(page);
      assert.ok(rows.includes('AAA'));
      assert.equal(await cell('AAA'), fmtNum(fx.dataset.stocks.find((s) => s.t === 'AAA').f.roe, 1));
      await th.click();
      await th.click();
      const cells = await page.$$eval('#tbl tbody tr[data-t]', (trs, i) => trs.map((tr) => tr.children[i].textContent), idx);
      const nums = cells.filter((c) => c !== '—').map((c) => Number(c.replace(/\./g, '').replace(',', '.')));
      assert.deepEqual(nums, [...nums].sort((a, b) => a - b), 'not ascending');
      // A stock with no value fails any fund condition (miss), so no '—' cell can appear while a ROE condition is on.
      assert.ok(cells.every((c) => c !== '—'));
      await done();
    }],

    ['cay dieu kien: mo thu muc, chon la, giu thu muc da mo, gap nhom dieu kien', async () => {
      const { page, done } = await newPage({ viewport: { width: 360, height: 780 } });
      await unlockOk(page);
      const add = page.locator('#btn-add');
      const leaf = (v) => page.locator(`#add-tree [data-add="${v}"]`);
      const folder = (t) => page.locator('#add-tree summary', { hasText: t });
      assert.equal(await page.locator('#add-tree').isVisible(), false);
      await add.click();
      assert.equal(await add.getAttribute('aria-expanded'), 'true');
      assert.equal(await leaf('priceMa').isVisible(), false);
      await folder('Kỹ thuật').click();
      assert.equal(await leaf('priceMa').isVisible(), true);
      assert.ok((await leaf('priceMa').boundingBox()).height >= 44);
      await folder('Kỹ thuật').click();
      await folder('Chỉ số cơ bản').click();
      assert.equal(await leaf('fund:fcfYears').isVisible(), false);
      await folder('Dòng tiền').click();
      const before = await page.locator('.cond').count();
      await leaf('fund:fcfYears').click();
      assert.equal(await page.locator('.cond').count(), before + 1);
      assert.equal(await page.locator('#add-tree').isVisible(), false);
      const card = page.locator('.cond-group[data-group="Cơ bản · Dòng tiền"] .cond').last();
      assert.equal(await card.evaluate((c) => c === document.activeElement), true);
      // The folders stay open for the next pick.
      await add.click();
      assert.equal(await leaf('fund:fcfYears').isVisible(), true);
      await add.click();
      // Fold the chosen group, then adding to it opens it again.
      const fold = page.locator('.cond-group[data-group="Cơ bản · Dòng tiền"] .group-fold');
      await fold.click();
      assert.equal(await card.isVisible(), false);
      assert.equal(await fold.getAttribute('aria-expanded'), 'false');
      await addCond(page, 'fund:cfo');
      assert.equal(await fold.getAttribute('aria-expanded'), 'true');
      assert.equal(await card.isVisible(), true);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await done();
    }],

    ['FCF cong don nhieu nam: loc theo tong, cot ket qua; CFO/FCF theo quy o tab Ma', async () => {
      const { page, done } = await newPage();
      await unlockOk(page);
      const sum = (t, n) => { const y = fx.dataset.stocks.find((s) => s.t === t)?.f?.yr?.fcf; return y ? y.slice(0, n).reduce((a, b) => a + b, 0) : null; };
      assert.ok(sum('AAA', 3) > 0 && sum('BBB', 3) < 0, `${sum('AAA', 3)} ${sum('BBB', 3)}`);
      const all = await tickers(page);
      assert.ok(all.includes('BBB'));
      await addCond(page, 'fund:fcfYears');
      await page.locator('#tbl thead th button', { hasText: 'FCF cộng dồn 3 năm' }).waitFor();
      const rows = await tickers(page);
      assert.ok(rows.includes('AAA') && !rows.includes('BBB'), rows.join());
      assert.ok(rows.every((t) => sum(t, 3) >= 0), rows.join());
      await page.evaluate(() => { location.hash = '#ma/BBB'; });
      const tab = page.locator('.seg button', { hasText: /^FCF$/ });
      await tab.click();
      assert.match((await page.locator('svg').allTextContents()).join(' '), /[-−]560 tỉ đồng/); // 4 quarters of −140; innerText skips SVG
      await done();
    }],

    ['ROIC: them dieu kien, cot ket qua, ghi chu khong tru tien mat', async () => {
      const { page, done } = await newPage();
      await unlockOk(page);
      const roic = (t) => fx.dataset.stocks.find((s) => s.t === t)?.f?.roic ?? null;
      assert.ok(roic('AAA') > 12, `fixture ROIC ${roic('AAA')}`);
      const add = async (metric) => {
        await addCond(page, `fund:${metric}`);
      };
      await add('roic');
      const card = page.locator('.cond').last();
      assert.equal(await card.locator('input[data-key="min"]').inputValue(), '12');
      assert.match(await card.textContent(), /không trừ tiền mặt/);
      await page.locator('#tbl thead th button', { hasText: 'ROIC' }).waitFor();
      const rows = await tickers(page);
      assert.ok(rows.includes('AAA'));
      assert.ok(rows.every((t) => roic(t) >= 12), rows.join());
      // Same metric over n quarters in a row: the lowest of the 4 newest quarters must pass.
      await add('roicQ');
      const cq = page.locator('.cond').last();
      assert.equal(await cq.locator('input[data-key="n"]').inputValue(), '4');
      assert.equal(await cq.locator('input[data-key="min"]').inputValue(), '12');
      await page.locator('#tbl thead th button', { hasText: 'ROIC, thấp nhất 4 quý' }).waitFor();
      const low = (t) => Math.min(...fx.dataset.stocks.find((s) => s.t === t).f.gq.roic.slice(0, 4).map((x) => x ?? -Infinity));
      assert.deepEqual((await tickers(page)).sort(), rows.filter((t) => low(t) >= 12).sort());
      await done();
    }],

    ['tang truong n quy: them dieu kien profitQ, doi n, ket n, cot ket qua, giu n sau khi tai lai trang', async () => {
      const { page, done } = await newPage();
      await unlockOk(page);
      await preset(page, 'Breakout T+').click();
      assert.deepEqual(await tickers(page), fx.expected);
      const p = presetOf('breakoutT');
      const node = (n) => screen(fx.dataset, [...p.conditions, { id: 'g1', on: true, type: 'fund', metric: 'profitQ', min: 10, max: null, n }], p.base);
      await addCond(page, 'fund:profitQ');
      const row = page.locator('.cond[data-type="fund"]').last();
      assert.equal(await row.locator('input[data-key="n"]').inputValue(), '4');
      assert.equal(await row.locator('input[data-key="min"]').inputValue(), '10');
      assert.match(await row.textContent(), /quý/);
      assert.match(await row.locator('.note').textContent(), /thấp nhất trong n quý/);
      const head = (n) => page.locator('#tbl thead th button', { hasText: `TT LNST cùng kỳ, thấp nhất ${n} quý %` });
      await head(4).waitFor();
      await page.waitForFunction(() => document.querySelectorAll('#tbl tbody tr[data-t]').length === 1);
      assert.deepEqual(await tickers(page), ['AAA']);
      assert.deepEqual(sortedTickers(node(4)), ['AAA']);
      // The cell shows the lowest of the 4 quarters, the same number Node computes.
      const idx = await page.$$eval('#tbl thead th', (ths) => ths.findIndex((t) => t.textContent.includes('TT LNST cùng kỳ')));
      const shown = await page.locator('tr[data-t="AAA"] td').nth(idx).textContent();
      assert.equal(shown, fmtNum(node(4).rows[0].cv.g1, 1));
      const gq = fx.dataset.stocks.find((s) => s.t === 'AAA').f.gq.profit;
      assert.equal(node(4).rows[0].cv.g1, Math.min(...gq.slice(0, 4)));
      // n = 1: only the newest quarter counts, BBB comes back.
      await row.locator('input[data-key="n"]').fill('1');
      await head(1).waitFor();
      await page.waitForFunction(() => document.querySelectorAll('#tbl tbody tr[data-t]').length === 2);
      assert.deepEqual(await tickers(page), sortedTickers(node(1)));
      assert.deepEqual(await tickers(page), ['AAA', 'BBB']);
      // n = 99 is clamped to 8 when the box is left, and the box shows the n in use.
      await row.locator('input[data-key="n"]').fill('99');
      await row.locator('input[data-key="n"]').blur();
      await head(8).waitFor();
      assert.equal(await row.locator('input[data-key="n"]').inputValue(), '8');
      assert.deepEqual(await tickers(page), sortedTickers(node(8)));
      // A typed negative end is accepted like the other fund ends.
      await row.locator('input[data-key="min"]').fill('-50');
      await page.waitForFunction(() => document.querySelector('.cond[data-type="fund"] input[data-key="min"]').value === '-50');
      assert.equal(await row.locator('.err').isHidden(), true);
      // The saved filter keeps n across a reload.
      await row.locator('input[data-key="min"]').fill('10');
      await row.locator('input[data-key="n"]').fill('3');
      await head(3).waitFor();
      await page.waitForTimeout(700); // saved after the edit debounce
      await page.reload();
      await rowsRendered(page);
      assert.equal(await page.locator('.cond[data-type="fund"]').last().locator('input[data-key="n"]').inputValue(), '3');
      await head(3).waitFor();
      await done();
    }],

    ['so huu nha nuoc: them dieu kien, max 0 loc ra ma co co dong nha nuoc, chi tiet ma hien co dong', async () => {
      const { page, done } = await newPage();
      await unlockOk(page);
      await preset(page, 'Breakout T+').click();
      const p = presetOf('breakoutT');
      const node = (max) => screen(fx.dataset, [...p.conditions, { id: 'g1', on: true, type: 'fund', metric: 'stateOwn', min: null, max }], p.base);
      await addCond(page, 'fund:stateOwn');
      const row = page.locator('.cond[data-type="fund"]').last();
      assert.equal(await row.locator('input[data-key="max"]').inputValue(), '50');
      assert.equal(await row.locator('input[data-key="n"]').count(), 0);
      await page.waitForFunction(() => document.querySelectorAll('#tbl tbody tr[data-t]').length === 2);
      assert.deepEqual(await tickers(page), sortedTickers(node(50)));
      await row.locator('input[data-key="max"]').fill('0');
      await page.waitForFunction(() => document.querySelectorAll('#tbl tbody tr[data-t]').length === 1);
      assert.deepEqual(await tickers(page), ['BBB']);
      assert.deepEqual(sortedTickers(node(0)), ['BBB']);
      await page.locator('tr[data-t="BBB"] td.tk button').click();
      const detail = page.locator('#detail');
      await detail.waitFor({ state: 'visible' });
      assert.equal(await detail.locator('.dquick').isVisible(), true);
      assert.equal(await detail.locator('.dscores').isVisible(), true);
      await detail.getByRole('button', { name: 'Mở trang phân tích' }).click();
      await page.waitForFunction(() => document.querySelector('#tab-ma h2')?.textContent === 'BBB');
      const ownTextBBB = await page.locator('#tab-ma [data-sec="so-huu"]').textContent();
      assert.match(ownTextBBB, /Nhà nước \(ước tính\)0%/);
      assert.match(ownTextBBB, /Ước tính theo tên cổ đông lớn TCBS công bố/);
      await page.goBack();
      await page.locator('#tab-loc').waitFor({ state: 'visible' });
      await row.locator('input[data-key="max"]').fill('50');
      await page.waitForFunction(() => document.querySelectorAll('#tbl tbody tr[data-t]').length === 2);
      await page.locator('tr[data-t="AAA"] td.tk button').click();
      await detail.waitFor({ state: 'visible' });
      await detail.getByRole('button', { name: 'Mở trang phân tích' }).click();
      await page.waitForFunction(() => document.querySelector('#tab-ma h2')?.textContent === 'AAA');
      await page.waitForFunction(() => /5,67%/.test(document.querySelector('#tab-ma [data-sec="so-huu"]')?.textContent || ''));
      assert.match(await page.locator('#tab-ma [data-sec="so-huu"]').textContent(), /Vốn Nhà Nước - Công ty TNHH — 5,67%/);
      await done();
    }],

    ['doi chi so sang nhom khac: the chuyen nhom, focus vao the (khong vao select de iPhone khong mo lai bang chon)', async () => {
      const { page, done } = await newPage();
      await unlockOk(page);
      await preset(page, 'Breakout T+').click();
      await addCond(page, 'fund:stateOwn');
      const sel = page.locator('.cond[data-type="fund"]').last().locator('select[data-key="metric"]');
      const id = await page.locator('.cond[data-type="fund"]').last().getAttribute('data-id');
      await sel.selectOption('stockDivYears');
      const card = page.locator(`.cond[data-id="${id}"]`);
      await card.waitFor();
      assert.equal(await card.evaluate((el) => el.closest('.cond-group').dataset.group), 'Cơ bản · Cổ tức');
      assert.equal(await page.evaluate((i) => document.activeElement === document.querySelector(`.cond[data-id="${i}"]`), id), true);
      assert.equal(await page.evaluate(() => document.activeElement.tagName), 'DIV');
      await done();
    }],

    ['tra ma: mo chi tiet ma khong nam trong ket qua loc; ma la / chua mo khoa bao loi', async () => {
      const { page, done } = await newPage();
      await page.locator('#lookup').fill('aaa');
      await page.locator('#lookup-form button').click();
      assert.equal(await page.locator('#lookup-err').textContent(), 'Mở khoá dữ liệu trước khi tra mã');
      await unlockOk(page);
      await preset(page, 'Breakout T+').click();
      await page.waitForFunction(() => document.querySelectorAll('#lookup-list option').length > 0);
      const shown = await tickers(page);
      const all = await page.$$eval('#lookup-list option', (o) => o.map((x) => x.value));
      const hiddenT = all.find((x) => !shown.includes(x));
      assert.ok(hiddenT, 'can 1 ma khong nam trong ket qua loc');
      await page.locator('#lookup').fill(` ${hiddenT.toLowerCase()} `);
      await page.locator('#lookup').press('Enter');
      const detail = page.locator('#detail');
      await detail.waitFor({ state: 'visible' });
      assert.match(await detail.textContent(), new RegExp(hiddenT));
      assert.equal(await detail.locator('.dquick').isVisible(), true);
      assert.equal(await page.locator('#lookup-err').isHidden(), true);
      // fundamentals, ownership and dividends live in Tab Mã
      await detail.getByRole('button', { name: 'Mở trang phân tích' }).click();
      await page.waitForFunction((t) => document.querySelector('#tab-ma h2')?.textContent === t, hiddenT);
      const maText = await page.locator('#tab-ma').textContent();
      assert.match(maText, /Chỉ số cơ bản/);
      assert.match(maText, /Nước ngoài/);
      assert.match(maText, /Doanh thu 4 quý \(tỉ\)/);
      assert.match(maText, /Cổ tức/);
      await page.goBack();
      await page.locator('#tab-loc').waitFor({ state: 'visible' });
      await page.locator('#lookup').fill('ZZZ');
      await page.locator('#lookup-form button').click();
      assert.equal(await page.locator('#lookup-err').textContent(), 'Không có mã ZZZ trong dữ liệu đã quét');
      assert.equal(await detail.isHidden(), true);
      await done();
    }],

    ['co tuc theo nam: them stockDivYears (n=3 -> AAA, n=1 -> AAA+BBB), bang Co tuc theo nam trong chi tiet', async () => {
      const { page, done } = await newPage();
      await unlockOk(page);
      await preset(page, 'Breakout T+').click();
      const p = presetOf('breakoutT');
      const node = (n) => screen(fx.dataset, [...p.conditions, { id: 'g1', on: true, type: 'fund', metric: 'stockDivYears', min: 5, max: null, n }], p.base);
      await addCond(page, 'fund:stockDivYears');
      const row = page.locator('.cond[data-type="fund"]').last();
      assert.equal(await row.locator('input[data-key="n"]').inputValue(), '3');
      assert.equal(await row.locator('input[data-key="min"]').inputValue(), '5');
      assert.match(await row.locator('.note').textContent(), /không tính năm hiện tại/);
      await page.waitForFunction(() => document.querySelectorAll('#tbl tbody tr[data-t]').length === 1);
      assert.deepEqual(await tickers(page), ['AAA']);
      assert.deepEqual(sortedTickers(node(3)), ['AAA']);
      const idx = await page.$$eval('#tbl thead th', (ths) => ths.findIndex((t) => t.textContent.includes('Cổ tức cổ phiếu mỗi năm, thấp nhất 3 năm')));
      assert.ok(idx > 0);
      assert.equal(await page.locator('tr[data-t="AAA"] td').nth(idx).textContent(), fmtNum(node(3).rows[0].cv.g1, 1));
      await row.locator('input[data-key="n"]').fill('1');
      await page.waitForFunction(() => document.querySelectorAll('#tbl tbody tr[data-t]').length === 2);
      assert.deepEqual(await tickers(page), ['AAA', 'BBB']);
      assert.deepEqual(sortedTickers(node(1)), ['AAA', 'BBB']);
      // The detail panel: a small table with the 5 newest years, the session year marked.
      await page.locator('tr[data-t="AAA"] td.tk button').click();
      const detail = page.locator('#detail');
      await detail.waitFor({ state: 'visible' });
      await detail.getByRole('button', { name: 'Mở trang phân tích' }).click();
      await page.waitForFunction(() => document.querySelector('#tab-ma h2')?.textContent === 'AAA');
      const divSec = page.locator('#tab-ma [data-sec="co-tuc"]');
      const Y = new Date(fx.dataset.session.date).getUTCFullYear();
      const C = Number(fx.dataset.session.date.slice(5, 7)) >= 7 ? Y - 1 : Y - 2;
      assert.match(await divSec.textContent(), /Cổ tức/);
      assert.equal(await divSec.locator('table.divy tbody tr').count(), 5);
      assert.equal(await divSec.locator('table.divy tbody tr').first().locator('td').first().textContent(), `${Y} (đang chia)`);
      const closedRow = await divSec.locator('table.divy tbody tr').nth(Y - C).locator('td').allTextContents();
      assert.deepEqual(closedRow, [String(C), '12', '10']);
      assert.match(await divSec.textContent(), /Theo năm tài chính được chia, % mệnh giá 10\.000đ/);
      assert.ok(!/CT cổ phiếu 3 năm/.test(await divSec.textContent()));
      await done();
    }],

    ['EMA chosen in the editor: description and column say EMA5, rows render', async () => {
      const { page, done } = await newPage();
      await unlockOk(page);
      await addCond(page, 'priceMa');
      const row = page.locator('.cond').last();
      assert.equal(await row.locator('select[data-key="ma"]').inputValue(), 'sma', 'a new condition shows SMA');
      await row.locator('select[data-key="ma"]').selectOption('ema');
      await row.locator('input[data-key="n"]').fill('5');
      await row.locator('select[data-key="unit"]').selectOption('D');
      await page.locator('#tbl thead th button', { hasText: 'Giá vs EMA5 %' }).waitFor();
      await rowsRendered(page);
      assert.equal(await row.locator('.err').isHidden(), true, 'no row error');
      await page.locator(`${rowsSel} td.tk button`).first().click();
      await page.locator('.checks').waitFor();
      assert.match(await page.locator('.checks').textContent(), /EMA5/);
      await done();
    }],

    ['RS n phiên: column appears and holds whole ranks 1..99', async () => {
      const { page, done } = await newPage();
      await unlockOk(page);
      await addCond(page, 'rsN');
      const row = page.locator('.cond').last();
      await row.locator('input[data-key="n"]').fill('5');
      await row.locator('input[data-key="min"]').fill('50');
      const th = page.locator('#tbl thead th button', { hasText: 'RS 5 phiên (hạng)' });
      await th.waitFor();
      await rowsRendered(page);
      assert.equal(await row.locator('.err').isHidden(), true, 'no row error');
      const idx = await page.$$eval('#tbl thead th', (ths) => ths.findIndex((t) => t.textContent.includes('RS 5 phiên (hạng)')));
      const cells = await page.$$eval('#tbl tbody tr[data-t]', (trs, i) => trs.map((tr) => tr.children[i].textContent), idx);
      assert.ok(cells.length > 0);
      for (const c of cells) {
        assert.match(c, /^\d{1,2}$/, `rank cell "${c}" is not a whole number`);
        assert.ok(Number(c) >= 50 && Number(c) <= 99, `rank ${c} out of range`);
      }
      // The detail panel must rank too: the rsN check of a stock that passed is not "missing".
      await page.locator(`${rowsSel} td.tk button`).first().click();
      await page.locator('.checks').waitFor();
      const marks = await page.$$eval('.checks li span', (sp) => sp.map((x) => x.className));
      assert.equal(marks.at(-1), 'pass', `rsN check (last) in detail should pass, got ${marks}`);
      assert.ok(!marks.includes('miss'), `no check is missing in detail: ${marks}`);
      await done();
    }],

    ['foreignNet: per-ticker foreign net column, rows equal Node screen(), detail shows 5/20/60', async () => {
      const { page, done } = await newPage();
      await unlockOk(page);
      await preset(page, 'Breakout T+').click();
      await rowsRendered(page);
      await addCond(page, 'foreignNet');
      const row = page.locator('.cond[data-type="foreignNet"]');
      assert.equal(await row.locator('input[data-key="n"]').inputValue(), '20');
      assert.match(await row.locator('.note').textContent(), /Tối đa 60 phiên/);
      await page.locator('#tbl thead th button', { hasText: 'KN ròng 20 phiên (tỉ)' }).waitFor();
      const p = presetOf('breakoutT');
      const cond = { id: 'fn', on: true, type: 'foreignNet', n: 20, op: '>=', value: 0 };
      const node = screen(fx.dataset, [...p.conditions, cond], p.base);
      assert.deepEqual(sortedTickers(node), ['AAA']); // BBB sells, so it drops out
      assert.deepEqual(await tickers(page), ['AAA']);
      const idx = await page.$$eval('#tbl thead th', (ths) => ths.findIndex((t) => t.textContent.includes('KN ròng 20 phiên')));
      const cell = await page.$eval(`${rowsSel} >> nth=0`, (tr, i) => tr.children[i].textContent, idx);
      assert.equal(cell, fmtNum(node.rows[0].cv.fn, 1));
      assert.match(cell, /^[\d.]+,\d$/);
      // The sell side: flip the operator and the threshold, BBB comes in and AAA leaves.
      await row.locator('select[data-key="op"]').selectOption('<=');
      await rowsRendered(page);
      assert.deepEqual(await tickers(page), sortedTickers(screen(fx.dataset, [...p.conditions, { ...cond, op: '<=' }], p.base)));
      await page.locator(`${rowsSel} td.tk button`).first().click();
      await page.locator('.checks').waitFor();
      assert.match(await page.locator('.checks').textContent(), /KN ròng 20 phiên ≤ 0 tỉ · hiện [-−]?[\d.]+,\d tỉ đồng/);
      await page.locator('#detail').getByRole('button', { name: 'Mở trang phân tích' }).click();
      await page.waitForFunction(() => document.querySelector('#tab-ma h2')?.textContent === 'BBB');
      assert.match(await page.locator('#tab-ma [data-sec="khoi-ngoai"]').textContent(), /Khối ngoại ròng cộng dồn \d+ phiên/);
      await done();
    }],

    ['foreignPct: foreign net / traded value column in %, rows equal Node screen()', async () => {
      const { page, done } = await newPage();
      await unlockOk(page);
      await preset(page, 'Breakout T+').click();
      await rowsRendered(page);
      await addCond(page, 'foreignPct');
      const row = page.locator('.cond[data-type="foreignPct"]');
      assert.equal(await row.locator('input[data-key="n"]').inputValue(), '20');
      assert.equal(await row.locator('input[data-key="value"]').inputValue(), '5');
      assert.match(await row.locator('.note').textContent(), /chia tổng GTGD cùng n phiên\. Tối đa 60 phiên/);
      await page.locator('#tbl thead th button', { hasText: 'KN ròng/GTGD 20 phiên (%)' }).waitFor();
      const p = presetOf('breakoutT');
      const cond = { id: 'fp', on: true, type: 'foreignPct', n: 20, op: '>=', value: 0 };
      await row.locator('input[data-key="value"]').fill('0');
      await row.locator('input[data-key="value"]').dispatchEvent('change');
      await rowsRendered(page);
      const node = screen(fx.dataset, [...p.conditions, cond], p.base);
      assert.deepEqual(sortedTickers(node), ['AAA']); // BBB sells, so it drops out
      assert.deepEqual(await tickers(page), ['AAA']);
      const idx = await page.$$eval('#tbl thead th', (ths) => ths.findIndex((t) => t.textContent.includes('KN ròng/GTGD 20 phiên')));
      const cell = await page.$eval(`${rowsSel} >> nth=0`, (tr, i) => tr.children[i].textContent, idx);
      assert.equal(cell, fmtNum(node.rows[0].cv.fp, 1));
      assert.match(cell, /^[\d.]+,\d$/);
      await row.locator('select[data-key="op"]').selectOption('<=');
      await rowsRendered(page);
      assert.deepEqual(await tickers(page), sortedTickers(screen(fx.dataset, [...p.conditions, { ...cond, op: '<=' }], p.base)));
      await done();
    }],

    ['390 px viewport has no horizontal overflow', async () => {
      const { page, done } = await newPage({ viewport: { width: 390, height: 844 } });
      await unlockOk(page);
      await preset(page, 'Breakout T+').click();
      const w = await page.evaluate(() => document.documentElement.scrollWidth);
      assert.ok(w <= 390, `scrollWidth ${w} > 390`);
      await done();
    }],

    ['phone: ± flips the sign of a % end, an empty end is no limit, the ticker column stays put', async () => {
      const { page, done } = await newPage({ viewport: { width: 390, height: 844 } });
      await unlockOk(page);
      await addCond(page, 'priceChange');
      const row = page.locator('.cond').last();
      await row.locator('input[data-key="min"]').fill('');
      await row.locator('input[data-key="max"]').fill('5');
      await row.getByRole('button', { name: 'Đổi dấu âm/dương ô đến' }).click();
      assert.equal(await row.locator('input[data-key="max"]').inputValue(), '-5');
      assert.equal(await row.locator('.err').isHidden(), true, 'open end + negative max is valid');
      await row.locator('input[data-key="max"]').fill('1000'); // the fixture has few fallers: widen to get rows
      await rowsRendered(page);
      const scroll = page.locator('.scroll');
      await scroll.evaluate((el) => { el.scrollLeft = 400; });
      const box = await page.locator(`${rowsSel} td.tk`).first().boundingBox();
      const wrap = await scroll.boundingBox();
      assert.ok(Math.abs(box.x - wrap.x) <= 2, `ticker cell left ${box.x} should stay at the scroll edge ${wrap.x}`);
      await done();
    }],

    ['"Quên mật khẩu" wipes the stored key and data, and asks again after reload', async () => {
      const { page, done } = await newPage();
      await unlockOk(page);
      assert.equal(await idbRecord(page, 'key'), 'object', 'key should be stored before forgetting');
      assert.equal(await idbRecord(page, 'pack'), 'object', 'data should be cached before forgetting');
      await page.locator('#btn-forget').click();
      await page.locator('#lock').waitFor({ state: 'visible' });
      assert.equal((await page.locator('#lock-text').textContent()).trim(), 'Đã quên mật khẩu trên máy này. Nhập lại để dùng tiếp.');
      assert.equal((await tickers(page)).length, 0);
      assert.equal(await idbRecord(page, 'key'), null, 'key still in IndexedDB');
      assert.equal(await idbRecord(page, 'pack'), null, 'cached data still in IndexedDB');
      await page.reload();
      await page.locator('#lock').waitFor({ state: 'visible' });
      assert.equal((await tickers(page)).length, 0);
      await done();
    }],

    ['manifest never answers: cached data first, then offline copy, Reload re-enabled', async () => {
      // The held manifest request is aborted by the loader's own 15 s timeout: that failure is expected.
      const { ctx, page, done } = await newPage({ allow: [/requestfailed: .*\/manifest\.json.*ERR_ABORTED/] });
      await unlockOk(page);
      await ctx.route((u) => u.pathname.endsWith('/manifest.json'), () => { /* held open on purpose */ });
      const t0 = Date.now();
      await page.reload();
      await page.waitForFunction((s) => document.querySelectorAll(s).length > 0 && /Dữ liệu phiên/.test(document.querySelector('#freshness').textContent), rowsSel, { timeout: 5000 });
      const cachedMs = Date.now() - t0;
      assert.equal(await page.locator('#lock').isHidden(), true);
      const rowsBefore = (await tickers(page)).length;
      await page.waitForFunction(() => /Không tải được dữ liệu mới|đang cập nhật/.test(document.querySelector('#msg').textContent), null, { timeout: 25000 });
      assert.ok(Date.now() - t0 >= 14000, 'status changed before the 15 s manifest timeout');
      assert.equal((await tickers(page)).length, rowsBefore, 'cached rows disappeared');
      assert.match(await page.locator('#freshness').textContent(), /Dữ liệu phiên/);
      await page.waitForFunction(() => !document.querySelector('#btn-reload').disabled);
      assert.equal(await page.locator('#btn-reload').isEnabled(), true);
      await done();
      return `cached data after ${cachedMs} ms`;
    }],

    ['Quality preset: rows equal Node, known match and non-match, null fundamentals do not crash', async () => {
      const { page, done } = await newPage();
      await unlockOk(page);
      await preset(page, 'Tăng trưởng chất lượng').click();
      const p = presetOf('quality');
      const node = sortedTickers(screen(fx.dataset, p.conditions, p.base));
      assert.deepEqual(fx.expectedQuality, ['AAA']);
      assert.deepEqual(node, fx.expectedQuality, 'Node result differs from the constructed expectation');
      assert.deepEqual(await tickers(page), node);
      const rows = await tickers(page);
      assert.ok(rows.includes('AAA') && !rows.includes('BBB') && !rows.includes('CCC') && !rows.includes('HHH'));
      // CCC (all fundamentals null) and HHH (bank: no debt/equity) are dropped as "missing", never shown as NaN.
      assert.match(await page.locator('#notes').textContent(), /thiếu dữ liệu/);
      const text = (await page.locator('#tbl').textContent()) + (await page.locator('#notes').textContent());
      assert.doesNotMatch(text, /NaN|undefined|null/);
      await done();
    }],

    ['passphrase rotation: lock prompt, old rejected, new unlocks and persists', async () => {
      const { page, done } = await newPage();
      await unlockOk(page);
      await preset(page, 'Breakout T+').click();
      assert.deepEqual(await tickers(page), fx.expected);
      // The scanner re-keys the package: new passphrase, new salt, and BBB dropped so the new data is recognisable.
      const dirB = join(tmp, 'data-b');
      await makeFixture(dirB, { passphrase: ROTATED_PASS, omit: ['BBB'] });
      dataDir = dirB;
      await page.reload();
      await page.locator('#lock').waitFor({ state: 'visible' });
      await page.waitForFunction(() => !document.querySelector('#btn-reload').disabled);
      assert.match(await page.locator('#lock-text').textContent(), /Mật khẩu dữ liệu đã đổi/);
      await unlock(page, PASSPHRASE);
      await page.locator('#lock-err').waitFor({ state: 'visible' });
      assert.match(await page.locator('#lock-err').textContent(), /Sai mật khẩu/);
      await unlockOk(page, ROTATED_PASS);
      await preset(page, 'Breakout T+').click();
      assert.deepEqual(await tickers(page), ['AAA']);
      await Promise.all([page.waitForResponse((r) => r.url().includes('/manifest.json')), page.reload()]);
      await rowsRendered(page);
      await settled(page); // Reload is disabled for the whole load, so enabled means the manifest check is done
      assert.equal(await page.locator('#lock').isHidden(), true);
      await preset(page, 'Breakout T+').click();
      assert.deepEqual(await tickers(page), ['AAA']);
      await done();
    }],
    ['nhan xet: ma yen tinh khong co muc Nhan xet; khong con dong canh bao bo loc, khong tai stats.bin', async () => {
      const { page, done } = await newPage();
      const requested = [];
      page.on('request', (r) => requested.push(r.url()));
      await unlockOk(page);
      assert.equal(await page.locator('#filter-line').count(), 0, 'no filter line element');
      await preset(page, 'Breakout T+').click();
      await rowsRendered(page);
      assert.equal(await page.locator('#filter-line').count(), 0);
      await page.locator(`${rowsSel} td.tk button`).first().click();
      const detail = page.locator('#detail');
      await detail.waitFor({ state: 'visible' });
      const text = await detail.textContent();
      // AAA is a quiet stock (no ceiling close, no stretch the preset leaves unchecked, liquid enough):
      // with the stop-loss line gone it has no note, so the Nhận xét section and its footnote are not drawn.
      assert.ok(!/Nhận xét/.test(text), 'no notes section for a quiet stock');
      assert.ok(!/Cắt lỗ tham khảo/.test(text), 'no stop-loss note');
      assert.ok(!/Kiểm định|Theo dõi thật/.test(await page.locator('body').textContent()));
      assert.ok(!requested.some((u) => /stats\.bin|signals\.bin|hist\.bin/.test(u)), 'legacy files are never fetched');
      await done();
    }],
    ['tab Ma: ba diem trong o Nhan xet khop Node, ly do con lai nam trong muc mo ra, 360 px khong tran', async () => {
      const { page, done } = await newPage({ hash: '#ma/AAA', viewport: { width: 360, height: 800 } });
      await unlock(page);
      const box = page.locator('.scores-card');
      await box.waitFor();
      assert.deepEqual((await page.locator('.ticker-body .card-h').allTextContents()).slice(0, 2), ['Giá 120 phiên', 'Nhận xét']);
      const scoresOnPage = async (t) => {
        await page.evaluate((x) => { location.hash = `#ma/${x}`; }, t);
        await page.waitForFunction((x) => document.querySelector('#tab-ma h2')?.textContent === x, t);
        const parts = Object.values(scoreTicker({ stock: fx.dataset.stocks.find((s) => s.t === t), dataset: fx.dataset }));
        assert.deepEqual(await box.locator('.score .chip').allTextContents(), parts.map((p) => p.label));
        assert.deepEqual(await box.locator('.score .num').allTextContents(), parts.map((p) => (p.score === null ? '—' : `${fmtNum(p.score, 1)}/10`)));
        const widths = await box.locator('.wbar').evaluateAll((els) => els.map((e) => (e.firstChild ? e.firstChild.getBoundingClientRect().width / e.clientWidth * 10 : null)));
        parts.forEach((p, i) => assert.ok(p.score === null ? widths[i] === null : Math.abs(widths[i] - p.score) < 0.1, `${t} bar ${i}: ${widths[i]} for ${p.score}`));
        for (const p of parts) for (const r of p.reasons) assert.ok((await box.textContent()).includes(r.text), r.text);
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${t}: no horizontal overflow`);
        return parts;
      };
      const [valuation, quality] = await scoresOnPage('AAA'); // two peers only: no industry median, so no valuation score
      assert.equal(valuation.score, null);
      assert.ok(quality.score > 0);
      const hidden = box.getByText(quality.reasons[3].text);
      assert.equal(await hidden.isVisible(), false);
      const more = box.locator('summary');
      assert.ok((await more.boundingBox()).height >= 44);
      await more.click();
      await hidden.waitFor({ state: 'visible' });
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no overflow when open');
      await scoresOnPage('HHH'); // a bank
      assert.equal((await scoresOnPage('CCC'))[1].score, null); // no fundamentals
      await done();
    }],

    ['tab Ma: bieu do bien loi nhuan, ton kho va chi so ngan hang; doi nut thi doi bieu do, khong tran o 320px', async () => {
      const { page, done } = await newPage({ viewport: { width: 320, height: 700 }, isMobile: true, hasTouch: true });
      await unlockOk(page);
      const open = async (t) => { await page.evaluate((x) => { location.hash = `#ma/${x}`; }, t); await page.locator('#tab-ma h2', { hasText: t }).first().waitFor(); };
      const each = async (title, names) => {
        const box = page.locator('#tab-ma .card', { has: page.locator('h3', { hasText: title }) });
        await box.waitFor();
        const seen = new Set();
        for (const name of names) {
          const b = box.getByRole('button', { name, exact: true });
          await b.click();
          assert.equal(await b.getAttribute('aria-pressed'), 'true');
          assert.ok((await b.boundingBox()).height >= 40, name);
          seen.add(await box.locator('svg').first().getAttribute('aria-label'));
          assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `no overflow: ${name}`);
        }
        assert.equal(seen.size, names.length, 'every button draws its own chart');
        assert.doesNotMatch(await box.textContent(), /NaN|undefined|null/);
      };
      await open('AAA');
      await each('Biên lợi nhuận, tồn kho và phải thu theo quý', ['Biên gộp', 'Biên ròng', 'Tồn kho', 'Phải thu']);
      assert.match(await page.locator('#tab-ma').textContent(), /Nợ vay ròng\/Vốn chủ/);
      assert.match(await page.locator('#tab-ma').textContent(), /số âm là tiền nhiều hơn nợ vay/);
      await open('HHH');
      await each('Chỉ số ngân hàng', ['Nợ xấu', 'Bao phủ', 'NIM', 'CIR', 'Dự phòng/LN', 'Xoá nợ']);
      assert.equal(await page.locator('#tab-ma h3', { hasText: 'Biên lợi nhuận' }).count(), 0);
      await done();
    }],

    ['tab Ma gap gon: chi so con lai, so huu, co tuc nam trong muc gap, dang mo thi giu nguyen khi bam Theo doi, 320px khong tran', async () => {
      const { page, done } = await newPage({ viewport: { width: 320, height: 640 }, isMobile: true, hasTouch: true });
      await unlockOk(page);
      await page.evaluate(() => { location.hash = '#ma/AAA'; });
      const fold = (title) => page.locator('#tab-ma details', { has: page.locator('summary', { hasText: title }) });
      const names = [/^Xem thêm \d+ chỉ số$/, /^Sở hữu/, /^Cổ tức/];
      for (const name of names) {
        await fold(name).waitFor();
        assert.equal(await fold(name).getAttribute('open'), null);
        assert.ok((await fold(name).locator('summary').boundingBox()).height >= 44);
        await fold(name).locator('summary').click();
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), String(name));
      }
      await page.locator('#tab-ma table.divy').waitFor();
      await page.locator('#tab-ma [data-key="follow"]').click();
      for (const name of names) assert.notEqual(await fold(name).getAttribute('open'), null, 'still open after a redraw');
      await done();
    }],

    ['nhat ky tin hieu: chi tai khi mo muc, so lieu khop Node, bam ma mo tab Ma, khong tran 360px', async () => {
      const { page, done } = await newPage({ viewport: { width: 360, height: 780 }, isMobile: true, hasTouch: true });
      await unlockOk(page);
      const journalHits = () => hits.filter((x) => x.endsWith('/journal.bin')).length;
      const box = page.locator('#journal-box');
      const open = () => box.locator(':scope > summary').click();
      const text = async (sel) => (await box.locator(sel).first().textContent()).replace(/\s+/g, ' ').trim();
      assert.equal(await box.getAttribute('open'), null, 'folded at first');
      assert.ok(journalHits() <= 1, 'at most the quiet load for the “Mới lọt” label');
      await open();
      const pick = box.locator('.jr-pick select');
      await pick.waitFor();
      assert.equal(journalHits(), 1, 'one download shared by the label and the fold');

      // Sessions, newest first; the newest one has no later price yet.
      const days = sessionList(fx.journal);
      assert.deepEqual(await pick.locator('option').evaluateAll((o) => o.map((x) => x.value)), days);
      assert.match(await text('.jr-part'), /chưa có giá về sau/);

      // One older session: every filter with matches, its tickers and their change, as Node computes them.
      await pick.selectOption(fx.peSession);
      const view = sessionView(fx.journal, fx.dataset, fx.peSession);
      const shown = view.sets.filter((s) => s.picks.length > 0);
      assert.ok(shown.length >= 2, 'fixture: at least two filters with matches');
      assert.match(await text('.jr-facts'), new RegExp(`P/E thị trường ${fmtNum(JOURNAL_PE.v, 1)} \\(tính từ ${JOURNAL_PE.n} mã\\)`));
      assert.ok((await text('.jr-facts')).includes(`đến nay ${fmtPct(view.index)}`));
      const folds = box.locator('.jr-sets .fold');
      assert.equal(await folds.count(), shown.length);
      for (const [i, set] of shown.entries()) {
        const row = (await folds.nth(i).locator('summary').textContent()).trim();
        assert.ok(row.startsWith(set.name) && row.includes(`${set.picks.length} mã`) && row.endsWith(fmtPct(set.mean)), row);
        assert.deepEqual(await folds.nth(i).locator('.sec-tkr').evaluateAll((b) => b.map((x) => [...x.children].map((c) => c.textContent))),
          set.picks.filter((x) => !x.gone).map((x) => [x.t, ...(x.fresh === true ? ['mới'] : []), fmtPct(x.change)]));
      }
      const mi = shown.findIndex((s) => s.picks.some((x) => x.gone));
      await folds.nth(mi).locator('summary').click();
      assert.match(await folds.nth(mi).textContent(), /ZZZ: không còn dữ liệu/);

      // The other sessions: a session without P/E says nothing about it.
      await pick.selectOption(days[1]);
      assert.doesNotMatch(await text('.jr-facts'), /P\/E|NaN|undefined|null/);

      // Averages after 5, 10, 20 sessions.
      for (const n of HORIZONS) {
        await box.getByRole('button', { name: `${n} phiên`, exact: true }).click();
        assert.deepEqual(await box.locator('.seg[aria-label="Đo sau bao nhiêu phiên"] button').evaluateAll((b) => b.map((x) => x.getAttribute('aria-pressed'))), HORIZONS.map((x) => String(x === n)));
        const st = journalStats(fx.journal, fx.dataset, n);
        const rows = st.rows.filter((r) => r.picks > 0);
        const cells = await box.locator('.peers tbody tr').evaluateAll((tr) => tr.map((r) => [...r.querySelectorAll('td')].map((c) => c.textContent)));
        const pts = (x) => (x === null ? '—' : fmtPct(x).replace('%', ''));
        assert.deepEqual(cells, rows.map((r) => [fmtPct(r.mean), pts(r.vsGroup), pts(r.vsIndex)]), `${n} sessions`);
        const all = await box.textContent();
        assert.ok(all.includes(`Mới đo được ${st.sessions} phiên: còn quá ít để kết luận`), 'sample size stated');
        assert.match(all, /không phải bằng chứng độc lập/);
        for (const r of rows.filter((x) => x.beat !== null)) assert.ok(all.includes(`lượt, ${r.won}/${r.judged} phiên`), `${r.name}: sessions ahead of the group`);
        assert.equal(/không còn trong gói dữ liệu/.test(all.split('Trung bình sau khi lọt')[1]), st.gone + st.goneGroup > 0, 'lost tickers counted');
        assert.doesNotMatch(all, /NaN|undefined|null/);
      }

      // Only the tickers that had just started matching.
      await box.getByRole('button', { name: '5 phiên', exact: true }).click();
      await box.getByRole('button', { name: 'Chỉ mới lọt', exact: true }).click();
      const freshRows = journalStats(fx.journal, fx.dataset, 5, { fresh: true }).rows.filter((r) => r.picks > 0);
      assert.deepEqual(await box.locator('.peers tbody tr').evaluateAll((tr) => tr.map((r) => r.querySelector('td').textContent)), freshRows.map((r) => fmtPct(r.mean)));
      assert.doesNotMatch(await box.textContent(), /NaN|undefined|null/);
      await box.getByRole('button', { name: 'Mọi lượt', exact: true }).click();

      // Phone: nothing sticks out, everything tappable is 44px high.
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0, 'no horizontal overflow at 360px');
      assert.equal(await box.locator('.scroll').evaluate((el) => el.scrollWidth - el.clientWidth), 0, 'the table fits 360px');
      const low = await box.locator('summary:visible, button:visible, select:visible').evaluateAll((els) => els.filter((e) => e.getBoundingClientRect().height < 43.5).map((e) => e.textContent.slice(0, 30)));
      assert.deepEqual(low, [], 'tap targets of 44px');

      // New data while open: read again, and the chosen session and unfolded filter stay.
      await pick.selectOption(fx.peSession);
      await Promise.all([page.waitForResponse((r) => r.url().includes('/journal.bin')), page.locator('#btn-reload').click()]);
      await settled(page);
      assert.equal(await pick.inputValue(), fx.peSession);
      assert.notEqual(await folds.nth(mi).getAttribute('open'), null, 'unfolded filter kept');

      // A ticker opens its own tab.
      const first = folds.nth(mi).locator('.sec-tkr').first();
      const t = (await first.locator('.tkr').textContent()).trim();
      await first.click();
      await page.locator('#tab-ma').waitFor({ state: 'visible' });
      assert.ok((await page.locator('#tab-ma').textContent()).includes(t));
      await done();
    }],
    ['nhat ky tin hieu: chua co file, mat mang va file hong chi bao trong muc, phan con lai chay binh thuong', async () => {
      const dir = join(tmp, 'data-nojournal');
      await makeFixture(dir, { journalPass: null });
      dataDir = dir;
      const { ctx, page, done } = await newPage({ allow: [/404/, /ERR_FAILED|ERR_INTERNET/] });
      await unlockOk(page);
      const body = page.locator('#journal');
      const says = (re) => page.waitForFunction((s) => new RegExp(s).test(document.querySelector('#journal').textContent), re.source, { timeout: 10000 });
      await page.locator('#journal-box > summary').click();
      await says(/Nhật ký bắt đầu ghi từ lượt quét tới/);
      assert.equal(await body.locator('button').count(), 0);

      const again = async () => { await page.locator('#journal-box > summary').click(); await page.locator('#journal-box > summary').click(); };
      const isJournal = (u) => u.pathname.endsWith('/journal.bin');
      await ctx.route(isJournal, (r) => r.abort());
      await again();
      await says(/Không tải được nhật ký/);
      await ctx.unroute(isJournal);
      await ctx.route(isJournal, (r) => r.fulfill({ status: 200, body: 'khong phai nhat ky' }));
      await body.getByRole('button', { name: 'Thử lại' }).click();
      await says(/file bị hỏng/);
      await ctx.unroute(isJournal);

      await preset(page, 'Breakout T+').click();
      assert.deepEqual(await tickers(page), fx.expected, 'the filter still works');
      assert.equal(await page.locator('#error').isHidden(), true);
      await done();
    }],
    ['nhat ky tin hieu: ghi bang mat khau cu thi hoi mat khau cu, khong luu lai', async () => {
      const OLD = 'mat-khau-cu-gia';
      const dir = join(tmp, 'data-oldjournal');
      const old = await makeFixture(dir, { journalPass: OLD });
      dataDir = dir;
      const { page, done } = await newPage();
      await unlockOk(page);
      // Names of everything in the page's store, and the salt of the remembered key.
      const keyRecord = (pg) => pg.evaluate(() => new Promise((resolveP, reject) => {
        const req = indexedDB.open('bo-loc-co-phieu', 1);
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const kv = req.result.transaction('kv', 'readonly').objectStore('kv');
          const names = kv.getAllKeys(); const key = kv.get('key');
          key.onsuccess = () => resolveP({ names: names.result, fields: Object.keys(key.result), salt: key.result.salt });
          key.onerror = () => reject(key.error);
        };
      }));
      const before = await keyRecord(page);
      const body = page.locator('#journal');
      await page.locator('#journal-box > summary').click();
      const input = body.locator('input[type=password]');
      await input.waitFor();
      assert.match(await body.textContent(), /mật khẩu khác/);
      await input.fill('sai-mat-khau');
      await body.getByRole('button', { name: 'Mở nhật ký' }).click();
      await body.locator('.field-err').waitFor();
      assert.equal(await input.inputValue(), '', 'typed passphrase is not kept in the box');
      await input.fill(OLD);
      await body.getByRole('button', { name: 'Mở nhật ký' }).click();
      await body.locator('.jr-pick select').waitFor();
      assert.equal(await body.locator('.jr-pick option').count(), old.journal.days.length);
      // The page's own key is untouched, and the old passphrase is nowhere on the device.
      const kept = await page.evaluate(() => JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage }) + document.body.outerHTML);
      assert.ok(!kept.includes(OLD));
      assert.deepEqual(await keyRecord(page), before, 'the remembered key was replaced');
      // Reading again in the same visit does not ask twice; after a reload it does.
      await Promise.all([page.waitForResponse((r) => r.url().includes('/journal.bin')), page.locator('#btn-reload').click()]);
      await settled(page);
      await body.locator('.jr-pick select').waitFor();
      assert.equal(await input.count(), 0);
      await page.reload();
      await rowsRendered(page);
      await settled(page);
      await page.locator('#journal-box > summary').click();
      await input.waitFor();
      await done();
    }],
    ['login.html generates a data passphrase (format, new value each click, no external request)', async () => {
      const { page, done } = await newPage();
      await page.goto(`${origin}/login.html`);
      await page.getByRole('button', { name: 'Tạo mật khẩu', exact: true }).click();
      const re = /^[a-km-z2-9]{4}(-[a-km-z2-9]{4}){3}$/;
      const a = (await page.locator('#pass-val').textContent()).trim();
      assert.match(a, re);
      await page.getByRole('button', { name: 'Tạo mật khẩu', exact: true }).click();
      const b = (await page.locator('#pass-val').textContent()).trim();
      assert.match(b, re);
      assert.notEqual(a, b);
      assert.equal(await page.locator('#log').textContent(), '', 'passphrase must not reach the log');
      await done();
    }],

    ['sync through a fake Gist: save on device 1 -> device 2 has it; delete on device 2 -> device 1 loses it', async () => {
      const gh = fakeGithub();
      const GH = 'https://api.github.com/**';
      const status = (page) => page.locator('#sync-status');
      const connect = async (page) => {
        await page.locator('#btn-sync').click();
        await page.locator('#sync-token').fill(GH_TOKEN);
        await page.locator('#btn-sync-connect').click();
        await page.waitForFunction(() => /^Đã đồng bộ lúc \d\d:\d\d$/.test(document.querySelector('#sync-status').textContent));
      };
      const count = (page) => page.locator('#userpresets .userpreset').count();
      const d1 = await newPage();
      await d1.ctx.route(GH, gh.handler);
      await unlockOk(d1.page);
      await d1.page.evaluate(() => { const o = JSON.parse(localStorage.getItem('tcbs-screener:v1') ?? '{}'); delete o.open; localStorage.setItem('tcbs-screener:v1', JSON.stringify(o)); });
      await d1.page.reload();
      await rowsRendered(d1.page);
      await d1.page.locator('#btn-save').waitFor({ state: 'visible' });
      await connect(d1.page);
      assert.equal(await d1.page.locator('#sync-token').count(), 0, 'token box is gone once connected');
      d1.page.once('dialog', (d) => d.accept('Bo loc dong bo'));
      await d1.page.locator('#btn-save').click();
      await d1.page.waitForFunction(() => document.querySelectorAll('#userpresets .userpreset').length === 1);
      await vi(() => gh.file()?.presets.length === 1); // the push waits ~2 s to batch changes

      const d2 = await newPage();
      await d2.ctx.route(GH, gh.handler);
      await unlockOk(d2.page);
      assert.equal(await count(d2.page), 0);
      await connect(d2.page);
      await d2.page.waitForFunction(() => document.querySelectorAll('#userpresets .userpreset').length === 1);
      assert.match(await d2.page.locator('#userpresets').textContent(), /Bo loc dong bo/);
      assert.equal(gh.gists.size, 1, 'device 2 found the gist instead of making another');

      // An edited built-in set reaches the other device, and restoring it there brings the original back here.
      await preset(d1.page, 'Breakout T+').click();
      await d1.page.locator('#conds .cond input[type=checkbox]').first().click();
      d1.page.once('dialog', (d) => d.accept());
      await d1.page.locator('#btn-update').click();
      await vi(() => gh.file()?.presets.length === 2);
      await d2.page.locator('#btn-sync-now').click();
      await d2.page.locator('#presets .edited').waitFor();
      assert.equal(await count(d2.page), 1);
      await d2.page.locator('#presets .edited').click();
      d2.page.once('dialog', (d) => d.accept());
      await d2.page.locator('#btn-restore').click();
      await vi(() => gh.file()?.presets.length === 1);
      await d1.page.locator('#btn-sync-now').click();
      await d1.page.waitForFunction(() => document.querySelectorAll('#presets .edited').length === 0);

      d2.page.once('dialog', (d) => d.accept());
      await d2.page.getByRole('button', { name: 'Xoá Bo loc dong bo' }).click();
      await d2.page.waitForFunction(() => document.querySelectorAll('#userpresets .userpreset').length === 0);
      await vi(() => gh.file()?.presets.length === 0 && gh.file().deleted.length === 2);

      assert.equal(await count(d1.page), 1);
      await d1.page.locator('#btn-sync-now').click();
      await d1.page.waitForFunction(() => document.querySelectorAll('#userpresets .userpreset').length === 0);
      assert.match(await status(d1.page).textContent(), /^Đã đồng bộ lúc/);

      // The gist is secret, only api.github.com was called, and the token never left the Authorization header.
      assert.equal([...gh.gists.values()].every((g) => g.public === false), true);
      assert.ok(gh.seen.length > 0 && gh.seen.every((r) => r.url.startsWith('https://api.github.com/') && !r.url.includes(GH_TOKEN) && !r.body.includes(GH_TOKEN)));
      for (const d of [d1, d2]) {
        const body = await d.page.evaluate(() => document.body.textContent + document.getElementById('log')?.textContent);
        assert.ok(!body.includes(GH_TOKEN), 'token on the page');
        assert.ok(!(await d.page.evaluate(() => localStorage.getItem('bo-loc:presets:v1') ?? '')).includes(GH_TOKEN));
      }
      // Disconnect: token and gist id leave the device, the saved filters stay.
      if (await d2.page.locator('#sync-panel').isHidden()) await d2.page.locator('#btn-sync').click();
      await d2.page.locator('#btn-sync-off').click();
      assert.equal(await d2.page.evaluate(() => localStorage.getItem('bo-loc:sync:v1')), null);
      await d1.done(); await d2.done();
    }],
    ['quick clear: untick then "Xoá đang tắt", "Xoá nhóm", "Xoá tất cả"; cancel changes nothing', async () => {
      const { page, done } = await newPage();
      await unlockOk(page);
      await preset(page, 'Breakout T+').click();
      await addCond(page, 'fund:pe');
      const count = () => page.locator('.cond').count();
      const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('tcbs-screener:v1')).conditions.length);
      const n = await count();
      assert.ok(n >= 3);
      assert.equal(await page.locator('#cond-tools').isVisible(), true);
      assert.equal(await page.locator('#btn-clear-off').isHidden(), true);
      const first = page.locator('.cond').first();
      const id = await first.getAttribute('data-id');
      await first.locator('input.on').uncheck();
      assert.equal(await page.locator('#btn-clear-off').textContent(), 'Xoá đang tắt (1)');
      page.once('dialog', (d) => d.dismiss());
      await page.locator('#btn-clear-off').click();
      assert.equal(await count(), n, 'cancel keeps every card');
      let msg = '';
      page.once('dialog', (d) => { msg = d.message(); d.accept(); });
      await page.locator('#btn-clear-off').click();
      assert.equal(msg, 'Xoá 1 điều kiện đang tắt?');
      assert.equal(await count(), n - 1);
      assert.equal(await page.locator(`.cond[data-id="${id}"]`).count(), 0);
      assert.equal(await page.locator('#btn-clear-off').isHidden(), true);
      page.once('dialog', (d) => d.accept());
      await page.locator('.cond-group[data-group="Cơ bản · Định giá"] .clear-group').click();
      assert.equal(await page.locator('.cond-group[data-group="Cơ bản · Định giá"]').count(), 0);
      assert.equal(await count(), n - 2);
      page.once('dialog', (d) => { msg = d.message(); d.accept(); });
      await page.locator('#btn-clear-all').click();
      assert.equal(msg, `Xoá tất cả ${n - 2} điều kiện?`);
      assert.equal(await count(), 0);
      assert.equal(await page.locator('#cond-tools').isHidden(), true);
      assert.equal(await saved(), 0, 'the cleared list is saved');
      await done();
    }],

    ['tabs: address opens a tab, Back returns, only one tab is visible, the filter keeps its state', async () => {
      const { page, done } = await newPage({ hash: '#nganh' });
      await unlock(page);
      await page.locator('#tab-nganh .sec-row').first().waitFor();
      // the address change is handled in a later task, so wait for the tab instead of reading it at once
      const only = (id) => page.waitForFunction((x) => [...document.querySelectorAll('.tab')].filter((t) => !t.hidden).map((t) => t.id).join() === x, id);
      await only('tab-nganh');
      await page.locator('#tabs [data-tab="loc"]').click();
      await only('tab-loc');
      await preset(page, 'Breakout T+').click();
      const rows = await tickers(page);
      await page.locator('td.tk button').first().click();
      await page.getByRole('button', { name: 'Mở trang phân tích' }).click();
      await only('tab-ma');
      assert.equal(await page.locator('#detail').isHidden(), true);
      const opened = await page.evaluate(() => location.hash.slice(4));
      assert.ok(rows.includes(opened));
      assert.equal(await page.locator('#tab-ma h2').textContent(), opened);
      assert.equal(await page.locator('#tabs [aria-current="page"]').getAttribute('data-tab'), 'ma');
      await page.goBack();
      await only('tab-loc');
      assert.deepEqual(await tickers(page), rows);
      await done();
    }],

    ['Nganh: rows equal Node sectorRows; "Loc trong nganh nay" narrows the filter', async () => {
      const { page, done } = await newPage({ hash: '#nganh' });
      await unlock(page);
      await page.locator('#tab-nganh .sec-row').first().waitFor();
      const want = sectorRows(fx.dataset);
      const names = await page.locator('#tab-nganh .sec-row .sec-name').allTextContents();
      assert.deepEqual([...names].sort(), want.map((r) => r.name).sort());
      await page.locator('#tab-nganh .sec-row', { hasText: 'Công nghệ Thông tin' }).click();
      assert.deepEqual((await page.locator('#tab-nganh .sec-tkr .tkr').allTextContents()).sort(), want.find((r) => r.id === '9500').tickers.sort());
      await page.getByRole('button', { name: 'Lọc trong ngành này' }).click();
      await rowsRendered(page);
      const p = JSON.parse(await page.evaluate(() => localStorage.getItem('tcbs-screener:v1')));
      assert.deepEqual(p.base.industries, ['9500']);
      assert.match(await page.locator('#ind-sum').textContent(), /Công nghệ/);
      await done();
    }],

    ['Nganh: market card equals Node marketPe, no MA breadth, session dates shown, fits 360px', async () => {
      const { page, done } = await newPage({ hash: '#nganh', viewport: { width: 360, height: 780 } });
      await unlock(page);
      const card = page.locator('#tab-nganh .mkt');
      await card.locator('.kpi.hero .v').waitFor();
      const pe = marketPe(fx.dataset.stocks);
      assert.ok(pe.v > 0, 'the fixture must give a P/E, or the scenario proves nothing');
      assert.equal(await card.locator('.kpi.hero .v').textContent(), fmtNum(pe.v, 1));
      assert.match(await card.textContent(), new RegExp(`${pe.n}/${pe.total} mã HOSE và HNX`));
      assert.equal(await card.getByText('Số mã trên đường trung bình').count(), 0);
      assert.equal(await card.locator('.seg').count(), 0);
      const how = card.locator('details.fold');
      assert.equal(await how.getByText('P/E = vốn hoá').isVisible(), false);
      await how.locator('summary').click();
      assert.equal(await how.getByText('P/E = vốn hoá').isVisible(), true);
      assert.ok((await how.locator('summary').boundingBox()).height >= 44);
      const sessionText = fmtDate(fx.dataset.session.date);
      assert.match(await page.locator('#tab-nganh .card-h', { hasText: 'Sức mạnh so VN-Index' }).textContent(), new RegExp(`· ${sessionText}$`));
      assert.match(await page.locator('#tab-nganh .card.rrg .card-h').textContent(), new RegExp(`· \\d{2}/\\d{2}/\\d{4}$`));
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth) <= 360);
      await done();
    }],

    ['Nganh: P/E history chart in market card, no money card, fits 390px', async () => {
      const { page, done } = await newPage({ hash: '#nganh', viewport: { width: 390, height: 844 } });
      await unlock(page);
      const card = page.locator('#tab-nganh .card.mkt');
      const peSvg = card.locator('.chart svg.ch-svg[aria-label^="Lịch sử P/E thị trường"]');
      await peSvg.waitFor();
      assert.equal(await peSvg.isVisible(), true);
      assert.equal(await page.locator('#tab-nganh .card.flow').count(), 0);
      assert.equal(await page.locator('#tab-nganh .card-h', { hasText: 'Dòng tiền phiên' }).count(), 0);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth) <= 390);
      // The VN-Index line, shown on this tab too.
      const m = fx.dataset.market;
      const side = (want) => [20, 50, 200].filter((n) => m.over?.[n] === want).map((n) => `MA${n}`).join(', ');
      assert.ok(side(true) || side(false), 'the fixture must give at least one average');
      await page.locator('#market').waitFor();
      assert.equal(await page.locator('#market').textContent(), [`VN-Index ${fmtNum(m.close)}`, side(false) && `dưới ${side(false)}`, side(true) && `trên ${side(true)}`].filter(Boolean).join(' · '));
      await done();
    }],

    ['Theo doi: add, note, alert, reload keeps them; a wrong ticker is refused', async () => {
      const { page, done } = await newPage({ hash: '#theo-doi', viewport: { width: 390, height: 844 } });
      await unlock(page);
      const add = async (t) => { await page.locator('#tab-theo-doi [data-key="add"]').fill(t); await page.locator('#tab-theo-doi [data-key="add-btn"]').click(); };
      await page.locator('#tab-theo-doi .empty').waitFor();
      await add('khong');
      assert.match(await page.locator('#tab-theo-doi .err').first().textContent(), /Không có mã KHONG/);
      await add('aaa');
      await add('BBB');
      await page.locator('[data-key="row:AAA"]').click();
      await page.locator('[data-key="note:AAA"]').fill('Chờ <b>nền</b>');
      await page.locator('[data-key="above:AAA"]').fill('1.000');
      await page.locator('[data-key="above:AAA"]').press('Tab');
      await page.getByText('Chạm mức trên').waitFor();
      await page.reload();
      await page.locator('[data-key="row:AAA"]').click();
      assert.equal(await page.locator('[data-key="note:AAA"]').inputValue(), 'Chờ <b>nền</b>');
      assert.equal(await page.locator('[data-key="above:AAA"]').inputValue(), '1.000');
      const price = await page.locator('.watch-item', { has: page.locator('[data-key="row:AAA"]') }).locator('.rowi .num').textContent();
      assert.equal(price, fmtNum(quotesOf(fx.dataset).get('AAA').price));
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth) <= 390);
      await done();
    }],

    ['Danh muc: remove one mistyped purchase, the list stays open, numbers survive a reload, 360px', async () => {
      const { page, done } = await newPage({ hash: '#danh-muc', viewport: { width: 360, height: 780 } });
      let accept = false;
      const asked = [];
      page.on('dialog', (d) => { asked.push(d.message()); return accept ? d.accept() : d.dismiss(); });
      await unlock(page);
      const tab = page.locator('#tab-danh-muc');
      await tab.getByRole('button', { name: 'Thêm cổ phiếu', exact: true }).click();
      const day = (i) => fx.dataset.stocks[0].d.date.at(i);
      const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('bo-loc:personal:v1')).positions[0]);
      const rows = tab.locator('.pf-buy');
      for (const [n, qty, cost, i] of [[1, '100', '20.000', -10], [2, '900', '29.000', -7], [3, '300', '24.000', -5]]) {
        if (n > 1) await tab.getByRole('button', { name: 'Thêm cổ phiếu', exact: true }).click();
        await tab.locator('input[name="t"]').fill('aaa');
        await tab.locator('input[name="qty"]').fill(qty);
        await tab.locator('input[name="cost"]').fill(cost);
        await tab.locator('input[name="date"]').fill(day(i));
        await tab.getByRole('button', { name: 'Thêm vào danh mục' }).click();
        await (n === 1 ? tab.locator('.pf-item') : tab.locator('.pf-item .sub').filter({ hasText: n === 2 ? '1.000 cp' : '1.300 cp' })).first().waitFor({ state: 'attached' });
      }
      await tab.locator('.pf-item .rowi').click();
      await tab.getByText('Các lần mua (3)').click();
      const middle = rows.nth(1).getByRole('button');
      assert.ok((await middle.boundingBox()).height >= 44);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth) <= 360);
      const before = await saved();
      await middle.click(); // refused: nothing changes
      assert.deepEqual(await saved(), before);
      for (const part of [fmtDate(day(-7)), '900 cp', '29.000']) assert.ok(asked.at(-1).includes(part), part);
      accept = true;
      await middle.click();
      await tab.getByText('Các lần mua (2)').waitFor();
      const after = await saved();
      assert.deepEqual([after.qty, after.cost, after.date, after.buys.map((b) => b.qty)], [400, 23000, day(-10), [100, 300]]);
      assert.equal(await rows.count(), 2);
      assert.ok(await rows.first().isVisible(), 'the list stays open');
      assert.equal(await page.evaluate(() => document.activeElement.textContent), 'Các lần mua (2)');
      assert.match(await page.locator('#toast').textContent(), /Đã xoá lần mua/);
      await page.reload();
      await tab.locator('.pf-item .rowi').click();
      assert.match(await tab.locator('.pf-item .rowi .sub').first().textContent(), /400 cp · vốn 23\.000/);
      assert.deepEqual(await saved(), after);
      // the last two lines: the history goes away, like a single purchase
      await tab.getByText('Các lần mua (2)').click();
      await rows.first().getByRole('button').click();
      await tab.locator('.pf-buys').waitFor({ state: 'detached' });
      const one = await saved();
      assert.deepEqual([one.qty, one.cost, 'buys' in one], [100, 20000, false]);
      await done();
    }],

    ['Danh muc: record a dividend, preview, alerts follow, duplicate and unit warnings, undo, 360px', async () => {
      const day = (i) => fx.dataset.stocks[0].d.date.at(i);
      const start = cleanPersonal({ // as the app itself saves it, so the undo can be compared whole
        v: 1, trades: [], settings: {},
        watch: [{ t: 'AAA', note: '', above: 61000, below: 45000, addedAt: 1 }],
        positions: [{ id: 'p1', t: 'AAA', qty: 1000, cost: 50000, date: day(-10), stop: 46000, target: 60000, note: '',
          buys: [{ date: day(-10), qty: 600, cost: 50000 }, { date: day(-5), qty: 400, cost: 50000 }] }],
      }).data;
      const { page, done } = await newPage({ hash: '#danh-muc', viewport: { width: 360, height: 780 } });
      let accept = false;
      const asked = [];
      page.on('dialog', (d) => { asked.push(d.message()); return accept ? d.accept() : d.dismiss(); });
      await page.evaluate((x) => localStorage.setItem('bo-loc:personal:v1', JSON.stringify(x)), start);
      await page.reload();
      await unlock(page);
      const tab = page.locator('#tab-danh-muc');
      const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('bo-loc:personal:v1')));
      const lot = async () => (await saved()).positions[0];
      await tab.locator('.pf-item .rowi').click();
      const openForm = tab.getByRole('button', { name: 'Cổ tức', exact: true });
      await openForm.click();
      const item = tab.locator('.pf-item');
      const field = (k) => item.locator(`input[name="${k}"]`);
      const preview = item.locator('.pf-preview');
      const submit = item.getByRole('button', { name: 'Ghi cổ tức' });
      assert.equal(await page.evaluate(() => document.activeElement.name), 'date');
      assert.equal(await field('tax').inputValue(), '5');
      await submit.click(); // blank: refused with a reason next to the field
      assert.match(await item.locator('.err').first().textContent(), /\S/);
      const before = await saved();

      // shares and cash together, after the first purchase only
      await field('date').fill(day(-5));
      await field('cash').pressSequentially('1000');
      assert.equal(await field('cash').inputValue(), '1.000');
      await field('pct').fill('10');
      const text = await preview.textContent();
      for (const part of ['1.000 → 1.060', '60.000 → 53.636', '46.000 → 40.909', '61.000 → 54.545', '45.000 → 40.000', '570.000 đ', 'Chỉ 600 cp']) assert.ok(text.includes(part), `${part}: ${text}`);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth) <= 360);
      for (const b of [openForm, submit, item.locator('label.chk')]) assert.ok((await b.boundingBox()).height >= 44);
      await item.locator('label.chk').click(); // levels off: only quantity and cost move
      assert.ok(!(await preview.textContent()).includes('40.909'));
      await item.locator('label.chk').click();
      await submit.click();
      const undo = item.getByRole('button', { name: 'Hoàn tác cổ tức vừa ghi' });
      await undo.waitFor();
      const p = await lot();
      assert.deepEqual([p.qty, p.cost, p.stop, p.target], [1060, 46632.08, 40909, 53636]); // (50.000.000 - 570.000) / 1.060
      assert.deepEqual(p.buys.map((b) => b.qty), [660, 400]);
      assert.deepEqual(p.divs, [{ date: day(-5), cash: 1000, pct: 10, tax: 5 }]);
      assert.deepEqual([(await saved()).watch[0].above, (await saved()).watch[0].below], [54545, 40000]);
      assert.match(await item.textContent(), /Cổ tức đã ghi: .*1\.000 đ\/cp \+ 10% cổ phiếu/);
      assert.deepEqual(asked, []);

      // undo puts everything back, and the form can be used again
      await undo.click();
      assert.deepEqual(await saved(), before);
      assert.equal(await undo.count(), 0);

      // a typed "10" is probably a percentage: asked first, and refusing changes nothing
      await openForm.click();
      await field('date').fill(day(-5));
      await field('cash').fill('10');
      await submit.click();
      assert.match(asked.at(-1), /chỉ 10 đồng mỗi cổ phiếu/);
      assert.deepEqual(await saved(), before);
      await field('cash').fill('1.000');
      await submit.click();
      await undo.waitFor();
      assert.equal((await lot()).cost, 49430); // 1.000 - 5% on 600 of 1.000 shares

      // the same date twice is asked about; after a reload the history stays and undo is gone
      await openForm.click();
      await field('date').fill(day(-5));
      await field('pct').fill('10');
      await submit.click();
      assert.match(asked.at(-1), /đã ghi cổ tức ngày/);
      assert.equal((await lot()).divs.length, 1);
      accept = true;
      await submit.click();
      await item.getByText('+ 10%').or(item.getByText('10% cổ phiếu;')).first().waitFor();
      assert.deepEqual([(await lot()).qty, (await lot()).divs.length], [1060, 2]);
      await page.reload();
      await tab.locator('.pf-item .rowi').click();
      assert.match(await item.textContent(), /Cổ tức đã ghi/);
      assert.equal(await undo.count(), 0);
      await done();
    }],

    ['Danh muc: a past dividend not recorded yet is pointed out, one tap fills the form, the other dismisses it', async () => {
      const day = (i) => fx.dataset.stocks[0].d.date.at(i);
      const row = (i, issueMethod, pct) => ({ cashYear: 2026, issueMethod, cashDividendPercentage: pct, exerciseDate: day(i).replace(/^..(..)-(..)-(..)$/, '$3/$2/$1') });
      const dir = join(tmp, 'data-divs');
      await makeFixture(dir, { divs: { BBB: [row(-6, 'cash', 0.1), row(-6, 'share', 0.1), row(-2, 'cash', 0.05), row(-20, 'cash', 0.2)], CCC: [row(-150, 'cash', 0.1), row(-2, 'cash', 0.05)] } });
      dataDir = dir;
      const { page, done } = await newPage({ hash: '#danh-muc', viewport: { width: 360, height: 780 } });
      const one = (t) => ({ id: `p-${t}`, t, qty: 1000, cost: 20000, date: day(-10), stop: 18000, target: null, note: '' });
      await page.evaluate((x) => localStorage.setItem('bo-loc:personal:v1', JSON.stringify(x)),
        cleanPersonal({ v: 1, trades: [], settings: {}, watch: [], positions: [one('AAA'), one('BBB'), { ...one('CCC'), date: day(-160) }] }).data);
      await page.reload();
      await unlock(page);
      const tab = page.locator('#tab-danh-muc');
      const lot = () => page.evaluate(() => JSON.parse(localStorage.getItem('bo-loc:personal:v1')).positions.find((p) => p.t === 'BBB'));
      const item = tab.locator('.pf-item').filter({ hasText: 'BBB' });
      const flag = tab.getByText('Có cổ tức chưa ghi', { exact: true });
      await flag.first().waitFor();
      assert.equal(await flag.count(), 2, 'AAA has nothing new');
      // an old buy: the dividend of months ago is listed too, and all can be dismissed at once
      const old = tab.locator('.pf-item').filter({ hasText: 'CCC' });
      await old.locator('.rowi').click();
      assert.equal(await old.getByRole('button', { name: /^Điền đợt/ }).count(), 2);
      await old.getByRole('button', { name: 'Bỏ qua cả 2 đợt' }).click();
      await old.locator('.pf-hint').waitFor({ state: 'detached' });
      assert.equal(await flag.count(), 1);
      await item.locator('.rowi').click();
      const hint = item.locator('.pf-hint');
      const fill = hint.getByRole('button', { name: /^Điền đợt/ });
      assert.equal(await fill.count(), 2, 'the one before the purchase is not listed');
      assert.match(await hint.textContent(), /1\.000 đ\/cp \+ 10% cổ phiếu/);
      const before = await lot();
      await fill.first().click();
      const field = (k) => item.locator(`input[name="${k}"]`);
      assert.deepEqual([await field('date').inputValue(), await field('cash').inputValue(), await field('pct').inputValue(), await field('tax').inputValue()], [day(-6), '1.000', '10', '5']);
      assert.match(await item.locator('.pf-preview').textContent(), /1\.000 → 1\.100/);
      assert.deepEqual(await lot(), before, 'filling in saves nothing');
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth) <= 360);
      for (const b of await hint.getByRole('button').all()) assert.ok((await b.boundingBox()).height >= 44);
      await item.getByRole('button', { name: 'Ghi cổ tức' }).click();
      await item.getByRole('button', { name: 'Hoàn tác cổ tức vừa ghi' }).waitFor();
      assert.equal((await lot()).qty, 1100);
      assert.equal(await fill.count(), 1, 'the recorded one is gone from the hint');
      await hint.getByRole('button', { name: /^Bỏ qua/ }).click();
      await hint.waitFor({ state: 'detached' });
      assert.deepEqual([(await lot()).skipDivs, (await lot()).qty], [[day(-2)], 1100]);
      assert.equal(await flag.count(), 0);
      await done();
    }],

    ['Danh muc: totals equal Node, partial sale, backup round trip, private data stays out of filters and Gist', async () => {
      const { ctx, page, done } = await newPage({ hash: '#danh-muc', viewport: { width: 390, height: 844 } });
      const gh = fakeGithub();
      await ctx.route((u) => u.hostname === 'api.github.com', gh.handler);
      page.on('dialog', (d) => d.accept());
      await unlock(page);
      const tab = page.locator('#tab-danh-muc');
      await tab.getByRole('button', { name: 'Thêm cổ phiếu', exact: true }).click();
      const day = fx.dataset.stocks[0].d.date.at(-10);
      const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('bo-loc:personal:v1')));
      await tab.locator('input[name="t"]').fill('aaa');
      await tab.locator('input[name="qty"]').fill('1.000');
      await tab.locator('input[name="cost"]').fill('20.150');
      await tab.locator('form:has(input[name="t"]) input[name="stop"]').fill('19.000');
      await tab.locator('input[name="date"]').fill(day);
      await tab.locator('input[name="note"]').fill('GHI-CHU-RIENG');
      await tab.getByRole('button', { name: 'Thêm vào danh mục' }).click();
      await tab.locator('.pf-item').waitFor();
      // something is held now: the form folds away and its button brings it back, at the first field
      const addCard = tab.locator('.pf-add');
      await addCard.waitFor({ state: 'hidden' });
      await tab.getByRole('button', { name: 'Thêm cổ phiếu', exact: true }).click();
      await addCard.waitFor({ state: 'visible' });
      assert.equal(await page.evaluate(() => document.activeElement.name), 't');
      await tab.locator('input[name="t"]').fill('bbb');
      await tab.getByRole('button', { name: 'Thêm vào danh mục' }).click(); // nothing else filled in
      assert.deepEqual([await addCard.isVisible(), await tab.locator('input[name="t"]').inputValue()], [true, 'bbb']);
      await tab.getByRole('button', { name: 'Huỷ' }).click();
      await addCard.waitFor({ state: 'hidden' });
      const data = await saved();
      assert.deepEqual([data.positions[0].t, data.positions[0].qty, data.positions[0].cost, data.positions[0].stop, data.positions[0].date], ['AAA', 1000, 20150, 19000, day]);
      // a second purchase of the same ticker joins the first one
      const day2 = fx.dataset.stocks[0].d.date.at(-5);
      await tab.locator('.pf-item .rowi').click();
      await tab.getByRole('button', { name: 'Mua thêm' }).click();
      assert.equal(await tab.locator('input[name="t"]').inputValue(), 'AAA');
      await tab.locator('input[name="qty"]').fill('500');
      await tab.locator('input[name="cost"]').fill('21.650');
      await tab.locator('input[name="date"]').fill(day2);
      await tab.getByRole('button', { name: 'Thêm vào danh mục' }).click();
      await tab.getByText('Các lần mua (2)').waitFor({ state: 'attached' });
      assert.equal(await tab.locator('.pf-item').count(), 1);
      const both = (await saved()).positions;
      assert.deepEqual([both.length, both[0].qty, both[0].cost, both[0].stop, both[0].date, both[0].buys.length], [1, 1500, 20650, 19000, day, 2]);
      const want = summarize(both, quotesOf(fx.dataset), { feePct: 0.03, sellPct: 0.13 });
      assert.ok((await tab.locator('.kpis').first().textContent()).includes(`${fmtNum(want.value)} đ`));
      for (const n of [want.gain, want.pnl]) assert.ok((await tab.locator('.kpis').first().textContent()).includes(fmtNum(Math.abs(n))));
      // fees: two fields, a wrong one changes nothing, one tap puts the free-commission rates back
      const fee = (name) => tab.locator(`input[name="${name}"]`);
      const setFold = tab.locator('.pf-set');
      assert.deepEqual([await setFold.evaluate((d) => d.open), await fee('fee').isVisible()], [false, false]);
      await setFold.locator('summary').click();
      assert.deepEqual([await fee('fee').inputValue(), await fee('sell').inputValue()], ['0,03', '0,13']);
      await fee('sell').fill('9');
      await tab.getByRole('button', { name: 'Lưu phí' }).click();
      assert.deepEqual((await saved()).settings, { feePct: 0.03, sellPct: 0.13, cash: 0 });
      await fee('fee').fill('0,2'); await fee('sell').fill('0,3');
      await tab.getByRole('button', { name: 'Lưu phí' }).click();
      assert.deepEqual((await saved()).settings, { feePct: 0.2, sellPct: 0.3, cash: 0 });
      await tab.getByRole('button', { name: 'Dùng mức miễn phí môi giới' }).click();
      assert.deepEqual((await saved()).settings, { feePct: 0.03, sellPct: 0.13, cash: 0 });
      assert.deepEqual([await fee('fee').inputValue(), await fee('sell').inputValue()], ['0,03', '0,13']);
      await tab.getByRole('button', { name: 'Bán', exact: true }).click(); // the panel is still open after buying more
      await tab.locator('.pf-item input[name="qty"]').fill('400');
      await tab.getByRole('button', { name: 'Ghi lệnh bán' }).click();
      await tab.getByText('Tỉ lệ thắng').waitFor();
      const after = await saved();
      assert.deepEqual([after.positions[0].qty, after.trades.length, after.trades[0].qty], [1100, 1, 400]);
      // backup: export, wipe, import back
      const [file] = await Promise.all([page.waitForEvent('download'), tab.getByRole('button', { name: 'Xuất file sao lưu' }).click()]);
      const path = await file.path();
      await page.evaluate(() => localStorage.removeItem('bo-loc:personal:v1'));
      await page.reload();
      await tab.getByText('Danh mục đang trống').waitFor();
      await tab.locator('input[type="file"]').setInputFiles({ name: 'x.json', mimeType: 'application/json', buffer: Buffer.from('{"v":1}') });
      await page.locator('#toast').waitFor();
      assert.equal(await saved(), null, 'a broken file changes nothing');
      await tab.locator('input[type="file"]').setInputFiles(path);
      await tab.locator('.pf-item').waitFor();
      // the long notes are one tap away, and a redraw keeps the fold open
      const how = tab.locator('.pf-how');
      assert.equal(await how.getByText('Nên xuất file sao lưu').isVisible(), false);
      await how.locator('summary').click();
      await tab.locator('.pf-item .rowi').click(); // redraws the tab
      assert.equal(await how.getByText('Nên xuất file sao lưu').isVisible(), true);
      assert.deepEqual(await saved(), after);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth) <= 390);
      // nothing private in the filter export or the Gist
      await page.locator('#tabs [data-tab="loc"]').click();
      const [exp] = await Promise.all([page.waitForEvent('download'), page.locator('#btn-export').click()]);
      await page.locator('#btn-sync').click();
      await page.locator('#sync-token').fill(GH_TOKEN);
      await page.locator('#btn-sync-connect').click();
      await vi(() => gh.gists.size === 1);
      const out = [await readFile(await exp.path(), 'utf8'), JSON.stringify(gh.seen)].join('\n');
      assert.doesNotMatch(out, /GHI-CHU-RIENG|20150|positions|personal/);
      await done();
    }],

    ['phone, first visit: filter and tools folded, a condition is one line until "Sua"; a reload folds the filter again, the tools stay open', async () => {
      const { page, done } = await newPage({ folds: false, viewport: { width: 390, height: 844 } });
      await unlockOk(page);
      assert.equal(await page.locator('#btn-add').isVisible(), false);
      assert.equal(await page.locator('#btn-export').isVisible(), false);
      assert.match(await page.locator('#filter-sum').textContent(), /điều kiện/);
      await page.locator('#filter-box > summary').click();
      const c = page.locator('.cond').first();
      assert.equal(await c.locator('.fields').isVisible(), false);
      assert.equal(await c.locator('.brief').isVisible(), true);
      await c.getByRole('button', { name: 'Sửa' }).click();
      assert.equal(await c.locator('.fields').isVisible(), true);
      await page.locator('#tools-box > summary').click();
      await page.reload();
      await rowsRendered(page);
      assert.equal(await page.locator('#btn-add').isVisible(), false);
      assert.equal(await page.locator('#btn-export').isVisible(), true);
      await done();
    }],

    ['picking a preset on a phone folds the conditions and shows the results; one tap opens them; a wide screen keeps them open', async () => {
      const { page, done } = await newPage({ folds: false, viewport: { width: 390, height: 844 } });
      await unlockOk(page);
      const top = async () => (await page.locator('#tbl').boundingBox()).y;
      const pick = (name) => page.locator('#presets').getByRole('button', { name }).first().click();
      const head = page.locator('#filter-box > summary');
      await head.click();
      await page.locator('.cond').first().getByRole('button', { name: 'Sửa' }).click();
      await pick('Xu hướng mạnh');
      await page.waitForFunction(() => !document.getElementById('filter-box').open);
      const n = await page.locator('.cond').count();
      assert.ok(n > 1, `${n} conditions`);
      assert.match(await page.locator('#filter-sum').textContent(), new RegExp(`\\b${n} điều kiện`));
      await rowsRendered(page);
      const folded = await top();
      await head.click();
      assert.ok(await top() > folded + 200, 'open conditions push the results down');
      assert.equal(await page.locator('.cond').first().isVisible(), true);
      assert.equal(await page.locator('.cond .fields').first().isVisible(), false, 'conditions come back as one line each');
      await done();

      const wide = await newPage({ viewport: { width: 1280, height: 800 } });
      await unlockOk(wide.page);
      await wide.page.locator('#presets').getByRole('button', { name: 'Xu hướng mạnh' }).first().click();
      assert.equal(await wide.page.locator('#btn-add').isVisible(), true);
      await wide.done();
    }],

    ['detail panel: the Back button closes it and stays on the tab; its actions keep the history clean', async () => {
      const { page, done } = await newPage({ hash: '#theo-doi', viewport: { width: 390, height: 844 } });
      await unlockOk(page); // a lookup before the data is in only shows a message
      await page.locator('#tabs [data-tab="loc"]').click();
      await page.locator('#lookup').fill('BBB');
      await page.locator('#lookup-form button').click();
      const panel = page.locator('#detail');
      await panel.waitFor();
      await page.goBack();
      await panel.waitFor({ state: 'hidden' });
      assert.equal(await page.locator('#tab-loc').isVisible(), true);
      // closing by hand uses up the same history entry
      await page.locator('#lookup-form button').click();
      await panel.getByRole('button', { name: 'Theo dõi' }).click();
      assert.match(await page.evaluate(() => document.activeElement.textContent), /Đang theo dõi/, 'focus stays on the button');
      await panel.getByRole('button', { name: 'Đóng' }).click();
      await page.waitForFunction(() => !history.state?.detail);
      await page.locator('#lookup-form button').click();
      await panel.getByRole('button', { name: 'Mở trang phân tích' }).click();
      await page.locator('#tab-ma h2').waitFor();
      assert.equal(await page.evaluate(() => document.activeElement.id), 'tab-ma', 'the keyboard moves to the new tab');
      await page.goBack();
      await page.locator('#tab-loc').waitFor();
      // reload with the panel open, open another one: one Back press is enough
      const open = async (t) => { await page.locator('#lookup').fill(t); await page.locator('#lookup-form button').click(); await panel.waitFor(); };
      await open('BBB');
      await page.reload();
      await rowsRendered(page);
      await open('AAA');
      await page.goBack();
      await panel.waitFor({ state: 'hidden' });
      // Back, Forward, open again: still one press
      await page.goForward();
      await open('BBB');
      await page.goBack();
      await panel.waitFor({ state: 'hidden' });
      assert.equal(await page.locator('#tab-loc').isVisible(), true);
      await page.goBack();
      await page.locator('#tab-theo-doi').waitFor();
      await done();
    }],

    ['industry filter: a note with an off switch sits above the results', async () => {
      const { page, done } = await newPage({ folds: false, hash: '#nganh', viewport: { width: 390, height: 844 } });
      await unlockOk(page);
      await page.locator('#tab-nganh .sec-row', { hasText: 'Công nghệ Thông tin' }).click();
      await page.getByRole('button', { name: 'Lọc trong ngành này' }).click();
      const note = page.locator('#ind-note');
      await note.waitFor();
      assert.match(await note.textContent(), /Công nghệ/);
      await page.waitForFunction(() => { const y = document.getElementById('results').getBoundingClientRect().top; return y >= 0 && y < 400; });
      await note.getByRole('button').click();
      await note.waitFor({ state: 'hidden' });
      assert.equal(JSON.parse(await page.evaluate(() => localStorage.getItem('tcbs-screener:v1'))).base.industries, undefined);
      await done();
    }],

    ['a filter edited in another tab: an unedited page takes it over, an edited one is warned before overwriting', async () => {
      const { ctx, page: a, done } = await newPage();
      await unlock(a);
      const b = await ctx.newPage();
      await b.goto(a.url());
      await rowsRendered(b);
      const gtgd = (p) => p.locator('#min-value');
      const edit = async (p, v) => { await gtgd(p).fill(v); await gtgd(p).press('Tab'); await p.locator('#btn-update').waitFor(); };
      for (const p of [a, b]) await preset(p, 'Breakout T+').click();
      a.on('dialog', (d) => d.accept());
      const asked = [];
      b.on('dialog', (d) => { asked.push(d.message()); d.dismiss(); });
      await edit(a, '1');
      await a.locator('#btn-update').click();
      await b.waitForFunction(() => document.getElementById('min-value').value === '1'); // clean page: follows
      await edit(b, '7');
      await edit(a, '2');
      await a.locator('#btn-update').click();
      await b.getByText('vừa được sửa ở tab hoặc máy khác').first().waitFor();
      assert.equal(await gtgd(b).inputValue(), '7', 'unsaved edits are kept');
      await b.locator('#btn-update').click();
      assert.match(asked.at(-1), /Bản vừa sửa ở tab hoặc máy khác sẽ mất/);
      await b.locator('#btn-revert').click();
      assert.equal(await gtgd(b).inputValue(), '2');
      // undoing the edit by hand also takes the newer version
      await edit(b, '7');
      await edit(a, '3');
      await a.locator('#btn-update').click();
      await b.getByText('vừa được sửa ở tab hoặc máy khác').first().waitFor();
      await gtgd(b).fill('2'); await gtgd(b).press('Tab');
      await b.waitForFunction(() => document.getElementById('min-value').value === '3');
      // a stored set of a later version, with a condition this one does not know, must not stop the page
      await b.evaluate(() => {
        const k = 'bo-loc:presets:v1'; const o = JSON.parse(localStorage.getItem(k));
        const c = { id: 'x', type: 'futureType', on: true };
        o.presets.push({ id: 'u-new', name: 'Mới', base: { exchanges: ['HOSE'], minValueBn: 1 }, conditions: [c] });
        localStorage.setItem(k, JSON.stringify(o));
        const s = JSON.parse(localStorage.getItem('tcbs-screener:v1')); s.open = { ...s.open, id: 'u-new', builtIn: false };
        localStorage.setItem('tcbs-screener:v1', JSON.stringify(s));
      });
      await b.reload();
      await rowsRendered(b);
      await done();
    }],

    ['prices typed in thousands, old error messages, typed notes on reload, broken private data', async () => {
      const { page, done } = await newPage({ hash: '#theo-doi' });
      await unlock(page);
      const w = page.locator('#tab-theo-doi');
      await w.locator('[data-key="add"]').fill('AAA');
      await w.locator('[data-key="add-btn"]').click();
      await w.locator('[data-key="row:AAA"]').click();
      const above = w.locator('[data-key="above:AAA"]');
      await above.fill('900.000'); await above.press('Tab');
      await above.fill('48'); await above.press('Tab');
      assert.match(await w.locator('.err').allTextContents().then((x) => x.join()), /Thấp quá.*mức cũ 900\.000/);
      assert.equal(JSON.parse(await page.evaluate(() => localStorage.getItem('bo-loc:personal:v1'))).watch[0].above, 900000);
      await w.locator('[data-key="note:AAA"]').fill('đang gõ dở');
      await page.reload();
      await w.locator('[data-key="row:AAA"]').click();
      assert.equal(await w.locator('[data-key="note:AAA"]').inputValue(), 'đang gõ dở');
      // switching apps in the middle of a price keeps the field as typed and saves nothing
      const hide = () => page.evaluate(() => { Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true }); document.dispatchEvent(new Event('visibilitychange')); delete document.visibilityState; });
      await above.fill('4835'); await hide();
      assert.equal(await above.inputValue(), '4.835');
      assert.equal(JSON.parse(await page.evaluate(() => localStorage.getItem('bo-loc:personal:v1'))).watch[0].above, 900000);
      await above.fill('900.000'); await above.press('Tab');
      // the message of a failed search does not follow to the next ticker
      await page.locator('#tabs [data-tab="ma"]').click();
      await page.locator('#ticker-q').fill('ZZZ'); await page.locator('#ticker-q').press('Enter');
      await page.locator('#ticker-err').waitFor();
      await page.evaluate(() => { location.hash = '#ma/BBB'; });
      await page.locator('#tab-ma h2').waitFor();
      assert.equal(await page.locator('#ticker-err').isVisible(), false);
      // a sale typed in thousands is asked about
      await page.evaluate(() => {
        const o = JSON.parse(localStorage.getItem('bo-loc:personal:v1'));
        o.positions = [{ id: 'p1', t: 'AAA', qty: 100, cost: 20000, date: '2026-01-05' }, { id: 'p2', t: 'BBB', qty: -5, cost: 1, date: 'x' }];
        localStorage.setItem('bo-loc:personal:v1', JSON.stringify(o)); location.hash = '#danh-muc';
      });
      await page.reload();
      const d = page.locator('#tab-danh-muc');
      await page.locator('#personal-note', { hasText: 'mục bị hỏng' }).waitFor();
      const [raw] = await Promise.all([page.waitForEvent('download'), page.locator('#personal-note').getByRole('button', { name: 'Tải bản gốc' }).click()]);
      assert.match(await readFile(await raw.path(), 'utf8'), /"qty":-5/);
      page.once('dialog', (x) => x.accept());
      await page.locator('#personal-note').getByRole('button', { name: 'Xoá bản cất' }).click();
      await page.locator('#personal-note').waitFor({ state: 'hidden' });
      await page.reload();
      await d.locator('.pf-item').waitFor();
      assert.equal(await page.locator('#personal-note').isVisible(), false, 'gone for good');
      await d.locator('.pf-item .rowi').click();
      await d.getByRole('button', { name: 'Bán', exact: true }).click();
      await d.locator('.pf-item input[name="price"]').fill('25');
      const asked = [];
      page.once('dialog', (x) => { asked.push(x.message()); x.dismiss(); });
      await d.getByRole('button', { name: 'Ghi lệnh bán' }).click();
      assert.match(asked[0] ?? '', /Đơn vị có đúng là đồng không/);
      assert.equal(JSON.parse(await page.evaluate(() => localStorage.getItem('bo-loc:personal:v1'))).trades.length, 0);
      await done();
    }],

    ['broken private data and no room for a copy: nothing is saved until the original has been downloaded', async () => {
      const init = () => {
        const bad = JSON.stringify({ v: 1, watch: [], positions: [{ id: 'p', t: 'AAA', qty: -5 }], trades: [], settings: { feePct: 0.5 } });
        if (localStorage.getItem('bo-loc:personal:v1') === null) localStorage.setItem('bo-loc:personal:v1', bad);
        const set = Storage.prototype.setItem;
        Storage.prototype.setItem = function (k, v) { if (k.startsWith('bo-loc:personal:bad')) throw new Error('quota'); return set.call(this, k, v); };
      };
      const { page, done } = await newPage({ hash: '#ma/AAA', init });
      await unlock(page);
      const stored = () => page.evaluate(() => localStorage.getItem('bo-loc:personal:v1'));
      const follow = page.locator('#tab-ma [data-key="follow"]');
      await follow.click();
      assert.match(await page.locator('#toast').textContent(), /Chưa lưu được/);
      assert.match(await stored(), /"qty":-5/);
      await Promise.all([page.waitForEvent('download'), page.locator('#personal-note').getByRole('button', { name: 'Tải bản gốc' }).click()]);
      await follow.click();
      assert.deepEqual(JSON.parse(await stored()).watch.map((x) => x.t), ['AAA']);
      await done();
    }],

    ['storage blocked by the browser: the page says that nothing survives a reload', async () => {
      const { page, done } = await newPage({ folds: false, hash: '#danh-muc', init: () => Object.defineProperty(window, 'localStorage', { get() { throw new Error('denied'); } }) });
      await page.locator('#personal-note', { hasText: 'chặn lưu trữ' }).waitFor();
      await page.locator('#tabs [data-tab="nganh"]').click();
      await page.locator('#personal-note').waitFor({ state: 'hidden' });
      await done();
    }],

    ['encrypted sync of watchlist and portfolio: off by default, on with a passphrase, second device gets it, conflict shown, forgotten passphrase', async () => {
      const gh = fakeGithub();
      const PASS = 'mat khau dong bo e2e';
      const P = 'bo-loc:personal:v1';
      const file = () => [...gh.gists.values()][0]?.files['bo-loc-rieng.enc']?.content ?? null;
      const stored = (page) => page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? 'null'), P);
      const synced = (page) => page.waitForFunction(() => /^Đã đồng bộ lúc \d\d:\d\d$/.test(document.querySelector('#sync-status').textContent));
      const msg = (page, text) => page.locator('#sync-msg', { hasText: text }).waitFor();
      const open = async (seed) => {
        const d = await newPage({ hash: '#theo-doi', init: seed });
        d.page.setDefaultTimeout(10000);
        await d.ctx.route('https://api.github.com/**', gh.handler);
        await unlock(d.page);
        await d.page.locator('#tab-theo-doi').getByRole('button', { name: 'Đồng bộ sang máy khác' }).click(); // leads to the panel
        await d.page.locator('#sync-token').fill(GH_TOKEN);
        await d.page.locator('#btn-sync-connect').click();
        await synced(d.page);
        return d;
      };
      const enable = async (page, pass) => { await page.locator('#psync-pass').fill(pass); await page.locator('#btn-psync-on').click(); };
      const now = async (page) => { await page.locator('#tabs [data-tab="loc"]').click(); await page.locator('#btn-sync-now').click(); };

      const d1 = await open(() => { if (!localStorage.getItem('bo-loc:personal:v1')) localStorage.setItem('bo-loc:personal:v1', JSON.stringify({ v: 1, watch: [{ t: 'AAA', note: 'GHI-CHU-RIENG', above: null, below: null, addedAt: '2026-12-01' }], positions: [{ id: 'p1', t: 'AAA', qty: 100, cost: 20150, date: '2026-12-01', stop: null, target: null, note: '' }], trades: [], settings: { feePct: 0.5 } })); });
      assert.equal(file(), null, 'nothing private before it is turned on');
      await enable(d1.page, 'ngan');
      await msg(d1.page, 'ít nhất 8');
      await enable(d1.page, PASS);
      await msg(d1.page, 'Đã bật và đồng bộ xong');
      assert.ok(file());

      const d2 = await open();
      await enable(d2.page, 'sai mat khau roi');
      await msg(d2.page, 'Sai mật khẩu');
      assert.equal(await stored(d2.page), null);
      await enable(d2.page, PASS);
      await msg(d2.page, 'Đã bật và đồng bộ xong');
      await d2.page.locator('#tabs [data-tab="danh-muc"]').click();
      await d2.page.locator('#tab-danh-muc', { hasText: 'được mã hoá và đồng bộ' }).waitFor();
      assert.equal((await stored(d2.page)).positions[0].cost, 20150);

      // The same field changed on both sides: the newer edit wins and the page says so.
      const setQty = (page, qty) => page.evaluate(([k, q]) => { const s = JSON.parse(localStorage.getItem(k)); s.positions[0].qty = q; localStorage.setItem(k, JSON.stringify(s)); }, [P, qty]);
      await setQty(d1.page, 200); const before = file(); await now(d1.page); await vi(() => file() !== before);
      await setQty(d2.page, 300); await now(d2.page);
      const note = d2.page.locator('#personal-note');
      await d2.page.locator('#tabs [data-tab="danh-muc"]').click();
      await note.locator('li', { hasText: 'AAA' }).waitFor();
      await note.getByRole('button', { name: 'Đã xem' }).click();
      await note.waitFor({ state: 'hidden' });

      // An edit made in the page is pushed by itself.
      await d2.page.evaluate(() => { location.hash = '#ma/AAA'; });
      const sent = file();
      d2.page.once('dialog', (d) => d.accept()); // the ticker has a note, so the page asks first
      await d2.page.locator('#tab-ma [data-key="follow"]').click();
      await vi(() => file() !== sent);
      assert.deepEqual((await stored(d2.page)).watch, []);

      const sentText = gh.seen.map((r) => r.body).join();
      for (const s of ['GHI-CHU-RIENG', '20150', 'positions', PASS]) assert.ok(!sentText.includes(s), `plain text on the wire: ${s}`);
      assert.ok(!(await d1.page.evaluate(() => JSON.stringify(localStorage))).includes(PASS));

      await d1.page.locator('#tabs [data-tab="loc"]').click();
      d1.page.once('dialog', (d) => d.accept());
      await d1.page.locator('#btn-psync-drop').click();
      await msg(d1.page, 'Đã xoá bản mã hoá');
      assert.equal(file(), null);
      assert.equal((await stored(d1.page)).positions.length, 1);
      await now(d2.page);
      await d2.page.locator('#psync-error', { hasText: 'đã bị xoá' }).waitFor();
      assert.equal((await stored(d2.page)).positions.length, 1);
      await d1.done(); await d2.done();
    }],

    ['score filter: rows equal Node, score columns, off switch, not saved with the filter, fits 360px', async () => {
      const { page, done } = await newPage({ viewport: { width: 360, height: 780 } });
      await unlockOk(page);
      page.once('dialog', (d) => d.accept());
      await page.locator('#btn-clear-all').click(); // no condition: every ticker in scope
      await page.waitForFunction(() => document.querySelectorAll('.cond').length === 0);
      const all = await tickers(page);
      const saved = () => page.evaluate(() => localStorage.getItem('tcbs-screener:v1'));
      const savedBefore = await saved();
      const heads = () => page.locator('#tbl thead th').allTextContents();
      assert.ok(!(await heads()).some((x) => /^Điểm/.test(x)));
      const of = createScorer(fx.dataset);
      const want = (f) => filterByScore(all.map((t) => ({ t })), normScoreFilter(f), of);
      await page.locator('#score-filter summary').click();
      const pickLevel = (k, v) => page.locator(`#score-row select[data-score="${k}"]`).selectOption(v);
      let told = 0; let cut = 0;
      for (const f of [{ technical: '6' }, { technical: 'noweak' }, { technical: 'all' }, { valuation: '6' }, { quality: '6' }, { quality: '6', technical: '6' }]) {
        for (const k of ['valuation', 'quality', 'technical']) await pickLevel(k, f[k] ?? '');
        const exp = want(f);
        assert.deepEqual(await tickers(page), exp.rows.map((r) => r.t).sort(), JSON.stringify(f));
        assert.equal(await page.locator('#count').textContent(), `${exp.rows.length}/${all.length} mã`);
        const notes = await page.locator('#notes').textContent();
        assert.equal(notes.includes(`${exp.noData} mã bị loại vì chưa đủ số liệu để chấm điểm`), exp.noData > 0);
        told += exp.noData; if (exp.rows.length && exp.dropped + exp.noData) cut += 1;
      }
      assert.ok(told > 0 && cut > 0, 'the fixture must have both cases, or the scenario proves nothing');
      const at = (await heads()).indexOf('RSI'); // the score columns sit right before it, after the condition columns
      assert.deepEqual((await heads()).slice(at - 3, at), ['Điểm định giá', 'Điểm chất lượng', 'Điểm kỹ thuật']);
      await page.locator('#tbl thead button[data-sort="s:technical"]').click();
      assert.equal(await page.locator('#tbl thead th[aria-sort="descending"]').textContent(), 'Điểm kỹ thuật');
      assert.equal(await saved(), savedBefore);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth) <= 360);
      await page.locator('#btn-score-off').click();
      assert.deepEqual(await tickers(page), all);
      assert.ok(!(await heads()).some((x) => /^Điểm/.test(x)));
      await done();
    }],
    ['screen slid down after the keyboard closed (iOS 26): header and tab bar follow, and go back', async () => {
      const { page, done } = await newPage({ viewport: { width: 390, height: 780 } });
      await unlockOk(page);
      const slide = (y) => page.evaluate((v) => {
        Object.defineProperty(visualViewport, 'offsetTop', { configurable: true, get: () => v });
        visualViewport.dispatchEvent(new Event('resize'));
        return new Promise((ok) => setTimeout(() => ok({ // measured once it settles
          bar: document.getElementById('tabs').getBoundingClientRect().bottom, screen: innerHeight,
          top: document.querySelector('.top').getBoundingClientRect().top,
        }), 400));
      }, y);
      let r = await slide(0);
      assert.equal(r.bar, r.screen);
      assert.equal(r.top, 0);
      r = await slide(45);
      assert.equal(r.bar, r.screen + 45);
      assert.equal(r.top, 45);
      await page.evaluate(() => { location.hash = '#ma'; });
      await page.locator('#tab-ma input').first().focus(); // keyboard open again: hands off
      r = await slide(45);
      assert.equal(r.bar, r.screen);
      await page.evaluate(() => document.activeElement.blur());
      r = await slide(0);
      assert.equal(r.bar, r.screen);
      await done();
    }],

    ['phone frame: only the page between the two bars scrolls, each tab keeps its place, and a wide screen scrolls as before', async () => {
      const { page, done } = await newPage({ viewport: { width: 390, height: 780 } });
      await unlockOk(page);
      const at = () => page.evaluate(() => {
        const box = (s) => document.querySelector(s).getBoundingClientRect();
        const el = document.getElementById('page');
        return { doc: scrollY, docRoom: document.scrollingElement.scrollHeight - innerHeight, y: el.scrollTop, room: el.scrollHeight - el.clientHeight,
          top: box('.top').top, gap: box('#page').top - box('.top').bottom, bar: box('#tabs').bottom - innerHeight, seam: box('#page').bottom - box('#tabs').top,
          foot: box('footer').bottom - box('#tabs').top };
      });
      const still = (r, why) => assert.deepEqual([r.doc, r.docRoom, r.top, r.gap, r.bar, r.seam], [0, 0, 0, 0, 0, 0], why);
      still(await at(), 'at rest');
      await page.mouse.move(195, 400);
      await page.mouse.wheel(0, 500);
      await page.waitForFunction(() => document.getElementById('page').scrollTop > 0);
      still(await at(), 'after a scroll');
      await page.evaluate(() => { document.getElementById('page').scrollTop = 1e6; });
      const end = await at();
      assert.ok(end.y > 0 && Math.abs(end.y - end.room) <= 1 && Math.abs(end.foot) <= 1, 'the last line ends right above the tab bar');
      await page.evaluate(() => { document.getElementById('page').scrollTop = 120; });
      await page.locator('#tabs a[href="#nganh"]').click();
      await page.waitForFunction(() => document.getElementById('page').scrollTop === 0);
      await page.locator('#tabs a[href="#loc"]').click();
      await page.waitForFunction(() => document.getElementById('page').scrollTop === 120);
      await page.locator('#tabs a[href="#loc"]').click(); // the open tab again: back to the top
      await page.waitForFunction(() => document.getElementById('page').scrollTop === 0);
      await page.setViewportSize({ width: 1280, height: 700 });
      await page.evaluate(() => scrollTo(0, 200));
      assert.deepEqual(await page.evaluate(() => [scrollY, document.getElementById('page').scrollTop, document.querySelector('.top').getBoundingClientRect().top]), [200, 0, 0]);
      await done();
    }],
    ['dark mode is on before the page draws (no white flash on a reload)', async () => {
      const { page, done } = await newPage({ viewport: { width: 390, height: 780 }, allow: [/main\.js|ERR_FAILED/] });
      await page.evaluate(() => localStorage.setItem('tcbs-screener:theme', 'dark'));
      await page.route('**/src/ui/main.js', (r) => r.abort()); // only the small script in <head> is left
      await page.reload();
      assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'dark');
      await done();
    }],
    ['Danh muc: money, prices and quantities get their thousands dots while typed; percentages do not', async () => {
      const { page, done } = await newPage({ viewport: { width: 390, height: 780 } });
      await unlockOk(page);
      await page.evaluate(() => { location.hash = '#danh-muc'; });
      await page.locator('.pf-size summary').click();
      const box = (name) => page.locator(`.pf-size input[name="${name}"]`);
      await box('capital').pressSequentially('100000000');
      assert.equal(await box('capital').inputValue(), '100.000.000');
      await box('capital').press('Backspace');
      assert.equal(await box('capital').inputValue(), '10.000.000');
      await box('capital').evaluate((el) => el.setSelectionRange(2, 2));
      await box('capital').pressSequentially('5');
      assert.equal(await box('capital').inputValue(), '105.000.000');
      assert.equal(await box('capital').evaluate((el) => el.selectionStart), 3, 'the caret stays where the user types');
      await box('risk').fill('');
      await box('risk').pressSequentially('0,5');
      assert.equal(await box('risk').inputValue(), '0,5');
      await done();
    }],

    ['Loc: the "one condition short" fold opens by itself at 0 rows, opens a stock, and keeps the choice of the user', async () => {
      const { page, done } = await newPage({ viewport: { width: 360, height: 780 } });
      await unlock(page);
      await preset(page, 'Breakout T+').click();
      await rowsRendered(page);
      const box = page.locator('#near-box');
      assert.equal(await box.evaluate((el) => el.open), false, 'closed while there are results');
      // The numbers on screen are the ones the pure function gives.
      await box.locator('summary').first().click();
      const set = PRESETS.find((p) => p.name === 'Breakout T+');
      const near = nearMiss(fx.dataset, set.conditions, set.base);
      assert.ok(near.total > 0, 'the fixture has near misses');
      await page.waitForFunction((want) => document.querySelector('#near-sum').textContent === want, `${near.total} mã`); // `toggle` fires a moment after the click
      assert.deepEqual(await box.locator('.near-group > summary b').allTextContents(), near.groups.map((g) => `+${g.stocks.length} mã`));
      const first = near.groups[0].stocks[0].t;
      await box.locator(`[data-near="${first}"]`).click();
      await page.locator('#detail').waitFor();
      assert.match(await page.locator('#detail').textContent(), new RegExp(first));
      await page.goBack();
      await page.locator('#detail').waitFor({ state: 'hidden' });
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth) <= 360);
      await done();
      // A set nothing matches: open without a click; closed by hand it stays closed.
      const two = await newPage({ viewport: { width: 360, height: 780 } });
      await unlock(two.page);
      const none = shownBuiltins(listPresets(null)).find((p) => screen(fx.dataset, p.conditions, p.base).rows.length === 0 && p.conditions.filter((c) => c.on).length > 1);
      assert.ok(none, 'one built-in set matches nothing in the fixture');
      await preset(two.page, none.name).click();
      await two.page.waitForFunction(() => document.querySelector('#near-box').open);
      await two.page.locator('#near-box > summary').click();
      await preset(two.page, 'Breakout T+').click();
      await rowsRendered(two.page);
      await preset(two.page, none.name).click();
      await two.page.waitForFunction((s) => document.querySelectorAll(s).length === 0, rowsSel);
      assert.equal(await two.page.locator('#near-box').evaluate((el) => el.open), false);
      await two.done();
    }],

    ['Theo doi: each watched stock says which sets it passes now', async () => {
      const { page, done } = await newPage({ hash: '#theo-doi', viewport: { width: 390, height: 844 } });
      await unlock(page);
      for (const t of ['AAA', 'FFF']) { await page.locator('#tab-theo-doi [data-key="add"]').fill(t); await page.locator('#tab-theo-doi [data-key="add-btn"]').click(); await page.locator(`[data-key="row:${t}"]`).waitFor(); }
      const { names } = passingSets(fx.dataset, shownBuiltins(listPresets(null)), ['AAA', 'FFF']);
      assert.ok(names.get('AAA')?.includes('Breakout T+'));
      assert.match(await page.locator('#tab-theo-doi').textContent(), new RegExp(`Lọt ${names.get('AAA').length} bộ lọc`));
      for (const t of ['AAA', 'FFF']) {
        await page.locator(`[data-key="row:${t}"]`).click();
        const want = `Bộ lọc đang lọt: ${names.get(t)?.join(', ') || 'không bộ nào'}`;
        await page.locator('.watch-sets', { hasText: want }).first().waitFor();
      }
      assert.match(await page.locator('#tab-theo-doi').textContent(), /P\/E/);
      const wf = page.locator('.seg.watch-filter');
      assert.equal(await wf.isVisible(), true);
      await wf.locator('[data-key="filter:hit"]').click();
      await page.locator('.watch-filter-empty').waitFor({ state: 'visible' });
      await wf.locator('[data-key="filter:all"]').click();
      await page.locator('[data-key="row:AAA"]').waitFor({ state: 'visible' });
      assert.match(await page.locator('#tab-theo-doi').textContent(), /lọt nhiều bộ không có nghĩa là chắc chắn hơn/);
      await done();
    }],

    ['Danh muc: the share calculator answers from typed numbers, warns, clears a stale answer and saves nothing', async () => {
      const { page, done } = await newPage({ hash: '#danh-muc', viewport: { width: 360, height: 780 } });
      await unlock(page);
      const box = page.locator('.pf-size');
      await box.locator('summary').click();
      const put = (k, v) => box.locator(`input[name="${k}"]`).fill(v);
      const go = () => box.getByRole('button', { name: 'Tính', exact: true }).click();
      const before = await page.evaluate(() => JSON.stringify(localStorage));
      await go();
      await box.getByText('Cần nhập ô này.').first().waitFor();
      await put('capital', '100.000.000'); await put('entry', '50.000'); await put('stop', '47.000');
      await go();
      const r = positionSize({ capital: 1e8, riskPct: 1, entry: 50000, stop: 47000, fees: emptyPersonal().settings });
      await box.getByText(`${r.qty} cp`, { exact: true }).waitFor();
      await box.getByText(/Nếu kẹt sàn 3 phiên.*biên độ 7% của HOSE vì chưa biết/).waitFor();
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth) <= 360);
      await put('stop', '49.500');
      assert.equal(await box.locator('[role="status"]').textContent(), '', 'a changed number clears the old answer');
      await go();
      await box.getByText(/quá mức 30% một mã/).waitFor();
      await put('capital', '1.000.000');
      await go();
      await box.getByText(/Chưa đủ 1 lô 100 cp/).waitFor();
      await put('stop', '51.000');
      await go();
      await box.getByText('Phải thấp hơn giá mua.').waitFor();
      // a ticker fills in its last close, over a price typed for something else; a price typed after that stays
      await put('code', 'aaa');
      assert.equal(await box.locator('input[name="entry"]').inputValue(), fmtNum(quotesOf(fx.dataset).get('AAA').price));
      await put('entry', '20.000'); await put('stop', '19.000');
      assert.equal(await box.locator('input[name="entry"]').inputValue(), '20.000');
      assert.equal(await page.evaluate(() => JSON.stringify(localStorage)), before, 'nothing typed here is stored');
      // saving cash waiting to buy stores it and auto-fills Tổng vốn when not edited manually
      await page.locator('#tab-danh-muc input[data-key="cash"]').fill('50.000.000');
      await page.locator('#tab-danh-muc [data-key="cash-save"]').click();
      await page.waitForFunction(() => (JSON.parse(localStorage.getItem('bo-loc:personal:v1') || '{}').settings?.cash ?? 0) === 50000000);
      await box.locator('input[name="capital"]').fill('');
      await page.reload();
      await page.locator('#tab-danh-muc [data-key="cash-summary"]').waitFor();
      await box.locator('summary').click();
      assert.equal(await box.locator('input[name="capital"]').inputValue(), '50.000.000');
      await done();
    }],
    ['Risk flags: chips in the filter table and in Danh muc, explained in the Ma tab, no sideways overflow at 390 px', async () => {
      const { page, done } = await newPage({ hash: '#danh-muc', viewport: { width: 390, height: 844 } });
      await unlock(page);
      const wide = () => page.evaluate(() => document.documentElement.scrollWidth);
      const labels = ['Dòng tiền âm', 'Ít lãi cốt lõi'];
      const tab = page.locator('#tab-danh-muc');
      const put = { t: 'BBB', qty: '100', cost: fmtNum(quotesOf(fx.dataset).get('BBB').price), date: fx.dataset.stocks[0].d.date.at(-5) };
      await tab.getByRole('button', { name: 'Thêm cổ phiếu', exact: true }).click();
      for (const [k, v] of Object.entries(put)) await tab.locator(`input[name="${k}"]`).first().fill(v);
      await tab.getByRole('button', { name: 'Thêm vào danh mục' }).click();
      for (const x of labels) await page.locator('#tab-danh-muc .chip.warn', { hasText: x }).first().waitFor();
      assert.ok(await wide() <= 390);
      await page.evaluate(() => { location.hash = '#loc'; });
      await preset(page, 'Breakout T+').click();
      const cell = (t) => page.locator('td.tk:visible', { hasText: t }).first();
      await cell('BBB').waitFor();
      assert.deepEqual(await cell('BBB').locator('.chip.warn').allTextContents(), labels);
      assert.equal(await cell('AAA').locator('.chip.warn').count(), 0);
      assert.ok(await wide() <= 390);
      await page.evaluate(() => { location.hash = '#ma/BBB'; });
      const list = page.locator('#tab-ma .risk-flags');
      await list.waitFor();
      assert.equal(await list.locator('li').count(), 2);
      assert.match(await list.textContent(), /chi ra nhiều hơn tiền thu về.*góp 32,0% lợi nhuận/s);
      assert.ok(await wide() <= 390);
      await done();
    }],
    ['Loc: set counts match the results, the jump button leads to them, the whole row opens the sheet, the sheet steps through the list', async () => {
      const { ctx, page, done } = await newPage({ folds: false, viewport: { width: 390, height: 844 } });
      await ctx.grantPermissions(['clipboard-read', 'clipboard-write']);
      await unlockOk(page);
      const btns = page.locator('[data-preset]:visible');
      const uncounted = () => page.evaluate(() => [...document.querySelectorAll('[data-preset]')].filter((x) => x.checkVisibility() && x.dataset.n === undefined).map((x) => x.dataset.preset).sort().join());
      const until = async (want) => { const end = Date.now() + 15000; while (await uncounted() !== want) { assert.ok(Date.now() < end, `uncounted: ${await uncounted()}, not ${want}`); await page.waitForTimeout(50); } };
      // Sets on weekly or monthly bars stay without a number until such a set is opened: the bars are a separate download.
      await until('cycleTurn,tightBase,vcp');
      await page.locator('[data-preset="tightBase"]').click();
      await until('');
      let best = null;
      for (let i = 0; i < await btns.count(); i++) {
        await btns.nth(i).click();
        const n = Number(await btns.nth(i).getAttribute('data-n'));
        await page.waitForFunction((x) => parseInt(document.querySelector('#count').textContent, 10) === x, n);
        if (!best || n > best.n) best = { i, n };
      }
      assert.ok(best.n >= 2, 'the fixture needs a set with at least two results');
      await btns.nth(best.i).click();
      await page.setViewportSize({ width: 390, height: 600 });
      await page.locator('#page').evaluate((el) => { el.scrollTop = 0; });
      const jump = page.locator('#jump');
      await jump.waitFor();
      assert.equal(await jump.textContent(), `Xem ${best.n} mã ↓`);
      await page.evaluate(() => { location.hash = '#danh-muc'; });
      await jump.waitFor({ state: 'hidden' });
      await page.evaluate(() => { location.hash = '#loc'; });
      await jump.waitFor();
      await jump.click();
      await jump.waitFor({ state: 'hidden' });
      assert.equal(await page.evaluate(() => document.activeElement.id), 'results');
      const order = await page.locator('#tbl tbody tr[data-t]').evaluateAll((l) => l.map((r) => r.dataset.t));
      await page.locator('#btn-copy').click();
      await page.getByText(`Đã chép ${order.length} mã.`).waitFor();
      assert.equal(await page.evaluate(() => navigator.clipboard.readText()), order.join(', '));
      await page.locator('#tbl tbody tr[data-t]').first().locator('td').nth(2).click();
      const sheet = page.locator('#detail');
      await sheet.waitFor();
      assert.match(await sheet.locator('.steps-at').textContent(), new RegExp(`1/${order.length}`));
      await sheet.locator('[data-key="next"]').click();
      await page.waitForFunction((n) => document.querySelector('#detail .steps-at').textContent.includes(`2/${n}`), order.length);
      assert.equal(await page.evaluate(() => document.activeElement.dataset.key), 'next', 'the focus stays on the button');
      await sheet.getByRole('button', { name: 'Mở trang phân tích' }).click();
      await page.waitForFunction((t) => location.hash === `#ma/${t}`, order[1]);
      assert.match(await page.locator('#tab-ma .steps-at').first().textContent(), new RegExp(`2/${order.length}`));
      await done();
    }],
    ['Ma: the back button returns to the list a ticker was opened from, at the old scroll position, also after stepping and after a reload', async () => {
      const data = cleanPersonal({ v: 1, trades: [], settings: {}, positions: [],
        watch: ['AAA', 'BBB', 'CCC'].map((t, i) => ({ t, note: '', above: null, below: null, addedAt: i + 1 })) }).data;
      const { page, done } = await newPage({ folds: false, hash: '#theo-doi', viewport: { width: 360, height: 420 }, isMobile: true, hasTouch: true });
      await page.evaluate((x) => localStorage.setItem('bo-loc:personal:v1', JSON.stringify(x)), data);
      await page.reload();
      await unlockOk(page);
      const at = (hash) => page.waitForFunction((x) => (location.hash || '#loc') === x, hash);
      const back = page.locator('.ma-back');
      const says = async (text) => {
        await page.waitForFunction((x) => document.querySelector('.ma-back')?.textContent === x, text).catch(async (err) => {
          const seen = await page.evaluate(() => JSON.stringify({ back: document.querySelector('.ma-back')?.textContent, state: history.state, hash: location.hash, entries: history.length, lock: !document.querySelector('#lock').hidden }));
          throw new Error(`waiting for "${text}", the page has ${seen}`, { cause: err });
        });
        assert.equal(await back.isVisible(), true);
      };
      const top = () => page.evaluate(() => document.querySelector('#page').scrollTop);
      // Theo doi -> ticker -> next ticker -> reload -> back to the list where it was
      await page.locator('[data-key="open:BBB"]').waitFor();
      await page.evaluate(() => { document.querySelector('#page').scrollTop = 150; });
      const was = await top();
      assert.ok(was > 100, 'the list is long enough to scroll');
      await page.evaluate(() => document.querySelector('[data-key="open:BBB"]').click());
      await at('#ma/BBB');
      await says('‹ Theo dõi');
      const box = await back.boundingBox();
      assert.ok(box.height >= 44 && box.width >= 44, 'big enough for a thumb');
      assert.equal(await page.evaluate(() => document.querySelector('#page').scrollWidth <= innerWidth), true, 'nothing sticks out at 360 px');
      await page.locator('.ma-top [data-key="next"]').click();
      await at('#ma/CCC');
      await page.waitForFunction(() => document.querySelector('.steps-t')?.textContent === 'CCC'); // the button says the same as before the step: wait for the new page itself
      await says('‹ Theo dõi');
      await page.reload();
      await says('‹ Theo dõi');
      // a ticker opened from a ticker: back to that ticker, with its place in the list, then to the list
      await page.locator('.recent-list button', { hasText: 'BBB' }).click();
      await at('#ma/BBB');
      await says('‹ CCC');
      await back.click();
      await at('#ma/CCC');
      await says('‹ Theo dõi');
      await back.click();
      await at('#theo-doi');
      await page.evaluate(() => document.querySelector('[data-key="open:AAA"]').click());
      await at('#ma/AAA');
      await page.evaluate(() => { document.querySelector('#page').scrollTop = 0; });
      await back.click();
      await at('#theo-doi');
      // the same list position, without a reload in between
      await page.evaluate(() => { document.querySelector('#page').scrollTop = 150; });
      await page.evaluate(() => document.querySelector('[data-key="open:BBB"]').click());
      await at('#ma/BBB');
      await page.locator('.recent-list button', { hasText: 'AAA' }).click();
      await at('#ma/AAA');
      await says('‹ BBB');
      await back.click();
      await at('#ma/BBB');
      assert.equal(await page.locator('.ma-top .steps-at').textContent(), 'BBB2/3 · Đang theo dõi', 'the step bar comes back with the ticker');
      await back.click();
      await at('#theo-doi');
      await page.waitForFunction((y) => document.querySelector('#page').scrollTop === y, was);
      await done();
      // from the filter results through the sheet; a ticker page opened by its address has nothing to go back to
      const two = await newPage({ folds: false, viewport: { width: 390, height: 844 } });
      await unlockOk(two.page);
      await two.page.locator('#tbl tbody tr[data-t]').first().locator('td').nth(2).click();
      await two.page.getByRole('button', { name: 'Mở trang phân tích' }).click();
      await two.page.waitForFunction(() => document.querySelector('.ma-back')?.textContent === '‹ Lọc');
      await two.page.getByRole('button', { name: 'Quay lại Lọc' }).click();
      await two.page.waitForFunction(() => location.hash !== '' ? location.hash === '#loc' : true);
      await two.page.locator('#tbl tbody tr[data-t]').first().waitFor();
      assert.equal(await two.page.locator('#detail').isVisible(), false, 'the sheet stays closed');
      await two.done();
      const three = await newPage({ folds: false, hash: '#ma/AAA', viewport: { width: 390, height: 844 } });
      await unlockOk(three.page);
      await three.page.locator('#tab-ma h2').waitFor();
      assert.equal(await three.page.locator('.ma-back').isVisible(), false);
      await three.done();
    }],
    ['Ma: recently opened tickers come back with one tap, survive a reload and can be forgotten', async () => {
      const { page, done } = await newPage({ folds: false, viewport: { width: 390, height: 844 } });
      await unlockOk(page);
      const names = await page.locator('#tbl tbody tr[data-t]').evaluateAll((l) => l.slice(0, 2).map((r) => r.dataset.t));
      for (const t of names) {
        await page.evaluate((x) => { location.hash = `#ma/${x}`; }, t);
        await page.locator('#tab-ma').getByText(t, { exact: true }).first().waitFor();
      }
      const chip = page.locator('.recent-list button', { hasText: names[0] });
      await chip.waitFor();
      await page.reload();
      await chip.waitFor();
      await chip.click();
      await page.waitForFunction((t) => location.hash === `#ma/${t}`, names[0]);
      await page.locator('.recent-list button', { hasText: names[1] }).waitFor();
      await page.getByRole('button', { name: 'Xoá danh sách vừa xem' }).click();
      await page.locator('.recent').waitFor({ state: 'hidden' });
      assert.equal(await page.locator('.recent-list button').isVisible().catch(() => false), false);
      await done();
    }],
    ...[[390, 844], [1280, 800]].map(([width, height]) => [`Pinned tops at ${width} px: the sheet and the ticker tab keep their buttons while scrolling, a tapped ticker in Theo doi opens its page`, async () => {
      const { page, done } = await newPage({ folds: false, viewport: { width, height } });
      await unlockOk(page);
      const topOf = (sel) => page.locator(sel).evaluate((el) => Math.round(el.getBoundingClientRect().top));
      // the address changes a moment before the page is redrawn, so wait for the drawn page
      const drawnAtTop = (t) => page.waitForFunction((x) => {
        const el = innerWidth >= 1000 ? document.scrollingElement : document.querySelector('#page');
        return location.hash === `#ma/${x}` && document.querySelector('#tab-ma h2')?.textContent.includes(x) && el.scrollTop === 0;
      }, t, { timeout: 5000 });
      const scrollPage = (y) => page.evaluate((v) => { const el = innerWidth >= 1000 ? document.scrollingElement : document.querySelector('#page'); if (v !== null) el.scrollTop = v; return el.scrollTop; }, y);
      // sheet
      await page.locator('#tbl tbody tr[data-t]').first().locator('td').nth(2).click();
      const sheet = page.locator('#detail');
      await sheet.waitFor();
      await page.waitForFunction(() => document.querySelector('#detail').getAnimations().length === 0);
      const sheetTop = await topOf('.dtop');
      assert.equal(await page.locator('.dtop').evaluate((el) => getComputedStyle(el).position), 'sticky');
      const canScroll = await sheet.evaluate((el) => el.scrollHeight > el.clientHeight + 20);
      if (canScroll) {
        await sheet.evaluate((el) => { el.scrollTop = 300; });
        assert.ok(await sheet.evaluate((el) => el.scrollTop) > 0);
        assert.equal(await topOf('.dtop'), sheetTop);
      }
      await sheet.getByRole('button', { name: 'Đóng' }).click();
      // Theo doi: the ticker opens the page, the rest of the row unfolds
      await page.evaluate(() => { location.hash = '#theo-doi'; });
      for (const t of ['AAA', 'BBB']) { await page.locator('#tab-theo-doi [data-key="add"]').fill(t); await page.locator('#tab-theo-doi [data-key="add-btn"]').click(); }
      await page.locator('[data-key="row:AAA"]').click();
      await page.locator('[data-key="note:AAA"]').waitFor();
      assert.equal(await page.evaluate(() => location.hash), '#theo-doi');
      await page.locator('[data-key="open:AAA"]').click();
      await page.waitForFunction(() => location.hash === '#ma/AAA');
      assert.equal(await page.locator('#tab-ma .steps-at').textContent(), 'AAA1/2 · Đang theo dõi');
      // ticker tab
      await scrollPage(500);
      assert.ok(await scrollPage(null) > 300);
      const under = await page.evaluate(() => Math.round(document.querySelector('.top').getBoundingClientRect().bottom));
      assert.ok(Math.abs(await topOf('.ma-top') - under) <= 3, 'the lookup sits right under the header');
      await page.locator('.ma-top [data-key="next"]').click();
      await drawnAtTop('BBB');
      assert.equal(await page.locator('.ma-top .steps-at').textContent(), 'BBB2/2 · Đang theo dõi');
      assert.equal(await page.evaluate(() => document.activeElement.closest('.ma-top') !== null), true, 'the focus stays in the step bar');
      // a ticker read halfway earlier starts at its top when it is picked again
      await scrollPage(500);
      await page.locator('.recent-list button', { hasText: 'AAA' }).click();
      await drawnAtTop('AAA');
      await scrollPage(500);
      await page.locator('#ticker-q').fill('bbb');
      await page.locator('#ticker-q').press('Enter');
      await drawnAtTop('BBB');
      assert.equal(await page.locator('.ma-top .steps-at').textContent(), 'BBB', 'opened by hand: no list to step through, the ticker is still named');
      await done();
    }]),

    ['Theo doi: swiping a row left uncovers "Xóa", one row at a time, and it deletes like "Bỏ theo dõi"', async () => {
      const data = cleanPersonal({ v: 1, trades: [], settings: {}, positions: [],
        watch: [{ t: 'AAA', note: '', above: null, below: null, addedAt: 1 }, { t: 'BBB', note: 'chờ nền', above: null, below: null, addedAt: 2 }, { t: 'CCC', note: '', above: null, below: null, addedAt: 3 }] }).data;
      const { page, done } = await newPage({ hash: '#theo-doi', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
      let accept = false;
      const asked = [];
      page.on('dialog', (d) => { asked.push(d.message()); return accept ? d.accept() : d.dismiss(); });
      await page.evaluate((x) => localStorage.setItem('bo-loc:personal:v1', JSON.stringify(x)), data);
      await page.reload();
      await unlock(page);
      const tab = page.locator('#tab-theo-doi');
      const slide = (t) => tab.locator('.swipe', { has: page.locator(`[data-del="${t}"]`) });
      const del = (t) => tab.locator(`.swipe-del[data-del="${t}"]`);
      const listed = () => tab.locator('.swipe-del').evaluateAll((b) => b.map((x) => x.dataset.del));
      const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('bo-loc:personal:v1')).watch.map((w) => w.t));
      await del('CCC').waitFor({ state: 'attached' });
      assert.deepEqual(await listed(), ['AAA', 'BBB', 'CCC']);
      // where the button is, against the box of its row and the screen
      const place = (t) => del(t).evaluate((b) => {
        const s = b.parentElement;
        const a = b.getBoundingClientRect(); const r = s.getBoundingClientRect();
        return { left: s.scrollLeft, outside: a.left >= r.right - 0.5, inside: a.left >= r.left && a.right <= Math.min(r.right, innerWidth) + 0.5, width: a.width };
      });
      for (const t of ['AAA', 'BBB', 'CCC']) {
        const p = await place(t);
        assert.deepEqual([p.left, p.outside, p.inside], [0, true, false], t);
      }
      const noSideways = async (width) => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth) <= width, `no sideways page scroll at ${width}`);
      await noSideways(390);
      const atLeft = (t, open) => page.waitForFunction(([k, o]) => {
        const s = document.querySelector(`#tab-theo-doi [data-del="${k}"]`).parentElement;
        return o ? s.scrollLeft >= s.scrollWidth - s.clientWidth - 1 && s.scrollLeft > 0 : s.scrollLeft === 0;
      }, [t, open]);
      // by script, while every other row is shut
      await slide('AAA').evaluate((s) => s.scrollTo({ left: s.scrollWidth }));
      await atLeft('AAA', true);
      const shown = await place('AAA');
      assert.ok(shown.inside && shown.width >= 44, JSON.stringify(shown));
      await noSideways(390);
      await slide('AAA').evaluate((s) => s.scrollTo({ left: 0 }));
      await atLeft('AAA', false);
      // the rest with a finger's drag, as on the phone
      const cdp = await page.context().newCDPSession(page);
      const swipe = async (t) => {
        await slide(t).waitFor(); // after a reload the row is in the page before its tab shows
        let box = null; // null while the tab is being redrawn with the data that just arrived
        for (let i = 0; !box && i < 40; i += 1) { box = await slide(t).boundingBox(); if (!box) await page.waitForTimeout(50); }
        const finger = (type, x) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: x === null ? [] : [{ x, y: box.y + box.height / 2 }] });
        await finger('touchStart', box.x + box.width - 30);
        for (let x = box.width - 60; x >= 60; x -= 30) await finger('touchMove', box.x + x);
        await finger('touchEnd', null);
        // it ends open and every other row shut
        await page.waitForFunction((k) => [...document.querySelectorAll('#tab-theo-doi .swipe')].every((s) => (s.querySelector(`[data-del="${k}"]`)
          ? s.scrollLeft > 0 && s.scrollLeft >= s.scrollWidth - s.clientWidth - 1 : s.scrollLeft === 0)), t);
      };
      await swipe('AAA');
      assert.equal(new URL(page.url()).hash, '#theo-doi', 'the drag opens nothing');
      await swipe('BBB');

      // a note: asked first
      await del('BBB').tap();
      assert.equal(asked.length, 1);
      assert.match(asked[0], /Bỏ theo dõi BBB\?/);
      assert.deepEqual([await listed(), await saved()], [['AAA', 'BBB', 'CCC'], ['AAA', 'BBB', 'CCC']]);
      // nothing written down: gone at once
      await swipe('AAA');
      await del('AAA').tap();
      await del('AAA').waitFor({ state: 'detached' });
      assert.equal(asked.length, 1, 'no dialog');
      assert.deepEqual(await saved(), ['BBB', 'CCC']);
      accept = true;
      await swipe('BBB');
      await del('BBB').tap();
      await del('BBB').waitFor({ state: 'detached' });
      assert.equal(asked.length, 2);
      assert.deepEqual(await saved(), ['CCC']);
      await page.reload();
      await del('CCC').waitFor({ state: 'attached' });
      assert.deepEqual(await listed(), ['CCC']);
      await page.setViewportSize({ width: 360, height: 780 });
      await swipe('CCC');
      assert.equal((await place('CCC')).inside, true);
      await noSideways(360);
      await done();
    }],

    ['Loc: "Mới lọt" marks exactly the tickers that newly pass an open preset, and the note counts them', async () => {
      // The fixture's journal has nobody new, so a second package takes two tickers out of what the session before recorded.
      const dir = join(tmp, 'data-newcomers');
      const made = await makeFixture(dir);
      const date = made.dataset.session.date;
      const prev = made.journal.days.filter((d) => d.s < date).sort((a, b) => b.s.localeCompare(a.s))[0];
      const key = Object.keys(prev.hits).find((k) => made.journal.sets[k].id === PRESETS[0].id);
      const passing = screen(made.dataset, PRESETS[0].conditions, DEFAULT_BASE).rows.map((r) => r.t);
      assert.ok(passing.length >= 3, 'fixture: enough tickers to have new and old ones');
      prev.hits[key].t = prev.hits[key].t.split(' ').filter((t) => !passing.slice(0, 2).includes(t)).join(' ');
      const { salt, iter } = made.manifest.kdf;
      await saveJournal({ dir, key: await deriveKey(PASSPHRASE, salt, iter), salt, iter, journal: made.journal });

      const sizes = [];
      for (const [data, f] of [[join(tmp, 'data'), fx], [dir, made]]) {
        dataDir = data;
        const { page, done } = await newPage();
        await unlockOk(page);
        const marked = () => page.$$eval(rowsSel, (trs) => trs.filter((tr) => [...tr.querySelectorAll('.chip')].some((c) => c.textContent === 'Mới lọt')).map((tr) => tr.dataset.t).sort());
        const note = () => page.locator('#notes p', { hasText: /mới lọt/i }).allTextContents();
        for (const id of [PRESETS[0].id, 'pullbackT', 'quality', PRESETS[0].id]) {
          const p = shownBuiltins(listPresets(null)).find((x) => x.id === id); // with its own base
          await preset(page, p.name).click();
          const rows = screen(f.dataset, p.conditions, p.base).rows.map((r) => r.t).sort();
          const since = newSince(f.journal, { base: p.base, conditions: p.conditions }, f.dataset.session.date);
          const want = rows.filter((t) => since?.test(t) === true);
          const text = !since || rows.length === 0 ? []
            : [`${want.length ? `${want.length} mã mới lọt` : 'Không có mã mới lọt'} so với phiên ${fmtDate(since.s)}.`];
          await page.waitForFunction(([n, t]) => document.querySelector('#count').textContent === `${n} mã`
            && [...document.querySelectorAll('#notes p')].map((x) => x.textContent).filter((x) => /mới lọt/i.test(x)).join() === t, [rows.length, text.join()]);
          assert.deepEqual(await marked(), want, id);
          assert.deepEqual(await note(), text, id);
          if (id === PRESETS[0].id) sizes.push(want.length);
        }
        if (f === made) { // an edited preset is no longer what the journal recorded
          await page.locator('#conds .cond input[type=checkbox]').first().click();
          await page.waitForFunction(() => ![...document.querySelectorAll('#notes p')].some((x) => /mới lọt/i.test(x.textContent)));
          assert.deepEqual(await marked(), []);
          await page.locator('#conds .cond input[type=checkbox]').first().click();
          await page.locator('#notes p', { hasText: /mới lọt/ }).waitFor();
          assert.equal((await marked()).length, 2);
        }
        await done();
      }
      assert.deepEqual(sizes, [0, 0, 2, 2], 'none new in the plain fixture, two in the second package');
    }],

    ['Danh muc: "Hàng về" shows until 13:00 Indochina time on the second trading day after a purchase', async () => {
      const cal = fx.dataset.market.vnindex.date;
      const [old, prev, last] = [cal.at(-10), cal.at(-2), cal.at(-1)];
      const [first, second] = [settleDay(prev, cal), settleDay(last, cal)]; // when the buys of `prev` and of `last` arrive
      const lot = (id, t, buys) => ({ id, t, qty: buys.reduce((s, b) => s + b.qty, 0), cost: 20000, date: buys[0].date, stop: null, target: null, note: '', buys });
      const buy = (date, qty) => ({ date, qty, cost: 20000 });
      const data = cleanPersonal({ v: 1, trades: [], settings: {}, watch: [], positions: [
        lot('p1', 'AAA', [buy(last, 100)]), lot('p2', 'BBB', [buy(old, 600), buy(prev, 400)]), lot('p3', 'CCC', [buy(old, 300)]),
      ] }).data;
      const { page, done } = await newPage({ hash: '#danh-muc' });
      await page.evaluate((x) => localStorage.setItem('bo-loc:personal:v1', JSON.stringify(x)), data);
      const tab = page.locator('#tab-danh-muc');
      const item = (t) => tab.locator('.pf-item', { has: page.locator('.tkr', { hasText: t }) });
      const arriving = async (now) => {
        await page.clock.setFixedTime(new Date(now));
        await page.reload();
        // the key is kept after the first unlock
        if (await page.locator('#pass').isVisible()) await unlock(page);
        await item('CCC').waitFor();
        await page.waitForFunction(() => !document.querySelector('#btn-reload').disabled);
        const out = {};
        for (const t of ['AAA', 'BBB', 'CCC']) {
          const chips = (await item(t).locator('.chip').allTextContents()).filter((x) => / về /.test(x));
          await item(t).locator('.rowi').click();
          await item(t).locator('.pf-more').waitFor();
          out[t] = [chips, await item(t).locator('.foot', { hasText: 'lúc 13:00 ngày T+2' }).count()];
        }
        return out;
      };
      const dm = (day) => fmtDate(day).slice(0, 5);
      const none = [[], 0];
      // 16:00 of the last session
      assert.deepEqual(await arriving(`${last}T09:00:00Z`), { AAA: [[`Hàng về chiều ${dm(second)}`], 1], BBB: [[`400 cp về chiều ${dm(first)}`], 1], CCC: none });
      // settlement day of the newest buy: 12:59, then 13:00
      assert.deepEqual(await arriving(`${second}T05:59:00Z`), { AAA: [['Hàng về chiều nay'], 1], BBB: none, CCC: none });
      assert.deepEqual(await arriving(`${second}T06:00:00Z`), { AAA: none, BBB: none, CCC: none });
      await done();
    }],
    ['Theo doi: the ticker has a 44px tap target; distance to a level, then a hit with a tab badge that survives a reload', async () => {
      const { page, done } = await newPage({ hash: '#theo-doi', viewport: { width: 390, height: 844 } });
      await unlockOk(page);
      const tab = page.locator('#tab-theo-doi');
      await tab.locator('[data-key="add"]').fill('AAA');
      await tab.locator('[data-key="add-btn"]').click();
      const go = tab.locator('.tkr-go');
      await go.waitFor();
      await go.scrollIntoViewIfNeeded();
      // height of the unbroken strip, through the middle of the ticker, where a tap lands on it
      const reach = await go.evaluate((b) => {
        const r = b.getBoundingClientRect();
        let run = 0; let best = 0;
        for (let y = r.top - 30; y <= r.bottom + 30; y += 0.25) {
          const hit = document.elementFromPoint(r.left + r.width / 2, y);
          run = hit && b.contains(hit) ? run + 0.25 : 0;
          best = Math.max(best, run);
        }
        return best;
      });
      assert.ok(reach >= 43.5, `tap target ${reach}px high`);

      const price = quotesOf(fx.dataset).get('AAA').price;
      const [over, under] = [Math.round(price * 1.1), Math.round(price * 0.9)];
      await tab.locator('[data-key="row:AAA"]').click();
      const above = tab.locator('[data-key="above:AAA"]');
      const badge = page.locator('#tabs [data-tab="theo-doi"] .tab-n');
      await above.fill(String(over));
      await above.blur();
      const near = await tab.locator('.watch-near').textContent();
      assert.match(near, /Còn \d+,\d% lên [\d.]+/);
      assert.ok(near.endsWith(`lên ${fmtNum(over)}`), near);
      const hitChip = tab.locator('.chip.good', { hasText: 'Chạm mức trên' });
      assert.deepEqual([await hitChip.count(), await badge.count()], [0, 0]);

      await above.fill(String(under));
      await above.blur();
      await hitChip.waitFor();
      assert.equal(await tab.locator('.watch-near').count(), 0);
      const number = () => badge.evaluate((b) => b.firstChild.textContent);
      assert.equal(await number(), '1');
      await page.reload();
      if (await page.locator('#pass').isVisible()) await unlock(page);
      await hitChip.waitFor();
      await badge.waitFor();
      assert.equal(await number(), '1');
      await done();
    }],

    ['Theo doi: "Gan muc bao" sorts near to far, a second press turns it round', async () => {
      const { page, done } = await newPage({ hash: '#theo-doi', viewport: { width: 390, height: 844 } });
      const level = (t, k) => Math.round(quotesOf(fx.dataset).get(t).price * k);
      const entry = (t, above) => ({ t, note: '', above, below: null, addedAt: 1 });
      const data = cleanPersonal({ ...emptyPersonal(), watch: [entry('AAA', level('AAA', 1.2)), entry('BBB', level('BBB', 1.02))] }).data;
      await page.evaluate((x) => localStorage.setItem('bo-loc:personal:v1', JSON.stringify(x)), data);
      await page.reload();
      await unlockOk(page);
      const tab = page.locator('#tab-theo-doi');
      const order = () => tab.locator('.rowi .tkr').allTextContents();
      const sort = tab.locator('[data-key="sort:near"]');
      await tab.locator('.watch-near').first().waitFor();
      assert.deepEqual(await order(), ['AAA', 'BBB']);
      await sort.click();
      assert.match(await sort.getAttribute('aria-label'), /gần đến xa/);
      assert.deepEqual(await order(), ['BBB', 'AAA']);
      await sort.click();
      assert.match(await sort.getAttribute('aria-label'), /xa đến gần/);
      assert.deepEqual(await order(), ['AAA', 'BBB']);
      await done();
    }],

    ['Theo doi: unfollow, then "Hoan tac" brings the ticker back with its note and alert levels', async () => {
      const { page, done } = await newPage({ hash: '#theo-doi', viewport: { width: 390, height: 844 } });
      page.on('dialog', (d) => d.accept());
      const data = cleanPersonal({ ...emptyPersonal(), watch: [
        { t: 'AAA', note: 'chờ nền', above: 61000, below: 45000, addedAt: 1 }, { t: 'BBB', note: '', above: null, below: null, addedAt: 2 },
      ] }).data;
      await page.evaluate((x) => localStorage.setItem('bo-loc:personal:v1', JSON.stringify(x)), data);
      await page.reload();
      await unlockOk(page);
      const tab = page.locator('#tab-theo-doi');
      const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('bo-loc:personal:v1')).watch);
      await tab.locator('[data-key="row:AAA"]').click();
      await tab.locator('[data-key="del:AAA"]').click();
      await tab.locator('[data-key="row:AAA"]').waitFor({ state: 'detached' });
      assert.deepEqual((await saved()).map((w) => w.t), ['BBB']);
      await page.locator('#toast button', { hasText: 'Hoàn tác' }).click();
      await tab.locator('[data-key="row:AAA"]').waitFor();
      assert.deepEqual(await saved(), data.watch);
      await tab.locator('[data-key="row:AAA"]').click();
      const field = (k) => tab.locator(`[data-key="${k}:AAA"]`).inputValue();
      assert.deepEqual([await field('note'), await field('above'), await field('below')], ['chờ nền', '61.000', '45.000']);
      await done();
    }],

    ['Danh muc: empty shows no add form until asked; a removed position comes back with "Hoan tac"', async () => {
      const { page, done } = await newPage({ hash: '#danh-muc', viewport: { width: 390, height: 844 } });
      page.on('dialog', (d) => d.accept());
      await unlockOk(page);
      const tab = page.locator('#tab-danh-muc');
      await tab.getByText('Danh mục đang trống').waitFor();
      assert.equal(await tab.locator('.pf-add').isVisible(), false);
      await tab.getByRole('button', { name: 'Thêm cổ phiếu', exact: true }).click();
      await tab.locator('.pf-add').waitFor({ state: 'visible' });
      assert.equal(await page.evaluate(() => document.activeElement.name), 't');

      const day = fx.dataset.stocks[0].d.date.at(-10);
      const lot = (id, t) => ({ id, t, qty: 100, cost: 20000, date: day, stop: null, target: null, note: id });
      const data = cleanPersonal({ ...emptyPersonal(), positions: [lot('p1', 'AAA'), lot('p2', 'BBB')] }).data;
      await page.evaluate((x) => localStorage.setItem('bo-loc:personal:v1', JSON.stringify(x)), data);
      await page.reload();
      if (await page.locator('#pass').isVisible()) await unlock(page);
      const item = tab.locator('.pf-item', { has: page.locator('.tkr', { hasText: 'AAA' }) });
      const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('bo-loc:personal:v1')).positions);
      await item.locator('.rowi').click();
      await item.getByRole('button', { name: 'Xoá cả mã' }).click();
      await item.waitFor({ state: 'detached' });
      assert.equal(await tab.locator('.pf-item').count(), 1);
      await page.locator('#toast button', { hasText: 'Hoàn tác' }).click();
      await item.waitFor();
      assert.equal(await tab.locator('.pf-item').count(), 2);
      assert.deepEqual(await saved(), data.positions);
      await done();
    }],

    ['Danh muc: backup reminder from 3 entries, "De sau" holds across a reload, the last export date is shown', async () => {
      const { page, done } = await newPage({ hash: '#danh-muc', viewport: { width: 390, height: 844 } });
      const day = fx.dataset.stocks[0].d.date.at(-10);
      const lot = (t) => ({ id: t, t, qty: 100, cost: 20000, date: day, stop: null, target: null, note: '' });
      const tab = page.locator('#tab-danh-muc');
      const card = tab.locator('.pf-backup');
      const last = tab.locator('.pf-set .pf-last');
      const open = async (tickers) => {
        if (tickers) await page.evaluate((x) => localStorage.setItem('bo-loc:personal:v1', JSON.stringify(x)), cleanPersonal({ ...emptyPersonal(), positions: tickers.map(lot) }).data);
        await page.reload();
        if (await page.locator('#pass').isVisible()) await unlock(page);
        await tab.locator('.pf-item').first().waitFor();
      };
      await unlockOk(page);
      await open(['AAA', 'BBB']);
      assert.equal(await card.isVisible(), false, 'two entries are not worth a reminder');
      await open(['AAA', 'BBB', 'CCC']);
      await card.waitFor({ state: 'visible' });
      assert.match(await last.textContent(), /Sao lưu gần nhất: chưa có/);
      await card.getByRole('button', { name: 'Để sau' }).click();
      await card.waitFor({ state: 'hidden' });
      await open();
      assert.equal(await tab.locator('.pf-item').count(), 3);
      assert.equal(await card.isVisible(), false);
      await tab.locator('.pf-set > summary').click();
      const [file] = await Promise.all([page.waitForEvent('download'), tab.locator('.pf-set').getByRole('button', { name: 'Xuất file sao lưu' }).click()]);
      assert.equal(JSON.parse(await readFile(await file.path(), 'utf8')).positions.length, 3);
      assert.match(await last.textContent(), /Sao lưu gần nhất: \d{2}\/\d{2}\/\d{4}/);
      await done();
    }],

    ['Danh muc: the period buttons over sold trades appear from 5 trades', async () => {
      const { page, done } = await newPage({ hash: '#danh-muc', viewport: { width: 390, height: 844 } });
      const [bought, sold] = [fx.dataset.stocks[0].d.date.at(-10), fx.dataset.stocks[0].d.date.at(-5)];
      const trade = (i) => ({ id: `s${i}`, t: 'AAA', qty: 100, cost: 20000, sell: 21000, date: bought, sellDate: sold, note: '' });
      const tab = page.locator('#tab-danh-muc');
      const open = async (n) => {
        const data = cleanPersonal({ ...emptyPersonal(), trades: Array.from({ length: n }, (_, i) => trade(i)) }).data;
        await page.evaluate((x) => localStorage.setItem('bo-loc:personal:v1', JSON.stringify(x)), data);
        await page.reload();
        if (await page.locator('#pass').isVisible()) await unlock(page);
        await tab.getByText('Đã bán', { exact: true }).waitFor();
      };
      await unlockOk(page);
      await open(4);
      assert.equal(await tab.locator('.pf-period').count(), 0);
      await open(5);
      assert.equal(await tab.locator('.pf-period button').count(), 3);
      await done();
    }],

    ['Ma: search by company name, the jump row and the same-industry card, no sideways overflow at 320 px', async () => {
      const { page, done } = await newPage({ hash: '#ma/AAA', viewport: { width: 320, height: 740 } });
      await unlockOk(page);
      const tab = page.locator('#tab-ma');
      const flat = async (at) => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `sideways overflow: ${at}`);
      await tab.locator('#ticker-q').fill('cong ty');
      await tab.locator('#ticker-q').press('Enter');
      await tab.locator('.matches .chip.match').first().waitFor();
      assert.match(await tab.locator('.matches').textContent(), /mã khớp, chọn một mã/);
      await flat('matches');

      // the jump closes the list, opens the folded card and leaves its title under the pinned block
      await tab.locator('[data-jump="cung-nganh"]').click();
      assert.equal(await tab.locator('.matches').isVisible(), false);
      const card = tab.locator('[data-sec="cung-nganh"]');
      await card.locator('.same-ind').waitFor();
      await page.waitForFunction(() => {
        const top = document.querySelector('[data-sec="cung-nganh"]').getBoundingClientRect().top;
        return top >= document.querySelector('#tab-ma .ma-top').getBoundingClientRect().bottom - 1 && top < innerHeight / 2;
      });
      await flat('same industry');
      const peer = card.locator('.tkr-go').first();
      const t = (await peer.textContent()).trim();
      await peer.click();
      // the address changes a moment before the page is drawn, and drawing another ticker closes an open list
      await page.waitForFunction((x) => location.hash === `#ma/${x}` && document.querySelector('#tab-ma .steps-t')?.textContent === x, t);

      await tab.locator('#ticker-q').fill('cong ty');
      await tab.locator('#ticker-q').press('Enter');
      await tab.locator('.chip.match', { hasText: 'BBB' }).click();
      await page.waitForFunction(() => location.hash === '#ma/BBB');
      assert.equal(await tab.locator('#ticker-q').inputValue(), '');
      await done();
    }],

    ['Loc: the lookup takes a company name; typing again closes the old list', async () => {
      const { page, done } = await newPage({ viewport: { width: 390, height: 844 } });
      await unlockOk(page);
      const list = page.locator('#lookup-matches');
      await page.locator('#lookup').fill('cong ty');
      await page.locator('#lookup').press('Enter');
      await list.locator('.chip.match').first().waitFor();
      await page.locator('#lookup').press('x');
      assert.equal(await list.isVisible(), false);
      await page.locator('#lookup').fill('cong ty');
      await page.locator('#lookup').press('Enter');
      await list.locator('.chip.match', { hasText: 'BBB' }).click();
      await page.locator('#detail').waitFor({ state: 'visible' });
      assert.match(await page.locator('#detail').textContent(), /BBB/);
      assert.equal(await list.isVisible(), false);
      await done();
    }],
    ['Loc at 390 and 320 px: the ticker, price, day move and RS are on screen without a sideways swipe, chips under a ticker or not', async () => {
      for (const [width, keys] of [[390, ['t', 'price', 'chgPct', 'rs']], [320, ['t', 'price', 'chgPct']]]) {
        const { page, done } = await newPage({ folds: false, viewport: { width, height: 844 } });
        await unlockOk(page);
        await page.locator('#tbl td.tk .chip').first().waitFor();
        const cut = await page.locator('#tbl').evaluate((table, want) => {
          const view = table.closest('.scroll').getBoundingClientRect();
          return want.filter((k) => table.querySelector(`th button[data-sort="${k}"]`).parentElement.getBoundingClientRect().right > view.right + 0.5);
        }, keys);
        assert.deepEqual(cut, [], `cut at ${width} px`);
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth) <= width);
        await done();
      }
    }],
    ['Loc: every built-in set can be laid out at once and picking one folds them back; the pinned block of tab Ma stays low', async () => {
      const { page, done } = await newPage({ folds: false, viewport: { width: 390, height: 844 } });
      await unlockOk(page);
      const sets = page.locator('#presets [data-preset]');
      const offScreen = () => sets.evaluateAll((l) => l.filter((b) => b.getBoundingClientRect().right > innerWidth).length);
      const count = await sets.count();
      const rowHeight = () => page.locator('#presets').evaluate((el) => el.getBoundingClientRect().height);
      assert.ok(await offScreen() > 0, 'folded: one row that swipes');
      const all = page.locator('#btn-allsets');
      assert.equal(await all.getAttribute('aria-expanded'), 'false');
      await all.click();
      assert.equal(await all.getAttribute('aria-expanded'), 'true');
      assert.equal(await all.textContent(), 'Thu gọn');
      assert.equal(await page.locator('#presets .preset-grp').count(), 3);
      assert.equal(await offScreen(), 0);
      assert.equal(await sets.count(), count, 'the same buttons, not a copy');
      await sets.last().click();
      await page.waitForFunction(() => document.querySelector('#btn-allsets').getAttribute('aria-expanded') === 'false');
      assert.ok(await rowHeight() < 60, 'one row again');
      await page.evaluate(() => { location.hash = '#ma'; });
      await page.locator('#tab-ma').getByText('Gõ mã vào ô trên.', { exact: true }).waitFor();
      for (const t of ['AAA', 'BBB']) {
        await page.evaluate((x) => { location.hash = `#ma/${x}`; }, t);
        await page.waitForFunction((x) => document.querySelector('#tab-ma h2')?.textContent.includes(x), t);
      }
      const box = (sel) => page.locator(sel).first().evaluate((el) => el.getBoundingClientRect().height);
      assert.ok(await box('.ma-top') <= 130);
      for (const sel of ['.recent-list .chip', '.recent > .btn']) assert.ok(await box(sel) >= 40, sel);
      assert.ok(await box('.ma-top .btn.primary') >= 44);
      await done();
    }],
    ['Loc -> detail -> Ma: history.state.from is #loc and back works, even when history.state starts as { detail: true }', async () => {
      for (const keepDetailState of [false, true]) {
        const init = keepDetailState ? () => {
          addEventListener('hashchange', () => { if (!history.state) history.replaceState({ detail: true }, ''); });
        } : null;
        const { page, done } = await newPage({ folds: false, init, viewport: { width: 390, height: 844 } });
        await unlockOk(page);
        await page.locator('#tbl tbody tr[data-t]').first().locator('td').nth(2).click();
        await page.locator('#detail').waitFor({ state: 'visible' });
        await page.getByRole('button', { name: 'Mở trang phân tích' }).click();
        const back = page.locator('.ma-back');
        await back.waitFor({ state: 'visible' });
        const st = await page.evaluate(() => ({ from: history.state?.from ?? null, backText: document.querySelector('.ma-back')?.textContent ?? '' }));
        assert.equal(st.from, '#loc', `history.state.from (keepDetailState=${keepDetailState})`);
        assert.match(st.backText, /Lọc/);
        await back.click();
        await page.locator('#tab-loc').waitFor({ state: 'visible' });
        assert.equal(await page.locator('#detail').isVisible(), false);
        await done();
      }
    }],
    ['Loc at 390 px: sorting RSI keeps horizontal and page scroll positions and updates aria-sort', async () => {
      const { page, done } = await newPage({ folds: false, viewport: { width: 390, height: 844 } });
      await unlockOk(page);
      const pos = await page.evaluate(() => {
        const pg = document.querySelector('#page');
        const wrap = document.querySelector('#results .scroll');
        const th = document.querySelector('#tbl th button[data-sort="rsi"]').parentElement;
        pg.scrollTop = Math.max(0, document.querySelector('#results').offsetTop - 40);
        wrap.scrollLeft = Math.max(0, th.offsetLeft - wrap.clientWidth + th.offsetWidth + 48);
        return { pageTop: pg.scrollTop, left: wrap.scrollLeft };
      });
      assert.ok(pos.pageTop > 0, 'page scrolled down');
      assert.ok(pos.left > 0, 'table scrolled horizontally to RSI');
      const rsiBtn = page.locator('#tbl th button[data-sort="rsi"]');
      await rsiBtn.click();
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      const after1 = await page.evaluate(() => ({
        sort: document.querySelector('#tbl th button[data-sort="rsi"]').parentElement.getAttribute('aria-sort'),
        pageTop: document.querySelector('#page').scrollTop,
        left: document.querySelector('#results .scroll').scrollLeft,
      }));
      assert.equal(after1.sort, 'descending');
      assert.ok(after1.left > 0 && Math.abs(after1.left - pos.left) <= 20, `scrollLeft kept (${pos.left} -> ${after1.left})`);
      assert.ok(after1.pageTop > 0 && Math.abs(after1.pageTop - pos.pageTop) <= 10, `page scrollTop kept (${pos.pageTop} -> ${after1.pageTop})`);
      await rsiBtn.click();
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      const after2 = await page.evaluate(() => ({
        sort: document.querySelector('#tbl th button[data-sort="rsi"]').parentElement.getAttribute('aria-sort'),
        pageTop: document.querySelector('#page').scrollTop,
        left: document.querySelector('#results .scroll').scrollLeft,
      }));
      assert.equal(after2.sort, 'ascending');
      assert.ok(after2.left > 0 && Math.abs(after2.left - pos.left) <= 20, `scrollLeft kept on toggle (${pos.left} -> ${after2.left})`);
      assert.ok(after2.pageTop > 0 && Math.abs(after2.pageTop - pos.pageTop) <= 10, `page scrollTop kept on toggle (${pos.pageTop} -> ${after2.pageTop})`);
      await done();
    }],
    ['Loc: #detail-backdrop is visible while #detail is open and tapping it closes both', async () => {
      const { page, done } = await newPage({ folds: false, viewport: { width: 390, height: 844 } });
      await unlockOk(page);
      await page.locator('#tbl tbody tr[data-t]').first().locator('td').nth(2).click();
      await page.locator('#detail').waitFor({ state: 'visible' });
      assert.equal(await page.locator('#detail-backdrop').isVisible(), true);
      await page.locator('#detail-backdrop').click({ position: { x: 20, y: 20 } });
      await page.locator('#detail').waitFor({ state: 'hidden' });
      assert.equal(await page.locator('#detail-backdrop').isVisible(), false);
      await done();
    }],
    ['Ma: .recent sits outside .ma-top and clearing recent tickers does not focus #ticker-q', async () => {
      const { page, done } = await newPage({ folds: false, viewport: { width: 390, height: 844 } });
      await unlockOk(page);
      for (const t of ['AAA', 'BBB']) {
        await page.evaluate((x) => { location.hash = `#ma/${x}`; }, t);
        await page.waitForFunction((x) => document.querySelector('#tab-ma h2')?.textContent.includes(x), t);
      }
      await page.locator('.recent').waitFor({ state: 'visible' });
      const placement = await page.evaluate(() => ({
        inTop: Boolean(document.querySelector('.ma-top .recent')),
        directChild: Boolean(document.querySelector('#tab-ma > .recent')),
      }));
      assert.equal(placement.inTop, false, '.recent must not sit inside .ma-top');
      assert.equal(placement.directChild, true, '.recent must be a direct child of #tab-ma');
      await page.getByRole('button', { name: 'Xoá danh sách vừa xem' }).click();
      await page.locator('.recent').waitFor({ state: 'hidden' });
      assert.notEqual(await page.evaluate(() => document.activeElement?.id ?? ''), 'ticker-q');
      await done();
    }],
    ['Ma at 390 px: dải .flow-strip, So sánh mã, RRG ngày/tuần, và Mã cùng ngành gập mặc định + xếp/lọc không tràn', async () => {
      const { page, done } = await newPage({ folds: false, viewport: { width: 390, height: 844 } });
      await unlockOk(page);
      await page.evaluate(() => { location.hash = '#ma/AAA'; });
      await page.waitForSelector('[data-sec="rrg"] svg.rrg-svg');
      await page.waitForFunction(() => {
        const c = document.querySelector('#tab-ma .card:has(.flow-strip)');
        const s = c?.querySelector('.flow-strip')?.getBoundingClientRect();
        const ch = c?.querySelector('.chart svg.ch-svg')?.getBoundingClientRect();
        return Boolean(s && ch && ch.height > 0 && s.height > 0 && s.y >= ch.y + ch.height - 2);
      });
      // Compare panel: new metrics present, old LNST 4 quý removed, .cmp-wrap bounded
      await page.getByRole('button', { name: 'So sánh', exact: true }).click();
      await page.locator('.cmp-box input').fill('BBB');
      await page.locator('.cmp-box button[type="submit"]').click();
      const cmpTbl = page.locator('.cmp-tbl');
      await cmpTbl.waitFor();
      const cmpText = await cmpTbl.textContent();
      assert.match(cmpText, /Biên LN gộp %/);
      assert.match(cmpText, /Tăng trưởng LNST 3 năm %\/năm/);
      assert.match(cmpText, /Cách MA200 tuần %/);
      assert.match(cmpText, /Kỳ BCTC/);
      assert.doesNotMatch(cmpText, /LNST 4 quý \(tỉ\)/);
      const thPos = await cmpTbl.locator('thead th').first().evaluate((el) => getComputedStyle(el).position);
      assert.equal(thPos, 'sticky', '.cmp-tbl thead th should be sticky');
      const wrapWidths = await cmpTbl.locator('td.cmp-wrap').evaluateAll((els) => els.map((el) => el.getBoundingClientRect().width));
      assert.ok(wrapWidths.length > 0, 'compare table must render .cmp-wrap cells');
      for (const w of wrapWidths) assert.ok(w <= 165, `.cmp-wrap cell width should stay compact (${w}px)`);
      await page.locator('[data-sec="rrg"] button', { hasText: 'Tuần' }).click();
      await page.waitForSelector('[data-sec="rrg"] button[aria-pressed="true"]', { hasText: 'Tuần' });
      const peerDetails = page.locator('[data-sec="cung-nganh"] details.fold-box');
      if (await peerDetails.count()) {
        assert.equal(await peerDetails.evaluate((d) => d.open), false, 'Mã cùng ngành starts collapsed');
        await peerDetails.locator('summary').click();
        await page.locator('[data-sec="cung-nganh"] .sort-th', { hasText: 'P/E' }).click();
        assert.equal(await page.locator('[data-sec="cung-nganh"] th[aria-sort="ascending"]').count(), 1);
      }
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      assert.ok(overflow <= 1, `no horizontal overflow at 390px (${overflow})`);
      await cmpTbl.locator('.cmp-tkr-btn', { hasText: 'BBB' }).click();
      await page.waitForFunction(() => location.hash === '#ma/BBB' && document.querySelector('#tab-ma h2')?.textContent === 'BBB');
      await done();
    }],
    ['Nganh at 390 px: bấm nhãn ngành mở chi tiết, Khối ngoại theo mã và RRG ngành không tràn', async () => {
      const { page, done } = await newPage({ folds: false, viewport: { width: 390, height: 844 } });
      await unlockOk(page);
      await page.click('a[href="#nganh"]');
      await page.waitForSelector('.card.rrg svg.rrg-svg');
      assert.equal(await page.locator('.card.fgn').isVisible(), true);
      const chipBtn = page.locator('.sec-chip-btn').first();
      if (await chipBtn.count()) {
        await chipBtn.click();
        assert.equal(await page.locator('.sec-row[aria-expanded="true"]').count(), 1);
      }
      const hit = page.locator('.card.rrg .rrg-hit').first();
      if (await hit.count()) {
        await hit.click();
        assert.equal(await page.locator('.rrg-pick').isVisible(), true);
      }
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      assert.ok(overflow <= 1, `no horizontal overflow at 390px (${overflow})`);
      await done();
    }],
    ['Ma at 390 px: bảng Nhận định nhanh 4 lăng kính, Chép hồ sơ cho AI và ngày trên RRG/Khối ngoại', async () => {
      const { page, done } = await newPage({ hash: '#ma/AAA', viewport: { width: 390, height: 844 } });
      await unlockOk(page);
      const toggle = page.locator('#tab-ma .ticker-head button[data-key="ai-toggle"]');
      await toggle.waitFor();
      assert.equal((await toggle.textContent()).trim(), 'Nhận định');
      assert.match(await page.locator('[data-sec="rrg"] .card-h').textContent(), /^Sức mạnh tương đối \(RRG\) · \d{2}\/\d{2}\/\d{4}$/);
      assert.match(await page.locator('[data-sec="khoi-ngoai"] .card-h').textContent(), /^Khối ngoại ròng cộng dồn \d+ phiên · đến \d{2}\/\d{2}\/\d{4}$/);

      // 1. Open Nhận định panel -> 4 deep lenses visible, no Gemini API controls
      await toggle.click();
      await page.waitForSelector('#tab-ma .ai-box:not([hidden])');
      assert.equal(await page.locator('#tab-ma button[data-key="ask-gemini"]').count(), 0);
      assert.equal(await page.locator('#tab-ma .ai-cfg').count(), 0);
      const localText = await page.locator('#tab-ma .ai-local').textContent();
      assert.match(localText, /Lợi thế & Chất lượng kinh doanh/);
      assert.match(localText, /Biên an toàn & Định giá/);
      assert.match(localText, /Phản biện ngược/);
      assert.match(localText, /Câu hỏi cần tự kiểm/);

      // 2. Chép hồ sơ cho AI exports clean Markdown dossier + tap target >= 44px
      const copyBtn = page.locator('#tab-ma .ai-box button[data-key="copy-ai"]');
      assert.ok((await copyBtn.boundingBox()).height >= 43.5, 'copy-ai tap target >= 44px');
      await page.evaluate(() => {
        window.__copiedText = '';
        Object.defineProperty(navigator, 'clipboard', {
          value: { writeText: async (t) => { window.__copiedText = String(t); } },
          configurable: true,
        });
      });
      await copyBtn.click();
      await page.waitForFunction(() => Boolean(window.__copiedText));
      const copied = await page.evaluate(() => window.__copiedText);
      assert.match(copied, /# Hồ sơ cổ phiếu AAA/);
      assert.match(copied, /Bối cảnh thị trường & ngành/);
      assert.match(copied, /Yêu cầu phân tích phản biện/);
      assert.doesNotMatch(copied, /\bundefined\b|\bNaN\b/);
      assert.match(await page.locator('#toast').textContent(), /Đã chép hồ sơ AAA cho AI/);

      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      assert.ok(overflow <= 1, `no horizontal overflow at 390px (${overflow})`);
      await done();
    }],
    ['interactive candle chart, overlays, MACD/RSI and chart assessment on Ticker and VN-Index (390px)', async () => {
      const { page, done } = await newPage({ hash: '#ma/AAA', viewport: { width: 390, height: 844 } });
      await unlockOk(page);
      await page.waitForSelector('#tab-ma .ch-card');

      // Default daily candle chart (120 bars) + chart assessment open
      assert.match(await page.locator('#tab-ma .ch-card .card-h').textContent(), /^Giá 120 phiên$/);
      assert.ok(await page.locator('#tab-ma .ch-card .ch-body').count() >= 1, 'renders candlesticks by default');
      const assessText = await page.locator('#tab-ma .ch-assess').textContent();
      assert.match(assessText, /Nhận định biểu đồ · AAA/);
      assert.match(assessText, /Giá & Khối lượng \(VSA\)/);
      assert.match(assessText, /Xu hướng đa khung/);
      assert.match(assessText, /Hỗ trợ \/ Kháng cự & Kênh xu hướng/);

      // Toggle Weekly, Line, Overlays, MACD, RSI
      await page.locator('#tab-ma .ch-card button[data-key="tf-w"]').click();
      assert.match(await page.locator('#tab-ma .ch-card .card-h').textContent(), /^Giá \d+ tuần$/);
      await page.locator('#tab-ma .ch-card button[data-key="mode-line"]').click();
      assert.equal(await page.locator('#tab-ma .ch-card .ch-body').count(), 0);
      await page.locator('#tab-ma .ch-card button[data-key="sub-macd"]').click();
      assert.ok(await page.locator('#tab-ma .ch-card .macd').count() >= 1);
      await page.locator('#tab-ma .ch-card button[data-key="sub-rsi"]').click();
      assert.ok(await page.locator('#tab-ma .ch-card .rsi').count() >= 1);
      await page.locator('#tab-ma .ch-card button[data-key="ov-toggle"]').click();
      assert.equal(await page.locator('#tab-ma .ch-card button[data-key="ov-toggle"]').getAttribute('aria-pressed'), 'false');

      const ov1 = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      assert.ok(ov1 <= 1, `ticker chart no horizontal overflow at 390px (${ov1})`);

      // Dedicated VN-Index chart card on Sector tab
      await page.locator('a[href="#nganh"]').click();
      await page.waitForSelector('#tab-nganh .ch-card');
      assert.match(await page.locator('#tab-nganh .ch-card .card-h').textContent(), /^VN-Index \d+ phiên$/);
      const vniAssess = await page.locator('#tab-nganh .ch-assess').textContent();
      assert.match(vniAssess, /Nhận định biểu đồ · VN-Index/);
      assert.match(vniAssess, /Độ rộng thị trường & Động lượng/);
      await page.locator('#tab-nganh .ch-card button[data-key="tf-w"]').click();
      assert.match(await page.locator('#tab-nganh .ch-card .card-h').textContent(), /^VN-Index \d+ tuần$/);
      await page.locator('#tab-nganh .ch-card button[data-key="sub-macd"]').click();
      assert.ok(await page.locator('#tab-nganh .ch-card .macd').count() >= 1);

      const ov2 = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      assert.ok(ov2 <= 1, `vnindex chart no horizontal overflow at 390px (${ov2})`);
      await done();
    }],
    ['chart monthly, 1-year/reset zoom, hollow/HA candles, MA toggle, 4 assessment colors and RRG back button (390px)', async () => {
      const { page, done } = await newPage({ hash: '#ma/AAA', viewport: { width: 390, height: 844 } });
      await unlockOk(page);
      await page.waitForSelector('#tab-ma .ch-card');

      // 1-year full toggle & reset
      await page.locator('#tab-ma .ch-card button[data-key="vp-full"]').click();
      assert.match(await page.locator('#tab-ma .ch-card .card-h').textContent(), /^Giá 2\d\d phiên$/);
      await page.locator('#tab-ma .ch-card button[data-key="vp-reset"]').click();
      assert.match(await page.locator('#tab-ma .ch-card .card-h').textContent(), /^Giá 120 phiên$/);

      // Hollow & Heikin Ashi candles + Monthly timeframe
      await page.locator('#tab-ma .ch-card button[data-key="mode-hollow"]').click();
      assert.ok(await page.locator('#tab-ma .ch-card .ch-body.hollow').count() >= 1, 'hollow candles rendered');
      await page.locator('#tab-ma .ch-card button[data-key="mode-ha"]').click();
      assert.ok(await page.locator('#tab-ma .ch-card .ch-body').count() >= 1, 'heikin ashi candles rendered');
      await page.locator('#tab-ma .ch-card button[data-key="tf-m"]').click();
      assert.match(await page.locator('#tab-ma .ch-card .card-h').textContent(), /^Giá \d+ tháng$/);

      // Click MA legend button to hide/show line
      const maBtn = page.locator('#tab-ma .ch-card .ch-ma-btn').first();
      assert.equal(await maBtn.getAttribute('aria-pressed'), 'true');
      await maBtn.click();
      assert.equal(await maBtn.getAttribute('aria-pressed'), 'false');
      await maBtn.click();
      assert.equal(await maBtn.getAttribute('aria-pressed'), 'true');

      // 4 distinct assessment color classes
      for (const clsName of ['ai-moat', 'ai-val', 'ai-struct', 'ai-mom']) {
        assert.equal(await page.locator(`#tab-ma .ch-assess .${clsName}`).count(), 1, `missing ${clsName}`);
      }

      // Sector tab: RRG pick -> Xem chi tiết ngành -> ‹ Biểu đồ RRG back button
      await page.locator('a[href="#nganh"]').click();
      await page.waitForSelector('#tab-nganh .rrg .rrg-hit');
      await page.locator('#tab-nganh .rrg .rrg-hit').first().click();
      await page.locator('#tab-nganh .rrg-pick button').click();
      const rrgBack = page.locator('#tab-nganh .sec-back-btn');
      assert.equal(await rrgBack.textContent(), '‹ Biểu đồ RRG');
      await rrgBack.click();

      const ov = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      assert.ok(ov <= 1, `no horizontal overflow at 390px (${ov})`);
      await done();
    }],
    ['Nganh shortcuts, VN-Index above foreign, contextual back buttons across tabs and split hollow wicks (390px)', async () => {
      const { page, done } = await newPage({ hash: '#nganh', viewport: { width: 390, height: 844 } });
      await unlockOk(page);
      await page.waitForSelector('#tab-nganh .jump');

      // Tab Nganh: shortcut chips present & VN-Index card sits above Foreign card
      const orderOk = await page.evaluate(() => {
        const root = document.querySelector('#tab-nganh');
        const kids = [...root.children];
        const iJump = kids.findIndex((n) => n.classList.contains('jump'));
        const iMkt = kids.findIndex((n) => n.classList.contains('mkt'));
        const iVni = kids.findIndex((n) => n.classList.contains('ch-card'));
        const iFgn = kids.findIndex((n) => n.classList.contains('fgn'));
        return iJump === 0 && iMkt > iJump && iVni > iMkt && iFgn > iVni;
      });
      assert.equal(orderOk, true, 'Tab Ngành phải xếp Shortcut -> Thị trường -> VN-Index -> Khối ngoại');

      // Hollow candles split wicks on VN-Index chart
      await page.locator('#tab-nganh .ch-card button[data-key="mode-hollow"]').click();
      assert.ok(await page.locator('#tab-nganh .ch-card .ch-body.hollow').count() >= 1);

      // Clicking shortcut chip inserts ‹ Lên đầu back button; clicking it removes it
      await page.locator('#tab-nganh .jump button[data-jump="khoi-ngoai"]').click();
      const nganhBack = page.locator('#tab-nganh .fgn .jump-back');
      await nganhBack.waitFor({ state: 'visible' });
      assert.equal(await nganhBack.textContent(), '‹ Lên đầu');
      await nganhBack.click();
      assert.equal(await page.locator('#tab-nganh .jump-back').count(), 0);

      // Open a sector -> "Lọc trong ngành này" -> Tab Lọc shows ‹ Ngành & ↑ Bộ lọc, and ‹ Ngành returns to #nganh
      await page.locator('#tab-nganh .sec-row').first().click();
      await page.locator('#tab-nganh .sec-detail button.primary').click();
      const locBack = page.locator('#loc-back');
      await locBack.waitFor({ state: 'visible' });
      assert.equal(await locBack.textContent(), '‹ Ngành');
      await page.locator('#btn-to-filter').waitFor({ state: 'visible' });
      await locBack.click();
      await page.waitForFunction(() => location.hash === '#nganh');

      // Tab Ma: shortcut chip inserts ‹ Mục lục back button
      await page.evaluate(() => { location.hash = '#ma/AAA'; });
      await page.waitForSelector('#tab-ma .jump button');
      await page.locator('#tab-ma .jump button').last().click();
      const maJumpBack = page.locator('#tab-ma .jump-back');
      await maJumpBack.waitFor({ state: 'visible' });
      assert.equal(await maJumpBack.textContent(), '‹ Mục lục');
      await maJumpBack.click();
      assert.equal(await page.locator('#tab-ma .jump-back').count(), 0);

      const ov = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      assert.ok(ov <= 1, `no horizontal overflow at 390px (${ov})`);
      await done();
    }],
    ['chart 10/10: persist prefs across reload/ticker, Soi nen toggle, Dong tien (CMF+OBV) sub-pane and quick zoom strip (390px)', async () => {
      const { page, done } = await newPage({ hash: '#ma/AAA', viewport: { width: 390, height: 844 } });
      await unlockOk(page);
      await page.waitForSelector('#tab-ma .ch-card');

      // Chon Nen Rong, khung phu Dong tien, tat MA20
      await page.locator('#tab-ma .ch-card button[data-key="mode-hollow"]').click();
      await page.locator('#tab-ma .ch-card button[data-key="sub-flow"]').click();
      assert.ok(await page.locator('#tab-ma .ch-card .ch-cmf').count() >= 1, 'CMF bars rendered');
      assert.ok(await page.locator('#tab-ma .ch-card .obv').count() >= 1, 'OBV line rendered');
      assert.match(await page.locator('#tab-ma .ch-assess').textContent(), /CMF\(20\)/);
      const ma20Btn = page.locator('#tab-ma .ch-card .ch-ma-btn').first();
      await ma20Btn.click();
      assert.equal(await ma20Btn.getAttribute('aria-pressed'), 'false');

      // Bat/tat nut Soi nen
      const inspectBtn = page.locator('#tab-ma .ch-card button[data-key="inspect-toggle"]');
      assert.equal(await inspectBtn.getAttribute('aria-pressed'), 'false');
      await inspectBtn.click();
      assert.equal(await inspectBtn.getAttribute('aria-pressed'), 'true');
      assert.equal(await page.locator('#tab-ma .ch-card svg.is-inspect').count(), 1);
      await inspectBtn.click();
      assert.equal(await inspectBtn.getAttribute('aria-pressed'), 'false');

      // Dai nut zoom nhanh (3T -> Tat ca -> Dat lai)
      await page.locator('#tab-ma .ch-card button[data-key="vp-3t"]').click();
      assert.match(await page.locator('#tab-ma .ch-card .card-h').textContent(), /^Giá 63 phiên$/);
      await page.locator('#tab-ma .ch-card button[data-key="vp-full"]').click();
      assert.match(await page.locator('#tab-ma .ch-card .card-h').textContent(), /^Giá 2\d\d phiên$/);
      await page.locator('#tab-ma .ch-card button[data-key="vp-reset"]').click();
      assert.match(await page.locator('#tab-ma .ch-card .card-h').textContent(), /^Giá 120 phiên$/);

      // Doi sang ma BBB va reload -> cai dat bieu do van duoc giu nguyen
      await page.evaluate(() => { location.hash = '#ma/BBB'; });
      await page.waitForSelector('#tab-ma .ch-card .ch-body.hollow');
      assert.equal(await page.locator('#tab-ma .ch-card button[data-key="mode-hollow"]').getAttribute('aria-pressed'), 'true');
      assert.equal(await page.locator('#tab-ma .ch-card button[data-key="sub-flow"]').getAttribute('aria-pressed'), 'true');
      assert.equal(await page.locator('#tab-ma .ch-card .ch-ma-btn').first().getAttribute('aria-pressed'), 'false');

      await page.reload();
      await page.waitForSelector('#tab-ma .ch-card .ch-body.hollow');
      assert.equal(await page.locator('#tab-ma .ch-card button[data-key="sub-flow"]').getAttribute('aria-pressed'), 'true');
      assert.equal(await page.locator('#tab-ma .ch-card .ch-ma-btn').first().getAttribute('aria-pressed'), 'false');

      const ov = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      assert.ok(ov <= 1, `no horizontal overflow at 390px (${ov})`);
      await done();
    }],
  ];

  // E2E_SHARD=2/4 runs every 4th scenario starting with the 2nd, so several processes can share the suite.
  const [part, parts] = (process.env.E2E_SHARD || '1/1').split('/').map(Number);
  const mine = [...scenarios.entries()].filter(([i]) => i % parts === part - 1);
  total = mine.length;
  for (const [i, [name, fn]] of mine) {
    hits.length = 0; // per-scenario request log
    dataDir = join(tmp, 'data');
    try {
      const extra = await fn();
      ok++;
      console.log(`ok ${i + 1} - ${name}${extra ? ` (${extra})` : ''}`);
    } catch (e) { console.log(`FAIL ${i + 1} - ${name}\n  ${String(e.stack || e).split('\n').slice(0, 8).join('\n  ')}`); }
  }
} catch (e) {
  console.log(`e2e setup failed: ${e.stack || e}`);
} finally {
  await browser?.close().catch(() => {});
  if (server) await new Promise((done) => { server.close(done); server.closeAllConnections?.(); });
  if (tmp) await rm(tmp, { recursive: true, force: true });
}
console.log(`e2e: ${ok}/${total} ok`);
process.exit(total > 0 && ok === total ? 0 : 1);
