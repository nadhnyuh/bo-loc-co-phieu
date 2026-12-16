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

const bars = (n = 40) => Array.from({ length: n }, (_, i) => {
  const d = new Date(Date.parse(`${SESSION}T00:00:00Z`) - (n - 1 - i) * 86400000).toISOString();
  return { open: 10 + i, high: 12 + i, low: 9 + i, close: 11 + i, volume: 1000000, tradingDate: d };
});
const SNAP = {
  HOSE: TICKERS.slice(0, 2), HNX: TICKERS.slice(2, 4), UPCOM: TICKERS.slice(4),
};

async function setup({ refreshTokens = ['seed-rt'], onCandle, fixtures: extra = {} } = {}) {
  const g = await makeFakeGit();
  const tg = [];
  let updates = [];
  const fixtures = {
    getMarketVolatility: (a) => ({ data: [{ data: SNAP[a.exchange].map((t) => ({ t, val: 22e9, avgrs: 60, mc: 1e12 })) }] }),
    getLongTermCandleChart: (a) => { if (onCandle) onCandle(a); return { ticker: a.ticker, data: bars() }; },
    getStockRatio: (a) => ({ ticker: a.ticker, roe: 0.15, priceToEarning: 10, priceToBook: 2, netProfit: 400 }),
    getFinancialRatioForNonBank: () => ({ result: [{ year: 2026, quarter: 4, roa: 0.05, grossProfitMargin: 0.3, postTaxMargin: 0.1 }] }),
    getCashFlowForNonBank: () => ({ result: [{ year: 2026, quarter: 4, fromSale: 100, investCost: -40 }] }),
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
    const { env = {}, nowMs = NOW, ...rest } = opts;
    const lines = [];
    const orig = { log: console.log, error: console.error, warn: console.warn };
    console.log = (...a) => lines.push(a.join(' '));
    console.error = console.log; console.warn = console.log;
    let code;
    try {
      code = await main({
        env: { ...SECRETS, RUNNER_TEMP: '', ...env }, nowMs, fetchImpl, repoDir: g.repoDir, tmpDir: g.tmp('runner'),
        sleep: noSleep, kdfIter: 1000, ...rest,
      });
    } finally { Object.assign(console, orig); }
    return { code, lines, text: tg.map((m) => m.text) };
  };
  return {
    g, fake, tg, run, setUpdates: (u) => { updates = u; },
    close: async () => { await fake.close(); g.cleanup(); },
    stockCalls: (units) => fake.calls.filter((c) => c.tool === 'getLongTermCandleChart' && c.args.ticker !== 'VNINDEX' && (!units || units.includes(c.args.resolution))),
    manifest: () => JSON.parse(g.show('manifest.json')),
    branchFiles: () => {
      execFileSync('git', ['fetch', '--quiet', 'origin', 'data'], { cwd: g.repoDir });
      return execFileSync('git', ['ls-tree', '-r', '--name-only', 'FETCH_HEAD'], { cwd: g.repoDir, encoding: 'utf8' }).trim().split('\n').sort();
    },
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
    assert.deepEqual(t.branchFiles(), ['d.bin', 'f.bin', 'hist.bin', 'manifest.json', 'state/tcbs-token.enc', 'wm.bin']);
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

test('doi DATA_PASSPHRASE: rotated, chay du (gom co ban + lich su), bao doi mat khau, salt moi', async () => {
  const t = await setup();
  try {
    await t.run({ env: ALL });
    const salt1 = t.manifest().kdf.salt;
    const ratioCalls = () => t.fake.calls.filter((c) => c.tool === 'getStockRatio').length;
    const before = ratioCalls();
    const NEW = 'another-passphrase-789';
    const r = await t.run({ env: { ...DAILY, DATA_PASSPHRASE: NEW } });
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

test('chuyen ma tu main: chua co nhanh data thi doc state/tcbs-token.enc tren main', async () => {
  const t = await setup({ refreshTokens: ['main-rt'] });
  try {
    save(path.join(t.g.repoDir, 'state', 'tcbs-token.enc'), { rt: 'main-rt', seed: fingerprint('seed-rt') }, SECRETS.TOKEN_KEY);
    const r = await t.run({ env: { ...DAILY } });
    assert.equal(r.code, 0);
    assert.equal(t.fake.tokenRequests.length, 1);
    assert.equal(t.fake.tokenRequests[0].refresh_token, 'main-rt');
    assert.ok(t.branchFiles().includes('state/tcbs-token.enc'));
    assertNoSecrets(r.lines, ['main-rt']);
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
    const r = await keepalive({ repoDir: g.repoDir, nowMs: NOW });
    assert.deepEqual(r, { emptyCommit: true, remind: false });
    assert.equal(count(), 2);
    assert.match(execFileSync('git', ['log', '-1', '--format=%an'], { cwd: g.repoDir, encoding: 'utf8' }), /github-actions\[bot\]/);
  } finally { g.cleanup(); }
});

test('keepalive: commit bot moi khong tinh la nguoi dung; nguoi dung cu hon 50 ngay -> nhac, khong commit them', async () => {
  const g = await makeFakeGit();
  try {
    const count = gitRepo(g, [{ ...USER, ms: NOW - 60 * DAY }, { ...BOT, ms: NOW - 2 * DAY }]);
    const r = await keepalive({ repoDir: g.repoDir, nowMs: NOW });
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
