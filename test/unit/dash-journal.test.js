// Signal journal, reading side: what the tickers of a session did afterwards (adjusted candles of the open package).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  HORIZONS, enoughSessions, sessionList, sessionView, journalStats, settleJournal, newSince, filterText, essence,
} from '../../src/dash/journal.js';

const DAYS = Array.from({ length: 30 }, (_, i) => new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10));
// A series over DAYS (or some of them) from close(i).
const ser = (fn, keep = () => true) => {
  const idx = DAYS.map((_, i) => i).filter(keep);
  return { date: idx.map((i) => DAYS[i]), close: idx.map(fn) };
};
const near = (a, b, msg) => assert.ok(typeof a === 'number' && Math.abs(a - b) < 1e-9, `${msg ?? ''} ${a} != ${b}`);
const flat = (v) => () => v;
const step = (at, from, to) => (i) => (i < at ? from : to); // jumps from `from` to `to` at bar `at`

const ds = (stocks, { index = ser(flat(1000)), closed = true } = {}) => ({
  session: { date: DAYS.at(-1), closed }, market: { vnindex: index },
  stocks: Object.entries(stocks).map(([t, d]) => ({ t, d })),
});
const SET = (name, group = 'g') => ({ id: name, name, group, base: {}, conditions: [] });
const day = (i, hits, o = {}) => ({
  s: DAYS[i], at: 1, n: [4, 5], vni: 1000, hits: Object.fromEntries(Object.entries(hits).map(([k, t]) => [k, { t, x: 0 }])),
  groups: { g: 'AAA BBB CCC' }, px: { AAA: 1, BBB: 1, CCC: 1 }, ...o,
});
const J = (days, sets = { k1: SET('Bộ một') }) => ({ v: 1, sets, days });

test('sau n phiên: mã lọt so với nhóm đối chứng cùng phiên và VN-Index, tính bằng nến của gói chứ không bằng px', () => {
  // From session 2 to session 7: AAA +10%, BBB +2%, CCC 0%, index +1%.
  const data = ds({ AAA: ser(step(5, 100, 110)), BBB: ser(step(5, 50, 51)), CCC: ser(flat(20)) }, { index: ser(step(5, 1000, 1010)) });
  const s = journalStats(J([day(2, { k1: 'AAA' })]), data, 5);
  assert.equal(s.sessions, 1);
  const [r] = s.rows;
  assert.deepEqual([r.name, r.picks, r.tickers, r.sessions], ['Bộ một', 1, 1, 1]);
  near(r.mean, 10); near(r.vsGroup, 10 - 4); near(r.vsIndex, 9);
});

test('trung bình theo lượt; mỗi lượt trừ nhóm đối chứng của chính phiên đó; đếm lượt, mã và phiên riêng', () => {
  // AAA: 100 up to bar 6, 110 from bar 7. Sessions 2 and 3 both see the jump (overlap), session 10 does not.
  const data = ds({ AAA: ser(step(7, 100, 110)), BBB: ser(step(12, 100, 130)), CCC: ser(flat(20)) });
  const s = journalStats(J([day(2, { k1: 'AAA' }), day(3, { k1: 'AAA' }), day(10, { k1: 'AAA BBB' })]), data, 5);
  const [r] = s.rows;
  assert.deepEqual([r.picks, r.tickers, r.sessions, s.sessions], [4, 2, 3, 3]);
  near(r.mean, (10 + 10 + 0 + 30) / 4);
  near(r.vsGroup, (10 - 10 / 3 + 10 - 10 / 3 + (0 - 10) + (30 - 10)) / 4);
  assert.deepEqual([r.won, r.judged], [3, 3]);
});

