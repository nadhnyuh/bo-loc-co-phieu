import test from 'node:test';
import assert from 'node:assert/strict';
import { watchRows, parsePrice, parseTicker, WATCH_SORTS } from '../../src/dash/watch.js';

const w = (t, o = {}) => ({ t, note: '', above: null, below: null, addedAt: 1, ...o });
const quotes = new Map([
  ['AAA', { t: 'AAA', price: 10000, chgPct: 1, c20: -5, rsi: 40 }],
  ['BBB', { t: 'BBB', price: 20000, chgPct: -2, c20: 8, rsi: null }],
  ['CCC', { t: 'CCC', price: 30000, chgPct: 3, c20: null, rsi: 70 }],
]);
const order = (rows) => rows.map((r) => r.t).join();

test('sorts: ticker, numbers descending, nulls and missing last', () => {
  const list = [w('CCC'), w('ZZZ'), w('AAA'), w('BBB')];
  assert.equal(order(watchRows(list, quotes)), 'AAA,BBB,CCC,ZZZ');
  assert.equal(order(watchRows(list, quotes, { sort: 'chgPct' })), 'CCC,AAA,BBB,ZZZ');
  assert.equal(order(watchRows(list, quotes, { sort: 'c20' })), 'BBB,AAA,CCC,ZZZ');
  assert.equal(order(watchRows(list, quotes, { sort: 'rsi' })), 'CCC,AAA,BBB,ZZZ');
  assert.equal(order(list), 'CCC,ZZZ,AAA,BBB'); // input untouched
});

test('alerts: equal price hits, null never hits, hit rows first', () => {
  const rows = watchRows([w('AAA'), w('BBB', { above: 25000, below: 20000 }), w('CCC', { above: 30000 })], quotes, { sort: 'chgPct' });
  assert.equal(order(rows), 'CCC,BBB,AAA');
  assert.deepEqual(rows.map((r) => [r.hitAbove, r.hitBelow]), [[true, false], [false, true], [false, false]]);
});

test('missing quote: flagged, no hits', () => {
  const [r] = watchRows([w('ZZZ', { above: 1, below: 1e9, note: 'n' })], quotes);
  assert.deepEqual([r.missing, r.hitAbove, r.hitBelow, r.price, r.note], [true, false, false, null, 'n']);
});

test('price typing', () => {
  assert.equal(parsePrice('48.350'), 48350);
  assert.equal(parsePrice(' 48350 '), 48350);
  assert.equal(parsePrice('1.250.000'), 1250000);
  assert.equal(parsePrice(''), null);
  for (const bad of ['48,350', '48.35', '48,5', '-5', '0', 'abc', '1e5', '9'.repeat(400)]) assert.ok(Number.isNaN(parsePrice(bad)), bad);
});

test('ticker typing', () => {
  assert.equal(parseTicker(' fpt '), 'FPT');
  for (const bad of ['', 'A', '__proto__', 'CONSTRUCTOR', 'FP T']) assert.equal(parseTicker(bad), null, bad);
});

test('flip turns the order round; missing numbers stay last and alerts stay first', () => {
  const list = [w('CCC'), w('ZZZ'), w('AAA'), w('BBB')];
  assert.equal(order(watchRows(list, quotes, { flip: true })), 'ZZZ,CCC,BBB,AAA');
  assert.equal(order(watchRows(list, quotes, { sort: 'chgPct', flip: true })), 'BBB,AAA,CCC,ZZZ');
  assert.equal(order(watchRows(list, quotes, { sort: 'c20', flip: true })), 'AAA,BBB,CCC,ZZZ');
  assert.equal(order(watchRows([w('AAA'), w('CCC', { above: 1 })], quotes, { sort: 'chgPct', flip: true })), 'CCC,AAA');
});

