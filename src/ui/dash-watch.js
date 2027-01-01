// "Theo dõi" tab: drawing only. Rows and parsing are in ../dash/watch.js, saving in ./personal.js.
import { h } from './view.js';
import { sparkline } from './charts.js';
import { hasWatch, toggleWatch, updateWatch, moveWatch, MAX_NOTE } from './personal.js';
import { looksLikeThousands } from '../dash/portfolio.js';
import { groupWhileTyping } from './number-input.js';
import { watchRows, parseTicker, parsePrice, WATCH_SORTS } from '../dash/watch.js';
import { newSince } from '../dash/journal.js';
import { fmtNum, fmtPct } from '../shared/format.js';

// Tickers in `passingNames` that newly entered at least one preset compared with the previous recorded session.
// -> Map ticker -> array of preset names (only sets the ticker currently passes).
export function freshWatchSets(journal, sets, date, passingNames) {
  const out = new Map();
  if (!journal || !date || !sets?.length || !passingNames?.size) return out;
  for (const set of sets) {
    let check;
    try { check = newSince(journal, set, date); } catch { continue; }
    if (!check) continue;
    for (const [t, names] of passingNames) {
      if (!names.includes(set.name)) continue;
      if (check.test(t) === true) {
        if (!out.has(t)) out.set(t, []);
        out.get(t).push(set.name);
      }
    }
  }
  return out;
}

const tone = (x) => (x > 0 ? 'up' : x < 0 ? 'down' : null);
const signed = (x, digits = 1) => fmtPct(x, digits).replace('%', '');
// The number under the price follows the chosen order; "Mã" shows the day's change.
const UNDER = {
  c20: (r) => ['20 phiên ', r.c20, fmtPct(r.c20)],
  rsi: (r) => ['RSI ', null, fmtNum(r.rsi, 1)],
};
const under = (r, sort) => {
  const [label, x, text] = (UNDER[sort] ?? ((row) => ['', row.chgPct, fmtPct(row.chgPct)]))(r);
  return h('span', { class: 'sub' }, label, h('span', { class: tone(x) }, text));
};
const PRICE_ERROR = 'Giá chưa đúng. Ví dụ: 48.350.';
const BAD_TICKER = 'Mã không hợp lệ. Mã gồm 2–10 chữ hoặc số.';
const LONG_PRESS_MS = 150;
const MOVE_CANCEL_PX = 8;
const BAD_FLAGS = new Set(['cash', 'npl']);
const WATCH_FILTERS = [['all', 'Tất cả'], ['hit', 'Chạm mức'], ['fresh', 'Mới lọt']];

