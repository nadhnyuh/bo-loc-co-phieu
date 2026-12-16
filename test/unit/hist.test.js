import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HIST_MAX, mergeHist, fetchHistAll, fetchHistPaged } from '../../scanner/hist.mjs';

const NOW = Date.parse('2026-12-16T09:00:00Z');
const iso = (ms) => new Date(ms).toISOString().slice(0, 10);
const dayMs = (s) => Date.parse(`${s}T00:00:00Z`);
// n nen lien tiep (moi ngay lich) ket thuc o `end`.
const series = (end, n, px = 10) => {
  const s = { date: [], open: [], high: [], low: [], close: [], volume: [] };
  for (let i = n - 1; i >= 0; i--) {
    s.date.push(iso(dayMs(end) - i * 86400000));
    s.open.push(px); s.high.push(px); s.low.push(px); s.close.push(px); s.volume.push(1);
  }
  return s;
};
const hist = (end, n) => ({ t: 'AAA', ex: 'HOSE', d: series(end, n), rs: Array.from({ length: n }, (_, i) => i) });

test('mergeHist: 750 nen cu + 1 nen moi -> 750, nen cu nhat bi bo', () => {
  const old = hist('2026-12-15', 750);
  const oldest = old.d.date[0];
  const m = mergeHist(old, { t: 'AAA', d: series('2026-12-16', 1, 20), avgrs: 77 });
  assert.equal(m.d.date.length, 750);
  assert.equal(m.rs.length, 750);
  assert.ok(!m.d.date.includes(oldest));
  assert.equal(m.d.date.at(-1), '2026-12-16');
  assert.equal(m.d.close.at(-1), 20);
  assert.equal(m.rs.at(-1), 77);
  assert.equal(m.ex, 'HOSE'); // ex lay tu old khi today khong co
  assert.equal(HIST_MAX, 750);
});

test('mergeHist: trung ngay -> nen va rs moi thang; ngay khac giu nguyen', () => {
  const old = hist('2026-12-15', 5);
  const m = mergeHist(old, { t: 'AAA', ex: 'HNX', d: series('2026-12-15', 1, 99), avgrs: null }, 10);
  assert.equal(m.d.date.length, 5);
  assert.equal(m.d.close.at(-1), 99);
  assert.equal(m.rs.at(-1), null);
  assert.equal(m.rs[3], 3);
  assert.equal(m.ex, 'HNX');
  assert.deepEqual(m.d.date, [...m.d.date].sort());
});

test('mergeHist: max nho cat con nen moi nhat; old rong', () => {
  const m = mergeHist(null, { t: 'ZZZ', ex: 'HOSE', d: series('2026-12-16', 5), avgrs: 1 }, 3);
  assert.equal(m.d.date.length, 3);
  assert.deepEqual(m.rs, [null, null, 1]);
});

// Fake candles: du lieu goc la chuoi lien tiep ngay lich; tra `count` nen cuoi voi ngay <= `to`.
function fakeClient(total, log = []) {
  const all = series('2026-12-16', total);
  return {
    async candles(t, res, to, count, type) {
      log.push({ t, res, to, count, type });
      const last = all.date.filter((d) => d <= to).length;
      if (last === 0) throw Object.assign(new Error('x'), { code: 'empty' });
      const from = Math.max(0, last - count);
      return Object.fromEntries(Object.keys(all).map((k) => [k, all[k].slice(from, last)]));
    },
  };
}

test('fetchHistAll: 3 trang 250 -> 750 nen duy nhat, tang dan; ghi nhan maxBars', async () => {
  const log = [];
  const r = await fetchHistAll({ client: fakeClient(900, log), tickers: ['AAA'], nowMs: NOW });
  const s = r.get('AAA');
  assert.equal(s.date.length, 750);
  assert.equal(new Set(s.date).size, 750);
  assert.deepEqual(s.date, [...s.date].sort());
  assert.equal(s.date.at(-1), '2026-12-16');
  assert.equal(log.length, 3);
  assert.equal(log[0].to, '2026-12-16');
  assert.equal(log[1].to, iso(dayMs(log[0].to) - 250 * 86400000)); // ngay truoc nen som nhat cua trang 1
  assert.ok(log.every((c) => c.count === 250 && c.res === 'D'));
  assert.equal(r.maxBars, 750);
  assert.deepEqual(r.failed, []);
});

test('fetchHistAll: 250 roi 120 -> dung sau 2 lan goi', async () => {
  const log = [];
  const r = await fetchHistAll({ client: fakeClient(370, log), tickers: ['AAA'], nowMs: NOW });
  assert.equal(log.length, 2);
  assert.equal(r.get('AAA').date.length, 370);
  assert.equal(r.maxBars, 370);
});

