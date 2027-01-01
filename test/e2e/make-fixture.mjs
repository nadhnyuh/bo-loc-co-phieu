// Builds a small fake encrypted package for the browser e2e (fake tickers, fake prices). Never touches the repo tree.
// The data goes through the scanner's real code path: fake TCBS server -> createTcbsClient -> runDaily / runFund ->
// packStocks -> writePackage, so every shape in d.bin / wm.bin / f.bin is what the real scanner writes.
import { openPackage, writePackage } from '../../scanner/package.mjs';
import { runDaily } from '../../scanner/daily.mjs';
import { runFund } from '../../scanner/fundscan.mjs';
import { createMcp, createTcbsClient } from '../../scanner/tcbs.mjs';
import { emptyJournal, recordSession, saveJournal } from '../../scanner/journal.mjs';
import { startFakeTcbs } from '../helpers/fake-tcbs.mjs';
import { packStocks, unpackStocks } from '../../src/shared/pack.js';
import { deriveKey, newSalt } from '../../src/shared/crypto.js';
import { marketOf } from '../../src/ui/loader.js';
import { PRESETS } from '../../src/screener/model.js';
import { closedDivYear } from '../../src/shared/fund.js';

export const PASSPHRASE = 'e2e-test-pass-123';
const ITER = 1000; // fast key derivation; the page reads it from the manifest
const BARS = 260;
const DAY = 86400000;
const noSleep = async () => {};

// Last weekday on or before today (UTC): the fake "session".
function lastWeekday() {
  const n = new Date();
  let t = Date.UTC(n.getUTCFullYear(), n.getUTCMonth(), n.getUTCDate());
  while ([0, 6].includes(new Date(t).getUTCDay())) t -= DAY;
  return t;
}
function weekdaysEnding(end, n) {
  const out = [];
  for (let t = end; out.length < n; t -= DAY) if (![0, 6].includes(new Date(t).getUTCDay())) out.push(new Date(t).toISOString().slice(0, 10));
  return out.reverse();
}

// kind: 'breakout' (matches Breakout T+), 'flat-volume' (no volume spike on the last bar), 'down' (downtrend),
// 'thin' (breakout shape, traded value about 3.2 bn: only the 5 bn threshold of the preset removes it).
function dailySeries(kind, end) {
  const date = weekdaysEnding(end, BARS);
  const open = []; const high = []; const low = []; const close = []; const volume = [];
  let c = kind === 'down' ? 40000 : 20000;
  const base = kind === 'thin' ? 90000 : 600000;
  for (let i = 0; i < BARS; i++) {
    const last = i === BARS - 1;
    const prev = c;
    if (kind === 'down') c *= i % 2 ? 0.995 : 1.004;
    else if (last) c *= 1.02; // breakout bar
    else c *= i % 2 ? 0.995 : 1.009; // zig-zag with an upward drift: RSI stays in the middle
    open.push(Math.round(prev));
    close.push(Math.round(c));
    high.push(Math.round(Math.max(prev, c) * 1.003));
    low.push(Math.round(Math.min(prev, c) * 0.997));
    volume.push(last && kind !== 'flat-volume' ? base * 2 : base + (i % 5) * 1000);
  }
  return { date, open, high, low, close, volume };
}

// Weekly / monthly series. dir > 0 rises, dir < 0 falls (price below its MA50 week).
function coarse(end, n, stepDays, dir) {
  const date = []; const open = []; const high = []; const low = []; const close = []; const volume = [];
  for (let i = 0; i < n; i++) {
    date.push(new Date(end - (n - 1 - i) * stepDays * DAY).toISOString().slice(0, 10));
    const c = 15000 + dir * i * 120 + (i % 3) * 40;
    open.push(c - 50); high.push(c + 100); low.push(c - 100); close.push(c); volume.push(3000000 + i);
  }
  return { date, open, high, low, close, volume };
}

