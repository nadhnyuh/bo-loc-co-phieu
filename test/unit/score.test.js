import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scoreTicker, grade, labelOf, NO_SCORE } from '../../src/dash/score.js';

// Fake data only.
const SESSION = '2026-09-07';
const days = (n) => Array.from({ length: n }, (_, i) => new Date(Date.parse(SESSION) - (n - 1 - i) * 86400000).toISOString().slice(0, 10));
const candles = (n, f = (i) => 10000 + i * 20) => {
  const close = Array.from({ length: n }, (_, i) => f(i));
  return { date: days(n), open: close, high: close, low: close, close, volume: close.map(() => 1e6) };
};
const good = (o = {}) => ({
  indId: '9500', pe: 9.8, pb: 1.2, evEbitda: 6, peg: 0.7, roe: 20, netMargin: 15, debtEq: 0.4, de: 0.8, cfoProfit: 1.1, cfo: 440, netProfit: 400,
  coreShare: 100, corePe: 9.8, growth5y: 14, div: [{ date: '2026-03-01', pct: 0.1 }],
  gq: { profit: [18, 12, 9, -3, 5, 5, 5, 5] }, cagr: { eps: [10, 12, 14, null, null], profit: [10, 12, 15, null, null] }, yr: { profit: [400, 350, 300, 260, 230], cfo: [440, 380, 320, 280, 240], fcf: [200, 180, -40, 150, 120] }, ...o,
});
const bank = (o = {}) => good({
  indId: '8300', evEbitda: null, netMargin: null, debtEq: null, de: null, cfoProfit: null, cfo: null, coreShare: null, corePe: null,
  npl: 1.2, coverage: 140, nim: 3.5, cir: 35, ldr: 90, ...o,
});
const stock = (t, f = good(), o = {}) => ({ t, ex: 'HOSE', d: candles(260), f, ...o });
const peersOf = (make, o = {}) => ['P1', 'P2', 'P3', 'P4'].map((t) => stock(t, make({ pe: 13.2, pb: 2, evEbitda: 9, netMargin: 10, ...o })));
const data = (stocks) => ({ session: { date: SESSION, closed: true }, market: { vnindex: candles(260, () => 1200) }, stocks });
const run = (s, peers = peersOf(good)) => scoreTicker({ stock: s, dataset: data([s, ...peers]) });
const text = (part) => part.reasons.map((r) => r.text).join('\n');
const about = (part, re) => part.reasons.find((r) => re.test(r.text));
const sound = (r) => {
  for (const p of [r.valuation, r.quality, r.technical]) {
    assert.ok(p.score === null || (p.score >= 0 && p.score <= 10), `score ${p.score}`);
    assert.equal(p.label, labelOf(p.score));
    assert.ok(p.used <= p.total && p.total >= 0);
    if (p.score !== null) assert.ok(p.used >= 3 && p.used >= p.total / 2);
    assert.ok(p.reasons.length > 0, 'always says why');
    for (const x of p.reasons) { assert.ok([true, false, null].includes(x.ok)); assert.doesNotMatch(x.text, /NaN|undefined|null|Infinity|∞|—/); }
  }
};

test('grade runs evenly through 0, 0.6 at the mark, and 1, in both directions', () => {
  assert.deepEqual([4, 5, 15, 25, 99].map((v) => grade(v, 5, 15, 25)), [0, 0, 0.6, 1, 1]);
  assert.deepEqual([5, 4, 2, 0.5, 0].map((v) => grade(v, 4, 2, 0.5)), [0, 0, 0.6, 1, 1]);
  assert.equal(grade(Infinity, 2, 1, 0), 0);
  assert.equal(grade(null, 0, 1, 2), null);
  assert.equal(grade(NaN, 0, 1, 2), null);
});

