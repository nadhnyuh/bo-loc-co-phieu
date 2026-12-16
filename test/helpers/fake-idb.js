// Minimal in-memory IndexedDB double (key-value store) for the loader tests.
// opts.abortOnWrite: readwrite transactions abort at commit (like QuotaExceededError).
export function fakeIndexedDB(opts = {}) {
  const data = new Map();
  const stats = { transactions: 0, readwrite: 0, ops: 0 };
  const later = (fn) => setImmediate(fn);

  function transaction(mode) {
    stats.transactions++;
    if (mode === 'readwrite') stats.readwrite++;
    const tx = { oncomplete: null, onerror: null, onabort: null, error: null };
    let pending = 0;
    let finishing = false;
    const settle = () => {
      if (finishing || pending > 0) return;
      finishing = true;
      later(() => {
        if (pending > 0) { finishing = false; return settle(); }
        if (mode === 'readwrite' && opts.abortOnWrite) {
          tx.error = new Error('QuotaExceededError');
          tx.onabort?.();
        } else tx.oncomplete?.();
      });
    };
    const request = (work) => {
      stats.ops++;
      pending++;
      const req = { result: undefined, error: null, onsuccess: null, onerror: null };
      later(() => {
        req.result = work();
        pending--;
        req.onsuccess?.();
        settle();
      });
      return req;
    };
    const store = {
      get: (k) => request(() => (data.has(k) ? structuredClone(data.get(k)) : undefined)),
      put: (v, k) => request(() => { if (mode === 'readwrite' && !opts.abortOnWrite) data.set(k, structuredClone(v)); return k; }),
      delete: (k) => request(() => { if (mode === 'readwrite' && !opts.abortOnWrite) data.delete(k); }),
      getAllKeys: () => request(() => [...data.keys()]),
      openKeyCursor: () => store.openCursor(true),
      openCursor: (keysOnly = false) => {
        const keys = [...data.keys()];
        let i = 0;
        const req = { result: null, error: null, onsuccess: null, onerror: null };
        const step = () => {
          stats.ops++;
          pending++;
          later(() => {
            pending--;
            if (i < keys.length) {
              const key = keys[i++];
              req.result = {
                key,
                primaryKey: key,
                ...(keysOnly ? {} : { value: structuredClone(data.get(key)) }),
                ...(keysOnly ? {} : { delete: () => { if (!opts.abortOnWrite) data.delete(key); } }),
                continue: step,
              };
            } else req.result = null;
            req.onsuccess?.();
            settle();
          });
        };
        step();
        return req;
      },
    };
    tx.objectStore = () => store;
    settle();
    return tx;
  }

  const db = { transaction: (_s, mode = 'readonly') => transaction(mode) };
  const indexedDB = {
    open() {
      const req = { result: db, onsuccess: null, onerror: null, onupgradeneeded: null, onblocked: null };
      later(() => { req.onupgradeneeded?.(); req.onsuccess?.(); });
      return req;
    },
  };
  return { indexedDB, data, stats };
}
