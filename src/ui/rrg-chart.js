// Relative Rotation Graph (RRG) SVG chart. No library, no colours: every colour comes from CSS classes (rrg-*, ch-*).
// One viewBox unit is one CSS pixel: drawn at BASE_W = 360 and redrawn at the container's real width via ResizeObserver.
import { h } from './view.js';
import { scale, linePath, BASE_W } from './charts.js';
import { fmtNum } from '../shared/format.js';

export { BASE_W };

const NS = 'http://www.w3.org/2000/svg';
const MIN_W = 280;
const MAX_W = 1100;
const H = 300;
const FONT = 11;
const CHAR_W = 6.8;
const SM_CHAR_W = 6.2;
const SM_H = 12;
const LABEL_GAP = 3;
const AXIS_PAD = 1; // + LABEL_GAP = 4px each side (~8px band around x=cx and y=cy)
const MIN_HALF = 2;
const PAD_RATIO = 1.15;
const PAD = { l: 10, r: 10, t: 10, b: 18 };
const PHASE_LABEL = { lead: 'Dẫn sóng', improve: 'Tăng nhiệt', weaken: 'Hạ nhiệt', lag: 'Suy yếu' };
const SHORT_SECTOR = {
  'Công nghệ Thông tin': 'CNTT',
  'Bất động sản': 'BĐS',
  'Thực phẩm và đồ uống': 'TP & Đồ uống',
  'Hàng & Dịch vụ Công nghiệp': 'DV Công nghiệp',
  'Hàng cá nhân & Gia dụng': 'Gia dụng',
  'Điện, nước & xăng dầu khí đốt': 'Điện & Khí',
  'Dịch vụ tài chính': 'Tài chính',
  'Tài nguyên Cơ bản': 'Tài nguyên',
  'Xây dựng và Vật liệu': 'XD & VLXD',
  'Ô tô và phụ tùng': 'Ô tô',
  'Du lịch và Giải trí': 'Du lịch',
  'Truyền thông': 'Truyền thông',
};

export const shortSectorName = (name) => {
  const s = String(name ?? '').trim();
  return Object.hasOwn(SHORT_SECTOR, s) ? SHORT_SECTOR[s] : s;
};

const fin = (x) => typeof x === 'number' && Number.isFinite(x);
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const r1 = (x) => Math.round(x * 10) / 10 + 0;
const fmtTick = (v) => {
  const rv = Math.round(v * 10) / 10;
  return fmtNum(rv, Number.isInteger(rv) ? 0 : 1);
};

function phaseOf(ratio, mom) {
  if (ratio >= 100) return mom >= 100 ? 'lead' : 'weaken';
  return mom >= 100 ? 'improve' : 'lag';
}

function validPoints(item) {
  const pts = [];
  if (Array.isArray(item.points)) {
    for (const p of item.points) {
      if (fin(p?.ratio) && fin(p?.mom)) pts.push({ date: p.date ?? '', ratio: p.ratio, mom: p.mom });
    }
  }
  if (pts.length === 0 && fin(item.ratio) && fin(item.mom)) {
    pts.push({ date: '', ratio: item.ratio, mom: item.mom });
  }
  return pts;
}

function normalize(items) {
  if (!Array.isArray(items)) return [];
  const out = [];
  for (const it of items) {
    if (!it || !fin(it.ratio) || !fin(it.mom)) continue;
    const phase = Object.hasOwn(PHASE_LABEL, it.phase) ? it.phase : phaseOf(it.ratio, it.mom);
    out.push({
      rawId: it.id,
      id: String(it.id ?? it.name ?? ''),
      name: String(it.name ?? it.id ?? ''),
      phase,
      label: typeof it.label === 'string' && it.label ? it.label : PHASE_LABEL[phase],
      ratio: it.ratio,
      mom: it.mom,
      points: validPoints(it),
      secondary: Boolean(it.secondary),
    });
  }
  return out;
}

// Symmetric domain around (100, 100), at least [98, 102], with 15% air around all points.
export function rrgDomain(items) {
  let maxX = 0;
  let maxY = 0;
  const take = (r, m) => {
    if (fin(r)) maxX = Math.max(maxX, Math.abs(r - 100));
    if (fin(m)) maxY = Math.max(maxY, Math.abs(m - 100));
  };
  for (const it of Array.isArray(items) ? items : []) {
    if (!it) continue;
    take(it.ratio, it.mom);
    if (Array.isArray(it.points)) {
      for (const p of it.points) take(p?.ratio, p?.mom);
    }
  }
  const dx = Math.max(MIN_HALF, maxX * PAD_RATIO);
  const dy = Math.max(MIN_HALF, maxY * PAD_RATIO);
  return { x: [100 - dx, 100 + dx], y: [100 - dy, 100 + dy] };
}

