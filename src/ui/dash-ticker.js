// "Mã" tab: one stock on one page. Drawing only; the numbers come from ../dash/ticker.js and ../dash/stats.js.
import { h, stepBar, fundRows, isBank, ownershipRows, divYearRows, tickerForeignRows, matchList } from './view.js';
import { priceChart, barChart, areaChart, signedNum } from './charts.js';
import { hasWatch } from './personal.js';
import { fin, last, quoteOf, pricePosition } from '../dash/stats.js';
import { searchTickers, industryPeers, filterSortPeers, tickerFlow, usableMetric, peerMedians, peerGap, returnsVsIndex, cumulative, growthBars, hasQuarters, GROWTH_KEYS, LEVEL_KEYS, MONEY_KEYS, MARGIN_KEYS, BANK_KEYS, MIN_PEERS, peakProfitNote, compareTickers, aiBriefText, quickAssessment } from '../dash/ticker.js';
import { GEMINI_MODELS, normalizeModel, askGemini, loadGeminiConfig, saveGeminiConfig, clearGeminiKey } from './ai-gemini.js';
import { tickerJournalHistory } from '../dash/journal.js';
import { rrgForStock, rrgForSectors } from '../dash/rrg.js';
import { rrgChart } from './rrg-chart.js';
import { scoreTicker } from '../dash/score.js';
import { riskFlags } from '../dash/flags.js';
import { divYield, shareDiv, listedSince, closedDivYear, formatQuarter } from '../shared/fund.js';
import { tickerNotes, FOOTNOTE } from '../screener/comment.js';
import { fmtNum, fmtPct, fmtDate } from '../shared/format.js';

const GROWTH_LABEL = { profit: 'LNST', revenue: 'Doanh thu', eps: 'EPS', roe: 'ROE', roic: 'ROIC', cfo: 'CFO', fcf: 'FCF' };
const LEVEL_FOOT = {
  roe: 'ROE tại từng quý, TCBS tính trên lợi nhuận 4 quý gần nhất, nên không phải % tăng trưởng. Mới nhất ở bên phải.',
  roic: 'ROIC tại từng quý: lãi hoạt động sau thuế 4 quý gần nhất trên vốn bình quân (vốn chủ + nợ vay), không phải % tăng trưởng. ROE tăng mà ROIC đứng yên thường là nhờ vay thêm. Mới nhất ở bên phải. "—" là thiếu báo cáo của quý cần dùng.',
  cfo: 'CFO là dòng tiền kinh doanh, tỉ đồng. Mỗi cột cộng 4 quý liền nhau tính tới quý đó, nên không bị lệch mùa vụ. Mới nhất ở bên phải. "—" là thiếu báo cáo.',
  fcf: 'FCF (dòng tiền tự do) là CFO trừ chi đầu tư, tỉ đồng. Mỗi cột cộng 4 quý liền nhau tính tới quý đó. FCF âm mà CFO dương thường là đang đầu tư lớn. Mới nhất ở bên phải. "—" là thiếu báo cáo.',
};
// [button, unit, chart name, foot]
const NEWEST = ' Mới nhất ở bên phải. "—" là thiếu số liệu.';
const LEVELS = {
  gm: ['Biên gộp', '%', 'Biên lợi nhuận gộp theo quý', 'Biên gộp là phần còn lại của doanh thu sau giá vốn. Co lại nhiều quý liền thường là giá bán yếu đi hoặc đầu vào đắt lên.'],
  nm: ['Biên ròng', '%', 'Biên lợi nhuận ròng theo quý', 'Biên ròng là lãi sau thuế trên doanh thu. Tăng vọt mà biên gộp đứng yên thường do khoản ngoài kinh doanh chính.'],
  dInv: ['Tồn kho', 'ngày', 'Số ngày tồn kho theo quý', 'Số ngày hàng nằm kho trước khi bán, TCBS tính. Dài ra trong lúc doanh thu chậm lại là dấu hiệu bán khó.'],
  dRec: ['Phải thu', 'ngày', 'Số ngày phải thu theo quý', 'Số ngày chờ khách trả tiền, TCBS tính. Dài ra trong lúc lãi tăng thì nên xem dòng tiền có về theo không.'],
  npl: ['Nợ xấu', '%', 'Tỷ lệ nợ xấu theo quý', 'Nợ xấu trên tổng cho vay. Tăng là xấu đi. Giảm nhờ xoá nợ thì chưa hẳn là tốt lên, nên xem kèm mục Xoá nợ.'],
  coverage: ['Bao phủ', '%', 'Bao phủ nợ xấu theo quý', 'Dự phòng đã trích trên nợ xấu. Càng cao đệm càng dày. Trên 100% là đã trích đủ cho toàn bộ nợ xấu.'],
  nim: ['NIM', '%', 'NIM theo quý', 'NIM là biên lãi ròng. Giảm nghĩa là lãi vay thu về tăng chậm hơn chi phí vốn.'],
  cir: ['CIR', '%', 'CIR theo quý', 'CIR là chi phí hoạt động trên thu nhập. Tăng là kém hiệu quả đi.'],
  provRate: ['Dự phòng/LN', '%', 'Dự phòng trên lợi nhuận trước dự phòng, 4 quý gần nhất', 'Chi phí dự phòng ăn mất bao nhiêu phần lợi nhuận trước dự phòng, cộng 4 quý liền nhau. Tăng là lãi bị nợ xấu bào nhiều hơn. Lãi tăng nhờ tỷ lệ này giảm thì kém bền hơn.'],
  writeoff: ['Xoá nợ', '%', 'Tỷ lệ xoá nợ theo quý', 'Tỷ lệ nợ đã xoá khỏi sổ, TCBS tính. Cao trong lúc nợ xấu giảm nghĩa là nợ xấu giảm một phần nhờ xoá sổ.'],
};
const PEER_METRICS = [['pe', 'P/E', 1], ['pb', 'P/B', 2], ['evEbitda', 'EV/EBITDA', 1], ['peg', 'PEG', 2], ['roe', 'ROE %', 1]];
const BANK_METRICS = [['npl', 'Nợ xấu %', 1], ['coverage', 'Bao phủ nợ xấu %', 0], ['nim', 'NIM %', 1], ['cir', 'CIR %', 1], ['ldr', 'LDR %', 1], ['loanGrowth', 'TT tín dụng %', 1],
  ['provRate', 'Dự phòng/LN trước dự phòng %', 1], ['writeoff', 'Xoá nợ %', 1]];
// As shown in the table. A tiny number that would round to 0 stays as it is, so it is not taken for "no number".
const roundTo = (v, digits) => (fin(v) ? Math.round(v * 10 ** digits) / 10 ** digits || v : null);
const DASH = '—';
// Tiles of "Chỉ số cơ bản" that stay in view: what no other card of the page shows. The rest sits in the fold.
const KEY_TILES = {
  bank: ['Vốn hoá (tỉ)', 'Cổ tức %', 'LN sau thuế 4 quý (tỉ)', 'Thu nhập hoạt động 4 quý (tỉ)', 'LNST kép 3 năm %/năm'],
  other: ['Vốn hoá (tỉ)', 'Cổ tức %', 'LN sau thuế 4 quý (tỉ)', 'Doanh thu 4 quý (tỉ)', 'Nợ/Vốn chủ', 'Nợ vay ròng/Vốn chủ', 'LNST kép 3 năm %/năm', 'Dòng tiền KD/LN'],
};

// Colour follows the shown number: something that rounds to 0,0 has none.
export const tone = (x, digits = 1) => { const r = fin(x) ? Math.round(x * 10 ** digits) : 0; return r > 0 ? 'up' : r < 0 ? 'down' : null; };

export function gapText(gap) {
  if (!gap) return DASH;
  const digits = gap.points ? 1 : 0;
  const size = fmtNum(Math.abs(gap.diff), digits);
  if (tone(gap.diff, digits) === null) return 'ngang ngành';
  return `${gap.diff < 0 ? 'thấp hơn' : 'cao hơn'} ngành ${size}${gap.points ? ' điểm %' : '%'}`;
}

