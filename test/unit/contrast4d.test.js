// Buoc 4d: do ty le tuong phan WCAG 2.x (AA) cua cac cap mau chu/nen chinh, doc truc tiep tu bien CSS trong styles.css.
// Chu thuong >= 4.5:1; chu lon (>= 24px, hoac >= 18.66px dam) va vien/ky hieu giao dien (nut, o nhap, tieu diem) >= 3:1.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(process.env.STYLES_CSS || new URL('../../styles.css', import.meta.url), 'utf8'); // STYLES_CSS: only to measure another version
const block = (re) => { const m = html.match(re); assert.ok(m, `khong thay khoi CSS ${re}`); return m[1]; };
const declsOf = (body) => Object.fromEntries([...body.matchAll(/--([\w-]+)\s*:\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));

export function themeVars(theme) {
  const light = declsOf(block(/:root\{(\n?\s*--bg:[\s\S]*?)\}\s*:root\{color-scheme/));
  const dark = declsOf(block(/:root\[data-theme="dark"\]\{([\s\S]*?)\n\}/));
  const raw = theme === 'dark' ? { ...light, ...dark } : light;
  const get = (name, depth = 0) => {
    let v = raw[name];
    assert.ok(v !== undefined, `thieu bien --${name} (${theme})`);
    const ref = v.match(/^var\(--([\w-]+)\)$/);
    if (ref && depth < 5) v = get(ref[1], depth + 1);
    return v;
  };
  return get;
}

function parseColor(v) {
  let m = v.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (m) {
    const h = m[1].length === 3 ? [...m[1]].map((c) => c + c).join('') : m[1];
    return { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16), a: 1 };
  }
  m = v.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+))?\s*\)$/);
  assert.ok(m, `khong doc duoc mau: ${v}`);
  return { r: +m[1], g: +m[2], b: +m[3], a: m[4] === undefined ? 1 : +m[4] };
}
const over = (fg, bg, a) => ({ r: fg.r * a + bg.r * (1 - a), g: fg.g * a + bg.g * (1 - a), b: fg.b * a + bg.b * (1 - a), a: 1 });
const lin = (c) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
const lum = ({ r, g, b }) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
export function ratio(fg, bg) {
  const [a, b] = [lum(fg), lum(bg)];
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

test('ratio: trang/den = 21, cung mau = 1, thu tu khong doi', () => {
  const W = { r: 255, g: 255, b: 255 }; const K = { r: 0, g: 0, b: 0 };
  assert.ok(Math.abs(ratio(W, K) - 21) < 1e-9);
  assert.equal(ratio(W, W), 1);
  assert.equal(ratio(K, W), ratio(W, K));
  assert.ok(Math.abs(ratio({ r: 119, g: 119, b: 119 }, W) - 4.48) < 0.01); // #777 tren trang ~4.48
});

// [chu/ky hieu, nen, nguong, mo ta, do trong suot cua chu (tuy chon)]
const T = 4.5; const L = 3;
const PAIRS = [
  ['ink', 'bg', T, 'chữ chính trên nền trang'], ['ink', 'panel', T, 'chữ chính trên thẻ'], ['ink', 'field', T, 'chữ trong ô nhập'],
  ['ink', 'hover', T, 'chữ nút mẫu / hàng được trỏ'], ['ink', 'zebra', T, 'chữ hàng chẵn của bảng'],
  ['muted', 'bg', T, 'chữ phụ trên nền trang'], ['muted', 'panel', T, 'chữ phụ trên thẻ'], ['muted', 'hover', T, 'tiêu đề cột bảng'],
  ['muted', 'zebra', T, 'chữ phụ hàng chẵn'], ['muted', 'field', T, 'gợi ý trong ô nhập'],
  ['accent', 'panel', T, 'chữ/đường kẻ nhấn trên thẻ (✓, mũi tên sắp xếp)'], ['accent', 'bg', T, 'chữ nhấn trên nền trang'],
  ['accent', 'hover', T, 'chữ nhấn trên nút mẫu'], ['accent', 'zebra', T, 'chữ nhấn hàng chẵn'],
  ['err', 'panel', T, 'lỗi trên thẻ'], ['err', 'bg', T, 'lỗi trên nền trang'], ['err', 'field', T, 'lỗi trong ô nhập'],
  ['err', 'zebra', T, 'số giảm hàng chẵn'], ['err', 'hover', T, 'số giảm hàng được trỏ'],
  ['up', 'panel', T, 'số tăng trên thẻ'], ['up', 'zebra', T, 'số tăng hàng chẵn'], ['up', 'hover', T, 'số tăng hàng được trỏ'],
  ['up', 'bg', T, 'số tăng trên nền trang'],
  ['on-accent', 'accent', T, 'chữ nút chính (Mở khoá)'],
  ['accent', 'accent-soft', T, 'nút đang chọn, nút được trỏ'], ['ink', 'accent-soft', T, 'tên bộ lọc đang mở, thông báo'],
  ['up', 'up-soft', T, 'nhãn xanh'], ['down', 'down-soft', T, 'nhãn đỏ, thanh lỗi'], ['warn', 'warn-soft', T, 'nhãn vàng'],
  ['warn', 'panel', T, 'thị trường vàng trên thẻ'], ['warn', 'bg', T, 'dữ liệu cũ ở đầu trang'], ['bg', 'ink', T, 'thông báo nổi'],
  ['muted', 'line', T, 'nút chọn khoảng thời gian chưa bấm'],
  ['warn-ink', 'warn-bg', T, 'chữ thanh cảnh báo / nhãn vàng'],
  // vien nut, vien o nhap, tieu diem, ky hieu: >= 3:1 voi nen ke ben
  ['ctl', 'panel', L, 'viền nút / ô nhập trên thẻ'], ['ctl', 'field', L, 'viền ô nhập so với ruột ô'], ['ctl', 'bg', L, 'viền nút trên nền trang'],
  ['ctl', 'hover', L, 'viền nút mẫu'], ['ctl', 'zebra', L, 'viền trên hàng chẵn'],
  ['accent', 'panel', L, 'vòng tiêu điểm / ô tích / thanh tiến trình trên thẻ'], ['accent', 'bg', L, 'vòng tiêu điểm trên nền trang'],
  ['accent', 'field', L, 'vòng tiêu điểm trong ô nhập'],
  ['ma20', 'panel', L, 'đường MA20'], ['ma50', 'panel', L, 'đường MA50'], ['ma200', 'panel', L, 'đường MA200'],
  ['ch-volma', 'panel', L, 'đường KL TB20'], ['ch-sup', 'panel', L, 'hỗ trợ biểu đồ'], ['ch-res', 'panel', L, 'kháng cự biểu đồ'],
  ['ch-broken', 'panel', L, 'đường xiên phá vỡ'], ['ch-macd', 'panel', L, 'đường MACD'], ['ch-sig', 'panel', L, 'đường Signal'],
  ['ch-rsi', 'panel', L, 'đường RSI'],
  ['ch-div-bull', 'panel', T, 'phân kỳ tăng'], ['ch-div-bear', 'panel', T, 'phân kỳ giảm'],
  ['ch-flow-in', 'panel', T, 'dòng tiền lớn / OBV'], ['ch-cmf-pos', 'panel', T, 'CMF dương'], ['ch-cmf-neg', 'panel', T, 'CMF âm'],
  ['ai-struct', 'zebra', T, 'tiêu đề mục Hỗ trợ/Kháng cự'], ['ai-mom', 'zebra', T, 'tiêu đề mục Động lượng'],
];

for (const theme of ['light', 'dark']) {
  test(`tuong phan WCAG AA, nen ${theme === 'light' ? 'sang' : 'toi'}: moi cap mau dat nguong`, () => {
    const v = themeVars(theme);
    const col = (n) => parseColor(v(n));
    const fails = [];
    const rows = [];
    for (const [fg, bg, min, desc, alpha] of PAIRS) {
      const b = col(bg);
      const f = alpha ? over(col(fg), b, alpha) : col(fg);
      const r = ratio(f, b);
      rows.push(`${theme}\t${fg} / ${bg}\t${r.toFixed(2)}\t≥${min}\t${desc}`);
      if (r < min) fails.push(`${fg} trên ${bg}: ${r.toFixed(2)} < ${min} (${desc})`);
    }
    if (process.env.CONTRAST_TABLE) process.stdout.write(`${rows.join('\n')}\n`);
    assert.deepEqual(fails, []);
  });
}
