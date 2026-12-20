// "Hiệu quả" tab: backtest and live-tracking statistics written by the scanner (stats.bin).
// describeStats is pure (unit tested); renderStats turns it into DOM.
import { fmtNum, fmtPct, fmtDate } from '../shared/format.js';
import { h } from './view.js';

export const EMPTY_STATS_TEXT = 'Chưa có thống kê — sẽ có sau lượt chạy chủ nhật đầu tiên';
const SMALL = 30;
const NO_LOSS = 'không có lệnh lỗ';
const NO_WIN = 'không có lệnh lãi';
const fin = (x) => typeof x === 'number' && Number.isFinite(x);
const pct0 = (x) => (fin(x) ? `${fmtNum(x, 0)}%` : '—');
const scale = (x) => (fin(x) ? x * 100 : null);

// Cells shared by backtest (fractions, scaled by 100 here) and live (already percent) trade rows.
function tradeCells({ n, w1, avgWin, avgLoss, expectancy, pf, open }) {
  const cells = [
    ['Số lệnh', fmtNum(n, 0)],
    ['Thắng', pct0(w1)],
    ['Lãi TB', avgWin === null || avgWin === undefined ? NO_WIN : fmtPct(avgWin)],
    ['Lỗ TB', avgLoss === null || avgLoss === undefined ? NO_LOSS : fmtPct(avgLoss)],
    ['Kỳ vọng/lệnh', fmtPct(expectancy)],
    ['PF', pf === null || pf === undefined ? NO_LOSS : fmtNum(pf, 2)],
  ];
  if (open !== undefined) cells.push(['Còn mở', fmtNum(open, 0)]);
  return cells;
}

function backtestRow(p) {
  const m = p.main || {};
  const warnings = [];
  if (!(m.n >= SMALL)) warnings.push('mẫu nhỏ');
  if (p.noRsBars > 0) warnings.push('chưa tính RS');
  const covered = new Set(['chưa tính RS']);
  const row = { name: p.name, kind: 'trade', cells: [], warnings, notes: (p.warnings || []).filter((w) => !covered.has(w) && !/^mẫu nhỏ/.test(w)) };
  if (!m.n) { row.empty = 'chưa có lệnh đủ hạn trong backtest'; return row; }
  row.cells = tradeCells({
    n: m.n, w1: scale(m.w1Rate), avgWin: scale(m.avgWin), avgLoss: scale(m.avgLoss), expectancy: scale(m.expectancy), pf: m.profitFactor ?? null, open: m.open,
  });
  const c = p.control?.main;
  if (c?.n) row.control = `Nhóm đối chứng (giá > MA50, VN-Index > MA50): ${fmtNum(c.n, 0)} lệnh · kỳ vọng ${fmtPct(scale(c.expectancy))}/lệnh`;
  return row;
}

function liveRow(name, s) {
  if (s.kind === 'invest') {
    const horizons = [['h3', '3 tháng'], ['h6', '6 tháng'], ['h12', '12 tháng']].map(([k, label]) => {
      const x = s.h?.[k];
      return {
        label,
        text: x && x.n > 0
          ? `${fmtNum(x.n, 0)} tín hiệu · hơn VN-Index ${pct0(x.beatPct)} · vượt TB ${fmtPct(x.avgExcess)}${x.small ? ' (mẫu nhỏ)' : ''}`
          : 'chưa có tín hiệu đủ hạn',
      };
    });
    return { name, kind: 'invest', horizons, cells: [], warnings: s.small ? ['mẫu nhỏ'] : [], noData: s.noData > 0 ? s.noData : 0 };
  }
  const warnings = [];
  if (s.small || !(s.n >= SMALL)) warnings.push('mẫu nhỏ');
  const row = { name, kind: 'trade', cells: [], warnings, noData: s.noData > 0 ? s.noData : 0 };
  if (!s.n) { row.empty = `chưa có lệnh đủ hạn${s.open ? ` · còn mở ${s.open}` : ''}${row.noData ? ` · thiếu dữ liệu ${row.noData}` : ''}`; return row; }
  row.cells = tradeCells({ n: s.n, w1: s.w1, avgWin: s.avgWin, avgLoss: s.avgLoss, expectancy: s.expectancy, pf: s.pf, open: s.open });
  if (s.overlap > 0) row.overlap = `${fmtNum(s.overlap, 0)} tín hiệu trùng ngày/mã (không tính độc lập)`;
  return row;
}

