// How many entries of each private tab reached a price set by the user: shown as a number on the tab. Pure: no DOM.
import { watchRows } from './watch.js';
import { valuePosition } from './portfolio.js';

export function tabAlerts(personal, quotes) {
  const lots = personal?.positions ?? [];
  const fees = personal?.settings;
  const reached = lots.filter((p) => { const v = valuePosition(p, quotes?.get(p.t) ?? null, fees); return v.stopHit || v.targetHit; });
  return {
    'theo-doi': watchRows(personal?.watch, quotes).filter((r) => r.hitAbove || r.hitBelow).length,
    'danh-muc': new Set(reached.map((p) => p.t)).size,
  };
}
