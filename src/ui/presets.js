// User filter sets saved on this device (localStorage), export/import, and the Telegram config text.
// Pure over a `store` with getItem/setItem, so it runs in Node tests without a DOM.
import { PRESETS, normalizeCondition, validateCondition } from '../screener/model.js';
import { EXCHANGES, serializeState } from './persist.js';

export const PRESETS_KEY = 'bo-loc:presets:v1';
export const GITHUB_EDIT_URL = 'https://github.com/nadhnyuh/bo-loc-co-phieu/edit/main/config/telegram.json';

const isObj = (x) => Boolean(x) && typeof x === 'object' && !Array.isArray(x);
const fail = (code, message) => Object.assign(new Error(message), { code });

// The same rules the scanner applies to config/telegram.json, so what the page exports the scanner accepts.
export const MAX_NAME = 60;
export function validPreset(p) {
  if (!isObj(p) || typeof p.name !== 'string' || !p.name.trim()) return false;
  const b = p.base;
  if (!isObj(b) || !Array.isArray(b.exchanges) || b.exchanges.length === 0 || !b.exchanges.every((e) => EXCHANGES.includes(e))) return false;
  if (typeof b.minValueBn !== 'number' || !Number.isFinite(b.minValueBn) || b.minValueBn < 0) return false;
  if (!Array.isArray(p.conditions) || p.conditions.length === 0) return false;
  if (!p.conditions.some((c) => isObj(c) && c.on === true)) return false;
  return p.conditions.every((c) => isObj(c) && typeof c.id === 'string' && typeof c.on === 'boolean' && validateCondition(c) === null);
}

const clean = (p) => ({ name: p.name.trim().slice(0, MAX_NAME), base: structuredClone(p.base), conditions: p.conditions.map((c) => structuredClone(normalizeCondition(c))) });

function readUser(store) {
  try {
    const o = JSON.parse(store.getItem(PRESETS_KEY));
    if (!isObj(o) || o.v !== 1 || !Array.isArray(o.presets)) return [];
    return o.presets.filter((p) => isObj(p) && typeof p.id === 'string' && typeof p.name === 'string' && isObj(p.base) && Array.isArray(p.conditions));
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

// state: { base, conditions } as in the page. Returns the new id.
export function savePreset(store, name, state) {
  const nm = String(name ?? '').trim().slice(0, MAX_NAME);
  if (!nm) throw fail('empty', 'Tên bộ lọc không được để trống');
  const list = readUser(store);
  if (nameTaken(list, nm)) throw fail('exists', 'Đã có bộ lọc trùng tên');
  const s = serializeState(state);
  if (!validPreset({ name: nm, base: s.base ?? state.base, conditions: s.conditions })) {
    throw fail('invalid', 'Không lưu được: bộ lọc có điều kiện chưa hợp lệ, đã tắt hết điều kiện hoặc chưa chọn sàn. Sửa rồi lưu lại.');
  }
  const id = newId(list);
  list.push({ id, name: nm, base: structuredClone(s.base ?? state.base), conditions: structuredClone(s.conditions) });
  writeUser(store, list);
  return id;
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

// -> { added, dropped }. Unreadable text throws code 'bad_format'. Never overwrites: a clashing name gets " (2)".
export function importPresets(store, text) {
  let o;
  try { o = JSON.parse(text); } catch { throw fail('bad_format', 'Tệp không phải JSON hợp lệ'); }
  if (!isObj(o) || o.v !== 1 || !Array.isArray(o.presets)) throw fail('bad_format', 'Tệp không đúng định dạng bộ lọc');
  const list = readUser(store);
  let added = 0;
  let dropped = 0;
  for (const p of o.presets) {
    if (!validPreset(p)) { dropped++; continue; }
    const c = clean(p);
    list.push({ id: newId(list), ...c, name: uniqueName(list, c.name) });
    added++;
  }
  if (added > 0) writeUser(store, list);
  return { added, dropped };
}

// Text for config/telegram.json: { v: 1, presets: [{ name, base, conditions }] }.
export function telegramConfig(selected) {
  return `${JSON.stringify({ v: 1, presets: selected.map((p) => clean({ name: p.name, base: p.base, conditions: p.conditions })) }, null, 2)}\n`;
}
