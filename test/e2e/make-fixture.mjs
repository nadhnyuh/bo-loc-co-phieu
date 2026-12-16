// Builds a small fake encrypted package (fake tickers, fake prices) for the browser e2e. Never touches the repo tree.
import { openPackage, writePackage } from '../../scanner/package.mjs';
import { packStocks, unpackStocks } from '../../src/shared/pack.js';
import { marketOf } from '../../src/ui/loader.js';

export const PASSPHRASE = 'e2e-test-pass-123';
const ITER = 1000; // fast key derivation; the page reads it from the manifest
const BARS = 260;
const DAY = 86400000;

// Last weekday on or before today (UTC): the fake "session".
function lastWeekday() {
  let t = Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate());
  while ([0, 6].includes(new Date(t).getUTCDay())) t -= DAY;
  return t;
}
function weekdaysEnding(end, n) {
  const out = [];
  for (let t = end; out.length < n; t -= DAY) if (![0, 6].includes(new Date(t).getUTCDay())) out.push(new Date(t).toISOString().slice(0, 10));
  return out.reverse();
}

// kind: 'breakout' (matches Breakout T+), 'flat-volume' (same, but no volume spike on the last bar),
// 'down' (downtrend), 'thin' (breakout shape but far too illiquid).
function dailySeries(kind, end) {
  const date = weekdaysEnding(end, BARS);
  const open = []; const high = []; const low = []; const close = []; const volume = [];
  let c = kind === 'down' ? 40000 : 20000;
  const base = kind === 'thin' ? 2000 : 600000;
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

// Weekly and monthly series, just long enough for MA10 / MA6 style conditions.
function coarse(end, n, stepDays) {
  const date = []; const open = []; const high = []; const low = []; const close = []; const volume = [];
  for (let i = 0; i < n; i++) {
    date.push(new Date(end - (n - 1 - i) * stepDays * DAY).toISOString().slice(0, 10));
    const c = 15000 + i * 120 + (i % 3) * 40;
    open.push(c - 50); high.push(c + 100); low.push(c - 100); close.push(c); volume.push(3000000 + i);
  }
  return { date, open, high, low, close, volume };
}

// avgrs decides the RS condition; ex decides the exchange scope. `expected` is true by construction.
const SPEC = [
  { t: 'AAA', ex: 'HOSE', kind: 'breakout', avgrs: 82, expected: true },
  { t: 'BBB', ex: 'HNX', kind: 'breakout', avgrs: 75, expected: true },
  { t: 'CCC', ex: 'HOSE', kind: 'flat-volume', avgrs: 80, expected: false }, // no volume spike
  { t: 'DDD', ex: 'HOSE', kind: 'breakout', avgrs: 40, expected: false }, // RS below 60
  { t: 'EEE', ex: 'UPCOM', kind: 'breakout', avgrs: 85, expected: false }, // exchange not in the preset
  { t: 'FFF', ex: 'HOSE', kind: 'down', avgrs: 70, expected: false }, // below MA50
  { t: 'GGG', ex: 'HNX', kind: 'thin', avgrs: 78, expected: false }, // traded value under 5 bn
];

export const EXPECTED_BREAKOUT = SPEC.filter((s) => s.expected).map((s) => s.t).sort();

export async function makeFixture(dir) {
  const end = lastWeekday();
  const vn = dailySeries('breakout', end);
  const stocks = SPEC.map((s) => ({ t: s.t, ex: s.ex, avgrs: s.avgrs, mc: 5e12, d: dailySeries(s.kind, end) }));
  const wm = SPEC.map((s) => ({ t: s.t, w: coarse(end, 60, 7), m: coarse(end, 24, 30) }));

  const o = await openPackage({ dir, passphrase: PASSPHRASE, iter: ITER });
  const session = new Date(end).toISOString().slice(0, 10);
  const manifest = await writePackage({
    dir, key: o.key, salt: o.salt,
    manifest: { ...o.manifest, session, closed: true, scannedAt: Date.now(), fundAt: Date.now(), universe: SPEC.length, loaded: SPEC.length },
    files: {
      d: packStocks(stocks, ['d'], { vnindex: vn }),
      wm: packStocks(wm, ['w', 'm']),
      f: {},
    },
  });

  // The same d.bin content the page will see, as a screen()-ready dataset (for the Node side of the cross-check).
  const unpacked = unpackStocks(packStocks(stocks, ['d'], { vnindex: vn }));
  const dataset = {
    session: { date: session, closed: true },
    stocks: unpacked.stocks,
    market: { ...marketOf(unpacked.market.vnindex), vnindex: unpacked.market.vnindex },
    universe: SPEC.length, loaded: SPEC.length, hasWM: false,
  };
  return { manifest, dataset, passphrase: PASSPHRASE, expected: EXPECTED_BREAKOUT };
}