test('near: closest level not reached yet, in % of the price', () => {
  const near = (o, t = 'AAA') => watchRows([w(t, o)], quotes)[0].near; // AAA trades at 10000
  assert.deepEqual(near({ above: 11000 }), { side: 'above', level: 11000, pct: 10 });
  assert.deepEqual(near({ below: 9500 }), { side: 'below', level: 9500, pct: 5 });
  assert.equal(near({ above: 11000, below: 9500 }).side, 'below');
  assert.equal(near({ above: 10200, below: 9500 }).side, 'above');
  assert.equal(near({}), null);
  assert.equal(near({ above: 1, below: 1 }, 'ZZZ'), null); // no quote
  assert.equal(watchRows([w('AAA', { above: 11000 })], new Map([['AAA', { t: 'AAA', price: null }]]))[0].near, null);
  for (const hit of [{ above: 10000 }, { below: 10000 }, { above: 9000, below: 8000 }, { above: 12000, below: 10500 }]) assert.equal(near(hit), null, JSON.stringify(hit));
});

test('near sort: smallest distance first, flip reverses, rows without it last, alerts still first', () => {
  const list = [w('AAA', { above: 12000 }), w('BBB', { below: 19800 }), w('CCC'), w('ZZZ', { above: 5 })]; // 20%, 1%
  assert.equal(order(watchRows(list, quotes, { sort: 'near' })), 'BBB,AAA,CCC,ZZZ');
  assert.equal(order(watchRows(list, quotes, { sort: 'near', flip: true })), 'AAA,BBB,CCC,ZZZ');
  const hit = [w('AAA', { above: 12000 }), w('CCC', { above: 30000 })];
  assert.equal(order(watchRows(hit, quotes, { sort: 'near' })), 'CCC,AAA');
  assert.equal(order(watchRows(hit, quotes, { sort: 'near', flip: true })), 'CCC,AAA');
});

test('freshWatchSets: danh dau ma moi lot bo loc mau so voi phien truoc trong nhat ky', async () => {
  const { freshWatchSets } = await import('../../src/ui/dash-watch.js');
  const { essence } = await import('../../src/dash/journal.js');
  const setA = { name: 'Bộ A', base: { exchanges: ['HOSE'], minValueBn: 1, industries: [] }, conditions: [{ id: 1, type: 'above', unit: 'D', on: true, ma: 20 }] };
  const setB = { name: 'Bộ B', base: { exchanges: ['HOSE'], minValueBn: 5, industries: [] }, conditions: [{ id: 2, type: 'above', unit: 'D', on: true, ma: 50 }] };
  const journal = {
    v: 1,
    sets: { ka: { name: 'Bộ A', ...essence(setA) }, kb: { name: 'Bộ B', ...essence(setB) } },
    days: [{
      s: '2026-12-23',
      px: { AAA: 10000, BBB: 20000 }, // CCC khong co trong px
      hits: { ka: { t: 'BBB' }, kb: { t: '' } },
    }],
  };
  const passingNames = new Map([
    ['AAA', ['Bộ A']], // moi lot Bộ A
    ['BBB', ['Bộ A', 'Bộ B']], // cu o Bộ A, moi lot Bộ B
    ['CCC', ['Bộ A']], // khong co trong prev.px -> khong biet, khong gan nhan
  ]);
  const fresh = freshWatchSets(journal, [setA, setB], '2026-12-24', passingNames);
  assert.deepEqual(fresh.get('AAA'), ['Bộ A']);
  assert.deepEqual(fresh.get('BBB'), ['Bộ B']);
  assert.equal(fresh.has('CCC'), false);
  // Khong co nhat ky -> rong
  assert.equal(freshWatchSets(null, [setA], '2026-12-24', passingNames).size, 0);
});

