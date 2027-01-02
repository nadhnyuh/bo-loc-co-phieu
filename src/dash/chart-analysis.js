// Pure technical chart analysis engine (Price & Volume / VSA, multi-timeframe Daily+Weekly MA,
// hierarchical horizontal S/R, major/minor trendlines with role-reversal detection, RS, RSI/MACD & divergence).
// Strictly objective: no price targets, no win probabilities, no buy/sell advice.
import { sma, rsiWilder, macd, avgVolumeBefore, cmf, obv } from '../indicators/indicators.js';
import { last, pctChange, vsIndex } from './stats.js';
import { fmtNum, fmtPct } from '../shared/format.js';

const fin = (x) => typeof x === 'number' && Number.isFinite(x);
const arr = (x) => (Array.isArray(x) ? x : []);

function sliceSeries(series, bars) {
  const close = arr(series?.close);
  const n = Math.min(bars, close.length);
  if (n === 0) return null;
  const from = close.length - n;
  const cut = (a) => (Array.isArray(a) && a.length === close.length ? a.slice(from) : close.slice(from));
  return {
    offset: from,
    n,
    date: arr(series?.date).length === close.length ? series.date.slice(from) : [],
    open: cut(series?.open),
    high: cut(series?.high),
    low: cut(series?.low),
    close: close.slice(from),
    volume: Array.isArray(series?.volume) && series.volume.length === close.length ? series.volume.slice(from) : new Array(n).fill(null),
  };
}

// Local swing highs/lows with k bars on each side.
export function findPivots(series, k = 4) {
  const high = arr(series?.high?.length === series?.close?.length ? series.high : series?.close);
  const low = arr(series?.low?.length === series?.close?.length ? series.low : series?.close);
  const n = Math.min(high.length, low.length);
  const highs = [];
  const lows = [];
  if (n < 2 * k + 1) return { highs, lows };
  for (let i = k; i < n - k; i++) {
    const h = high[i];
    const l = low[i];
    if (fin(h)) {
      let ok = true;
      for (let j = i - k; j <= i + k; j++) {
        if (j === i) continue;
        if (!fin(high[j]) || high[j] > h || (j < i && high[j] === h)) { ok = false; break; }
      }
      if (ok) highs.push({ i, v: h });
    }
    if (fin(l)) {
      let ok = true;
      for (let j = i - k; j <= i + k; j++) {
        if (j === i) continue;
        if (!fin(low[j]) || low[j] < l || (j < i && low[j] === l)) { ok = false; break; }
      }
      if (ok) lows.push({ i, v: l });
    }
  }
  return { highs, lows };
}

// Count how many sessions in the last `win` bars had their [low..high] or close inside [level*(1-tol), level*(1+tol)].
function congestionCount(s, level, win = 60, tol = 0.015) {
  const start = Math.max(0, s.n - win);
  const lo = level * (1 - tol);
  const hi = level * (1 + tol);
  let count = 0;
  for (let i = start; i < s.n; i++) {
    const c = s.close[i];
    const h = s.high[i];
    const l = s.low[i];
    if ((fin(c) && c >= lo && c <= hi) || (fin(l) && fin(h) && l <= hi && h >= lo)) count++;
  }
  return { count, total: s.n - start };
}

// Cluster nearby price levels within `tol` relative distance.
function clusterLevels(points, tol = 0.018) {
  const sorted = [...points].filter((p) => fin(p.v)).sort((a, b) => a.v - b.v);
  const clusters = [];
  for (const p of sorted) {
    const cur = clusters.at(-1);
    if (cur && Math.abs(p.v - cur.avg) / Math.max(1e-9, cur.avg) <= tol) {
      cur.items.push(p);
      cur.sum += p.v;
      cur.avg = cur.sum / cur.items.length;
      cur.majorTouches += p.major ? 1 : 0;
      cur.lastI = Math.max(cur.lastI, p.i);
    } else {
      clusters.push({ items: [p], sum: p.v, avg: p.v, majorTouches: p.major ? 1 : 0, lastI: p.i });
    }
  }
  return clusters;
}

// Find hierarchical horizontal support & resistance levels (major = thick, minor = thin/dashed).
export function horizontalLevels(series, window = 120) {
  const s = sliceSeries(series, window);
  if (!s || s.n < 15) return { resistances: [], supports: [] };
  const cur = last(s.close);
  if (!fin(cur) || cur <= 0) return { resistances: [], supports: [] };

  const majorPiv = findPivots(s, 5);
  const minorPiv = findPivots(s, 2);

  // Also scan a 60-bar price congestion histogram (like "gia tung luu lai X/60 phien")
  const congWin = Math.min(60, s.n);
  const recentCloses = s.close.slice(-congWin).filter(fin);
  const minP = Math.min(...recentCloses);
  const maxP = Math.max(...recentCloses);
  const congCandidates = [];
  if (maxP > minP * 1.02) {
    const steps = 20;
    const step = (maxP - minP) / steps;
    for (let b = 0; b <= steps; b++) {
      const lvl = minP + b * step;
      const { count, total } = congestionCount(s, lvl, congWin, 0.015);
      if (count >= Math.max(8, Math.round(total * 0.28))) {
        congCandidates.push({ v: lvl, i: s.n - 1, major: true, congBars: count, congTotal: total });
      }
    }
  }

  const allPts = [
    ...majorPiv.highs.map((p) => ({ ...p, major: true })),
    ...majorPiv.lows.map((p) => ({ ...p, major: true })),
    ...minorPiv.highs.map((p) => ({ ...p, major: false })),
    ...minorPiv.lows.map((p) => ({ ...p, major: false })),
    ...congCandidates,
  ];
  const clusters = clusterLevels(allPts, 0.018);

  const scored = clusters.map((cl) => {
    const price = cl.avg;
    const { count, total } = congestionCount(s, price, congWin, 0.015);
    const touches = cl.items.filter((x) => !x.congBars).length;
    const isMajor = cl.majorTouches >= 2 || count >= Math.max(10, Math.round(total * 0.35)) || (cl.majorTouches >= 1 && touches >= 3);
    const dist = Math.abs(price - cur) / cur;
    const score = (isMajor ? 10 : 0) + touches * 1.8 + count * 0.25 - dist * 12;
    return { price, strength: isMajor ? 'major' : 'minor', touches, bars: count, total, dist, score, lastI: cl.lastI };
  });

  // Separate into resistance (>= +0.8% above current) and support (<= -0.8% below current), keep within 35% of current price.
  const pickSide = (list) => {
    const valid = list.filter((x) => x.dist >= 0.008 && x.dist <= 0.38);
    if (valid.length === 0) return [];
    // Pick 1 strongest major (or highest-score if none qualifies as major)
    const majors = valid.filter((x) => x.strength === 'major').sort((a, b) => b.score - a.score);
    const out = [];
    if (majors.length > 0) {
      out.push(majors[0]);
    } else {
      const top = [...valid].sort((a, b) => b.score - a.score)[0];
      out.push({ ...top, strength: 'major' });
    }
    // Add up to 2 minor levels clearly separated (>= 2.5%) from already picked levels, nearest first
    const rest = valid
      .filter((x) => Math.abs(x.price - out[0].price) / cur >= 0.025)
      .sort((a, b) => a.dist - b.dist);
    for (const cand of rest) {
      if (out.length >= 3) break;
      if (out.every((e) => Math.abs(cand.price - e.price) / cur >= 0.025)) {
        out.push({ ...cand, strength: 'minor' });
      }
    }
    return out.sort((a, b) => a.dist - b.dist);
  };

  const resistances = pickSide(scored.filter((x) => x.price > cur));
  const supports = pickSide(scored.filter((x) => x.price < cur));
  return { resistances, supports };
}

