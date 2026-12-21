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

function readUser(store) {
  try {
    const o = JSON.parse(store.getItem(PRESETS_KEY));
    if (!isObj(o) || o.v !== 1 || !Array.isArray(o.presets)) return [];
    return o.presets.filter((p) => isObj(p) && typeof p.id === 'string' && cleanable(p))
      .map((p) => ({ ...p, conditions: stripRemoved(p.conditions).conditions }));
  } catch { return []; }
}
function writeUser(store, list) { store.setItem(PRESETS_KEY, JSON.stringify({ v: 1, presets: list })); }

const newId = (list) => {
  const used = new Set(list.map((p) => p.id));
  let n = list.length + 1;
  while (used.has(`u${n}`)) n++;
  return `u${n}`;
};
const nameTaken = (list, name, exceptId = null) => PRESETS.some((p) => p.name === name) || list.some((p) => p.name === name && p.id !== exceptId);
const uniqueName = (list, name) => {
  if (!nameTaken(list, name)) return name;
  for (let n = 2; ; n++) if (!nameTaken(list, `${name} (${n})`)) return `${name} (${n})`;
};

// -> [{ id, name, builtIn, base, conditions }]
export function listPresets(store) {
  return [
    ...PRESETS.map((p) => ({ id: p.id, name: p.name, builtIn: true, base: structuredClone(p.base), conditions: structuredClone(p.conditions) })),
    ...readUser(store).map((p) => ({ id: p.id, name: p.name, builtIn: false, base: p.base, conditions: p.conditions })),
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
  list.push({ id, name: nm, base: normBase(s.base ?? state.base), conditions: structuredClone(s.conditions) });
  writeUser(store, list);
  return id;
}

// Overwrites base and conditions of one of the user's own sets; id and name stay.
export function updatePreset(store, id, state) {
  if (PRESETS.some((p) => p.id === id)) throw fail('builtin', 'Không ghi đè được bộ lọc có sẵn');
  const list = readUser(store);
  const p = list.find((x) => x.id === id);
  if (!p) throw fail('notfound', 'Không tìm thấy bộ lọc');
  const s = serializeState(state);
  if (!validPreset({ name: p.name, base: s.base ?? state.base, conditions: s.conditions })) throw fail('invalid', INVALID_MSG);
  p.base = normBase(s.base);
  p.conditions = structuredClone(s.conditions);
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
  writeUser(store, list);
}

export function deletePreset(store, id) {
  if (PRESETS.some((p) => p.id === id)) throw fail('builtin', 'Không xoá được bộ lọc có sẵn');
  const list = readUser(store);
  if (!list.some((x) => x.id === id)) throw fail('notfound', 'Không tìm thấy bộ lọc');
  writeUser(store, list.filter((x) => x.id !== id));
}

// Only the user's own sets (the built-in ones ship with the page).
export function exportPresets(store) {
  return JSON.stringify({ v: 1, presets: readUser(store).map(clean) }, null, 2);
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
    list.push({ id: newId(list), ...c, name: uniqueName(list, c.name) });
    added++;
  }
  if (added > 0) writeUser(store, list);
  return removed ? { added, dropped, removed } : { added, dropped };
}

// Text for config/telegram.json: { v: 1, presets: [{ name, base, conditions }] }.
export function telegramConfig(selected) {
  return `${JSON.stringify({ v: 1, presets: selected.filter(cleanable).map((p) => clean({ name: p.name, base: p.base, conditions: p.conditions })) }, null, 2)}\n`;
}
