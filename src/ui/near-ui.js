// "Mã chỉ trượt 1 điều kiện": the fold under the results that says which condition stops the most stocks, and which ones.
// Computed only while the fold is open. Draws from src/screener/near.js; the score filter plays no part here.
import { nearMiss } from '../screener/near.js';
import { h, describeCondition, formatCondValue, condUnit, refusedNote } from './view.js';

const SHOWN = 30; // per condition, strongest RS first
const fin = (x) => typeof x === 'number' && Number.isFinite(x);
export const nearLabel = (cond, s) => (fin(s.value) ? `${s.t} · ${formatCondValue(cond, s.value)}${condUnit(cond)}${refusedNote(cond, s.value)}` : s.t);

export function mountNear({ box, sum, body, pick }) {
  let chosen = null; // the user's own open/close, kept for the session; null = follow the results
  let last = null;
  let drawn = false; // drawn open: setting box.open also fires `toggle`, which must not compute twice
  const openIds = new Set(); // conditions unfolded or folded by hand, kept across edits
  const closedIds = new Set();

  function group({ cond, stocks }, first) {
    const open = openIds.has(cond.id) || (first && !closedIds.has(cond.id));
    const rest = stocks.length - SHOWN;
    const det = h('details', { class: 'near-group', open: open || null },
      h('summary', null, h('b', null, `+${stocks.length} mã`), h('span', null, describeCondition(cond))),
      h('div', { class: 'chips' }, stocks.slice(0, SHOWN).map((s) => h('button', { class: 'chip', type: 'button', 'data-near': s.t, onclick: () => pick(s.t) }, nearLabel(cond, s)))),
      rest > 0 ? h('p', { class: 'foot' }, `Còn ${rest} mã nữa, trên đây là ${SHOWN} mã có RS cao nhất.`) : null);
    // click, not `toggle`: only what the user does is remembered. det.open is still the old state here.
    det.firstChild.addEventListener('click', () => { (det.open ? closedIds : openIds).add(cond.id); (det.open ? openIds : closedIds).delete(cond.id); });
    return det;
  }
  function draw() {
    drawn = box.open;
    if (!box.open || !last) { sum.textContent = ''; body.replaceChildren(); return; }
    const r = nearMiss(last.dataset, last.conditions, last.base);
    sum.textContent = `${r.total} mã`;
    body.replaceChildren(...(r.total
      ? [h('p', { class: 'foot' }, 'Bỏ một điều kiện dưới đây thì thêm chừng ấy mã khớp. Số cạnh mã là giá trị hiện tại của điều kiện đó.'), ...r.groups.map((g, i) => group(g, i === 0))]
      : [h('p', { class: 'foot' }, 'Không có mã nào chỉ trượt 1 điều kiện: phải nới ít nhất 2 điều kiện mới có thêm mã.')]));
  }
  box.querySelector('summary').addEventListener('click', () => { chosen = !box.open; });
  box.addEventListener('toggle', () => { if (box.open !== drawn) draw(); });

  // rows: how many stocks the conditions let through. `ok` is false while the filter has an error or no data is loaded.
  return function update({ ok, dataset, conditions, base, rows }) {
    const usable = ok && conditions.filter((c) => c.on).length > 1;
    box.hidden = !usable;
    last = usable ? { dataset, conditions, base } : null;
    const want = usable && (chosen ?? rows === 0);
    if (box.open !== want) box.open = want;
    draw();
  };
}
