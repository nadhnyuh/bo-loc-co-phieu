// Browser e2e with fake data: Node-encrypted package -> static server -> real Chromium -> real WebCrypto.
// Run: npm run e2e. Needs Playwright with a Chromium already installed; adds no dependencies.
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, normalize, extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { makeFixture, PASSPHRASE } from './make-fixture.mjs';
import { screen } from '../../src/screener/evaluate.js';
import { PRESETS, DEFAULT_BASE } from '../../src/screener/model.js';

const { chromium } = createRequire(import.meta.url)('playwright');
const ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json', '.css': 'text/css' };
const rowsSel = '#tbl tbody tr';
const tickers = (page) => page.$$eval(`${rowsSel}[data-t]`, (trs) => trs.map((tr) => tr.dataset.t).sort());
const sortedTickers = (res) => res.rows.map((r) => r.t).sort();

const tmp = await mkdtemp(join(tmpdir(), 'bo-loc-e2e-'));
const dataDir = join(tmp, 'data');
const fx = await makeFixture(dataDir);
const hits = []; // every request path the server saw

const server = createServer(async (req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  hits.push(path);
  const [base, rel] = path.startsWith('/__data/') ? [dataDir, path.slice(8)] : [ROOT, path === '/' ? 'index.html' : path.slice(1)];
  const file = normalize(join(base, rel));
  if (file !== base && !file.startsWith(base + sep)) { res.writeHead(403).end(); return; }
  try {
    const body = await readFile(file);
    res.writeHead(200, { 'content-type': MIME[extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }).end(body);
  } catch { res.writeHead(404).end(); }
});
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const origin = `http://127.0.0.1:${server.address().port}`;
const url = `${origin}/index.html?data=${encodeURIComponent(`${origin}/__data/`)}`;
const wmHits = () => hits.filter((p) => p.endsWith('/wm.bin')).length;

const browser = await chromium.launch();

async function newPage(opts = {}) {
  const ctx = await browser.newContext({ acceptDownloads: true, ...opts });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url);
  return { ctx, page, errors };
}
async function unlock(page, pass = PASSPHRASE) {
  await page.locator('#pass').fill(pass);
  await page.locator('#btn-unlock').click();
}
async function unlockOk(page) {
  await unlock(page);
  await page.locator('#lock').waitFor({ state: 'hidden' });
  await page.waitForFunction((s) => document.querySelectorAll(s).length > 0, `${rowsSel}[data-t]`);
}
const preset = (page, name) => page.getByRole('button', { name, exact: true });

