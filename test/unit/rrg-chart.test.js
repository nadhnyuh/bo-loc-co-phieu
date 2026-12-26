import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { rrgChart, rrgDomain, BASE_W } from '../../src/ui/rrg-chart.js';

// ---- minimal DOM mock matching test/unit/charts.test.js ----
class N {
  constructor(tag = '') { this.tag = tag; this.kids = []; this.attrs = {}; this.on = {}; this.className = ''; }
  append(...k) { this.kids.push(...k); }
  replaceChildren(...k) { this.kids = [...k]; }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return this.attrs[k] ?? null; }
  addEventListener(k, f) { this.on[k] = f; }
  get textContent() { return this.kids.map((k) => k.textContent).join(''); }
  set textContent(t) { this.kids = [new T(t)]; }
  all(f, out = []) { if (f(this)) out.push(this); for (const k of this.kids) if (k.all) k.all(f, out); return out; }
}
class T extends N { constructor(t) { super('#text'); this.t = String(t); } get textContent() { return this.t; } set textContent(t) { this.t = t; } }

before(() => {
  globalThis.Node = N;
  globalThis.document = {
    createElement: (t) => new N(t),
    createElementNS: (_, t) => new N(t),
    createTextNode: (t) => new T(t),
  };
});
after(() => { delete globalThis.Node; delete globalThis.document; });

const cls = (c) => (n) => ` ${n.attrs.class ?? n.className} `.includes(` ${c} `);
const svgOf = (el) => (el.tag === 'svg' ? el : el.all((n) => n.tag === 'svg')[0]);

function sound(el) {
  const svg = svgOf(el);
  assert.ok(svg, 'expected an <svg>');
  assert.equal(svg.attrs.role, 'img');
  assert.ok(svg.attrs['aria-label']);
  for (const n of el.all(() => true)) {
    for (const [k, v] of Object.entries(n.attrs)) {
      assert.doesNotMatch(v, /NaN|Infinity|undefined|null/, `${n.tag} ${k}=${v}`);
    }
    for (const k of ['fill', 'stroke']) {
      assert.ok([undefined, 'none', 'transparent'].includes(n.attrs[k]), `colours belong to CSS (${n.tag} ${k}=${n.attrs[k]})`);
    }
    assert.equal(n.attrs.style, undefined, 'no inline style');
  }
  assert.doesNotMatch(el.textContent, /NaN|undefined|Infinity/);
  return el;
}

const mkItem = (id, name, ratio, mom, phase, extra = {}) => ({
  id,
  name,
  phase,
  label: { lead: 'Dẫn sóng', improve: 'Tăng nhiệt', weaken: 'Hạ nhiệt', lag: 'Suy yếu' }[phase],
  ratio,
  mom,
  points: extra.points ?? [
    { date: '2026-01-01', ratio: ratio - 0.8, mom: mom - 0.6 },
    { date: '2026-01-02', ratio: ratio - 0.4, mom: mom - 0.3 },
    { date: '2026-01-03', ratio, mom },
  ],
  ...extra,
});

test('empty or invalid items return fallback paragraph', () => {
  for (const input of [[], null, undefined, [{ id: 'X', name: 'X', ratio: NaN, mom: 100 }]]) {
    const el = rrgChart(input);
    assert.equal(el.tag, 'p');
    assert.equal(el.className, 'foot');
    assert.equal(el.textContent, 'Chưa đủ dữ liệu để vẽ biểu đồ RRG.');
  }
});

test('rrgDomain always contains (100, 100), at least [98, 102], with 15% padding around all points', () => {
  const tight = rrgDomain([mkItem('A', 'A', 100.3, 99.8, 'weaken', { points: [{ date: '2026-01-01', ratio: 100.3, mom: 99.8 }] })]);
  assert.deepEqual(tight.x, [98, 102]);
  assert.deepEqual(tight.y, [98, 102]);

  const wide = rrgDomain([
    mkItem('A', 'A', 101, 101, 'lead', {
      points: [
        { date: '2026-01-01', ratio: 94, mom: 100 }, // 6 away from 100 -> 6 * 1.15 = 6.9
        { date: '2026-01-02', ratio: 101, mom: 104 }, // 4 away from 100 -> 4 * 1.15 = 4.6
      ],
    }),
  ]);
  assert.ok(wide.x[0] <= 100 - 6 * 1.15 + 1e-6 && wide.x[1] >= 100 + 6 * 1.15 - 1e-6);
  assert.ok(wide.y[0] <= 100 - 4 * 1.15 + 1e-6 && wide.y[1] >= 100 + 4 * 1.15 - 1e-6);
  // center (100, 100) is not squished to an edge
  assert.equal((wide.x[0] + wide.x[1]) / 2, 100);
  assert.equal((wide.y[0] + wide.y[1]) / 2, 100);
});

