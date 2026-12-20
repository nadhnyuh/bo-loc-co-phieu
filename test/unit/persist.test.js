import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseState, serializeState } from '../../src/ui/persist.js';
import { DEFAULT_BASE, PRESETS, validateCondition } from '../../src/screener/model.js';

const conds = () => structuredClone(PRESETS[0].conditions);
const roundTrip = (state) => parseState(JSON.parse(JSON.stringify(serializeState(state))));

test('valid state round-trips', () => {
  const state = { base: { exchanges: ['HOSE', 'UPCOM'], minValueBn: 2.5 }, conditions: conds() };
  assert.deepEqual(roundTrip(state), state);
});

test('NaN base is never serialised: reload gives the default base and keeps the conditions', () => {
  const state = { base: { exchanges: ['HOSE'], minValueBn: NaN }, conditions: conds() };
  const json = JSON.stringify(serializeState(state));
  assert.ok(!/NaN/.test(json));
  assert.ok(!/"minValueBn":null/.test(json));
  const back = parseState(JSON.parse(json));
  assert.deepEqual(back.base, DEFAULT_BASE);
  assert.deepEqual(back.conditions, conds());
});

test('invalid saved base falls back to default but valid conditions are kept', () => {
  for (const bad of [{ exchanges: ['HOSE'], minValueBn: null }, { exchanges: ['XYZ'], minValueBn: 1 }, { exchanges: 'HOSE', minValueBn: 1 }, { exchanges: ['HOSE'], minValueBn: -1 }, null]) {
    const back = parseState({ base: bad, conditions: conds() });
    assert.deepEqual(back.base, DEFAULT_BASE);
    assert.deepEqual(back.conditions, conds());
  }
});

test('invalid saved conditions fall back to presets but a valid base is kept', () => {
  const back = parseState({ base: { exchanges: ['HNX'], minValueBn: 3 }, conditions: [{ id: 1 }] });
  assert.deepEqual(back.base, { exchanges: ['HNX'], minValueBn: 3 });
  assert.deepEqual(back.conditions, PRESETS[0].conditions);
});

test('garbage input yields defaults', () => {
  for (const raw of [null, undefined, 5, 'x', []]) {
    const back = parseState(raw);
    assert.deepEqual(back.base, DEFAULT_BASE);
    assert.deepEqual(back.conditions, PRESETS[0].conditions);
  }
});

test('returned state is a copy, not the shared defaults', () => {
  const back = parseState(null);
  back.base.exchanges.push('X');
  back.conditions.pop();
  assert.deepEqual(parseState(null).base, DEFAULT_BASE);
  assert.equal(parseState(null).conditions.length, PRESETS[0].conditions.length);
});

test('NaN inside a condition is saved as a missing field, never as NaN', () => {
  const c = conds(); c[0].n = NaN;
  const json = JSON.stringify(serializeState({ base: DEFAULT_BASE, conditions: c }));
  assert.ok(!/NaN/.test(json));
});

test('a legacy volSpike (no op/n) is normalised on load; other conditions are untouched', () => {
  const legacy = { id: 'v', on: true, type: 'volSpike', mult: 1.5 };
  const rs = { id: 'r', on: true, type: 'rs', min: 70 };
  const back = parseState({ conditions: [legacy, rs] });
  assert.deepEqual(back.conditions[0], { id: 'v', on: true, type: 'volSpike', mult: 1.5, op: '>=', n: 20 });
  assert.deepEqual(back.conditions[1], rs);
});

test('fund: mistyped end reloads as invalid, blank end stays null', () => {
  const bad = { id: 'f1', on: true, type: 'fund', metric: 'pe', min: NaN, max: 20 };
  const ok = { id: 'f2', on: true, type: 'fund', metric: 'roe', min: null, max: 20 };
  const out = roundTrip({ base: DEFAULT_BASE, conditions: [bad, ok] });
  assert.equal(out.conditions[0].min, 'invalid');
  assert.equal(validateCondition(out.conditions[0]), 'Nhập số hợp lệ');
  assert.equal(out.conditions[1].min, null);
});

test('2a state without fund round-trips unchanged', () => {
  const state = { base: DEFAULT_BASE, conditions: conds() };
  assert.deepEqual(roundTrip(state), state);
});

test('vnindexMa condition survives parseState', () => {
  const c = [{ id: 'v1', on: true, type: 'vnindexMa', op: 'above', n: 50, unit: 'D' }];
  const back = parseState(JSON.parse(JSON.stringify(serializeState({ base: DEFAULT_BASE, conditions: c }))));
  assert.deepEqual(back.conditions, c);
});

test('base.industries round-trips; empty is dropped; invalid base falls back but conditions stay', () => {
  const conditions = structuredClone(PRESETS[0].conditions);
  const base = { exchanges: ['HOSE'], minValueBn: 1, industries: ['8300'] };
  assert.deepEqual(parseState(serializeState({ base, conditions })).base, base);
  assert.equal('industries' in serializeState({ base: { ...base, industries: [] }, conditions }).base, false);
  const r = parseState({ base: { ...base, industries: ['xx'] }, conditions });
  assert.deepEqual(r.base, DEFAULT_BASE);
  assert.equal(r.conditions.length, conditions.length);
});
