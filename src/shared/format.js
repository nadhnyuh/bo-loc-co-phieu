// vi-VN display formatting shared by the scanner and the static UI.
const DASH = '—';
const fin = (x) => typeof x === 'number' && Number.isFinite(x);
const nf = (d) => new Intl.NumberFormat('vi-VN', { minimumFractionDigits: d, maximumFractionDigits: d });
const cache = new Map();
const fmt = (d) => { if (!cache.has(d)) cache.set(d, nf(d)); return cache.get(d); };
const pad2 = (n) => String(n).padStart(2, '0');

export const fmtNum = (n, digits = 0) => (fin(n) ? fmt(digits).format(n) : DASH);

export const fmtPrice = (n) => fmtNum(n, 0);

// Signed percentage; negatives use U+2212 (as phase 2b did), zero has no sign.
export function fmtPct(n, digits = 1) {
  if (!fin(n)) return DASH;
  const body = fmt(digits).format(Math.abs(n));
  const rounded = Number(body.replace(/\./g, '').replace(',', '.'));
  if (rounded === 0) return `${body}%`;
  return `${n < 0 ? '−' : '+'}${body}%`;
}

// 'YYYY-MM-DD' -> 'DD/MM/YYYY'
export const fmtDate = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

// epoch ms -> 'HH:MM' in Indochina time (UTC+7)
export function fmtTimeIct(ms) {
  const d = new Date(ms + 7 * 3600 * 1000);
  return `${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}`;
}
