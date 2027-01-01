// Evaluator: applies conditions to a Dataset and builds result rows. Pure, no I/O.
// "Not enough data" is neither pass nor fail: it is reported as missing.
import {
  sma, maSeries, rsiWilder, crossedUp, crossedDown, crossedAboveLevel,
  highest, lowest, avgTradedValue, avgVolumeBefore,
  brokeHigh, brokeLow, allTimePrior,
} from '../indicators/indicators.js';
import { rankReturns } from './rank.js';
import { sumLast, countPositiveLast } from '../shared/foreign.js';
import { divYield, shareDiv, listedSince, closedDivYear, negativeEquity } from '../shared/fund.js';
import { barsNeeded, validateCondition, withDefaults, unitsNeeded, UNITS_BY_TYPE, maNeed, maLabel, maLines, FUND_N } from './model.js';

// One scope rule for the screen, the page and the journal: exchange, then industry.
// Unknown industry (no f, or indId not a string) is kept: in scope, never counted as missing.
export function inScope(stock, base) {
  if (!base.exchanges.includes(stock.ex)) return false;
  const inds = base.industries;
  if (!inds || inds.length === 0) return true;
  const id = stock.f?.indId;
  return typeof id !== 'string' || inds.includes(id);
}

const MISSING = Object.freeze({ pass: false, missing: true });
const PASS = Object.freeze({ pass: true, missing: false });
const FAIL = Object.freeze({ pass: false, missing: false });
const fin = (x) => typeof x === 'number' && Number.isFinite(x);
// A signed % range where an empty end (null) means "no limit".
const inRange = (v, c) => (c.min === null || v >= c.min) && (c.max === null || v <= c.max);
const result = (ok) => (ok ? PASS : FAIL);

// Indicator arrays memoized by Series object identity.
const memo = new WeakMap();
function cached(series, key, compute) {
  let m = memo.get(series);
  if (!m) { m = new Map(); memo.set(series, m); }
  let v = m.get(key);
  if (v === undefined) { v = compute(); m.set(key, v); }
  return v;
}
// SMA keeps its original cache key; the other kinds are keyed by kind (vwma reads the same series' volume).
const maOf = (s, n, kind = 'sma') => cached(s, `${kind}:close:${n}`, () => (kind === 'sma' ? sma(s.close, n) : maSeries(kind, s, n)));
const rsiOf = (s, period = 14) => cached(s, `rsi:${period}`, () => rsiWilder(s.close, period));

const last = (a) => a[a.length - 1];

// With wv (withValue) every outcome is a fresh { pass, missing, value }; otherwise the frozen constants.
const miss = (wv) => (wv ? { pass: false, missing: true, value: null } : MISSING);
const DEBT_FREE = 0.05; // debt / equity up to here counts as debt-free (always null for banks)
const debtFree = (f) => fin(f?.debtEq) && f.debtEq >= 0 && f.debtEq <= DEBT_FREE;
const res = (ok, wv, value) => (wv ? { pass: ok, missing: false, value: fin(value) ? value : null } : result(ok));
const pctOf = (a, b) => (b !== 0 ? (a / b - 1) * 100 : null);

