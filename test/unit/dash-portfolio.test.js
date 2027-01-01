// Danh muc: lai/lo sau phi, ti trong, ban tung phan, thong ke lenh, doc so kieu Viet Nam. So trong test tinh tay.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  valuePosition, summarize, sellPosition, tradeResult, tradeStats, parseVnNumber, parseFeePct, formatVnInput,
  looksLikeThousands, readPositionForm, readSellForm, isDay, addBuy, editPosition, mergeLots, removeBuy, MAX_BUYS,
  applyDividend, pendingDividends, skipDividends, dividendLevel, readDividendForm, MAX_DIVS, settleDay, pendingLots, restorePosition, restoreTrade, restoreBuy, tradesIn,
} from '../../src/dash/portfolio.js';
import { mount } from '../../src/ui/dash-portfolio.js';

const freeze = (x) => { if (x && typeof x === 'object') { Object.values(x).forEach(freeze); Object.freeze(x); } return x; };
const near = (a, b, eps = 1e-6) => assert.ok(typeof a === 'number' && Math.abs(a - b) < eps, `${a} != ${b}`);
const S = '2026-12-22';
const pos = (o = {}) => ({ id: 'a', t: 'FPT', qty: 1000, cost: 50000, date: '2026-12-01', stop: null, target: null, note: '', ...o });
const quote = (o = {}) => ({ t: 'FPT', price: 55000, chg: 1000, chgPct: 1.85, ind: 'Công nghệ', date: S, stale: false, ...o });
const trade = (o = {}) => ({ id: 'x', t: 'FPT', qty: 100, cost: 10000, sell: 11000, date: '2026-11-01', sellDate: '2026-12-01', feePct: 0, note: '', ...o });
const code = (c) => (e) => e.code === c;

// ---- valuePosition ----
test('phi mua va phi ban khac nhau: lai tam tinh chi tinh phi mua, ban het tru them phi va thue', () => {
  const fees = freeze({ feePct: 0.03, sellPct: 0.13 });
  const v = valuePosition(pos({ stop: 49500 }), quote(), fees);
  near(v.costNet, 50015000); // 50.000.000 + 15.000
  near(v.gain, 4985000); // 55.000.000 - 50.015.000
  near(v.exitNet, 54928500); // 55.000.000 - 71.500
  near(v.pnl, 4913500);
  near(v.pnlAtStop, 49500000 * (1 - 0.0013) - 50015000);
  assert.deepEqual(valuePosition(pos(), quote(), { feePct: 0.5 }), valuePosition(pos(), quote(), 0.5));
  assert.equal(valuePosition(pos(), quote(), { feePct: 0.5, sellPct: NaN }).pnl, null);
  const s = summarize([pos()], new Map([['FPT', quote()]]), fees);
  near(s.gain, 4985000); near(s.gainPct, (4985000 / 50015000) * 100); near(s.pnl, 4913500);
});
test('lenh ban luu ca hai muc phi; lenh cu chi co mot muc van tinh nhu truoc', () => {
  const d0 = { v: 1, watch: [], positions: [pos()], trades: [], settings: { feePct: 0.03, sellPct: 0.13 } };
  for (const over of [{}, { feePct: 0.03, sellPct: 0.13 }]) {
    const t1 = sellPosition(d0, 'a', { qty: 100, price: 55000, date: S, ...over }).trades[0];
    assert.deepEqual([t1.feePct, t1.sellPct], [0.03, 0.13]);
    near(tradeResult(t1).pnl, 5500000 * 0.9987 - 5000000 * 1.0003);
  }
  const old = sellPosition(d0, 'a', { qty: 100, price: 55000, date: S, feePct: 0.5 }).trades[0];
  assert.equal('sellPct' in old, false);
  near(tradeResult(old).pnl, 5500000 * 0.995 - 5000000 * 1.005);
});
test('phi tinh ca hai chieu', () => {
  const v = valuePosition(freeze(pos({ stop: 49500, target: 60500 })), freeze(quote()), 0.5);
  near(v.costNet, 50250000); // 50.000.000 + 250.000
  near(v.exitNet, 54725000); // 55.000.000 - 275.000
  near(v.pnl, 4475000);
  near(v.pnlPct, 8.905472636815921); // 4.475 / 50.250
  assert.equal(v.value, 55000000);
  assert.equal(v.dayPnl, 1000000);
  assert.equal(v.dayBase, 54000000);
  near(v.toStopPct, 10); near(v.toTargetPct, 10);
  near(v.pnlAtStop, -997500); // 49.500.000 - 247.500 - 50.250.000
  assert.equal(v.stopHit, false); assert.equal(v.targetHit, false); assert.equal(v.missing, false);
});

test('cham cat lo, chot loi tinh ca khi bang muc; cat lo tren gia von (keo theo) ra lai', () => {
  assert.equal(valuePosition(pos({ stop: 55000 }), quote(), 0.5).stopHit, true);
  assert.equal(valuePosition(pos({ target: 55000 }), quote(), 0.5).targetHit, true);
  near(valuePosition(pos({ stop: 52000 }), quote(), 0.5).pnlAtStop, 1490000); // 52.000.000 - 260.000 - 50.250.000
});

test('khong co gia: moi so la null', () => {
  for (const q of [null, undefined, quote({ price: null })]) {
    const v = valuePosition(pos({ stop: 1, target: 2 }), q, 0.5);
    assert.equal(v.missing, true);
    for (const k of ['value', 'costNet', 'exitNet', 'pnl', 'pnlPct', 'dayPnl', 'toStopPct', 'toTargetPct', 'pnlAtStop']) assert.equal(v[k], null, k);
  }
});

test('trong phien: mua dung phien tinh tu gia von; gia cu, mua sau phien hoac thieu gia hom truoc thi null', () => {
  const v = valuePosition(pos({ date: S, cost: 54500 }), quote({ chg: 3000 }), 0.5);
  assert.equal(v.dayPnl, 500000); assert.equal(v.dayBase, 54500000); assert.equal(v.boughtInSession, true);
  assert.equal(valuePosition(pos(), quote({ stale: true, date: '2026-12-18' }), 0.5).dayPnl, null);
  assert.equal(valuePosition(pos({ date: '2026-12-23' }), quote(), 0.5).dayPnl, null);
  assert.equal(valuePosition(pos(), quote({ chg: null }), 0.5).dayPnl, null);
});

test('mua them: gia von binh quan, giu lich su mua; lai lo phien tach phan moi mua', () => {
  const p = addBuy(freeze(pos({ stop: 45000 })), freeze(pos({ qty: 500, cost: 54500, date: S })));
  assert.equal(p.qty, 1500); assert.equal(p.cost, 51500); assert.equal(p.date, '2026-12-01'); assert.equal(p.stop, 45000);
  const v = valuePosition(p, quote(), 0.5);
  assert.equal(v.boughtInSession, true);
  near(v.dayPnl, 1250000); // 1.000 x 1.000 + 500 x (55.000 - 54.500)
  near(v.dayBase, 81250000); // 1.000 x 54.000 + 500 x 54.500
  // mua sau phien co gia: phan do chua co lai lo phien
  near(valuePosition(addBuy(pos(), pos({ qty: 500, date: '2026-12-23' })), quote(), 0.5).dayPnl, 1000000);
  // thieu gia hom truoc: khong doan phan cu
  assert.equal(valuePosition(p, quote({ chg: null }), 0.5).dayPnl, null);
  // ban bot: coi nhu ban phan mua truoc
  near(valuePosition({ ...p, qty: 600 }, quote(), 0.5).dayPnl, 350000); // 100 x 1.000 + 500 x 500
  assert.equal(addBuy(pos({ qty: 1 , cost: 10000 }), pos({ qty: 2, cost: 10001 })).cost, 10000.67);
});

