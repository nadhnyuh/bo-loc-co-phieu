// Quet nen D/W/M hang ngay (spec 7.4). Tra du lieu trong bo nho; viec dong goi va day len la cua noi goi.
import { runQueue } from '../src/data/queue.js';
import { parseForeign, parseTickerForeign } from '../src/shared/foreign.js';
import { ictToday, resolveSession } from '../src/data/session.js';

export const COUNT_BACK = 250; // TCBS chan 250 nen moi lan
export const COARSE_DAYS = 22;
export const MIN_AVG_VALUE = 0.25e9;
export const EXCHANGES = ['HOSE', 'HNX', 'UPCOM'];
// Nganh ICB cap 2 (4 chu so) cho khoi ngoai.
export const ICB2 = ['0500', '1300', '1700', '2300', '2700', '3300', '3500', '3700', '4500', '5300', '5500', '5700', '6500', '7500', '8300', '8500', '8600', '8700', '9500'];
const UNITS = [['d', 'D'], ['w', 'W'], ['m', 'M']];
const FATAL = ['unauthorized', 'needs_reauth', 'not_granted'];

const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const finiteVal = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const hasBars = (s) => Boolean(s) && Array.isArray(s.close) && s.close.length > 0;
const keyOf = (s) => (typeof s === 'string' ? s : s && s.date ? s.date + (s.closed ? '' : '~p') : null);
const emptyError = (what) => Object.assign(new Error(`Khong co du lieu: ${what}`), { code: 'empty' });

// Thu lai mot lan khi loi co the thu lai (vi du 5xx, het gio).
async function retryOnce(fn, sleep) {
  try { return await fn(); } catch (e) {
    if (e?.retryable !== true || FATAL.includes(e?.code)) throw e;
    await sleep(Math.min(60000, Math.max(Number(e.retryAfterMs) || 0, 1000)));
    return fn();
  }
}

// Khoi ngoai: 3 san roi cac nganh, tuan tu. Loi mot khoa chi bo khoa do; loi FATAL dung phan nay (khong anh huong nen).
// Tra { foreign: { ex, ind } | null, ok, total }.
export async function fetchForeign({ client, sleep, clock = Date.now, deadlineMs = Infinity }) {
  const keys = [...EXCHANGES.map((ex) => ['ex', ex, ex, 'ALL']), ...ICB2.map((id) => ['ind', id, 'ALL', id])];
  const foreign = { ex: {}, ind: {} };
  let ok = 0;
  for (const [kind, key, exchange, industry] of keys) {
    if (clock() >= deadlineMs) break;
    try {
      const series = parseForeign(await retryOnce(() => client.foreignVal(exchange, industry), sleep));
      if (series.length === 0) continue;
      foreign[kind][key] = series;
      ok++;
    } catch (e) {
      if (FATAL.includes(e?.code)) break;
    }
  }
  return { foreign: ok > 0 ? foreign : null, ok, total: keys.length };
}

// Khoi ngoai theo tung ma (rieng, sau hang doi nen): chi cho ma da co nen D. Loi thuong -> ma do khong co `fgn`;
// loi FATAL hoac het gio -> dung lai, giu phan da co. Tra { map: Map(t -> series), ok, total }. Khong ghi log du lieu.
async function fetchTickerForeign({ client, tickers, dOf, reuse, sleep, clock, deadlineMs, concurrency }) {
  const map = new Map();
  let ok = 0;
  const todo = [];
  for (const t of tickers) {
    const old = reuse(t);
    if (old) { map.set(t, old); ok++; } else todo.push(t);
  }
  if (typeof client.volumeForeign !== 'function' || todo.length === 0) return { map, ok, total: tickers.length };
  const ctl = new AbortController();
  const remaining = deadlineMs - clock();
  const timer = Number.isFinite(remaining) ? setTimeout(() => ctl.abort(), Math.max(0, remaining)) : null;
  const worker = async (t) => {
    if (clock() >= deadlineMs) return; // het gio: giu phan da co
    let series = null;
    try {
      series = parseTickerForeign(await retryOnce(() => client.volumeForeign(t), sleep), dOf(t));
    } catch (e) {
      if (FATAL.includes(e?.code)) throw e;
    }
    if (series) { map.set(t, series); ok++; }
  };
  try {
    if (remaining <= 0) ctl.abort();
    await runQueue(todo, worker, { concurrency, sleep, signal: ctl.signal });
  } finally { if (timer) clearTimeout(timer); }
  return { map, ok, total: tickers.length };
}

