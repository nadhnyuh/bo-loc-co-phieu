// Nhat ky tin hieu: moi phien da dong, ghi ma nao lot bo loc nao de vai thang sau doi chieu voi gia that.
// Chi GHI; phan doc va tinh ket qua ve sau o trang: src/dash/journal.js. File rieng journal.bin (ma hoa nhu goi du lieu),
// dinh dang o src/shared/journal.js; trang chi tai khi mo muc "Nhat ky tin hieu".
// Day la du lieu DUY NHAT khong quet lai duoc, nen khong bao gio ghi de file khong mo duoc.
//
// { v: 1,
//   sets: { <khoa>: { id, name, group, base, conditions } },   khoa = ma bam cua pham vi + dieu kien, sua dieu kien la ra khoa moi
//   days: [{ s: 'YYYY-MM-DD', at, n: [tai duoc, tong so ma], vni,
//            hits: { <khoa>: { t: 'AAA BBB', x: so ma bi bo vi thieu du lieu } },
//            groups: { <khoa nhom>: 'AAA BBB CCC' },            nhom doi chung: moi ma cung san + du thanh khoan + co nen cua phien
//            px: { AAA: gia dong cua },                          gia CHUA dieu chinh ve sau; ma khong giao dich phien do thi khong co
//            pe: { v, n },                                      P/E thi truong (market.js) va so ma da tinh; khong tinh duoc thi khong co
//            out: { 5|10|20: { v, g: { <khoa nhom>: [tb %, so ma do duoc] }, t: { AAA: % } } } }] }
//                                                               ket qua sau n phien (settleJournal, chay moi luot quet); nho no ma phien
//                                                               cu hon nen cua goi (~250 phien) va ma da roi goi van do duoc
import { createHash } from 'node:crypto';
import { readFile, writeFile, rename } from 'node:fs/promises';
import { join } from 'node:path';
import { deriveKey, encryptJson } from '../src/shared/crypto.js';
import { JOURNAL_FILE as FILE, emptyJournal, journalHead, splitJournal, decryptJournal } from '../src/shared/journal.js';
import { screen } from '../src/screener/evaluate.js';
import { marketPe } from '../src/dash/market.js';
import { canonical, essence } from '../src/dash/journal.js';
import { isStaleSeries } from '../src/dash/stats.js';

export { emptyJournal };

// Ten, id va dieu kien dang tat khong anh huong ket qua loc nen khong vao khoa (essence o src/dash/journal.js, trang dung chung).
const digest = (x) => createHash('sha256').update(canonical(x)).digest('hex').slice(0, 12);
export const presetKey = (preset) => digest(essence(preset));

// Tra nhat ky moi (khong sua dau vao). Phien da ghi thi giu ban dau tien, tru khi lan nay co nhieu ma co nen cua phien nay hon
// (fresh, khi nen ve tre), hoac cung fresh (hoac ban cu chua ghi fresh) nhung tai duoc nhieu ma hon (loaded).
export function recordSession(journal, { dataset, presets, loaded, universe, fresh = null, nowMs }) {
  const s = dataset.session.date;
  const old = journal.days.find((d) => d.s === s);
  const better = (n) => (Number.isFinite(n[2]) && Number.isFinite(fresh)
    ? fresh > n[2] || (fresh === n[2] && loaded > n[0])
    : loaded > n[0]);
  if (old && !better(old.n)) return journal;

  const sets = { ...journal.sets };
  const hits = {};
  const groups = {};
  // Ma chua co nen cua phien nay (ngung giao dich, dang doi san) van hien tren trang nhung khong phai tin hieu cua phien.
  const stale = new Set(dataset.stocks.filter((x) => isStaleSeries(x.d, s)).map((x) => x.t));
  const list = (rows) => rows.map((r) => r.t).filter((t) => !stale.has(t)).sort();
  const inGroups = new Set();
  for (const preset of presets) {
    const key = presetKey(preset);
    if (key in hits) continue;
    const r = screen(dataset, preset.conditions, preset.base);
    if (r.invalid.length > 0) continue;
    const { base, conditions } = essence(preset);
    const group = digest(base);
    if (!(group in groups)) {
      const all = list(screen(dataset, [], base).rows);
      groups[group] = all.join(' ');
      for (const t of all) inGroups.add(t);
    }
    hits[key] = { t: list(r.rows).join(' '), x: r.missing + r.notLoaded };
    sets[key] ??= { id: preset.id ?? null, name: preset.name, group, base, conditions };
  }

  const closeOn = (series) => (series && series.date.at(-1) === s ? series.close.at(-1) : null);
  const px = {};
  for (const stock of dataset.stocks) {
    const c = inGroups.has(stock.t) ? closeOn(stock.d) : null;
    if (Number.isFinite(c)) px[stock.t] = c;
  }
  const day = { s, at: nowMs, n: Number.isFinite(fresh) ? [loaded, universe, fresh] : [loaded, universe], vni: closeOn(dataset.market?.vnindex), hits, groups, px };
  const pe = marketPe(dataset.stocks);
  if (pe.v !== null) day.pe = { v: pe.v, n: pe.n };
  const days = [...journal.days.filter((d) => d !== old), day].sort((a, b) => (a.s < b.s ? -1 : 1));
  return { v: 1, sets, days };
}

