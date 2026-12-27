// "Ngành" tab: draws sectorRows(). Text from data reaches the DOM only through h() children.
import { h } from './view.js';
import { sectorRows, sortSectors, unknownCount, GROUPS, WEIGHTS, FAR } from '../dash/sector.js';
import { fin, changeSince, isStaleSeries } from '../dash/stats.js';
import { marketPe, breadthMa, moneyFlow, recentFlow, flowStatus, flowHistory, foreignByStock, FLOW_SESSIONS } from '../dash/market.js';
import { rrgForSectors, RRG_PHASES } from '../dash/rrg.js';
import { fmtNum, fmtPct, fmtDate } from '../shared/format.js';
import { shareChart } from './charts.js';
import { rrgChart } from './rrg-chart.js';
import { scroller } from './scroller.js';

const HORIZONS = [1, 5, 20, 60];
const MAS = [20, 50, 200];
const FGN_WINS = [1, 5, 20, 60];
const RRG_TFS = [['d', 'Ngày'], ['w', 'Tuần']];
const RRG_LABEL = Object.fromEntries(RRG_PHASES);
const WEIGHT_NOTE = {
  med: 'Mã điển hình = trung vị: mỗi mã tính như nhau, một mã lớn không kéo lệch được cả ngành.',
  cap: 'Theo vốn hoá = mã càng lớn càng nặng, giống cách tính VN-Index. Vài mã lớn có thể quyết định cả ngành.',
};
const FIRST_TICKERS = 15;
const FIRST_FLOWS = 5;
const ONE_STOCK = 50; // % of a sector's value in one stock, from which the row says so
const CHIP = { lead: 'chip good', improve: 'chip', weaken: 'chip warn', lag: 'chip bad' };
const LABEL = Object.fromEntries(GROUPS);
const SVG_NS = 'http://www.w3.org/2000/svg';
const r1 = (x) => Math.round(x * 10) / 10 + 0;
const shortDate = (d) => (typeof d === 'string' && d.length >= 10 ? `${d.slice(8, 10)}/${d.slice(5, 7)}` : fmtDate(d));
function svgEl(tag, attrs, ...children) {
  const el = document.createElementNS ? document.createElementNS(SVG_NS, tag) : document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, String(v));
  }
  for (const kid of children.flat(Infinity)) {
    if (kid != null && kid !== false) el.append(typeof kid === 'string' || typeof kid === 'number' ? document.createTextNode(String(kid)) : kid);
  }
  return el;
}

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
  let fromSummary = null;
  let showAll = false;
  let ma = 50;
  let allFlows = false;
  let fgnWin = 1;
  let rrgTf = 'd';
  let rrgPick = null;
  let flowPick = null;
  const openSector = (id, source = null) => {
    openId = id;
    fromSummary = source === 'summary' ? id : null;
    showAll = false;
    draw(`r${id}`, { scrollTo: `r${id}` });
  };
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

  const flowHistBlock = (dataset) => {
    const hist = flowHistory(dataset, FLOW_SESSIONS);
    if (!hist.days.length || !(hist.maxVal > 0)) return null;
    const W = 360;
    const H = 148;
    const padL = 8;
    const padR = 8;
    const padT = 16;
    const padB = 22;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;
    const baseY = padT + plotH;
    const count = hist.days.length;
    const step = plotW / count;
    const barW = Math.max(4, Math.min(14, step * 0.68));
    const yOf = (val) => baseY - (val / hist.maxVal) * plotH;
    const picked = flowPick !== null ? hist.days.find((d) => d.date === flowPick) ?? null : null;

    const kids = [];
    for (let i = 0; i < count; i++) {
      const d = hist.days[i];
      const cx = padL + i * step + step / 2;
      const x = cx - barW / 2;
      const active = picked?.date === d.date;
      const dim = picked !== null && !active;
      const gCls = `flow-hist-col${active ? ' active' : ''}${dim ? ' dim' : ''}`;
      const colKids = [];
      if (active) {
        colKids.push(svgEl('rect', { class: 'flow-hist-sel', x: r1(padL + i * step), y: padT, width: r1(step), height: plotH, rx: 2 }));
      }
      let curY = baseY;
      for (const [cls, val] of [['up', d.upVal], ['flat', d.flatVal], ['down', d.downVal]]) {
        if (!(val > 0)) continue;
        const hBar = (val / hist.maxVal) * plotH;
        curY -= hBar;
        colKids.push(svgEl('rect', {
          class: `flow-hist-seg ${cls}`,
          x: r1(x),
          y: r1(curY),
          width: r1(barW),
          height: r1(Math.max(0.5, hBar)),
        }));
      }
      const toggle = (e) => {
        e?.stopPropagation?.();
        flowPick = flowPick === d.date ? null : d.date;
        draw();
      };
      colKids.push(svgEl('rect', {
        class: 'flow-hist-hit',
        x: r1(padL + i * step),
        y: padT,
        width: r1(step),
        height: plotH,
        fill: 'transparent',
        tabindex: 0,
        role: 'button',
        'data-date': d.date,
        'aria-label': `Phiên ${fmtDate(d.date)}: tổng ${fmtNum(d.totalVal, 0)} tỉ`,
        onclick: toggle,
        onkeydown: (e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            toggle(e);
          }
        },
      }));
      kids.push(svgEl('g', { class: gCls }, colKids));
    }

    if (fin(hist.avg20) && hist.avg20 > 0) {
      const avgY = r1(yOf(hist.avg20));
      kids.push(svgEl('line', {
        class: 'flow-hist-avg',
        x1: padL,
        y1: avgY,
        x2: W - padR,
        y2: avgY,
        'stroke-width': 1,
        'stroke-dasharray': '4 3',
      }));
      const lblY = avgY - 4 >= 10 ? avgY - 4 : avgY + 11;
      kids.push(svgEl('text', { class: 'ch-ax flow-hist-ax', x: W - padR, y: lblY, 'text-anchor': 'end' }, `TB${FLOW_SESSIONS} ${fmtNum(hist.avg20, 0)} tỉ`));
    }

    kids.push(svgEl('line', { class: 'flow-hist-base', x1: padL, y1: baseY, x2: W - padR, y2: baseY, 'stroke-width': 1 }));
    const labelIdxs = count >= 10 ? [0, Math.floor((count - 1) / 2), count - 1] : count > 1 ? [0, count - 1] : [0];
    for (const idx of labelIdxs) {
      const anchor = idx === 0 ? 'start' : idx === count - 1 ? 'end' : 'middle';
      const lx = idx === 0 ? padL : idx === count - 1 ? W - padR : padL + idx * step + step / 2;
      kids.push(svgEl('text', { class: 'ch-ax flow-hist-ax', x: r1(lx), y: H - 5, 'text-anchor': anchor }, shortDate(hist.days[idx].date)));
    }

    const svg = svgEl('svg', {
      class: 'ch-svg flow-hist-svg',
      viewBox: `0 0 ${W} ${H}`,
      role: 'img',
      'aria-label': `Dòng tiền ${count} phiên gần nhất`,
      onclick: (e) => {
        if (flowPick === null || e?.target?.closest?.('.flow-hist-hit')) return;
        flowPick = null;
        draw();
      },
    }, kids);

    const legend = h('div', { class: 'flow-hist-legend' },
      h('span', { class: 'flow-hist-lg' }, h('span', { class: 'flow-dot up', 'aria-hidden': 'true' }), 'Tăng'),
      h('span', { class: 'flow-hist-lg' }, h('span', { class: 'flow-dot flat', 'aria-hidden': 'true' }), 'Đứng'),
      h('span', { class: 'flow-hist-lg' }, h('span', { class: 'flow-dot down', 'aria-hidden': 'true' }), 'Giảm'),
      h('span', { class: 'flow-hist-lg' }, h('span', { class: 'flow-hist-lg-avg', 'aria-hidden': 'true' }), `TB${FLOW_SESSIONS}`));

    const detailBox = picked
      ? h('div', { class: 'flow-hist-detail' },
        h('div', { class: 'flow-hist-detail-h' },
          h('strong', null, fmtDate(picked.date)),
          h('span', null, `Tổng ${fmtNum(picked.totalVal, 0)} tỉ`)),
        h('div', { class: 'flow-hist-detail-row sub' },
          h('span', { class: 'up' }, `Tăng ${fmtNum(picked.upVal, 0)} tỉ (${fmtNum(picked.upN)})`),
          ' · ',
          h('span', null, `Đứng ${fmtNum(picked.flatVal, 0)} tỉ (${fmtNum(picked.flatN)})`),
          ' · ',
          h('span', { class: 'down' }, `Giảm ${fmtNum(picked.downVal, 0)} tỉ (${fmtNum(picked.downN)})`)))
      : h('p', { class: 'foot flow-hist-hint' }, 'Chạm vào một cột để xem chi tiết phiên.');

    return h('div', { class: 'flow-hist' },
      h('h3', { class: 'mkt-sub' }, `Dòng tiền ${count} phiên gần nhất`),
      legend,
      h('div', { class: 'chart flow-hist-wrap' }, svg),
      detailBox);
  };

  // How busy trading was this session. Says what the numbers are not: they do not show money going in or out.
  const flowCard = (refs) => {
    const dataset = ctx.dataset();
    const { stocks, session, market } = dataset;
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
    const sectorFold = f.sectors.length
      ? h('details', {
        class: 'fold flow-sectors-fold',
        open: unfolded.has('flow-sectors'),
        ontoggle: (e) => { if (e.target.open) unfolded.add('flow-sectors'); else unfolded.delete('flow-sectors'); },
      },
      refs.flowsHead = h('summary', null, 'Từng ngành so với mức quen thuộc'),
      h('div', { class: 'rows' }, shown.map((r) => h('div', { class: 'rowi' },
        h('span', { class: 'main' }, h('span', { class: 'sec-name' }, r.name),
          h('span', { class: 'sub' }, `${bn(r.value)} · tăng ${share(r.up)}, giảm ${share(r.down)}`),
          r.top?.share >= ONE_STOCK ? h('span', { class: 'sub' }, `${r.top.t} chiếm ${share(r.top.share)} giá trị ngành`) : null),
        h('span', { class: 'end' }, h('span', { class: 'num' }, times(r.ratio)))))),
      f.sectors.length > shown.length
        ? h('button', { type: 'button', class: 'btn ghost', onclick: () => { allFlows = true; draw(); } },
          `Xem thêm ${fmtNum(f.sectors.length - shown.length)} ngành`)
        : null)
      : null;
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
      flowHistBlock(dataset),
      sectorFold,
      h('p', { class: 'foot' }, `GTGD ước tính (giá đóng cửa × khối lượng) trên ${fmtNum(f.n)}/${fmtNum(f.total)} mã đang quét có giao dịch phiên này và đủ ${FLOW_SESSIONS} phiên trước đó; không tách khớp lệnh và thoả thuận. Tăng, giảm so với giá đóng cửa phiên trước.`),
      howTo('flow', `Số dương so TB${FLOW_SESSIONS} (hay trên 1 lần) là giao dịch sôi động hơn mức quen thuộc, không phải tiền đang vào: lệnh nào cũng có người mua và người bán.`,
        f.sectors.some((r) => r.small) ? 'Ngành thường chiếm dưới 1% giá trị giao dịch xếp cuối, vì vài tỉ cũng làm số lần nhảy mạnh.' : null));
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
    return h('div', { class: 'card fgn' },
      title,
      bar,
      h('div', { class: 'fgn-grid' },
        col('Mua ròng nhiều nhất', f.buys, 'up', 'Khối ngoại mua ròng'),
        col('Bán ròng nhiều nhất', f.sells, 'down', 'Khối ngoại bán ròng')),
      h('p', { class: 'foot' }, `Ước tính = KL ròng × giá đóng cửa trên ${fmtNum(f.n)}/${fmtNum(f.total)} mã đang quét, không phải toàn sàn. Chưa có dữ liệu tự doanh.`));
  };

  const summaryCard = (rows, refs) => {
    const unranked = rows.filter((r) => !r.group).length;
    const card = h('div', { class: 'card' },
      h('div', { class: 'card-h' }, `Sức mạnh so VN-Index, ${horizon} phiên`),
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
      howTo('groups', `Dẫn dắt: hơn VN-Index cả hai. Đang lên: chỉ hơn ${horizon} phiên. Suy yếu: chỉ hơn ${FAR[horizon]} phiên. Tụt lại: thua cả hai.`));
    refs.summary = card;
    return card;
  };

  const rrgCard = (dataset, refs) => {
    const items = rrgForSectors(dataset, { timeframe: rrgTf, trail: 5 });
    const title = h('div', { class: 'card-h' }, 'Biểu đồ RRG ngành');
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
        h('button', { type: 'button', class: 'btn ghost', onclick: () => openSector(picked.id) }, 'Xem chi tiết ngành'))
      : items.length
        ? h('p', { class: 'foot' }, 'Chạm vào một chấm ngành để xem vệt di chuyển và mở nhanh.')
        : null;
    return h('div', {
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
    return h('div', { class: 'sec-detail' },
      fromSummary === r.id ? h('button', {
        type: 'button', class: 'btn sec-back-btn',
        'aria-label': 'Quay lại Sức mạnh so VN-Index',
        onclick: () => { refs.summary?.scrollIntoView?.({ block: 'start', behavior: scrollBehavior() }); },
      }, '‹ Sức mạnh ngành') : null,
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
      onclick: () => { openId = open ? null : r.id; fromSummary = null; showAll = false; draw(`r${r.id}`); },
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
    const overview = [marketCard(refs), flowCard(refs), foreignCard(refs)];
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
      summaryCard(sorted, refs),
      rrgCard(dataset, refs),
      h('div', { class: 'card' }, h('div', { class: 'rows' }, sorted.map((r) => item(r, max, refs)))),
      h('p', { class: 'foot' },
        `Tính trên ${fmtNum(dataset.stocks.length)} mã đang quét, chia theo ngành, không phải toàn thị trường.`,
        unknown ? ` ${fmtNum(unknown)} mã chưa rõ ngành, không tính.` : null),
      howTo('list', WEIGHT_NOTE[weight]));
    if (s && y !== undefined) s.scrollTop = y;
    if (focus) refs[focus]?.focus?.({ preventScroll: true });
    if (opts?.scrollTo) {
      const behavior = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth';
      refs[opts.scrollTo]?.scrollIntoView?.({ block: 'start', behavior });
    }
  }

  return { render: () => draw() };
}