// Validate a candidate trendline between p1 and p2 on series s.
function evalTrendline(s, p1, p2, kind) {
  if (!p1 || !p2 || p2.i <= p1.i + 3) return null;
  const slope = (p2.v - p1.v) / (p2.i - p1.i);
  const at = (i) => p1.v + slope * (i - p1.i);
  const endI = s.n - 1;
  const endVal = at(endI);
  const cur = s.close[endI];
  if (!fin(endVal) || !fin(cur) || endVal <= 0) return null;
  // Reject extreme projections far outside chart range (> 45% away from current price)
  if (Math.abs(endVal - cur) / cur > 0.45) return null;

  // Check body violations between p1.i and endI - 5 (leave last 5 bars to detect recent breakout/breakdown)
  const checkTo = Math.max(p2.i, endI - 5);
  let violations = 0;
  let touches = 2;
  for (let i = p1.i + 1; i <= checkTo; i++) {
    const lv = at(i);
    if (!fin(lv) || !fin(s.close[i])) continue;
    const tol = lv * 0.008;
    if (kind === 'res') {
      if (s.close[i] > lv + tol) violations++;
      else if (i !== p2.i && fin(s.high[i]) && Math.abs(s.high[i] - lv) <= lv * 0.012) touches++;
    } else {
      if (s.close[i] < lv - tol) violations++;
      else if (i !== p2.i && fin(s.low[i]) && Math.abs(s.low[i] - lv) <= lv * 0.012) touches++;
    }
  }
  const span = Math.max(1, checkTo - p1.i);
  if (violations > Math.max(2, Math.floor(span * 0.08))) return null;

  // Determine current role: intact, recently broken support (role reversal -> resistance), or recently broken resistance
  let role = kind === 'res' ? 'resistance' : 'support';
  let recentBreak = false;
  if (kind === 'sup' && cur < endVal * 0.992) {
    // Was above trendline within last 6 bars and just broke below?
    const look = Math.max(p2.i, endI - 6);
    let wasAbove = false;
    for (let i = look; i < endI; i++) {
      if (fin(s.close[i]) && s.close[i] >= at(i) * 0.995) { wasAbove = true; break; }
    }
    if (wasAbove) {
      role = 'broken_support';
      recentBreak = true;
    } else {
      return null; // broken long ago, no longer active support
    }
  } else if (kind === 'res' && cur > endVal * 1.008) {
    const look = Math.max(p2.i, endI - 6);
    let wasBelow = false;
    for (let i = look; i < endI; i++) {
      if (fin(s.close[i]) && s.close[i] <= at(i) * 1.005) { wasBelow = true; break; }
    }
    if (wasBelow) {
      role = 'broken_resistance';
      recentBreak = true;
    } else {
      return null;
    }
  }

  return {
    i1: p1.i,
    v1: p1.v,
    i2: endI,
    v2: endVal,
    p2i: p2.i,
    slope,
    kind,
    role,
    recentBreak,
    touches,
    span: endI - p1.i,
  };
}

// Find hierarchical diagonal trendlines (major + minor) on the given window.
export function trendLines(series, window = 120) {
  const s = sliceSeries(series, window);
  if (!s || s.n < 20) return { lines: [] };
  const majorPiv = findPivots(s, 5);
  const minorPiv = findPivots(s, 2);
  const lines = [];

  const bestLine = (pivots, kind, strength, minSpan, skipFn = null) => {
    let best = null;
    for (let a = 0; a < pivots.length - 1; a++) {
      for (let b = a + 1; b < pivots.length; b++) {
        const p1 = pivots[a];
        const p2 = pivots[b];
        if (p2.i - p1.i < minSpan) continue;
        // Resistance trendline should slope downward or flat; support trendline upward or downward channel
        if (kind === 'res' && p2.v > p1.v * 1.03) continue;
        if (skipFn && skipFn(p1, p2)) continue;
        const cand = evalTrendline(s, p1, p2, kind);
        if (!cand) continue;
        const score = cand.touches * 3 + (cand.recentBreak ? 4 : 0) + (strength === 'major' ? cand.span * 0.08 : -Math.abs(s.n - 1 - p2.i) * 0.15);
        if (!best || score > best.score) best = { ...cand, strength, score };
      }
    }
    return best;
  };

  // Major resistance & support across wider span
  const majRes = bestLine(majorPiv.highs, 'res', 'major', Math.min(18, Math.floor(s.n * 0.25)));
  const majSup = bestLine(majorPiv.lows, 'sup', 'major', Math.min(18, Math.floor(s.n * 0.25)));
  if (majRes) lines.push(majRes);
  if (majSup) lines.push(majSup);

  // Minor (shorter-term recent) resistance & support — must differ clearly in slope/position from major
  const recentCut = Math.max(0, s.n - Math.min(55, Math.floor(s.n * 0.6)));
  const recentHighs = minorPiv.highs.filter((p) => p.i >= recentCut);
  const recentLows = minorPiv.lows.filter((p) => p.i >= recentCut);

  const minRes = bestLine(recentHighs, 'res', 'minor', 6, (p1, p2) =>
    majRes && Math.abs(p1.i - majRes.i1) <= 3 && Math.abs(p2.i - majRes.p2i) <= 3);
  const minSup = bestLine(recentLows, 'sup', 'minor', 6, (p1, p2) =>
    majSup && Math.abs(p1.i - majSup.i1) <= 3 && Math.abs(p2.i - majSup.p2i) <= 3);

  const cur = last(s.close);
  if (minRes && (!majRes || Math.abs(minRes.v2 - majRes.v2) / cur >= 0.02)) lines.push(minRes);
  if (minSup && (!majSup || Math.abs(minSup.v2 - majSup.v2) / cur >= 0.02)) lines.push(minSup);

  return { lines };
}

