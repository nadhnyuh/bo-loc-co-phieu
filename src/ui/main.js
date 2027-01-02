// Filter page: loads the encrypted package (loader), screens it in the browser and renders. Never calls TCBS.
import { clampSessions, FOREIGN_DEFAULT_N } from '../shared/foreign.js';
import { PRESETS, DEFAULT_BASE, normBase, newCondition, validateCondition, unitsNeeded } from '../screener/model.js';
import { screen, evalCondition, inScope, rsnContext } from '../screener/evaluate.js';
import { sma, rsiWilder, highest, lowest } from '../indicators/indicators.js';
import { divYield, shareDiv, listedSince, closedDivYear } from '../shared/fund.js';
import { listPresets, shownBuiltins, STRICT_PAIR, pressedId, builtinName, groupPresets, savePreset, suggestName, renamePreset, updatePreset, deletePreset, restorePreset, exportPresets, importPresets, validPreset, INVALID_MSG, PRESETS_KEY } from './presets.js';
import { createSyncer } from './sync.js';
import { mountSync } from './sync-ui.js';
import { createPersonalSync } from './personal-sync.js';
import { createLoader, openKv, resolveDataBase } from './loader.js';
import { tickerNotes } from '../screener/comment.js';
import { SCORE_PARTS, SCORE_LEVELS, normScoreFilter, scoreFilterOn, filterByScore, createScorer } from '../dash/score-filter.js';
import { isStaleSeries } from '../dash/stats.js';
import { riskFlags, MAX_FLAGS } from '../dash/flags.js';
import { createShell } from './shell.js';
import { mountJournal } from './journal-ui.js';
import { newSince } from '../dash/journal.js';
import { fmtDate } from '../shared/format.js';
import { mountNear } from './near-ui.js';
import { mountJump } from './jump.js';
import { createPresetCounts } from './preset-counts.js';
import { around } from '../dash/trail.js';
import { hasWatch } from './personal.js';
import { searchTickers } from '../dash/ticker.js';
import { watchViewportShift } from './viewport-shift.js';
import { statusCopy, freshnessLabel, isStale, fundNote } from './copy.js';
import { scroller } from './scroller.js';
import { EXCHANGES, parseState, serializeState, resolveOpen, isDirty, canonical } from './persist.js';
import {
  h, parseCapBn, EMPTY_ROWS_TEXT, TYPE_LABELS, condRow, condGroupLabel, groupConds, setRowError, renderTable, renderDetail, renderMarket, renderForeign, foreignRows, foreignLastDate, industryNames,
  condColumns, addTree, parseAddValue, sortValue, resolveSort, checkText, industryOptions, industrySummary,
  removeConds, tickerForeignRows, describeCondition, matchList,
} from './view.js';

const STORE_KEY = 'tcbs-screener:v1'; // localStorage key of the current filter
const FOREIGN_N_KEY = 'tcbs-screener:foreign-n';
const THEME_KEY = 'tcbs-screener:theme'; // read back by the small script in index.html, before the first paint
const FOLDS_KEY = 'tcbs-screener:folds'; // which foldable blocks are open: { 'filter-box': bool, 'tools-box': bool }
const FRESHNESS_TICK_MS = 60000;
const DEBOUNCE_MS = 150;
const $ = (id) => document.getElementById(id);

// ---------- state ----------
const state = { base: structuredClone(DEFAULT_BASE), conditions: structuredClone(PRESETS[0].conditions), open: null };
const loader = createLoader({ base: resolveDataBase(location) });
let dataset = null;
let manifest = null;
let haveWM = false; // the loaded dataset carries weekly/monthly series
let wmUnavailable = false; // weekly/monthly asked for but the package has none: stop re-asking until a manual reload
let loading = false;
let sort = { key: 'rs', dir: 'desc' };
let selected = null;
let lastRows = [];
let scoreFilter = normScoreFilter(null); // in-session only: the scores are conventions, so they are not part of a saved filter
let scorer = { dataset: null, of: null };
let shell = null; // tab frame and the four dashboard tabs (shell.js)
const openConds = new Set(); // phone: condition cards unfolded for editing
const shutGroups = new Set(); // condition groups the user folded, by label

const store = (() => { try { return localStorage; } catch { return null; } })();
const memory = new Map();
const safeStore = store ?? { getItem: (k) => memory.get(k) ?? null, setItem: (k, v) => { memory.set(k, String(v)); }, removeItem: (k) => { memory.delete(k); } };
let syncUi = null;
let updateNear = null; // the "one condition short" fold (near-ui.js)
let journalBox = null; // the signal journal fold (journal-ui.js)
let journal = null; // for the "Mới lọt" labels; null = not read, and then there are simply no labels
let journalTask = null; // its download, shared by the labels and the fold
let journalAsked = false; // the labels ask once per load of the data
// Watchlist and portfolio: opt-in, encrypted before they leave this device (personal-sync.js).
const personalSync = createPersonalSync({
  store: safeStore,
  keys: () => openKv(),
  onChange: () => shell?.reloadPersonal(),
  onStatus: () => { syncUi?.refresh(); shell?.refreshNote(); },
});
const syncer = createSyncer({
  store: safeStore,
  fetch: (u, i) => globalThis.fetch(u, i),
  onStatus: (s) => syncUi?.onStatus(s),
  onChange: () => refreshPresetUi(), // the Gist brought changes: redraw the list
  extra: (ctx) => personalSync.round(ctx),
  onDisconnect: () => { personalSync.disable(); },
});

function loadState() {
  let parsed;
  try { parsed = parseState(JSON.parse(localStorage.getItem(STORE_KEY))); } catch { parsed = parseState(null); }
  const { open, ...rest } = parsed;
  Object.assign(state, rest);
  // An open filter that no longer exists (deleted in another tab) counts as none.
  state.open = resolveOpen(open ?? null, listPresets(safeStore));
  followStored();
}
// The open filter was saved, restored or synced elsewhere (another tab or device) since it was opened here:
// an unedited page takes the stored version, an edited one keeps its edits and renderOpenBar says so.
const storedOpen = () => (state.open ? listPresets(safeStore).find((p) => p.id === state.open.id) ?? null : null);
const changedElsewhere = (cur) => canonical(cur) !== canonical(state.open.snapshot);
function followStored() {
  const cur = storedOpen();
  if (!cur || isDirty(state) || !changedElsewhere(cur) || !validPreset(cur)) return false; // a set this version cannot read is not taken over
  adoptPreset(cur);
  return true;
}
function saveState() {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(serializeState(state))); } catch { /* private mode */ }
}

// ---------- messages ----------
function showError(text) { const e = $('error'); e.textContent = text; e.hidden = false; }
function hideError() { $('error').hidden = true; $('error').textContent = ''; }
function showMsg(text, warn = false) { const m = $('msg'); m.textContent = text ?? ''; m.hidden = !text; m.classList.toggle('warn', warn); }