test('a healthy company: three separate scores, reasons with the real number and the mark', () => {
  const r = run(stock('AAA'));
  sound(r);
  assert.deepEqual(Object.keys(r), ['valuation', 'quality', 'technical']);
  assert.ok(r.valuation.score >= 7, `valuation ${r.valuation.score}`);
  assert.ok(r.quality.score >= 7, `quality ${r.quality.score}`);
  assert.ok(r.technical.score >= 7, `technical ${r.technical.score}`);
  assert.deepEqual([r.valuation.used, r.valuation.total], [5, 5]);
  assert.deepEqual([r.quality.used, r.quality.total], [8, 8]);
  assert.deepEqual([r.technical.used, r.technical.total], [8, 8]);
  assert.deepEqual(about(r.valuation, /^P\/E/), { ok: true, text: 'P/E 9,8, thấp hơn trung vị ngành 13,2' });
  assert.deepEqual(about(r.quality, /^ROE/), { ok: true, text: 'ROE 20,0%, trên mốc 15%' });
  assert.match(text(r.quality), /tăng ở 3\/4 quý gần nhất, mới nhất \+18,0%/);
  assert.match(text(r.valuation), /Cổ tức tiền mặt 12 tháng 6,6% giá, trên mốc 3%/);
  assert.doesNotMatch(text(r.valuation) + text(r.quality) + text(r.technical), /nên mua|nên bán|khuyến nghị/i);
});

test('labels follow the shown score', () => {
  assert.deepEqual([10, 7.5, 7.4, 6, 5.9, 4, 3.9, 0, null].map(labelOf), ['Tốt', 'Tốt', 'Khá', 'Khá', 'Trung bình', 'Trung bình', 'Yếu', 'Yếu', NO_SCORE]);
});

test('missing data lowers `used`, never the score; under half or under 3 there is no score', () => {
  const full = run(stock('AAA')).quality;
  const less = run(stock('AAA', good({ debtEq: null, coreShare: null }))).quality;
  assert.deepEqual([less.used, less.total], [6, 8]);
  assert.ok(Math.abs(less.score - full.score) < 1.5);
  assert.match(text(less), /Chưa có số liệu: nợ vay, tỷ trọng kinh doanh chính/);
  const none = run(stock('AAA', { indId: '9500', roe: 30 }));
  sound(none);
  assert.deepEqual([none.quality.score, none.quality.label, none.quality.used], [null, NO_SCORE, 1]);
  assert.match(none.quality.reasons[0].text, /1\/8 tiêu chí/);
  assert.equal(none.valuation.score, null);
  for (const s of [stock('AAA', undefined, { f: undefined }), stock('AAA', null), null, undefined, {}]) {
    const r = scoreTicker({ stock: s, dataset: data([]) });
    sound(r);
    assert.equal(r.valuation.score, null);
    assert.equal(r.quality.score, null);
  }
  sound(scoreTicker({}));
  sound(scoreTicker());
});

test('a loss-making stock is never cheap: P/E means nothing, no matter how low P/B is', () => {
  for (const o of [{ pe: -5 }, { pe: null }, { pe: 4 }]) {
    const f = good({ pb: 0.3, evEbitda: 2, peg: null, netProfit: -120, corePe: null, coreShare: null, cfoProfit: null, cfo: -50, roe: -8, netMargin: -4, div: null, yr: { profit: [-120, 40, 50, 60, 70] }, cagr: { eps: [null], profit: [null, null, null] }, ...o });
    const r = run(stock('AAA', f));
    sound(r);
    const pe = about(r.valuation, /P\/E/);
    assert.equal(pe.ok, false);
    assert.match(pe.text, /Lỗ 120 tỉ trong 4 quý gần nhất nên P\/E không có nghĩa/);
    assert.ok(r.valuation.score <= 5, `valuation ${r.valuation.score}`);
    assert.ok(r.quality.score < 4);
    assert.match(text(r.quality), /Dòng tiền kinh doanh âm/);
  }
});

const UNEVEN = { profit: [400, 350, 300, 260, 100] }; // one poor year: profit outside the core business is not taken as repeating
test('a low P/E made by one-off profit is read on the core business', () => {
  const plain = run(stock('AAA', good({ pe: 5, corePe: 5 }))).valuation;
  const oneOff = run(stock('AAA', good({ pe: 5, corePe: 20, coreShare: 25, yr: UNEVEN }))).valuation;
  assert.equal(about(plain, /^P\/E/).ok, true);
  assert.deepEqual(about(oneOff, /^P\/E/), { ok: false, text: 'P/E 5,0 nhưng riêng kinh doanh chính là 20,0, cao hơn trung vị ngành 13,2' });
  assert.equal(about(oneOff, /^PEG/).ok, false);
  assert.ok(oneOff.score < plain.score - 2);
  const noCore = run(stock('AAA', good({ pe: 3, corePe: -9, coreShare: -33, yr: UNEVEN }))).valuation;
  assert.equal(about(noCore, /^P\/E/).ok, false);
  assert.match(text(noCore), /kinh doanh chính không có lãi/);
});