test('watchRows includes MA and historical high/low fields from pricePosition', () => {
  const daily = Array.from({ length: 200 }, (_, i) => 100 + i * 0.5); // ends at 199.5
  const weekly = Array.from({ length: 200 }, () => 100);
  const stockWithHistory = {
    t: 'AAA',
    d: { close: daily, high: daily.map((v) => v + 1), low: daily.map((v) => v - 1) },
    w: { close: weekly, high: weekly.map((v) => v + 10), low: weekly.map((v) => v - 10) },
    m: { close: [150, 250], high: [250, 250], low: [50, 80] },
  };
  const stockNoHistory = {
    t: 'BBB',
    d: { close: [100, 120], high: [130, 125], low: [80, 110] },
  };
  const dataset = { stocks: [stockWithHistory, stockNoHistory] };
  const qs = new Map([
    ['AAA', { t: 'AAA', price: 199.5, chgPct: 0.25, c20: 5, rsi: 60 }],
    ['BBB', { t: 'BBB', price: 120, chgPct: 20, c20: null, rsi: null }],
  ]);

  const rows = watchRows([w('AAA'), w('BBB'), w('ZZZ')], qs, { dataset });
  const a = rows.find((r) => r.t === 'AAA');
  const b = rows.find((r) => r.t === 'BBB');
  const z = rows.find((r) => r.t === 'ZZZ');

  assert.equal(a.hasHistory, true);
  assert.ok(Number.isFinite(a.ma20Pct));
  assert.ok(Number.isFinite(a.ma50Pct));
  assert.ok(Number.isFinite(a.ma200Pct));
  assert.equal(a.ma200wPct, 99.5); // (199.5 - 100) / 100 * 100
  assert.equal(a.fromHighPct, ((199.5 - 250) / 250) * 100);
  assert.equal(a.fromLowPct, ((199.5 - 50) / 50) * 100);

  assert.equal(b.hasHistory, false);
  assert.equal(b.ma20Pct, null);
  assert.equal(b.ma50Pct, null);
  assert.equal(b.ma200Pct, null);
  assert.equal(b.ma200wPct, null);
  assert.equal(b.fromHighPct, ((120 - 130) / 130) * 100);
  assert.equal(b.fromLowPct, ((120 - 80) / 80) * 100);

  assert.deepEqual(
    [z.ma20Pct, z.ma50Pct, z.ma200Pct, z.ma200wPct, z.fromHighPct, z.fromLowPct, z.hasHistory],
    [null, null, null, null, null, null, false],
  );
  // Without dataset, fields are still present and fall back to quote values
  const [fallback] = watchRows([w('AAA')], new Map([['AAA', { t: 'AAA', price: 100, ma20Pct: 1.5, ma50Pct: -2.5 }]]));
  assert.deepEqual(
    [fallback.ma20Pct, fallback.ma50Pct, fallback.ma200Pct, fallback.ma200wPct, fallback.fromHighPct, fallback.fromLowPct, fallback.hasHistory],
    [1.5, -2.5, null, null, null, null, false],
  );
});

test('custom sort: WATCH_SORTS co custom, giu dung thu tu watch va khong day ma cham muc len dau', () => {
  assert.deepEqual(WATCH_SORTS.find(([k]) => k === 'custom'), ['custom', 'Tự xếp']);
  const list = [
    w('ZZZ'),
    w('AAA'),
    w('CCC', { above: 30000 }), // hitAbove = true
    w('BBB', { below: 20000 }), // hitBelow = true
  ];
  assert.equal(order(watchRows(list, quotes, { sort: 'custom' })), 'ZZZ,AAA,CCC,BBB');
  assert.equal(order(watchRows(list, quotes, { sort: 'custom', flip: true })), 'ZZZ,AAA,CCC,BBB');
  // Other sorts still push hit rows first
  assert.equal(order(watchRows(list, quotes, { sort: 't' })), 'BBB,CCC,AAA,ZZZ');
});

