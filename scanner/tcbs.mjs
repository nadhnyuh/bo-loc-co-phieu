// TCBS MCP client over HTTP (Node, no dependencies). Used by the scanner running on GitHub Actions.
// Errors carry a `code`; messages never contain the access token.
import { parsePayload, toSeries, toUnixDay } from '../src/data/parse.js';

export const RESOURCE = 'https://mcp.tcbs.com.vn/mcp/tcinvest';
export const AS = 'https://mcp.tcbs.com.vn/tcinvest';
export const BROWSER_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const fail = (code, message, extra = {}) => Object.assign(new Error(message), { code, ...extra });
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

// Body is JSON, or SSE where the last `data:` line carries the JSON-RPC message.
function parseBody(text) {
  const line = text.split('\n').filter((l) => l.startsWith('data:')).pop();
  try { return JSON.parse(line ? line.slice(5) : text); } catch { throw fail('bad_payload', 'Phản hồi MCP không đọc được'); }
}

export function createMcp({ accessToken, endpoint = RESOURCE + '/', fetchImpl = fetch, timeoutMs = 60000 }) {
  const headers = { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', 'User-Agent': BROWSER_UA, Authorization: `Bearer ${accessToken}` };
  let id = 0;
  let ready = null;
  let names = null; // short tool name -> name the server lists (it may carry a prefix)

  async function rpc(method, params, notify = false) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeoutMs);
    try {
      const body = notify ? { jsonrpc: '2.0', method, params } : { jsonrpc: '2.0', id: ++id, method, params };
      const r = await fetchImpl(endpoint, { method: 'POST', headers, body: JSON.stringify(body), signal: ctl.signal });
      if (method === 'initialize') { const sid = r.headers.get('mcp-session-id'); if (sid) headers['Mcp-Session-Id'] = sid; }
      if (r.status === 401) throw fail('unauthorized', 'TCBS từ chối access token (HTTP 401)', { status: 401 });
      if (r.status >= 500) throw fail('http_5xx', `TCBS lỗi HTTP ${r.status}`, { status: r.status, retryable: true });
      if (r.status === 429 || r.status === 408) {
        const secs = Number(r.headers.get('retry-after'));
        const retryAfterMs = Number.isFinite(secs) && secs > 0 ? Math.min(secs, 60) * 1000 : 0; // seconds form only; capped at 60 s
        throw fail('rate_limited', `TCBS lỗi HTTP ${r.status}`, { status: r.status, retryable: true, retryAfterMs });
      }
      if (!r.ok) throw fail('http_error', `TCBS lỗi HTTP ${r.status}`, { status: r.status });
      if (notify) { await r.text().catch(() => ''); return null; }
      const msg = parseBody(await r.text());
      if (msg.error) throw fail('tool_error', `${method}: ${String(msg.error.message || 'lỗi JSON-RPC').slice(0, 200)}`);
      return msg.result;
    } catch (e) {
      if (typeof e.code === 'string') throw e; // ours (AbortError.code is a number)
      if (ctl.signal.aborted || e.name === 'AbortError') throw fail('timeout', `Hết giờ chờ TCBS (${timeoutMs} ms)`, { retryable: true });
      throw fail('network', `Không gọi được TCBS: ${e.cause?.code || e.name || 'lỗi mạng'}`, { retryable: true });
    } finally { clearTimeout(timer); }
  }

  async function init() {
    await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'bo-loc-co-phieu-scanner', version: '1.0' } });
    await rpc('notifications/initialized', undefined, true);
    names = new Map();
    try {
      const list = (await rpc('tools/list', {}))?.tools || [];
      for (const t of list) if (t && typeof t.name === 'string') names.set(t.name.replace(/^tcinvest-/, ''), t.name);
    } catch (e) { if (e.code === 'unauthorized') throw e; /* fall back to the plain name */ }
  }

  return {
    async call(tool, args) {
      if (!ready) { ready = init(); ready.catch(() => { ready = null; }); }
      await ready;
      const res = await rpc('tools/call', { name: names.get(tool) || tool, arguments: args });
      if (res && res.isError) {
        const text = (res.content || []).filter((c) => c && c.type === 'text').map((c) => c.text).join(' ');
        throw fail('tool_error', `${tool}: ${text.slice(0, 200) || 'lỗi công cụ'}`);
      }
      return res;
    },
  };
}

