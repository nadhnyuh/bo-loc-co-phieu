// Nhat ky tin hieu: moi phien da dong, ghi ma nao lot bo loc nao de vai thang sau doi chieu voi gia that.
// Chi GHI: khong cham diem, khong hien len trang, khong them tin Telegram. File rieng journal.bin (ma hoa nhu goi du lieu);
// trang khong tai file nay. Day la du lieu DUY NHAT khong quet lai duoc, nen khong bao gio ghi de file khong mo duoc.
//
// { v: 1,
//   sets: { <khoa>: { id, name, group, base, conditions } },   khoa = ma bam cua pham vi + dieu kien, sua dieu kien la ra khoa moi
//   days: [{ s: 'YYYY-MM-DD', at, n: [tai duoc, tong so ma], vni,
//            hits: { <khoa>: { t: 'AAA BBB', x: so ma bi bo vi thieu du lieu } },
//            groups: { <khoa nhom>: 'AAA BBB CCC' },            nhom doi chung: moi ma cung san + du thanh khoan
//            px: { AAA: gia dong cua },                          gia CHUA dieu chinh ve sau; ma khong giao dich phien do thi khong co
//            pe: { v, n } }] }                                   P/E thi truong (market.js) va so ma da tinh; khong tinh duoc thi khong co
import { createHash } from 'node:crypto';
import { readFile, writeFile, rename } from 'node:fs/promises';
import { join } from 'node:path';
import { deriveKey, encryptJson, decryptJson } from '../src/shared/crypto.js';
import { normBase, normalizeCondition } from '../src/screener/model.js';
import { screen } from '../src/screener/evaluate.js';
import { marketPe } from '../src/dash/market.js';

const FILE = 'journal.bin';
export const emptyJournal = () => ({ v: 1, sets: {}, days: [] });

const isObj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const valid = (j) => isObj(j) && j.v === 1 && isObj(j.sets) && Array.isArray(j.days);

const sorted = (x) => {
  if (Array.isArray(x)) return x.map(sorted);
  return isObj(x) ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, sorted(x[k])])) : x;
};
const digest = (x) => createHash('sha256').update(JSON.stringify(sorted(x))).digest('hex').slice(0, 12);

// Ten, id va dieu kien dang tat khong anh huong ket qua loc nen khong vao khoa.
const essence = (preset) => ({
  base: normBase(preset.base),
  conditions: preset.conditions.filter((c) => c.on).map((c) => { const { id, on, ...rest } = normalizeCondition(c); return rest; }),
});
export const presetKey = (preset) => digest(essence(preset));

// Tra nhat ky moi (khong sua dau vao). Phien da ghi thi giu ban dau tien, tru khi lan nay tai duoc nhieu ma hon.
export function recordSession(journal, { dataset, presets, loaded, universe, nowMs }) {
  const s = dataset.session.date;
  const old = journal.days.find((d) => d.s === s);
  if (old && !(loaded > old.n[0])) return journal;

  const sets = { ...journal.sets };
  const hits = {};
  const groups = {};
  const list = (rows) => rows.map((r) => r.t).sort();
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
  const day = { s, at: nowMs, n: [loaded, universe], vni: closeOn(dataset.market?.vnindex), hits, groups, px };
  const pe = marketPe(dataset.stocks);
  if (pe.v !== null) day.pe = { v: pe.v, n: pe.n };
  const days = [...journal.days.filter((d) => d !== old), day].sort((a, b) => (a.s < b.s ? -1 : 1));
  return { v: 1, sets, days };
}

// File = mot dong JSON { v, salt, iter } + '\n' + phan ma hoa. Salt phai di cung file: doi mat khau goi la manifest.json
// (noi giu salt cua goi) bi thay, neu khong co salt rieng thi mat khau cu cung khong mo lai duoc nhat ky cu.
const MAX_ITER = 5_000_000; // chan so vong vo ly khi file hong
export async function readJournal(bytes, passphrase) {
  const nl = bytes.indexOf(10);
  if (nl < 0 || nl > 200) throw new Error('bad_journal');
  const { salt, iter } = JSON.parse(new TextDecoder().decode(bytes.subarray(0, nl)));
  if (typeof salt !== 'string' || !Number.isInteger(iter) || iter < 1 || iter > MAX_ITER) throw new Error('bad_journal');
  const journal = await decryptJson(await deriveKey(passphrase, salt, iter), bytes.slice(nl + 1));
  if (!valid(journal)) throw new Error('bad_journal');
  return journal;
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
  const head = Buffer.from(`${JSON.stringify({ v: 1, salt, iter })}\n`);
  await writeFile(tmp, Buffer.concat([head, Buffer.from(await encryptJson(key, journal))]));
  await rename(tmp, join(dir, FILE));
}
