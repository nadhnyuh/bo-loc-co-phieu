// "Mã" tab: one stock on one page. Drawing only; the numbers come from ../dash/ticker.js and ../dash/stats.js.
import { h, fundRows, isBank, ownershipRows, divYearRows, tickerForeignRows } from './view.js';
import { priceChart, barChart, areaChart, signedNum } from './charts.js';
import { hasWatch } from './personal.js';
import { fin, last, quoteOf } from '../dash/stats.js';
import { peerMedians, peerGap, returnsVsIndex, cumulative, growthBars, hasQuarters, GROWTH_KEYS, MIN_PEERS } from '../dash/ticker.js';
import { divYield, shareDiv, listedSince } from '../shared/fund.js';
import { tickerNotes, FOOTNOTE } from '../screener/comment.js';
import { fmtNum, fmtPct, fmtDate } from '../shared/format.js';

const GROWTH_LABEL = { profit: 'LNST', revenue: 'Doanh thu', eps: 'EPS', roe: 'ROE' };
const PEER_METRICS = [['pe', 'P/E', 1], ['pb', 'P/B', 2], ['evEbitda', 'EV/EBITDA', 1], ['peg', 'PEG', 2], ['roe', 'ROE %', 1]];
const BANK_METRICS = [['npl', 'Nợ xấu %', 1], ['coverage', 'Bao phủ nợ xấu %', 0], ['nim', 'NIM %', 1], ['cir', 'CIR %', 1], ['ldr', 'LDR %', 1], ['loanGrowth', 'TT tín dụng %', 1]];
const DASH = '—';

// Colour follows the shown number: something that rounds to 0,0 has none.
export const tone = (x, digits = 1) => { const r = fin(x) ? Math.round(x * 10 ** digits) : 0; return r > 0 ? 'up' : r < 0 ? 'down' : null; };

export function gapText(gap) {
  if (!gap) return DASH;
  const digits = gap.points ? 1 : 0;
  const size = fmtNum(Math.abs(gap.diff), digits);
  if (tone(gap.diff, digits) === null) return 'ngang ngành';
  return `${gap.diff < 0 ? 'thấp hơn' : 'cao hơn'} ngành ${size}${gap.points ? ' điểm %' : '%'}`;
}