test('renders wrapper, 4 quadrants, center axes, and axis labels', () => {
  const items = [mkItem('8300', 'Ngân hàng', 101.5, 101.2, 'lead')];
  const el = sound(rrgChart(items, { label: 'Biểu đồ RRG các ngành' }));
  assert.equal(el.tag, 'div');
  assert.ok(cls('chart')(el) && cls('rrg-wrap')(el));
  assert.equal(svgOf(el).attrs.viewBox, `0 0 ${BASE_W} 300`);
  assert.match(svgOf(el).attrs['aria-label'], /Biểu đồ RRG các ngành/);

  for (const q of ['lead', 'improve', 'weaken', 'lag']) {
    const rects = el.all((n) => n.tag === 'rect' && cls('rrg-q')(n) && cls(q)(n));
    assert.equal(rects.length, 1, `quadrant rect ${q}`);
  }
  for (const txt of ['Dẫn sóng', 'Tăng nhiệt', 'Hạ nhiệt', 'Suy yếu', 'RS-Ratio', 'RS-Momentum']) {
    assert.ok(el.textContent.includes(txt), `missing label ${txt}`);
  }
  const axes = el.all((n) => n.tag === 'line' && cls('rrg-axis')(n));
  assert.equal(axes.length, 2);
});

test('single mode renders primary trail + secondary dashed trail and labels inside bounds', () => {
  const items = [
    mkItem('FPT', 'FPT', 103.5, 102.0, 'lead'),
    mkItem('9500', 'Công nghệ', 101.2, 99.4, 'weaken', { secondary: true }),
  ];
  const el = sound(rrgChart(items, { single: true, label: 'RRG FPT' }));

  const trails = el.all((n) => n.tag === 'path' && cls('rrg-trail')(n));
  assert.equal(trails.length, 2);
  const secTrail = trails.find(cls('secondary'));
  assert.ok(secTrail, 'secondary trail class');
  assert.ok(secTrail.attrs['stroke-dasharray'], 'secondary trail is dashed');

  const dots = el.all((n) => n.tag === 'circle' && cls('rrg-dot')(n));
  assert.equal(dots.length, 2);
  assert.equal(dots.find((d) => !cls('secondary')(d)).attrs.r, '5.5');
  assert.equal(dots.find(cls('secondary')).attrs.r, '4.5');

  const pts = el.all((n) => n.tag === 'circle' && cls('rrg-pt')(n));
  assert.equal(pts.length, 4); // 2 earlier points per item

  const labels = el.all((n) => n.tag === 'text' && cls('rrg-lbl')(n));
  assert.equal(labels.length, 2);
  for (const l of labels) {
    const x = Number(l.attrs.x);
    const y = Number(l.attrs.y);
    assert.ok(x >= 0 && x <= BASE_W, `label x=${x} in bounds`);
    assert.ok(y >= 10 && y <= 295, `label y=${y} in bounds`);
  }
});

test('multi-sector mode: unselected caps labels at 4 farthest without overlap', () => {
  const sectors = [
    mkItem('1', 'Ngân hàng', 104.0, 103.5, 'lead'),
    mkItem('2', 'Bất động sản', 95.5, 96.0, 'lag'),
    mkItem('3', 'Chứng khoán', 103.8, 96.2, 'weaken'),
    mkItem('4', 'Thép', 96.0, 103.6, 'improve'),
    mkItem('5', 'Bán lẻ', 101.2, 101.1, 'lead'),
    mkItem('6', 'Dầu khí', 99.1, 99.2, 'lag'),
    mkItem('7', 'Hóa chất', 100.5, 100.4, 'lead'),
  ];
  const el = sound(rrgChart(sectors));
  assert.equal(el.all(cls('rrg-dot')).length, 7);
  assert.equal(el.all(cls('rrg-trail')).length, 0, 'no trail when nothing selected');
  const labels = el.all(cls('rrg-lbl'));
  assert.equal(labels.length, 4);
  const shown = labels.map((l) => l.textContent);
  for (const name of ['Ngân hàng', 'Bất động sản', 'Chứng khoán', 'Thép']) {
    assert.ok(shown.includes(name), `expected farthest sector ${name} in ${shown}`);
  }

  // Clustered points at the exact same spot should avoid overlapping labels
  const clustered = [
    mkItem('a', 'Ngành A', 104.0, 104.0, 'lead'),
    mkItem('b', 'Ngành B', 104.01, 104.01, 'lead'),
    mkItem('c', 'Ngành C', 104.02, 104.02, 'lead'),
    mkItem('d', 'Ngành D', 96.0, 96.0, 'lag'),
  ];
  const el2 = sound(rrgChart(clustered));
  const labels2 = el2.all(cls('rrg-lbl')).map((l) => l.textContent);
  assert.equal(labels2.length, 2, `clustered overlap should skip colliding labels: ${labels2}`);
  assert.ok(labels2.includes('Ngành D'));
});

