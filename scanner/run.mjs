// Dieu phoi mot luot chay tren GitHub Actions (spec 7). Thu tu la co chu y:
//   doc nhanh data -> gia han ma (dung 1 lan /token) -> day ma moi LEN NGAY -> phien -> ke hoach ->
//   mo goi -> quet (ngay / co ban) -> ghi nhat ky -> ghi goi -> day -> tom tat.
// Telegram chi con canh bao van hanh; ket qua bo loc xem tren trang.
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
import { openPackage, writePackage, DEFAULT_ITER, FILE_NAMES, LEGACY_FILE_NAMES } from './package.mjs';
import { planRun, FUND_STALE_MS, COMPLETE_RATIO, CRON_MAIN } from './schedule.mjs';
import { runDaily, runForeign, KEEP_DAYS } from './daily.mjs';
import { runFund } from './fundscan.mjs';
import { openJournal, readJournal, recordSession, backfillJournal, saveJournal } from './journal.mjs';
import { JOURNAL_FILE } from '../src/shared/journal.js';
import { sendTelegram, resolveChatId, alertText } from './telegram.mjs';
import { keepalive, REMIND_TEXT } from './keepalive.mjs';
import { ictToday, resolveSession } from '../src/data/session.js';
import { packStocks, unpackStocks } from '../src/shared/pack.js';
import { settleJournal } from '../src/dash/journal.js';
import { marketPe, peHistory, backfillPeHistory } from '../src/dash/market.js';
import { PRESETS } from '../src/screener/model.js';
import { isStaleSeries } from '../src/dash/stats.js';
import { fmtDate } from '../src/shared/format.js';

