// Pure fundamentals maths shared by the scanner and the static UI.
// Inputs are TCBS payloads (ratios are fractions, money is in billion VND).
// No network, no Node-only APIs.

const num = (x) => (typeof x === 'number' && Number.isFinite(x) ? x : null);
const scale = (x, k) => { const n = num(x); return n === null ? null : n * k; };
const rows = (x) => (Array.isArray(x) ? x : Array.isArray(x?.result) ? x.result : []);

export function isBank(ratio) {
  return !!ratio && (ratio.loanOnDeposit != null || ratio.badDebtPercentage != null);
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

export function divYield(div, lastClose, sessionIso, firstBarIso = null) {
  const px = num(lastClose);
  if (px === null || px <= 0) return null;
  const sum = windowSum(div, sessionIso, firstBarIso, 365);
  return sum === null ? null : (sum * 10000) / px * 100;
}

// Stock dividends (and bonus shares, which TCBS lists the same way) in the 3 years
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

const clean = (x, max) => {
  if (typeof x !== 'string') return null;
  const t = x.trim();
  return t ? t.slice(0, max) : null;
};

// Company name and level-2 industry from getTickerOverview; anything unusable becomes null.
export function overviewFields(ov) {
  const o = ov && typeof ov === 'object' ? ov : {};
  return {
    name: clean(o.shortName, 80),
    ind: clean(o.industry, 60),
    // TCBS sends ICB 0500 (Dầu khí) as '500': pad 3-digit codes back to 4.
    indId: typeof o.industryIdLevel2 === 'string' && /^\d{3,4}$/.test(o.industryIdLevel2) ? o.industryIdLevel2.padStart(4, '0') : null,
  };
}

export function computeFund({ ratio, fin, cash, div, ov } = {}, nowMs) {
  const r = ratio || {};
  const bank = isBank(r);
  const q = rows(fin)[0] || {};
  const netProfit = num(r.netProfit);
  const cf = bank ? { cfo: null, fcf: null, cfoProfit: null } : cashFlow(rows(cash), netProfit);
  const divRaw = div == null ? null : Array.isArray(div) ? div : div.listDividendPaymentHis;
  // TCBS sends 'share' for stock dividends (its docs say 'stock'); the rate sits in cashDividendPercentage.
  const divOf = (methods) => (Array.isArray(divRaw)
    ? divRaw
      .filter((d) => methods.includes(d?.issueMethod) && num(d.cashDividendPercentage) !== null)
      .map((d) => ({ date: parseDivDate(d.exerciseDate), pct: d.cashDividendPercentage }))
      .filter((d) => d.date !== null)
    : null);
  return {
    pe: num(r.priceToEarning),
    pb: num(r.priceToBook),
    roe: scale(r.roe, 100),
    growth5y: scale(r.profitGrowthAvarage, 100),
    de: bank ? null : num(r.payableOnEquity),
    ebitInt: num(r.ebitOnInterest),
    evEbitda: num(r.valueBeforeEbitda),
    roa: scale(q.roa, 100),
    epsGrowth: epsGrowth(rows(fin)),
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
    netProfit,
    div: divOf(['cash']),
    divShare: divOf(['share', 'stock']),
    ...overviewFields(ov ?? null),
    at: nowMs,
  };
}