// ---------- lock ----------
function showLock(text) {
  $('lock').hidden = false;
  if (text) $('lock-text').textContent = text;
}
function hideLock() { $('lock').hidden = true; $('lock-err').hidden = true; $('pass').value = ''; }

// ---------- load ----------
let activeTab = 'loc';
const needWM = () => activeTab === 'ma' || activeTab === 'theo-doi' || unitsNeeded(state.conditions).some((u) => u === 'W' || u === 'M');
const baseValid = () => Number.isFinite(state.base.minValueBn) && state.base.minValueBn >= 0 && state.base.exchanges.length > 0;

function applyResult(r, wm) {
  if (r.dataset) {
    dataset = r.dataset; manifest = r.manifest; haveWM = r.dataset.hasWM === true;
    fillLookup();
  }
  else if (r.manifest && !dataset) manifest = r.manifest;
  if (r.status === 'ok' && wm && !haveWM) wmUnavailable = true;
}

async function doLoad(fromButton = false) {
  if (loading) return;
  loading = true;
  $('btn-reload').disabled = true;
  hideError();
  const wm = needWM();
  try {
    // Saved data first: the screen is usable before the network answers.
    if (!dataset) {
      const c = await loader.loadCached({ needWM: wm });
      if (c.dataset) { applyResult(c, wm); render(); }
    }
    showMsg(dataset ? 'Đang kiểm tra dữ liệu mới…' : 'Đang tải dữ liệu…');
    const r = await loader.load({ needWM: wm });
    applyResult(r, wm);
    if (r.status === 'locked') {
      showMsg(null);
      $('btn-forget').hidden = !(await loader.hasKey());
      const text = statusCopy('locked');
      showLock(text);
      if (fromButton && text && scroller().scrollTop > 0) shell?.message(text);
    } else {
      const text = statusCopy(r.status, Boolean(dataset));
      showMsg(text, true);
      if (fromButton && text && scroller().scrollTop > 0) shell?.message(text);
      hideLock();
      $('btn-forget').hidden = false;
    }
  } catch (err) {
    showMsg(null);
    const text = `Không tải được dữ liệu (${err?.code || 'lỗi'}) — thử lại sau.`;
    showError(text);
    if (fromButton && text && scroller().scrollTop > 0) shell?.message(text);
  } finally {
    loading = false;
    $('btn-reload').disabled = false;
    dropJournal();
    render();
    journalBox.refresh();
    updateKeyNote();
  }
}

function dropJournal() { journal = null; journalTask = null; journalAsked = false; }

// -> { status, journal } as loader.journal. One download serves both users; a failed one is tried again on the next call.
function loadJournal(opts) {
  if (journalTask && !opts?.pass) return journalTask;
  const task = loader.journal(opts).catch(() => ({ status: 'offline', journal: null })).then((r) => {
    if (journalTask !== task) return r; // newer data or a forgotten passphrase meanwhile
    if (r.status === 'ok') { journal = r.journal; render(); shell?.presetsChanged(); } else journalTask = null;
    return r;
  });
  journalTask = task;
  return task;
}

// What matched the open preset in the session before this one. null: not a preset as recorded, or the journal cannot tell.
function previousPicks() {
  if (!dataset || !state.open?.builtIn) return null;
  if (!journal) {
    if (!loading && !journalAsked) { journalAsked = true; loadJournal(); }
    return null;
  }
  try { return newSince(journal, { base: state.base, conditions: state.conditions }, dataset.session?.date); } catch { return null; }
}

async function updateKeyNote() {
  try { $('key-note').hidden = !(await loader.memoryOnly()); } catch { /* ignore */ }
}

async function unlock(ev) {
  ev.preventDefault();
  const pass = $('pass').value;
  if (!pass.trim()) return;
  const btn = $('btn-unlock');
  btn.disabled = true;
  btn.textContent = 'Đang mở khoá…';
  try {
    const ok = await loader.unlock(pass);
    if (!ok) { const e = $('lock-err'); e.textContent = 'Sai mật khẩu — dữ liệu đã lưu trên máy vẫn giữ nguyên.'; e.hidden = false; return; }
    hideLock();
    wmUnavailable = false;
    await doLoad();
  } catch (err) {
    const e = $('lock-err');
    e.textContent = err?.code === 'no_package' ? statusCopy('empty') : err?.code === 'offline_first' ? statusCopy('offline_first') : `Không mở khoá được (${err?.code || 'lỗi'}).`;
    e.hidden = false;
  } finally {
    btn.disabled = false;
    btn.textContent = 'Mở khoá';
  }
}

async function forget() {
  await loader.forget();
  dropJournal();
  dataset = null; manifest = null; haveWM = false; wmUnavailable = false; selected = null;
  fillLookup();
  $('btn-forget').hidden = true;
  showMsg(null);
  showLock('Đã quên mật khẩu trên máy này. Nhập lại để dùng tiếp.');
  render();
  journalBox.refresh();
}

// Whether an edit needs a (cheap, cached) reload: weekly/monthly series were not asked for yet.
const needsLoad = () => Boolean(dataset) && baseValid() && needWM() && !haveWM && !wmUnavailable;
function afterEdit() {
  if (followStored()) { syncBaseInputs(); renderConds(); presetMsg(TOOK_NEWER); } // the last unsaved edit was undone by hand
  saveState();
  renderOpenBar();
  markOpenPreset();
  if (needsLoad()) doLoad(); else render();
}
let timer = null; // condition inputs
let minValueTimer = null; // GTGD input, separate so typing in one never cancels the other
function afterTyping() { clearTimeout(timer); timer = setTimeout(afterEdit, DEBOUNCE_MS); }

// ---------- rendering ----------
function validation() {
  const invalid = [];
  for (const c of state.conditions) if (c.on) { const m = validateCondition(c); if (m) invalid.push({ id: c.id, msg: m }); }
  const ok = Number.isFinite(state.base.minValueBn) && state.base.minValueBn >= 0;
  return { invalid, baseMsg: ok ? null : 'Ngưỡng GTGD không hợp lệ' };
}

function sorted(rows) {
  const { key, dir } = sort;
  const m = dir === 'asc' ? 1 : -1;
  return [...rows].sort((a, b) => {
    const x = sortValue(a, key); const y = sortValue(b, key);
    const xn = x == null; const yn = y == null;
    if (xn || yn) return xn === yn ? 0 : xn ? 1 : -1; // empty values last either way
    return (typeof x === 'string' ? x.localeCompare(y) : x - y) * m;
  });
}

