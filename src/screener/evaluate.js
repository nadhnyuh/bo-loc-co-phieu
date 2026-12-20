// Evaluator: applies conditions to a Dataset and builds result rows. Pure, no I/O.
// "Not enough data" is neither pass nor fail: it is reported as missing.
import {
  sma, rsiWilder, crossedUp, crossedDown, crossedAboveLevel,
  highest, lowest, avgTradedValue, avgVolumeBefore,
  brokeHigh, brokeLow, allTimePrior,
} from '../indicators/indicators.js';
import { divYield } from '../shared/fund.js';
import { barsNeeded, validateCondition, normalizeCondition, unitsNeeded, UNITS_BY_TYPE } from './model.js';

// One scope rule for the screen, the page, Telegram and the backtest: exchange, then industry.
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
const maOf = (s, n) => cached(s, `sma:close:${n}`, () => sma(s.close, n));
const rsiOf = (s) => cached(s, 'rsi:14', () => rsiWilder(s.close, 14));

const last = (a) => a[a.length - 1];

function evalOnSeries(c, s) {
  const len = s.close.length;
  switch (c.type) {
    case 'priceMa': {
      const ma = maOf(s, c.n);
      const m = last(ma);
      const px = last(s.close);
      if (!fin(m) || !fin(px)) return MISSING;
      // A cross only counts while it still holds at the last bar.
      if (c.op === 'crossUp') return result(px > m && crossedUp(s.close, ma, c.k));
      if (c.op === 'crossDown') return result(px < m && crossedDown(s.close, ma, c.k));
      return result(c.op === 'above' ? last(s.close) > m : last(s.close) < m);
    }
    case 'maMa': {
      const a = last(maOf(s, c.a));
      const b = last(maOf(s, c.b));
      if (!fin(a) || !fin(b)) return MISSING;
      return result(c.op === '>' ? a > b : a < b);
    }
    case 'maRising': {
      const ma = maOf(s, c.n);
      const now = last(ma);
      const before = ma[len - 1 - c.lookback];
      if (!fin(now) || !fin(before)) return MISSING;
      return result(now > before);
    }
    case 'rsiRange': {
      const r = last(rsiOf(s));
      if (!fin(r)) return MISSING;
      return result(r >= c.min && r <= c.max);
    }
    case 'rsiCrossUp': {
      const r = last(rsiOf(s));
      if (!fin(r)) return MISSING;
      return result(r >= c.level && crossedAboveLevel(rsiOf(s), c.level, c.k));
    }
    case 'volSpike': {
      const avg = avgVolumeBefore(s.volume, c.n);
      const v = last(s.volume);
      if (!fin(avg) || avg <= 0 || !fin(v)) return MISSING;
      return result(c.op === '<=' ? v <= c.mult * avg : v >= c.mult * avg);
    }
    case 'volHigh': {
      const v = last(s.volume);
      if (!fin(v)) return MISSING;
      let mx = -Infinity;
      for (let i = len - c.n; i < len - 1; i++) {
        if (!fin(s.volume[i])) return MISSING;
        if (s.volume[i] > mx) mx = s.volume[i];
      }
      return result(v > mx);
    }
    case 'priceMaDist': {
      const m = last(maOf(s, c.n));
      const px = last(s.close);
      if (!fin(m) || m === 0 || !fin(px)) return MISSING;
      const pct = (px / m - 1) * 100;
      return result(pct >= c.min && pct <= c.max);
    }
    case 'priceChange': {
      const px = last(s.close);
      const ref = s.close[len - 1 - c.n];
      if (!fin(px) || !fin(ref) || ref === 0) return MISSING;
      const pct = (px / ref - 1) * 100;
      return result(pct >= c.min && pct <= c.max);
    }
    case 'breakHL': {
      if (!fin(last(s.close))) return MISSING;
      const hit = c.dir === 'low'
        ? brokeLow(s.close, s.low, c.n, c.k)
        : brokeHigh(s.close, s.high, c.n, c.k);
      if (hit && hit.missing) return MISSING;
      return result(hit !== null);
    }
    case 'closeNearHigh': {
      const px = last(s.close);
      const hi = last(s.high);
      const lo = last(s.low);
      if (!fin(px) || !fin(hi) || !fin(lo)) return MISSING;
      const pos = hi === lo ? 100 : ((px - lo) / (hi - lo)) * 100;
      return result(pos >= c.min);
    }
    case 'range52': {
      const lo = lowest(s.low, 250);
      const hi = highest(s.high, 250);
      const px = last(s.close);
      if (!fin(lo) || !fin(hi) || !fin(px)) return MISSING;
      return result(px >= c.fromLow * lo && px >= c.fromHigh * hi);
    }
    default:
      return MISSING;
  }
}