const GOOD = { roe: 0.2, priceToEarning: 12, priceToBook: 2, profitGrowthAvarage: 0.18, payableOnEquity: 0.8, ebitOnInterest: 6, netProfit: 400 };
// Fundamentals payload per ticker. null fund => TCBS knows nothing about the ticker (every field null).
// qFin: [current quarter EPS, same quarter a year earlier EPS].
const fin = (eps) => ({ result: [
  { year: 2026, quarter: 3, roa: 0.05, grossProfitMargin: 0.3, postTaxMargin: 0.1, debtOnEquity: 0.8, earningPerShare: eps[0] },
  { year: 2025, quarter: 3, roa: 0.04, earningPerShare: eps[1] },
] });
// Income statements, newest quarter (2026 Q3) first, 24 quarters. Profit falls 5% a quarter going back, so every quarter grows
// 22.8% on the same quarter a year earlier. BBB's quarter 6 back is 20% higher: the third-newest quarter then grows only 2.3%,
// so BBB passes "profit growth, last 1 quarter >= 10%" but not the same over 4 quarters.
const incQuarters = (fn) => Array.from({ length: 24 }, (_, i) => {
  const k = 2026 * 4 + 2 - i;
  return { year: Math.floor(k / 4), quarter: (k % 4) + 1, ...fn(i) };
});
// Eight quarters of margins and days for AAA (the two quarters of fin() come first), and of the bank's own ratios for HHH.
const marginsOf = (list) => ({ result: [...list.result, ...incQuarters((i) => ({ grossProfitMargin: 0.3 - i / 100, postTaxMargin: 0.1, daysInventory: 60 + i * 5, daysReceivable: 45 })).filter((r) => !list.result.some((x) => x.year === r.year && x.quarter === r.quarter))] });
const bankFin = () => ({ result: incQuarters((i) => ({ netInterestMargin: 0.035 + i / 1000, nonPerformingLoans: 0.012 + i / 1000, provisionOnNonPerformingLoans: 1.5 - i / 20, costToIncome: 0.33, writeoffDebt: 0.004 })) });
const profitOf = (t, i) => 1000 * 0.95 ** i * (t === 'BBB' && i === 6 ? 1.2 : 1);
const incFor = (t, bank) => incQuarters((i) => (bank
  ? { totalOperationIncome: 5000 * 0.97 ** i, shareHolderIncome: profitOf(t, i), provisionExpense: -300 - 20 * i, preProvisionOperatingProfit: 2000 }
  : { revenue: 8000 * 0.97 ** i, shareHolderIncome: profitOf(t, i), operationProfit: (t === 'BBB' ? 400 : 1300) * 0.95 ** i, preTaxProfit: 1250 * 0.95 ** i, postTaxProfit: 1000 * 0.95 ** i }));
// Capital 20,000 bn in every quarter -> ROIC 19.3% (tax 20%).
const balFor = () => incQuarters(() => ({ totalEquity: 15000, shortDebt: 3000, longDebt: 2000, cash: 1000, shortInvest: 1000 }));
// BBB carries two risk flags: the business spends cash, and most of its profit is not from the core business.
const cashFor = (t) => ({ result: incQuarters(() => ({ fromSale: t === 'BBB' ? -100 : 100, investCost: -40 })) });

// avgrs decides the RS condition; ex the exchange scope; w/m: weekly/monthly direction or null (no weekly/monthly bars).
// expected: matches Breakout T+ (HOSE/HNX, 5 bn, RS 60) by construction. quality: matches the Quality preset.
const SPEC = [
  { t: 'AAA', ex: 'HOSE', kind: 'breakout', avgrs: 82, wm: 1, fund: { ratio: GOOD, fin: marginsOf(fin([2000, 1500])) }, expected: true, quality: true },
  { t: 'BBB', ex: 'HNX', kind: 'breakout', avgrs: 75, wm: -1, fund: { ratio: { ...GOOD, roe: 0.08 }, fin: fin([2000, 1500]) }, expected: true, quality: false }, // ROE 8
  { t: 'CCC', ex: 'HOSE', kind: 'flat-volume', avgrs: 80, wm: 1, fund: null, expected: false, quality: false }, // no spike; null fundamentals
  { t: 'DDD', ex: 'HOSE', kind: 'breakout', avgrs: 40, wm: 1, fund: { ratio: GOOD, fin: fin([2000, 1500]) }, expected: false, quality: false }, // RS 40
  { t: 'EEE', ex: 'UPCOM', kind: 'breakout', avgrs: 85, wm: null, fund: { ratio: GOOD, fin: fin([2000, 1500]) }, expected: false, quality: false }, // UPCOM, no weekly/monthly bars
  { t: 'FFF', ex: 'HOSE', kind: 'down', avgrs: 70, wm: 1, fund: { ratio: GOOD, fin: fin([2000, 1500]) }, expected: false, quality: false }, // downtrend
  { t: 'GGG', ex: 'HNX', kind: 'thin', avgrs: 78, wm: 1, fund: { ratio: { ...GOOD, roe: 0.05 }, fin: fin([2000, 1500]) }, expected: false, quality: false }, // 3.2 bn traded
  { t: 'HHH', ex: 'HOSE', kind: 'breakout', avgrs: 45, wm: 1, bank: true, fund: { ratio: { ticker: 'HHH', loanOnDeposit: 0.8, roe: 0.2, priceToEarning: 9, netProfit: 3000 } }, expected: false, quality: false }, // bank, RS 45
];

