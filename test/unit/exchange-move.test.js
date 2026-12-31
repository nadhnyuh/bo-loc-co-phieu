// HNX sang HOSE: phien cuoi o HNX 23/12/2026, nghi 24-25/12, tu 28/12 giao dich tren HOSE. Chua biet TCBS doi nhan san luc nao,
// nen moi kich ban (som, dung ngay, muon, vang tam, vang han, trung) deu phai giu du ma. Du lieu gia.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runDaily, KEEP_DAYS } from '../../scanner/daily.mjs';

const noSleep = async () => {};
const HOSE = ['HA', 'HB', 'HC'];
const UPCOM = ['UA'];
const HNX = Array.from({ length: 40 }, (_, i) => `N${String(i).padStart(2, '0')}`); // nhieu hon nguong 25 loi lien tiep
const addDays = (iso, n) => new Date(Date.parse(iso) + n * 86400000).toISOString().slice(0, 10);
const series = (end, { n = 30, vol = 1e6 } = {}) => {
  const date = Array.from({ length: n }, (_, i) => addDays(end, i - n + 1));
  const c = date.map(() => 10000);
  return { date, open: c, high: c, low: c, close: c, volume: date.map(() => vol) };
};
const row = (t, ex, val = 22e9) => ({ t, ex, val, avgrs: 60, mc: 1e12 });
const rows = (ts, ex, val) => ts.map((t) => row(t, ex, val));
const err = (code, retryable = false) => Object.assign(new Error(code), { code, retryable });

// lists: { HOSE, HNX, UPCOM } = mang dong snapshot hoac Error; lastBar(t) = ngay nen cuoi, hoac Error.
async function scan(date, lists, { prev = null, lastBar = () => date, ...opts } = {}) {
  const calls = [];
  const client = {
    async snapshot(ex) { const r = lists[ex] ?? []; if (r instanceof Error) throw r; return r; },
    async candles(t) {
      if (t === 'VNINDEX') return series(date);
      calls.push(t);
      const b = lastBar(t);
      if (b instanceof Error) throw b;
      return series(b);
    },
  };
  const r = await runDaily({ client, prev, nowMs: Date.parse(`${date}T09:00:00Z`), sleep: noSleep, ...opts });
  return { ...r, calls, by: new Map(r.stocks.map((s) => [s.t, s])) };
}
const asPrev = (r) => ({ session: r.session, stocks: r.stocks });
const OLD = { HOSE: rows(HOSE, 'HOSE'), HNX: rows(HNX, 'HNX'), UPCOM: rows(UPCOM, 'UPCOM') };
const MOVED = { HOSE: rows([...HOSE, ...HNX], 'HOSE'), HNX: [], UPCOM: rows(UPCOM, 'UPCOM') };
const GONE = { HOSE: OLD.HOSE, HNX: [], UPCOM: OLD.UPCOM };
const isHnx = (t) => t.startsWith('N');
const pause = (date) => (t) => (isHnx(t) ? '2026-12-23' : date); // 24-25/12: ma HNX nghi
const labels = (r) => [...new Set(HNX.map((t) => r.by.get(t)?.ex))];
const lastBarOf = (r, t) => r.by.get(t).d.date.at(-1);
const full = (r) => { // khong mat, khong trung, tinh la quet du
  assert.equal(r.stocks.length, 44);
  assert.equal(r.by.size, 44, 'khong trung');
  assert.equal(r.universe, 44);
  assert.equal(r.loaded, 44);
  assert.equal(r.complete, true);
  assert.equal(r.fatal, null);
};
const last = () => scan('2026-12-23', OLD);

test('doi nhan som (24/12): lay nhan HOSE ngay, nen cuoi van la 23/12', async () => {
  const r = await scan('2026-12-24', MOVED, { prev: asPrev(await last()), lastBar: pause('2026-12-24') });
  full(r);
  assert.deepEqual(labels(r), ['HOSE']);
  assert.equal(lastBarOf(r, 'N00'), '2026-12-23');
});

test('dung ngay (28/12) va muon (30/12): giu nhan HNX den khi TCBS doi, luon tai nen moi', async () => {
  let r = await last();
  for (const day of ['2026-12-24', '2026-12-25']) r = await scan(day, OLD, { prev: asPrev(r), lastBar: pause(day) });
  full(r);
  assert.deepEqual(labels(r), ['HNX']);
  const onTime = await scan('2026-12-28', MOVED, { prev: asPrev(r) });
  full(onTime);
  assert.deepEqual(labels(onTime), ['HOSE']);
  assert.equal(lastBarOf(onTime, 'N00'), '2026-12-28');
  for (const day of ['2026-12-28', '2026-12-29']) { r = await scan(day, OLD, { prev: asPrev(r) }); full(r); assert.equal(lastBarOf(r, 'N39'), day); }
  r = await scan('2026-12-30', MOVED, { prev: asPrev(r) });
  full(r);
  assert.deepEqual(labels(r), ['HOSE']);
});

