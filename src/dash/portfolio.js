// "Danh mục" tab: money maths and form parsing. Pure: no DOM, no storage, inputs are never mutated.
// Unknown is null (shown as "—"), never 0. Prices and amounts are in đồng, fees in %.
// A fee is one number for both sides, or { feePct, sellPct }: feePct when buying, sellPct (fee + tax) when selling. No sellPct = same as feePct.
import { fin, pricePosition } from './stats.js';
import { riskFlags } from './flags.js';

export const TICKER_LIMIT_PCT = 30;
export const INDUSTRY_LIMIT_PCT = 50;
export const MIN_TRADES = 30;
export const MAX_FEE_PCT = 5; // same limit as cleanPersonal
const UNKNOWN_INDUSTRY = 'Chưa rõ ngành';
const EVEN_VND = 0.5; // a result under half a đồng is break-even (floating point dust included)
const MAX_AMOUNT = 1e12;
export const EXIT_SHARE_PCT = 20; // share of the usual traded value one seller can take without moving the price much (a convention)

const fail = (code, message) => Object.assign(new Error(message), { code });
const positive = (x) => fin(x) && x > 0;
const feeRate = (feePct) => (fin(feePct) && feePct >= 0 && feePct < 100 ? feePct / 100 : null);
// -> { buy, sell } as rates, or null when one of them is unusable
function feeRates(fees) {
  const { feePct, sellPct } = typeof fees === 'object' && fees !== null ? fees : { feePct: fees };
  const [buy, sell] = [feeRate(feePct), feeRate(sellPct ?? feePct)];
  return buy === null || sell === null ? null : { buy, sell };
}
const sum = (list, pick) => list.reduce((acc, x) => acc + pick(x), 0);
// null as soon as one part is unknown, or when there is nothing to add up.
const sumAll = (list, pick) => (list.length > 0 && list.every((x) => fin(pick(x))) ? sum(list, pick) : null);
const mean = (list) => (list.length ? sum(list, (x) => x) / list.length : null);

