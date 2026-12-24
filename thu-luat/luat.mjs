// Thu luat giao dich tren qua khu: ham thuan, khong mang, khong ghi file. Quy uoc: README.md canh ben.
const fin = (x) => typeof x === 'number' && Number.isFinite(x);

export const NGUONG = {
  thanhKhoan: 10e9, // GTGD trung binh 20 phien tai luc co tin hieu
  khoiDong: 200, // so nen can co truoc tin hieu
  soSuat: 10,
  topRS: 10,
  nhayLoi: 0.2, // close doi hon muc nay trong mot phien = du lieu loi
};
export const CACH_BAN = [
  { id: 'lo5-20p', stop: 0.05, max: 20 },
  { id: 'lo5-40p', stop: 0.05, max: 40 },
  { id: 'lo10-40p', stop: 0.10, max: 40 },
];
export const PHI = { fee: 0.0015, tax: 0.001, slip: 0.002 };
export const nhanPhi = (k) => ({ fee: PHI.fee * k, tax: PHI.tax * k, slip: PHI.slip * k });
export const LUAT = { A: 'Vượt đỉnh', B: 'Hồi về MA20', C: 'Mạnh nhất tuần' };
const BAND = { HOSE: 0.07, HNX: 0.10 };

export const laiRong = (buy, sell, p) => (sell * (1 - p.slip) * (1 - p.fee - p.tax)) / (buy * (1 + p.slip) * (1 + p.fee)) - 1;

// Gia da dieu chinh nen buoc gia lech: noi bien them 0,5% + mot buoc gia.
function bien(ex, px) {
  const tick = ex !== 'HOSE' ? 100 : px < 10000 ? 10 : px < 50000 ? 50 : 100;
  return (BAND[ex] ?? BAND.HOSE) - 0.005 - Math.min(tick / px, 0.03);
}
export const chamTran = (ex, prev, px) => px / prev - 1 >= bien(ex, prev);
export const chamSan = (ex, prev, px) => px / prev - 1 <= -bien(ex, prev);

const sma = (a, n) => {
  const out = new Array(a.length).fill(null);
  let s = 0;
  for (let i = 0; i < a.length; i++) { s += a[i]; if (i >= n) s -= a[i - n]; if (i >= n - 1) out[i] = s / n; }
  return out;
};

// Lich = cac ngay cua VN-Index. Bo nen hong va nen ngoai lich.
export function taoLich(index) {
  const rows = index.date.map((date, i) => ({ date, o: index.open[i], c: index.close[i] })).filter((r) => fin(r.c) && r.c > 0);
  const c = rows.map((r) => r.c);
  const ma50 = sma(c, 50);
  const date = rows.map((r) => r.date);
  const tuan = date.map((d) => Math.floor((Date.parse(`${d}T00:00:00Z`) / 86400000 + 3) / 7)); // thu 2 dau tuan
  return {
    date, c, o: rows.map((r) => (fin(r.o) && r.o > 0 ? r.o : r.c)),
    at: new Map(date.map((d, i) => [d, i])),
    mo: c.map((x, i) => ma50[i] !== null && x > ma50[i]),
    cuoiTuan: tuan.map((w, i) => i + 1 < tuan.length && tuan[i + 1] !== w),
  };
}

export function chuanBi(t, ex, s, lich) {
  const k = { t, ex, d: [], o: [], h: [], l: [], c: [], v: [] };
  for (let i = 0; i < s.date.length; i++) {
    const d = lich.at.get(s.date[i]);
    const [o, h, l, c, v] = [s.open[i], s.high[i], s.low[i], s.close[i], s.volume[i]];
    if (d === undefined || ![o, h, l, c].every((x) => fin(x) && x > 0) || !fin(v) || v <= 0) continue;
    k.d.push(d); k.o.push(o); k.h.push(Math.max(o, h, l, c)); k.l.push(Math.min(o, h, l, c)); k.c.push(c); k.v.push(v);
  }
  k.ma20 = sma(k.c, 20); k.ma50 = sma(k.c, 50); k.ma200 = sma(k.c, 200);
  k.gt20 = sma(k.c.map((c, i) => c * k.v[i]), 20); k.v20 = sma(k.v, 20);
  k.at = new Map(k.d.map((d, i) => [d, i]));
  return k;
}

