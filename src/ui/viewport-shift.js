import { framed } from './scroller.js';

// iOS 26: after the keyboard closes, WebKit may leave the visible area slid down inside the page (visualViewport.offsetTop stays above 0).
// Everything pinned to the screen then sits that much too high: the header is cut off and page text shows under the tab bar.
// The slide is measured here and handed to CSS as --vv-shift; it stays 0 in every normal state.
export const SETTLE_MS = 150; // measured once things stop moving: following every step of a slide is what made the bars jump
export const MAX_SHIFT = 160; // more than that is a keyboard or a zoom, not this fault

export function shiftOf(viewport, typing) {
  const top = viewport?.offsetTop;
  if (typing || !Number.isFinite(top) || Math.abs((viewport.scale ?? 1) - 1) > 0.01) return 0;
  return top >= 1 && top <= MAX_SHIFT ? Math.round(top) : 0;
}

const isTyping = (el) => Boolean(el?.matches?.('input, textarea, select, [contenteditable="true"]'));

export function watchViewportShift(win = globalThis) {
  const viewport = win.visualViewport;
  if (!viewport) return;
  const root = win.document.documentElement;
  let shown = 0;
  let timer = 0;
  const update = () => {
    const typing = isTyping(win.document.activeElement);
    // The phone frame has nothing to scroll in the document itself, so any offset left there comes from the keyboard.
    if (!typing && win.scrollY && framed()) win.scrollTo(0, 0);
    const shift = shiftOf(viewport, typing);
    if (shift === shown) return;
    shown = shift;
    if (shift) root.style.setProperty('--vv-shift', `${shift}px`); else root.style.removeProperty('--vv-shift');
  };
  const settle = () => { win.clearTimeout(timer); timer = win.setTimeout(update, SETTLE_MS); };
  for (const type of ['resize', 'scroll']) viewport.addEventListener(type, settle);
  win.document.addEventListener('focusin', update);
  win.document.addEventListener('focusout', () => { for (const ms of [0, 350, 900]) win.setTimeout(update, ms); }); // the keyboard slides away over a moment
}
