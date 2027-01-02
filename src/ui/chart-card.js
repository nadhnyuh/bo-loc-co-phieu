// Interactive price chart card (Candle/Hollow/Heikin Ashi/Line, Daily/Weekly/Monthly, Major/Minor S&R & Trendline overlays,
// MACD/RSI sub-pane with divergence lines, clickable MA toggles, pinch-zoom/pan) plus on-device chart assessment block.
// Shared by Ticker tab ("Mã") and VN-Index section on Sector tab ("Ngành").
import { h } from './view.js';
import { priceChart } from './charts.js';
import { buildOverlays } from '../dash/chart-analysis.js';
import { fmtNum } from '../shared/format.js';

const fin = (x) => typeof x === 'number' && Number.isFinite(x);

export function chartAssessBlock(ticker, ca, { isIndex = false } = {}) {
  if (!ca) return null;
  const listBlock = (title, items, cls = '') => h('div', { class: `ai-grp ${cls}`.trim() },
    h('h4', { class: 'ai-sub' }, title),
    h('ul', { class: 'ai-list' }, items.map((t) => h('li', null, t))));

  const watchChips = [];
  if (fin(ca.watchLevels?.support)) watchChips.push({ text: `Hỗ trợ gần: ${fmtNum(ca.watchLevels.support)}`, tone: 'good' });
  if (fin(ca.watchLevels?.resistance)) watchChips.push({ text: `Kháng cự gần: ${fmtNum(ca.watchLevels.resistance)}`, tone: 'bad' });
  const allChips = [...(ca.chips ?? []), ...watchChips];

  return h('div', { class: 'ch-assess', 'aria-label': `Nhận định biểu đồ ${ticker}` },
    h('div', { class: 'ai-head' },
      h('div', { class: 'ai-h' }, `Nhận định biểu đồ · ${ticker}`)),
    allChips.length ? h('div', { class: 'chips ai-chips' },
      allChips.map((c) => h('span', { class: `chip ${c.tone || ''}`.trim() }, c.text))) : null,
    ca.overview ? h('p', { class: 'ai-overview' }, ca.overview) : null,
    h('div', { class: 'ch-local' },
      listBlock('Giá & Khối lượng (VSA)', ca.priceVol, 'ai-moat'),
      listBlock('Xu hướng đa khung (Ngày · Tuần · Tháng)', ca.trend, 'ai-val'),
      listBlock('Hỗ trợ / Kháng cự & Kênh xu hướng', ca.structure, 'ai-struct'),
      listBlock(isIndex ? 'Độ rộng thị trường & Động lượng (RSI / MACD)' : 'Sức mạnh (RS) & Động lượng (RSI / MACD)', ca.momentum, 'ai-mom')));
}