export const duThanhKhoan = (k, i) => i >= NGUONG.khoiDong && k.gt20[i] >= NGUONG.thanhKhoan;
export const suc120 = (k, i) => k.c[i] / k.c[i - 120] - 1;

export function tinHieuA(k, i) {
  if (!(k.c[i] > k.ma50[i]) || !(k.v[i] >= 1.5 * k.v20[i - 1])) return false;
  for (let j = i - 50; j < i; j++) if (k.h[j] >= k.c[i]) return false;
  let hi = -Infinity; let lo = Infinity;
  for (let j = i - 20; j < i; j++) { hi = Math.max(hi, k.h[j]); lo = Math.min(lo, k.l[j]); }
  return hi / lo - 1 <= 0.15;
}
export function tinHieuB(k, i) {
  if (!(k.ma50[i] > k.ma200[i] && k.ma50[i] > k.ma50[i - 20] && k.c[i] > k.ma20[i] && k.c[i] > k.h[i - 1])) return false;
  for (let j = i - 4; j <= i; j++) if (k.l[j] <= k.ma20[j]) return true;
  return false;
}

// Mua gia mo cua nen b = i + 1. Hang ve chieu T+2: som nhat ban gia dong cua b+2, tu b+3 moi ban trong phien.
// Tra null neu khong mua duoc; { loi: true } neu nen hong; exit = null neu het du lieu ma van giu.
export function moPhong(k, i, { stop, max }, cuoiLich) {
  const b = i + 1;
  if (b >= k.c.length || k.d[b] !== k.d[i] + 1) return null; // phien sau khong giao dich
  if (chamTran(k.ex, k.c[i], k.o[b])) return null;
  const buy = k.o[b];
  const nguong = buy * (1 - stop);
  const xong = (j, sell, ly) => ({ t: k.t, b, buy, dMua: k.d[b], j, sell, dBan: k.d[j], ly });
  let cho = null; // da muon ban nhung ket san
  for (let j = b; j < k.c.length; j++) {
    const prev = k.c[j - 1];
    if (Math.abs(k.c[j] / prev - 1) > NGUONG.nhayLoi) return { loi: true };
    if (j < b + 2) continue;
    const ket = chamSan(k.ex, prev, k.h[j]);
    if (cho) { if (ket) continue; return xong(j, k.o[j], cho); }
    if (j >= b + 3) {
      if (ket) { cho = 'cat-lo'; continue; }
      if (k.o[j] <= nguong) return xong(j, k.o[j], 'cat-lo');
      if (k.l[j] <= nguong) return xong(j, nguong, 'cat-lo');
    }
    const ly = k.c[j] <= nguong ? 'cat-lo' : j - b >= max ? 'het-han' : null;
    if (ly) { if (chamSan(k.ex, prev, k.c[j])) { cho = ly; continue; } return xong(j, k.c[j], ly); }
  }
  const n = k.c.length - 1;
  if (k.d[n] < cuoiLich - 10 && n > b) return xong(n, k.c[n], 'ngung');
  return { t: k.t, b, buy, dMua: k.d[b], j: null, sell: null, dBan: null, ly: 'dang-giu' };
}

