// How many stocks each set lets through now, worked out one set at a time while the page is idle, so loading and typing stay fast.
import { countSet } from '../screener/near.js';

const FIRST_MS = 400; // let the page draw first
const NEXT_MS = 30;

export function createPresetCounts({ getDataset, getSets, show }) {
  const known = new Map(); // set id -> { key, n, run }
  let forData = null; // the dataset, and whether it had weekly/monthly bars, that `known` was worked out on
  let hadWM = false;
  let run = 0; // goes up with every new dataset: an older count stays on show until its set is counted again
  let timer = 0;
  const keyOf = (p) => JSON.stringify([p.base, p.conditions]);

  function next() {
    timer = 0;
    const dataset = getDataset();
    if (!dataset) return;
    const p = getSets().find((x) => known.get(x.id)?.key !== keyOf(x) || known.get(x.id).run !== run);
    if (!p) return;
    const n = countSet(dataset, p);
    known.set(p.id, { key: keyOf(p), n, run });
    show(p.id, n);
    timer = setTimeout(next, NEXT_MS);
  }
  // Call after anything that may change a count or redraw the buttons: cheap when nothing did.
  return function refresh() {
    const dataset = getDataset();
    if (dataset !== forData || Boolean(dataset?.hasWM) !== hadWM) { if (!dataset) known.clear(); run++; forData = dataset; hadWM = Boolean(dataset?.hasWM); }
    for (const p of getSets()) { const k = known.get(p.id); show(p.id, k?.key === keyOf(p) ? k.n : null); }
    clearTimeout(timer);
    timer = dataset ? setTimeout(next, FIRST_MS) : 0;
  };
}