export function interactiveChartCard({
  ticker, daily, weekly, monthly, assessment, middleEls = [], isIndex = false, titlePrefix = 'Giá',
}) {
  const hasWeekly = Array.isArray(weekly?.close) && weekly.close.length >= 15;
  const hasMonthly = Array.isArray(monthly?.close) && monthly.close.length >= 6;
  let tf = 'd';          // 'd' | 'w' | 'm'
  let mode = 'candle';   // 'candle' | 'hollow' | 'ha' | 'line'
  let showOv = true;     // major/minor S&R & trendlines
  let sub = 'none';      // 'none' | 'macd' | 'rsi'
  const hiddenMas = new Set();

  const heading = h('h3', { class: 'card-h' }, '');
  const chartSlot = h('div', { class: 'ch-slot' });

  const mkBtn = (label, pressed, onClick, { disabled = false, key = '' } = {}) => h('button', {
    class: 'ch-btn', type: 'button', 'aria-pressed': String(pressed),
    disabled: disabled || undefined, 'data-key': key || undefined,
    onclick: onClick,
  }, label);

  const toolbar = h('div', { class: 'ch-tools', role: 'toolbar', 'aria-label': `Tuỳ chọn biểu đồ ${ticker}` });
  let curChart = null;
  let resetBtn = null;
  let fullBtn = null;

  const paint = () => {
    const series = tf === 'm' && hasMonthly ? monthly : tf === 'w' && hasWeekly ? weekly : daily;
    const total = series?.close?.length ?? 0;
    // Daily defaults to 120 bars (zoomable up to full 250 bars = 1 year); Weekly & Monthly default to full available history.
    const bars = tf === 'd' ? (mode === 'line' ? total : Math.min(120, total)) : total;
    const unitLabel = tf === 'm' ? 'tháng' : tf === 'w' ? 'tuần' : 'phiên';
    const updateHeading = (shown) => {
      heading.textContent = `${titlePrefix} ${shown} ${unitLabel}`;
    };
    updateHeading(Math.min(bars, total));

    const mas = tf === 'm'
      ? (total >= 50 ? [20, 50] : [20])
      : tf === 'w'
        ? (total >= 200 ? [50, 200] : total >= 50 ? [50] : [20])
        : [20, 50, 200];

    const ovWin = tf === 'd' ? Math.min(120, total) : tf === 'w' ? Math.min(80, total) : Math.min(60, total);
    const overlays = showOv ? buildOverlays(series, ovWin) : null;
    const divergences = tf === 'd' ? assessment?.divergences?.d : tf === 'w' ? assessment?.divergences?.w : null;

    resetBtn = h('button', {
      class: 'ch-btn', type: 'button', 'data-key': 'vp-reset', hidden: true,
      onclick: () => curChart?._chartCtrl?.reset(),
    }, 'Đặt lại');
    fullBtn = total > bars ? h('button', {
      class: 'ch-btn', type: 'button', 'data-key': 'vp-full',
      onclick: () => curChart?._chartCtrl?.showAll(),
    }, tf === 'd' ? '1 năm' : 'Toàn bộ') : null;

    toolbar.replaceChildren(...[
      h('div', { class: 'ch-seg', role: 'group', 'aria-label': 'Khung thời gian' },
        mkBtn('Ngày', tf === 'd', () => { if (tf !== 'd') { tf = 'd'; paint(); } }, { key: 'tf-d' }),
        mkBtn('Tuần', tf === 'w', () => { if (tf !== 'w' && hasWeekly) { tf = 'w'; paint(); } }, { disabled: !hasWeekly, key: 'tf-w' }),
        mkBtn('Tháng', tf === 'm', () => { if (tf !== 'm' && hasMonthly) { tf = 'm'; paint(); } }, { disabled: !hasMonthly, key: 'tf-m' })),
      h('div', { class: 'ch-seg', role: 'group', 'aria-label': 'Kiểu biểu đồ' },
        mkBtn('Nến', mode === 'candle', () => { if (mode !== 'candle') { mode = 'candle'; paint(); } }, { key: 'mode-candle' }),
        mkBtn('Rỗng', mode === 'hollow', () => { if (mode !== 'hollow') { mode = 'hollow'; paint(); } }, { key: 'mode-hollow' }),
        mkBtn('HA', mode === 'ha', () => { if (mode !== 'ha') { mode = 'ha'; paint(); } }, { key: 'mode-ha' }),
        mkBtn('Đường', mode === 'line', () => { if (mode !== 'line') { mode = 'line'; paint(); } }, { key: 'mode-line' })),
      mkBtn('Mốc & Kênh', showOv, () => { showOv = !showOv; paint(); }, { key: 'ov-toggle' }),
      h('div', { class: 'ch-seg', role: 'group', 'aria-label': 'Khung phụ' },
        mkBtn('KL', sub === 'none', () => { if (sub !== 'none') { sub = 'none'; paint(); } }, { key: 'sub-none' }),
        mkBtn('MACD', sub === 'macd', () => { if (sub !== 'macd') { sub = 'macd'; paint(); } }, { key: 'sub-macd' }),
        mkBtn('RSI', sub === 'rsi', () => { if (sub !== 'rsi') { sub = 'rsi'; paint(); } }, { key: 'sub-rsi' })),
      fullBtn,
      resetBtn,
    ].filter(Boolean));

    curChart = priceChart(series, {
      bars, mas, mode, overlays, sub, volMa: true, label: `${titlePrefix} ${ticker}`,
      divergences,
      hiddenMas,
      onToggleMa: (period, on) => { if (on) hiddenMas.delete(period); else hiddenMas.add(period); },
      onViewportChange: (vp) => {
        updateHeading(vp.count);
        if (resetBtn) resetBtn.hidden = vp.isDefault;
        if (fullBtn) fullBtn.hidden = vp.isFull;
      },
    });
    chartSlot.replaceChildren(curChart);
  };

  paint();

  return h('section', { class: 'card ch-card' },
    heading,
    toolbar,
    chartSlot,
    ...middleEls.filter(Boolean),
    chartAssessBlock(ticker, assessment, { isIndex }),
    h('p', { class: 'foot' }, 'Chụm/mở 2 ngón để co giãn, vuốt ngang để kéo lịch sử, chạm để xem từng phiên (chạm đúp để đặt lại). Bấm vào tên MA để ẩn/hiện. Đường xiên: xanh lơ = hỗ trợ, cam = kháng cự, vàng đứt = vừa phá vỡ đổi vai. Nhận định khách quan, không phải lời khuyên mua bán.'));
}