test('vang tam: san tra rong hoac loi, hoac chi con vai ma -> giu ma, giu nhan cu, van tai nen; hien lai thi lay nhan moi', async () => {
  const few = { ...GONE, HNX: rows(HNX.slice(0, 3), 'HNX') };
  for (const lists of [GONE, { ...GONE, HNX: err('http_error') }, few]) {
    let r = await last();
    for (const day of ['2026-12-24', '2026-12-25', '2026-12-28']) {
      r = await scan(day, lists, { prev: asPrev(r), lastBar: day < '2026-12-28' ? pause(day) : undefined });
      full(r);
      assert.deepEqual(labels(r), ['HNX']);
      assert.ok(HNX.every((t) => r.calls.includes(t)), 'van hoi nen moi');
      assert.equal(r.by.get('N20').avgrs, 60);
      assert.equal(r.by.get('N20').mc, 1e12);
    }
    assert.equal(lastBarOf(r, 'N20'), '2026-12-28');
    r = await scan('2026-12-29', MOVED, { prev: asPrev(r) });
    full(r);
    assert.deepEqual(labels(r), ['HOSE']);
  }
});

test('vang han: TCBS khong con nen thi dung nen cu, tinh la quet du (khong bao loi moi ngay), het han thi bo', async () => {
  for (const e of [err('empty'), err('tool_error')]) {
    let r = await last();
    const lastBar = (day) => (t) => (isHnx(t) ? e : day);
    for (let day = '2026-12-24'; day <= addDays('2026-12-23', KEEP_DAYS); day = addDays(day, 1)) {
      r = await scan(day, GONE, { prev: asPrev(r), lastBar: lastBar(day) });
      full(r);
      assert.equal(lastBarOf(r, 'N00'), '2026-12-23');
      assert.ok(r.by.get('N00').w && r.by.get('N00').m);
    }
    const day = addDays('2026-12-23', KEEP_DAYS + 1);
    r = await scan(day, GONE, { prev: asPrev(r), lastBar: lastBar(day) });
    assert.deepEqual([...r.by.keys()], [...HOSE, ...UPCOM]);
    assert.equal(r.complete, true, 'HNX rong vinh vien khong phai la loi');
  }
});

test('trung: ma nam o ca HOSE lan HNX -> mot dong, nhan HOSE, khong mat vi dong moi bao GTGD 0', async () => {
  const both = { HOSE: [...OLD.HOSE, ...HNX.map((t) => ({ t, ex: 'HOSE', val: 0, avgrs: null, mc: null }))], HNX: OLD.HNX, UPCOM: OLD.UPCOM };
  const r = await scan('2026-12-28', both, { prev: asPrev(await last()) });
  full(r);
  assert.deepEqual(labels(r), ['HOSE']);
  assert.equal(r.by.get('N00').avgrs, 60);
});

test('vua sang HOSE ma TCBS dem lai GTGD tu dau: giu theo GTGD tinh tu nen, nhieu phien lien', async () => {
  let r = await last();
  for (const day of ['2026-12-28', '2026-12-29', '2026-12-30']) {
    r = await scan(day, { ...MOVED, HOSE: [...OLD.HOSE, ...rows(HNX, 'HOSE', 1e9)] }, { prev: asPrev(r) });
    full(r);
  }
  // ma ngung giao dich that (val=0 va nen cu khong co khoi luong) thi van bi loai
  const thin = { ...asPrev(r), stocks: r.stocks.map((s) => (s.t === 'N00' ? { ...s, d: series('2026-12-30', { vol: 0 }) } : s)) };
  r = await scan('2026-12-31', { ...MOVED, HOSE: [...OLD.HOSE, ...rows(HNX, 'HOSE', 0)] }, { prev: thin });
  assert.equal(r.by.has('N00'), false);
  assert.equal(r.by.has('N01'), true);
});

test('vua doi nhan ma TCBS chua co nen cho nhan moi: dung nen cu, khong keo ca luot quet vao loi', async () => {
  let r = await last();
  for (const day of ['2026-12-24', '2026-12-25', '2026-12-28', '2026-12-29']) {
    r = await scan(day, MOVED, { prev: asPrev(r), lastBar: (t) => (isHnx(t) ? err('empty') : day) });
    full(r);
  }
  assert.equal(lastBarOf(r, 'N00'), '2026-12-23');
});