test('chưa tới đủ n phiên thì chưa tính, không lấy tạm giá mới nhất', () => {
  const data = ds({ AAA: ser(step(20, 100, 200)), BBB: ser(flat(1)), CCC: ser(flat(1)) });
  const j = J([day(24, { k1: 'AAA' }), day(25, { k1: 'AAA' })]);
  assert.equal(journalStats(j, data, 5).sessions, 1); // 24 + 5 = 29, the last bar
  const s = journalStats(j, data, 10);
  assert.equal(s.sessions, 0);
  assert.deepEqual([s.rows[0].picks, s.rows[0].mean, s.rows[0].median, s.rows[0].vsGroup, s.rows[0].vsIndex], [0, null, null, null, null]);
});

test('trung vị (median) tách biệt với trung bình khi có mã tăng mạnh kéo lệch', () => {
  // 3 picks: AAA +2%, BBB +4%, CCC +90% -> mean = 32%, median = 4%.
  const data = ds({ AAA: ser(step(5, 100, 102)), BBB: ser(step(5, 100, 104)), CCC: ser(step(5, 100, 190)), DDD: ser(step(5, 100, 106)) });
  const odd = journalStats(J([day(2, { k1: 'AAA BBB CCC' })]), data, 5).rows[0];
  near(odd.mean, 32);
  near(odd.median, 4);
  // 4 picks: 2, 4, 6, 90 -> median = (4 + 6) / 2 = 5.
  const even = journalStats(J([day(2, { k1: 'AAA BBB CCC DDD' })]), data, 5).rows[0];
  near(even.median, 5);
});

test('phiên cuối của gói chưa đóng cửa: không tính kết quả tới phiên đó', () => {
  const stocks = { AAA: ser(flat(1)), BBB: ser(flat(1)), CCC: ser(flat(1)) };
  const j = J([day(24, { k1: 'AAA' })]);
  assert.equal(journalStats(j, ds(stocks, { closed: false }), 5).sessions, 0);
  assert.equal(journalStats(j, ds(stocks), 5).sessions, 1);
});

test('đếm phiên theo lịch VN-Index: mã nghỉ vài phiên vẫn cùng khoảng; mã không có nến mới trong khoảng thì không đoán 0%', () => {
  const data = ds({
    AAA: ser(step(6, 100, 120), (i) => i !== 7), // no candle on bar 7 itself: bar 6 is used
    BBB: ser(flat(50), (i) => i <= 2), // halted after the session
    CCC: ser(flat(20)),
  });
  const s = journalStats(J([day(2, { k1: 'AAA BBB' })]), data, 5);
  const [r] = s.rows;
  assert.deepEqual([r.picks, r.unknown], [1, 1]);
  near(r.mean, 20);
  near(r.vsGroup, 20 - (20 + 0) / 2); // BBB is unknown in the control group too
});

test('mã không còn trong gói: đếm riêng (mã lọt và mã nhóm đối chứng), không tính vào trung bình', () => {
  const data = ds({ AAA: ser(step(5, 100, 110)), CCC: ser(flat(20)) });
  const j = J([day(2, { k1: 'AAA ZZZ' }, { groups: { g: 'AAA BBB CCC ZZZ' } }), day(3, { k1: 'ZZZ' }, { groups: { g: 'AAA ZZZ' } })]);
  const s = journalStats(j, data, 5);
  assert.deepEqual([s.gone, s.goneGroup], [1, 1]);
  assert.equal(s.rows[0].picks, 1);
  near(s.rows[0].mean, 10);
});

test('phiên cũ hơn nến của gói hoặc ngoài lịch VN-Index: đếm riêng, không sập', () => {
  const data = ds({ AAA: ser(flat(1)) });
  const j = J([{ ...day(0, { k1: 'AAA' }), s: '2024-01-02' }, day(3, { k1: 'AAA' })]);
  const s = journalStats(j, data, 5);
  assert.deepEqual([s.days, s.sessions, s.tooOld], [2, 1, 1]);
  assert.equal(journalStats(j, ds({ AAA: ser(flat(1)) }, { index: null }), 5).sessions, 0);
  assert.equal(journalStats(j, null, 5).sessions, 0);
});