// Trader-grade Price & Volume (VSA / Price Action) analysis.
export function analyzePriceVolume(series) {
  const close = arr(series?.close);
  const n = close.length;
  if (n < 6) return null;
  const open = arr(series?.open).length === n ? series.open : close;
  const high = arr(series?.high).length === n ? series.high : close;
  const low = arr(series?.low).length === n ? series.low : close;
  const volume = arr(series?.volume).length === n ? series.volume : [];

  const i = n - 1;
  const c = close[i];
  const prev = close[i - 1];
  const o = fin(open[i]) ? open[i] : prev;
  const h = fin(high[i]) ? high[i] : Math.max(c, o);
  const l = fin(low[i]) ? low[i] : Math.min(c, o);
  const v = fin(volume[i]) ? volume[i] : null;
  if (!fin(c) || !fin(prev) || prev <= 0) return null;

  const chgPct = ((c - prev) / prev) * 100;
  const ret5 = pctChange(close, 5);
  const avgVol20 = avgVolumeBefore(volume, 20);
  const volRatio = fin(v) && fin(avgVol20) && avgVol20 > 0 ? v / avgVol20 : null;
  const tradedValBn = fin(v) ? (c * v) / 1e9 : null;

  // Close position within the day's range: 0 = closed at low, 1 = closed at high
  const range = h - l;
  const closePos = range > 0 ? (c - l) / range : 0.5;
  const upperWick = range > 0 ? (h - Math.max(o, c)) / range : 0;
  const lowerWick = range > 0 ? (Math.min(o, c) - l) / range : 0;

  let signal = 'neutral';
  let chip = null;
  const lines = [];

  // 1. Primary Price + Volume interpretation (VSA 3-tier: 1.5-2.2x confirm, 2.2-3.5x surge, >=3.5x climax)
  if (fin(volRatio)) {
    const vTxt = `${fmtNum(volRatio, 1)} lần TB20${fin(tradedValBn) && tradedValBn >= 0.5 ? ` (${fmtNum(tradedValBn, 1)} tỉ)` : ''}`;
    if (volRatio >= 3.5) {
      if (chgPct >= 1.5 && upperWick >= 0.45 && closePos <= 0.55) {
        signal = 'buying_climax';
        chip = { text: 'KL đột biến · Cụt đầu', tone: 'warn' };
        lines.push(`Khối lượng đột biến gấp ${vTxt} nhưng nến bị bán cụt đầu (tăng ${fmtPct(chgPct)}) — cảnh giác cao trào mua / áp lực chốt lời lớn.`);
      } else if (chgPct <= -1.5 && lowerWick >= 0.45 && closePos >= 0.45) {
        signal = 'selling_climax';
        chip = { text: 'KL đột biến · Rút chân', tone: 'warn' };
        lines.push(`Giá giảm ${fmtPct(chgPct)} kèm khối lượng đột biến ${vTxt} nhưng rút chân rõ — có lực cầu hấp thụ lực bán mạnh (dấu hiệu cao trào bán).`);
      } else if (chgPct >= 1.5) {
        signal = 'breakout_vol';
        chip = { text: 'KL đột biến · Cầu mạnh', tone: 'good' };
        lines.push(`Phiên tăng ${fmtPct(chgPct)} kèm khối lượng đột biến gấp ${vTxt} — dòng tiền vào rất quyết liệt; nếu giá đã tăng xa nền cần theo dõi khả năng quá nóng.`);
      } else if (chgPct <= -1.5) {
        signal = 'heavy_sell';
        chip = { text: 'Bán tháo · KL đột biến', tone: 'bad' };
        lines.push(`Giá giảm ${fmtPct(chgPct)} kèm khối lượng đột biến gấp ${vTxt} — áp lực xả hàng rất mạnh.`);
      } else {
        lines.push(`Khối lượng đột biến gấp ${vTxt} nhưng giá đóng cửa gần tham chiếu (${fmtPct(chgPct)}) — cung cầu giằng co dữ dội, dễ là điểm chuyển trạng thái.`);
      }
    } else if (chgPct >= 1.5 && volRatio >= 2.2) {
      signal = 'breakout_vol';
      chip = { text: 'Bùng nổ KL · Cầu mạnh', tone: 'good' };
      lines.push(`Phiên gần nhất tăng ${fmtPct(chgPct)} kèm khối lượng bùng nổ gấp ${vTxt} — cầu chủ động áp đảo, nhịp tăng có nền tảng mạnh.`);
    } else if (chgPct >= 1.5 && volRatio >= 1.5) {
      signal = 'breakout_vol';
      chip = { text: 'Cầu xác nhận', tone: 'good' };
      lines.push(`Phiên gần nhất tăng ${fmtPct(chgPct)} kèm khối lượng cải thiện gấp ${vTxt} — có lực cầu xác nhận sớm (chưa quá nóng).`);
    } else if (volRatio < 0.5) {
      if (chgPct >= 1.2) {
        signal = 'weak_rally';
        chip = { text: 'Tăng rất mỏng KL', tone: 'warn' };
        lines.push(`Giá tăng ${fmtPct(chgPct)} nhưng khối lượng chỉ ${vTxt} — kéo rướn rất mỏng, thiếu cầu xác nhận khi gặp cản.`);
      } else if (chgPct <= -1.5) {
        signal = 'no_demand_drop';
        chip = { text: 'Giảm thiếu cầu đỡ', tone: 'warn' };
        lines.push(`Giá giảm ${fmtPct(chgPct)} trong khi khối lượng kiệt chỉ ${vTxt} — trượt giá do thiếu lực cầu đỡ, chưa thấy bán tháo.`);
      } else {
        signal = 'dry_pullback';
        chip = { text: 'Kiệt cung', tone: '' };
        lines.push(`Giá đi ngang/chỉnh nhẹ (${fmtPct(chgPct)}) kèm khối lượng kiệt chỉ ${vTxt} — kiệt cung rõ rệt, áp lực bán gần như cạn.`);
      }
    } else if (volRatio < 0.7) {
      if (chgPct >= 1.2) {
        signal = 'weak_rally';
        chip = { text: 'Tăng thiếu KL', tone: 'warn' };
        lines.push(`Giá tăng ${fmtPct(chgPct)} nhưng khối lượng yếu chỉ ${vTxt} — dấu hiệu kéo rướn thiếu cầu xác nhận.`);
      } else if (chgPct <= -1.5) {
        signal = 'no_demand_drop';
        chip = { text: 'Giảm · KL yếu', tone: '' };
        lines.push(`Giá giảm ${fmtPct(chgPct)} với khối lượng thấp (${vTxt}) — áp lực bán không quá mạnh nhưng cầu đỡ còn dè dặt.`);
      } else {
        signal = 'dry_pullback';
        chip = { text: 'Cung dịu lại', tone: '' };
        lines.push(`Giá đi ngang/chỉnh nhẹ (${fmtPct(chgPct)}) với khối lượng thấp (${vTxt}) — áp lực bán đã dịu lại.`);
      }
    } else if (chgPct <= -1.5 && volRatio >= 2.2) {
      signal = 'heavy_sell';
      chip = { text: 'Xả hàng · KL lớn', tone: 'bad' };
      lines.push(`Giá giảm ${fmtPct(chgPct)} với khối lượng lớn gấp ${vTxt} — áp lực cung chủ động rất mạnh, cảnh giác phân phối.`);
    } else if (chgPct <= -1.5 && volRatio >= 1.5) {
      signal = 'heavy_sell';
      chip = { text: 'Áp lực bán tăng', tone: 'bad' };
      lines.push(`Giá giảm ${fmtPct(chgPct)} với khối lượng tăng gấp ${vTxt} — áp lực bán gia tăng rõ rệt.`);
    } else {
      lines.push(`Phiên gần nhất ${chgPct >= 0 ? 'tăng' : 'giảm'} ${fmtPct(chgPct)}, khối lượng bằng ${vTxt}.`);
    }
  } else {
    lines.push(`Phiên gần nhất ${chgPct >= 0 ? 'tăng' : 'giảm'} ${fmtPct(chgPct)}.`);
  }

  // 2. Candle price-action detail (wick / close location)
  if (range / c >= 0.015) {
    if (lowerWick >= 0.52 && closePos >= 0.62) {
      lines.push('Nến rút chân dưới rõ, đóng cửa ở nửa trên biên độ — có lực cầu đỡ khi giá lùi xuống.');
      if (!chip) chip = { text: 'Nến rút chân', tone: 'good' };
    } else if (upperWick >= 0.52 && closePos <= 0.38) {
      lines.push('Nến bị bán cụt đầu, đóng cửa ở nửa dưới biên độ — áp lực chốt lời/cung cản xuất hiện ở vùng giá cao.');
      if (!chip) chip = { text: 'Nến cụt đầu', tone: 'warn' };
    } else if (chgPct >= 2 && closePos >= 0.85) {
      lines.push('Nến thân đặc, đóng cửa sát đỉnh phiên — phe mua kiểm soát trọn phiên.');
    } else if (chgPct <= -2 && closePos <= 0.15) {
      lines.push('Nến giảm đặc, đóng cửa sát đáy phiên — phe bán áp đảo đến cuối phiên.');
    }
  }

  // 3. 5-session rhythm + 20-session up/down volume balance
  if (n >= 21 && volume.length === n) {
    let upVal = 0;
    let dnVal = 0;
    for (let j = n - 20; j < n; j++) {
      if (!fin(close[j]) || !fin(close[j - 1]) || !fin(volume[j])) continue;
      const tv = close[j] * volume[j];
      if (close[j] > close[j - 1]) upVal += tv;
      else if (close[j] < close[j - 1]) dnVal += tv;
    }
    const tot = upVal + dnVal;
    if (tot > 0) {
      const upShare = (upVal / tot) * 100;
      const retTxt = fin(ret5) ? `Nhịp 5 phiên ${fmtPct(ret5)}; ` : '';
      if (upShare >= 62) lines.push(`${retTxt}20 phiên gần đây tiền tập trung ở các phiên tăng (${fmtNum(upShare, 0)}% GTGD).`);
      else if (upShare <= 38) lines.push(`${retTxt}20 phiên gần đây tiền tập trung ở các phiên giảm (${fmtNum(100 - upShare, 0)}% GTGD).`);
      else if (fin(ret5) && Math.abs(ret5) >= 3) lines.push(`Nhịp 5 phiên biến động ${fmtPct(ret5)}; dòng tiền tăng/giảm 20 phiên khá cân bằng (${fmtNum(upShare, 0)}% / ${fmtNum(100 - upShare, 0)}%).`);
    }
  }

  // 4. Volatility contraction (VCP / tight base: last 10 bars range vs prior 20 bars)
  if (n >= 35) {
    const spanPct = (from, to) => {
      let hi = -Infinity;
      let lo = Infinity;
      for (let j = from; j < to; j++) {
        if (fin(high[j]) && high[j] > hi) hi = high[j];
        if (fin(low[j]) && low[j] < lo) lo = low[j];
      }
      return hi > lo && lo > 0 ? ((hi - lo) / lo) * 100 : null;
    };
    const r10 = spanPct(n - 10, n);
    const rPrev = spanPct(n - 30, n - 10);
    if (fin(r10) && fin(rPrev) && rPrev > 0 && r10 <= 7.5 && r10 < rPrev * 0.55) {
      lines.push(`Biên độ 10 phiên đang nén hẹp (${fmtNum(r10, 1)}% so với ${fmtNum(rPrev, 1)}% trước đó) — vùng tích luỹ chặt, dễ sớm có nhịp bứt phá hoặc gãy nền.`);
      if (!chip) chip = { text: 'Nén biên độ', tone: '' };
    }
  }

  return { signal, chip, chgPct, ret5, volRatio, tradedValBn, closePos, lines };
}

