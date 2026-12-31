import { test } from 'node:test';
import assert from 'node:assert/strict';
import { foreignLastDate, renderForeign } from '../../src/ui/view.js';
import { planRun, CRON_BACKUP } from '../../scanner/schedule.mjs';
import { runDaily, runForeign } from '../../scanner/daily.mjs';
import { receivableSurge, riskFlags } from '../../src/dash/flags.js';
import { tickerNotes } from '../../src/screener/comment.js';
import { tickerJournalHistory } from '../../src/dash/journal.js';
import { aiBriefText } from '../../src/dash/ticker.js';

function fakeDom() {
  class N {
    constructor(tag = '') { this.tag = tag; this.children = []; this.attrs = {}; this.className = ''; this.on = {}; this.hidden = false; }
    setAttribute(k, v) { this.attrs[k] = v; }
    addEventListener(k, f) { this.on[k] = f; }
    append(...k) { this.children.push(...k); }
    replaceChildren(...k) { this.children = k; }
    querySelector() { return null; }
  }
  class T extends N { constructor(t) { super('#text'); this.text = t; } }
  globalThis.Node = N;
  globalThis.document = { createElement: (tag) => new N(tag), createTextNode: (t) => new T(t) };
}
const textOf = (n) => (n.text ?? '') + (n.children || []).map(textOf).join('');

test('foreignLastDate and renderForeign show latest session date in summary', () => {
  fakeDom();
  const f = { ex: { HOSE: [[20261229, 10], [20261230, -5]] }, ind: { 8300: [[20261231, 2]] } };
  assert.equal(foreignLastDate(f), '2026-12-31');
  assert.equal(foreignLastDate(null), null);
  const el = document.createElement('div');
  renderForeign(el, [{ label: 'HOSE', sum: -5 }], 20, null, '2026-12-30');
  assert.match(textOf(el), /Khối ngoại mua\/bán ròng \(tỉ đồng\) · 30\/12\/2026/);
  renderForeign(el, [{ label: 'HOSE', sum: -5 }], 20, null, null);
  assert.match(textOf(el), /Khối ngoại mua\/bán ròng \(tỉ đồng\)Số phiên/);
});

test('schedule: backup_catch_up triggers when fgnFresh is below COMPLETE_RATIO', () => {
  const nowMs = Date.UTC(2026, 11, 31, 12, 10); // 19:10 ICT
  const base = { session: '2026-12-31', closed: true, universe: 100, loaded: 100, fresh: 100, fgnOk: 100, fgnTotal: 100 };
  const staleFgn = planRun({ event: 'schedule', cron: CRON_BACKUP, nowMs, manifest: { ...base, fgnFresh: 0 }, sessionIso: '2026-12-31', today: '2026-12-31' });
  assert.equal(staleFgn.reason, 'backup_catch_up');
  assert.equal(staleFgn.doDaily, true);

  const freshFgn = planRun({ event: 'schedule', cron: CRON_BACKUP, nowMs, manifest: { ...base, fgnFresh: 99 }, sessionIso: '2026-12-31', today: '2026-12-31' });
  assert.equal(freshFgn.reason, 'backup_already_done');
  assert.equal(freshFgn.renewOnly, true);
});

test('daily/foreign: tickerForeignFresh distinguishes stale-date fgn from current-session fgn', async () => {
  const bar = (dates) => ({ date: dates, open: dates.map(() => 10), high: dates.map(() => 11), low: dates.map(() => 9), close: dates.map(() => 10), volume: dates.map(() => 1e6) });
  const vn = bar(['2026-12-30', '2026-12-31']);
  const client = {
    async candles() { return vn; },
    async snapshot(ex) { return ex === 'HOSE' ? [{ t: 'AAA', ex: 'HOSE', val: 50e9, mc: 1e12 }] : []; },
    async foreignVal() { return { data: [{ t: '30/12/26', v: 1e9 }] }; },
    async volumeForeign() { return { listVolumeForeignInfoDto: [{ dateReport: '30/12/2026', netForeignVol: 100000 }] }; },
  };
  const r1 = await runDaily({ client, nowMs: Date.UTC(2026, 11, 31, 10, 0), sleep: async () => {} });
  assert.equal(r1.tickerForeignOk, 1);
  assert.equal(r1.tickerForeignFresh, 0);

  const client2 = {
    ...client,
    async volumeForeign() {
      return {
        listVolumeForeignInfoDto: [
          { dateReport: '30/12/2026', netForeignVol: 100000 },
          { dateReport: '31/12/2026', netForeignVol: 200000 },
        ],
      };
    },
  };
  const r2 = await runForeign({ client: client2, prev: { stocks: r1.stocks, market: r1.market }, sleep: async () => {} });
  assert.equal(r2.tickerForeignOk, 1);
  assert.equal(r2.tickerForeignFresh, 1);
});

test('flags: receivableSurge flags company when dRec >= 90 and jumps >= 30% vs prior 4Q avg, ignores bank/finance', () => {
  const f = { indId: '2700', gq: { dRec: [120, 80, 75, 85, 80] } };
  const hit = receivableSurge(f);
  assert.ok(hit && hit.now === 120 && hit.pct >= 30);
  const flags = riskFlags({ f });
  assert.ok(flags.some((x) => x.id === 'rec' && /Phải thu tăng nhanh/.test(x.label)));

  // Below 90 days -> no flag
  assert.equal(receivableSurge({ gq: { dRec: [85, 50, 50, 50, 50] } }), null);
  // Bank -> ignored
  assert.equal(riskFlags({ f: { indId: '8300', gq: { dRec: [150, 80, 80, 80, 80] } } }).some((x) => x.id === 'rec'), false);
});

