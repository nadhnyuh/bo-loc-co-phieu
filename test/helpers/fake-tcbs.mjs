// Local fake of TCBS (token endpoint + MCP endpoint) for offline tests. Plain node:http, no dependencies.
//
//   const f = await startFakeTcbs({ fixtures, failures, refreshTokens: ['seed-rt'] });
//   f.url            base URL, no trailing slash. Token endpoint: f.url + '/token'; MCP endpoint: f.url + '/mcp/'
//   fixtures         { toolName: payload | (args) => payload }  toolName without prefix, e.g. 'getStockRatio'.
//                    The payload is returned as the tool's JSON text content. Unknown tool -> isError result.
//   failures         { toolName: ['http500' | 'hang' | '401', ...] } consumed in order, one per tools/call.
//   refreshTokens    valid refresh tokens to start with; each works once. Reused/unknown -> HTTP 502.
//                    A successful refresh issues a new refresh token and an unsigned JWT-shaped access token (has `exp`).
//   f.calls          [{ tool, args }] every tools/call received (after failure injection is decided)
//   f.issuedRefreshTokens  tokens handed out so far; f.tokenRequests  parsed form bodies; f.authHeaders  Authorization values seen on MCP
//   f.close()        stops the server and drops hanging connections.
import http from 'node:http';

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const jwt = (payload) => `${b64({ alg: 'none', typ: 'JWT' })}.${b64(payload)}.fake`;

export async function startFakeTcbs({ fixtures = {}, failures = {}, refreshTokens = [] } = {}) {
  const valid = new Set(refreshTokens);
  const pending = Object.fromEntries(Object.entries(failures).map(([k, v]) => [k, [...v]]));
  const state = { calls: [], issuedRefreshTokens: [], tokenRequests: [], authHeaders: [] };
  const sockets = new Set();
  let seq = 0;

  const send = (res, status, body, headers = {}) => {
    res.writeHead(status, { 'Content-Type': 'application/json', ...headers });
    res.end(typeof body === 'string' ? body : JSON.stringify(body));
  };
  const readBody = (req) => new Promise((resolve) => { let s = ''; req.on('data', (c) => { s += c; }); req.on('end', () => resolve(s)); });

  const server = http.createServer(async (req, res) => {
    const body = await readBody(req);
    if (req.url === '/token') {
      const form = Object.fromEntries(new URLSearchParams(body));
      state.tokenRequests.push(form);
      if (form.grant_type !== 'refresh_token' || !valid.has(form.refresh_token)) return send(res, 502, { error: 'bad_gateway' });
      valid.delete(form.refresh_token);
      const rt = `fake-rt-${++seq}`;
      valid.add(rt); state.issuedRefreshTokens.push(rt);
      const now = Math.floor(Date.now() / 1000);
      return send(res, 200, {
        access_token: jwt({ sub: 'fake', iat: now, exp: now + 3600 }), refresh_token: rt,
        token_type: 'Bearer', expires_in: 3600, refresh_expires_in: 86400,
      });
    }
    state.authHeaders.push(req.headers.authorization);
    let msg; try { msg = JSON.parse(body); } catch { return send(res, 400, { error: 'bad json' }); }
    if (msg.method === 'initialize') {
      return send(res, 200, { jsonrpc: '2.0', id: msg.id, result: { protocolVersion: '2025-06-18', capabilities: {}, serverInfo: { name: 'fake', version: '0' } } }, { 'Mcp-Session-Id': 'fake-session' });
    }
    if (msg.method === 'notifications/initialized') { res.writeHead(202); return res.end(); }
    if (msg.method === 'tools/list') {
      return send(res, 200, { jsonrpc: '2.0', id: msg.id, result: { tools: Object.keys(fixtures).map((n) => ({ name: `tcinvest-${n}` })) } });
    }
    if (msg.method === 'tools/call') {
      const tool = String(msg.params.name).replace(/^tcinvest-/, '');
      const args = msg.params.arguments;
      state.calls.push({ tool, args });
      const f = (pending[tool] || []).shift();
      if (f === 'hang') return; // never answers
      if (f === 'http500') return send(res, 500, { error: 'boom' });
      if (f === '401') return send(res, 401, { error: 'unauthorized' });
      const fx = fixtures[tool];
      const result = fx === undefined
        ? { isError: true, content: [{ type: 'text', text: `unknown tool ${tool}` }] }
        : { content: [{ type: 'text', text: JSON.stringify(typeof fx === 'function' ? fx(args) : fx) }] };
      // Answer as SSE, like the real server, so the client's SSE parsing is exercised.
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      return res.end(`event: message\ndata: ${JSON.stringify({ jsonrpc: '2.0', id: msg.id, result })}\n\n`);
    }
    send(res, 200, { jsonrpc: '2.0', id: msg.id, error: { code: -32601, message: 'method not found' } });
  });
  server.on('connection', (s) => { sockets.add(s); s.on('close', () => sockets.delete(s)); });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    ...state,
    close() { for (const s of sockets) s.destroy(); return new Promise((resolve) => server.close(resolve)); },
  };
}
