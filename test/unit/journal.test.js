// Nhat ky tin hieu, phan GHI: ma nao lot bo nao moi phien. Phan doc: dash-journal.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { emptyJournal, presetKey, recordSession, sliceDatasetAt, backfillJournal, openJournal, readJournal, saveJournal } from '../../scanner/journal.mjs';
import { deriveKey, newSalt } from '../../src/shared/crypto.js';
import { PRESETS } from '../../src/screener/model.js';

const S = '2026-12-22';
const dates = (end, n = 30) => Array.from({ length: n }, (_, i) => new Date(Date.parse(end) - (n - 1 - i) * 86400000).toISOString().slice(0, 10));
const series = (close, { end = S, vol = 1e6 } = {}) => {
  const date = dates(end); const c = date.map(() => close);
  return { date, open: c, high: c, low: c, close: c, volume: date.map(() => vol) };
};
const stock = (t, close, o = {}) => ({ t, ex: o.ex ?? 'HOSE', avgrs: close / 1000, // RS = gia/1000 cho de doc
  mc: 1e12, d: series(close, o), w: null, m: null, f: o.f });
const dataset = (stocks) => ({ stocks, market: { vnindex: series(1500) }, session: { date: S, closed: true } });
const BASE = { exchanges: ['HOSE', 'HNX', 'UPCOM'], minValueBn: 1 };
const P = (name, min, base = BASE) => ({ name, base, conditions: [{ id: 'x1', on: true, type: 'rs', min }] });
const hits = (day, p) => day.hits[presetKey(p)]?.t;

const DS = dataset([stock('AAA', 10000), stock('BBB', 50000), stock('CCC', 60000, { vol: 1 }), stock('DDD', 70000, { ex: 'HNX' })]);
const rec = (j, o = {}) => recordSession(j, { dataset: DS, presets: [P('RS cao', 40)], loaded: 4, universe: 4, nowMs: 1, ...o });

test('ghi mot phien: ma lot bo, nhom doi chung cung pham vi, gia dong cua va VN-Index', () => {
  const j = rec(emptyJournal());
  assert.equal(j.days.length, 1);
  const [day] = j.days;
  assert.equal(day.s, S);
  assert.equal(day.vni, 1500);
  assert.equal(hits(day, P('RS cao', 40)), 'BBB DDD');
  const set = j.sets[presetKey(P('RS cao', 40))];
  assert.equal(set.name, 'RS cao');
  assert.equal(day.groups[set.group], 'AAA BBB DDD', 'CCC thieu thanh khoan nen khong vao nhom doi chung');
  assert.deepEqual(day.px, { AAA: 10000, BBB: 50000, DDD: 70000 });
  assert.deepEqual(day.n, [4, 4]);
});

test('khoa cua bo loc theo NOI DUNG: doi ten hay id thi giu, doi dieu kien hay pham vi thi khac', () => {
  const a = P('A', 40);
  const b = { ...P('B', 40), id: 'khac' };
  b.conditions = [{ min: 40, type: 'rs', on: true, id: 'zzz' }, { id: 'tat', on: false, type: 'rs', min: 80 }];
  assert.equal(presetKey(a), presetKey(b));
  assert.notEqual(presetKey(a), presetKey(P('A', 41)));
  assert.notEqual(presetKey(a), presetKey(P('A', 40, { ...BASE, minValueBn: 5 })));
  const keys = PRESETS.map(presetKey);
  assert.equal(new Set(keys).size, PRESETS.length, 'moi bo mau mot khoa rieng');
});

test('sua dieu kien: ban cu giu nguyen dinh nghia va lich su, ban moi thanh dong rieng', () => {
  let j = rec(emptyJournal());
  const end = '2026-12-23';
  const ds2 = { ...DS, stocks: DS.stocks.map((x) => ({ ...x, d: series(x.d.close[0], { end, vol: x.d.volume[0] }) })), session: { date: end } };
  j = rec(j, { dataset: ds2, presets: [P('RS cao', 65)] });
  assert.equal(Object.keys(j.sets).length, 2);
  assert.equal(hits(j.days[0], P('', 40)), 'BBB DDD');
  assert.equal(hits(j.days[1], P('', 40)), undefined);
  assert.equal(hits(j.days[1], P('', 65)), 'DDD');
});

