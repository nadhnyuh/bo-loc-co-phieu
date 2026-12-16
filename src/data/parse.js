// Connector payload parsing: pure helpers shared by the scanner (copied from phase 2b client.js).

const badPayload = (message) => Object.assign(new Error(message), { code: 'bad_payload', message });

export function parsePayload(result) {
  try {
    const p = result && result.payload;
    if (p !== null && typeof p === 'object') return p;
    const text = typeof p === 'string'
      ? p
      : (Array.isArray(result && result.content) ? result.content : [])
          .filter((c) => c && c.type === 'text' && typeof c.text === 'string')
          .map((c) => c.text).join('');
    const obj = JSON.parse(text);
    if (obj === null || typeof obj !== 'object') throw new Error('payload is not an object');
    return obj;
  } catch (e) {
    throw badPayload(`Cannot parse connector payload: ${e.message}`);
  }
}

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

// Guarantees: ascending dates, equal-length arrays, every close finite and > 0.
// volume is null where the bar has no usable volume (consumers treat it as missing, never 0).
export function toSeries(apiData) {
  const raw = apiData && Array.isArray(apiData.data) ? apiData.data : [];
  const bars = [];
  for (const b of raw) {
    if (!b || typeof b.tradingDate !== 'string') continue;
    const close = num(b.close);
    if (close === null || close <= 0) continue;
    const date = b.tradingDate.slice(0, 10);
    bars.push({
      date,
      open: num(b.open) ?? close,
      high: num(b.high) ?? close,
      low: num(b.low) ?? close,
      close,
      volume: num(b.volume), // null when absent: a missing volume is not zero
    });
  }
  bars.sort((a, c) => (a.date < c.date ? -1 : a.date > c.date ? 1 : 0)); // stable: ties keep input order
  // Duplicate tradingDate: keep the last one received.
  for (let i = bars.length - 1; i > 0; i--) if (bars[i].date === bars[i - 1].date) bars.splice(i - 1, 1);
  const s = { date: [], open: [], high: [], low: [], close: [], volume: [] };
  for (const b of bars) for (const k of Object.keys(s)) s[k].push(b[k]);
  return s;
}

export function toUnixDay(date) {
  const [y, m, d] = date.split('-').map(Number);
  return Date.UTC(y, m - 1, d) / 1000;
}