// A real calendar day: 2026-02-31 does not survive the round trip.
export function isDay(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

// ---- positions ---- one per ticker, at the average cost.
// `buys` is the purchase history [{ date, qty, cost }], oldest first; only positions bought more than once have it.
export const MAX_BUYS = 50;
const buysOf = (p) => (p.buys?.length ? p.buys : [{ date: p.date, qty: p.qty, cost: p.cost }]);

// Adds a purchase to a position: weighted average cost, first buying date. A stop or target of the new purchase replaces the old one.
export function addBuy(p, lot) {
  const qty = p.qty + lot.qty;
  const notes = [...new Set([p.note, lot.note].map((x) => (x ?? '').trim()).filter(Boolean))];
  return {
    ...p, qty,
    cost: Math.round(((p.qty * p.cost + lot.qty * lot.cost) / qty) * 100) / 100,
    date: lot.date < p.date ? lot.date : p.date,
    stop: lot.stop ?? p.stop ?? null, target: lot.target ?? p.target ?? null,
    note: notes.join('; '),
    buys: [...buysOf(p), ...buysOf(lot)].sort((a, b) => a.date.localeCompare(b.date)).slice(-MAX_BUYS),
  };
}

// ---- settlement ---- shares bought on day T reach the account at noon of T+2 and can be sold that afternoon.
const SETTLE_DAYS = 2;
const SETTLE_UTC = 'T06:00:00Z'; // 13:00 in Indochina
const nextDay = (day) => new Date(Date.parse(`${day}T00:00:00Z`) + 864e5).toISOString().slice(0, 10);

// Official HOSE/HNX market holidays (weekdays only; weekends are skipped automatically). Update each year.
export const VN_HOLIDAYS = new Set([
  // 2026
  '2026-01-01', // Tết Dương lịch
  '2026-02-16', '2026-02-17', '2026-02-18', '2026-02-19', '2026-02-20', // Tết Nguyên đán Bính Ngọ
  '2026-04-27', // Giỗ Tổ Hùng Vương (nghỉ bù)
  '2026-04-30', '2026-05-01', // 30/4 - 1/5
  '2026-09-01', '2026-09-02', // Quốc khánh
  '2026-11-24', // Ngày Văn hóa Việt Nam
  // 2027 (Thông báo 2356/TB-SGDHCM)
  '2027-01-01', // Tết Dương lịch
  '2027-02-04', '2027-02-05', '2027-02-08', '2027-02-09', '2027-02-10', // Tết Nguyên đán Đinh Mùi
  '2027-04-16', // Giỗ Tổ Hùng Vương
  '2027-04-30', '2027-05-03', // 30/4 - 1/5 (nghỉ bù thứ Hai)
  '2027-07-27', // Ngày Tổ quốc tri ân - Thương binh, liệt sĩ
  '2027-09-02', '2027-09-03', // Quốc khánh
  '2027-11-24', // Ngày Văn hóa Việt Nam
]);
const isTradingDay = (day) => ![0, 6].includes(new Date(`${day}T00:00:00Z`).getUTCDay()) && !VN_HOLIDAYS.has(day);

// calendar: known sessions, oldest first (VN-Index). Later days skip weekends and VN_HOLIDAYS (update each year).
export function settleDay(date, calendar = []) {
  if (!isDay(date)) return null;
  const known = calendar.filter((d) => d > date);
  if (known.length >= SETTLE_DAYS) return known[SETTLE_DAYS - 1];
  let left = SETTLE_DAYS - known.length;
  let day = [date, calendar.at(-1)].filter(isDay).sort().at(-1);
  while (left > 0) {
    day = nextDay(day);
    if (isTradingDay(day)) left -= 1;
  }
  return day;
}

// Shares not in the account yet -> [{ date: settlement day, qty }], soonest first. The oldest shares are the ones sold first.
export function pendingLots(p, calendar, nowMs) {
  const by = new Map();
  let held = p.qty;
  for (const b of [...buysOf(p)].reverse()) {
    const qty = Math.min(b.qty, held);
    held -= qty;
    const day = qty > 0 ? settleDay(b.date, calendar) : null;
    if (day && nowMs < Date.parse(day + SETTLE_UTC)) by.set(day, (by.get(day) ?? 0) + qty);
  }
  return [...by].map(([date, qty]) => ({ date, qty })).sort((a, b) => a.date.localeCompare(b.date));
}

// Several purchases of a ticker become one position; the latest purchase decides the stop and target.
export function mergeLots(positions) {
  const by = new Map();
  for (const p of positions) by.set(p.t, [...(by.get(p.t) ?? []), p]);
  return [...by.values()].map((lots) => [...lots].sort((a, b) => a.date.localeCompare(b.date)).reduce(addBuy));
}

// Takes one mistyped purchase back out (average cost). The line is found by content, so a list that changed since it was
// drawn never loses another line; of two identical lines one goes. Sales stay as recorded, stop, target and note stay.
// -> { position, estimated }: `estimated` when the lines do not explain the current cost: shares were sold between purchases
// (the order of sales and purchases is not stored), or older lines were cut off, where such a sale cannot be ruled out. Error codes: 'gone', 'qty' (nothing would be left), 'cost'.
export function removeBuy(p, line) {
  const lines = p.buys ?? [];
  const i = lines.findIndex((b) => b.date === line.date && b.qty === line.qty && b.cost === line.cost);
  if (i < 0) throw fail('gone', 'Lần mua này vừa thay đổi, chưa xoá gì. Xem lại danh sách.');
  const gone = lines[i];
  const qty = p.qty - gone.qty;
  if (!(qty > 0)) throw fail('qty', `Không xoá được: lần mua này có ${gone.qty} cp nhưng bạn chỉ còn giữ ${p.qty} cp (đã bán bớt).`);
  const rest = lines.filter((_, k) => k !== i);
  const average = (list) => sum(list, (b) => b.qty * b.cost) / sum(list, (b) => b.qty);
  const first = (list) => list.reduce((min, b) => (b.date < min ? b.date : min), list[0].date);
  const explained = Math.abs(average(lines) - p.cost) < 0.5; // addBuy rounds at every step
  // Older lines were cut off at MAX_BUYS: the list no longer adds up, so work backwards from the current cost.
  const cut = sum(lines, (b) => b.qty) < p.qty || p.date < first(lines) || (lines.length >= MAX_BUYS && !explained);
  // Sold in between: working backwards is exact unless shares were sold after the mistyped line; a result outside the
  // remaining prices is impossible, then fall back to their average.
  const back = (p.qty * p.cost - gone.qty * gone.cost) / qty;
  const prices = rest.map((b) => b.cost);
  const possible = back >= Math.min(...prices) && back <= Math.max(...prices);
  const cost = Math.round((cut || (!explained && possible) ? back : average(rest)) * 100) / 100;
  if (!positive(cost)) throw fail('cost', 'Không tính được giá vốn từ danh sách này. Dùng nút Sửa để nhập lại.');
  const position = { ...p, qty, cost, date: cut ? p.date : first(rest) };
  if (rest.length > 1) position.buys = rest; else delete position.buys; // as for a single purchase
  return { position, estimated: !explained };
}

// A corrected quantity, cost or date no longer matches the purchase history, so the history goes.
export function editPosition(p, patch) {
  const next = { ...p, ...patch };
  if (['qty', 'cost', 'date'].some((k) => next[k] !== p[k])) delete next.buys;
  return next;
}

// ---- undo ---- put back only what was deleted, into the data as it is now. -> new data, or null when that is no longer safe.
const insertAt = (list, index, item) => { const next = [...list]; next.splice(index, 0, item); return next; };
const sortedJson = (x) => JSON.stringify(x, (k, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort()) : v));