test('gop lo theo ma; sua so luong, gia von hay ngay thi bo lich su mua', () => {
  const all = mergeLots(freeze([pos({ id: 'b', date: '2026-12-10', stop: 48000 }), pos({ id: 'c', t: 'VCB' }), pos({ id: 'a', stop: 45000 })]));
  assert.deepEqual(all.map((p) => [p.id, p.t, p.qty, p.stop]), [['a', 'FPT', 2000, 48000], ['c', 'VCB', 1000, null]]);
  assert.equal(all[1].buys, undefined);
  assert.equal(editPosition(all[0], { stop: 1 }).buys.length, 2);
  assert.equal(editPosition(all[0], { cost: 49000 }).buys, undefined);
});

// ---- removeBuy ----
const lot = (date, qty, cost) => ({ date, qty, cost });
const bought = (...lines) => lines.map((l, i) => pos({ id: `p${i}`, ...l })).reduce(addBuy);

test('xoa mot lan mua: tinh lai so luong, gia von, ngay tu cac dong con lai', () => {
  const p = freeze(bought(lot('2026-12-01', 100, 10000), lot('2026-12-05', 200, 13000), lot('2026-12-10', 100, 10001)));
  const { position, estimated } = removeBuy(p, lot('2026-12-05', 200, 13000));
  assert.equal(estimated, false);
  assert.deepEqual([position.qty, position.cost, position.date, position.buys.length], [200, 10000.5, '2026-12-01', 2]);
  assert.equal(removeBuy(p, p.buys[0]).position.date, '2026-12-05');
  assert.equal(removeBuy(p, p.buys[0]).position.cost, 12000.33); // lam tron nhu addBuy
});

test('xoa con mot dong thi bo buys; hai dong giong het chi xoa mot; dong khong con thi tu choi', () => {
  const same = lot('2026-12-01', 100, 10000);
  const p = freeze(bought(same, same, lot('2026-12-05', 100, 13000)));
  const once = removeBuy(p, same).position;
  assert.deepEqual([once.qty, once.cost, once.buys.length], [200, 11500, 2]);
  const twice = removeBuy(once, lot('2026-12-05', 100, 13000)).position;
  assert.deepEqual([twice.qty, twice.cost, twice.date, 'buys' in twice], [100, 10000, '2026-12-01', false]);
  assert.throws(() => removeBuy(twice, same), code('gone')); // lo mot lan mua: dung nut xoa ma
  assert.throws(() => removeBuy(p, lot('2026-12-01', 100, 9999)), code('gone'));
});

test('da ban mot phan: so con = dang giu tru dong xoa; khong du thi tu choi', () => {
  const p = bought(lot('2026-12-01', 100, 10000), lot('2026-12-05', 300, 20000));
  const sold = freeze({ ...p, qty: 250 }); // ban 150 sau ca hai lan mua
  const { position, estimated } = removeBuy(sold, p.buys[0]);
  assert.deepEqual([position.qty, position.cost, position.date, estimated], [150, 20000, '2026-12-05', false]);
  assert.throws(() => removeBuy(sold, p.buys[1]), code('qty')); // 250 - 300
  assert.throws(() => removeBuy({ ...sold, qty: 300 }, p.buys[1]), code('qty')); // con dung 0
});

test('ban xen giua cac lan mua: binh quan cac dong con lai, bao la uoc tinh', () => {
  const first = bought(lot('2026-12-01', 50, 10000), lot('2026-12-02', 50, 10000));
  const p = addBuy({ ...first, qty: 10 }, pos(lot('2026-12-10', 100, 30000))); // ban 90 roi moi mua tiep
  const { position, estimated } = removeBuy(p, p.buys[0]);
  assert.deepEqual([position.qty, position.cost, estimated], [60, 23333.33, true]);
});

test('ban xen giua roi moi go nham: tinh nguoc ra dung gia von truoc khi go nham', () => {
  const two = bought(lot('2026-12-01', 50, 10000), lot('2026-12-02', 50, 10000));
  const right = addBuy({ ...two, qty: 10 }, pos(lot('2026-12-10', 100, 20000))); // ban 90 roi moi mua tiep
  const wrong = addBuy(right, pos(lot('2026-12-11', 100, 30000)));
  const { position, estimated } = removeBuy(wrong, lot('2026-12-11', 100, 30000));
  assert.equal(position.qty, 110);
  near(position.cost, right.cost, 0.02); // 19.090,91, khong phai 15.000
  assert.equal(estimated, true);
});

test('danh sach bi cat 50 dong: tinh nguoc tu gia von hien tai, giu ngay mua dau', () => {
  let p = pos({ qty: 1000, cost: 10000, date: '2026-01-02' });
  for (let i = 0; i < MAX_BUYS; i += 1) p = addBuy(p, pos({ qty: 10, cost: 20000, date: '2026-12-01' }));
  assert.equal(p.buys.length, MAX_BUYS);
  const { position, estimated } = removeBuy(freeze(p), p.buys[3]);
  assert.equal(estimated, true); // dong bi cat thi khong biet da ban xen giua hay chua
  assert.equal(position.qty, 1490);
  near(position.cost, (1500 * p.cost - 200000) / 1490, 0.01);
  assert.equal(position.date, '2026-01-02');
  assert.equal(position.buys.length, MAX_BUYS - 1);
  // gia von suy ra khong duong: du lieu khong khop, khong doan
  assert.throws(() => removeBuy({ ...p, cost: 100 }, p.buys[0]), code('cost'));
});

test('phi khong hop le: khong doan', () => {
  const v = valuePosition(pos({ stop: 40000 }), quote(), undefined);
  assert.equal(v.pnl, null); assert.equal(v.pnlAtStop, null); assert.equal(v.value, 55000000);
});

// ---- summarize ----
const book = () => [
  pos({ id: 'a', stop: 45000 }), // 55tr
  pos({ id: 'b', qty: 500, cost: 60000 }), // 27,5tr, chua co cat lo
  pos({ id: 'c', t: 'VCB', qty: 100, cost: 80000, stop: 85000 }), // 9tr
  pos({ id: 'd', t: 'HPG', qty: 100, cost: 10000, date: S }), // 1,2tr mua trong phien
  pos({ id: 'e', t: 'ZZZ', stop: 10 }), // khong co gia
];
const quotes = () => new Map([
  ['FPT', quote()],
  ['VCB', quote({ t: 'VCB', price: 90000, chg: -500, ind: 'Ngân hàng' })],
  ['HPG', quote({ t: 'HPG', price: 12000, chg: 1500, ind: null })],
]);

test('tong hop: gop lo, phan con thieu duoc bao rieng', () => {
  const s = summarize(freeze(book()), quotes(), 0);
  assert.equal(s.count, 5);
  assert.equal(s.value, 92700000);
  assert.equal(s.cost, 89000000); // 50 + 30 + 8 + 1
  assert.equal(s.pnl, 3700000);
  near(s.pnlPct, 4.157303370786517);
  assert.equal(s.dayPnl, 1650000); // 1.000.000 + 500.000 - 50.000 + 100 x (12.000 - 10.000)
  near(s.dayPct, (1650000 / 91050000) * 100); // hom truoc 54.000.000 + 27.000.000 + 9.050.000, cong von mua trong phien 1.000.000
  assert.equal(s.boughtInSession, 1);
  assert.deepEqual(s.missing, ['ZZZ']);
  assert.equal(s.atStops, -4500000); // FPT -5.000.000, VCB +500.000
  assert.equal(s.noStop, 2); assert.equal(s.stopsHit, 0); assert.equal(s.stopsMissing, 1);
});

