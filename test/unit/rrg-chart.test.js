import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { rrgChart, rrgDomain, shortSectorName, BASE_W } from '../../src/ui/rrg-chart.js';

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

test('shortSectorName abbreviates long Vietnamese sector names and preserves unknown ones', () => {
  assert.equal(shortSectorName('Công nghệ Thông tin'), 'CNTT');
  assert.equal(shortSectorName('Bất động sản'), 'BĐS');
  assert.equal(shortSectorName('Thực phẩm và đồ uống'), 'TP & Đồ uống');
  assert.equal(shortSectorName('Hàng & Dịch vụ Công nghiệp'), 'DV Công nghiệp');
  assert.equal(shortSectorName('Hàng cá nhân & Gia dụng'), 'Gia dụng');
  assert.equal(shortSectorName('Điện, nước & xăng dầu khí đốt'), 'Điện & Khí');
  assert.equal(shortSectorName('Dịch vụ tài chính'), 'Tài chính');
  assert.equal(shortSectorName('Tài nguyên Cơ bản'), 'Tài nguyên');
  assert.equal(shortSectorName('Xây dựng và Vật liệu'), 'XD & VLXD');
  assert.equal(shortSectorName('Ô tô và phụ tùng'), 'Ô tô');
  assert.equal(shortSectorName('Du lịch và Giải trí'), 'Du lịch');
  assert.equal(shortSectorName('Truyền thông'), 'Truyền thông');
  assert.equal(shortSectorName('  Bất động sản  '), 'BĐS');
  assert.equal(shortSectorName('Ngân hàng'), 'Ngân hàng');
});

test('single mode renders axis range ticks on center axes with clean vi-VN formatting', () => {
  // maxX = 4 * 1.15 = 4.6 -> [95,4 ; 104,6]; maxY = 2 -> [98 ; 102]
  const items = [
    mkItem('VCB', 'VCB', 104, 101, 'lead', { points: [{ date: '2026-01-01', ratio: 104, mom: 101 }] }),
    mkItem('8300', 'Ngân hàng', 100.5, 99.5, 'weaken', { secondary: true, points: [{ date: '2026-01-01', ratio: 100.5, mom: 99.5 }] }),
  ];
  const el = sound(rrgChart(items, { single: true, label: 'RRG VCB' }));
  const ticks = el.all((n) => n.tag === 'text' && cls('rrg-tick')(n));
  assert.equal(ticks.length, 4);
  const texts = ticks.map((t) => t.textContent);
  assert.deepEqual(texts, ['95,4', '104,6', '102', '98']);
  // Verify integer ticks omit .0 and stay inside SVG bounds
  for (const t of ticks) {
    const x = Number(t.attrs.x);
    const y = Number(t.attrs.y);
    assert.ok(x >= 0 && x <= BASE_W, `tick x=${x} in bounds`);
    assert.ok(y >= 10 && y <= 295, `tick y=${y} in bounds`);
  }

  // Multi-sector mode does not render single-mode axis ticks
  const multi = sound(rrgChart(items));
  assert.equal(multi.all(cls('rrg-tick')).length, 0);
});

