// Tai nen ngay va chay thu luat MOT LAN tren GitHub Actions. Nhat ky cong khai: chi in so dem, ma loi va ket qua gop
// (khong ma co phieu, khong gia, khong file). Thu tu dung ma gia han giong scanner/run.mjs.
import fs from 'node:fs/promises';
import { createHash } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { renew } from '../scanner/auth.mjs';
import { createMcp, createTcbsClient } from '../scanner/tcbs.mjs';
import { TOKEN_FILE } from '../scanner/token-store.mjs';
import { readDataBranch, pushData } from '../scanner/gitdata.mjs';
import { runQueue } from '../src/data/queue.js';
import { ictToday } from '../src/data/session.js';
import { taoLich, chuanBi, chayHet, inKetQua } from './luat.mjs';

const PAGE = 250;
const DAY_MS = 86400000;
const KEYS = ['date', 'open', 'high', 'low', 'close', 'volume'];
const SECRET_KEYS = ['TCBS_CLIENT_ID', 'TCBS_CLIENT_SECRET', 'TCBS_REFRESH_TOKEN', 'TOKEN_KEY'];
const hash = (s) => createHash('sha256').update(s).digest('hex');
const dayBefore = (iso) => new Date(Date.parse(`${iso}T00:00:00Z`) - DAY_MS).toISOString().slice(0, 10);
const maLoi = (e) => (typeof e?.code === 'string' && /^[a-z_]{1,40}$/.test(e.code) ? e.code : 'error');

// Lat trang lui ve truoc, gop theo ngay (trang moi hon thang), tang dan.
export async function taiNen(client, t, to, max, type = 'stock') {
  const byDate = new Map();
  for (let n = 0; n < max; n += PAGE) {
    let p;
    try { p = await client.candles(t, 'D', to, PAGE, type); } catch (e) {
      if (e?.code === 'empty' && n > 0) break;
      throw e;
    }
    p.date.forEach((d, i) => { if (!byDate.has(d)) byDate.set(d, KEYS.map((k) => p[k][i])); });
    if (p.date.length < PAGE) break;
    to = dayBefore(p.date[0]);
  }
  const rows = [...byDate.values()].sort((a, b) => (a[0] < b[0] ? -1 : 1));
  return Object.fromEntries(KEYS.map((k, j) => [k, rows.map((r) => r[j])]));
}

export async function thu({ client, log, nowMs = Date.now(), max = 1500, budgetMs = 150 * 60000, concurrency = 4, sleep }) {
  const to = dayBefore(ictToday(nowMs)); // bo nen hom nay (co the chua chot)
  const lich = taoLich(await taiNen(client, 'VNINDEX', to, max, 'index'));
  const san = new Map();
  for (const ex of ['HOSE', 'HNX']) for (const r of await client.snapshot(ex)) if (/^[A-Z0-9]{3}$/.test(r.t ?? '')) san.set(r.t, ex);
  // Xao co dinh: neu het gio thi phan da tai van la mau ngau nhien.
  let con = [...san.keys()].sort((a, b) => (hash(a) < hash(b) ? -1 : 1));
  const tong = con.length;
  log(`lịch ${lich.date.length} phiên, ${tong} mã`);
  const ma = [];
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), budgetMs);
  try {
    for (let lan = 0; lan < 2 && con.length && !ctl.signal.aborted; lan++) {
      const q = await runQueue(con, async (t) => { ma.push(chuanBi(t, san.get(t), await taiNen(client, t, to, max), lich)); }, { concurrency, signal: ctl.signal, ...(sleep ? { sleep } : {}) });
      const dem = {};
      for (const f of q.failed) { const c = maLoi(f); dem[c] = (dem[c] ?? 0) + 1; }
      log(`lượt ${lan + 1}: tải ${ma.length}/${tong}, lỗi ${JSON.stringify(dem)}${q.fatal ? `, dừng: ${maLoi(q.fatal)}` : ''}`);
      if (q.fatal) break;
      con = q.failed.filter((f) => f.code !== 'empty').map((f) => f.item);
    }
  } finally { clearTimeout(timer); }
  if (ma.length < 0.9 * tong) log(`::warning::Chỉ tải được ${ma.length}/${tong} mã: kết quả chỉ để tham khảo`);
  ma.sort((a, b) => (a.t < b.t ? -1 : 1)); // ket qua khong phu thuoc thu tu tai
  const kq = chayHet(ma, lich);
  log(inKetQua(kq));
  return kq;
}

export async function main({ env = process.env, log = console.log, fetchImpl = fetch, repoDir = process.cwd(), thuImpl = thu } = {}) {
  for (const k of SECRET_KEYS) for (const line of String(env[k] ?? '').split(/\r?\n/)) if (line.trim()) log(`::add-mask::${line}`);
  const tmpDir = await fs.mkdtemp(path.join(env.RUNNER_TEMP || os.tmpdir(), 'thu-luat-'));
  const dataDir = path.join(tmpDir, 'data');
  const tokenFile = path.join(dataDir, TOKEN_FILE);
  const bam = async () => { try { return hash(await fs.readFile(tokenFile)); } catch { return null; } };
  const day = async () => {
    for (let i = 0; i < 2; i++) {
      try { await pushData({ repoDir, srcDir: dataDir, message: 'Cap nhat ma gia han TCBS (da ma hoa)' }); return true; } catch { /* thu lai */ }
    }
    log('::error::token_push_failed'); return false;
  };
  try {
    await fs.mkdir(dataDir, { recursive: true });
    let co = false;
    try { co = await readDataBranch({ repoDir, dest: dataDir }); } catch { /* dung ben duoi */ }
    const truoc = await bam();
    if (!co || !truoc) { log('::error::data_branch_read_failed'); return 1; } // dung TRUOC khi dung ma
    let r;
    try { r = await renew({ env, tokenFile, fetchImpl, tmpDir }); } catch (e) {
      log(`::error::${maLoi(e)}`);
      if ((await bam()) !== truoc) await day();
      return 1;
    }
    // Day ma moi len NGAY; hong thi van chay tiep va thu lai sau cung (dung luon la mat ma moi).
    const daDay = await day();
    const accessToken = (await fs.readFile(r.accessPath, 'utf8')).trim();
    log(`::add-mask::${accessToken}`);
    let ma = 0;
    try { await thuImpl({ client: createTcbsClient(createMcp({ accessToken, fetchImpl })), log }); } catch (e) { log(`::error::${maLoi(e)}`); ma = 1; }
    return daDay || (await day()) ? ma : 1;
  } catch (e) { log(`::error::${maLoi(e)}`); return 1; } finally { await fs.rm(tmpDir, { recursive: true, force: true }); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = await main();
