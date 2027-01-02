// Pure indicator maths. Arrays are aligned with the input; null where undefined.

export function sma(values, n) {
  const out = new Array(values.length).fill(null);
  if (!(n > 0)) return out;
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i];
    if (i >= n) sum -= values[i - n];
    if (i >= n - 1) out[i] = sum / n;
  }
  return out;
}

const fin = Number.isFinite;

// Seeded with the SMA of the first n bars; a bad bar nulls everything after it.
export function ema(values, n) {
  const out = new Array(values.length).fill(null);
  if (!(n > 0) || values.length < n) return out;
  const alpha = 2 / (n + 1);
  let sum = 0;
  for (let i = 0; i < n; i++) {
    if (!fin(values[i])) return out;
    sum += values[i];
  }
  let prev = sum / n;
  out[n - 1] = prev;
  for (let i = n; i < values.length; i++) {
    if (!fin(values[i])) return out;
    prev += alpha * (values[i] - prev);
    out[i] = prev;
  }
  return out;
}

// Linear weights 1..n, newest bar heaviest.
export function wma(values, n) {
  const out = new Array(values.length).fill(null);
  if (!(n > 0)) return out;
  const den = (n * (n + 1)) / 2;
  for (let i = n - 1; i < values.length; i++) {
    let num = 0;
    let ok = true;
    for (let j = 0; j < n; j++) {
      const v = values[i - n + 1 + j];
      if (!fin(v)) { ok = false; break; }
      num += v * (j + 1);
    }
    if (ok) out[i] = num / den;
  }
  return out;
}

// Volume-weighted; null when the window volume is zero or a bar is bad.
export function vwma(close, volume, n) {
  const len = Math.min(close.length, volume.length);
  const out = new Array(close.length).fill(null);
  if (!(n > 0)) return out;
  for (let i = n - 1; i < len; i++) {
    let pv = 0;
    let v = 0;
    let ok = true;
    for (let j = i - n + 1; j <= i; j++) {
      if (!fin(close[j]) || !fin(volume[j])) { ok = false; break; }
      pv += close[j] * volume[j];
      v += volume[j];
    }
    if (ok && v > 0) out[i] = pv / v;
  }
  return out;
}

export function maSeries(kind, series, n) {
  switch (kind) {
    case 'sma': return sma(series.close, n);
    case 'ema': return ema(series.close, n);
    case 'wma': return wma(series.close, n);
    case 'vwma': return vwma(series.close, series.volume, n);
    default: throw new Error(`unknown MA kind: ${kind}`);
  }
}

export function rsiWilder(closes, period = 14) {
  const out = new Array(closes.length).fill(null);
  if (closes.length <= period) return out;
  const toRsi = (g, l) => (l === 0 ? (g === 0 ? 50 : 100) : 100 - 100 / (1 + g / l));
  let gain = 0;
  let loss = 0;
  for (let i = 1; i <= period; i++) {
    const d = closes[i] - closes[i - 1];
    if (d > 0) gain += d; else loss -= d;
  }
  gain /= period;
  loss /= period;
  out[period] = toRsi(gain, loss);
  for (let i = period + 1; i < closes.length; i++) {
    const d = closes[i] - closes[i - 1];
    gain = (gain * (period - 1) + (d > 0 ? d : 0)) / period;
    loss = (loss * (period - 1) + (d < 0 ? -d : 0)) / period;
    out[i] = toRsi(gain, loss);
  }
  return out;
}

// MACD(12, 26, 9): arrays aligned with closes; null where undefined or after a non-finite bar.
export function macd(closes, fast = 12, slow = 26, signalPeriod = 9) {
  const n = Array.isArray(closes) ? closes.length : 0;
  const line = new Array(n).fill(null);
  const signal = new Array(n).fill(null);
  const hist = new Array(n).fill(null);
  if (!(fast > 0) || !(slow > fast) || !(signalPeriod > 0) || n < slow) return { macd: line, signal, hist };
  const ef = ema(closes, fast);
  const es = ema(closes, slow);
  for (let i = slow - 1; i < n; i++) {
    if (fin(ef[i]) && fin(es[i])) line[i] = ef[i] - es[i];
  }
  const tail = line.slice(slow - 1);
  const sigTail = ema(tail, signalPeriod);
  for (let i = 0; i < sigTail.length; i++) {
    const idx = slow - 1 + i;
    if (fin(sigTail[i]) && fin(line[idx])) {
      signal[idx] = sigTail[i];
      hist[idx] = line[idx] - sigTail[i];
    }
  }
  return { macd: line, signal, hist };
}

const isNum = (x) => typeof x === 'number' && !Number.isNaN(x);

function crossed(len, k, test) {
  for (let t = Math.max(1, len - k); t < len; t++) {
    if (test(t)) return true;
  }
  return false;
}

export function crossedUp(a, b, k) {
  return crossed(a.length, k, (t) =>
    isNum(a[t - 1]) && isNum(b[t - 1]) && isNum(a[t]) && isNum(b[t]) &&
    a[t - 1] <= b[t - 1] && a[t] > b[t]);
}

export function crossedDown(a, b, k) {
  return crossed(a.length, k, (t) =>
    isNum(a[t - 1]) && isNum(b[t - 1]) && isNum(a[t]) && isNum(b[t]) &&
    a[t - 1] >= b[t - 1] && a[t] < b[t]);
}

export function crossedAboveLevel(a, level, k) {
  return crossed(a.length, k, (t) =>
    isNum(a[t - 1]) && isNum(a[t]) && a[t - 1] <= level && a[t] > level);
}

