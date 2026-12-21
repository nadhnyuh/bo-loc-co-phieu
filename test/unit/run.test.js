// Toan bo luot chay: TCBS gia (fake-tcbs), Telegram gia (fetchImpl) va git cuc bo (fake-git). Khong co mang.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { main } from '../../scanner/run.mjs';
import { keepalive } from '../../scanner/keepalive.mjs';
import { AS, RESOURCE } from '../../scanner/tcbs.mjs';
import { save, fingerprint } from '../../scanner/token-store.mjs';
import { openPackage } from '../../scanner/package.mjs';
import { unpackSeries } from '../../src/shared/pack.js';
import { startFakeTcbs } from '../helpers/fake-tcbs.mjs';
import { makeFakeGit } from '../helpers/fake-git.mjs';

const NOW = Date.parse('2026-12-16T09:00:00Z'); // 16:00 VN, phien da dong
const NOW_BACKUP = Date.parse('2026-12-16T12:10:00Z'); // 19:10 VN
const SESSION = '2026-12-16';
const CRON_MAIN = '47 8 * * 1-5';
const CRON_BACKUP = '7 12 * * 1-5';
const noSleep = async () => {};
const SECRETS = {
  TCBS_CLIENT_ID: 'cid-fake-1', TCBS_CLIENT_SECRET: 'csec-fake-xyz', TCBS_REFRESH_TOKEN: 'seed-rt',
  TOKEN_KEY: 'fake-token-key', DATA_PASSPHRASE: 'fake-passphrase-123',
  TELEGRAM_BOT_TOKEN: 'fake-bot-token-456', TELEGRAM_CHAT_ID: '987654321',
};
const ALL = { GITHUB_EVENT_NAME: 'workflow_dispatch', SCAN_MODE: 'all' };
const DAILY = { GITHUB_EVENT_NAME: 'workflow_dispatch', SCAN_MODE: 'daily' };
const TICKERS = ['AAA', 'BBB', 'CCC', 'DDD', 'EEE', 'FFF'];

const bars = (n = 40, end = SESSION) => Array.from({ length: n }, (_, i) => {
  const d = new Date(Date.parse(`${end}T00:00:00Z`) - (n - 1 - i) * 86400000).toISOString();
  return { open: 10 + i, high: 12 + i, low: 9 + i, close: 11 + i, volume: 1000000, tradingDate: d };
});
const SNAP = {
  HOSE: TICKERS.slice(0, 2), HNX: TICKERS.slice(2, 4), UPCOM: TICKERS.slice(4),
};

async function setup({ refreshTokens = ['seed-rt'], onCandle, fixtures: extra = {} } = {}) {
  const g = await makeFakeGit();
  const tg = [];
  let updates = [];
  const state = { end: SESSION, ratioFail: new Set() };
  const fixtures = {
    getMarketVolatility: (a) => ({ data: [{ data: SNAP[a.exchange].map((t) => ({ t, val: 22e9, avgrs: 60, mc: 1e12 })) }] }),
    getLongTermCandleChart: (a) => { if (onCandle) onCandle(a); return { ticker: a.ticker, data: bars(40, state.end) }; },
    getStockRatio: (a) => (state.ratioFail.has(a.ticker) ? {} : { ticker: a.ticker, roe: 0.15, priceToEarning: 10, priceToBook: 2, netProfit: 400 }),
    getFinancialRatioForNonBank: () => ({ result: [{ year: 2026, quarter: 4, roa: 0.05, grossProfitMargin: 0.3, postTaxMargin: 0.1 }] }),
    getCashFlowForNonBank: () => ({ result: [{ year: 2026, quarter: 4, fromSale: 100, investCost: -40 }] }),
    getIncomeStatementForNonBank: () => ({ result: [{ year: 2026, quarter: 4, revenue: 200, shareHolderIncome: 50 }] }),
    getIncomeStatementForBank: () => ({ result: [{ year: 2026, quarter: 4, totalOperationIncome: 900, shareHolderIncome: 50 }] }),
    getDividendPaymentHistories: () => ({ listDividendPaymentHis: [] }),
    ...extra,
  };
  const fake = await startFakeTcbs({ fixtures, refreshTokens });
  const fetchImpl = async (url, init) => {
    const u = String(url);
    if (u.startsWith('https://api.telegram.org')) {
      if (u.endsWith('/getUpdates')) return { ok: true, json: async () => ({ result: updates }) };
      tg.push(JSON.parse(init.body));
      return { ok: true, json: async () => ({ ok: true }) };
    }
    if (u === AS + '/token') return fetch(fake.url + '/token', init);
    if (u.startsWith(RESOURCE)) return fetch(fake.url + '/mcp/', init);
    throw new Error('unexpected url');
  };
  const run = async (opts = {}) => {
    const { env = {}, nowMs = NOW, tmpDir, ...rest } = opts;
    const lines = [];
    const orig = { log: console.log, error: console.error, warn: console.warn };
    console.log = (...a) => lines.push(a.join(' '));
    console.error = console.log; console.warn = console.log;
    let code;
    try {
      code = await main({
        env: { ...SECRETS, RUNNER_TEMP: '', ...env }, nowMs, fetchImpl, repoDir: g.repoDir, tmpDir: tmpDir ?? g.tmp('runner'),
        sleep: noSleep, kdfIter: 1000, ...rest,
      });
    } finally { Object.assign(console, orig); }
    return { code, lines, text: tg.map((m) => m.text) };
  };
  return {
    g, fake, tg, run, state, setUpdates: (u) => { updates = u; },
    close: async () => { await fake.close(); g.cleanup(); },
    stockCalls: (units) => fake.calls.filter((c) => c.tool === 'getLongTermCandleChart' && c.args.ticker !== 'VNINDEX' && (!units || units.includes(c.args.resolution))),
    manifest: () => JSON.parse(g.show('manifest.json')),
    branchFiles: () => {
      execFileSync('git', ['fetch', '--quiet', 'origin', 'data'], { cwd: g.repoDir });
      return execFileSync('git', ['ls-tree', '-r', '--name-only', 'FETCH_HEAD'], { cwd: g.repoDir, encoding: 'utf8' }).trim().split('\n').sort();
    },
    blob: (name) => { execFileSync('git', ['fetch', '--quiet', 'origin', 'data'], { cwd: g.repoDir }); return execFileSync('git', ['rev-parse', `FETCH_HEAD:${name}`], { cwd: g.repoDir, encoding: 'utf8' }).trim(); },
    dataSha: () => execFileSync('git', ['ls-remote', 'origin', 'data'], { cwd: g.repoDir, encoding: 'utf8' }).trim(),
  };
}