// Pick local indicator extreme within +/- radius around a price pivot (RSI/MACD often leads or lags price by 1-2 bars).
function indExtremeNear(ind, idx, wantMin, radius = 2) {
  let best = null;
  let bestI = idx;
  const lo = Math.max(0, idx - radius);
  const hi = Math.min(ind.length - 1, idx + radius);
  for (let j = lo; j <= hi; j++) {
    const v = ind[j];
    if (!fin(v)) continue;
    if (best === null || (wantMin ? v < best : v > best)) {
      best = v;
      bestI = j;
    }
  }
  return best === null ? null : { v: best, i: bestI };
}

// Detect regular & hidden bullish/bearish divergence between price pivots and indicator pivots.
export function detectDivergence(series, indValues, { lookback = 60, k = 3, maxTail = 18 } = {}) {
  const close = arr(series?.close);
  const n = Math.min(close.length, arr(indValues).length);
  if (n < 20) return null;
  const start = Math.max(0, n - lookback);
  const sub = {
    high: (arr(series?.high).length === close.length ? series.high : close).slice(start, n),
    low: (arr(series?.low).length === close.length ? series.low : close).slice(start, n),
    close: close.slice(start, n),
  };
  const ind = indValues.slice(start, n);
  const validInd = ind.filter(fin);
  if (validInd.length < 10) return null;
  const minInd = Math.min(...validInd);
  const maxInd = Math.max(...validInd);
  const indSpan = maxInd - minInd;
  // Detect RSI-like 0..100 bounded oscillator vs unbounded oscillator (MACD)
  const isBoundedOsc = minInd >= 0 && maxInd <= 100 && indSpan >= 5;
  const tol = isBoundedOsc ? 1.0 : Math.max(0.02, indSpan * 0.04);

  const piv = findPivots(sub, k);
  const len = sub.close.length;

  // Include a newly formed right-edge trough/peak (1..k bars from right edge with at least 1 reversal bar)
  const addEdgePivot = (list, vals, wantMin) => {
    const out = list.slice();
    if (len < 6) return out;
    const tailFrom = Math.max(2, len - Math.max(k + 2, 5));
    let bestI = -1;
    let bestV = wantMin ? Infinity : -Infinity;
    for (let i = tailFrom; i < len - 1; i++) {
      const v = vals[i];
      if (!fin(v)) continue;
      if (wantMin ? v < bestV : v > bestV) { bestV = v; bestI = i; }
    }
    if (bestI >= tailFrom && !out.some((p) => Math.abs(p.i - bestI) <= 2)) {
      const revOk = wantMin ? sub.close[len - 1] > sub.low[bestI] : sub.close[len - 1] < sub.high[bestI];
      const leftOk = wantMin
        ? (fin(vals[bestI - 1]) && bestV <= vals[bestI - 1])
        : (fin(vals[bestI - 1]) && bestV >= vals[bestI - 1]);
      if (revOk && leftOk) out.push({ i: bestI, v: bestV });
    }
    return out;
  };

  const lows = addEdgePivot(piv.lows, sub.low, true);
  const highs = addEdgePivot(piv.highs, sub.high, false);

  const scanPairs = (list, isLow) => {
    if (list.length < 2) return null;
    const recent = list.slice(-5);
    let bestReg = null;
    let bestHid = null;
    for (let b = recent.length - 1; b >= 1; b--) {
      const p2 = recent[b];
      if (len - 1 - p2.i > maxTail) continue;
      const ind2 = indExtremeNear(ind, p2.i, isLow, 2);
      if (!ind2) continue;
      for (let a = b - 1; a >= 0; a--) {
        const p1 = recent[a];
        if (p2.i - p1.i < 4) continue;
        const ind1 = indExtremeNear(ind, p1.i, isLow, 2);
        if (!ind1) continue;
        const diffRatio = p1.v > 0 ? (p2.v - p1.v) / p1.v : 0;
        const nearEqual = Math.abs(diffRatio) <= 0.005;
        if (isLow) {
          // Regular bullish: lower low (or double bottom) in price, higher low in indicator
          if ((diffRatio <= -0.003 && ind2.v >= ind1.v + tol) || (nearEqual && ind2.v >= ind1.v + tol * 1.5)) {
            const cand = { type: 'bullish', kind: 'regular', i1: start + p1.i, i2: start + p2.i, p1: p1.v, p2: p2.v, ind1: ind1.v, ind2: ind2.v };
            if (!bestReg || cand.i2 > bestReg.i2) bestReg = cand;
          } else if (diffRatio >= 0.005 && ind2.v <= ind1.v - tol) {
            // Hidden bullish: higher low in price, lower low in indicator
            const cand = { type: 'bullish', kind: 'hidden', i1: start + p1.i, i2: start + p2.i, p1: p1.v, p2: p2.v, ind1: ind1.v, ind2: ind2.v };
            if (!bestHid || cand.i2 > bestHid.i2) bestHid = cand;
          }
        } else {
          // Regular bearish: higher high (or double top) in price, lower high in indicator
          if ((diffRatio >= 0.003 && ind2.v <= ind1.v - tol) || (nearEqual && ind2.v <= ind1.v - tol * 1.5)) {
            const cand = { type: 'bearish', kind: 'regular', i1: start + p1.i, i2: start + p2.i, p1: p1.v, p2: p2.v, ind1: ind1.v, ind2: ind2.v };
            if (!bestReg || cand.i2 > bestReg.i2) bestReg = cand;
          } else if (diffRatio <= -0.005 && ind2.v >= ind1.v + tol) {
            // Hidden bearish: lower high in price, higher high in indicator
            const cand = { type: 'bearish', kind: 'hidden', i1: start + p1.i, i2: start + p2.i, p1: p1.v, p2: p2.v, ind1: ind1.v, ind2: ind2.v };
            if (!bestHid || cand.i2 > bestHid.i2) bestHid = cand;
          }
        }
      }
    }
    return bestReg || bestHid;
  };

  const loDiv = scanPairs(lows, true);
  const hiDiv = scanPairs(highs, false);
  // Prefer regular divergence; if both or neither regular, prefer the more recent pivot pair
  if (loDiv?.kind === 'regular' && hiDiv?.kind !== 'regular') return loDiv;
  if (hiDiv?.kind === 'regular' && loDiv?.kind !== 'regular') return hiDiv;
  if (loDiv && hiDiv) return loDiv.i2 >= hiDiv.i2 ? loDiv : hiDiv;
  return loDiv || hiDiv;
}

// Detect divergence strictly within visible viewport [start .. start + count), returning absolute indices.
export function detectDivergenceRange(series, indValues, start = 0, count = null, opts = {}) {
  const close = arr(series?.close);
  const total = Math.min(close.length, arr(indValues).length);
  if (total < 20) return null;
  const s0 = Math.max(0, Math.min(total, Math.floor(start)));
  const e0 = count === null ? total : Math.max(s0, Math.min(total, s0 + Math.floor(count)));
  const len = e0 - s0;
  if (len < 20) return null;
  const slice = (a) => (arr(a).length === close.length ? a.slice(s0, e0) : close.slice(s0, e0));
  const sub = {
    high: slice(series?.high),
    low: slice(series?.low),
    close: close.slice(s0, e0),
  };
  const subInd = indValues.slice(s0, e0);
  const k = opts.k ?? (len < 45 ? 2 : 3);
  const maxTail = opts.maxTail ?? Math.max(18, Math.floor(len * 0.45));
  const div = detectDivergence(sub, subInd, { lookback: len, k, maxTail });
  if (!div) return null;
  return { ...div, i1: s0 + div.i1, i2: s0 + div.i2 };
}