export function highest(values, n) {
  if (n <= 0 || values.length < n) return null;
  let m = -Infinity;
  for (let i = values.length - n; i < values.length; i++) if (values[i] > m) m = values[i];
  return m;
}

export function lowest(values, n) {
  if (n <= 0 || values.length < n) return null;
  let m = Infinity;
  for (let i = values.length - n; i < values.length; i++) if (values[i] < m) m = values[i];
  return m;
}

export function avgTradedValue(close, volume, n = 20) {
  const len = Math.min(close.length, volume.length);
  if (n <= 0 || len < n) return null;
  let s = 0;
  for (let i = len - n; i < len; i++) {
    const tv = close[i] * volume[i];
    if (volume[i] === null || !Number.isFinite(tv)) return null; // a bad bar makes the average unknown
    s += tv;
  }
  return s / n;
}

export function avgVolumeBefore(volume, n = 20) {
  if (n <= 0 || volume.length < n + 1) return null;
  let s = 0;
  for (let i = volume.length - 1 - n; i < volume.length - 1; i++) {
    if (typeof volume[i] !== 'number' || !Number.isFinite(volume[i])) return null;
    s += volume[i];
  }
  return s / n;
}

// Break of a prior n-bar high within the last k bars, still held at the last bar.
// Returns {level} for the most recent qualifying bar s, else null;
// {missing:true} when nothing qualified and a non-finite value was read.
function brokeLevel(close, ref, n, k, isHigh) {
  const t = close.length - 1;
  let bad = false;
  for (let s = t; s >= t - k + 1; s--) {
    if (s - n < 0) break;
    let lvl = isHigh ? -Infinity : Infinity;
    for (let i = s - n; i < s; i++) lvl = isHigh ? Math.max(lvl, ref[i]) : Math.min(lvl, ref[i]);
    if (!Number.isFinite(lvl) || !Number.isFinite(close[s]) || !Number.isFinite(close[t])) { bad = true; continue; }
    const ok = isHigh ? close[s] > lvl && close[t] > lvl : close[s] < lvl && close[t] < lvl;
    if (ok) return { level: lvl };
  }
  return bad ? { missing: true } : null;
}

export const brokeHigh = (close, high, n, k) => brokeLevel(close, high, n, k, true);
export const brokeLow = (close, low, n, k) => brokeLevel(close, low, n, k, false);

// Prior all-time extreme: monthly bars except the last, plus daily bars of the
// last daily bar's month except the last daily bar. null when it cannot be known.
export function allTimePrior(monthly, daily, dir) {
  if (!monthly || !daily || monthly.date.length < 2 || daily.date.length < 1) return null;
  const key = dir === 'low' ? 'low' : 'high';
  const pick = dir === 'low' ? Math.min : Math.max;
  let lvl = dir === 'low' ? Infinity : -Infinity;
  const t = daily.date.length - 1;
  const month = daily.date[t].slice(0, 7);
  // Monthly bars of the last daily bar's month (or later) are covered by the daily bars.
  for (let i = 0; i < monthly[key].length; i++) {
    if (monthly.date[i].slice(0, 7) < month) lvl = pick(lvl, monthly[key][i]);
  }
  for (let i = t - 1; i >= 0 && daily.date[i].slice(0, 7) === month; i--) lvl = pick(lvl, daily[key][i]);
  return Number.isFinite(lvl) ? lvl : null;
}

// Chaikin Money Flow (CMF): measures buying/selling pressure over `period` bars in [-1, 1].
export function cmf(high, low, close, volume, period = 20) {
  const len = Math.min(high.length, low.length, close.length, volume.length);
  const out = new Array(close.length).fill(null);
  if (!(period > 0) || len < period) return out;
  const mfv = new Array(len).fill(null);
  const vol = new Array(len).fill(null);
  for (let i = 0; i < len; i++) {
    const h = high[i]; const l = low[i]; const c = close[i]; const v = volume[i];
    if (!fin(h) || !fin(l) || !fin(c) || !fin(v) || v < 0) continue;
    const rng = h - l;
    const mfm = rng > 0 ? ((c - l) - (h - c)) / rng : 0;
    mfv[i] = mfm * v;
    vol[i] = v;
  }
  for (let i = period - 1; i < len; i++) {
    let sumMfv = 0;
    let sumVol = 0;
    let ok = true;
    for (let j = i - period + 1; j <= i; j++) {
      if (mfv[j] === null || vol[j] === null) { ok = false; break; }
      sumMfv += mfv[j];
      sumVol += vol[j];
    }
    if (ok && sumVol > 0) out[i] = sumMfv / sumVol;
  }
  return out;
}

// On-Balance Volume (OBV): cumulative volume signed by close-to-close direction.
export function obv(close, volume) {
  const len = Math.min(close.length, volume.length);
  const out = new Array(close.length).fill(null);
  if (len === 0) return out;
  let acc = 0;
  let started = false;
  for (let i = 0; i < len; i++) {
    const c = close[i]; const v = volume[i];
    if (!fin(c) || !fin(v)) {
      if (started) out[i] = acc;
      continue;
    }
    if (!started) {
      started = true;
      out[i] = 0;
      continue;
    }
    const prev = close[i - 1];
    if (fin(prev)) {
      if (c > prev) acc += v;
      else if (c < prev) acc -= v;
    }
    out[i] = acc;
  }
  return out;
}