export const JOURNAL_BACKFILL_MAX_DAYS = 5;

const OHLCV_FIELDS = ['date', 'open', 'high', 'low', 'close', 'volume'];
const isoToYmd = (s) => {
  const m = typeof s === 'string' && /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  return m ? Number(m[1]) * 10000 + Number(m[2]) * 100 + Number(m[3]) : null;
};
const isoWeekKey = (iso) => {
  const ms = Date.parse(`${iso}T00:00:00Z`);
  if (!Number.isFinite(ms)) return null;
  const dow = (new Date(ms).getUTCDay() + 6) % 7; // Mon = 0 .. Sun = 6
  return new Date(ms - dow * 86400000).toISOString().slice(0, 10);
};
const monthKey = (iso) => (typeof iso === 'string' && iso.length >= 7 ? iso.slice(0, 7) : null);

function sliceSeriesAt(series, targetDate) {
  if (!series || !Array.isArray(series.date) || series.date.length === 0) return null;
  let end = series.date.length;
  while (end > 0 && series.date[end - 1] > targetDate) end -= 1;
  if (end === 0) return null;
  if (end === series.date.length) return series;
  const out = {};
  for (const k of OHLCV_FIELDS) if (Array.isArray(series[k])) out[k] = series[k].slice(0, end);
  return out;
}

// Cat chuoi tuan/thang ve targetDate: giu nguyen cac ky truoc da dong, ky dang chay (cung tuan/thang voi targetDate)
// duoc gop lai tu nen ngay da cat de khong lo du lieu tuong lai.
function sliceAggSeriesAt(agg, slicedDaily, targetDate, keyFn) {
  if (!agg || !Array.isArray(agg.date) || agg.date.length === 0) return null;
  const targetKey = keyFn(targetDate);
  if (!targetKey) return agg;
  let end = agg.date.length;
  while (end > 0 && keyFn(agg.date[end - 1]) >= targetKey) end -= 1;
  const out = {};
  for (const k of OHLCV_FIELDS) if (Array.isArray(agg[k])) out[k] = agg[k].slice(0, end);
  if (slicedDaily && Array.isArray(slicedDaily.date)) {
    let first = -1;
    let hi = -Infinity;
    let lo = Infinity;
    let vol = 0;
    let last = -1;
    for (let i = 0; i < slicedDaily.date.length; i++) {
      if (keyFn(slicedDaily.date[i]) !== targetKey) continue;
      if (first < 0) first = i;
      last = i;
      const h = slicedDaily.high?.[i];
      const l = slicedDaily.low?.[i];
      const v = slicedDaily.volume?.[i];
      if (Number.isFinite(h) && h > hi) hi = h;
      if (Number.isFinite(l) && l < lo) lo = l;
      if (Number.isFinite(v)) vol += v;
    }
    if (first >= 0) {
      out.date.push(slicedDaily.date[last]);
      if (out.open) out.open.push(slicedDaily.open?.[first] ?? slicedDaily.close?.[first]);
      if (out.high) out.high.push(Number.isFinite(hi) ? hi : slicedDaily.close?.[last]);
      if (out.low) out.low.push(Number.isFinite(lo) ? lo : slicedDaily.close?.[last]);
      if (out.close) out.close.push(slicedDaily.close?.[last]);
      if (out.volume) out.volume.push(vol);
    }
  }
  return out.date.length > 0 ? out : null;
}

const lastPosClose = (series) => {
  if (!series || !Array.isArray(series.close)) return null;
  for (let i = series.close.length - 1; i >= 0; i--) {
    if (Number.isFinite(series.close[i]) && series.close[i] > 0) return series.close[i];
  }
  return null;
};