test('multi-sector mode: selectedId dims others, shows trail and label for selected only', () => {
  const sectors = [
    mkItem('1', 'Ngân hàng', 103.5, 102.5, 'lead'),
    mkItem('2', 'Bất động sản', 97.0, 97.5, 'lag'),
    mkItem('3', 'Chứng khoán', 101.0, 99.0, 'weaken'),
  ];
  const el = sound(rrgChart(sectors, { selectedId: '1' }));
  const dots = el.all(cls('rrg-dot'));
  assert.equal(dots.filter(cls('dim')).length, 2);
  assert.equal(dots.filter(cls('active')).length, 1);

  const trails = el.all(cls('rrg-trail'));
  assert.equal(trails.length, 1);
  assert.ok(cls('lead')(trails[0]));

  const labels = el.all(cls('rrg-lbl'));
  assert.equal(labels.length, 1);
  assert.equal(labels[0].textContent, 'Ngân hàng');
  // Near right edge (103.5 is the rightmost point), label should anchor 'end' to avoid clipping
  assert.equal(labels[0].attrs['text-anchor'], 'end');
});

test('multi-sector mode: hit targets fire onSelect on click, Enter, and Space', () => {
  const picked = [];
  const sectors = [
    mkItem('8300', 'Ngân hàng', 101.5, 101.0, 'lead'),
    mkItem('8600', 'Bất động sản', 98.5, 98.8, 'lag'),
  ];
  const el = sound(rrgChart(sectors, { onSelect: (id) => picked.push(id) }));
  const hits = el.all((n) => n.tag === 'circle' && cls('rrg-hit')(n));
  assert.equal(hits.length, 2);
  const bank = hits.find((h) => h.attrs['data-id'] === '8300');
  assert.equal(bank.attrs.r, '13');
  assert.equal(bank.attrs.tabindex, '0');
  assert.equal(bank.attrs.role, 'button');
  assert.match(bank.attrs['aria-label'], /Ngân hàng/);

  bank.on.click();
  let prevented = 0;
  bank.on.keydown({ key: 'Enter', preventDefault() { prevented++; } });
  bank.on.keydown({ key: ' ', preventDefault() { prevented++; } });
  bank.on.keydown({ key: 'Escape', preventDefault() { prevented++; } });
  assert.deepEqual(picked, ['8300', '8300', '8300']);
  assert.equal(prevented, 2);
});

test('text labels are safe text nodes, never markup', () => {
  const el = sound(rrgChart([mkItem('x', '<b>Ngành</b>', 101, 101, 'lead')], { single: true }));
  assert.equal(el.all((n) => n.tag === 'b').length, 0);
  assert.ok(el.textContent.includes('<b>Ngành</b>'));
});

test('redraws on ResizeObserver width change and handles odd points safely', () => {
  let cb = null;
  globalThis.ResizeObserver = class { constructor(f) { cb = f; } observe() {} };
  try {
    const items = [
      mkItem('A', 'A', 101, 101, 'lead', {
        points: [
          { date: '2026-01-01', ratio: NaN, mom: 100 },
          { date: '2026-01-02', ratio: 101, mom: 101 },
        ],
      }),
      mkItem('B', 'B', 99, 99, 'lag', { points: [] }),
    ];
    const el = sound(rrgChart(items));
    assert.equal(svgOf(el).attrs.viewBox, '0 0 360 300');
    cb([{ contentRect: { width: 640.4 } }]);
    assert.equal(svgOf(el).attrs.viewBox, '0 0 640 300');
    cb([{ contentRect: { width: 0 } }]);
    assert.equal(svgOf(el).attrs.viewBox, '0 0 640 300');
    sound(el);
  } finally {
    delete globalThis.ResizeObserver;
  }
});
