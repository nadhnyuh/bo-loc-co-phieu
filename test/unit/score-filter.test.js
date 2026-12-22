import { test } from 'node:test';
import assert from 'node:assert/strict';
import { levelPass, normScoreFilter, scoreFilterOn, filterByScore, createScorer, SCORE_LEVELS } from '../../src/dash/score-filter.js';
import { scoreTicker } from '../../src/dash/score.js';

const part = (o = {}) => ({ score: 8, used: 8, total: 8, passed: 7, middling: 1, weak: 0, capped: false, ...o });

test('levelPass: each level, with the marks themselves included', () => {
  assert.equal(levelPass(null, ''), true);
  assert.deepEqual([5.9, 6, 7.4, 7.5].map((score) => levelPass(part({ score }), '6')), [false, true, true, true]);
  assert.deepEqual([7.4, 7.5].map((score) => levelPass(part({ score }), '7.5')), [false, true]);
  assert.deepEqual([levelPass(part(), 'noweak'), levelPass(part({ weak: 1 }), 'noweak')], [true, false]);
  assert.deepEqual([levelPass(part(), 'all'), levelPass(part({ passed: 8, middling: 0 }), 'all')], [false, true]);
});

test('levelPass: a capped part is neither "no weak" nor "all"; the capped score still counts as a score', () => {
  const capped = part({ score: 6, passed: 8, middling: 0, capped: true });
  assert.deepEqual(['noweak', 'all', '6', '7.5'].map((l) => levelPass(capped, l)), [false, false, true, false]);
});

test('levelPass: too few figures is "cannot say", never a pass and never a fail', () => {
  assert.equal(levelPass(null, '6'), null);
  assert.equal(levelPass(part({ score: null, used: 2 }), '6'), null);
  assert.equal(levelPass(part({ used: 3, total: 4, passed: 3, middling: 0 }), 'all'), true); // 3 in 4 is enough
  assert.equal(levelPass(part({ used: 5, total: 8, passed: 5, middling: 0 }), 'all'), null);
  assert.equal(levelPass(part({ score: 2, used: 0, total: 0 }), '6'), null);
});

test('normScoreFilter: only known levels get through', () => {
  const off = { valuation: '', quality: '', technical: '' };
  assert.deepEqual(normScoreFilter(null), off);
  assert.deepEqual(normScoreFilter({ valuation: '6', quality: '5', technical: 7.5, x: '6' }), { ...off, valuation: '6' });
  assert.equal(scoreFilterOn(off), false);
  assert.equal(scoreFilterOn({ ...off, technical: 'all' }), true);
  assert.equal(new Set(SCORE_LEVELS.map(([v]) => v)).size, SCORE_LEVELS.length);
});

test('filterByScore: every chosen part must pass; failed and missing are counted apart; the rows given are left alone', () => {
  const scores = {
    A: { valuation: part(), quality: part(), technical: part() },
    B: { valuation: part({ score: 3 }), quality: part({ score: null }), technical: part() }, // fails one: counted as failed, not as missing
    C: { valuation: part(), quality: part({ score: null }), technical: part() },
    D: null,
  };
  const rows = ['A', 'B', 'C', 'D'].map((t) => ({ t }));
  const out = filterByScore(rows, normScoreFilter({ valuation: '6', quality: '6' }), (t) => scores[t]);
  assert.deepEqual([out.rows.map((r) => r.t), out.dropped, out.noData], [['A'], 1, 2]);
  assert.equal(out.rows[0].score, scores.A);
  assert.deepEqual(rows[0], { t: 'A' });
  assert.equal(filterByScore(rows, normScoreFilter(null), (t) => scores[t]).rows.length, 4);
});

test('createScorer: the same scores as the Nhận xét box, null for an unknown ticker', () => {
  const close = Array.from({ length: 260 }, (_, i) => 10000 + i * 20);
  const date = close.map((_, i) => new Date(Date.UTC(2026, 0, 1) + i * 86400000).toISOString().slice(0, 10));
  const s = { t: 'AAA', ex: 'HOSE', d: { date, open: close, high: close, low: close, close, volume: close.map(() => 1e6) }, f: null };
  const dataset = { session: { date: date.at(-1), closed: true }, market: {}, stocks: [s] };
  const of = createScorer(dataset);
  assert.deepEqual(of('AAA'), scoreTicker({ stock: s, dataset }));
  assert.equal(of('AAA'), of('AAA'));
  assert.equal(of('ZZZ'), null);
  assert.equal(createScorer(null)('AAA'), null);
});