export function mount(el, ctx) {
  const open = new Set();
  const drafts = new Map(); // typed but not saved yet, by field key
  const errors = new Map(); // field key -> message
  let filter = 'all';
  let sort = 't';
  let shownOrder = []; // tickers as listed on screen
  let flip = false; // the active button was pressed again
  let addText = '';
  let addError = '';
  let rendering = false; // removing a focused input fires blur/change: ignore those
  let quiet = false; // saving from a field must not rebuild the page under the next tap
  let drag = null; // active long-press drag state
  let suppressClick = false;

  let passing = { names: new Map(), skipped: [] }; // filter sets each followed ticker passes, see ctx.passing
  let fresh = new Map(); // tickers that newly entered a preset compared with the previous recorded session

  const blockTouchMove = (e) => { if (drag?.active) e.preventDefault(); };
  function clearDragVisuals() {
    for (const node of el.querySelectorAll('.watch-item.dragging, .watch-item.drag-over, .watch-item.drag-over-above, .watch-item.drag-over-below')) {
      node.classList.remove('dragging', 'drag-over', 'drag-over-above', 'drag-over-below');
      node.style.transform = '';
      node.style.willChange = '';
    }
  }
  function cancelDrag() {
    if (!drag) return;
    if (drag.timer) clearTimeout(drag.timer);
    if (drag.active) {
      globalThis.document?.removeEventListener?.('touchmove', blockTouchMove);
      clearDragVisuals();
    }
    drag = null;
  }
  function endDrag(e) {
    if (!drag || (e.pointerId !== undefined && drag.pointerId !== e.pointerId)) return;
    const { active, fromTicker, overTicker } = drag;
    cancelDrag();
    if (!active) return;
    setTimeout(() => { suppressClick = false; }, 100);
    if (e.type === 'pointerup' && overTicker && overTicker !== fromTicker) {
      const next = moveWatch(ctx.personal(), fromTicker, overTicker);
      sort = 'custom';
      flip = false;
      if (!ctx.savePersonal(next)) render();
    }
  }
  function moveDrag(e) {
    if (!drag || (e.pointerId !== undefined && drag.pointerId !== e.pointerId)) return;
    const dx = e.clientX - drag.startX;
    const dyRaw = e.clientY - drag.startY;
    if (!drag.active) {
      if (Math.hypot(dx, dyRaw) > MOVE_CANCEL_PX) cancelDrag();
      return;
    }
    if (drag.overTicker === drag.fromTicker && Math.abs(dx) > Math.abs(dyRaw) * 1.5 && Math.abs(dx) > 12) {
      cancelDrag();
      return;
    }
    e.preventDefault();
    const dy = Math.round(dyRaw);
    drag.node.style.transform = `translate3d(0, ${dy}px, 0)`;
    const items = [...el.querySelectorAll('.watch-item')];
    const hit = globalThis.document?.elementFromPoint?.(e.clientX, e.clientY)?.closest?.('.watch-item');
    const target = hit && el.contains(hit) ? hit : null;
    const overTicker = target?.getAttribute('data-ticker') ?? drag.overTicker;
    if (overTicker !== drag.overTicker) {
      for (const node of el.querySelectorAll('.watch-item.drag-over, .watch-item.drag-over-above, .watch-item.drag-over-below')) {
        node.classList.remove('drag-over', 'drag-over-above', 'drag-over-below');
      }
      if (target && overTicker !== drag.fromTicker) {
        const fromIdx = items.indexOf(drag.node);
        const overIdx = items.indexOf(target);
        target.classList.add('drag-over', fromIdx < overIdx ? 'drag-over-below' : 'drag-over-above');
      }
      drag.overTicker = overTicker;
    }
  }

  const rowOf = (t) => watchRows(ctx.personal().watch.filter((w) => w.t === t), ctx.quotes(), { dataset: ctx.dataset() })[0];

  function chips(r) {
    const n = passing.names.get(r.t)?.length;
    const f = fresh.get(r.t);
    return [
      r.hitAbove ? h('span', { class: 'chip good' }, 'Chạm mức trên') : null,
      r.hitBelow ? h('span', { class: 'chip bad' }, 'Chạm mức dưới') : null,
      !r.missing && r.stale ? h('span', { class: 'chip warn' }, 'Chưa có giá phiên mới') : null,
      // Never "0,0%": a level not reached yet is at least a little away.
      r.near ? h('span', { class: 'watch-near' }, `Còn ${fmtNum(Math.max(r.near.pct, 0.1), 1)}% ${r.near.side === 'above' ? 'lên' : 'xuống'} ${fmtNum(r.near.level)}`) : null,
      f?.length ? h('span', { class: 'chip good', title: `Mới lọt: ${f.join(', ')}` }, 'Mới lọt') : null,
      n ? h('span', { class: 'chip' }, `Lọt ${n} bộ lọc`) : null,
    ].filter(Boolean);
  }

  function field(t, name, label, stored, attrs, chipBox) {
    const key = `${name}:${t}`;
    const error = h('span', { class: 'err', role: 'alert' }, errors.get(key) ?? '');
    const commit = (input) => {
      if (rendering || !drafts.has(key)) return;
      const value = name === 'note' ? input.value : parsePrice(input.value);
      const now = rowOf(t)?.price;
      const wrong = Number.isNaN(value) ? PRICE_ERROR
        : name !== 'note' && looksLikeThousands(value, now) ? `Thấp quá so với giá ${fmtNum(now)}. Gõ đủ đồng, ví dụ 48.350.` : null;
      if (wrong) {
        const kept = ctx.personal().watch.find((w) => w.t === t)?.[name];
        const text = kept ? `${wrong} Vẫn đang báo ở mức cũ ${fmtNum(kept)}.` : wrong;
        errors.set(key, text);
        error.textContent = text;
        return;
      }
      quiet = true;
      let ok = false;
      try { ok = ctx.savePersonal(updateWatch(ctx.personal(), t, { [name]: value })); } finally { quiet = false; }
      if (!ok) return;
      drafts.delete(key);
      errors.delete(key);
      error.textContent = '';
      if (name !== 'note') {
        input.value = value === null ? '' : fmtNum(value);
        chipBox.replaceChildren(...chips(rowOf(t)));
      }
    };
    const input = h('input', {
      type: 'text', autocomplete: 'off', 'data-key': key, ...attrs,
      oninput: (e) => drafts.set(key, e.target.value),
      onchange: (e) => commit(e.target),
      onblur: (e) => commit(e.target),
    });
    if (name !== 'note') groupWhileTyping(input);
    input.value = drafts.get(key) ?? stored;
    return h('label', { class: 'fld' }, label, input, error);
  }

  const openPage = (t) => ctx.openTicker(t, { name: 'Đang theo dõi', list: shownOrder });

  function details(r, chipBox) {
    const kpi = (k, v, cls) => h('div', { class: 'kpi' }, h('div', { class: 'k' }, k), h('div', { class: cls ? `v ${cls}` : 'v' }, v));
    const pct = (k, x) => kpi(k, fmtPct(x), tone(x));
    const price = (name, label, value) => field(r.t, name, label, value === null ? '' : fmtNum(value), { inputmode: 'decimal' }, chipBox);
    return h('div', { class: 'watch-more' },
      r.flags?.length ? h('div', { class: 'watch-flags' },
        r.flags.map((x) => h('span', { class: BAD_FLAGS.has(x.id) ? 'chip bad' : 'chip warn', title: x.text }, x.label))) : null,
      r.missing ? null : h('div', { class: 'watch-actions' },
        h('button', { class: 'btn primary', type: 'button', 'data-key': `go:${r.t}`, onclick: () => openPage(r.t) }, 'Mở trang phân tích')),
      r.missing ? null : h('div', { class: 'kpis' },
        pct('5 phiên', r.c5), pct('20 phiên', r.c20), kpi('RSI (14)', fmtNum(r.rsi, 1)),
        kpi('P/E', fmtNum(r.pe, 1)), kpi('P/B', fmtNum(r.pb, 2)), kpi('ROE %', fmtNum(r.roe, 1)),
        pct('So với MA20', r.ma20Pct), pct('So với MA50', r.ma50Pct), pct('So với MA200', r.ma200Pct),
        pct('MA200 tuần', r.ma200wPct),
        pct(r.hasHistory ? 'Cách đỉnh lịch sử' : 'Cách đỉnh 250 phiên', r.fromHighPct),
        pct(r.hasHistory ? 'Cách đáy lịch sử' : 'Cách đáy 250 phiên', r.fromLowPct),
        kpi('Khối ngoại 5 phiên (tỉ)', signed(r.f5), tone(r.f5))),
      r.missing ? null : h('p', { class: 'watch-sets' }, h('b', null, 'Bộ lọc đang lọt: '), passing.names.get(r.t)?.join(', ') ?? 'không bộ nào',
        '.', passing.skipped.length ? h('span', { class: 'sub' }, ` Chưa xét ${passing.skipped.join(', ')}: cần nến tuần/tháng, mở bộ đó ở tab Lọc để tải.`) : null),
      h('div', { class: 'form' },
        field(r.t, 'note', 'Ghi chú', r.note, { maxlength: MAX_NOTE }, chipBox),
        price('above', 'Báo khi giá từ (đ)', r.above),
        price('below', 'Báo khi giá xuống (đ)', r.below)),
      h('div', { class: 'watch-actions' },
        h('button', { class: 'btn ghost', type: 'button', 'data-key': `del:${r.t}`, onclick: () => remove(r.t) }, 'Bỏ theo dõi')));
  }

  function remove(t) {
    if (!hasWatch(ctx.personal(), t)) return;
    const wasOpen = open.delete(t);
    if (!ctx.toggleWatch(t)) { if (wasOpen) open.add(t); return; }
    for (const name of ['note', 'above', 'below']) {
      drafts.delete(`${name}:${t}`);
      errors.delete(`${name}:${t}`);
    }
  }

  function item(r) {
    const chipBox = h('span', { class: 'watch-chips' }, chips(r));
    const wrap = h('div', {
      class: 'watch-item',
      'data-ticker': r.t,
      onpointerdown: (e) => {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        if (e.target.closest?.('.watch-more, .swipe-del, input, textarea, select')) return;
        cancelDrag();
        const state = {
          node: wrap,
          fromTicker: r.t,
          overTicker: r.t,
          pointerId: e.pointerId,
          startX: e.clientX,
          startY: e.clientY,
          active: false,
          timer: null,
        };
        state.timer = setTimeout(() => {
          if (drag !== state) return;
          state.active = true;
          suppressClick = true;
          wrap.classList.add('dragging');
          wrap.style.willChange = 'transform';
          if (slide.scrollLeft > 0) slide.scrollLeft = 0;
          try { wrap.setPointerCapture?.(state.pointerId); } catch { /* ignore */ }
          try { globalThis.navigator?.vibrate?.(10); } catch { /* ignore */ }
          globalThis.document?.addEventListener?.('touchmove', blockTouchMove, { passive: false });
        }, LONG_PRESS_MS);
        drag = state;
      },
      onpointermove: moveDrag,
      onpointerup: endDrag,
      onpointercancel: endDrag,
      oncontextmenu: (e) => { if (drag?.active) e.preventDefault(); },
    });
    const more = h('button', {
      class: 'row-more', type: 'button', 'aria-label': `Chi tiết ${r.t}`, 'aria-expanded': String(open.has(r.t)), 'data-key': `row:${r.t}`,
      onclick: () => {
        if (suppressClick) return;
        const show = !open.has(r.t);
        if (show) open.add(r.t); else open.delete(r.t);
        more.setAttribute('aria-expanded', String(show));
        // Fresh numbers: a field saved since the last render must show its new value.
        if (show) wrap.append(details(rowOf(r.t), chipBox));
        else wrap.querySelector('.watch-more')?.remove();
      },
    });
    // The ticker opens its analysis page, the rest of the row (the button lying under it) unfolds the details.
    const head = h('div', { class: 'rowi' }, more,
    h('span', { class: 'main' },
      r.missing ? h('b', { class: 'tkr' }, r.t) : h('button', { class: 'tkr tkr-go', type: 'button', 'data-key': `open:${r.t}`, 'aria-label': `Mở trang phân tích ${r.t}`, onclick: () => { if (!suppressClick) openPage(r.t); } }, r.t),
      h('span', { class: 'sub' }, r.missing ? 'Không có trong dữ liệu quét' : r.name),
      chipBox),
    h('span', { class: 'mid' }, r.missing ? null : sparkline(r.spark, { label: `Giá ${r.t} 30 phiên` })),
    h('span', { class: 'end' },
      h('span', { class: 'num' }, fmtNum(r.price)),
      under(r, sort)));
    // Swiping left is the browser's own sideways scroll. The button it uncovers repeats "Bỏ theo dõi" for the finger only.
    const slide = h('div', {
      class: 'swipe',
      onpointerdown: () => { // not on scroll: a row on its way back would close the one being opened
        for (const other of el.querySelectorAll('.swipe')) if (other !== slide && other.scrollLeft > 0) other.scrollTo({ left: 0, behavior: 'smooth' });
      },
    }, head, h('button', { class: 'swipe-del', type: 'button', tabindex: '-1', 'aria-hidden': 'true', 'data-del': r.t, onclick: () => remove(r.t) }, 'Xóa'));
    wrap.append(slide);
    if (open.has(r.t)) wrap.append(details(r, chipBox));
    return wrap;
  }

  function add(event) {
    event.preventDefault();
    const t = parseTicker(addText);
    const data = ctx.personal();
    if (!t) addError = BAD_TICKER;
    else if (!ctx.dataset()?.stocks.some((s) => s.t === t)) addError = `Không có mã ${t} trong dữ liệu quét.`;
    else if (hasWatch(data, t)) addError = `${t} đã có trong danh sách.`;
    else {
      const typed = addText;
      addText = '';
      addError = '';
      if (ctx.savePersonal(toggleWatch(data, t))) return;
      addText = typed;
    }
    render();
  }

  function addForm() {
    const input = h('input', {
      type: 'text', list: 'lookup-list', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false',
      maxlength: '10', placeholder: 'Ví dụ FPT', 'data-key': 'add',
      oninput: (e) => {
        const box = e.target;
        const upper = box.value.toUpperCase();
        if (!e.isComposing && upper !== box.value) {
          const at = box.selectionStart;
          box.value = upper;
          box.setSelectionRange(at, at);
        }
        addText = box.value;
      },
    });
    input.value = addText;
    return h('form', { class: 'form', onsubmit: add },
      h('label', { class: 'fld' }, 'Thêm mã', input),
      h('button', { class: 'btn primary', type: 'submit', 'data-key': 'add-btn' }, 'Thêm'));
  }

  function body() {
    if (!ctx.dataset()) {
      return [h('div', { class: 'empty' }, h('h3', null, 'Chưa có dữ liệu'), h('p', null, 'Mở khoá dữ liệu bằng mật khẩu để xem danh sách theo dõi.'))];
    }
    passing = ctx.passing();
    fresh = freshWatchSets(ctx.journal?.(), ctx.presets?.(), ctx.dataset().session?.date, passing?.names);
    const rows = watchRows(ctx.personal().watch, ctx.quotes(), { sort, flip, dataset: ctx.dataset() });
    const isFresh = (r) => fresh.get(r.t)?.length > 0;
    const isHitRow = (r) => r.hitAbove || r.hitBelow;
    const matchFilter = (r) => filter === 'hit' ? isHitRow(r) : filter === 'fresh' ? isFresh(r) : true;
    const counts = {
      all: rows.length,
      hit: rows.filter(isHitRow).length,
      fresh: rows.filter(isFresh).length,
    };
    const shown = filter === 'all' ? rows : rows.filter(matchFilter);
    shownOrder = shown.filter((r) => !r.missing).map((r) => r.t);
    const down = (sort === 't' || sort === 'near') === flip; // big to small, far to near, or Z to A
    const ends = sort === 't' ? ['A đến Z', 'Z đến A'] : sort === 'near' ? ['gần đến xa', 'xa đến gần'] : ['thấp đến cao', 'cao đến thấp'];
    return [
      h('div', { class: 'card' }, addForm(), addError ? h('p', { class: 'err', role: 'alert' }, addError) : null),
      rows.length === 0
        ? h('div', { class: 'empty' }, h('h3', null, 'Chưa theo dõi mã nào'),
          h('p', null, 'Gõ mã vào ô trên rồi bấm "Thêm".'))
        : [
          h('div', { class: 'seg watch-filter', role: 'group', 'aria-label': 'Lọc nhanh' }, WATCH_FILTERS.map(([k, label]) => h('button', {
            type: 'button', 'aria-pressed': String(filter === k), 'data-key': `filter:${k}`,
            onclick: () => { filter = k; render(); },
          }, counts[k] > 0 ? `${label} (${counts[k]})` : label))),
          h('div', null, h('p', { class: 'seg-label' }, 'Xếp theo'),
          h('div', { class: 'seg seg-wrap', role: 'group', 'aria-label': 'Xếp theo' }, WATCH_SORTS.map(([k, label]) => h('button', {
            type: 'button', 'aria-pressed': String(sort === k), 'data-key': `sort:${k}`,
            'aria-label': sort === k ? (k === 'custom' ? label : `${label}, ${ends[Number(down)]}`) : null,
            onclick: () => { flip = k === 'custom' ? false : (sort === k ? !flip : false); sort = k; render(); },
          }, sort === k && k !== 'custom' ? `${label} ${down ? '↓' : '↑'}` : label)))),
          shown.length === 0
            ? h('div', { class: 'empty watch-filter-empty' },
              h('p', null, filter === 'hit' ? 'Chưa có mã nào chạm mức báo.' : 'Chưa có mã nào mới lọt bộ lọc.'),
              h('button', { class: 'btn ghost', type: 'button', 'data-key': 'filter-reset', onclick: () => { filter = 'all'; render(); } }, 'Xem tất cả'))
            : h('div', { class: 'card rows' }, shown.map(item))],
      rows.some((r) => passing?.names.has(r.t)) ? h('p', { class: 'foot' }, 'Nhiều bộ lọc dùng chung điều kiện xu hướng, nên lọt nhiều bộ không có nghĩa là chắc chắn hơn.') : null,
      shown.length ? h('p', { class: 'foot' }, 'Bấm giữ 1 dòng để kéo xếp thứ tự. Vuốt mã sang trái để xóa. Mức báo so với giá đóng cửa gần nhất, chỉ hiện trong trang này.') : null,
      ctx.storageNote('Danh sách'),
    ].flat().filter(Boolean);
  }

  function render() {
    if (quiet) return;
    cancelDrag();
    const active = el.contains(document.activeElement) ? document.activeElement : null;
    const key = active?.getAttribute('data-key') ?? null;
    const caret = active?.selectionStart ?? null;
    rendering = true;
    try {
      el.replaceChildren(...body());
      const next = key === null ? null : [...el.querySelectorAll('[data-key]')].find((n) => n.getAttribute('data-key') === key);
      if (next) {
        next.focus({ preventScroll: true });
        if (caret !== null) next.setSelectionRange?.(caret, caret);
      }
    } finally {
      rendering = false;
    }
  }

  // Leaving or reloading the page with the cursor still in a field: save what was typed. Switching to another app saves
  // notes only: half a price is a wrong price.
  const flush = (only = '') => {
    const input = document.activeElement;
    const key = el.contains(input) ? input.getAttribute('data-key') : null;
    if (key?.startsWith(only) && drafts.has(key)) input.dispatchEvent(new Event('change'));
  };
  globalThis.addEventListener?.('pagehide', () => flush());
  globalThis.document?.addEventListener?.('visibilitychange', () => { if (document.visibilityState === 'hidden') flush('note:'); });

  return { render };
}