test('thứ tự bộ lọc theo phiên mới nhất; bộ đã đổi điều kiện thành dòng "bản cũ"', () => {
  const sets = { old: SET('Bộ một'), k1: SET('Bộ một'), k2: SET('Bộ hai') };
  const j = J([day(2, { old: 'AAA', k2: 'BBB' }), day(3, { k2: 'AAA', k1: 'AAA' })], sets);
  const s = journalStats(j, ds({ AAA: ser(flat(1)), BBB: ser(flat(1)), CCC: ser(flat(1)) }), 5);
  assert.deepEqual(s.rows.map((r) => [r.key, r.old]), [['k2', false], ['k1', false], ['old', true]]);
});

test('xem một phiên: % từ phiên đó đến giá mới nhất, mã mất khỏi gói là null + gone, bộ không có mã vẫn có mặt', () => {
  const sets = { k1: SET('Bộ một'), k2: SET('Bộ hai') };
  const data = ds({ AAA: ser(step(25, 100, 105)), BBB: ser(step(25, 100, 90)), CCC: ser(flat(20)) }, { index: ser(step(25, 1000, 1020)) });
  const j = J([day(4, { k1: 'AAA BBB ZZZ', k2: '' }, { pe: { v: 13.24, n: 380 } }), day(29, { k1: 'AAA' })], sets);
  assert.deepEqual(sessionList(j), [DAYS[29], DAYS[4]]); // newest first
  const v = sessionView(j, data, DAYS[4]);
  assert.deepEqual([v.vni, v.pe, v.loaded, v.universe], [1000, { v: 13.24, n: 380 }, 4, 5]);
  near(v.index, 2);
  const [a, b] = v.sets;
  assert.deepEqual(a.picks.map((p) => [p.t, p.gone]), [['AAA', false], ['BBB', false], ['ZZZ', true]]);
  near(a.picks[0].change, 5); near(a.picks[1].change, -10); assert.equal(a.picks[2].change, null);
  near(a.mean, -2.5); near(a.group, -5 / 3);
  assert.deepEqual([b.name, b.picks, b.mean], ['Bộ hai', [], null]);

  const newest = sessionView(j, data, DAYS[29]); // nothing has happened since
  assert.deepEqual([newest.pe, newest.index, newest.sets[0].picks[0].change, newest.sets[0].mean], [null, null, null, null]);
  assert.equal(sessionView(j, data, '2020-01-01'), null);
});

test('phiên ghi hỏng thì bỏ qua, không làm hỏng cả bảng', () => {
  const data = ds({ AAA: ser(flat(1)), BBB: ser(flat(1)), CCC: ser(flat(1)) });
  const j = J([null, { s: 5 }, { s: DAYS[1] }, { ...day(2, {}), hits: { k1: null, la: { t: 'AAA', x: 0 } } }, { ...day(3, { k1: 'AAA' }), groups: null, n: null, pe: { v: 'x' } }]);
  assert.deepEqual(sessionList(j), [DAYS[3], DAYS[2]]);
  const s = journalStats(j, data, 5);
  assert.deepEqual([s.rows.length, s.rows[0].picks, s.rows[0].vsGroup], [1, 1, null]);
  const v = sessionView(j, data, DAYS[3]);
  assert.deepEqual([v.loaded, v.universe, v.pe], [null, null, null]);
  assert.deepEqual(sessionList(null), []);
});

test('hơn nhóm chung theo phiên: một phiên nhiều mã không lấn các phiên khác; phiên không so được thì không đếm', () => {
  const data = ds({ AAA: ser(step(5, 100, 110)), BBB: ser(flat(20)), CCC: ser(flat(20)) });
  const [r] = journalStats(J([day(2, { k1: 'AAA' }), day(3, { k1: 'BBB CCC' }), day(4, { k1: 'AAA' }, { groups: {} })]), data, 5).rows;
  assert.deepEqual([r.sessions, r.won, r.judged], [3, 1, 2]);
});