test('ti trong theo ma va theo nganh cong bang 100, co danh dau tap trung', () => {
  const s = summarize(book(), quotes(), 0.5);
  near(s.byTicker.reduce((a, x) => a + x.pct, 0), 100);
  near(s.byIndustry.reduce((a, x) => a + x.pct, 0), 100);
  assert.deepEqual(s.byTicker.map((x) => [x.t, x.value, x.heavy]), [['FPT', 82500000, true], ['VCB', 9000000, false], ['HPG', 1200000, false]]);
  assert.deepEqual(s.byIndustry.map((x) => [x.name, x.heavy, x.tickers]), [['Công nghệ', true, ['FPT']], ['Ngân hàng', false, ['VCB']], ['Chưa rõ ngành', false, ['HPG']]]);
  // Dung nguong thi chua danh dau.
  const at = summarize([pos({ qty: 30 }), pos({ id: 'b', t: 'VCB', qty: 70 })], new Map([['FPT', quote({ price: 1000 })], ['VCB', quote({ price: 1000, ind: 'B' })]]), 0);
  assert.deepEqual(at.byTicker.map((x) => x.heavy), [true, false]);
});

test('khong co lo nao tinh duoc: tong la null, khong phai 0', () => {
  for (const s of [summarize([], quotes(), 0.5), summarize([pos({ t: 'ZZZ' })], new Map(), 0.5)]) {
    for (const k of ['value', 'cost', 'pnl', 'pnlPct', 'dayPnl', 'dayPct', 'atStops']) assert.equal(s[k], null, k);
  }
  const s = summarize([pos({ date: S, cost: 54000 })], quotes(), 0.5);
  assert.equal(s.dayPnl, 1000000); near(s.dayPct, (1000000 / 54000000) * 100); // so voi von mua trong phien
});

test('gia cu: van tinh gia tri, khong tinh trong phien; dem lo da cham cat lo', () => {
  const q = quotes();
  q.set('VCB', quote({ t: 'VCB', price: 84000, chg: -9000, stale: true, date: '2026-12-10' }));
  const s = summarize(book(), q, 0);
  assert.equal(s.value, 92100000); assert.equal(s.dayPnl, 1700000);
  assert.equal(s.dayUnknown, 1); assert.equal(s.stale, 1); assert.equal(s.stopsHit, 1);
});

// ---- sellPosition ----
const data = () => freeze({ v: 1, watch: [], positions: [pos({ note: 'đợt 1' }), pos({ id: 'b', qty: 300 })], trades: [], settings: { feePct: 0.5 } });

test('ban mot phan roi ban het; du lieu goc khong doi', () => {
  const d0 = data();
  const d1 = freeze(sellPosition(d0, 'a', { qty: 400, price: 55000, date: '2026-12-20', feePct: 0.5 }));
  assert.deepEqual(d1.positions.map((p) => [p.id, p.qty, p.cost]), [['a', 600, 50000], ['b', 300, 50000]]);
  assert.deepEqual(d1.trades, [{ id: 'a-s1', t: 'FPT', qty: 400, cost: 50000, sell: 55000, date: '2026-12-01', sellDate: '2026-12-20', feePct: 0.5, note: 'đợt 1' }]);
  near(tradeResult(d1.trades[0]).pnl, 1790000); // 21.890.000 - 20.100.000
  near(tradeResult(d1.trades[0]).pnlPct, 8.905472636815921);
  const d2 = sellPosition(d1, 'a', { qty: 600, price: 45000, date: '2026-12-22' });
  assert.deepEqual(d2.positions.map((p) => p.id), ['b']);
  assert.deepEqual(d2.trades.map((x) => [x.id, x.qty, x.feePct]), [['a-s1', 400, 0.5], ['a-s2', 600, 0.5]]);
  near(tradeResult(d2.trades[1]).pnl, -3285000); // 26.865.000 - 30.150.000
  assert.equal(d0.positions[0].qty, 1000); assert.equal(d0.trades.length, 0);
});

test('ban sai: ma loi ro rang, ban cung ngay mua thi duoc', () => {
  const ok = { qty: 100, price: 55000, date: S, feePct: 0.5 };
  for (const qty of [0, -1, 1001, 1.5, NaN, null]) assert.throws(() => sellPosition(data(), 'a', { ...ok, qty }), code('qty'));
  for (const price of [0, -5, NaN, undefined]) assert.throws(() => sellPosition(data(), 'a', { ...ok, price }), code('price'));
  for (const date of ['2026-11-30', '2026-02-31', '', undefined]) assert.throws(() => sellPosition(data(), 'a', { ...ok, date }), code('date'));
  assert.throws(() => sellPosition(data(), 'zz', ok), code('id'));
  assert.throws(() => sellPosition(data(), 'a', { ...ok, feePct: NaN }), code('fee'));
  assert.equal(sellPosition(data(), 'a', { ...ok, date: '2026-12-01' }).trades.length, 1);
});

// ---- tradeStats ----
test('thong ke lenh: lenh hoa khong tinh la thang', () => {
  const s = tradeStats(freeze([trade(), trade({ sell: 12000 }), trade({ sell: 9000 }), trade({ sell: 10000 })])); // +10, +20, -10, 0
  assert.deepEqual([s.count, s.wins, s.losses, s.even], [4, 2, 1, 1]);
  near(s.winRate, 50); near(s.avgWinPct, 15); near(s.avgLossPct, -10); near(s.expectancyPct, 5); near(s.total, 200000);
  assert.equal(tradeStats([]), null);
  const one = tradeStats([trade({ sell: 10000 })]);
  assert.equal(one.winRate, 0); assert.equal(one.avgWinPct, null); assert.equal(one.avgLossPct, null);
  // Ban bang gia von van lo tien phi.
  const fee = tradeStats([trade({ sell: 10000, feePct: 0.5 })]);
  assert.equal(fee.losses, 1); near(fee.total, -10000);
});

// ---- typed numbers ----
test('doc so kieu Viet Nam', () => {
  const good = { '48.350': 48350, '1.000': 1000, 48350: 48350, '1.234.567': 1234567, '48.350,5': 48350.5, '48,35': 48.35, ' 48 350 ': 48350, '1,000,000': 1000000, '1,234.5': 1234.5, '0,5': 0.5, 0: 0 };
  for (const [text, value] of Object.entries(good)) assert.deepEqual(parseVnNumber(text), { value, error: null }, text);
  for (const text of ['48.35', '48,350', '1.5', '0.500', '1234.567']) assert.deepEqual(parseVnNumber(text), { value: null, error: 'ambiguous' }, text);
  for (const text of ['abc', '-5', '5e3', '48.', ',5', '1.000.00', '48 35', '48.350đ', '1..000', '9999999999999']) assert.deepEqual(parseVnNumber(text), { value: null, error: 'bad' }, text);
  for (const text of ['', '  ', null, undefined]) assert.equal(parseVnNumber(text).error, 'blank');
});

test('so dien san doc lai dung nhu cu', () => {
  for (const n of [1, 100, 1000, 48350, 48350.25, 48.35, 48.123, 1234567.5, 0.5]) assert.equal(parseVnNumber(formatVnInput(n)).value, n);
  assert.equal(formatVnInput(null), '');
});

test('phi: 0,5 va 0.5 nhu nhau, tu 0 den 5', () => {
  for (const [text, value] of [['0,5', 0.5], ['0.5', 0.5], ['0', 0], ['5', 5], ['0,15%', 0.15]]) assert.equal(parseFeePct(text).value, value);
  for (const text of ['', '-1', '5,1', 'x']) assert.ok(parseFeePct(text).error);
});