// The same id or ticker is held again: putting the old one back would double it.
export function restorePosition(data, position, index) {
  if (data.positions.some((p) => p.id === position.id || p.t === position.t)) return null;
  return { ...data, positions: insertAt(data.positions, index, position) };
}
export function restoreTrade(data, trade, index) {
  if (data.trades.some((x) => x.id === trade.id)) return null;
  return { ...data, trades: insertAt(data.trades, index, trade) };
}
// A deleted purchase: the old position comes back only while it is still exactly what the deletion left (`after`).
export function restoreBuy(data, before, after) {
  const now = data.positions.find((p) => p.id === after.id);
  if (!now || sortedJson(now) !== sortedJson(after)) return null;
  return { ...data, positions: data.positions.map((p) => (p === now ? before : p)) };
}

// ---- dividends ---- cash and / or bonus shares, for the shares bought before the ex-date.
export const MAX_DIVS = 40;
export const MAX_SHARE_PCT = 1000; // 100% = one new share per share held, also a 1:2 split
export const DIVIDEND_TAX_PCT = 5; // withheld by the payer on cash dividends
const cents = (x) => Math.round(x * 100) / 100;
const newShares = (qty, pct) => Math.floor((qty * pct) / 100 + 1e-6); // 100 x 0.29 is 28.999... in floating point; fractions are not issued

// The market drops the price by the gross cash and the dilution, so a stop, target or alert set before the ex-date moves the same way.
export function dividendLevel(level, { cash, pct }) {
  if (!positive(level)) return null;
  const moved = Math.round((level - (cash ?? 0)) / (1 + (pct ?? 0) / 100));
  return moved > 0 ? moved : null;
}

// Past dividends TCBS lists for the stock that this position was entitled to and nobody recorded or dismissed: a hint, never applied by itself.
// `f`: the stock's fundamentals (div: cash as a fraction of the 10,000 par value, divShare: new shares per share held).
// A dividend recorded within a few days of the listed date is taken as the same one (the dates of two sources can differ).
// -> [{ date, cash, pct }], oldest first.
// No age limit: a buy entered today may be years old, and a missed dividend keeps skewing its cost until it is dealt with.
const SAME_DIV_DAYS = 7;
const daysApart = (a, b) => Math.abs(Date.parse(a) - Date.parse(b)) / 86400000;
export function pendingDividends(p, f, session) {
  if (!isDay(session)) return [];
  const byDate = new Map();
  const add = (rows, key, scale) => {
    for (const r of Array.isArray(rows) ? rows : []) {
      if (!isDay(r?.date) || !positive(r.pct) || r.date > session) continue;
      const d = byDate.get(r.date) ?? { date: r.date, cash: null, pct: null };
      d[key] = cents((d[key] ?? 0) + r.pct * scale);
      byDate.set(r.date, d);
    }
  };
  add(f?.div, 'cash', 10000);
  add(f?.divShare, 'pct', 100);
  const known = (d) => p.divs?.some((x) => x.date === d.date || (!byDate.has(x.date) && daysApart(x.date, d.date) <= SAME_DIV_DAYS)) || p.skipDivs?.includes(d.date);
  const held = (d) => p.date < d.date && p.qty > sum(buysOf(p).filter((b) => b.date >= d.date), (b) => b.qty);
  return [...byDate.values()].filter((d) => held(d) && !known(d)).sort((a, b) => a.date.localeCompare(b.date));
}
export const skipDividends = (p, dates) => ({ ...p, skipDivs: [...new Set([...(p.skipDivs ?? []), ...dates])].slice(-MAX_DIVS) });

