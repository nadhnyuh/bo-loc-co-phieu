import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FATAL_CODES, MAX_CONSECUTIVE_FAILURES, runQueue } from '../../src/data/queue.js';

const range = (n) => Array.from({ length: n }, (_, i) => i);
const mkSleep = () => {
  const delays = [];
  const sleep = (ms) => { delays.push(ms); return Promise.resolve(); };
  return { delays, sleep };
};
const base = (extra = {}) => ({ ...mkSleep(), random: () => 0.5, ...extra });

test('FATAL_CODES lists the connector-lost codes', () => {
  assert.ok(FATAL_CODES.includes('needs_reauth'));
  assert.ok(FATAL_CODES.includes('server_not_connected'));
  assert.ok(FATAL_CODES.includes('unauthorized'));
  assert.equal(FATAL_CODES.length, 13);
});

test('concurrency is bounded and all results present', async () => {
  let inFlight = 0, max = 0;
  const worker = async (i) => {
    inFlight++; max = Math.max(max, inFlight);
    await new Promise((r) => setImmediate(r));
    inFlight--;
    return i * 2;
  };
  const items = range(10);
  const r = await runQueue(items, worker, base({ concurrency: 3 }));
  assert.ok(max <= 3 && max >= 2, `max=${max}`);
  assert.equal(r.results.size, 10);
  for (const i of items) assert.equal(r.results.get(i), i * 2);
  assert.deepEqual(r.failed, []);
  assert.equal(r.aborted, false);
  assert.equal(r.fatal, null);
});

test('retryable error retries once after 1000ms backoff', async () => {
  const o = base();
  let calls = 0;
  const r = await runQueue(['a'], async () => {
    if (++calls === 1) throw { code: 'server_unavailable', retryable: true };
    return 'ok';
  }, o);
  assert.equal(r.results.get('a'), 'ok');
  assert.deepEqual(o.delays, [1000]);
  assert.equal(calls, 2);
});

test('two retryable failures go to failed after exactly 2 calls', async () => {
  let calls = 0;
  const r = await runQueue(['a'], async () => {
    calls++;
    throw Object.assign(new Error('down'), { code: 'server_unavailable', retryable: true });
  }, base());
  assert.equal(calls, 2);
  assert.deepEqual(r.failed, [{ item: 'a', code: 'server_unavailable' }]);
  assert.equal(r.results.size, 0);
});

test('non-retryable error goes straight to failed, called once', async () => {
  let calls = 0;
  const r = await runQueue(['a'], async () => { calls++; throw { code: 'tool_error' }; }, base());
  assert.equal(calls, 1);
  assert.deepEqual(r.failed, [{ item: 'a', code: 'tool_error' }]);
});

test('error without code defaults to upstream_error', async () => {
  const r = await runQueue(['a', 'b'], async (i) => { throw i === 'a' ? new Error('boom') : null; }, base());
  assert.deepEqual(r.failed.map((f) => f.code), ['upstream_error', 'upstream_error']);
});

test('fatal error aborts: no new work, no retry, resolves with fatal', async () => {
  const called = [];
  const items = range(10);
  const r = await runQueue(items, async (i) => {
    called.push(i);
    if (i === 2) throw { code: 'needs_reauth', retryable: true };
    await new Promise((x) => setImmediate(x));
    return i;
  }, base({ concurrency: 3 }));
  assert.equal(r.fatal.code, 'needs_reauth');
  assert.deepEqual(called, [0, 1, 2]);
  assert.equal(r.results.size, 2); // in-flight 0 and 1 settled and kept
  assert.equal(r.aborted, false);
});

test('fatal on the retry attempt also stops', async () => {
  let calls = 0;
  const r = await runQueue([1, 2, 3], async () => {
    calls++;
    throw calls === 1 ? { code: 'server_unavailable', retryable: true } : { code: 'server_not_connected' };
  }, base({ concurrency: 1 }));
  assert.equal(r.fatal.code, 'server_not_connected');
  assert.equal(calls, 2);
});

