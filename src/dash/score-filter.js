// Filter by score: a layer on top of the result rows, not a condition of the screener. The scores are this app's own conventions,
// so they stay out of the saved filters, the export and the signal journal.
import { scoreTicker } from './score.js';

export const SCORE_PARTS = [['valuation', 'Định giá'], ['quality', 'Chất lượng'], ['technical', 'Kỹ thuật']];
export const SCORE_LEVELS = [
  ['', 'Bất kỳ'], ['6', 'Từ 6 điểm'], ['7.5', 'Từ 7,5 điểm'], ['noweak', 'Không có tiêu chí yếu'], ['all', 'Đạt mọi tiêu chí'],
];
export const MIN_COVER = 0.75; // a part with figures for fewer than 3 in 4 of its criteria cannot pass a level

const LEVELS = new Set(SCORE_LEVELS.map(([v]) => v));
export const normScoreFilter = (f) => Object.fromEntries(SCORE_PARTS.map(([k]) => [k, LEVELS.has(f?.[k]) ? f[k] : '']));
export const scoreFilterOn = (f) => SCORE_PARTS.some(([k]) => f?.[k]);

// -> true | false | null (null: not enough figures to say).
// A capped part (price stretched, thin trading, profit from outside the core business) never counts as "no weak" or "all".
export function levelPass(part, level) {
  if (!level) return true;
  if (!part || part.score === null || !(part.total > 0) || part.used / part.total < MIN_COVER) return null;
  if (level === 'noweak') return part.weak === 0 && !part.capped;
  if (level === 'all') return part.passed === part.used && !part.capped;
  return part.score >= Number(level);
}

// -> { rows: rows that pass, each with `score`, dropped: failed, noData: left out for missing figures only }
export function filterByScore(rows, filter, scoreOf) {
  const active = SCORE_PARTS.map(([k]) => [k, filter?.[k]]).filter(([, level]) => level);
  const out = { rows: [], dropped: 0, noData: 0 };
  for (const row of rows) {
    const score = scoreOf(row.t);
    const states = active.map(([k, level]) => levelPass(score?.[k], level));
    if (states.includes(false)) out.dropped += 1;
    else if (states.includes(null)) out.noData += 1;
    else out.rows.push({ ...row, score });
  }
  return out;
}

// One scorer per dataset; each ticker is scored once.
export function createScorer(dataset) {
  const byTicker = new Map((dataset?.stocks ?? []).map((s) => [s.t, s]));
  const done = new Map();
  return (t) => {
    if (!done.has(t)) done.set(t, byTicker.has(t) ? scoreTicker({ stock: byTicker.get(t), dataset }) : null);
    return done.get(t);
  };
}