test('nghi go theo nghin dong', () => {
  assert.equal(looksLikeThousands(48.35, 48350), true);
  assert.equal(looksLikeThousands(900, 950), false);
  assert.equal(looksLikeThousands(48350, 48350), false);
  assert.equal(looksLikeThousands(48.35, null), false);
  assert.equal(looksLikeThousands(null, 48350), false);
});

// ---- forms ----
test('bieu mau them: doc dung, loi theo tung o, cat lo tren gia von khong bao loi', () => {
  const f = { t: ' fpt ', qty: '1.000', cost: '48.350', date: S, stop: '50.000', target: '', note: ' a ' };
  assert.deepEqual(readPositionForm(freeze(f), { today: S }), { value: { t: 'FPT', qty: 1000, cost: 48350, date: S, stop: 50000, target: null, note: 'a' }, errors: {} });
  const bad = readPositionForm({ t: 'F-1', qty: '1,5', cost: '48.35', date: '2026-12-23', stop: '0', target: 'x' }, { today: S });
  assert.deepEqual(Object.keys(bad.errors), ['t', 'qty', 'cost', 'date', 'stop', 'target']);
  assert.ok(readPositionForm({ ...f, qty: '', cost: '', date: '' }, { today: S }).errors.cost);
});

test('bieu mau ban: khong vuot lo, khong truoc ngay mua', () => {
  const lot = freeze(pos());
  assert.deepEqual(readSellForm({ qty: '1.000', price: '55.000', date: S }, { lot, today: S }), { value: { qty: 1000, price: 55000, date: S }, errors: {} });
  assert.deepEqual(Object.keys(readSellForm({ qty: '1.001', price: '', date: '2026-11-30' }, { lot, today: S }).errors), ['qty', 'price', 'date']);
  assert.equal(readSellForm({ qty: '10,5', price: '1', date: S }, { lot: pos({ qty: 10.5 }), today: S }).value.qty, 10.5);
  assert.equal(isDay('2026-02-29'), false);
});

test('số phiên để bán hết: mỗi phiên tối đa 20% giá trị khớp trung bình; thiếu thanh khoản thì không đoán', () => {
  // 1.000 x 55.000 = 55 triệu; 20% of 0.1 tỷ = 20 triệu a session.
  near(valuePosition(pos(), quote({ tb20Bn: 0.1 }), 0).exitDays, 2.75);
  near(valuePosition(pos(), quote({ tb20Bn: 100 }), 0).exitDays, 0.00275);
  for (const tb20Bn of [null, undefined, 0, NaN]) assert.equal(valuePosition(pos(), quote({ tb20Bn }), 0).exitDays, null);
  assert.equal(valuePosition(pos(), quote({ price: null, tb20Bn: 1 }), 0).exitDays, null);
});

// ---- applyDividend ----
const EX = '2026-12-10';
const div = (o = {}) => ({ date: EX, cash: null, pct: null, ...o });
test('co tuc tien mat: gia von giam dung phan tien thuc nhan, cat lo va chot loi giam theo tien truoc thue', () => {
  const p = freeze(pos({ stop: 46000, target: 60000 }));
  const r = applyDividend(p, div({ cash: 1000, tax: 5 }));
  assert.deepEqual([r.position.qty, r.position.cost, r.eligible, r.added], [1000, 49050, 1000, 0]);
  near(r.received, 950000);
  assert.deepEqual([r.position.stop, r.position.target], [45000, 59000]);
  assert.deepEqual(r.position.divs, [{ date: EX, cash: 1000, pct: null, tax: 5 }]);
  assert.equal('buys' in r.position, false);
  const keep = applyDividend(p, div({ cash: 1000 }), { levels: false }).position;
  assert.deepEqual([keep.stop, keep.target], [46000, 60000]);
});
test('co phieu thuong 10%: 1.100 cp, von 45.454,55, tong von khong doi', () => {
  const { position: q, added, received } = applyDividend(pos({ stop: 44000 }), div({ pct: 10 }));
  assert.deepEqual([q.qty, q.cost, q.stop, added, received], [1100, 45454.55, 40000, 100, 0]);
  near(q.qty * q.cost, 50000000, 10);
  assert.deepEqual(q.divs, [{ date: EX, cash: null, pct: 10, tax: null }]);
});
test('ca tien va co phieu; tach 1 thanh 2 la 100%; phan le lam tron xuong', () => {
  const both = applyDividend(pos({ target: 56000 }), div({ cash: 1000, pct: 10, tax: 5 })).position;
  assert.deepEqual([both.qty, both.cost, both.target], [1100, 44590.91, 50000]); // 49.050.000 / 1.100; (56.000 - 1.000) / 1,1
  assert.deepEqual([applyDividend(pos(), div({ pct: 100 })).position.qty, applyDividend(pos(), div({ pct: 100 })).position.cost], [2000, 25000]);
  assert.equal(applyDividend(pos({ qty: 100 }), div({ pct: 29 })).added, 29); // 28,999... in floating point
  assert.equal(applyDividend(pos({ qty: 105 }), div({ pct: 10 })).added, 10);
  assert.deepEqual([applyDividend(pos({ qty: 5 }), div({ pct: 10 })).added, applyDividend(pos({ qty: 5 }), div({ pct: 10 })).position.cost], [0, 50000]);
});
test('chi phan mua truoc ngay khong huong quyen duoc nhan; cac lan mua cong lai van khop', () => {
  const p = freeze(addBuy(addBuy(pos({ qty: 105, cost: 20000 }), pos({ qty: 105, cost: 30000, date: '2026-12-05' })), pos({ qty: 90, cost: 25000, date: EX })));
  const { position: q, eligible, added } = applyDividend(p, div({ cash: 1000, pct: 10, tax: 0 }));
  assert.deepEqual([eligible, added, q.qty], [210, 21, 321]);
  assert.deepEqual(q.buys.map((b) => b.qty), [115, 116, 90]); // 10 + 11: the two halves make the 21st share
  assert.deepEqual(q.buys[2], p.buys[2]);
  near(q.cost, (105 * 19000 + 105 * 29000 + 90 * 25000) / 321, 0.01);
  near(q.buys.reduce((s, b) => s + b.qty * b.cost, 0), q.qty * q.cost, 5);
  const less = removeBuy(q, q.buys[2]);
  assert.equal(less.estimated, false);
  assert.equal(less.position.qty, 231);
  near(less.position.cost, (105 * 19000 + 105 * 29000) / 231, 0.05);
  assert.deepEqual(less.position.divs, q.divs);
});
test('da ban bot: so co phieu ban ra tinh la mua truoc', () => {
  const two = addBuy(pos({ qty: 100, cost: 20000 }), pos({ qty: 200, cost: 23000, date: EX }));
  const held = { ...two, qty: 250 };
  const r = applyDividend(held, div({ pct: 10 }));
  assert.deepEqual([r.eligible, r.added, r.position.qty], [50, 5, 255]);
  assert.throws(() => applyDividend({ ...two, qty: 200 }, div({ pct: 10 })), code('none'));
});
test('tu choi: mua tu ngay do tro di, tien lon hon gia von', () => {
  assert.throws(() => applyDividend(pos({ date: EX }), div({ cash: 1000 })), code('none'));
  assert.throws(() => applyDividend(pos({ cost: 900 }), div({ cash: 1000 })), code('cost'));
});
test('ghi nhieu dot: giu lich su, toi da MAX_DIVS; mua them va sua khong lam mat', () => {
  let p = pos({ cost: 1000000 });
  for (let i = 0; i < MAX_DIVS + 2; i += 1) p = applyDividend(p, div({ cash: 100 + i })).position;
  assert.deepEqual([p.divs.length, p.divs[0].cash], [MAX_DIVS, 102]);
  assert.deepEqual(addBuy(p, pos({ qty: 10, date: S })).divs, p.divs);
  assert.deepEqual(editPosition(p, { qty: 5 }).divs, p.divs);
});
test('dividendLevel: lam tron dong, khong con y nghia thi bo', () => {
  assert.equal(dividendLevel(48350, { cash: 500, pct: 15 }), 41609); // 47.850 / 1,15 = 41.608,7
  assert.equal(dividendLevel(null, { cash: 500 }), null);
  assert.equal(dividendLevel(500, { cash: 1000 }), null);
});
test('readDividendForm: can ngay sau lan mua dau va it nhat mot trong hai', () => {
  const read = (f) => readDividendForm({ date: EX, cash: '', pct: '', tax: '5', ...f }, { lot: pos(), today: S });
  const bad = (f) => Object.keys(read(f).errors);
  assert.deepEqual(read({ cash: '1.500' }), { value: { date: EX, cash: 1500, pct: null, tax: 5 }, errors: {} });
  assert.deepEqual(read({ pct: '12,5', tax: 'x' }), { value: { date: EX, cash: null, pct: 12.5, tax: 5 }, errors: {} });
  assert.deepEqual(read({ cash: '1000', tax: '0' }).value.tax, 0);
  assert.deepEqual(bad({}), ['cash']);
  assert.deepEqual(bad({ date: '2026-12-01', cash: '1000' }), ['date']);
  assert.deepEqual(bad({ date: '2026-12-23', cash: '1000' }), ['date']);
  assert.deepEqual(bad({ date: '', cash: '1000' }), ['date']);
  assert.deepEqual(bad({ cash: 'abc', pct: '10' }), ['cash']);
  assert.deepEqual(bad({ pct: '0' }), ['pct']);
  assert.deepEqual(bad({ pct: '1001' }), ['pct']);
  assert.deepEqual(bad({ cash: '1000', tax: '' }), ['tax']);
  assert.deepEqual(bad({ cash: '1000', tax: '100' }), ['tax']);
});