test('comment: dynamic gross margin trend and ROE DuPont notes with custom max', () => {
  const close = Array.from({ length: 60 }, () => 50000);
  const date = Array.from({ length: 60 }, (_, i) => new Date(Date.UTC(2026, 9, 1 + i)).toISOString().slice(0, 10));
  const baseStock = {
    t: 'ABC', ex: 'HOSE',
    d: { date, open: close, high: close, low: close, close, volume: close.map(() => 100000) },
  };

  // Expanding gross margin + high quality ROE (thick net margin, low debt)
  const good = {
    ...baseStock,
    f: { indId: '9500', roe: 22, roa: 14, netMargin: 18, debtEq: 0.3, gq: { gm: [32, 31, 29, 28, 27, 27, 26, 26] } },
  };
  const goodNotes = tickerNotes({ stock: good, dataset: {}, max: 5 });
  assert.ok(goodNotes.some((x) => /Biên gộp đang mở rộng/.test(x)), goodNotes.join('|'));
  assert.ok(goodNotes.some((x) => /biên ròng dày.*nợ thấp/.test(x)), goodNotes.join('|'));

  // Contracting gross margin + leveraged ROE
  const lever = {
    ...baseStock,
    f: { indId: '2300', roe: 18, roa: 4.5, netMargin: 6, debtEq: 2.1, gq: { gm: [15, 16, 18, 19, 20, 20, 21, 21] } },
  };
  const leverNotes = tickerNotes({ stock: lever, dataset: {}, max: 5 });
  assert.ok(leverNotes.some((x) => /Biên gộp đang thu hẹp/.test(x)), leverNotes.join('|'));
  assert.ok(leverNotes.some((x) => /đòn bẩy nợ lớn/.test(x)), leverNotes.join('|'));

  // High turnover ROE
  const turn = {
    ...baseStock,
    f: { indId: '5300', roe: 20, roa: 12, netMargin: 5.2, debtEq: 0.4 },
  };
  const turnNotes = tickerNotes({ stock: turn, dataset: {}, max: 5 });
  assert.ok(turnNotes.some((x) => /vòng quay tài sản nhanh/.test(x)), turnNotes.join('|'));
});

test('journal: tickerJournalHistory returns recent preset hits newest first', () => {
  const j = {
    v: 1,
    sets: {
      a: { name: 'VCP', base: {}, conditions: [] },
      b: { name: 'Breakout T+', base: {}, conditions: [] },
    },
    days: [
      { s: '2026-12-29', hits: { a: { t: 'FPT MWG' }, b: { t: 'SSI' } } },
      { s: '2026-12-30', hits: { a: { t: 'MWG' }, b: { t: 'FPT' } } },
      { s: '2026-12-31', hits: { a: { t: 'FPT' }, b: { t: 'FPT HPG' } } },
    ],
  };
  const h = tickerJournalHistory(j, 'FPT', { sessions: 30 });
  assert.equal(h.checked, 3);
  assert.deepEqual(h.entries, [
    { date: '2026-12-31', sets: ['VCP', 'Breakout T+'] },
    { date: '2026-12-30', sets: ['Breakout T+'] },
    { date: '2026-12-29', sets: ['VCP'] },
  ]);
  const none = tickerJournalHistory(j, 'VCB', { sessions: 2 });
  assert.equal(none.checked, 2);
  assert.deepEqual(none.entries, []);
  assert.equal(tickerJournalHistory(null, 'FPT'), null);
});

test('aiBriefText: generates clean Markdown dossier with critical prompt and no NaN/undefined', () => {
  const close = Array.from({ length: 60 }, (_, i) => 50000 + i * 200);
  const date = Array.from({ length: 60 }, (_, i) => new Date(Date.UTC(2026, 9, 1 + i)).toISOString().slice(0, 10));
  const stock = {
    t: 'FPT', ex: 'HOSE', mc: 180e12,
    d: { date, open: close, high: close, low: close, close, volume: close.map(() => 2e6) },
    fgn: [[20261230, 15.5], [20261231, 20.2]],
    f: {
      name: 'CTCP FPT', ind: 'Công nghệ Thông tin', indId: '9500',
      pe: 18.5, pb: 4.2, roe: 25.1, roa: 12.3, roic: 21.0, grossMargin: 38.2, netMargin: 14.5,
      debtEq: 0.45, netDebtEq: -0.1, cfo: 11000, fcf: 7500, cfoProfit: 1.2,
      yr: { profit: [8500] }, cagr: { profit: [20, 21, 22] },
      gq: { last: { y: 2026, q: 3 }, profit: [22, 20, 19, 18], revenue: [18, 17, 16, 15], roe: [25, 24, 24, 23], gm: [38, 37, 36, 35] },
    },
  };
  const ds = { session: { date: date.at(-1), closed: true }, stocks: [stock], market: { vnindex: { date, close: date.map(() => 1250) } } };
  const text = aiBriefText(stock, ds, {
    notes: ['Biên gộp đang mở rộng.'],
    history: { checked: 10, entries: [{ date: '2026-12-31', sets: ['Tăng trưởng sạch'] }] },
  });
  assert.match(text, /# Hồ sơ cổ phiếu FPT/);
  assert.match(text, /BCTC Q3\/26/);
  assert.match(text, /Lịch sử lọt bộ lọc \(10 phiên gần nhất\)/);
  assert.match(text, /Yêu cầu phân tích phản biện/);
  assert.match(text, /Không đưa giá mục tiêu.*không khuyến nghị mua\/bán/i);
  assert.doesNotMatch(text, /\bundefined\b|\bNaN\b/);
});