// Dong log (bo cac dong ::add-mask:: la lenh che bi mat cho runner) khong duoc chua bi mat nao.
function assertNoSecrets(lines, extra = []) {
  const visible = lines.filter((l) => !l.startsWith('::add-mask::'));
  for (const s of [...Object.values(SECRETS), ...extra]) {
    assert.ok(!visible.some((l) => l.includes(s)), `log lo bi mat (${s.slice(0, 4)}...)`);
  }
}

test('luot dau (khong co nhanh data, che do all): token luu truoc khi quet, goi du lieu, 2 tin Telegram', async () => {
  let atFirstCandle = null;
  let t;
  const onCandle = () => {
    if (atFirstCandle !== null) return;
    // chup nhanh data ngay khi co yeu cau nen dau tien: da co token, chua co goi du lieu
    atFirstCandle = { commits: t.g.commitCount(), token: t.g.show('state/tcbs-token.enc').length > 0, hasManifest: (() => { try { t.g.show('manifest.json'); return true; } catch { return false; } })() };
  };
  t = await setup({ onCandle });
  try {
    const r = await t.run({ env: ALL });
    assert.equal(r.code, 0);
    assert.equal(t.fake.tokenRequests.length, 1);
    assert.deepEqual(atFirstCandle, { commits: 1, token: true, hasManifest: false });
    assert.deepEqual(t.branchFiles(), ['d.bin', 'f.bin', 'hist.bin', 'manifest.json', 'signals.bin', 'state/tcbs-token.enc', 'stats.bin', 'wm.bin']);
    assert.equal(t.g.commitCount(), 1);
    const m = t.manifest();
    assert.equal(m.session, SESSION);
    assert.equal(m.closed, true);
    assert.equal(m.universe, 6);
    assert.equal(m.loaded, 6);
    assert.equal(m.fundLoaded, 6);
    assert.equal(m.fundAt, NOW);
    assert.equal(m.telegramSentFor, SESSION);
    assert.ok(m.histMax > 0);
    assert.equal(r.text.length, 2);
    assert.ok(r.text.every((x) => x.includes('/bo-loc-co-phieu/')));
    assert.ok(t.tg.every((x) => x.chat_id === SECRETS.TELEGRAM_CHAT_ID));
    // hist.bin co market.vnindex
    const pkg = await openPackage({ dir: dumpBranch(t), passphrase: SECRETS.DATA_PASSPHRASE });
    assert.equal(pkg.rotated, false);
    assert.equal(pkg.files.hist.stocks.length, 6);
    assert.ok(pkg.files.hist.market.vnindex.date.length > 0);
    assert.equal(pkg.files.d.stocks.length, 6);
    assert.ok(pkg.files.f.AAA.pe === 10);
    const access = String(t.fake.authHeaders.find(Boolean)).replace('Bearer ', '');
    assertNoSecrets(r.lines, [access, ...t.fake.issuedRefreshTokens]);
    assert.ok(r.lines.some((l) => l === `::add-mask::${SECRETS.DATA_PASSPHRASE}`));
  } finally { await t.close(); }
});

// Chep nhanh data ra thu muc tam de doc bang openPackage.
function dumpBranch(t) {
  const dir = t.g.tmp('dump');
  execFileSync('git', ['fetch', '--quiet', 'origin', 'data'], { cwd: t.g.repoDir });
  execFileSync('git', ['--work-tree', dir, 'checkout', 'FETCH_HEAD', '--', '.'], { cwd: t.g.repoDir, env: { ...process.env, GIT_INDEX_FILE: path.join(dir, '..', `idx-${Math.random()}`) } });
  return dir;
}

test('luot bu cung phien khi da du va da gui: chi gia han ma, khong quet, khong gui lai', async () => {
  const t = await setup();
  try {
    await t.run({ env: { ...DAILY } });
    const sent = t.tg.length;
    const callsBefore = t.fake.calls.length;
    const tokBefore = t.g.show('state/tcbs-token.enc');
    const r = await t.run({ env: { GITHUB_EVENT_NAME: 'schedule', SCAN_CRON: CRON_BACKUP }, nowMs: NOW_BACKUP });
    assert.equal(r.code, 0);
    assert.equal(t.fake.tokenRequests.length, 2);
    assert.equal(t.tg.length, sent);
    const newCalls = t.fake.calls.slice(callsBefore);
    assert.ok(newCalls.every((c) => c.tool === 'getLongTermCandleChart' && c.args.ticker === 'VNINDEX'), 'chi duoc hoi VNINDEX de xac dinh phien');
    assert.notEqual(t.g.show('state/tcbs-token.enc'), tokBefore); // ma moi da duoc luu
    assert.equal(t.manifest().telegramSentFor, SESSION);
    assertNoSecrets(r.lines);
  } finally { await t.close(); }
});

test('ngay le: chi gia han ma nhung ghi checkedAt/checkedSession vao manifest, du lieu ma hoa khong doi', async () => {
  const t = await setup();
  try {
    await t.run({ env: { ...DAILY } });
    const m0 = t.manifest();
    const dBefore = t.g.show('d.bin');
    const NEXT = Date.parse('2026-12-17T09:00:00Z'); // thu Nam 16:00 VN, TCBS van chi co phien 16/12 -> ngay le
    const r = await t.run({ env: { GITHUB_EVENT_NAME: 'schedule', SCAN_CRON: CRON_MAIN }, nowMs: NEXT });
    assert.equal(r.code, 0);
    const m1 = t.manifest();
    assert.equal(m1.checkedAt, NEXT);
    assert.equal(m1.checkedSession, SESSION);
    assert.equal(m1.session, m0.session);
    assert.equal(m1.check, m0.check);
    assert.equal(t.g.show('d.bin'), dBefore);
    assertNoSecrets(r.lines);
  } finally { await t.close(); }
});