test('mốc và ngưỡng nói rõ là còn ít', () => {
  assert.deepEqual(HORIZONS, [5, 10, 20]);
  assert.deepEqual(HORIZONS.map(enoughSessions), [40, 80, 160]); // 8 stretches that do not overlap
});

test('bộ lọc thêm vào giữa chừng: đếm phiên riêng, không phải bộ cũ, không làm đổi phiên trước hay bộ khác', () => {
  const data = ds({ AAA: ser(step(12, 100, 110)), BBB: ser(flat(50)), CCC: ser(flat(20)) });
  const sets = { k1: SET('Bộ một'), k2: SET('Bộ mới') };
  const early = [day(2, { k1: 'BBB' }), day(3, { k1: 'BBB' })];
  const j = J([...early, day(10, { k1: 'BBB', k2: 'AAA' })], sets);
  const s = journalStats(j, data, 5);
  const row = (name) => s.rows.find((r) => r.name === name);
  assert.deepEqual([row('Bộ mới').old, row('Bộ mới').sessions, row('Bộ mới').picks], [false, 1, 1]);
  near(row('Bộ mới').mean, 10);
  assert.deepEqual([row('Bộ một').old, row('Bộ một').sessions, s.sessions], [false, 3, 3]);
  assert.deepEqual(sessionView(j, data, DAYS[2]).sets.map((x) => x.name), ['Bộ một']);
  assert.deepEqual(sessionView(j, data, DAYS[10]).sets.map((x) => x.name).sort(), ['Bộ một', 'Bộ mới'].sort());
});

// --- Outcomes stored in the journal: a session stays measurable after its candles have left the package. ---
const cut = (d, from) => ({ date: d.date.slice(from), close: d.close.slice(from) }); // the package a long time later
const BIG = { AAA: ser(step(5, 100, 110)), BBB: ser(step(5, 50, 51)), CCC: ser(flat(20)) };
const IDX = ser(step(5, 1000, 1010));
const later = (keep = Object.keys(BIG), from = 10) => ds(Object.fromEntries(keep.map((t) => [t, cut(BIG[t], from)])), { index: cut(IDX, from) });

test('kết quả lưu trong nhật ký: phiên cũ hơn nến của gói vẫn đo được y như lúc còn nến', () => {
  const j = J([day(2, { k1: 'AAA' })]);
  const kept = settleJournal(j, ds(BIG, { index: IDX }));
  assert.deepEqual(kept.days[0].out[5], { v: 1, g: { g: [4, 3] }, t: { AAA: 10 } });
  assert.deepEqual(Object.keys(kept.days[0].out), ['5', '10', '20']);
  assert.equal(j.days[0].out, undefined); // input untouched
  const s = journalStats(JSON.parse(JSON.stringify(kept)), later(), 5);
  assert.deepEqual([s.sessions, s.tooOld, s.rows[0].picks, s.rows[0].sessions], [1, 0, 1, 1]);
  near(s.rows[0].mean, 10); near(s.rows[0].vsGroup, 6); near(s.rows[0].vsIndex, 9);
  assert.equal(journalStats(j, later(), 5).tooOld, 1); // a journal without stored outcomes still opens and says so
});

test('lưu kết quả: chỉ mốc đã đủ phiên, phiên cuối chưa đóng thì chờ; không có gì mới thì trả đúng nhật ký cũ', () => {
  const j = J([day(24, { k1: 'AAA' }), day(27, { k1: 'AAA' })]);
  assert.equal(settleJournal(j, ds(BIG, { index: IDX, closed: false })), j);
  const one = settleJournal(j, ds(BIG, { index: IDX }));
  assert.deepEqual([Object.keys(one.days[0].out), one.days[1].out], [['5'], undefined]);
  assert.equal(settleJournal(one, ds(BIG, { index: IDX })), one);
  assert.equal(settleJournal(one, later()), one); // out of reach: the stored values stay
  assert.equal(settleJournal(one, ds(BIG, { index: null })), one);
  assert.deepEqual(settleJournal(null, ds(BIG)), null);
});

