import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { renew } from '../../scanner/auth.mjs';
import { load, save, fingerprint } from '../../scanner/token-store.mjs';
import { startFakeTcbs } from '../helpers/fake-tcbs.mjs';

const KEY = 'fake-key';
async function setup(refreshTokens) {
  const fake = await startFakeTcbs({ refreshTokens });
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'auth-'));
  const tokenFile = path.join(dir, 'state', 'tcbs-token.enc');
  const mk = (over = {}) => ({
    env: { TCBS_CLIENT_ID: 'cid', TCBS_CLIENT_SECRET: 'csec', TCBS_REFRESH_TOKEN: 'seed-rt', TOKEN_KEY: KEY, ...over },
    tokenFile, tmpDir: dir, tokenEndpoint: fake.url + '/token',
  });
  return { fake, dir, tokenFile, mk };
}
async function captureStdout(fn) {
  const lines = []; const orig = console.log;
  console.log = (...a) => lines.push(a.join(' '));
  try { return { result: await fn(), lines }; } finally { console.log = orig; }
}

test('first run uses the secret, saves the new token, writes access file (600)', async () => {
  const { fake, tokenFile, mk } = await setup(['seed-rt']);
  try {
    const { result: r, lines } = await captureStdout(() => renew(mk()));
    assert.equal(r.source, 'secret');
    assert.equal(fake.tokenRequests.length, 1);
    assert.equal(fake.tokenRequests[0].grant_type, 'refresh_token');
    assert.equal(fake.tokenRequests[0].client_id, 'cid');
    assert.equal(fake.tokenRequests[0].client_secret, 'csec');
    assert.equal(fake.tokenRequests[0].resource, 'https://mcp.tcbs.com.vn/mcp/tcinvest'); // RFC 8707, nhu spike da chay that
    assert.deepEqual(load(tokenFile, KEY), { rt: fake.issuedRefreshTokens[0], seed: fingerprint('seed-rt') });
    assert.equal(((await fs.stat(r.accessPath)).mode & 0o777), 0o600);
    const access = await fs.readFile(r.accessPath, 'utf8');
    assert.equal(access.split('.').length, 3);
    // masks come first and cover both tokens; no token value appears otherwise
    assert.equal(lines[0], `::add-mask::${access}`);
    assert.equal(lines[1], `::add-mask::${fake.issuedRefreshTokens[0]}`);
    for (const l of lines.slice(2)) assert.ok(!l.includes(access) && !l.includes(fake.issuedRefreshTokens[0]));
  } finally { await fake.close(); }
});

test('second run with same secret uses the saved (rotated) token', async () => {
  const { fake, tokenFile, mk } = await setup(['seed-rt']);
  try {
    await captureStdout(() => renew(mk()));
    const { result: r } = await captureStdout(() => renew(mk()));
    assert.equal(r.source, 'saved');
    assert.equal(fake.tokenRequests[1].refresh_token, fake.issuedRefreshTokens[0]);
    assert.equal(load(tokenFile, KEY).rt, fake.issuedRefreshTokens[1]);
    assert.equal(load(tokenFile, KEY).seed, fingerprint('seed-rt'));
  } finally { await fake.close(); }
});

test('changed secret (re-login) wins over the saved token', async () => {
  const { fake, tokenFile, mk } = await setup(['seed-rt', 'new-seed']);
  try {
    await captureStdout(() => renew(mk()));
    const { result: r } = await captureStdout(() => renew(mk({ TCBS_REFRESH_TOKEN: 'new-seed' })));
    assert.equal(r.source, 'secret');
    assert.equal(fake.tokenRequests[1].refresh_token, 'new-seed');
    assert.equal(load(tokenFile, KEY).seed, fingerprint('new-seed'));
  } finally { await fake.close(); }
});

test('saved token works without the refresh-token secret', async () => {
  const { fake, mk } = await setup(['seed-rt']);
  try {
    await captureStdout(() => renew(mk()));
    const { result: r } = await captureStdout(() => renew(mk({ TCBS_REFRESH_TOKEN: undefined })));
    assert.equal(r.source, 'saved');
  } finally { await fake.close(); }
});

