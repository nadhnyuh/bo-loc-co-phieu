// Quet nen D/W/M hang ngay (spec 7.4). Tra du lieu trong bo nho; viec dong goi va day len la cua noi goi.
import { runQueue, FATAL_CODES, TOO_MANY_ERRORS } from '../src/data/queue.js';
import { parseForeign, parseTickerForeign } from '../src/shared/foreign.js';
import { ictToday, resolveSession } from '../src/data/session.js';
import { avgTradedValue } from '../src/indicators/indicators.js';
import { isStaleSeries } from '../src/dash/stats.js';

export const COUNT_BACK = 250; // TCBS chan 250 nen moi lan
export const COARSE_DAYS = 22;
export const MIN_AVG_VALUE = 0.25e9;
export const EXCHANGES = ['HOSE', 'HNX', 'UPCOM'];
// Ma cua goi truoc ma snapshot khong con thay (san tra rong, loi, dang doi san) duoc giu toi khi nen cuoi cu hon chung nay ngay:
// du dai cho dot HNX sang HOSE, du ngan de ma huy niem yet that tu bien mat.
export const KEEP_DAYS = 30;
// Nganh ICB cap 2 (4 chu so) cho khoi ngoai.
export const ICB2 = ['0500', '1300', '1700', '2300', '2700', '3300', '3500', '3700', '4500', '5300', '5500', '5700', '6500', '7500', '8300', '8500', '8600', '8700', '9500'];
const UNITS = [['d', 'D'], ['w', 'W'], ['m', 'M']];
const FATAL = ['unauthorized', 'needs_reauth', 'not_granted'];

const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const finiteVal = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const hasBars = (s) => Boolean(s) && Array.isArray(s.close) && s.close.length > 0;
const keyOf = (s) => (typeof s === 'string' ? s : s && s.date ? s.date + (s.closed ? '' : '~p') : null);
const daysBetween = (from, to) => (Date.parse(to) - Date.parse(from)) / 86400000;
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

const objOrEmpty = (o) => (o && typeof o === 'object' && !Array.isArray(o) ? o : {});
function mergeForeign(fresh, prev) {
  const ex = { ...objOrEmpty(prev?.ex), ...objOrEmpty(fresh?.ex) };
  const ind = { ...objOrEmpty(prev?.ind), ...objOrEmpty(fresh?.ind) };
  return Object.keys(ex).length > 0 || Object.keys(ind).length > 0 ? { ex, ind } : null;
}

// Khoi ngoai theo tung ma (rieng, sau hang doi nen): chi cho ma da co nen D. Loi thuong -> ma do khong co `fgn`;
// loi FATAL hoac het gio -> dung lai, giu phan da co. Tra { map: Map(t -> series), ok, total }. Khong ghi log du lieu.
async function fetchTickerForeign({ client, tickers, dOf, reuse, sleep, clock, deadlineMs, concurrency }) {
  const map = new Map();
  let ok = 0;
  let fresh = 0;
  const isFresh = (t, series) => {
    const need = lastBarYmd(dOf(t));
    const got = Array.isArray(series) && series.length > 0 ? series.at(-1)?.[0] : null;
    return need !== null && typeof got === 'number' && got >= need;
  };
  const todo = [];
  for (const t of tickers) {
    const old = reuse(t);
    if (old) { map.set(t, old); ok++; if (isFresh(t, old)) fresh++; } else todo.push(t);
  }
  if (typeof client.volumeForeign !== 'function' || todo.length === 0) return { map, ok, fresh, total: tickers.length };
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
    if (series) { map.set(t, series); ok++; if (isFresh(t, series)) fresh++; }
  };
  try {
    if (remaining <= 0) ctl.abort();
    await runQueue(todo, worker, { concurrency, sleep, signal: ctl.signal });
  } finally { if (timer) clearTimeout(timer); }
  return { map, ok, fresh, total: tickers.length };
}