export function sliceDatasetAt(dataset, targetDate) {
  const targetYmd = isoToYmd(targetDate);
  const stocks = (dataset?.stocks || []).map((s) => {
    const d = sliceSeriesAt(s.d, targetDate);
    const w = sliceAggSeriesAt(s.w, d, targetDate, isoWeekKey);
    const m = sliceAggSeriesAt(s.m, d, targetDate, monthKey);
    const fgn = Array.isArray(s.fgn) && targetYmd !== null
      ? s.fgn.filter((p) => Array.isArray(p) && p[0] <= targetYmd)
      : s.fgn;
    let mc = s.mc;
    const latestC = lastPosClose(s.d);
    const atC = lastPosClose(d);
    if (Number.isFinite(mc) && mc > 0 && latestC !== null && atC !== null) mc = mc * (atC / latestC);
    const out = { ...s, mc, d, w, m };
    if (Array.isArray(fgn) && fgn.length > 0) out.fgn = fgn; else delete out.fgn;
    return out;
  });
  const vnindex = sliceSeriesAt(dataset?.market?.vnindex, targetDate);
  return {
    ...dataset,
    session: { date: targetDate, closed: true, key: targetDate },
    market: { ...dataset?.market, vnindex },
    stocks,
  };
}

// Ghi bu toi da maxDays phien da dong bi lo (sau phien dau tien cua nhat ky, khong ghi de phien da co, khong ghi phien chua dong).
export function backfillJournal(journal, { dataset, presets, loaded, universe, nowMs, maxDays = JOURNAL_BACKFILL_MAX_DAYS }) {
  if (!journal || !Array.isArray(journal.days) || journal.days.length === 0) return journal;
  const cal = dataset?.market?.vnindex?.date;
  if (!Array.isArray(cal) || cal.length === 0 || !Number.isInteger(maxDays) || maxDays <= 0) return journal;
  const sessionDate = dataset?.session?.date;
  const isClosed = dataset?.session?.closed !== false;
  const closedCal = cal.filter((s) => typeof s === 'string' && (isClosed ? s <= sessionDate : s < sessionDate));
  if (closedCal.length === 0) return journal;
  const existing = new Set(journal.days.map((d) => d.s));
  const earliest = journal.days.reduce((m, d) => (m === null || d.s < m ? d.s : m), null);
  const missing = closedCal.slice(-maxDays).filter((s) => s > earliest && !existing.has(s));
  if (missing.length === 0) return journal;

  let next = journal;
  for (const s of missing) {
    const sliced = sliceDatasetAt(dataset, s);
    const freshAt = sliced.stocks.filter((x) => x.d && !isStaleSeries(x.d, s)).length;
    next = recordSession(next, { dataset: sliced, presets, loaded, universe, fresh: freshAt, nowMs });
  }
  return next;
}

export async function readJournal(bytes, passphrase) {
  const { salt, iter, body } = splitJournal(bytes);
  return decryptJournal(await deriveKey(passphrase, salt, iter), body);
}

// Khong mo duoc (doi mat khau, file hong): doi ten file cu de giu lai va bat dau nhat ky moi. Loi doc dia thi nem ra.
export async function openJournal({ dir, passphrase, nowMs }) {
  let bytes;
  try { bytes = new Uint8Array(await readFile(join(dir, FILE))); } catch (e) {
    if (e?.code === 'ENOENT') return { journal: emptyJournal(), setAside: null };
    throw e;
  }
  try {
    return { journal: await readJournal(bytes, passphrase), setAside: null };
  } catch { /* cat rieng ben duoi */ }
  const setAside = `journal-old-${nowMs}.bin`;
  await rename(join(dir, FILE), join(dir, setAside));
  return { journal: emptyJournal(), setAside };
}

// key phai la khoa sinh tu dung salt + iter nay. Ghi qua file tam roi doi ten: loi giua chung khong lam hong ban dang co
// (pushData bo qua *.tmp).
export async function saveJournal({ dir, key, salt, iter, journal }) {
  const tmp = join(dir, `${FILE}.tmp`);
  const head = Buffer.from(journalHead(salt, iter));
  await writeFile(tmp, Buffer.concat([head, Buffer.from(await encryptJson(key, journal))]));
  await rename(tmp, join(dir, FILE));
}
