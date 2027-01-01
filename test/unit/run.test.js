// Toan bo luot chay: TCBS gia (fake-tcbs), Telegram gia (fetchImpl) va git cuc bo (fake-git). Khong co mang.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { main } from '../../scanner/run.mjs';
import { CRON_MAIN as CRON_THAT } from '../../scanner/schedule.mjs';
import { keepalive } from '../../scanner/keepalive.mjs';
import { AS, RESOURCE } from '../../scanner/tcbs.mjs';
import { save, fingerprint } from '../../scanner/token-store.mjs';
import { openPackage } from '../../scanner/package.mjs';
import { openJournal, readJournal, saveJournal } from '../../scanner/journal.mjs';
import { PRESETS } from '../../src/screener/model.js';
import { unpackSeries } from '../../src/shared/pack.js';
import { startFakeTcbs } from '../helpers/fake-tcbs.mjs';
import { makeFakeGit } from '../helpers/fake-git.mjs';

const NOW = Date.parse('2026-12-16T09:00:00Z'); // 16:00 VN, phien da dong
const NOW_BACKUP = Date.parse('2026-12-16T12:10:00Z'); // 19:10 VN
const SESSION = '2026-12-16';
const CRON_MAIN = '7 7 * * 1-5';
const CRON_BACKUP = '7 12 * * 1-5';
const CRON_FUND = '23 2 * * 6';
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
    getBalanceSheetForNonBank: () => ({ result: [] }),
    getIncomeStatementForBank: () => ({ result: [{ year: 2026, quarter: 4, totalOperationIncome: 900, shareHolderIncome: 50 }] }),
    getDividendPaymentHistories: () => ({ listDividendPaymentHis: [] }),
    getVolumeAndForeign: () => {
      const [y, m, d] = state.end.split('-');
      return { listVolumeForeignInfoDto: [{ dateReport: `${d}/${m}/${y}`, netForeignVol: 100000 }] };
    },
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

