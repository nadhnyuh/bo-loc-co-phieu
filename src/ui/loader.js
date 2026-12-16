// Downloads, caches and decrypts the data package written by the scanner. Never talks to TCBS.
// Order: IndexedDB -> manifest.json?t=<now> -> d.bin, f.bin (+ wm.bin only when asked) -> screen-ready dataset.
import { deriveKey, decryptJson, verifyCheck, normalizePass } from '../shared/crypto.js';
import { unpackStocks } from '../shared/pack.js';
import { sma } from '../indicators/indicators.js';

export const DATA_BASE = 'https://raw.githubusercontent.com/nadhnyuh/bo-loc-co-phieu/data/';
const DEFAULT_ITER = 600000;
const DB_NAME = 'bo-loc-co-phieu';
const STORE = 'kv';
const MARKET_MIN_BARS = 25;
const MARKET_RISE_LAG = 5;

// VN-Index light: { close, ma20, above, rising } | null
export function marketOf(vn) {
  const close = vn?.close;
  if (!Array.isArray(close) || close.length < MARKET_MIN_BARS) return null;
  const ma20 = sma(close, 20);
  const t = close.length - 1;
  const last = close[t];
  const m = ma20[t];
  const prev = ma20[t - MARKET_RISE_LAG];
  if (![last, m, prev].every(Number.isFinite)) return null;
  return { close: last, ma20: m, above: last > m, rising: m > prev };
}

// Key-value store over IndexedDB; falls back to memory (the key then lives only for this page visit).
async function openKv(idb) {
  const memory = () => { const m = new Map(); return { get: async (k) => m.get(k), set: async (k, v) => { m.set(k, v); }, del: async (k) => { m.delete(k); } }; };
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
      get: (k) => run('readonly', (s, out) => { const r = s.get(k); r.onsuccess = () => out(r.result); }),
      set: (k, v) => run('readwrite', (s) => { s.put(v, k); }),
      del: (k) => run('readwrite', (s) => { s.delete(k); }),
    };
  } catch { return memory(); }
}

// Which manifest field says "this file was rewritten": a cached copy is reused only if it, and the byte count, match.
const STAMP = { d: 'scannedAt', wm: 'scannedAt', f: 'fundAt', stats: 'statsAt' };
const sameFile = (a, b, name) => Boolean(a?.files?.[name]) && Boolean(b?.files?.[name])
  && a.files[name].bytes === b.files[name].bytes && a[STAMP[name]] === b[STAMP[name]];