// Detect institutional / smart-money inflow footprints (CMF 20, OBV breakout, Pocket Pivot, Breakout Vol, Shakeout).
export function detectMoneyFlowSignals(series) {
  const close = arr(series?.close);
  const n = close.length;
  if (n < 21) return { cmf: [], obv: [], signals: [], lastCmf: null, obvBreak20: false, summaryLine: null };
  const open = arr(series?.open).length === n ? series.open : close;
  const high = arr(series?.high).length === n ? series.high : close;
  const low = arr(series?.low).length === n ? series.low : close;
  const volume = arr(series?.volume).length === n ? series.volume : [];
  if (volume.length !== n) return { cmf: [], obv: [], signals: [], lastCmf: null, obvBreak20: false, summaryLine: null };

  const cmfArr = cmf(high, low, close, volume, 20);
  const obvArr = obv(close, volume);
  const signals = [];

  for (let i = 20; i < n; i++) {
    const c = close[i]; const prevC = close[i - 1]; const o = fin(open[i]) ? open[i] : prevC;
    const h = fin(high[i]) ? high[i] : Math.max(c, o);
    const l = fin(low[i]) ? low[i] : Math.min(c, o);
    const v = volume[i];
    if (!fin(c) || !fin(prevC) || prevC <= 0 || !fin(v) || v <= 0) continue;

    let sumV = 0;
    let cntV = 0;
    for (let j = i - 20; j < i; j++) {
      if (fin(volume[j]) && volume[j] > 0) { sumV += volume[j]; cntV++; }
    }
    if (cntV < 15 || !(sumV > 0)) continue;
    const avgV = sumV / cntV;
    const volRatio = v / avgV;
    const chgPct = ((c - prevC) / prevC) * 100;
    const rng = h - l;
    const closePos = rng > 0 ? (c - l) / rng : 0.5;
    const lowerWick = rng > 0 ? (Math.min(o, c) - l) / rng : 0;

    // 1. Pocket Pivot: up bar closing in upper half, vol > every down-day vol in last 10 bars & >= 1.3x avg20
    let maxDownVol = 0;
    let hasDown = false;
    for (let j = Math.max(1, i - 10); j < i; j++) {
      if (fin(close[j]) && fin(close[j - 1]) && close[j] < close[j - 1] && fin(volume[j])) {
        hasDown = true;
        if (volume[j] > maxDownVol) maxDownVol = volume[j];
      }
    }
    const isPocketPivot = c > prevC && c >= o && closePos >= 0.55 && volRatio >= 1.3 && hasDown && v > maxDownVol;

    // 2. Breakout Volume: strong up close + high volume
    const isBreakout = chgPct >= 1.8 && closePos >= 0.65 && volRatio >= 1.8;

    // 3. Shakeout / Spring: undercut 5-bar low then snapped back with strong volume
    let minLow5 = Infinity;
    for (let j = Math.max(0, i - 5); j < i; j++) if (fin(low[j]) && low[j] < minLow5) minLow5 = low[j];
    const isShakeout = fin(minLow5) && l < minLow5 && lowerWick >= 0.45 && closePos >= 0.55 && volRatio >= 1.5;

    if (isBreakout) signals.push({ i, kind: 'breakout', volRatio, chgPct });
    else if (isPocketPivot) signals.push({ i, kind: 'pocket', volRatio, chgPct });
    else if (isShakeout) signals.push({ i, kind: 'shakeout', volRatio, chgPct });
  }

  const lastCmf = last(cmfArr);
  const lastObv = last(obvArr);
  let obvBreak20 = false;
  if (fin(lastObv) && obvArr.length >= 21) {
    let maxPrevObv = -Infinity;
    for (let j = obvArr.length - 21; j < obvArr.length - 1; j++) {
      if (fin(obvArr[j]) && obvArr[j] > maxPrevObv) maxPrevObv = obvArr[j];
    }
    if (fin(maxPrevObv) && lastObv > maxPrevObv) obvBreak20 = true;
  }

  const recentSig = signals.filter((s) => s.i >= n - 5).at(-1) ?? null;
  let summaryLine = null;
  if (fin(lastCmf)) {
    const cmfTxt = `${lastCmf >= 0 ? '+' : '−'}${fmtNum(Math.abs(lastCmf), 2)}`;
    const cmfState = lastCmf >= 0.1 ? 'dòng tiền vào ròng rõ' : lastCmf >= 0.03 ? 'nghiêng gom ròng'
      : lastCmf <= -0.1 ? 'dòng tiền rút ròng rõ' : lastCmf <= -0.03 ? 'nghiêng xả ròng' : 'cân bằng';
    const extras = [];
    if (obvBreak20) extras.push('OBV vừa vượt đỉnh 20 phiên');
    if (recentSig) {
      const kLabel = recentSig.kind === 'breakout' ? 'bùng nổ cầu' : recentSig.kind === 'pocket' ? 'Pocket Pivot' : 'rũ bỏ rút chân';
      const ago = n - 1 - recentSig.i;
      extras.push(`có dấu hiệu tiền lớn (${kLabel}${ago === 0 ? ' phiên gần nhất' : ` cách đây ${ago} phiên`})`);
    }
    summaryLine = `Dòng tiền CMF(20) ${cmfTxt} (${cmfState})${extras.length ? ` · ${extras.join(', ')}` : ''}.`;
  }

  return { cmf: cmfArr, obv: obvArr, signals, lastCmf, obvBreak20, summaryLine };
}

// Evaluate trend state on a series given MA periods.
function trendState(series, periods) {
  const close = arr(series?.close);
  if (close.length < 10) return null;
  const cur = last(close);
  if (!fin(cur) || cur <= 0) return null;
  const mas = {};
  for (const p of periods) {
    const arrMa = sma(close, p);
    const v = last(arrMa);
    const prev = arrMa.length > 5 ? arrMa[arrMa.length - 6] : null;
    mas[p] = fin(v) ? { v, pct: ((cur / v) - 1) * 100, slope: fin(prev) && prev > 0 ? ((v / prev) - 1) * 100 : null } : null;
  }
  // Classify direction from available MAs
  const vals = periods.map((p) => mas[p]).filter(Boolean);
  if (vals.length === 0) return { cur, mas, dir: 'flat', label: 'Chưa đủ dữ liệu MA' };
  const above = vals.filter((m) => m.pct >= 0).length;
  let dir = 'flat';
  let label = 'Đi ngang / Tranh chấp';
  if (above === vals.length) {
    dir = 'up';
    label = 'Tăng';
  } else if (above === 0) {
    dir = 'down';
    label = 'Giảm';
  } else if (mas[50] && mas[50].pct >= 0) {
    dir = 'up_weak';
    label = 'Tăng chậm / Chỉnh ngắn hạn';
  } else if (mas[50] && mas[50].pct < 0) {
    dir = 'down_bounce';
    label = 'Giảm / Hồi kỹ thuật';
  }
  return { cur, mas, dir, label };
}

// Price structure from recent major pivots: HH/HL, LH/LL, or sideways.
function swingStructure(series, window = 100) {
  const s = sliceSeries(series, window);
  if (!s || s.n < 25) return null;
  const { highs, lows } = findPivots(s, 4);
  if (highs.length < 2 || lows.length < 2) return null;
  const [h1, h2] = highs.slice(-2);
  const [l1, l2] = lows.slice(-2);
  if (h2.v > h1.v * 1.01 && l2.v > l1.v * 1.01) return 'Cấu trúc đỉnh sau cao hơn – đáy sau cao hơn (xu hướng tăng giữ vững).';
  if (h2.v < h1.v * 0.99 && l2.v < l1.v * 0.99) return 'Cấu trúc đỉnh sau thấp hơn – đáy sau thấp hơn (đà giảm vẫn chi phối).';
  if (h2.v < h1.v * 0.99 && l2.v > l1.v * 1.01) return 'Đỉnh thấp dần trong khi đáy cao dần — biên độ đang thu hẹp dạng tam giác.';
  if (h2.v > h1.v * 1.01 && l2.v < l1.v * 0.99) return 'Đỉnh cao hơn nhưng đáy thấp hơn — cấu trúc mở rộng, biến động lỏng lẻo.';
  return 'Đỉnh và đáy đi ngang trong vùng biên độ hẹp.';
}

// Build overlay object for a given series and visible bar count.
export function buildOverlays(series, window) {
  const horiz = horizontalLevels(series, window);
  const tl = trendLines(series, window);
  return {
    resistances: horiz.resistances,
    supports: horiz.supports,
    trendlines: tl.lines,
    window,
  };
}

