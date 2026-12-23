// TCBS MCP client over HTTP (Node, no dependencies). Used by the scanner running on GitHub Actions.
// Errors carry a `code`; messages never contain the access token.
import { parsePayload, toSeries, toUnixDay } from '../src/data/parse.js';

export const RESOURCE = 'https://mcp.tcbs.com.vn/mcp/tcinvest';
export const AS = 'https://mcp.tcbs.com.vn/tcinvest';

const fail = (code, message, extra = {}) => Object.assign(new Error(message), { code, ...extra });
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

// Body is JSON, or SSE where the last `data:` line carries the JSON-RPC message.
function parseBody(text) {
  const line = text.split('\n').filter((l) => l.startsWith('data:')).pop();
  try { return JSON.parse(line ? line.slice(5) : text); } catch { throw fail('bad_payload', 'Phản hồi MCP không đọc được'); }
}

export function createMcp({ accessToken, endpoint = RESOURCE + '/', fetchImpl = fetch, timeoutMs = 60000 }) {
  const headers = { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', Authorization: `Bearer ${accessToken}` };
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
  // One year further back than the current quarter needs: from January until Q4 reports arrive, the newest quarter is last year's Q3.
  const cashYear = () => new Date().getFullYear() - 2;
  // Quarterly history for the growth conditions: 24 quarters even in January, newest first.
  const histYear = () => new Date().getFullYear() - 7;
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
    async ratio(t) {
      const p = await call('getStockRatio', { ticker: t });
      if (Array.isArray(p) || typeof p.ticker !== 'string') throw empty(`Không có dữ liệu cơ bản cho ${t}`);
      return p;
    },
    finRatio(t, bank) { return call(bank ? 'getFinancialRatioForBank' : 'getFinancialRatioForNonBank', { ticker: t, yearly: 0, fromYear: histYear() }); },
    cashFlow(t) { return call('getCashFlowForNonBank', { ticker: t, yearly: 0, fromYear: cashYear() }); },
    incomeStatement(t, bank) { return call(bank ? 'getIncomeStatementForBank' : 'getIncomeStatementForNonBank', { ticker: t, yearly: 0, fromYear: histYear() }); },
    // Non-bank only, for ROIC over 8 quarters: 12 balance sheets. Four years back, because early in the year the newest quarter is last year's Q3.
    balanceSheet(t) { return call('getBalanceSheetForNonBank', { ticker: t, yearly: 0, fromYear: new Date().getFullYear() - 4 }); },
    dividends(t) { return call('getDividendPaymentHistories', { ticker: t, size: 40 }); },
    largeHolders(t) { return call('getLargeShareHolders', { ticker: t, size: 20 }); },
    foreignVal(exchange, industry) { return call('getMarketForeignVal', { exchange, industry }); },
    volumeForeign(ticker) { return call('getVolumeAndForeign', { ticker }); },
    overview(t) { return call('getTickerOverview', { ticker: t }); },
    get calls() { return calls; },
  };
}
