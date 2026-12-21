// Dieu phoi mot luot chay tren GitHub Actions (spec 7). Thu tu la co chu y:
//   doc nhanh data -> gia han ma (dung 1 lan /token) -> day ma moi LEN NGAY -> phien -> ke hoach ->
//   mo goi -> quet (ngay / co ban / lich su / do) -> ghi goi -> day -> Telegram -> tom tat.
// Repo cong khai: log chi co so dem va ma loi; moi bi mat deu qua ::add-mask::.
import fs from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { renew } from './auth.mjs';
import { createMcp, createTcbsClient } from './tcbs.mjs';
import { TOKEN_FILE } from './token-store.mjs';
import { readDataBranch, pushData } from './gitdata.mjs';
import { openPackage, writePackage, FILE_NAMES } from './package.mjs';
import { planRun, FUND_STALE_MS, COMPLETE_RATIO, CRON_MAIN } from './schedule.mjs';
import { runDaily } from './daily.mjs';
import { runFund } from './fundscan.mjs';
import { fetchHistAll, fetchHistPaged, mergeHist, HIST_MAX } from './hist.mjs';
import { loadTelegramConfig, formatPresetMessage, shouldSend, sendTelegram, resolveChatId, alertText } from './telegram.mjs';
import { keepalive, REMIND_TEXT } from './keepalive.mjs';
import { measure as measureSignals, recordSignals, statsLines, statsHasContent, pendingTickers } from './signals.mjs';
import { ictToday, resolveSession } from '../src/data/session.js';
import { packStocks, unpackStocks, packSeries, unpackSeries } from '../src/shared/pack.js';
import { screen } from '../src/screener/evaluate.js';
import { fmtDate } from '../src/shared/format.js';

export const PAGE_URL = 'https://nadhnyuh.github.io/bo-loc-co-phieu/';
const SECRET_KEYS = ['TCBS_CLIENT_ID', 'TCBS_CLIENT_SECRET', 'TCBS_REFRESH_TOKEN', 'TOKEN_KEY', 'DATA_PASSPHRASE', 'TELEGRAM_BOT_TOKEN', 'TELEGRAM_CHAT_ID'];
const MIN_PASSPHRASE = 12;
const BUDGET_DAILY_MIN = 170; // job 180 phut: chua 10 phut cho dong goi va day
const BUDGET_LONG_MIN = 290; // job 300 phut
const execFileP = promisify(execFile);
// Backtest do ~45 giay tren du lieu gia lap day du; chi chay khi con it nhat 15 phut truoc han de ghi/day goi.
const BACKTEST_MIN_LEFT_MS = 15 * 60000;
const LONG_PUSH_RETRIES = 7; // backoff 2s doubling: ~4 phut
const ALERT = {
  token_push_failed: '⚠️ Mã gia hạn TCBS mới chưa lưu được lên nhánh data. Lượt này sẽ tự thử lại, đừng huỷ và đừng chạy lại. Nếu sau đó nhận tin «Mất kết nối TCBS» thì mã đã mất: đăng nhập lại ở trang login.html.',
  renew_step_failed: '⚠️ Gia hạn TCBS đã đổi mã nhưng bước sau đó lỗi; mã mới đã được lưu. Kiểm tra lượt chạy rồi chạy lại.',
  renew_step_unsaved: '⚠️ Gia hạn TCBS đã đổi mã nhưng bước sau đó lỗi, và mã mới CHƯA lưu được lên nhánh data. Lượt này sẽ thử lại khi kết thúc, đừng huỷ và đừng chạy lại. Nếu sau đó nhận tin «Mất kết nối TCBS» thì mã đã mất: đăng nhập lại ở trang login.html.',

  tests_failed: '⚠️ Bộ kiểm thử lỗi: chỉ gia hạn và lưu mã, không quét. Cần sửa mã nguồn.',
  run_failed: '⚠️ Lượt quét gặp lỗi không mong đợi (xem nhật ký Actions).',
};
const FATAL_TCBS = ['unauthorized', 'needs_reauth', 'not_granted'];