export const PAGE_URL = 'https://nadhnyuh.github.io/bo-loc-co-phieu/';
const SECRET_KEYS = ['TCBS_CLIENT_ID', 'TCBS_CLIENT_SECRET', 'TCBS_REFRESH_TOKEN', 'TOKEN_KEY', 'DATA_PASSPHRASE', 'TELEGRAM_BOT_TOKEN', 'TELEGRAM_CHAT_ID'];
const MIN_PASSPHRASE = 12;
const BUDGET_DAILY_MIN = 170; // job 180 phut: chua 10 phut cho dong goi va day
const BUDGET_LONG_MIN = 290; // job 300 phut
const execFileP = promisify(execFile);
const LONG_PUSH_RETRIES = 7; // backoff 2s doubling: ~4 phut
const ALERT = {
  token_push_failed: '⚠️ Mã gia hạn TCBS mới chưa lưu được lên nhánh data. Lượt này sẽ tự thử lại, đừng huỷ và đừng chạy lại. Nếu sau đó nhận tin «Mất kết nối TCBS» thì mã đã mất: đăng nhập lại ở trang login.html.',
  renew_step_failed: '⚠️ Gia hạn TCBS đã đổi mã nhưng bước sau đó lỗi; mã mới đã được lưu. Kiểm tra lượt chạy rồi chạy lại.',
  renew_step_unsaved: '⚠️ Gia hạn TCBS đã đổi mã nhưng bước sau đó lỗi, và mã mới CHƯA lưu được lên nhánh data. Lượt này sẽ thử lại khi kết thúc, đừng huỷ và đừng chạy lại. Nếu sau đó nhận tin «Mất kết nối TCBS» thì mã đã mất: đăng nhập lại ở trang login.html.',

  tests_failed: '⚠️ Bộ kiểm thử lỗi: chỉ gia hạn và lưu mã, không quét. Cần sửa mã nguồn.',
  journal_failed: '⚠️ Phiên này chưa ghi được nhật ký tín hiệu. Dữ liệu quét và bộ lọc vẫn bình thường.',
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

export async function main({
  env = process.env, nowMs = Date.now(), fetchImpl = fetch, repoDir, tmpDir, sleep, clock = Date.now, budgetMs, kdfIter, readMainToken: readMain = readMainToken,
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
      renewed = await renew({ env, tokenFile, fetchImpl, tmpDir, sleep });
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
      log(`::error::${code}${Number.isInteger(e?.status) ? ` http=${e.status}` : ''}${e?.contentType ? ` ct=${e.contentType}` : ''}${e?.source ? ` src=${e.source}` : ''}${e?.attempts > 1 ? ` tries=${e.attempts}` : ''}${e?.errDetail ? ` err=${e.errDetail}` : ''}`);
      if (code === 'missing_secret') {
        const names = ['TOKEN_KEY', 'TCBS_CLIENT_ID', 'TCBS_CLIENT_SECRET'].filter((k) => !env[k]);
        await alert('missing_secret', { names: names.length ? names : ['TCBS_REFRESH_TOKEN'] });
      } else if (code === 'renew_failed') {
        // Mot lan 502 khong chung minh ma da chet (TCBS tra 502 ca khi may chu loi): bao chay lai truoc khi dang nhap lai.
        await alert('renew_rejected', { status: e?.status });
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
      if (daysLeft < 3) await alert('refresh_expiring', { daysLeft });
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
    if (plan.doForeign && !manifest0) {
      log('::warning::foreign_no_base');
      note('Chưa có gói nến cũ: bỏ qua lượt quét khối ngoại');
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
      plan = { ...plan, doDaily: true, doFund: true, reason: `${plan.reason}+rotated` };
      note('Mật khẩu dữ liệu đổi (hoặc chưa có gói): quét lại toàn bộ');
      if (pkg.hadManifest) await alert('pass_rotated');
    }
    // budgetMs (ms) chi de thu nghiem; tren Actions workflow dat SCAN_BUDGET_MIN theo job.
    const budgetMin = Number(env.SCAN_BUDGET_MIN) > 0 ? Number(env.SCAN_BUDGET_MIN)
      : (plan.doFund ? BUDGET_LONG_MIN : BUDGET_DAILY_MIN);
    const budget = budgetMs ?? budgetMin * 60000;
    const deadlineMs = startClock + budget;

    const files = pkg.files;
    const mf = { ...pkg.manifest };
    delete mf.telegramSentFor; // goi cu con truong nay; tin ket qua bo loc da bo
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
          stocks: dOld.stocks.map((s) => ({ t: s.t, ex: s.ex, avgrs: s.avgrs, mc: s.mc, d: s.d, w: wmBy.get(s.t)?.w, m: wmBy.get(s.t)?.m, fgn: s.fgn })),
          market: dOld?.market,
        };
      }
      try {
        daily = await runDaily({ client, prev, session, nowMs, deadlineMs, sleep, clock });
      } catch (e) { log(`::error::daily_failed code=${errCode(e)}`); fail(); }
      if (daily) {
        log(`daily: universe=${daily.universe} loaded=${daily.loaded} fresh=${daily.fresh} failed=${daily.failed.length} aborted=${daily.aborted}`);
        if (daily.snapshotErrors.length > 0) log(`snapshot missing: ${daily.snapshotErrors.map((e) => `${e.ex}=${e.code}`).join(' ')}`);
        if (daily.kept > 0 || daily.oldBars > 0) {
          log(`kept=${daily.kept} old-bars=${daily.oldBars}`);
          note(`Giữ ${daily.kept} mã TCBS tạm không liệt kê ở sàn nào, ${daily.oldBars} mã dùng nến cũ`);
        }
        if (daily.foreignTotal > 0) log(`foreign ok=${daily.foreignOk}/${daily.foreignTotal}`);
        if (daily.tickerForeignTotal > 0) log(`ticker-foreign ok=${daily.tickerForeignOk}/${daily.tickerForeignTotal} fresh=${daily.tickerForeignFresh ?? 0}`);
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
          Object.assign(mf, { session: daily.session.date, closed: daily.session.closed, scannedAt: nowMs, universe: daily.universe, loaded: daily.loaded, fresh: daily.fresh, fgnOk: daily.tickerForeignOk, fgnFresh: daily.tickerForeignFresh, fgnTotal: daily.tickerForeignTotal });
          note(`Nến ngày: ${daily.loaded}/${daily.universe} mã đủ D/W/M (phiên ${fmtDate(daily.session.date)}${daily.session.closed ? '' : ', chưa đóng'})`);
        } else { log('::error::daily_empty_universe'); fail(); daily = null; }
      }
    }
    if (plan.doForeign && !plan.doDaily) {
      if (!dOld || !Array.isArray(dOld.stocks) || dOld.stocks.length === 0) {
        log('::warning::foreign_no_base');
        note('Chưa có gói nến cũ: bỏ qua lượt quét khối ngoại');
      } else {
        let res = null;
        try {
          res = await runForeign({ client, prev: { stocks: dOld.stocks, market: dOld.market }, deadlineMs, sleep, clock });
        } catch (e) { log(`::error::foreign_failed code=${errCode(e)}`); fail(); }
        if (res) {
          if (res.foreignTotal > 0) log(`foreign ok=${res.foreignOk}/${res.foreignTotal}`);
          if (res.tickerForeignTotal > 0) log(`ticker-foreign ok=${res.tickerForeignOk}/${res.tickerForeignTotal} fresh=${res.tickerForeignFresh ?? 0}`);
          if (res.updated) {
            changed.d = packStocks(res.stocks, ['d'], res.market);
            Object.assign(mf, { fgnOk: res.tickerForeignOk, fgnFresh: res.tickerForeignFresh, fgnTotal: res.tickerForeignTotal });
            note(`Khối ngoại: thị trường ${res.foreignOk}/${res.foreignTotal}, theo mã ${res.tickerForeignOk}/${res.tickerForeignTotal}`);
          } else {
            note('Khối ngoại: chưa lấy thêm được dữ liệu mới, giữ gói cũ');
          }
        }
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
          // Ma tam vang khoi danh sach: giu so cu de khi quay lai khong phai cho toi luot quet tuan sau.
          for (const [t, r] of Object.entries(prevF)) if (!merged[t] && nowMs - r?.at <= KEEP_DAYS * 86400000) merged[t] = r;
          const isFresh = (t) => nowMs - merged[t]?.at <= FUND_STALE_MS;
          fundFresh = universeTickers.filter(isFresh).length;
          changed.f = merged;
          mf.fundLoaded = fundFresh;
          // fundAt chi tien khi du (>= 98%): quet duoc mot phan thi chu nhat van tu bu.
          // Ma khong con nen moi (dang doi san, ngung giao dich) ma TCBS chua tra so thi khong tinh la thieu.
          const waiting = (daily?.stocks ?? dOld.stocks).filter((s) => isStaleSeries(s.d, mf.session) && !isFresh(s.t)).length;
          if (fundFresh / (universeTickers.length - waiting) >= COMPLETE_RATIO) mf.fundAt = nowMs;
          log(`fund: fresh=${fundFresh}/${universeTickers.length} failed=${res.failed.length} skipped=${res.skipped.length}`);
          note(`Cơ bản: ${fundFresh}/${universeTickers.length} mã mới`);
        }
      }
    }

    // 8a. Lich su P/E thi truong: chi DOC journal.bin (khong bao gio ghi de/xoa) lam du lieu nen,
    // ghep dOld.market.peHist, bu toi da 10 phien da dong bi lo, va upsert phien da dong vao d.market.peHist (toi da 500 phien).
    if (daily && daily.universe > 0) {
      const fAll = changed.f || files.f || {};
      const seed = [];
      try {
        const jBytes = new Uint8Array(await fs.readFile(path.join(dataDir, JOURNAL_FILE)));
        const j = await readJournal(jBytes, pass);
        for (const day of j?.days || []) {
          if (day?.pe && Number.isFinite(day.pe.v) && day.pe.v > 0) seed.push({ s: day.s, v: day.pe.v, n: day.pe.n });
        }
      } catch { /* khong co journal hoac khong doc duoc: bo qua, khong dong journal*.bin */ }
      if (Array.isArray(dOld?.market?.peHist)) seed.push(...dOld.market.peHist);
      const stocksWithF = daily.stocks.map((s) => ({ ...s, f: fAll[s.t] }));
      const vnDates = daily.market?.vnindex?.date;
      const closedDates = Array.isArray(vnDates)
        ? vnDates.filter((d) => (daily.session.closed ? d <= daily.session.date : d < daily.session.date))
        : [];
      const uptoClosed = closedDates.at(-1) ?? null;
      const backfilled = uptoClosed ? backfillPeHistory(seed, stocksWithF, daily.market?.vnindex, { upto: uptoClosed }) : seed;
      const livePe = daily.session.closed ? marketPe(stocksWithF) : null;
      const { points: peHist } = peHistory({ peHist: backfilled }, livePe, daily.session.closed ? daily.session.date : null);
      if (peHist.length > 0) {
        daily.market = { ...daily.market, peHist };
        changed.d = packStocks(daily.stocks, ['d'], daily.market);
      }
    }

    // 8b. Nhat ky tin hieu (journal.mjs): di cung lan day goi o buoc 9. Loi o day khong duoc chan viec ghi goi.
    // Chay ca khi giua phien de ghi bu cac phien da dong bi lo va settle ket qua; chi recordSession hom nay khi da dong cua.
    if (daily && daily.universe > 0) {
      try {
        const wmBy = new Map(unpackStocks(changed.wm).stocks.map((s) => [s.t, s]));
        const fAll = changed.f || files.f || {};
        const { stocks, market } = unpackStocks(changed.d);
        const dataset = { stocks: stocks.map((s) => ({ ...s, w: wmBy.get(s.t)?.w, m: wmBy.get(s.t)?.m, f: fAll[s.t] })), market, session: daily.session };
        const { journal, setAside } = await openJournal({ dir: dataDir, passphrase: pass, nowMs });
        if (setAside) {
          log('::warning::journal_set_aside');
          note('Nhật ký tín hiệu cũ không mở được: cất riêng, bắt đầu nhật ký mới');
        }
        let next = backfillJournal(journal, { dataset, presets: PRESETS, loaded: daily.loaded, universe: daily.universe, nowMs });
        if (daily.session.closed) {
          next = recordSession(next, { dataset, presets: PRESETS, loaded: daily.loaded, universe: daily.universe, fresh: daily.fresh, nowMs });
        }
        // Ket qua sau 5/10/20 phien; hong thi van phai ghi phien hom nay.
        if (next.days.length > 0) {
          try { next = settleJournal(next, dataset); } catch (e) { log(`::warning::journal_settle_failed code=${errCode(e)}`); }
        }
        if (next !== journal) {
          await saveJournal({ dir: dataDir, key: pkg.key, salt: pkg.salt, iter: pkg.manifest.kdf.iter ?? DEFAULT_ITER, journal: next });
          log(`journal: sessions=${next.days.length} sets=${Object.keys(next.sets).length}`);
        } else if (daily.session.closed) {
          log(`journal: sessions=${next.days.length} sets=${Object.keys(next.sets).length}`);
        }
      } catch (e) {
        log(`::warning::journal_failed code=${errCode(e)}`);
        await send(ALERT.journal_failed);
      }
    }

    // 9. Ghi goi va day len.
    if (Object.keys(changed).length > 0 || (pkg.rotated && daily)) {
      if (pkg.rotated) {
        // File cu ma bang khoa cu khong con doc duoc: bo di de khong lam nhanh data phinh ra.
        for (const n of [...FILE_NAMES, ...LEGACY_FILE_NAMES]) await fs.rm(path.join(dataDir, `${n}.bin`), { force: true });
        mf.files = {};
      }
      const written = await writePackage({ dir: dataDir, key: pkg.key, salt: pkg.salt, manifest: mf, files: changed });
      try {
        await pushData({ repoDir, srcDir: dataDir, message: `Quet ${written.session ?? ''} (${written.loaded ?? 0}/${written.universe ?? 0})`.trim(), sleep });
        tokenPushed = true;
      } catch { log('::error::package_push_failed'); fail(); }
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
