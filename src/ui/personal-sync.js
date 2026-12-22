// Optional sync of the private data (Theo dõi, Danh mục) between the owner's devices, through a second file of the
// filter-sync Gist. The file holds ciphertext only: the data is encrypted on the device with a passphrase that never leaves it.
import { decryptJson, deriveKey, encryptJson, b64, newSalt, normalizePass, unb64 } from '../shared/crypto.js';
import { badCopies, cleanPersonal, emptyPersonal, loadPersonal, writePersonal, PERSONAL_KEY } from './personal.js';
import { fmtDate, fmtNum } from '../shared/format.js';

export const PSYNC_KEY = 'bo-loc:personal-sync:v1';
export const PSYNC_KV = 'personal-sync-key';
export const MIN_PASS = 8;
const MAX_CONFLICTS = 20;
const MAX_PARENTS = 50;

export const PSYNC_MESSAGES = {
  short: `Mật khẩu cần ít nhất ${MIN_PASS} ký tự.`,
  bad_pass: 'Sai mật khẩu, hoặc bản mã hoá trên Gist bị hỏng. Không có gì bị ghi đè.',
  need_pass: 'Cần nhập lại mật khẩu đồng bộ trên máy này.',
  bad_file: 'Không đọc được bản mã hoá trên Gist. Không có gì bị ghi đè.',
  gone: 'Bản mã hoá trên Gist đã bị xoá nên đồng bộ đã tắt. Dữ liệu trên máy này còn nguyên. Bật lại nếu muốn.',
  broken_local: 'Dữ liệu trên máy này có mục bị hỏng. Hãy tải bản gốc ở khung vàng của tab Theo dõi trước, rồi đồng bộ lại.',
  storage: 'Máy hết chỗ lưu nên chưa đồng bộ được Theo dõi và Danh mục.',
  failed: 'Chưa đồng bộ được. Kiểm tra mạng rồi thử lại.',
};
const fail = (code) => Object.assign(new Error(code), { code });

// ---- three-way merge (pure) ----
// Fields that only make sense together are merged as one group.
const WATCH_GROUPS = [['note'], ['above'], ['below']];
const LOT_GROUPS = [['qty', 'cost', 'date', 'buys'], ['stop'], ['target'], ['note']];
const TRADE_GROUPS = [['t', 'qty', 'cost', 'sell', 'date', 'sellDate', 'feePct', 'note']];
const pick = (x, keys) => JSON.stringify(keys.map((k) => x[k] ?? null));
const same = (a, b, groups) => groups.every((g) => pick(a, g) === pick(b, g));
const blank = (x, keys) => keys.every((k) => x[k] == null || x[k] === '');

const price = (x) => (x == null ? 'không đặt' : fmtNum(x));
const GROUP_TEXT = {
  qty: (x) => `${fmtNum(x.qty)} cp giá vốn ${fmtNum(x.cost)}`,
  stop: (x) => `cắt lỗ ${price(x.stop)}`,
  target: (x) => `chốt lời ${price(x.target)}`,
  above: (x) => `báo khi vượt ${price(x.above)}`,
  below: (x) => `báo khi thủng ${price(x.below)}`,
  note: (x) => `ghi chú "${x.note || 'trống'}"`,
  t: (x) => `bán ${fmtNum(x.qty)} cp giá ${fmtNum(x.sell)} ngày ${fmtDate(x.sellDate)}`,
};

function mergeList({ base, local, remote, keyOf, groups, label, whole, localNewer, conflicts }) {
  const index = (list) => new Map(list.map((x) => [keyOf(x), x]));
  const [B, L, R] = [index(base ?? []), index(local), index(remote)];
  const out = [];
  for (const k of new Set([...L.keys(), ...R.keys()])) {
    const [b, l, r] = [B.get(k), L.get(k), R.get(k)];
    if (l && r) {
      const merged = { ...l };
      for (const g of groups) {
        const [pl, pr] = [pick(l, g), pick(r, g)];
        if (pl === pr) continue;
        const known = b ? pick(b, g) : null;
        let takeRemote = known === pl;
        if (!b && blank(l, g) !== blank(r, g)) takeRemote = blank(l, g); // no history: a filled field beats an empty one
        else if (known !== pl && known !== pr) {
          takeRemote = !localNewer;
          const [kept, lost] = takeRemote ? [r, l] : [l, r];
          conflicts.push(`${label(l)}: hai máy sửa khác nhau. Giữ bản sửa sau: ${GROUP_TEXT[g[0]](kept)}. Bản kia: ${GROUP_TEXT[g[0]](lost)}.`);
        }
        if (takeRemote) for (const f of g) { if (r[f] === undefined) delete merged[f]; else merged[f] = r[f]; }
      }
      out.push(merged);
      continue;
    }
    const x = l ?? r;
    if (b && same(x, b, groups)) continue; // deleted on the other side, untouched on this one
    if (b) conflicts.push(`${label(x)}: một máy đã xoá hoặc bán hết, máy kia có sửa. Đã giữ lại ${whole(x)}. Xoá tay nếu không cần.`);
    out.push(x);
  }
  return out;
}