// `div`: { date: the ex-date, cash: đồng per share before tax, pct: new shares per 100 held, tax: % withheld from the cash }.
// The cash received after tax lowers the cost, new shares spread it over more shares; money put in minus cash received is unchanged.
// -> { position, eligible, added, received }. After a partial sale the oldest shares count as sold, as in valuePosition.
// Error codes: 'none' (nothing held before the ex-date), 'cost' (the cash is worth more than the shares cost).
export function applyDividend(p, { date, cash = null, pct = null, tax = DIVIDEND_TAX_PCT }, { levels = true } = {}) {
  const lines = buysOf(p);
  const late = (b) => b.date >= date;
  const eligible = p.date >= date ? 0 : Math.max(0, p.qty - sum(lines.filter(late), (b) => b.qty));
  if (!(eligible > 0)) throw fail('none', 'Số cổ phiếu đang giữ đều mua từ ngày này trở đi, nên không được nhận đợt cổ tức này.');
  const net = (cash ?? 0) * (1 - tax / 100);
  const added = newShares(eligible, pct ?? 0);
  const qty = p.qty + added;
  const cost = cents((p.qty * p.cost - eligible * net) / qty);
  let [before, after] = [0, 0];
  const buys = lines.map((b) => {
    if (late(b)) return b;
    before += b.qty;
    const grown = before + newShares(before, pct ?? 0) - after; // rounded on the running total, so the lines add up to the whole
    after += grown;
    return { date: b.date, qty: grown, cost: cents(((b.cost - net) * b.qty) / grown) };
  });
  if (!positive(cost) || !buys.every((b) => positive(b.cost))) {
    throw fail('cost', 'Tiền cổ tức lớn hơn giá vốn nên không tính tiếp được. Xem lại số tiền mỗi cổ phiếu.');
  }
  const position = { ...p, qty, cost, divs: [...(p.divs ?? []), { date, cash, pct, tax: cash === null ? null : tax }].slice(-MAX_DIVS) };
  if (p.buys?.length) position.buys = buys;
  if (levels) for (const k of ['stop', 'target']) position[k] = dividendLevel(p[k], { cash, pct });
  return { position, eligible, added, received: eligible * net };
}

// `dayBase`: what the day's result is measured against: yesterday's market value, or the cost of what was bought on the session date.
// `gain`: market value minus cost with the buying fee, as brokers show it. `pnl`: what is left after also paying to sell.
// Day numbers stay null when the last candle is not the session's; shares bought after that candle are left out.
export function valuePosition(p, quote, fees) {
  const out = {
    missing: true, stale: false, boughtInSession: false, price: null, value: null, costNet: null, exitNet: null, gain: null, gainPct: null, pnl: null, pnlPct: null,
    dayPnl: null, dayBase: null, toStopPct: null, toTargetPct: null, stopHit: null, targetHit: null, pnlAtStop: null, exitDays: null,
  };
  if (!positive(quote?.price)) return out;
  const { price, chg, date } = quote;
  const { qty, cost, stop, target } = p;
  const fee = feeRates(fees);
  out.missing = false;
  out.stale = Boolean(quote.stale);
  out.price = price;
  out.value = qty * price;
  if (positive(quote.tb20Bn)) out.exitDays = out.value / (quote.tb20Bn * 1e9 * (EXIT_SHARE_PCT / 100));
  if (fee !== null) {
    out.costNet = qty * cost * (1 + fee.buy);
    out.exitNet = out.value * (1 - fee.sell);
    out.gain = out.value - out.costNet;
    out.gainPct = out.costNet > 0 ? (out.gain / out.costNet) * 100 : null;
    out.pnl = out.exitNet - out.costNet;
    out.pnlPct = out.costNet > 0 ? (out.pnl / out.costNet) * 100 : null;
  }
  if (!out.stale) {
    // After a partial sale the oldest shares are the ones taken as sold.
    const later = date ? sum(buysOf(p).filter((b) => b.date > date), (b) => b.qty) : 0;
    const held = Math.max(0, qty - later);
    const fresh = date ? buysOf(p).filter((b) => b.date === date) : [];
    const freshQty = Math.min(held, sum(fresh, (b) => b.qty));
    const freshCost = freshQty > 0 ? sum(fresh, (b) => b.qty * b.cost) / sum(fresh, (b) => b.qty) : 0;
    const old = held - freshQty;
    out.boughtInSession = freshQty > 0;
    if (held > 0 && (old === 0 || fin(chg))) {
      out.dayPnl = (old > 0 ? old * chg : 0) + freshQty * (price - freshCost);
      out.dayBase = (old > 0 ? old * (price - chg) : 0) + freshQty * freshCost;
    }
  }
  out.stopHit = positive(stop) && price <= stop;
  out.targetHit = positive(target) && price >= target;
  if (positive(stop)) {
    out.toStopPct = ((price - stop) / price) * 100;
    if (fee !== null) out.pnlAtStop = qty * stop * (1 - fee.sell) - out.costNet;
  }
  if (positive(target)) out.toTargetPct = ((target - price) / price) * 100;
  return out;
}

