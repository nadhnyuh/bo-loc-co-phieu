// Du lieu bia, khong phai so lieu TCBS.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  taoLich, chuanBi, moPhong, timTinHieu, danhMuc, chayHet, inKetQua, laiRong, tTheoThang, dat, tinHieuA, tinHieuB, PHI, CACH_BAN, LUAT,
} from '../../thu-luat/luat.mjs';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { taiNen, thu, main } from '../../thu-luat/chay.mjs';
import { load, save, fingerprint, TOKEN_FILE } from '../../scanner/token-store.mjs';

const ngay = (n, tu = '2021-01-04') => {
  const out = []; let t = Date.parse(`${tu}T00:00:00Z`);
  while (out.length < n) { const w = new Date(t).getUTCDay(); if (w && w < 6) out.push(new Date(t).toISOString().slice(0, 10)); t += 86400000; }
  return out;
};
const chuoi = (date, bars) => ({
  date, open: bars.map((b) => b[0]), high: bars.map((b) => b[1]), low: bars.map((b) => b[2]), close: bars.map((b) => b[3]), volume: bars.map((b) => b[4] ?? 1e6),
});
const phang = (n, p = 100000) => Array.from({ length: n }, () => [p, p, p, p]);
const STOP5 = { stop: 0.05, max: 20 };
// 5 nen phang, tin hieu o nen 4, mua o nen 5; `sau` la cac nen tu nen 5.
function dung(sau, ex = 'HOSE') {
  const bars = [...phang(5), ...sau]; const date = ngay(bars.length);
  const lich = taoLich(chuoi(date, phang(bars.length)));
  return moPhong(chuanBi('AAA', ex, chuoi(date, bars), lich), 4, STOP5, bars.length - 1);
}
const P = [100000, 100000, 100000, 100000];

test('T+1 thung muc cat lo van chua ban duoc; ban gia dong cua T+2', () => {
  const r = dung([P, [97000, 97000, 93500, 94000], [94000, 94000, 91000, 92000], P]);
  assert.equal(r.j, 7); assert.equal(r.sell, 92000); assert.equal(r.ly, 'cat-lo');
});
test('T+2 thung trong phien nhung dong cua tren muc: giu', () => {
  const r = dung([P, P, [97000, 97000, 94000, 96000], [96000, 97000, 94500, 96000], P]);
  assert.equal(r.j, 8); assert.equal(r.sell, 95000);
});
test('tu T+3 mo cua duoi muc cat lo thi khop gia mo', () => {
  const r = dung([P, P, [97000, 97000, 96000, 96000], [93000, 94000, 92000, 93500], P]);
  assert.equal(r.sell, 93000);
});
test('nam san khong ban duoc, cho phien mo khoa', () => {
  const san = (p) => [p, p, p, p];
  const r = dung([P, P, P, san(93000), san(86500), [84000, 86000, 83000, 85000], P]);
  assert.equal(r.j, 10); assert.equal(r.sell, 84000);
});
test('T+2 dong cua o gia san thi khong tinh la ban duoc o gia do', () => {
  const r = dung([P, P, [99000, 99000, 93000, 93000], [90000, 91000, 89000, 90500], P]);
  assert.equal(r.sell, 90000);
});
test('mo cua gia tran hoac phien sau khong giao dich: khong mua', () => {
  assert.equal(dung([[107000, 107000, 107000, 107000], P, P, P]), null);
  const date = ngay(12); const lich = taoLich(chuoi(date, phang(12)));
  const s = chuoi(date.filter((_, i) => i !== 5), phang(11));
  assert.equal(moPhong(chuanBi('AAA', 'HOSE', s, lich), 4, STOP5, 11), null);
});
test('het han giu thi ban gia dong cua; gia nhay qua 20% la du lieu loi; chua dong thi sell null', () => {
  const r = dung([...phang(20), [100000, 103000, 100000, 102000], P, P]);
  assert.equal(r.j - r.b, 20); assert.equal(r.sell, 102000); assert.equal(r.ly, 'het-han');
  assert.equal(dung([P, P, P, [50000, 50000, 50000, 50000], P]).loi, true);
  assert.equal(dung([P, P, P, P]).sell, null);
});
test('phi: mua va ban cung gia thi lo khoang 0,8%', () => {
  const x = laiRong(100, 100, PHI);
  assert.ok(x < -0.0075 && x > -0.0085);
  assert.equal(laiRong(100, 110, { fee: 0, tax: 0, slip: 0 }).toFixed(6), '0.100000');
});
test('t theo thang: lenh nhan ban trong cung thang khong lam t tang gia tao', () => {
  const goc = [0.02, -0.01, 0.03, 0.01, -0.02, 0.02].map((v, i) => ({ v, thang: `m${i}` }));
  const nhan = goc.flatMap((x) => Array.from({ length: 50 }, () => x));
  assert.ok(Math.abs(tTheoThang(goc) - tTheoThang(nhan)) < 1e-9);
});