// Without a shared history the same sale may carry another id on each device: give it the id already in the Gist.
function alignTrades(local, remote) {
  const taken = new Set(local.map((x) => x.id));
  const free = remote.filter((x) => !taken.has(x.id));
  const known = new Set(remote.map((x) => x.id));
  return local.map((x) => {
    if (known.has(x.id)) return x;
    const i = free.findIndex((y) => same(x, y, TRADE_GROUPS));
    return i < 0 ? x : { ...x, id: free.splice(i, 1)[0].id };
  });
}

// base: the state both sides last shared, or null when unknown; then nothing is treated as deleted.
export function mergePersonal(base, local, remote, { localNewer = true } = {}) {
  const conflicts = [];
  const common = { localNewer, conflicts };
  const list = (key, opts) => mergeList({
    base: base?.[key], local: key === 'trades' && !base ? alignTrades(local.trades, remote.trades) : local[key], remote: remote[key], ...common, ...opts,
  });
  const data = {
    ...emptyPersonal(),
    watch: list('watch', { keyOf: (x) => x.t, groups: WATCH_GROUPS, label: (x) => `Theo dõi ${x.t}`, whole: () => 'trong danh sách' }),
    positions: list('positions', { keyOf: (x) => x.t, groups: LOT_GROUPS, label: (x) => `Danh mục ${x.t}`, whole: GROUP_TEXT.qty }),
    trades: list('trades', { keyOf: (x) => x.id, groups: TRADE_GROUPS, label: (x) => `Lệnh đã bán ${x.t}`, whole: GROUP_TEXT.t }),
  };
  const [b, l, r] = [base, local, remote].map((x) => x?.settings.feePct);
  let feePct = l;
  if (l !== r && b !== r) {
    if (b === l) feePct = r;
    else {
      feePct = localNewer ? l : r;
      if (base) conflicts.push(`Phí mỗi chiều: giữ ${fmtNum(feePct, 2)}%, bản kia ${fmtNum(localNewer ? r : l, 2)}%.`);
    }
  }
  data.settings = { feePct };
  return { data, conflicts };
}

// Same content, whatever the order or the local position ids.
export function samePersonal(a, b) {
  const eq = (key, keyOf, groups) => {
    const m = new Map(b[key].map((x) => [keyOf(x), x]));
    return a[key].length === b[key].length && a[key].every((x) => m.has(keyOf(x)) && same(x, m.get(keyOf(x)), groups));
  };
  return a.settings.feePct === b.settings.feePct && eq('watch', (x) => x.t, WATCH_GROUPS)
    && eq('positions', (x) => x.t, LOT_GROUPS) && eq('trades', (x) => x.id, TRADE_GROUPS);
}

