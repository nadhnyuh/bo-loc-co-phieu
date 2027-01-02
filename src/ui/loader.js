// Downloads, caches and decrypts the data package written by the scanner. Never talks to TCBS.
// Order: IndexedDB -> manifest.json?t=<now> -> d.bin, f.bin (+ wm.bin only when asked) -> screen-ready dataset.
import { deriveKey, decryptJson, verifyCheck, normalizePass } from '../shared/crypto.js';
import { unpackStocks } from '../shared/pack.js';
import { JOURNAL_FILE, splitJournal, decryptJournal } from '../shared/journal.js';
import { sma } from '../indicators/indicators.js';

export const DATA_BASE = 'https://raw.githubusercontent.com/nadhnyuh/bo-loc-co-phieu/data/';
const DEFAULT_ITER = 600000;
const LOCAL_HOSTS = ['localhost', '127.0.0.1'];
const DB_NAME = 'bo-loc-co-phieu';
const STORE = 'kv';
const MARKET_MIN_BARS = 25;
const MARKET_MAS = [20, 50, 200];

// ?data=<url> points the page at a local fixture (test hook). Honoured only when the page itself is served from
// localhost/127.0.0.1 AND the data URL is http(s) on a loopback host without credentials; anything else is ignored.
const LOOPBACK = ['localhost', '127.0.0.1', '[::1]'];
export function resolveDataBase({ hostname, search } = {}, fallback = DATA_BASE) {
  if (!LOCAL_HOSTS.includes(hostname)) return fallback;
  const raw = new URLSearchParams(search ?? '').get('data');
  if (!raw) return fallback;
  try {
    const u = new URL(raw);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return fallback;
    if (u.username || u.password || !LOOPBACK.includes(u.hostname)) return fallback;
    return raw.endsWith('/') ? raw : `${raw}/`;
  } catch { return fallback; }
}

// VN-Index line: { close, over: { 20, 50, 200 } } | null. over[n]: closed above its MA(n); null when there are too few bars.
export function marketOf(vn) {
  const close = vn?.close;
  if (!Array.isArray(close) || close.length < MARKET_MIN_BARS) return null;
  const t = close.length - 1;
  const last = close[t];
  if (!Number.isFinite(last)) return null;
  const over = Object.fromEntries(MARKET_MAS.map((n) => {
    const m = sma(close, n)[t];
    return [n, Number.isFinite(m) ? last > m : null];
  }));
  return { close: last, over };
}

// Key-value store over IndexedDB; falls back to memory (the key then lives only for this page visit).
export async function openKv(idb) {
  const memory = () => { const m = new Map(); return { memory: true, get: async (k) => m.get(k), set: async (k, v) => { m.set(k, v); }, del: async (k) => { m.delete(k); } }; };
  try {
    const factory = idb ?? (typeof indexedDB === 'undefined' ? null : indexedDB);
    if (!factory) return memory();
    const db = await new Promise((resolve) => {
      try {
        const req = factory.open(DB_NAME, 1);
        req.onupgradeneeded = () => { try { req.result.createObjectStore(STORE); } catch { /* reported via onsuccess/onerror */ } };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
        req.onblocked = () => resolve(null);
      } catch { resolve(null); }
    });
    if (!db) return memory();
    const run = (mode, fn) => new Promise((resolve, reject) => {
      try {
        const tx = db.transaction(STORE, mode);
        let result;
        fn(tx.objectStore(STORE), (v) => { result = v; });
        tx.oncomplete = () => resolve(result);
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error || new Error('transaction aborted'));
      } catch (e) { reject(e); }
    });
    return {
      memory: false,
      get: (k) => run('readonly', (s, out) => { const r = s.get(k); r.onsuccess = () => out(r.result); }),
      set: (k, v) => run('readwrite', (s) => { s.put(v, k); }),
      del: (k) => run('readwrite', (s) => { s.delete(k); }),
    };
  } catch { return memory(); }
}