// Totals cover the lots that have a price; `missing` lists the tickers left out.
// `atStops` covers priced lots with a stop: `noStop` and `stopsMissing` count what it leaves out,
// `stopsHit` the lots already at or under their stop (selling now may lose more than atStops says).
export function summarize(positions, quotes, settings, dataset = null) {
  const lots = positions.map((p) => ({ p, q: quotes.get(p.t) ?? null, v: valuePosition(p, quotes.get(p.t) ?? null, settings) }));
  const priced = lots.filter((l) => !l.v.missing);
  const value = sumAll(priced, (l) => l.v.value);
  const cash = Number.isFinite(settings?.cash) && settings.cash > 0 ? settings.cash : 0;
  const totalCapital = value === null ? (cash > 0 ? cash : null) : value + cash;
  const cashPct = totalCapital > 0 ? (cash / totalCapital) * 100 : 0;
  const cost = sumAll(priced, (l) => l.v.costNet);
  const pnl = sumAll(priced, (l) => l.v.pnl);
  const gain = sumAll(priced, (l) => l.v.gain);
  const day = priced.filter((l) => l.v.dayPnl !== null);
  const dayPnl = sumAll(day, (l) => l.v.dayPnl);
  const dayBase = sumAll(day, (l) => l.v.dayBase);
  const withStop = priced.filter((l) => positive(l.p.stop));

  const group = (keyOf, make) => {
    const by = new Map();
    for (const l of priced) {
      const key = keyOf(l);
      if (!by.has(key)) by.set(key, { ...make(l), value: 0 });
      by.get(key).value += l.v.value;
    }
    return [...by.values()].map((g) => ({ ...g, pct: totalCapital > 0 ? (g.value / totalCapital) * 100 : null })).sort((a, b) => b.value - a.value);
  };
  const byTicker = group((l) => l.p.t, (l) => ({ t: l.p.t, ind: l.q.ind ?? null }))
    .map((g) => ({ ...g, heavy: g.pct > TICKER_LIMIT_PCT }));
  const byIndustry = group((l) => l.q.ind ?? null, (l) => ({ name: l.q.ind ?? UNKNOWN_INDUSTRY, known: Boolean(l.q.ind) }))
    .map((g) => ({
      ...g, heavy: g.known && g.pct > INDUSTRY_LIMIT_PCT,
      tickers: byTicker.filter((x) => (x.ind ?? UNKNOWN_INDUSTRY) === g.name).map((x) => x.t),
    }));

  const atStops = sumAll(withStop, (l) => l.v.pnlAtStop);
  const atStopsPct = fin(atStops) && totalCapital > 0 ? (atStops / totalCapital) * 100 : null;
  const stocks = Array.isArray(dataset?.stocks) ? new Map(dataset.stocks.map((s) => [s.t, s])) : null;
  let belowMa200Count = null;
  let belowMa200Pct = null;
  let flaggedCount = null;
  let flaggedPct = null;
  if (stocks !== null) {
    let belowVal = 0;
    let flagVal = 0;
    belowMa200Count = 0;
    flaggedCount = 0;
    for (const g of byTicker) {
      const stock = stocks.get(g.t);
      if (!stock) continue;
      const ma200 = pricePosition(stock)?.ma200Pct;
      if (fin(ma200) && ma200 < 0) { belowMa200Count += 1; belowVal += g.value; }
      if (riskFlags(stock).length > 0) { flaggedCount += 1; flagVal += g.value; }
    }
    if (value > 0) {
      belowMa200Pct = (belowVal / value) * 100;
      flaggedPct = (flagVal / value) * 100;
    }
  }

  return {
    count: positions.length, value, cash, totalCapital, cashPct, cost, gain, gainPct: gain !== null && cost > 0 ? (gain / cost) * 100 : null, pnl, pnlPct: pnl !== null && cost > 0 ? (pnl / cost) * 100 : null,
    dayPnl, dayPct: dayPnl !== null && dayBase > 0 ? (dayPnl / dayBase) * 100 : null,
    dayUnknown: priced.length - day.length, boughtInSession: day.filter((l) => l.v.boughtInSession).length,
    byTicker, byIndustry,
    atStops, atStopsPct,
    belowMa200Count, belowMa200Pct, flaggedCount, flaggedPct,
    noStop: positions.filter((p) => !positive(p.stop)).length,
    stopsHit: withStop.filter((l) => l.v.stopHit).length,
    stopsMissing: lots.filter((l) => l.v.missing && positive(l.p.stop)).length,
    stale: priced.filter((l) => l.v.stale).length,
    missing: [...new Set(lots.filter((l) => l.v.missing).map((l) => l.p.t))],
  };
}