test('doi DATA_PASSPHRASE: rotated, chay du (gom co ban + lich su), bao doi mat khau, salt moi', async () => {
  const t = await setup();
  try {
    await t.run({ env: ALL });
    const salt1 = t.manifest().kdf.salt;
    const ratioCalls = () => t.fake.calls.filter((c) => c.tool === 'getStockRatio').length;
    const before = ratioCalls();
    const NEW = 'another-passphrase-789';
    const r = await t.run({ env: { ...DAILY, DATA_PASSPHRASE: NEW, ROTATE_DATA: '1' } });
    assert.equal(r.code, 0);
    assert.ok(r.text.some((x) => x.includes('Mật khẩu dữ liệu đã được đổi')));
    assert.ok(ratioCalls() > before, 'mode bi ep thanh all: co quet co ban');
    assert.notEqual(t.manifest().kdf.salt, salt1);
    const pkg = await openPackage({ dir: dumpBranch(t), passphrase: NEW });
    assert.equal(pkg.rotated, false);
    assert.equal(pkg.files.d.stocks.length, 6);
    assert.equal(pkg.files.f.AAA.pe, 10);
    assert.equal(pkg.files.hist.stocks.length, 6);
    assertNoSecrets(r.lines, [NEW]);
  } finally { await t.close(); }
});

test('DATA_PASSPHRASE sai, khong co ROTATE_DATA: dung, du lieu cu giu nguyen byte, bao pass_mismatch', async () => {
  const t = await setup();
  try {
    await t.run({ env: ALL });
    const snap = () => {
      const d = dumpBranch(t);
      return Object.fromEntries(['manifest.json', 'd.bin', 'hist.bin', 'signals.bin', 'stats.bin'].map((n) => [n, fs.readFileSync(path.join(d, n)).toString('base64')]));
    };
    const a = snap();
    const calls = t.stockCalls().length;
    const WRONG = 'sai-mat-khau-12345';
    const r = await t.run({ env: { ...DAILY, DATA_PASSPHRASE: WRONG } });
    assert.notEqual(r.code, 0);
    assert.ok(r.lines.some((l) => l.includes('::error::pass_mismatch')));
    assert.ok(t.tg.at(-1).text.includes('DATA_PASSPHRASE'));
    assert.equal(t.stockCalls().length, calls, 'khong quet them');
    assert.deepEqual(snap(), a);
    assertNoSecrets(r.lines, [WRONG]);
  } finally { await t.close(); }
});

test('luot bi ngat (het gio giua chung) roi chay lai: chi tai phan thieu', async () => {
  let tick = 0;
  const t = await setup({ onCandle: () => { tick += 1; } });
  try {
    const r1 = await t.run({ env: { ...DAILY }, clock: () => tick, budgetMs: 14 });
    assert.equal(r1.code, 0);
    const m1 = t.manifest();
    assert.equal(m1.universe, 6);
    assert.ok(m1.loaded > 0 && m1.loaded < 6, `loaded=${m1.loaded}`);
    assert.equal(m1.telegramSentFor, undefined);
    assert.equal(r1.text.length, 0);
    assert.equal(t.g.commitCount(), 1);
    const r2 = await t.run({ env: { ...DAILY } });
    assert.equal(r2.code, 0);
    // moi (ma, khung W/M) chi duoc tai dung mot lan qua hai luot
    assert.equal(t.stockCalls(['W', 'M']).length, 12);
    const m2 = t.manifest();
    assert.equal(m2.loaded, 6);
    assert.equal(m2.telegramSentFor, SESSION);
    assert.equal(r2.text.length, 2);
  } finally { await t.close(); }
});

test('ma TCBS chet: exit khac 0, tin renew_failed, goi khong bi ghi de, khong goi MCP', async () => {
  const t = await setup();
  const dead = await startFakeTcbs({ refreshTokens: [] });
  try {
    await t.run({ env: ALL });
    const sha = t.dataSha();
    const sent = t.tg.length;
    const files = t.branchFiles();
    // tro /token sang may chu khong con ma hop le
    const orig = t.fake.url;
    t.fake.url = dead.url;
    const r = await t.run({ env: { ...DAILY } });
    t.fake.url = orig;
    assert.notEqual(r.code, 0);
    assert.equal(dead.tokenRequests.length, 1);
    assert.equal(dead.calls.length, 0);
    assert.equal(t.dataSha(), sha);
    assert.deepEqual(t.branchFiles(), files);
    assert.equal(t.tg.length, sent + 1);
    assert.ok(t.tg.at(-1).text.includes('Mất kết nối TCBS'));
    assertNoSecrets(r.lines);
  } finally { await dead.close(); await t.close(); }
});

test('thieu TOKEN_KEY: khong goi /token, tin missing_secret, exit khac 0, khong day gi', async () => {
  const t = await setup();
  try {
    const r = await t.run({ env: { ...DAILY, TOKEN_KEY: '' } });
    assert.notEqual(r.code, 0);
    assert.equal(t.fake.tokenRequests.length, 0);
    assert.equal(t.fake.calls.length, 0);
    assert.equal(t.g.commitCount(), 0);
    assert.equal(t.tg.length, 1);
    assert.ok(t.tg[0].text.includes('Thiếu secret TOKEN_KEY'));
    assertNoSecrets(r.lines);
  } finally { await t.close(); }
});

test('thieu DATA_PASSPHRASE: ma van duoc luu truoc, goi khong ghi, tin missing_secret', async () => {
  const t = await setup();
  try {
    const r = await t.run({ env: { ...DAILY, DATA_PASSPHRASE: '' } });
    assert.notEqual(r.code, 0);
    assert.equal(t.fake.tokenRequests.length, 1);
    assert.deepEqual(t.branchFiles(), ['state/tcbs-token.enc']);
    assert.equal(t.stockCalls().length, 0);
    assert.ok(t.tg.at(-1).text.includes('DATA_PASSPHRASE'));
    // mat khau ngan hon 12 ky tu coi nhu thieu
    const r2 = await t.run({ env: { ...DAILY, DATA_PASSPHRASE: 'short' } });
    assert.notEqual(r2.code, 0);
    assert.ok(t.tg.at(-1).text.includes('DATA_PASSPHRASE'));
    assertNoSecrets([...r.lines, ...r2.lines]);
  } finally { await t.close(); }
});

