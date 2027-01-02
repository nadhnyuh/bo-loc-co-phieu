// "Ngành" tab: draws sectorRows(). Text from data reaches the DOM only through h() children.
import { h } from './view.js';
import { sectorRows, sortSectors, unknownCount, GROUPS, WEIGHTS, FAR } from '../dash/sector.js';
import { fin, changeSince, isStaleSeries } from '../dash/stats.js';
import { marketPe, peHistory, foreignByStock } from '../dash/market.js';
import { rrgForSectors, RRG_PHASES } from '../dash/rrg.js';
import { fmtNum, fmtPct, fmtDate } from '../shared/format.js';
import { peHistoryChart } from './charts.js';
import { interactiveChartCard } from './chart-card.js';
import { vnindexAssessment } from '../dash/chart-analysis.js';
import { rrgChart } from './rrg-chart.js';
import { scroller } from './scroller.js';

const HORIZONS = [1, 5, 20, 60];
const FGN_WINS = [1, 5, 20, 60];
const FGN_PREVIEW = 5;
const RRG_TFS = [['d', 'Ngày'], ['w', 'Tuần']];
const RRG_LABEL = Object.fromEntries(RRG_PHASES);
const WEIGHT_NOTE = {
  med: 'Mã điển hình = trung vị: mỗi mã tính như nhau, một mã lớn không kéo lệch được cả ngành.',
  cap: 'Theo vốn hoá = mã càng lớn càng nặng, giống cách tính VN-Index. Vài mã lớn có thể quyết định cả ngành.',
};
const FIRST_TICKERS = 15;
const CHIP = { lead: 'chip good', improve: 'chip accent', weaken: 'chip warn', lag: 'chip bad' };
const LABEL = Object.fromEntries(GROUPS);

// Colour follows the printed sign, so a value that rounds to 0 stays neutral.
const tone = (text) => (text.startsWith('+') ? 'up' : text.startsWith('−') ? 'down' : null);
const signed = (x) => {
  if (!fin(x)) return '—';
  const body = fmtNum(Math.abs(x), 1);
  const sign = body === fmtNum(0, 1) ? '' : x > 0 ? '+' : '−';
  return `${sign}${body} tỉ`;
};
// A lead over the index is a difference of two percentages.
const pts = (x) => (fin(x) ? `${fmtPct(x).replace('%', '')} điểm %` : '—');
const kpi = (label, text, cls) => h('div', { class: 'kpi' },
  h('div', { class: 'k' }, label), h('div', { class: cls ? `v ${cls}` : 'v' }, text));
const empty = (title, text) => h('div', { class: 'empty' }, h('h3', null, title), h('p', null, text));

