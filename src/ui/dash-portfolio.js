// "Danh mục" tab: drawing and forms only. Money maths and parsing are in ../dash/portfolio.js, saving in ./personal.js.
import { groupWhileTyping } from './number-input.js';
import { h } from './view.js';
import { newPid, exportPersonal, importPersonal, updateWatch, MAX_NOTE, DEFAULT_FEE, DEFAULT_SELL } from './personal.js';
import {
  valuePosition, pendingLots, summarize, sellPosition, addBuy, removeBuy, editPosition, tradeResult, tradeStats, readPositionForm, readSellForm, readSizeForm, applyDividend, pendingDividends, skipDividends, dividendLevel, readDividendForm, DIVIDEND_TAX_PCT, positionSize, floorLoss, FLOOR_DAYS, parseVnNumber, parseFeePct,
  formatVnInput, looksLikeThousands, TICKER_LIMIT_PCT, INDUSTRY_LIMIT_PCT, MIN_TRADES, MAX_FEE_PCT, EXIT_SHARE_PCT, LOT,
  restorePosition, restoreTrade, restoreBuy, tradesIn,
} from '../dash/portfolio.js';
import { BACKUP_KEY, readBackup, backupDue, exported, snoozed } from '../dash/backup.js';
import { fin } from '../dash/stats.js';
import { fmtNum, fmtPct, fmtDate } from '../shared/format.js';

const FIRST_TRADES = 20;
const PERIODS = [['all', 'Tất cả'], ['year', 'Năm nay'], ['90d', '90 ngày']];
const PERIOD_MIN_TRADES = 5;
const UNIT_ERROR = 'Nhập theo đồng, ví dụ 48350.';
const PRICE_NAMES = { entry: 'Giá mua', cost: 'Giá vốn', stop: 'Cắt lỗ', target: 'Chốt lời', price: 'Giá bán' };

const dayOf = (ms) => new Date(ms + 7 * 3600 * 1000).toISOString().slice(0, 10); // Indochina time
const today = () => dayOf(Date.now());
const pendingOf = (p, ctx) => pendingLots(p, ctx.dataset()?.market?.vnindex?.date ?? [], Date.now());
const arrival = (day) => (day === today() ? 'chiều nay' : `chiều ${fmtDate(day).slice(0, 5)}`);
const money = (x) => fmtNum(x, Number.isInteger(x) ? 0 : 2);
const price = (x) => (fin(x) ? fmtNum(Math.round(x)) : '—'); // whole đồng: an average cost can carry a fraction, nobody trades one
// Big amounts shortened for the headline numbers; the full figure is always printed next to them.
const short = (x) => {
  if (!fin(x)) return '—';
  const abs = Math.abs(x);
  if (abs >= 1e9) return `${fmtNum(abs / 1e9, 2)} tỉ`;
  return abs >= 1e6 ? `${fmtNum(abs / 1e6, 1)} tr` : fmtNum(abs);
};
const signOf = (x) => (Math.round(x) > 0 ? '+' : Math.round(x) < 0 ? '−' : '');
const signed = (x, body = fmtNum) => (fin(x) ? `${signOf(x)}${body(Math.abs(x))}` : '—');
// Colour follows the printed sign, so a value that rounds to 0 stays neutral.
const tone = (text) => (text.startsWith('+') ? 'up' : text.startsWith('−') ? 'down' : '');
const cls = (...names) => names.filter(Boolean).join(' ');
const chip = (kind, text) => h('span', { class: `chip ${kind}` }, text);
const title = (text) => h('div', { class: 'card-h', role: 'heading', 'aria-level': '2' }, text);
const kpi = (label, text, sub, plain = false) => h('div', { class: 'kpi' },
  h('div', { class: 'k' }, label), h('div', { class: cls('v', !plain && tone(text)) }, text),
  sub ? h('div', { class: 's' }, sub) : null);
const whole = (text) => h('span', { class: 'nw' }, text); // breaks before or after, never inside
const button = (text, onclick, kind = '', attrs = {}) => h('button', { type: 'button', class: cls('btn', kind), onclick, ...attrs }, text);

let formCount = 0;
// A form whose DOM node lives across redraws, so typed text and errors stay. `sync` refreshes only untouched fields.
function makeForm({ fields, submitText, onSubmit, onInput, extra = [] }) {
  const id = `pf${formCount += 1}`;
  const parts = {};
  const dirty = new Set();
  const setError = (key, text) => {
    const { input, error } = parts[key];
    error.textContent = text ?? '';
    input.classList.toggle('bad', Boolean(text));
    if (text) input.setAttribute('aria-invalid', 'true'); else input.removeAttribute('aria-invalid');
  };
  const nodes = fields.map(({ key, label, group, ...attrs }) => {
    const error = h('span', { class: 'err', role: 'alert', id: `${id}-${key}` });
    const input = h('input', {
      type: 'text', autocomplete: 'off', name: key, 'aria-describedby': `${id}-${key}`, ...attrs,
      oninput: () => { dirty.add(key); setError(key, null); onInput?.(form); },
    });
    if (group) groupWhileTyping(input);
    parts[key] = { input, error };
    return h('label', { class: 'fld' }, label, input, error);
  });
  const node = h('form', { class: 'form', novalidate: true, onsubmit: (e) => { e.preventDefault(); onSubmit(form); } },
    nodes, extra, h('button', { class: 'btn primary', type: 'submit' }, submitText));
  const form = {
    node, dirty,
    read: () => Object.fromEntries(Object.entries(parts).map(([k, p]) => [k, p.input.value])),
    sync(values) {
      for (const [k, v] of Object.entries(values)) if (!dirty.has(k) && parts[k].input.value !== v) parts[k].input.value = v;
    },
    reset(values) {
      dirty.clear();
      for (const k of Object.keys(parts)) { parts[k].input.value = values[k] ?? ''; setError(k, null); }
    },
    // -> true when there was an error; the first wrong field gets the focus.
    fail(errors) {
      const keys = Object.keys(parts).filter((k) => errors[k]);
      for (const k of Object.keys(parts)) setError(k, errors[k]);
      if (keys.length) parts[keys[0]].input.focus();
      return keys.length > 0;
    },
    focus: (key) => parts[key].input.focus(),
  };
  return form;
}

const lotFields = (withTicker) => [
  withTicker && { key: 't', label: 'Mã', list: 'lookup-list', maxlength: '10', autocapitalize: 'characters', spellcheck: 'false', placeholder: 'FPT' },
  { key: 'qty', label: 'Số lượng (cp)', inputmode: 'decimal', group: true, placeholder: '1.000' },
  { key: 'cost', label: 'Giá vốn (đồng/cp)', inputmode: 'decimal', group: true, placeholder: '48.350' },
  { key: 'date', label: 'Ngày mua', type: 'date' },
  { key: 'stop', label: 'Cắt lỗ (đồng/cp)', inputmode: 'decimal', group: true, placeholder: 'Có thể bỏ trống' },
  { key: 'target', label: 'Chốt lời (đồng/cp)', inputmode: 'decimal', group: true, placeholder: 'Có thể bỏ trống' },
  { key: 'note', label: 'Ghi chú', maxlength: String(MAX_NOTE) },
].filter(Boolean);
const lotText = (p) => ({
  qty: formatVnInput(p.qty), cost: formatVnInput(p.cost), date: p.date, stop: formatVnInput(p.stop), target: formatVnInput(p.target), note: p.note,
});