test('chuyen ma tu origin/main (khong doc ban dang checkout)', async () => {
  const t = await setup({ refreshTokens: ['main-rt'] });
  try {
    const file = path.join(t.g.repoDir, 'state', 'tcbs-token.enc');
    save(file, { rt: 'main-rt', seed: fingerprint('seed-rt') }, SECRETS.TOKEN_KEY);
    const git = (...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...a], { cwd: t.g.repoDir });
    git('add', '--', 'state/tcbs-token.enc');
    git('commit', '-q', '-m', 'x');
    git('push', '-q', 'origin', 'HEAD:refs/heads/main');
    // ban dang checkout lech (cu): phai bi bo qua
    save(file, { rt: 'stale-rt', seed: fingerprint('seed-rt') }, SECRETS.TOKEN_KEY);
    const r = await t.run({ env: { ...DAILY } });
    assert.equal(r.code, 0);
    assert.equal(t.fake.tokenRequests.length, 1);
    assert.equal(t.fake.tokenRequests[0].refresh_token, 'main-rt');
    assert.ok(t.branchFiles().includes('state/tcbs-token.enc'));
    assertNoSecrets(r.lines, ['main-rt', 'stale-rt']);
  } finally { await t.close(); }
});

test('khong co ma tren origin/main va khong co nhanh data: dung secret (readMainToken tiem vao)', async () => {
  const t = await setup();
  try {
    let asked = null;
    const r = await t.run({ env: { ...DAILY, DEFAULT_BRANCH: 'trunk' }, readMainToken: async (a) => { asked = a.branch; return null; } });
    assert.equal(r.code, 0);
    assert.equal(asked, 'trunk');
    assert.equal(t.fake.tokenRequests[0].refresh_token, 'seed-rt');
  } finally { await t.close(); }
});

test('thieu TELEGRAM_CHAT_ID: do bang getUpdates, khong in ra nhat ky', async () => {
  const t = await setup();
  try {
    t.setUpdates([{ message: { chat: { id: 555123777 } } }]);
    const r = await t.run({ env: { ...DAILY, TELEGRAM_CHAT_ID: '' } });
    assert.equal(r.code, 0);
    assert.equal(t.tg.length, 2);
    assert.ok(t.tg.every((m) => String(m.chat_id) === '555123777'));
    assertNoSecrets(r.lines, ['555123777']);
  } finally { await t.close(); }
});

test('bo loc hong trong config/telegram.json: warning chung, dong "Bo qua bo loc" trong tin', async () => {
  const t = await setup();
  try {
    const good = JSON.parse(fs.readFileSync(new URL('../../config/telegram.json', import.meta.url), 'utf8')).presets[0];
    fs.mkdirSync(path.join(t.g.repoDir, 'config'));
    fs.writeFileSync(path.join(t.g.repoDir, 'config', 'telegram.json'),
      JSON.stringify({ v: 1, presets: [good, { name: 'Hong', base: {}, conditions: [] }] }));
    const r = await t.run({ env: { ...DAILY } });
    assert.equal(r.code, 0);
    assert.equal(t.tg.length, 1);
    assert.ok(t.tg[0].text.includes('Bỏ qua bộ lọc «Hong»: cấu hình lỗi'));
    assert.ok(r.lines.some((l) => l.startsWith('::warning::')));
    assert.ok(!r.lines.some((l) => l.includes('Hong')));
  } finally { await t.close(); }
});

test('tom tat chay ($GITHUB_STEP_SUMMARY): dung gio / tre, so dem, khong co bi mat', async () => {
  const t = await setup();
  try {
    const file = path.join(t.g.tmp('sum'), 'summary.md');
    const r = await t.run({ env: { GITHUB_EVENT_NAME: 'schedule', SCAN_CRON: CRON_MAIN, GITHUB_STEP_SUMMARY: file }, nowMs: NOW });
    assert.equal(r.code, 0);
    const s = fs.readFileSync(file, 'utf8');
    assert.match(s, /Đúng giờ/);
    assert.match(s, /6\/6/);
    assert.match(s, /2026-12-16|16\/12\/2026/);
    assertNoSecrets(s.split('\n'));
    const file2 = path.join(t.g.tmp('sum'), 'summary.md');
    await t.run({ env: { GITHUB_EVENT_NAME: 'schedule', SCAN_CRON: CRON_BACKUP, GITHUB_STEP_SUMMARY: file2 }, nowMs: Date.parse('2026-12-16T13:30:00Z') });
    assert.match(fs.readFileSync(file2, 'utf8'), /Trễ/);
  } finally { await t.close(); }
});

// ---- keepalive ----
function gitRepo(g, commits) {
  const run = (args, env = {}) => execFileSync('git', args, { cwd: g.repoDir, env: { ...process.env, ...env }, encoding: 'utf8' });
  run(['checkout', '-q', '-b', 'main']);
  for (const c of commits) {
    const when = `${Math.floor(c.ms / 1000)} +0000`;
    run(['-c', `user.name=${c.name}`, '-c', `user.email=${c.email}`, 'commit', '-q', '--allow-empty', '-m', 'x'],
      { GIT_AUTHOR_DATE: when, GIT_COMMITTER_DATE: when });
  }
  return () => Number(run(['rev-list', '--count', 'HEAD']).trim());
}
const DAY = 86400000;
const USER = { name: 'Chu repo', email: 'chu@example.com' };
const BOT = { name: 'github-actions[bot]', email: '41898282+github-actions[bot]@users.noreply.github.com' };

test('keepalive: commit cuoi tren main cu hon 45 ngay -> commit rong; nguong 50 ngay -> nhac', async () => {
  const g = await makeFakeGit();
  try {
    const count = gitRepo(g, [{ ...USER, ms: NOW - 46 * DAY }]);
    const r = await keepalive({ repoDir: g.repoDir, nowMs: NOW, pushBranch: 'main' });
    assert.deepEqual(r, { emptyCommit: true, remind: false });
    assert.equal(count(), 2);
    assert.equal(execFileSync('git', ['rev-list', '--count', 'main'], { cwd: g.bare, encoding: 'utf8' }).trim(), '2'); // da day len origin
    assert.match(execFileSync('git', ['log', '-1', '--format=%s', 'main'], { cwd: g.bare, encoding: 'utf8' }), /Giữ lịch chạy \(commit rỗng\)/);
    assert.match(execFileSync('git', ['log', '-1', '--format=%an'], { cwd: g.repoDir, encoding: 'utf8' }), /github-actions\[bot\]/);
  } finally { g.cleanup(); }
});

