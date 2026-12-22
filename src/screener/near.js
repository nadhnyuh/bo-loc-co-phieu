// Why so few results: the stocks that fail exactly one active condition, grouped by that condition. Pure, no I/O.
// Same scope, liquidity and "not enough data" rules as screen(): a stock listed here enters the results once its condition is off.
import { avgTradedValue } from '../indicators/indicators.js';
import { evalCondition, inScope, rsnContext, screen } from './evaluate.js';
import { unitsNeeded, validateCondition } from './model.js';

const fin = (x) => typeof x === 'number' && Number.isFinite(x);

// -> null when there is nothing to explain (an invalid filter, no exchange, fewer than two active conditions), else
// { total, groups: [{ cond, stocks: [{ t, ex, rs, value }] }] }: biggest group first, stronger stocks (RS) first.
export function nearMiss(dataset, conditions, base) {
  const active = conditions.filter((c) => c.on);
  if (active.length < 2 || active.some((c) => validateCondition(c)) || !base.exchanges.length || !(fin(base.minValueBn) && base.minValueBn >= 0)) return null;
  const units = unitsNeeded(active);
  const ctx = { market: dataset.market, session: dataset.session?.date ?? dataset.session, rsn: rsnContext(dataset.stocks, active) };
  const found = new Map(); // condition -> stocks
  let total = 0;
  for (const s of dataset.stocks) {
    if (!inScope(s, base) || !s.d || (units.includes('W') && !s.w) || (units.includes('M') && !s.m) || (units.includes('F') && !s.f)) continue;
    const traded = avgTradedValue(s.d.close, s.d.volume, 20);
    if (!fin(traded) || traded < base.minValueBn * 1e9) continue;
    let failed = null;
    let out = false; // a second failure, or a condition nobody can judge
    for (const c of active) {
      const r = evalCondition(c, s, ctx);
      if (r.pass) continue;
      if (r.missing || failed) { out = true; break; }
      failed = c;
    }
    if (out || !failed) continue;
    const { value } = evalCondition(failed, s, ctx, { withValue: true });
    if (!found.has(failed)) found.set(failed, []);
    found.get(failed).push({ t: s.t, ex: s.ex, rs: fin(s.avgrs) ? s.avgrs : null, value: fin(value) ? value : null });
    total += 1;
  }
  const groups = [...found].map(([cond, stocks]) => ({ cond, stocks: stocks.sort((a, b) => (b.rs ?? -1) - (a.rs ?? -1) || (a.t < b.t ? -1 : 1)) }));
  return { total, groups: groups.sort((a, b) => b.stocks.length - a.stocks.length) };
}

const waitsForBars = (dataset, p) => !dataset.hasWM && unitsNeeded(p.conditions).some((u) => u === 'W' || u === 'M');

// How many stocks a set lets through now, the number its results show once opened. null when that is not known:
// an invalid saved filter, or weekly/monthly bars that are not loaded.
export function countSet(dataset, p) {
  if (waitsForBars(dataset, p) || !p.base.exchanges.length || !(fin(p.base.minValueBn) && p.base.minValueBn >= 0)) return null;
  if (p.conditions.some((c) => c.on && validateCondition(c))) return null;
  return screen(dataset, p.conditions, p.base).rows.length;
}

// Which sets each stock in `tickers` passes now -> { names: Map ticker -> set names, skipped: set names }, in the order of `presets`.
// Same rows as opening each set in the filter. A set that cannot run (an invalid saved filter) passes nobody.
// skipped: sets on weekly or monthly bars while those are not loaded (dataset.hasWM): nobody can say who passes them.
export function passingSets(dataset, presets, tickers) {
  const only = new Set(tickers);
  const names = new Map();
  const skipped = [];
  for (const p of presets) {
    if (waitsForBars(dataset, p)) { skipped.push(p.name); continue; }
    for (const { t } of screen(dataset, p.conditions, p.base, only).rows) {
      if (!names.has(t)) names.set(t, []);
      names.get(t).push(p.name);
    }
  }
  return { names, skipped };
}
