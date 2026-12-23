// Address of a tab: "#ma/FPT" -> { tab: 'ma', arg: 'FPT' }. Pure, no DOM.
export const TABS = ['loc', 'ma', 'theo-doi', 'danh-muc', 'nganh'];
const NAMES = { loc: 'Lọc', 'theo-doi': 'Theo dõi', 'danh-muc': 'Danh mục', nganh: 'Ngành' };

export function parseRoute(hash) {
  const [tab, ...rest] = String(hash ?? '').replace(/^#/, '').split('/');
  if (!TABS.includes(tab)) return { tab: TABS[0], arg: null };
  let arg = rest.join('/');
  try { arg = decodeURIComponent(arg); } catch { arg = ''; }
  return { tab, arg: arg || null };
}
// What a "go back" button to that address says: the tab, or the ticker when it was a ticker page.
export function placeName(hash) {
  const { tab, arg } = parseRoute(hash);
  return tab === 'ma' ? arg?.toUpperCase().slice(0, 12) ?? 'Quay lại' : NAMES[tab];
}
export const routeHash = (tab, arg = null) => `#${tab}${arg ? `/${encodeURIComponent(arg)}` : ''}`;
