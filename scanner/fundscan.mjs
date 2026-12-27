// Quet co ban hang tuan: ratio -> finRatio (+ cashFlow neu khong phai ngan hang) -> incomeStatement (+ balanceSheet neu khong phai ngan hang) -> dividends -> largeHolders -> overview -> computeFund.
import { computeFund, isBank, dropByIndustry } from '../src/shared/fund.js';
import { isMaskedName } from '../src/shared/state-own.js';
import { runQueue, FATAL_CODES } from '../src/data/queue.js';

const hasMasked = (list) => Array.isArray(list) && list.some((x) => isMaskedName(x?.name));

const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
// Payload rong cua chung khoan/bao hiem (NonBank) khong phai loi: truong lien quan = null.
const orNull = async (p) => { try { return await p; } catch (e) { if (e?.code === 'empty') return null; throw e; } };

// Best-effort call: fatal and retryable errors go back to the queue, anything else is just "no data" (null).
const bestEffort = async (fn) => {
  try { return await fn(); } catch (e) {
    if (FATAL_CODES.includes(e?.code) || e?.retryable === true) throw e;
    return null;
  }
};

// prev: { [t]: FundRecord } (ban cu, giu cho ma loi). Tra { f, loaded, failed: [{t, code}], skipped: [t], aborted, fatal }.
export async function runFund({
  client, tickers, prev = {}, nowMs, deadlineMs = Infinity, concurrency = 2,
  sleep = defaultSleep, clock = Date.now,
}) {
  const f = {};
  const worker = async (t) => {
    if (clock() >= deadlineMs) return false;
    const ratio = await client.ratio(t);
    let fin;
    let cash = null;
    const bank = isBank(ratio);
    if (bank) fin = await orNull(client.finRatio(t, true));
    else {
      fin = await orNull(client.finRatio(t, false));
      cash = await orNull(client.cashFlow(t));
    }
    // Income statements only feed the growth series: a plain error leaves them null instead of failing the whole ticker.
    const inc = await bestEffort(() => client.incomeStatement(t, bank));
    // Balance sheet only feeds ROIC and net debt on equity.
    const bal = bank ? null : await bestEffort(() => client.balanceSheet(t));
    const div = await orNull(client.dividends(t));
    const holders = await bestEffort(() => client.largeHolders(t));
    // Overview is best-effort: fatal and retryable errors go back to the queue, anything else keeps the old name/industry.
    const ov = await bestEffort(() => client.overview(t));
    const rec = computeFund({ ratio, fin, cash, div, ov, inc, bal, holders }, nowMs);
    // Per field: an overview that failed, came back empty or lacks a field keeps last week's value.
    const old = prev?.[t];
    rec.name ??= old?.name ?? null;
    rec.ind ??= old?.ind ?? null;
    rec.indId ??= old?.indId ?? null;
    dropByIndustry(rec); // the industry may only be known from last week's record
    // Same for ownership estimates when the shareholder call failed or came back empty,
    // except never carry over stale records polluted with masked placeholders (<SENSITIVE_ENTITY>).
    const oldMasked = hasMasked(old?.stateHolders) || hasMasked(old?.orgHolders);
    if (!oldMasked) {
      rec.stateOwn ??= old?.stateOwn ?? null;
      rec.stateHolders ??= old?.stateHolders ?? null;
      rec.orgOwn ??= old?.orgOwn ?? null;
      rec.orgHolders ??= old?.orgHolders ?? null;
    }
    f[t] = rec;
    return true;
  };
  const ctl = new AbortController();
  const remaining = deadlineMs - clock();
  const timer = Number.isFinite(remaining) ? setTimeout(() => ctl.abort(), Math.max(0, remaining)) : null;
  let q = { failed: [], aborted: false, fatal: null };
  try {
    if (remaining <= 0) ctl.abort();
    q = await runQueue(tickers, worker, { concurrency, sleep, signal: ctl.signal });
  } finally { if (timer) clearTimeout(timer); }
  const failed = q.failed.map((x) => ({ t: x.item, code: x.code }));
  const bad = new Set(failed.map((x) => x.t));
  const loaded = Object.keys(f).length;
  const skipped = tickers.filter((t) => !(t in f) && !bad.has(t));
  for (const t of [...bad, ...skipped]) if (prev && prev[t]) f[t] = prev[t];
  return { f, loaded, failed, skipped, aborted: q.aborted || Boolean(q.fatal), fatal: q.fatal ? { code: q.fatal.code } : null };
}
