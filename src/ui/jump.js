// "Xem N mã ↓": on a phone the result count sits below the preset, filter and condition cards. The button shows the count
// while the results are still below the screen, and takes the reader there. Phone frame only (hidden by CSS on wide screens).
export function mountJump({ btn, target, root }) {
  let below = false;
  let text = '';
  const paint = () => { btn.textContent = text; btn.hidden = !below || !text; };
  new IntersectionObserver(([e]) => {
    // On another tab the target has no box at all: its top is then 0, never below.
    below = !e.isIntersecting && e.rootBounds !== null && e.boundingClientRect.top >= e.rootBounds.bottom;
    paint();
  }, { root }).observe(target);
  btn.addEventListener('click', () => {
    target.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth' });
    target.focus({ preventScroll: true });
  });
  // total: how many tickers the results list, null = nothing to look at (locked, or an unfinished condition)
  return (total) => { text = total === null ? '' : total > 0 ? `Xem ${total.toLocaleString('vi-VN')} mã ↓` : 'Không có mã nào khớp ↓'; paint(); };
}