// ---- trades ----
export function tradeResult(trade) {
  const fee = feeRates(trade);
  if (fee === null || !positive(trade.qty) || !positive(trade.cost) || !positive(trade.sell)) return { pnl: null, pnlPct: null };
  const paid = trade.qty * trade.cost * (1 + fee.buy);
  const pnl = trade.qty * trade.sell * (1 - fee.sell) - paid;
  return { pnl, pnlPct: (pnl / paid) * 100 };
}

// Sells all or part of one position at its average cost and records the trade. Error codes: 'id', 'qty', 'price', 'date', 'fee'.
export function sellPosition(data, id, { qty, price, date, feePct, sellPct, tradeId = null } = {}) {
  const lot = data.positions.find((p) => p.id === id);
  if (!lot) throw fail('id', 'Mã này không còn trong danh mục.');
  // Whole shares only, except when closing a position that was imported with a fraction.
  if (!positive(qty) || qty > lot.qty || !(Number.isInteger(qty) || qty === lot.qty)) throw fail('qty', 'Số lượng không hợp lệ.');
  if (!positive(price)) throw fail('price', 'Giá bán không hợp lệ.');
  if (!isDay(date) || date < lot.date) throw fail('date', 'Ngày bán không hợp lệ.');
  const fees = feePct === undefined ? { feePct: data.settings?.feePct, sellPct: data.settings?.sellPct } : { feePct, sellPct };
  if (feeRates(fees) === null) throw fail('fee', 'Phí không hợp lệ.');
  const used = new Set(data.trades.map((x) => x.id));
  let n = 1;
  while (used.has(`${lot.id}-s${n}`)) n += 1;
  const trade = { id: tradeId ?? `${lot.id}-s${n}`, t: lot.t, qty, cost: lot.cost, sell: price, date: lot.date, sellDate: date, feePct: fees.feePct, ...(fin(fees.sellPct) ? { sellPct: fees.sellPct } : {}), note: lot.note ?? '' };
  const positions = qty === lot.qty
    ? data.positions.filter((p) => p.id !== id)
    : data.positions.map((p) => (p.id === id ? { ...p, qty: p.qty - qty } : p));
  return { ...data, positions, trades: [...data.trades, trade] };
}

// Percentages are plain averages over trades (not weighted by size); total is in đồng.
export function tradeStats(trades) {
  const done = trades.map(tradeResult).filter((r) => r.pnl !== null);
  if (done.length === 0) return null;
  const wins = done.filter((r) => r.pnl >= EVEN_VND);
  const losses = done.filter((r) => r.pnl <= -EVEN_VND);
  return {
    count: done.length, wins: wins.length, losses: losses.length, even: done.length - wins.length - losses.length,
    winRate: (wins.length / done.length) * 100,
    avgWinPct: mean(wins.map((r) => r.pnlPct)), avgLossPct: mean(losses.map((r) => r.pnlPct)),
    expectancyPct: mean(done.map((r) => r.pnlPct)), total: sum(done, (r) => r.pnl),
  };
}

// Sold trades by sale date: 'year' = this calendar year, '90d' = today and the 89 days before; anything else = all.
export function tradesIn(trades, period, today) {
  let from = null;
  if (period === 'year') from = `${today.slice(0, 4)}-01-01`;
  if (period === '90d') from = new Date(Date.parse(`${today}T00:00:00Z`) - 89 * 864e5).toISOString().slice(0, 10);
  return from === null ? trades : trades.filter((x) => x.sellDate >= from && x.sellDate <= today);
}

// Loss when the price falls by the daily limit for 3 sessions right after buying and can only be sold then. Fees and tax included.
// Unknown exchange: the HOSE band, the narrowest one, so the real loss can be larger.
export const FLOOR_DAYS = 3;
const BANDS = { HOSE: 7, HNX: 10, UPCOM: 15 }; // daily price limit, %
export function floorLoss({ qty, entry, ex = null, fees }) {
  const fee = feeRates(fees);
  if (!positive(qty) || !positive(entry) || fee === null) return null;
  const known = BANDS[String(ex ?? '').toUpperCase()] ?? null;
  const band = known ?? BANDS.HOSE;
  const exit = entry * (1 - band / 100) ** FLOOR_DAYS;
  return { loss: qty * (entry * (1 + fee.buy) - exit * (1 - fee.sell)), band, known: known !== null };
}