// ---------- SVG DOM helpers ----------
function s(tag, attrs, ...kids) {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, String(v));
  }
  for (const kid of kids.flat()) {
    if (kid != null && kid !== false) el.append(typeof kid === 'string' ? document.createTextNode(kid) : kid);
  }
  return el;
}

const text = (x, y, anchor, t, cls = 'ch-ax') => s('text', { class: cls, x: r1(x), y: r1(y), 'text-anchor': anchor }, t);

function responsive(root, draw) {
  let w = 0;
  const paint = (next) => {
    const v = Math.round(clamp(next, MIN_W, MAX_W));
    if (v !== w) { w = v; draw(v); }
  };
  paint(BASE_W);
  if (typeof ResizeObserver === 'function') {
    new ResizeObserver((entries) => {
      const cw = entries[entries.length - 1]?.contentRect?.width ?? 0;
      if (cw > 0) paint(cw);
    }).observe(root);
  }
}

// Place a dot label inside the plot box, flipping left if it would clip the right edge.
function placeLabel(px, py, str, box, offset = 8) {
  const estW = Math.max(12, str.length * CHAR_W);
  const baseY = clamp(py + 4, box.y0 + 12, box.y1 - 4);
  if (px + offset + estW <= box.x1) {
    const x = px + offset;
    return { x, y: baseY, anchor: 'start', left: x, right: x + estW, top: baseY - 11, bottom: baseY + 2 };
  }
  if (px - offset - estW >= box.x0) {
    const x = px - offset;
    return { x, y: baseY, anchor: 'end', left: x - estW, right: x, top: baseY - 11, bottom: baseY + 2 };
  }
  const span = box.x1 - box.x0;
  const x = estW >= span ? (box.x0 + box.x1) / 2 : clamp(px, box.x0 + estW / 2, box.x1 - estW / 2);
  const y = py - offset - 3 >= box.y0 + 12 ? py - offset - 3 : Math.min(box.y1 - 4, py + offset + 11);
  return { x, y, anchor: 'middle', left: x - estW / 2, right: x + estW / 2, top: y - 11, bottom: y + 2 };
}

const overlaps = (a, b, gap = 2) => !(
  a.right + gap <= b.left ||
  b.right + gap <= a.left ||
  a.bottom + gap <= b.top ||
  b.bottom + gap <= a.top
);

const labelBox = (x, y, anchor, estW, h = SM_H) => {
  const left = anchor === 'start' ? x : anchor === 'end' ? x - estW : x - estW / 2;
  return { x, y, anchor, left, right: left + estW, top: y - h + 2, bottom: y + 2 };
};

const LABEL_DIRS = [
  [1, 0, 'start'], [-1, 0, 'end'], [0, -1, 'middle'], [0, 1, 'middle'],
  [0.866, -0.5, 'start'], [-0.866, -0.5, 'end'], [0.866, 0.5, 'start'], [-0.866, 0.5, 'end'],
  [0.5, -0.866, 'start'], [-0.5, -0.866, 'end'], [0.5, 0.866, 'start'], [-0.5, 0.866, 'end'],
];

// Try 12 directions across 4 rings so multi-sector charts show as many non-overlapping labels as fit.
function placeMultiLabel(px, py, str, box, placed, offset = 8, selfId = null) {
  const estW = Math.max(12, str.length * SM_CHAR_W);
  const h = SM_H;
  const inside = (c) => c.left >= box.x0 + 1 && c.right <= box.x1 - 1 && c.top >= box.y0 + 1 && c.bottom <= box.y1 - 1;
  const free = (c) => inside(c) && !placed.some((p) => p.dotId !== selfId && overlaps(p, c, LABEL_GAP));

  for (const r of [offset, offset + 10, offset + 20, offset + 32]) {
    const far = r > offset;
    for (const [dx, dy, anchor] of LABEL_DIRS) {
      const lx = dx === 0 ? px : px + dx * r;
      const ly = dy === 0 ? py + 3 : dy < 0 ? py + dy * r - 2 : py + dy * r + h - 2;
      const c = labelBox(lx, ly, anchor, estW, h);
      if (free(c)) return { ...c, far };
    }
    // Clamped horizontal fallback for labels close to left/right edges
    const clampedX = clamp(px, box.x0 + estW / 2 + 2, box.x1 - estW / 2 - 2);
    for (const y of [py - r - 2, py + r + h - 2]) {
      const c = labelBox(clampedX, y, 'middle', estW, h);
      if (free(c)) return { ...c, far };
    }
  }
  return null;
}