// Tin hieu theo ngay lich: Map<d, [{k, i, rs}]>, manh nhat truoc.
export function timTinHieu(ma, lich, luat) {
  const out = new Map();
  const them = (d, x) => { if (!out.has(d)) out.set(d, []); out.get(d).push(x); };
  for (const k of ma) {
    for (let i = NGUONG.khoiDong; i < k.c.length; i++) {
      const d = k.d[i];
      if (!lich.mo[d] || !duThanhKhoan(k, i)) continue;
      if (luat === 'A' ? !tinHieuA(k, i) : luat === 'B' ? !tinHieuB(k, i) : !(lich.cuoiTuan[d] && k.c[i] > k.ma50[i])) continue;
      them(d, { k, i, rs: suc120(k, i) });
    }
  }
  for (const [d, xs] of out) {
    xs.sort((a, b) => b.rs - a.rs || (a.k.t < b.k.t ? -1 : 1));
    if (luat === 'C') out.set(d, xs.slice(0, NGUONG.topRS));
  }
  return out;
}

// Doi chung: moi ma du thanh khoan, mua cung ngay, ban cung cach -> trung binh theo ngay tin hieu.
export function doiChung(ma, lich, ban) {
  const cuoi = lich.date.length - 1;
  const tong = new Map();
  for (const k of ma) {
    for (let i = NGUONG.khoiDong; i < k.c.length; i++) {
      if (!lich.mo[k.d[i]] || !duThanhKhoan(k, i)) continue;
      const r = moPhong(k, i, ban, cuoi);
      if (!r || r.loi || r.sell === null) continue;
      const g = tong.get(k.d[i]) ?? { n: 0, s: 0 };
      g.n++; g.s += laiRong(r.buy, r.sell, PHI); tong.set(k.d[i], g);
    }
  }
  return new Map([...tong].map(([d, g]) => [d, g.s / g.n]));
}

// Cac lenh cho thong ke: mot ma khong mo lenh moi khi lenh cu chua dong; bo tin hieu qua sat cuoi du lieu
// (neu khong se chi con lai lenh cat lo som).
export function cacLenh(tin, lich, ban, dc) {
  const cuoi = lich.date.length - 1;
  const ban_ = new Map(); // ma -> ngay ban lenh gan nhat
  const lenh = []; let loi = 0; let khongMua = 0;
  for (const d of [...tin.keys()].sort((a, b) => a - b)) {
    if (d + 1 + ban.max + 5 > cuoi) continue;
    for (const { k, i } of tin.get(d)) {
      if ((ban_.get(k.t) ?? -1) >= d) continue;
      const r = moPhong(k, i, ban, cuoi);
      if (!r) { khongMua++; continue; }
      if (r.loi) { loi++; continue; }
      if (r.sell === null) { ban_.set(k.t, Infinity); continue; }
      ban_.set(k.t, r.dBan);
      const net = laiRong(r.buy, r.sell, PHI);
      lenh.push({
        ...r, d, net, net0: r.sell / r.buy - 1, net2: laiRong(r.buy, r.sell, nhanPhi(2)),
        hon: net - (lich.c[r.dBan] / lich.o[r.dMua] - 1),
        honDC: dc.has(d) ? net - dc.get(d) : null,
        thang: lich.date[r.dMua].slice(0, 7), nam: lich.date[r.dMua].slice(0, 4), giu: r.dBan - r.dMua,
      });
    }
  }
  return { lenh, loi, khongMua };
}

const tb = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : null);

// t-stat cua trung binh, sai so gom theo thang (lenh cung thang khong doc lap).
export function tTheoThang(xs) {
  const m = tb(xs.map((x) => x.v)); const g = new Map();
  for (const x of xs) g.set(x.thang, (g.get(x.thang) ?? 0) + x.v - m);
  if (g.size < 3) return null;
  const se = Math.sqrt([...g.values()].reduce((s, e) => s + e * e, 0) * (g.size / (g.size - 1))) / xs.length;
  return se > 0 ? m / se : null;
}