function evalOnSeries(c, s, wv) {
  const len = s.close.length;
  switch (c.type) {
    case 'priceMa': {
      const ma = maOf(s, c.n, c.ma);
      const m = last(ma);
      const px = last(s.close);
      if (!fin(m) || !fin(px)) return miss(wv);
      const v = pctOf(px, m);
      // A cross only counts while it still holds at the last bar.
      if (c.op === 'crossUp') return res(px > m && crossedUp(s.close, ma, c.k), wv, v);
      if (c.op === 'crossDown') return res(px < m && crossedDown(s.close, ma, c.k), wv, v);
      return res(c.op === 'above' ? px > m : px < m, wv, v);
    }
    case 'maRising': {
      const ma = maOf(s, c.n, c.ma);
      const now = last(ma);
      const before = ma[len - 1 - c.lookback];
      if (!fin(now) || !fin(before)) return miss(wv);
      return res(now > before, wv, pctOf(now, before));
    }
    case 'rsiRange': {
      const r = last(rsiOf(s, c.period));
      if (!fin(r)) return miss(wv);
      return res(r >= c.min && r <= c.max, wv, r);
    }
    case 'rsiCrossUp': {
      const rs = rsiOf(s, c.period);
      const r = last(rs);
      if (!fin(r)) return miss(wv);
      return res(r >= c.level && crossedAboveLevel(rs, c.level, c.k), wv, r);
    }
    case 'volSpike': {
      const avg = avgVolumeBefore(s.volume, c.n);
      const v = last(s.volume);
      if (!fin(avg) || avg <= 0 || !fin(v)) return miss(wv);
      return res(c.op === '<=' ? v <= c.mult * avg : v >= c.mult * avg, wv, v / avg);
    }
    case 'volHigh': {
      const v = last(s.volume);
      if (!fin(v)) return miss(wv);
      let mx = -Infinity;
      for (let i = len - c.n; i < len - 1; i++) {
        if (!fin(s.volume[i])) return miss(wv);
        if (s.volume[i] > mx) mx = s.volume[i];
      }
      return res(v > mx, wv, mx > 0 ? v / mx : null);
    }
    case 'priceMaDist': {
      const m = last(maOf(s, c.n, c.ma));
      const px = last(s.close);
      if (!fin(m) || m === 0 || !fin(px)) return miss(wv);
      const pct = (px / m - 1) * 100;
      return res(inRange(pct, c), wv, pct);
    }
    case 'priceChange': {
      const px = last(s.close);
      const ref = s.close[len - 1 - c.n];
      if (!fin(px) || !fin(ref) || ref === 0) return miss(wv);
      const pct = (px / ref - 1) * 100;
      return res(inRange(pct, c), wv, pct);
    }
    case 'breakHL': {
      const px = last(s.close);
      if (!fin(px)) return miss(wv);
      const isLow = c.dir === 'low';
      const hit = isLow ? brokeLow(s.close, s.low, c.n, c.k) : brokeHigh(s.close, s.high, c.n, c.k);
      if (hit && hit.missing) return miss(wv);
      if (!wv) return result(hit !== null);
      // Passed: the level of the bar that broke (up to k-1 bars back). Failed: the level of the
      // n bars immediately before the last bar.
      if (hit) return res(true, wv, pctOf(px, hit.level));
      const ref = isLow ? s.low : s.high;
      let lvl = isLow ? Infinity : -Infinity;
      for (let i = len - 1 - c.n; i < len - 1; i++) {
        if (i < 0) { lvl = NaN; break; }
        lvl = isLow ? Math.min(lvl, ref[i]) : Math.max(lvl, ref[i]);
      }
      return res(false, wv, fin(lvl) ? pctOf(px, lvl) : null);
    }
    case 'closeNearHigh': {
      const px = last(s.close);
      const hi = last(s.high);
      const lo = last(s.low);
      if (!fin(px) || !fin(hi) || !fin(lo)) return miss(wv);
      const pos = hi === lo ? 100 : ((px - lo) / (hi - lo)) * 100;
      return res(pos >= c.min, wv, pos);
    }
    case 'range52': {
      const lo = lowest(s.low, 250);
      const hi = highest(s.high, 250);
      const px = last(s.close);
      if (!fin(lo) || !fin(hi) || !fin(px)) return miss(wv);
      return res(px >= c.fromLow * lo && px >= c.fromHigh * hi, wv, pctOf(px, hi));
    }
    case 'base': {
      // Consolidation range over the last n bars, the last one included.
      let hi = -Infinity;
      let lo = Infinity;
      for (let i = len - c.n; i < len; i++) {
        if (!fin(s.high[i]) || !fin(s.low[i])) return miss(wv);
        hi = Math.max(hi, s.high[i]);
        lo = Math.min(lo, s.low[i]);
      }
      if (!(lo > 0)) return miss(wv);
      const v = ((hi - lo) / lo) * 100;
      return res(v <= c.maxPct, wv, v);
    }
    case 'volRatio': {
      // Average volume of the last `short` bars / average volume of the last `long` bars.
      let sumS = 0;
      let sumL = 0;
      for (let i = len - c.long; i < len; i++) {
        const vol = s.volume[i];
        if (!fin(vol)) return miss(wv);
        sumL += vol;
        if (i >= len - c.short) sumS += vol;
      }
      const avgL = sumL / c.long;
      if (!(avgL > 0)) return miss(wv);
      const ratio = (sumS / c.short) / avgL;
      return res(c.op === '<=' ? ratio <= c.value : ratio >= c.value, wv, ratio);
    }
    default:
      return miss(wv);
  }
}