// prev: { session: key | {date, closed}, stocks: [{ t, ex, avgrs, mc, d, w, m }] } hoac null. Cung phien: chay tiep, chi tai phan thieu.
// Khac phien: chi de khong mat ma khi danh sach san cua TCBS thieu (kept = so ma giu lai nhu vay, oldBars = so ma phai dung nen cu).
// fresh = so ma co nen ngay cua dung phien nay (nho hon loaded khi co ma ngung giao dich hoac nen ve tre).
// Tra { session, stocks (moi ma co the co fgn: [[ymd, ti]]), market: { vnindex, foreign? }, foreignOk, foreignTotal, tickerForeignOk, tickerForeignTotal, universe, loaded, fresh, kept, oldBars, failed: [{t, code}], complete, snapshotErrors, fatal, aborted }.
export async function runDaily({
  client, prev = null, session: sessionIn = null, nowMs, deadlineMs = Infinity, concurrency = 4,
  sleep = defaultSleep, clock = Date.now,
}) {
  // 1. Phien tu VNINDEX (cung la chuoi cho market.vnindex), them khung Tuan/Thang (loi khong chan phien quet).
  const vn = await retryOnce(() => client.candles('VNINDEX', 'D', ictToday(nowMs), COUNT_BACK, 'index'), sleep);
  const session = sessionIn || resolveSession(vn, nowMs);
  const fetchVniTf = async (res, maxCalls, fallback) => {
    try {
      const s = await retryOnce(() => (typeof client.candlesFull === 'function'
        ? client.candlesFull('VNINDEX', res, session.date, 'index', { maxCalls, countBack: COUNT_BACK })
        : client.candles('VNINDEX', res, session.date, COUNT_BACK, 'index')), sleep);
      return hasBars(s) ? s : fallback;
    } catch {
      return fallback;
    }
  };
  const vnW = await fetchVniTf('W', 8, hasBars(prev?.market?.vnindexW) ? prev.market.vnindexW : null);
  const vnM = await fetchVniTf('M', 3, hasBars(prev?.market?.vnindexM) ? prev.market.vnindexM : null);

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

  // 3. Vu tru: val/22 >= 0.25 ti, bo trung (nhan san dau thang, GTGD lay so lon hon).
  const prevAll = new Map((prev?.stocks || []).map((s) => [s.t, s]));
  const recent = (t) => { const d = prevAll.get(t)?.d; return hasBars(d) && daysBetween(d.date.at(-1), session.date) <= KEEP_DAYS; };
  const listed = new Map();
  for (const r of rows) {
    if (!r || typeof r.t !== 'string') continue;
    const a = listed.get(r.t);
    listed.set(r.t, a ? { ...a, val: Math.max(finiteVal(a.val), finiteVal(r.val)), avgrs: a.avgrs ?? r.avgrs, mc: a.mc ?? r.mc } : r);
  }
  // HOSE: lay du ma dang giao dich (GTGD > 0); UPCOM/HNX giu nguong 250 trieu/ngay.
  // Snapshot bao GTGD thap nhung nen cua goi truoc noi khac (vua doi san, TCBS dem lai tu dau): tin nen.
  const liquid = (r) => {
    const val = finiteVal(r.val);
    const prevVal = recent(r.t) ? avgTradedValue(prevAll.get(r.t).d.close, prevAll.get(r.t).d.volume, 20) : 0;
    if (r.ex === 'HOSE') return val > 0 || prevVal >= MIN_AVG_VALUE;
    return val / COARSE_DAYS >= MIN_AVG_VALUE || prevVal >= MIN_AVG_VALUE;
  };
  const keptRows = [...prevAll.values()].filter((p) => !listed.has(p.t) && recent(p.t)).map(({ t, ex, avgrs, mc }) => ({ t, ex, avgrs, mc }));
  const universeRows = [...[...listed.values()].filter(liquid), ...keptRows];

  // 4. Chay tiep: chi dung du lieu cu khi cung phien. Rieng ma dang doi san (vang, vua doi nhan, hay da dung nen cu o goi truoc)
  // thi luon hoi lai khi nen chua toi phien nay, va neu TCBS tra loi "khong co nen" thi dung nen cu thay vi tinh la loi.
  const prevKey = keyOf(prev?.session);
  const moving = new Set(universeRows.filter((r) => {
    const p = prevAll.get(r.t);
    return recent(r.t) && (!listed.has(r.t) || r.ex !== p.ex || isStaleSeries(p.d, prevKey?.slice(0, 10)));
  }).map((r) => r.t));
  const prevBy = prevKey === session.key ? prevAll : new Map();
  const canExpand = typeof client.candlesFull === 'function';
  const needExpand = (s) => canExpand && hasBars(s) && s.close.length === COUNT_BACK;
  const have = new Map(universeRows.map((r) => {
    const p = moving.has(r.t) && isStaleSeries(prevAll.get(r.t).d, session.date) ? {} : prevBy.get(r.t) || {};
    return [r.t, {
      d: hasBars(p.d) ? p.d : null,
      w: hasBars(p.w) && !needExpand(p.w) ? p.w : null,
      m: hasBars(p.m) && !needExpand(p.m) ? p.m : null,
    }];
  }));
  // Ma de hong hang loat ngoai y muon (dang doi san, hoac con mang nhan HNX nen co the ngung giao dich bat cu luc nao): hoi sau cung,
  // o hang doi rieng, de loi lien tiep cua nhom nay khong lam bo ca goi cua HOSE va UPCOM.
  const side = new Set(universeRows.filter((r) => moving.has(r.t) || (r.ex === 'HNX' && recent(r.t))).map((r) => r.t));
  const pending = universeRows.map((r) => r.t).filter((t) => UNITS.some(([u]) => !have.get(t)[u]));
  const oldBars = new Set();

  const worker = async (t) => {
    const h = have.get(t);
    for (const [u, res] of UNITS) {
      if (h[u]) continue;
      if (clock() >= deadlineMs) return; // het gio: giu phan da co
      try {
        const series = (u === 'w' || u === 'm') && canExpand
          ? await client.candlesFull(t, res, session.date, 'stock', { maxCalls: u === 'w' ? 6 : 3, countBack: COUNT_BACK })
          : await client.candles(t, res, session.date, COUNT_BACK, 'stock');
        if (!hasBars(series)) throw emptyError(`${t} ${res}`);
        h[u] = series;
      } catch (e) {
        const old = side.has(t) ? prevAll.get(t)[u] : null;
        if (e?.retryable === true || FATAL_CODES.includes(e?.code) || !hasBars(old)) throw e;
        h[u] = old;
        oldBars.add(t);
      }
    }
  };

  const failed = [];
  let aborted = false;
  const ctl = new AbortController();
  const remaining = deadlineMs - clock();
  const timer = Number.isFinite(remaining) ? setTimeout(() => ctl.abort(), Math.max(0, remaining)) : null;
  try {
    if (remaining <= 0) ctl.abort();
    const main = pending.filter((t) => !side.has(t));
    for (const items of [main, pending.filter((t) => side.has(t))]) {
      const isSide = items !== main;
      if (fatal !== null || aborted || items.length === 0) continue;
      const q = await runQueue(items, worker, { concurrency, sleep, signal: ctl.signal });
      failed.push(...q.failed.map((f) => ({ t: f.item, code: f.code })));
      if (q.fatal && !(isSide && q.fatal.code === TOO_MANY_ERRORS.code)) fatal = { code: q.fatal.code };
      // Phan chinh da tai xong ma nhom rieng do dang: goi van dung duoc, chi la chua du (loaded < universe).
      if (!isSide || main.length === 0) aborted = q.aborted;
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
      reuse: (t) => {
        const f = prevBy.get(t)?.fgn;
        if (!Array.isArray(f) || f.length === 0) return null;
        const need = lastBarYmd(have.get(t).d);
        const got = f.at(-1)?.[0];
        return need !== null && typeof got === 'number' && got >= need ? f : null;
      },
    });

  const isFull = (s) => Boolean(s.d && s.w && s.m);
  const loaded = universeRows.filter((r) => isFull(have.get(r.t))).length;
  const stocks = universeRows.map((r) => {
    // Ma chua hoi duoc (loi mang, het gio): van dong goi nen cu de khong mat ma, nhung khong tinh la da tai.
    const got = have.get(r.t);
    const h = !isFull(got) && recent(r.t) && (moving.has(r.t) || !got.d) ? prevAll.get(r.t) : got;
    // Khong lay duoc khoi ngoai moi (het gio, loi mang): giu lai chuoi cu cua phien truoc thay vi xoa trang.
    const prevFgn = prevAll.get(r.t)?.fgn;
    const f = tf.map.get(r.t) ?? (Array.isArray(prevFgn) && prevFgn.length > 0 ? prevFgn : null);
    return { t: r.t, ex: r.ex, avgrs: r.avgrs ?? null, mc: Number.isFinite(r.mc) ? r.mc : null, d: h.d ?? null, w: h.w ?? null, m: h.m ?? null, ...(f ? { fgn: f } : {}) };
  });
  const universe = stocks.length;
  const fresh = stocks.filter((s) => s.d && !isStaleSeries(s.d, session.date)).length;
  // San khong tra danh sach chi la thieu khi goi truoc cung khong biet gi ve san do; HNX rong han sau khi don sang HOSE la binh thuong.
  const gaps = snapshotErrors.filter((e) => !prev || (e.code !== 'empty' && ![...prevAll.values()].some((p) => p.ex === e.ex)));
  const complete = universe > 0 && loaded === universe && failed.length === 0 && gaps.length === 0 && !aborted;
  const foreign = mergeForeign(fv.foreign, prev?.market?.foreign);
  const market = {
    vnindex: vn,
    ...(vnW ? { vnindexW: vnW } : {}),
    ...(vnM ? { vnindexM: vnM } : {}),
    ...(foreign ? { foreign } : {}),
    ...(Array.isArray(prev?.market?.peHist) && prev.market.peHist.length > 0 ? { peHist: prev.market.peHist } : {}),
  };
  return { session, stocks, market, foreignOk: fv.ok, foreignTotal: fv.total, tickerForeignOk: tf.ok, tickerForeignFresh: tf.fresh, tickerForeignTotal: tf.total, universe, loaded, fresh, kept: keptRows.length, oldBars: oldBars.size, failed, complete, snapshotErrors, fatal, aborted };
}
const lastBarYmd = (d) => {
  const m = hasBars(d) ? /^(\d{4})-(\d{2})-(\d{2})/.exec(String(d.date.at(-1))) : null;
  return m ? Number(m[1]) * 10000 + Number(m[2]) * 100 + Number(m[3]) : null;
};