test('a bank is scored on bank ratios only', () => {
  const r = run(stock('BNK', bank({ debtEq: 9, cfoProfit: -3 })), peersOf(bank));
  sound(r);
  assert.deepEqual([r.valuation.used, r.valuation.total], [4, 4]);
  assert.equal(r.quality.used, 7);
  assert.match(text(r.quality), /Nợ xấu 1,2%, dưới mốc 2%/);
  assert.match(text(r.quality), /NIM/);
  assert.match(text(r.quality), /CIR/);
  assert.doesNotMatch(text(r.quality), /Nợ vay|Dòng tiền kinh doanh \d|Biên lãi ròng/);
  assert.doesNotMatch(text(r.valuation), /EV\/EBITDA/);
  const bad = run(stock('BNK', bank({ npl: 5, coverage: 40, nim: 1.2, cir: 65, roe: 4 })), peersOf(bank)).quality;
  assert.ok(bad.score < r.quality.score - 4);
});

test('securities and insurance: no debt, cash flow, core profit or EV/EBITDA', () => {
  for (const indId of ['8700', '8500']) {
    const make = (o) => good({ indId, ...o });
    const r = run(stock('SEC', make({ debtEq: 3, cfoProfit: -5, cfo: -900, coreShare: 5, corePe: 200 })), peersOf(make));
    sound(r);
    assert.deepEqual([r.quality.used, r.quality.total], [4, 4]);
    assert.equal(r.valuation.total, 4);
    assert.equal(about(r.valuation, /^P\/E/).ok, true);
    assert.match(text(r.quality), /không chấm nợ vay và dòng tiền/);
  }
});

test('an industry with too few peers: the relative criteria are left out and said so', () => {
  const s = stock('AAA');
  const r = run(s, peersOf(good).slice(0, 2));
  sound(r);
  assert.equal(r.valuation.score, null);
  assert.equal(r.valuation.used, 2);
  assert.match(text(r.valuation), /Chưa đủ 4 mã trong ngành để so: P\/E, P\/B, EV\/EBITDA/);
  assert.equal(r.quality.used, 7); // only the margin needs peers
  assert.ok(r.quality.score !== null);
  sound(run(stock('AAA', good({ indId: null }))));
});

test('scores move little by little', () => {
  const val = (o) => run(stock('AAA', good(o))).valuation.score;
  const qual = (o) => run(stock('AAA', good(o))).quality.score;
  const near = (a, b, what) => assert.ok(Math.abs(a - b) <= 0.3, `${what}: ${a} -> ${b}`);
  for (let pe = 4; pe < 24; pe += 0.5) near(val({ pe, corePe: pe }), val({ pe: pe + 0.1, corePe: pe + 0.1 }), `pe ${pe}`);
  for (const [k, from, to, step] of [['roe', -5, 40, 0.5], ['debtEq', 0, 3, 0.05], ['cfoProfit', -1, 2, 0.05], ['coreShare', -10, 120, 1], ['netMargin', -5, 40, 0.25], ['roic', -5, 30, 0.5]]) {
    for (let v = from; v < to; v += step) {
      if (k === 'coreShare' && v < 50 && v + step >= 50) continue; // the cap below 50% is a step on purpose
      near(qual({ [k]: v }), qual({ [k]: v + step }), `${k} ${v}`);
    }
  }
  for (let s = 100; s > 2; s -= 1) near(val({ pe: 9.8, corePe: 980 / s, coreShare: s, yr: UNEVEN }), val({ pe: 9.8, corePe: 980 / (s - 1), coreShare: s - 1, yr: UNEVEN }), `core share ${s}`);
});

test('better numbers never score lower', () => {
  const q = (o) => run(stock('AAA', good(o))).quality.score;
  assert.ok(q({ roe: 25 }) >= q({ roe: 10 }) && q({ debtEq: 0.1 }) >= q({ debtEq: 1.5 }) && q({ cfoProfit: 1.2 }) >= q({ cfoProfit: 0.2 }));
  const v = (o) => run(stock('AAA', good(o))).valuation.score;
  assert.ok(v({ pb: 0.8 }) >= v({ pb: 3 }) && v({ peg: 0.5 }) >= v({ peg: 1.8 }));
});