test('lưu kết quả: giá điều chỉnh lại thì cập nhật; mã rời gói hoặc nhóm đo được ít mã hơn thì giữ số cũ', () => {
  const first = settleJournal(J([day(2, { k1: 'AAA BBB' })]), ds(BIG, { index: IDX }));
  const again = settleJournal(first, ds({ AAA: ser(step(5, 100, 120)), CCC: BIG.CCC }, { index: ser(step(5, 1000, 1020)) }));
  assert.deepEqual(again.days[0].out[5], { v: 2, g: { g: [4, 3] }, t: { AAA: 20, BBB: 2 } });
});

test('mã đã rời gói nhưng có kết quả lưu thì vẫn tính (không bỏ mã huỷ niêm yết ra khỏi trung bình)', () => {
  const kept = settleJournal(J([day(2, { k1: 'AAA BBB' })]), ds(BIG, { index: IDX }));
  const s = journalStats(kept, ds({ AAA: BIG.AAA, CCC: BIG.CCC }, { index: IDX }), 5);
  assert.deepEqual([s.gone, s.goneGroup, s.rows[0].picks], [0, 0, 2]);
  near(s.rows[0].mean, 6); near(s.rows[0].vsGroup, 2);
  assert.equal(s.rows[0].beat, 0.5); // AAA +10% beats the group's +4%, BBB +2% does not
});

test('phiên ghi hỏng hoặc kết quả lưu hỏng: không sập, không đếm', () => {
  const bad = J([null, { s: DAYS[1] }, { ...day(2, { k1: 'AAA' }), groups: null, out: { 5: 'x', 10: { t: null } } }]);
  const s = settleJournal(bad, ds(BIG, { index: IDX }));
  assert.deepEqual([s.days[0], s.days[1]], [null, { s: DAYS[1] }]);
  assert.deepEqual(s.days[2].out[5], { v: 1, g: {}, t: { AAA: 10 } });
  assert.deepEqual([journalStats(bad, later(), 5).sessions, journalStats(bad, later(), 5).tooOld], [0, 1]);
});

test('xem phiên cũ hơn nến của gói: hiện kết quả mốc xa nhất đã lưu', () => {
  const kept = settleJournal(J([day(2, { k1: 'AAA' })]), ds(BIG, { index: IDX }));
  const v = sessionView(kept, later(), DAYS[2]);
  assert.deepEqual([v.after, v.index, v.sets[0].picks[0].change, v.sets[0].mean, v.sets[0].group], [20, 1, 10, 10, 4]);
  assert.equal(sessionView(kept, ds(BIG, { index: IDX }), DAYS[2]).after, null);
  const none = sessionView(J([day(2, { k1: 'AAA' })]), later(), DAYS[2]);
  assert.deepEqual([none.after, none.index, none.sets[0].picks[0].change], [null, null, null]);
});

// --- "Mới lọt": matches now, did not in the session recorded before. ---
const freshOf = (days) => Object.fromEntries(sessionView(J(days), ds(BIG, { index: IDX }), days[0].s).sets[0].picks.map((p) => [p.t, p.fresh]));

test('mới lọt: chưa có ở phiên trước; rời ra rồi lọt lại vẫn là mới; đang lọt sẵn thì không', () => {
  assert.deepEqual(freshOf([day(4, { k1: 'AAA BBB' }), day(3, { k1: 'BBB' }), day(2, { k1: 'AAA BBB' })]), { AAA: true, BBB: false });
});