let shownOrder = []; // tickers in the order of the results table
let updateJump = () => {};
const refreshCounts = createPresetCounts({
  getDataset: () => dataset, getSets: shownSets,
  show(id, n) {
    const el = document.querySelector(`[data-preset="${CSS.escape(id)}"]`);
    if (el) { if (n === null) delete el.dataset.n; else el.dataset.n = n.toLocaleString('vi-VN'); }
  },
});
let countedOn = null; // "dataset + weekly bars" the preset counts were last asked for
let foreignN = FOREIGN_DEFAULT_N;
try { foreignN = clampSessions(localStorage.getItem(FOREIGN_N_KEY)); } catch { /* no storage: default */ }
function renderForeignBlock() {
  renderForeign($('foreign'), foreignRows(dataset?.market?.foreign, industryNames(dataset?.stocks), foreignN), foreignN, (raw) => {
    foreignN = clampSessions(raw);
    try { localStorage.setItem(FOREIGN_N_KEY, String(foreignN)); } catch { /* ignore */ }
    renderForeignBlock();
  }, foreignLastDate(dataset?.market?.foreign));
}

// The market block belongs to the filter and industry tabs.
function renderMarketCard() {
  $('market-card').hidden = !['loc', 'nganh'].includes(shell?.tab() ?? 'loc') || ($('market').hidden && $('foreign').hidden);
}

function renderFreshness() {
  const now = Date.now();
  const el = $('freshness');
  el.textContent = freshnessLabel(manifest);
  const stale = isStale(manifest, now);
  el.classList.toggle('stale', stale);
  $('stale').hidden = !stale;
  renderMarket($('market'), dataset?.market?.close != null ? dataset.market : null);
  renderForeignBlock();
  renderMarketCard();
  const note = unitsNeeded(state.conditions).includes('F') || !dataset ? fundNote(manifest, now) : null;
  $('fund-note').hidden = !note;
  $('fund-note').textContent = note ?? '';
}

// Units (ngày/tuần/tháng) that some in-scope stock still lacks.
function missingUnitNames() {
  const need = unitsNeeded(state.conditions);
  const scoped = dataset.stocks.filter((s) => inScope(s, state.base));
  const names = [];
  if (scoped.some((s) => !s.d)) names.push('ngày');
  if (need.includes('F') && scoped.some((s) => s.d && !s.f)) names.push('chỉ số cơ bản');
  if (need.includes('W') && scoped.some((s) => s.d && !s.w)) names.push('tuần');
  if (need.includes('M') && scoped.some((s) => s.d && !s.m)) names.push('tháng');
  return names;
}

function renderNotes(res, byScore, since) {
  const notes = [];
  if (since && lastRows.length > 0) {
    const n = lastRows.filter((r) => r.isNew).length;
    notes.push(`${n > 0 ? `${n} mã mới lọt` : 'Không có mã mới lọt'} so với phiên ${fmtDate(since.s)}.`);
  }
  if (byScore?.noData > 0) notes.push(`${byScore.noData} mã bị loại vì chưa đủ số liệu để chấm điểm`);
  if (res && res.missing > 0) notes.push(`${res.missing} mã bị loại vì thiếu dữ liệu`);
  if (res && res.notLoaded > 0) {
    const names = missingUnitNames();
    notes.push(`${res.notLoaded} mã chưa có dữ liệu ${names.join('/') || 'ngày'} trong gói này`);
  }
  if (dataset && dataset.loaded < dataset.universe) notes.push(`Gói dữ liệu mới có ${dataset.loaded}/${dataset.universe} mã — kết quả chưa đủ`);
  $('notes').replaceChildren(...notes.map((n) => h('p', null, n)));
}

function render() {
  const { invalid, baseMsg } = validation();
  // inline validation never depends on the data
  document.querySelectorAll('.cond').forEach((el) => setRowError(el, invalid.find((i) => i.id === el.dataset.id)?.msg));
  const be = $('base-err');
  const noEx = state.base.exchanges.length === 0;
  be.hidden = !(baseMsg || noEx);
  be.textContent = baseMsg || (noEx ? 'Chọn ít nhất một sàn' : '');
  $('min-value').classList.toggle('bad', Boolean(baseMsg));
  $('invalid-msg').hidden = invalid.length === 0 && !baseMsg;

  renderIndustryPicker();
  renderFreshness();
  let res = null;
  let byScore = null;
  const since = previousPicks();
  if (dataset) {
    res = screen(dataset, state.conditions, state.base);
    const stale = new Set(dataset.stocks.filter((s) => isStaleSeries(s.d, dataset.session?.date)).map((s) => s.t));
    const byTicker = new Map(dataset.stocks.map((s) => [s.t, s]));
    lastRows = res.rows.map((r) => ({ ...r, stale: stale.has(r.t), isNew: !stale.has(r.t) && since?.test(r.t) === true, flags: riskFlags(byTicker.get(r.t)).slice(0, MAX_FLAGS) }));
    if (scoreFilterOn(scoreFilter)) {
      if (scorer.dataset !== dataset) scorer = { dataset, of: createScorer(dataset) };
      byScore = filterByScore(lastRows, scoreFilter, scorer.of);
      lastRows = byScore.rows;
    }
    $('count').textContent = invalid.length || baseMsg ? '' : byScore ? `${lastRows.length}/${res.rows.length} mã` : `${res.rows.length} mã`; // "0 mã" would read as a result
  } else {
    lastRows = [];
    $('count').textContent = '';
  }
  const maLabel = lastRows[0]?.maLabel || 'MA50';
  const condCols = condColumns(state.conditions);
  const scoreCols = byScore ? SCORE_PARTS : [];
  sort = resolveSort(sort, condCols, scoreCols);
  const inOrder = sorted(lastRows);
  shownOrder = inOrder.map((r) => r.t);
  const readable = Boolean(dataset) && !invalid.length && !baseMsg;
  $('btn-copy').hidden = !readable || shownOrder.length === 0;
  updateJump(readable ? shownOrder.length : null);
  if (countedOn?.dataset !== dataset || countedOn?.wm !== dataset?.hasWM) { countedOn = { dataset, wm: dataset?.hasWM }; refreshCounts(); }
  renderTable($('tbl'), inOrder, sort, maLabel, (k) => {
    const wrap = $('tbl')?.parentElement;
    const left = wrap?.scrollLeft ?? 0;
    const top = wrap?.scrollTop ?? 0;
    const pageTop = scroller().scrollTop;
    sort = { key: k, dir: sort.key === k ? (sort.dir === 'asc' ? 'desc' : 'asc') : (k === 't' || k === 'ex' || k === 'ind' ? 'asc' : 'desc') };
    render();
    if (wrap) { wrap.scrollLeft = left; wrap.scrollTop = top; }
    scroller().scrollTop = pageTop;
    $('tbl')?.querySelector(`button[data-sort="${CSS.escape(k)}"]`)?.focus({ preventScroll: true });
  }, pick, condCols, dataset ? (byScore && res.rows.length ? EMPTY_SCORE_TEXT : EMPTY_ROWS_TEXT) : null, scoreCols);
  updateNear({ ok: Boolean(dataset) && !invalid.length && !baseMsg && !noEx, dataset, conditions: state.conditions, base: state.base, rows: res?.rows.length ?? 0 });
  renderNotes(res, byScore, since);
  renderScoreFilter();
  renderFilterSummary();
  renderSelected();
  shell?.refresh();
}
// The score filter above the results: one level per part, applied to the rows the conditions let through.
const EMPTY_SCORE_TEXT = 'Không có mã nào đạt mức điểm đã chọn — thử hạ mức hoặc chọn "Bất kỳ".';
function mountScoreFilter() {
  $('score-row').replaceChildren(...SCORE_PARTS.map(([k, label]) => h('label', { class: 'chk' }, label,
    h('select', { 'data-score': k, onchange: (e) => { scoreFilter = normScoreFilter({ ...scoreFilter, [k]: e.target.value }); render(); } },
      SCORE_LEVELS.map(([v, text]) => h('option', { value: v }, text))))));
  $('btn-score-off').addEventListener('click', () => { scoreFilter = normScoreFilter(null); render(); });
}
function renderScoreFilter() {
  const levels = new Map(SCORE_LEVELS);
  for (const el of $('score-row').querySelectorAll('select')) el.value = scoreFilter[el.dataset.score];
  $('score-sum').textContent = SCORE_PARTS.filter(([k]) => scoreFilter[k]).map(([k, label]) => `${label}: ${levels.get(scoreFilter[k]).toLowerCase()}`).join(' · ') || 'Đang tắt';
  $('btn-score-off').hidden = !scoreFilterOn(scoreFilter);
}
// One line that says what the folded filter does.
function renderFilterSummary() {
  const on = state.conditions.filter((c) => c.on).length;
  const min = Number.isFinite(state.base.minValueBn) ? ` · GTGD ≥ ${String(state.base.minValueBn).replace('.', ',')} tỷ` : '';
  $('filter-sum').textContent = `${on} điều kiện · ${state.base.exchanges.join(', ') || 'chưa chọn sàn'}${min}${state.base.industries?.length ? ` · ${state.base.industries.length} ngành` : ''}`;
}