test('keepalive: commit bot moi khong tinh la nguoi dung; nguoi dung cu hon 50 ngay -> nhac, khong commit them', async () => {
  const g = await makeFakeGit();
  try {
    const count = gitRepo(g, [{ ...USER, ms: NOW - 60 * DAY }, { ...BOT, ms: NOW - 2 * DAY }]);
    const r = await keepalive({ repoDir: g.repoDir, nowMs: NOW, pushBranch: 'main' });
    assert.deepEqual(r, { emptyCommit: false, remind: true });
    assert.equal(count(), 2);
  } finally { g.cleanup(); }
});

test('keepalive: commit nguoi dung moi -> khong lam gi', async () => {
  const g = await makeFakeGit();
  try {
    const count = gitRepo(g, [{ ...USER, ms: NOW - 10 * DAY }]);
    assert.deepEqual(await keepalive({ repoDir: g.repoDir, nowMs: NOW }), { emptyCommit: false, remind: false });
    assert.equal(count(), 1);
  } finally { g.cleanup(); }
});

// ---- Vong sua 1 ----
const readYml = (rel) => fs.readFileSync(new URL(`../../.github/workflows/${rel}`, import.meta.url), 'utf8');

test('workflow: da xoa spike; scan.yml dat KEEPALIVE_BRANCH chi khi theo lich, test khong chan run.mjs, Node 24', () => {
  assert.ok(!fs.existsSync(new URL('../../.github/workflows/spike.yml', import.meta.url)));
  assert.ok(!fs.existsSync(new URL('../../spike', import.meta.url)));
  const scan = readYml('scan.yml');
  assert.equal(scan.split("KEEPALIVE_BRANCH: ${{ github.event_name == 'schedule' && github.ref_name || '' }}").length, 3);
  assert.equal(scan.split('continue-on-error: true').length, 3);
  assert.equal(scan.split('TESTS_OUTCOME: ${{ steps.test.outcome }}').length, 3);
  assert.equal(scan.split("if: ${{ always() && steps.test.outcome != 'cancelled' }}").length, 3);
  // no bare always() / !cancelled() condition anywhere
  for (const l of scan.split('\n').filter((x) => /^\s*if:/.test(x))) {
    assert.ok(!/if:\s*(\$\{\{\s*)?(always\(\)|!cancelled\(\))\s*(\}\})?\s*$/.test(l), l);
  }
  const uses = [...scan.matchAll(/uses: (\S+)/g)].map((m) => m[1]);
  assert.equal(uses.length, 4);
  assert.ok(uses.every((u) => u === 'actions/checkout@v6' || u === 'actions/setup-node@v6'));
  const nodes = [...scan.matchAll(/node-version: (\S+)/g)].map((m) => m[1]);
  assert.deepEqual(nodes, ['24', '24']);
});

test('ngay nghi (VNINDEX moi nhat khong phai hom nay): chi gia han, khong quet, khong tin', async () => {
  const t = await setup();
  try {
    t.state.end = '2026-12-15';
    const r = await t.run({ env: { GITHUB_EVENT_NAME: 'schedule', SCAN_CRON: CRON_MAIN } });
    assert.equal(r.code, 0);
    assert.equal(t.fake.tokenRequests.length, 1);
    assert.ok(t.fake.calls.every((c) => c.tool === 'getLongTermCandleChart' && c.args.ticker === 'VNINDEX'));
    assert.equal(t.tg.length, 0);
    assert.deepEqual(t.branchFiles(), ['state/tcbs-token.enc']);
    assertNoSecrets(r.lines);
  } finally { await t.close(); }
});

test('fundAt giu nguyen khi quet co ban < 98% (fundLoaded phan anh so ma moi)', async () => {
  const t = await setup();
  try {
    await t.run({ env: ALL });
    assert.equal(t.manifest().fundAt, NOW);
    for (const x of ['AAA', 'BBB', 'CCC']) t.state.ratioFail.add(x);
    const later = NOW + 8 * 86400000;
    const r = await t.run({ env: { GITHUB_EVENT_NAME: 'workflow_dispatch', SCAN_MODE: 'fund' }, nowMs: later });
    assert.equal(r.code, 0);
    const m = t.manifest();
    assert.equal(m.fundAt, NOW);
    assert.equal(m.fundLoaded, 3);
  } finally { await t.close(); }
});

test('hist: luot ngay ghep VNINDEX moi vao hist.bin (market.vnindex)', async () => {
  const t = await setup();
  try {
    t.state.end = '2026-12-15';
    await t.run({ env: ALL, nowMs: Date.parse('2026-12-15T09:00:00Z') });
    const h1 = (await openPackage({ dir: dumpBranch(t), passphrase: SECRETS.DATA_PASSPHRASE })).files.hist;
    const vn1 = unpackSeries(h1.market.vnindex);
    assert.equal(vn1.date.at(-1), '2026-12-15');
    t.state.end = SESSION;
    await t.run({ env: DAILY });
    const h2 = (await openPackage({ dir: dumpBranch(t), passphrase: SECRETS.DATA_PASSPHRASE })).files.hist;
    const vn2 = unpackSeries(h2.market.vnindex);
    assert.equal(vn2.date.at(-1), SESSION);
    assert.ok(vn2.date.includes('2026-12-15'));
    assert.equal(vn2.date.length, vn1.date.length + 1);
  } finally { await t.close(); }
});

test('keepalive noi vao run: KEEPALIVE_BRANCH rong -> khong goi; co -> commit rong duoc day; nhac chi o CRON_MAIN', async () => {
  const t = await setup();
  try {
    const count = gitRepo(t.g, [{ ...USER, ms: NOW - 60 * DAY }]);
    const remote = () => execFileSync('git', ['rev-list', '--count', 'main'], { cwd: t.g.bare, encoding: 'utf8' }).trim();
    const r1 = await t.run({ env: { ...DAILY } });
    assert.equal(r1.code, 0);
    assert.equal(count(), 1);
    assert.equal(t.tg.length, 2); // chi 2 tin bo loc, khong co tin nhac
    const r2 = await t.run({ env: { GITHUB_EVENT_NAME: 'schedule', SCAN_CRON: CRON_MAIN, KEEPALIVE_BRANCH: 'main' } });
    assert.equal(r2.code, 0);
    assert.equal(count(), 2);
    assert.equal(remote(), '2');
    assert.ok(t.tg.some((m) => m.text.includes('sửa một dòng bất kỳ trong README')));
    assertNoSecrets([...r1.lines, ...r2.lines]);
  } finally { await t.close(); }
});