// Compact fallback placement for numeric badges (1, 2, ...) when a sector name does not fit.
function placeBadge(px, py, str, box, placed, selfId) {
  const estW = Math.max(8, str.length * 6);
  const h = 10;
  const inside = (c) => c.left >= box.x0 + 1 && c.right <= box.x1 - 1 && c.top >= box.y0 + 1 && c.bottom <= box.y1 - 1;
  const tryFree = (skipAxis, gap) => {
    for (const r of [6, 12, 18, 26]) {
      for (const [dx, dy, anchor] of LABEL_DIRS) {
        const lx = dx === 0 ? px : px + dx * r;
        const ly = dy === 0 ? py + 3 : dy < 0 ? py + dy * r - 1 : py + dy * r + h - 2;
        const c = labelBox(lx, ly, anchor, estW, h);
        if (!inside(c)) continue;
        if (!placed.some((p) => p.dotId !== selfId && !(skipAxis && p.isAxis) && overlaps(p, c, gap))) return c;
      }
    }
    return null;
  };
  return tryFree(false, 2) || tryFree(true, 1) || labelBox(clamp(px + 6, box.x0 + 2, box.x1 - estW - 2), clamp(py - 5, box.y0 + h, box.y1 - 2), 'start', estW, h);
}

function trailNodes(item, sx, sy, extraCls = '') {
  const pts = item.points.map((p) => [sx(p.ratio), sy(p.mom)]);
  const out = [];
  if (pts.length > 1) {
    const cls = `rrg-trail ${item.phase}${item.secondary ? ' secondary' : ''}${extraCls}`;
    out.push(s('path', {
      class: cls,
      d: linePath(pts),
      fill: 'none',
      'stroke-width': item.secondary ? 1.5 : 2,
      'stroke-linejoin': 'round',
      'stroke-linecap': 'round',
      'stroke-dasharray': item.secondary ? '4 3' : null,
    }));
  }
  const ptR = item.secondary ? 2 : 2.5;
  for (let i = 0; i < pts.length - 1; i++) {
    out.push(s('circle', {
      class: `rrg-pt ${item.phase}${item.secondary ? ' secondary' : ''}`,
      cx: r1(pts[i][0]),
      cy: r1(pts[i][1]),
      r: ptR,
    }));
  }
  return out;
}