// 2026-12-24 is a Thursday. 13:00 in Vietnam = 06:00 UTC.
const CAL = ['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25'];
const at = (day, hhmm) => Date.parse(`${day}T${hhmm}:00+07:00`);
test('settleDay: ngay giao dich thu hai sau ngay mua, qua cuoi tuan va qua ngay nghi co trong lich', () => {
  assert.equal(settleDay('2026-12-21', CAL), '2026-12-23');
  assert.equal(settleDay('2026-12-24', CAL), '2026-12-28'); // Friday is known, then Monday
  assert.equal(settleDay('2026-12-25', CAL), '2026-12-29');
  assert.equal(settleDay('2026-12-28', CAL), '2026-12-30'); // bought after the newest candle
  assert.equal(settleDay('2026-12-26', CAL), '2026-12-29'); // a weekend date typed by hand
  assert.equal(settleDay('2026-12-21', ['2026-12-21', '2026-12-24', '2026-12-28']), '2026-12-28'); // closed in between
  assert.equal(settleDay('2026-12-24', []), '2026-12-28');
  assert.equal(settleDay('khong-phai-ngay', CAL), null);
});
test('pendingLots: cho den 13:00 ngay T+2 gio Viet Nam', () => {
  const p = pos({ date: '2026-12-22', qty: 500 });
  assert.deepEqual(pendingLots(p, CAL, at('2026-12-22', '15:00')), [{ date: '2026-12-24', qty: 500 }]);
  assert.deepEqual(pendingLots(p, CAL, at('2026-12-24', '12:59')), [{ date: '2026-12-24', qty: 500 }]);
  assert.deepEqual(pendingLots(p, CAL, at('2026-12-24', '13:00')), []);
  assert.deepEqual(pendingLots(pos({ date: null }), CAL, at('2026-12-22', '15:00')), []);
});
test('pendingLots: nhieu dot mua, cung ngay thi cong lai, ban bot thi tru dot cu truoc', () => {
  const p = bought(lot('2026-12-01', 1000, 50000), lot('2026-12-23', 200, 51000), lot('2026-12-24', 300, 52000), lot('2026-12-24', 100, 52000));
  const now = at('2026-12-24', '16:00');
  assert.deepEqual(pendingLots(p, CAL, now), [{ date: '2026-12-25', qty: 200 }, { date: '2026-12-28', qty: 400 }]);
  assert.deepEqual(pendingLots({ ...p, qty: 500 }, CAL, now), [{ date: '2026-12-25', qty: 100 }, { date: '2026-12-28', qty: 400 }]);
});
test('settleDay va pendingLots: bo qua ngay nghi le TTCK VN 2026-2027 ngoai cuoi tuan', () => {
  // 2026: 1/1 (Tet Duong lich), Tet 16-20/2, Gio To nghi bu 27/4, 30/4-1/5, Quoc khanh 1-2/9
  assert.equal(settleDay('2025-12-31', []), '2026-01-05'); // Thu 4 -> bo T5 1/1 -> T6 2/1 -> bo T7/CN -> T2 5/1
  assert.equal(settleDay('2026-02-13', []), '2026-02-24'); // Thu 6 truoc Tet -> bo T7/CN + 16-20/2 -> T2 23/2 -> T3 24/2
  assert.equal(settleDay('2026-04-24', []), '2026-04-29'); // Thu 6 -> bo T7/CN + T2 27/4 -> T3 28/4 -> T4 29/4
  assert.equal(settleDay('2026-04-29', []), '2026-05-05'); // Thu 4 -> bo 30/4, 1/5, T7/CN -> T2 4/5 -> T3 5/5
  assert.equal(settleDay('2026-08-31', []), '2026-09-04'); // Thu 2 -> bo 1/9, 2/9 -> T5 3/9 -> T6 4/9
  // 2027: 1/1, Tet 4-10/2, Gio To 16/4, 30/4 & nghi bu 3/5, Quoc khanh 2-3/9
  assert.equal(settleDay('2026-12-31', ['2026-12-31']), '2027-01-05'); // Thu 5 -> bo 1/1, T7/CN -> T2 4/1 -> T3 5/1
  assert.equal(settleDay('2027-02-03', []), '2027-02-12'); // Thu 4 truoc Tet -> bo 4-10/2 -> T5 11/2 -> T6 12/2
  assert.equal(settleDay('2027-04-15', []), '2027-04-20'); // Thu 5 -> bo T6 16/4, T7/CN -> T2 19/4 -> T3 20/4
  assert.equal(settleDay('2027-04-29', []), '2027-05-05'); // Thu 5 -> bo 30/4, T7/CN, nghi bu 3/5 -> T3 4/5 -> T4 5/5
  assert.equal(settleDay('2027-09-01', []), '2027-09-07'); // Thu 4 -> bo 2/9, 3/9, T7/CN -> T2 6/9 -> T3 7/9
  assert.equal(settleDay('2027-07-26', []), '2027-07-29'); // bo 27/7/2027
  assert.equal(settleDay('2027-11-23', []), '2027-11-26'); // bo 24/11/2027
  const p = pos({ date: '2026-12-31', qty: 200 });
  assert.deepEqual(pendingLots(p, ['2026-12-31'], at('2027-01-04', '15:00')), [{ date: '2027-01-05', qty: 200 }]);
});