test('keo tha theo doi: bam giu 150ms, rung nhe 10ms, translate3d muot, class above/below va huy khi di chuyen som', async () => {
  const { mount } = await import('../../src/ui/dash-watch.js');
  const timers = [];
  const origSetTimeout = globalThis.setTimeout;
  const origClearTimeout = globalThis.clearTimeout;
  const origDoc = globalThis.document;
  const origNode = globalThis.Node;
  const origNav = globalThis.navigator;
  const vibrated = [];

  class N {
    constructor(tag) {
      this.tag = tag;
      this.children = [];
      this.attrs = {};
      this.className = '';
      this.style = {};
      this.on = {};
      this.parentNode = null;
      this.value = '';
      this.scrollLeft = 0;
      const sync = (arr) => { this.className = arr.join(' '); };
      const list = () => this.className.split(/\s+/).filter(Boolean);
      this.classList = {
        add: (...cs) => { const s = new Set(list()); for (const c of cs) s.add(c); sync([...s]); },
        remove: (...cs) => { const s = new Set(list()); for (const c of cs) s.delete(c); sync([...s]); },
        contains: (c) => list().includes(c),
      };
    }
    setAttribute(k, v) { this.attrs[k] = String(v); }
    getAttribute(k) { return this.attrs[k] ?? null; }
    removeAttribute(k) { delete this.attrs[k]; }
    addEventListener(k, f) { (this.on[k] ??= []).push(f); }
    removeEventListener(k, f) { if (this.on[k]) this.on[k] = this.on[k].filter((x) => x !== f); }
    append(...kids) { for (const k of kids) { if (k) { k.parentNode = this; this.children.push(k); } } }
    replaceChildren(...kids) { this.children = []; this.append(...kids); }
    closest(sel) {
      for (let n = this; n; n = n.parentNode) {
        if (sel.split(',').some((part) => {
          const t = part.trim();
          if (t.startsWith('.')) return n.classList?.contains(t.slice(1));
          return n.tag === t;
        })) return n;
      }
      return null;
    }
    contains(n) { return allNodes(this).includes(n); }
    querySelectorAll(sel) {
      const groups = sel.split(',').map((g) => g.trim().split('.').filter(Boolean));
      return allNodes(this).filter((n) => groups.some((classes) => classes.every((c) => n.classList.contains(c))));
    }
    querySelector(sel) { return this.querySelectorAll(sel)[0] ?? null; }
    setPointerCapture() {}
    fire(k, e = {}) {
      const ev = { type: k, preventDefault() {}, target: this, pointerType: 'touch', pointerId: 1, clientX: 10, clientY: 10, ...e };
      for (const f of this.on[k] ?? []) f(ev);
    }
  }
  class T extends N { constructor(t) { super('#text'); this.text = t; } }
  const allNodes = (n) => [n, ...n.children.flatMap(allNodes)];

  let hitTarget = null;
  globalThis.Node = N;
  globalThis.document = {
    activeElement: null,
    createElement: (tag) => new N(tag),
    createElementNS: (_ns, tag) => new N(tag),
    createTextNode: (t) => new T(t),
    addEventListener() {},
    removeEventListener() {},
    elementFromPoint: () => hitTarget,
  };
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { vibrate: (ms) => vibrated.push(ms) },
  });
  globalThis.setTimeout = (fn, ms) => { const t = { fn, ms, cleared: false }; timers.push(t); return t; };
  globalThis.clearTimeout = (t) => { if (t) t.cleared = true; };

  try {
    const el = new N('div');
    const state = { data: { v: 1, watch: [w('AAA'), w('BBB'), w('CCC')], positions: [], trades: [], settings: { feePct: 0.5 } } };
    const ds = { session: { date: '2026-12-24' }, stocks: [{ t: 'AAA' }, { t: 'BBB' }, { t: 'CCC' }] };
    const ctx = {
      dataset: () => ds,
      quotes: () => quotes,
      personal: () => state.data,
      passing: () => ({ names: new Map(), skipped: [] }),
      savePersonal: (d) => { state.data = d; return true; },
      toggleWatch: () => true,
      storageNote: () => new N('p'),
      openTicker() {},
    };
    const tab = mount(el, ctx);
    tab.render();

    const items = el.querySelectorAll('.watch-item');
    assert.equal(items.length, 3);
    const [itemA, itemB, itemC] = items;

    // 1. Di chuyển > 8px trước 150ms -> huỷ hẹn giờ bấm giữ (giữ cuộn dọc & vuốt ngang)
    itemA.fire('pointerdown', { pointerId: 1, clientX: 10, clientY: 10 });
    assert.equal(timers[0].ms, 150);
    itemA.fire('pointermove', { pointerId: 1, clientX: 25, clientY: 10 });
    assert.equal(timers[0].cleared, true);
    timers[0].fn();
    assert.equal(itemA.classList.contains('dragging'), false);

    // 2. Bấm giữ đủ 150ms -> kích hoạt dragging, willChange, rung 10ms
    timers.length = 0;
    itemA.fire('pointerdown', { pointerId: 2, clientX: 10, clientY: 10 });
    assert.equal(timers[0].ms, 150);
    timers[0].fn();
    assert.equal(itemA.classList.contains('dragging'), true);
    assert.equal(itemA.style.willChange, 'transform');
    assert.deepEqual(vibrated, [10]);

    // 3. Kéo xuống qua BBB -> translate3d theo dy + class drag-over-below
    hitTarget = itemB;
    itemA.fire('pointermove', { pointerId: 2, clientX: 10, clientY: 54 });
    assert.equal(itemA.style.transform, 'translate3d(0, 44px, 0)');
    assert.equal(itemB.classList.contains('drag-over-below'), true);
    assert.equal(itemB.classList.contains('drag-over-above'), false);

    // 4. Thả tay -> reset transform/willChange/class và đổi thứ tự
    itemA.fire('pointerup', { pointerId: 2, clientX: 10, clientY: 54 });
    assert.equal(itemA.classList.contains('dragging'), false);
    assert.equal(itemA.style.transform, '');
    assert.equal(itemA.style.willChange, '');
    assert.equal(itemB.classList.contains('drag-over-below'), false);
    assert.deepEqual(state.data.watch.map((x) => x.t), ['BBB', 'AAA', 'CCC']);

    // 5. Kéo lên từ CCC qua AAA -> class drag-over-above
    timers.length = 0;
    itemC.fire('pointerdown', { pointerId: 3, clientX: 10, clientY: 100 });
    timers[0].fn();
    hitTarget = itemA;
    itemC.fire('pointermove', { pointerId: 3, clientX: 10, clientY: 20 });
    assert.equal(itemC.style.transform, 'translate3d(0, -80px, 0)');
    assert.equal(itemA.classList.contains('drag-over-above'), true);
    assert.equal(itemA.classList.contains('drag-over-below'), false);
    itemC.fire('pointercancel', { pointerId: 3 });
    assert.equal(itemC.style.transform, '');
    assert.equal(itemC.style.willChange, '');
    assert.equal(itemA.classList.contains('drag-over-above'), false);
  } finally {
    globalThis.setTimeout = origSetTimeout;
    globalThis.clearTimeout = origClearTimeout;
    globalThis.document = origDoc;
    globalThis.Node = origNode;
    if (origNav === undefined) delete globalThis.navigator;
    else Object.defineProperty(globalThis, 'navigator', { configurable: true, value: origNav });
  }
});

