// Saved UI state: pure parse/serialise, so it can be unit tested without a DOM.
import { PRESETS, DEFAULT_BASE, normalizeCondition } from '../screener/model.js';
// Phase 3 has no view.js: TYPE_LABELS is copied verbatim from 2b view.js (only its keys are used here).
const TYPE_LABELS = {
  priceMa: 'Giá so với MA',
  maMa: 'MA so với MA',
  maRising: 'MA đang dốc lên',
  rsiRange: 'RSI trong khoảng',
  rsiCrossUp: 'RSI vừa cắt lên mức',
  volSpike: 'Khối lượng so với TB',
  rs: 'RS (TCBS avgrs) tối thiểu',
  range52: 'Vị trí trong biên 52 tuần',
  priceMaDist: 'Giá cách MA (%)',
  volHigh: 'KL cao nhất N phiên',
  breakHL: 'Phá đỉnh/đáy',
  priceChange: 'Tăng/giảm N phiên (%)',
  closeNearHigh: 'Đóng cửa gần đỉnh phiên',
  fund: 'Chỉ số cơ bản',
  vnindexMa: 'VN-Index so với MA',
};

export const EXCHANGES = ['HOSE', 'HNX', 'UPCOM'];

const validBase = (b) => Boolean(b) && typeof b === 'object' && Array.isArray(b.exchanges) && b.exchanges.every((e) => EXCHANGES.includes(e))
  && typeof b.minValueBn === 'number' && Number.isFinite(b.minValueBn) && b.minValueBn >= 0;
const validConds = (list) => Array.isArray(list) && list.every((c) => c && typeof c === 'object'
  && typeof c.id === 'string' && typeof c.on === 'boolean' && Object.hasOwn(TYPE_LABELS, c.type));

// Base and conditions are validated independently: one bad half never discards the other.
export function parseState(raw) {
  const o = raw && typeof raw === 'object' ? raw : {};
  return {
    base: validBase(o.base)
      ? { exchanges: EXCHANGES.filter((e) => o.base.exchanges.includes(e)), minValueBn: o.base.minValueBn }
      : structuredClone(DEFAULT_BASE),
    conditions: validConds(o.conditions) ? o.conditions.map(normalizeCondition) : structuredClone(PRESETS[0].conditions),
  };
}

// An invalid (e.g. NaN while typing) base is left out, so the next load uses the default instead of a
// null that would make the whole blob unreadable. NaN inside a condition becomes null in JSON, and
// that condition is simply shown as invalid again.
export function serializeState(state) {
  const base = validBase(state.base) ? state.base : undefined;
  // A mistyped fund end (NaN in memory) would become null, i.e. "no limit"; keep it visibly invalid.
  const bad = (v) => v !== null && !Number.isFinite(v);
  const conditions = state.conditions.map((c) => (c && c.type === 'fund'
    ? { ...c, min: bad(c.min) ? 'invalid' : c.min, max: bad(c.max) ? 'invalid' : c.max } : c));
  return { base, conditions };
}
