// Address of a tab: "#ma/FPT" -> { tab: 'ma', arg: 'FPT' }. Pure, no DOM.
export const TABS = ['loc', 'ma', 'theo-doi', 'danh-muc', 'nganh'];

export function parseRoute(hash) {
  const [tab, ...rest] = String(hash ?? '').replace(/^#/, '').split('/');
  if (!TABS.includes(tab)) return { tab: TABS[0], arg: null };
  let arg = rest.join('/');
  try { arg = decodeURIComponent(arg); } catch { arg = ''; }
  return { tab, arg: arg || null };
}
export const routeHash = (tab, arg = null) => `#${tab}${arg ? `/${encodeURIComponent(arg)}` : ''}`;