test('negative equity: ROE, P/B and debt ratio are not read as good', () => {
  const r = run(stock('AAA', good({ pb: -1.5, de: -4, debtEq: -2, roe: 180 })));
  sound(r);
  assert.equal(about(r.valuation, /Vốn chủ âm/).ok, false);
  assert.equal(about(r.quality, /Vốn chủ âm.*ROE/).ok, false);
  assert.equal(about(r.quality, /Vốn chủ âm.*nợ vay/).ok, false);
});

test('broken and extreme values never reach a score or a text', () => {
  const keys = ['pe', 'pb', 'evEbitda', 'peg', 'roe', 'roic', 'netMargin', 'debtEq', 'cfoProfit', 'cfo', 'netProfit', 'coreShare', 'corePe', 'growth5y', 'npl', 'coverage', 'nim', 'cir'];
  for (const make of [good, bank]) for (const v of [NaN, Infinity, -Infinity, 0, -1e12, 1e12, 'x', undefined, null]) {
    sound(run(stock('AAA', make(Object.fromEntries(keys.map((k) => [k, v]))))));
    for (const k of keys) sound(run(stock('AAA', make({ [k]: v }))));
    sound(run(stock('AAA', make({ gq: { profit: Array(8).fill(v) }, cagr: { eps: [v, v, v], profit: [v, v, v] }, yr: { profit: [v] }, div: v }))));
    for (const o of [{ cfo: Array(5).fill(v) }, { fcf: Array(5).fill(v) }, { profit: Array(5).fill(v) }, { cfo: v, fcf: v, profit: v }]) sound(run(stock('AAA', make({ yr: { ...good().yr, ...o } }))));
    sound(run(stock('AAA', good(), { d: candles(260, (i) => (i % 40 === 39 ? v : 10000)) })));
    const d = candles(260); d.volume = d.volume.map(() => v); d.high = d.high.map(() => v);
    const r = run(stock('AAA', good(), { d }));
    sound(r);
    if (v == null) assert.match(text(r.technical), /Chưa có số liệu: giá trị giao dịch, khối lượng phiên tăng/); // unknown is not 0
  }
});

test('a known but unusable multiple is not called missing', () => {
  const r = run(stock('AAA', good({ evEbitda: -4 }))).valuation;
  assert.deepEqual([r.used, r.total], [4, 5]);
  assert.match(text(r), /Số không dương nên không dùng được: EV\/EBITDA/);
});

test('technical: a rising stock beats a falling one; both name the numbers', () => {
  const up = run(stock('AAA')).technical;
  const down = run(stock('AAA', good(), { d: candles(260, (i) => 20000 - i * 40) })).technical;
  assert.ok(up.score > 7 && down.score < 3, `${up.score} / ${down.score}`);
  assert.match(text(up), /Giá cao hơn MA200 \d+,\d%/);
  assert.match(text(down), /Giá thấp hơn MA200 \d+,\d%/);
  assert.match(text(up), /Bằng đỉnh 52 tuần/);
  assert.match(text(down), /Thấp hơn đỉnh 52 tuần \d+,\d%, quá mốc 15%/);
  assert.match(text(up), /60 phiên qua mạnh hơn VN-Index \d+,\d điểm %/);
  assert.match(text(up), /Giao dịch bình quân 20 phiên \d+,\d tỉ, trên mốc 5 tỉ/);
  const flat = run(stock('AAA', good(), { d: candles(260, () => 10000) })).technical;
  sound({ valuation: flat, quality: flat, technical: flat });
  assert.match(text(flat), /Giá ngang MA50/);
  assert.match(text(flat), /Chưa có số liệu: .*khối lượng phiên tăng/);
});

test('technical: old or short candles are not scored, and the reason is given', () => {
  const old = candles(260); old.date = old.date.map((d) => d.replace('2026', '2025'));
  const stale = run(stock('AAA', good(), { d: old })).technical;
  assert.deepEqual([stale.score, stale.label, stale.used], [null, NO_SCORE, 0]);
  assert.match(stale.reasons[0].text, /Chưa có giá phiên 07\/09\/2026/);
  const short = run(stock('AAA', good(), { d: candles(30) })).technical;
  assert.equal(short.score, null);
  assert.match(short.reasons[0].text, /Mới có 30 phiên giá, cần ít nhất 50/);
  const young = run(stock('AAA', good(), { d: candles(80) })).technical;
  assert.ok(young.score !== null);
  assert.match(text(young), /Chưa đủ phiên giá: MA200, đỉnh 52 tuần/);
  for (const d of [null, {}, { close: [] }, candles(1)]) sound(run(stock('AAA', good(), { d })));
});