// Company name / industry per ticker (fake). {} = industry unknown.
const IT = { industry: 'Công nghệ Thông tin', industryIdLevel2: '9500' };
const OVERVIEW = {
  AAA: { shortName: 'Công ty AAA', ...IT },
  BBB: { shortName: 'Công ty BBB', industry: 'Tài nguyên Cơ bản', industryIdLevel2: '1700' },
  HHH: { shortName: 'Ngân hàng HHH', industry: 'Ngân hàng', industryIdLevel2: '8300' },
  DDD: IT,
  FFF: IT,
};

// Large shareholders (fake): AAA has SCIC at 5.67%; BBB only a foreign holder and an individual (state = 0); the rest: no data.
const HOLDERS = {
  AAA: [{ no: 1, ticker: 'SCIC', name: 'Tổng Công ty Đầu Tư Và Kinh Doanh Vốn Nhà Nước - Công ty TNHH', ownPercent: 0.0567 }, { no: 2, ticker: 'AAA', name: 'Khác', ownPercent: 0.9 }],
  BBB: [{ no: 1, ticker: 'NAWA', name: 'Nawa Holdings', ownPercent: 0.2 }, { no: 2, ticker: 'BBB', name: 'Nguyễn Văn B', ownPercent: 0.1 }],
};

// Dividends by financial year (fake), relative to the newest closed dividend year C: AAA paid 12% cash and 10% stock for C..C-2;
// BBB paid 10% stock only for C (so it passes "stock dividend, last 1 year >= 5%" but not the 3-year version).
const dividendsFor = (t, C) => {
  const row = (cashYear, issueMethod, pct) => ({ cashYear, issueMethod, cashDividendPercentage: pct, exerciseDate: `01/06/${String(cashYear + 1).slice(2)}` });
  if (t === 'AAA') return [0, 1, 2].flatMap((i) => [row(C - i, 'cash', 0.12), row(C - i, 'share', 0.1)]);
  if (t === 'BBB') return [row(C, 'share', 0.1)];
  return [];
};

// Foreign net value: 70 days, newest first-ish (shuffled order like TCBS), value depends on the key so rows differ.
const FOREIGN_SEED = { HOSE: 3, HNX: -2, UPCOM: 1, 8300: -5, 9500: 4, 1700: 2 };
export function foreignPayload(a) {
  const k = FOREIGN_SEED[a.exchange !== 'ALL' ? a.exchange : a.industry] ?? 0;
  const data = Array.from({ length: 70 }, (_, i) => {
    const d = new Date(Date.UTC(2026, 0, 1 + i));
    return { v: k * (1 + (i % 3)) * 1e9, av: 0, t: `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/26` };
  }).reverse();
  return { e: a.exchange, i: a.industry, t: '1M', data: k === 0 ? [] : data };
}

// Per-ticker foreign net (getVolumeAndForeign): 65 calendar days ending at `end`, shuffled newest first; AAA buys, BBB sells, others have no data.
const NET_SIGN = { AAA: 1, BBB: -1 };
export function volumeForeignPayload(ticker, end) {
  const k = NET_SIGN[ticker] ?? 0;
  const list = Array.from({ length: 65 }, (_, i) => {
    const d = new Date(end - (64 - i) * 86400000);
    const dd = `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${d.getUTCFullYear()}`;
    return { ticker, foreignBuy: 1, foreignSell: -1, netForeignVol: k * 100000 * (1 + (i % 3)), accNetFVol: 0, totalVolume: 1, rsRank: 1, dateReport: dd };
  }).reverse();
  return { listVolumeForeignInfoDto: k === 0 ? [] : list };
}

