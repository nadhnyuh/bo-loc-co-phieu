// Saved UI state: pure parse/serialise, so it can be unit tested without a DOM.
import { PRESETS, DEFAULT_BASE, EXCHANGES, validBase, normBase, normalizeCondition, stripRemoved } from '../screener/model.js';
// Phase 3 has no view.js: TYPE_LABELS is copied verbatim from 2b view.js (only its keys are used here).
const TYPE_LABELS = {
  priceMa: 'Giá so với MA',
  maMa: 'MA so với MA',
  maRising: 'MA đang dốc lên',
  rsiRange: 'RSI trong khoảng',
  rsiCrossUp: 'RSI vừa cắt lên mức',
  volSpike: 'Khối lượng so với TB',
  rs: 'RS (TCBS) tối thiểu',
  range52: 'Vị trí trong biên 52 tuần',
  priceMaDist: 'Giá cách MA (%)',
  volHigh: 'KL cao nhất N phiên',
  breakHL: 'Phá đỉnh/đáy',
  priceChange: 'Tăng/giảm N phiên (%)',
  closeNearHigh: 'Đóng cửa gần đỉnh phiên',
  fund: 'Chỉ số cơ bản',
  vnindexMa: 'VN-Index so với MA',
  rsN: 'RS n phiên (hạng %)',
  base: 'Nền tích luỹ',
  foreignNet: 'Khối ngoại ròng n phiên',
  foreignPct: 'Khối ngoại ròng / GTGD n phiên (%)',
  volRatio: 'Tỷ lệ KL TB ngắn / dài',
  foreignDays: 'Số phiên khối ngoại mua ròng',
};

export { EXCHANGES };

const validCond = (c) => Boolean(c) && typeof c === 'object'
  && typeof c.id === 'string' && typeof c.on === 'boolean' && Object.hasOwn(TYPE_LABELS, c.type);
// Drops only the broken conditions (unknown/removed type, bad shape); the valid ones stay.
// Not a list, or nothing valid left from a non-empty list: null (the caller falls back).
export function keepValidConds(list) {
  if (!Array.isArray(list)) return null;
  const kept = list.filter(validCond);
  return kept.length === 0 && list.length > 0 ? null : kept;
}

// Base and conditions are validated independently: one bad half never discards the other.
export function parseState(raw) {
  const o = raw && typeof raw === 'object' ? raw : {};
  const conds = keepValidConds(stripRemoved(o.conditions).conditions); // saved filters may hold a removed or unknown condition type
  const out = {
    base: validBase(o.base) ? normBase(o.base) : structuredClone(DEFAULT_BASE),
    conditions: conds ? conds.map(normalizeCondition) : structuredClone(PRESETS[0].conditions),
  };
  const open = parseOpen(o.open);
  if (open) out.open = open;
  return out;
}

// state.open = { id, builtIn, snapshot: { base, conditions } }; anything malformed is dropped (-> null).
function parseOpen(x) {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return null;
  const sn = x.snapshot && typeof x.snapshot === 'object' ? { ...x.snapshot, conditions: keepValidConds(stripRemoved(x.snapshot.conditions).conditions) } : x.snapshot;
  if (typeof x.id !== 'string' || x.id.length < 1 || x.id.length > 64 || typeof x.builtIn !== 'boolean') return null;
  if (!sn || typeof sn !== 'object' || !validBase(sn.base) || !sn.conditions) return null;
  return { id: x.id, builtIn: x.builtIn, snapshot: { base: normBase(sn.base), conditions: sn.conditions.map(normalizeCondition) } };
}

// The open filter only counts if it still exists among the saved/built-in ones (it may be deleted in another tab).
export function resolveOpen(open, presets) {
  if (!open || !Array.isArray(presets) || !presets.some((p) => p.id === open.id)) return null;
  return open;
}

const sortKeys = (v) => {
  if (Array.isArray(v)) return v.map(sortKeys);
  if (v && typeof v === 'object') return Object.fromEntries(Object.keys(v).sort().map((k) => [k, sortKeys(v[k])]));
  return v;
};
// Normalised, key-ordered text of { base, conditions}; an invalid base (NaN while typing) becomes "invalid-base".
export function canonical({ base, conditions }) {
  const s = serializeState({ base, conditions });
  return JSON.stringify(sortKeys({ base: s.base ?? 'invalid-base', conditions: s.conditions.map(normalizeCondition) }));
}
export function isDirty(state) {
  return Boolean(state.open) && canonical(state) !== canonical(state.open.snapshot);
}

// An invalid (e.g. NaN while typing) base is left out, so the next load uses the default instead of a
// null that would make the whole blob unreadable. NaN inside a condition becomes null in JSON, and
// that condition is simply shown as invalid again.
const OPEN_ENDED = new Set(['fund', 'maMa', 'priceMaDist', 'priceChange']);
export function serializeState(state) {
  const base = validBase(state.base) ? normBase(state.base) : undefined;
  // A mistyped open-ended end (NaN in memory) would become null, i.e. "no limit"; keep it visibly invalid.
  const bad = (v) => v !== null && !Number.isFinite(v);
  const conditions = state.conditions.map((c) => {
    if (!c || !OPEN_ENDED.has(c.type)) return c;
    // maMa without a range has no ends at all: leave missing keys missing.
    const fix = (v) => (v === undefined && c.type !== 'fund' ? v : bad(v) ? 'invalid' : v);
    return { ...c, min: fix(c.min), max: fix(c.max) };
  });
  return state.open ? { base, conditions, open: state.open } : { base, conditions };
}