const scenarios = [
  ['Node-encrypted package opens in real WebCrypto and the table matches Node', async () => {
    const { ctx, page, errors } = await newPage();
    await page.locator('#lock').waitFor({ state: 'visible' });
    await unlockOk(page);
    assert.match(await page.locator('#freshness').textContent(), /Dữ liệu phiên/);
    // The page opens with the first preset on the default base; the same screen in Node must agree.
    const node = sortedTickers(screen(fx.dataset, PRESETS[0].conditions, DEFAULT_BASE));
    assert.deepEqual(await tickers(page), node);
    assert.equal(await page.locator('#count').textContent(), `${node.length} mã`);
    assert.deepEqual(errors, []);
    await ctx.close();
  }],

  ['wrong passphrase errors, right one shows rows, reload does not ask again', async () => {
    const { ctx, page } = await newPage();
    await unlock(page, 'sai-mat-khau-123');
    await page.locator('#lock-err').waitFor({ state: 'visible' });
    assert.match(await page.locator('#lock-err').textContent(), /Sai mật khẩu/);
    assert.equal(await page.locator('#lock').isHidden(), false);
    assert.equal((await tickers(page)).length, 0);
    await unlockOk(page);
    await page.reload();
    await page.waitForFunction((s) => document.querySelectorAll(s).length > 0, `${rowsSel}[data-t]`);
    assert.equal(await page.locator('#lock').isHidden(), true);
    await ctx.close();
  }],

  ['Breakout T+ gives exactly the constructed set, equal to Node screen()', async () => {
    const { ctx, page } = await newPage();
    await unlockOk(page);
    await preset(page, 'Breakout T+').click();
    const p = PRESETS.find((x) => x.id === 'breakoutT');
    const node = sortedTickers(screen(fx.dataset, p.conditions, p.base));
    assert.deepEqual(fx.expected, ['AAA', 'BBB']);
    assert.deepEqual(node, fx.expected, 'Node result differs from the constructed expectation');
    assert.deepEqual(await tickers(page), fx.expected, 'browser result differs from the constructed expectation');
    assert.equal(await page.locator('#count').textContent(), `${fx.expected.length} mã`);
    await ctx.close();
  }],

  ['wm.bin is fetched only once a weekly condition is added', async () => {
    const { ctx, page } = await newPage();
    await unlockOk(page);
    await preset(page, 'Breakout T+').click();
    await page.waitForTimeout(500);
    assert.equal(wmHits(), 0, 'wm.bin requested before any weekly/monthly condition');
    await page.locator('#add-type').selectOption('priceMa');
    await page.locator('#btn-add').click();
    await page.locator('.cond').last().locator('select[data-key="unit"]').selectOption('W');
    await page.waitForFunction(() => document.querySelector('#btn-reload').disabled === false);
    await page.waitForTimeout(500);
    for (let i = 0; i < 40 && wmHits() === 0; i++) await page.waitForTimeout(100);
    assert.equal(wmHits(), 1, 'wm.bin should be requested exactly once after the weekly condition');
    await ctx.close();
  }],

  ['save filter, export, delete, import back', async () => {
    const { ctx, page } = await newPage();
    await unlockOk(page);
    await preset(page, 'Breakout T+').click();
    page.once('dialog', (d) => d.accept('Bo loc thu nghiem'));
    await page.locator('#btn-save').click();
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

    page.once('dialog', (d) => d.accept());
    await page.getByRole('button', { name: 'Xoá Bo loc thu nghiem' }).click();
    await page.waitForFunction(() => document.querySelectorAll('#userpresets .userpreset').length === 0);

    await page.locator('#import-file').setInputFiles(file);
    await page.waitForFunction(() => document.querySelectorAll('#userpresets .userpreset').length === 1);
    assert.match(await page.locator('#preset-msg').textContent(), /Đã nhập 1 bộ lọc/);
    assert.match(await mine.first().textContent(), /Bo loc thu nghiem/);
    await ctx.close();
  }],

  ['390 px viewport has no horizontal overflow', async () => {
    const { ctx, page } = await newPage({ viewport: { width: 390, height: 844 } });
    await unlockOk(page);
    await preset(page, 'Breakout T+').click();
    const w = await page.evaluate(() => document.documentElement.scrollWidth);
    assert.ok(w <= 390, `scrollWidth ${w} > 390`);
    await ctx.close();
  }],

  ['"Quên mật khẩu" asks for the passphrase again, also after reload', async () => {
    const { ctx, page } = await newPage();
    await unlockOk(page);
    await page.locator('#btn-forget').click();
    await page.locator('#lock').waitFor({ state: 'visible' });
    assert.match(await page.locator('#lock-text').textContent(), /Đã quên mật khẩu/);
    assert.equal((await tickers(page)).length, 0);
    await page.reload();
    await page.locator('#lock').waitFor({ state: 'visible' });
    assert.equal((await tickers(page)).length, 0);
    await ctx.close();
  }],

  ['manifest never answers: cached data first, then offline copy, Reload re-enabled', async () => {
    const { ctx, page } = await newPage();
    await unlockOk(page);
    await ctx.route((u) => u.pathname.endsWith('/manifest.json'), () => { /* held open on purpose */ });
    const t0 = Date.now();
    await page.reload();
    await page.waitForFunction((s) => document.querySelectorAll(s).length > 0 && /Dữ liệu phiên/.test(document.querySelector('#freshness').textContent), `${rowsSel}[data-t]`, { timeout: 2000 });
    assert.ok(Date.now() - t0 < 2500, 'cached data took too long to show');
    assert.equal(await page.locator('#lock').isHidden(), true);
    const rowsBefore = (await tickers(page)).length;
    await page.waitForFunction(() => /Không tải được dữ liệu mới|đang cập nhật/.test(document.querySelector('#msg').textContent), null, { timeout: 25000 });
    assert.ok(Date.now() - t0 >= 14000, 'status changed before the 15 s manifest timeout');
    assert.equal((await tickers(page)).length, rowsBefore, 'cached rows disappeared');
    assert.match(await page.locator('#freshness').textContent(), /Dữ liệu phiên/);
    assert.equal(await page.locator('#btn-reload').isEnabled(), true);
    await ctx.close();
  }],
];

let ok = 0;
for (const [i, [name, fn]] of scenarios.entries()) {
  hits.length = 0; // per-scenario request log
  try { await fn(); ok++; console.log(`ok ${i + 1} - ${name}`); } catch (e) { console.log(`FAIL ${i + 1} - ${name}\n  ${String(e.stack || e).split('\n').slice(0, 6).join('\n  ')}`); }
}
await browser.close();
await new Promise((done) => server.close(done));
await rm(tmp, { recursive: true, force: true });
console.log(`e2e: ${ok}/${scenarios.length} ok`);
process.exit(ok === scenarios.length ? 0 : 1);
