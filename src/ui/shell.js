// The tab frame: address <-> open tab, the private data of this device and what the dashboard tabs share.
// Only the open tab is drawn. The filter tab is static markup and belongs to main.js.
import { TABS, parseRoute, routeHash, placeName } from './tabs.js';
import { quotesOf } from '../dash/stats.js';
import { riskFlags, MAX_FLAGS } from '../dash/flags.js';
import { passingSets } from '../screener/near.js';
import { tabAlerts } from '../dash/alerts.js';
import { h } from './view.js';
import { scroller } from './scroller.js';
import { PERSONAL_KEY, loadPersonal, writePersonal, toggleWatch, restoreWatch, badCopies, dropBadCopies } from './personal.js';
import { RECENT_KEY, addRecent, around, readRecent } from '../dash/trail.js';
import { mount as mountTicker } from './dash-ticker.js';
import { mount as mountWatch } from './dash-watch.js';
import { mount as mountPortfolio } from './dash-portfolio.js';
import { mount as mountSector } from './dash-sector.js';

const TOAST_MS = 4000;
const UNDO_MS = 8000; // longer: a button has to be reached
const ALERT_TEXT = { 'theo-doi': 'mã chạm mức báo', 'danh-muc': 'mã chạm cắt lỗ hoặc mục tiêu' };
const $ = (id) => document.getElementById(id);

// Ask the browser not to clear this site's storage when space runs low. Some browsers refuse; nothing depends on the answer.
let askedToKeep = false;
function keepStorage() {
  if (askedToKeep) return;
  askedToKeep = true;
  try { navigator.storage?.persist?.()?.catch?.(() => {}); } catch { /* not offered here */ }
}