test('technical: a stretched price loses its MA20 points and is capped at 6', () => {
  const jump = (pct) => run(stock('AAA', good(), { d: candles(260, (i) => (i < 259 ? 10000 + i * 20 : (10000 + 258 * 20) * (1 + pct / 100))) })).technical;
  const fine = jump(5); const far = jump(12); const over = jump(25);
  assert.equal(about(fine, /cao hơn MA20 /).ok, true);
  assert.match(about(far, /cao hơn MA20 /).text, /bắt đầu xa đường trung bình/);
  assert.match(text(over), /cao hơn MA20 \d+,\d%, đã kéo căng/);
  assert.equal(over.score, 6);
  assert.deepEqual([over.reasons[0].ok, /tối đa 6 điểm/.test(over.reasons[0].text)], [false, true]);
  assert.ok(fine.score > 6);
  assert.doesNotMatch(text(fine), /tối đa/);
});

test('technical: thin trading caps the score at 6, very thin trading at 4', () => {
  const at = (volume) => { const d = candles(260); d.volume = d.volume.map(() => volume); return run(stock('AAA', good(), { d })).technical; };
  assert.equal(at(2e5).score, 6); // about 3 billion a session
  assert.equal(at(3e4).score, 4); // about 0.45 billion
  assert.match(at(3e4).reasons[0].text, /dưới 1 tỉ mỗi phiên nên phần này tối đa 4 điểm/);
  assert.doesNotMatch(text(at(1e6)), /tối đa/);
});

test('quality: mostly non-core profit caps the score at 5; not for a broker', () => {
  const part = (o) => run(stock('AAA', good({ yr: UNEVEN, ...o }))).quality;
  assert.ok(part({ coreShare: 50 }).score > 5);
  assert.equal(part({ coreShare: 49 }).score, 5);
  assert.match(part({ coreShare: 49 }).reasons[0].text, /chỉ 49% lợi nhuận trước thuế nên phần này tối đa 5 điểm/);
  assert.ok(part({ coreShare: 10, indId: '8700' }).score > 5);
});

test('valuation: a low P/B next to a poor ROE is not called cheap', () => {
  const pb = (o) => about(run(stock('AAA', good({ pb: 0.7, ...o }))).valuation, /P\/B/);
  assert.equal(pb({ roe: 20 }).ok, true);
  assert.equal(pb({ roe: 5 }).ok, false);
  assert.match(pb({ roe: 5 }).text, /ROE chỉ 5,0% nên chưa chắc là rẻ/);
  assert.doesNotMatch(pb({ roe: 5, pb: 3 }).text, /ROE/); // already dear: nothing to add
});

test('the counts of passed, middling and weak criteria add up to the ones with data', () => {
  for (const s of [stock('AAA'), stock('BBB', bank()), stock('CCC', good({ roe: 3, debtEq: 3, peg: null })), stock('DDD', null), stock('EEE', good(), { d: null })]) {
    for (const part of Object.values(run(s))) assert.equal(part.passed + part.middling + part.weak, part.used);
  }
});

test('reasons: the strongest plus and the strongest minus come first', () => {
  const r = run(stock('AAA', good({ debtEq: 5 }))).quality;
  assert.equal(r.reasons[0].ok, true);
  assert.equal(r.reasons[1].ok, false);
  assert.match(r.reasons[1].text, /Nợ vay bằng 5,0 lần vốn chủ, trên mốc 1/);
  assert.equal(r.reasons.at(-1).ok !== undefined, true);
});

test('scoring one ticker among 700 stays quick', () => {
  const many = Array.from({ length: 700 }, (_, i) => stock(`T${i}`, good({ indId: String(9000 + (i % 5) * 100), pe: 5 + (i % 30) })));
  const ds = data(many);
  const t0 = performance.now();
  for (let i = 0; i < 20; i++) scoreTicker({ stock: many[i], dataset: ds });
  const each = (performance.now() - t0) / 20;
  assert.ok(each < 50, `${each.toFixed(1)} ms`);
});