test('loi ngoai du kien sau gia han: tin run_failed chung, ma van duoc day, exit khac 0', async () => {
  const t = await setup();
  try {
    // nhanh data khong co manifest, kdfIter am -> openPackage nem loi (khoa moi) sau khi da gia han
    const src = t.g.tmp('seed');
    fs.mkdirSync(path.join(src, 'state'));
    fs.writeFileSync(path.join(src, 'state', 'tcbs-token.enc'), 'not-a-real-token-file');
    const { pushData } = await import('../../scanner/gitdata.mjs');
    await pushData({ repoDir: t.g.repoDir, srcDir: src, message: 'seed', sleep: noSleep });
    const r = await t.run({ env: { ...DAILY }, kdfIter: -5 });
    assert.notEqual(r.code, 0);
    assert.equal(t.fake.tokenRequests.length, 1);
    assert.ok(t.tg.some((m) => m.text.includes('lỗi không mong đợi')));
    assert.notEqual(t.g.show('state/tcbs-token.enc'), 'not-a-real-token-file'); // ma moi da len
    assertNoSecrets(r.lines);
  } finally { await t.close(); }
});

test('day ma loi lan dau: tin token_push_failed, thu lai truoc khi quet, sau do chay binh thuong', async () => {
  const t = await setup();
  try {
    t.g.failNextPushes(5); // het 5 lan thu cua lan day dau
    const r = await t.run({ env: { ...DAILY } });
    assert.equal(r.code, 0);
    assert.ok(t.tg[0].text.includes('chưa lưu được lên nhánh data'));
    assert.ok(!t.tg[0].text.includes('chạy lại workflow'));
    assert.ok(t.tg[0].text.includes('tự thử lại') && t.tg[0].text.includes('login.html'));
    assert.equal(t.tg.length, 3); // canh bao + 2 tin bo loc
    assert.equal(t.fake.tokenRequests.length, 1);
    assert.ok(t.branchFiles().includes('state/tcbs-token.enc'));
    assert.equal(t.manifest().loaded, 6);
    assertNoSecrets(r.lines);
  } finally { await t.close(); }
});

test('day ma loi o moi lan thu: exit khac 0, canh bao, khong mat im lang', async () => {
  const t = await setup();
  try {
    t.g.failNextPushes(1000);
    const r = await t.run({ env: { GITHUB_EVENT_NAME: 'schedule', SCAN_CRON: CRON_BACKUP }, nowMs: NOW_BACKUP });
    assert.notEqual(r.code, 0);
    assert.ok(t.tg.some((m) => m.text.includes('chưa lưu được lên nhánh data')));
    assert.ok(r.lines.some((l) => l === '::error::token_push_failed'));
    assert.ok(!t.tg.some((m) => m.text.includes('chạy lại workflow')));
    // ma coi nhu mat: tin cuoi bao dang nhap lai du ba secret
    const last = t.tg[t.tg.length - 1].text;
    assert.ok(last.includes('Mất kết nối TCBS') && last.includes('TCBS_CLIENT_ID') && last.includes('TCBS_REFRESH_TOKEN'));
  } finally { await t.close(); }
});

test('renew nem loi SAU khi da luu ma: van day ma moi, exit 2, khong bao renew_failed', async () => {
  const t = await setup();
  try {
    const tmp = t.g.tmp('runner');
    fs.mkdirSync(path.join(tmp, 'tcbs-access')); // ghi access token se loi (EISDIR) sau khi da luu ma
    const r = await t.run({ env: { ...DAILY }, tmpDir: tmp });
    assert.equal(r.code, 2);
    assert.equal(t.fake.tokenRequests.length, 1);
    assert.ok(t.branchFiles().includes('state/tcbs-token.enc'));
    assert.ok(r.lines.some((l) => l.startsWith('::error::renew_step_failed_token_saved')));
    assert.ok(!t.tg.some((m) => m.text.includes('Mất kết nối TCBS')));
    assert.equal(t.tg.length, 1);
    assertNoSecrets(r.lines);
  } finally { await t.close(); }
});

test('renew loi sau khi doi ma NHUNG day ma that bai: tin khong noi \"da luu\", cuoi luot bao mat ma', async () => {
  const t = await setup();
  try {
    t.g.failNextPushes(1000);
    const tmp = t.g.tmp('runner');
    fs.mkdirSync(path.join(tmp, 'tcbs-access'));
    const r = await t.run({ env: { ...DAILY }, tmpDir: tmp });
    assert.equal(r.code, 2);
    assert.ok(r.lines.some((l) => l === '::error::token_push_failed'));
    const texts = t.tg.map((m) => m.text);
    assert.ok(texts[0].includes('CHƯA lưu được') && !texts[0].includes('mã mới đã được lưu'));
    assert.ok(!texts[0].includes('chạy lại workflow'));
    assert.ok(texts.some((x) => x.includes('Mất kết nối TCBS') && x.includes('TCBS_CLIENT_SECRET')));
    assertNoSecrets(r.lines);
  } finally { await t.close(); }
});

test('luot bu 19:07 bi ngat va bi loai: bao catchup_incomplete (khong im lang)', async () => {
  const t = await setup();
  try {
    t.state.end = '2026-12-15';
    await t.run({ env: DAILY, nowMs: Date.parse('2026-12-15T09:00:00Z') });
    t.state.end = SESSION;
    const n = t.tg.length;
    const r = await t.run({ env: { GITHUB_EVENT_NAME: 'schedule', SCAN_CRON: CRON_BACKUP }, nowMs: NOW_BACKUP, budgetMs: 0 });
    assert.ok(r.lines.some((l) => l.startsWith('::warning::daily_not_applied')));
    assert.equal(t.manifest().session, '2026-12-15');
    const added = t.tg.slice(n).map((m) => m.text);
    assert.equal(added.length, 1);
    assert.match(added[0], /Lượt bù đã chạy xong nhưng dữ liệu vẫn chưa đủ \(0\/6 mã\)/);
    // luot khong phai bu thi van im lang nhu truoc (xem test 'quet phien moi bi ngat')
  } finally { await t.close(); }
});