// Build S/R and trendlines strictly for the visible slice [start .. start + count).
export function buildOverlaysRange(series, start = 0, count = null) {
  const close = arr(series?.close);
  const total = close.length;
  const s0 = Math.max(0, Math.min(total, Math.floor(start)));
  const e0 = count === null ? total : Math.max(s0, Math.min(total, s0 + Math.floor(count)));
  const len = e0 - s0;
  if (len < 15) return { resistances: [], supports: [], trendlines: [], start: s0, window: len };
  const cut = (a) => (arr(a).length === total ? a.slice(s0, e0) : close.slice(s0, e0));
  const sub = {
    date: arr(series?.date).length === total ? series.date.slice(s0, e0) : [],
    open: cut(series?.open),
    high: cut(series?.high),
    low: cut(series?.low),
    close: close.slice(s0, e0),
    volume: arr(series?.volume).length === total ? series.volume.slice(s0, e0) : new Array(len).fill(null),
  };
  const horiz = horizontalLevels(sub, len);
  const tl = trendLines(sub, len);
  return {
    resistances: horiz.resistances,
    supports: horiz.supports,
    trendlines: tl.lines,
    start: s0,
    window: len,
  };
}

// Group daily OHLCV series into ISO weeks (Monday..Sunday) for indices that only store daily bars.
export function resampleWeekly(daily) {
  const close = arr(daily?.close);
  const dates = arr(daily?.date);
  const n = Math.min(close.length, dates.length);
  if (n === 0) return null;
  const open = arr(daily?.open).length === close.length ? daily.open : close;
  const high = arr(daily?.high).length === close.length ? daily.high : close;
  const low = arr(daily?.low).length === close.length ? daily.low : close;
  const vol = arr(daily?.volume).length === close.length ? daily.volume : [];
  const out = { date: [], open: [], high: [], low: [], close: [], volume: [] };
  let curKey = null;
  for (let i = 0; i < n; i++) {
    const dt = new Date(`${dates[i]}T00:00:00Z`);
    if (Number.isNaN(dt.getTime()) || !fin(close[i])) continue;
    const day = (dt.getUTCDay() + 6) % 7; // Mon=0..Sun=6
    const mon = new Date(dt.getTime() - day * 86400000).toISOString().slice(0, 10);
    const o = fin(open[i]) ? open[i] : close[i];
    const h = fin(high[i]) ? high[i] : Math.max(o, close[i]);
    const l = fin(low[i]) ? low[i] : Math.min(o, close[i]);
    const v = fin(vol[i]) ? vol[i] : 0;
    if (mon !== curKey) {
      curKey = mon;
      out.date.push(dates[i]);
      out.open.push(o);
      out.high.push(h);
      out.low.push(l);
      out.close.push(close[i]);
      out.volume.push(v);
    } else {
      const k = out.close.length - 1;
      out.date[k] = dates[i];
      if (h > out.high[k]) out.high[k] = h;
      if (l < out.low[k]) out.low[k] = l;
      out.close[k] = close[i];
      out.volume[k] += v;
    }
  }
  return out.close.length > 0 ? out : null;
}

// Group daily OHLCV series into calendar months (YYYY-MM) as fallback for indices without monthly candles.
export function resampleMonthly(daily) {
  const close = arr(daily?.close);
  const dates = arr(daily?.date);
  const n = Math.min(close.length, dates.length);
  if (n === 0) return null;
  const open = arr(daily?.open).length === close.length ? daily.open : close;
  const high = arr(daily?.high).length === close.length ? daily.high : close;
  const low = arr(daily?.low).length === close.length ? daily.low : close;
  const vol = arr(daily?.volume).length === close.length ? daily.volume : [];
  const out = { date: [], open: [], high: [], low: [], close: [], volume: [] };
  let curKey = null;
  for (let i = 0; i < n; i++) {
    const dStr = String(dates[i] ?? '');
    if (dStr.length < 7 || !fin(close[i])) continue;
    const ym = dStr.slice(0, 7);
    const o = fin(open[i]) ? open[i] : close[i];
    const h = fin(high[i]) ? high[i] : Math.max(o, close[i]);
    const l = fin(low[i]) ? low[i] : Math.min(o, close[i]);
    const v = fin(vol[i]) ? vol[i] : 0;
    if (ym !== curKey) {
      curKey = ym;
      out.date.push(dStr);
      out.open.push(o);
      out.high.push(h);
      out.low.push(l);
      out.close.push(close[i]);
      out.volume.push(v);
    } else {
      const k = out.close.length - 1;
      out.date[k] = dStr;
      if (h > out.high[k]) out.high[k] = h;
      if (l < out.low[k]) out.low[k] = l;
      out.close[k] = close[i];
      out.volume[k] += v;
    }
  }
  return out.close.length > 0 ? out : null;
}

// Compute Heikin Ashi OHLC series without mutating the input.
export function heikinAshiSeries(series) {
  const close = arr(series?.close);
  const n = close.length;
  if (n === 0) return null;
  const open = arr(series?.open).length === n ? series.open : close;
  const high = arr(series?.high).length === n ? series.high : close;
  const low = arr(series?.low).length === n ? series.low : close;
  const haO = new Array(n);
  const haH = new Array(n);
  const haL = new Array(n);
  const haC = new Array(n);
  for (let i = 0; i < n; i++) {
    const o = fin(open[i]) ? open[i] : close[i];
    const h = fin(high[i]) ? high[i] : close[i];
    const l = fin(low[i]) ? low[i] : close[i];
    const c = close[i];
    if (!fin(o) || !fin(h) || !fin(l) || !fin(c)) {
      haO[i] = haH[i] = haL[i] = haC[i] = null;
      continue;
    }
    const hc = (o + h + l + c) / 4;
    const ho = (i > 0 && fin(haO[i - 1]) && fin(haC[i - 1]))
      ? (haO[i - 1] + haC[i - 1]) / 2
      : (o + c) / 2;
    haO[i] = ho;
    haC[i] = hc;
    haH[i] = Math.max(h, ho, hc);
    haL[i] = Math.min(l, ho, hc);
  }
  return {
    date: arr(series?.date),
    open: haO,
    high: haH,
    low: haL,
    close: haC,
    volume: arr(series?.volume),
  };
}

// Market breadth (% stocks above MA50) for VN-Index chart assessment.
function marketBreadthPct(stocks) {
  let ok = 0;
  let above = 0;
  for (const s of arr(stocks)) {
    const c = arr(s?.d?.close);
    if (c.length < 50) continue;
    const m50 = last(sma(c, 50));
    const cur = last(c);
    if (!fin(m50) || !fin(cur)) continue;
    ok++;
    if (cur > m50) above++;
  }
  return ok >= 10 ? { pct: (above / ok) * 100, above, total: ok } : null;
}

function describeDivergence(div, indName, tfLabel = '') {
  if (!div) return null;
  const scope = tfLabel ? ` (${tfLabel})` : '';
  if (div.kind === 'hidden') {
    return div.type === 'bullish'
      ? `Phân kỳ ẩn dương ${indName}${scope}: đáy giá cao hơn nhưng ${indName} lùi sâu hơn — dấu hiệu tiếp diễn xu hướng tăng.`
      : `Phân kỳ ẩn âm ${indName}${scope}: đỉnh giá thấp hơn nhưng ${indName} bật cao hơn — dấu hiệu tiếp diễn xu hướng giảm.`;
  }
  return div.type === 'bullish'
    ? `Phân kỳ dương ${indName}${scope}: giá tạo đáy thấp hơn nhưng đà giảm trên ${indName} đã suy yếu.`
    : `Phân kỳ âm ${indName}${scope}: giá tạo đỉnh cao hơn nhưng động lượng ${indName} suy yếu.`;
}