// prev: { session: key | {date, closed}, stocks: [{ t, d, w, m }] } hoac null (du lieu da co, de chay tiep).
// Tra { session, stocks (moi ma co the co fgn: [[ymd, ti]]), market: { vnindex, foreign? }, foreignOk, foreignTotal, tickerForeignOk, tickerForeignTotal, universe, loaded, failed: [{t, code}], complete, snapshotErrors, fatal, aborted }.
export async function runDaily({
  client, prev = null, session: sessionIn = null, nowMs, deadlineMs = Infinity, concurrency = 4,
  sleep = defaultSleep, clock = Date.now,
}) {
  // 1. Phien tu VNINDEX (cung la chuoi cho market.vnindex).
  const vn = await retryOnce(() => client.candles('VNINDEX', 'D', ictToday(nowMs), COUNT_BACK, 'index'), sleep);
  const session = sessionIn || resolveSession(vn, nowMs);

  // 2. Snapshot ba san. Loi mot san khong chan san khac; loi nghiem trong thi dung.
  const snapshotErrors = [];
  let fatal = null;
  const rows = [];
  for (const ex of EXCHANGES) {
    try {
      const snap = await retryOnce(() => client.snapshot(ex), sleep);
      if (!Array.isArray(snap) || snap.length === 0) throw emptyError(`snapshot ${ex}`);
      rows.push(...snap);
    } catch (e) {
      if (FATAL.includes(e?.code)) { fatal = { code: e.code }; break; }
      snapshotErrors.push({ ex, code: e?.code || 'upstream_error' });
    }
  }

  // 3. Vu tru: val/22 >= 0.25 ti, bo trung (lan dau thang).
  const seen = new Set();
  const universeRows = [];
  for (const r of rows) {
    if (!r || typeof r.t !== 'string' || seen.has(r.t)) continue;
    seen.add(r.t);
    if (finiteVal(r.val) / COARSE_DAYS >= MIN_AVG_VALUE) universeRows.push(r);
  }

  // 4. Chay tiep: chi dung du lieu cu khi cung phien.
  const prevBy = new Map();
  if (prev && keyOf(prev.session) === session.key) for (const s of prev.stocks || []) prevBy.set(s.t, s);
  const have = new Map(universeRows.map((r) => {
    const p = prevBy.get(r.t) || {};
    return [r.t, { d: hasBars(p.d) ? p.d : null, w: hasBars(p.w) ? p.w : null, m: hasBars(p.m) ? p.m : null }];
  }));
  const pending = universeRows.map((r) => r.t).filter((t) => UNITS.some(([u]) => !have.get(t)[u]));

  const worker = async (t) => {
    const h = have.get(t);
    for (const [u, res] of UNITS) {
      if (h[u]) continue;
      if (clock() >= deadlineMs) return; // het gio: giu phan da co
      const series = await client.candles(t, res, session.date, COUNT_BACK, 'stock');
      if (!hasBars(series)) throw emptyError(`${t} ${res}`);
      h[u] = series;
    }
  };

  let failed = [];
  let aborted = false;
  const ctl = new AbortController();
  const remaining = deadlineMs - clock();
  const timer = Number.isFinite(remaining) ? setTimeout(() => ctl.abort(), Math.max(0, remaining)) : null;
  try {
    if (fatal === null && pending.length > 0) {
      if (remaining <= 0) ctl.abort();
      const q = await runQueue(pending, worker, { concurrency, sleep, signal: ctl.signal });
      failed = q.failed.map((f) => ({ t: f.item, code: f.code }));
      if (q.fatal) fatal = { code: q.fatal.code };
      aborted = q.aborted;
    }
  } finally { if (timer) clearTimeout(timer); }
  if (fatal) aborted = true;

  // 5. Khoi ngoai (phu): chi khi chua co loi nghiem trong, chua het gio.
  const fv = fatal || aborted ? { foreign: null, ok: 0, total: 0 } : await fetchForeign({ client, sleep, clock, deadlineMs });

  // 6. Khoi ngoai theo ma: luot rieng, loi o day khong lam ma bi failed hay complete=false.
  const tf = fatal || aborted
    ? { map: new Map(), ok: 0, total: 0 }
    : await fetchTickerForeign({
      client, sleep, clock, deadlineMs, concurrency,
      tickers: universeRows.map((r) => r.t).filter((t) => have.get(t).d),
      dOf: (t) => have.get(t).d,
      reuse: (t) => { const f = prevBy.get(t)?.fgn; return Array.isArray(f) && f.length > 0 ? f : null; },
    });

  const stocks = universeRows.map((r) => {
    const h = have.get(r.t);
    const f = tf.map.get(r.t);
    return { t: r.t, ex: r.ex, avgrs: r.avgrs ?? null, mc: Number.isFinite(r.mc) ? r.mc : null, d: h.d, w: h.w, m: h.m, ...(f ? { fgn: f } : {}) };
  });
  const loaded = stocks.filter((s) => s.d && s.w && s.m).length;
  const universe = stocks.length;
  const complete = universe > 0 && loaded === universe && failed.length === 0 && snapshotErrors.length === 0 && !aborted;
  return { session, stocks, market: fv.foreign ? { vnindex: vn, foreign: fv.foreign } : { vnindex: vn }, foreignOk: fv.ok, foreignTotal: fv.total, tickerForeignOk: tf.ok, tickerForeignTotal: tf.total, universe, loaded, failed, complete, snapshotErrors, fatal, aborted };
}
