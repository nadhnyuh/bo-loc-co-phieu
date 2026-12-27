import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PERSONAL_KEY, PERSONAL_BAD_KEY, emptyPersonal, cleanPersonal, newPid, readPersonal, writePersonal,
  hasWatch, toggleWatch, updateWatch, moveWatch, exportPersonal, importPersonal, loadPersonal, badCopies, dropBadCopies,
} from '../../src/ui/personal.js';

const memStore = (init = {}) => {
  const m = new Map(Object.entries(init));
  return { m, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
};
const pos = (o = {}) => ({ id: 'a', t: 'FPT', qty: 100, cost: 48350, date: '2026-12-01', ...o });
const trade = (o = {}) => ({ id: 'x', t: 'FPT', qty: 100, cost: 40000, sell: 45000, date: '2026-01-05', sellDate: '2026-02-05', feePct: 0.2, ...o });

test('empty data; new ids differ', () => {
  assert.deepEqual(emptyPersonal(), { v: 1, watch: [], positions: [], trades: [], settings: { feePct: 0.03, sellPct: 0.13, cash: 0 } });
  assert.notEqual(newPid(), newPid());
});

test('broken entries are dropped and counted one by one', () => {
  const { data, dropped } = cleanPersonal({
    v: 1,
    watch: [{ t: 'fpt', note: 'n'.repeat(1500) }, { t: 'FPT' }, { t: 'HPG', above: -1 }, { t: 'A' }, null, { t: 'VCB', below: 90000 }],
    positions: [pos(), pos({ date: '2026-02-31' }), pos({ qty: 0 }), pos({ cost: '5' }), pos({ stop: 0 }), pos({ id: 'a', t: 'HPG' }), pos({ id: undefined, t: 'VCB' })],
    trades: [trade({ feePct: 9 }), trade({ sell: Infinity }), trade({ sellDate: '2026-13-01' })],
    settings: { feePct: -1 },
  });
  assert.equal(dropped, 10);
  assert.deepEqual(data.watch.map((w) => w.t), ['FPT', 'VCB']);
  assert.equal(data.watch[0].note.length, 1000);
  assert.equal(data.watch[0].above, null);
  assert.equal(data.positions.length, 3);
  assert.equal(new Set(data.positions.map((p) => p.id)).size, 3);
  assert.equal(data.trades.length, 1);
  assert.deepEqual([data.trades[0].feePct, data.trades[0].sellPct], [0.03, 0.13]);
  assert.deepEqual(data.settings, { feePct: 0.03, sellPct: 0.13, cash: 0 });
});

test('data saved with one fee keeps it for both sides; a wrong selling fee is dropped', () => {
  const old = cleanPersonal({ v: 1, trades: [trade()], settings: { feePct: 0.08 } }).data;
  assert.deepEqual(old.settings, { feePct: 0.08, cash: 0 });
  assert.equal('sellPct' in old.trades[0], false);
  const two = cleanPersonal({ v: 1, trades: [trade({ sellPct: 0.13 })], settings: { feePct: 0, sellPct: 0.1 } }).data;
  assert.deepEqual([two.settings, two.trades[0].sellPct], [{ feePct: 0, sellPct: 0.1, cash: 0 }, 0.13]);
  assert.deepEqual(cleanPersonal({ v: 1, settings: { feePct: 0.03, sellPct: 9 } }).data.settings, { feePct: 0.03, cash: 0 });
});

test('tien mat cho mua (settings.cash): lam tron so nguyen >= 0, thieu/am/NaN ve 0, giu qua sao luu', () => {
  const cashOf = (settings) => cleanPersonal({ v: 1, settings }).data.settings.cash;
  assert.equal(cashOf({ feePct: 0.03, sellPct: 0.13, cash: 50000000.6 }), 50000001);
  assert.equal(cashOf({ cash: 12345.4 }), 12345);
  assert.equal(cashOf({ cash: 0 }), 0);
  for (const bad of [undefined, null, -100, NaN, Infinity, '50000']) {
    assert.equal(cashOf({ cash: bad }), 0, String(bad));
  }
  const saved = { ...emptyPersonal(), settings: { feePct: 0.03, sellPct: 0.13, cash: 25000000 } };
  assert.deepEqual(importPersonal(exportPersonal(saved)).data.settings, saved.settings);
});

test('several purchases of a ticker saved by an older version become one position, nothing lost', () => {
  const two = { v: 1, watch: [], trades: [], positions: [
    pos({ id: 'b', qty: 300, cost: 20000, date: '2026-12-10', note: 'mua thêm', target: 30000 }),
    pos({ id: 'a', qty: 100, cost: 16000, date: '2026-12-01', note: 'đợt đầu', stop: 15000 }),
  ] };
  const { data, dropped } = cleanPersonal(two);
  assert.equal(dropped, 0);
  assert.deepEqual(data.positions, [{
    id: 'a', t: 'FPT', qty: 400, cost: 19000, date: '2026-12-01', stop: 15000, target: 30000, note: 'đợt đầu; mua thêm',
    buys: [{ date: '2026-12-01', qty: 100, cost: 16000 }, { date: '2026-12-10', qty: 300, cost: 20000 }],
  }]);
  assert.deepEqual(cleanPersonal(data).data, data); // reading it again changes nothing
  assert.deepEqual(importPersonal(exportPersonal(data)).data.positions, data.positions);
  const broken = cleanPersonal({ ...data, positions: [{ ...data.positions[0], buys: [{ date: 'x', qty: 1, cost: 1 }, 5] }] });
  assert.equal(broken.data.positions[0].buys, undefined);
  assert.equal(broken.data.positions[0].qty, 400);
});

test('prototype-like tickers', () => {
  const { data, dropped } = cleanPersonal({ watch: [{ t: '__proto__' }, { t: 'constructor' }, { t: 'toString' }, { t: 'valueOf' }] });
  assert.equal(dropped, 2); // "__proto__" and the 11-character "constructor"
  assert.deepEqual(data.watch.map((w) => w.t), ['TOSTRING', 'VALUEOF']);
  assert.equal(hasWatch(emptyPersonal(), '__proto__'), false);
  assert.equal(hasWatch(emptyPersonal(), 'toString'), false);
});

test('corrupt store reads as empty and keeps the first bad copy', () => {
  for (const text of ['{oops', '{"v":2,"watch":[]}', 'null', '[]']) {
    const store = memStore({ [PERSONAL_KEY]: text });
    assert.deepEqual(readPersonal(store), emptyPersonal());
    assert.equal(store.getItem(PERSONAL_BAD_KEY), text);
    store.setItem(PERSONAL_KEY, 'other junk');
    readPersonal(store);
    assert.equal(store.getItem(PERSONAL_BAD_KEY), text);
  }
});

test('a partly broken store keeps good entries and backs up the raw text', () => {
  const text = JSON.stringify({ v: 1, watch: [{ t: 'FPT' }, { t: '!' }] });
  const store = memStore({ [PERSONAL_KEY]: text });
  assert.deepEqual(readPersonal(store).watch.map((w) => w.t), ['FPT']);
  assert.equal(store.getItem(PERSONAL_BAD_KEY), text);
});

test('write then read; a blocked store throws code storage', () => {
  const store = memStore();
  assert.deepEqual(readPersonal(store), emptyPersonal());
  const data = toggleWatch(emptyPersonal(), 'fpt');
  writePersonal(store, data);
  assert.deepEqual(readPersonal(store), data);
  assert.equal(store.getItem(PERSONAL_BAD_KEY), null);
  const full = { ...store, setItem: () => { throw new Error('quota'); } };
  assert.throws(() => writePersonal(full, data), { code: 'storage' });
  const blocked = { getItem: () => { throw new Error('denied'); } };
  assert.deepEqual(readPersonal(blocked), emptyPersonal());
});

test('watch changes never mutate the input', () => {
  const a = Object.freeze({ ...emptyPersonal(), watch: Object.freeze([]) });
  const b = toggleWatch(a, 'fpt');
  assert.equal(hasWatch(b, 'FPT'), true);
  Object.freeze(b.watch[0]);
  const c = updateWatch(b, 'FPT', { above: 50000, note: 'xem', t: 'HPG' });
  assert.deepEqual([c.watch[0].t, c.watch[0].above, c.watch[0].note, b.watch[0].above], ['FPT', 50000, 'xem', null]);
  assert.equal(updateWatch(c, 'FPT', { above: -5 }).watch[0].above, 50000);
  assert.equal(updateWatch(c, 'FPT', { above: null }).watch[0].above, null);
  assert.equal(hasWatch(toggleWatch(c, 'FPT'), 'FPT'), false);
  assert.deepEqual(toggleWatch(a, 'bad ticker').watch, []);
});

test('export and import round trip', () => {
  const data = { ...toggleWatch(emptyPersonal(), 'FPT'), positions: [{ ...pos(), stop: null, target: 60000, note: '' }], trades: [{ ...trade(), note: '' }] };
  assert.deepEqual(importPersonal(exportPersonal(data)), { data, dropped: 0 });
});

test('a corrupt import throws bad_format and leaves stored data alone', () => {
  const store = memStore();
  writePersonal(store, toggleWatch(emptyPersonal(), 'FPT'));
  const before = [...store.m];
  for (const text of ['', 'abc', '{"v":1}', '{"v":2,"watch":[],"positions":[],"trades":[]}', '{"v":1,"watch":{},"positions":[],"trades":[]}']) {
    assert.throws(() => importPersonal(text), { code: 'bad_format' });
  }
  assert.deepEqual([...store.m], before);
});

test('every different broken text is put aside, and a store that cannot hold it says so', () => {
  const broken = (n) => JSON.stringify({ v: 1, watch: [], positions: [pos({ qty: -n })], trades: [] });
  const store = memStore();
  for (let n = 1; n <= 5; n++) {
    store.setItem(PERSONAL_KEY, broken(n));
    assert.equal(loadPersonal(store).unsaved, null);
    assert.equal(loadPersonal(store).unsaved, null, 'the same text is not stored twice');
    assert.equal(badCopies(store).length, n);
  }
  store.setItem(PERSONAL_KEY, broken(6));
  assert.equal(loadPersonal(store).unsaved, broken(6), 'no room left: the page has to hand it over');
  dropBadCopies(store);
  assert.deepEqual(badCopies(store), []);

  const full = memStore({ [PERSONAL_KEY]: broken(1) });
  full.setItem = () => { throw new Error('quota'); };
  assert.equal(loadPersonal(full).unsaved, broken(1));
  assert.equal(loadPersonal(memStore()).unsaved, null);
});

test('co tuc da ghi: giu khi doc lai va sao luu, bo dong hong, khong co thi khong them truong', () => {
  const good = [{ date: '2026-12-10', cash: 1000, pct: null, tax: 5 }, { date: '2026-12-12', cash: null, pct: 10, tax: null }];
  const wrap = (divs) => ({ v: 1, watch: [], trades: [], settings: {}, positions: [pos({ divs })] });
  const { data } = cleanPersonal(wrap([...good, { date: 'x', cash: 1 }, { date: '2026-12-13' }, 5, null]));
  assert.deepEqual(data.positions[0].divs, good);
  assert.deepEqual(importPersonal(exportPersonal(data)).data.positions, data.positions);
  for (const divs of [undefined, [], 'x', [7]]) assert.equal('divs' in cleanPersonal(wrap(divs)).data.positions[0], false);
});

test('co tuc bo qua khong nhac nua: giu khi doc lai va sao luu, bo dong hong, khong co thi khong them truong', () => {
  const wrap = (skipDivs) => ({ v: 1, watch: [], trades: [], settings: {}, positions: [pos({ skipDivs })] });
  const { data } = cleanPersonal(wrap(['2026-12-10', 'x', 5, '2026-02-31']));
  assert.deepEqual(data.positions[0].skipDivs, ['2026-12-10']);
  assert.deepEqual(importPersonal(exportPersonal(data)).data.positions, data.positions);
  for (const skip of [undefined, [], 'x', [7]]) assert.equal('skipDivs' in cleanPersonal(wrap(skip)).data.positions[0], false);
});

test('moveWatch: doi vi tri ma trong danh sach theo doi, khong mutate dau vao', () => {
  const base = ['AAA', 'BBB', 'CCC', 'DDD'].reduce((d, t) => toggleWatch(d, t), emptyPersonal());
  const tickers = (d) => d.watch.map((w) => w.t);

  // Move down: AAA -> CCC
  const down = moveWatch(base, 'aaa', 'ccc');
  assert.deepEqual(tickers(down), ['BBB', 'CCC', 'AAA', 'DDD']);
  assert.deepEqual(tickers(base), ['AAA', 'BBB', 'CCC', 'DDD']);

  // Move up: DDD -> BBB
  const up = moveWatch(base, 'DDD', 'BBB');
  assert.deepEqual(tickers(up), ['AAA', 'DDD', 'BBB', 'CCC']);

  // Same ticker or missing ticker -> unchanged
  assert.deepEqual(tickers(moveWatch(base, 'AAA', 'AAA')), ['AAA', 'BBB', 'CCC', 'DDD']);
  assert.deepEqual(tickers(moveWatch(base, 'ZZZ', 'AAA')), ['AAA', 'BBB', 'CCC', 'DDD']);
  assert.deepEqual(tickers(moveWatch(base, 'AAA', 'ZZZ')), ['AAA', 'BBB', 'CCC', 'DDD']);
  assert.deepEqual(tickers(moveWatch(base, '', 'AAA')), ['AAA', 'BBB', 'CCC', 'DDD']);
});