// Full on-device chart assessment for a stock (or index when isIndex=true).
export function chartAssessment(stock, dataset, { isIndex = false } = {}) {
  if (!stock || !stock.t || !Array.isArray(stock.d?.close) || stock.d.close.length < 15) return null;
  const d = stock.d;
  const w = Array.isArray(stock.w?.close) && stock.w.close.length >= 15 ? stock.w : null;
  const m = Array.isArray(stock.m?.close) && stock.m.close.length >= 12 ? stock.m : null;
  const ix = dataset?.market?.vnindex ?? null;

  const dTrend = trendState(d, [20, 50, 200]);
  const wTrend = w ? trendState(w, [50, 200]) : null;
  const mTrend = m ? trendState(m, [20, 50]) : null;
  const pv = analyzePriceVolume(d);
  const dOv = buildOverlays(d, Math.min(120, d.close.length));
  const wOv = w ? buildOverlays(w, Math.min(80, w.close.length)) : { resistances: [], supports: [], trendlines: [], window: 0 };

  const dRsiArr = rsiWilder(d.close, 14);
  const dRsi = last(dRsiArr);
  const wRsiArr = w ? rsiWilder(w.close, 14) : [];
  const wRsi = last(wRsiArr);
  const dMacd = macd(d.close, 12, 26, 9);
  const mVal = last(dMacd.macd);
  const mSig = last(dMacd.signal);
  const mHist = last(dMacd.hist);
  const mHistPrev = dMacd.hist.length >= 2 ? dMacd.hist[dMacd.hist.length - 2] : null;

  const macdDiv = detectDivergence(d, dMacd.macd, { lookback: 65, k: 3 })
    ?? detectDivergence(d, dMacd.hist, { lookback: 65, k: 3 });
  const rsiDiv = detectDivergence(d, dRsiArr, { lookback: 65, k: 3 });

  const wMacd = w ? macd(w.close, 12, 26, 9) : null;
  const wMacdDiv = wMacd
    ? (detectDivergence(w, wMacd.macd, { lookback: 55, k: 3 }) ?? detectDivergence(w, wMacd.hist, { lookback: 55, k: 3 }))
    : null;
  const wRsiDiv = w ? detectDivergence(w, wRsiArr, { lookback: 55, k: 3 }) : null;

  // 1. Summary chips
  const chips = [];
  const toneOf = (dir) => (dir === 'up' ? 'good' : dir === 'down' ? 'bad' : dir === 'up_weak' || dir === 'down_bounce' ? 'warn' : '');
  if (dTrend) chips.push({ text: `Ngày: ${dTrend.label}`, tone: toneOf(dTrend.dir) });
  if (wTrend) chips.push({ text: `Tuần: ${wTrend.label}`, tone: toneOf(wTrend.dir) });

  let alignment = null;
  if (dTrend && wTrend) {
    const dUp = dTrend.dir === 'up';
    const dDn = dTrend.dir === 'down';
    const wUp = wTrend.dir === 'up' || wTrend.dir === 'up_weak';
    const wDn = wTrend.dir === 'down' || wTrend.dir === 'down_bounce';
    if (dUp && wUp) {
      alignment = 'aligned_up';
      chips.push({ text: 'Đồng thuận tăng', tone: 'good' });
    } else if (dDn && wDn) {
      alignment = 'aligned_down';
      chips.push({ text: 'Đồng thuận giảm', tone: 'bad' });
    } else if (wUp && !dUp) {
      alignment = 'pullback_in_uptrend';
      chips.push({ text: 'Tuần tăng · Ngày chỉnh', tone: 'warn' });
    } else if (wDn && dUp) {
      alignment = 'bounce_in_downtrend';
      chips.push({ text: 'Tuần giảm · Ngày hồi', tone: 'warn' });
    }
  }
  if (pv?.chip) chips.push(pv.chip);

  // 2. Overview (1–2 sentences)
  const ovParts = [];
  if (alignment === 'aligned_up') ovParts.push(`${stock.t} đồng thuận tăng trên cả khung ngày và khung tuần.`);
  else if (alignment === 'aligned_down') ovParts.push(`${stock.t} đồng thuận giảm trên cả khung ngày và khung tuần.`);
  else if (alignment === 'pullback_in_uptrend') ovParts.push(`${stock.t} giữ xu hướng tuần tích cực nhưng khung ngày đang nhịp chỉnh/tích luỹ.`);
  else if (alignment === 'bounce_in_downtrend') ovParts.push(`${stock.t} đang có nhịp hồi trên khung ngày trong bối cảnh khung tuần còn yếu.`);
  else if (dTrend) ovParts.push(`${stock.t} trên khung ngày đang ở trạng thái ${dTrend.label.toLowerCase()}.`);

  const brokenSup = dOv.trendlines.find((l) => l.role === 'broken_support');
  const brokenRes = dOv.trendlines.find((l) => l.role === 'broken_resistance');
  if (brokenSup) ovParts.push(`Đáng chú ý: giá vừa gãy hỗ trợ xiên quanh ${fmtNum(brokenSup.v2)}, đường này chuyển vai thành kháng cự.`);
  else if (brokenRes) ovParts.push(`Đáng chú ý: giá vừa vượt kháng cự xiên quanh ${fmtNum(brokenRes.v2)}.`);

  // 3. Price & Volume (VSA — Priority #1) + Institutional Money Flow (CMF 20 / OBV / Pocket Pivot)
  const priceVol = pv ? [...pv.lines] : ['Chưa đủ dữ liệu khối lượng để đọc tương quan giá – khối lượng.'];
  const mf = detectMoneyFlowSignals(d);
  if (mf?.summaryLine) priceVol.push(mf.summaryLine);

  // 4. Multi-timeframe Trend (Daily MA20/50/200 + Weekly MA50/200 + Monthly MA20/50)
  const trend = [];
  if (dTrend) {
    const bits = [20, 50, 200]
      .filter((p) => dTrend.mas[p])
      .map((p) => `${dTrend.mas[p].pct >= 0 ? 'trên' : 'dưới'} MA${p} (${fmtPct(dTrend.mas[p].pct)})`);
    if (bits.length) trend.push(`Khung ngày: giá ${bits.join(', ')}.`);
    const ma20Pct = dTrend.mas[20]?.pct;
    if (fin(ma20Pct) && ma20Pct >= 12) {
      trend.push(`Giá đang kéo xa trên MA20 (${fmtPct(ma20Pct)}) — dư địa rung lắc ngắn hạn cao hơn bình thường.`);
    } else if (fin(ma20Pct) && ma20Pct <= -12) {
      trend.push(`Giá đang cách xa dưới MA20 (${fmtPct(ma20Pct)}) — trạng thái chiết khấu sâu ngắn hạn, dễ xuất hiện nhịp hồi kỹ thuật.`);
    }
  }
  if (wTrend) {
    const wBits = [50, 200]
      .filter((p) => wTrend.mas[p])
      .map((p) => `${wTrend.mas[p].pct >= 0 ? 'trên' : 'dưới'} MA${p} tuần (${fmtPct(wTrend.mas[p].pct)})`);
    const hi52 = Math.max(...d.high.slice(-250).filter(fin));
    const fromHi = fin(hi52) && hi52 > 0 ? ((dTrend.cur / hi52) - 1) * 100 : null;
    const extra = [
      fin(wRsi) ? `RSI tuần ${fmtNum(wRsi, 1)}` : null,
      fin(fromHi) ? `cách đỉnh 1 năm ${fmtPct(fromHi)}` : null,
    ].filter(Boolean).join(', ');
    if (wBits.length) trend.push(`Khung tuần: giá ${wBits.join(', ')}${extra ? ` · ${extra}` : ''}.`);
    else if (extra) trend.push(`Khung tuần: chưa đủ nến tính MA50/200 tuần · ${extra}.`);
  }
  if (mTrend) {
    const mBits = [20, 50]
      .filter((p) => mTrend.mas[p])
      .map((p) => `${mTrend.mas[p].pct >= 0 ? 'trên' : 'dưới'} MA${p} tháng (${fmtPct(mTrend.mas[p].pct)})`);
    if (mBits.length) trend.push(`Khung tháng: giá ${mBits.join(', ')} (${mTrend.label.toLowerCase()}).`);
    else trend.push(`Khung tháng: ${m.close.length} tháng dữ liệu, chưa đủ tính MA20/50 tháng.`);
  }
  const structLine = swingStructure(d, 100);
  if (structLine) trend.push(structLine);

  // 5. Structure, Horizontal S/R (Major/Minor) & Trendlines + Watch Levels
  const structure = [];
  const nearRes = dOv.resistances[0] ?? null;
  const majRes = dOv.resistances.find((r) => r.strength === 'major') ?? nearRes;
  const nearSup = dOv.supports[0] ?? null;
  const majSup = dOv.supports.find((s) => s.strength === 'major') ?? nearSup;

  if (majRes) {
    const stay = majRes.bars >= 10 ? ` (vùng tích luỹ dày, giá từng lưu lại ${majRes.bars}/${majRes.total} phiên)` : '';
    const extraMinor = dOv.resistances.filter((r) => r !== majRes).map((r) => fmtNum(r.price)).join(', ');
    structure.push(`Kháng cự ngang mạnh quanh ${fmtNum(majRes.price)}${stay}${extraMinor ? `; cản phụ gần hơn ở ${extraMinor}` : ''}.`);
  }
  if (majSup) {
    const stay = majSup.bars >= 10 ? ` (vùng đệm dày, giá từng lưu lại ${majSup.bars}/${majSup.total} phiên)` : '';
    const extraMinor = dOv.supports.filter((s) => s !== majSup).map((s) => fmtNum(s.price)).join(', ');
    structure.push(`Hỗ trợ ngang mạnh quanh ${fmtNum(majSup.price)}${stay}${extraMinor ? `; hỗ trợ phụ ở ${extraMinor}` : ''}.`);
  }
  for (const l of dOv.trendlines) {
    const lvlStr = fmtNum(l.v2);
    const tier = l.strength === 'major' ? 'chính' : 'ngắn hạn';
    if (l.role === 'broken_support') structure.push(`Hỗ trợ xiên ${tier} đã bị gãy quanh ${lvlStr} — chuyển vai thành kháng cự khi giá hồi lên.`);
    else if (l.role === 'broken_resistance') structure.push(`Giá vừa vượt kháng cự xiên ${tier} quanh ${lvlStr} — cần giữ trên mốc này để xác nhận.`);
    else if (l.role === 'resistance') structure.push(`Kháng cự xiên ${tier} (nối đỉnh) đang nằm quanh ${lvlStr}.`);
    else if (l.role === 'support') structure.push(`Hỗ trợ xiên ${tier} (nối đáy) đang đỡ quanh ${lvlStr}.`);
  }
  if (nearSup && nearSup.dist <= 0.02) {
    structure.push(`Giá đang áp sát hỗ trợ gần ${fmtNum(nearSup.price)} (cách ${fmtNum(nearSup.dist * 100, 1)}%) — vùng kiểm định lực cầu quan trọng.`);
  } else if (nearRes && nearRes.dist <= 0.02) {
    structure.push(`Giá đang áp sát kháng cự gần ${fmtNum(nearRes.price)} (cách ${fmtNum(nearRes.dist * 100, 1)}%) — cần theo dõi phản ứng cung tại cản.`);
  }
  if (nearSup || nearRes) {
    const parts = [];
    if (nearSup) parts.push(`giữ được vùng ${fmtNum(nearSup.price)} thì cấu trúc chưa xấu thêm`);
    if (nearRes) parts.push(`vượt và tích luỹ trên ${fmtNum(nearRes.price)} mới mở rộng dư địa`);
    structure.push(`Mốc kỹ thuật theo dõi: ${parts.join('; ')}.`);
  }
  if (structure.length === 0) structure.push('Giá đang nằm ngoài vùng đỉnh/đáy gần đây, chưa hình thành mốc cản/hỗ trợ rõ.');

  // 6. Relative Strength (RS) or Market Breadth (for index) & Momentum (RSI / MACD — concise, high-signal)
  const momentum = [];
  if (isIndex) {
    const br = marketBreadthPct(dataset?.stocks);
    if (br) {
      const state = br.pct >= 65 ? 'lan toả rộng' : br.pct <= 35 ? 'độ rộng yếu' : 'phân hoá';
      momentum.push(`Độ rộng thị trường: ${fmtNum(br.pct, 0)}% mã trên MA50 (${br.above}/${br.total} mã — ${state}).`);
    }
  } else if (ix?.close?.length > 20) {
    const rel5 = vsIndex(d.close, ix.close, 5);
    const rel20 = vsIndex(d.close, ix.close, 20);
    if (fin(rel20) || fin(rel5)) {
      const state = fin(rel20) ? (rel20 >= 2 ? 'khoẻ hơn thị trường' : rel20 <= -2 ? 'yếu hơn thị trường' : 'đi ngang theo thị trường') : '';
      const bits = [
        fin(rel5) ? `5p ${fmtPct(rel5).replace('%', '')} đ%` : null,
        fin(rel20) ? `20p ${fmtPct(rel20).replace('%', '')} đ%` : null,
      ].filter(Boolean).join(', ');
      momentum.push(`Sức mạnh so VN-Index (RS): ${state ? `${state} (` : ''}${bits}${state ? ')' : ''}.`);
    }
  }

  // RSI + MACD concise line + recent crossover check (within last 3 bars)
  const momBits = [];
  if (fin(dRsi)) {
    const zone = dRsi >= 70 ? 'quá mua' : dRsi <= 30 ? 'quá bán' : dRsi >= 55 ? 'nghiêng tăng' : dRsi <= 45 ? 'nghiêng yếu' : 'trung tính';
    momBits.push(`RSI(14) ngày ${fmtNum(dRsi, 1)} (${zone})`);
  }
  if (fin(mVal) && fin(mSig)) {
    const aboveSig = mVal >= mSig ? 'trên Signal' : 'dưới Signal';
    const aboveZero = mVal >= 0 ? 'trên 0' : 'dưới 0';
    const histSlope = fin(mHist) && fin(mHistPrev) ? (mHist > mHistPrev ? ', histogram đang nở lên' : ', histogram đang thu hẹp') : '';
    let crossTxt = '';
    const mLen = dMacd.macd.length;
    if (mLen >= 4) {
      for (let k = mLen - 3; k < mLen; k++) {
        const a0 = dMacd.macd[k - 1]; const s0 = dMacd.signal[k - 1];
        const a1 = dMacd.macd[k]; const s1 = dMacd.signal[k];
        if (!fin(a0) || !fin(s0) || !fin(a1) || !fin(s1)) continue;
        if (a0 <= s0 && a1 > s1) crossTxt = ' (vừa cắt lên Signal)';
        else if (a0 >= s0 && a1 < s1) crossTxt = ' (vừa cắt xuống Signal)';
      }
    }
    momBits.push(`MACD ${aboveSig} và ${aboveZero}${crossTxt}${histSlope}`);
  }
  if (momBits.length) momentum.push(`${momBits.join(' · ')}.`);

  // Report MACD and RSI divergences independently (never swallow RSI when MACD fires)
  const macdDivTxt = describeDivergence(macdDiv, 'MACD');
  const rsiDivTxt = describeDivergence(rsiDiv, 'RSI');
  if (macdDivTxt) momentum.push(macdDivTxt);
  if (rsiDivTxt) momentum.push(rsiDivTxt);
  const wMacdDivTxt = describeDivergence(wMacdDiv, 'MACD', 'khung tuần');
  const wRsiDivTxt = describeDivergence(wRsiDiv, 'RSI', 'khung tuần');
  if (wMacdDivTxt) momentum.push(wMacdDivTxt);
  if (wRsiDivTxt) momentum.push(wRsiDivTxt);

  if (momentum.length === 0) momentum.push('Chưa đủ phiên để tính chỉ báo động lượng.');

  return {
    chips,
    overview: ovParts.join(' '),
    priceVol,
    trend,
    structure,
    momentum,
    watchLevels: {
      support: nearSup ? nearSup.price : null,
      resistance: nearRes ? nearRes.price : null,
    },
    overlays: { d: dOv, w: wOv },
    divergences: {
      d: { rsi: rsiDiv, macd: macdDiv },
      w: { rsi: wRsiDiv, macd: wMacdDiv },
    },
  };
}

// Dedicated chart assessment for VN-Index (uses scanned weekly/monthly when available, resamples daily otherwise).
export function vnindexAssessment(dataset) {
  const vn = dataset?.market?.vnindex;
  if (!vn || !Array.isArray(vn.close) || vn.close.length < 15) return null;
  const w = Array.isArray(dataset?.market?.vnindexW?.close) && dataset.market.vnindexW.close.length >= 15
    ? dataset.market.vnindexW
    : resampleWeekly(vn);
  const m = Array.isArray(dataset?.market?.vnindexM?.close) && dataset.market.vnindexM.close.length >= 6
    ? dataset.market.vnindexM
    : resampleMonthly(vn);
  return {
    stock: { t: 'VN-Index', d: vn, w, m },
    assessment: chartAssessment({ t: 'VN-Index', d: vn, w, m }, dataset, { isIndex: true }),
  };
}