// Lich su RS khong co trong hist.bin nen backtest bo dieu kien RS.
const RS_NOTE = 'chưa tính RS: không có lịch sử RS nên backtest bỏ điều kiện RS, tức lỏng hơn bộ lọc thật';

export function describeStats(stats) {
  if (!stats) return { empty: EMPTY_STATS_TEXT };
  const out = {
    title: stats.session ? `Hiệu quả bộ lọc (đến ${fmtDate(stats.session)})` : 'Hiệu quả bộ lọc',
    footer: 'Mẫu < 30 lệnh: chưa kết luận được. Quá khứ không bảo đảm tương lai.',
  };
  const b = stats.backtest;
  if (b && b.presets) {
    const notes = [...(b.warnings || [])];
    if (b.noRs && !notes.includes('chưa tính RS')) notes.unshift('chưa tính RS');
    const rsAt = notes.indexOf('chưa tính RS');
    if (rsAt >= 0) notes[rsAt] = RS_NOTE;
    out.backtest = {
      range: b.range?.from && b.range?.to ? `${fmtDate(b.range.from)} – ${fmtDate(b.range.to)}` : '',
      fee: fin(b.feePct) ? `Phí giả định ${fmtNum(b.feePct, 1)}% mỗi chiều (mua và bán), khứ hồi khoảng ${fmtNum(b.feePct * 2, 1).replace(/,0$/, '')}%` : '',
      notes,
      rows: Object.values(b.presets).map(backtestRow),
    };
  } else out.backtest = { missing: 'Backtest 3 năm: chưa tính được', rows: [], notes: [] };
  const hasInvest = Object.values(stats.live || {}).some((x) => x?.kind === 'invest');
  out.benchNote = hasInvest && typeof stats.benchNote === 'string' && stats.benchNote ? stats.benchNote : null;
  out.live = { rows: Object.entries(stats.live || {}).map(([name, s]) => liveRow(name, s)) };
  return out;
}

function rowEl(r) {
  return h('div', { class: 'stat-row' },
    h('h3', null, r.name),
    ...r.warnings.map((w) => h('span', { class: 'tag' }, w)),
    r.empty ? h('p', { class: 'foot' }, r.empty) : null,
    r.cells.length ? h('div', { class: 'kv' }, r.cells.map(([l, v]) => h('div', null, h('b', null, l), v))) : null,
    r.horizons ? h('ul', { class: 'checks' }, r.horizons.map((x) => h('li', null, h('b', null, `${x.label}: `), x.text))) : null,
    r.control ? h('p', { class: 'foot' }, r.control) : null,
    ...(r.notes || []).map((n) => h('p', { class: 'foot' }, n)),
    r.noData && !r.empty ? h('p', { class: 'foot' }, `thiếu dữ liệu ${r.noData}`) : null,
    r.overlap ? h('p', { class: 'foot' }, r.overlap) : null);
}

export function renderStats(stats) {
  const d = describeStats(stats);
  if (d.empty) return h('div', { class: 'panel' }, h('p', null, d.empty));
  const bt = d.backtest;
  return h('div', null,
    h('section', { class: 'panel' },
      h('h2', { class: 'sec-title' }, 'Backtest 3 năm'),
      bt.missing ? h('p', null, bt.missing) : null,
      bt.range ? h('p', { class: 'foot' }, `${bt.range}${bt.fee ? ` · ${bt.fee}` : ''}`) : null,
      ...bt.rows.map(rowEl),
      bt.notes.length ? h('ul', { class: 'foot-list' }, bt.notes.map((n) => h('li', null, n))) : null),
    h('section', { class: 'panel' },
      h('h2', { class: 'sec-title' }, 'Theo dõi thực tế'),
      d.live.rows.length ? d.live.rows.map(rowEl) : h('p', { class: 'foot' }, 'Chưa có bộ lọc nào được theo dõi.'),
      d.benchNote ? h('p', { class: 'foot' }, d.benchNote) : null),
    h('p', { class: 'foot' }, d.footer));
}