// ---- how many shares ---- arithmetic on the user's own loss limit, not advice.
export const LOT = 100;
export const MAX_RISK_PCT = 10;
// The most shares, in whole lots, that lose at most riskPct % of the capital when sold at the stop (fees and tax included)
// and that the capital can pay for. -> null when it cannot be computed. qty 0: not even one lot; needCapital is what one lot takes.
export function positionSize({ capital, riskPct, entry, stop, fees }) {
  const fee = feeRates(fees);
  if (!positive(capital) || !positive(riskPct) || !positive(entry) || !positive(stop) || stop >= entry || fee === null) return null;
  const costEach = entry * (1 + fee.buy);
  const lossEach = costEach - stop * (1 - fee.sell);
  const budget = capital * (riskPct / 100);
  const lots = (amount, each) => Math.floor(amount / (each * LOT) + 1e-9);
  const [byRisk, byCash] = [lots(budget, lossEach), lots(capital, costEach)];
  const qty = Math.min(byRisk, byCash) * LOT;
  const sharePct = (qty * entry / capital) * 100;
  return {
    qty, budget, value: qty * entry, cost: qty * costEach, loss: qty * lossEach, sharePct,
    limitedBy: byCash < byRisk ? 'cash' : 'risk', overLimit: sharePct > TICKER_LIMIT_PCT,
    needCapital: Math.max(costEach * LOT, (lossEach * LOT) / (riskPct / 100)),
  };
}

// ---- typed numbers ----
// Vietnamese typing: "." groups thousands, "," is the decimal mark. -> { value, error }, error: 'blank' | 'bad' | 'ambiguous' | null.
// Ambiguous: "48.35" and "0.500" (thousands or decimals?), "48,350" (48350 or 48.35?). Never guessed.
export function parseVnNumber(text) {
  const s = String(text ?? '').replace(/[\s\u00a0\u202f]+/g, ' ').trim();
  const no = (error) => ({ value: null, error });
  if (s === '') return no('blank');
  let plain = null;
  if (/^\d+$/.test(s)) plain = s;
  else if (/^[1-9]\d{0,2}(\.\d{3})+(,\d+)?$/.test(s)) plain = s.replace(/\./g, '').replace(',', '.');
  else if (/^[1-9]\d{0,2}( \d{3})+(,\d+)?$/.test(s)) plain = s.replace(/ /g, '').replace(',', '.');
  else if (/^[1-9]\d{0,2}(,\d{3}){2,}$/.test(s) || /^[1-9]\d{0,2}(,\d{3})+\.\d+$/.test(s)) plain = s.replace(/,/g, '');
  else if (/^[1-9]\d{0,2},\d{3}$/.test(s)) return no('ambiguous');
  else if (/^\d+,\d+$/.test(s)) plain = s.replace(',', '.');
  else if (/^\d+\.\d+$/.test(s)) return no('ambiguous');
  const value = plain === null ? NaN : Number(plain);
  return Number.isFinite(value) && value <= MAX_AMOUNT ? { value, error: null } : no('bad');
}

// A fee is a small percentage, so "0.5" and "0,5" both mean one half.
export function parseFeePct(text, max = MAX_FEE_PCT) {
  const s = String(text ?? '').trim().replace(/\s*%$/, '');
  if (s === '') return { value: null, error: 'blank' };
  const value = /^\d+([.,]\d+)?$/.test(s) ? Number(s.replace(',', '.')) : NaN;
  return value <= max ? { value, error: null } : { value: null, error: 'bad' };
}

// Text for an input that parseVnNumber reads back as the same number.
const inputFormat = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 6 });
export function formatVnInput(n) {
  if (!fin(n)) return '';
  const s = inputFormat.format(n);
  return /^\d{1,3},\d{3}$/.test(s) ? `${s}0` : s;
}

// Puts the thousands dots in while the user types. `prev` = the text before this edit, `text` and `caret` = right after it.
// Only plain "digits, maybe one decimal comma" is touched. A dot the user puts in stays theirs until the number is whole again,
// so "48.35" never turns into 4.835 behind their back.
const groupDots = (s) => {
  const m = /^([\d.]*)(,\d*)?$/.exec(s);
  const digits = m?.[1].replace(/\./g, '');
  if (!digits) return s;
  return (digits[0] === '0' ? digits : digits.replace(/\B(?=(\d{3})+$)/g, '.')) + (m[2] ?? '');
};
export function groupTyped(prev, text, caret) {
  const out = groupDots(text);
  if (out === text) return { text, caret };
  let a = 0;
  while (a < prev.length && a < text.length && prev[a] === text[a]) a += 1;
  let b = 0;
  while (b < prev.length - a && b < text.length - a && prev.at(-1 - b) === text.at(-1 - b)) b += 1;
  const ownDot = text.slice(a, text.length - b).includes('.') || (text.includes('.') && groupDots(prev) !== prev);
  if (ownDot) return { text, caret };
  const left = text.slice(0, caret).replace(/\./g, '').length; // the caret keeps the same digits on its left
  let at = 0;
  for (let seen = 0; seen < left; at += 1) if (out[at] !== '.') seen += 1;
  return { text: out, caret: at };
}

