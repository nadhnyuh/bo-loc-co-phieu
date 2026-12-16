// Theo doi tin hieu thuc te va thong ke hieu qua (spec 12.3, 12.4). Ham thuan: khong mang, khong fs.
// Tep signals.bin: { v:1, list:[{s,p,t,c, ...ket qua}], overlap:{[bo]:n}, kinds:{[bo]:'trade'|'invest'} }.
//   trade : r (net %), x (ngay thoat), k ('time'|'stop'|'rule' | 'ceiling' | 'gap' | 'noData')
//   invest: h3 / h6 / h12 = { ret, idx } (loi nhuan co phi cua ma, va cua VN-Index, %)
// Log chi in so dem; module nay khong in gi.
import { simulateTrade, limitsFor, runBacktest } from './backtest.mjs';
import { PRESETS } from '../src/screener/model.js';
import { fmtNum, fmtPct, fmtDate } from '../src/shared/format.js';

export const MAX_RECORDS = 20000;
export const TRADE_HOLD = 15; // phien
export const HORIZONS = [['h3', 63], ['h6', 126], ['h12', 252]];
export const NODATA_AFTER = 300; // phien
const FALLBACK_DAYS = { trade: 21, invest: 91 };
const DAY_MS = 86400000;
const SMALL = 30;
const TG_MAX = 4096;
export const BACKTEST_IDS = ['breakoutT', 'breakoutTA'];

const fin = (x) => typeof x === 'number' && Number.isFinite(x);
const round = (x, d = 2) => Math.round(x * 10 ** d) / 10 ** d;
const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
const days = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY_MS);

// Dieu kien tat (on falsy, giong screen()) khong tinh.
export const kindOf = (preset) => (preset.conditions.some((c) => c.on && c.type === 'fund') ? 'invest' : 'trade');
// Loai cua mot ban ghi: kd tren ban ghi (moi), neu khong thi kinds[bo] (ban ghi cu).
const recKind = (r, kinds) => r.kd ?? kinds?.[r.p] ?? (r.h3 !== undefined || r.h6 !== undefined || r.h12 !== undefined ? 'invest' : 'trade');
export const BENCH_NOTE = 'VN-Index chưa cộng cổ tức nên mức vượt có thể cao hơn thực tế khoảng 1–2%/năm';
export const emptySignals = () => ({ v: 1, list: [], overlap: {}, kinds: {} });

// Chi so cua ngay trong chuoi (khop chinh xac) hoac -1.
function indexOfDate(dates, date) {
  let lo = 0;
  let hi = dates.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (dates[m] < date) lo = m + 1; else hi = m; }
  return lo < dates.length && dates[lo] === date ? lo : -1;
}
// Chi so phien cuoi <= date (de so sanh cung cua so), -1 neu truoc chuoi.
function lastAtOrBefore(dates, date) {
  let lo = 0;
  let hi = dates.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (dates[m] <= date) lo = m + 1; else hi = m; }
  return lo - 1;
}

const fullyScored = (r, kinds) => {
  if (r.k !== undefined) return true;
  if (recKind(r, kinds) === 'invest') return r.h12 !== undefined;
  return r.r !== undefined;
};
// Ma con co tin hieu chua cham xong (de giu lai hist du ma da roi khoi universe).
export const pendingTickers = (file) => new Set((file?.list || []).filter((r) => !fullyScored(r, file.kinds || {})).map((r) => r.t));

// Ghi them tin hieu cua mot bo trong phien `session`. rows: [{ t, price }] tu chinh screen() da dung de gui tin.
// Tra { file, recorded, overlap }: file moi (khong sua file cu).
export function recordSignals(file, { session, preset, rows, vnindex }) {
  const f = file && Array.isArray(file.list) ? file : emptySignals();
  const kind = kindOf(preset);
  const name = preset.name;
  const win = kind === 'invest' ? 63 : TRADE_HOLD;
  const vd = vnindex?.date;
  const si = vd ? indexOfDate(vd, session) : -1;
  const last = new Map(); // ticker -> ngay ghi gan nhat cua bo nay
  const seen = new Set();
  for (const r of f.list) {
    if (r.p !== name) continue;
    if (r.s === session) seen.add(r.t);
    if (!last.has(r.t) || r.s > last.get(r.t)) last.set(r.t, r.s);
  }
  const list = f.list.slice();
  let recorded = 0;
  let overlap = 0;
  for (const row of rows) {
    if (!row || typeof row.t !== 'string' || seen.has(row.t)) continue;
    const prev = last.get(row.t);
    if (prev !== undefined) {
      const pi = si >= 0 ? indexOfDate(vd, prev) : -1;
      const near = si >= 0 && pi >= 0 ? si - pi < win : days(prev, session) < FALLBACK_DAYS[kind];
      if (near) { overlap++; continue; }
    }
    list.push({ s: session, p: name, t: row.t, c: row.price, kd: kind });
    seen.add(row.t);
    recorded++;
  }
  const kinds = { ...f.kinds, [name]: kind };
  const ov = { ...f.overlap, [name]: (f.overlap?.[name] || 0) + overlap };
  return { file: { ...f, list: cap(list, kinds), kinds, overlap: ov }, recorded, overlap };
}

