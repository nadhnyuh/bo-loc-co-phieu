// "Xem N mã ↓": on a phone the result count sits below the preset, filter and condition cards. The button shows the count
// while the results are still below the screen, and takes the reader there. Phone frame only (hidden by CSS on wide screens).
export function mountJump({ btn, target, root }) {
  let below = false;
  let text = '';
  const paint = () => { btn.textContent = text; btn.hidden = !below || !text; };
  const check = () => {
    // On another tab the target has no box at all: never below.
    below = target.getClientRects().length > 0 && target.getBoundingClientRect().top >= root.getBoundingClientRect().bottom;
    paint();
  };
  new IntersectionObserver(check, { root }).observe(target);
  // The first observer says nothing when the target goes from "below" to "on a hidden tab": both are out of sight.
  new ResizeObserver(check).observe(target);
  btn.addEventListener('click', () => {
    target.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth' });
    target.focus({ preventScroll: true });
  });
  // total: how many tickers the results list, null = nothing to look at (locked, or an unfinished condition)
  return (total) => { text = total === null ? '' : total > 0 ? `Xem ${total.toLocaleString('vi-VN')} mã ↓` : 'Không có mã nào khớp ↓'; paint(); };
}
