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
const MIN_HALF = 2;
const PAD_RATIO = 1.15;
const PAD = { l: 10, r: 10, t: 10, b: 18 };
const PHASE_LABEL = { lead: 'Dẫn sóng', improve: 'Tăng nhiệt', weaken: 'Hạ nhiệt', lag: 'Suy yếu' };

const fin = (x) => typeof x === 'number' && Number.isFinite(x);
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const r1 = (x) => Math.round(x * 10) / 10 + 0;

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
    return { x, y: baseY, anchor: 'start', left: x, right: x + estW };
  }
  if (px - offset - estW >= box.x0) {
    const x = px - offset;
    return { x, y: baseY, anchor: 'end', left: x - estW, right: x };
  }
  const span = box.x1 - box.x0;
  const x = estW >= span ? (box.x0 + box.x1) / 2 : clamp(px, box.x0 + estW / 2, box.x1 - estW / 2);
  const y = py - offset - 3 >= box.y0 + 12 ? py - offset - 3 : Math.min(box.y1 - 4, py + offset + 11);
  return { x, y, anchor: 'middle', left: x - estW / 2, right: x + estW / 2 };
}

const overlaps = (a, b) => !(a.right + 4 < b.left || b.right + 4 < a.left || Math.abs(a.y - b.y) >= 14);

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
  const svg = s('svg', { class: 'ch-svg rrg-svg', role: 'img', 'aria-label': aria, 'font-size': FONT });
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

      if (selected) {
        const pos = placeLabel(sx(selected.ratio), sy(selected.mom), selected.name, box, 9);
        kids.push(text(pos.x, pos.y, pos.anchor, selected.name, 'rrg-lbl active'));
      } else {
        // Show at most 4 labels for sectors farthest from center (100, 100) without overlap
        const byDist = [...list].sort((a, b) => Math.hypot(b.ratio - 100, b.mom - 100) - Math.hypot(a.ratio - 100, a.mom - 100));
        const placed = [];
        for (const it of byDist) {
          if (placed.length >= 4) break;
          const pos = placeLabel(sx(it.ratio), sy(it.mom), it.name, box, 7);
          if (placed.some((p) => overlaps(p, pos))) continue;
          placed.push(pos);
          kids.push(text(pos.x, pos.y, pos.anchor, it.name, 'rrg-lbl'));
        }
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
          onclick: () => onSelect?.(it.rawId),
          onkeydown: (e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onSelect?.(it.rawId);
            }
          },
        }));
      }
    }

    svg.setAttribute('viewBox', `0 0 ${w} ${H}`);
    svg.replaceChildren(...kids);
  });

  return root;
}