function cap(list, kinds) {
  let extra = list.length - MAX_RECORDS;
  if (extra <= 0) return list;
  const drop = new Set();
  for (let i = 0; i < list.length && drop.size < extra; i++) if (fullyScored(list[i], kinds)) drop.add(i);
  for (let i = 0; i < list.length && drop.size < extra; i++) drop.add(i); // van con thua: bo ban ghi cu nhat
  return list.filter((_, i) => !drop.has(i));
}

const legNet = (buy, sell, fee) => (sell * (1 - fee) - buy * (1 + fee)) / (buy * (1 + fee));

// Cham diem. histMap: Map ticker -> { ex, d: Series }; vnindex: Series. Tra { file, scored, open, noData }:
// scored = so ban ghi VUA co ket qua o lan nay; open = ban ghi con cho; noData = tong so ban ghi danh dau noData.
export function scoreSignals(file, histMap, vnindex, sessionIso, opts = {}) {
  const f = file && Array.isArray(file.list) ? file : emptySignals();
  const fee = (opts.feePct ?? 0.5) / 100;
  const vd = vnindex?.date;
  const nowIdx = vd ? lastAtOrBefore(vd, sessionIso) : -1;
  let scored = 0;
  let open = 0;
  let noData = 0;
  const list = f.list.map((rec) => {
    if (fullyScored(rec, f.kinds || {})) { if (rec.k === 'noData') noData++; return rec; }
    const kind = recKind(rec, f.kinds);
    const st = histMap.get(rec.t);
    const idx = st?.d?.date ? indexOfDate(st.d.date, rec.s) : -1;
    const age = (() => {
      const si = vd ? indexOfDate(vd, rec.s) : -1;
      return si >= 0 && nowIdx >= 0 ? nowIdx - si : Math.round(days(rec.s, sessionIso) * 5 / 7);
    })();
    const stale = () => { if (age > NODATA_AFTER) { noData++; return { ...rec, k: 'noData' }; } open++; return rec; };
    if (idx < 0) return stale();

    if (kind === 'trade') {
      const n = st.d.close.length;
      if (n - 1 - idx < TRADE_HOLD) return stale();
      const sim = simulateTrade({ series: st.d, t: idx, feePct: opts.feePct ?? 0.5, limits: limitsFor(st.ex) });
      if (!sim.entered) {
        if (sim.reason === 'noData') return stale();
        scored++;
        return { ...rec, k: sim.reason };
      }
      if (sim.open) return stale();
      scored++;
      const k = sim.gapThroughStop ? 'stop' : (sim.exitIdx - idx >= TRADE_HOLD ? 'time' : 'rule');
      return { ...rec, r: round(sim.net * 100), x: st.d.date[sim.exitIdx], k };
    }

    // invest
    let out = rec;
    let gained = false;
    const close = st.d.close;
    for (const [key, h] of HORIZONS) {
      if (out[key] !== undefined) continue;
      if (idx + h > close.length - 1) continue;
      const a = st.d.date[idx];
      const b = st.d.date[idx + h];
      const va = vd ? lastAtOrBefore(vd, a) : -1;
      const vb = vd ? lastAtOrBefore(vd, b) : -1;
      const entry = st.d.open?.[idx + 1]; // vao lenh o gia mo cua phien sau tin hieu (nhu trade)
      if (va < 0 || vb < 0 || vb <= va || !fin(entry) || !fin(close[idx + h]) || !fin(vnindex.close[va]) || !fin(vnindex.close[vb])) continue;
      out = { ...out, [key]: { ret: round(legNet(entry, close[idx + h], fee) * 100), idx: round((vnindex.close[vb] / vnindex.close[va] - 1) * 100) } };
      gained = true;
    }
    if (gained) scored++;
    if (out.h12 === undefined) {
      if (age > NODATA_AFTER) { noData++; out = { ...out, k: 'noData' }; } else open++;
    }
    return out;
  });
  return { file: { ...f, list }, scored, open, noData };
}

// ---------- Thong ke ----------