function createFakeDom() {
  const origDoc = globalThis.document;
  const origNode = globalThis.Node;
  class N {
    constructor(tag) {
      this.tag = tag;
      this.children = [];
      this.attrs = {};
      this.className = '';
      this.style = {};
      this.on = {};
      this.parentNode = null;
      this.value = '';
      this.scrollLeft = 0;
      const sync = (arr) => { this.className = arr.join(' '); };
      const list = () => this.className.split(/\s+/).filter(Boolean);
      this.classList = {
        add: (...cs) => { const s = new Set(list()); for (const c of cs) s.add(c); sync([...s]); },
        remove: (...cs) => { const s = new Set(list()); for (const c of cs) s.delete(c); sync([...s]); },
        contains: (c) => list().includes(c),
      };
    }
    setAttribute(k, v) { this.attrs[k] = String(v); }
    getAttribute(k) { return this.attrs[k] ?? null; }
    removeAttribute(k) { delete this.attrs[k]; }
    addEventListener(k, f) { (this.on[k] ??= []).push(f); }
    removeEventListener(k, f) { if (this.on[k]) this.on[k] = this.on[k].filter((x) => x !== f); }
    append(...kids) { for (const k of kids) { if (k) { k.parentNode = this; this.children.push(k); } } }
    replaceChildren(...kids) { this.children = []; this.append(...kids); }
    remove() { if (this.parentNode) this.parentNode.children = this.parentNode.children.filter((c) => c !== this); }
    closest(sel) {
      for (let n = this; n; n = n.parentNode) {
        if (sel.split(',').some((part) => {
          const t = part.trim();
          if (t.startsWith('.')) return n.classList?.contains(t.slice(1));
          return n.tag === t;
        })) return n;
      }
      return null;
    }
    contains(n) { return allNodes(this).includes(n); }
    querySelectorAll(sel) {
      const groups = sel.split(',').map((g) => g.trim().split('.').filter(Boolean));
      return allNodes(this).filter((n) => groups.some((classes) => classes.every((c) => n.classList.contains(c))));
    }
    querySelector(sel) { return this.querySelectorAll(sel)[0] ?? null; }
    textContentOf() { return this.text ?? this.children.map((c) => c.textContentOf?.() ?? '').join(''); }
    fire(k, e = {}) {
      const ev = { type: k, preventDefault() {}, target: this, ...e };
      for (const f of this.on[k] ?? []) f(ev);
    }
  }
  class T extends N { constructor(t) { super('#text'); this.text = t; } }
  const allNodes = (n) => [n, ...n.children.flatMap(allNodes)];
  globalThis.Node = N;
  globalThis.document = {
    activeElement: null,
    createElement: (tag) => new N(tag),
    createElementNS: (_ns, tag) => new N(tag),
    createTextNode: (t) => new T(t),
    addEventListener() {},
    removeEventListener() {},
  };
  return {
    N,
    allNodes,
    restore() {
      globalThis.document = origDoc;
      globalThis.Node = origNode;
    },
  };
}

