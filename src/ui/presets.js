// User filter sets saved on this device (localStorage), export/import, and the Telegram config text.
// Pure over a `store` with getItem/setItem, so it runs in Node tests without a DOM.
import { PRESETS, normalizeCondition, validPreset, normBase, stripRemoved } from '../screener/model.js';
import { serializeState } from './persist.js';

export const PRESETS_KEY = 'bo-loc:presets:v1';
export const GITHUB_EDIT_URL = 'https://github.com/nadhnyuh/bo-loc-co-phieu/edit/main/config/telegram.json';

const isObj = (x) => Boolean(x) && typeof x === 'object' && !Array.isArray(x);
const fail = (code, message) => Object.assign(new Error(message), { code });

// The same rules the scanner applies to config/telegram.json, so what the page exports the scanner accepts.
export const MAX_NAME = 60;
export { validPreset };
const clean = (p) => ({ name: p.name.trim().slice(0, MAX_NAME), base: normBase(p.base), conditions: p.conditions.map((c) => structuredClone(normalizeCondition(c))) });

// Shape clean() needs; anything else in storage is treated as not there instead of throwing.
const cleanable = (p) => isObj(p) && typeof p.name === 'string' && isObj(p.base) && Array.isArray(p.base.exchanges) && Array.isArray(p.conditions);

// Deleted sets leave a tombstone { id, deletedAt } so a sync can tell "deleted here" from "never had it here".
export const TOMBSTONE_MS = 90 * 86400000;
const isTomb = (t) => isObj(t) && typeof t.id === 'string' && Number.isFinite(t.deletedAt);
const pruneTombs = (list, now) => list.filter((t) => now - t.deletedAt <= TOMBSTONE_MS);

// An edited built-in set is stored among the user's sets under the built-in's own id (random ids start with "u", so they
// never clash). It always carries the built-in's name, and deleting it brings the original back.
const BUILTIN = new Map(PRESETS.map((p) => [p.id, p]));
export const isBuiltinId = (id) => BUILTIN.has(id);
export const builtinName = (id) => BUILTIN.get(id)?.name ?? null;

function readAll(store) {
  try {
    const o = JSON.parse(store.getItem(PRESETS_KEY));
    if (!isObj(o) || o.v !== 1 || !Array.isArray(o.presets)) return { presets: [], deleted: [] };
    return {
      presets: o.presets.filter((p) => isObj(p) && typeof p.id === 'string' && cleanable(p))
        .map((p) => ({ ...p, conditions: stripRemoved(p.conditions).conditions })),
      deleted: Array.isArray(o.deleted) ? o.deleted.filter(isTomb).map((t) => ({ id: t.id, deletedAt: t.deletedAt })) : [],
    };
  } catch { return { presets: [], deleted: [] }; }
}
const readUser = (store) => readAll(store).presets;
const ownSets = (list) => list.filter((p) => !isBuiltinId(p.id));
function writeAll(store, presets, deleted) {
  store.setItem(PRESETS_KEY, JSON.stringify(deleted.length ? { v: 1, presets, deleted } : { v: 1, presets }));
}
function writeUser(store, list) { writeAll(store, list, readAll(store).deleted); }

// What the sync reads and writes: the user's sets (with updatedAt) and the tombstones.
export const readSyncData = (store) => readAll(store);
export function writeSyncData(store, { presets, deleted }, now = Date.now()) { writeAll(store, presets, pruneTombs(deleted, now)); }
export { clean as cleanPreset };

// Random id, so two devices never hand out the same one. Old ids (u1, u2…) stay valid.
const ID_CHARS = 'abcdefghijklmnopqrstuvwxyz0123456789';
export function newId(used = []) {
  const taken = new Set(used.map((p) => (typeof p === 'string' ? p : p.id)));
  for (;;) {
    const bytes = crypto.getRandomValues(new Uint8Array(10));
    const id = `u-${Array.from(bytes, (b) => ID_CHARS[b % ID_CHARS.length]).join('')}`;
    if (!taken.has(id)) return id;
  }
}
// A built-in's former display name stays reserved: pages of an older version still have a built-in of that name and would
// rename a user's set on every sync.
export const RESERVED_NAMES = [...PRESETS.map((p) => p.name), 'Minervini'];
const nameTaken = (list, name, exceptId = null) => RESERVED_NAMES.includes(name) || list.some((p) => p.name === name && p.id !== exceptId);
const uniqueName = (list, name) => {
  if (!nameTaken(list, name)) return name;
  for (let n = 2; ; n++) if (!nameTaken(list, `${name} (${n})`)) return `${name} (${n})`;
};

// -> [{ id, name, builtIn, edited?, base, conditions }]; `edited`: a built-in set the user has overwritten.
export function listPresets(store) {
  const user = readUser(store);
  return [
    ...PRESETS.map((p) => {
      const o = user.find((x) => x.id === p.id);
      const edited = Boolean(o) && validPreset({ ...o, name: p.name }); // a broken override falls back to the original
      const src = edited ? o : p;
      return { id: p.id, name: p.name, builtIn: true, ...(edited ? { edited } : {}), base: structuredClone(src.base), conditions: structuredClone(src.conditions) };
    }),
    ...ownSets(user).map((p) => ({ id: p.id, name: p.name, builtIn: false, base: p.base, conditions: p.conditions })),
  ];
}

