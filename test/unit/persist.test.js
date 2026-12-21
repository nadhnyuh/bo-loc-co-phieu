import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseState, serializeState, isDirty, resolveOpen, canonical } from '../../src/ui/persist.js';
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

const baseSnap = () => ({ base: { exchanges: ['HOSE'], minValueBn: 1 }, conditions: conds() });
const openState = () => { const snap = baseSnap(); return { ...structuredClone(snap), open: { id: 'u1', builtIn: false, snapshot: structuredClone(snap) } }; };

test('isDirty: edit then edit back is clean; on/off, exchanges, industries count', () => {
  const s = openState();
  assert.equal(isDirty(s), false);
  s.conditions[0].on = !s.conditions[0].on; assert.equal(isDirty(s), true);
  s.conditions[0].on = !s.conditions[0].on; assert.equal(isDirty(s), false);
  s.base.exchanges = ['HOSE', 'HNX']; assert.equal(isDirty(s), true);
  s.base.exchanges = ['HOSE']; assert.equal(isDirty(s), false);
  s.base.industries = ['8300']; assert.equal(isDirty(s), true);
  s.base.industries = []; assert.equal(isDirty(s), false); // empty = no industry filter
  s.base.minValueBn = NaN; assert.equal(isDirty(s), true); // no throw
  assert.equal(isDirty({ ...baseSnap(), open: null }), false);
});

test('isDirty compares the normalised form: industry order and [] vs absent do not matter', () => {
  const s = openState();
  s.open.snapshot.base.industries = ['1000', '8300'];
  s.base.industries = ['8300', '1000'];
  assert.equal(isDirty(s), false);
  s.open.snapshot.base.industries = [];
  s.base.industries = undefined; delete s.base.industries;
  assert.equal(isDirty(s), false);
});

test('canonical is key-order independent and marks invalid base', () => {
  const a = { base: { exchanges: ['HOSE'], minValueBn: 1 }, conditions: [{ id: 'a', on: true, type: 'rs', min: 70 }] };
  const b = { conditions: [{ min: 70, type: 'rs', on: true, id: 'a' }], base: { minValueBn: 1, exchanges: ['HOSE'] } };
  assert.equal(canonical(a), canonical(b));
  assert.match(canonical({ ...a, base: { exchanges: ['HOSE'], minValueBn: NaN } }), /"invalid-base"/);
});

test('open persists through serialize/parse; broken open is dropped; old blobs have no open', () => {
  const s = openState();
  s.conditions[0].on = !s.conditions[0].on;
  assert.deepEqual(roundTrip(s).open, s.open);
  const good = JSON.parse(JSON.stringify(serializeState(s)));
  const mut = (f) => { const o = structuredClone(good); f(o.open); return parseState(o); };
  for (const f of [(o) => { o.id = 5; }, (o) => { o.id = ''; }, (o) => { o.id = 'x'.repeat(65); }, (o) => { o.builtIn = 'no'; }, (o) => { delete o.snapshot; },
    (o) => { o.snapshot.base = { exchanges: ['XYZ'], minValueBn: 1 }; }, (o) => { o.snapshot.conditions = [{ id: 'a' }]; }]) {
    const back = mut(f);
    assert.ok(!('open' in back));
    assert.deepEqual(back.base, s.base); // the rest survives
  }
  assert.ok(!('open' in parseState({ ...good, open: 'u1' })));
  const old = { base: { exchanges: ['HOSE'], minValueBn: 2.5 }, conditions: conds() };
  assert.ok(!('open' in parseState(old)));
  assert.ok(!('open' in serializeState(old)));
  assert.deepEqual(roundTrip(old), old);
});

test('resolveOpen: deleted preset -> null', () => {
  const o = { id: 'u1', builtIn: false, snapshot: {} };
  assert.equal(resolveOpen(o, [{ id: 'u2' }]), null);
  assert.equal(resolveOpen(null, [{ id: 'u1' }]), null);
  assert.equal(resolveOpen(o, [{ id: 'u1' }]), o);
});

test('isDirty: legacy condition missing optional fields equals its normalised form', () => {
  const s = openState();
  const legacy = { id: 'v1', on: true, type: 'volSpike', mult: 1.5 };
  s.open.snapshot.conditions = [legacy];
  s.conditions = [{ ...legacy, op: '>=', n: 20 }];
  assert.equal(isDirty(s), false);
});

test('open ends: a mistyped signed end stays invalid after reload, a null end stays no-limit', () => {
  const conditions = [
    { id: 'a', on: true, type: 'priceChange', n: 5, unit: 'D', min: NaN, max: null },
    { id: 'b', on: true, type: 'maMa', a: 50, op: '>', b: 200, unit: 'D' },
  ];
  const back = roundTrip({ base: DEFAULT_BASE, conditions });
  assert.equal(back.conditions[0].min, 'invalid');
  assert.equal(back.conditions[0].max, null);
  assert.equal(validateCondition(back.conditions[0]), 'Nhập số hợp lệ');
  assert.ok(!('min' in back.conditions[1]) && !('max' in back.conditions[1]));
});

test('dieu kien bp da luu (cu) bi bo khi nap; cac dieu kien khac giu nguyen', () => {
  const bp = { id: 'b1', on: true, type: 'bp', min: 55, max: 100 };
  const back = roundTrip({ base: DEFAULT_BASE, conditions: [...conds(), bp] });
  assert.deepEqual(back.conditions, conds());
  const open = { id: 'u1', builtIn: false, snapshot: { base: DEFAULT_BASE, conditions: [bp, ...conds()] } };
  assert.deepEqual(roundTrip({ base: DEFAULT_BASE, conditions: conds(), open }).open.snapshot.conditions, conds());
});

test('mot dieu kien type la/hong chi bi bo rieng, cac dieu kien hop le con lai giu nguyen', () => {
  const good = conds();
  const bad = [{ id: 'z1', on: true, type: 'khongTonTai' }, null, { id: 'z2', on: 'x', type: 'rs' }];
  const back = parseState({ base: DEFAULT_BASE, conditions: [good[0], bad[0], ...good.slice(1), bad[1], bad[2]] });
  assert.deepEqual(back.conditions, good);
  const open = { id: 'u1', builtIn: false, snapshot: { base: DEFAULT_BASE, conditions: [bad[0], ...good] } };
  assert.deepEqual(parseState({ base: DEFAULT_BASE, conditions: good, open }).open.snapshot.conditions, good);
  // nothing valid left from a non-empty list -> presets
  assert.deepEqual(parseState({ base: DEFAULT_BASE, conditions: [bad[0]] }).conditions, PRESETS[0].conditions);
});