test('first fatal wins when several occur', async () => {
  const r = await runQueue([1, 2], async (i) => { throw { code: i === 1 ? 'needs_reauth' : 'not_granted' }; }, base({ concurrency: 2 }));
  assert.equal(r.fatal.code, 'needs_reauth');
});

test('retryAfterMs is honoured', async () => {
  const o = base();
  let n = 0;
  await runQueue(['a'], async () => { if (n++ === 0) throw { code: 'rate_limited', retryable: true, retryAfterMs: 5000 }; return 1; }, o);
  assert.deepEqual(o.delays, [5000]);
});

test('streak grows exponentially, caps at 30000, resets on success', async () => {
  const o = base();
  // each item fails once retryably then succeeds only if streak reset; use distinct failing items
  const fails = new Set();
  const items = range(7);
  const r = await runQueue(items, async (i) => {
    if (!fails.has(i)) { fails.add(i); throw { code: 'server_unavailable', retryable: true }; }
    return i;
  }, { ...o, concurrency: 1 });
  // item i fails, sleeps, then succeeds => streak resets after every item
  assert.deepEqual(o.delays, [1000, 1000, 1000, 1000, 1000, 1000, 1000]);
  assert.equal(r.results.size, 7);

  const o2 = base();
  // consecutive retryable failures without any success in between
  const r2 = await runQueue(range(8), async () => { throw { code: 'server_unavailable', retryable: true }; }, { ...o2, concurrency: 1 });
  assert.equal(r2.failed.length, 8);
  assert.equal(Math.max(...o2.delays), 30000);
  assert.deepEqual(o2.delays.slice(0, 6), [1000, 2000, 4000, 8000, 16000, 30000]);
});

test('jitter uses random(): 0.75..1.25 factor', async () => {
  const lo = base({ random: () => 0 });
  const hi = base({ random: () => 1 });
  const w = (() => { let n = 0; return async () => { if (n++ === 0) throw { retryable: true, code: 'x' }; return 1; }; });
  await runQueue(['a'], w(), lo);
  await runQueue(['a'], w(), hi);
  assert.deepEqual(lo.delays, [750]);
  assert.deepEqual(hi.delays, [1250]);
});

test('backoff pause is global: other workers do not start items while sleeping', async () => {
  const events = [];
  let release;
  const gate = new Promise((r) => { release = r; });
  const sleep = (ms) => { events.push('sleep'); return gate; };
  let first = true;
  const items = ['a', 'b', 'c', 'd'];
  const p = runQueue(items, async (i) => {
    events.push('start:' + i);
    if (i === 'a' && first) { first = false; throw { code: 'server_unavailable', retryable: true }; }
    return i;
  }, { concurrency: 2, sleep, random: () => 0.5 });
  await new Promise((r) => setTimeout(r, 20));
  // 'a' and 'b' started; b settled, then its worker must wait for the pause
  assert.deepEqual(events, ['start:a', 'start:b', 'sleep']);
  release();
  const r = await p;
  assert.equal(r.results.size, 4);
  assert.ok(events.indexOf('start:c') > events.indexOf('sleep'));
});

test('abort after 2 items resolves aborted with results kept', async () => {
  const ac = new AbortController();
  const r = await runQueue(range(10), async (i) => i, base({
    concurrency: 1, signal: ac.signal,
    onProgress: ({ done }) => { if (done === 2) ac.abort(); },
  }));
  assert.equal(r.aborted, true);
  assert.ok(r.results.size >= 2 && r.results.size < 10);
});

test('already aborted signal does no work', async () => {
  const ac = new AbortController(); ac.abort();
  let calls = 0;
  const r = await runQueue([1, 2], async () => { calls++; }, base({ signal: ac.signal }));
  assert.equal(calls, 0);
  assert.equal(r.aborted, true);
});