test('mới lọt: không biết thì là null - phiên đầu, bộ chưa được ghi, mã không có nến ở phiên trước', () => {
  assert.deepEqual(freshOf([day(4, { k1: 'AAA' })]), { AAA: null });
  assert.deepEqual(freshOf([day(4, { k1: 'AAA' }), day(3, { k2: 'BBB' })]), { AAA: null });
  assert.deepEqual(freshOf([day(4, { k1: 'AAA BBB' }), day(3, { k1: '' }, { px: { BBB: 1 } })]), { AAA: null, BBB: true });
  assert.deepEqual(freshOf([day(4, { k1: 'AAA' }), day(3, { k1: '' }, { px: undefined })]), { AAA: null });
});

test('chỉ mới lọt: mã nằm lì trong bộ lọc chỉ tính lượt đầu, phiên đầu nhật ký không tính', () => {
  const j = J([day(2, { k1: 'BBB' }), day(3, { k1: 'AAA BBB' }), day(4, { k1: 'AAA BBB' })]);
  const data = ds(BIG, { index: IDX });
  assert.equal(journalStats(j, data, 5).rows[0].picks, 5);
  const [r] = journalStats(j, data, 5, { fresh: true }).rows;
  assert.deepEqual([r.picks, r.tickers, r.sessions], [1, 1, 1]);
  near(r.mean, 10); assert.equal(r.beat, 1);
  assert.equal(journalStats(J([day(2, { k1: 'AAA' })]), data, 5, { fresh: true }).rows[0].beat, null);
});

test('mới lọt ở tab Lọc: nhận bộ lọc theo nội dung, so với phiên đã ghi gần nhất trước ngày dữ liệu', () => {
  const filter = { base: { exchanges: ['HOSE'], minValueBn: 5 }, conditions: [{ id: 'c1', on: true, type: 'ma' }] };
  const { base, conditions } = essence(filter);
  const j = J([day(3, { k1: 'BBB' }), day(4, { k1: 'AAA' })], { k1: { id: 'x', name: 'Bộ', group: 'g', base, conditions } });
  const n = newSince(j, filter, DAYS[4]);
  assert.deepEqual([n.s, n.test('AAA'), n.test('BBB'), n.test('ZZZ')], [DAYS[3], true, false, null]);
  assert.equal(newSince(j, filter, DAYS[5]).s, DAYS[4]);
  assert.equal(newSince(j, filter, DAYS[3]), null); // no earlier session
  // Name, ids and conditions switched off do not make it another filter; a changed scope does.
  const same = { base: filter.base, conditions: [{ id: 'z', on: true, type: 'ma' }, { id: 'y', on: false, type: 'ma' }] };
  assert.equal(filterText(same), filterText(filter));
  assert.equal(newSince(j, same, DAYS[4]).s, DAYS[3]);
  assert.equal(newSince(j, { ...filter, base: { ...filter.base, minValueBn: 6 } }, DAYS[4]), null);
  assert.equal(newSince(null, filter, DAYS[4]), null);
});

