// User filter sets saved on this device (localStorage), export/import.
// Pure over a `store` with getItem/setItem, so it runs in Node tests without a DOM.
import { PRESETS, normalizeCondition, validPreset, normBase, stripRemoved } from '../screener/model.js';
import { serializeState } from './persist.js';

export const PRESETS_KEY = 'bo-loc:presets:v1';

const isObj = (x) => Boolean(x) && typeof x === 'object' && !Array.isArray(x);
const fail = (code, message) => Object.assign(new Error(message), { code });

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
// never clash). It always carries the built-in's name, and deleting it brings the original back. The name the user gave a
// built-in set is kept apart, in `label`: pages of an older version ignore it and still find the name they expect.
const BUILTIN = new Map(PRESETS.map((p) => [p.id, p]));
export const isBuiltinId = (id) => BUILTIN.has(id);
export const builtinName = (id) => BUILTIN.get(id)?.name ?? null;
export const labelOf = (p) => (isBuiltinId(p.id) && typeof p.label === 'string' && p.label.trim().slice(0, MAX_NAME)) || null;
const shownName = (p) => labelOf(p) ?? p.name;
const setText = (p) => JSON.stringify([normBase(p.base), p.conditions.map((c) => Object.entries(normalizeCondition(c)).sort(([a], [b]) => (a < b ? -1 : 1)))]);
const isOriginal = (o) => setText(o) === setText(BUILTIN.get(o.id));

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
export const RESERVED_NAMES = [...PRESETS.map((p) => p.name), 'Minervini', 'Cổ tức tiền mặt bền'];
const nameTaken = (list, name, exceptId = null) => RESERVED_NAMES.includes(name) || list.some((p) => shownName(p) === name && p.id !== exceptId);
const uniqueName = (list, name) => {
  if (!nameTaken(list, name)) return name;
  for (let n = 2; ; n++) if (!nameTaken(list, `${name} (${n})`)) return `${name} (${n})`;
};

// -> [{ id, name, builtIn, edited?, renamed?, base, conditions }]; `edited`: a built-in set the user has overwritten,
// `renamed`: one the user gave another name. Only renamed: it keeps following the built-in's own conditions.
export function listPresets(store) {
  const user = readUser(store);
  return [
    ...PRESETS.map((p) => {
      const o = user.find((x) => x.id === p.id);
      const label = o ? labelOf(o) : null;
      // a broken override falls back to the original
      const edited = Boolean(o) && validPreset({ ...o, name: p.name }) && !(label && isOriginal(o));
      const src = edited ? o : p;
      return { id: p.id, name: label ?? p.name, builtIn: true, ...(edited ? { edited } : {}), ...(label ? { renamed: true } : {}), base: structuredClone(src.base), conditions: structuredClone(src.conditions) };
    }),
    ...ownSets(user).map((p) => ({ id: p.id, name: p.name, builtIn: false, base: p.base, conditions: p.conditions })),
  ];
}

// Built-in sets without a button of their own. They stay in PRESETS, so the signal journal keeps recording them and
// what a user saved or left open still works. One the user edited or renamed is theirs and keeps its button.
const HIDDEN = ['cross50', 'rsiOversold', 'breakoutTA'];
export const shownBuiltins = (all) => all.filter((p) => p.builtIn && (!HIDDEN.includes(p.id) || p.edited || p.renamed));
// Two built-in sets offered as one, with a switch: `loose` has the button, `strict` is the same idea with more conditions.
export const STRICT_PAIR = { loose: 'breakoutT', strict: 'breakoutTA' };
// The button to show as pressed for the open set: a strict set without its own button lights the loose one.
export const pressedId = (shown, openId) => (openId === STRICT_PAIR.strict && !shown.some((p) => p.id === openId) ? STRICT_PAIR.loose : openId ?? null);

// Purpose groups shown when the preset list is expanded ("Tất cả bộ mẫu").
export const PRESET_GROUPS = [
  { label: 'Xu hướng & Ngắn hạn', ids: ['minervini', 'cross50', 'rsiOversold', 'breakoutT', 'breakoutTA', 'pullbackT', 'tightBase', 'vcp'] },
  { label: 'Tăng trưởng & Định giá', ids: ['quality', 'cleanGrowth', 'profitAccel', 'garp', 'assetValue'] },
  { label: 'Phòng thủ & Đặc thù', ids: ['cashDividend', 'netCashDiv', 'bankQuality', 'cycleTurn', 'foreignBuy', 'weakMarket'] },
];
const PRESET_GROUP_OF = new Map(PRESET_GROUPS.flatMap((g) => g.ids.map((id) => [id, g.label])));
export const USER_GROUP_LABEL = 'Bộ lọc của bạn';

// -> [{ label, items }] in PRESET_GROUPS order, then user/unlisted sets under "Bộ lọc của bạn". Empty groups are omitted.
export function groupPresets(presets) {
  const by = new Map();
  for (const p of presets || []) {
    const label = p.builtIn && PRESET_GROUP_OF.has(p.id) ? PRESET_GROUP_OF.get(p.id) : USER_GROUP_LABEL;
    if (!by.has(label)) by.set(label, []);
    by.get(label).push(p);
  }
  const order = [...PRESET_GROUPS.map((g) => g.label), USER_GROUP_LABEL];
  return order.filter((label) => by.has(label)).map((label) => ({ label, items: by.get(label) }));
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
  const nm = String(name ?? '').trim().slice(0, MAX_NAME);
  if (!nm) throw fail('empty', 'Tên bộ lọc không được để trống');
  const list = readUser(store);
  let p = list.find((x) => x.id === id);
  if (isBuiltinId(id)) {
    const orig = BUILTIN.get(id);
    if (nm === orig.name) { // its own name again
      if (!p) return;
      if (isOriginal(p)) { removeSet(store, id); return; }
      delete p.label;
    } else {
      if (nameTaken(list, nm, id)) throw fail('exists', 'Đã có bộ lọc trùng tên');
      if (!p) { p = { id }; list.push(p); }
      if (!validPreset({ ...p, name: orig.name })) Object.assign(p, structuredClone({ name: orig.name, base: normBase(orig.base), conditions: orig.conditions }));
      p.label = nm;
    }
  } else {
    if (!p) throw fail('notfound', 'Không tìm thấy bộ lọc');
    if (nameTaken(list, nm, id)) throw fail('exists', 'Đã có bộ lọc trùng tên');
    p.name = nm;
  }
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

// The user's own sets, plus edited built-in ones under the user's name for them or "<name> (bản sửa)" (importing them never overwrites anything).
export function exportPresets(store) {
  const sets = readUser(store).map((p) => (isBuiltinId(p.id) ? { ...p, name: labelOf(p) ?? `${builtinName(p.id)} (bản sửa)` } : p));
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