function tradeStats(recs, overlap) {
  const closed = recs.filter((r) => fin(r.r));
  const nets = closed.map((r) => r.r);
  const wins = nets.filter((x) => x > 0);
  const losses = nets.filter((x) => x <= 0);
  const grossLoss = -losses.reduce((a, b) => a + b, 0);
  const n = closed.length;
  return {
    kind: 'trade',
    n,
    open: recs.filter((r) => r.k === undefined && r.r === undefined).length,
    skipped: recs.filter((r) => r.k === 'ceiling' || r.k === 'gap').length,
    noData: recs.filter((r) => r.k === 'noData').length,
    w1: n ? round((wins.length / n) * 100, 1) : null,
    avgWin: wins.length ? round(mean(wins)) : null,
    avgLoss: losses.length ? round(mean(losses)) : null,
    expectancy: n ? round(mean(nets)) : null,
    pf: grossLoss > 0 ? round(wins.reduce((a, b) => a + b, 0) / grossLoss) : null,
    overlap,
    small: n < SMALL,
  };
}

// Dem moi moc theo cua so KHONG chong lan: mot ban ghi chi tinh khi ban ghi da tinh truoc do cua cung ma
// cach it nhat h phien (VN-Index; thieu thi ngay lich nhu recordSignals).
function nonOverlapping(recs, key, h, vd) {
  const need = Math.ceil((h * FALLBACK_DAYS.invest) / 63);
  const last = new Map();
  const out = [];
  for (const r of recs.filter((x) => x[key]).sort((a, b) => (a.s < b.s ? -1 : a.s > b.s ? 1 : 0))) {
    const prev = last.get(r.t);
    if (prev !== undefined) {
      const i = vd ? indexOfDate(vd, r.s) : -1;
      const j = vd ? indexOfDate(vd, prev) : -1;
      const gap = i >= 0 && j >= 0 ? i - j >= h : days(prev, r.s) >= need;
      if (!gap) continue;
    }
    last.set(r.t, r.s);
    out.push(r);
  }
  return out;
}

function investStats(recs, overlap, vd) {
  const out = { kind: 'invest', open: recs.filter((r) => r.k === undefined && r.h12 === undefined).length, noData: recs.filter((r) => r.k === 'noData').length, overlap, h: {} };
  for (const [key, hz] of HORIZONS) {
    const got = nonOverlapping(recs, key, hz, vd);
    const ex = got.map((r) => r[key].ret - r[key].idx);
    out.h[key] = {
      n: got.length,
      beatPct: got.length ? round((ex.filter((x) => x > 0).length / got.length) * 100, 1) : null,
      avgExcess: got.length ? round(mean(ex)) : null,
      small: got.length < SMALL,
    };
  }
  out.small = HORIZONS.every(([key]) => out.h[key].n < SMALL);
  return out;
}

// presets: [{ name, kind }] cac bo duoc theo doi (luon co muc live, ke ca khi chua co tin hieu).
export function buildStats({ backtest = null, signals, presets = [], at = 0, session = null, vnindex = null }) {
  const f = signals && Array.isArray(signals.list) ? signals : emptySignals();
  const live = {};
  const names = new Map(presets.map((p) => [p.name, p.kind]));
  for (const [p, k] of Object.entries(f.kinds || {})) if (!names.has(p)) names.set(p, k);
  for (const [name, kind] of names) {
    const recs = f.list.filter((r) => r.p === name && recKind(r, f.kinds) === kind);
    const ov = f.overlap?.[name] || 0;
    live[name] = kind === 'invest' ? investStats(recs, ov, vnindex?.date) : tradeStats(recs, ov);
  }
  return { v: 1, at, session, bench: 'price', benchNote: BENCH_NOTE, backtest, live };
}

// ---------- Tin chu nhat ----------

const pct0 = (x) => `${fmtNum(x, 0)}%`;

const missing = (s) => (s.noData > 0 ? ` · thiếu dữ liệu ${s.noData}` : '');

function tradeLine(name, s, { noRs = false, open = null } = {}) {
  if (!s.n) return `${name}: chưa có tín hiệu đủ hạn${open ? ` · còn mở ${open}` : ''}${missing(s)}`;
  const loss = s.avgLoss === null ? 'không có lệnh lỗ' : `lỗ TB ${fmtPct(s.avgLoss)}`;
  const win = s.avgWin === null ? 'không có lệnh lãi' : `lãi TB ${fmtPct(s.avgWin)}`;
  let line = `${name}: ${s.n} lệnh · thắng ${pct0(s.w1)} · ${win} / ${loss} · kỳ vọng ${fmtPct(s.expectancy)}/lệnh`;
  if (noRs) line += ' (chưa tính RS)';
  if (s.small) line += ' (mẫu nhỏ)';
  if (open) line += ` · còn mở ${open}`;
  return line + missing(s);
}