test('watchRows attaches riskFlags and pe/pb/roe from dataset stock', () => {
  const dataset = {
    stocks: [
      { t: 'AAA', f: { indId: '1000', pe: 12.4, pb: 1.85, roe: 18.2, cfo: -50, newCap: 15 } },
      { t: 'BBB', f: { indId: '8300', pe: 8.1, pb: 1.2, roe: 16.5, npl: 3.5, coverage: 55 } },
      { t: 'CCC' },
    ],
  };
  const rows = watchRows([w('AAA'), w('BBB'), w('CCC'), w('ZZZ')], quotes, { dataset });
  const byT = Object.fromEntries(rows.map((r) => [r.t, r]));

  assert.deepEqual(byT.AAA.flags.map((x) => x.id), ['cash', 'capital']);
  assert.deepEqual([byT.AAA.pe, byT.AAA.pb, byT.AAA.roe], [12.4, 1.85, 18.2]);

  assert.deepEqual(byT.BBB.flags.map((x) => x.id), ['npl', 'coverage']);
  assert.deepEqual([byT.BBB.pe, byT.BBB.pb, byT.BBB.roe], [8.1, 1.2, 16.5]);

  assert.deepEqual(byT.CCC.flags, []);
  assert.deepEqual([byT.CCC.pe, byT.CCC.pb, byT.CCC.roe], [null, null, null]);

  assert.deepEqual(byT.ZZZ.flags, []);
  assert.deepEqual([byT.ZZZ.pe, byT.ZZZ.pb, byT.ZZZ.roe], [null, null, null]);

  const [noDs] = watchRows([w('AAA')], quotes);
  assert.deepEqual(noDs.flags, []);
  assert.deepEqual([noDs.pe, noDs.pb, noDs.roe], [null, null, null]);
});

test('dash-watch details show risk flag chips and P/E, P/B, ROE % KPIs', async () => {
  const { mount } = await import('../../src/ui/dash-watch.js');
  const dom = createFakeDom();
  try {
    const el = new dom.N('div');
    const ds = {
      session: { date: '2026-12-24' },
      stocks: [
        { t: 'AAA', f: { indId: '1000', pe: 12.4, pb: 1.85, roe: 18.2, cfo: -50, newCap: 15 } },
        { t: 'BBB', f: { indId: '8300', pe: 8.1, pb: 1.2, roe: 16.5 } },
      ],
    };
    const state = { data: { v: 1, watch: [w('AAA'), w('BBB')], positions: [], trades: [], settings: { feePct: 0.5 } } };
    const ctx = {
      dataset: () => ds,
      quotes: () => quotes,
      personal: () => state.data,
      passing: () => ({ names: new Map(), skipped: [] }),
      savePersonal: (d) => { state.data = d; return true; },
      toggleWatch: () => true,
      storageNote: () => new dom.N('p'),
      openTicker() {},
    };
    const tab = mount(el, ctx);
    tab.render();

    const rowA = dom.allNodes(el).find((n) => n.getAttribute('data-key') === 'row:AAA');
    rowA.fire('click');
    const itemA = el.querySelectorAll('.watch-item').find((n) => n.getAttribute('data-ticker') === 'AAA');
    const flagBoxA = itemA.querySelector('.watch-flags');
    assert.ok(flagBoxA, 'should render .watch-flags when flags exist');
    const flagChipsA = flagBoxA.querySelectorAll('.chip');
    assert.equal(flagChipsA.length, 2);
    assert.equal(flagChipsA[0].classList.contains('bad'), true);
    assert.equal(flagChipsA[1].classList.contains('warn'), true);

    const kpiTextA = itemA.querySelector('.kpis').textContentOf();
    assert.match(kpiTextA, /P\/E/);
    assert.match(kpiTextA, /12,4/);
    assert.match(kpiTextA, /P\/B/);
    assert.match(kpiTextA, /1,85/);
    assert.match(kpiTextA, /ROE %/);
    assert.match(kpiTextA, /18,2/);

    // Row without flags should not render .watch-flags
    const rowB = dom.allNodes(el).find((n) => n.getAttribute('data-key') === 'row:BBB');
    rowB.fire('click');
    const itemB = el.querySelectorAll('.watch-item').find((n) => n.getAttribute('data-ticker') === 'BBB');
    assert.equal(itemB.querySelector('.watch-flags'), null);
  } finally {
    dom.restore();
  }
});

