// Sync of the user's saved filters through a secret GitHub Gist. Only https://api.github.com is called.
// The token lives in localStorage (key SYNC_KEY, never in exports) and in the Authorization header; no message
// or error from this module contains it, and nothing here writes to the console.
import { readSyncData, writeSyncData } from './presets.js';
import { planSync } from './merge.js';

export const SYNC_KEY = 'bo-loc:sync:v1';
export const GIST_FILE = 'bo-loc-presets.json';
export const PRIVATE_FILE = 'bo-loc-rieng.enc'; // ciphertext only, see personal-sync.js
export const API = 'https://api.github.com';
export const DEBOUNCE_MS = 2000;
export const VISIBLE_GAP_MS = 60000;
export const RETRY_MS = 60000;
const PAGE = 100;
const MAX_PAGES = 10;

const MESSAGES = {
  empty: 'Dán token vào ô trước.',
  auth: 'Token hết hạn hoặc thiếu quyền Gist.',
  gist_missing: 'Không thấy Gist đã lưu.',
  network: 'Chưa đồng bộ được, sẽ thử lại.',
  bad_file: 'Tệp đồng bộ trên Gist bị hỏng, không ghi đè.',
  other: 'GitHub từ chối yêu cầu.',
};
const fail = (code, status) => Object.assign(new Error(MESSAGES[code]), { code, ...(status ? { status } : {}) });
export const messageFor = (code) => MESSAGES[code] ?? MESSAGES.other;

// What a failed status code means for the user. `specific` = the request named one gist, so 404 means it is gone.
function httpError(status, specific) {
  if (status === 401 || status === 403) return fail('auth', status);
  if (status === 404) return specific ? fail('gist_missing', status) : fail('auth', status);
  if (status === 408 || status === 429 || status >= 500) return fail('network', status);
  return fail('other', status);
}

export const serialize = ({ presets, deleted }) => JSON.stringify({ v: 1, presets, deleted }, null, 2);

function parseFile(text) {
  let o;
  try { o = JSON.parse(text); } catch { throw fail('bad_file'); }
  if (!o || typeof o !== 'object' || o.v !== 1 || !Array.isArray(o.presets)) throw fail('bad_file');
  return { presets: o.presets, deleted: Array.isArray(o.deleted) ? o.deleted : [] };
}