// Step 4 growth metrics. The values a condition looks at: the first n quarters of f.gq[field] (quarterly metrics),
// or f.cagr[field][n - 1] (yearly metrics). null when f has no such series (data from before the scan that adds it)
// or any needed value is missing: that is "not enough data", never a made-up number. c comes from withDefaults.
function growthValues(f, c, ctx) {
  const sp = FUND_N[c.metric];
  if (sp.kind === 'd') {
    // Dividends by year: the n newest settled years (closedDivYear). No list -> no data; a year without a row paid nothing (0).
    const by = f?.divByYear;
    const y = closedDivYear(ctx?.session);
    if (!by || typeof by !== 'object' || y === null) return null;
    const vals = [];
    for (let i = 0; i < c.n; i++) { const v = by[y - i]?.[sp.field]; vals.push(fin(v) ? v : 0); }
    return vals;
  }
  if (sp.kind === 'a' || sp.kind === 's') {
    const ys = f?.yr?.[sp.field];
    if (!Array.isArray(ys)) return null;
    const vals = ys.slice(0, c.n);
    if (vals.length !== c.n || !vals.every(fin)) return null;
    return sp.kind === 's' ? [Math.round(vals.reduce((a, b) => a + b, 0) * 1e6) / 1e6 + 0] : vals; // one number: the total
  }
  const src = sp.kind === 'q' ? f?.gq?.[sp.field] : f?.cagr?.[sp.field];
  if (!Array.isArray(src)) return null;
  const vals = sp.kind === 'q' ? src.slice(0, c.n) : [src[c.n - 1]];
  return vals.length === (sp.kind === 'q' ? c.n : 1) && vals.every(fin) ? vals : null;
}
// The one number shown for such a condition: the lowest of the n quarters (the single yearly value).
const growthShown = (f, c, ctx) => { const v = growthValues(f, c, ctx); return v ? Math.min(...v) : null; };

const seriesOf = (stock, unit) => (unit === 'W' ? stock.w : unit === 'M' ? stock.m : stock.d);

