// Interactive price chart card (Candle/Line, Daily/Weekly, Major/Minor S&R & Trendline overlays, MACD/RSI sub-pane)
// plus on-device chart assessment block. Shared by Ticker tab ("Mã") and VN-Index section on Sector tab ("Ngành").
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
      listBlock('Xu hướng đa khung (Ngày & Tuần)', ca.trend, 'ai-val'),
      listBlock('Hỗ trợ / Kháng cự & Kênh xu hướng', ca.structure, 'ai-check'),
      listBlock(isIndex ? 'Độ rộng thị trường & Động lượng (RSI / MACD)' : 'Sức mạnh (RS) & Động lượng (RSI / MACD)', ca.momentum, 'ai-check')));
}

export function interactiveChartCard({
  ticker, daily, weekly, assessment, middleEls = [], isIndex = false, titlePrefix = 'Giá',
}) {
  const hasWeekly = Array.isArray(weekly?.close) && weekly.close.length >= 15;
  let tf = 'd';          // 'd' | 'w'
  let mode = 'candle';   // 'candle' | 'line'
  let showOv = true;     // major/minor S&R & trendlines
  let sub = 'none';      // 'none' | 'macd' | 'rsi'

  const heading = h('h3', { class: 'card-h' }, '');
  const chartSlot = h('div', { class: 'ch-slot' });

  const mkBtn = (label, pressed, onClick, { disabled = false, key = '' } = {}) => h('button', {
    class: 'ch-btn', type: 'button', 'aria-pressed': String(pressed),
    disabled: disabled || undefined, 'data-key': key || undefined,
    onclick: onClick,
  }, label);

  const toolbar = h('div', { class: 'ch-tools', role: 'toolbar', 'aria-label': `Tuỳ chọn biểu đồ ${ticker}` });

  const paint = () => {
    const series = tf === 'w' && hasWeekly ? weekly : daily;
    const bars = tf === 'w' ? (mode === 'candle' ? 80 : 250) : (mode === 'candle' ? 120 : 250);
    const nShown = Math.min(bars, series?.close?.length ?? 0);
    const unitLabel = tf === 'w' ? 'tuần' : 'phiên';
    heading.textContent = `${titlePrefix} ${nShown} ${unitLabel}`;

    const mas = tf === 'w'
      ? (series.close.length >= 200 ? [50, 200] : series.close.length >= 50 ? [50] : [20])
      : [20, 50, 200];

    const overlays = showOv ? buildOverlays(series, nShown) : null;

    toolbar.replaceChildren(
      h('div', { class: 'ch-seg', role: 'group', 'aria-label': 'Khung thời gian' },
        mkBtn('Ngày', tf === 'd', () => { if (tf !== 'd') { tf = 'd'; paint(); } }, { key: 'tf-d' }),
        mkBtn('Tuần', tf === 'w', () => { if (tf !== 'w' && hasWeekly) { tf = 'w'; paint(); } }, { disabled: !hasWeekly, key: 'tf-w' })),
      h('div', { class: 'ch-seg', role: 'group', 'aria-label': 'Kiểu biểu đồ' },
        mkBtn('Nến', mode === 'candle', () => { if (mode !== 'candle') { mode = 'candle'; paint(); } }, { key: 'mode-candle' }),
        mkBtn('Đường', mode === 'line', () => { if (mode !== 'line') { mode = 'line'; paint(); } }, { key: 'mode-line' })),
      mkBtn('Mốc & Kênh', showOv, () => { showOv = !showOv; paint(); }, { key: 'ov-toggle' }),
      h('div', { class: 'ch-seg', role: 'group', 'aria-label': 'Khung phụ' },
        mkBtn('KL', sub === 'none', () => { if (sub !== 'none') { sub = 'none'; paint(); } }, { key: 'sub-none' }),
        mkBtn('MACD', sub === 'macd', () => { if (sub !== 'macd') { sub = 'macd'; paint(); } }, { key: 'sub-macd' }),
        mkBtn('RSI', sub === 'rsi', () => { if (sub !== 'rsi') { sub = 'rsi'; paint(); } }, { key: 'sub-rsi' })),
    );

    chartSlot.replaceChildren(priceChart(series, {
      bars, mas, mode, overlays, sub, volMa: true, label: `${titlePrefix} ${ticker}`,
    }));
  };

  paint();

  return h('section', { class: 'card ch-card' },
    heading,
    toolbar,
    chartSlot,
    ...middleEls.filter(Boolean),
    chartAssessBlock(ticker, assessment, { isIndex }),
    h('p', { class: 'foot' }, 'Chạm hoặc rê ngang biểu đồ để xem từng phiên (phím ← →). Cột KL: mờ = kiệt cung, đậm = bùng nổ, cam = đột biến ≥3,5×. Nhận định khách quan, không phải lời khuyên mua bán.'));
}