// ---------- industry picker ----------
function setIndustries(ids) {
  const next = normBase({ ...state.base, industries: ids });
  if (next.industries) state.base.industries = next.industries; else delete state.base.industries;
  afterEdit();
}
function renderIndustryPicker() {
  const opts = industryOptions(dataset ? dataset.stocks : [], state.base);
  const list = $('ind-list');
  const det = $('ind-pick');
  $('ind-sum').textContent = industrySummary(opts, state.base);
  $('ind-note').hidden = !state.base.industries?.length;
  $('ind-note').firstElementChild.textContent = $('ind-sum').textContent;
  list.inert = !opts.hasData;
  if (!opts.hasData) { det.open = false; list.replaceChildren(); return; }
  const focusId = document.activeElement?.dataset?.ind ?? (document.activeElement?.id === 'ind-all' ? 'all' : null);
  const chosen = opts.items.filter((i) => i.checked).map((i) => i.id);
  const kids = [h('label', { class: 'chk' },
    h('input', { type: 'checkbox', id: 'ind-all', checked: chosen.length === 0, onchange: () => setIndustries([]) }), 'Tất cả ngành')];
  for (const it of opts.items) {
    kids.push(h('label', { class: 'chk' },
      h('input', {
        type: 'checkbox', 'data-ind': it.id, checked: it.checked,
        onchange: (e) => setIndustries(e.target.checked ? [...chosen, it.id] : chosen.filter((x) => x !== it.id)),
      }), it.gone ? it.name : `${it.name} (${it.count})`));
  }
  if (opts.unknown > 0) kids.push(h('p', { class: 'hint' }, `Chưa rõ ngành: ${opts.unknown} mã (luôn được giữ khi lọc ngành)`));
  const listTop = list.scrollTop;
  list.replaceChildren(...kids);
  list.scrollTop = listTop;
  if (focusId) (focusId === 'all' ? $('ind-all') : list.querySelector(`[data-ind="${focusId}"]`))?.focus({ preventScroll: true });
}