// Rows of the valuation table: { label, own, med, text }. The gap is taken from the two numbers as shown, so the reader can check it. A row without the stock's value and the median is left out.
export function peerRows(f, medians, metrics = PEER_METRICS) {
  return metrics.filter(([m]) => fin(f?.[m]) || fin(medians[m])).map(([m, label, digits]) => ({
    label, own: fmtNum(f?.[m], digits), med: fmtNum(medians[m], digits), text: gapText(peerGap(m, roundTo(f?.[m], digits), roundTo(medians[m], digits))),
  }));
}

// Text typed or taken from the address -> { stock } or { error }.
export function findStock(dataset, raw) {
  const t = String(raw ?? '').trim().toUpperCase();
  if (!t) return { error: 'Nhập mã cổ phiếu.' };
  if (!dataset) return { error: 'Mở khoá dữ liệu trước khi tra mã.' };
  const stock = dataset.stocks.find((s) => s.t === t && s.d);
  return stock ? { stock } : { error: `Không có mã ${t.slice(0, 20)} trong dữ liệu đã quét.` };
}

const card = (title, ...kids) => h('section', { class: 'card' }, h('h3', { class: 'card-h' }, title), ...kids);
const half = (el) => { el.className += ' half'; return el; }; // sits next to another half on a wide screen
const foot = (...t) => h('p', { class: 'foot' }, ...t);
const kv = (label, ...v) => h('div', null, h('b', null, label), ...v);
const ictDate = (ms) => fmtDate(new Date(ms + 7 * 3600 * 1000).toISOString().slice(0, 10));

// Scores: [key, name, what a high score means]. The word next to the number carries the verdict, colour only repeats it.
const SCORES = [
  ['valuation', 'Định giá', 'Cao điểm là giá đang thấp so với ngành và tăng trưởng'],
  ['quality', 'Chất lượng', 'Sinh lời, tăng trưởng, độ an toàn'],
  ['technical', 'Kỹ thuật', 'Đo xu hướng đang mạnh hay yếu, không chỉ ra điểm mua'],
];
const SCORE_TONE = { Tốt: 'good', Khá: 'good', 'Trung bình': 'warn', Yếu: 'bad' };
const SHOWN = 2; // reasons per part outside the fold
const reasonList = (reasons) => h('ul', { class: 'reasons' }, reasons.map((r) => {
  const [mark, cls, words] = r.ok === null ? ['•', 'miss', null] : r.ok ? ['✓', 'pass', 'Điểm cộng: '] : ['✗', 'fail', 'Điểm trừ: '];
  return h('li', null, h('span', { class: cls, 'aria-hidden': 'true' }, mark), h('span', null, words ? h('span', { class: 'sr' }, words) : null, r.text));
}));

const tally = (p) => `${p.passed} đạt · ${p.middling} lưng chừng · ${p.weak} yếu, trên ${p.used === p.total ? `${p.total} tiêu chí` : `${p.used}/${p.total} tiêu chí có số liệu`}`;

function scoreRow(name, hint, part) {
  const known = part.score !== null;
  return h('div', { class: 'score' },
    h('div', { class: 'score-top' }, h('h4', null, name), h('span', { class: ['chip', SCORE_TONE[part.label]].filter(Boolean).join(' ') }, part.label),
      h('b', { class: 'num' }, known ? `${fmtNum(part.score, 1)}/10` : DASH)),
    h('div', { class: 'wbar', 'aria-hidden': 'true', style: known ? `--x:${part.score * 10}%` : null }, known ? h('span', { class: 'wbar-fill' }) : null),
    h('p', { class: 'sub' }, hint),
    part.used > 0 ? h('p', { class: 'sub tally' }, tally(part)) : null,
    reasonList(part.reasons.slice(0, SHOWN)));
}

