// The tab frame: address <-> open tab, the private data of this device and what the dashboard tabs share.
// Only the open tab is drawn. The filter tab is static markup and belongs to main.js.
import { TABS, parseRoute, routeHash } from './tabs.js';
import { quotesOf } from '../dash/stats.js';
import { PERSONAL_KEY, readPersonal, writePersonal, toggleWatch } from './personal.js';
import { mount as mountTicker } from './dash-ticker.js';
import { mount as mountWatch } from './dash-watch.js';
import { mount as mountPortfolio } from './dash-portfolio.js';
import { mount as mountSector } from './dash-sector.js';

const TOAST_MS = 4000;
const $ = (id) => document.getElementById(id);

// getDataset() -> dataset | null; filterIndustry(id) narrows the filter tab; onTab(tab) runs after every tab change.
export function createShell({ getDataset, store, filterIndustry, onTab }) {
  let route = parseRoute(location.hash);
  let personal = readPersonal(store);
  let quotes = new Map();
  let quotesFor = null; // the dataset `quotes` was computed from
  let drawnFor; // the dataset the open tab shows
  let toastTimer = null;
  const scrolls = new Map(); // address -> scroll position

  const go = (tab, arg = null) => {
    const hash = routeHash(tab, arg);
    if (location.hash === hash) open(); else location.hash = hash;
  };
  function message(text) {
    const el = $('toast');
    el.textContent = text;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, TOAST_MS);
  }
  const ctx = {
    dataset: getDataset,
    quotes() {
      const ds = getDataset();
      if (ds !== quotesFor) { quotes = ds ? quotesOf(ds) : new Map(); quotesFor = ds; }
      return quotes;
    },
    personal: () => personal,
    savePersonal(data) {
      try { writePersonal(store, data); } catch (e) { message(e.message); return false; }
      personal = data;
      draw();
      return true;
    },
    // Follow or unfollow; asks first when a note or an alert price would be lost.
    toggleWatch(t) {
      const w = personal.watch.find((x) => x.t === t);
      if (w && (w.note || w.above !== null || w.below !== null) && !window.confirm(`Bỏ theo dõi ${t}? Ghi chú và mức báo sẽ mất.`)) return false;
      return ctx.savePersonal(toggleWatch(personal, t));
    },
    openTicker: (t) => go('ma', t),
    filterIndustry(id) { filterIndustry(id); go('loc'); },
    message,
  };
  const views = {
    ma: mountTicker($('tab-ma'), ctx),
    'theo-doi': mountWatch($('tab-theo-doi'), ctx),
    'danh-muc': mountPortfolio($('tab-danh-muc'), ctx),
    nganh: mountSector($('tab-nganh'), ctx),
  };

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
    draw();
  }

  history.scrollRestoration = 'manual';
  let at = location.hash;
  addEventListener('hashchange', () => {
    scrolls.set(at, scrollY);
    at = location.hash;
    route = parseRoute(at);
    open();
    scrollTo(0, scrolls.get(at) ?? 0);
  });
  // Another browser tab of this page changed the private data: show that, so neither overwrites the other with old data.
  addEventListener('storage', (e) => {
    if (e.key !== null && e.key !== PERSONAL_KEY) return;
    personal = readPersonal(store);
    draw();
  });

  return {
    start: open,
    tab: () => route.tab,
    go,
    message,
    ctx,
    // After a (re)load: redraws the open tab only when the data changed.
    refresh() { if (getDataset() !== drawnFor) draw(); },
  };
}
