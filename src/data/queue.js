// Bounded work queue with global backoff and a fatal stop.
// Errors are plain objects or Error instances carrying code / retryable / retryAfterMs.

export const FATAL_CODES = [
  'needs_reauth', 'server_not_connected', 'selection_required', 'not_granted',
  'capability_disabled', 'capability_removed', 'held_export', 'not_in_manifest',
  'blocked_by_policy', 'approval_required', 'user_changed', 'consent_required',
  'unauthorized',
];

const MAX_BACKOFF_MS = 30000;
const MAX_PAUSE_MS = 60000; // cap for any single pause, retryAfterMs included
const DEFAULT_CONCURRENCY = 4;
export const MAX_CONSECUTIVE_FAILURES = 25;
export const TOO_MANY_ERRORS = { code: 'too_many_errors', message: 'Quá nhiều lỗi liên tiếp' };
const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function runQueue(items, worker, opts = {}) {
  const {
    onProgress,
    signal,
    sleep = defaultSleep,
    random = Math.random,
  } = opts;
  const concurrency = Number.isInteger(opts.concurrency) && opts.concurrency >= 1
    ? opts.concurrency : DEFAULT_CONCURRENCY;

  const total = items.length;
  const results = new Map();
  const failed = [];
  let fatal = null;
  let aborted = false;
  let next = 0;
  let done = 0;
  let streak = 0;
  let failStreak = 0; // consecutive final failures (circuit breaker)
  let tripped = false;
  let gate = Promise.resolve(); // shared pause: workers await it before taking an item

  const stopped = () => fatal !== null || Boolean(signal?.aborted);

  // Resolves as soon as a fatal error or an abort happens, so parked workers
  // never wait out a pending backoff sleep.
  let signalStop;
  const stopSignal = new Promise((resolve) => { signalStop = resolve; });
  if (signal?.aborted) signalStop();
  else signal?.addEventListener('abort', signalStop, { once: true });

  // Wait for the shared pause. Re-check after each await: another worker may
  // have extended the gate while this one was parked on the old promise.
  const waitGate = async () => {
    let g;
    do {
      g = gate;
      await Promise.race([g, stopSignal]);
      if (stopped()) return;
    } while (g !== gate);
  };

  const pauseForBackoff = (err) => {
    // Jitter applies to the exponential part only; the server's retryAfterMs is a floor.
    const expo = Math.min(MAX_BACKOFF_MS, 1000 * 2 ** streak * (0.75 + 0.5 * random()));
    const delay = Math.min(MAX_PAUSE_MS, Math.max(Number(err?.retryAfterMs) || 0, expo));
    streak++;
    // A rejecting sleep must not reject the queue: treat it as elapsed.
    const slept = Promise.resolve().then(() => sleep(delay)).catch(() => {});
    gate = Promise.all([gate, slept]);
  };

  const settle = () => {
    done++;
    onProgress?.({ done, total, failed: failed.length });
  };

  const handleFatal = (err) => {
    if (fatal === null) fatal = err;
    signalStop();
  };

  async function runItem(item) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const value = await worker(item);
        results.set(item, value);
        streak = 0;
        failStreak = 0;
        return 'settled';
      } catch (err) {
        const code = err?.code;
        if (FATAL_CODES.includes(code)) {
          handleFatal(err);
          return 'settled';
        }
        if (err?.retryable === true && attempt === 0 && !stopped()) {
          pauseForBackoff(err);
          await waitGate();
          if (stopped()) return 'dropped'; // not retried, not counted as done
          continue;
        }
        failed.push({ item, code: code || 'upstream_error' });
        if (++failStreak >= MAX_CONSECUTIVE_FAILURES && fatal === null) {
          tripped = true;
          handleFatal({ ...TOO_MANY_ERRORS });
        }
        return 'settled';
      }
    }
  }

  async function loop() {
    for (;;) {
      await waitGate();
      if (stopped() || next >= total) return;
      const item = items[next++];
      if ((await runItem(item)) === 'settled') settle();
    }
  }

  const n = Math.max(1, Math.min(concurrency, total || 1));
  await Promise.all(Array.from({ length: n }, loop));
  signal?.removeEventListener('abort', signalStop);

  if (tripped) aborted = true;
  else if (signal?.aborted && fatal === null && done < total) aborted = true;
  return { results, failed, aborted, fatal };
}