test('fetchHistAll: trang 250 roi empty -> giu trang dau; empty o trang dau -> failed', async () => {
  const r = await fetchHistAll({ client: fakeClient(250), tickers: ['AAA'], nowMs: NOW });
  assert.equal(r.get('AAA').date.length, 250);
  const none = await fetchHistAll({ client: fakeClient(0), tickers: ['BBB'], nowMs: NOW });
  assert.deepEqual(none.failed, [{ t: 'BBB', code: 'empty' }]);
  assert.equal(none.has('BBB'), false);
});

test('fetchHistAll: trung ngay giua cac trang -> trang moi hon thang', async () => {
  const newer = series('2026-12-16', 250, 2);
  const older = series(newer.date[0], 250, 1); // nen cuoi trung ngay som nhat cua trang moi
  let n = 0;
  const client = { candles: async () => (n++ === 0 ? newer : n === 2 ? older : series('2025-01-01', 10)) };
  const r = await fetchHistAll({ client, tickers: ['AAA'], nowMs: NOW });
  const s = r.get('AAA');
  assert.equal(s.close[s.date.indexOf(newer.date[0])], 2);
  assert.equal(new Set(s.date).size, s.date.length);
});

test('fetchHistAll: qua han -> khong goi, skipped', async () => {
  const log = [];
  const r = await fetchHistAll({ client: fakeClient(300, log), tickers: ['AAA', 'BBB'], nowMs: NOW, deadlineMs: 1, clock: () => 5 });
  assert.equal(log.length, 0);
  assert.deepEqual(r.skipped, ['AAA', 'BBB']);
  assert.equal(r.aborted, true);
});

test('fetchHistPaged: type duoc chuyen cho client.candles (mac dinh stock)', async () => {
  const types = [];
  const client = { candles: async (t, res, to, n, type) => { types.push(type); return series('2026-12-15', 10); } };
  await fetchHistPaged(client, 'VNINDEX', '2026-12-16', HIST_MAX, 'index');
  await fetchHistPaged(client, 'AAA', '2026-12-16');
  assert.deepEqual(types, ['index', 'stock']);
});

// Chuoi n nen ket thuc o `end`, close(i) tinh theo chi so ngay (0 = cu nhat), volume 1000.
const seriesF = (end, n, f) => {
  const s = series(end, n);
  for (let i = 0; i < n; i++) { const p = f(i); s.open[i] = p; s.high[i] = p; s.low[i] = p; s.close[i] = p; s.volume[i] = 1000; }
  return s;
};

test('mergeHist: chia co tuc 20% -> nen cu chi-co-o-ban-cu duoc doi ve co so moi, lien tuc', () => {
  // cu: 100 nen gia 1200 (co so cu); moi: 30 nen cuoi gia 1000 (da dieu chinh = cu / 1.2)
  const old = { t: 'AAA', ex: 'HOSE', d: seriesF('2026-12-15', 100, () => 1200), rs: Array(100).fill(1) };
  const m = mergeHist(old, { t: 'AAA', d: seriesF('2026-12-16', 31, () => 1000) });
  assert.equal(m.d.date.length, 101);
  assert.ok(m.d.close.every((c) => c === 1000), 'khong con buoc nhay gia');
  assert.equal(m.d.volume[0], 1200); // volume chia ti so (1000 / (1000/1200))
  assert.equal(m.d.open[0], 1000);
});

test('mergeHist: chenh lech nho o nen cuoi (gia tam) khong kich hoat doi gia', () => {
  const old = { t: 'AAA', d: seriesF('2026-12-15', 60, () => 1000), rs: Array(60).fill(null) };
  old.d.close[59] = 1100; old.d.close[58] = 1100; // 2 nen cu gan nhat khac (bi bo qua)
  const m = mergeHist(old, { t: 'AAA', d: seriesF('2026-12-16', 31, () => 1000) });
  assert.ok(m.d.close.slice(0, 29).every((c) => c === 1000));
  // chenh nho (<0.5%) tren cac ngay trung cung khong kich hoat
  const old2 = { t: 'AAA', d: seriesF('2026-12-15', 60, () => 1000), rs: Array(60).fill(null) };
  const m2 = mergeHist(old2, { t: 'AAA', d: seriesF('2026-12-16', 31, () => 1003) });
  assert.ok(m2.d.close.slice(0, 29).every((c) => c === 1000));
});

test('mergeHist: it hon 5 ngay trung -> khong doi gia', () => {
  const old = { t: 'AAA', d: seriesF('2026-12-15', 10, () => 1200), rs: Array(10).fill(null) };
  // moi chi phu 6 nen cuoi cua cu + 1 nen moi: trung = 6 ngay, tru 2 ngay cu gan nhat = 4 < 5
  const m = mergeHist(old, { t: 'AAA', d: seriesF('2026-12-16', 7, () => 1000) });
  assert.deepEqual(m.d.close.slice(0, 4), [1200, 1200, 1200, 1200]);
});