test('onProgress fires after every settled item', async () => {
  const seen = [];
  await runQueue([1, 2, 3], async (i) => { if (i === 2) throw { code: 'tool_error' }; return i; },
    base({ concurrency: 1, onProgress: (p) => seen.push({ ...p }) }));
  assert.deepEqual(seen, [
    { done: 1, total: 3, failed: 0 },
    { done: 2, total: 3, failed: 1 },
    { done: 3, total: 3, failed: 1 },
  ]);
});

test('empty items resolves immediately', async () => {
  const r = await runQueue([], async () => 1, base());
  assert.equal(r.results.size, 0);
  assert.equal(r.aborted, false);
});

// Controllable sleep: each call returns a promise released by hand.
const manualSleep = () => {
  const pending = [];
  const sleep = (ms) => new Promise((resolve) => pending.push({ ms, resolve }));
  return { pending, sleep };
};
const tick = (ms = 20) => new Promise((r) => setTimeout(r, ms));

test('overlapping pauses: no item starts until every sleep is released', async () => {
  const { pending, sleep } = manualSleep();
  const started = [];
  const failedOnce = new Set();
  const p = runQueue(['a', 'b', 'c', 'd', 'e'], async (i) => {
    started.push(i);
    if (i === 'b') await new Promise((r) => setImmediate(r)); // stagger b's failure
    if ((i === 'a' || i === 'b') && !failedOnce.has(i)) {
      failedOnce.add(i);
      throw { code: 'server_unavailable', retryable: true };
    }
    return i;
  }, { concurrency: 3, sleep, random: () => 0.5 });
  await tick();
  assert.equal(pending.length, 2); // a's and b's backoffs
  pending[0].resolve();
  await tick();
  assert.deepEqual(started, ['a', 'b', 'c']); // gate2 still pending: d must wait
  pending[1].resolve();
  const r = await p;
  assert.equal(r.results.size, 5);
});

test('fatal resolves at once while a backoff sleep is still pending', async () => {
  const { pending, sleep } = manualSleep();
  let calls = 0;
  const p = runQueue(['a', 'b', 'c'], async (i) => {
    calls++;
    if (i === 'a') throw { code: 'server_unavailable', retryable: true };
    await new Promise((r) => setImmediate(r));
    throw { code: 'needs_reauth' };
  }, { concurrency: 2, sleep, random: () => 0.5 });
  const r = await Promise.race([p, tick(200).then(() => 'timeout')]);
  assert.notEqual(r, 'timeout');
  assert.equal(pending.length, 1); // sleep never released
  assert.equal(r.fatal.code, 'needs_reauth');
  assert.equal(calls, 2); // a not retried, c never started
});

test('abort resolves at once while a backoff sleep is still pending', async () => {
  const { pending, sleep } = manualSleep();
  const ac = new AbortController();
  const p = runQueue(['a', 'b'], async () => { throw { code: 'server_unavailable', retryable: true }; },
    { concurrency: 1, sleep, random: () => 0.5, signal: ac.signal });
  await tick();
  assert.equal(pending.length, 1);
  ac.abort();
  const r = await Promise.race([p, tick(200).then(() => 'timeout')]);
  assert.notEqual(r, 'timeout');
  assert.equal(r.aborted, true);
});

test('a rejecting sleep does not reject runQueue', async () => {
  let n = 0;
  const r = await runQueue(['a'], async () => { if (n++ === 0) throw { code: 'x', retryable: true }; return 1; },
    { sleep: () => Promise.reject(new Error('timer broke')), random: () => 0.5 });
  assert.equal(r.results.get('a'), 1);
});