test('dash-watch quick filter bar filters all/hit/fresh with counts and empty reset', async () => {
  const { mount } = await import('../../src/ui/dash-watch.js');
  const { essence } = await import('../../src/dash/journal.js');
  const dom = createFakeDom();
  try {
    const el = new dom.N('div');
    const setA = { name: 'Bộ A', base: { exchanges: ['HOSE'], minValueBn: 1, industries: [] }, conditions: [{ id: 1, type: 'above', unit: 'D', on: true, ma: 20 }] };
    const journal = {
      v: 1,
      sets: { ka: { name: 'Bộ A', ...essence(setA) } },
      days: [{ s: '2026-12-23', px: { AAA: 10000, BBB: 20000, CCC: 30000 }, hits: { ka: { t: '' } } }],
    };
    const ds = { session: { date: '2026-12-24' }, stocks: [{ t: 'AAA' }, { t: 'BBB' }, { t: 'CCC' }] };
    const state = {
      data: {
        v: 1,
        watch: [w('AAA', { above: 10000 }), w('BBB'), w('CCC')], // AAA hit
        positions: [],
        trades: [],
        settings: { feePct: 0.5 },
      },
    };
    let passingMap = new Map([['BBB', ['Bộ A']]]); // BBB fresh
    const ctx = {
      dataset: () => ds,
      quotes: () => quotes,
      personal: () => state.data,
      journal: () => journal,
      presets: () => [setA],
      passing: () => ({ names: passingMap, skipped: [] }),
      savePersonal: (d) => { state.data = d; return true; },
      toggleWatch: () => true,
      storageNote: () => new dom.N('p'),
      openTicker() {},
    };
    const tab = mount(el, ctx);
    tab.render();

    const bar = el.querySelector('.seg.watch-filter');
    assert.ok(bar, 'should render .seg.watch-filter');
    const btn = (k) => dom.allNodes(bar).find((n) => n.getAttribute('data-key') === `filter:${k}`);
    assert.equal(btn('all').textContentOf(), 'Tất cả (3)');
    assert.equal(btn('hit').textContentOf(), 'Chạm mức (1)');
    assert.equal(btn('fresh').textContentOf(), 'Mới lọt (1)');

    // Filter hit
    btn('hit').fire('click');
    assert.deepEqual(el.querySelectorAll('.watch-item').map((n) => n.getAttribute('data-ticker')), ['AAA']);

    // Filter fresh
    el.querySelector('.seg.watch-filter').children.find((n) => n.getAttribute('data-key') === 'filter:fresh').fire('click');
    assert.deepEqual(el.querySelectorAll('.watch-item').map((n) => n.getAttribute('data-ticker')), ['BBB']);

    // Make fresh empty -> show empty message + "Xem tất cả" button
    passingMap = new Map();
    tab.render();
    assert.equal(el.querySelectorAll('.watch-item').length, 0);
    const resetBtn = dom.allNodes(el).find((n) => n.getAttribute('data-key') === 'filter-reset');
    assert.ok(resetBtn, 'should render reset button when filtered list is empty');
    assert.equal(resetBtn.textContentOf(), 'Xem tất cả');
    resetBtn.fire('click');
    assert.equal(el.querySelectorAll('.watch-item').length, 3);
  } finally {
    dom.restore();
  }
});