test('mot phien ghi mot lan: quet lai khong sua, tru khi tai duoc nhieu ma hon; dau vao khong bi doi', () => {
  const j1 = rec(emptyJournal(), { loaded: 3 });
  const snap = structuredClone(j1);
  const same = rec(j1, { loaded: 3, nowMs: 2, presets: [P('Khac', 1)] });
  assert.equal(same, j1, 'khong co gi moi: tra lai chinh no de khoi ghi file');
  const more = rec(j1, { loaded: 4, nowMs: 2 });
  assert.equal(more.days.length, 1);
  assert.equal(more.days[0].at, 2);
  assert.deepEqual(j1, snap);
});

test('nen ve tre: cung so ma tai duoc nhung nhieu ma co nen cua phien hon thi ghi lai', () => {
  const j1 = rec(emptyJournal(), { fresh: 2 });
  assert.deepEqual(j1.days[0].n, [4, 4, 2]);
  assert.equal(rec(j1, { fresh: 2, nowMs: 2 }), j1);
  const later = rec(j1, { fresh: 4, nowMs: 2 });
  assert.deepEqual([later.days.length, later.days[0].at, later.days[0].n], [1, 2, [4, 4, 4]]);
  const old = rec(emptyJournal());
  assert.equal(rec(old, { fresh: 4, nowMs: 2 }), old, 'ban ghi cu khong co fresh: giu nguyen');
  const moreFresh = rec(later, { loaded: 3, fresh: 5, nowMs: 3 });
  assert.deepEqual([moreFresh.days.length, moreFresh.days[0].at, moreFresh.days[0].n], [1, 3, [3, 4, 5]], 'fresh cao hon du loaded thap hon 1 van cap nhat');
  assert.equal(rec(later, { loaded: 5, fresh: 3, nowMs: 4 }), later, 'fresh thap hon du loaded cao hon thi khong ghi de');
  const tie = rec(later, { loaded: 5, fresh: 4, nowMs: 5 });
  assert.deepEqual([tie.days.length, tie.days[0].at, tie.days[0].n], [1, 5, [5, 4, 4]], 'cung fresh thi uu tien loaded cao hon');
});

test('ghi bu phien cu: van xep theo ngay', () => {
  const j = rec(rec(emptyJournal()), { dataset: { ...DS, session: { date: '2026-12-21' } } });
  assert.deepEqual(j.days.map((d) => d.s), ['2026-12-21', S]);
});

test('thieu du lieu thi ghi so ma bi bo; bo loc hong thi khong ghi (khac voi ghi rong)', () => {
  const peg = { name: 'W', base: BASE, conditions: [{ id: 'm', on: true, type: 'maRising', n: 20, lookback: 5, unit: 'W' }] };
  const bad = P('hong', 'abc');
  const none = P('Khong ma nao', 99);
  const j = rec(emptyJournal(), { presets: [peg, bad, none] });
  const h = j.days[0].hits;
  assert.equal(h[presetKey(peg)].x > 0, true);
  assert.equal(presetKey(bad) in h, false);
  assert.deepEqual(h[presetKey(none)], { t: '', x: 0 });
});

test('ma khong co nen cua phien (ngung giao dich, dang doi san): khong vao hits, nhom doi chung lan gia', () => {
  const j = rec(emptyJournal(), { dataset: dataset([stock('AAA', 50000), stock('CCC', 10000), stock('OLD', 60000, { ex: 'HNX', end: '2026-12-10' })]) });
  const [day] = j.days;
  assert.equal(hits(day, P('', 40)), 'AAA');
  assert.deepEqual(Object.values(day.groups), ['AAA CCC']);
  assert.deepEqual(day.px, { AAA: 50000, CCC: 10000 });
});

test('hai bo trung dieu kien: ghi mot lan, giu ten dau', () => {
  const j = rec(emptyJournal(), { presets: [{ ...P('Mau', 40), id: 'mau' }, P('Ban sao', 40)] });
  assert.deepEqual(Object.values(j.sets).map((s) => [s.id, s.name]), [['mau', 'Mau']]);
});

test('chay duoc moi bo mau that', () => {
  const j = rec(emptyJournal(), { presets: PRESETS });
  assert.equal(Object.keys(j.days[0].hits).length, PRESETS.length);
});

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'journal-'));
const PASS = 'mat-khau-thu-123';
const newKey = async (pass = PASS, salt = newSalt()) => ({ salt, iter: 1000, key: await deriveKey(pass, salt, 1000) });
const read = (dir, name) => new Uint8Array(fs.readFileSync(path.join(dir, name)));