// ---- the tab on screen ----
// A small DOM, just enough for mount(): the tree, attributes, values, focus and events.
function fakeDom() {
  class N {
    constructor(tag) {
      Object.assign(this, { tag, children: [], attrs: {}, className: '', on: {}, parentNode: null, value: '', hidden: false, open: false });
      this.classList = { add: (c) => { this.className += ` ${c}`; }, toggle() {} };
    }
    setAttribute(k, v) { this.attrs[k] = v; }
    getAttribute(k) { return this.attrs[k] ?? null; }
    removeAttribute(k) { delete this.attrs[k]; }
    addEventListener(k, f) { (this.on[k] ??= []).push(f); }
    append(...k) { for (const c of k) { c.parentNode = this; this.children.push(c); } }
    replaceChildren(...k) { this.children = []; this.append(...k); }
    contains(n) { return all(this).includes(n); }
    querySelectorAll() { return all(this).filter((n) => 'data-key' in n.attrs); }
    scrollIntoView() {}
    focus() { document.activeElement = this; for (let n = this; n; n = n.parentNode) n.fire('focusin'); }
    fire(k, e = { preventDefault() {}, target: this }) { for (const f of this.on[k] ?? []) f(e); }
    get isConnected() { return true; }
  }
  class T extends N { constructor(t) { super(); this.text = t; } }
  globalThis.Node = N;
  globalThis.document = { activeElement: null, createElement: (tag) => new N(tag), createTextNode: (t) => new T(t) };
  globalThis.window = { confirm: () => true };
}
const all = (n) => [n, ...n.children.flatMap(all)];
const textOf = (n) => all(n).map((x) => x.text ?? '').join('');
const find = (root, cls) => all(root).filter((n) => n.className.split(' ').includes(cls));

function screenTab(positions = []) {
  fakeDom();
  const el = document.createElement('div');
  const state = { data: { v: 1, watch: [], positions, trades: [], settings: { feePct: 0.5 } } };
  const ctx = {
    dataset: () => null, quotes: () => null, personal: () => state.data,
    savePersonal: (d) => { state.data = d; return true; },
    message() {}, storageNote: () => document.createElement('p'), syncOn: () => false, openTicker() {},
  };
  const tab = mount(el, ctx);
  tab.render();
  const card = () => find(el, 'pf-add')[0];
  const form = () => card().children.find((n) => n.tag === 'form');
  const input = (name) => all(form()).find((n) => n.attrs.name === name);
  const press = (text, root = el) => all(root).find((n) => n.tag === 'button' && textOf(n) === text).fire('click');
  const type = (name, value) => { input(name).focus(); input(name).value = value; input(name).fire('input'); };
  return { el, ctx, state, tab, card, form, input, press, type };
}
const held = () => pos({ t: 'AAA' });

test('man hinh: chua co gi thi chi hien khung trong; bam nut mo bieu mau; them xong thi gap lai', () => {
  const s = screenTab();
  assert.equal(s.card().hidden, true);
  s.press('Thêm cổ phiếu');
  assert.equal(s.card().hidden, false);
  assert.equal(document.activeElement, s.input('t'));
  s.press('Huỷ');
  assert.equal(s.card().hidden, true);
  assert.equal(textOf(document.activeElement), 'Thêm cổ phiếu');
  s.press('Thêm cổ phiếu');
  s.type('t', 'BBB'); s.type('qty', '100'); s.type('cost', '20.000');
  s.input('date').value = '2026-01-05';
  s.form().fire('submit');
  assert.equal(s.state.data.positions.length, 1);
  assert.equal(s.card().hidden, true);
  assert.equal(textOf(document.activeElement), 'Thêm cổ phiếu', 'focus goes to the button that reopens it');
});

test('man hinh: dang giu ma thi bam nut moi mo bieu mau; loi va ve lai khong lam mat chu dang go; Huy thi gap', () => {
  const s = screenTab([held()]);
  assert.equal(s.card().hidden, true);
  s.press('Thêm cổ phiếu');
  assert.equal(s.card().hidden, false);
  assert.equal(document.activeElement, s.input('t'));
  s.type('t', 'BBB'); s.type('qty', '100');
  s.form().fire('submit'); // no cost
  s.tab.render();
  assert.equal(s.card().hidden, false);
  assert.deepEqual([s.input('t').value, s.input('qty').value], ['BBB', '100']);
  s.press('Huỷ');
  assert.equal(s.card().hidden, true);
  assert.equal(s.input('t').value, '');
  assert.equal(s.state.data.positions.length, 1);
});

test('man hinh: dang go luc danh muc con trong ma du lieu dong bo ve thi bieu mau khong bi gap; Mua them cung mo', () => {
  const s = screenTab();
  s.type('t', 'BBB');
  s.state.data = { ...s.state.data, positions: [held()] };
  s.tab.render();
  assert.equal(s.card().hidden, false);
  assert.equal(s.input('t').value, 'BBB');
  s.press('Huỷ');
  find(s.el, 'rowi')[0].fire('click');
  s.press('Mua thêm');
  assert.equal(s.card().hidden, false);
  assert.equal(s.input('t').value, 'AAA');
});

test('man hinh: phi va sao luu, cach tinh nam trong muc gap; canh bao gia o ngoai; ve lai khong dong muc dang mo', () => {
  const s = screenTab([held()]);
  const [set] = find(s.el, 'pf-set');
  const [how] = find(s.el, 'pf-how');
  assert.deepEqual([set.tag, textOf(set.children[0]), set.open], ['details', 'Phí và sao lưu', false]);
  assert.deepEqual([how.tag, textOf(how.children[0]), how.open], ['details', 'Cách tính và lưu ý', false]);
  assert.match(textOf(set), /Lưu phí.*Xuất file sao lưu.*Nhập file sao lưu/);
  assert.match(textOf(how), /chưa trừ phí.*Nên xuất file sao lưu/);
  assert.doesNotMatch(textOf(how), /không phải trực tiếp/);
  assert.match(textOf(s.el), /không phải trực tiếp/);
  set.open = true; how.open = true;
  s.tab.render();
  assert.deepEqual([find(s.el, 'pf-set')[0], find(s.el, 'pf-how')[0]], [set, how]);
  assert.deepEqual([set.open, how.open], [true, true]);
  set.open = false;
  all(set).find((n) => n.attrs.name === 'sell').value = '9';
  all(set).find((n) => n.tag === 'form').fire('submit');
  assert.equal(set.open, true, 'an error inside the fold opens it');
});

// ---- undo and period ----
const stored = (positions = [], trades = []) => ({ v: 1, watch: [], positions, trades, settings: { feePct: 0 } });

test('hoan tac xoa ma, xoa lenh: ve dung cho cu vao du lieu hien tai; id hoac ma da co lai thi thoi', () => {
  const [a, b, c] = ['AAA', 'BBB', 'CCC'].map((t) => pos({ id: t, t }));
  const now = freeze(stored([a, c]));
  assert.deepEqual(restorePosition(now, b, 1).positions, [a, b, c]);
  assert.deepEqual(restorePosition(now, b, 9).positions, [a, c, b]);
  assert.equal(restorePosition(now, pos({ id: 'AAA', t: 'DDD' }), 0), null);
  assert.equal(restorePosition(now, pos({ id: 'moi', t: 'AAA' }), 0), null);
  const [x, y] = [trade({ id: '1' }), trade({ id: '2' })];
  assert.deepEqual(restoreTrade(freeze(stored([], [y])), x, 0).trades, [x, y]);
  assert.equal(restoreTrade(stored([], [x]), x, 0), null);
});