test('dash-watch details places "Mở trang phân tích" after .watch-flags and before .kpis while keeping form and unwatch', async () => {
  const { mount } = await import('../../src/ui/dash-watch.js');
  const dom = createFakeDom();
  try {
    const el = new dom.N('div');
    const ds = {
      session: { date: '2026-12-24' },
      stocks: [
        { t: 'AAA', f: { indId: '1000', pe: 12.4, pb: 1.85, roe: 18.2, cfo: -50, newCap: 15 } },
        { t: 'BBB', f: { indId: '8300', pe: 8.1, pb: 1.2, roe: 16.5 } },
      ],
    };
    const opened = [];
    const state = { data: { v: 1, watch: [w('AAA'), w('BBB'), w('ZZZ')], positions: [], trades: [], settings: { feePct: 0.5 } } };
    const ctx = {
      dataset: () => ds,
      quotes: () => quotes,
      personal: () => state.data,
      passing: () => ({ names: new Map(), skipped: [] }),
      savePersonal: (d) => { state.data = d; return true; },
      toggleWatch: () => true,
      storageNote: () => new dom.N('p'),
      openTicker: (t, opts) => opened.push({ t, opts }),
    };
    const tab = mount(el, ctx);
    tab.render();

    // 1. Ticker with risk flags: .watch-flags -> "Mở trang phân tích" -> .kpis -> .form -> "Bỏ theo dõi"
    dom.allNodes(el).find((n) => n.getAttribute('data-key') === 'row:AAA').fire('click');
    const moreA = el.querySelectorAll('.watch-item').find((n) => n.getAttribute('data-ticker') === 'AAA').querySelector('.watch-more');
    const nodesA = dom.allNodes(moreA);
    const flagsA = moreA.querySelector('.watch-flags');
    const goA = nodesA.find((n) => n.getAttribute('data-key') === 'go:AAA');
    const kpisA = moreA.querySelector('.kpis');
    const formA = moreA.querySelector('.form');
    const delA = nodesA.find((n) => n.getAttribute('data-key') === 'del:AAA');

    assert.ok(flagsA && goA && kpisA && formA && delA);
    assert.equal(goA.textContentOf(), 'Mở trang phân tích');
    assert.ok(nodesA.indexOf(flagsA) < nodesA.indexOf(goA), 'go button should appear after .watch-flags');
    assert.ok(nodesA.indexOf(goA) < nodesA.indexOf(kpisA), 'go button should appear before .kpis');
    assert.ok(nodesA.indexOf(kpisA) < nodesA.indexOf(formA), '.form should stay after .kpis');
    assert.ok(nodesA.indexOf(formA) < nodesA.indexOf(delA), 'unwatch button should stay after .form');

    goA.fire('click');
    assert.equal(opened.length, 1);
    assert.equal(opened[0].t, 'AAA');

    // 2. Ticker without risk flags: "Mở trang phân tích" still before .kpis
    dom.allNodes(el).find((n) => n.getAttribute('data-key') === 'row:BBB').fire('click');
    const moreB = el.querySelectorAll('.watch-item').find((n) => n.getAttribute('data-ticker') === 'BBB').querySelector('.watch-more');
    const nodesB = dom.allNodes(moreB);
    const goB = nodesB.find((n) => n.getAttribute('data-key') === 'go:BBB');
    const kpisB = moreB.querySelector('.kpis');
    assert.ok(goB && kpisB);
    assert.ok(nodesB.indexOf(goB) < nodesB.indexOf(kpisB), 'go button should appear before .kpis when no flags');

    // 3. Missing ticker: no go button and no .kpis, form and unwatch remain
    dom.allNodes(el).find((n) => n.getAttribute('data-key') === 'row:ZZZ').fire('click');
    const moreZ = el.querySelectorAll('.watch-item').find((n) => n.getAttribute('data-ticker') === 'ZZZ').querySelector('.watch-more');
    const nodesZ = dom.allNodes(moreZ);
    assert.equal(nodesZ.find((n) => n.getAttribute('data-key') === 'go:ZZZ'), undefined);
    assert.equal(moreZ.querySelector('.kpis'), null);
    assert.ok(moreZ.querySelector('.form'));
    assert.ok(nodesZ.find((n) => n.getAttribute('data-key') === 'del:ZZZ'));
  } finally {
    dom.restore();
  }
});