test('quet phien moi bi ngat (loaded < da co): giu nguyen d.bin/wm.bin/manifest cua phien truoc', async () => {
  const t = await setup();
  try {
    t.state.end = '2026-12-15';
    await t.run({ env: DAILY, nowMs: Date.parse('2026-12-15T09:00:00Z') });
    const before = { d: t.blob('d.bin'), wm: t.blob('wm.bin') };
    const m1 = t.manifest();
    assert.equal(m1.loaded, 6);
    t.state.end = SESSION;
    const r = await t.run({ env: DAILY, budgetMs: 0 }); // het gio ngay: aborted, loaded 0
    assert.equal(t.blob('d.bin'), before.d);
    assert.equal(t.blob('wm.bin'), before.wm);
    const m2 = t.manifest();
    assert.equal(m2.session, '2026-12-15');
    assert.equal(m2.loaded, 6);
    assert.ok(r.lines.some((l) => l.startsWith('::warning::daily_not_applied')));
    assert.equal(t.tg.length, 2); // chi 2 tin cua luot dau
    assertNoSecrets(r.lines);
  } finally { await t.close(); }
});

test('TESTS_OK=false: gia han + luu ma + bao tests_failed, khong quet, exit 1', async () => {
  const t = await setup();
  try {
    const r = await t.run({ env: { ...DAILY, TESTS_OK: 'false' } });
    assert.equal(r.code, 1);
    assert.equal(t.fake.tokenRequests.length, 1);
    assert.deepEqual(t.branchFiles(), ['state/tcbs-token.enc']);
    assert.equal(t.fake.calls.length, 0);
    assert.equal(t.tg.length, 1);
    assert.ok(t.tg[0].text.includes('Bộ kiểm thử lỗi'));
    // TESTS_OK='true' hoac thieu thi chay binh thuong
    const r2 = await t.run({ env: { ...DAILY, TESTS_OK: 'true' } });
    assert.equal(r2.code, 0);
  } finally { await t.close(); }
});

test('TESTS_OUTCOME: failure bao tests_failed; skipped chi gia han, khong quet, khong bao loi test', async () => {
  const t = await setup();
  try {
    const r = await t.run({ env: { ...DAILY, TESTS_OUTCOME: 'skipped' } });
    assert.equal(r.code, 1);
    assert.equal(t.fake.tokenRequests.length, 1);
    assert.deepEqual(t.branchFiles(), ['state/tcbs-token.enc']);
    assert.equal(t.fake.calls.length, 0);
    assert.equal(t.tg.length, 0);
    const r2 = await t.run({ env: { ...DAILY, TESTS_OUTCOME: 'failure' } });
    assert.equal(r2.code, 1);
    assert.ok(t.tg.some((m) => m.text.includes('Bộ kiểm thử lỗi')));
    const n = t.tg.length;
    const r3 = await t.run({ env: { ...DAILY, TESTS_OUTCOME: 'success' } });
    assert.equal(r3.code, 0);
    assert.ok(t.tg.length > n);
  } finally { await t.close(); }
});

test('mask: chat id lay tu getUpdates va gia tri nhieu dong deu duoc che tung dong', async () => {
  const t = await setup();
  try {
    t.setUpdates([{ message: { chat: { id: 555123777 } } }]);
    const r = await t.run({ env: { ...DAILY, TELEGRAM_CHAT_ID: '', TCBS_CLIENT_SECRET: 'csecLINEone\ncsecLINEtwo' } });
    assert.equal(r.code, 0);
    for (const m of ['555123777', 'csecLINEone', 'csecLINEtwo']) assert.ok(r.lines.includes(`::add-mask::${m}`), m);
    assert.ok(r.lines.indexOf('::add-mask::555123777') > r.lines.indexOf('::add-mask::csecLINEone'));
    assertNoSecrets(r.lines, ['555123777', 'csecLINEone', 'csecLINEtwo']);
  } finally { await t.close(); }
});

// ---------- Task 15: tin hieu thuc te + thong ke chu nhat ----------

const LOOSE = { name: 'Rong', base: { exchanges: ['HOSE', 'HNX', 'UPCOM'], minValueBn: 0 }, conditions: [{ id: 'r1', on: true, type: 'rs', min: 50 }] };
const writeTg = (t, presets) => {
  fs.mkdirSync(path.join(t.g.repoDir, 'config'), { recursive: true });
  fs.writeFileSync(path.join(t.g.repoDir, 'config', 'telegram.json'), JSON.stringify({ v: 1, presets }));
};
const SUN = { GITHUB_EVENT_NAME: 'workflow_dispatch', SCAN_MODE: 'all' };
const pkgOf = async (t) => openPackage({ dir: dumpBranch(t), passphrase: SECRETS.DATA_PASSPHRASE });

test('T15: ghi tin hieu o diem gui Telegram; trung phien khong ghi lai; log chi co so dem', async () => {
  const t = await setup();
  try {
    writeTg(t, [LOOSE]);
    const r = await t.run({ env: ALL });
    assert.equal(r.code, 0);
    assert.equal(t.manifest().telegramSentFor, SESSION);
    const f = (await pkgOf(t)).files.signals;
    assert.equal(f.list.length, 6);
    assert.deepEqual(Object.keys(f.list[0]).sort(), ['c', 'kd', 'p', 's', 't']);
    assert.equal(f.list[0].kd, 'trade');
    assert.equal(f.list[0].s, SESSION);
    assert.equal(f.list[0].p, 'Rong');
    assert.ok(r.lines.some((l) => l === 'signals: recorded=6 overlap=0'));
    for (const tk of TICKERS) assert.ok(!r.lines.some((l) => !l.startsWith('::add-mask::') && l.includes(tk)), 'log lo ma');
    assertNoSecrets(r.lines);
    // Luot bu cung phien da gui: khong gui lai, khong ghi lai
    const sent = t.tg.length;
    await t.run({ env: DAILY });
    assert.equal(t.tg.length, sent);
    assert.equal((await pkgOf(t)).files.signals.list.length, 6);
  } finally { await t.close(); }
});

// Gia theo ngay (khong phu thuoc cua so 40 nen) o muc du lon de buoc gia khong lam vuong tran.
const byDay = (a, end) => ({ ticker: a.ticker, data: bars(40, end()).map((b) => {
  const px = 20000 + Math.round(Date.parse(b.tradingDate) / 86400000 - 20800) * 100;
  return { ...b, open: px, high: px * 1.01, low: px * 0.99, close: px };
}) });