export function mount(el, ctx) {
  let horizon = 20;
  let weight = 'med';
  let openId = null;
  let backFrom = null;
  let showAll = false;
  let fgnWin = 1;
  let fgnAll = false;
  let rrgTf = 'd';
  let rrgPick = null;
  const openSector = (id, source = null) => {
    openId = id;
    backFrom = source === 'summary' || source === 'rrg' ? { id, source } : null;
    showAll = false;
    draw(`r${id}`, { scrollTo: `r${id}` });
  };
  const unfolded = new Set(); // "Cách đọc" blocks left open: every draw() builds them anew
  const howTo = (key, ...paragraphs) => h('details', {
    class: 'fold', open: unfolded.has(key),
    ontoggle: (e) => { if (e.target.open) unfolded.add(key); else unfolded.delete(key); },
  }, h('summary', null, 'Cách đọc'), paragraphs.map((x) => (x ? h('p', { class: 'foot' }, x) : null)));

  // P/E of the whole market and its recorded history.
  const marketCard = () => {
    const { stocks, session, market } = ctx.dataset();
    const pe = marketPe(stocks);
    const peH = peHistory(market, pe, session?.date);
    const big = kpi('P/E thị trường', fmtNum(pe.v, 1));
    big.className = 'kpi hero';
    return h('div', { class: 'card mkt' },
      h('div', { class: 'card-h' }, 'Thị trường chung'),
      h('div', { class: 'kpis' }, big, kpi('P/E trung vị (mã đứng giữa)', fmtNum(pe.median, 1))),
      h('p', { class: 'foot' },
        `Tính trên ${fmtNum(pe.n)}/${fmtNum(pe.total)} mã HOSE và HNX đang quét`,
        fin(pe.share) ? ` (${fmtNum(pe.share * 100)}% vốn hoá nhóm này)` : '',
        `, gồm cả mã lỗ; trung vị chỉ tính ${fmtNum(pe.nMedian)} mã có lãi.`),
      peH.points.length >= 2
        ? peHistoryChart(peH.points, { avg: peH.avg, label: 'Lịch sử P/E thị trường' })
        : h('p', { class: 'foot' }, `Đã ghi ${fmtNum(peH.points.length)} phiên — cần ít nhất 2 phiên để vẽ biểu đồ lịch sử P/E.`),
      howTo('market', 'P/E = vốn hoá chia lãi 4 quý gần nhất, tức số đồng phải trả cho 1 đồng lãi một năm.'));
  };

  // Per-stock foreign net buy/sell (estimated billion VND).
  const foreignCard = (refs) => {
    const { stocks, session } = ctx.dataset();
    const hasFgn = (stocks ?? []).some((s) => Array.isArray(s.fgn) && s.fgn.length > 0);
    const f = foreignByStock(stocks, { sessions: fgnWin, session: session?.date, limit: 8 });
    const title = h('div', { class: 'card-h' }, f.date ? `Khối ngoại theo mã · ${fmtDate(f.date)}` : 'Khối ngoại theo mã');
    if (!hasFgn) {
      return h('div', { class: 'card fgn' }, title, h('p', { class: 'foot' }, 'Chưa có số liệu khối ngoại theo mã.'));
    }
    const bar = h('div', { class: 'seg', role: 'group', 'aria-label': 'Kỳ thống kê khối ngoại' },
      FGN_WINS.map((n) => (refs[`fgn${n}`] = h('button', {
        type: 'button', 'aria-pressed': String(n === fgnWin),
        onclick: () => { fgnWin = n; draw(`fgn${n}`); },
      }, `${n} phiên`))));
    if (!f.n) {
      return h('div', { class: 'card fgn' }, title, bar, h('p', { class: 'foot' }, 'Chưa có số liệu khối ngoại theo mã.'));
    }
    const maxAbs = Math.max(...f.buys.map((x) => Math.abs(x.v)), ...f.sells.map((x) => Math.abs(x.v)), 1);
    const col = (heading, items, cls, listName) => {
      const list = items.map((x) => x.t);
      return h('div', { class: 'fgn-col' },
        h('h3', { class: `mkt-sub fgn-h fgn-h-${cls}` }, heading),
        items.length
          ? items.map((item) => {
            const abs = Math.abs(item.v);
            const pct = abs > 0 ? Math.max(4, Math.round((abs / maxAbs) * 1000) / 10) : 0;
            return h('button', {
              type: 'button', class: 'fgn-row',
              onclick: () => ctx.openTicker(item.t, { name: listName, list }),
            },
            h('span', { class: 'main' },
              h('span', { class: 'tkr' }, item.t),
              item.ind ? h('span', { class: 'sub' }, item.ind) : null),
            h('span', { class: 'fgn-bar-track', 'aria-hidden': 'true' },
              h('span', { class: `fgn-bar fgn-bar-${cls}`, style: `width:${pct}%` })),
            h('span', { class: `num ${cls}` }, signed(item.v)));
          })
          : h('p', { class: 'foot' }, '—'));
    };
    const hasMore = f.buys.length > FGN_PREVIEW || f.sells.length > FGN_PREVIEW;
    const buys = fgnAll ? f.buys : f.buys.slice(0, FGN_PREVIEW);
    const sells = fgnAll ? f.sells : f.sells.slice(0, FGN_PREVIEW);
    return h('div', { class: 'card fgn' },
      title,
      bar,
      h('div', { class: 'fgn-grid' },
        col('Mua ròng nhiều nhất', buys, 'up', 'Khối ngoại mua ròng'),
        col('Bán ròng nhiều nhất', sells, 'down', 'Khối ngoại bán ròng')),
      hasMore
        ? (refs.fgnMore = h('button', {
          type: 'button', class: 'btn ghost', 'aria-expanded': String(fgnAll),
          onclick: () => { fgnAll = !fgnAll; draw('fgnMore'); },
        }, fgnAll ? 'Thu gọn' : 'Xem thêm'))
        : null,
      h('p', { class: 'foot' }, `Ước tính = KL ròng × giá đóng cửa trên ${fmtNum(f.n)}/${fmtNum(f.total)} mã đang quét, không phải toàn sàn. Chưa có dữ liệu tự doanh.`));
  };

  const summaryCard = (rows, refs, sessionDate = null) => {
    const unranked = rows.filter((r) => !r.group).length;
    const card = h('div', { class: 'card' },
      h('div', { class: 'card-h' }, `Sức mạnh so VN-Index, ${horizon} phiên${sessionDate ? ` · ${fmtDate(sessionDate)}` : ''}`),
      GROUPS.map(([key, label]) => {
        const names = rows.filter((r) => r.group === key);
        return h('div', { class: 'sec-group' },
          h('span', { class: 'sec-glabel' }, label),
          h('span', { class: 'sec-chips' }, names.length ? names.map((r) => h('button', {
            type: 'button', class: `${CHIP[key]} sec-chip-btn`,
            'aria-label': `Mở chi tiết ngành ${r.name}`,
            onclick: () => openSector(r.id, 'summary'),
          }, r.name)) : '—'));
      }),
      h('p', { class: 'foot' }, `Xét ${horizon} và ${FAR[horizon]} phiên.`),
      unranked ? h('p', { class: 'foot' }, `${fmtNum(unranked)} ngành chưa đủ số để xếp nhóm.`) : null,
      howTo('groups', `Dẫn dắt: hơn VN-Index cả hai. Đang lên: chỉ hơn ${horizon} phiên. Hạ nhiệt: chỉ hơn ${FAR[horizon]} phiên. Tụt lại: thua cả hai.`));
    refs.summary = card;
    return card;
  };

  const rrgCard = (dataset, refs) => {
    const items = rrgForSectors(dataset, { timeframe: rrgTf, trail: 5 });
    let rrgDate = null;
    for (const it of items) {
      const d = it.points?.at(-1)?.date;
      if (d && (rrgDate === null || d > rrgDate)) rrgDate = d;
    }
    rrgDate ??= dataset.session?.date ?? null;
    const title = h('div', { class: 'card-h' }, rrgDate ? `Biểu đồ RRG ngành · ${fmtDate(rrgDate)}` : 'Biểu đồ RRG ngành');
    if (!items.length && rrgTf === 'd') {
      return h('div', { class: 'card rrg' }, title, rrgChart([]));
    }
    const tfBar = h('div', { class: 'seg', role: 'group', 'aria-label': 'Khung thời gian RRG' },
      RRG_TFS.map(([tf, label]) => (refs[`rrg${tf}`] = h('button', {
        type: 'button', 'aria-pressed': String(tf === rrgTf),
        onclick: () => { rrgTf = tf; draw(`rrg${tf}`); },
      }, label))));
    const picked = rrgPick !== null ? items.find((x) => x.id === rrgPick) : null;
    const below = picked
      ? h('div', { class: 'rrg-pick' },
        h('div', { class: 'rrg-pick-main' },
          h('strong', { class: 'sec-name' }, picked.name),
          picked.phase ? h('span', { class: CHIP[picked.phase] }, picked.label ?? RRG_LABEL[picked.phase] ?? '—') : null),
        h('div', { class: 'rrg-pick-stats sub' },
          `RS-Ratio ${fin(picked.ratio) ? fmtNum(picked.ratio, 2) : '—'} · RS-Momentum ${fin(picked.mom) ? fmtNum(picked.mom, 2) : '—'}`),
        h('button', { type: 'button', class: 'btn ghost', onclick: () => openSector(picked.id, 'rrg') }, 'Xem chi tiết ngành'))
      : items.length
        ? h('p', { class: 'foot' }, 'Chạm vào một chấm ngành để xem vệt di chuyển và mở nhanh.')
        : null;
    const card = h('div', {
      class: 'card rrg',
      onclick: (e) => {
        if (rrgPick === null) return;
        if (e?.target?.closest?.('button, a, summary, details, .seg, .rrg-pick, .rrg-hit')) return;
        rrgPick = null;
        draw();
      },
    },
    title,
    tfBar,
    rrgChart(items, {
      selectedId: picked?.id ?? null,
      onSelect: (id) => { rrgPick = (id === null || rrgPick === id) ? null : id; draw(); },
      label: 'Biểu đồ RRG các ngành',
    }),
    below,
    howTo('rrg',
      'Bản đồ RRG đặt sức mạnh ngành so với VN-Index quanh tâm 100: trục ngang là mức mạnh/yếu hiện tại (RS-Ratio), trục dọc là đà tăng/giảm tốc (RS-Momentum).',
      'Bốn vùng gồm Dẫn sóng (trên phải: khoẻ và còn khoẻ thêm), Hạ nhiệt (dưới phải: khoẻ nhưng chậm lại), Suy yếu (dưới trái: yếu và chưa bật) và Tăng nhiệt (trên trái: đang yếu nhưng hồi lên).'));
    refs.rrg = card;
    return card;
  };

  const horizonBar = () => h('div', { class: 'seg', role: 'group', 'aria-label': 'Khoảng thời gian' },
    HORIZONS.map((n) => h('button', {
      type: 'button', 'aria-pressed': String(n === horizon),
      onclick: () => { horizon = n; draw(`h${n}`); },
    }, `${n} phiên`)));

  const weightBar = () => h('div', { class: 'seg', role: 'group', 'aria-label': 'Cách tính cả ngành' },
    WEIGHTS.map(([w, label]) => h('button', {
      type: 'button', 'aria-pressed': String(w === weight),
      onclick: () => { weight = w; draw(`w${w}`); },
    }, label)));

  const tickerList = (r, refs) => {
    const { stocks, market, session } = ctx.dataset();
    const byTicker = new Map(stocks.map((s) => [s.t, s.d]));
    const change = (d) => (isStaleSeries(d, session?.date) ? null : changeSince(d, market?.vnindex, horizon));
    const list = sortSectors(r.tickers.map((t) => ({ name: t, v: change(byTicker.get(t)) })), 'v');
    const shown = showAll ? list : list.slice(0, FIRST_TICKERS);
    return h('div', { class: 'sec-tickers' },
      shown.map(({ name, v }) => {
        const text = fmtPct(v);
        return h('button', { type: 'button', class: 'btn sec-tkr', onclick: () => ctx.openTicker(name, { name: r.name, list: list.map((x) => x.name) }) },
          h('span', { class: 'tkr' }, name), h('span', { class: tone(text) }, text));
      }),
      list.length > shown.length
        ? (refs.more = h('button', { type: 'button', class: 'btn ghost', onclick: () => { showAll = true; draw(); } },
          `Xem thêm ${fmtNum(list.length - shown.length)} mã`))
        : null);
  };

  const detail = (r, refs) => {
    const pct = (label, x) => { const text = fmtPct(x); return kpi(label, text, tone(text)); };
    const points = (label, x) => { const text = pts(x); return kpi(label, text, tone(text)); };
    const money = (label, x) => { const text = signed(x); return kpi(label, text, tone(text)); };
    const scrollBehavior = () => (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth');
    const backTarget = backFrom?.id === r.id ? backFrom.source : null;
    return h('div', { class: 'sec-detail' },
      backTarget ? h('button', {
        type: 'button', class: 'btn sec-back-btn',
        'aria-label': backTarget === 'rrg' ? 'Quay lại Biểu đồ RRG ngành' : 'Quay lại Sức mạnh so VN-Index',
        onclick: () => { refs[backTarget]?.scrollIntoView?.({ block: 'start', behavior: scrollBehavior() }); },
      }, backTarget === 'rrg' ? '‹ Biểu đồ RRG' : '‹ Sức mạnh ngành') : null,
      h('div', { class: 'kpis' },
        HORIZONS.map((n) => pct(`${n} phiên`, r.by[weight].c[n])),
        WEIGHTS.map(([w, label]) => points(`So VN-Index ${horizon} phiên, ${label.toLowerCase()}`, r.by[w].rel[horizon])),
        kpi('Mã trên MA50', fin(r.breadth) ? `${fmtNum(r.breadth)}%` : '—'),
        kpi('GTGD 5 phiên / 20 phiên', fin(r.flow) ? `${fmtNum(r.flow, 2)} lần` : '—'),
        money('Khối ngoại 5 phiên', r.f5),
        money('Khối ngoại 20 phiên', r.f20)),
      r.stale ? h('p', { class: 'foot' }, `${fmtNum(r.stale)} mã không có giá phiên này (ngừng giao dịch hoặc không khớp lệnh), không tính vào các số trên.`) : null,
      tickerList(r, refs),
      h('button', { type: 'button', class: 'btn primary', onclick: () => ctx.filterIndustry(r.id, r.name) }, 'Lọc trong ngành này'));
  };

  const item = (r, max, refs) => {
    const value = r.v;
    const text = fmtPct(value);
    const lead = pts(r.rel);
    const open = r.id === openId;
    const width = fin(value) && max > 0 ? Math.round((Math.abs(value) / max) * 1000) / 10 : 0;
    const button = h('button', {
      type: 'button', class: 'rowi sec-row', 'aria-expanded': String(open),
      onclick: () => { openId = open ? null : r.id; backFrom = null; showAll = false; draw(`r${r.id}`); },
    },
    h('span', { class: 'main' },
      h('span', { class: 'sec-name' }, r.name),
      h('span', { class: 'sub' }, `${fmtNum(r.count)} mã `, r.group ? h('span', { class: CHIP[r.group] }, LABEL[r.group]) : null)),
    h('span', { class: 'end' }, h('span', { class: tone(text) ? `num ${tone(text)}` : 'num' }, text),
      h('span', { class: 'sub' }, 'So VN-Index ', h('span', { class: tone(lead) }, lead.replace(' điểm %', '')))),
    h('span', { class: 'dbar', 'aria-hidden': 'true' },
      h('span', { class: value < 0 ? 'dbar-fill down' : 'dbar-fill up', style: `--x:${width}%` })));
    refs[`r${r.id}`] = button;
    return h('div', { class: 'sec-item' }, button, open ? detail(r, refs) : null);
  };

  // `focus`: key of the control to give the keyboard focus back to after redrawing.
  function draw(focus, opts) {
    const s = typeof getComputedStyle === 'function' ? scroller() : null;
    const y = s?.scrollTop;
    const dataset = ctx.dataset();
    if (!dataset) {
      el.replaceChildren(empty('Chưa có dữ liệu', 'Mở khoá dữ liệu bằng mật khẩu để xem các ngành.'));
      return;
    }
    const rows = sectorRows(dataset);
    const refs = {};
    const vni = vnindexAssessment(dataset);
    const marketEl = marketCard();
    const vnindexCard = vni ? interactiveChartCard({
      ticker: 'VN-Index',
      daily: vni.stock.d,
      weekly: vni.stock.w,
      monthly: vni.stock.m,
      assessment: vni.assessment,
      isIndex: true,
      titlePrefix: 'VN-Index',
    }) : null;
    const foreignEl = foreignCard(refs);
    const secMap = new Map();
    const at = (key, node) => { if (node) { node.setAttribute?.('data-sec', key); secMap.set(key, node); } return node; };
    const scrollBehavior = () => (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth');

    let jumpBar = null;
    let activeBack = null;
    const removeBack = () => {
      if (!activeBack) return;
      const { node, parent } = activeBack;
      if (typeof node.remove === 'function') node.remove();
      else if (Array.isArray(parent?.children)) {
        const idx = parent.children.indexOf(node);
        if (idx >= 0) parent.children.splice(idx, 1);
      }
      activeBack = null;
    };
    const buildJump = (sections) => {
      const go = (key) => {
        const target = secMap.get(key);
        if (!target) return;
        removeBack();
        const back = h('button', {
          type: 'button', class: 'btn sec-back-btn jump-back',
          'aria-label': 'Quay lại thanh mục lục đầu trang',
          onclick: () => {
            removeBack();
            jumpBar?.scrollIntoView?.({ block: 'start', behavior: scrollBehavior() });
            (jumpBar?.querySelector?.('button') ?? jumpBar?.children?.[0])?.focus?.({ preventScroll: true });
          },
        }, '‹ Lên đầu');
        if (typeof target.insertBefore === 'function') target.insertBefore(back, target.firstChild ?? null);
        else if (Array.isArray(target.children)) target.children.unshift(back);
        activeBack = { node: back, parent: target };
        target.setAttribute?.('tabindex', '-1');
        target.focus?.({ preventScroll: true });
        target.scrollIntoView?.({ block: 'start', behavior: scrollBehavior() });
      };
      jumpBar = h('div', { class: 'jump', role: 'group', 'aria-label': 'Đi nhanh tới mục' },
        sections.map(([key, label]) => h('button', { class: 'chip', type: 'button', 'data-jump': key, onclick: () => go(key) }, label)));
      return jumpBar;
    };

    const overview = [
      at('thi-truong', marketEl),
      vnindexCard ? at('vnindex', vnindexCard) : null,
      at('khoi-ngoai', foreignEl),
    ].filter(Boolean);
    const baseSections = [
      ['thi-truong', 'Thị trường'],
      ...(vnindexCard ? [['vnindex', 'VN-Index']] : []),
      ['khoi-ngoai', 'Khối ngoại'],
    ];

    if (!rows.length) {
      el.replaceChildren(buildJump(baseSections), ...overview, empty('Chưa có dữ liệu ngành', 'Sẽ có sau lần quét cơ bản tiếp theo.'));
      if (s && y !== undefined) s.scrollTop = y;
      if (focus) refs[focus]?.focus?.({ preventScroll: true });
      return;
    }
    const view = rows.map((r) => ({ ...r, v: r.by[weight].c[horizon], rel: r.by[weight].rel[horizon], group: r.by[weight].group[horizon] }));
    const sorted = sortSectors(view, 'v');
    const max = Math.max(0, ...sorted.map((r) => r.v).filter(fin).map(Math.abs));
    const unknown = unknownCount(dataset);
    const bar = horizonBar();
    const weights = weightBar();
    HORIZONS.forEach((n, i) => { refs[`h${n}`] = bar.children[i]; });
    WEIGHTS.forEach(([w], i) => { refs[`w${w}`] = weights.children[i]; });
    const sumEl = at('suc-manh', summaryCard(sorted, refs, dataset.session?.date));
    const rrgEl = at('rrg', rrgCard(dataset, refs));
    const listEl = at('danh-sach', h('div', { class: 'card' }, h('div', { class: 'rows' }, sorted.map((r) => item(r, max, refs)))));
    const allSections = [
      ...baseSections,
      ['suc-manh', 'Sức mạnh'],
      ['rrg', 'RRG'],
      ['danh-sach', 'Danh sách'],
    ];
    el.replaceChildren(
      buildJump(allSections),
      ...overview,
      bar,
      weights,
      sumEl,
      rrgEl,
      listEl,
      h('p', { class: 'foot' },
        `Tính trên ${fmtNum(dataset.stocks.length)} mã đang quét, chia theo ngành, không phải toàn thị trường.`,
        unknown ? ` ${fmtNum(unknown)} mã chưa rõ ngành, không tính.` : null),
      howTo('list', WEIGHT_NOTE[weight]));
    if (s && y !== undefined) s.scrollTop = y;
    if (focus) refs[focus]?.focus?.({ preventScroll: true });
    if (opts?.scrollTo) {
      refs[opts.scrollTo]?.scrollIntoView?.({ block: 'start', behavior: scrollBehavior() });
    }
  }

  return { render: () => draw() };
}