export const INVALID_MSG = 'Không lưu được: bộ lọc có điều kiện chưa hợp lệ, đã tắt hết điều kiện hoặc chưa chọn sàn. Sửa rồi lưu lại.';

// state: { base, conditions } as in the page. Returns the new id.
// A name savePreset will accept: the trimmed name itself, or "<name> (2)", "(3)"…
// when a built-in or saved preset already has it.
export function suggestName(store, name) {
  return uniqueName(readUser(store), String(name ?? '').trim().slice(0, MAX_NAME));
}

export function savePreset(store, name, state) {
  const nm = String(name ?? '').trim().slice(0, MAX_NAME);
  if (!nm) throw fail('empty', 'Tên bộ lọc không được để trống');
  const list = readUser(store);
  if (nameTaken(list, nm)) throw fail('exists', 'Đã có bộ lọc trùng tên');
  const s = serializeState(state);
  if (!validPreset({ name: nm, base: s.base ?? state.base, conditions: s.conditions })) {
    throw fail('invalid', INVALID_MSG);
  }
  const id = newId(list);
  list.push({ id, name: nm, base: normBase(s.base ?? state.base), conditions: structuredClone(s.conditions), updatedAt: Date.now() });
  writeUser(store, list);
  return id;
}

// Overwrites base and conditions of a set; id and name stay. For a built-in set this creates (or replaces) the user's override.
export function updatePreset(store, id, state) {
  const list = readUser(store);
  let p = list.find((x) => x.id === id);
  if (!p && !isBuiltinId(id)) throw fail('notfound', 'Không tìm thấy bộ lọc');
  const s = serializeState(state);
  const name = builtinName(id) ?? p.name;
  if (!validPreset({ name, base: s.base ?? state.base, conditions: s.conditions })) throw fail('invalid', INVALID_MSG);
  if (!p) { p = { id }; list.push(p); }
  p.name = name;
  p.base = normBase(s.base);
  p.conditions = structuredClone(s.conditions);
  p.updatedAt = Date.now();
  writeUser(store, list);
}

export function renamePreset(store, id, name) {
  if (PRESETS.some((p) => p.id === id)) throw fail('builtin', 'Không đổi tên được bộ lọc có sẵn');
  const nm = String(name ?? '').trim().slice(0, MAX_NAME);
  if (!nm) throw fail('empty', 'Tên bộ lọc không được để trống');
  const list = readUser(store);
  const p = list.find((x) => x.id === id);
  if (!p) throw fail('notfound', 'Không tìm thấy bộ lọc');
  if (nameTaken(list, nm, id)) throw fail('exists', 'Đã có bộ lọc trùng tên');
  p.name = nm;
  p.updatedAt = Date.now();
  writeUser(store, list);
}

export function deletePreset(store, id) {
  if (isBuiltinId(id)) throw fail('builtin', 'Không xoá được bộ lọc có sẵn');
  removeSet(store, id);
}
// Back to the original of a built-in set: drops the override and leaves a tombstone, so other devices drop theirs too.
export function restorePreset(store, id) {
  if (!isBuiltinId(id)) throw fail('notfound', 'Không tìm thấy bộ lọc có sẵn');
  removeSet(store, id);
}
function removeSet(store, id) {
  const { presets, deleted } = readAll(store);
  if (!presets.some((x) => x.id === id)) throw fail('notfound', 'Không tìm thấy bộ lọc');
  const now = Date.now();
  writeAll(store, presets.filter((x) => x.id !== id), pruneTombs([...deleted.filter((t) => t.id !== id), { id, deletedAt: now }], now));
}

// The user's own sets, plus edited built-in ones under "<name> (bản sửa)" (importing them never overwrites anything).
export function exportPresets(store) {
  const sets = readUser(store).map((p) => (isBuiltinId(p.id) ? { ...p, name: `${builtinName(p.id)} (bản sửa)` } : p));
  return JSON.stringify({ v: 1, presets: sets.map(clean) }, null, 2);
}

// -> { added, dropped, removed }. Unreadable text throws code 'bad_format'. Never overwrites: a clashing name gets " (2)".
export function importPresets(store, text) {
  let o;
  try { o = JSON.parse(text); } catch { throw fail('bad_format', 'Tệp không phải JSON hợp lệ'); }
  if (!isObj(o) || o.v !== 1 || !Array.isArray(o.presets)) throw fail('bad_format', 'Tệp không đúng định dạng bộ lọc');
  const list = readUser(store);
  let added = 0;
  let dropped = 0;
  let removed = 0; // conditions of a removed type, left out of the imported sets
  for (const raw of o.presets) {
    const sr = isObj(raw) ? stripRemoved(raw.conditions) : { conditions: undefined, removed: 0 };
    const p = isObj(raw) ? { ...raw, conditions: sr.conditions } : raw;
    if (!validPreset(p)) { dropped++; continue; }
    removed += sr.removed;
    const c = clean(p);
    list.push({ id: newId(list), ...c, name: uniqueName(list, c.name), updatedAt: Date.now() });
    added++;
  }
  if (added > 0) writeUser(store, list);
  return removed ? { added, dropped, removed } : { added, dropped };
}

// Text for config/telegram.json: { v: 1, presets: [{ name, base, conditions }] }.
export function telegramConfig(selected) {
  return `${JSON.stringify({ v: 1, presets: selected.filter(cleanable).map((p) => clean({ name: p.name, base: p.base, conditions: p.conditions })) }, null, 2)}\n`;
}