// 48,35 typed for a 48.350 đồng stock.
export const looksLikeThousands = (typed, reference) => fin(typed) && fin(reference) && typed < 1000 && reference > 1000;

// ---- forms: typed text -> { value, errors } with one short message per wrong field ----
const NUMBER_ERROR = {
  bad: 'Số không hợp lệ. Ví dụ: 48.350.',
  ambiguous: 'Chưa rõ là số nào. Viết liền, ví dụ 48350.',
};
function readNumber(text, { required = false, whole = false } = {}) {
  const { value, error } = parseVnNumber(text);
  if (error === 'blank') return required ? { error: 'Cần nhập ô này.' } : { value: null };
  if (error) return { error: NUMBER_ERROR[error] };
  if (value <= 0) return { error: 'Phải lớn hơn 0.' };
  if (whole && !Number.isInteger(value)) return { error: 'Phải là số nguyên.' };
  return { value };
}
function readDay(text, today) {
  if (!isDay(text)) return { error: 'Cần chọn ngày.' };
  return text > today ? { error: 'Ngày ở tương lai.' } : { value: text };
}
function collect(results) {
  const value = {};
  const errors = {};
  for (const [key, r] of Object.entries(results)) {
    if (r.error) errors[key] = r.error; else value[key] = r.value;
  }
  return { value, errors };
}

function readTicker(text) {
  const t = String(text ?? '').trim().toUpperCase();
  return /^[A-Z0-9]{2,10}$/.test(t) ? { value: t } : { error: 'Mã gồm 2–10 chữ hoặc số.' };
}

export function readSizeForm(f) {
  const risk = parseFeePct(f.risk, MAX_RISK_PCT); // a small percentage: "0.5" and "0,5" are both one half
  const entry = readNumber(f.entry, { required: true });
  const stop = readNumber(f.stop, { required: true });
  return collect({
    capital: readNumber(f.capital, { required: true }),
    risk: risk.error || risk.value <= 0 ? { error: `Nhập số trên 0, tối đa ${MAX_RISK_PCT}. Ví dụ: 1.` } : risk,
    code: String(f.code ?? '').trim() === '' ? { value: null } : readTicker(f.code),
    entry,
    stop: stop.value >= entry.value ? { error: 'Phải thấp hơn giá mua.' } : stop,
  });
}

export function readPositionForm(f, { today }) {
  return collect({
    t: readTicker(f.t),
    qty: readNumber(f.qty, { required: true, whole: true }),
    cost: readNumber(f.cost, { required: true }),
    date: readDay(f.date, today),
    stop: readNumber(f.stop),
    target: readNumber(f.target),
    note: { value: String(f.note ?? '').trim() },
  });
}

// Cash or shares, at least one. The tax only matters with cash.
export function readDividendForm(f, { lot, today }) {
  const date = readDay(f.date, today);
  const pct = parseFeePct(f.pct, MAX_SHARE_PCT);
  const tax = parseFeePct(f.tax, 100);
  const cash = readNumber(f.cash);
  const noShares = pct.error === 'blank';
  return collect({
    date: date.value <= lot.date ? { error: 'Phải sau ngày mua đầu tiên.' } : date,
    cash: cash.value === null && noShares ? { error: 'Nhập tiền mặt hoặc % cổ phiếu.' } : cash,
    pct: noShares ? { value: null }
      : pct.error || pct.value <= 0 ? { error: `Nhập số trên 0, tối đa ${MAX_SHARE_PCT}. Ví dụ: 10.` } : { value: pct.value },
    tax: cash.value == null ? { value: DIVIDEND_TAX_PCT }
      : tax.error || tax.value >= 100 ? { error: 'Nhập số từ 0 đến dưới 100. Ví dụ: 5.' } : { value: tax.value },
  });
}

export function readSellForm(f, { lot, today }) {
  // Closing a lot with a fraction is fine; any other quantity is whole.
  const all = parseVnNumber(f.qty).value === lot.qty;
  const qty = all ? { value: lot.qty } : readNumber(f.qty, { required: true, whole: true });
  const date = readDay(f.date, today);
  return collect({
    qty: qty.value > lot.qty ? { error: 'Nhiều hơn số đang giữ.' } : qty,
    price: readNumber(f.price, { required: true }),
    date: date.value < lot.date ? { error: 'Trước ngày mua.' } : date,
  });
}