export const EXPECTED_BREAKOUT = SPEC.filter((s) => s.expected).map((s) => s.t).sort();
export const EXPECTED_QUALITY = SPEC.filter((s) => s.quality).map((s) => s.t).sort();

// The signal journal as the scanner would have written it on these sessions (counted back from the newest one), recorded by its
// real code from the same candles cut short. These things are put in by hand: a ticker the package no longer has (ZZZ), one
// session with a known market P/E and one without any (as the first scans wrote it), and one filter whose conditions were
// different on the oldest session.
const JOURNAL_BACK = [30, 12, 8, 7, 6, 1, 0];
export const JOURNAL_PE = { v: 13.24, n: 380 };
function fakeJournal(dataset) {
  const cut = (d, k) => (k === 0 ? d : Object.fromEntries(Object.entries(d).map(([key, v]) => [key, v.slice(0, -k)])));
  let journal = emptyJournal();
  for (const k of JOURNAL_BACK) {
    const vnindex = cut(dataset.market.vnindex, k);
    const presets = k === 30 ? PRESETS.map((p) => (p.id === 'minervini' ? { ...p, conditions: p.conditions.slice(0, 3) } : p)) : PRESETS;
    journal = recordSession(journal, {
      dataset: { ...dataset, session: { date: vnindex.date.at(-1), closed: true }, market: { ...marketOf(vnindex), vnindex, foreign: null }, stocks: dataset.stocks.map((s) => ({ ...s, d: cut(s.d, k) })) },
      presets, loaded: dataset.loaded, universe: dataset.universe, nowMs: Date.parse(vnindex.date.at(-1)) + 9 * 3600 * 1000,
    });
  }
  const day = journal.days[JOURNAL_BACK.indexOf(8)];
  const key = Object.keys(day.hits).find((k) => journal.sets[k].id === 'minervini');
  day.hits[key].t = `${day.hits[key].t} ZZZ`.trim();
  day.pe = JOURNAL_PE;
  delete journal.days[JOURNAL_BACK.indexOf(1)].pe;
  return { journal, peSession: day.s };
}