test('luot dau (khong co nhanh data, che do all): token luu truoc khi quet, goi du lieu, khong gui ket qua bo loc', async () => {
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
    assert.deepEqual(t.branchFiles(), ['d.bin', 'f.bin', 'journal.bin', 'manifest.json', 'state/tcbs-token.enc', 'wm.bin']);
    assert.equal(t.g.commitCount(), 1);
    const m = t.manifest();
    assert.equal(m.session, SESSION);
    assert.equal(m.closed, true);
    assert.equal(m.universe, 6);
    assert.equal(m.loaded, 6);
    assert.equal(m.fundLoaded, 6);
    assert.equal(m.fundAt, NOW);
    assert.equal(m.histMax, undefined);
    assert.equal(m.statsAt, undefined);
    assert.equal(t.tg.length, 0, 'phien binh thuong: khong tin nao');
    const pkg = await openPackage({ dir: dumpBranch(t), passphrase: SECRETS.DATA_PASSPHRASE });
    assert.equal(pkg.rotated, false);
    assert.deepEqual(Object.keys(pkg.files).sort(), ['d', 'f', 'wm']);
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

test('luot bu cung phien khi da du: chi gia han ma, khong quet', async () => {
  const t = await setup();
  try {
    await t.run({ env: { ...DAILY } });
    const callsBefore = t.fake.calls.length;
    const tokBefore = t.g.show('state/tcbs-token.enc');
    const r = await t.run({ env: { GITHUB_EVENT_NAME: 'schedule', SCAN_CRON: CRON_BACKUP }, nowMs: NOW_BACKUP });
    assert.equal(r.code, 0);
    assert.equal(t.fake.tokenRequests.length, 2);
    assert.equal(t.tg.length, 0);
    const newCalls = t.fake.calls.slice(callsBefore);
    assert.ok(newCalls.every((c) => c.tool === 'getLongTermCandleChart' && c.args.ticker === 'VNINDEX'), 'chi duoc hoi VNINDEX de xac dinh phien');
    assert.notEqual(t.g.show('state/tcbs-token.enc'), tokBefore); // ma moi da duoc luu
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
    assertNoSecrets(r.lines, [NEW]);
  } finally { await t.close(); }
});

test('DATA_PASSPHRASE sai, khong co ROTATE_DATA: dung, du lieu cu giu nguyen byte, bao pass_mismatch', async () => {
  const t = await setup();
  try {
    await t.run({ env: ALL });
    const snap = () => {
      const d = dumpBranch(t);
      return Object.fromEntries(['manifest.json', 'd.bin', 'f.bin', 'wm.bin'].map((n) => [n, fs.readFileSync(path.join(d, n)).toString('base64')]));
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
    assert.equal(t.g.commitCount(), 1);
    const r2 = await t.run({ env: { ...DAILY } });
    assert.equal(r2.code, 0);
    // moi (ma, khung W/M) chi duoc tai dung mot lan qua hai luot
    assert.equal(t.stockCalls(['W', 'M']).length, 12);
    const m2 = t.manifest();
    assert.equal(m2.loaded, 6);
    assert.equal(t.tg.length, 0);
  } finally { await t.close(); }
});

test('ma TCBS chet: exit khac 0, tin renew_rejected (chay lai truoc), goi khong bi ghi de, khong goi MCP', async () => {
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
    assert.equal(dead.tokenRequests.length, 4);
    assert.ok(r.lines.some((l) => l.includes('::error::renew_failed') && l.includes('tries=4')));
    assert.equal(dead.calls.length, 0);
    assert.equal(t.dataSha(), sha);
    assert.deepEqual(t.branchFiles(), files);
    assert.equal(t.tg.length, sent + 1);
    // 502 khong phan biet ma chet voi may chu loi: tin bao chay lai mot lan truoc khi dang nhap lai
    const last = t.tg.at(-1).text;
    assert.ok(last.includes('TCBS từ chối gia hạn mã (HTTP 502)'));
    assert.ok(last.includes('Chạy lại workflow') && last.includes('login.html'));
    assert.ok(!last.includes('Mất kết nối TCBS'));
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
  const t = await setup({ refreshTokens: [] }); // ma chet -> co mot canh bao de gui
  try {
    t.setUpdates([{ message: { chat: { id: 555123777 } } }]);
    const r = await t.run({ env: { ...DAILY, TELEGRAM_CHAT_ID: '' } });
    assert.notEqual(r.code, 0);
    assert.equal(t.tg.length, 1);
    assert.equal(String(t.tg[0].chat_id), '555123777');
    assertNoSecrets(r.lines, ['555123777']);
  } finally { await t.close(); }
});

test('manifest cu con telegramSentFor: van mo duoc, lan ghi ke tiep bo truong do', async () => {
  const t = await setup();
  try {
    await t.run({ env: ALL });
    const clone = t.g.tmp('clone-m');
    const git = (args, cwd) => execFileSync('git', ['-c', 'user.email=a@b.c', '-c', 'user.name=x', ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    git(['clone', '--quiet', '--branch', 'data', t.g.bare, clone], t.g.tmp('z'));
    const file = path.join(clone, 'manifest.json');
    fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file, 'utf8')), telegramSentFor: SESSION }));
    git(['commit', '-qam', 'manifest cu'], clone);
    git(['push', '-q', '--force', 'origin', 'data'], clone);
    assert.equal(t.manifest().telegramSentFor, SESSION);
    t.state.end = '2026-12-17';
    const r = await t.run({ env: ALL, nowMs: Date.parse('2026-12-17T09:00:00Z') });
    assert.equal(r.code, 0);
    const m = t.manifest();
    assert.equal(m.session, '2026-12-17');
    assert.equal(m.loaded, 6);
    assert.ok(!('telegramSentFor' in m));
    assert.equal(t.tg.length, 0);
  } finally { await t.close(); }
});

test('goi quet giua phien (chay tay): luot bu quet lai de co gia dong cua', async () => {
  const t = await setup();
  try {
    await t.run({ env: ALL, nowMs: Date.parse('2026-12-16T04:00:00Z') });
    assert.equal(t.manifest().closed, false);
    const r = await t.run({ env: { GITHUB_EVENT_NAME: 'schedule', SCAN_CRON: CRON_BACKUP }, nowMs: NOW_BACKUP });
    assert.equal(r.code, 0);
    assert.equal(t.manifest().closed, true);
    assert.ok(t.branchFiles().includes('journal.bin'));
  } finally { await t.close(); }
});