// Quet rieng khoi ngoai (toan thi truong + bu cac ma thieu) dua tren goi nen da co, khong goi lai snapshot hay nen.
// prev: { stocks, market } giai ma tu d.bin. Tra { stocks, market, foreignOk, foreignTotal, tickerForeignOk, tickerForeignFresh, tickerForeignTotal, updated }.
export async function runForeign({
  client, prev = null, deadlineMs = Infinity, concurrency = 4, sleep = defaultSleep, clock = Date.now,
}) {
  if (!prev || !Array.isArray(prev.stocks) || prev.stocks.length === 0) {
    return { stocks: [], market: prev?.market ?? null, foreignOk: 0, foreignTotal: 0, tickerForeignOk: 0, tickerForeignFresh: 0, tickerForeignTotal: 0, updated: false };
  }
  const fv = await fetchForeign({ client, sleep, clock, deadlineMs });
  const prevBy = new Map(prev.stocks.map((s) => [s.t, s]));
  const tf = await fetchTickerForeign({
    client, sleep, clock, deadlineMs, concurrency,
    tickers: prev.stocks.filter((s) => hasBars(s.d)).map((s) => s.t),
    dOf: (t) => prevBy.get(t).d,
    reuse: (t) => {
      const f = prevBy.get(t)?.fgn;
      if (!Array.isArray(f) || f.length === 0) return null;
      const need = lastBarYmd(prevBy.get(t).d);
      const got = f.at(-1)?.[0];
      return need !== null && typeof got === 'number' && got >= need ? f : null;
    },
  });
  const stocks = prev.stocks.map((s) => {
    const f = tf.map.get(s.t) ?? (Array.isArray(s.fgn) && s.fgn.length > 0 ? s.fgn : null);
    const out = { ...s };
    if (f) out.fgn = f; else delete out.fgn;
    return out;
  });
  const foreign = mergeForeign(fv.foreign, prev?.market?.foreign);
  const market = prev.market
    ? { ...prev.market, ...(foreign ? { foreign } : {}) }
    : (foreign ? { foreign } : null);
  const updated = Boolean(fv.foreign) || tf.ok > 0;
  return { stocks, market, foreignOk: fv.ok, foreignTotal: fv.total, tickerForeignOk: tf.ok, tickerForeignFresh: tf.fresh, tickerForeignTotal: tf.total, updated };
}

// 6. Khoi ngoai theo ma trong runDaily dung chung lastBarYmd o tren.