// ---- the round ----
// gh: { readPrivate(gistId) -> text | null, writePrivate(gistId, text | null) }; keys: async key-value store for the CryptoKey.
export function createPersonalSync({ store, keys, now = Date.now, onChange = () => {}, onStatus = () => {}, derive = deriveKey }) {
  let error = null; // code from PSYNC_MESSAGES
  let pending = null; // passphrase waiting for the next round
  let kvP = null;
  const kv = () => (kvP ??= Promise.resolve(keys()));

  const readState = () => {
    try {
      const o = JSON.parse(store.getItem(PSYNC_KEY));
      return o?.v === 1 && typeof o.salt === 'string' ? o : null;
    } catch { return null; }
  };
  const saveState = (s) => { try { store.setItem(PSYNC_KEY, JSON.stringify(s)); return true; } catch { return false; } };
  const setError = (code) => { if (error !== code) { error = code; onStatus(); } };

  function parseFile(text) {
    if (text === null) return null;
    let o = null;
    try { o = JSON.parse(text); } catch { throw fail('bad_file'); }
    if (o?.v !== 1 || typeof o.salt !== 'string' || typeof o.data !== 'string') throw fail('bad_file');
    return o;
  }
  async function open(key, file) {
    let doc = null;
    try { doc = await decryptJson(key, unb64(file.data)); } catch { throw fail('bad_pass'); }
    if (doc?.v !== 1 || typeof doc.rev !== 'string' || !Array.isArray(doc.parents) || !doc.data) throw fail('bad_file');
    const { data, dropped } = cleanPersonal(doc.data);
    return { ...doc, at: Number.isFinite(doc.at) ? doc.at : 0, data, dropped };
  }

  async function sync({ gh, gistId }) {
    const pass = pending;
    let state = readState();
    if (!state && pass === null) return false;
    const file = parseFile(await gh.readPrivate(gistId));
    // rev null: turned on here, but the first upload never got through
    if (pass === null && !file && state.rev !== null) { await off(); throw fail('gone'); }
    let key = null;
    if (pass !== null) {
      const salt = file?.salt ?? newSalt();
      key = await derive(pass, salt);
      // Another file (new salt) means another history, so the old base says nothing about it.
      state = state?.salt === salt ? state : { v: 1, salt, base: null, rev: null, localAt: state?.localAt ?? 0, bad: 0, conflicts: state?.conflicts ?? [] };
    } else {
      if (file && file.salt !== state.salt) throw fail('need_pass');
      key = await (await kv()).get(PSYNC_KV);
      if (!key) throw fail('need_pass');
    }
    const remote = file ? await open(key, file) : null;
    if (pass !== null) {
      if (pending !== pass) return false; // turned off meanwhile
      await (await kv()).set(PSYNC_KV, key);
      if (pending !== pass) return false;
      state.localAt = Math.max(state.localAt, readState()?.localAt ?? 0);
      pending = null; // the passphrase fits: from here on this device takes part, even if the upload has to be repeated
      if (!saveState(state)) throw fail('storage');
    } else {
      const fresh = readState(); // edits made while waiting moved localAt
      if (!fresh || fresh.salt !== state.salt) return false;
      state = fresh;
    }

    // From here to the local write nothing waits, so an edit cannot slip in between.
    const hadText = store.getItem(PERSONAL_KEY) !== null;
    const loaded = loadPersonal(store);
    if (loaded.unsaved !== null) throw fail('broken_local');
    const local = loaded.data;
    const bad = badCopies(store).length;
    const inLine = remote && state.rev && (remote.rev === state.rev || remote.parents.includes(state.rev));
    const base = inLine && hadText && !remote.dropped && bad <= (state.bad ?? 0) && state.base ? cleanPersonal(state.base).data : null;
    const { data: merged, conflicts } = remote
      ? mergePersonal(base, local, remote.data, { localNewer: (state.localAt ?? 0) >= remote.at })
      : { data: local, conflicts: [] };
    const changed = !samePersonal(merged, local);
    if (changed) { try { writePersonal(store, merged); } catch { throw fail('storage'); } }
    if (conflicts.length) {
      const old = (state.conflicts ?? []).filter((c) => !conflicts.includes(c.text));
      state.conflicts = [...old, ...conflicts.map((text) => ({ text, at: now() }))].slice(-MAX_CONFLICTS);
    }
    const saved = saveState(state);
    if (changed || conflicts.length) onChange();
    if (!saved) throw fail('storage');

    let { rev } = remote ?? {};
    if (!remote || remote.dropped || !samePersonal(merged, remote.data)) {
      rev = newSalt();
      const doc = { v: 1, at: Math.max(state.localAt ?? 0, remote?.at ?? 0), rev, parents: remote ? [remote.rev, ...remote.parents].slice(0, MAX_PARENTS) : [], data: merged };
      await gh.writePrivate(gistId, JSON.stringify({ v: 1, salt: state.salt, data: b64(await encryptJson(key, doc)) }));
    }
    const latest = readState(); // localAt or conflicts may have moved during the upload
    if (latest?.salt !== state.salt) return false;
    if (!saveState({ ...latest, base: merged, rev, bad })) throw fail('storage');
    return true;
  }

  async function off() {
    pending = null;
    if (store.removeItem) store.removeItem(PSYNC_KEY); else store.setItem(PSYNC_KEY, '');
    try { await (await kv()).del(PSYNC_KV); } catch { /* no key store: nothing kept */ }
  }

  const api = {
    isOn: () => readState() !== null,
    error: () => (error ? PSYNC_MESSAGES[error] : null),
    needsPass: () => readState() !== null && (error === 'need_pass' || error === 'bad_pass'),
    conflicts: () => readState()?.conflicts ?? [],
    clearConflicts() { const s = readState(); if (s) saveState({ ...s, conflicts: [] }); },
    // Runs inside a filter-sync round. Its own problems stay here; network and token errors go on to the caller.
    async round(ctx) {
      try {
        if (await sync(ctx)) setError(null);
      } catch (e) {
        if (!(e?.code in PSYNC_MESSAGES)) throw e;
        pending = null;
        setError(e.code);
      }
    },
    // -> { ok, message }. `run` performs one sync round.
    async enable(rawPass, run) {
      const pass = normalizePass(String(rawPass ?? ''));
      if (pass.length < MIN_PASS) return { ok: false, message: PSYNC_MESSAGES.short };
      error = null;
      pending = pass;
      await run();
      const [taken, state, code] = [pending === null, readState(), error];
      pending = null;
      if (!state) error = null; // nothing is on: the answer below is all there is to say
      onStatus();
      if (!taken || !state || code) return { ok: false, message: PSYNC_MESSAGES[code ?? 'failed'] };
      return { ok: true, message: state.rev === null ? 'Đã bật, nhưng chưa gửi lên được. Sẽ tự thử lại.' : 'Đã bật và đồng bộ xong.' };
    },
    async disable() { await off(); setError(null); },
    // After a local change. -> whether a sync is wanted
    markLocal() {
      const s = readState();
      return s ? saveState({ ...s, localAt: now() }) : false;
    },
  };
  return api;
}