test('TCBS hong that thi khong giau: nen rong o ma binh thuong van la loi; loi mang o ma vang tinh la chua tai', async () => {
  const prev = asPrev(await last());
  // ca nguon hong (ma HOSE cung khong co nen): dung som, khong lay nen cu cua ma HNX de bao la quet duoc
  const many = { ...OLD, HOSE: rows(Array.from({ length: 30 }, (_, i) => `H${i}`), 'HOSE') };
  const outage = await scan('2026-12-24', many, { prev: asPrev(await scan('2026-12-23', many)), lastBar: () => err('empty') });
  assert.equal(outage.loaded, 0);
  assert.equal(outage.fatal.code, 'too_many_errors');
  assert.equal(outage.aborted, true);
  const net = await scan('2026-12-24', GONE, { prev, lastBar: (t) => (isHnx(t) ? err('http_5xx', true) : '2026-12-24') });
  assert.equal(net.stocks.length, 44, 'khong mat ma');
  assert.equal(net.loaded, 4);
  assert.equal(net.complete, false);
  assert.equal(lastBarOf(net, 'N00'), '2026-12-23', 'van con nen cu de khong mat ma');
  // luot bu cung phien: hoi lai nen cua dung cac ma do
  const again = await scan('2026-12-24', GONE, { prev: asPrev(net), lastBar: pause('2026-12-24') });
  full(again);
  assert.ok(again.calls.every(isHnx));
  assert.equal(again.calls.length, 40 * 3);
});

test('ma HNX con trong danh sach nhung khong con nen (24/12): dung nen cu, HOSE va UPCOM van co phien moi', async () => {
  const r = await scan('2026-12-24', OLD, { prev: asPrev(await last()), lastBar: (t) => (isHnx(t) ? err('empty') : '2026-12-24') });
  full(r);
  assert.equal(r.aborted, false);
  assert.equal(r.fresh, 4, 'chi 4 ma co nen cua phien nay');
  assert.equal(lastBarOf(r, 'HA'), '2026-12-24');
  assert.equal(lastBarOf(r, 'N00'), '2026-12-23');
});

test('loi mang lien tiep o ma HNX khong lam hong phan con lai cua goi', async () => {
  const lastBar = (t) => (isHnx(t) ? err('http_5xx', true) : '2026-12-24');
  for (const lists of [OLD, GONE]) {
    const r = await scan('2026-12-24', lists, { prev: asPrev(await last()), lastBar });
    assert.deepEqual([r.fatal, r.aborted, r.complete], [null, false, false]);
    assert.deepEqual([r.stocks.length, r.loaded, r.fresh], [44, 4, 4]);
    assert.equal(lastBarOf(r, 'UA'), '2026-12-24');
    assert.equal(lastBarOf(r, 'N39'), '2026-12-23', 'van con nen cu');
  }
  const auth = await scan('2026-12-24', OLD, { prev: asPrev(await last()), lastBar: (t) => (isHnx(t) ? err('needs_reauth') : '2026-12-24') });
  assert.equal(auth.fatal.code, 'needs_reauth', 'loi dang nhap van dung ca luot');
  assert.equal(auth.aborted, true);
});

test('mot loi le ngay 24 roi HNX rong ngay 25: khong mat ma; luot bu cung phien hoi lai dung ma do', async () => {
  for (const bad of ['N07', 'HB']) {
    const d24 = await scan('2026-12-24', OLD, { prev: asPrev(await last()), lastBar: (t) => (t === bad ? err('timeout', true) : pause('2026-12-24')(t)) });
    assert.deepEqual([d24.loaded, d24.complete, d24.failed.length], [43, false, 1]);
    assert.equal(lastBarOf(d24, bad), '2026-12-23');
    const again = await scan('2026-12-24', OLD, { prev: asPrev(d24), lastBar: pause('2026-12-24') });
    full(again);
    assert.equal(again.calls.filter((t) => t === bad).length, 3);
    full(await scan('2026-12-25', GONE, { prev: asPrev(d24), lastBar: pause('2026-12-25') }));
  }
});

test('28/12 nen ve tre: fresh cho biet con thieu, luot bu lay duoc nen moi', async () => {
  let r = await last();
  assert.equal(r.fresh, 44);
  r = await scan('2026-12-28', MOVED, { prev: asPrev(r), lastBar: pause('2026-12-28') });
  full(r);
  assert.equal(r.fresh, 4);
  const again = await scan('2026-12-28', MOVED, { prev: asPrev(r) });
  full(again);
  assert.equal(again.fresh, 44);
  assert.ok(again.calls.every(isHnx));
});

test('het gio giua chung: ma vang chua kip hoi thi khong tinh la da tai', async () => {
  const r = await scan('2026-12-24', GONE, { prev: asPrev(await last()), deadlineMs: 1 });
  assert.equal(r.aborted, true);
  assert.equal(r.loaded, 0);
  assert.equal(r.stocks.length, 44);
});

test('lan dau (khong co goi truoc) ma mot san loi: van la quet thieu', async () => {
  const r = await scan('2026-12-24', GONE);
  assert.equal(r.stocks.length, 4);
  assert.equal(r.complete, false);
  assert.deepEqual(r.snapshotErrors, [{ ex: 'HNX', code: 'empty' }]);
});