test('item dropped by a stop during backoff is not counted in done/onProgress', async () => {
  const { sleep } = manualSleep();
  const ac = new AbortController();
  const seen = [];
  const p = runQueue(['a'], async () => { throw { code: 'x', retryable: true }; },
    { sleep, random: () => 0.5, signal: ac.signal, onProgress: (x) => seen.push(x) });
  await tick();
  ac.abort();
  const r = await p;
  assert.deepEqual(seen, []);
  assert.equal(r.results.size, 0);
  assert.deepEqual(r.failed, []);
});

test('circuit breaker: stops after MAX_CONSECUTIVE_FAILURES final failures', async () => {
  assert.equal(MAX_CONSECUTIVE_FAILURES, 25);
  let calls = 0;
  const r = await runQueue(range(100), async () => { calls++; throw { code: 'tool_error' }; }, base({ concurrency: 1 }));
  assert.deepEqual(r.fatal, { code: 'too_many_errors', message: 'Quá nhiều lỗi liên tiếp' });
  assert.equal(r.aborted, true);
  assert.equal(calls, 25);
  assert.equal(r.failed.length, 25);
});

test('circuit breaker: a success resets the streak', async () => {
  const r = await runQueue(range(100), async (i) => {
    if (i % 25 === 24) return i; // success every 25th: never 25 in a row
    throw { code: 'tool_error' };
  }, base({ concurrency: 1 }));
  assert.equal(r.fatal, null);
  assert.equal(r.aborted, false);
  assert.equal(r.failed.length, 96);
});

test('retryAfterMs is a floor: jitter never lowers it, cap is 60000', async () => {
  const lo = base({ random: () => 0 });
  let n = 0;
  await runQueue(['a'], async () => { if (n++ === 0) throw { retryable: true, code: 'x', retryAfterMs: 5000 }; return 1; }, lo);
  assert.deepEqual(lo.delays, [5000]);
  const big = base({ random: () => 0 });
  n = 0;
  await runQueue(['a'], async () => { if (n++ === 0) throw { retryable: true, code: 'x', retryAfterMs: 120000 }; return 1; }, big);
  assert.deepEqual(big.delays, [60000]);
  const hi = base({ random: () => 1 });
  n = 0;
  await runQueue(['a'], async () => { if (n++ === 0) throw { retryable: true, code: 'x', retryAfterMs: 5000 }; return 1; }, hi);
  assert.deepEqual(hi.delays, [5000]);
});

test('aborted is false when every item already finished', async () => {
  const ac = new AbortController();
  const r = await runQueue(range(3), async (i) => i, base({
    concurrency: 1, signal: ac.signal,
    onProgress: ({ done }) => { if (done === 3) ac.abort(); },
  }));
  assert.equal(r.results.size, 3);
  assert.equal(r.aborted, false);
});

test('invalid concurrency falls back to 4', async () => {
  for (const c of [NaN, 0, -1, 2.5, Infinity, 'x']) {
    let inFlight = 0, max = 0;
    const r = await runQueue(range(12), async (i) => {
      inFlight++; max = Math.max(max, inFlight);
      await new Promise((x) => setImmediate(x));
      inFlight--; return i;
    }, base({ concurrency: c }));
    assert.equal(r.results.size, 12, `c=${c}`);
    assert.equal(max, 4, `c=${c}`);
  }
});

test('every item finished: aborted stays false even if the signal fires after the last item', async () => {
  const ac = new AbortController();
  const r = await runQueue(range(3), async (i) => i, base({
    concurrency: 1, signal: ac.signal,
    onProgress: ({ done, total }) => { if (done === total) ac.abort(); },
  }));
  assert.equal(r.results.size, 3);
  assert.equal(r.aborted, false);
});

test('unauthorized error is fatal: no retry, resolves with fatal', async () => {
  let calls = 0;
  const r = await runQueue(['a', 'b'], async () => { calls++; throw Object.assign(new Error('x'), { code: 'unauthorized' }); }, base({ concurrency: 1 }));
  assert.equal(r.fatal.code, 'unauthorized');
  assert.equal(calls, 1);
});
