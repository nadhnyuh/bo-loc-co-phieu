// Filter condition test for % sở hữu tổ chức (orgOwn).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { toSeries } from '../../src/data/parse.js';
import {
  FUND_METRICS, FUND_GROUPS, FUND_N, fundDefaults, validateCondition, newCondition,
} from '../../src/screener/model.js';
import { evalCondition, screen } from '../../src/screener/evaluate.js';
import { FUND_INFO, editorFields, describeCondition, condColumns, addTypeGroups, rowNote } from '../../src/ui/view.js';
import { parseState, serializeState } from '../../src/ui/persist.js';

const FPT = toSeries(JSON.parse(readFileSync(new URL('../fixtures/candles-FPT-D.json', import.meta.url), 'utf8')));
const fc = (metric, o = {}) => ({ id: 'x', on: true, type: 'fund', metric, min: null, max: null, ...o });
const st = (f) => ({ t: 'X', ex: 'HOSE', d: FPT, w: null, m: null, f });
const ev = (c, f) => evalCondition(c, st(f), {}, { withValue: true });

test('model: orgOwn duoc them vao cuoi FUND_METRICS, nhom "Sở hữu", mac dinh giong stateOwn', () => {
  assert.equal(FUND_METRICS.at(-1), 'orgOwn');
  assert.equal(FUND_METRICS.filter((m) => m === 'orgOwn').length, 1);
  const g = FUND_GROUPS.find((x) => x.label === 'Sở hữu');
  assert.deepEqual(g.metrics, ['stateOwn', 'orgOwn']);
  assert.deepEqual(fundDefaults('orgOwn'), { min: null, max: 50 });
  assert.equal(FUND_N.orgOwn, undefined);
  const c = newCondition('fund', { metric: 'orgOwn' });
  assert.deepEqual([c.min, c.max, 'n' in c], [null, 50, false]);
  assert.equal(validateCondition(c), null);
  assert.ok(validateCondition({ ...c, min: 60 }));
  assert.equal(validateCondition({ ...c, min: null, max: null }), 'Nhập ít nhất một đầu');
});

test('evaluate: orgOwn loc dung voi ma co va thieu f.orgOwn', () => {
  const hi = fc('orgOwn', { min: 40 });
  assert.deepEqual([ev(hi, { orgOwn: 55.2 }).pass, ev(hi, { orgOwn: 55.2 }).missing, ev(hi, { orgOwn: 55.2 }).value], [true, false, 55.2]);
  assert.deepEqual([ev(hi, { orgOwn: 39.9 }).pass, ev(hi, { orgOwn: 39.9 }).missing], [false, false]);
  assert.equal(ev(hi, { orgOwn: null }).missing, true);
  assert.equal(ev(hi, {}).missing, true);
  assert.equal(ev(hi, undefined).missing, true);

  const zero = fc('orgOwn', { max: 0 });
  assert.deepEqual([ev(zero, { orgOwn: 0 }).pass, ev(zero, { orgOwn: 0 }).missing], [true, false]);
  assert.equal(ev(zero, { orgOwn: 10 }).pass, false);

  const ds = {
    stocks: [
      { ...st({ orgOwn: 51.5 }), t: 'AAA', mc: 1e12, avgrs: 60 },
      { ...st({ orgOwn: 20 }), t: 'BBB', mc: 1e12 },
      { ...st({}), t: 'CCC', mc: 1e12 },
    ],
    market: null,
    session: { date: '2026-12-26' },
  };
  const r = screen(ds, [hi], { exchanges: ['HOSE'], minValueBn: 0 });
  assert.deepEqual(r.rows.map((x) => x.t), ['AAA']);
  assert.equal(r.rows[0].key.label, 'orgOwn');
  assert.equal(r.missing, 1);
});

test('persist: dieu kien orgOwn di qua luu/khoi phuc nguyen ven', () => {
  const conds = [fc('orgOwn', { id: 'o', min: 30, max: 80 })];
  const base = { exchanges: ['HOSE'], minValueBn: 1 };
  const back = parseState(JSON.parse(JSON.stringify(serializeState({ base, conditions: conds }))));
  assert.deepEqual(back.conditions, conds);
});

test('view: FUND_INFO, nhan, don vi, mo ta, cot, nhom them dieu kien', () => {
  assert.ok(FUND_INFO.orgOwn?.label);
  assert.match(FUND_INFO.orgOwn.label, /Sở hữu tổ chức/);
  assert.equal(FUND_INFO.orgOwn.unit, '%');
  const c = fc('orgOwn', { min: 40 });
  assert.equal(editorFields(c).some((f) => f.key === 'n'), false);
  assert.match(describeCondition(c), /Sở hữu tổ chức/);
  assert.equal(condColumns([c]).length, 1);
  assert.ok(rowNote(c));
  const group = addTypeGroups().find((g) => g.label === 'Cơ bản · Sở hữu');
  assert.deepEqual(group.items.map(([k]) => k), ['fund:stateOwn', 'fund:orgOwn']);
});