export function createLoader({ fetchImpl, idb, base = DATA_BASE, now = Date.now } = {}) {
  const doFetch = fetchImpl ?? ((...a) => globalThis.fetch(...a));
  let kvP = null;
  const kv = () => (kvP ??= openKv(idb));
  let tick = 0;
  const buster = () => `${now()}${(tick++).toString(36)}`;
  let lastManifest = null;
  let lastKey = null;

  async function getJson(name) {
    const res = await doFetch(`${base}${name}?t=${buster()}`, { cache: 'no-store' });
    if (!res.ok) throw Object.assign(new Error(`${name}: HTTP ${res.status}`), { code: 'http' });
    return res.json();
  }
  async function getBin(name, manifest) {
    const want = manifest.files[name].bytes;
    const stamp = manifest[STAMP[name]] ?? 0;
    for (let attempt = 0; attempt < 2; attempt++) {
      const url = attempt === 0 ? `${base}${name}.bin?v=${stamp}` : `${base}${name}.bin?v=${stamp}&t=${buster()}`;
      const res = await doFetch(url, { cache: attempt === 0 ? 'default' : 'no-store' });
      if (!res.ok) throw Object.assign(new Error(`${name}.bin: HTTP ${res.status}`), { code: 'http' });
      const bytes = new Uint8Array(await res.arrayBuffer());
      if (bytes.length === want) return bytes;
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
      market: { ...marketOf(d.market?.vnindex), vnindex: d.market?.vnindex ?? null },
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
      try { manifest = await getJson('manifest.json'); } catch { manifest = (await store.get('pack'))?.manifest ?? null; }
      if (!manifest?.kdf?.salt || typeof manifest.check !== 'string') {
        throw Object.assign(new Error('chưa có gói dữ liệu'), { code: 'no_package' });
      }
      const key = await deriveKey(normalizePass(String(pass ?? '')), manifest.kdf.salt, manifest.kdf.iter ?? DEFAULT_ITER);
      let ok = false;
      try { ok = await verifyCheck(key, manifest.check); } catch { ok = false; }
      if (!ok) return false;
      await store.set('key', { key, salt: manifest.kdf.salt });
      lastKey = key;
      return true;
    },

    async forget() {
      const store = await kv();
      await store.del('key');
      await store.del('pack');
      lastKey = null;
      lastManifest = null;
    },

    // -> { dataset, manifest, status }  status: ok | updating | offline | locked | empty
    async load({ needWM = false } = {}) {
      const store = await kv();
      const key = await keyOf();
      if (!key) return { dataset: null, manifest: null, status: 'locked' };
      lastKey = key;
      const cached = (await store.get('pack')) ?? null;
      const names = needWM ? ['d', 'f', 'wm'] : ['d', 'f'];
      const fromCache = async (status) => {
        if (!cached?.bins?.d) return { dataset: null, manifest: cached?.manifest ?? null, status };
        try {
          return { dataset: await buildDataset(cached.manifest, key, cached.bins, needWM && Boolean(cached.bins.wm)), manifest: cached.manifest, status };
        } catch { return { dataset: null, manifest: cached.manifest, status }; }
      };

      let manifest;
      try { manifest = await getJson('manifest.json'); } catch { return fromCache('offline'); }
      if (!manifest || typeof manifest !== 'object' || !manifest.files) return fromCache('offline');
      let ok = false;
      try { ok = await verifyCheck(key, manifest.check); } catch { ok = false; }
      if (!ok) return { dataset: null, manifest, status: 'locked' }; // passphrase changed on the scanner side
      lastManifest = manifest;
      if (!manifest.files.d) return { dataset: null, manifest, status: 'empty' };

      const bins = {};
      for (const n of names) {
        if (!manifest.files[n]) continue;
        if (cached?.bins?.[n] && sameFile(cached.manifest, manifest, n)) { bins[n] = cached.bins[n]; continue; }
        let got;
        try { got = await getBin(n, manifest); } catch { return fromCache('offline'); }
        if (!got) return fromCache('updating');
        bins[n] = got;
      }
      let dataset;
      try { dataset = await buildDataset(manifest, key, bins, needWM && Boolean(bins.wm)); } catch (e) {
        if (e?.code === 'bad_key') return { dataset: null, manifest, status: 'locked' };
        throw e;
      }
      // Keep files from the cache that were not asked for this time, only when they still match.
      const keep = {};
      for (const n of ['d', 'wm', 'f']) {
        if (bins[n]) keep[n] = bins[n];
        else if (cached?.bins?.[n] && sameFile(cached.manifest, manifest, n)) keep[n] = cached.bins[n];
      }
      try { await store.set('pack', { manifest, bins: keep }); } catch { /* quota: next visit downloads again */ }
      return { dataset, manifest, status: 'ok' };
    },

    // stats.bin only when the "Hiệu quả" tab is opened. null: no stats file yet (or not readable).
    async loadStats() {
      const key = lastKey ?? await keyOf();
      let manifest = lastManifest;
      if (!manifest) { try { manifest = await getJson('manifest.json'); } catch { manifest = (await (await kv()).get('pack'))?.manifest ?? null; } }
      if (!key || !manifest?.files?.stats) return null;
      const bytes = await getBin('stats', manifest);
      if (!bytes) return null;
      try { return await decryptJson(key, bytes); } catch { return null; }
    },
  };
}