test('ROE and ROIC are one criterion; a high ROE on borrowed money loses points', () => {
  const at = (o) => run(stock('AAA', good(o))).quality;
  assert.deepEqual(about(at({ roic: 14 }), /ROE/), { ok: true, text: 'ROE 20,0%, trên mốc 15%; ROIC 14,0%, trên mốc 12%' });
  const thin = at({ roic: 5, debtEq: 1.6 });
  assert.equal(thin.total, 8);
  assert.match(text(thin), /ROIC 5,0%, dưới mốc 12% \(ROE cao một phần nhờ vay nợ\)/);
  assert.ok(thin.score < at({ debtEq: 1.6 }).score);
  assert.match(text(at({ roe: null, roic: 14 })), /^ROIC 14,0%, trên mốc 12%$/m);
  assert.doesNotMatch(text(at({ roic: 14, pb: -1, roe: 90 })), /ROIC/);
  assert.doesNotMatch(text(run(stock('BNK', bank({ roic: 14 })), peersOf(bank)).quality), /ROIC|FCF/);
});

test('cash flow is read over 4 quarters and over the years together', () => {
  const at = (yr, o = {}) => run(stock('AAA', good({ yr: { profit: [400, 350, 300, 260, 230], ...yr }, ...o }))).quality;
  assert.match(text(at({})), /Dòng tiền kinh doanh bằng [\d,]+ lần lợi nhuận, trên mốc 0,8$/m); // no history: as before
  assert.match(text(at({})), /Chưa có số liệu: dòng tiền tự do nhiều năm/);
  assert.match(text(at({ cfo: [440, 380, 320, 280, 120] })), /mốc 0,8; cộng 5 năm bằng 1,0 lần$/m);
  assert.match(text(at({ cfo: [440, 380, 320, null, 1] })), /cộng 3 năm/);
  assert.doesNotMatch(text(at({ cfo: [440, 380, null, 1, 1] })), /cộng \d năm/);
  assert.match(text(at({ cfo: [-900, 100, 100] }, { cfo: -900 })), /âm 900 tỉ trong 4 quý gần nhất; cộng 3 năm âm 700 tỉ/);
  assert.ok(at({ cfo: [440, 0, 0, 0, 0] }).score < at({ cfo: [440, 380, 320, 280, 240] }).score);
});

test('free cash flow over the years: against profit, with the number of good years, and a word on investment', () => {
  const at = (yr) => run(stock('AAA', good({ yr: { profit: [400, 350, 300, 260, 230], cfo: [440, 380, 320, 280, 240], ...yr } }))).quality;
  assert.deepEqual(about(at({ fcf: [300, 250, -40, 214, 200] }), /FCF/), { ok: true, text: 'Dòng tiền tự do (FCF) cộng 5 năm bằng 0,6 lần lợi nhuận, trên mốc 0,3, dương 4/5 năm' });
  const invest = about(at({ fcf: [-300, -250, 40, 14, -20] }), /FCF/);
  assert.equal(invest.ok, false);
  assert.match(invest.text, /âm 516 tỉ, dương 2\/5 năm; tiền kinh doanh vẫn dương nên có thể do đang đầu tư lớn/);
  assert.equal(about(at({ profit: [-9, -9, -9], fcf: [-5, -5, -5] }), /FCF/).ok, false);
  assert.match(text(at({ profit: [-9, -9, -9], fcf: [5, 5, 5] })), /Lợi nhuận cộng dồn không dương nên không so được: dòng tiền tự do nhiều năm/);
  for (let v = -400; v < 500; v += 10) assert.ok(at({ fcf: Array(5).fill(v + 10) }).score >= at({ fcf: Array(5).fill(v) }).score, `fcf ${v}`);
});

test('quality: a razor-thin net margin is never good, even when the industry median is negative', () => {
  const lossPeers = peersOf(good, { netMargin: -5 });
  const thin08 = about(run(stock('AAA', good({ netMargin: 0.8 })), lossPeers).quality, /^Biên lãi ròng/);
  const thin10 = about(run(stock('AAA', good({ netMargin: 1.0 })), lossPeers).quality, /^Biên lãi ròng/);
  const solid = about(run(stock('AAA', good({ netMargin: 6.0 })), lossPeers).quality, /^Biên lãi ròng/);
  assert.equal(thin08.ok, false, `0.8% margin must be weak: ${JSON.stringify(thin08)}`);
  assert.equal(thin10.ok, false, `1.0% margin must be weak: ${JSON.stringify(thin10)}`);
  assert.equal(solid.ok, true, `6.0% margin above negative peers should be good: ${JSON.stringify(solid)}`);
});