test('giao diện nhật ký: mã rời gói có kết quả lưu vẫn hiện %, bảng thống kê hiện trung vị và bọc 2 khối jr-session/jr-stats', async () => {
  const { mountJournal } = await import('../../src/ui/journal-ui.js');
  class N {
    constructor(tag = '') { this.tag = tag; this.kids = []; this.attrs = {}; this.on = {}; this.className = ''; this.value = ''; this.dataset = {}; }
    append(...k) { this.kids.push(...k); }
    replaceChildren(...k) { this.kids = [...k]; }
    setAttribute(k, v) { this.attrs[k] = String(v); if (k === 'class') this.className = String(v); }
    getAttribute(k) { return this.attrs[k] ?? null; }
    addEventListener(k, f) { this.on[k] = f; }
    contains() { return false; }
    querySelector() { return null; }
    get children() { return this.kids; }
    get textContent() { return this.kids.map((k) => k.textContent).join(''); }
    set textContent(t) { this.kids = [new T(t)]; }
    all(f, out = []) { if (f(this)) out.push(this); for (const k of this.kids) if (k.all) k.all(f, out); return out; }
  }
  class T extends N { constructor(t) { super('#text'); this.t = String(t); } get textContent() { return this.t; } set textContent(t) { this.t = t; } }
  globalThis.Node = N;
  globalThis.document = { activeElement: null, createElement: (t) => new N(t), createTextNode: (t) => new T(t) };
  try {
    // Session 2 is older than `later()` candles; AAA has stored change (+10%), ZZZ has none.
    const j = settleJournal(J([day(2, { k1: 'AAA BBB ZZZ' })]), ds(BIG, { index: IDX }));
    const data = later(['BBB', 'CCC']); // AAA and ZZZ are gone from package
    const box = new N('details');
    box.open = true;
    const body = new N('div');
    const api = mountJournal({
      box, body,
      load: async () => ({ status: 'ok', journal: j }),
      ctx: { dataset: () => data, openTicker: () => {} },
    });
    api.refresh();
    await new Promise((r) => setTimeout(r, 0));

    const chips = body.all((n) => n.tag === 'span' && n.className === 'chip').map((n) => n.textContent);
    assert.ok(chips.some((c) => c.includes('AAA') && c.includes('+10,0%') && !c.includes('không còn dữ liệu')), `AAA gone with change: ${chips}`);
    assert.ok(chips.some((c) => c === 'ZZZ: không còn dữ liệu'), `ZZZ gone without change: ${chips}`);
    assert.match(body.textContent, /Trung vị:\s*\+6,0%/);
    assert.deepEqual(body.all((n) => n.tag === 'section').map((n) => n.className), ['jr-sec jr-session', 'jr-sec jr-stats']);
  } finally {
    delete globalThis.document;
    delete globalThis.Node;
  }
});

test('giao diện nhật ký: phiên mới nhất trong nhật ký cũ hơn dữ liệu giá hiện có thì không báo chưa có giá về sau', async () => {
  const { mountJournal } = await import('../../src/ui/journal-ui.js');
  class N {
    constructor(tag = '') { this.tag = tag; this.kids = []; this.attrs = {}; this.on = {}; this.className = ''; this.value = ''; this.dataset = {}; }
    append(...k) { this.kids.push(...k); }
    replaceChildren(...k) { this.kids = [...k]; }
    setAttribute(k, v) { this.attrs[k] = String(v); if (k === 'class') this.className = String(v); }
    getAttribute(k) { return this.attrs[k] ?? null; }
    addEventListener(k, f) { this.on[k] = f; }
    contains() { return false; }
    querySelector() { return null; }
    get children() { return this.kids; }
    get textContent() { return this.kids.map((k) => k.textContent).join(''); }
    set textContent(t) { this.kids = [new T(t)]; }
  }
  class T extends N { constructor(t) { super('#text'); this.t = String(t); } get textContent() { return this.t; } set textContent(t) { this.t = t; } }
  globalThis.Node = N;
  globalThis.document = { activeElement: null, createElement: (t) => new N(t), createTextNode: (t) => new T(t) };
  try {
    const j = J([day(2, { k1: 'AAA' })]);
    const data = ds(BIG, { index: IDX }); // dataset has bars up to index 29, much newer than day 2
    const box = new N('details');
    box.open = true;
    const body = new N('div');
    const api = mountJournal({
      box, body,
      load: async () => ({ status: 'ok', journal: j }),
      ctx: { dataset: () => data, openTicker: () => {} },
    });
    api.refresh();
    await new Promise((r) => setTimeout(r, 0));
    assert.ok(!body.textContent.includes('chưa có giá về sau để so'), `should not contradict index change: ${body.textContent}`);
    assert.ok(body.textContent.includes('% là thay đổi giá từ phiên này đến giá mới nhất.'));
  } finally {
    delete globalThis.document;
    delete globalThis.Node;
  }
});