function investLine(name, s) {
  const seg = [];
  for (const [key, label] of [['h3', '3T'], ['h6', '6T'], ['h12', '12T']]) {
    const h = s.h[key];
    if (h.n > 0) seg.push(`${label} ${h.n} tín hiệu · hơn VN-Index ${pct0(h.beatPct)} · vượt TB ${fmtPct(h.avgExcess)}${h.small ? ' (mẫu nhỏ)' : ''}`);
  }
  return (seg.length ? `${name}: ${seg.join(' · ')}` : `${name}: chưa có tín hiệu đủ hạn`) + missing(s);
}

// Cac dong cua tin chu nhat (khong cat; ham gui ghep va gioi han 4096 ky tu).
export function statsLines(stats) {
  const head = `📊 Hiệu quả bộ lọc (tuần đến ${stats.session ? fmtDate(stats.session) : '—'})`;
  const foot = 'Mẫu < 30 lệnh: chưa kết luận được. Quá khứ không bảo đảm tương lai.';
  const body = [];
  const bt = stats.backtest?.presets ? Object.values(stats.backtest.presets) : [];
  if (bt.length) {
    body.push('Backtest 3 năm:');
    for (const p of bt) {
      const m = p.main;
      if (!m || !m.n) { body.push(`${p.name}: chưa có lệnh`); continue; }
      const s = {
        n: m.n, w1: (m.w1Rate ?? 0) * 100, avgWin: m.avgWin === null ? null : m.avgWin * 100,
        avgLoss: m.avgLoss === null ? null : m.avgLoss * 100, expectancy: m.expectancy * 100, small: m.n < SMALL,
      };
      body.push(tradeLine(p.name, s, { noRs: p.noRsBars > 0 }));
    }
  } else if (stats.backtest === null) body.push('Backtest 3 năm: chưa tính được');
  const names = Object.keys(stats.live || {});
  if (names.length) {
    body.push('Theo dõi thực tế:');
    for (const name of names) {
      const s = stats.live[name];
      body.push(s.kind === 'invest' ? investLine(name, s) : tradeLine(name, s, { open: s.open }));
    }
  }
  const lines = [head];
  const note = Object.values(stats.live || {}).some((s) => s.kind === 'invest') ? (stats.benchNote || BENCH_NOTE) : null;
  let len = head.length + foot.length + 1 + (note ? note.length + 1 : 0);
  for (const l of body) {
    if (len + l.length + 1 > TG_MAX) break;
    lines.push(l); len += l.length + 1;
  }
  if (note) lines.push(note);
  lines.push(foot);
  return lines;
}

// Co gi de bao khong (tranh gui tin rong o lan chay dau).
export function statsHasContent(stats) {
  if (Object.values(stats.live || {}).some((s) => (s.kind === 'invest' ? HORIZONS.some(([k]) => s.h[k].n > 0) : s.n > 0))) return true;
  return Object.values(stats.backtest?.presets || {}).some((p) => p.main?.n > 0);
}

// ---------- Mot luot do (chu nhat) ----------

// hist: noi dung hist.bin ({stocks:[{t,ex,d}], market:{vnindex: packed}}) da giai nen vnindex -> Series.
// Backtest hong chi ghi canh bao (backtest:null), thong ke thuc te van duoc ghi.
export function measure({ file, hist, presets, feePct = 0.5, sensitivity, session, at, skipBacktest = false, prevBacktest = null, backtestPresets = PRESETS.filter((p) => BACKTEST_IDS.includes(p.id)) }) {
  const histMap = new Map((hist?.stocks || []).map((s) => [s.t, s]));
  const vn = hist?.market?.vnindex ?? null;
  const sc = scoreSignals(file, histMap, vn, session, { feePct });
  let backtest = skipBacktest ? prevBacktest : null;
  let backtestFailed = false;
  if (!skipBacktest && hist?.stocks?.length) {
    try { backtest = runBacktest({ hist, presets: backtestPresets, feePct, ...(sensitivity ? { sensitivity } : {}) }); } catch { backtestFailed = true; }
  }
  const stats = buildStats({ backtest, signals: sc.file, presets: presets.map((p) => ({ name: p.name, kind: kindOf(p) })), at, session, vnindex: vn });
  return { file: sc.file, stats, counts: { scored: sc.scored, open: sc.open, noData: sc.noData }, backtestFailed };
}