const seriesOf = (stock, unit) => (unit === 'W' ? stock.w : unit === 'M' ? stock.m : stock.d);

// ctx = { market, session }: without it every condition behaves exactly as in phase 2b.
export function evalCondition(raw, stock, ctx = {}) {
  const c = normalizeCondition(raw);
  if (c.type === 'vnindexMa') {
    const s = ctx.market?.vnindex;
    if (!s || !s.close || s.close.length < c.n) return MISSING;
    const m = last(maOf(s, c.n));
    const px = last(s.close);
    if (!fin(m) || !fin(px)) return MISSING;
    return result(c.op === 'above' ? px > m : px < m);
  }
  if (c.type === 'rs') {
    return fin(stock.avgrs) ? result(stock.avgrs >= c.min) : MISSING;
  }
  if (c.type === 'fund') {
    let v;
    if (c.metric === 'capBn') v = fin(stock.mc) ? stock.mc / 1e9 : null;
    else if (c.metric === 'divYield') v = stock.f && stock.d ? divYield(stock.f.div, last(stock.d.close), ctx.session) : null;
    else v = stock.f?.[c.metric];
    if (!fin(v)) return MISSING;
    if ((c.metric === 'pe' || c.metric === 'pb') && v <= 0) return FAIL;
    if (fin(c.min) && v < c.min) return FAIL;
    if (fin(c.max) && v > c.max) return FAIL;
    return PASS;
  }
  if (c.type === 'breakHL' && c.scope === 'all') {
    const d = stock.d;
    if (!d || d.close.length < 1 || !stock.m || stock.m.close.length < 2) return MISSING;
    const px = last(d.close);
    const lvl = allTimePrior(stock.m, d, c.dir === 'low' ? 'low' : 'high');
    if (!fin(px) || lvl === null) return MISSING;
    return result(c.dir === 'low' ? px < lvl : px > lvl);
  }
  const s = (UNITS_BY_TYPE[c.type] || []).length ? seriesOf(stock, c.unit) : stock.d;
  if (!s || s.close.length < barsNeeded(c)) return MISSING;
  return evalOnSeries(c, s);
}

function buildRow(stock, tb20, maCond, active, ctx) {
  const d = stock.d;
  const n = d.close.length;
  const price = d.close[n - 1];
  const prev = n >= 2 ? d.close[n - 2] : null;
  const rsi = last(rsiOf(d));
  const unit = maCond && maCond.unit ? maCond.unit : 'D';
  const maN = maCond ? maCond.n : 50;
  const ms = seriesOf(stock, unit);
  const ma = ms ? last(maOf(ms, maN)) : null;
  const fundCond = active.find((c) => c.type === 'fund');
  let key = null;
  if (fundCond) {
    const v = fundCond.metric === 'divYield' ? divYield(stock.f?.div, price, ctx.session)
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
    maLabel: `MA${maN}${unit === 'W' ? ' tuần' : unit === 'M' ? ' tháng' : ''}`,
    rs: fin(stock.avgrs) ? stock.avgrs : null,
    tb20Bn: tb20 / 1e9,
    pe: fin(stock.f?.pe) ? stock.f.pe : null,
    roe: fin(stock.f?.roe) ? stock.f.roe : null,
    growth5y: fin(stock.f?.growth5y) ? stock.f.growth5y : null,
  };
}

export function screen(dataset, conditions, base) {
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
  const maCond = active.find((c) => c.type === 'priceMa') || active.find((c) => c.type === 'priceMaDist') || null;
  const minVal = okMin ? base.minValueBn * 1e9 : 0;
  const ctx = { market: dataset.market, session: dataset.session?.date ?? dataset.session };
  const rows = [];
  let missing = 0;
  let notLoaded = 0;

  for (const stock of dataset.stocks) {
    if (!inScope(stock, base)) continue;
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