test('hoan tac xoa lan mua: chi khi ma con nguyen nhu sau luc xoa', () => {
  const before = freeze(addBuy(pos(), pos({ qty: 100, cost: 60000, date: S })));
  const after = freeze(removeBuy(before, before.buys[1]).position);
  const other = pos({ id: 'b', t: 'BBB' });
  assert.deepEqual(restoreBuy(stored([other, after]), before, after).positions, [other, before]);
  const reordered = Object.fromEntries(Object.entries(after).reverse()); // as re-read from storage
  assert.deepEqual(restoreBuy(stored([reordered]), before, after).positions, [before]);
  assert.equal(restoreBuy(stored([{ ...after, stop: 1 }]), before, after), null);
  assert.equal(restoreBuy(stored([other]), before, after), null);
});

test('tradesIn: tat ca, nam nay, 90 ngay tinh ca hom nay', () => {
  const list = freeze(['2025-12-31', '2026-01-01', '2026-09-25', '2026-09-26', '2026-12-24', '2026-12-25'].map((sellDate, i) => trade({ id: String(i), sellDate })));
  const days = (p, today = '2026-12-24') => tradesIn(list, p, today).map((x) => x.sellDate);
  assert.equal(tradesIn(list, 'all', '2026-12-24'), list);
  assert.equal(tradesIn(list, 'la', '2026-12-24'), list);
  assert.deepEqual(days('year'), ['2026-01-01', '2026-09-25', '2026-09-26', '2026-12-24']);
  assert.deepEqual(days('90d'), ['2026-09-26', '2026-12-24']);
  assert.deepEqual(days('year', '2027-01-01'), []);
  assert.deepEqual(tradesIn([], 'year', '2026-12-24'), []);
});

test('man hinh: xoa roi Hoan tac; da co lai ma do thi khong them', () => {
  const s = screenTab([held()]);
  const toasts = [];
  s.ctx.message = (text, action) => toasts.push({ text, action });
  find(s.el, 'rowi')[0].fire('click');
  s.press('Xoá cả mã');
  assert.equal(s.state.data.positions.length, 0);
  assert.equal(toasts.at(-1).action.label, 'Hoàn tác');
  s.state.data = { ...s.state.data, watch: [{ t: 'CCC' }] }; // changed meanwhile: stays
  toasts.at(-1).action.run();
  assert.deepEqual([s.state.data.positions, s.state.data.watch.length], [[held()], 1]);
  toasts[0].action.run(); // again: nothing doubles
  assert.equal(s.state.data.positions.length, 1);
  assert.match(toasts.at(-1).text, /Không hoàn tác được/);
});

test('man hinh: nhac sao luu tu 3 muc; De sau thi an; muc phi ghi ngay sao luu; loc lenh tu 5 lenh', () => {
  const kept = new Map();
  globalThis.localStorage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v) };
  try {
    const s = screenTab([held()]);
    const card = () => find(s.el, 'pf-backup')[0];
    assert.equal(card().hidden, true);
    assert.equal(find(s.el, 'pf-last')[0].textContent, 'Sao lưu gần nhất: chưa có');
    s.state.data = { ...s.state.data, trades: [1, 2, 3, 4].map((i) => trade({ id: String(i), sellDate: '2020-01-01' })) };
    s.tab.render();
    assert.equal(card().hidden, false);
    assert.match(textOf(card()), /chưa sao lưu lần nào/);
    assert.equal(find(s.el, 'pf-period').length, 0);
    s.press('Để sau');
    assert.equal(card().hidden, true);
    assert.deepEqual([...kept.keys()], ['bo-loc:backup:v1']);
    s.state.data = { ...s.state.data, trades: [...s.state.data.trades, trade({ id: '5', sellDate: '2020-01-01' })] };
    s.tab.render();
    s.press('90 ngày', find(s.el, 'pf-period')[0]);
    assert.match(textOf(s.el), /Không có lệnh bán nào trong khoảng này/);
    s.press('Tất cả', find(s.el, 'pf-period')[0]);
    assert.match(textOf(s.el), /Số lệnh5/);
  } finally { delete globalThis.localStorage; }
});

// ---- pendingDividends ----
test('co tuc chua ghi: chi nhac dot sau ngay mua, da qua ngay, chua ghi va chua bo qua; don vi dong/cp va %', () => {
  const p = freeze(pos({ date: '2026-11-02', qty: 100 }));
  const f = { div: [{ date: '2026-12-10', pct: 0.15 }, { date: '2026-11-02', pct: 0.1 }, { date: '2026-12-30', pct: 0.1 }], divShare: [{ date: '2026-12-10', pct: 0.1 }, { date: '2026-11-20', pct: 0.05 }] };
  const list = pendingDividends(p, f, '2026-12-24');
  assert.deepEqual(list, [{ date: '2026-11-20', cash: null, pct: 5 }, { date: '2026-12-10', cash: 1500, pct: 10 }]);
  // Filling the form with it and saving removes it from the list; a date a few days off is the same dividend.
  const after = applyDividend(p, list[1]).position;
  assert.deepEqual(pendingDividends(after, f, '2026-12-24').map((d) => d.date), ['2026-11-20']);
  assert.deepEqual(pendingDividends({ ...p, divs: [{ date: '2026-12-08', cash: 1500, pct: null, tax: 5 }] }, f, '2026-12-24').map((d) => d.date), ['2026-11-20']);
  assert.deepEqual(pendingDividends(skipDividends(p, ['2026-11-20', '2026-12-10']), f, '2026-12-24'), []);
  // Two listed dividends a few days apart are two: recording one keeps the other.
  const near = { div: [{ date: '2026-12-10', pct: 0.1 }, { date: '2026-12-14', pct: 0.05 }] };
  assert.deepEqual(pendingDividends({ ...p, divs: [{ date: '2026-12-10', cash: 1000, pct: null, tax: 5 }] }, near, '2026-12-24').map((d) => d.date), ['2026-12-14']);
  assert.deepEqual(skipDividends(skipDividends(p, ['2026-11-20']), ['2026-11-20']).skipDivs, ['2026-11-20']);
});
test('co tuc chua ghi: du lieu thieu, hong thi khong nhac, dot cu van nhac; phan mua truoc da ban het cung khong', () => {
  const p = pos({ date: '2020-01-02', qty: 100 });
  for (const f of [undefined, null, {}, { div: 'x', divShare: null }, { div: [null, { date: '31/12/26', pct: 1 }, { date: '2026-12-10', pct: 0 }] }]) assert.deepEqual(pendingDividends(p, f, '2026-12-24'), []);
  assert.deepEqual(pendingDividends(p, { div: [{ date: '2026-12-10', pct: 0.1 }] }, undefined), []);
  // An old one still skews the cost of a buy that is older: listed however long ago it was.
  assert.deepEqual(pendingDividends(pos({ date: '2026-01-05', qty: 100 }), { div: [{ date: '2026-06-01', pct: 0.1 }] }, '2026-12-24').map((d) => d.date), ['2026-06-01']);
  const sold = { ...p, buys: [{ date: '2020-01-02', qty: 50, cost: 1e4 }, { date: '2026-12-15', qty: 100, cost: 1e4 }] };
  assert.deepEqual(pendingDividends(sold, { div: [{ date: '2026-12-10', pct: 0.1 }] }, '2026-12-24'), []);
});