test('file: chua co -> rong; ghi roi doc lai giong het; noi dung ma hoa, khong de lai file tam', async () => {
  const dir = tmp();
  const first = await openJournal({ dir, passphrase: PASS, nowMs: 5 });
  assert.deepEqual(first, { journal: emptyJournal(), setAside: null });
  const j = rec(first.journal);
  await saveJournal({ dir, ...(await newKey()), journal: j });
  assert.deepEqual(fs.readdirSync(dir), ['journal.bin']);
  assert.ok(!fs.readFileSync(path.join(dir, 'journal.bin')).includes('BBB'));
  assert.deepEqual((await openJournal({ dir, passphrase: PASS, nowMs: 5 })).journal, j);
});

test('goi du lieu doi salt nhung cung mat khau (manifest hong): nhat ky van mo duoc, khong bi cat', async () => {
  const dir = tmp();
  const j = rec(emptyJournal());
  await saveJournal({ dir, ...(await newKey()), journal: j });
  await saveJournal({ dir, ...(await newKey()), journal: j });
  assert.deepEqual(await openJournal({ dir, passphrase: PASS, nowMs: 5 }), { journal: j, setAside: null });
});

test('khong mo duoc (doi mat khau, file hong, sai cau truc): cat file cu sang ten khac, KHONG BAO GIO ghi de', async () => {
  for (const kind of ['mat-khau-khac', 'rac', 'so-vong-vo-ly', 'sai-cau-truc']) {
    const dir = tmp();
    if (kind === 'rac') fs.writeFileSync(path.join(dir, 'journal.bin'), 'rac');
    else if (kind === 'so-vong-vo-ly') fs.writeFileSync(path.join(dir, 'journal.bin'), `{"v":1,"salt":"${newSalt()}","iter":4000000000}\nabc`);
    else if (kind === 'mat-khau-khac') await saveJournal({ dir, ...(await newKey('mat-khau-cu-456')), journal: rec(emptyJournal()) });
    else await saveJournal({ dir, ...(await newKey()), journal: { v: 1 } });
    const before = read(dir, 'journal.bin');
    const r = await openJournal({ dir, passphrase: PASS, nowMs: 77 });
    assert.equal(r.setAside, 'journal-old-77.bin', kind);
    assert.deepEqual(r.journal, emptyJournal());
    assert.deepEqual(read(dir, 'journal-old-77.bin'), before);
    assert.equal(fs.existsSync(path.join(dir, 'journal.bin')), false);
    if (kind === 'mat-khau-khac') assert.deepEqual(await readJournal(before, 'mat-khau-cu-456'), rec(emptyJournal()));
  }
});

test('loi doc file (khong phai thieu file): nem loi, khong coi la rong', async () => {
  const dir = tmp();
  fs.mkdirSync(path.join(dir, 'journal.bin'));
  await assert.rejects(openJournal({ dir, passphrase: PASS, nowMs: 1 }));
  assert.equal(fs.existsSync(path.join(dir, 'journal.bin')), true);
});

test('P/E thi truong: ghi { v, n } moi phien; khong tinh duoc thi bo truong; ban ghi cu khong co pe van doc duoc', () => {
  const f = { yr: { profit: [100] } }; // 100 ty; mc 1000 ty moi ma
  const withFund = dataset([stock('AAA', 10000, { f }), stock('BBB', 50000, { f })]);
  const old = rec(emptyJournal());
  assert.equal('pe' in old.days[0], false, 'du lieu co ban thieu thi khong ghi pe');
  delete old.days[0].pe;
  old.days[0].s = '2026-12-21';
  const j = rec(old, { dataset: withFund });
  assert.deepEqual(j.days.map((d) => d.pe), [undefined, { v: 10, n: 2 }]);
});