const noSleep = async () => {};

test('rejected token (502) -> retries 3 times (4 calls), renew_failed with status & attempts, nothing saved', async () => {
  const { fake, tokenFile, mk } = await setup([]);
  const waits = [];
  try {
    await assert.rejects(
      () => renew({ ...mk(), sleep: async (ms) => { waits.push(ms); } }),
      (e) => e.code === 'renew_failed' && e.status === 502 && e.attempts === 4 && !e.message.includes('seed-rt'),
    );
    assert.equal(fake.tokenRequests.length, 4);
    assert.deepEqual(waits, [5000, 15000, 30000]);
    assert.equal(load(tokenFile, KEY), null);
  } finally { await fake.close(); }
});

test('transient 502/503 then 200 -> recovers on retry and saves new token', async () => {
  const { fake, tokenFile, mk, dir } = await setup(['seed-rt']);
  let calls = 0;
  const waits = [];
  const fetchImpl = async (url, init) => {
    calls++;
    if (calls === 1) return new Response(JSON.stringify({ error_name: 'origin_bad_gateway', title: 'Error 502: Bad gateway' }), { status: 502, headers: { 'content-type': 'application/json' } });
    if (calls === 2) return new Response('unavailable', { status: 503, headers: { 'content-type': 'text/plain' } });
    return fetch(url, init);
  };
  try {
    const { result: r } = await captureStdout(() => renew({ ...mk(), fetchImpl, sleep: async (ms) => { waits.push(ms); } }));
    assert.equal(calls, 3);
    assert.deepEqual(waits, [5000, 15000]);
    assert.equal(r.source, 'secret');
    assert.equal(load(tokenFile, KEY).rt, fake.issuedRefreshTokens[0]);
  } finally { await fake.close(); await fs.rm(dir, { recursive: true, force: true }); }
});

test('HTTP 400 -> does not retry, fails on first call', async () => {
  const { fake, mk, dir } = await setup(['seed-rt']);
  let calls = 0;
  const fetchImpl = async () => {
    calls++;
    return new Response(JSON.stringify({ error: 'invalid_grant' }), { status: 400, headers: { 'content-type': 'application/json' } });
  };
  try {
    await assert.rejects(
      () => renew({ ...mk(), fetchImpl, sleep: noSleep }),
      (e) => e.code === 'renew_failed' && e.status === 400 && e.attempts === 1 && e.errDetail === 'invalid_grant',
    );
    assert.equal(calls, 1);
  } finally { await fake.close(); await fs.rm(dir, { recursive: true, force: true }); }
});

test('missing secrets -> missing_secret before any network call, message names the variable', async () => {
  const { fake, mk } = await setup(['seed-rt']);
  try {
    for (const name of ['TOKEN_KEY', 'TCBS_CLIENT_ID', 'TCBS_CLIENT_SECRET', 'TCBS_REFRESH_TOKEN']) {
      await assert.rejects(() => renew(mk({ [name]: undefined })), (e) => e.code === 'missing_secret' && e.message.includes(name));
    }
    assert.equal(fake.tokenRequests.length, 0);
  } finally { await fake.close(); }
});

test('save failure after a good /token call -> save_failed, no access file', async () => {
  const { fake, dir, mk } = await setup(['seed-rt']);
  try {
    const blocker = path.join(dir, 'blocker');
    await fs.writeFile(blocker, 'x');
    const opts = { ...mk(), tokenFile: path.join(blocker, 'sub', 't.enc') }; // parent is a file -> mkdir fails
    await assert.rejects(() => captureStdout(() => renew(opts)), (e) => e.code === 'save_failed' && !e.message.includes(fake.issuedRefreshTokens[0]));
    await assert.rejects(fs.stat(path.join(dir, 'tcbs-access')));
  } finally { await fake.close(); }
});

test('token saved by the spike (spike-formula seed) is used, not the dead secret', async () => {
  const { fake, tokenFile, mk } = await setup(['live-rt']); // 'seed-rt' is unknown to the fake
  try {
    save(tokenFile, { rt: 'live-rt', seed: '0aaf355937edc0be' }, KEY); // sha256('tcbs-seed:seed-rt')[0..16]
    const { result: r } = await captureStdout(() => renew(mk()));
    assert.equal(r.source, 'saved');
    assert.equal(fake.tokenRequests.length, 1);
    assert.equal(fake.tokenRequests[0].refresh_token, 'live-rt');
  } finally { await fake.close(); }
});