// ---------- detail ----------
const last = (a) => a[a.length - 1];
// The open panel has its own history entry, so the phone's Back button closes it instead of leaving the tab.
let detailEntry = false;
const RESULTS = () => ({ name: 'Kết quả lọc', list: shownOrder });
async function copyResults() {
  const list = shownOrder;
  try { await navigator.clipboard.writeText(list.join(', ')); shell.message(`Đã chép ${list.length} mã.`); } catch { shell.message('Trình duyệt không cho chép. Bạn thử lại hoặc tự bôi đen bảng.'); }
}
function pick(t) {
  selected = t;
  renderSelected();
  if ($('detail').hidden) return;
  // After a reload or Forward the current entry already is a panel entry: use it, a second one would swallow a Back press.
  if (!history.state?.detail) history.pushState({ detail: true }, '');
  detailEntry = true;
  $('detail').focus();
}
// The previous / next ticker of the results, in the open sheet. The keyboard stays on the button it pressed.
function stepDetail(t) {
  const el = $('detail');
  const key = document.activeElement?.dataset.key;
  pick(t);
  el.scrollTop = 0;
  if (key) (el.querySelector(`.steps [data-key="${CSS.escape(key)}"]:enabled`) ?? el.querySelector('.steps .btn:enabled'))?.focus({ preventScroll: true });
}
function dismissDetail() {
  closeDetail();
  if (detailEntry) { detailEntry = false; history.back(); }
}
// "Tra mã": open any scanned ticker's detail, whether or not it passes the current filter.
function fillLookup() {
  $('lookup-list').replaceChildren(...(dataset?.stocks ?? []).filter((s) => s.d).map((s) => h('option', { value: s.t, label: s.f?.name ? `${s.t} · ${s.f.name}` : null })));
}
function lookup(e) {
  e.preventDefault();
  const err = $('lookup-err');
  const fail = (m) => { err.textContent = m; err.hidden = false; };
  err.hidden = true;
  closeMatches();
  const t = $('lookup').value.trim().toUpperCase();
  if (!t) return;
  if (!dataset) { fail('Mở khoá dữ liệu trước khi tra mã'); return; }
  const found = searchTickers(dataset, t);
  const open = (ticker) => {
    closeMatches();
    $('lookup').blur(); // close the phone keyboard before the panel opens
    pick(ticker);
  };
  if (found.stock) { open(found.stock.t); return; }
  if (found.total === 0) { fail(`Không có mã ${t} trong dữ liệu đã quét`); return; }
  $('lookup-matches').replaceChildren(...matchList(found, open));
  $('lookup-matches').hidden = false;
}
function closeMatches() {
  $('lookup-matches').hidden = true;
  $('lookup-matches').replaceChildren();
}
function closeDetail() {
  const t = selected;
  selected = null;
  $('detail').hidden = true;
  if ($('detail-backdrop')) $('detail-backdrop').hidden = true;
  // Rows may have been re-rendered since the panel opened: find the ticker button again.
  if (t) document.querySelector(`tr[data-t="${CSS.escape(t)}"] .tk button`)?.focus({ preventScroll: true });
}
function renderSelected() {
  const el = $('detail');
  const stock = selected && dataset ? dataset.stocks.find((s) => s.t === selected) : null;
  if (!stock || !stock.d) { el.hidden = true; if ($('detail-backdrop')) $('detail-backdrop').hidden = true; return; }
  const d = stock.d;
  const close = last(d.close);
  const prev = d.close.length > 1 ? d.close[d.close.length - 2] : null;
  const chgPct = typeof prev === 'number' && prev > 0 && typeof close === 'number' ? ((close / prev - 1) * 100) : null;
  const ctx = { market: dataset.market, session: dataset.session?.date };
  ctx.rsn = rsnContext(dataset.stocks, state.conditions.filter((c) => c.on && !validateCondition(c)));
  const checks = state.conditions.filter((c) => c.on && !validateCondition(c)).map((c) => {
    const r = evalCondition(c, stock, ctx, { withValue: true });
    return { text: checkText(c, r.value, r.pass), state: r.missing ? 'miss' : r.pass ? 'pass' : 'fail' };
  });
  if (scorer.dataset !== dataset) scorer = { dataset, of: createScorer(dataset) };
  const scores = scorer.of(stock.t);
  const flags = riskFlags(stock);
  const steps = around(shownOrder, stock.t);
  const openFull = () => { const t = stock.t; const replace = detailEntry; closeDetail(); detailEntry = false; shell.ctx.openTicker(t, RESULTS(), { replace }); };
  renderDetail(el, {
    t: stock.t, ex: stock.ex, name: stock.f?.name ?? null, ind: stock.f?.ind ?? null,
    close, chgPct, spark: d.close.slice(-60), rsi: last(rsiWilder(d.close, 14)),
    checks, flags, scores,
    notes: tickerNotes({ stock, preset: state }),
    openFull,
    actions: [
      ['Mở trang phân tích', openFull],
      [hasWatch(shell.ctx.personal(), stock.t) ? '★ Đang theo dõi' : '☆ Theo dõi',
        () => { if (shell.ctx.toggleWatch(stock.t)) { const top = el.scrollTop; renderSelected(); el.scrollTop = top; el.querySelector('.dacts .btn:last-child')?.focus({ preventScroll: true }); } }],
    ],
    step: steps && { ...steps, name: RESULTS().name, go: stepDetail },
  }, dismissDetail);
  if ($('detail-backdrop')) $('detail-backdrop').hidden = el.hidden;
}

// ---------- conditions editor ----------
const handlers = {
  change(c, structural) {
    if (structural) {
      const old = document.querySelector(`.cond[data-id="${CSS.escape(c.id)}"]`);
      if (old && old.parentElement.dataset.group !== condGroupLabel(c)) { // a new metric can move the card to another group
        shutGroups.delete(condGroupLabel(c));
        renderConds();
        focusCond(c.id);
      }
      else old?.replaceWith(condCard(c));
      render(); // re-applies inline errors to the new row
    }
    const brief = document.querySelector(`.cond[data-id="${CSS.escape(c.id)}"] .brief`);
    if (brief) brief.textContent = describeCondition(c);
    afterTyping();
  },
  toggle() { renderCondTools(); afterEdit(); },
  remove(c) { state.conditions = state.conditions.filter((x) => x !== c); renderConds(); afterEdit(); },
};
// On a phone a card is one line of plain words until "Sửa" unfolds its fields (CSS decides; on a wide screen all are open).
// Focus the card, not its <select>: focusing a <select> from code reopens the picker on iPhone.
function focusCond(id) {
  const card = document.querySelector(`.cond[data-id="${CSS.escape(id)}"]`);
  if (card) { card.tabIndex = -1; card.focus({ preventScroll: true }); card.scrollIntoView({ block: 'nearest' }); }
}

function condCard(c) {
  const el = condRow(c, handlers);
  const edit = h('button', { class: 'btn edit', type: 'button' });
  const paint = () => {
    const open = openConds.has(c.id);
    el.classList.toggle('open', open);
    edit.setAttribute('aria-expanded', String(open));
    edit.textContent = open ? 'Xong' : 'Sửa';
  };
  edit.addEventListener('click', () => { if (!openConds.delete(c.id)) openConds.add(c.id); paint(); });
  el.querySelector('.name').append(h('span', { class: 'brief' }, describeCondition(c)));
  el.append(edit);
  paint();
  return el;
}
// Cards are shown under a heading per group; the saved list (state.conditions) keeps its own order.
function renderConds() {
  const groups = groupConds(state.conditions);
  const fold = (g) => {
    const btn = h('button', { class: 'group-fold', type: 'button', 'aria-expanded': String(!shutGroups.has(g.label)) },
      g.label, h('span', { class: 'n' }, String(g.conds.length)));
    btn.addEventListener('click', () => {
      const shut = !shutGroups.delete(g.label);
      if (shut) shutGroups.add(g.label);
      btn.setAttribute('aria-expanded', String(!shut));
      btn.closest('.cond-group').classList.toggle('shut', shut);
    });
    return btn;
  };
  $('conds').replaceChildren(...groups.map((g) => h('div', { class: shutGroups.has(g.label) ? 'cond-group shut' : 'cond-group', 'data-group': g.label, role: 'group', 'aria-label': g.label },
    h('div', { class: 'cond-group-top' }, h('h3', { class: 'cond-group-h' }, fold(g)),
      groups.length > 1 ? h('button', { class: 'btn clear-group', type: 'button', 'aria-label': `Xoá nhóm ${g.label}`,
        onclick: () => clearConds({ mode: 'group', group: g.label }, `Xoá ${g.conds.length} điều kiện trong nhóm «${g.label}»?`) }, 'Xoá nhóm') : null),
    ...g.conds.map(condCard))));
  renderCondTools();
}
// "Xoá đang tắt" doubles as multi-select: untick the cards to drop, then press it.
function renderCondTools() {
  const n = state.conditions.length, off = state.conditions.filter((c) => !c.on).length;
  $('cond-tools').hidden = n === 0;
  $('btn-clear-off').hidden = off === 0;
  $('btn-clear-off').textContent = `Xoá đang tắt (${off})`;
}
function clearConds(how, question) {
  const next = removeConds(state.conditions, how);
  if (next.length === state.conditions.length || !window.confirm(question)) return;
  state.conditions = next;
  renderConds(); afterEdit();
}