// ctx = { market, session }: without it every condition behaves exactly as in phase 2b.
// opts.withValue: return { pass, missing, value } with the number the condition compared (or null);
// without it the shared frozen PASS/FAIL/MISSING objects, so a screen allocates nothing.
// A loss makes these multiples negative, and a negative number would pass every "at most" filter.
export const POSITIVE_ONLY = new Set(['pe', 'pb', 'corePe', 'evEbitda']);
// With equity below zero these ratios are not "low debt" or "high return".
export const OVER_EQUITY = new Set(['roe', 'roeQ', 'de', 'debtEq', 'netDebtEq']);
export function evalCondition(raw, stock, ctx = {}, opts = {}) {
  const wv = opts.withValue === true;
  const c = withDefaults(raw);
  if (c.type === 'vnindexMa') {
    const s = ctx.market?.vnindex;
    if (!s || !s.close || s.close.length < c.n) return miss(wv);
    const m = last(maOf(s, c.n));
    const px = last(s.close);
    if (!fin(m) || !fin(px)) return miss(wv);
    return res(c.op === 'above' ? px > m : px < m, wv, pctOf(px, m));
  }
  if (c.type === 'foreignNet') {
    // Own per-ticker series (billions VND, stock.fgn); too few sessions or none at all is "not enough data".
    const v = sumLast(stock.fgn, c.n);
    return fin(v) ? res(c.op === '<=' ? v <= c.value : v >= c.value, wv, v) : miss(wv);
  }
  if (c.type === 'foreignPct') {
    // Foreign net of the last n sessions over the ticker's own traded value of the same n daily bars (both in billions VND), in %.
    const net = sumLast(stock.fgn, c.n);
    if (!fin(net)) return miss(wv);
    const lastFgn = Array.isArray(stock.fgn) && stock.fgn.length > 0 ? stock.fgn.at(-1) : null;
    const fgnYmd = lastFgn ? String(lastFgn[0]).replace(/\D/g, '') : null;
    let d = stock.d;
    if (fgnYmd && d && Array.isArray(d.date) && Array.isArray(d.close) && Array.isArray(d.volume)) {
      let cutLen = 0;
      for (let i = 0; i < d.date.length; i++) {
        const dYmd = String(d.date[i]).replace(/\D/g, '');
        if (dYmd <= fgnYmd) {
          cutLen = i + 1;
        } else {
          break;
        }
      }
      if (cutLen < d.date.length) {
        d = {
          date: d.date.slice(0, cutLen),
          open: d.open?.slice(0, cutLen),
          high: d.high?.slice(0, cutLen),
          low: d.low?.slice(0, cutLen),
          close: d.close.slice(0, cutLen),
          volume: d.volume.slice(0, cutLen),
        };
      }
    }
    const avg = d && Array.isArray(d.close) && Array.isArray(d.volume) ? avgTradedValue(d.close, d.volume, c.n) : null;
    if (!fin(avg) || avg <= 0) return miss(wv);
    const v = net / (avg * c.n / 1e9) * 100;
    return fin(v) ? res(c.op === '<=' ? v <= c.value : v >= c.value, wv, v) : miss(wv);
  }
  if (c.type === 'foreignDays') {
    const v = countPositiveLast(stock.fgn, c.n);
    return fin(v) ? res(c.op === '<=' ? v <= c.value : v >= c.value, wv, v) : miss(wv);
  }
  if (c.type === 'rs') {
    return fin(stock.avgrs) ? res(stock.avgrs >= c.min, wv, stock.avgrs) : miss(wv);
  }
  if (c.type === 'rsN') {
    // A stock's own rsn (precomputed per day) wins, even when null; else the screen's ranking.
    const own = stock.rsn && Object.hasOwn(stock.rsn, c.n);
    const v = own ? stock.rsn[c.n] : ctx.rsn?.get(c.n)?.get(stock.t);
    return fin(v) ? res(v >= c.min, wv, v) : miss(wv);
  }
  if (c.type === 'fund' && FUND_N[c.metric]) {
    const vals = growthValues(stock.f, c, ctx);
    if (!vals) return miss(wv);
    if (OVER_EQUITY.has(c.metric) && negativeEquity(stock.f)) return res(false, wv, Math.min(...vals));
    return res(vals.every((v) => inRange(v, c)), wv, Math.min(...vals));
  }
  if (c.type === 'fund') {
    let v;
    if (c.metric === 'capBn') v = fin(stock.mc) ? stock.mc / 1e9 : null;
    else if (c.metric === 'divYield') v = stock.f && stock.d ? divYield(stock.f.div, last(stock.d.close), ctx.session, listedSince(stock.d)) : null;
    else if (c.metric === 'stockDiv3y') v = stock.f && stock.d ? shareDiv(stock.f.divShare, ctx.session, listedSince(stock.d)) : null;
    else v = stock.f?.[c.metric];
    // Hardly any debt, so no interest to cover: TCBS leaves the ratio empty and the safest companies would drop out.
    if (c.metric === 'ebitInt' && !fin(v) && fin(c.min) && !fin(c.max) && debtFree(stock.f)) return res(true, wv, null);
    if (!fin(v)) return miss(wv);
    if (POSITIVE_ONLY.has(c.metric) && v <= 0) return res(false, wv, v);
    if (OVER_EQUITY.has(c.metric) && negativeEquity(stock.f)) return res(false, wv, v);
    if (fin(c.min) && v < c.min) return res(false, wv, v);
    if (fin(c.max) && v > c.max) return res(false, wv, v);
    return res(true, wv, v);
  }
  if (c.type === 'maMa') {
    // Each line is evaluated on its own series (own kind, own unit); the two last values are compared.
    const [la, lb] = maLines(c).map((l) => {
      const ls = seriesOf(stock, l.unit);
      if (!ls || ls.close.length < maNeed(l.ma, l.n)) return null;
      return last(maOf(ls, l.n, l.ma));
    });
    if (!fin(la) || !fin(lb)) return miss(wv);
    const pct = pctOf(la, lb);
    if (c.op === 'range') return res(pct !== null && inRange(pct, c), wv, pct);
    return res(c.op === '>' ? la > lb : la < lb, wv, pct);
  }
  if (c.type === 'breakHL' && c.scope === 'all') {
    const d = stock.d;
    if (!d || d.close.length < 1 || !stock.m || stock.m.close.length < 2) return miss(wv);
    const px = last(d.close);
    const lvl = allTimePrior(stock.m, d, c.dir === 'low' ? 'low' : 'high');
    if (!fin(px) || lvl === null) return miss(wv);
    return res(c.dir === 'low' ? px < lvl : px > lvl, wv, pctOf(px, lvl));
  }
  const s = (UNITS_BY_TYPE[c.type] || []).length ? seriesOf(stock, c.unit) : stock.d;
  if (!s || s.close.length < barsNeeded(c)) return miss(wv);
  return evalOnSeries(c, s, wv);
}

// The condition that picks the MA shown in the row: first priceMa, else first priceMaDist.
export function maCondOf(active) {
  return active.find((c) => c.type === 'priceMa') || active.find((c) => c.type === 'priceMaDist') || null;
}