test('missing tmpDir -> error before any /token call', async () => {
  const { fake, mk } = await setup(['seed-rt']);
  try {
    await assert.rejects(() => renew({ ...mk(), tmpDir: undefined }), (e) => typeof e.code === 'string');
    assert.equal(fake.tokenRequests.length, 0);
  } finally { await fake.close(); }
});

test('endpoint /token treo: het gio, loi renew_failed, dung mot lan goi, khong thu lai', async () => {
  const { fake, tokenFile, mk, dir } = await setup(['seed-rt']);
  let calls = 0;
  const fetchImpl = (_u, init) => { calls++; return new Promise((_res, rej) => init.signal.addEventListener('abort', () => rej(init.signal.reason))); };
  await assert.rejects(renew({ ...mk(), fetchImpl, timeoutMs: 30, sleep: noSleep }), (e) => e.code === 'renew_failed');
  assert.equal(calls, 1);
  assert.equal(load(tokenFile, KEY), null);
  await fake.close();
  await fs.rm(dir, { recursive: true, force: true });
});

test('renew gui User-Agent giong trinh duyet va ghi nhan contentType/errDetail khi bi tu choi', async () => {
  const { fake, mk, dir } = await setup(['seed-rt']);
  let seenHeaders = null;
  let seenBody = null;
  const fetchImpl = async (_u, init) => {
    seenHeaders = init.headers;
    seenBody = init.body.toString();
    return new Response(JSON.stringify({ error: 'invalid_grant', error_description: 'Token expired' }), {
      status: 502,
      headers: { 'content-type': 'application/json; charset=utf-8' },
    });
  };
  await assert.rejects(
    renew({ ...mk({ TCBS_CLIENT_ID: ' cid ', TCBS_REFRESH_TOKEN: ' seed-rt\n' }), fetchImpl, sleep: noSleep }),
    (e) => e.code === 'renew_failed' && e.status === 502 && e.contentType === 'application/json'
      && e.source === 'secret' && e.errDetail === 'invalid_grant: Token expired' && !e.message.includes('seed-rt'),
  );
  assert.match(seenHeaders['User-Agent'] || '', /Mozilla\/5\.0/);
  assert.match(seenBody, /client_id=cid&/);
  assert.match(seenBody, /refresh_token=seed-rt&/);
  await fake.close();
  await fs.rm(dir, { recursive: true, force: true });
});

test('renew doc duoc chi tiet loi JSON cua Cloudflare 502 (error_name/title)', async () => {
  const { fake, mk, dir } = await setup(['seed-rt']);
  const fetchImpl = async () => new Response(JSON.stringify({
    title: 'Error 502: Bad gateway',
    status: 502,
    error_name: 'origin_bad_gateway',
    cloudflare_error: true,
  }), {
    status: 502,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });
  await assert.rejects(
    renew({ ...mk(), fetchImpl, sleep: noSleep }),
    (e) => e.code === 'renew_failed' && e.status === 502 && e.attempts === 4
      && e.errDetail === 'origin_bad_gateway: Error 502: Bad gateway',
  );
  await fake.close();
  await fs.rm(dir, { recursive: true, force: true });
});

test('transient ECONNREFUSED before request is sent -> retries and recovers', async () => {
  const { fake, tokenFile, mk, dir } = await setup(['seed-rt']);
  let calls = 0;
  const fetchImpl = async (url, init) => {
    calls++;
    if (calls === 1) throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } });
    return fetch(url, init);
  };
  try {
    const { result: r } = await captureStdout(() => renew({ ...mk(), fetchImpl, sleep: noSleep }));
    assert.equal(calls, 2);
    assert.equal(r.source, 'secret');
    assert.equal(load(tokenFile, KEY).rt, fake.issuedRefreshTokens[0]);
  } finally { await fake.close(); await fs.rm(dir, { recursive: true, force: true }); }
});