export function createTcbsClient(mcp) {
  let calls = 0;
  const call = async (tool, args) => { calls++; return parsePayload(await mcp.call(tool, args)); };
  const empty = (msg) => fail('empty', msg);
  // Quarterly history for growth, ROIC and cash flow: 24 quarters even in January, when the newest quarter is still last year's Q3.
  const histYear = () => new Date().getFullYear() - 7;
  const rowList = (p) => (Array.isArray(p) ? p : Array.isArray(p?.result) ? p.result : null);
  // TCBS MCP may cap a single quarterly call (e.g. 8 quarters from fromYear). When a call stops before the current year,
  // keep advancing fromYear until reaching the newest available quarter; uncapped endpoints still finish in 1 call.
  async function fetchQuarterly(tool, t, startYear) {
    const curYear = new Date().getFullYear();
    const first = await call(tool, { ticker: t, yearly: 0, fromYear: startYear });
    const initial = rowList(first);
    if (!initial) return first;
    const byKey = new Map();
    const ingest = (arr) => {
      let maxY = -Infinity;
      let maxQ = 0;
      let added = 0;
      for (const r of arr) {
        if (!r || typeof r !== 'object' || !Number.isInteger(r.year) || !Number.isInteger(r.quarter) || r.quarter < 1 || r.quarter > 4) continue;
        const k = r.year * 4 + r.quarter - 1;
        if (!byKey.has(k)) { byKey.set(k, r); added++; }
        if (r.year > maxY || (r.year === maxY && r.quarter > maxQ)) { maxY = r.year; maxQ = r.quarter; }
      }
      return { maxY, maxQ, added };
    };
    const cap = initial.length;
    let { maxY, maxQ } = ingest(initial);
    let from = startYear;
    let lastLen = initial.length;
    for (let step = 0; step < 8 && maxY > -Infinity; step++) {
      const mayHaveMoreThisYear = step > 0 && maxY === curYear && maxQ < 4 && maxY > from && lastLen >= cap;
      if (maxY >= curYear && !mayHaveMoreThisYear) break;
      if (step > 0 && lastLen < cap) break;
      const nextFrom = maxQ < 4 && maxY > from ? maxY : maxY + 1;
      if (nextFrom <= from || nextFrom > curYear) break;
      from = nextFrom;
      let more;
      try { more = await call(tool, { ticker: t, yearly: 0, fromYear: from }); } catch (e) { if (e?.code === 'empty') break; throw e; }
      const arr = rowList(more);
      if (!arr || arr.length === 0) break;
      lastLen = arr.length;
      const res = ingest(arr);
      if (res.added === 0 || res.maxY < from) break;
      maxY = res.maxY;
      maxQ = res.maxQ;
    }
    return [...byKey.entries()].sort((a, b) => b[0] - a[0]).map(([, r]) => r);
  }
  return {
    async snapshot(ex) {
      const p = await call('getMarketVolatility', { exchange: ex, industrys: 'ALL' });
      const rows = [];
      for (const g of (Array.isArray(p.data) ? p.data : [])) {
        for (const r of (g && Array.isArray(g.data) ? g.data : [])) {
          rows.push({ t: r.t, ex, val: r.val, avgrs: Number.isFinite(r.avgrs) ? r.avgrs : null, mc: num(r.mc) });
        }
      }
      return rows;
    },
    async candles(ticker, res, toDate, countBack = 250, type = 'stock') {
      const p = await call('getLongTermCandleChart', { type, ticker, resolution: res, to: toUnixDay(toDate), countBack });
      const series = toSeries(p);
      if (series.close.length === 0) throw empty(`Không có dữ liệu nến cho ${ticker}`);
      return series;
    },
    async candlesFull(ticker, res, toDate, type = 'stock', { maxCalls = 4, countBack = 250 } = {}) {
      const prevDay = (iso) => {
        const ms = Date.parse(`${iso}T00:00:00Z`);
        return Number.isFinite(ms) ? new Date(ms - 86400000).toISOString().slice(0, 10) : null;
      };
      const byDate = new Map();
      const ingest = (s) => {
        let added = 0;
        for (let i = 0; i < s.date.length; i++) {
          const d = s.date[i];
          if (!byDate.has(d)) {
            byDate.set(d, { date: d, open: s.open[i], high: s.high[i], low: s.low[i], close: s.close[i], volume: s.volume[i] });
            added++;
          }
        }
        return added;
      };
      let curTo = toDate;
      let prevOldest = null;
      const limit = Math.max(1, Math.floor(maxCalls));
      for (let step = 0; step < limit; step++) {
        let chunk;
        try {
          const p = await call('getLongTermCandleChart', { type, ticker, resolution: res, to: toUnixDay(curTo), countBack });
          chunk = toSeries(p);
        } catch (e) {
          if (step > 0 && e?.code === 'empty') break;
          throw e;
        }
        if (chunk.close.length === 0) {
          if (step === 0) throw empty(`Không có dữ liệu nến cho ${ticker}`);
          break;
        }
        const added = ingest(chunk);
        const oldest = chunk.date[0];
        const minContinue = Math.max(1, Math.floor(countBack * 0.8));
        if (chunk.close.length < minContinue || added === 0 || (prevOldest !== null && oldest >= prevOldest)) break;
        prevOldest = oldest;
        const nextTo = prevDay(oldest);
        if (!nextTo || nextTo >= curTo) break;
        curTo = nextTo;
      }
      const rows = [...byDate.values()].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
      const out = { date: [], open: [], high: [], low: [], close: [], volume: [] };
      for (const b of rows) for (const k of Object.keys(out)) out[k].push(b[k]);
      return out;
    },
    async ratio(t) {
      const p = await call('getStockRatio', { ticker: t });
      if (Array.isArray(p) || typeof p.ticker !== 'string') throw empty(`Không có dữ liệu cơ bản cho ${t}`);
      return p;
    },
    finRatio(t, bank) { return fetchQuarterly(bank ? 'getFinancialRatioForBank' : 'getFinancialRatioForNonBank', t, histYear()); },
    cashFlow(t) { return fetchQuarterly('getCashFlowForNonBank', t, histYear()); },
    incomeStatement(t, bank) { return fetchQuarterly(bank ? 'getIncomeStatementForBank' : 'getIncomeStatementForNonBank', t, histYear()); },
    // Non-bank only, for ROIC over 8 quarters: 12 balance sheets. Four years back, because early in the year the newest quarter is last year's Q3.
    balanceSheet(t) { return fetchQuarterly('getBalanceSheetForNonBank', t, new Date().getFullYear() - 4); },
    dividends(t) { return call('getDividendPaymentHistories', { ticker: t, size: 40 }); },
    largeHolders(t) { return call('getLargeShareHolders', { ticker: t, size: 20 }); },
    foreignVal(exchange, industry) { return call('getMarketForeignVal', { exchange, industry }); },
    volumeForeign(ticker) { return call('getVolumeAndForeign', { ticker }); },
    overview(t) { return call('getTickerOverview', { ticker: t }); },
    get calls() { return calls; },
  };
}