const errCode = (e) => (typeof e?.code === 'string' ? e.code : 'unexpected');
const sha = (buf) => createHash('sha256').update(buf).digest('hex');
const fileHash = async (file) => { try { return sha(await fs.readFile(file)); } catch { return null; } };
// Doc file ma tren origin/<nhanh mac dinh> (khong doc ban dang checkout, co the la nhanh khac).
async function readMainToken({ repoDir, branch }) {
  if (!/^[A-Za-z0-9._/-]+$/.test(branch)) return null;
  try {
    const { stdout } = await execFileP('git', ['show', `origin/${branch}:${TOKEN_FILE}`], { cwd: repoDir, encoding: 'buffer', timeout: 120000, maxBuffer: 1 << 20 });
    return stdout.length > 0 ? stdout : null;
  } catch { return null; }
}
const readJson = async (file) => { try { return JSON.parse(await fs.readFile(file, 'utf8')); } catch { return null; } };

// Giai nen hist.bin thanh dang runBacktest/scoreSignals can: market.vnindex la Series.
const histView = (h) => (h ? { stocks: h.stocks || [], market: { vnindex: h.market?.vnindex ? unpackSeries(h.market.vnindex) : null } } : null);

export async function main({
  env = process.env, nowMs = Date.now(), fetchImpl = fetch, repoDir, tmpDir, sleep, clock = Date.now, budgetMs, kdfIter, readMainToken: readMain = readMainToken, measureImpl = measureSignals,
} = {}) {
  const startClock = clock();
  const log = (...a) => console.log(...a);
  const summary = [];
  const note = (line) => summary.push(`- ${line}`);
  let exitCode = 0;
  const fail = (code = 1) => { exitCode = Math.max(exitCode, code); };
  // Gia tri nhieu dong: che tung dong khong rong.
  const mask = (v) => { for (const line of String(v).split(/\r?\n/)) if (line.trim()) log(`::add-mask::${line}`); };

  for (const k of SECRET_KEYS) if (env[k]) mask(env[k]);

  // --- Telegram (loi chi ghi ::warning:: chung, khong lam hong luot chay) ---
  const botToken = env.TELEGRAM_BOT_TOKEN;
  let chatId = env.TELEGRAM_CHAT_ID || null;
  let chatTried = false;
  const send = async (text) => {
    if (!botToken) { log('::warning::Chưa cấu hình Telegram'); return false; }
    if (!chatId && !chatTried) { chatTried = true; chatId = await resolveChatId({ token: botToken, fetchImpl }); if (chatId) mask(chatId); }
    if (!chatId) { log('::warning::Không xác định được chat Telegram'); return false; }
    return sendTelegram({ token: botToken, chatId, text, fetchImpl });
  };
  const alert = (kind, data = {}) => send(alertText(kind, { pageUrl: PAGE_URL, ...data }));
  let telegramSent = 0;

  const finish = async () => {
    if (env.GITHUB_STEP_SUMMARY) {
      try { await fs.appendFile(env.GITHUB_STEP_SUMMARY, `## Lượt quét\n${summary.join('\n')}\n`); } catch { /* optional */ }
    }
    return exitCode;
  };

  const dataDir = path.join(tmpDir, 'data');
  const tokenFile = path.join(dataDir, TOKEN_FILE);
  let tokenDirty = false; // da co ma moi trong dataDir can duoc day len
  let tokenPushed = false;
  const pushToken = async (retries) => {
    try {
      await pushData({ repoDir, srcDir: dataDir, message: 'Cap nhat ma gia han TCBS (da ma hoa)', retries, sleep });
      tokenPushed = true;
    } catch { /* caller decides */ }
    return tokenPushed;
  };

  const scan = async () => {
    await fs.rm(dataDir, { recursive: true, force: true });
    await fs.mkdir(dataDir, { recursive: true });

    // 1. Nhanh data (chua doc duoc thi dung ngay, TRUOC khi dung ma gia han).
    let hasBranch;
    try { hasBranch = await readDataBranch({ repoDir, dest: dataDir }); } catch {
      log('::error::data_branch_read_failed');
      fail(); return;
    }
    // Chuyen ma mot lan: chua co file ma tren nhanh data thi lay ban tren main.
    let migrated = false;
    try { await fs.access(tokenFile); } catch {
      try {
        const buf = await readMain({ repoDir, branch: env.DEFAULT_BRANCH || 'main' });
        if (buf && buf.length > 0) {
          await fs.mkdir(path.dirname(tokenFile), { recursive: true });
          await fs.writeFile(tokenFile, buf);
          migrated = true;
        }
      } catch { /* chua co o dau ca: dung secret */ }
    }
    log(`data branch: ${hasBranch ? 'found' : 'none'}${migrated ? ', token migrated from main' : ''}`);

    // 2. Gia han ma: dung mot lan goi /token. Thieu secret thi renew dung truoc khi goi.
    let renewed;
    const hashBefore = await fileHash(tokenFile);
    try {
      renewed = await renew({ env, tokenFile, fetchImpl, tmpDir });
    } catch (e) {
      const code = errCode(e);
      const hashAfter = await fileHash(tokenFile);
      if (hashAfter && hashAfter !== hashBefore) {
        // Ma da xoay va da luu vao file, nhung buoc sau do loi: van phai day ma moi len.
        tokenDirty = true;
        log(`::error::renew_step_failed_token_saved code=${code}`);
        if (!(await pushToken()) && !(await pushToken())) log('::warning::token_push_failed');
        await send(tokenPushed ? ALERT.renew_step_failed : ALERT.renew_step_unsaved);
        note(`Gia hạn đổi mã nhưng bước sau lỗi (${code}); mã mới ${tokenPushed ? 'đã' : 'CHƯA'} được lưu`);
        fail(2); return;
      }
      log(`::error::${code}${Number.isInteger(e?.status) ? ` http=${e.status}` : ''}`);
      if (code === 'missing_secret') {
        const names = ['TOKEN_KEY', 'TCBS_CLIENT_ID', 'TCBS_CLIENT_SECRET'].filter((k) => !env[k]);
        await alert('missing_secret', { names: names.length ? names : ['TCBS_REFRESH_TOKEN'] });
      } else {
        await alert('renew_failed');
      }
      note(`Gia hạn mã thất bại (${code}): không quét, gói dữ liệu giữ nguyên`);
      fail(); return;
    }

    // 3. Day ma moi len NGAY (chi file ma doi; phan con lai cua nhanh giu nguyen), truoc moi lan quet dai.
    tokenDirty = true;
    if (!(await pushToken())) {
      log('::warning::token_push_failed');
      await send(ALERT.token_push_failed);
      await pushToken(); // thu lai mot lan truoc khi bat dau quet dai
    }
    if (renewed.refreshExpiry) {
      const daysLeft = (renewed.refreshExpiry.getTime() - nowMs) / 86400000;
      if (daysLeft < 2) await alert('refresh_expiring', { daysLeft });
    }

    // Bo kiem thu loi (workflow cho chay run.mjs khi test loi/skipped, tru khi test bi huy: if always() && steps.test.outcome != 'cancelled'): chi gia han + luu ma + bao, khong quet.
    // TESTS_OUTCOME (ket qua buoc test): failure -> bao loi; skipped -> khong ro, khong quet, khong bao loi test.
    if (env.TESTS_OK === 'false' || env.TESTS_OUTCOME === 'failure') {
      log('::error::tests_failed');
      await send(ALERT.tests_failed);
      note('Bộ kiểm thử lỗi: chỉ gia hạn mã, không quét');
      fail(); return;
    }
    if (env.TESTS_OUTCOME === 'skipped') {
      log('::error::tests_skipped');
      note('Bước kiểm thử bị bỏ qua: chỉ gia hạn mã, không quét');
      fail(); return;
    }

    // 4. Phien tu VNINDEX (loi -> phien chua biet, khong anh huong viec da luu ma).
    const accessToken = (await fs.readFile(renewed.accessPath, 'utf8')).trim();
    const raw = createTcbsClient(createMcp({ accessToken, fetchImpl }));
    const today = ictToday(nowMs);
    let vnToday = null; // nen VNINDEX hom nay: dung chung cho phien, runDaily va lich su
    const client = {
      ...raw,
      async candles(t, res, to, n, type) {
        const shared = t === 'VNINDEX' && res === 'D' && to === today && n === 250 && type === 'index';
        if (shared && vnToday) return vnToday;
        const s = await raw.candles(t, res, to, n, type);
        if (shared) vnToday = s;
        return s;
      },
    };
    let session = null;
    try { session = resolveSession(await client.candles('VNINDEX', 'D', today, 250, 'index'), nowMs); } catch (e) {
      log(`::warning::session_unknown code=${errCode(e)}`);
    }

    // 5. Ke hoach.
    const manifest0 = await readJson(path.join(dataDir, 'manifest.json'));
    let plan = planRun({ event: env.GITHUB_EVENT_NAME, cron: env.SCAN_CRON, mode: env.SCAN_MODE, nowMs, manifest: manifest0, sessionIso: session?.date ?? null, today });
    note(`${plan.late ? 'Trễ giờ so với lịch' : (env.GITHUB_EVENT_NAME === 'schedule' ? 'Đúng giờ' : 'Chạy tay')} — kế hoạch: ${plan.reason}`);
    log(`plan: ${plan.reason}${plan.late ? ' (late)' : ''}`);

    if (plan.renewOnly) {
      note('Chỉ gia hạn mã, không quét');
      // Ngay le: TCBS xac nhan phien moi nhat van la phien da dong goi. Ghi dau kiem tra (khong dong den du lieu ma hoa)
      // de trang khong bao nham "du lieu cu".
      if (plan.reason === 'holiday' && manifest0 && session?.date && session.date === manifest0.session && manifest0.closed !== false) {
        try {
          await fs.writeFile(path.join(dataDir, 'manifest.json'), JSON.stringify({ ...manifest0, checkedAt: nowMs, checkedSession: session.date }, null, 2) + '\n');
          await pushData({ repoDir, srcDir: dataDir, message: 'Ghi dau kiem tra ngay le', sleep });
          tokenPushed = true;
        } catch { log('::warning::checked_mark_failed'); }
      }
      return;
    }

    // 6. Mo goi (can mat khau du dai).
    const pass = env.DATA_PASSPHRASE;
    if (!pass || pass.normalize('NFC').trim().length < MIN_PASSPHRASE) {
      await alert('missing_secret', { names: ['DATA_PASSPHRASE'] });
      log('::error::missing_secret');
      fail(); return;
    }
    let pkg;
    try {
      // Doi mat khau chu dong: dat ROTATE_DATA=1 (workflow_dispatch input rotate_data). Khong co co thi dung, khong xoa du lieu cu.
      pkg = await openPackage({ dir: dataDir, passphrase: pass, iter: kdfIter, allowRotate: env.ROTATE_DATA === '1' });
    } catch (e) {
      if (e?.code !== 'pass_mismatch') throw e;
      await alert('pass_mismatch');
      log('::error::pass_mismatch');
      note('Mật khẩu dữ liệu không mở được gói cũ: DỪNG, dữ liệu cũ giữ nguyên');
      fail(); return;
    }
    if (pkg.rotated) {
      plan = { ...plan, doDaily: true, doFund: true, doMeasure: true, reason: `${plan.reason}+rotated` };
      note('Mật khẩu dữ liệu đổi (hoặc chưa có gói): quét lại toàn bộ');
      if (pkg.hadManifest) await alert('pass_rotated');
    }
    // budgetMs (ms) chi de thu nghiem; tren Actions workflow dat SCAN_BUDGET_MIN theo job.
    const budgetMin = Number(env.SCAN_BUDGET_MIN) > 0 ? Number(env.SCAN_BUDGET_MIN)
      : (plan.doFund || plan.doMeasure ? BUDGET_LONG_MIN : BUDGET_DAILY_MIN);
    const budget = budgetMs ?? budgetMin * 60000;
    const deadlineMs = startClock + budget;

    const files = pkg.files;
    // signals.bin co tren dia nhung khong giai ma duoc (khoa da kiem): khong ghi de, giu nguyen byte cu.
    const signalsUnreadable = !pkg.rotated && files.signals === null
      && await fs.stat(path.join(dataDir, 'signals.bin')).then(() => true, () => false);
    if (signalsUnreadable) { log('::warning::signals_unreadable code=keep_old'); note('signals.bin không đọc được: giữ nguyên, bỏ qua theo dõi tín hiệu lượt này'); }
    const mf = { ...pkg.manifest };
    const changed = {};
    const dOld = files.d ? unpackStocks(files.d) : null;
    const wmOld = files.wm ? unpackStocks(files.wm) : null;
    const knownTickers = dOld ? dOld.stocks.map((s) => s.t) : [];

    // 7. Quet nen ngay.
    let daily = null;
    let dailyFatal = null;
    if (plan.doDaily) {
      let prev = null;
      if (dOld && manifest0 && !pkg.rotated) {
        const wmBy = new Map((wmOld?.stocks || []).map((s) => [s.t, s]));
        prev = {
          session: `${mf.session}${mf.closed === false ? '~p' : ''}`,
          stocks: dOld.stocks.map((s) => ({ t: s.t, d: s.d, w: wmBy.get(s.t)?.w, m: wmBy.get(s.t)?.m })),
        };
      }
      try {
        daily = await runDaily({ client, prev, session, nowMs, deadlineMs, sleep, clock });
      } catch (e) { log(`::error::daily_failed code=${errCode(e)}`); fail(); }
      if (daily) {
        log(`daily: universe=${daily.universe} loaded=${daily.loaded} failed=${daily.failed.length} aborted=${daily.aborted}`);
        if (daily.fatal) { log(`::error::tcbs_fatal code=${daily.fatal.code}`); fail(); dailyFatal = daily.fatal; }
        const prevLoaded = Number(mf.loaded) || 0;
        if (daily.universe > 0 && mf.session && mf.session !== daily.session.date
          && (daily.fatal || daily.aborted) && daily.loaded < prevLoaded) {
          // Phien moi nhung quet hong/ngat som: giu goi tot cua phien truoc, khong thay bang goi gan rong.
          log(`::warning::daily_not_applied loaded=${daily.loaded} previous=${prevLoaded}`);
          note(`Quét phiên mới chưa đủ (${daily.loaded}/${daily.universe}), giữ gói phiên trước`);
          dailyFatal = daily.fatal;
          const daily0 = daily;
          daily = null;
          if (plan.catchUp) await alert('catchup_incomplete', { loaded: daily0.loaded, universe: daily0.universe });
        } else if (daily.universe > 0) {
          changed.d = packStocks(daily.stocks, ['d'], daily.market);
          changed.wm = packStocks(daily.stocks, ['w', 'm']);
          Object.assign(mf, { session: daily.session.date, closed: daily.session.closed, scannedAt: nowMs, universe: daily.universe, loaded: daily.loaded });
          note(`Nến ngày: ${daily.loaded}/${daily.universe} mã đủ D/W/M (phiên ${fmtDate(daily.session.date)}${daily.session.closed ? '' : ', chưa đóng'})`);
        } else { log('::error::daily_empty_universe'); fail(); daily = null; }
      }
    }
    const universeTickers = daily ? daily.stocks.map((s) => s.t) : knownTickers;

    // 8. Co ban hang tuan.
    let fundFresh = null;
    if (plan.doFund) {
      const prevF = files.f || {};
      const targets = plan.reason === 'fund_backup_stale'
        ? universeTickers.filter((t) => !(nowMs - prevF[t]?.at <= FUND_STALE_MS))
        : universeTickers;
      if (universeTickers.length === 0) { log('::warning::fund_no_universe'); } else {
        let res = null;
        try { res = await runFund({ client, tickers: targets, prev: prevF, nowMs, deadlineMs, sleep, clock }); } catch (e) { log(`::error::fund_failed code=${errCode(e)}`); fail(); }
        if (res) {
          if (res.fatal) { log(`::error::tcbs_fatal code=${res.fatal.code}`); fail(); }
          const merged = {};
          for (const t of universeTickers) { const r = res.f[t] ?? prevF[t]; if (r) merged[t] = r; }
          fundFresh = universeTickers.filter((t) => nowMs - merged[t]?.at <= FUND_STALE_MS).length;
          changed.f = merged;
          mf.fundLoaded = fundFresh;
          // fundAt chi tien khi du (>= 98%): quet duoc mot phan thi chu nhat van tu bu.
          if (fundFresh / universeTickers.length >= COMPLETE_RATIO) mf.fundAt = nowMs;
          log(`fund: fresh=${fundFresh}/${universeTickers.length} failed=${res.failed.length} skipped=${res.skipped.length}`);
          note(`Cơ bản: ${fundFresh}/${universeTickers.length} mã mới`);
        }
      }
    }

    // 9. Lich su nen dai (hist.bin) cho backtest: tai day chi khi luot all / luot dau; luot ngay chi ghep.
    if (daily) {
      const full = plan.reason.startsWith('dispatch_all') || pkg.rotated || !files.hist;
      const oldBy = new Map((files.hist?.stocks || []).map((s) => [s.t, s]));
      let fetched = null;
      let vnFull = null;
      if (full) {
        try { fetched = await fetchHistAll({ client, tickers: universeTickers, nowMs, deadlineMs, sleep, clock }); } catch (e) { log(`::warning::hist_failed code=${errCode(e)}`); }
        if (fetched?.fatal) log(`::warning::hist_fatal code=${fetched.fatal.code}`);
        try { vnFull = await fetchHistPaged(client, 'VNINDEX', today, HIST_MAX, 'index'); } catch (e) { log(`::warning::hist_vnindex_failed code=${errCode(e)}`); }
      }
      const stocks = [];
      for (const s of daily.stocks) {
        const old = oldBy.get(s.t);
        const d = fetched?.get(s.t) ?? s.d;
        if (!d) { if (old) stocks.push(old); continue; }
        stocks.push(mergeHist(old, { t: s.t, ex: s.ex, d, avgrs: Number.isFinite(s.avgrs) ? s.avgrs : undefined }));
      }
      // Ma roi khoi universe nhung con tin hieu chua cham: giu hist cu de con cham duoc (chi nhung ma do).
      const inToday = new Set(daily.stocks.map((s) => s.t));
      let carried = 0;
      for (const t of pendingTickers(files.signals)) {
        const old = oldBy.get(t);
        if (old && !inToday.has(t)) { stocks.push(old); carried++; }
      }
      if (carried) log(`hist: carried=${carried}`);
      let vn = files.hist?.market?.vnindex ? { t: 'VNINDEX', d: unpackSeries(files.hist.market.vnindex) } : null;
      for (const series of [vnFull, daily.market?.vnindex]) if (series) vn = mergeHist(vn, { t: 'VNINDEX', d: series });
      changed.hist = { stocks, market: { vnindex: vn ? packSeries(vn.d) : null } };
      mf.histMax = Math.max(0, ...stocks.map((s) => s.d.date.length));
      note(`Lịch sử: ${stocks.length} mã, tối đa ${mf.histMax} nến${full ? ' (tải đầy đủ)' : ''}`);
    }

    // 10. Do hieu qua (chu nhat): cham tin hieu da ghi, chay backtest, ghi signals.bin + stats.bin.
    // Moi loi o day chi thanh canh bao + tin measure_failed; khong lam hong ma, goi ngay, hay ma thoat.
    let stats = null;
    const tgCfgText = async () => fs.readFile(path.join(repoDir, 'config', 'telegram.json'), 'utf8').catch(() => null);
    if (plan.doMeasure && !signalsUnreadable) {
      try {
        const hist = histView(changed.hist ?? files.hist);
        if (!hist) { log('measure: skipped no_hist'); } else {
          const { presets } = loadTelegramConfig(await tgCfgText());
          const bt = await readJson(path.join(repoDir, 'config', 'backtest.json'));
          const skipBacktest = deadlineMs - clock() < BACKTEST_MIN_LEFT_MS;
          if (skipBacktest) log('::warning::backtest_skipped code=budget');
          const m = measureImpl({
            skipBacktest, prevBacktest: files.stats?.backtest ?? null,
            file: files.signals ?? null, hist, presets, feePct: bt?.feePct, sensitivity: bt?.sensitivity,
            session: mf.session ?? session?.date ?? null, at: nowMs,
          });
          if (m.backtestFailed) log('::warning::backtest_failed');
          stats = { ...m.stats, session: mf.session ?? session?.date ?? null };
          changed.signals = m.file;
          changed.stats = stats;
          mf.statsAt = nowMs;
          log(`measure: scored=${m.counts.scored} open=${m.counts.open} noData=${m.counts.noData} signals=${m.file.list.length}`);
          note(`Đo hiệu quả: chấm ${m.counts.scored}, còn mở ${m.counts.open}, thiếu dữ liệu ${m.counts.noData}`);
        }
      } catch (e) {
        stats = null;
        log(`::warning::measure_failed code=${errCode(e)}`);
        note('Đo hiệu quả lỗi (đã bỏ qua)');
        try { await alert('measure_failed'); } catch { /* alert is best effort */ }
      }
    }

    // 11. Ghi goi va day len.
    let written = null;
    let packagePushed = false;
    if (Object.keys(changed).length > 0 || (pkg.rotated && daily)) {
      if (pkg.rotated) {
        // File cu ma bang khoa cu khong con doc duoc: bo di de khong lam nhanh data phinh ra.
        for (const n of FILE_NAMES) await fs.rm(path.join(dataDir, `${n}.bin`), { force: true });
        mf.files = {};
      }
      written = await writePackage({ dir: dataDir, key: pkg.key, salt: pkg.salt, manifest: mf, files: changed });
      try {
        await pushData({ repoDir, srcDir: dataDir, message: `Quet ${written.session ?? ''} (${written.loaded ?? 0}/${written.universe ?? 0})`.trim(), sleep });
        packagePushed = true; tokenPushed = true;
      } catch { log('::error::package_push_failed'); fail(); }
    }

    // 12. Telegram: moi phien dung mot lan, chi voi phien da dong.
    if (daily && written && daily.session.closed
      && shouldSend({ manifest: written, loaded: daily.loaded, universe: daily.universe, catchUp: plan.catchUp, session: daily.session.date })) {
      const dFiles = unpackStocks(changed.d);
      const wmBy = new Map(unpackStocks(changed.wm).stocks.map((s) => [s.t, s]));
      const fAll = changed.f || files.f || {};
      const dataset = {
        stocks: dFiles.stocks.map((s) => ({ ...s, w: wmBy.get(s.t)?.w, m: wmBy.get(s.t)?.m, f: fAll[s.t] })),
        market: dFiles.market,
        session: daily.session,
      };
      const cfgText = await fs.readFile(path.join(repoDir, 'config', 'telegram.json'), 'utf8').catch(() => null);
      const { presets, warnings } = loadTelegramConfig(cfgText);
      const results = presets.map((preset) => screen(dataset, preset.conditions, preset.base));
      const texts = presets.map((preset, i) => formatPresetMessage({
        preset, result: results[i], dataset, session: daily.session.date, pageUrl: PAGE_URL,
        stats: stats ?? files.stats ?? null, // nhận xét tự động: số đo mới nhất có sẵn, không gọi thêm TCBS
      }));
      for (let i = 0; i < warnings.length; i++) log('::warning::Một bộ lọc Telegram bị bỏ qua (cấu hình lỗi)');
      if (warnings.length) {
        if (texts.length) texts[texts.length - 1] += `\n${warnings.join('\n')}`; else texts.push(warnings.join('\n'));
      }
      let all = texts.length > 0;
      for (const text of texts) { if (await send(text)) telegramSent++; else all = false; }
      note(`Telegram: ${telegramSent}/${texts.length} tin`);
      if (all && packagePushed) {
        // Ghi tin hieu dung luc danh dau da gui, tu chinh ket qua screen() vua dung (khong quet lai).
        let recFile = null;
        if (!signalsUnreadable) try {
          const vn = histView(changed.hist ?? files.hist)?.market.vnindex ?? null;
          let cur = changed.signals ?? files.signals ?? null;
          let recorded = 0;
          let overlap = 0;
          presets.forEach((preset, i) => {
            const r = recordSignals(cur, { session: daily.session.date, preset, rows: results[i].rows, vnindex: vn });
            cur = r.file; recorded += r.recorded; overlap += r.overlap;
          });
          recFile = cur;
          log(`signals: recorded=${recorded} overlap=${overlap}`);
          note(`Tín hiệu theo dõi: ghi ${recorded}, trùng ${overlap}`);
        } catch (e) { log(`::warning::signals_record_failed code=${errCode(e)}`); }
        try {
          const next = await writePackage({ dir: dataDir, key: pkg.key, salt: pkg.salt, manifest: { ...written, telegramSentFor: daily.session.date }, files: recFile ? { signals: recFile } : {} });
          await pushData({ repoDir, srcDir: dataDir, message: `Danh dau da gui Telegram ${next.telegramSentFor}`, sleep });
          written = next;
        } catch { log('::warning::telegram_mark_failed'); }
      }
    }
    // 13. Tin thong ke chu nhat: mot lan moi phien, danh dau chi sau khi gui duoc.
    if (stats && packagePushed && written && stats.session && statsHasContent(stats) && written.statsSentFor !== stats.session) {
      try {
        const ok = await send(statsLines(stats).join('\n'));
        log(`stats: sent=${ok ? 1 : 0}`);
        if (ok) {
          telegramSent++;
          const next = await writePackage({ dir: dataDir, key: pkg.key, salt: pkg.salt, manifest: { ...written, statsSentFor: stats.session }, files: {} });
          await pushData({ repoDir, srcDir: dataDir, message: `Danh dau da gui thong ke ${stats.session}`, sleep });
          written = next;
        }
      } catch { log('::warning::stats_send_failed'); }
    }
    if (plan.catchUp && daily && daily.universe > 0 && daily.loaded / daily.universe < COMPLETE_RATIO) {
      await alert('catchup_incomplete', { loaded: daily.loaded, universe: daily.universe });
    }
    if (dailyFatal && FATAL_TCBS.includes(dailyFatal.code)) await alert('renew_failed');
  };
  try {
    await scan();
  } catch (e) {
    log(`::error::run_failed code=${errCode(e)}`);
    fail();
    await send(ALERT.run_failed);
  }

  // Moi duong thoat: ma moi chua len nhanh data thi thu day lai (backoff dai hon).
  if (tokenDirty && !tokenPushed) {
    if (!(await pushToken(LONG_PUSH_RETRIES))) { log('::error::token_push_failed'); fail(); await alert('renew_failed'); }
  }
  // Giu lich chay chi o luot theo lich (HEAD = nhanh mac dinh); workflow dat KEEPALIVE_BRANCH.
  if (env.KEEPALIVE_BRANCH) {
    try {
      const k = await keepalive({ repoDir, nowMs, pushBranch: env.KEEPALIVE_BRANCH });
      if (k.emptyCommit) note('Đã tạo commit rỗng giữ lịch chạy');
      if (k.remind && env.SCAN_CRON === CRON_MAIN) await send(REMIND_TEXT);
    } catch { log('::warning::keepalive_failed'); }
  }
  return await finish();
}

// Diem vao tren Actions: repo la thu muc lam viec, tmp la $RUNNER_TEMP.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main({ env: process.env, repoDir: process.cwd(), tmpDir: process.env.RUNNER_TEMP || os.tmpdir() })
    .then((code) => { process.exitCode = code; });
}