// opts.passphrase, opts.omit (tickers left out of the package: lets a second package differ from the first);
// opts.stale (tickers without a candle of the package session: halted, or moving to another exchange);
// opts.divs ({ ticker: dividend rows as TCBS sends them } instead of the usual ones);
// opts.journalPass: write journal.bin with another passphrase and salt, as after a passphrase change; null = no journal.bin.
export async function makeFixture(dir, { passphrase = PASSPHRASE, omit = [], journalPass = passphrase, stale = [], divs = {} } = {}) {
  const spec = SPEC.filter((s) => !omit.includes(s.t));
  const by = new Map(spec.map((s) => [s.t, s]));
  const end = lastWeekday();
  const nowMs = end + 9 * 3600 * 1000; // 16:00 ICT of the session day: the session is closed
  const iso = (d) => `${d}T00:00:00.000Z`;
  const bars = (s) => s.date.map((d, i) => ({ tradingDate: iso(d), open: s.open[i], high: s.high[i], low: s.low[i], close: s.close[i], volume: s.volume[i] }));
  const vn = dailySeries('breakout', end);
  const unitBars = (t, res) => {
    const s = by.get(t);
    if (res === 'D') return bars(dailySeries(s.kind, end)).slice(0, stale.includes(t) ? -1 : undefined);
    if (s.wm === null) return []; // the real client turns this into an 'empty' failure: the ticker keeps D only
    return bars(res === 'W' ? coarse(end, 60, 7, s.wm) : coarse(end, 24, 30, s.wm));
  };
  const SNAP = Object.fromEntries(['HOSE', 'HNX', 'UPCOM'].map((ex) => [ex, spec.filter((s) => s.ex === ex).map((s) => ({ t: s.t, val: 1e9 * 22, avgrs: s.avgrs, mc: 5e12 }))]));

  const fake = await startFakeTcbs({ fixtures: {
    getMarketVolatility: (a) => ({ data: [{ data: SNAP[a.exchange] }] }),
    getLongTermCandleChart: (a) => ({ ticker: a.ticker, data: a.ticker === 'VNINDEX' ? bars(vn) : unitBars(a.ticker, a.resolution) }),
    getStockRatio: (a) => ({ ticker: a.ticker, ...by.get(a.ticker).fund?.ratio }),
    getFinancialRatioForNonBank: (a) => by.get(a.ticker).fund?.fin ?? { result: [] },
    getFinancialRatioForBank: (a) => by.get(a.ticker).fund?.fin ?? bankFin(),
    getIncomeStatementForNonBank: (a) => (by.get(a.ticker).fund ? { result: incFor(a.ticker, false) } : { result: [] }),
    getBalanceSheetForNonBank: (a) => (by.get(a.ticker).fund ? { result: balFor() } : { result: [] }),
    getIncomeStatementForBank: (a) => ({ result: incFor(a.ticker, true) }),
    getCashFlowForNonBank: (a) => (by.get(a.ticker).fund ? cashFor(a.ticker) : { result: [] }),
    getDividendPaymentHistories: (a) => ({ listDividendPaymentHis: divs[a.ticker] ?? dividendsFor(a.ticker, closedDivYear(new Date(end).toISOString().slice(0, 10))) }),
    getLargeShareHolders: (a) => ({ listShareHolder: HOLDERS[a.ticker] ?? [] }),
    getTickerOverview: (a) => OVERVIEW[a.ticker] ?? {},
    getMarketForeignVal: (a) => foreignPayload(a),
    getVolumeAndForeign: (a) => volumeForeignPayload(a.ticker, end),
  } });
  let daily; let fund;
  try {
    const client = createTcbsClient(createMcp({ accessToken: 'fake-access', endpoint: `${fake.url}/mcp/` }));
    daily = await runDaily({ client, nowMs, sleep: noSleep });
    fund = await runFund({ client, tickers: daily.stocks.map((s) => s.t), nowMs, sleep: noSleep });
  } finally { await fake.close(); }

  const peHist = daily.market.vnindex.date.slice(-6).map((s, i) => ({ s, v: Number((12.4 + i * 0.2).toFixed(2)), n: 375 + i }));
  const dPacked = packStocks(daily.stocks, ['d'], { ...daily.market, peHist });
  const wmPacked = packStocks(daily.stocks, ['w', 'm']);
  const o = await openPackage({ dir, passphrase, iter: ITER });
  const manifest = await writePackage({
    dir, key: o.key, salt: o.salt,
    manifest: { ...o.manifest, session: daily.session.date, closed: daily.session.closed, scannedAt: Date.now(), fundAt: Date.now(), universe: daily.universe, loaded: daily.loaded },
    files: { d: dPacked, wm: wmPacked, f: fund.f },
  });

  // What the page builds from the same files, as screen()-ready datasets (the Node side of the cross-checks).
  const dd = unpackStocks(dPacked);
  const wmBy = new Map(unpackStocks(wmPacked).stocks.map((s) => [s.t, s]));
  const make = (withWM) => ({
    session: { date: daily.session.date, closed: daily.session.closed },
    stocks: dd.stocks.map((s) => ({ ...s, ...(withWM ? { w: wmBy.get(s.t)?.w, m: wmBy.get(s.t)?.m } : {}), f: fund.f[s.t] })),
    market: { ...marketOf(dd.market.vnindex), vnindex: dd.market.vnindex, foreign: dd.market.foreign ?? null, peHist: dd.market.peHist ?? null },
    universe: daily.universe, loaded: daily.loaded, hasWM: withWM,
  });
  const { journal, peSession } = fakeJournal(make(true));
  if (journalPass !== null) {
    const salt = journalPass === passphrase ? o.salt : newSalt();
    await saveJournal({ dir, key: await deriveKey(journalPass, salt, ITER), salt, iter: ITER, journal });
  }
  return {
    journal, peSession, manifest, passphrase, expected: EXPECTED_BREAKOUT, expectedQuality: EXPECTED_QUALITY,
    dataset: make(false), datasetWM: make(true),
  };
}