// Thi truong bia: di ngau nhien, co hat giong.
function rng(seed) { let a = seed; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function thiTruong(soMa, n, seed = 7) {
  const r = rng(seed); const date = ngay(n);
  const di = (p, vol) => Array.from({ length: n }, () => {
    const o = p * (1 + (r() - 0.5) * vol * 0.4); const c = o * (1 + (r() - 0.499) * vol);
    p = c; return [o, Math.max(o, c) * (1 + r() * vol * 0.2), Math.min(o, c) * (1 - r() * vol * 0.2), c, 5e5 * (1 + 3 * r() ** 4)];
  });
  const idx = chuoi(date, di(1000, 0.015));
  const ma = Array.from({ length: soMa }, (_, i) => [`${String.fromCharCode(65 + Math.floor(i / 26))}${String.fromCharCode(65 + (i % 26))}A`, chuoi(date, di(60000, 0.05))]);
  return { idx, ma };
}
const cat = (s, n) => Object.fromEntries(Object.entries(s).map(([k, v]) => [k, v.slice(0, n)]));

test('khong nhin truoc: cat bo tuong lai thi tin hieu cu giu nguyen', () => {
  const { idx, ma } = thiTruong(40, 600);
  const chay = (n) => {
    const lich = taoLich(cat(idx, n)); const ds = ma.map(([t, s]) => chuanBi(t, 'HOSE', cat(s, n), lich));
    return Object.keys(LUAT).map((l) => [...timTinHieu(ds, lich, l)].filter(([d]) => d < 499).sort((a, b) => a[0] - b[0]).map(([d, xs]) => `${d}:${xs.map((x) => x.k.t)}`));
  };
  const day = chay(600);
  assert.deepEqual(day, chay(500));
  assert.ok(day.every((x) => x.length > 0), 'moi luat deu co tin hieu de so');
});

test('luat A va B: mau dung thi co tin hieu, sai mot dieu kien thi khong', () => {
  const n = 260; const date = ngay(n); const lich = taoLich(chuoi(date, phang(n)));
  const nen = phang(n).map((b) => [b[0], b[0] * 1.01, b[0] * 0.99, b[0], 1e6]);
  nen[n - 1] = [100000, 104000, 100000, 103000, 2e6];
  const A = (b) => tinHieuA(chuanBi('AAA', 'HOSE', chuoi(date, b), lich), n - 1);
  assert.equal(A(nen), true);
  assert.equal(A(nen.with(n - 1, [100000, 104000, 100000, 103000, 1.4e6])), false);
  assert.equal(A(nen.with(n - 45, [100000, 103500, 99000, 100000, 1e6])), false);
  assert.equal(A(nen.with(n - 10, [100000, 101000, 85000, 100000, 1e6])), false);
  const len = Array.from({ length: n }, (_, i) => { const p = 50000 + i * 200; return [p, p + 100, p - 100, p, 1e6]; });
  const B = (b) => tinHieuB(chuanBi('AAA', 'HOSE', chuoi(date, b), lich), n - 1);
  assert.equal(B(len), false); // chua cham MA20
  const p = len[n - 3][3];
  assert.equal(B(len.with(n - 3, [p, p + 100, p - 5000, p - 500, 1e6])), true);
});

test('danh muc: toi da 10 suat, khong mua trung ma, tien khong am, khop phep tinh tay', () => {
  const n = 40; const date = ngay(n); const lich = taoLich(chuoi(date, phang(n)));
  const ds = Array.from({ length: 12 }, (_, i) => chuanBi(`A${String.fromCharCode(65 + i)}A`, 'HOSE', chuoi(date, phang(n).map((b, j) => (j >= 10 ? b.map((x) => x * 1.05) : b))), lich));
  const tin = new Map([[4, ds.map((k) => ({ k, i: 4, rs: 0 }))], [5, ds.slice(0, 3).map((k) => ({ k, i: 5, rs: 0 }))]]);
  const khong = { fee: 0, tax: 0, slip: 0 };
  const r = danhMuc(tin, lich, STOP5, khong, 2);
  assert.equal(r.soMua, 10);
  assert.ok(Math.abs(r.duong.at(-1) - 1.05) < 1e-9);
  assert.ok(Math.abs(danhMuc(tin, lich, STOP5, PHI, 2).duong.at(-1) - (1 + laiRong(100000, 105000, PHI))) < 1e-9);
});

test('thi truong ngau nhien: khong luat nao tu nhien hon doi chung ro ret', () => {
  let vuot = 0; let tong = 0;
  for (const seed of [1, 2, 3]) {
    const { idx, ma } = thiTruong(60, 1500, seed); const lich = taoLich(idx);
    const { kq } = chayHet(ma.map(([t, s]) => chuanBi(t, 'HOSE', s, lich)), lich, '2025-01-01');
    assert.equal(kq.length, CACH_BAN.length * 3);
    for (const x of kq) { tong++; if (Math.abs(x.tk.t) > 3) vuot++; assert.ok(Math.abs(x.tk.honDC) < 0.015, `${x.luat} ${x.ban} ${x.tk.honDC}`); }
  }
  assert.ok(vuot <= tong * 0.1, `${vuot}/${tong}`);
});

test('tieu chi dat: hong mot dieu la khong dat', () => {
  const g = { dm: { cagr: 0.2 }, idx: { cagr: 0.1 } };
  const x = { truoc: g, sau: g, dm: { sut: -0.2 }, idx: { sut: -0.3 }, tk: { honDC: 0.01, t: 2.5, n: 150, tb2: 0.01 } };
  assert.deepEqual(dat(x), []);
  assert.equal(dat({ ...x, sau: { dm: { cagr: 0.12 }, idx: { cagr: 0.1 } } }).length, 1);
  assert.equal(dat({ ...x, tk: { ...x.tk, t: 1.9 } }).length, 1);
  assert.equal(dat({ ...x, tk: { ...x.tk, t: null, n: 99 } }).length, 2);
});

test('chay tron voi may chu gia: lat trang, nhat ky khong lo ma co phieu', async () => {
  const { idx, ma } = thiTruong(30, 1500, 5); const kho = new Map([...ma, ['VNINDEX', idx]]);
  let goi = 0;
  const client = {
    async snapshot(ex) { return ma.filter((_, i) => (i % 2 === 0) === (ex === 'HOSE')).map(([t]) => ({ t, ex })).concat({ t: 'CW123456', ex }); },
    async candles(t, res, to, n) {
      goi++; const s = kho.get(t); const e = s.date.filter((d) => d <= to).length;
      if (!e) throw Object.assign(new Error('x'), { code: 'empty' });
      return Object.fromEntries(Object.entries(s).map(([k, v]) => [k, v.slice(Math.max(0, e - n), e)]));
    },
  };
  const s = await taiNen(client, 'AAA', '2030-01-01', 1500);
  assert.deepEqual(s, kho.get('AAA'));
  goi = 0; const nk = [];
  const kq = await thu({ client, log: (x) => nk.push(x), nowMs: Date.parse('2026-12-24T12:00:00Z'), sleep: async () => {} });
  assert.equal(goi, 31 * 6);
  const chu = nk.join('\n');
  assert.match(chu, /30 mã/); assert.match(chu, /tải 30\/30/); assert.ok(inKetQua(kq).length > 500);
  for (const [t] of ma) assert.ok(!new RegExp(`\\b${t}\\b`).test(chu), t);
});

test('ma dang nhap: ma moi len nhanh data truoc khi thu, file khac giu nguyen; doc nhanh loi thi khong dung ma', async () => {
  const goc = fs.mkdtempSync(path.join(os.tmpdir(), 'tl-'));
  const git = (cwd, ...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t.invalid', ...a], { cwd, stdio: 'pipe' }).toString().trim();
  try {
    const bare = path.join(goc, 'xa'); const nha = path.join(goc, 'nha');
    git(goc, 'init', '-q', '--bare', bare); git(goc, 'init', '-q', nha); git(nha, 'remote', 'add', 'origin', bare);
    const env = { TCBS_CLIENT_ID: 'id-gia', TCBS_CLIENT_SECRET: 'bi-mat-gia', TCBS_REFRESH_TOKEN: 'hat-gia', TOKEN_KEY: 'khoa-gia-0123456789', RUNNER_TEMP: goc };
    let goi = 0; const nk = [];
    const fetchImpl = async () => { goi++; return new Response(JSON.stringify({ access_token: 'vao-gia', refresh_token: 'moi-gia' }), { status: 200 }); };
    const chay = (thuImpl) => main({ env, log: (x) => nk.push(x), fetchImpl, repoDir: nha, thuImpl });
    assert.equal(await chay(async () => assert.fail('khong duoc chay')), 1); // chua co nhanh data
    assert.equal(goi, 0);

    git(nha, 'checkout', '-q', '--orphan', 'data');
    fs.mkdirSync(path.join(nha, 'state')); fs.writeFileSync(path.join(nha, 'daily.bin'), 'goi-cu');
    save(path.join(nha, TOKEN_FILE), { rt: 'cu-gia', seed: fingerprint('hat-gia') }, env.TOKEN_KEY);
    git(nha, 'add', '-A'); git(nha, 'commit', '-qm', 'x'); git(nha, 'push', '-q', 'origin', 'data');
    const doc = () => { const d = fs.mkdtempSync(path.join(goc, 'd-')); git(goc, 'clone', '-q', '-b', 'data', bare, d); return d; };
    let luc = null;
    assert.equal(await chay(async ({ client }) => { luc = load(path.join(doc(), TOKEN_FILE), env.TOKEN_KEY).rt; assert.equal(typeof client.candles, 'function'); throw Object.assign(new Error('x'), { code: 'short_history' }); }), 1);
    assert.equal(luc, 'moi-gia'); assert.equal(goi, 1);
    assert.equal(fs.readFileSync(path.join(doc(), 'daily.bin'), 'utf8'), 'goi-cu');
    assert.ok(nk.includes('::error::short_history'));
    assert.ok(!nk.some((x) => !x.startsWith('::add-mask::') && /gia/.test(x)));
    assert.equal(await chay(async () => {}), 0);
  } finally { fs.rmSync(goc, { recursive: true, force: true }); }
});