export function thongKe(lenh) {
  const net = lenh.map((x) => x.net);
  const thang = net.filter((x) => x > 0); const thua = net.filter((x) => x <= 0);
  const coDC = lenh.filter((x) => x.honDC !== null);
  return {
    n: lenh.length, tyLeThang: lenh.length ? thang.length / lenh.length : null,
    lai: tb(thang), lo: tb(thua), tb: tb(net), tb0: tb(lenh.map((x) => x.net0)), tb2: tb(lenh.map((x) => x.net2)),
    xauNhat: net.length ? net.reduce((a, b) => Math.min(a, b)) : null,
    qua5: lenh.length ? net.filter((x) => x < -0.05).length / lenh.length : null,
    qua8: lenh.length ? net.filter((x) => x < -0.08).length / lenh.length : null,
    giu: tb(lenh.map((x) => x.giu)), honIndex: tb(lenh.map((x) => x.hon)),
    honDC: tb(coDC.map((x) => x.honDC)), t: coDC.length ? tTheoThang(coDC.map((x) => ({ v: x.honDC, thang: x.thang }))) : null,
  };
}

// Danh muc 10 suat bang nhau. Suat ban trong ngay d chi dung lai tu ngay d+1. Tien mat khong sinh lai.
export function danhMuc(tin, lich, ban, phi, tu) {
  const cuoi = lich.date.length - 1;
  let tien = 1; let giu = []; let von = 1; let soMua = 0;
  const duong = new Array(lich.date.length).fill(null);
  duong[tu] = 1;
  for (let d = tu + 1; d <= cuoi; d++) {
    for (const { k, i } of tin.get(d - 1) ?? []) {
      if (giu.length >= NGUONG.soSuat) break;
      if (giu.some((g) => g.k === k)) continue;
      const r = moPhong(k, i, ban, cuoi);
      if (!r || r.loi) continue;
      const chi = Math.min(tien, von / NGUONG.soSuat);
      if (chi < 1e-9) break;
      tien -= chi; soMua++;
      giu.push({ k, r, sl: chi / (r.buy * (1 + phi.slip) * (1 + phi.fee)), gia: r.buy });
    }
    const con = [];
    for (const g of giu) {
      if (g.r.dBan === d) { tien += g.sl * g.r.sell * (1 - phi.slip) * (1 - phi.fee - phi.tax); continue; }
      const j = g.k.at.get(d); if (j !== undefined) g.gia = g.k.c[j];
      con.push(g);
    }
    giu = con;
    von = tien + giu.reduce((s, g) => s + g.sl * g.gia, 0);
    duong[d] = von;
  }
  return { duong, soMua };
}

export function doDuong(duong, lich, a, b) {
  const nam = (Date.parse(lich.date[b]) - Date.parse(lich.date[a])) / (365.25 * 86400000);
  let dinh = -Infinity; let sut = 0;
  for (let d = a; d <= b; d++) { dinh = Math.max(dinh, duong[d]); sut = Math.min(sut, duong[d] / dinh - 1); }
  return { cagr: (duong[b] / duong[a]) ** (1 / nam) - 1, sut };
}

// Tieu chi dat, chot truoc khi co so lieu (README).
export function dat(x) {
  const loi = [];
  for (const g of ['truoc', 'sau']) if (!(x[g].dm.cagr >= x[g].idx.cagr + 0.03)) loi.push(`lãi danh mục giai đoạn ${g} không hơn VN-Index 3 điểm`);
  if (!(x.tk.honDC > 0 && x.tk.t >= 2)) loi.push('không hơn mua ngẫu nhiên một cách rõ rệt');
  if (!(x.dm.sut >= x.idx.sut)) loi.push('sụt sâu hơn VN-Index');
  if (!(x.tk.n >= 100)) loi.push('chưa đủ 100 lệnh');
  if (!(x.tk.tb2 > 0)) loi.push('lỗ khi phí gấp đôi');
  return loi;
}