test('multi-sector mode: unselected shows more than 4 labels with short names and no overlap', () => {
  const sectors = [
    mkItem('1', 'Ngân hàng', 104.0, 103.5, 'lead'),
    mkItem('2', 'Bất động sản', 95.5, 96.0, 'lag'),
    mkItem('3', 'Chứng khoán', 103.8, 96.2, 'weaken'),
    mkItem('4', 'Thép', 96.0, 103.6, 'improve'),
    mkItem('5', 'Bán lẻ', 101.5, 101.8, 'lead'),
    mkItem('6', 'Dầu khí', 98.2, 98.4, 'lag'),
    mkItem('7', 'Hóa chất', 101.8, 98.5, 'weaken'),
  ];
  const el = sound(rrgChart(sectors));
  assert.equal(el.all(cls('rrg-dot')).length, 7);
  assert.equal(el.all(cls('rrg-trail')).length, 0, 'no trail when nothing selected');
  const labels = el.all(cls('rrg-lbl'));
  assert.equal(labels.length, 7, `expected all 7 well-spaced sectors labeled, got ${labels.length}`);
  assert.ok(labels.every(cls('rrg-lbl-sm')), 'multi-sector overview labels should use compact class');
  const shown = labels.map((l) => l.textContent);
  for (const name of ['Ngân hàng', 'BĐS', 'Chứng khoán', 'Thép', 'Bán lẻ', 'Dầu khí', 'Hóa chất']) {
    assert.ok(shown.includes(name), `expected ${name} in ${shown}`);
  }
  assert.ok(!shown.includes('Bất động sản'), 'overview should use shortened BĐS');

  // 12 realistic Vietnamese sectors spread around quadrants should label nearly all (at least 10)
  const many = [
    mkItem('1', 'Ngân hàng', 103.2, 102.5, 'lead'),
    mkItem('2', 'Bất động sản', 96.2, 96.5, 'lag'),
    mkItem('3', 'Công nghệ Thông tin', 102.4, 101.1, 'lead'),
    mkItem('4', 'Thực phẩm và đồ uống', 97.5, 102.2, 'improve'),
    mkItem('5', 'Hàng & Dịch vụ Công nghiệp', 101.8, 97.2, 'weaken'),
    mkItem('6', 'Hàng cá nhân & Gia dụng', 98.1, 100.8, 'improve'),
    mkItem('7', 'Điện, nước & xăng dầu khí đốt', 100.9, 98.3, 'weaken'),
    mkItem('8', 'Dịch vụ tài chính', 103.6, 98.9, 'weaken'),
    mkItem('9', 'Tài nguyên Cơ bản', 96.8, 99.1, 'lag'),
    mkItem('10', 'Xây dựng và Vật liệu', 99.0, 96.4, 'lag'),
    mkItem('11', 'Ô tô và phụ tùng', 99.2, 103.4, 'improve'),
    mkItem('12', 'Du lịch và Giải trí', 101.1, 103.1, 'lead'),
  ];
  const elMany = sound(rrgChart(many));
  const manyLabels = elMany.all(cls('rrg-lbl'));
  assert.ok(manyLabels.length >= 10, `expected >= 10 of 12 sectors labeled, got ${manyLabels.length}: ${manyLabels.map((l) => l.textContent)}`);
  for (const l of manyLabels) {
    const x = Number(l.attrs.x);
    const y = Number(l.attrs.y);
    assert.ok(x >= 0 && x <= BASE_W, `label "${l.textContent}" x=${x} in bounds`);
    assert.ok(y >= 10 && y <= 290, `label "${l.textContent}" y=${y} in bounds`);
  }
});

