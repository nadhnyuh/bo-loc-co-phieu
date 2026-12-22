import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { toSeries } from '../../src/data/parse.js';
import { screen } from '../../src/screener/evaluate.js';
import { countSet, nearMiss, passingSets } from '../../src/screener/near.js';

const fx = (n) => toSeries(JSON.parse(readFileSync(new URL(`../fixtures/${n}`, import.meta.url), 'utf8')));
const FPT = fx('candles-FPT-D.json');
const VCB = fx('candles-VCB-D.json');
const HPG = fx('candles-HPG-D.json');
const stock = (t, d, avgrs, extra = {}) => ({ t, ex: 'HOSE', avgrs, d, w: null, ...extra });
const cond = (id, c) => ({ id, on: true, ...c });
const BASE = { exchanges: ['HOSE'], minValueBn: 1 };
const DS = { stocks: [stock('FPT', FPT, 30.2), stock('VCB', VCB, 10), stock('HPG', HPG, 50)] };
const rs = (min) => cond('rs', { type: 'rs', min });
const RSI = (min, max) => cond('rsi', { type: 'rsiRange', min, max });
const tickers = (r) => r.rows.map((x) => x.t).sort();
const shape = (r) => r.groups.map((g) => [g.cond.id, g.stocks.map((s) => s.t)]);

test('groups stocks by the one condition they fail, strongest RS first, with the current value', () => {
  // Everyone has an RSI in 0-100; RS 40 stops FPT and VCB.
  const r = nearMiss(DS, [RSI(0, 100), rs(40)], BASE);
  assert.equal(r.total, 2);
  assert.deepEqual(shape(r), [['rs', ['FPT', 'VCB']]]);
  assert.deepEqual(r.groups[0].stocks[0], { t: 'FPT', ex: 'HOSE', rs: 30.2, value: 30.2 });
});

test('a stock failing two conditions is not a near miss', () => {
  assert.deepEqual(nearMiss(DS, [RSI(99, 100), rs(99)], BASE), { total: 0, groups: [] });
});

test('turning the condition off adds exactly the listed stocks to the results', () => {
  const sets = [[RSI(0, 100), rs(40)], [RSI(0, 45), rs(20)], [RSI(50, 100), rs(9), cond('ma', { type: 'priceMa', op: 'above', n: 50, unit: 'D', k: 3 })]];
  let seen = 0;
  for (const conds of sets) {
    const before = tickers(screen(DS, conds, BASE));
    for (const g of nearMiss(DS, conds, BASE).groups) {
      const after = tickers(screen(DS, conds.map((c) => (c.id === g.cond.id ? { ...c, on: false } : c)), BASE));
      assert.deepEqual(after.filter((t) => !before.includes(t)), g.stocks.map((s) => s.t).sort());
      seen += g.stocks.length;
    }
  }
  assert.ok(seen >= 4, `only ${seen} near misses checked`);
});

test('missing data, other exchanges and thin trading stay out', () => {
  const conds = [RSI(0, 100), rs(40)];
  const only = (extra, base = BASE) => nearMiss({ stocks: [stock('AAA', FPT, 10, extra)] }, conds, base).total;
  assert.equal(only({}), 1);
  assert.equal(only({ avgrs: null }), 0); // nobody can judge its RS
  assert.equal(only({ ex: 'HNX' }), 0);
  assert.equal(only({}, { ...BASE, minValueBn: 1e6 }), 0);
  assert.equal(only({ d: null }), 0);
});

test('nothing to explain: one condition, an invalid one, no exchange, a bad threshold', () => {
  assert.equal(nearMiss(DS, [rs(40)], BASE), null);
  assert.equal(nearMiss(DS, [rs(40), { ...RSI(0, 100), on: false }], BASE), null);
  assert.equal(nearMiss(DS, [rs(40), RSI(90, 10)], BASE), null);
  assert.equal(nearMiss(DS, [RSI(0, 100), rs(40)], { ...BASE, exchanges: [] }), null);
  assert.equal(nearMiss(DS, [RSI(0, 100), rs(40)], { ...BASE, minValueBn: null }), null);
});

test('passingSets: names in the order of the sets, for 0, 1 and many sets; a broken set passes nobody', () => {
  const p = (name, ...conditions) => ({ name, conditions, base: BASE });
  const { names: m } = passingSets(DS, [p('B', rs(20)), p('A', rs(40)), p('Hỏng', RSI(90, 10))], ['FPT', 'VCB', 'HPG', 'XXX']);
  assert.deepEqual(m.get('HPG'), ['B', 'A']);
  assert.deepEqual(m.get('FPT'), ['B']);
  assert.equal(m.get('VCB'), undefined);
  assert.equal(passingSets(DS, [], ['FPT']).names.size, 0);
});

test('passingSets judges only the asked tickers but ranks RSN over the whole market', () => {
  const rsn = cond('rsn', { type: 'rsN', n: 20, min: 50 });
  const full = screen(DS, [rsn], BASE).rows.map((r) => r.t);
  assert.ok(full.length > 0 && full.length < 3, `rsn passes ${full}`);
  for (const { t } of DS.stocks) {
    const { names: m } = passingSets(DS, [{ name: 'RSN', conditions: [rsn], base: BASE }], [t]);
    assert.deepEqual([...m.keys()], full.includes(t) ? [t] : []);
  }
});

test('passingSets: a set on weekly bars is reported as skipped until those bars are loaded', () => {
  const weekly = { name: 'Tuần', conditions: [cond('w', { type: 'priceMa', op: 'above', n: 40, unit: 'W', k: 3 })], base: BASE };
  const daily = { name: 'Ngày', conditions: [rs(20)], base: BASE };
  const before = passingSets(DS, [weekly, daily], ['FPT']);
  assert.deepEqual(before.skipped, ['Tuần']);
  assert.deepEqual(before.names.get('FPT'), ['Ngày']);
  assert.deepEqual(passingSets({ ...DS, hasWM: true }, [weekly, daily], ['FPT']).skipped, []);
});

test('countSet: the number of rows a set shows once opened; null when that cannot be known', () => {
  const p = (conditions, base = BASE) => ({ conditions, base });
  assert.equal(countSet(DS, p([rs(20)])), screen(DS, [rs(20)], BASE).rows.length);
  assert.equal(countSet(DS, p([rs(20)])), 2);
  assert.equal(countSet(DS, p([rs(99)])), 0, 'nobody passes: 0, not unknown');
  assert.equal(countSet(DS, p([RSI(90, 10)])), null, 'an invalid condition');
  assert.equal(countSet(DS, p([{ ...RSI(90, 10), on: false }, rs(20)])), 2, 'an invalid condition that is off does not matter');
  assert.equal(countSet(DS, p([rs(20)], { ...BASE, exchanges: [] })), null);
  assert.equal(countSet(DS, p([rs(20)], { ...BASE, minValueBn: null })), null);
  const weekly = p([cond('w', { type: 'priceMa', op: 'above', n: 40, unit: 'W', k: 3 })]);
  assert.equal(countSet(DS, weekly), null, 'weekly bars not loaded');
  assert.equal(typeof countSet({ ...DS, hasWM: true }, weekly), 'number');
});