// Which manifest field says "this file was rewritten": a cached copy is reused only if it, the byte count and hash match.
const STAMP = { d: 'scannedAt', wm: 'scannedAt', f: 'fundAt' };
const sameFile = (a, b, name) => Boolean(a?.files?.[name]) && Boolean(b?.files?.[name])
  && a.files[name].bytes === b.files[name].bytes && a[STAMP[name]] === b[STAMP[name]]
  && (a.files[name].sha256 ?? null) === (b.files[name].sha256 ?? null);
async function sha256Hex(bytes) {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const MANIFEST_TIMEOUT_MS = 15000;
const BIN_TIMEOUT_MS = 45000;
const timeoutError = (what) => Object.assign(new Error(`${what}: quá thời gian chờ`), { code: 'timeout' });

export function createLoader({ fetchImpl, idb, base = DATA_BASE, now = Date.now, timeouts = {} } = {}) {
  const manifestMs = timeouts.manifest ?? MANIFEST_TIMEOUT_MS;
  const binMs = timeouts.bin ?? BIN_TIMEOUT_MS;
  let gen = 0; // bumped by forget(): results of a load that started earlier are dropped
  const doFetch = fetchImpl ?? ((...a) => globalThis.fetch(...a));
  let kvP = null;
  const kv = () => (kvP ??= openKv(idb));
  let tick = 0;
  const buster = () => `${now()}${(tick++).toString(36)}`;
  let lastManifest = null;
  let lastKey = null;
  let oldJournal = null; // { salt, key } derived from an old passphrase the user typed: memory only, gone with the page

  // Fetch + read the body, raced against a timer (the fetch may ignore the abort signal).
  async function timed(url, init, ms, what, read) {
    const ctl = typeof AbortController === 'undefined' ? null : new AbortController();
    let timer;
    const limit = new Promise((_, reject) => { timer = setTimeout(() => { ctl?.abort(); reject(timeoutError(what)); }, ms); });
    try {
      return await Promise.race([(async () => {
        const res = await doFetch(url, { ...init, ...(ctl ? { signal: ctl.signal } : {}) });
        if (!res.ok) await res.arrayBuffer?.().catch(() => {}); // read an error body to its end: older Chromium logs an unread one as an aborted request
        if (!res.ok) throw Object.assign(new Error(`${what}: HTTP ${res.status}`), { code: 'http', status: res.status });
        return read(res);
      })(), limit]);
    } finally { clearTimeout(timer); }
  }
  const getJson = (name) => timed(`${base}${name}?t=${buster()}`, { cache: 'no-store' }, manifestMs, name, (r) => r.json());
  async function getBin(name, manifest) {
    const info = manifest.files[name];
    const want = info.bytes;
    const wantHash = typeof info.sha256 === 'string' && info.sha256 ? info.sha256.toLowerCase() : null;
    const stamp = manifest[STAMP[name]] ?? 0;
    for (let attempt = 0; attempt < 2; attempt++) {
      const url = attempt === 0 ? `${base}${name}.bin?v=${stamp}` : `${base}${name}.bin?v=${stamp}&t=${buster()}`;
      const bytes = await timed(url, { cache: attempt === 0 ? 'default' : 'no-store' }, binMs, `${name}.bin`, async (r) => new Uint8Array(await r.arrayBuffer()));
      if (bytes.length !== want) continue;
      if (wantHash && (await sha256Hex(bytes)) !== wantHash) {
        if (attempt === 1) throw Object.assign(new Error(`${name}.bin: mã kiểm SHA-256 không khớp`), { code: 'hash_mismatch', file: `${name}.bin` });
        continue;
      }
      return bytes;
    }
    return null; // still not the size the manifest promises: the CDN has not caught up
  }
  const keyOf = async () => {
    const rec = await (await kv()).get('key');
    return rec?.key ?? null;
  };

  async function buildDataset(manifest, key, bins, needWM) {
    const d = unpackStocks(await decryptJson(key, bins.d));
    const f = bins.f ? await decryptJson(key, bins.f) : {};
    const wmBy = new Map();
    if (needWM && bins.wm) for (const s of unpackStocks(await decryptJson(key, bins.wm)).stocks) wmBy.set(s.t, s);
    return {
      session: { date: manifest.session, closed: manifest.closed !== false },
      stocks: d.stocks.map((s) => ({ ...s, ...(needWM ? { w: wmBy.get(s.t)?.w, m: wmBy.get(s.t)?.m } : {}), f: f[s.t] })),
      market: {
        ...marketOf(d.market?.vnindex),
        vnindex: d.market?.vnindex ?? null,
        vnindexW: d.market?.vnindexW ?? null,
        vnindexM: d.market?.vnindexM ?? null,
        foreign: d.market?.foreign ?? null,
        peHist: d.market?.peHist ?? null,
      },
      universe: manifest.universe ?? d.stocks.length,
      loaded: manifest.loaded ?? d.stocks.length,
      hasWM: needWM,
    };
  }

  return {
    async hasKey() { return (await keyOf()) !== null; },

    // true: stored the derived key. false: wrong passphrase, nothing stored or removed.
    async unlock(pass) {
      const store = await kv();
      let manifest;
      let fetched = true;
      try { manifest = await getJson('manifest.json'); } catch { fetched = false; manifest = (await store.get('pack'))?.manifest ?? null; }
      if (!fetched && !manifest) throw Object.assign(new Error('Không tải được dữ liệu — kiểm tra mạng rồi thử lại'), { code: 'offline_first' });
      if (!manifest?.kdf?.salt || typeof manifest.check !== 'string') {
        throw Object.assign(new Error('chưa có gói dữ liệu'), { code: 'no_package' });
      }
      const key = await deriveKey(normalizePass(String(pass ?? '')), manifest.kdf.salt, manifest.kdf.iter ?? DEFAULT_ITER);
      let ok = false;
      try { ok = await verifyCheck(key, manifest.check); } catch { ok = false; }
      if (!ok) return false;
      await store.set('key', { key, salt: manifest.kdf.salt });
      lastKey = key;
      try { await globalThis.navigator?.storage?.persist?.(); } catch { /* best effort */ }
      return true;
    },

    async forget() {
      gen++;
      lastKey = null;
      lastManifest = null;
      oldJournal = null;
      try {
        const store = await kv();
        await store.del('key');
        await store.del('pack');
      } catch { /* nothing more to do: the in-memory key is already dropped */ }
    },

    // The signal journal, fetched only when its panel is opened. `pass`: the passphrase it was written with, when that is not
    // the remembered one; used once, never stored. -> { status, journal }
    // status: ok | none (no such file yet) | offline | other_pass (needs `pass`) | wrong_pass | broken | locked
    async journal({ pass } = {}) {
      const my = gen;
      const done = (status, journal = null) => (my === gen ? { status, journal } : { status: 'locked', journal: null });
      const mine = await (await kv()).get('key');
      if (!mine?.key) return done('locked');
      let bytes;
      try {
        bytes = await timed(`${base}${JOURNAL_FILE}?t=${buster()}`, { cache: 'no-store' }, binMs, JOURNAL_FILE, async (r) => new Uint8Array(await r.arrayBuffer()));
      } catch (e) { return done(e?.status === 404 ? 'none' : 'offline'); }
      let typed = null;
      try {
        const { salt, iter, body } = splitJournal(bytes);
        let key = [mine, oldJournal].find((k) => k?.salt === salt)?.key;
        if (!key) {
          if (!pass) return done('other_pass');
          key = typed = await deriveKey(pass, salt, iter);
        }
        const journal = await decryptJournal(key, body);
        if (typed && my === gen) oldJournal = { salt, key };
        return done('ok', journal);
      } catch (e) { return done(typed && e?.code === 'bad_key' ? 'wrong_pass' : 'broken'); }
    },

    // true when IndexedDB is unavailable and the key only lives until the page is closed.
    async memoryOnly() { return (await kv()).memory === true; },

    // Cache only, no network: lets the page show the saved data at once. -> { dataset, manifest, status: 'cached' | 'locked' | 'empty' }
    async loadCached({ needWM = false } = {}) {
      const key = await keyOf();
      if (!key) return { dataset: null, manifest: null, status: 'locked' };
      const cached = (await (await kv()).get('pack')) ?? null;
      if (!cached?.bins?.d) return { dataset: null, manifest: cached?.manifest ?? null, status: 'empty' };
      try {
        return { dataset: await buildDataset(cached.manifest, key, cached.bins, needWM && Boolean(cached.bins.wm)), manifest: cached.manifest, status: 'cached' };
      } catch { return { dataset: null, manifest: cached.manifest, status: 'empty' }; }
    },

    // -> { dataset, manifest, status }  status: ok | updating | offline | locked | empty
    async load({ needWM = false } = {}) {
      const my = gen;
      const store = await kv();
      const key = await keyOf();
      if (!key) return { dataset: null, manifest: null, status: 'locked' };
      lastKey = key;
      const cached = (await store.get('pack')) ?? null;
      const dropped = { dataset: null, manifest: null, status: 'locked' };
      const names = needWM ? ['d', 'f', 'wm'] : ['d', 'f'];
      const fromCache = async (status) => {
        if (!cached?.bins?.d) return { dataset: null, manifest: cached?.manifest ?? null, status };
        try {
          return { dataset: await buildDataset(cached.manifest, key, cached.bins, needWM && Boolean(cached.bins.wm)), manifest: cached.manifest, status };
        } catch { return { dataset: null, manifest: cached.manifest, status }; }
      };

      let manifest;
      try { manifest = await getJson('manifest.json'); } catch { return cached?.bins?.d ? fromCache('offline') : { dataset: null, manifest: null, status: 'offline_first' }; }
      if (my !== gen) return dropped;
      if (!manifest || typeof manifest !== 'object' || !manifest.files) return fromCache('offline');
      let ok = false;
      try { ok = await verifyCheck(key, manifest.check); } catch { ok = false; }
      if (!ok) return fromCache('locked'); // passphrase changed on the scanner side: keep the old screen under the prompt
      lastManifest = manifest;
      if (!manifest.files.d) return { dataset: null, manifest, status: 'empty' };

      const bins = {};
      for (const n of names) {
        if (!manifest.files[n]) continue;
        if (cached?.bins?.[n] && sameFile(cached.manifest, manifest, n)) { bins[n] = cached.bins[n]; continue; }
        let got; // an HTTP answer (e.g. 404 while the CDN catches up) is 'updating', only a real network error is 'offline'
        try { got = await getBin(n, manifest); } catch (e) {
          if (e?.code === 'hash_mismatch') return fromCache('hash_mismatch');
          return fromCache(e?.code === 'timeout' || e?.code === 'http' ? 'updating' : 'offline');
        }
        if (my !== gen) return dropped;
        if (!got) return fromCache('updating');
        bins[n] = got;
      }
      let dataset;
      try { dataset = await buildDataset(manifest, key, bins, needWM && Boolean(bins.wm)); } catch (e) {
        if (e?.code === 'bad_key') return { dataset: null, manifest, status: 'locked' };
        throw e;
      }
      if (my !== gen) return dropped;
      // Keep files from the cache that were not asked for this time, only when they still match.
      const keep = {};
      for (const n of ['d', 'wm', 'f']) {
        if (bins[n]) keep[n] = bins[n];
        else if (cached?.bins?.[n] && sameFile(cached.manifest, manifest, n)) keep[n] = cached.bins[n];
      }
      try { await store.set('pack', { manifest, bins: keep }); } catch { /* quota: next visit downloads again */ }
      return { dataset, manifest, status: 'ok' };
    },
  };
}