export function mount(el, ctx) {
  const levelPick = { margin: 'gm', bank: 'npl' }; // like growth, one choice for each chart
  let growth = 'profit'; // kept when another ticker is opened
  const opened = new Set(); // folds the reader opened: kept when the page is drawn again or another ticker is opened
  let shownArg; // address the page was last drawn for
  let peerSort = { key: 'mc', dir: 'desc' };
  let peerFilter = { maxPe: '', maxPb: '', minRoe: '' };
  let rrgTf = 'd';
  let cmpOpen = false;
  let cmpTargets = [];
  let cmpErr = '';
  let aiOpen = false;
  const aiCache = new Map(); // ticker -> { text, model }

  const error = h('p', { class: 'err', role: 'alert', id: 'ticker-err' });
  error.hidden = true;
  const input = h('input', {
    type: 'text', id: 'ticker-q', list: 'lookup-list', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false',
    maxlength: 40, placeholder: 'Mã hoặc tên', 'aria-describedby': 'ticker-err', oninput: () => clearSearch(),
  });
  const backBtn = h('button', { class: 'btn ma-back', type: 'button', hidden: true, onclick: () => ctx.back() });
  const form = h('form', { class: 'form ticker-form', onsubmit: search }, backBtn,
    h('label', { class: 'fld' }, h('span', null, 'Tra mã'), input), h('button', { class: 'btn primary', type: 'submit' }, 'Xem'));
  const matchBox = h('div', { class: 'matches', role: 'status', hidden: true });
  const recentBox = h('div', { class: 'recent' });
  const body = h('div', { class: 'ticker-body' });
  const stepBox = h('div');
  // Lookup and the step bar stay at the top while recent tickers and the page below scroll.
  el.replaceChildren(h('div', { class: 'ma-top' }, h('div', { class: 'card' }, form, error, matchBox, stepBox)), recentBox, body);

  function clearSearch() {
    error.hidden = true;
    error.textContent = '';
    matchBox.hidden = true;
    matchBox.replaceChildren();
  }
  function search(e) {
    e.preventDefault();
    clearSearch();
    const dataset = ctx.dataset();
    const found = searchTickers(dataset, input.value);
    if (found.stock) { openFound(found.stock.t); return; }
    if (found.total > 0) {
      matchBox.replaceChildren(...matchList(found, openFound));
      matchBox.hidden = false;
      return;
    }
    error.textContent = findStock(dataset, input.value).error;
    error.hidden = false;
  }
  function openFound(t) {
    clearSearch();
    input.value = '';
    input.blur?.(); // close the phone keyboard before the page changes
    ctx.openTicker(t);
  }

  // The tickers looked at lately on this device, without the open one.
  function drawRecent(open, dataset) {
    const known = new Set((dataset?.stocks ?? []).filter((s) => s.d).map((s) => s.t));
    const list = ctx.recent().filter((t) => t !== open && known.has(t));
    recentBox.hidden = list.length === 0;
    recentBox.replaceChildren(h('span', { class: 'sub' }, 'Vừa xem'),
      h('div', { class: 'recent-list' }, list.map((t) => h('button', { class: 'chip', type: 'button', onclick: () => ctx.openTicker(t) }, t))),
      h('button', { class: 'btn ghost', type: 'button', 'aria-label': 'Xoá danh sách vừa xem', onclick: () => { ctx.forgetRecent(); recentBox.hidden = true; } }, 'Xoá'));
  }

  // ---- no ticker ----
  function pickers() {
    const data = ctx.personal();
    const known = new Set((ctx.dataset()?.stocks ?? []).filter((s) => s.d).map((s) => s.t));
    const group = (title, list) => {
      const names = [...new Set(list.map((x) => x.t))].filter((t) => known.has(t)).sort();
      return names.length === 0 ? null : card(title, h('div', { class: 'chips' },
        names.map((t) => h('button', { class: 'chip', type: 'button', onclick: () => ctx.openTicker(t, { name: title, list: names }) }, t))));
    };
    return [group('Đang theo dõi', data.watch), group('Đang giữ', data.positions)];
  }
  const empty = (title, message) => h('div', { class: 'empty' }, h('h3', null, title), h('p', null, message));

  // ---- sections of one ticker ----
  function followButton(t) {
    const btn = h('button', { class: 'btn', type: 'button', 'data-key': 'follow' });
    const paint = () => {
      const on = hasWatch(ctx.personal(), t);
      btn.setAttribute('aria-pressed', String(on));
      btn.textContent = on ? 'Đang theo dõi' : 'Theo dõi';
    };
    btn.addEventListener('click', () => {
      ctx.toggleWatch(t);
      paint();
    });
    paint();
    return btn;
  }

  const formatCmp = (v, fmt) => {
    if (v === null || v === undefined) return DASH;
    if (fmt === 'text') return String(v);
    if (fmt === 'pct') return fmtPct(v);
    if (fmt === 'num2') return fmtNum(v, 2);
    if (fmt === 'num1') return fmtNum(v, 1);
    return fmtNum(v, 0);
  };

  function compareSection(stock, dataset, toggleBtn) {
    const picks = industryPeers(dataset, stock, 6).list.map((x) => x.stock.t).filter((t) => t !== stock.t).slice(0, 5);
    const errEl = h('p', { class: 'err', role: 'alert' });
    const inp = h('input', {
      type: 'text', list: 'lookup-list', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false',
      maxlength: 20, placeholder: 'Thêm mã so sánh', 'aria-label': 'Mã cần so sánh',
    });
    const selectedEl = h('div', { class: 'cmp-selected', role: 'group', 'aria-label': 'Các mã đang so sánh' });
    const picksEl = picks.length ? h('div', { class: 'cmp-picks', role: 'group', 'aria-label': 'Gợi ý mã cùng ngành' }) : null;
    const resultEl = h('div', { class: 'cmp-result' });
    const box = h('section', { class: 'card cmp-box', 'aria-label': 'So sánh tối đa 3 mã' });

    const addTarget = (raw) => {
      const t = String(raw ?? '').trim().toUpperCase();
      if (!t) { cmpErr = 'Nhập mã cổ phiếu.'; paint(); return false; }
      if (t === stock.t) { cmpErr = `Chọn mã khác ${stock.t}.`; paint(); return false; }
      const found = findStock(dataset, t);
      if (found.error) { cmpErr = found.error; paint(); return false; }
      if (cmpTargets.includes(found.stock.t)) { cmpErr = `Mã ${found.stock.t} đã có trong bảng so sánh.`; paint(); return false; }
      if (cmpTargets.length >= 2) { cmpErr = 'Chỉ so sánh tối đa 3 mã. Hãy gỡ bớt 1 mã trước.'; paint(); return false; }
      cmpErr = '';
      cmpTargets = [...cmpTargets, found.stock.t];
      return true;
    };

    const removeTarget = (t) => {
      cmpErr = '';
      cmpTargets = cmpTargets.filter((x) => x !== t);
      paint();
    };

    const paint = () => {
      box.hidden = !cmpOpen;
      toggleBtn.setAttribute('aria-expanded', String(cmpOpen));
      errEl.hidden = !cmpErr;
      errEl.textContent = cmpErr;

      selectedEl.replaceChildren(
        h('span', { class: 'chip cmp-chip me' }, stock.t),
        ...cmpTargets.map((t) => h('span', { class: 'chip cmp-chip' },
          t,
          h('button', {
            class: 'cmp-rm', type: 'button', 'aria-label': `Gỡ ${t}`,
            onclick: () => removeTarget(t),
          }, '×'))),
      );

      if (picksEl) {
        picksEl.replaceChildren(...picks.map((t) => {
          const on = cmpTargets.includes(t);
          return h('button', {
            class: 'chip', type: 'button', 'aria-pressed': String(on),
            onclick: () => { if (on) removeTarget(t); else if (addTarget(t)) paint(); },
          }, t);
        }));
      }

      const others = cmpTargets.filter((t) => t !== stock.t).map((t) => findStock(dataset, t).stock).filter(Boolean);
      if (!others.length) {
        resultEl.replaceChildren(foot(picks.length ? 'Chọn thêm 1–2 mã cùng ngành hoặc gõ mã bất kỳ để so sánh cạnh nhau.' : `Gõ thêm 1–2 mã cổ phiếu cần so sánh với ${stock.t}.`));
        return;
      }
      const cmp = compareTickers(dataset, [stock, ...others], { scoreFn: scoreTicker });
      const colSpan = cmp.tickers.length + 1;
      const bodyRows = [];
      for (const g of cmp.groups) {
        bodyRows.push(h('tr', { class: 'cmp-group-row' },
          h('th', { scope: 'colgroup', colspan: colSpan, class: 'cmp-group-h' }, g.title)));
        for (const r of g.rows) {
          bodyRows.push(h('tr', r.wrap ? { class: 'cmp-wrap' } : null,
            h('th', { scope: 'row', class: 'cmp-sticky' }, r.label),
            ...r.values.map((v) => {
              const cls = [r.tone && fin(v) ? tone(v) : null, r.wrap ? 'cmp-wrap' : null].filter(Boolean).join(' ');
              return h('td', cls ? { class: cls } : null, formatCmp(v, r.fmt));
            })));
        }
      }
      resultEl.replaceChildren(...[
        h('div', { class: 'scroll cmp-scroll' }, h('table', { class: 'cmp-tbl' },
          h('thead', null, h('tr', null,
            h('th', { scope: 'col', class: 'cmp-sticky' }, 'Chỉ số'),
            ...cmp.tickers.map((t) => h('th', { scope: 'col' },
              t === stock.t
                ? h('button', { type: 'button', class: 'cmp-tkr-btn is-current', 'aria-current': 'page' }, t)
                : h('button', {
                  type: 'button',
                  class: 'cmp-tkr-btn',
                  'aria-label': `Mở trang phân tích ${t}`,
                  onclick: () => ctx.openTicker(t, { name: 'So sánh', list: [...cmp.tickers] }),
                }, t))))),
          h('tbody', null, bodyRows))),
        cmp.isAllBanks ? foot('Đang so sánh toàn ngân hàng: nhóm Hiệu quả tự động hiện các chỉ số ngân hàng.') : null,
      ].filter(Boolean));
    };

    const onSubmit = (e) => {
      e.preventDefault();
      if (addTarget(inp.value)) {
        inp.value = '';
        inp.blur?.();
        paint();
      }
    };

    const form = h('form', { class: 'cmp-bar', onsubmit: onSubmit },
      inp,
      h('button', { class: 'btn primary', type: 'submit' }, 'Thêm'),
      h('button', { class: 'btn ghost', type: 'button', onclick: () => { cmpOpen = false; cmpErr = ''; paint(); } }, 'Đóng'));

    box.replaceChildren(...[form, selectedEl, errEl, picksEl, resultEl].filter(Boolean));
    paint();
    return { box, paint };
  }

  function header(stock, q, cmpToggle, copyAiBtn) {
    const f = stock.f ?? {};
    return h('section', { class: 'card ticker-head' },
      h('div', { class: 'ticker-top' },
        h('div', { class: 'main' }, h('h2', { class: 'tkr' }, stock.t),
          h('p', { class: 'sub' }, [f.name, f.ind, stock.ex].filter(Boolean).join(' · '))),
        h('div', { class: 'ticker-actions' }, copyAiBtn, cmpToggle, followButton(stock.t))),
      h('p', { class: 'ticker-price' }, h('b', { class: 'num' }, fmtNum(q?.price)), ' ',
        h('span', { class: tone(q?.chgPct) }, `${signedNum(q?.chg, 0)} (${fmtPct(q?.chgPct)})`),
        q?.stale ? h('span', { class: 'chip warn' }, 'Chưa có giá phiên mới') : null),
      foot(q?.date ? `Giá đóng cửa ngày ${fmtDate(q.date)}, đơn vị đồng. Không phải giá trực tiếp.` : 'Chưa có giá.'));
  }

  // In words, because a falling stock can still be ahead of the index.
const versusIndex = (rel) => {
  if (rel === null) return ['So VN-Index: ', DASH];
  if (tone(rel) === null) return ['Ngang VN-Index'];
  return [rel > 0 ? 'Hơn VN-Index ' : 'Kém VN-Index ', h('span', { class: tone(rel) }, `${fmtNum(Math.abs(rel), 1)} điểm %`)];
};
const returns = (stock, market) => h('div', { class: 'kpis' }, returnsVsIndex(stock, market).map((r) => h('div', { class: 'kpi' },
    h('div', { class: 'k' }, `${r.n} phiên`),
    h('div', { class: ['v', tone(r.ret)].filter(Boolean).join(' ') }, fmtPct(r.ret)),
    h('div', { class: 's' }, ...versusIndex(r.rel)))));

  function growthCard(f) {
    if (!GROWTH_KEYS.some((k) => hasQuarters(f.gq, k))) return card('Tăng trưởng và ROE theo quý', foot('Chưa có số liệu theo quý.'));
    const bank = isBank(f);
    // No ROIC or cash flow for banks and financials, nor in data scanned before they were added.
    const keys = GROWTH_KEYS.filter((k) => !(k === 'roic' || MONEY_KEYS.includes(k)) || hasQuarters(f.gq, k));
    const extra = [keys.includes('roic') && 'ROIC', MONEY_KEYS.some((k) => keys.includes(k)) && 'dòng tiền'].filter(Boolean);
    let shown = keys.includes(growth) ? growth : 'roe'; // the choice itself is kept for the next ticker that has it
    const box = h('div', { class: 'ticker-growth' });
    const buttons = keys.map((k) => h('button', { type: 'button', onclick: () => { growth = shown = k; paint(); } }, GROWTH_LABEL[k]));
    const paint = () => {
      keys.forEach((k, i) => buttons[i].setAttribute('aria-pressed', String(k === shown)));
      const level = LEVEL_KEYS.includes(shown);
      const money = MONEY_KEYS.includes(shown);
      let bars = growthBars(f.gq, shown);
      const big = money && bars.some((b) => Math.abs(b.value) >= 10000); // five digits do not fit above a bar on a phone
      if (big) bars = bars.map((b) => ({ ...b, value: b.value === null ? null : b.value / 1000 }));
      box.replaceChildren(
        barChart(bars, { unit: big ? 'nghìn tỉ đồng' : money ? 'tỉ đồng' : '%', signed: !level, label: money ? `${GROWTH_LABEL[shown]} 4 quý gần nhất, theo quý` : level ? `${GROWTH_LABEL[shown]} theo quý` : `Tăng trưởng ${GROWTH_LABEL[shown]} so với cùng kỳ` }),
        level
          ? foot(LEVEL_FOOT[shown], big ? ' Số trên cột tính bằng nghìn tỉ đồng.' : null)
          : foot('% so với cùng quý năm trước. Mới nhất ở bên phải. "—" là thiếu số liệu, hoặc kỳ gốc không dương.',
            bank ? ' Với ngân hàng, doanh thu là tổng thu nhập hoạt động.' : null));
    };
    paint();
    return card(extra.length === 2 ? 'Tăng trưởng, ROE, ROIC và dòng tiền theo quý' : extra.length ? `Tăng trưởng, ROE và ${extra[0]} theo quý` : 'Tăng trưởng và ROE theo quý', h('div', { class: 'seg seg-wrap', role: 'group', 'aria-label': 'Chỉ tiêu' }, buttons), box);
  }

  // Chart of one level at a time with its buttons, or null when nothing was scanned (data from before these numbers were added).
  function levelChart(gq, all, slot) {
    const keys = all.filter((k) => hasQuarters(gq, k) && gq[k].some((v) => v !== 0));
    if (keys.length === 0) return null;
    let shown = keys.includes(levelPick[slot]) ? levelPick[slot] : keys[0];
    const box = h('div', { class: 'ticker-growth' });
    const buttons = keys.map((k) => h('button', { type: 'button', onclick: () => { levelPick[slot] = shown = k; paint(); } }, LEVELS[k][0]));
    const paint = () => {
      keys.forEach((k, i) => buttons[i].setAttribute('aria-pressed', String(k === shown)));
      const [, unit, label, note] = LEVELS[shown];
      box.replaceChildren(barChart(growthBars(gq, shown), { unit, label, signed: false, plain: true }), foot(note, NEWEST));
    };
    paint();
    return [h('div', { class: 'seg seg-wrap', role: 'group', 'aria-label': 'Chỉ tiêu' }, buttons), box];
  }

  function marginCard(f) {
    const kids = isBank(f) ? null : levelChart(f.gq, MARGIN_KEYS, 'margin');
    if (!kids) return null;
    const days = ['dInv', 'dRec'].some((k) => hasQuarters(f.gq, k));
    return half(card(days ? 'Biên lợi nhuận, tồn kho và phải thu theo quý' : 'Biên lợi nhuận theo quý', ...kids));
  }

  const peerTable = (t, rows) => h('div', { class: 'scroll' }, h('table', { class: 'peers' },
    h('thead', null, h('tr', null, ['Chỉ số', t, 'Trung vị ngành', 'So sánh'].map((x) => h('th', { scope: 'col' }, x)))),
    h('tbody', null, rows.map((r) => h('tr', null, h('th', { scope: 'row' }, r.label), h('td', null, r.own), h('td', null, r.med), h('td', null, r.text))))));

  function bankCard(stock, dataset) {
    if (!isBank(stock.f)) return null;
    const { count, medians } = peerMedians(dataset, stock.f.indId, BANK_METRICS.map(([m]) => m));
    return card('Chỉ số ngân hàng', peerTable(stock.t, peerRows(stock.f, medians, BANK_METRICS)),
      ...(levelChart(stock.f.gq, BANK_KEYS, 'bank') ?? []),
      foot(stock.f.indId ? `Trung vị tính trên ${count} mã cùng ngành đã quét, gồm cả ${stock.t}. ` : null, 'Nợ xấu, CIR (chi phí trên thu nhập) càng thấp càng tốt. Bao phủ nợ xấu, NIM (biên lãi) càng cao càng tốt. LDR (cho vay trên tiền gửi) quá cao là căng thanh khoản. CASA và CAR: TCBS không cung cấp.'));
  }

  const PEER_SORT_COLS = [['mc', 'Vốn hoá (tỉ)', 'desc'], ['pe', 'P/E', 'asc'], ['pb', 'P/B', 'asc'], ['roe', 'ROE %', 'desc']];
  const parseOpt = (raw) => {
    const s = String(raw ?? '').trim().replace(',', '.');
    if (!s) return null;
    const n = Number(s);
    return fin(n) ? n : null;
  };
  const RRG_CHIP = { lead: 'chip good', improve: 'chip', weaken: 'chip warn', lag: 'chip bad' };

  // Same industry, all scanned tickers. An order by size (or chosen column), not a ranking of quality.
  function sameIndustryCard(stock, dataset) {
    const { total, list, all } = industryPeers(dataset, stock);
    if (total < 2) return null;
    const own = all.find((x) => x.stock.t === stock.t);
    const num = (s, m, digits = 1) => h('td', null, usableMetric(m, s.f[m]) ? fmtNum(s.f[m], digits) : DASH);
    const tbody = h('tbody');
    const countEl = h('p', { class: 'sub peer-count' });
    const inputs = {};
    const clearBtn = h('button', { class: 'btn ghost', type: 'button', hidden: true, onclick: () => {
      peerFilter = { maxPe: '', maxPb: '', minRoe: '' };
      for (const k of Object.keys(inputs)) inputs[k].value = '';
      paint();
    } }, 'Xoá lọc');
    const ths = new Map();
    const sortBtns = new Map();

    const paint = () => {
      const hasFilter = Object.values(peerFilter).some((v) => String(v).trim() !== '');
      clearBtn.hidden = !hasFilter;
      for (const [key, label] of PEER_SORT_COLS) {
        const active = peerSort.key === key;
        ths.get(key).setAttribute('aria-sort', active ? (peerSort.dir === 'asc' ? 'ascending' : 'descending') : 'none');
        sortBtns.get(key).textContent = active ? `${label} ${peerSort.dir === 'asc' ? '↑' : '↓'}` : label;
      }
      const shown = filterSortPeers(all, {
        sortKey: peerSort.key,
        sortDir: peerSort.dir,
        maxPe: parseOpt(peerFilter.maxPe),
        maxPb: parseOpt(peerFilter.maxPb),
        minRoe: parseOpt(peerFilter.minRoe),
      });
      const names = shown.map((x) => x.stock.t);
      countEl.textContent = `Hiện ${shown.length}/${all.length} mã`;
      tbody.replaceChildren(...(shown.length ? shown.map(({ stock: s }) => h('tr', s.t === stock.t ? { class: 'me' } : null,
        h('th', { scope: 'row' }, s.t === stock.t ? h('b', null, s.t)
          : h('button', { class: 'tkr-go', type: 'button', 'aria-label': `Mở trang phân tích ${s.t}`, onclick: () => ctx.openTicker(s.t, { name: 'Mã cùng ngành', list: names }) }, s.t)),
        h('td', null, fin(s.mc) ? fmtNum(s.mc / 1e9) : DASH), num(s, 'pe'), num(s, 'pb', 2), num(s, 'roe')))
        : [h('tr', null, h('td', { colspan: 5, class: 'sub' }, 'Không có mã nào khớp bộ lọc.'))]));
    };

    const filterField = (key, label, aria) => {
      const inp = h('input', {
        type: 'number', inputmode: 'decimal', step: 'any', 'aria-label': aria, placeholder: '—',
        oninput: () => { peerFilter[key] = inp.value; paint(); },
      });
      inp.value = peerFilter[key];
      inputs[key] = inp;
      return h('label', { class: 'peer-flt' }, h('span', null, label), inp);
    };

    const headCols = PEER_SORT_COLS.map(([key, label, defDir]) => {
      const btn = h('button', { type: 'button', class: 'sort-th', onclick: () => {
        peerSort = peerSort.key === key ? { key, dir: peerSort.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: defDir };
        paint();
      } }, label);
      const th = h('th', { scope: 'col' }, btn);
      ths.set(key, th);
      sortBtns.set(key, btn);
      return th;
    });

    const { count: medCount, medians } = peerMedians(dataset, stock.f.indId, PEER_METRICS.map(([m]) => m));
    const valRows = peerRows(stock.f, medians);
    const valBlock = valRows.length ? [
      h('h4', { class: 'fund-h' }, 'So với trung vị ngành'),
      peerTable(stock.t, valRows),
      foot(stock.f.indId ? `Trung vị tính trên ${medCount} mã cùng ngành đã quét, gồm cả ${stock.t}, không phải toàn thị trường, nên có thể lệch với số trên TCInvest. ` : 'Chưa rõ ngành của mã này. ',
        `Cần ít nhất ${MIN_PEERS} mã có số. Trung vị bỏ qua P/E, P/B, EV/EBITDA, PEG không dương. Cao hay thấp hơn ngành chưa nói lên đắt hay rẻ.`),
    ] : [];

    paint();
    return foldCard('peers', 'Mã cùng ngành', `${stock.f.ind ? `${stock.f.ind}: ` : ''}${total} mã, ${stock.t} đứng thứ ${own.rank} về vốn hoá`,
      ...valBlock,
      h('div', { class: 'peer-filters' },
        filterField('maxPe', 'P/E ≤', 'Lọc P/E tối đa'),
        filterField('maxPb', 'P/B ≤', 'Lọc P/B tối đa'),
        filterField('minRoe', 'ROE ≥', 'Lọc ROE tối thiểu'),
        clearBtn),
      countEl,
      h('div', { class: 'scroll' }, h('table', { class: 'peers same-ind' },
        h('thead', null, h('tr', null, h('th', { scope: 'col' }, 'Mã'), ...headCols)),
        tbody)),
      foot('Bấm tiêu đề cột để đổi thứ tự. P/E, P/B không dương thì bỏ trống và xếp cuối. Thứ tự này không nói mã nào tốt hơn.'),
      total > list.length ? h('button', { class: 'btn', type: 'button', onclick: () => ctx.filterIndustry(stock.f.indId, stock.f.ind) }, 'Lọc trong ngành này') : null);
  }

  function flowStrip(stock) {
    const f = tickerFlow(stock);
    if (!f) return null;
    const segs = [['up', f.up], ['flat', f.flat], ['down', f.down]].filter(([, p]) => fin(p) && p > 0);
    const pace = (v) => (fin(v) ? `${fmtNum(v, 2)}x` : DASH);
    const pct = (v) => (fin(v) ? `${fmtNum(v, 0)}%` : DASH);
    return h('div', { class: 'flow-strip', 'aria-label': 'Nhịp giao dịch' },
      h('div', { class: 'flow-strip-row' },
        h('span', { class: 'flow-strip-item' },
          h('span', { class: 'k' }, 'GTGD phiên '),
          h('b', null, pace(f.ratio)),
          fin(f.vsAvg) ? h('span', { class: ['flow-strip-sub', tone(f.vsAvg, 0)].filter(Boolean).join(' ') }, ` (${fmtPct(f.vsAvg, 0)} so TB20)`) : null),
        h('span', { class: 'flow-strip-item' },
          h('span', { class: 'k' }, '5p / 20p '),
          h('b', null, pace(f.flow5v20))),
        h('span', { class: 'flow-strip-item' },
          h('span', { class: 'k' }, 'Tăng / giảm '),
          h('b', null, fin(f.up) ? `${pct(f.up)} / ${pct(f.down)}` : DASH))),
      segs.length ? h('div', { class: 'flow-bar', 'aria-hidden': 'true' },
        segs.map(([cls, p]) => h('span', { class: `flow-seg ${cls}`, style: `flex:${p} 1 0` }))) : null);
  }

  function rrgCard(stock, dataset) {
    const ix = dataset.market?.vnindex;
    const initial = rrgForStock(stock, ix, { timeframe: rrgTf, trail: 8 });
    if (!initial && !rrgForStock(stock, ix, { timeframe: rrgTf === 'd' ? 'w' : 'd', trail: 8 })) return null;
    const titleEl = h('h3', { class: 'card-h' }, 'Sức mạnh tương đối (RRG)');
    const box = h('div', { class: 'rrg-box' });
    const tfs = [['d', 'Ngày'], ['w', 'Tuần']];
    const buttons = tfs.map(([k, label]) => h('button', { type: 'button', onclick: () => { rrgTf = k; paint(); } }, label));

    const paint = (pre = null) => {
      tfs.forEach(([k], i) => buttons[i].setAttribute('aria-pressed', String(k === rrgTf)));
      const own = pre ?? rrgForStock(stock, ix, { timeframe: rrgTf, trail: 8 });
      const lastDate = own?.points?.at(-1)?.date ?? null;
      titleEl.textContent = lastDate ? `Sức mạnh tương đối (RRG) · ${fmtDate(lastDate)}` : 'Sức mạnh tương đối (RRG)';
      if (!own) {
        box.replaceChildren(foot(`Chưa đủ dữ liệu khung ${rrgTf === 'w' ? 'tuần' : 'ngày'} để vẽ RRG.`));
        return;
      }
      const items = [{ id: stock.t, name: stock.t, ...own }];
      const sec = stock.f?.indId
        ? rrgForSectors(dataset, { timeframe: rrgTf, trail: 5 }).find((x) => x.id === stock.f.indId)
        : null;
      if (sec) {
        items.push({ id: `sec:${sec.id}`, name: sec.name, phase: sec.phase, label: sec.label, ratio: sec.ratio, mom: sec.mom, points: sec.points, secondary: true });
      }
      box.replaceChildren(
        h('div', { class: 'rrg-summary' },
          h('span', { class: RRG_CHIP[own.phase] ?? 'chip' }, own.label),
          h('span', { class: 'sub' }, `RS-Ratio ${fmtNum(own.ratio, 2)} · RS-Momentum ${fmtNum(own.mom, 2)}`),
          sec ? h('span', { class: 'sub' }, `Ngành ${sec.name}: ${sec.label}`) : null),
        rrgChart(items, { single: true, label: `Biểu đồ RRG ${stock.t} so với VN-Index` }));
    };

    paint(initial);
    return h('section', { class: 'card' },
      titleEl,
      h('div', { class: 'seg', role: 'group', 'aria-label': 'Khung thời gian' }, buttons),
      box,
      fold('rrg-help', 'fold', h('summary', null, 'Cách đọc'),
        foot('RRG so sánh xu hướng giá của mã với VN-Index theo 4 pha: Dẫn sóng (khoẻ hơn và còn mạnh lên), Hạ nhiệt (vẫn khoẻ hơn nhưng chậm lại), Suy yếu (yếu hơn và yếu thêm), Tăng nhiệt (yếu hơn nhưng đang bật lại). Đường nét đứt là ngành của mã (nếu đủ dữ liệu). Chỉ để quan sát, không phải lời khuyên mua bán.')));
  }

  function foreignCard(stock) {
    const series = cumulative(stock.fgn);
    if (series.length === 0) return card('Khối ngoại', foot('Chưa có số liệu khối ngoại.'));
    const lastYmd = stock.fgn.at(-1)?.[0];
    const lastIso = fin(lastYmd)
      ? `${Math.floor(lastYmd / 10000)}-${String(Math.floor((lastYmd % 10000) / 100)).padStart(2, '0')}-${String(lastYmd % 100).padStart(2, '0')}`
      : null;
    return card(`Khối ngoại ròng cộng dồn ${series.length} phiên${lastIso ? ` · đến ${fmtDate(lastIso)}` : ''}`,
      areaChart(series, { label: `Khối ngoại ròng cộng dồn ${stock.t}`, unit: 'tỉ' }),
      h('div', { class: 'kv' }, tickerForeignRows(stock.fgn).map((r) => kv(`${r.n} phiên (tỉ)`, h('span', { class: tone(r.sum) }, signedNum(r.sum))))),
      foot('Đơn vị tỉ đồng. Ước tính = KL ròng × giá đóng cửa từng phiên.'));
  }

  const fold = (key, cls, summary, ...kids) => h('details', { class: cls, open: opened.has(key), ontoggle: (e) => opened[e.currentTarget.open ? 'add' : 'delete'](key) }, summary, ...kids);
  // A card that shows its title and one line, and opens on tap.
  const foldCard = (key, title, line, ...kids) => half(h('section', { class: 'card fold-card' },
    fold(key, 'fold-box', h('summary', null, h('h3', { class: 'card-h' }, title), h('span', { class: 'sub' }, line)), ...kids)));

  // Buttons that scroll to a section further down; a folded one opens first.
  const at = (key, el) => { el?.setAttribute('data-sec', key); return el; };
  function jumpRow(sections) {
    const go = (key) => {
      clearSearch(); // a match list left open would cover the section
      const target = el.querySelector(`[data-sec="${key}"]`);
      if (!target) return;
      const folded = target.querySelector('.fold-box');
      if (folded) folded.open = true;
      target.setAttribute('tabindex', '-1');
      target.focus({ preventScroll: true });
      target.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth' });
    };
    return h('div', { class: 'jump', role: 'group', 'aria-label': 'Đi nhanh tới mục' },
      sections.map(([key, label]) => h('button', { class: 'chip', type: 'button', 'data-jump': key, onclick: () => go(key) }, label)));
  }

  function fundCards(stock, session) {
    const d = stock.d;
    const listed = listedSince(d);
    const f = { ...stock.f, divYield: divYield(stock.f.div, last(d.close), session, listed), stockDiv3y: shareDiv(stock.f.divShare, session, listed) };
    const own = ownershipRows(f);
    const years = f.divByYear && /^\d{4}/.test(session ?? '') ? divYearRows(f, Number(session.slice(0, 4)), closedDivYear(session) ?? undefined) : null;
    const pct = (v) => (v === null ? DASH : `${fmtNum(v, 1)}%`);
    const [cash, shares] = [pct(f.divYield), pct(f.stockDiv3y)];
    const bank = isBank(f);
    const rows = fundRows({ f, mc: stock.mc }).filter(([l]) => !(bank && BANK_METRICS.some(([, label]) => label === l)));
    const keys = KEY_TILES[bank ? 'bank' : 'other'];
    const more = rows.filter(([l]) => !keys.includes(l));
    const qLabel = formatQuarter(f.gq?.last);
    const tiles = (list) => h('div', { class: 'kv fund' }, list.map(([l, v]) => kv(l, v)));
    return [
      card('Chỉ số cơ bản', tiles(keys.map((k) => rows.find(([l]) => l === k))),
        foot(qLabel ? `BCTC ${qLabel}. ` : null, f.at != null && fin(f.at) ? `Cập nhật ${ictDate(f.at)}. ` : 'Chưa rõ ngày cập nhật. ', bank || f.netDebtEq == null ? null : 'Nợ vay ròng = nợ vay − tiền − đầu tư ngắn hạn; số âm là tiền nhiều hơn nợ vay.'),
        fold('more', 'fold', h('summary', null, `Xem thêm ${more.length} chỉ số`), tiles(more),
          foot('PEG = P/E ÷ tăng trưởng kép EPS 3 năm (gần bằng LNST kép 3 năm, chưa tính pha loãng). TT EPS % = EPS quý mới nhất so cùng kỳ.'))),
      foldCard('own', 'Sở hữu', `Nhà nước ${own.total}${own.orgTotal !== null ? ` · Tổ chức ${own.orgTotal}` : ''} · Nước ngoài ${own.foreign}`,
        h('div', { class: 'kv fund' },
          kv('Nhà nước (ước tính)', own.total),
          own.orgTotal !== null ? kv('Tổ chức (ước tính)', own.orgTotal) : null,
          kv('Nước ngoài', own.foreign)),
        own.holders.length ? h('ul', { class: 'own' }, own.holders.map((x) => h('li', null, x))) : null,
        own.orgHolders.length ? h('h4', { class: 'fund-h' }, 'Tổ chức lớn') : null,
        own.orgHolders.length ? h('ul', { class: 'own' }, own.orgHolders.map((x) => h('li', null, x))) : null,
        foot(own.note)),
      foldCard('div', 'Cổ tức', `Tiền mặt 12 tháng ${cash} · Cổ phiếu 3 năm ${shares}`,
        h('div', { class: 'kv fund' }, kv('Tiền mặt 12 tháng / giá', cash),
          kv('Cổ phiếu 3 năm', shares)),
        years ? h('div', { class: 'scroll' }, h('table', { class: 'divy' },
          h('thead', null, h('tr', null, ['Năm', 'Tiền mặt %', 'Cổ phiếu %'].map((x) => h('th', { scope: 'col' }, x)))),
          h('tbody', null, years.map((r) => h('tr', null, h('td', null, r.label), h('td', null, r.cash), h('td', null, r.stock)))))) : null,
        foot('Theo năm tài chính được chia, % mệnh giá 10.000đ. Nguồn TCBS có thể thiếu đợt cổ phiếu thưởng.')),
    ];
  }

  function notesCard({ scores, flags, notes, history }) {
    const rest = SCORES.filter(([k]) => scores[k].reasons.length > SHOWN);
    const histBlock = history?.checked > 0
      ? [
        h('h4', null, `Lịch sử lọt bộ lọc (${history.checked} phiên gần nhất)`),
        history.entries.length > 0
          ? h('ul', { class: 'foot-list auto-notes' }, history.entries.slice(0, 5).map((e) => h('li', null, h('b', null, `${fmtDate(e.date).slice(0, 5)}: `), e.sets.join(', '))))
          : foot(`Chưa lọt bộ lọc mẫu nào trong ${history.checked} phiên gần nhất.`),
      ]
      : [];
    const el = card('Nhận xét',
      h('div', { class: 'scores' }, SCORES.map(([k, name, hint]) => scoreRow(name, hint, scores[k]))),
      fold('why', 'fold', h('summary', null, 'Lý do khác và cách chấm'),
        rest.map(([k, name]) => [h('h4', null, `${name}: chấm trên ${scores[k].used}/${scores[k].total} tiêu chí`), reasonList(scores[k].reasons.slice(SHOWN))]).flat(),
        h('h4', null, 'Cách chấm'),
        foot('Mỗi tiêu chí được 0 đến 10 điểm, tăng dần theo số liệu. Điểm của phần là trung bình các tiêu chí có số liệu. Lỗ hay vốn chủ âm làm một chỉ số mất ý nghĩa thì tiêu chí đó được 0.'),
        foot('"Đạt" là tiêu chí được từ 6 điểm, "yếu" là từ 4 điểm trở xuống.'),
        foot('Có mức trần để số đẹp không che mất rủi ro lớn. Kỹ thuật tối đa 6 điểm khi giá đã cao hơn MA20 từ 15% hoặc giao dịch dưới 5 tỉ mỗi phiên, tối đa 4 điểm khi dưới 1 tỉ. Chất lượng tối đa 5 điểm khi kinh doanh chính góp dưới 50% lợi nhuận, trừ khi 5 năm liền có lãi khá đều. P/B thấp mà ROE dưới 8% thì không tính là rẻ.'),
        foot('Lãi 12 tháng qua từ gấp đôi bình quân 5 năm trở lên thì P/E và PEG chấm theo lãi bình quân. Lãi phần lớn từ ngoài kinh doanh chính thì chấm theo riêng kinh doanh chính, trừ khi 5 năm liền đều có lãi và năm thấp nhất từ 60% bình quân.'),
        foot('Từ 7,5 là Tốt, từ 6 là Khá, từ 4 là Trung bình, dưới 4 là Yếu. Không cộng ba điểm lại vì mỗi điểm trả lời một câu hỏi khác.')),
      flags.length ? h('h4', null, 'Cờ rủi ro') : null,
      flags.length ? h('ul', { class: 'foot-list auto-notes risk-flags' }, flags.map((x) => h('li', null, h('b', null, `${x.label}. `), x.text))) : null,
      notes.length ? h('h4', null, 'Lưu ý') : null,
      notes.length ? h('ul', { class: 'foot-list auto-notes' }, notes.map((x) => h('li', null, x))) : null,
      ...histBlock,
      foot('Các mốc là quy ước, chưa kiểm chứng bằng lịch sử giá. ', FOOTNOTE));
    el.className += ' scores-card';
    return el;
  }

  function pricePositionBox(stock, bars) {
    const pos = pricePosition(stock);
    if (!pos) return null;
    const tile = (label, v) => h('div', { class: 'kpi' },
      h('div', { class: 'k' }, label),
      h('div', { class: ['v', tone(v)].filter(Boolean).join(' ') }, fmtPct(v)));
    const hiLabel = pos.hasHistory ? 'Cách đỉnh lịch sử' : `Cách đỉnh ${bars} phiên`;
    const loLabel = pos.hasHistory ? 'Cách đáy lịch sử' : `Cách đáy ${bars} phiên`;
    return h('div', { class: 'price-pos' },
      h('p', { class: 'sub price-pos-h' }, 'Ngắn hạn (so MA ngày)'),
      h('div', { class: 'kpis' }, tile('MA20', pos.ma20Pct), tile('MA50', pos.ma50Pct), tile('MA200', pos.ma200Pct)),
      h('p', { class: 'sub price-pos-h' }, pos.hasHistory ? 'Dài hạn & Lịch sử' : `Dài hạn & ${bars} phiên`),
      h('div', { class: 'kpis' }, tile('MA200 tuần', pos.ma200wPct), tile(hiLabel, pos.fromHighPct), tile(loLabel, pos.fromLowPct)));
  }

  function page(stock, dataset) {
    const session = dataset.session?.date ?? null;
    const q = ctx.quotes().get(stock.t) ?? quoteOf(stock, session);
    const bars = Math.min(250, stock.d.close.length);
    const [figures, owners, dividends] = stock.f ? fundCards(stock, session) : [];
    const scores = scoreTicker({ stock, dataset });
    const flags = riskFlags(stock);
    const notes = [...tickerNotes({ stock, dataset, max: 5 }), flags.some((x) => x.id === 'peak') ? null : peakProfitNote(stock)].filter(Boolean);
    const history = tickerJournalHistory(ctx.journal?.(), stock.t, { sessions: 30 });
    // [key, button, card]: a card this stock does not have gets no button.
    const sections = [
      ['gia', 'Giá', card(`Giá ${bars} phiên`, priceChart(stock.d, { bars: 250, mas: [20, 50, 200], label: `Giá ${stock.t}` }),
        flowStrip(stock),
        pricePositionBox(stock, bars),
        foot('Chạm hoặc rê ngang để xem từng phiên. Trên bàn phím dùng phím ← →. KL là khối lượng.'))],
      ['nhan-xet', 'Nhận xét', notesCard({ scores, flags, notes, history })],
      ['rrg', 'RRG', rrgCard(stock, dataset)],
      ...(stock.f ? [
        ['ngan-hang', 'Ngân hàng', bankCard(stock, dataset)],
        ['tang-truong', 'Tăng trưởng', half(growthCard(stock.f))],
        ['bien-lai', 'Biên lãi', marginCard(stock.f)],
        ['cung-nganh', 'Cùng ngành', sameIndustryCard(stock, dataset)],
      ] : [['co-ban', 'Cơ bản', card('Số liệu cơ bản', foot('Chưa có số liệu cơ bản của mã này.'))]]),
      ['khoi-ngoai', 'Khối ngoại', foreignCard(stock)],
      ['co-ban', 'Cơ bản', figures], ['so-huu', 'Sở hữu', owners], ['co-tuc', 'Cổ tức', dividends],
    ].filter(([, , el]) => el);
    let paintCmp;
    const cmpToggle = h('button', {
      class: 'btn cmp-toggle', type: 'button', 'aria-expanded': String(cmpOpen),
      onclick: () => { cmpOpen = !cmpOpen; cmpErr = ''; paintCmp?.(); },
    }, 'So sánh');
    let paintAi;
    const aiToggle = h('button', {
      class: 'btn ghost ai-toggle', type: 'button', 'data-key': 'ai-toggle', 'aria-expanded': String(aiOpen),
      onclick: () => { aiOpen = !aiOpen; paintAi?.(); },
    }, 'Phân tích AI');

    const aiSection = () => {
      const qa = quickAssessment(stock, dataset, { scores, flags, history });
      let cfg = loadGeminiConfig();
      let loading = false;
      let aiErr = '';
      let cfgNotice = '';
      const cached = aiCache.get(stock.t);
      let replyText = cached?.text ?? '';
      let replyModel = cached?.model ?? '';

      const errEl = h('p', { class: 'err', role: 'alert' });
      const noticeEl = h('p', { class: 'sub ai-notice', role: 'status' });
      const replyEl = h('div', { class: 'ai-reply' });
      const askBtn = h('button', { class: 'btn primary', type: 'button', 'data-key': 'ask-gemini' }, 'Phân tích bằng Gemini');
      const copyBtn = h('button', {
        class: 'btn ghost', type: 'button', 'data-key': 'copy-ai',
        'aria-label': `Chép hồ sơ ${stock.t} cho AI`,
        onclick: async () => {
          const text = aiBriefText(stock, dataset, { scores, flags, notes, history });
          try {
            await navigator.clipboard.writeText(text);
            ctx.message?.(`Đã chép hồ sơ ${stock.t} cho AI — dán vào ChatGPT/Gemini để phân tích.`);
          } catch {
            ctx.message?.('Trình duyệt không cho chép. Thử lại sau.');
          }
        },
      }, 'Chép cho AI');

      const keyInp = h('input', {
        type: 'password', autocomplete: 'off', spellcheck: 'false',
        placeholder: 'Dán Gemini API key miễn phí (Google AI Studio)...',
        'aria-label': 'Gemini API key',
        value: cfg.apiKey,
      });
      const isPreset = (m) => GEMINI_MODELS.some((x) => x.id === m);
      const modelSel = h('select', { 'aria-label': 'Chọn model Gemini' },
        ...GEMINI_MODELS.map((m) => h('option', { value: m.id }, m.label)),
        h('option', { value: '__custom__' }, 'Model khác (tự nhập tên)...'));
      const modelInp = h('input', {
        type: 'text', autocomplete: 'off', spellcheck: 'false',
        placeholder: 'Tên model Gemini (vd: gemini-4-neon)',
        'aria-label': 'Tên model Gemini tuỳ chỉnh',
        value: cfg.model,
      });
      modelSel.value = isPreset(cfg.model) ? cfg.model : '__custom__';
      modelSel.addEventListener('change', () => {
        if (modelSel.value !== '__custom__') modelInp.value = modelSel.value;
      });
      modelInp.addEventListener('input', () => {
        const v = modelInp.value.trim();
        modelSel.value = isPreset(v) ? v : '__custom__';
      });

      const cfgSummary = h('summary', null, `Cài đặt Gemini (model: ${cfg.model})`);
      const cfgDetails = h('details', { class: 'fold ai-cfg' },
        cfgSummary,
        h('div', { class: 'ai-cfg-body' },
          h('label', { class: 'fld' }, h('span', null, 'API key Gemini (chỉ lưu trên máy bạn)'), keyInp),
          h('label', { class: 'fld' }, h('span', null, 'Model Gemini'), modelSel),
          h('label', { class: 'fld' }, h('span', null, 'Tên model dùng thực tế (sửa được khi Google ra bản mới)'), modelInp),
          h('div', { class: 'ai-cfg-act' },
            h('button', {
              class: 'btn primary', type: 'button', 'data-key': 'save-gemini',
              onclick: () => {
                const nextModel = normalizeModel(modelInp.value);
                saveGeminiConfig({ apiKey: keyInp.value, model: nextModel });
                cfg = loadGeminiConfig();
                keyInp.value = cfg.apiKey;
                modelInp.value = cfg.model;
                modelSel.value = isPreset(cfg.model) ? cfg.model : '__custom__';
                aiErr = '';
                cfgNotice = cfg.apiKey ? `Đã lưu API key và model ${cfg.model} trên máy này.` : `Đã lưu model ${cfg.model} (chưa có API key).`;
                paint();
              },
            }, 'Lưu cài đặt'),
            h('button', {
              class: 'btn ghost', type: 'button', 'data-key': 'clear-gemini',
              onclick: () => {
                clearGeminiKey();
                cfg = loadGeminiConfig();
                keyInp.value = '';
                aiErr = '';
                cfgNotice = 'Đã xoá API key khỏi máy này.';
                paint();
              },
            }, 'Xoá key')),
          noticeEl,
          foot('Lấy key miễn phí tại aistudio.google.com/apikey. Key chỉ lưu trong trình duyệt của bạn, không gửi lên GitHub.')));

      askBtn.addEventListener('click', async () => {
        if (loading) return;
        cfg = loadGeminiConfig();
        if (!cfg.apiKey) {
          cfgDetails.open = true;
          aiErr = 'Chưa có API key Gemini. Dán key miễn phí ở mục Cài đặt Gemini bên dưới (lưu 1 lần trên máy), hoặc dùng nút Chép cho AI.';
          paint();
          keyInp.focus();
          return;
        }
        loading = true;
        aiErr = '';
        paint();
        try {
          const prompt = aiBriefText(stock, dataset, { scores, flags, notes, history });
          const res = await askGemini({ apiKey: cfg.apiKey, model: cfg.model, prompt });
          replyText = res.text;
          replyModel = res.model;
          aiCache.set(stock.t, { text: replyText, model: replyModel });
        } catch (e) {
          aiErr = e?.message || 'Không gọi được Gemini. Thử lại sau.';
        } finally {
          loading = false;
          paint();
        }
      });

      const listBlock = (title, items, cls = '') => h('div', { class: `ai-grp ${cls}`.trim() },
        h('h4', { class: 'ai-sub' }, title),
        h('ul', { class: 'ai-list' }, items.map((t) => h('li', null, t))));

      const box = h('section', { class: 'card ai-box', 'aria-label': `Nhận định nhanh và phân tích AI cho ${stock.t}` },
        h('div', { class: 'ai-h' }, `Nhận định nhanh & AI · ${stock.t}`),
        qa ? h('div', { class: 'ai-local' },
          h('p', { class: 'ai-overview' }, qa.overview),
          listBlock('Điểm tựa', qa.strengths, 'ai-good'),
          listBlock('Điểm cần dè chừng', qa.cautions, 'ai-warn'),
          listBlock('Việc cần soi thêm', qa.checks)) : null,
        h('div', { class: 'ai-actions' }, askBtn, copyBtn),
        errEl,
        replyEl,
        cfgDetails,
        foot('Chỉ tổng hợp & phản biện theo số liệu hiện có, không phải lời khuyên mua bán hay giá mục tiêu.'));

      const paint = () => {
        box.hidden = !aiOpen;
        aiToggle.setAttribute('aria-expanded', String(aiOpen));
        askBtn.disabled = loading;
        askBtn.textContent = loading ? `Đang hỏi ${cfg.model}…` : (replyText ? 'Phân tích lại bằng Gemini' : 'Phân tích bằng Gemini');
        cfgSummary.textContent = `Cài đặt Gemini (model: ${cfg.model}${cfg.apiKey ? ' · đã lưu key' : ''})`;
        errEl.hidden = !aiErr;
        errEl.textContent = aiErr;
        noticeEl.hidden = !cfgNotice;
        noticeEl.textContent = cfgNotice;
        replyEl.hidden = !replyText;
        if (replyText) {
          const lines = replyText.split(/\n+/).map((l) => l.trim()).filter(Boolean);
          replyEl.replaceChildren(
            h('div', { class: 'ai-reply-h' },
              h('b', null, 'Phản biện từ Gemini'),
              h('span', { class: 'chip' }, replyModel || cfg.model)),
            h('div', { class: 'ai-reply-body' }, lines.map((l) => h('p', null, l))));
        } else {
          replyEl.replaceChildren();
        }
      };
      paint();
      return { box, paint };
    };

    const cmp = compareSection(stock, dataset, cmpToggle);
    paintCmp = cmp.paint;
    const ai = aiSection();
    paintAi = ai.paint;
    return [
      header(stock, q, cmpToggle, aiToggle),
      ai.box,
      cmp.box,
      jumpRow(sections),
      returns(stock, dataset.market),
      fold('returns', 'fold', h('summary', null, 'Cách đọc'),
        foot('Số lớn là mức tăng giảm của mã sau 5, 20, 60 phiên (khoảng 1 tuần, 1 tháng, 3 tháng). Dòng dưới là hơn hay kém VN-Index trong cùng thời gian. Ví dụ mã tăng 2%, VN-Index giảm 2,3% thì mã hơn 4,3 điểm %.')),
      ...sections.map(([key, , el]) => at(key, el)),
    ];
  }

  function render(arg) {
    const dataset = ctx.dataset();
    if (arg !== shownArg) {
      shownArg = arg;
      clearSearch(); // the message was about another search
      opened.delete('peers');
      peerSort = { key: 'mc', dir: 'desc' };
      peerFilter = { maxPe: '', maxPb: '', minRoe: '' };
      cmpOpen = false;
      cmpTargets = [];
      cmpErr = '';
      aiOpen = false;
    }
    const focusKey = document.activeElement?.getAttribute?.('data-key');
    const { stock, error: message } = arg ? findStock(dataset, arg) : {};
    let kids;
    const steps = stock && ctx.stepsOf(stock.t);
    if (!dataset) kids = [empty('Chưa có dữ liệu', 'Mở khoá dữ liệu để xem phân tích từng mã.')];
    else if (stock) {
      kids = page(stock, dataset);
      ctx.seen(stock.t);
    }
    else {
      const lists = pickers().filter(Boolean);
      const hint = lists.length ? 'Gõ mã vào ô trên, hoặc chọn mã bên dưới.' : 'Gõ mã vào ô trên.';
      kids = [empty(message ? 'Không tìm thấy mã' : 'Chọn một mã', message ?? hint), ...lists];
    }
    drawRecent(stock?.t, dataset);
    const place = arg ? ctx.backName() : null;
    backBtn.hidden = !place;
    backBtn.textContent = place ? `‹ ${place}` : '';
    if (place) backBtn.setAttribute('aria-label', place === 'Quay lại' ? place : `Quay lại ${place}`);
    // The page title scrolls away under this pinned block, so the block names the open ticker itself.
    stepBox.replaceChildren(...(steps ? [stepBar(steps, ctx.step, stock.t)] : stock ? [h('p', { class: 'steps-at' }, h('b', { class: 'steps-t' }, stock.t))] : []));
    body.replaceChildren(...kids.filter(Boolean));
    // Saving or stepping redraws the open tab: keep the keyboard focus on the button that was pressed.
    // At either end of the list that step button is off: the other one takes the focus.
    if (['follow', 'prev', 'next'].includes(focusKey)) {
      (el.querySelector(`[data-key="${focusKey}"]:enabled`) ?? el.querySelector('.steps .btn:enabled'))?.focus({ preventScroll: true });
    }
  }

  return { render };
}