test('sliceDatasetAt: cat nen ngay/tuan/thang, fgn va quy doi mc ve dung ngay muc tieu', () => {
  const dates = ['2026-12-24', '2026-12-25', '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31'];
  const full = {
    session: { date: '2026-12-31', closed: false, key: '2026-12-31~p' },
    market: { vnindex: { date: dates, open: [1, 1, 1, 1, 1, 1], high: [2, 2, 2, 2, 2, 2], low: [1, 1, 1, 1, 1, 1], close: [1500, 1510, 1520, 1530, 1540, 1550], volume: [1, 1, 1, 1, 1, 1] } },
    stocks: [{
      t: 'AAA', ex: 'HOSE', mc: 2000e9, f: { yr: { profit: [100] } },
      d: {
        date: dates,
        open: [10, 11, 12, 13, 14, 15],
        high: [11, 12, 14, 15, 16, 25],
        low: [9, 10, 11, 12, 13, 5],
        close: [10, 11, 12, 15, 16, 20],
        volume: [100, 200, 300, 400, 500, 999],
      },
      w: {
        date: ['2026-12-25', '2026-12-31'],
        open: [10, 12], high: [12, 25], low: [9, 5], close: [11, 20], volume: [300, 2199],
      },
      m: {
        date: ['2026-11-30', '2026-12-31'],
        open: [8, 10], high: [9, 25], low: [7, 5], close: [9, 20], volume: [500, 2499],
      },
      fgn: [[20261228, 1], [20261229, 2], [20261230, 3], [20261231, 9]],
    }],
  };
  const s29 = sliceDatasetAt(full, '2026-12-29');
  assert.deepEqual(s29.session, { date: '2026-12-29', closed: true, key: '2026-12-29' });
  assert.deepEqual(s29.market.vnindex.date, ['2026-12-24', '2026-12-25', '2026-12-28', '2026-12-29']);
  const st = s29.stocks[0];
  assert.deepEqual(st.d.date, ['2026-12-24', '2026-12-25', '2026-12-28', '2026-12-29']);
  // Weekly bar for week of 2026-12-28..2026-12-29 aggregated from daily (not including 30, 31)
  assert.deepEqual(st.w.date, ['2026-12-25', '2026-12-29']);
  assert.equal(st.w.open[1], 12);
  assert.equal(st.w.high[1], 15);
  assert.equal(st.w.low[1], 11);
  assert.equal(st.w.close[1], 15);
  assert.equal(st.w.volume[1], 700);
  // Monthly bar for 2026-12 aggregated from daily up to 29
  assert.deepEqual(st.m.date, ['2026-11-30', '2026-12-29']);
  assert.equal(st.m.close[1], 15);
  assert.equal(st.m.high[1], 15);
  assert.equal(st.m.volume[1], 1000);
  // Foreign sliced to <= 20261229, mc scaled 2000B * (15/20) = 1500B
  assert.deepEqual(st.fgn, [[20261228, 1], [20261229, 2]]);
  assert.equal(st.mc, 1500e9);
});

test('backfillJournal: chi bu phien da dong bi lo sau phien dau tien, khong ghi phien chua dong, khong ghi de phien cu', () => {
  const dates = ['2026-12-25', '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31'];
  const mkD = (closes) => ({ date: dates, open: closes, high: closes, low: closes, close: closes, volume: closes.map(() => 1e6) });
  const ds31 = {
    session: { date: '2026-12-31', closed: false, key: '2026-12-31~p' },
    market: { vnindex: mkD([1500, 1510, 1520, 1530, 1540]) },
    stocks: [
      { t: 'AAA', ex: 'HOSE', mc: 1000e9, d: mkD([10000, 10100, 10200, 10300, 10400]), f: { yr: { profit: [100] } } },
      { t: 'BBB', ex: 'HOSE', mc: 1000e9, d: mkD([20000, 20100, 20200, 20300, 20400]), f: { yr: { profit: [100] } } },
    ],
  };
  const presets = [P('RS cao', 40)];
  // Empty journal -> does not backfill
  const empty = emptyJournal();
  assert.equal(backfillJournal(empty, { dataset: ds31, presets, loaded: 2, universe: 2, nowMs: 99 }), empty);
  // Existing has 2026-12-28 -> intraday 31/12 backfills 29 and 30, keeps 28 intact, skips 25 and 31
  const j28 = recordSession(emptyJournal(), { dataset: sliceDatasetAt(ds31, '2026-12-28'), presets, loaded: 2, universe: 2, fresh: 2, nowMs: 10 });
  const jFilled = backfillJournal(j28, { dataset: ds31, presets, loaded: 2, universe: 2, nowMs: 99, maxDays: 5 });
  assert.deepEqual(jFilled.days.map((d) => d.s), ['2026-12-28', '2026-12-29', '2026-12-30']);
  assert.deepEqual(jFilled.days[0], j28.days[0]);
  assert.equal(jFilled.days[1].vni, 1520);
  assert.equal(jFilled.days[2].vni, 1530);
});

