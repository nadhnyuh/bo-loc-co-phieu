import test from 'node:test';
import assert from 'node:assert/strict';
import { scoreTicker } from '../../src/dash/score.js';
import { riskFlags } from '../../src/dash/flags.js';

const SESSION = '2026-09-07';
const candles = (n) => ({ date: Array.from({ length: n }, (_, i) => `2026-01-${String((i % 28) + 1).padStart(2, '0')}`), open: Array.from({ length: n }, () => 10000), high: Array.from({ length: n }, () => 10000), low: Array.from({ length: n }, () => 10000), close: Array.from({ length: n }, () => 10000), volume: Array.from({ length: n }, () => 1e6) });
const bank = (o = {}) => ({
  indId: '8300', pe: 8, pb: 2.2, peg: 0.8, roe: 18, npl: 1.2, coverage: 140, nim: 3.5, cir: 35, ldr: 80, provRate: 40,
  div: [{ date: '2026-03-01', pct: 0.1 }],
  gq: { profit: [10, 10, 10, 10] },
  cagr: { eps: [10, 10, 10], profit: [10, 10, 10] },
  yr: { profit: [400, 350, 300, 260, 230] },
  ...o,
});
const stock = (t, f, d = candles(260)) => ({ t, ex: 'HOSE', d, f });
const peersOf = (make, o = {}) => ['P1', 'P2', 'P3', 'P4'].map((t) => stock(t, make({ pe: 10, pb: 1.5, ...o })));
const data = (stocks) => ({ session: { date: SESSION, closed: true }, market: { vnindex: candles(260) }, stocks });
const run = (s, peers = peersOf(bank)) => scoreTicker({ stock: s, dataset: data([s, ...peers]) });

test('B1: Bank valuation avoids unfair penalty when ROE is high and P/B is above median', () => {
  const f = bank({ pb: 2.2, roe: 18 });
  const s = stock('VCB', f);
  const r = run(s);
  assert.equal(r.valuation.score, 7.6);
  assert.match(r.valuation.reasons.find((r) => r.text.includes('ROE cao')).text, /ROE cao/);
});

test('B1: Bank risk flags trigger on high LDR (>= 85%) and high provRate (>= 60%)', () => {
  const fNormal = bank({ ldr: 80, provRate: 50 });
  assert.deepEqual(riskFlags(stock('BNK', fNormal)), []);

  const fHigh = bank({ ldr: 88, provRate: 65 });
  const flags = riskFlags(stock('BNK', fHigh));
  assert.equal(flags.length, 2);
  assert.equal(flags[0].id, 'ldr');
  assert.match(flags[0].text, /LDR/);
  assert.equal(flags[1].id, 'provRate');
  assert.match(flags[1].text, /provRate/);
});

test('B2: Finance (securities/insurance 8500/8700) triggers leverage risk flag when debtEq > 2', () => {
  const fSafe = { indId: '8500', debtEq: 1.5 };
  assert.deepEqual(riskFlags(stock('SEC', fSafe)), []);

  const fRisky = { indId: '8500', debtEq: 2.5 };
  const flags = riskFlags(stock('SEC', fRisky));
  assert.equal(flags.length, 1);
  assert.equal(flags[0].id, 'leverage');
  assert.match(flags[0].text, /Debt\/Equity/);
});