export function rrgChart(items, { selectedId = null, onSelect = null, label = 'Biểu đồ RRG', single = false } = {}) {
  const list = normalize(items);
  if (list.length === 0) return h('p', { class: 'foot' }, 'Chưa đủ dữ liệu để vẽ biểu đồ RRG.');

  const dom = rrgDomain(list);
  const isSel = (it) => selectedId != null && (it.rawId === selectedId || it.id === String(selectedId));
  const selected = !single ? list.find(isSel) ?? null : null;

  const aria = `${label}: ${list.length} mục`;
  const svgAttrs = { class: 'ch-svg rrg-svg', role: 'img', 'aria-label': aria, 'font-size': FONT };
  if (!single && onSelect) {
    svgAttrs.onclick = (e) => {
      if (e?.target?.closest?.('.rrg-hit')) return;
      onSelect(null);
    };
  }
  const svg = s('svg', svgAttrs);
  const root = h('div', { class: 'chart rrg-wrap' }, svg);

  responsive(root, (w) => {
    const x0 = PAD.l;
    const x1 = w - PAD.r;
    const y0 = PAD.t;
    const y1 = H - PAD.b;
    const box = { x0, x1, y0, y1 };
    const sx = scale(dom.x[0], dom.x[1], x0, x1);
    const sy = scale(dom.y[0], dom.y[1], y1, y0);
    const cx = sx(100);
    const cy = sy(100);

    const kids = [
      // 4 quadrant backgrounds around (100, 100)
      s('rect', { class: 'rrg-q lead', x: r1(cx), y: r1(y0), width: r1(x1 - cx), height: r1(cy - y0) }),
      s('rect', { class: 'rrg-q improve', x: r1(x0), y: r1(y0), width: r1(cx - x0), height: r1(cy - y0) }),
      s('rect', { class: 'rrg-q weaken', x: r1(cx), y: r1(cy), width: r1(x1 - cx), height: r1(y1 - cy) }),
      s('rect', { class: 'rrg-q lag', x: r1(x0), y: r1(cy), width: r1(cx - x0), height: r1(y1 - cy) }),
      // Dashed center axes
      s('line', { class: 'rrg-axis', x1: r1(cx), y1: r1(y0), x2: r1(cx), y2: r1(y1), 'stroke-width': 1, 'stroke-dasharray': '4 3' }),
      s('line', { class: 'rrg-axis', x1: r1(x0), y1: r1(cy), x2: r1(x1), y2: r1(cy), 'stroke-width': 1, 'stroke-dasharray': '4 3' }),
      // Quadrant corner labels
      text(x1 - 6, y0 + 14, 'end', 'Dẫn sóng', 'rrg-ql lead'),
      text(x0 + 6, y0 + 14, 'start', 'Tăng nhiệt', 'rrg-ql improve'),
      text(x1 - 6, y1 - 6, 'end', 'Hạ nhiệt', 'rrg-ql weaken'),
      text(x0 + 6, y1 - 6, 'start', 'Suy yếu', 'rrg-ql lag'),
      // Axis captions
      text(x1, H - 4, 'end', 'RS-Ratio', 'ch-ax rrg-ax'),
      text(cx - 4, y0 + 14, 'end', 'RS-Momentum', 'ch-ax rrg-ax'),
    ];

    if (single) {
      // Axis range ticks at the ends of the center axes (100, 100) so auto-scaling is obvious
      kids.push(
        text(x0 + 2, cy - 4, 'start', fmtTick(dom.x[0]), 'ch-ax rrg-ax rrg-tick'),
        text(x1 - 2, cy - 4, 'end', fmtTick(dom.x[1]), 'ch-ax rrg-ax rrg-tick'),
        text(cx + 4, y0 + 14, 'start', fmtTick(dom.y[1]), 'ch-ax rrg-ax rrg-tick'),
        text(cx + 4, y1 - 6, 'start', fmtTick(dom.y[0]), 'ch-ax rrg-ax rrg-tick'),
      );
      // Draw secondary items underneath primary items
      const ordered = [...list.filter((it) => it.secondary), ...list.filter((it) => !it.secondary)];
      const placed = [];
      for (const it of ordered) {
        kids.push(...trailNodes(it, sx, sy));
        const px = sx(it.ratio);
        const py = sy(it.mom);
        kids.push(s('circle', {
          class: `rrg-dot ${it.phase}${it.secondary ? ' secondary' : ''}`,
          cx: r1(px),
          cy: r1(py),
          r: it.secondary ? 4.5 : 5.5,
        }));
      }
      // Labels: primary first so primary wins ideal position
      const forLabels = [...list.filter((it) => !it.secondary), ...list.filter((it) => it.secondary)];
      for (const it of forLabels) {
        const px = sx(it.ratio);
        const py = sy(it.mom);
        const pos = placeLabel(px, py, it.name, box, it.secondary ? 7 : 8);
        if (placed.some((p) => overlaps(p, pos))) {
          const down = pos.y + 14 <= box.y1 - 4 ? pos.y + 14 : Math.max(box.y0 + 12, pos.y - 14);
          pos.y = down;
          pos.top = down - 11;
          pos.bottom = down + 2;
        }
        placed.push(pos);
        kids.push(text(pos.x, pos.y, pos.anchor, it.name, `rrg-lbl${it.secondary ? ' secondary' : ''}`));
      }
    } else {
      // Multi-sector mode
      if (selected) kids.push(...trailNodes(selected, sx, sy, ' active'));

      const ordered = selected ? [...list.filter((it) => it !== selected), selected] : list;
      for (const it of ordered) {
        const active = it === selected;
        const dim = selected !== null && !active;
        const px = sx(it.ratio);
        const py = sy(it.mom);
        kids.push(s('circle', {
          class: `rrg-dot ${it.phase}${dim ? ' dim' : ''}${active ? ' active' : ''}`,
          cx: r1(px),
          cy: r1(py),
          r: active ? 6 : 4.5,
        }));
      }

      const overflow = [];
      if (selected) {
        const pos = placeLabel(sx(selected.ratio), sy(selected.mom), selected.name, box, 9);
        kids.push(text(pos.x, pos.y, pos.anchor, selected.name, 'rrg-lbl active'));
      } else {
        // Reserve quadrant labels, axis captions, center axes, and all sector dots so labels don't cover them
        const placed = [
          labelBox(x1 - 6, y0 + 14, 'end', 60, 14),
          labelBox(x0 + 6, y0 + 14, 'start', 68, 14),
          labelBox(x1 - 6, y1 - 6, 'end', 58, 14),
          labelBox(x0 + 6, y1 - 6, 'start', 56, 14),
          labelBox(cx - 4, y0 + 14, 'end', 78, 14),
          labelBox(x1, H - 4, 'end', 52, 13),
          { isAxis: true, left: cx - AXIS_PAD, right: cx + AXIS_PAD, top: y0, bottom: y1 },
          { isAxis: true, left: x0, right: x1, top: cy - AXIS_PAD, bottom: cy + AXIS_PAD },
        ];
        const dotPad = 4.5 + 3;
        for (const it of list) {
          const dpx = sx(it.ratio);
          const dpy = sy(it.mom);
          placed.push({ dotId: it.id, left: dpx - dotPad, right: dpx + dotPad, top: dpy - dotPad, bottom: dpy + dotPad });
        }
        // Sort farthest from center first; place as many short labels as fit without overlap
        const byDist = [...list].sort((a, b) => Math.hypot(b.ratio - 100, b.mom - 100) - Math.hypot(a.ratio - 100, a.mom - 100));
        const leaders = [];
        const lblNodes = [];
        const numNodes = [];
        for (const it of byDist) {
          const px = sx(it.ratio);
          const py = sy(it.mom);
          const name = shortSectorName(it.name);
          const pos = placeMultiLabel(px, py, name, box, placed, 8, it.id);
          if (!pos) {
            const idx = overflow.length + 1;
            const idxStr = String(idx);
            const bpos = placeBadge(px, py, idxStr, box, placed, it.id);
            placed.push(bpos);
            overflow.push({ idx, item: it });
            numNodes.push(text(bpos.x, bpos.y, bpos.anchor, idxStr, `rrg-num ${it.phase}`));
            continue;
          }
          placed.push(pos);
          if (pos.far) {
            const ex = clamp(px, pos.left, pos.right);
            const ey = clamp(py, pos.top, pos.bottom);
            leaders.push(s('line', {
              class: 'rrg-leader',
              x1: r1(px),
              y1: r1(py),
              x2: r1(ex),
              y2: r1(ey),
              'stroke-width': 1,
            }));
          }
          lblNodes.push(text(pos.x, pos.y, pos.anchor, name, 'rrg-lbl rrg-lbl-sm'));
        }
        kids.push(...leaders, ...lblNodes, ...numNodes);
      }

      // Invisible r=13 hit targets on top for touch & keyboard selection
      for (const it of ordered) {
        const px = sx(it.ratio);
        const py = sy(it.mom);
        const desc = `${it.name}: ${it.label}, RS-Ratio ${fmtNum(it.ratio, 1)}, RS-Momentum ${fmtNum(it.mom, 1)}`;
        kids.push(s('circle', {
          class: 'rrg-hit',
          cx: r1(px),
          cy: r1(py),
          r: 13,
          fill: 'transparent',
          'data-id': it.id,
          tabindex: 0,
          role: 'button',
          'aria-label': desc,
          onclick: (e) => {
            e?.stopPropagation?.();
            onSelect?.(it.rawId);
          },
          onkeydown: (e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onSelect?.(it.rawId);
            }
          },
        }));
      }

      svg.setAttribute('viewBox', `0 0 ${w} ${H}`);
      svg.replaceChildren(...kids);
      if (overflow.length > 0) {
        const legend = h(
          'div',
          { class: 'rrg-overflow', 'aria-label': 'Chú thích ngành thu gọn' },
          overflow.map(({ idx, item }) => h('button', {
            type: 'button',
            class: `rrg-overflow-item ${item.phase}`,
            'data-id': item.id,
            'aria-label': `${idx}. ${item.name}`,
            onclick: (e) => {
              e?.stopPropagation?.();
              onSelect?.(item.rawId);
            },
          }, `${idx}. ${item.name}`)),
        );
        root.replaceChildren(svg, legend);
      } else {
        root.replaceChildren(svg);
      }
      return;
    }

    svg.setAttribute('viewBox', `0 0 ${w} ${H}`);
    svg.replaceChildren(...kids);
    root.replaceChildren(svg);
  });

  return root;
}