function buildRow(stock, tb20, maCond, active, ctx) {
  // Only passing stocks get here, so this runs once per row, not in the scan loop.
  const cv = {};
  for (const c of active) {
    const r = evalCondition(c, stock, ctx, { withValue: true });
    cv[c.id] = r.missing ? null : r.value;
  }
  const d = stock.d;
  const n = d.close.length;
  const price = d.close[n - 1];
  const prev = n >= 2 ? d.close[n - 2] : null;
  const rsi = last(rsiOf(d));
  const unit = maCond && maCond.unit ? maCond.unit : 'D';
  const mc = maCond ? withDefaults(maCond) : { ma: 'sma', n: 50, unit };
  const ms = seriesOf(stock, unit);
  const ma = ms ? last(maOf(ms, mc.n, mc.ma)) : null;
  const fundCond = active.find((c) => c.type === 'fund');
  let key = null;
  if (fundCond) {
    const v = FUND_N[fundCond.metric] ? growthShown(stock.f, withDefaults(fundCond), ctx)
      : fundCond.metric === 'divYield' ? divYield(stock.f?.div, price, ctx.session, listedSince(d))
      : fundCond.metric === 'stockDiv3y' ? shareDiv(stock.f?.divShare, ctx.session, listedSince(d))
      : fundCond.metric === 'capBn' ? stock.mc / 1e9 : stock.f?.[fundCond.metric];
    key = { label: fundCond.metric, value: fin(v) ? v : null };
  } else {
    const avg = avgVolumeBefore(d.volume, 20);
    const v = last(d.volume);
    key = { label: 'KL', value: fin(avg) && avg > 0 && fin(v) ? v / avg : null };
  }
  return {
    key,
    t: stock.t,
    ex: stock.ex,
    price,
    chgPct: fin(prev) && prev !== 0 ? (price / prev - 1) * 100 : null,
    rsi: fin(rsi) ? rsi : null,
    maPct: fin(ma) && ma !== 0 ? (price / ma - 1) * 100 : null,
    maLabel: maLabel({ ma: mc.ma, n: mc.n, unit }),
    rs: fin(stock.avgrs) ? stock.avgrs : null,
    tb20Bn: tb20 / 1e9,
    name: typeof stock.f?.name === 'string' ? stock.f.name : null,
    ind: typeof stock.f?.ind === 'string' ? stock.f.ind : null,
    indId: typeof stock.f?.indId === 'string' ? stock.f.indId : null,
    cv,
  };
}

// One ranking per distinct n (rsN conditions), unless every stock already carries its own rsn[n].
export function rsnContext(stocks, conditions) {
  const rsn = new Map();
  for (const c of conditions) {
    if (!c.on || c.type !== 'rsN') continue;
    const n = withDefaults(c).n;
    if (rsn.has(n)) continue;
    if (stocks.some((s) => !(s.rsn && Object.hasOwn(s.rsn, n)))) rsn.set(n, rankReturns(stocks, n));
  }
  return rsn;
}

// `only` (a Set of tickers) judges just those stocks; market-wide figures such as RSN still use every stock.
export function screen(dataset, conditions, base, only = null) {
  const invalid = [];
  const active = [];
  for (const c of conditions) {
    if (!c.on) continue;
    const msg = validateCondition(c);
    if (msg) invalid.push({ id: c.id, msg });
    else active.push(c);
  }
  const okMin = typeof base.minValueBn === 'number' && Number.isFinite(base.minValueBn) && base.minValueBn >= 0;
  if (!okMin) invalid.push({ id: 'base', msg: 'Ngưỡng GTGD không hợp lệ' });
  // Never widen the result: an invalid filter or an empty exchange list yields no rows.
  const blocked = invalid.length > 0 || base.exchanges.length === 0;
  const units = unitsNeeded(active);
  const maCond = maCondOf(active);
  const minVal = okMin ? base.minValueBn * 1e9 : 0;
  const ctx = { market: dataset.market, session: dataset.session?.date ?? dataset.session };
  ctx.rsn = rsnContext(dataset.stocks, active);
  const rows = [];
  let missing = 0;
  let notLoaded = 0;

  for (const stock of dataset.stocks) {
    if ((only && !only.has(stock.t)) || !inScope(stock, base)) continue;
    const d = stock.d;
    if (!d || (units.includes('W') && !stock.w) || (units.includes('M') && !stock.m) || (units.includes('F') && !stock.f)) { notLoaded++; continue; }
    if (blocked) continue;
    const tb20 = avgTradedValue(d.close, d.volume, 20);
    if (!fin(tb20)) { missing++; continue; } // too few bars, or a bad bar, to judge liquidity
    if (tb20 < minVal) continue;

    let anyMissing = false;
    let failed = false;
    for (const c of active) {
      const r = evalCondition(c, stock, ctx);
      if (r.missing) anyMissing = true;
      else if (!r.pass) { failed = true; break; }
    }
    if (failed) continue;
    if (anyMissing) { missing++; continue; }
    rows.push(buildRow(stock, tb20, maCond, active, ctx));
  }
  return { rows, missing, notLoaded, invalid };
}