// getDataset() -> dataset | null; filterIndustry(id) narrows the filter tab; onTab(tab) runs after every tab change.
// getPresets() -> the filter sets on show, [{ name, base, conditions }].
// `persistent` false: the browser blocks storage, so nothing survives a reload.
// personalSync: see personal-sync.js; onPersonalSaved() runs after every change made here; openSync() shows the sync panel.
export function createShell({ getDataset, getPresets, getJournal = () => null, store, persistent = true, personalSync, onPersonalSaved, openSync, filterIndustry, onTab }) {
  let route = parseRoute(location.hash);
  const load = () => {
    const x = loadPersonal(store);
    if (x.dropped) personalSync.forgetHistory(); // before any save hides that entries are missing
    return x;
  };
  let { data: personal, unsaved } = load(); // unsaved: see loadPersonal
  let quotes = new Map();
  let quotesFor = null; // the dataset `quotes` was computed from
  let passing = { names: new Map(), skipped: [] }; // see passingSets
  let passingFor = []; // what `passing` was computed from
  let drawnFor; // the dataset the open tab shows
  let toastTimer = null;
  const scrolls = new Map(); // address -> scroll position
  let after = null; // runs once after the next tab change
  const trails = new Map(); // address of a ticker -> its trail, so Back also brings the step bar back
  let carried; // `from` of the history entry about to be replaced: its replacement has the same page before it
  let trail = null; // { name, list }: the list the open ticker was picked from, to step through on the ticker tab

  // replace: takes the place of the current history entry
  const go = (tab, arg = null, { replace = false } = {}) => {
    const hash = routeHash(tab, arg);
    if (location.hash === hash) open(); else if (replace) { carried = history.state?.from; location.replace(hash); } else location.hash = hash;
  };
  // A ticker picked by hand starts at its top, also one that was read halfway earlier. Only Back returns to the old position.
  const goTicker = (t, opts) => {
    const hash = routeHash('ma', t);
    scrolls.delete(hash);
    trails.set(hash, trail);
    const same = location.hash === hash;
    go('ma', t, opts);
    if (same) scroller().scrollTop = 0;
  };
  // action: { label, run }, one button in the message, e.g. to undo a deletion
  function message(text, action = null) {
    const el = $('toast');
    const hide = () => { clearTimeout(toastTimer); el.hidden = true; };
    el.replaceChildren(text, ...(action ? [h('button', { type: 'button', onclick: () => { hide(); action.run(); } }, action.label)] : []));
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(hide, action ? UNDO_MS : TOAST_MS);
  }
  const ctx = {
    dataset: getDataset,
    quotes() {
      const ds = getDataset();
      if (ds !== quotesFor) {
        quotes = ds ? quotesOf(ds) : new Map();
        for (const s of ds?.stocks ?? []) { const q = quotes.get(s.t); if (q) q.flags = riskFlags(s).slice(0, MAX_FLAGS); }
        quotesFor = ds;
      }
      return quotes;
    },
    // Which filter sets the followed tickers pass now.
    passing() {
      const ds = getDataset();
      if (!ds) return { names: new Map(), skipped: [] };
      const sets = getPresets();
      const tickers = personal.watch.map((w) => w.t);
      const key = [ds, JSON.stringify(sets), tickers.join()];
      if (key.some((x, i) => x !== passingFor[i])) { passing = passingSets(ds, sets, tickers); passingFor = key; }
      return passing;
    },
    presets: () => getPresets?.() ?? [],
    journal: () => getJournal(),
    personal: () => personal,
    savePersonal(data) {
      if (unsaved !== null) { message('Chưa lưu được: hãy tải bản gốc ở khung vàng phía trên trước.'); return false; }
      try { writePersonal(store, data); } catch (e) { message(e.message); return false; }
      personal = data;
      keepStorage();
      onPersonalSaved();
      draw();
      drawAlerts();
      return true;
    },
    // Where the private data lives, as the closing line of the two private tabs.
    syncOn: () => personalSync.isOn(),
    storageNote: (name) => h('p', { class: 'foot' }, personalSync.isOn() ? `${name} được mã hoá và đồng bộ giữa các máy của bạn. ` : `${name} chỉ lưu trên máy này. `,
      personalSync.isOn() ? null : h('button', { class: 'link', type: 'button', onclick: () => { after = openSync; go('loc'); } }, 'Đồng bộ sang máy khác')),
    // Follow or unfollow; asks first when a note or an alert price would be lost.
    toggleWatch(t) {
      const w = personal.watch.find((x) => x.t === t);
      if (w && (w.note || w.above !== null || w.below !== null) && !window.confirm(`Bỏ theo dõi ${t}? Ghi chú và mức báo sẽ mất.`)) return false;
      const index = personal.watch.indexOf(w);
      if (!ctx.savePersonal(toggleWatch(personal, t))) return false;
      if (w) message(`Đã bỏ theo dõi ${t}.`, { label: 'Hoàn tác', run: () => ctx.savePersonal(restoreWatch(personal, w, index)) });
      return true;
    },
    // from: { name, list }, the list the ticker was picked from
    openTicker(t, from = null, opts) { trail = from; goTicker(t, opts); },
    // Where a ticker stands in that list -> { name, pos, total, prev, next } | null
    stepsOf(t) { const s = around(trail?.list, t); return s && { name: trail.name, ...s }; },
    // The neighbour takes the current history entry, so Back still returns to the list.
    step(t) { goTicker(t, { replace: true }); },
    // The page just before the open one in the browser's history -> its name | null (the page was opened right here).
    backName: () => (history.state?.from ? placeName(history.state.from) : null),
    back() { if (history.state?.from) history.back(); },
    recent: () => readRecent(store.getItem(RECENT_KEY)),
    seen(t) { try { store.setItem(RECENT_KEY, JSON.stringify(addRecent(ctx.recent(), t))); } catch { /* storage full: only a convenience */ } },
    forgetRecent() { store.removeItem(RECENT_KEY); },
    filterIndustry(id, name) {
      filterIndustry(id);
      after = () => { $('results').scrollIntoView({ block: 'start' }); message(`Đang lọc trong ngành ${name}.`); };
      go('loc');
    },
    message,
  };
  const views = {
    ma: mountTicker($('tab-ma'), ctx),
    'theo-doi': mountWatch($('tab-theo-doi'), ctx),
    'danh-muc': mountPortfolio($('tab-danh-muc'), ctx),
    nganh: mountSector($('tab-nganh'), ctx),
  };

  // Watchlist and portfolio tabs: warn when private data was, or will be, lost.
  function download(text) {
    const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    const a = h('a', { href: url, download: 'danh-muc-ban-goc-bi-loi.json' });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  function drawNote() {
    const box = $('personal-note');
    const copies = badCopies(store);
    const button = (text, run) => h('button', { class: 'btn', type: 'button', onclick: run }, text);
    const kids = [];
    if (unsaved !== null || copies.length) {
      kids.push(h('p', null, unsaved !== null
        ? 'Theo dõi và Danh mục có mục bị hỏng, và máy không đủ chỗ cất bản gốc. Tải bản gốc về trước khi sửa, nếu không các mục đó sẽ mất.'
        : 'Theo dõi và Danh mục từng có mục bị hỏng nên không hiện. Bản gốc vẫn được cất trên máy này.'),
      h('div', { class: 'tools' },
        button('Tải bản gốc', () => { for (const x of new Set([...copies, unsaved].filter((x) => x !== null))) download(x); unsaved = null; drawNote(); }),
        unsaved === null ? button('Xoá bản cất', () => { if (window.confirm('Xoá bản gốc đang cất trên máy này?')) { if (ctx.savePersonal(personal)) dropBadCopies(store); drawNote(); } }) : null));
    }
    const problem = personalSync.error();
    if (problem) kids.push(h('p', null, problem));
    const conflicts = personalSync.conflicts();
    if (conflicts.length) {
      kids.push(h('p', null, 'Có chỗ hai máy sửa khác nhau, kiểm lại giúp:'),
        h('ul', null, conflicts.map((c) => h('li', null, c.text))),
        h('div', { class: 'tools' }, button('Đã xem', () => { personalSync.clearConflicts(); drawNote(); })));
    }
    if (!persistent) kids.push(h('p', null, 'Trình duyệt đang chặn lưu trữ: tải lại trang là mất Theo dõi và Danh mục. Hãy xuất file sao lưu trước khi đóng.'));
    box.replaceChildren(...kids);
    // while saving is refused the note is needed wherever something can be saved
    box.hidden = kids.length === 0 || (unsaved === null && !['theo-doi', 'danh-muc'].includes(route.tab));
  }

  // A number on the two private tabs: entries that reached a price the user set.
  function drawAlerts() {
    const counts = tabAlerts(personal, ctx.quotes());
    for (const a of $('tabs').children) {
      const n = counts[a.dataset.tab] ?? 0;
      a.querySelector('.tab-n')?.remove();
      if (n) a.append(h('b', { class: 'tab-n' }, n > 99 ? '99+' : String(n), h('span', { class: 'sr' }, ` ${ALERT_TEXT[a.dataset.tab]}`)));
    }
  }
  function draw() {
    drawnFor = getDataset();
    views[route.tab]?.render(route.arg);
  }
  function open() {
    for (const t of TABS) $(`tab-${t}`).hidden = t !== route.tab;
    for (const a of $('tabs').children) {
      if (a.dataset.tab === route.tab) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
      if (a.dataset.tab === 'ma' && route.tab === 'ma') a.setAttribute('href', routeHash('ma', route.arg)); // come back to the same ticker
    }
    onTab(route.tab);
    drawNote();
    draw();
    // The control that led here is gone: hand the keyboard to the new tab instead of the top of the page.
    const focused = document.activeElement;
    if (!focused || focused === document.body || focused.closest('[hidden]')) $(`tab-${route.tab}`).focus({ preventScroll: true });
  }

  history.scrollRestoration = 'manual';
  const here = () => location.hash || '#loc'; // the page opens without a hash
  let at = here();
  // Each history entry remembers the address before it. An entry without a state is new; one that Back or a reload brings up keeps its own.
  const mark = (from) => { if (!history.state || !('from' in history.state)) history.replaceState({ ...history.state, from }, ''); };
  mark(null);
  addEventListener('hashchange', () => {
    scrolls.set(at, scroller().scrollTop);
    mark(carried === undefined ? at : carried); // null: the replaced page was opened right here
    carried = undefined;
    at = here();
    route = parseRoute(at);
    if (trails.has(at)) trail = trails.get(at);
    open();
    scroller().scrollTop = scrolls.get(at) ?? 0;
    const run = after;
    after = null;
    run?.();
  });
  // The tab that is already open: back to its top, as phone apps do.
  $('tabs').addEventListener('click', (e) => {
    const hash = e.target.closest('a')?.hash;
    if (!hash || hash !== here()) return;
    e.preventDefault();
    scroller().scrollTo({ top: 0, behavior: 'smooth' });
  });
  function reloadPersonal() {
    ({ data: personal, unsaved } = load());
    drawNote();
    draw();
    drawAlerts();
  }
  // Another browser tab of this page changed the private data: show that, so neither overwrites the other with old data.
  addEventListener('storage', (e) => {
    if (e.key !== null && e.key !== PERSONAL_KEY) return;
    reloadPersonal();
  });

  return {
    start: open,
    tab: () => route.tab,
    go,
    message,
    ctx,
    reloadPersonal, // a sync changed the private data
    refreshNote: drawNote,
    // After a (re)load: redraws the open tab only when the data changed.
    refresh() { if (getDataset() !== drawnFor) draw(); drawAlerts(); },
    presetsChanged() { if (route.tab === 'theo-doi') draw(); },
  };
}
