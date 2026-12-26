// "Ngành" tab: draws sectorRows(). Text from data reaches the DOM only through h() children.
import { h } from './view.js';
import { sectorRows, sortSectors, unknownCount, GROUPS, WEIGHTS, FAR } from '../dash/sector.js';
import { fin, changeSince, isStaleSeries } from '../dash/stats.js';
import { marketPe, breadthMa, moneyFlow, recentFlow, flowStatus, FLOW_SESSIONS } from '../dash/market.js';
import { fmtNum, fmtPct, fmtDate } from '../shared/format.js';
import { shareChart } from './charts.js';
import { scroller } from './scroller.js';

const HORIZONS = [1, 5, 20, 60];
const MAS = [20, 50, 200];
const WEIGHT_NOTE = {
  med: 'Mã điển hình = trung vị: mỗi mã tính như nhau, một mã lớn không kéo lệch được cả ngành.',
  cap: 'Theo vốn hoá = mã càng lớn càng nặng, giống cách tính VN-Index. Vài mã lớn có thể quyết định cả ngành.',
};
const FIRST_TICKERS = 15;
const FIRST_FLOWS = 5;
const ONE_STOCK = 50; // % of a sector's value in one stock, from which the row says so
const CHIP = { lead: 'chip good', improve: 'chip', weaken: 'chip warn', lag: 'chip bad' };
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
  let showAll = false;
  let ma = 50;
  let allFlows = false;
  const unfolded = new Set(); // "Cách đọc" blocks left open: every draw() builds them anew
  const howTo = (key, ...paragraphs) => h('details', {
    class: 'fold', open: unfolded.has(key),
    ontoggle: (e) => { if (e.target.open) unfolded.add(key); else unfolded.delete(key); },
  }, h('summary', null, 'Cách đọc'), paragraphs.map((x) => (x ? h('p', { class: 'foot' }, x) : null)));

  // P/E of the whole market and the share of stocks above their moving average. `refs`: controls to refocus.
  const marketCard = (refs) => {
    const { stocks, session } = ctx.dataset();
    const pe = marketPe(stocks);
    const points = breadthMa(stocks, { n: ma, session: session?.date });
    const now = points[points.length - 1];
    const bar = h('div', { class: 'seg', role: 'group', 'aria-label': 'Đường trung bình' },
      MAS.map((n) => (refs[`ma${n}`] = h('button', {
        type: 'button', 'aria-pressed': String(n === ma), onclick: () => { ma = n; draw(`ma${n}`); },
      }, `MA${n}`))));
    const big = kpi('P/E thị trường', fmtNum(pe.v, 1));
    big.className = 'kpi hero';
    return h('div', { class: 'card mkt' },
      h('div', { class: 'card-h' }, 'Thị trường chung'),
      h('div', { class: 'kpis' }, big, kpi('P/E trung vị (mã đứng giữa)', fmtNum(pe.median, 1))),
      h('p', { class: 'foot' },
        `Tính trên ${fmtNum(pe.n)}/${fmtNum(pe.total)} mã HOSE và HNX đang quét`,
        fin(pe.share) ? ` (${fmtNum(pe.share * 100)}% vốn hoá nhóm này)` : '',
        `, gồm cả mã lỗ; trung vị chỉ tính ${fmtNum(pe.nMedian)} mã có lãi. Lịch sử P/E mới được ghi từ nay nên chưa so được cao hay thấp.`),
      h('h3', { class: 'mkt-sub' }, 'Số mã trên đường trung bình'),
      bar,
      now ? shareChart(points, { label: `Số mã trên MA${ma}` }) : h('p', { class: 'foot' }, `Chưa đủ giá để tính MA${ma}.`),
      howTo('market', 'P/E = vốn hoá chia lãi 4 quý gần nhất, tức số đồng phải trả cho 1 đồng lãi một năm.',
        `Trên vạch 50%: quá nửa số mã đang cao hơn giá trung bình ${ma} phiên, đà tăng lan rộng. Dưới 50%: phần đông đang yếu, dù chỉ số có thể vẫn tăng. Quá khứ tính lại trên các mã đang quét hôm nay.`));
  };

  // How busy trading was this session. Says what the numbers are not: they do not show money going in or out.
  const flowCard = (refs) => {
    const { stocks, session, market } = ctx.dataset();
    const when = { calendar: market?.vnindex?.date, session: session?.date };
    const f = moneyFlow(stocks, when);
    const bn = (x, d = 0) => (fin(x) ? `${fmtNum(x / 1e9, d)} tỉ` : '—');
    const times = (x) => (fin(x) ? `${fmtNum(x, 2)} lần` : '—');
    const share = (x) => (fin(x) ? `${fmtNum(x)}%` : '—');
    const title = h('div', { class: 'card-h' }, f.date ? `Dòng tiền phiên ${fmtDate(f.date)}` : 'Dòng tiền');
    if (!f.n) return h('div', { class: 'card flow' }, title, h('p', { class: 'foot' }, `Chưa đủ giá ${FLOW_SESSIONS} phiên để so.`));
    const sessText = session?.closed === true ? 'Đóng cửa' : session?.closed === false ? 'Trong phiên' : null;
    const st = flowStatus(f);
    const segs = [['up', f.up], ['flat', f.flat], ['down', f.down]].filter(([, p]) => fin(p) && p > 0);
    const col = (cls, label, count, val, pct) => h('div', { class: `flow-col ${cls}` },
      h('div', { class: 'flow-col-h' }, h('span', { class: `flow-dot ${cls}`, 'aria-hidden': 'true' }), `${label} · ${fmtNum(count)} mã`),
      h('div', { class: 'flow-col-v' }, bn(val)),
      h('div', { class: 'flow-col-p' }, share(pct)));
    const vsText = fin(f.vsAvg) ? fmtPct(f.vsAvg, 0) : null;
    const vsTone = vsText ? tone(vsText) : null;
    const tiltLabel = { up: 'dồn vào mã tăng', down: 'dồn vào mã giảm', even: 'phân bổ khá đều' };
    const tiltCls = { up: 'up', down: 'down', even: 'sub' };
    const past = recentFlow(stocks, when);
    const shown = allFlows ? f.sectors : f.sectors.slice(0, FIRST_FLOWS);
    return h('div', { class: 'card flow' },
      h('div', { class: 'flow-top' }, title, sessText ? h('span', { class: 'flow-sess' }, sessText) : null),
      st ? h('div', { class: 'flow-status' },
        h('strong', { class: st.tone === 'up' || st.tone === 'down' ? st.tone : null }, st.title),
        h('span', { class: 'sub' }, ` · ${st.sub}`)) : null,
      segs.length ? h('div', { class: 'flow-bar', 'aria-hidden': 'true' },
        segs.map(([cls, p]) => h('span', { class: `flow-seg ${cls}`, style: `flex:${p} 1 0` }))) : null,
      h('div', { class: 'flow-cols' },
        col('up', 'Tăng', f.upN, f.upValue, f.up),
        col('flat', 'Đứng', f.flatN, f.flatValue, f.flat),
        col('down', 'Giảm', f.downN, f.downValue, f.down)),
      h('div', { class: 'flow-rows' },
        h('div', { class: 'flow-row' },
          h('span', { class: 'flow-k' }, 'GT giao dịch'),
          h('span', { class: 'flow-v' },
            h('strong', { class: 'flow-num' }, bn(f.value)),
            vsText ? h('span', { class: vsTone ? `flow-vs ${vsTone}` : 'flow-vs' }, `${vsText} so TB${FLOW_SESSIONS}`) : null)),
        h('div', { class: 'flow-row' },
          h('span', { class: 'flow-k' }, 'GT TB mỗi mã'),
          h('span', { class: 'flow-v' },
            h('span', { class: 'flow-avg' }, h('span', { class: 'up' }, bn(f.avgUp, 1)), ' · ', h('span', { class: 'down' }, bn(f.avgDown, 1))),
            f.tilt ? h('span', { class: `flow-tilt ${tiltCls[f.tilt]}` }, tiltLabel[f.tilt]) : null))),
      past.length > 1
        ? h('p', { class: 'foot flow-past' }, `${past.length} phiên gần đây, cũ → mới: ${past.map((x) => (fin(x.ratio) ? fmtNum(x.ratio, 2) : '—')).join(' · ')} lần.`)
        : null,
      session?.closed === false ? h('p', { class: 'foot' }, 'Phiên này chưa đóng cửa nên giá trị còn tăng, chưa so được với các phiên trước.') : null,
      shown.length ? (refs.flowsHead = h('h3', { class: 'mkt-sub', tabindex: '-1' }, 'Từng ngành so với mức quen thuộc')) : null,
      h('div', { class: 'rows' }, shown.map((r) => h('div', { class: 'rowi' },
        h('span', { class: 'main' }, h('span', { class: 'sec-name' }, r.name),
          h('span', { class: 'sub' }, `${bn(r.value)} · tăng ${share(r.up)}, giảm ${share(r.down)}`),
          r.top?.share >= ONE_STOCK ? h('span', { class: 'sub' }, `${r.top.t} chiếm ${share(r.top.share)} giá trị ngành`) : null),
        h('span', { class: 'end' }, h('span', { class: 'num' }, times(r.ratio)))))),
      f.sectors.length > shown.length
        ? h('button', { type: 'button', class: 'btn ghost', onclick: () => { allFlows = true; draw(); } },
          `Xem thêm ${fmtNum(f.sectors.length - shown.length)} ngành`)
        : null,
      h('p', { class: 'foot' }, `GTGD ước tính (giá đóng cửa × khối lượng) trên ${fmtNum(f.n)}/${fmtNum(f.total)} mã đang quét có giao dịch phiên này và đủ ${FLOW_SESSIONS} phiên trước đó; không tách khớp lệnh và thoả thuận. Tăng, giảm so với giá đóng cửa phiên trước.`),
      howTo('flow', `Số dương so TB${FLOW_SESSIONS} (hay trên 1 lần) là giao dịch sôi động hơn mức quen thuộc, không phải tiền đang vào: lệnh nào cũng có người mua và người bán.`,
        f.sectors.some((r) => r.small) ? 'Ngành thường chiếm dưới 1% giá trị giao dịch xếp cuối, vì vài tỉ cũng làm số lần nhảy mạnh.' : null));
  };

  const summaryCard = (rows) => {
    const unranked = rows.filter((r) => !r.group).length;
    return h('div', { class: 'card' },
      h('div', { class: 'card-h' }, `Sức mạnh so VN-Index, ${horizon} phiên`),
      GROUPS.map(([key, label]) => {
        const names = rows.filter((r) => r.group === key);
        return h('div', { class: 'sec-group' },
          h('span', { class: 'sec-glabel' }, label),
          h('span', { class: 'sec-chips' }, names.length ? names.map((r) => h('span', { class: CHIP[key] }, r.name)) : '—'));
      }),
      h('p', { class: 'foot' }, `Xét ${horizon} và ${FAR[horizon]} phiên.`),
      unranked ? h('p', { class: 'foot' }, `${fmtNum(unranked)} ngành chưa đủ số để xếp nhóm.`) : null,
      howTo('groups', `Dẫn dắt: hơn VN-Index cả hai. Đang lên: chỉ hơn ${horizon} phiên. Suy yếu: chỉ hơn ${FAR[horizon]} phiên. Tụt lại: thua cả hai.`));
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
    return h('div', { class: 'sec-detail' },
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
      onclick: () => { openId = open ? null : r.id; showAll = false; draw(`r${r.id}`); },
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
  function draw(focus) {
    const s = typeof getComputedStyle === 'function' ? scroller() : null;
    const y = s?.scrollTop;
    const dataset = ctx.dataset();
    if (!dataset) {
      el.replaceChildren(empty('Chưa có dữ liệu', 'Mở khoá dữ liệu bằng mật khẩu để xem các ngành.'));
      return;
    }
    const rows = sectorRows(dataset);
    const refs = {};
    const overview = [marketCard(refs), flowCard(refs)];
    if (!rows.length) {
      el.replaceChildren(...overview, empty('Chưa có dữ liệu ngành', 'Sẽ có sau lần quét cơ bản tiếp theo.'));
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
    el.replaceChildren(
      ...overview,
      bar,
      weights,
      summaryCard(sorted),
      h('div', { class: 'card' }, h('div', { class: 'rows' }, sorted.map((r) => item(r, max, refs)))),
      h('p', { class: 'foot' },
        `Tính trên ${fmtNum(dataset.stocks.length)} mã đang quét, chia theo ngành, không phải toàn thị trường.`,
        unknown ? ` ${fmtNum(unknown)} mã chưa rõ ngành, không tính.` : null),
      howTo('list', WEIGHT_NOTE[weight]));
    if (s && y !== undefined) s.scrollTop = y;
    if (focus) refs[focus]?.focus?.({ preventScroll: true });
  }

  return { render: () => draw() };
}