// The browser's own bar takes the page background of the current theme.
function paintChrome() {
  document.querySelector('meta[name="theme-color"]').content = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
}

// Foldable blocks remember their state (first visit: tools closed). The filter's is kept on a wide screen only, where it is a side
// column: on a phone its conditions would push the results far down, so there it starts folded and folds again with each filter picked.
const isWide = () => globalThis.matchMedia?.('(min-width: 1000px)').matches ?? true;
function foldFilter() {
  if (isWide()) return;
  openConds.clear(); shutGroups.clear();
  $('filter-box').open = false;
}
function buildFolds() {
  let saved = {};
  try { saved = JSON.parse(safeStore.getItem(FOLDS_KEY)) ?? {}; } catch { /* unreadable: defaults */ }
  for (const [id, def] of [['filter-box', true], ['tools-box', false]]) {
    const kept = () => id !== 'filter-box' || isWide();
    $(id).open = kept() && (typeof saved[id] === 'boolean' ? saved[id] : def);
    $(id).querySelector('summary').addEventListener('click', () => {
      if (!kept()) return;
      saved[id] = !$(id).open; // the click is about to flip it
      try { safeStore.setItem(FOLDS_KEY, JSON.stringify(saved)); } catch { /* private mode */ }
    });
  }
}

function buildStaticUi() {
  buildFolds();
  const count = (g) => (g.groups ? g.groups.reduce((n, x) => n + x.items.length, 0) : g.items.length);
  const folder = (g) => h('details', { class: 'tree' },
    h('summary', {}, h('span', {}, g.label), h('span', { class: 'n' }, String(count(g)))),
    h('div', { class: 'tree-in' }, ...(g.groups ? g.groups.map(folder)
      : g.items.map(([v, t]) => h('button', { class: 'tree-leaf', type: 'button', 'data-add': v }, t)))));
  $('add-tree').append(...addTree().map(folder));
  const showTree = (on) => {
    $('add-tree').hidden = !on;
    $('btn-add').setAttribute('aria-expanded', String(on));
    $('btn-add').textContent = on ? 'Đóng danh sách' : '+ Thêm điều kiện';
  };
  $('btn-clear-all').addEventListener('click', () => clearConds({ mode: 'all' }, `Xoá tất cả ${state.conditions.length} điều kiện?`));
  $('btn-clear-off').addEventListener('click', () => clearConds({ mode: 'off' }, `Xoá ${state.conditions.filter((c) => !c.on).length} điều kiện đang tắt?`));
  $('btn-add').addEventListener('click', () => showTree($('add-tree').hidden));
  $('add-tree').addEventListener('click', (e) => {
    const leaf = e.target.closest('[data-add]');
    if (!leaf) return;
    const { type, overrides } = parseAddValue(leaf.dataset.add);
    const added = newCondition(type, overrides);
    state.conditions.push(added);
    openConds.add(added.id);
    shutGroups.delete(condGroupLabel(added));
    showTree(false); // the folders stay as they are for the next pick
    renderConds(); afterEdit();
    focusCond(added.id);
  });
  document.querySelectorAll('[data-ex]').forEach((cb) => {
    cb.checked = state.base.exchanges.includes(cb.dataset.ex);
    cb.addEventListener('change', () => {
      state.base.exchanges = EXCHANGES.filter((e) => document.querySelector(`[data-ex="${e}"]`).checked);
      afterEdit();
    });
  });
  const mv = $('min-value');
  mv.value = String(state.base.minValueBn).replace('.', ',');
  mv.addEventListener('input', () => { state.base.minValueBn = parseCapBn(mv.value); clearTimeout(minValueTimer); minValueTimer = setTimeout(() => { saveState(); renderOpenBar(); render(); }, DEBOUNCE_MS); });
  mv.addEventListener('change', () => { state.base.minValueBn = parseCapBn(mv.value); clearTimeout(minValueTimer); afterEdit(); });
  $('btn-reload').addEventListener('click', async () => {
    if (!(await loader.hasKey())) { showLock(); scroller().scrollTop = 0; $('pass').focus(); return; }
    wmUnavailable = false;
    doLoad(true);
  });
  $('detail-backdrop')?.addEventListener('click', dismissDetail);
  $('btn-forget').addEventListener('click', forget);
  mountScoreFilter();
  $('btn-ind-off').addEventListener('click', () => setIndustries([]));
  buildPresetTools();
  $('lock-form').addEventListener('submit', unlock);
  $('lookup-form').addEventListener('submit', lookup);
  $('lookup').addEventListener('input', () => { closeMatches(); $('lookup-err').hidden = true; }); // both were about another search
  watchViewportShift();
  const setTheme = (t) => { document.documentElement.dataset.theme = t; paintChrome(); try { localStorage.setItem(THEME_KEY, t); } catch { /* ignore */ } };
  paintChrome();
  $('btn-theme').addEventListener('click', () => setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'));
}


// ---------- saved filters, export/import ----------
function presetMsg(text) { const m = $('preset-msg'); m.textContent = text ?? ''; m.hidden = !text; }
// Opens a saved or built-in filter: its base and conditions become the page state and its snapshot the clean reference.
function adoptPreset(p) {
  state.base = structuredClone(p.base);
  state.conditions = structuredClone(p.conditions);
  state.open = { id: p.id, builtIn: p.builtIn, snapshot: structuredClone({ base: state.base, conditions: state.conditions }) };
}
function openPreset(p) {
  adoptPreset(p);
  showOpened();
}
function pickPreset(p) {
  foldFilter();
  openPreset(p);
  // The long list folds away again, so the results are close; the chosen set stays in sight.
  if ($('presets').classList.contains('all')) {
    showAllSets(false);
    $('presets').querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
}
// The one row of built-in sets, or the same buttons wrapped so every name and count is readable. Not remembered.
function showAllSets(on) {
  $('presets').classList.toggle('all', on);
  $('btn-allsets').setAttribute('aria-expanded', String(on));
  $('btn-allsets').textContent = on ? 'Thu gọn' : 'Tất cả bộ mẫu';
  renderUserPresets();
}
function showOpened() {
  syncBaseInputs();
  renderConds();
  afterEdit();
}
function setOpenClean(id, builtIn) {
  state.open = { id, builtIn, snapshot: structuredClone({ base: state.base, conditions: state.conditions }) };
  saveState();
  renderOpenBar();
}
// Why the current state cannot be saved, or null.
function saveProblem() {
  const s = serializeState(state);
  return validPreset({ name: 'x', base: s.base ?? state.base, conditions: s.conditions })
    ? null : INVALID_MSG;
}
function renderOpenBar() {
  const bar = $('open-bar');
  const cur = state.open ? listPresets(safeStore).find((p) => p.id === state.open.id) : null;
  if (state.open && !cur) { state.open = null; saveState(); }
  $('btn-save').hidden = Boolean(state.open);
  bar.hidden = !state.open;
  if (!state.open) { bar.replaceChildren(); return; }
  const dirty = isDirty(state);
  // Nothing visible changed: keep the buttons. Rebuilding them while one is being pressed (leaving the GTGD box fires
  // `change` between press and release) would lose the click.
  const elsewhere = dirty && changedElsewhere(cur);
  const shown = JSON.stringify([cur.id, cur.name, Boolean(cur.edited), Boolean(cur.renamed), dirty, dirty && saveProblem(), elsewhere]);
  if (bar.dataset.shown === shown && bar.childElementCount > 0) return;
  bar.dataset.shown = shown;
  const kind = !state.open.builtIn ? '' : cur.edited ? ' (có sẵn, đã sửa)' : cur.renamed ? ' (có sẵn, đã đổi tên)' : ' (có sẵn)';
  const kids = [h('span', { class: 'open-name' }, `Bộ lọc: ${cur.name}${kind}${dirty ? ' • chưa lưu' : ''}`)];
  if (elsewhere) kids.push(h('span', { class: 'hint' }, 'Bộ lọc này vừa được sửa ở tab hoặc máy khác. "Cập nhật" sẽ ghi đè bản mới đó, "Hoàn tác" sẽ lấy bản mới về.'));
  if (state.open.builtIn && Object.values(STRICT_PAIR).includes(cur.id)) {
    kids.push(h('label', { class: 'chk', title: 'Thêm điều kiện, ít mã hơn' },
      h('input', { type: 'checkbox', id: 'strict', checked: cur.id === STRICT_PAIR.strict, onchange: switchStrict }), 'Chặt hơn'));
  }
  if (dirty) {
    const problem = saveProblem();
    kids.push(h('button', {
      class: 'btn', type: 'button', id: 'btn-update', ...(problem ? { disabled: true, title: problem } : {}),
      onclick: () => {
        if (!window.confirm(`Ghi đè bộ lọc «${cur.name}»?${changedElsewhere(storedOpen() ?? cur) ? ' Bản vừa sửa ở tab hoặc máy khác sẽ mất.' : ''}${cur.builtIn ? ' Bấm «Khôi phục bản gốc» để lấy lại bản có sẵn.' : ''}`)) return;
        try { updatePreset(safeStore, cur.id, state); presetMsg(null); } catch (e) { presetMsg(e.message); return; }
        setOpenClean(cur.id, cur.builtIn);
        afterPresetChange();
      },
    }, 'Cập nhật bộ lọc này'));
    kids.push(h('button', {
      class: 'btn', type: 'button', id: 'btn-save-new', ...(problem ? { disabled: true, title: problem } : {}),
      onclick: () => saveAsNew(cur.name),
    }, 'Lưu thành bộ lọc mới'));
    kids.push(h('button', { class: 'btn', type: 'button', id: 'btn-revert', onclick: revert }, 'Hoàn tác'));
    if (problem) kids.push(h('span', { class: 'hint' }, problem));
  }
  kids.push(h('button', { class: 'btn', type: 'button', id: 'btn-rename', onclick: () => renameSet(cur) }, 'Đổi tên'));
  if (cur.edited || cur.renamed) kids.push(h('button', { class: 'btn', type: 'button', id: 'btn-restore', onclick: () => restoreOriginal(cur) }, 'Khôi phục bản gốc'));
  const note = state.open.builtIn ? PRESETS.find((p) => p.id === cur.id)?.note : null;
  if (note) kids.push(h('details', { class: 'preset-note' }, h('summary', {}, 'Cách dùng và điểm yếu'), h('p', {}, note)));
  bar.replaceChildren(...kids);
}
// The other half of the pair replaces the conditions on screen, so ask first when some are not saved.
function switchStrict(e) {
  const on = e.target.checked;
  if (isDirty(state) && !window.confirm('Đổi mức sẽ bỏ các thay đổi chưa lưu. Tiếp tục?')) { e.target.checked = !on; return; }
  openPreset(listPresets(safeStore).find((p) => p.id === (on ? STRICT_PAIR.strict : STRICT_PAIR.loose)));
  $('strict')?.focus();
}
function restoreOriginal(cur) {
  if (!window.confirm(`Bỏ bản sửa và tên bạn đặt, khôi phục bản gốc của «${cur.name}»?`)) return;
  try { restorePreset(safeStore, cur.id); presetMsg(`Đã khôi phục bản gốc của «${cur.name}».`); } catch (e) { presetMsg(e.message); return; }
  openPreset(listPresets(safeStore).find((p) => p.id === cur.id));
  afterPresetChange();
}
function renameSet(p) {
  let ask = 'Tên mới cho bộ lọc';
  let name = p.name;
  for (;;) {
    name = window.prompt(ask, name);
    if (name === null) return;
    try {
      renamePreset(safeStore, p.id, name);
      presetMsg(null);
      break;
    } catch (e) {
      if (e.code === 'exists' || e.code === 'empty') { ask = `${e.message}. Nhập tên khác:`; continue; }
      presetMsg(e.message);
      break;
    }
  }
  afterPresetChange();
}
function saveAsNew(defaultName) {
  let ask = 'Tên bộ lọc muốn lưu';
  let name = defaultName ? suggestName(safeStore, defaultName) : '';
  for (;;) {
    name = window.prompt(ask, name);
    if (name === null) return;
    try {
      const id = savePreset(safeStore, name, state);
      const full = name.trim();
      const saved = listPresets(safeStore).find((p) => p.id === id)?.name ?? full;
      presetMsg(`Đã lưu bộ lọc "${saved}".${saved === full ? '' : ' Tên quá dài nên đã được cắt bớt.'}`);
      setOpenClean(id, false);
      break;
    } catch (e) {
      // Name problems are fixable right here: ask again with the reason and a free name.
      if (e.code === 'exists') { ask = `${e.message}. Nhập tên khác:`; name = suggestName(safeStore, name); continue; }
      if (e.code === 'empty') { ask = `${e.message}. Nhập tên:`; continue; }
      presetMsg(e.message);
      break;
    }
  }
  afterPresetChange();
}
function revert() {
  const cur = storedOpen();
  if (cur && changedElsewhere(cur)) { openPreset(cur); return; }
  const sn = structuredClone(state.open.snapshot);
  state.base = sn.base;
  state.conditions = sn.conditions;
  syncBaseInputs();
  renderConds();
  afterEdit();
}
function syncBaseInputs() {
  document.querySelectorAll('[data-ex]').forEach((cb) => { cb.checked = state.base.exchanges.includes(cb.dataset.ex); });
  $('min-value').value = String(state.base.minValueBn).replace('.', ',');
}
function markOpenPreset() {
  const id = pressedId(shownBuiltins(listPresets(safeStore)), state.open?.id);
  document.querySelectorAll('#presets [data-preset], #userpresets [data-preset]').forEach((b) => b.setAttribute('aria-pressed', String(id === b.dataset.preset)));
}
const presetButton = (p, openId) => h('button', {
  class: `btn preset${p.edited ? ' edited' : ''}`, type: 'button', 'data-preset': p.id,
  title: p.edited ? 'Bạn đã sửa bộ lọc này' : p.renamed ? `Tên gốc: ${builtinName(p.id)}` : null,
  'aria-pressed': String(openId === p.id), onclick: () => pickPreset(p),
}, p.name);
function renderUserPresets() {
  const all = listPresets(safeStore);
  // Opening one applies its conditions and its own base (exchanges, GTGD).
  const shown = shownBuiltins(all);
  const openId = pressedId(shown, state.open?.id);
  const box = $('presets');
  box.replaceChildren(...(box.classList.contains('all')
    ? groupPresets(shown).map((g) => h('div', { class: 'preset-grp' },
      h('h4', { class: 'preset-grp-h' }, g.label),
      h('div', { class: 'preset-grp-list' }, g.items.map((p) => presetButton(p, openId)))))
    : shown.map((p) => presetButton(p, openId))));
  const mine = all.filter((p) => !p.builtIn);
  $('userpresets').replaceChildren(...mine.map((p) => h('div', { class: 'userpreset' },
    h('button', { class: 'btn preset', type: 'button', 'data-preset': p.id, 'aria-pressed': String(state.open?.id === p.id), onclick: () => pickPreset(p) }, p.name),
    h('button', { class: 'btn', type: 'button', 'aria-label': `Đổi tên ${p.name}`, onclick: () => renameSet(p) }, 'Đổi tên'),
    h('button', { class: 'btn', type: 'button', 'aria-label': `Xoá ${p.name}`, onclick: () => {
      if (!window.confirm(`Xoá bộ lọc "${p.name}"?`)) return;
      try { deletePreset(safeStore, p.id); presetMsg(null); if (state.open?.id === p.id) { state.open = null; saveState(); } } catch (e) { presetMsg(e.message); }
      afterPresetChange();
    } }, 'Xoá'))));
  refreshCounts();
}
// After the user changed the saved filters: redraw, then push to the Gist a moment later.
function afterPresetChange() { refreshPresetUi(); syncer.schedule(); }
const TOOK_NEWER = 'Bộ lọc đang mở vừa được sửa ở tab hoặc máy khác, trang đã lấy bản mới.';
function refreshPresetUi() { if (followStored()) { showOpened(); presetMsg(TOOK_NEWER); } renderUserPresets(); renderOpenBar(); shell?.presetsChanged(); }
// Every set the user can open now: the built-in ones on show, then their own.
function shownSets() { const all = listPresets(safeStore); return [...shownBuiltins(all), ...all.filter((p) => !p.builtIn)]; }

function buildPresetTools() {
  $('btn-allsets').addEventListener('click', () => showAllSets(!$('presets').classList.contains('all')));
  $('btn-save').addEventListener('click', () => {
    saveAsNew('');
  });
  $('btn-export').addEventListener('click', () => {
    const text = exportPresets(safeStore);
    const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    const a = h('a', { href: url, download: 'bo-loc-cua-toi.json' });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    presetMsg('Đã xuất các bộ lọc của bạn và bản sửa của bộ có sẵn (nếu có).');
  });
  $('btn-import').addEventListener('click', () => $('import-file').click());
  $('import-file').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const { added, dropped, removed } = importPresets(safeStore, await file.text());
      presetMsg(`Đã nhập ${added} bộ lọc${dropped ? `, bỏ qua ${dropped} bộ bị lỗi` : ''}.${removed ? ' Đã bỏ điều kiện % mua chủ động (không còn hỗ trợ).' : ''}`);
    } catch (err) { presetMsg(err.message); }
    afterPresetChange();
  });
  syncUi = mountSync({ panel: $('sync-panel'), statusEl: $('sync-status'), button: $('btn-sync'), syncer, personalSync });
  renderUserPresets();
}