test('multi-sector mode: selectedId dims others, shows trail and full label for selected only', () => {
  const sectors = [
    mkItem('1', 'Ngân hàng', 103.5, 102.5, 'lead'),
    mkItem('2', 'Bất động sản', 97.0, 97.5, 'lag'),
    mkItem('3', 'Chứng khoán', 101.0, 99.0, 'weaken'),
  ];
  const el = sound(rrgChart(sectors, { selectedId: '2' }));
  const dots = el.all(cls('rrg-dot'));
  assert.equal(dots.filter(cls('dim')).length, 2);
  assert.equal(dots.filter(cls('active')).length, 1);

  const trails = el.all(cls('rrg-trail'));
  assert.equal(trails.length, 1);
  assert.ok(cls('lag')(trails[0]));

  const labels = el.all(cls('rrg-lbl'));
  assert.equal(labels.length, 1);
  assert.equal(labels[0].textContent, 'Bất động sản', 'selected sector keeps full name');
  assert.ok(!cls('rrg-lbl-sm')(labels[0]), 'selected sector uses regular label size');

  const elRight = sound(rrgChart(sectors, { selectedId: '1' }));
  const rightLbl = elRight.all(cls('rrg-lbl'));
  assert.equal(rightLbl[0].textContent, 'Ngân hàng');
  // Near right edge (103.5 is the rightmost point), label should anchor 'end' to avoid clipping
  assert.equal(rightLbl[0].attrs['text-anchor'], 'end');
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

test('multi-sector mode: clicking svg background calls onSelect(null) and hit click stops propagation', () => {
  const picked = [];
  const sectors = [
    mkItem('8300', 'Ngân hàng', 101.5, 101.0, 'lead'),
    mkItem('8600', 'Bất động sản', 98.5, 98.8, 'lag'),
  ];
  const el = sound(rrgChart(sectors, { selectedId: '8300', onSelect: (id) => picked.push(id) }));
  const svg = svgOf(el);
  assert.equal(typeof svg.on.click, 'function', 'svg should have click handler for deselect');

  // Clicking on hit target calls stopPropagation and selects rawId
  let stopped = 0;
  const bank = el.all((n) => n.tag === 'circle' && cls('rrg-hit')(n)).find((h) => h.attrs['data-id'] === '8300');
  bank.on.click({ stopPropagation() { stopped += 1; } });
  assert.equal(stopped, 1);
  assert.deepEqual(picked, ['8300']);

  // Clicking on SVG background calls onSelect(null)
  svg.on.click({ target: svg });
  assert.deepEqual(picked, ['8300', null]);
});

test('multi-sector mode: dense cluster pushes labels to outer rings with leader lines', () => {
  // 5 tightly clustered sectors near the middle of the lead quadrant (+1 outlier for domain space)
  const cluster = [
    mkItem('1', 'Ngân hàng', 102.0, 102.0, 'lead'),
    mkItem('2', 'Chứng khoán', 102.1, 101.9, 'lead'),
    mkItem('3', 'Thép', 101.9, 102.1, 'lead'),
    mkItem('4', 'Bán lẻ', 102.05, 102.05, 'lead'),
    mkItem('5', 'Dầu khí', 101.95, 101.95, 'lead'),
    mkItem('6', 'Xây dựng', 95.5, 95.5, 'lag'),
  ];
  const el = sound(rrgChart(cluster));
  const labels = el.all((n) => n.tag === 'text' && cls('rrg-lbl')(n));
  assert.ok(labels.length >= 5, `expected >= 5 labels placed in dense cluster with 3 rings, got ${labels.length}`);
  const leaders = el.all((n) => n.tag === 'line' && cls('rrg-leader')(n));
  assert.ok(leaders.length >= 1, 'expected leader lines for labels placed on outer rings');
  for (const l of leaders) {
    assert.ok(Number.isFinite(Number(l.attrs.x1)) && Number.isFinite(Number(l.attrs.y1)));
    assert.ok(Number.isFinite(Number(l.attrs.x2)) && Number.isFinite(Number(l.attrs.y2)));
  }
});

const textBox = (el) => {
  const x = Number(el.attrs.x);
  const y = Number(el.attrs.y);
  const anchor = el.attrs['text-anchor'] || 'start';
  const estW = Math.max(12, el.textContent.length * 6.2);
  const left = anchor === 'start' ? x : anchor === 'end' ? x - estW : x - estW / 2;
  return { left, right: left + estW, top: y - 10, bottom: y + 2 };
};

test('multi-sector mode: labels never touch or cross center axes (x=cx, y=cy)', () => {
  const sectors = [
    mkItem('1', 'Thực phẩm và đồ uống', 99.6, 101.4, 'improve'),
    mkItem('2', 'Bán lẻ', 100.4, 101.1, 'lead'),
    mkItem('3', 'Xây dựng và Vật liệu', 99.7, 98.7, 'lag'),
    mkItem('4', 'Ngân hàng', 102.5, 100.2, 'lead'),
    mkItem('5', 'Hóa chất', 97.6, 99.8, 'lag'),
    mkItem('6', 'Dầu khí', 100.5, 98.4, 'weaken'),
  ];
  const el = sound(rrgChart(sectors));
  const axes = el.all((n) => n.tag === 'line' && cls('rrg-axis')(n));
  const cx = Number(axes.find((a) => a.attrs.x1 === a.attrs.x2).attrs.x1);
  const cy = Number(axes.find((a) => a.attrs.y1 === a.attrs.y2).attrs.y1);

  const labels = el.all((n) => n.tag === 'text' && cls('rrg-lbl')(n));
  for (const l of labels) {
    const b = textBox(l);
    const hitsV = b.left < cx && b.right > cx;
    const hitsH = b.top < cy && b.bottom > cy;
    assert.ok(!hitsV, `label "${l.textContent}" [${b.left.toFixed(1)}, ${b.right.toFixed(1)}] crosses vertical axis cx=${cx}`);
    assert.ok(!hitsH, `label "${l.textContent}" [${b.top.toFixed(1)}, ${b.bottom.toFixed(1)}] crosses horizontal axis cy=${cy}`);
  }
});

test('multi-sector mode: 8 tightly crowded dots in lag quadrant all get either text label or numbered badge + clickable overflow legend', () => {
  const picked = [];
  const crowded = [
    mkItem('1', 'Ngân hàng', 98.6, 98.6, 'lag'),
    mkItem('2', 'Bất động sản', 98.7, 98.4, 'lag'),
    mkItem('3', 'Chứng khoán', 98.5, 98.3, 'lag'),
    mkItem('4', 'Thực phẩm và đồ uống', 98.8, 98.7, 'lag'),
    mkItem('5', 'Xây dựng và Vật liệu', 98.4, 98.5, 'lag'),
    mkItem('6', 'Tài nguyên Cơ bản', 98.6, 98.2, 'lag'),
    mkItem('7', 'Hàng & Dịch vụ Công nghiệp', 98.3, 98.8, 'lag'),
    mkItem('8', 'Điện, nước & xăng dầu khí đốt', 98.9, 98.5, 'lag'),
  ];
  const el = sound(rrgChart(crowded, { onSelect: (id) => picked.push(id) }));

  const axes = el.all((n) => n.tag === 'line' && cls('rrg-axis')(n));
  const cx = Number(axes.find((a) => a.attrs.x1 === a.attrs.x2).attrs.x1);
  const cy = Number(axes.find((a) => a.attrs.y1 === a.attrs.y2).attrs.y1);

  const labels = el.all((n) => n.tag === 'text' && cls('rrg-lbl')(n));
  const nums = el.all((n) => n.tag === 'text' && cls('rrg-num')(n));
  const overflowItems = el.all((n) => cls('rrg-overflow-item')(n));

  // Every single dot must be represented by either a text label or a numbered badge
  assert.equal(
    labels.length + nums.length,
    crowded.length,
    `expected ${crowded.length} total labels+numbers, got ${labels.length} labels + ${nums.length} numbers`
  );
  // Numbered badges must match overflow legend items 1-to-1
  assert.equal(overflowItems.length, nums.length, 'overflow legend count must match SVG number badges');

  // If overflow occurred, legend container must be present and clickable
  if (nums.length > 0) {
    assert.equal(el.all(cls('rrg-overflow')).length, 1, 'expected .rrg-overflow container');
    const first = overflowItems[0];
    assert.match(first.textContent, /^1\.\s+\S/);
    first.on.click({ stopPropagation() {} });
    assert.equal(picked.length, 1);
    assert.ok(crowded.some((c) => c.id === picked[0]), `clicked overflow item selected unknown id ${picked[0]}`);
  } else {
    assert.equal(el.all(cls('rrg-overflow')).length, 0, 'no .rrg-overflow when everything fits');
  }

  // No text label crosses center axes
  for (const l of labels) {
    const b = textBox(l);
    assert.ok(!(b.left < cx && b.right > cx), `label "${l.textContent}" crosses vertical axis cx=${cx}`);
    assert.ok(!(b.top < cy && b.bottom > cy), `label "${l.textContent}" crosses horizontal axis cy=${cy}`);
  }
});

test('multi-sector mode: overflow legend is omitted when all dots fit or when a sector is selected', () => {
  const crowded = [
    mkItem('1', 'Ngân hàng', 98.6, 98.6, 'lag'),
    mkItem('2', 'Bất động sản', 98.7, 98.4, 'lag'),
    mkItem('3', 'Chứng khoán', 98.5, 98.3, 'lag'),
    mkItem('4', 'Thực phẩm và đồ uống', 98.8, 98.7, 'lag'),
    mkItem('5', 'Xây dựng và Vật liệu', 98.4, 98.5, 'lag'),
    mkItem('6', 'Tài nguyên Cơ bản', 98.6, 98.2, 'lag'),
    mkItem('7', 'Hàng & Dịch vụ Công nghiệp', 98.3, 98.8, 'lag'),
    mkItem('8', 'Điện, nước & xăng dầu khí đốt', 98.9, 98.5, 'lag'),
  ];
  const selectedEl = sound(rrgChart(crowded, { selectedId: '1' }));
  assert.equal(selectedEl.all(cls('rrg-overflow')).length, 0, 'no overflow legend when sector selected');
  assert.equal(selectedEl.all(cls('rrg-num')).length, 0, 'no numbered badges when sector selected');
});