test('tom tat chay ($GITHUB_STEP_SUMMARY): dung gio / tre, so dem, khong co bi mat', async () => {
  const t = await setup();
  try {
    const file = path.join(t.g.tmp('sum'), 'summary.md');
    const r = await t.run({ env: { GITHUB_EVENT_NAME: 'schedule', SCAN_CRON: CRON_MAIN, GITHUB_STEP_SUMMARY: file }, nowMs: Date.parse('2026-12-16T08:06:00Z') });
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
  assert.equal(scan.split("if: ${{ always() && steps.test.outcome != 'cancelled' }}").length, 2);
  assert.equal(scan.split("if: ${{ always() && steps.test.outcome != 'cancelled' && steps.test.outcome != 'skipped' }}").length, 2);
  // Luot chinh: lich trong yml, dieu kien job, buoc cho va schedule.mjs phai cung mot cron; cho xong moi lay code, toi 15:05 VN.
  assert.equal(scan.split(`'${CRON_MAIN}'`).length, 4);
  assert.equal(CRON_MAIN, CRON_THAT);
  assert.ok(scan.indexOf("date -u -d '08:05'") > 0 && scan.indexOf("date -u -d '08:05'") < scan.indexOf('uses: actions/checkout'));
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

// HNX sang HOSE (kich ban day du o exchange-move.test.js): o day chi kiem phan noi vao goi, co ban, nhat ky va canh bao.
test('HNX rong han: ma va co ban o lai goi, quet tinh la du, khong bao dong moi ngay, nhat ky bo ma nen cu', async () => {
  const lists = structuredClone(SNAP);
  const gone = new Set();
  const t = await setup({ fixtures: {
    getMarketVolatility: (a) => ({ data: [{ data: lists[a.exchange].map((x) => ({ t: x, val: 22e9, avgrs: 60, mc: 1e12 })) }] }),
    getLongTermCandleChart: (a) => ({ ticker: a.ticker, data: gone.has(a.ticker) ? [] : bars(40, t.state.end).map((b) => ({ ...b, volume: 1e9 })) }),
  } });
  try {
    await t.run({ env: ALL });
    const sent = t.tg.length;
    lists.HNX = [];
    for (const x of SNAP.HNX) { gone.add(x); t.state.ratioFail.add(x); }
    for (const day of ['2026-12-17', '2026-12-18']) {
      t.state.end = day;
      const r = await t.run({ env: ALL, nowMs: Date.parse(`${day}T09:00:00Z`) });
      assert.equal(r.code, 0);
      assert.deepEqual([t.manifest().session, t.manifest().universe, t.manifest().loaded], [day, 6, 6]);
      assert.ok(r.lines.includes('kept=2 old-bars=2'));
      assert.ok(!r.lines.some((l) => TICKERS.some((x) => l.includes(x))), 'log chi co so dem');
      const again = await t.run({ env: { GITHUB_EVENT_NAME: 'schedule', SCAN_CRON: CRON_BACKUP }, nowMs: Date.parse(`${day}T12:10:00Z`) });
      // 2/6 ma chua co nen phien nay: luot bu hoi lai dung 2 ma do (nen co the ve tre), khong bao dong, khong ghi lai nhat ky.
      assert.equal(t.manifest().fresh, 4);
      assert.ok(again.lines.includes('plan: backup_catch_up'));
      assert.ok(!again.lines.some((l) => /plan: backup_already_done/.test(l)));
    }
    // Quet tuan: ma dang vang chua co so moi khong lam ket fundAt (ma con giao dich thi van phai du 98%).
    const sat = Date.parse('2026-12-26T02:23:00Z');
    await t.run({ env: { GITHUB_EVENT_NAME: 'schedule', SCAN_CRON: CRON_FUND }, nowMs: sat });
    assert.deepEqual([t.manifest().fundAt, t.manifest().fundLoaded], [sat, 4]);
    assert.equal(t.tg.slice(sent).filter((m) => /⚠️/.test(m.text)).length, 0);
    const pkg = await pkgOf(t);
    const kept = pkg.files.d.stocks.find((s) => s.t === 'CCC');
    assert.equal(kept.ex, 'HNX');
    assert.equal(unpackSeries(kept.d).date.at(-1), SESSION);
    assert.equal(pkg.files.f.CCC.pe, 10);
    assert.equal(pkg.files.f.CCC.at, NOW);
    const day = (await journalOf(t)).journal.days.at(-1);
    assert.equal(day.s, '2026-12-18');
    assert.ok(Object.values(day.groups).some((g) => g.includes('AAA')));
    assert.ok(![...Object.values(day.groups), ...Object.values(day.hits).map((x) => x.t)].some((x) => /CCC|DDD/.test(x)));
  } finally { await t.close(); }
});

test('ma tam roi danh sach quet: so co ban duoc giu qua luot quet tuan, qua han thi bo', async () => {
  let low = 22e9;
  const t = await setup({ fixtures: {
    getMarketVolatility: (a) => ({ data: [{ data: SNAP[a.exchange].map((x) => ({ t: x, val: x === 'AAA' ? low : 22e9, avgrs: 60, mc: 1e12 })) }] }),
  } });
  try {
    await t.run({ env: ALL });
    low = 0;
    const weekly = async (day) => { t.state.end = day; await t.run({ env: ALL, nowMs: Date.parse(`${day}T09:00:00Z`) }); return pkgOf(t); };
    const a = await weekly('2026-12-19');
    assert.ok(!a.files.d.stocks.some((s) => s.t === 'AAA'));
    assert.equal(a.files.f.AAA.at, NOW);
    assert.equal((await weekly('2027-01-20')).files.f.AAA, undefined);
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
    assert.equal(t.tg.length, 0); // khong co tin nhac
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
    assert.equal(t.tg.length, 1); // chi canh bao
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
    assert.equal(t.tg.length, 0);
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
    assert.equal(t.manifest().loaded, 6);
    assert.equal(t.tg.length, n);
  } finally { await t.close(); }
});

test('mask: chat id lay tu getUpdates va gia tri nhieu dong deu duoc che tung dong', async () => {
  const t = await setup({ refreshTokens: [] }); // ma chet -> co canh bao nen phai do chat id
  try {
    t.setUpdates([{ message: { chat: { id: 555123777 } } }]);
    const r = await t.run({ env: { ...DAILY, TELEGRAM_CHAT_ID: '', TCBS_CLIENT_SECRET: 'csecLINEone\ncsecLINEtwo' } });
    assert.equal(t.tg.length, 1);
    for (const m of ['555123777', 'csecLINEone', 'csecLINEtwo']) assert.ok(r.lines.includes(`::add-mask::${m}`), m);
    assert.ok(r.lines.indexOf('::add-mask::555123777') > r.lines.indexOf('::add-mask::csecLINEone'));
    assertNoSecrets(r.lines, ['555123777', 'csecLINEone', 'csecLINEtwo']);
  } finally { await t.close(); }
});

// ---------- he thong do hieu qua da bo ----------

const pkgOf = async (t) => openPackage({ dir: dumpBranch(t), passphrase: SECRETS.DATA_PASSPHRASE });

test('khong con do hieu qua: khong ghi hist/signals/stats, log khong co signals:/measure:', async () => {
  const t = await setup();
  try {
    const r = await t.run({ env: ALL });
    assert.equal(r.code, 0);
    assert.deepEqual(Object.keys((await pkgOf(t)).files).sort(), ['d', 'f', 'wm']);
    assert.ok(!r.lines.some((l) => /^(signals|measure|hist):|backtest/.test(l)));
  } finally { await t.close(); }
});

test('goi du lieu cu co hist/signals/stats.bin: bo qua, giu nguyen byte, quet van chay', async () => {
  const t = await setup();
  try {
    await t.run({ env: ALL });
    const clone = t.g.tmp('clone');
    const git = (args, cwd) => execFileSync('git', ['-c', 'user.email=a@b.c', '-c', 'user.name=x', ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    git(['clone', '--quiet', '--branch', 'data', t.g.bare, clone], t.g.tmp('x'));
    for (const n of ['hist', 'signals', 'stats']) fs.writeFileSync(path.join(clone, `${n}.bin`), Buffer.from(`cu-${n}-khong-doc-duoc`));
    git(['add', '-A'], clone);
    git(['commit', '-qm', 'legacy'], clone);
    git(['push', '-q', '--force', 'origin', 'data'], clone);
    const before = ['hist', 'signals', 'stats'].map((n) => t.blob(`${n}.bin`));
    t.state.end = '2026-12-17';
    const r = await t.run({ env: ALL, nowMs: Date.parse('2026-12-17T09:00:00Z') });
    assert.equal(r.code, 0);
    assert.equal(t.manifest().session, '2026-12-17');
    assert.ok(!r.lines.some((l) => /signals_unreadable|measure_failed|::warning::.*(hist|stats)\.bin/.test(l)));
    assert.deepEqual(['hist', 'signals', 'stats'].map((n) => t.blob(`${n}.bin`)), before);
  } finally { await t.close(); }
});

// Doc nhat ky tren nhanh data bang dung khoa cua goi (openPackage tra khoa).
async function journalOf(t, passphrase = SECRETS.DATA_PASSPHRASE) {
  const dir = dumpBranch(t);
  return { ...(await openJournal({ dir, passphrase, nowMs: 1 })), files: fs.readdirSync(dir) };
}
const NEXT = { env: ALL, nowMs: Date.parse('2026-12-17T09:00:00Z') };

test('nhat ky tin hieu: moi phien mot dong, du cac bo mau, cong don qua cac phien; log chi co so dem', async () => {
  // khoi luong lon de ma qua duoc nguong thanh khoan cua bo mau
  const t = await setup({ fixtures: { getLongTermCandleChart: (a) => ({ ticker: a.ticker, data: bars(40, t.state.end).map((x) => ({ ...x, volume: 1e9 })) }) } });
  try {
    const r1 = await t.run({ env: ALL });
    const one = await journalOf(t);
    assert.deepEqual(one.journal.days.map((d) => d.s), [SESSION]);
    assert.equal(Object.keys(one.journal.sets).length, PRESETS.length);
    assert.deepEqual(Object.keys(one.journal.days[0].hits).sort(), Object.keys(one.journal.sets).sort());
    assert.deepEqual(new Set(Object.values(one.journal.days[0].groups)), new Set([TICKERS.join(' '), TICKERS.slice(0, 4).join(' ')]));
    // nen tuan va so co ban da duoc ghep vao: hai bo nay khong bo ma nao vi thieu du lieu
    for (const id of ['tightBase', 'quality']) {
      const [key] = Object.entries(one.journal.sets).find(([, x]) => x.id === id);
      assert.equal(one.journal.days[0].hits[key].x, 0, id);
    }
    assert.equal(Object.keys(one.journal.days[0].px).length, 6);
    assert.ok(r1.lines.includes(`journal: sessions=1 sets=${PRESETS.length}`));
    assertNoSecrets(r1.lines);
    assert.ok(!r1.lines.some((l) => /journal/.test(l) && TICKERS.some((x) => l.includes(x))));
    t.state.end = '2026-12-17';
    assert.equal((await t.run(NEXT)).code, 0);
    const two = await journalOf(t);
    assert.deepEqual(two.journal.days.map((d) => d.s), [SESSION, '2026-12-17']);
    assert.deepEqual(two.journal.days[0], one.journal.days[0], 'phien cu khong bi dong toi');
    // du 5 phien sau phien dau: ket qua duoc luu vao nhat ky
    t.state.end = '2026-12-23';
    assert.equal((await t.run({ env: ALL, nowMs: Date.parse('2026-12-23T09:00:00Z') })).code, 0);
    const { days } = (await journalOf(t)).journal;
    assert.deepEqual(days[0].out ? Object.keys(days[0].out) : [], ['5']);
    assert.deepEqual(days[1].out ? Object.keys(days[1].out) : [], ['5']);
    assert.equal(days.at(-1).s, '2026-12-23');
    assert.deepEqual(Object.keys(days.at(-1).out ?? {}), []);
    assert.ok(days.length > 3, 'phien bi lo giua 17 va 23 duoc ghi bu');
    assert.ok(Number.isFinite(days[0].out[5].v));
    assert.deepEqual(days[0].hits, one.journal.days[0].hits);
  } finally { await t.close(); }
});

test('nhat ky tin hieu: phien chua dong thi khong ghi', async () => {
  const t = await setup();
  try {
    await t.run({ env: ALL, nowMs: Date.parse('2026-12-16T04:00:00Z') });
    assert.ok(!t.branchFiles().includes('journal.bin'));
  } finally { await t.close(); }
});

test('nhat ky tin hieu: doi mat khau thi ban cu duoc cat rieng tren nhanh data, nguyen byte', async () => {
  const t = await setup();
  try {
    await t.run({ env: ALL });
    const old = t.blob('journal.bin');
    const NEW = 'another-passphrase-789';
    const r = await t.run({ env: { ...DAILY, DATA_PASSPHRASE: NEW, ROTATE_DATA: '1' } });
    assert.equal(r.code, 0);
    const kept = t.branchFiles().filter((f) => /^journal-old-\d+\.bin$/.test(f));
    assert.equal(kept.length, 1);
    assert.equal(t.blob(kept[0]), old);
    const cu = await readJournal(new Uint8Array(fs.readFileSync(path.join(dumpBranch(t), kept[0]))), SECRETS.DATA_PASSPHRASE);
    assert.equal(cu.days.length, 1, 'mat khau cu van mo duoc ban cat rieng, du manifest cu da bi thay');
    assert.equal((await journalOf(t, NEW)).journal.days.length, 1);
    assert.ok(r.lines.includes('::warning::journal_set_aside'));
  } finally { await t.close(); }
});

test('nhat ky tin hieu loi: quet va ghi goi van chay, exit 0, co tin bao', async () => {
  const t = await setup();
  try {
    await t.run({ env: ALL });
    // journal.bin la thu muc -> doc loi EISDIR
    const clone = t.g.tmp('clone-j');
    const git = (args, cwd) => execFileSync('git', ['-c', 'user.email=a@b.c', '-c', 'user.name=x', ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    git(['clone', '--quiet', '--branch', 'data', t.g.bare, clone], t.g.tmp('y'));
    fs.rmSync(path.join(clone, 'journal.bin'));
    fs.mkdirSync(path.join(clone, 'journal.bin'));
    fs.writeFileSync(path.join(clone, 'journal.bin', 'x'), 'x');
    git(['add', '-A'], clone); git(['commit', '-qm', 'hong'], clone); git(['push', '-q', '--force', 'origin', 'data'], clone);
    t.state.end = '2026-12-17';
    const n = t.tg.length;
    const r = await t.run(NEXT);
    assert.equal(r.code, 0);
    assert.equal(t.manifest().session, '2026-12-17');
    assert.equal(r.text.slice(n).filter((x) => /nhật ký tín hiệu/.test(x)).length, 1);
    assert.ok(r.lines.some((l) => l.startsWith('::warning::journal_failed')));
  } finally { await t.close(); }
});

test('khoi ngoai thieu o luot chinh: giu so phien truoc, luot bu chi goi bu cac ma thieu', async () => {
  const drop = new Set();
  const t = await setup({ fixtures: {
    getVolumeAndForeign: (a) => {
      if (drop.has(a.ticker)) return { listVolumeForeignInfoDto: [] };
      const [y, m, d] = t.state.end.split('-');
      return { listVolumeForeignInfoDto: [{ dateReport: `${d}/${m}/${y}`, netForeignVol: 100000 }] };
    },
  } });
  try {
    // Phien 16/12: du 6/6 ma co khoi ngoai.
    await t.run({ env: DAILY });
    assert.deepEqual([t.manifest().fgnOk, t.manifest().fgnTotal], [6, 6]);
    // Phien 17/12: 3 ma cuoi khong lay duoc khoi ngoai moi -> van giu so 16/12, khong xoa trang.
    t.state.end = '2026-12-17';
    for (const k of ['DDD', 'EEE', 'FFF']) drop.add(k);
    const day2Main = Date.parse('2026-12-17T08:10:00Z');
    const r1 = await t.run({ env: { GITHUB_EVENT_NAME: 'schedule', SCAN_CRON: CRON_MAIN }, nowMs: day2Main });
    assert.equal(r1.code, 0);
    assert.deepEqual([t.manifest().fgnOk, t.manifest().fgnTotal], [3, 6]);
    const pkg1 = await pkgOf(t);
    assert.equal(pkg1.files.d.stocks.find((s) => s.t === 'AAA').fgn.at(-1)[0], 20261217);
    assert.equal(pkg1.files.d.stocks.find((s) => s.t === 'FFF').fgn.at(-1)[0], 20261216);
    // Luot bu 19:07: thay fgnOk 3/6 < 98% -> chay bu, chi goi lai 3 ma thieu.
    drop.clear();
    const before = t.fake.calls.length;
    const day2Backup = Date.parse('2026-12-17T12:10:00Z');
    const r2 = await t.run({ env: { GITHUB_EVENT_NAME: 'schedule', SCAN_CRON: CRON_BACKUP }, nowMs: day2Backup });
    assert.equal(r2.code, 0);
    assert.ok(r2.lines.includes('plan: backup_catch_up'));
    const vfNew = t.fake.calls.slice(before).filter((c) => c.tool === 'getVolumeAndForeign').map((c) => c.args.ticker).sort();
    assert.deepEqual(vfNew, ['DDD', 'EEE', 'FFF']);
    assert.deepEqual([t.manifest().fgnOk, t.manifest().fgnTotal], [6, 6]);
    const pkg2 = await pkgOf(t);
    assert.equal(pkg2.files.d.stocks.find((s) => s.t === 'FFF').fgn.at(-1)[0], 20261217);
    // Luot bu tiep theo: da du -> chi gia han ma.
    const r3 = await t.run({ env: { GITHUB_EVENT_NAME: 'schedule', SCAN_CRON: CRON_BACKUP }, nowMs: day2Backup + 60000 });
    assert.ok(r3.lines.includes('plan: backup_already_done'));
  } finally { await t.close(); }
});

test('che do foreign (chay tay va lich sang 7h45): chi quet khoi ngoai, khong goi lai nen, giu nguyen manifest nen', async () => {
  const drop = new Set(['DDD', 'EEE', 'FFF']);
  let marketVal = 100e9;
  const t = await setup({ fixtures: {
    getMarketForeignVal: () => {
      const [y, m, d] = t.state.end.split('-');
      return { data: [{ t: `${d}/${m}/${y.slice(2)}`, v: marketVal }] };
    },
    getVolumeAndForeign: (a) => {
      if (drop.has(a.ticker)) return { listVolumeForeignInfoDto: [] };
      const [y, m, d] = t.state.end.split('-');
      return { listVolumeForeignInfoDto: [{ dateReport: `${d}/${m}/${y}`, netForeignVol: 100000 }] };
    },
  } });
  try {
    // 1. Chua co goi nen cu: mode foreign dung an toan, khong ghi loi.
    const r0 = await t.run({ env: { GITHUB_EVENT_NAME: 'workflow_dispatch', SCAN_MODE: 'foreign' } });
    assert.equal(r0.code, 0);
    assert.ok(r0.lines.includes('::warning::foreign_no_base'));

    // 2. Quet daily: chi lay duoc 3/6 ma khoi ngoai.
    await t.run({ env: DAILY });
    assert.deepEqual([t.manifest().fgnOk, t.manifest().fgnTotal], [3, 6]);
    const scannedBefore = t.manifest().scannedAt;

    // 3. Chay tay mode=foreign: chi goi bu 3 ma thieu + 22 luot toan thi truong, khong goi snapshot hay nen co phieu.
    drop.clear();
    marketVal = 250e9;
    const before = t.fake.calls.length;
    const r1 = await t.run({ env: { GITHUB_EVENT_NAME: 'workflow_dispatch', SCAN_MODE: 'foreign' }, nowMs: NOW + 3600000 });
    assert.equal(r1.code, 0);
    assert.ok(r1.lines.includes('plan: dispatch_foreign'));
    const calls1 = t.fake.calls.slice(before);
    assert.equal(calls1.some((c) => c.tool === 'getMarketVolatility'), false);
    assert.equal(calls1.some((c) => c.tool === 'getLongTermCandleChart' && c.args.ticker !== 'VNINDEX'), false);
    assert.deepEqual(calls1.filter((c) => c.tool === 'getVolumeAndForeign').map((c) => c.args.ticker).sort(), ['DDD', 'EEE', 'FFF']);
    assert.deepEqual([t.manifest().fgnOk, t.manifest().fgnTotal], [6, 6]);
    assert.equal(t.manifest().scannedAt, scannedBefore);
    const pkg1 = await pkgOf(t);
    assert.equal(pkg1.files.d.stocks.find((s) => s.t === 'FFF').fgn.at(-1)[0], 20261216);
    assert.deepEqual(pkg1.files.d.market.foreign.ex.HOSE, [[20261216, 250]]);

    // 4. Lich sang 7h45 hom sau: da du 6/6 ma -> khong goi lai tung ma, chi cap nhat khoi ngoai toan thi truong.
    marketVal = 300e9;
    const before2 = t.fake.calls.length;
    const r2 = await t.run({ env: { GITHUB_EVENT_NAME: 'schedule', SCAN_CRON: '5 0 * * 2-6' }, nowMs: Date.parse('2026-12-17T00:50:00Z') });
    assert.equal(r2.code, 0);
    assert.ok(r2.lines.includes('plan: foreign_morning'));
    const calls2 = t.fake.calls.slice(before2);
    assert.equal(calls2.filter((c) => c.tool === 'getVolumeAndForeign').length, 0);
    assert.equal(calls2.filter((c) => c.tool === 'getMarketForeignVal').length, 22);
    const pkg2 = await pkgOf(t);
    assert.deepEqual(pkg2.files.d.market.foreign.ex.HOSE, [[20261216, 300]]);
  } finally { await t.close(); }
});

test('peHist: luu P/E thi truong vao d.market.peHist, ke thua tu journal.bin (chi doc) va giu qua luot sau', async () => {
  const t = await setup({ fixtures: {
    getIncomeStatementForNonBank: () => ({ result: [4, 3, 2, 1].map((quarter) => ({ year: 2026, quarter, revenue: 200, shareHolderIncome: 50 })) }),
  } });
  try {
    // 1. Lan dau chay ALL (2026-12-16, phien da dong) -> ghi peHist cho 2026-12-16
    const r1 = await t.run({ env: ALL });
    assert.equal(r1.code, 0);
    const pkg1 = await pkgOf(t);
    const hist1 = pkg1.files.d.market.peHist;
    assert.ok(Array.isArray(hist1) && hist1.length >= 1);
    assert.equal(hist1.at(-1).s, SESSION);
    assert.ok(Number.isFinite(hist1.at(-1).v) && hist1.at(-1).v > 0);

    // 2. Gia lap journal.bin co san phien cu (2026-12-15) de test back-fill chi doc
    const clone = dumpBranch(t);
    const pkg = await openPackage({ dir: clone, passphrase: SECRETS.DATA_PASSPHRASE });
    const j = await readJournal(new Uint8Array(fs.readFileSync(path.join(clone, 'journal.bin'))), SECRETS.DATA_PASSPHRASE);
    const seeded = {
      ...j,
      days: [
        { s: '2026-12-15', at: NOW - 86400000, n: [6, 6, 6], vni: 1200, hits: {}, groups: {}, px: {}, pe: { v: 11.5, n: 123 } },
        ...j.days,
      ],
    };
    await saveJournal({ dir: clone, key: pkg.key, salt: pkg.salt, iter: pkg.manifest.kdf.iter, journal: seeded });
    const { pushData } = await import('../../scanner/gitdata.mjs');
    await pushData({ repoDir: t.g.repoDir, srcDir: clone, message: 'seed journal', sleep: noSleep });

    // 3. Chay daily phien moi 2026-12-17 -> peHist phai gom ca 2026-12-15 (tu journal), 2026-12-16, 2026-12-17
    t.state.end = '2026-12-17';
    const r2 = await t.run({ env: DAILY, nowMs: Date.parse('2026-12-17T09:00:00Z') });
    assert.equal(r2.code, 0);
    const pkg2 = await pkgOf(t);
    const hist2 = pkg2.files.d.market.peHist;
    assert.deepEqual(hist2.map((x) => x.s), ['2026-12-15', '2026-12-16', '2026-12-17']);
    assert.deepEqual(hist2[0], { s: '2026-12-15', v: 11.5, n: 123 });
    // journal.bin van con nguyen entry 2026-12-15
    const jAfter = await readJournal(new Uint8Array(fs.readFileSync(path.join(dumpBranch(t), 'journal.bin'))), SECRETS.DATA_PASSPHRASE);
    assert.equal(jAfter.days.find((d) => d.s === '2026-12-15').pe.v, 11.5);
  } finally { await t.close(); }
});

test('bu lich su P/E va nhat ky tin hieu cho phien da dong bi lo, ke ca khi quet giua phien', async () => {
  const t = await setup({ fixtures: {
    getIncomeStatementForNonBank: () => ({ result: [4, 3, 2, 1].map((quarter) => ({ year: 2026, quarter, revenue: 200, shareHolderIncome: 50 })) }),
  } });
  try {
    // 1. Quet phien 2026-12-16 (da dong)
    assert.equal((await t.run({ env: ALL })).code, 0);
    // 2. Gia lap mat 2 phien (2026-12-17, 2026-12-18), toi giua phien 2026-12-21 (04:00 UTC = 11:00 VN, chua dong) moi quet lai
    t.state.end = '2026-12-21';
    const r = await t.run({ env: DAILY, nowMs: Date.parse('2026-12-21T04:00:00Z') });
    assert.equal(r.code, 0);
    const pkg = await pkgOf(t);
    assert.equal(pkg.manifest.closed, false);
    assert.deepEqual(pkg.files.d.market.peHist.map((x) => x.s), ['2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20']);
    const { journal } = await journalOf(t);
    assert.deepEqual(journal.days.map((d) => d.s), ['2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20']);
  } finally { await t.close(); }
});

test('khoi ngoai san/nganh: loi o phien sau van giu du lieu cu tu prev.market.foreign', async () => {
  let failForeign = false;
  const t = await setup({ fixtures: {
    getMarketForeignVal: (a) => {
      if (failForeign) return { data: [] };
      const [y, m, d] = t.state.end.split('-');
      const v = a.exchange === 'HOSE' ? 120e9 : a.industry === '8300' ? 45e9 : 0;
      return v ? { data: [{ t: `${d}/${m}/${y.slice(2)}`, v }] } : { data: [] };
    },
  } });
  try {
    // Phien 16/12: lay duoc HOSE va nganh 8300
    assert.equal((await t.run({ env: DAILY })).code, 0);
    const pkg1 = await pkgOf(t);
    assert.deepEqual(pkg1.files.d.market.foreign.ex.HOSE, [[20261216, 120]]);
    assert.deepEqual(pkg1.files.d.market.foreign.ind['8300'], [[20261216, 45]]);

    // Phien 17/12: getMarketForeignVal tra rong het -> phai giu nguyen so phien 16/12
    failForeign = true;
    t.state.end = '2026-12-17';
    assert.equal((await t.run({ env: DAILY, nowMs: Date.parse('2026-12-17T09:00:00Z') })).code, 0);
    const pkg2 = await pkgOf(t);
    assert.deepEqual(pkg2.files.d.market.foreign.ex.HOSE, [[20261216, 120]]);
    assert.deepEqual(pkg2.files.d.market.foreign.ind['8300'], [[20261216, 45]]);
  } finally { await t.close(); }
});