test('man hinh: drawTotals to mau xanh/do rieng cho phan % o Lai/lo tam tinh va Lai/lo phien', () => {
  const renderTotals = (gainPrice, prevClose) => {
    fakeDom();
    const el = document.createElement('div');
    const state = { data: { v: 1, watch: [], positions: [pos({ t: 'AAA', qty: 100, cost: 10000, date: '2026-01-02' })], trades: [], settings: { feePct: 0, sellPct: 0 } } };
    const ds = { session: { date: '2026-12-24' }, stocks: [{ t: 'AAA' }], market: { vnindex: { date: [] } } };
    const chg = gainPrice - prevClose;
    const chgPct = prevClose ? (chg / prevClose) * 100 : 0;
    const q = new Map([['AAA', { t: 'AAA', price: gainPrice, chg, chgPct, stale: false }]]);
    const ctx = {
      dataset: () => ds, quotes: () => q, personal: () => state.data,
      savePersonal: (d) => { state.data = d; return true; },
      message() {}, storageNote: () => document.createElement('p'), syncOn: () => false, openTicker() {},
    };
    const tab = mount(el, ctx);
    tab.render();
    const kpis = find(el, 'kpi');
    const subOf = (label) => {
      const k = kpis.find((n) => textOf(find(n, 'k')[0]) === label);
      return find(k, 's')[0];
    };
    return { gain: subOf('Lãi/lỗ tạm tính'), day: subOf('Lãi/lỗ phiên 24/12') };
  };

  // Dương: cả 2 span % mang class "up", phần chữ còn lại trung tính
  const up = renderTotals(12000, 10000);
  const upGainSpan = up.gain.children.find((n) => n.tag === 'span');
  const upDaySpan = up.day.children.find((n) => n.tag === 'span');
  assert.ok(upGainSpan, 'Lai/lo tam tinh phai co span rieng cho %');
  assert.equal(upGainSpan.className, 'up');
  assert.equal(textOf(upGainSpan), '+20,00%');
  assert.ok(upDaySpan, 'Lai/lo phien phai co span rieng cho %');
  assert.equal(upDaySpan.className, 'up');
  assert.equal(textOf(upDaySpan), '+20,00%');
  assert.match(textOf(up.gain), /bán hết lúc này còn/);

  // Âm: cả 2 span % mang class "down"
  const dn = renderTotals(9000, 10000);
  const dnGainSpan = dn.gain.children.find((n) => n.tag === 'span');
  const dnDaySpan = dn.day.children.find((n) => n.tag === 'span');
  assert.ok(dnGainSpan);
  assert.equal(dnGainSpan.className, 'down');
  assert.equal(textOf(dnGainSpan), '−10,00%');
  assert.ok(dnDaySpan);
  assert.equal(dnDaySpan.className, 'down');
  assert.equal(textOf(dnDaySpan), '−10,00%');

  // Bằng 0: trung tính, không tạo span up/down
  const flat = renderTotals(10000, 10000);
  assert.equal(flat.gain.children.find((n) => n.tag === 'span'), undefined);
  assert.equal(flat.day.children.find((n) => n.tag === 'span'), undefined);
});

test('summarize: tien mat cho mua cong vao totalCapital va tinh lai ti trong', () => {
  // FPT 82.5tr + VCB 9tr + HPG 1.2tr = 92.7tr; cash 7.3tr -> totalCapital = 100tr
  const s = summarize(book(), quotes(), { feePct: 0, sellPct: 0, cash: 7300000 });
  assert.equal(s.value, 92700000);
  assert.equal(s.cash, 7300000);
  assert.equal(s.totalCapital, 100000000);
  near(s.cashPct, 7.3);
  near(s.byTicker.reduce((a, x) => a + x.pct, 0) + s.cashPct, 100);
  near(s.byIndustry.reduce((a, x) => a + x.pct, 0) + s.cashPct, 100);
  near(s.byTicker.find((x) => x.t === 'FPT').pct, 82.5);

  // cash = 0 or invalid -> totalCapital === value, cash === 0, cashPct === 0
  const zero = summarize(book(), quotes(), { feePct: 0, sellPct: 0, cash: -5 });
  assert.deepEqual([zero.cash, zero.totalCapital, zero.cashPct], [0, 92700000, 0]);
  near(zero.byTicker.reduce((a, x) => a + x.pct, 0), 100);

  // empty positions with cash > 0
  const onlyCash = summarize([], quotes(), { feePct: 0, sellPct: 0, cash: 50000000 });
  assert.deepEqual([onlyCash.value, onlyCash.cash, onlyCash.totalCapital, onlyCash.cashPct], [null, 50000000, 50000000, 100]);

  // empty positions with cash = 0
  const empty = summarize([], quotes(), { feePct: 0, sellPct: 0, cash: 0 });
  assert.deepEqual([empty.value, empty.cash, empty.totalCapital, empty.cashPct], [null, 0, null, 0]);
});

test('man hinh: o nhap Tien mat cho mua, hien Tong von va tu dien vao form tinh so luong mua', () => {
  fakeDom();
  const el = document.createElement('div');
  const state = { data: { v: 1, watch: [], positions: [pos({ t: 'AAA', qty: 1000, cost: 50000, date: '2026-01-02' })], trades: [], settings: { feePct: 0, sellPct: 0, cash: 50000000 } } };
  const ds = { session: { date: '2026-12-24' }, stocks: [{ t: 'AAA' }], market: { vnindex: { date: [] } } };
  const q = new Map([['AAA', { t: 'AAA', price: 50000, chg: 0, chgPct: 0, ind: 'Ngân hàng', stale: false }]]);
  const ctx = {
    dataset: () => ds, quotes: () => q, personal: () => state.data,
    savePersonal: (d) => { state.data = d; return true; },
    message() {}, storageNote: () => document.createElement('p'), syncOn: () => false, openTicker() {},
  };
  const tab = mount(el, ctx);
  tab.render();

  // Khi đã có tiền mặt > 0: thu gọn thành 1 dòng gọn kèm nút Sửa
  assert.ok(all(el).find((n) => n.attrs['data-key'] === 'cash-summary'), 'phai thu gon thanh dong tom tat khi cash > 0');
  const openCashEdit = () => {
    const editBtn = all(el).find((n) => n.attrs['data-key'] === 'cash-edit');
    assert.ok(editBtn, 'phai co nut Sua data-key="cash-edit"');
    editBtn.fire('click');
    return {
      input: all(el).find((n) => n.attrs['data-key'] === 'cash'),
      form: all(el).find((n) => n.tag === 'form' && n.className.includes('pf-cash-row')),
    };
  };

  // Tổng vốn = 50tr cổ phiếu + 50tr tiền mặt = 100tr; tỉ trọng tiền mặt 50%
  assert.match(textOf(el), /Tổng vốn/);
  assert.match(textOf(el), /Tiền mặt chờ mua/);
  assert.match(textOf(el), /50%/);

  // Tự điền sẵn Tổng vốn vào form tính số lượng mua
  const sizeFormEl = all(find(el, 'pf-size')[0]).find((n) => n.tag === 'form');
  const capitalInput = all(sizeFormEl).find((n) => n.attrs.name === 'capital');
  assert.equal(capitalInput.value, '100.000.000');

  // Bấm Sửa rồi lưu giá trị mới cho tiền mặt
  const edit1 = openCashEdit();
  assert.ok(edit1.input, 'phai co o nhap data-key="cash" sau khi bam Sua');
  assert.equal(edit1.input.value, '50.000.000');
  edit1.input.value = '25.000.000';
  edit1.form.fire('submit');
  assert.equal(state.data.settings.cash, 25000000);
  // Chưa tự sửa ô capital -> cập nhật theo totalCapital mới (75tr)
  assert.equal(capitalInput.value, '75.000.000');

  // Khi người dùng đã tự gõ ô capital -> không ghi đè khi vẽ lại
  capitalInput.value = '200.000.000';
  capitalInput.fire('input');
  const edit2 = openCashEdit();
  edit2.input.value = '10.000.000';
  edit2.form.fire('submit');
  assert.equal(capitalInput.value, '200.000.000');
});