export function createGithub({ fetch: doFetch, token }) {
  async function call(method, path, body, specific = false) {
    let res;
    try {
      res = await doFetch(`${API}${path}`, {
        method,
        cache: 'no-store',
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', ...(body ? { 'Content-Type': 'application/json' } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
    } catch { throw fail('network'); }
    if (!res.ok) throw httpError(res.status, specific);
    try { return await res.json(); } catch { throw fail('network'); }
  }
  return {
    // Id of the newest gist of this account holding GIST_FILE, or null.
    async findGist() {
      for (let page = 1; page <= MAX_PAGES; page++) {
        const list = await call('GET', `/gists?per_page=${PAGE}&page=${page}`);
        if (!Array.isArray(list)) throw fail('network');
        const hit = list.find((g) => g?.files && Object.hasOwn(g.files, GIST_FILE));
        if (hit) return String(hit.id);
        if (list.length < PAGE) return null;
      }
      return null;
    },
    async readGist(id) {
      const g = await call('GET', `/gists/${encodeURIComponent(id)}`, null, true);
      const f = g?.files?.[GIST_FILE];
      if (!f || f.truncated || typeof f.content !== 'string') throw fail('bad_file');
      return parseFile(f.content);
    },
    async createGist(data) {
      const g = await call('POST', '/gists', { description: 'Bộ lọc cổ phiếu (đồng bộ)', public: false, files: { [GIST_FILE]: { content: serialize(data) } } });
      if (!g || typeof g.id !== 'string') throw fail('network');
      return g.id;
    },
    async writeGist(id, data) {
      await call('PATCH', `/gists/${encodeURIComponent(id)}`, { files: { [GIST_FILE]: { content: serialize(data) } } }, true);
    },
    // The encrypted private file (personal-sync.js), or null when there is none.
    async readPrivate(id) {
      const g = await call('GET', `/gists/${encodeURIComponent(id)}`, null, true);
      const f = g?.files?.[PRIVATE_FILE];
      if (!f) return null;
      if (f.truncated || typeof f.content !== 'string') throw fail('bad_file');
      return f.content;
    },
    async writePrivate(id, text) { // null deletes the file
      await call('PATCH', `/gists/${encodeURIComponent(id)}`, { files: { [PRIVATE_FILE]: text === null ? null : { content: text } } }, true);
    },
  };
}

const pad = (n) => String(n).padStart(2, '0');
export function statusText(s) {
  if (!s || s.kind === 'off') return '';
  if (s.kind === 'syncing') return 'Đang đồng bộ…';
  if (s.kind === 'ok') { const d = new Date(s.at); return `Đã đồng bộ lúc ${pad(d.getHours())}:${pad(d.getMinutes())}`; }
  return s.message;
}

export function createSyncer({
  store, fetch: doFetch, now = Date.now, setTimer = setTimeout, clearTimer = clearTimeout,
  onStatus = () => {}, onChange = () => {}, extra = null, onDisconnect = () => {}, debounceMs = DEBOUNCE_MS, visibleGapMs = VISIBLE_GAP_MS, retryMs = RETRY_MS,
}) {
  let status = { kind: 'off' };
  let halted = false; // set by 401/403/404-gist: no automatic sync until the user acts
  let running = null;
  let again = false;
  let timer = null;
  let retry = null;
  let lastAttempt = -Infinity;

  const readConfig = () => {
    try {
      const o = JSON.parse(store.getItem(SYNC_KEY));
      return o && typeof o.token === 'string' && o.token ? { token: o.token, gistId: typeof o.gistId === 'string' ? o.gistId : null } : null;
    } catch { return null; }
  };
  const saveConfig = (c) => store.setItem(SYNC_KEY, JSON.stringify({ v: 1, token: c.token, ...(c.gistId ? { gistId: c.gistId } : {}) }));
  const clearConfig = () => { if (store.removeItem) store.removeItem(SYNC_KEY); else store.setItem(SYNC_KEY, ''); };
  const setStatus = (s) => { status = s; onStatus({ ...s, text: statusText(s) }); };
  const stopTimers = () => { clearTimer(timer); clearTimer(retry); timer = null; retry = null; };

  async function round({ forceCreate = false } = {}) {
    const cfg = readConfig();
    if (!cfg) return;
    setStatus({ kind: 'syncing' });
    lastAttempt = now();
    try {
      const gh = createGithub({ fetch: doFetch, token: cfg.token });
      let gistId = forceCreate ? null : cfg.gistId;
      if (!gistId && !forceCreate) gistId = await gh.findGist();
      // No gist yet counts as a successful pull of an empty remote; a failed pull throws before anything is written.
      const remote = gistId ? await gh.readGist(gistId) : { presets: [], deleted: [] };
      if (!readConfig()) return; // disconnected while the request was out
      const local = readSyncData(store);
      const plan = planSync(local, remote, { now: now() });
      if (plan.changedLocal) writeSyncData(store, plan.merged, now());
      if (!gistId) gistId = await gh.createGist(plan.merged);
      else if (plan.push) await gh.writeGist(gistId, plan.merged);
      if (readConfig()) saveConfig({ token: cfg.token, gistId });
      if (plan.changedLocal) onChange();
      if (extra && readConfig()) await extra({ gh, gistId });
      if (!readConfig()) return;
      halted = false;
      clearTimer(retry); retry = null;
      setStatus({ kind: 'ok', at: now() });
    } catch (e) {
      const code = typeof e?.code === 'string' && e.code in MESSAGES ? e.code : 'network';
      if (code === 'auth' || code === 'gist_missing' || code === 'bad_file') halted = true;
      if (code === 'network') { clearTimer(retry); retry = setTimer(() => { retry = null; if (!halted) api.syncNow(); }, retryMs); }
      setStatus({ kind: 'error', code, message: messageFor(code) });
    }
  }

  // One round at a time; a request that arrives meanwhile triggers one more round afterwards.
  function syncNow(opts) {
    if (!readConfig()) return Promise.resolve();
    if (running) { again = true; return running; }
    running = (async () => {
      try { await round(opts); } finally { running = null; }
      if (again) { again = false; await syncNow(); }
    })();
    return running;
  }

  const api = {
    get status() { return status; },
    isConnected: () => readConfig() !== null,
    isHalted: () => halted,
    hasGist: () => Boolean(readConfig()?.gistId),
    syncNow(opts) { halted = false; return syncNow(opts); },
    // Open the page / come back to the tab: pull, merge, push if needed.
    start() { return readConfig() ? syncNow() : Promise.resolve(); },
    // After a local change: wait a moment so several changes go up together.
    schedule() {
      if (!readConfig() || halted) return;
      clearTimer(timer);
      timer = setTimer(() => { timer = null; syncNow(); }, debounceMs);
    },
    onVisible() {
      if (readConfig() && !halted && now() - lastAttempt >= visibleGapMs) syncNow();
    },
    // After "gist not found": forget the saved id and look the file up again (creates one if none is found).
    findAgain() {
      const c = readConfig();
      if (!c) return Promise.resolve();
      saveConfig({ token: c.token, gistId: null });
      return api.syncNow();
    },
    async connect(rawToken) {
      const token = String(rawToken ?? '').trim();
      if (!token || /\s/.test(token) || token.length > 255) return { ok: false, code: 'empty', message: messageFor('empty') };
      saveConfig({ token, gistId: null });
      halted = false;
      await syncNow();
      if (status.kind === 'error') {
        const { code, message } = status;
        api.disconnect();
        return { ok: false, code, message };
      }
      return { ok: true };
    },
    // Deletes the encrypted private file from the Gist. Turn the private sync off first, or the next round would write it again.
    async dropPrivate() {
      while (running) await running;
      const c = readConfig();
      if (!c?.gistId) return { ok: true };
      try {
        const gh = createGithub({ fetch: doFetch, token: c.token });
        if (await gh.readPrivate(c.gistId).catch((e) => (e.code === 'bad_file' ? '' : Promise.reject(e))) !== null) await gh.writePrivate(c.gistId, null);
        return { ok: true };
      } catch (e) { return { ok: false, message: messageFor(e?.code) }; }
    },
    disconnect() {
      stopTimers();
      clearConfig();
      halted = false;
      again = false;
      onDisconnect();
      setStatus({ kind: 'off' });
    },
  };
  return api;
}