// ---------- startup ----------
async function main() {
  loadState();
  buildStaticUi();
  updateNear = mountNear({ box: $('near-box'), sum: $('near-sum'), body: $('near'), pick });
  const updateLocBack = () => {
    const btn = $('loc-back');
    if (!btn) return;
    const place = activeTab === 'loc' ? shell?.ctx?.backName?.() : null;
    const show = Boolean(place && place !== 'Lọc');
    btn.hidden = !show;
    btn.textContent = show ? `‹ ${place}` : '';
    if (show) btn.setAttribute('aria-label', place === 'Quay lại' ? place : `Quay lại ${place}`);
  };
  shell = createShell({ getDataset: () => dataset, getPresets: shownSets, getJournal: () => { if (!journal && dataset && !loading && !journalAsked) { journalAsked = true; loadJournal(); } return journal; }, store: safeStore, persistent: store !== null, personalSync, onPersonalSaved: () => { if (personalSync.markLocal()) syncer.schedule(); }, openSync: () => syncUi.show(), filterIndustry: (id) => setIndustries([id]), onTab: (tab) => { activeTab = tab; if (!$('detail').hidden) closeDetail(); detailEntry = false; renderMarketCard(); updateLocBack(); if ((tab === 'ma' || tab === 'theo-doi') && dataset && !haveWM && !wmUnavailable && !loading) doLoad(); } });
  $('loc-back')?.addEventListener('click', () => shell?.ctx?.back?.());
  $('btn-to-filter')?.addEventListener('click', () => {
    const behavior = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth';
    scroller().scrollTo({ top: 0, behavior });
  });
  addEventListener('popstate', () => { if (detailEntry && !history.state?.detail) { detailEntry = false; closeDetail(); } });
  addEventListener('storage', (e) => { if (e.key === null || e.key === PRESETS_KEY) refreshPresetUi(); }); // another browser tab saved a filter
  updateJump = mountJump({ btn: $('jump'), target: $('results'), root: $('page') });
  $('btn-copy').addEventListener('click', copyResults);
  journalBox = mountJournal({ box: $('journal-box'), body: $('journal'), load: loadJournal, ctx: shell.ctx });
  shell.start();
  updateLocBack();
  renderOpenBar();
  renderConds();
  render();
  syncer.start(); // pull, merge and push in the background; needs no password
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('detail').hidden) dismissDetail(); });
  // The label compares the loaded session with the clock; it never loads anything.
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { renderFreshness(); syncer.onVisible(); } });
  setInterval(renderFreshness, FRESHNESS_TICK_MS);
  if (await loader.hasKey()) { $('btn-forget').hidden = false; await doLoad(); } else { showLock(); updateKeyNote(); }
}
main();