export function chayHet(ma, lich, moc = '2025-01-01') {
  const cuoi = lich.date.length - 1;
  const tu = Math.min(NGUONG.khoiDong, cuoi);
  const giua = lich.date.findIndex((d) => d >= moc) - 1;
  if (giua <= tu || giua >= cuoi - 60) throw Object.assign(new Error('thieu lich su'), { code: 'short_history' });
  const doIdx = (a, b) => doDuong(lich.c, lich, a, b);
  const kq = [];
  const tin = Object.fromEntries(Object.keys(LUAT).map((l) => [l, timTinHieu(ma, lich, l)]));
  for (const ban of CACH_BAN) {
    const dc = doiChung(ma, lich, ban);
    for (const luat of Object.keys(LUAT)) {
      const { lenh, loi, khongMua } = cacLenh(tin[luat], lich, ban, dc);
      const p = danhMuc(tin[luat], lich, ban, PHI, tu);
      const p2 = danhMuc(tin[luat], lich, ban, nhanPhi(2), tu);
      const x = {
        luat, ban: ban.id, loi, khongMua, soMua: p.soMua, tk: thongKe(lenh),
        dm: doDuong(p.duong, lich, tu, cuoi), dm2: doDuong(p2.duong, lich, tu, cuoi), idx: doIdx(tu, cuoi),
        truoc: { dm: doDuong(p.duong, lich, tu, giua), idx: doIdx(tu, giua), tk: thongKe(lenh.filter((r) => r.dMua <= giua)) },
        sau: { dm: doDuong(p.duong, lich, giua, cuoi), idx: doIdx(giua, cuoi), tk: thongKe(lenh.filter((r) => r.dMua > giua)) },
        nam: Object.fromEntries([...new Set(lenh.map((r) => r.nam))].sort().map((n) => [n, thongKe(lenh.filter((r) => r.nam === n))])),
      };
      x.truot = dat(x);
      kq.push(x);
    }
  }
  return { tu: lich.date[tu], den: lich.date[cuoi], kq };
}

const pc = (x) => (x === null || !Number.isFinite(x) ? '–' : `${(x * 100).toFixed(1)}%`);
export function inKetQua({ tu, den, kq }) {
  const ra = [`Từ ${tu} đến ${den}. VN-Index: ${pc(kq[0].idx.cagr)}/năm, sụt sâu nhất ${pc(kq[0].idx.sut)}`];
  for (const x of kq) {
    const s = x.tk;
    ra.push('', `[${x.luat}] ${LUAT[x.luat]} · ${x.ban}: ${x.truot.length ? `KHÔNG ĐẠT (${x.truot.join('; ')})` : 'ĐẠT'}`,
      `  lệnh ${s.n} · thắng ${pc(s.tyLeThang)} · lãi TB ${pc(s.lai)} · lỗ TB ${pc(s.lo)} · TB ${pc(s.tb)} (không phí ${pc(s.tb0)}, phí x2 ${pc(s.tb2)}) · giữ ${s.giu?.toFixed(0) ?? '–'} phiên`,
      `  lỗ quá 5%: ${pc(s.qua5)} · quá 8%: ${pc(s.qua8)} · tệ nhất ${pc(s.xauNhat)} · hơn VN-Index ${pc(s.honIndex)} · hơn mua ngẫu nhiên ${pc(s.honDC)} (t=${s.t?.toFixed(1) ?? '–'})`,
      `  danh mục ${pc(x.dm.cagr)}/năm (phí x2 ${pc(x.dm2.cagr)}), sụt ${pc(x.dm.sut)}, mua ${x.soMua} · đến 2024 ${pc(x.truoc.dm.cagr)} so với ${pc(x.truoc.idx.cagr)} · từ 2025 ${pc(x.sau.dm.cagr)} so với ${pc(x.sau.idx.cagr)}`,
      `  theo năm: ${Object.entries(x.nam).map(([n, v]) => `${n}: ${v.n} lệnh, TB ${pc(v.tb)}, hơn ngẫu nhiên ${pc(v.honDC)}`).join(' | ')}`,
      `  bỏ vì dữ liệu lỗi ${x.loi} · không mua được ${x.khongMua}`);
  }
  return ra.join('\n');
}