test('T15: chu nhat do hieu qua: cham tin hieu, ghi signals+stats, statsAt, khong con tin thong ke tuan', async () => {
  let t;
  t = await setup({ fixtures: { getLongTermCandleChart: (a) => byDay(a, () => t.state.end) } });
  try {
    writeTg(t, [LOOSE]);
    t.state.end = '2026-12-01';
    await t.run({ env: ALL, nowMs: Date.parse('2026-12-01T09:00:00Z') });
    assert.equal((await pkgOf(t)).files.signals.list.length, 6);
    t.state.end = SESSION;
    const r = await t.run({ env: SUN });
    assert.equal(r.code, 0);
    const m = t.manifest();
    assert.equal(m.statsAt, NOW);
    assert.equal(m.statsSentFor, undefined);
    assert.ok(m.files.stats.bytes > 0 && m.files.signals.bytes > 0);
    const p = await pkgOf(t);
    const scored = p.files.signals.list.filter((x) => x.s === '2026-12-01');
    assert.ok(scored.every((x) => x.r !== undefined || ['ceiling', 'gap'].includes(x.k)), 'tin hieu 12/01 da du 15 phien phai duoc cham');
    assert.equal(p.files.stats.v, 1);
    assert.ok(p.files.stats.live.Rong);
    assert.equal(r.text.filter((x) => x.startsWith('📊 Hiệu quả bộ lọc')).length, 0);
    assert.ok(r.lines.some((l) => /^measure: scored=\d+ open=\d+ noData=\d+ signals=\d+$/.test(l)));
    for (const tk of TICKERS) assert.ok(!r.lines.some((l) => !l.startsWith('::add-mask::') && l.includes(tk)));
    await t.run({ env: SUN });
    assert.equal(t.tg.filter((x) => x.text.startsWith('📊 Hiệu quả bộ lọc')).length, 0);
  } finally { await t.close(); }
});

test('T15: do hieu qua loi: tin measure_failed, goi ngay van duoc ghi, exit khong doi', async () => {
  const t = await setup();
  try {
    const r = await t.run({ env: ALL, measureImpl: () => { throw Object.assign(new Error('boom-SECRET'), { code: 'boom' }); } });
    assert.equal(r.code, 0);
    assert.equal(t.manifest().telegramSentFor, SESSION);
    assert.equal(t.manifest().statsAt, undefined);
    assert.equal(t.manifest().loaded, 6);
    assert.ok(r.text.some((x) => x.includes('đo hiệu quả')));
    assert.ok(r.lines.some((l) => l === '::warning::measure_failed code=boom'));
    assert.ok(!r.lines.some((l) => l.includes('boom-SECRET')));
    assert.equal(t.fake.tokenRequests.length, 1);
  } finally { await t.close(); }
});

test('T15 fix1: du ngan sach it -> bo qua backtest (canh bao ma), giu backtest cu', async () => {
  const t = await setup();
  try {
    writeTg(t, [LOOSE]);
    await t.run({ env: ALL });
    const prev = (await pkgOf(t)).files.stats;
    assert.ok(prev.backtest, 'lan dau co backtest');
    t.state.end = '2026-12-17';
    const r = await t.run({ env: SUN, nowMs: Date.parse('2026-12-17T09:00:00Z'), clock: () => 0, budgetMs: 14 * 60000 });
    assert.ok(r.lines.some((l) => l === '::warning::backtest_skipped code=budget'));
    const now = (await pkgOf(t)).files.stats;
    assert.deepEqual(now.backtest, prev.backtest);
    assert.equal(now.session, '2026-12-17');
  } finally { await t.close(); }
});

test('T15 fix1: signals.bin khong giai ma duoc (khoa dung) -> giu byte cu, canh bao, khong ghi stats', async () => {
  const t = await setup();
  try {
    writeTg(t, [LOOSE]);
    await t.run({ env: ALL });
    const clone = t.g.tmp('clone');
    const git = (args, cwd) => execFileSync('git', ['-c', 'user.email=a@b.c', '-c', 'user.name=x', ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    git(['clone', '--quiet', '--branch', 'data', t.g.bare, clone], t.g.tmp('x'));
    fs.writeFileSync(path.join(clone, 'signals.bin'), Buffer.from('garbage-not-encrypted'));
    git(['commit', '-qam', 'corrupt'], clone);
    git(['push', '-q', '--force', 'origin', 'data'], clone);
    const bad = t.blob('signals.bin');
    const statsBefore = t.blob('stats.bin');
    t.state.end = '2026-12-17';
    const r = await t.run({ env: ALL, nowMs: Date.parse('2026-12-17T09:00:00Z') });
    assert.equal(r.code, 0);
    assert.ok(r.lines.some((l) => l.startsWith('::warning::signals_unreadable')));
    assert.equal(t.blob('signals.bin'), bad);
    assert.equal(t.blob('stats.bin'), statsBefore);
    assert.equal(t.manifest().session, '2026-12-17', 'quet ngay van chay');
  } finally { await t.close(); }
});

test('T15 fix1: ma roi khoi universe nhung con tin hieu chua cham -> hist giu lai; ma khac thi khong', async () => {
  let t;
  let drop = false;
  t = await setup({ fixtures: { getMarketVolatility: (a) => ({ data: [{ data: SNAP[a.exchange].filter((x) => !(drop && (x === 'FFF' || x === 'EEE'))).map((x) => ({ t: x, val: 22e9, avgrs: 60, mc: 1e12 })) }] }) } });
  try {
    // chi FFF co tin hieu: bo loc chi nhan HNX/UPCOM... dung cau hinh rong cho UPCOM
    writeTg(t, [{ ...LOOSE, base: { exchanges: ['UPCOM'], minValueBn: 0 } }]);
    t.state.end = '2026-12-01';
    await t.run({ env: ALL, nowMs: Date.parse('2026-12-01T09:00:00Z') });
    const sig1 = (await pkgOf(t)).files.signals.list.map((x) => x.t).sort();
    assert.deepEqual(sig1, ['EEE', 'FFF']);
    drop = true;
    t.state.end = '2026-12-02';
    const r = await t.run({ env: DAILY, nowMs: Date.parse('2026-12-02T09:00:00Z') });
    assert.ok(r.lines.some((l) => l === 'hist: carried=2'));
    const h = (await pkgOf(t)).files.hist.stocks.map((s) => s.t);
    assert.ok(h.includes('EEE') && h.includes('FFF'));
    assert.ok(!r.lines.some((l) => !l.startsWith('::add-mask::') && /EEE|FFF/.test(l)));
  } finally { await t.close(); }
});
