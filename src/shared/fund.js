// Pure fundamentals maths shared by the scanner and the static UI.
// Inputs are TCBS payloads (ratios are fractions, money is in billion VND).
// No network, no Node-only APIs.
import { stateOwnership, orgOwnership, MAX_HOLDERS } from './state-own.js';

const num = (x) => (typeof x === 'number' && Number.isFinite(x) ? x : null);
const scale = (x, k) => { const n = num(x); return n === null ? null : n * k; };
const rows = (x) => (Array.isArray(x) ? x : Array.isArray(x?.result) ? x.result : []);

export function isBank(ratio) {
  return !!ratio && (ratio.loanOnDeposit != null || ratio.badDebtPercentage != null);
}

// ICB level-2 codes of insurers (8500) and securities / other financial services (8700).
export const FINANCE = new Set(['8500', '8700']);
const NO_DAYS = new Set([...FINANCE, '8600']); // real estate: projects take years, so inventory and receivable days say little
const NO_SERIES = () => Array(GQ_LEN).fill(null);
// Blanks the numbers that mean nothing for the record's industry. Run again when the industry is only known later. Changes and returns rec.
export function dropByIndustry(rec) {
  if (FINANCE.has(rec.indId)) { rec.roic = null; rec.netDebtEq = null; rec.gq.roic = NO_SERIES(); }
  if (NO_DAYS.has(rec.indId) && rec.gq.dInv) { rec.gq.dInv = NO_SERIES(); rec.gq.dRec = NO_SERIES(); }
  return rec;
}