export function mount(el, ctx) {
  const open = new Map(); // lot id -> 'info' | 'edit' | 'sell' | 'divi'
  const forms = new Map(); // `edit:id` / `sell:id` / `divi:id` -> form
  const openBuys = new Set(); // lot ids whose purchase list is unfolded
  const undoable = new Map(); // lot id -> the last dividend applied on this page, to take it back
  let allTrades = false;
  let period = 'all'; // of the sold trades
  let unwritten = null; // backup times that storage refused: kept for this page only
  let adding = false; // the add form was asked for, or is being used
  let editingCash = false;

  const quotes = () => ctx.quotes() ?? new Map();
  const quoteFor = (t) => quotes().get(t) ?? null;
  const fees = () => ctx.personal().settings; // { feePct, sellPct? }
  const feeInputs = (s = fees()) => ({ fee: formatVnInput(s.feePct), sell: formatVnInput(s.sellPct ?? s.feePct) });
  let shownOrder = []; // tickers as listed
  const lotOf = (id) => ctx.personal().positions.find((p) => p.id === id);

  // Prices typed in thousands: ask once, and mark the field when the answer is no.
  function unitsOk(form, ticker, values, reference) {
    for (const [key, name] of Object.entries(PRICE_NAMES)) {
      const v = values[key];
      const noPrice = !quoteFor(ticker) && v < 1000 && v > 0; // nothing to compare with: hardly any stock trades under 1.000 đồng
      if (!looksLikeThousands(v, reference) && !noPrice) continue;
      const question = `${name} ${money(v)} đồng${noPrice ? '' : `, trong khi giá tham chiếu là ${price(reference)} đồng`}. Đơn vị có đúng là đồng không?`;
      if (!window.confirm(question)) { form.fail({ [key]: UNIT_ERROR }); return false; }
    }
    return true;
  }

  // ---- (1) totals ----
  const totals = h('div', { class: 'card' });
  const cashErr = h('span', { class: 'err', role: 'alert' });
  const clearCashErr = () => {
    cashErr.textContent = '';
    cashInput.classList.toggle('bad', false);
    cashInput.removeAttribute('aria-invalid');
  };
  const cashInput = h('input', {
    type: 'text', inputmode: 'decimal', autocomplete: 'off', name: 'cash', 'data-key': 'cash',
    placeholder: '0', 'aria-label': 'Tiền mặt chờ mua (đồng)',
    oninput: clearCashErr,
  });
  groupWhileTyping(cashInput);
  function saveCash() {
    const text = cashInput.value.trim();
    const parsed = text === '' ? { value: 0, error: null } : parseVnNumber(text);
    if (parsed.error || parsed.value < 0) {
      cashErr.textContent = 'Nhập số tiền không âm. Ví dụ: 50.000.000.';
      cashInput.classList.toggle('bad', true);
      cashInput.setAttribute('aria-invalid', 'true');
      cashInput.focus();
      return;
    }
    const nextCash = Math.round(parsed.value);
    const data = ctx.personal();
    if (!ctx.savePersonal({ ...data, settings: { ...data.settings, cash: nextCash } })) return;
    editingCash = false;
    cashInput.value = nextCash > 0 ? formatVnInput(nextCash) : '';
    draw();
    ctx.message(nextCash > 0 ? `Đã lưu tiền mặt chờ mua: ${fmtNum(nextCash)} đ.` : 'Đã xoá tiền mặt chờ mua.');
  }
  const cashLabel = h('label', { class: 'pf-cash-label' }, 'Tiền mặt chờ mua (đ)', cashInput);
  const cashSave = h('button', { class: 'btn', type: 'submit', 'data-key': 'cash-save' }, 'Lưu');
  const cashCancel = button('Huỷ', () => {
    editingCash = false;
    clearCashErr();
    const curCash = fees().cash ?? 0;
    cashInput.value = curCash > 0 ? formatVnInput(curCash) : '';
    draw('cash-edit');
  }, 'ghost', { 'data-key': 'cash-cancel' });
  const cashRow = h('form', {
    class: 'pf-cash-row', novalidate: true,
    onsubmit: (e) => { e.preventDefault(); saveCash(); },
  }, cashLabel, cashSave, cashErr);
  function cashBlock(curCash) {
    if (curCash > 0 && !editingCash) {
      return h('div', {
        class: 'pf-cash-row', 'data-key': 'cash-summary',
        style: 'align-items:center;justify-content:space-between',
      },
      h('span', { class: 'pf-cash-label' }, `Tiền mặt chờ mua: ${fmtNum(curCash)} đ`),
      button('Sửa', () => {
        editingCash = true;
        clearCashErr();
        cashInput.value = formatVnInput(curCash);
        draw('cash');
      }, 'ghost', { 'data-key': 'cash-edit' }));
    }
    const wantCancel = curCash > 0;
    if (cashRow.contains(cashCancel) !== wantCancel) {
      cashRow.replaceChildren(...[cashLabel, cashSave, wantCancel ? cashCancel : null, cashErr].filter(Boolean));
    }
    return cashRow;
  }

  function drawTotals(sum) {
    const dataset = ctx.dataset();
    totals.hidden = false;
    const cashNode = cashBlock(sum.cash);
    if (!dataset) {
      totals.replaceChildren(h('div', { class: 'empty' }, h('h3', null, 'Chưa có dữ liệu giá'),
        h('p', null, 'Mở khoá dữ liệu bằng mật khẩu để tính lãi/lỗ. Vẫn thêm, sửa và sao lưu được.')), cashNode);
      return;
    }
    if (sum.count === 0 && !(sum.cash > 0)) {
      totals.replaceChildren(cashNode);
      return;
    }
    const session = dataset.session?.date;
    const pctSpan = (x) => {
      if (!fin(x)) return null;
      const text = fmtPct(x, 2);
      const t = tone(text);
      return t ? h('span', { class: t }, text) : text;
    };
    const dayNotes = [
      fin(sum.dayPnl) ? `${signed(sum.dayPnl)} đ` : null,
      pctSpan(sum.dayPct),
      sum.boughtInSession ? `${fmtNum(sum.boughtInSession)} mã có mua trong phiên` : null,
      sum.dayUnknown ? `chưa tính ${fmtNum(sum.dayUnknown)} mã` : null,
    ];
    const joinLine = (parts) => {
      const list = parts.filter(Boolean);
      return list.length ? list.flatMap((x, i) => (i ? [' · ', x] : [x])) : null;
    };
    const riskBox = sum.count > 0 && fin(sum.value) && (sum.belowMa200Count !== null || sum.flaggedCount !== null)
      ? h('div', { class: 'kv' },
        sum.belowMa200Count !== null ? h('div', { 'data-key': 'risk-ma200' },
          h('b', null, 'Dưới MA200'),
          h('span', sum.belowMa200Count > 0 ? { class: 'bad' } : null,
            `${fmtNum(sum.belowMa200Count)} mã · ${fmtNum(sum.belowMa200Pct, 1)}% giá trị CP`)) : null,
        sum.flaggedCount !== null ? h('div', { 'data-key': 'risk-flags' },
          h('b', null, 'Có cờ rủi ro'),
          h('span', sum.flaggedCount > 0 ? { class: 'bad' } : null,
            `${fmtNum(sum.flaggedCount)} mã · ${fmtNum(sum.flaggedPct, 1)}% giá trị CP`)) : null)
      : null;
    const notes = [
      sum.missing.length ? `Không có giá: ${sum.missing.join(', ')}. Chưa tính vào các con số trên.` : null,
      sum.stale ? `${fmtNum(sum.stale)} mã đang dùng giá phiên cũ.` : null,
      sum.noStop ? `${fmtNum(sum.noStop)} mã chưa đặt cắt lỗ nên không nằm trong số "Nếu chạm mọi cắt lỗ". Rủi ro thật lớn hơn.` : null,
      sum.stopsHit ? `${fmtNum(sum.stopsHit)} mã đã ở mức cắt lỗ hoặc thấp hơn. Bán lúc này có thể lỗ nhiều hơn số ước tính.` : null,
      sum.stopsMissing ? `${fmtNum(sum.stopsMissing)} mã có cắt lỗ nhưng không có giá, chưa tính.` : null,
    ].filter(Boolean);
    totals.replaceChildren(...[
      h('div', { class: 'kpis' },
        sum.cash > 0 ? kpi('Tổng vốn', short(sum.totalCapital), `${fmtNum(sum.totalCapital)} đ (tiền mặt ${fmtNum(sum.cashPct, 1)}%)`, true) : null,
        kpi('Tổng giá trị', short(sum.value), fin(sum.value) ? `${fmtNum(sum.value)} đ` : null, true),
        kpi('Lãi/lỗ tạm tính', signed(sum.gain, short), joinLine([
          fin(sum.gain) ? `${signed(sum.gain)} đ` : null, pctSpan(sum.gainPct),
          fin(sum.pnl) ? `bán hết lúc này còn ${signed(sum.pnl)} đ` : null,
        ])),
        kpi(session ? `Lãi/lỗ phiên ${fmtDate(session).slice(0, 5)}` : 'Lãi/lỗ trong phiên', signed(sum.dayPnl, short), joinLine(dayNotes)),
        kpi('Nếu chạm mọi cắt lỗ', signed(sum.atStops, short), joinLine([
          fin(sum.atStops) ? `${signed(sum.atStops)} đ so với vốn` : null,
          fin(sum.atStopsPct) ? h('span', { class: 'nw' }, pctSpan(sum.atStopsPct), ' tổng vốn') : null,
          sum.noStop ? `chưa tính ${fmtNum(sum.noStop)} mã chưa đặt cắt lỗ` : null,
        ]))),
      riskBox,
      cashNode,
      notes.length ? h('div', { class: 'pf-warn' }, notes.map((x) => h('p', null, x))) : null,
    ].filter(Boolean));
  }

  // ---- (2) holdings ----
  const holdings = h('div', { class: 'card' });
  function editForm(id) {
    return makeForm({
      fields: lotFields(false), submitText: 'Lưu',
      onSubmit(form) {
        const lot = lotOf(id);
        if (!lot) return;
        const read = readPositionForm({ ...form.read(), t: lot.t }, { today: today() });
        const typed = (obj) => Object.fromEntries(Object.entries(obj).filter(([k]) => form.dirty.has(k)));
        const patch = typed(read.value);
        if (form.fail(typed(read.errors))) return;
        const changed = Object.fromEntries(Object.entries(patch).filter(([k, v]) => v !== lot[k]));
        if (!unitsOk(form, lot.t, changed, quoteFor(lot.t)?.price ?? patch.cost ?? lot.cost)) return;
        const data = ctx.personal();
        if (!ctx.savePersonal({ ...data, positions: data.positions.map((p) => (p.id === id ? editPosition(p, patch) : p)) })) return;
        close(id, 'edit');
        ctx.message(`Đã lưu ${lot.t}.`);
      },
    });
  }
  function sellForm(id) {
    const preview = h('p', { class: 'foot' });
    const show = (form) => {
      const lot = lotOf(id);
      const typed = form.read();
      const qty = parseVnNumber(typed.qty).value;
      const { pnl, pnlPct } = tradeResult({ qty, cost: lot?.cost, sell: parseVnNumber(typed.price).value, ...fees() });
      preview.textContent = fin(pnl) && qty <= lot.qty ? `Ước tính sau phí và thuế: ${signed(pnl)} đ (${fmtPct(pnlPct, 2)}).` : 'Ước tính sau phí và thuế: —';
    };
    const form = makeForm({
      fields: [
        { key: 'qty', label: 'Số lượng bán (cp)', inputmode: 'decimal', group: true },
        { key: 'price', label: 'Giá bán (đồng/cp)', inputmode: 'decimal', group: true },
        { key: 'date', label: 'Ngày bán', type: 'date' },
      ],
      submitText: 'Ghi lệnh bán', extra: [preview], onInput: show,
      onSubmit() {
        const lot = lotOf(id);
        if (!lot) return;
        const { value, errors } = readSellForm(form.read(), { lot, today: today() });
        if (form.fail(errors) || !unitsOk(form, lot.t, { price: value.price }, quoteFor(lot.t)?.price ?? lot.cost)) return;
        let next = null;
        try { next = sellPosition(ctx.personal(), id, { ...value, ...fees(), tradeId: newPid() }); } catch (err) {
          form.fail({ [['qty', 'price', 'date'].includes(err.code) ? err.code : 'qty']: err.message });
          return;
        }
        if (!ctx.savePersonal(next)) return;
        const { pnl, pnlPct } = tradeResult(next.trades[next.trades.length - 1]);
        close(id, 'sell');
        ctx.message(`Đã ghi bán ${money(value.qty)} ${lot.t}: ${signed(pnl)} đ (${fmtPct(pnlPct, 2)}).`);
      },
    });
    form.show = () => show(form);
    return form;
  }
  const watchOf = (t) => ctx.personal().watch.find((w) => w.t === t);
  const divText = (d) => [d.cash ? `${money(d.cash)} đ/cp` : null, d.pct ? `${money(d.pct)}% cổ phiếu` : null].filter(Boolean).join(' + ');
  function dividendForm(id) {
    const preview = h('div', { class: 'pf-preview', role: 'status' });
    const box = h('input', { type: 'checkbox', checked: true, onchange: () => show(form) });
    const adjust = h('label', { class: 'chk' }, box, ' Chỉnh cả cắt lỗ, chốt lời và mức báo Theo dõi');
    const hasLevels = (lot) => { const w = watchOf(lot.t); return [lot.stop, lot.target, w?.above, w?.below].some(fin); };
    const apply = (lot, value) => {
      const levels = box.checked;
      const w = levels ? watchOf(lot.t) : null;
      const watch = w && (fin(w.above) || fin(w.below)) ? { above: dividendLevel(w.above, value), below: dividendLevel(w.below, value) } : null;
      return { ...applyDividend(lot, value, { levels }), watch };
    };
    const change = (name, from, to, unit = '') => (from === to ? null : h('p', null, `${name}: ${from} → `, h('b', null, to), unit));
    function show() {
      const lot = lotOf(id);
      if (!lot) return;
      adjust.hidden = !hasLevels(lot);
      const { value, errors } = readDividendForm(form.read(), { lot, today: today() });
      if (Object.keys(errors).length) {
        preview.replaceChildren(h('p', null, 'Nhập ngày và số tiền hoặc % để xem trước kết quả.'));
        return;
      }
      let next = null;
      try { next = apply(lot, value); } catch (err) { preview.replaceChildren(h('p', null, err.message)); return; }
      const { position, eligible, added, received, watch } = next;
      const w = watchOf(lot.t);
      const session = ctx.dataset()?.session?.date;
      const soldLater = ctx.personal().trades.some((x) => x.t === lot.t && x.sellDate >= value.date && x.date < value.date);
      preview.replaceChildren(...[
        change('Số lượng', money(lot.qty), money(position.qty), ' cp'),
        change('Giá vốn', price(lot.cost), price(position.cost), ' đ'),
        change('Cắt lỗ', price(lot.stop), price(position.stop), ' đ'),
        change('Chốt lời', price(lot.target), price(position.target), ' đ'),
        watch ? change('Báo khi vượt', price(w.above), price(watch.above), ' đ') : null,
        watch ? change('Báo khi thủng', price(w.below), price(watch.below), ' đ') : null,
        received > 0 ? h('p', null, `Tiền nhận sau thuế: ${price(received)} đ.`) : null,
        eligible < lot.qty ? h('p', null, `Chỉ ${money(eligible)} cp mua trước ngày này được nhận.`) : null,
        value.pct && !added ? h('p', null, 'Số cổ phiếu thưởng chưa đủ 1 cp nên không cộng thêm.') : null,
        added ? h('p', null, `${money(added)} cp mới thường vài tuần sau mới về tài khoản, chưa về thì chưa bán được.`) : null,
        soldLater ? h('p', null, 'Bạn đã ghi bán mã này từ ngày đó trở đi. Phần đã bán không được cộng cổ tức ở đây, nên kết quả có thể thiếu so với tài khoản.') : null,
        session && value.date > session ? h('p', null, `Giá trong app mới tới phiên ${fmtDate(session)}, trước ngày này, nên lãi/lỗ sẽ lệch cho tới lượt quét sau.`) : null,
      ].filter(Boolean));
    }
    const form = makeForm({
      fields: [
        { key: 'date', label: 'Ngày không hưởng quyền', type: 'date' },
        { key: 'cash', label: 'Tiền mặt (đồng/cp)', inputmode: 'decimal', group: true, placeholder: 'Có thể bỏ trống' },
        { key: 'pct', label: 'Cổ phiếu thưởng (%)', inputmode: 'decimal', placeholder: 'Có thể bỏ trống' },
        { key: 'tax', label: 'Thuế trên tiền mặt (%)', inputmode: 'decimal' },
      ],
      submitText: 'Ghi cổ tức', onInput: show,
      extra: [h('p', { class: 'foot' }, 'Cổ tức tiền mặt 10% là 1.000 đồng/cp (tính trên mệnh giá 10.000). Cổ phiếu 10% là cứ 100 cp được thêm 10 cp; tách 1 thành 2 thì nhập 100.'), adjust, preview],
      onSubmit() {
        const lot = lotOf(id);
        if (!lot) return;
        const { value, errors } = readDividendForm(form.read(), { lot, today: today() });
        if (form.fail(errors)) return;
        let next = null;
        try { next = apply(lot, value); } catch (err) { form.fail({ [err.code === 'none' ? 'date' : 'cash']: err.message }); return; }
        if (value.cash !== null && value.cash < 100
          && !window.confirm(`Tiền mặt chỉ ${money(value.cash)} đồng mỗi cổ phiếu. Đơn vị có đúng là đồng không? (10% là 1.000 đồng)`)) {
          form.fail({ cash: 'Nhập theo đồng, ví dụ 1000.' });
          return;
        }
        const twin = lot.divs?.find((d) => d.date === value.date);
        if (twin && !window.confirm(`${lot.t} đã ghi cổ tức ngày ${fmtDate(twin.date)}: ${divText(twin)}. Vẫn ghi thêm ${divText(value)}?`)) return;
        const data = ctx.personal();
        const before = { position: lot, watch: watchOf(lot.t) };
        let saved = { ...data, positions: data.positions.map((p) => (p.id === id ? next.position : p)) };
        if (next.watch) saved = updateWatch(saved, lot.t, next.watch);
        if (!ctx.savePersonal(saved)) return;
        undoable.set(id, { before, after: JSON.stringify(lotOf(id)), watch: next.watch });
        close(id, 'divi');
        ctx.message(`Đã ghi cổ tức ${lot.t}: nay có ${money(next.position.qty)} cp, giá vốn ${price(next.position.cost)}.`);
      },
    });
    form.node.classList.add('pf-divi');
    form.show = show;
    return form;
  }
  // Only while nothing else changed the position; a watch level edited since then is left alone.
  const canUndo = (p) => undoable.get(p.id)?.after === JSON.stringify(p);
  function undoDividend(p) {
    const lot = lotOf(p.id);
    if (!lot || !canUndo(lot)) { draw(); return; }
    const { before, watch } = undoable.get(p.id);
    const data = ctx.personal();
    let saved = { ...data, positions: data.positions.map((x) => (x.id === p.id ? before.position : x)) };
    const now = watchOf(lot.t);
    if (watch && now) {
      const back = Object.fromEntries(['above', 'below'].filter((k) => now[k] === watch[k]).map((k) => [k, before.watch[k]]));
      saved = updateWatch(saved, lot.t, back);
    }
    if (!ctx.savePersonal(saved)) return;
    undoable.delete(p.id);
    draw(`divi:${p.id}`);
    ctx.message(`Đã hoàn tác cổ tức ${lot.t}: ${money(before.position.qty)} cp, giá vốn ${price(before.position.cost)}.`);
  }
  function close(id, mode) {
    forms.delete(`${mode}:${id}`);
    if (lotOf(id)) open.set(id, 'info'); else open.delete(id);
    draw(`row:${id}`);
  }
  function formFor(mode, p) {
    const key = `${mode}:${p.id}`;
    if (!forms.has(key)) forms.set(key, { edit: editForm, sell: sellForm, divi: dividendForm }[mode](p.id));
    const form = forms.get(key);
    form.sync(mode === 'edit' ? lotText(p) : mode === 'divi' ? { tax: formatVnInput(DIVIDEND_TAX_PCT) } : { qty: formatVnInput(p.qty), price: formatVnInput(quoteFor(p.t)?.price), date: today() });
    form.show?.();
    return form;
  }
  function removeLot(p) {
    if (!window.confirm(`Xoá ${p.t} (${money(p.qty)} cp) khỏi danh mục? Không ghi vào lệnh đã bán.`)) return;
    const data = ctx.personal();
    const index = data.positions.findIndex((x) => x.id === p.id);
    const gone = data.positions[index];
    if (!ctx.savePersonal({ ...data, positions: data.positions.filter((x) => x.id !== p.id) })) return;
    draw();
    if (gone) offerUndo(`Đã xoá ${gone.t} khỏi danh mục.`, (current) => restorePosition(current, gone, index), `Không hoàn tác được: danh mục đã có lại ${gone.t}.`);
  }
  // Undo works on the data as it is at that moment: a sync or another edit may have changed it since the deletion.
  function offerUndo(text, restore, refusal) {
    ctx.message(text, {
      label: 'Hoàn tác',
      run() {
        const next = restore(ctx.personal());
        if (!next) ctx.message(refusal);
        else if (ctx.savePersonal(next)) draw();
      },
    });
  }
  function removeLine(id, line) {
    const what = `lần mua ngày ${fmtDate(line.date)}: ${money(line.qty)} cp giá ${price(line.cost)}`;
    // Read the position again: it may have changed since the row was drawn, also while the question was open.
    const without = () => {
      const lot = lotOf(id);
      try {
        if (lot) return removeBuy(lot, line);
        window.alert('Mã này không còn trong danh mục.');
      } catch (e) {
        window.alert(e.code === 'qty' ? `${e.message} Dùng nút Sửa để nhập lại số lượng và giá vốn, hoặc nút Xoá cả mã.` : e.message);
      }
      draw();
      return null;
    };
    const ask = without();
    if (!ask) return;
    const next = ask.position;
    const note = ask.estimated ? ' Các lần mua không khớp hẳn giá vốn hiện tại (có thể đã bán xen giữa), nên giá vốn này chỉ là ước tính. Sai thì chỉnh bằng nút Sửa.' : '';
    if (!window.confirm(`Xoá ${what}?\n${next.t} còn ${money(next.qty)} cp, giá vốn ${price(next.cost)}.${note}`)) return;
    const now = without();
    if (!now) return;
    const data = ctx.personal();
    const before = data.positions.find((p) => p.id === id);
    if (!ctx.savePersonal({ ...data, positions: data.positions.map((p) => (p.id === id ? now.position : p)) })) return;
    draw(now.position.buys ? `buys:${id}` : `row:${id}`);
    offerUndo(`Đã xoá ${what}. ${now.position.t} còn ${money(now.position.qty)} cp, giá vốn ${price(now.position.cost)}.`,
      (current) => restoreBuy(current, before, now.position), `Không còn hoàn tác được: ${now.position.t} đã thay đổi sau khi xoá.`);
  }
  // The add form is folded away while something is held: shown before scrolling to it.
  function openAdd() {
    adding = true;
    addCard.hidden = false;
  }
  function closeAdd() {
    adding = false;
    draw('add');
  }
  function buyMore(p) {
    openAdd();
    addForm.reset({ t: p.t, date: today() });
    addCard.scrollIntoView({ block: 'start' });
    addForm.focus('qty');
  }
  const distances = (p, v) => {
    const gap = (pct, near, past) => (pct >= 0 ? `${near} ${fmtNum(pct, 1)}%` : `${past} ${fmtNum(-pct, 1)}%`);
    return [
      fin(v.toStopPct) ? gap(v.toStopPct, 'Cách cắt lỗ', 'Dưới cắt lỗ') : null,
      fin(v.toTargetPct) ? gap(v.toTargetPct, 'cách chốt lời', 'vượt chốt lời') : null,
    ].filter(Boolean).flatMap((x, i) => (i ? [' · ', whole(x)] : [whole(x)]));
  };
  // Rounded up: 1.2 sessions of selling takes 2 sessions.
  const exitText = (v) => (!fin(v.exitDays) ? null
    : `Bán hết trong ${v.exitDays <= 1 ? '1 phiên' : `khoảng ${fmtNum(Math.ceil(v.exitDays))} phiên`}, nếu mỗi phiên chỉ bán tối đa ${EXIT_SHARE_PCT}% giá trị khớp trung bình 20 phiên.`);
  // Ex-dates TCBS lists since the purchase that are not in the position yet. Only a suggestion: the owner checks the form and saves it.
  function unrecorded(p) {
    const data = ctx.dataset();
    return pendingDividends(p, data?.stocks?.find((s) => s.t === p.t)?.f, data?.session?.date);
  }
  function fillDividend(p, d) {
    open.set(p.id, 'divi');
    draw();
    const form = forms.get(`divi:${p.id}`);
    form.reset({ date: d.date, cash: formatVnInput(d.cash), pct: formatVnInput(d.pct), tax: formatVnInput(DIVIDEND_TAX_PCT) });
    form.show();
    form.focus('date');
  }
  function skipDividend(p, list) {
    const data = ctx.personal();
    if (!ctx.savePersonal({ ...data, positions: data.positions.map((x) => (x.id === p.id ? skipDividends(x, list.map((d) => d.date)) : x)) })) return;
    draw(`row:${p.id}`);
    ctx.message(list.length > 1 ? `Đã bỏ qua ${list.length} đợt cổ tức của ${p.t}.` : `Đã bỏ qua đợt cổ tức ${fmtDate(list[0].date)} của ${p.t}.`);
  }
  function dividendHint(p) {
    const list = unrecorded(p);
    if (!list.length) return null;
    return h('div', { class: 'pf-warn pf-hint' },
      h('p', null, 'TCBS có ghi cổ tức sau ngày bạn mua mà ở đây chưa ghi. Giá thường giảm theo cổ tức, nên lãi/lỗ và mức cắt lỗ có thể đang lệch.'),
      list.map((d) => h('div', { class: 'pf-buy' },
        h('p', null, `${fmtDate(d.date)}: ${divText(d)}`),
        button('Điền vào ô', () => fillDividend(p, d), '', { 'aria-label': `Điền đợt cổ tức ${fmtDate(d.date)} vào ô ghi`, 'data-key': `fill:${p.id}:${d.date}` }),
        button('Bỏ qua', () => skipDividend(p, [d]), 'ghost', { 'aria-label': `Bỏ qua đợt cổ tức ${fmtDate(d.date)}`, 'data-key': `skip:${p.id}:${d.date}` }))),
      list.length > 1 ? button(`Bỏ qua cả ${list.length} đợt`, () => skipDividend(p, list), 'ghost', { 'data-key': `skipall:${p.id}` }) : null,
      h('p', { class: 'foot' }, 'Đối chiếu thông báo của công ty chứng khoán trước khi ghi. Nếu giá vốn bạn nhập đã trừ cổ tức rồi thì bấm Bỏ qua. TCBS có thể thiếu đợt.'));
  }
  function lotInfo(p, v) {
    const mode = open.get(p.id);
    const toggle = (name, text, first = 'qty') => button(text, () => {
      open.set(p.id, mode === name ? 'info' : name);
      draw(`${name}:${p.id}`);
      if (mode !== name) forms.get(`${name}:${p.id}`)?.focus(first);
    }, '', { 'aria-expanded': String(mode === name), 'data-key': `${name}:${p.id}` });
    return h('div', { class: 'pf-more' },
      dividendHint(p),
      h('div', { class: 'kpis' },
        kpi('Lãi/lỗ trong phiên', signed(v.dayPnl), v.boughtInSession ? (p.buys ? 'phần mới mua tính từ giá mua' : 'tính từ giá vốn') : null),
        kpi('Giá trị', fmtNum(v.value), fin(v.pnl) ? ['bán lúc này: ', whole(`${signed(v.pnl)} đ`)] : null, true),
        kpi('Cắt lỗ', price(p.stop), fin(v.pnlAtStop) ? `nếu chạm: ${signed(v.pnlAtStop)} đ` : 'chưa tính được', true),
        kpi('Chốt lời', price(p.target), null, true)),
      h('p', { class: 'foot' }, `${p.buys ? `Mua lần đầu ${fmtDate(p.date)}.` : `Mua ${fmtDate(p.date)}.`}${p.note ? ` ${p.note}` : ''}`),
      pendingOf(p, ctx).length ? h('p', { class: 'foot' }, 'Cổ phiếu vừa mua về tài khoản lúc 13:00 ngày T+2, bán được từ phiên chiều hôm đó. Ngày về là dự kiến theo ngày mua bạn ghi, chưa trừ ngày nghỉ lễ.') : null,
      exitText(v) ? h('p', { class: 'foot' }, exitText(v)) : null,
      p.divs?.length ? h('p', { class: 'foot' }, `Cổ tức đã ghi: ${[...p.divs].reverse().map((d) => `${fmtDate(d.date)} ${divText(d)}`).join('; ')}. Số lượng và giá vốn đã tính theo.`) : null,
      canUndo(p) ? h('div', { class: 'pf-actions' }, button('Hoàn tác cổ tức vừa ghi', () => undoDividend(p), '', { 'data-key': `undo:${p.id}` })) : null,
      p.buys ? h('details', {
        class: 'pf-buys', open: openBuys.has(p.id),
        ontoggle: (e) => { if (e.target.open) openBuys.add(p.id); else openBuys.delete(p.id); },
      }, h('summary', { 'data-key': `buys:${p.id}` }, `Các lần mua (${fmtNum(p.buys.length)})`),
        [...p.buys].reverse().map((b, i) => h('div', { class: 'pf-buy' },
          h('p', { class: 'foot' }, `${fmtDate(b.date)}: ${money(b.qty)} cp giá ${price(b.cost)}`),
          button('Xoá', () => removeLine(p.id, b), 'ghost', {
            'aria-label': `Xoá lần mua ngày ${fmtDate(b.date)}: ${money(b.qty)} cp giá ${price(b.cost)}`, 'data-key': `buy:${p.id}:${i}`,
          })))) : null,
      h('div', { class: 'pf-actions' },
        button('Mua thêm', () => buyMore(p), '', { 'data-key': `more:${p.id}` }), toggle('sell', 'Bán'), toggle('divi', 'Cổ tức', 'date'), toggle('edit', 'Sửa'),
        button('Mở trang phân tích', () => ctx.openTicker(p.t, { name: 'Đang giữ', list: shownOrder }), 'ghost', { 'data-key': `go:${p.id}` }),
        button('Xoá cả mã', () => removeLot(p), 'ghost', { 'data-key': `del:${p.id}` })),
      mode === 'info' ? null : formFor(mode, p).node);
  }
  function lotRow(p, total) {
    const quote = quoteFor(p.t);
    const v = valuePosition(p, quote, fees());
    const pct = fmtPct(v.gainPct, 1);
    const amount = signed(v.gain);
    const chips = [
      v.stopHit ? chip('bad', 'Chạm cắt lỗ') : null,
      v.targetHit ? chip('good', 'Chạm chốt lời') : null,
      unrecorded(p).length ? chip('warn', 'Có cổ tức chưa ghi') : null,
      p.stop === null ? chip('warn', 'Chưa đặt cắt lỗ') : null,
      ...pendingOf(p, ctx).map((x) => chip('', x.qty === p.qty ? `Hàng về ${arrival(x.date)}` : `${money(x.qty)} cp về ${arrival(x.date)}`)),
      v.exitDays > 1 ? chip('warn', `Cần ${fmtNum(Math.ceil(v.exitDays))} phiên để bán hết`) : null,
      v.missing ? chip('warn', 'Không có giá') : null,
      v.stale ? chip('warn', 'Chưa có giá phiên mới') : null,
      ...(quote?.flags ?? []).map((x) => chip('warn', x.label)),
    ].filter(Boolean);
    const weight = fin(v.value) && total > 0 ? `Tỉ trọng ${fmtNum((v.value / total) * 100, 1)}%` : null;
    const isOpen = open.has(p.id);
    return h('div', { class: 'pf-item' },
      h('button', {
        type: 'button', class: 'rowi', 'aria-expanded': String(isOpen), 'data-key': `row:${p.id}`,
        onclick: () => { if (isOpen) open.delete(p.id); else open.set(p.id, 'info'); draw(`row:${p.id}`); },
      },
      h('span', { class: 'main' },
        h('b', { class: 'tkr' }, p.t),
        h('span', { class: 'sub' }, whole(`${money(p.qty)} cp`), ' · ', whole(`vốn ${price(p.cost)}`), ' ', whole(`→ giá ${price(v.price)}`)),
        weight ? h('span', { class: 'sub' }, weight) : null,
        distances(p, v).length ? h('span', { class: 'sub' }, distances(p, v)) : null,
        chips.length ? h('span', { class: 'pf-chips' }, chips) : null),
      h('span', { class: 'end' },
        h('span', { class: cls('num', tone(pct)) }, pct),
        h('span', { class: cls('sub', tone(amount)) }, amount))),
      isOpen ? lotInfo(p, v) : null);
  }
  function drawHoldings(sum) {
    const { positions } = ctx.personal();
    const ids = new Set(positions.map((p) => p.id));
    for (const id of [...open.keys()]) if (!ids.has(id)) open.delete(id);
    for (const key of [...forms.keys()]) if (!ids.has(key.slice(key.indexOf(':') + 1))) forms.delete(key);
    const goAdd = () => {
      openAdd();
      if (!ctx.personal().positions.length) draw(); // the form takes the empty card's place
      addCard.scrollIntoView({ block: 'start' });
      addForm.focus('t');
    };
    holdings.hidden = !positions.length && adding;
    if (!positions.length) {
      holdings.replaceChildren(h('div', { class: 'empty' }, h('h3', null, 'Danh mục đang trống'),
        h('p', null, 'Thêm cổ phiếu đang giữ, hoặc nhập file sao lưu.'), button('Thêm cổ phiếu', goAdd, 'primary', { 'data-key': 'add' })));
      return;
    }
    const value = (p) => valuePosition(p, quoteFor(p.t), fees()).value ?? -1;
    const sorted = [...positions].sort((a, b) => value(b) - value(a) || a.t.localeCompare(b.t));
    shownOrder = sorted.map((p) => p.t);
    holdings.replaceChildren(title(`Đang giữ (${fmtNum(positions.length)} mã)`),
      h('div', { class: 'rows' }, sorted.map((p) => lotRow(p, sum.totalCapital))),
      h('div', { class: 'pf-actions' }, button('Thêm cổ phiếu', goAdd, '', { 'data-key': 'add' })));
  }

  // ---- (3) weights ----
  const weights = h('div', { class: 'card' });
  const bar = (name, pct, heavy, sub, extraCls = '') => h('div', { class: cls('pf-weight', extraCls) },
    h('div', { class: 'pf-wline' }, h('span', null, name, heavy ? ' ' : null, heavy ? chip('warn', 'Tập trung') : null), h('span', { class: 'num' }, `${fmtNum(pct, 1)}%`)),
    h('div', { class: 'wbar', 'aria-hidden': 'true', style: `--x:${Math.min(100, Math.max(0, pct)).toFixed(1)}%` }, h('span', { class: 'wbar-fill' })),
    sub ? h('div', { class: 'sub' }, sub) : null);
  function drawWeights(sum) {
    weights.hidden = sum.byIndustry.length === 0 && !(sum.cash > 0);
    if (weights.hidden) return;
    const heavy = sum.byTicker.filter((x) => x.heavy);
    weights.replaceChildren(...[
      title('Tỉ trọng theo ngành'),
      ...sum.byIndustry.map((g) => bar(g.name, g.pct, g.heavy, g.tickers.join(', '))),
      sum.cash > 0 ? bar('Tiền mặt chờ mua', sum.cashPct, false, `${fmtNum(sum.cash)} đ`, 'pf-weight-cash') : null,
      sum.cash > 0 ? h('p', { class: 'foot pf-cash-sum' }, `Tổng vốn: ${fmtNum(sum.totalCapital)} đ (cổ phiếu ${fin(sum.value) ? fmtNum(sum.value) : '0'} đ + tiền mặt ${fmtNum(sum.cash)} đ).`) : null,
      heavy.length ? title(`Mã trên ${TICKER_LIMIT_PCT}%`) : null,
      ...heavy.map((x) => bar(x.t, x.pct, true, null)),
      h('p', { class: 'foot' }, `"Tập trung": một mã trên ${TICKER_LIMIT_PCT}% hoặc một ngành trên ${INDUSTRY_LIMIT_PCT}% ${sum.cash > 0 ? 'tổng vốn' : 'giá trị danh mục'}.`),
    ].filter(Boolean));
  }

  // ---- (4) sold trades ----
  const sold = h('div', { class: 'card' });
  function removeTrade(x) {
    if (!window.confirm(`Xoá lệnh bán ${money(x.qty)} ${x.t} ngày ${fmtDate(x.sellDate)}? Cổ phiếu không quay lại danh mục.`)) return;
    const data = ctx.personal();
    const index = data.trades.findIndex((y) => y.id === x.id);
    const gone = data.trades[index];
    if (!ctx.savePersonal({ ...data, trades: data.trades.filter((y) => y.id !== x.id) })) return;
    draw();
    if (gone) offerUndo(`Đã xoá lệnh bán ${gone.t}.`, (current) => restoreTrade(current, gone, index), 'Không hoàn tác được: lệnh bán này đã có lại.');
  }
  function tradeRow(x) {
    const r = tradeResult(x);
    const pct = fmtPct(r.pnlPct, 1);
    const amount = signed(r.pnl);
    return h('div', { class: 'rowi' },
      h('span', { class: 'main' }, h('b', { class: 'tkr' }, x.t),
        h('span', { class: 'sub' }, `${money(x.qty)} cp · ${price(x.cost)} → ${price(x.sell)}`),
        h('span', { class: 'sub' }, `${fmtDate(x.date)} → ${fmtDate(x.sellDate)}`),
        x.note ? h('span', { class: 'sub' }, x.note) : null),
      h('span', { class: 'end' }, h('span', { class: cls('num', tone(pct)) }, pct), h('span', { class: cls('sub', tone(amount)) }, amount),
        button('Xoá', () => removeTrade(x), 'ghost', { 'aria-label': `Xoá lệnh bán ${x.t} ngày ${fmtDate(x.sellDate)}`, 'data-key': `trade:${x.id}` })));
  }
  const periodBar = () => h('div', { class: 'seg pf-period', role: 'group', 'aria-label': 'Khoảng thời gian' },
    PERIODS.map(([id, name]) => h('button', {
      type: 'button', 'aria-pressed': String(period === id), 'data-key': `period:${id}`,
      onclick: () => { period = id; allTrades = false; draw(); },
    }, name)));
  function drawSold() {
    const { trades } = ctx.personal();
    sold.hidden = trades.length === 0;
    if (sold.hidden) return;
    const choose = trades.length >= PERIOD_MIN_TRADES; // with fewer, everything is shown
    const picked = choose ? tradesIn(trades, period, today()) : trades;
    const stats = tradeStats(picked);
    const list = picked.map((x, i) => [x, i]).sort(([a, i], [b, j]) => b.sellDate.localeCompare(a.sellDate) || j - i).map(([x]) => x);
    const shown = allTrades ? list : list.slice(0, FIRST_TRADES);
    sold.replaceChildren(...[
      title('Đã bán'),
      choose ? periodBar() : null,
      stats ? h('div', { class: 'kpis' },
        kpi('Số lệnh', fmtNum(stats.count), `${fmtNum(stats.wins)} thắng · ${fmtNum(stats.losses)} thua${stats.even ? ` · ${fmtNum(stats.even)} hoà` : ''}`, true),
        kpi('Tỉ lệ thắng', `${fmtNum(stats.winRate)}%`, null, true),
        kpi('Lãi TB lệnh thắng', fmtPct(stats.avgWinPct)),
        kpi('Lỗ TB lệnh thua', fmtPct(stats.avgLossPct)),
        kpi('Kỳ vọng mỗi lệnh', fmtPct(stats.expectancyPct, 2), 'trung bình % lãi/lỗ'),
        kpi('Tổng lãi/lỗ', signed(stats.total, short), `${signed(stats.total)} đ sau phí và thuế`)) : null,
      stats && stats.count < MIN_TRADES ? h('p', { class: 'foot' }, `Mới có ${fmtNum(stats.count)} lệnh. Mẫu còn nhỏ, dưới ${MIN_TRADES} lệnh chưa kết luận được.`) : null,
      list.length ? h('div', { class: 'rows' }, shown.map(tradeRow)) : h('p', { class: 'foot' }, 'Không có lệnh bán nào trong khoảng này.'),
      list.length > shown.length ? button(`Xem thêm ${fmtNum(list.length - shown.length)} lệnh`, () => { allTrades = true; draw(); }, 'ghost') : null,
    ].filter(Boolean));
  }

  // ---- (5) how many shares ---- a calculator: nothing typed here is saved.
  const sizeOut = h('div', { role: 'status' });
  let sizeCode = '';
  const sizeForm = makeForm({
    fields: [
      { key: 'capital', label: 'Tổng vốn (đồng)', inputmode: 'decimal', group: true, placeholder: '100.000.000' },
      { key: 'risk', label: 'Chịu lỗ tối đa (% vốn)', inputmode: 'decimal' },
      { key: 'code', label: 'Mã (có thể bỏ trống)', list: 'lookup-list', maxlength: '10', autocapitalize: 'characters', spellcheck: 'false', placeholder: 'FPT' },
      { key: 'entry', label: 'Giá mua (đồng/cp)', inputmode: 'decimal', group: true, placeholder: '48.350' },
      { key: 'stop', label: 'Cắt lỗ (đồng/cp)', inputmode: 'decimal', group: true, placeholder: '45.000' },
    ],
    submitText: 'Tính',
    onInput(form) {
      sizeOut.replaceChildren(); // the old answer no longer belongs to what is typed
      const code = form.read().code.trim().toUpperCase();
      const quote = quoteFor(code);
      if (code !== sizeCode && quote) form.dirty.delete('entry'); // another stock: the price typed for the last one is wrong
      sizeCode = code;
      form.sync({ entry: quote && !quote.stale ? formatVnInput(quote.price) : '' });
    },
    onSubmit(form) {
      sizeOut.replaceChildren();
      const { value, errors } = readSizeForm(form.read());
      if (form.fail(errors) || !unitsOk(form, value.code, value, quoteFor(value.code)?.price ?? value.entry)) return;
      const r = positionSize({ capital: value.capital, riskPct: value.risk, entry: value.entry, stop: value.stop, fees: fees() });
      if (r) sizeOut.replaceChildren(...sizeAnswer(r, value));
    },
  });
  sizeForm.reset({ risk: '1' });
  function sizeAnswer(r, { code: t, entry, capital, risk }) {
    if (!r.qty) return [h('p', { class: 'foot' }, `Chưa đủ 1 lô ${LOT} cp với mức lỗ này. Cần tổng vốn khoảng ${money(Math.ceil(r.needCapital))} đ, hoặc chịu lỗ nhiều hơn ${fmtNum(risk, 2)}% vốn.`)];
    const quote = quoteFor(t);
    const thick = quote?.tb20Bn > 0 ? (r.value / (quote.tb20Bn * 1e9)) * 100 : null; // against one usual day of trading
    const held = t ? ctx.personal().positions.find((p) => p.t === t) : null;
    const floor = floorLoss({ qty: r.qty, entry, ex: quote?.ex, fees: fees() });
    const warn = [
      floor ? `Nếu kẹt sàn ${FLOOR_DAYS} phiên ngay sau khi mua: lỗ khoảng ${short(floor.loss)}, gấp ${fmtNum(floor.loss / r.loss, 1)} lần mức dự tính${floor.known ? '' : ` (tính theo biên độ ${floor.band}% của HOSE vì chưa biết mã ở sàn nào)`}.` : null,
      r.overLimit ? `Chiếm ${fmtNum(r.sharePct)}% vốn, quá mức ${TICKER_LIMIT_PCT}% một mã mà trang vẫn nhắc.` : null,
      thick > EXIT_SHARE_PCT ? `Bằng ${fmtNum(thick)}% giá trị giao dịch một ngày thường của ${t}: khó bán hết trong một phiên.` : null,
      held ? `Bạn đang giữ sẵn ${money(held.qty)} cp ${t}, phần đó chưa tính ở đây.` : null,
    ].filter(Boolean);
    return [
      h('div', { class: 'kpis' },
        kpi('Mua tối đa', `${money(r.qty)} cp`, r.limitedBy === 'cash' ? 'hết tiền trước khi chạm mức lỗ' : `để lỗ không quá ${fmtNum(risk, 2)}% vốn`, true),
        kpi('Tiền cần', short(r.cost), `${fmtNum(r.cost)} đ gồm phí mua`, true),
        kpi('Lỗ nếu bán ở giá cắt lỗ', short(r.loss), `${r.loss >= 1e6 ? `${fmtNum(r.loss)} đ, ` : ''}bằng ${fmtNum((r.loss / capital) * 100, 2)}% vốn`, true),
        kpi('Tỉ trọng', `${fmtNum(r.sharePct)}%`, 'trên tổng vốn', true)),
      warn.length ? h('div', { class: 'pf-warn' }, warn.map((x) => h('p', null, x))) : null,
    ].filter(Boolean);
  }
  const sizeCard = h('div', { class: 'card' }, h('details', { class: 'fold pf-size' }, h('summary', null, 'Mua bao nhiêu thì vừa mức lỗ chịu được?'), sizeForm.node, sizeOut,
    h('p', { class: 'foot' }, `Phép tính theo số bạn nhập, không phải khuyến nghị. Đã gồm phí và thuế ở mục Phí, làm tròn xuống lô ${LOT} cp, không lưu lại. Lỗ thật có thể lớn hơn: giá mở cửa có thể thấp hơn hẳn giá cắt lỗ, mất thanh khoản khi giảm sàn, và cổ phiếu mới mua phải chờ về tài khoản mới bán được.`)));

  // ---- (6) add ---- built once, so it is never redrawn under the keyboard.
  const addForm = makeForm({
    fields: lotFields(true), submitText: 'Thêm vào danh mục',
    onSubmit(form) {
      const { value, errors } = readPositionForm(form.read(), { today: today() });
      if (form.fail(errors)) return;
      const quote = quoteFor(value.t);
      if (!unitsOk(form, value.t, value, quote?.price ?? value.cost)) return;
      const data = ctx.personal();
      const held = data.positions.find((p) => p.t === value.t);
      const next = held ? addBuy(held, value) : { id: newPid(), ...value };
      if (!ctx.savePersonal({ ...data, positions: held ? data.positions.map((p) => (p === held ? next : p)) : [...data.positions, next] })) return;
      form.reset({ date: today() });
      closeAdd();
      if (held) {
        ctx.message(`Đã cộng vào ${value.t}: ${money(next.qty)} cp, giá vốn trung bình ${price(next.cost)} đ.`);
        return;
      }
      ctx.message(quote || !ctx.dataset() ? `Đã thêm ${value.t}.` : `Đã thêm ${value.t}. Mã này không có trong dữ liệu quét, nên chưa tính được lãi/lỗ.`);
    },
  });
  const cancelAdd = button('Huỷ', () => { addForm.reset({ date: today() }); closeAdd(); }, 'ghost', { 'data-key': 'add-cancel' });
  addForm.node.append(cancelAdd);
  // Once it has had the focus, a redraw (reload, sync) may not fold it away under the person typing.
  const addCard = h('div', { class: 'card pf-add', onfocusin: () => { adding = true; } }, title('Thêm cổ phiếu'), addForm.node,
    h('p', { class: 'foot' }, 'Giá nhập theo đồng. Mua thêm mã đang giữ thì tự cộng số lượng và tính giá vốn trung bình.'));

  // ---- (7) fee and backup ----
  const feeForm = makeForm({
    fields: [{ key: 'fee', label: 'Phí mua (%)', inputmode: 'decimal' }, { key: 'sell', label: 'Phí và thuế bán (%)', inputmode: 'decimal' }],
    submitText: 'Lưu phí',
    onSubmit(form) {
      const typed = form.read();
      const [buy, sell] = [parseFeePct(typed.fee), parseFeePct(typed.sell)];
      const wrong = `Nhập số từ 0 đến ${MAX_FEE_PCT}. Ví dụ: 0,03.`;
      const errors = { ...(buy.error ? { fee: wrong } : {}), ...(sell.error ? { sell: wrong } : {}) };
      if (buy.error || sell.error) settings.open = true; // the message must be on screen
      if (form.fail(errors)) return;
      saveFees({ feePct: buy.value, sellPct: sell.value });
    },
  });
  function saveFees(settings) {
    const data = ctx.personal();
    if (!ctx.savePersonal({ ...data, settings: { ...data.settings, ...settings } })) return;
    feeForm.reset(feeInputs());
    draw();
    ctx.message('Đã lưu phí. Lệnh đã bán giữ phí cũ.');
  }
  // Backup times only, no private data. Storage may be blocked.
  function backupState() {
    if (unwritten) return unwritten;
    try { return readBackup(globalThis.localStorage.getItem(BACKUP_KEY)); } catch { return readBackup(null); }
  }
  function saveBackupState(state) {
    try { globalThis.localStorage.setItem(BACKUP_KEY, JSON.stringify(state)); unwritten = null; } catch { unwritten = state; }
  }
  const backupCard = h('div', { class: 'card pf-backup' });
  const lastBackup = h('p', { class: 'foot pf-last' });
  function drawBackup() {
    const { watch, positions, trades } = ctx.personal();
    const state = backupState();
    lastBackup.textContent = `Sao lưu gần nhất: ${state.at === null ? 'chưa có' : fmtDate(dayOf(state.at))}`;
    const due = backupDue({ entries: watch.length + positions.length + trades.length, syncOn: ctx.syncOn(), state, now: Date.now() });
    backupCard.hidden = !due;
    if (!due) { backupCard.replaceChildren(); return; }
    backupCard.replaceChildren(
      h('p', null, due.kind === 'never' ? 'Danh mục và Theo dõi chỉ nằm trên máy này, chưa sao lưu lần nào.'
        : `Danh mục và Theo dõi chỉ nằm trên máy này. Lần sao lưu gần nhất: ${fmtNum(due.days)} ngày trước.`),
      h('div', { class: 'pf-actions' },
        button('Xuất file sao lưu', exportFile, 'primary', { 'data-key': 'backup-export' }),
        button('Để sau', () => { saveBackupState(snoozed(backupState(), Date.now())); draw(); }, 'ghost', { 'data-key': 'backup-later' })));
  }
  function exportFile() {
    const url = URL.createObjectURL(new Blob([exportPersonal(ctx.personal())], { type: 'application/json' }));
    const a = h('a', { href: url, download: `danh-muc-${today()}.json` });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    saveBackupState(exported(Date.now()));
    draw();
    ctx.message('Đã xuất file sao lưu. File chứa danh mục, cất nơi riêng tư.');
  }
  async function importFile(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    let result = null;
    try {
      const text = await file.text();
      result = importPersonal(text);
    } catch (err) {
      ctx.message(err?.code === 'bad_format' ? err.message : 'Không đọc được file.');
      return;
    } finally { e.target.value = ''; }
    const { data, dropped } = result;
    const now = ctx.personal();
    const count = (d) => `${fmtNum(d.positions.length)} mã đang giữ, ${fmtNum(d.trades.length)} lệnh đã bán, ${fmtNum(d.watch.length)} mã theo dõi`;
    const lost = dropped ? ` Bỏ ${fmtNum(dropped)} mục bị lỗi.` : '';
    if (!window.confirm(`File có ${count(data)}.${lost} Máy này đang có ${count(now)}. Thay toàn bộ Theo dõi và Danh mục trên máy này?${ctx.syncOn() ? ' Đồng bộ đang bật nên các máy khác cũng sẽ đổi theo.' : ''}`)) return;
    if (!ctx.savePersonal(data)) return;
    open.clear();
    forms.clear();
    editingCash = false;
    feeForm.reset(feeInputs(data.settings));
    draw();
    ctx.message(`Đã nhập ${count(data)}.${lost}`);
  }
  const fileInput = h('input', { type: 'file', accept: '.json,application/json', hidden: true, onchange: importFile });
  // Built once, so a redraw leaves it as the person left it.
  const part = (text) => h('div', { class: 'pf-h', role: 'heading', 'aria-level': '3' }, text);
  const settings = h('details', { class: 'fold pf-set' }, h('summary', null, 'Phí và sao lưu'), part('Phí'), feeForm.node,
    h('p', { class: 'foot' }, `Miễn phí môi giới thì mua ${fmtNum(DEFAULT_FEE, 2)}% (phí sở), bán ${fmtNum(DEFAULT_SELL, 2)}% (phí sở ${fmtNum(DEFAULT_FEE, 2)}% và thuế 0,1%).`),
    h('div', { class: 'pf-actions' }, button('Dùng mức miễn phí môi giới', () => saveFees({ feePct: DEFAULT_FEE, sellPct: DEFAULT_SELL }), '', { 'data-key': 'free-fee' })),
    part('Sao lưu'), lastBackup,
    h('div', { class: 'pf-actions' }, button('Xuất file sao lưu', exportFile), button('Nhập file sao lưu', () => fileInput.click()), fileInput));
  const setCard = h('div', { class: 'card' }, settings);

  const foot = h('div', { class: 'foot' });
  const howTo = h('details', { class: 'fold pf-how' }, h('summary', null, 'Cách tính và lưu ý'), [
    'Lãi/lỗ trong phiên chỉ tính cổ phiếu đang giữ, chưa trừ phí. Phần mua đúng phiên đó tính từ giá mua, nên có thể khác app chứng khoán nếu app tính cả phiên cho mọi cổ phiếu.',
    'Từ ngày không hưởng quyền, bấm Cổ tức ở từng mã để cập nhật số lượng và giá vốn; app không tự làm. Quyền mua thêm cổ phiếu thì ghi bằng Mua thêm khi đã nộp tiền.',
    'Lãi/lỗ tạm tính = giá trị trừ vốn đã gồm phí mua. Số "bán hết lúc này" trừ thêm phí và thuế bán.',
    'Nhập giá mua là giá khớp lệnh, chưa gồm phí. Nếu chép giá vốn đã gồm phí thì phí mua bị tính hai lần.',
    'Nên xuất file sao lưu mỗi khi có thay đổi lớn.',
  ].map((x) => h('p', null, x)));
  function drawFoot() {
    const session = ctx.dataset()?.session;
    // What depends on the data stays in sight; the rest is in the fold.
    foot.replaceChildren(
      h('p', null, !session?.date ? 'Giá là giá đóng cửa phiên gần nhất, không phải trực tiếp.'
        : session.closed === false ? `Giá phiên ${fmtDate(session.date)} còn tạm tính vì phiên chưa đóng cửa, không phải trực tiếp.`
          : `Giá đóng cửa phiên ${fmtDate(session.date)}, không phải trực tiếp.`),
      ctx.storageNote('Danh mục'), howTo);
  }

  let formOnTop = false;
  // `focus`: data-key of the control to focus after redrawing; by default the focused control keeps the focus.
  function draw(focus = null) {
    const active = el.contains(document.activeElement) ? document.activeElement : null;
    const key = focus ?? active?.getAttribute('data-key') ?? null;
    const caret = active?.selectionStart ?? null; // null for date inputs and buttons
    const { positions } = ctx.personal();
    // Nothing held: the form sits where the empty card is. It is not moved back while someone is in it.
    formOnTop = positions.length === 0 || (formOnTop && adding && addCard.contains(active));
    const cards = formOnTop ? [totals, backupCard, holdings, addCard, weights, sold, sizeCard, setCard, foot]
      : [totals, backupCard, holdings, weights, sold, sizeCard, addCard, setCard, foot];
    if (cards.some((c, i) => el.children[i] !== c)) el.replaceChildren(...cards);
    const sum = summarize(positions, quotes(), fees(), ctx.dataset());
    drawTotals(sum);
    addCard.hidden = !adding;
    drawBackup();
    drawHoldings(sum);
    drawWeights(sum);
    drawSold();
    drawFoot();
    addForm.sync({ date: today() });
    feeForm.sync(feeInputs());
    if (document.activeElement !== cashInput && !cashErr.textContent) {
      const curCash = fees().cash ?? 0;
      cashInput.value = curCash > 0 ? formatVnInput(curCash) : '';
    }
    if (!sizeForm.dirty.has('capital') && sum.totalCapital > 0) {
      sizeForm.sync({ capital: fmtNum(Math.round(sum.totalCapital)) });
    }
    if (focus === null && active?.isConnected) {
      // An input kept across the redraw: moving its node dropped the focus.
      if (document.activeElement !== active) {
        active.focus({ preventScroll: true });
        if (caret !== null) active.setSelectionRange?.(caret, caret);
      }
    } else if (key !== null) {
      [...el.querySelectorAll('[data-key]')].find((n) => n.getAttribute('data-key') === key)?.focus({ preventScroll: true });
    }
  }

  return { render: () => draw() };
}