// Rows of the valuation table: { label, own, med, text }. A row without the stock's value and the median is left out.
export function peerRows(f, medians, metrics = PEER_METRICS) {
  return metrics.filter(([m]) => fin(f?.[m]) || fin(medians[m])).map(([m, label, digits]) => ({
    label, own: fmtNum(f?.[m], digits), med: fmtNum(medians[m], digits), text: gapText(peerGap(m, f?.[m], medians[m])),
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
const foot = (...t) => h('p', { class: 'foot' }, ...t);
const kv = (label, ...v) => h('div', null, h('b', null, label), ...v);
const ictDate = (ms) => fmtDate(new Date(ms + 7 * 3600 * 1000).toISOString().slice(0, 10));

export function mount(el, ctx) {
  let growth = 'profit'; // kept when another ticker is opened
  let shownArg; // address the page was last drawn for

  const error = h('p', { class: 'err', role: 'alert', id: 'ticker-err' });
  error.hidden = true;
  const input = h('input', {
    type: 'text', id: 'ticker-q', list: 'lookup-list', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false',
    maxlength: 10, placeholder: 'Ví dụ FPT', 'aria-describedby': 'ticker-err', oninput: () => { error.hidden = true; error.textContent = ''; },
  });
  const form = h('form', { class: 'form ticker-form', onsubmit: search },
    h('label', { class: 'fld' }, 'Tra mã', input), h('button', { class: 'btn primary', type: 'submit' }, 'Xem'));
  const body = h('div', { class: 'ticker-body' });
  el.replaceChildren(h('div', { class: 'card' }, form, error), body);

  function search(e) {
    e.preventDefault();
    const { stock, error: message } = findStock(ctx.dataset(), input.value);
    error.textContent = message ?? '';
    error.hidden = !message;
    if (!stock) return;
    input.value = '';
    input.blur?.(); // close the phone keyboard before the page changes
    ctx.openTicker(stock.t);
  }

  // ---- no ticker ----
  function pickers() {
    const data = ctx.personal();
    const known = new Set((ctx.dataset()?.stocks ?? []).filter((s) => s.d).map((s) => s.t));
    const group = (title, list) => {
      const names = [...new Set(list.map((x) => x.t))].filter((t) => known.has(t)).sort();
      return names.length === 0 ? null : card(title, h('div', { class: 'chips' },
        names.map((t) => h('button', { class: 'chip', type: 'button', onclick: () => ctx.openTicker(t) }, t))));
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

  function header(stock, q) {
    const f = stock.f ?? {};
    return h('section', { class: 'card ticker-head' },
      h('div', { class: 'ticker-top' },
        h('div', { class: 'main' }, h('h2', { class: 'tkr' }, stock.t),
          h('p', { class: 'sub' }, [f.name, f.ind, stock.ex].filter(Boolean).join(' · '))),
        followButton(stock.t)),
      h('p', { class: 'ticker-price' }, h('b', { class: 'num' }, fmtNum(q?.price)), ' ',
        h('span', { class: tone(q?.chgPct) }, `${signedNum(q?.chg, 0)} (${fmtPct(q?.chgPct)})`),
        q?.stale ? h('span', { class: 'chip warn' }, 'Chưa có giá phiên mới') : null),
      foot(q?.date ? `Giá đóng cửa ngày ${fmtDate(q.date)}, đơn vị đồng. Không phải giá trực tiếp.` : 'Chưa có giá.'));
  }

  const returns = (stock, market) => h('div', { class: 'kpis' }, returnsVsIndex(stock, market).map((r) => h('div', { class: 'kpi' },
    h('div', { class: 'k' }, `${r.n} phiên`),
    h('div', { class: ['v', tone(r.ret)].filter(Boolean).join(' ') }, fmtPct(r.ret)),
    h('div', { class: 's' }, 'So VN-Index: ', h('span', { class: tone(r.rel) }, r.rel === null ? DASH : `${signedNum(r.rel)} điểm %`)))));

  function growthCard(f) {
    if (!GROWTH_KEYS.some((k) => hasQuarters(f.gq, k))) return card('Tăng trưởng và ROE theo quý', foot('Chưa có số liệu theo quý.'));
    const bank = isBank(f);
    const box = h('div', { class: 'ticker-growth' });
    const buttons = GROWTH_KEYS.map((k) => h('button', { type: 'button', onclick: () => { growth = k; paint(); } }, GROWTH_LABEL[k]));
    const paint = () => {
      GROWTH_KEYS.forEach((k, i) => buttons[i].setAttribute('aria-pressed', String(k === growth)));
      const level = growth === 'roe';
      box.replaceChildren(
        barChart(growthBars(f.gq, growth), { unit: '%', signed: !level, label: level ? 'ROE theo quý' : `Tăng trưởng ${GROWTH_LABEL[growth]} so với cùng kỳ` }),
        level
          ? foot('ROE tại từng quý, TCBS tính trên lợi nhuận 4 quý gần nhất, nên không phải % tăng trưởng. Mới nhất ở bên phải.')
          : foot('% so với cùng quý năm trước. Mới nhất ở bên phải. "—" là thiếu số liệu, hoặc kỳ gốc không dương.',
            bank ? ' Với ngân hàng, doanh thu là tổng thu nhập hoạt động.' : null));
    };
    paint();
    return card('Tăng trưởng và ROE theo quý', h('div', { class: 'seg', role: 'group', 'aria-label': 'Chỉ tiêu' }, buttons), box);
  }

  const peerTable = (t, rows) => h('div', { class: 'scroll' }, h('table', { class: 'peers' },
    h('thead', null, h('tr', null, ['Chỉ số', t, 'Trung vị ngành', 'So sánh'].map((x) => h('th', { scope: 'col' }, x)))),
    h('tbody', null, rows.map((r) => h('tr', null, h('th', { scope: 'row' }, r.label), h('td', null, r.own), h('td', null, r.med), h('td', null, r.text))))));

  function bankCard(stock, dataset) {
    if (!isBank(stock.f)) return null;
    const { medians } = peerMedians(dataset, stock.f.indId, BANK_METRICS.map(([m]) => m), stock.t);
    return card('Chỉ số ngân hàng', peerTable(stock.t, peerRows(stock.f, medians, BANK_METRICS)),
      foot('Nợ xấu, CIR (chi phí trên thu nhập) càng thấp càng tốt. Bao phủ nợ xấu, NIM (biên lãi) càng cao càng tốt. LDR (cho vay trên tiền gửi) quá cao là căng thanh khoản. CASA và CAR: TCBS không cung cấp.'));
  }

  function peersCard(stock, dataset) {
    const f = stock.f;
    const { count, medians } = peerMedians(dataset, f.indId, PEER_METRICS.map(([m]) => m), stock.t);
    const rows = peerRows(f, medians);
    if (rows.length === 0) return card('Định giá so với ngành', foot('Chưa có số liệu.'));
    return card('Định giá so với ngành',
      peerTable(stock.t, rows),
      foot(f.indId ? `So với ${count} mã khác cùng ngành trong dữ liệu quét, không phải toàn thị trường. ` : 'Chưa rõ ngành của mã này. ',
        `Cần ít nhất ${MIN_PEERS} mã có số. Trung vị bỏ qua P/E, P/B, EV/EBITDA, PEG không dương. Cao hay thấp hơn ngành chưa nói lên đắt hay rẻ.`));
  }

  function foreignCard(stock) {
    const series = cumulative(stock.fgn);
    if (series.length === 0) return card('Khối ngoại', foot('Chưa có số liệu khối ngoại.'));
    return card(`Khối ngoại ròng cộng dồn ${series.length} phiên`,
      areaChart(series, { label: `Khối ngoại ròng cộng dồn ${stock.t}`, unit: 'tỉ' }),
      h('div', { class: 'kv' }, tickerForeignRows(stock.fgn).map((r) => kv(`${r.n} phiên (tỉ)`, h('span', { class: tone(r.sum) }, signedNum(r.sum))))),
      foot('Đơn vị tỉ đồng. Ước tính = KL ròng × giá đóng cửa từng phiên.'));
  }

  function fundCards(stock, session) {
    const d = stock.d;
    const listed = listedSince(d);
    const f = { ...stock.f, divYield: divYield(stock.f.div, last(d.close), session, listed), stockDiv3y: shareDiv(stock.f.divShare, session, listed) };
    const own = ownershipRows(f);
    const years = f.divByYear && /^\d{4}/.test(session ?? '') ? divYearRows(f, Number(session.slice(0, 4))) : null;
    return [
      card('Chỉ số cơ bản', h('div', { class: 'kv fund' }, fundRows({ f, mc: stock.mc }).filter(([l]) => !(isBank(f) && BANK_METRICS.some(([, label]) => label === l))).map(([l, v]) => kv(l, v))),
        foot(f.at != null && fin(f.at) ? `Cập nhật ${ictDate(f.at)}. ` : null, 'PEG = P/E ÷ tăng trưởng kép EPS 3 năm. TT EPS % = EPS quý mới nhất so cùng kỳ.')),
      card('Sở hữu', h('div', { class: 'kv fund' }, kv('Nhà nước (ước tính)', own.total), kv('Nước ngoài', own.foreign)),
        own.holders.length ? h('ul', { class: 'own' }, own.holders.map((x) => h('li', null, x))) : null, foot(own.note)),
      card('Cổ tức',
        h('div', { class: 'kv fund' }, kv('Tiền mặt 12 tháng / giá', f.divYield === null ? DASH : `${fmtNum(f.divYield, 1)}%`),
          kv('Cổ phiếu 3 năm', f.stockDiv3y === null ? DASH : `${fmtNum(f.stockDiv3y, 1)}%`)),
        years ? h('div', { class: 'scroll' }, h('table', { class: 'divy' },
          h('thead', null, h('tr', null, ['Năm', 'Tiền mặt %', 'Cổ phiếu %'].map((x) => h('th', { scope: 'col' }, x)))),
          h('tbody', null, years.map((r) => h('tr', null, h('td', null, r.label), h('td', null, r.cash), h('td', null, r.stock)))))) : null,
        foot('Theo năm tài chính được chia, % mệnh giá 10.000đ. Nguồn TCBS có thể thiếu đợt cổ phiếu thưởng.')),
    ];
  }

  function notesCard(stock) {
    const notes = tickerNotes({ stock });
    return card('Nhận xét', notes.length ? h('ul', { class: 'foot-list auto-notes' }, notes.map((x) => h('li', null, x))) : h('p', null, 'Không có lưu ý nào theo quy tắc.'),
      foot(FOOTNOTE));
  }

  function page(stock, dataset) {
    const session = dataset.session?.date ?? null;
    const q = ctx.quotes().get(stock.t) ?? quoteOf(stock, session);
    const bars = Math.min(250, stock.d.close.length);
    return [
      header(stock, q),
      returns(stock, dataset.market),
      card(`Giá ${bars} phiên`, priceChart(stock.d, { bars: 250, mas: [20, 50, 200], label: `Giá ${stock.t}` }),
        foot('Chạm hoặc rê ngang để xem từng phiên. Trên bàn phím dùng phím ← →. KL là khối lượng.')),
      ...(stock.f ? [bankCard(stock, dataset), growthCard(stock.f), peersCard(stock, dataset)] : [card('Số liệu cơ bản', foot('Chưa có số liệu cơ bản của mã này.'))]),
      foreignCard(stock),
      ...(stock.f ? fundCards(stock, session) : []),
      notesCard(stock),
    ];
  }

  function render(arg) {
    const dataset = ctx.dataset();
    if (arg !== shownArg) { shownArg = arg; error.hidden = true; error.textContent = ''; } // the message was about another search
    const focusKey = document.activeElement?.getAttribute?.('data-key');
    const { stock, error: message } = arg ? findStock(dataset, arg) : {};
    let kids;
    if (!dataset) kids = [empty('Chưa có dữ liệu', 'Mở khoá dữ liệu để xem phân tích từng mã.')];
    else if (stock) kids = page(stock, dataset);
    else kids = [empty(message ? 'Không tìm thấy mã' : 'Chọn một mã', message ?? 'Gõ mã vào ô trên, hoặc chọn mã bên dưới nếu có.'), ...pickers()];
    body.replaceChildren(...kids.filter(Boolean));
    // Saving redraws the open tab: keep the keyboard focus on the follow button.
    if (focusKey === 'follow') body.querySelector('[data-key="follow"]')?.focus({ preventScroll: true });
  }

  return { render };
}