// 'DD/MM/YY' -> 'YYYY-MM-DD'. Two-digit years are read as 20yy by convention
// ('99' -> 2099): TCBS only lists recent payments, so 19yy never occurs.
export function parseDivDate(s) {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/.exec(String(s ?? '').trim());
  if (!m) return null;
  const y = m[3].length === 2 ? `20${m[3]}` : m[3];
  return `${y}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
}

const dayNum = (iso) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso ?? ''));
  return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) / 86400000 : null;
};

// Cash dividends paid in the 365 days up to and including the session (so an
// annual payment on the same date is not counted twice), as a % of the latest
// close. pct is a fraction of the 10,000 VND par value.
// firstBarIso: first trading day when the stock listed inside the data window.
// TCBS lists pre-listing payments with placeholder dates (31/12/yy); those are
// dropped, since no market price existed then. null keeps every payment.
// Sum of pct over (session - days, session], or null without rows or session.
function windowSum(rows, sessionIso, firstBarIso, days) {
  if (!Array.isArray(rows)) return null;
  const end = dayNum(sessionIso);
  if (end === null) return null;
  const start = Math.max(end - days, (dayNum(firstBarIso) ?? -Infinity) - 1);
  let sum = 0;
  for (const d of rows) {
    const t = dayNum(d?.date);
    const p = num(d?.pct);
    if (t !== null && p !== null && t <= end && t > start) sum += p;
  }
  return sum;
}

// Equity below zero: ROE and every ratio over equity then has a sign that says nothing (a loss over a deficit is a "high" ROE).
export const negativeEquity = (f) => [f?.pb, f?.de, f?.debtEq].some((x) => Number.isFinite(x) && x < 0);

export function divYield(div, lastClose, sessionIso, firstBarIso = null) {
  const px = num(lastClose);
  if (px === null || px <= 0) return null;
  const sum = windowSum(div, sessionIso, firstBarIso, 365);
  return sum === null ? null : (sum * 10000) / px * 100;
}

// Stock dividends as TCBS lists them (bonus shares issued from equity are often missing there) in the 3 years
// (1095 days) up to the session, in % of shares held: 0.15 -> 15. Same listing rule.
export function shareDiv(divShare, sessionIso, firstBarIso = null) {
  const sum = windowSum(divShare, sessionIso, firstBarIso, 1095);
  return sum === null ? null : sum * 100;
}

// First bar of a daily series that is shorter than the fetch window (the stock
// listed inside it), else null. Feeds divYield's firstBarIso.
export const LISTING_WINDOW = 250;
export function listedSince(d) {
  return d && Array.isArray(d.date) && d.date.length > 0 && d.date.length < LISTING_WINDOW ? d.date[0] : null;
}

// Newest first; same quarter one year earlier, matched by year/quarter.
function epsGrowth(fin) {
  const cur = fin[0];
  if (!cur) return null;
  const prev = fin.find((r) => r.year === cur.year - 1 && r.quarter === cur.quarter);
  const a = num(cur.earningPerShare);
  const b = num(prev?.earningPerShare);
  if (a === null || b === null || b <= 0) return null;
  return (a / b - 1) * 100;
}

// 4 newest consecutive quarters, all values finite; otherwise nulls.
function cashFlow(cash, netProfit) {
  const none = { cfo: null, fcf: null, cfoProfit: null };
  const r = cash.slice(0, 4);
  if (r.length < 4) return none;
  let idx = r[0].year * 4 + r[0].quarter;
  let cfo = 0;
  let fcf = 0;
  for (const q of r) {
    const here = q.year * 4 + q.quarter;
    const a = num(q.fromSale);
    const c = num(q.investCost);
    if (here !== idx || a === null || c === null) return none;
    idx -= 1;
    cfo += a;
    fcf += a + c;
  }
  return { cfo, fcf, cfoProfit: netProfit !== null && netProfit > 0 ? cfo / netProfit : null };
}

// ---- Growth by quarter / by year (gq, cagr) ----
// Quarters are matched by (year, quarter), never by array position: a quarter TCBS left out is a hole (null), not a shift.
export const GQ_LEN = 8; // quarters kept per series, newest first
export const CAGR_YEARS = 5;
const qIndex = (r) => (num(r?.year) !== null && Number.isInteger(r.quarter) && r.quarter >= 1 && r.quarter <= 4 ? r.year * 4 + r.quarter - 1 : null);
const validQuarter = (last) => Boolean(last && Number.isInteger(last.y) && last.y >= 1900 && last.y <= 2200 && Number.isInteger(last.q) && last.q >= 1 && last.q <= 4);

// { y: 2026, q: 3 } -> 'Q3/26', or null when unusable.
export function formatQuarter(last) {
  return validQuarter(last) ? `Q${last.q}/${String(last.y).slice(-2)}` : null;
}

// Oldest to newest quarter labels ending at `last`: quarterLabels({ y: 2026, q: 3 }, 8) -> ['Q4/24', ..., 'Q3/26'].
export function quarterLabels(last, len = GQ_LEN) {
  if (!validQuarter(last) || !Number.isInteger(len) || len <= 0) return null;
  const end = last.y * 4 + last.q - 1;
  return Array.from({ length: len }, (_, i) => {
    const idx = end - (len - 1 - i);
    const y = Math.floor(idx / 4);
    const q = (idx % 4) + 1;
    return `Q${q}/${String(y).slice(-2)}`;
  });
}

function latestQuarter(list) {
  let best = null;
  let top = -Infinity;
  for (const r of list) {
    const k = qIndex(r);
    if (k === null || !Number.isInteger(r.year)) continue;
    if (k > top) { top = k; best = { y: r.year, q: r.quarter }; }
  }
  return best;
}

const round2 = (x) => (x === null ? null : Math.round(x * 100) / 100);

// field values by quarter index; the newest quarter that carries any row is the anchor.
function quarterly(list, pick) {
  const by = new Map();
  let top = null;
  for (const r of list) {
    const k = qIndex(r);
    if (k === null) continue;
    if (top === null || k > top) top = k;
    const v = num(pick(r));
    if (v !== null && !by.has(k)) by.set(k, v);
  }
  return { by, top };
}
const at = (s, back) => (s.top === null ? null : s.by.get(s.top - back) ?? null);
// Capital put in over the last 4 quarters, in % of the equity they started with: book value per share now - then - EPS of those 4 quarters.
// An estimate: cash dividends make it lower, a merger can make it higher.
function newCapital(bvps, eps) {
  const [now, then, earned] = [at(bvps, 0), at(bvps, 4), at(eps, 0)]; // TCBS gives the EPS of 4 quarters
  return now === null || then === null || earned === null || then <= 0 ? null : round2((now - then - earned) / then * 100);
}
// Growth of x over the same quarter a year earlier, in %. Null when either end is missing or the base is not positive.
const yoy = (cur, prev) => (cur === null || prev === null || prev <= 0 ? null : (cur / prev - 1) * 100);
// Sum of 4 consecutive quarters ending `back` quarters before the newest; null if any is missing.
function ttm(s, back) {
  let sum = 0;
  for (let j = 0; j < 4; j++) { const v = at(s, back + j); if (v === null) return null; sum += v; }
  return sum;
}
// ROIC in % for each of the GQ_LEN newest income-statement quarters, newest first: after-tax operating profit of the 4 quarters ending
// there over the average invested capital (total equity + short and long debt) of that quarter and the one 4 back.
// Cash is NOT subtracted: for a cash-rich, debt-free company that would leave almost no capital and a meaningless ROIC of hundreds
// of %. Tax is the effective rate of the same 4 quarters, kept within 0-50%, and 20% (the standard rate) when it cannot be read. A value is null when any quarter or figure it needs is missing.
const TAX_DEFAULT = 0.2;
const TAX_MAX = 0.5;
const optNum = (x) => (x == null ? 0 : num(x));
function roicOf(inc, bal) {
  const op = quarterly(inc, (r) => r.operationProfit);
  const pre = quarterly(inc, (r) => r.preTaxProfit);
  const post = quarterly(inc, (r) => r.postTaxProfit);
  const capital = quarterly(bal, (r) => {
    const equity = num(r.totalEquity);
    const short = optNum(r.shortDebt);
    const long = optNum(r.longDebt);
    return equity === null || short === null || long === null ? null : equity + short + long;
  }).by;
  return range(GQ_LEN).map((i) => {
    const profit = ttm(op, i);
    const now = capital.get(op.top - i) ?? null;
    const then = capital.get(op.top - i - 4) ?? null;
    if (profit === null || now === null || then === null || now <= 0 || then <= 0) return null;
    const [before, after] = [ttm(pre, i), ttm(post, i)];
    const tax = before === null || after === null || before <= 0 ? TAX_DEFAULT : Math.min(Math.max(1 - after / before, 0), TAX_MAX);
    return round2(((profit > 0 ? profit * (1 - tax) : profit) / ((now + then) / 2)) * 100);
  });
}
const cagrOf = (end, start, n) => (end === null || start === null || start <= 0 || end <= 0 ? null : ((end / start) ** (1 / n) - 1) * 100);
const range = (n) => Array.from({ length: n }, (_, i) => i);

// -> { gq: {eps, profit, revenue, roe, gm, nm}: 8 values each, newest first; cagr: {eps, profit, revenue}: 5 values for n = 1..5 }
function growthSeries(fin, inc, bank) {
  const eps = quarterly(fin, (r) => r.earningPerShare);
  const roe = quarterly(fin, (r) => r.roe);
  const gm = quarterly(fin, (r) => r.grossProfitMargin);
  const nm = quarterly(fin, (r) => r.postTaxMargin);
  const profit = quarterly(inc, (r) => r.shareHolderIncome);
  const revenue = quarterly(inc, (r) => (bank ? r.totalOperationIncome : r.revenue));
  const growth = (s) => range(GQ_LEN).map((i) => round2(yoy(at(s, i), at(s, i + 4))));
  const level = (s) => range(GQ_LEN).map((i) => round2(scale(at(s, i), 100)));
  const none = () => Array(GQ_LEN).fill(null);
  const years = (s, useTtm) => range(CAGR_YEARS).map((j) => round2(useTtm
    ? cagrOf(ttm(s, 0), ttm(s, 4 * (j + 1)), j + 1)
    : cagrOf(at(s, 0), at(s, 4 * (j + 1)), j + 1)));
  return {
    gq: { eps: growth(eps), profit: growth(profit), revenue: growth(revenue), roe: level(roe), gm: bank ? none() : level(gm), nm: bank ? none() : level(nm) },
    cagr: { eps: years(eps, false), profit: years(profit, true), revenue: years(revenue, true) },
  };
}

// Quarter series of a bank, in %. provRate: provision expense on profit before it, 4-quarter totals, as one quarter swings a lot.
// TCBS sends the expense as a negative number; a reversal gives a negative rate.
function bankSeries(fin, inc) {
  const pct = (key) => { const s = quarterly(fin, (r) => r[key]); return range(GQ_LEN).map((i) => round2(scale(at(s, i), 100))); };
  const cost = quarterly(inc, (r) => r.provisionExpense);
  const before = quarterly(inc, (r) => r.preProvisionOperatingProfit);
  const provRate = range(GQ_LEN).map((i) => {
    const [c, p] = [ttm(cost, i), ttm(before, i)];
    return c === null || p === null || p <= 0 ? null : round2(-c / p * 100 + 0);
  });
  return { npl: pct('nonPerformingLoans'), coverage: pct('provisionOnNonPerformingLoans'), nim: pct('netInterestMargin'), cir: pct('costToIncome'), provRate, writeoff: pct('writeoffDebt') };
}
// Days of inventory and of receivables, as TCBS computes them.
function daySeries(fin) {
  const days = (key) => { const s = quarterly(fin, (r) => r[key]); return range(GQ_LEN).map((i) => { const v = at(s, i); return v === null || v < 0 ? null : round2(v); }); };
  return { dInv: days('daysInventory'), dRec: days('daysReceivable') };
}
// (loans - cash - short-term investments) / equity at the newest quarter; negative = more cash than loans. null when a part is missing.
function netDebtOnEquity(bal) {
  const s = quarterly(bal, (r) => {
    const equity = num(r.totalEquity);
    const cash = num(r.cash);
    const short = optNum(r.shortDebt);
    const long = optNum(r.longDebt);
    const invest = optNum(r.shortInvest);
    return [equity, cash, short, long, invest].includes(null) || equity <= 0 ? null : (short + long - cash - invest) / equity;
  });
  return round2(at(s, 0));
}

const clean = (x, max) => {
  if (typeof x !== 'string') return null;
  const t = x.trim();
  return t ? t.slice(0, max) : null;
};

const foreignPct = (x) => { const v = num(x); return v === null || v < 0 || v > 1 ? null : Math.round(v * 10000) / 100; };

// Company name, level-2 industry and foreign ownership from getTickerOverview; anything unusable becomes null.
export function overviewFields(ov) {
  const o = ov && typeof ov === 'object' ? ov : {};
  return {
    name: clean(o.shortName, 80),
    ind: clean(o.industry, 60),
    // TCBS sends ICB 0500 (Dầu khí) as '500': pad 3-digit codes back to 4.
    indId: typeof o.industryIdLevel2 === 'string' && /^\d{3,4}$/.test(o.industryIdLevel2) ? o.industryIdLevel2.padStart(4, '0') : null,
    // Foreign ownership: TCBS sends a ratio 0-1; kept in % (2 decimals). Anything outside 0-1 is not trusted.
    foreign: foreignPct(o.foreignPercent),
  };
}

// Dividends by financial year (cashYear = the year the dividend is for, not the payment date), in % of the 10,000 VND par value:
// { [year]: { cash, stock } }, the newest DIV_YEARS years that have any row (the running year, a year not closed yet, and the 5 a filter can ask for). Several payments of one year add up.
// Rows without a usable cashYear or rate are dropped. null when there is no dividend list at all.
export const DIV_YEARS = 7;
// The newest financial year whose dividends count as settled at `session` (YYYY-MM-DD). Companies vote the dividend of year Y at the
// spring meeting of Y + 1, so before 1 July last year is still open: counting it would read "not paid yet" as "paid nothing".
// The 1 July cut is a convention, not a TCBS field. null without a usable session.
export function closedDivYear(session) {
  const m = /^(\d{4})-(\d{2})/.exec(String(session ?? ''));
  return m ? Number(m[1]) - (Number(m[2]) >= 7 ? 1 : 2) : null;
}
function divByYearOf(divRaw) {
  if (!Array.isArray(divRaw)) return null;
  const by = new Map();
  for (const d of divRaw) {
    const y = typeof d?.cashYear === 'string' && /^\d{4}$/.test(d.cashYear.trim()) ? Number(d.cashYear) : d?.cashYear;
    const pct = num(d?.cashDividendPercentage);
    if (!Number.isInteger(y) || y < 1900 || y > 2200 || pct === null) continue;
    const key = d.issueMethod === 'cash' ? 'cash' : d.issueMethod === 'share' || d.issueMethod === 'stock' ? 'stock' : null;
    if (key === null) continue;
    const e = by.get(y) ?? { cash: 0, stock: 0 };
    e[key] += pct * 100;
    by.set(y, e);
  }
  const out = {};
  for (const y of [...by.keys()].sort((a, b) => b - a).slice(0, DIV_YEARS).sort((a, b) => a - b)) {
    out[y] = { cash: round2(by.get(y).cash), stock: round2(by.get(y).stock) };
  }
  return out;
}

// getLargeShareHolders payload (or its list) -> { stateOwn, stateHolders, orgOwn, orgHolders }: nulls without usable data.
function ownershipFields(holders, stockTicker) {
  const list = Array.isArray(holders) ? holders : holders?.listShareHolder;
  const own = stateOwnership(list);
  const org = orgOwnership(list, stockTicker);
  if (!own && !org) return { stateOwn: null, stateHolders: null, orgOwn: null, orgHolders: null };
  const top = own
    ? [...own.holders].sort((a, b) => b.pct - a.pct).slice(0, MAX_HOLDERS)
      .map((x) => ({ name: x.name.slice(0, 100), pct: x.pct }))
    : null;
  return {
    stateOwn: own ? own.pct : null,
    stateHolders: top,
    orgOwn: org ? org.pct : null,
    orgHolders: org ? org.holders : null,
  };
}

// Sort rows newest-first by (year, quarter) without mutating input; rows without valid quarter stay at the end.
function newestFirst(list) {
  return list.slice().sort((a, b) => (qIndex(b) ?? -Infinity) - (qIndex(a) ?? -Infinity));
}
const newerQuarter = (a, b) => {
  if (!a) return b;
  if (!b) return a;
  return (a.y * 4 + a.q) >= (b.y * 4 + b.q) ? a : b;
};
const alignTo = (arr, srcLast, targetLast) => {
  if (!arr || !srcLast || !targetLast) return arr;
  const lag = (targetLast.y * 4 + targetLast.q) - (srcLast.y * 4 + srcLast.q);
  if (lag <= 0) return arr;
  if (lag >= GQ_LEN) return NO_SERIES();
  return [...Array(lag).fill(null), ...arr.slice(0, GQ_LEN - lag)];
};

// PEG = P/E divided by the 3-year EPS growth (% a year). Only when both are positive; else null.
const pegOf = (pe, g3) => (pe !== null && g3 !== null && pe > 0 && g3 > 0 ? round2(pe / g3) : null);

export function computeFund({ ratio, fin, cash, div, ov, inc, bal, holders } = {}, nowMs) {
  const r = ratio || {};
  const bank = isBank(r);
  const finRows = newestFirst(rows(fin));
  const incRows = rows(inc);
  const q = finRows[0] || {};
  const netProfit = num(r.netProfit);
  const cashRows = bank ? [] : newestFirst(rows(cash));
  const cf = bank ? { cfo: null, fcf: null, cfoProfit: null } : cashFlow(cashRows, netProfit);
  const pe = num(r.priceToEarning);
  const growth = growthSeries(finRows, incRows, bank);
  const roic = bank ? NO_SERIES() : roicOf(incRows, rows(bal));
  const own = bank ? bankSeries(finRows, incRows) : daySeries(finRows);
  // Revenue of the 4 newest consecutive quarters (bank: total operating income), billion VND; null if one is missing.
  const revenue = ttm(quarterly(incRows, (x) => (bank ? x.totalOperationIncome : x.revenue)), 0);
  // Core profit (pre-tax): operating profit minus interest, 4 newest quarters. Non-bank only; any missing quarter -> null.
  const core = bank ? null : round2(ttm(quarterly(incRows, (x) => (num(x.operationProfit) === null ? null : x.operationProfit - Math.abs(num(x.interestExpense) ?? 0))), 0));
  const preTax = bank ? null : ttm(quarterly(incRows, (x) => x.preTaxProfit), 0);
  const profitSeries = quarterly(incRows, (x) => x.shareHolderIncome);
  // Cash flow counts back from its own newest quarter, so while one report is late it can sit a quarter off the profit series.
  const cfoSeries = quarterly(cashRows, (x) => x.fromSale);
  const fcfSeries = quarterly(cashRows, (x) => (num(x.fromSale) === null || num(x.investCost) === null ? null : x.fromSale + x.investCost));
  const years = (s) => range(5).map((j) => round2(ttm(s, 4 * j)));
  const rolling = (s) => range(GQ_LEN).map((j) => round2(ttm(s, j)));
  const divRaw = div == null ? null : Array.isArray(div) ? div : div.listDividendPaymentHis;
  // TCBS sends 'share' for stock dividends (its docs say 'stock'); the rate sits in cashDividendPercentage.
  const divOf = (methods) => (Array.isArray(divRaw)
    ? divRaw
      .filter((d) => methods.includes(d?.issueMethod) && num(d.cashDividendPercentage) !== null)
      .map((d) => ({ date: parseDivDate(d.exerciseDate), pct: d.cashDividendPercentage }))
      .filter((d) => d.date !== null)
    : null);
  const finLast = latestQuarter(finRows);
  const incLast = latestQuarter(incRows);
  const cashLast = latestQuarter(cashRows);
  const lastQ = newerQuarter(newerQuarter(finLast, incLast), cashLast);
  const alignedOwn = bank
    ? {
      npl: alignTo(own.npl, finLast, lastQ),
      coverage: alignTo(own.coverage, finLast, lastQ),
      nim: alignTo(own.nim, finLast, lastQ),
      cir: alignTo(own.cir, finLast, lastQ),
      provRate: alignTo(own.provRate, incLast, lastQ),
      writeoff: alignTo(own.writeoff, finLast, lastQ),
    }
    : {
      dInv: alignTo(own.dInv, finLast, lastQ),
      dRec: alignTo(own.dRec, finLast, lastQ),
    };
  const gq = {
    eps: alignTo(growth.gq.eps, finLast, lastQ),
    profit: alignTo(growth.gq.profit, incLast, lastQ),
    revenue: alignTo(growth.gq.revenue, incLast, lastQ),
    roe: alignTo(growth.gq.roe, finLast, lastQ),
    gm: alignTo(growth.gq.gm, finLast, lastQ),
    nm: alignTo(growth.gq.nm, finLast, lastQ),
    roic: alignTo(roic, incLast, lastQ),
    cfo: alignTo(rolling(cfoSeries), cashLast, lastQ),
    fcf: alignTo(rolling(fcfSeries), cashLast, lastQ),
    ...alignedOwn,
    ...(lastQ ? { last: lastQ } : {}),
  };
  return dropByIndustry({
    pe,
    pb: num(r.priceToBook),
    roe: scale(r.roe, 100),
    growth5y: scale(r.profitGrowthAvarage, 100),
    de: bank ? null : num(r.payableOnEquity),
    ebitInt: num(r.ebitOnInterest),
    evEbitda: num(r.valueBeforeEbitda),
    roa: scale(q.roa, 100),
    epsGrowth: epsGrowth(finRows),
    debtEq: bank ? null : num(q.debtOnEquity),
    grossMargin: bank ? null : scale(q.grossProfitMargin, 100),
    netMargin: bank ? null : scale(q.postTaxMargin, 100),
    cfo: cf.cfo,
    fcf: cf.fcf,
    cfoProfit: cf.cfoProfit,
    npl: bank ? scale(q.nonPerformingLoans, 100) : null,
    coverage: bank ? scale(q.provisionOnNonPerformingLoans, 100) : null,
    nim: bank ? scale(q.netInterestMargin, 100) : null,
    cir: bank ? scale(q.costToIncome, 100) : null,
    ldr: bank ? scale(q.loanOnDeposit, 100) : null,
    loanGrowth: bank ? scale(q.loanGrowth, 100) : null,
    provRate: bank ? own.provRate[0] : null,
    writeoff: bank ? own.writeoff[0] : null,
    netDebtEq: bank ? null : netDebtOnEquity(rows(bal)),
    netProfit,
    eps: num(q.earningPerShare) ?? num(r.earningPerShare),
    revenue,
    ...growth,
    gq, // cfo, fcf: 4-quarter totals
    peg: pegOf(pe, growth.cagr.eps[2]),
    coreProfit: core,
    coreShare: preTax !== null && preTax > 0 && core !== null ? round2(core / preTax * 100) : null,
    corePe: pe !== null && pe > 0 && preTax !== null && preTax > 0 && core !== null && core > 0 ? round2(pe * preTax / core) : null,
    roic: roic[0],
    newCap: newCapital(quarterly(finRows, (x) => x.bookValuePerShare), quarterly(finRows, (x) => x.earningPerShare)),
    yr: { profit: years(profitSeries), cfo: years(cfoSeries), fcf: years(fcfSeries) },
    div: divOf(['cash']),
    divByYear: divByYearOf(divRaw),
    divShare: divOf(['share', 'stock']),
    ...ownershipFields(holders, r.ticker),
    ...overviewFields(ov ?? null),
    at: nowMs,
  });
}
