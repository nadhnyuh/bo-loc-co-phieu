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
