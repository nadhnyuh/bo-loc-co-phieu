// Interactive price chart card (Candle/Hollow/Heikin Ashi/Line, Daily/Weekly/Monthly, Major/Minor S&R & Trendline overlays,
// MACD/RSI sub-pane with divergence lines, clickable MA toggles, pinch-zoom/pan) plus on-device chart assessment block.
// Shared by Ticker tab ("Mã") and VN-Index section on Sector tab ("Ngành").
import { h } from './view.js';
import { priceChart } from './charts.js';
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

const PREFS_KEY = 'bo-loc:chart-prefs:v1';
const VALID_MODES = ['candle', 'hollow', 'ha', 'line'];
const VALID_SUBS = ['none', 'macd', 'rsi', 'flow'];

export function loadChartPrefs(storage = typeof localStorage !== 'undefined' ? localStorage : null) {
  const def = { mode: 'candle', showOv: true, sub: 'none', hiddenMas: [] };
  if (!storage) return def;
  try {
    const raw = storage.getItem(PREFS_KEY);
    if (!raw) return def;
    const p = JSON.parse(raw);
    if (!p || typeof p !== 'object') return def;
    return {
      mode: VALID_MODES.includes(p.mode) ? p.mode : def.mode,
      showOv: typeof p.showOv === 'boolean' ? p.showOv : def.showOv,
      sub: VALID_SUBS.includes(p.sub) ? p.sub : def.sub,
      hiddenMas: Array.isArray(p.hiddenMas) ? p.hiddenMas.filter((x) => Number.isInteger(x) && x > 0) : [],
    };
  } catch {
    return def;
  }
}

export function saveChartPrefs(prefs, storage = typeof localStorage !== 'undefined' ? localStorage : null) {
  if (!storage) return;
  try {
    storage.setItem(PREFS_KEY, JSON.stringify({
      mode: VALID_MODES.includes(prefs.mode) ? prefs.mode : 'candle',
      showOv: Boolean(prefs.showOv),
      sub: VALID_SUBS.includes(prefs.sub) ? prefs.sub : 'none',
      hiddenMas: [...(prefs.hiddenMas ?? [])].filter((x) => Number.isInteger(x) && x > 0),
    }));
  } catch { /* ignore storage quota / private mode errors */ }
}

const ZOOM_PRESETS = {
  d: [['3T', 63], ['6T', 126], ['1N', 250]],
  w: [['1N', 52], ['3N', 156], ['5N', 260]],
  m: [['3N', 36], ['5N', 60], ['10N', 120]],
};

export function interactiveChartCard({
  ticker, daily, weekly, monthly, assessment, middleEls = [], isIndex = false, titlePrefix = 'Giá',
}) {
  const hasWeekly = Array.isArray(weekly?.close) && weekly.close.length >= 15;
  const hasMonthly = Array.isArray(monthly?.close) && monthly.close.length >= 6;
  const init = loadChartPrefs();
  let tf = 'd';                // 'd' | 'w' | 'm'
  let mode = init.mode;        // 'candle' | 'hollow' | 'ha' | 'line'
  let showOv = init.showOv;    // major/minor S&R & trendlines
  let sub = init.sub;          // 'none' | 'macd' | 'rsi' | 'flow'
  let inspectMode = false;     // smooth crosshair scrub mode on touch
  const hiddenMas = new Set(init.hiddenMas);
  const persist = () => saveChartPrefs({ mode, showOv, sub, hiddenMas });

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
  let zoomBtns = [];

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

    resetBtn = h('button', {
      class: 'ch-btn', type: 'button', 'data-key': 'vp-reset', hidden: true,
      onclick: () => curChart?._chartCtrl?.reset(),
    }, 'Đặt lại');

    const inspectBtn = mkBtn('Soi nến', inspectMode, () => {
      inspectMode = !inspectMode;
      inspectBtn.setAttribute('aria-pressed', String(inspectMode));
      curChart?._chartCtrl?.setInspect(inspectMode);
    }, { key: 'inspect-toggle' });

    const presets = (ZOOM_PRESETS[tf] ?? []).filter(([, cnt]) => cnt < total && cnt >= 24);
    zoomBtns = [];
    let zoomGroup = null;
    if (presets.length > 0) {
      const mkZoom = (lbl, cnt, key) => {
        const b = h('button', {
          class: 'ch-btn', type: 'button', 'aria-pressed': 'false', 'data-key': key,
          onclick: () => (cnt === null ? curChart?._chartCtrl?.showAll() : curChart?._chartCtrl?.showCount(cnt)),
        }, lbl);
        zoomBtns.push({ el: b, cnt });
        return b;
      };
      zoomGroup = h('div', { class: 'ch-seg', role: 'group', 'aria-label': 'Khoảng thời gian nhanh' },
        ...presets.map(([lbl, cnt]) => mkZoom(lbl, cnt, `vp-${lbl.toLowerCase()}`)),
        mkZoom('Tất cả', null, 'vp-full'));
    }

    const syncZoomHighlight = (vp) => {
      for (const z of zoomBtns) {
        const active = z.cnt === null ? vp.isFull : (!vp.isFull && Math.abs(vp.count - z.cnt) <= 1 && vp.start + vp.count === vp.total);
        z.el.setAttribute('aria-pressed', String(active));
      }
    };

    toolbar.replaceChildren(...[
      h('div', { class: 'ch-seg', role: 'group', 'aria-label': 'Khung thời gian' },
        mkBtn('Ngày', tf === 'd', () => { if (tf !== 'd') { tf = 'd'; paint(); } }, { key: 'tf-d' }),
        mkBtn('Tuần', tf === 'w', () => { if (tf !== 'w' && hasWeekly) { tf = 'w'; paint(); } }, { disabled: !hasWeekly, key: 'tf-w' }),
        mkBtn('Tháng', tf === 'm', () => { if (tf !== 'm' && hasMonthly) { tf = 'm'; paint(); } }, { disabled: !hasMonthly, key: 'tf-m' })),
      h('div', { class: 'ch-seg', role: 'group', 'aria-label': 'Kiểu biểu đồ' },
        mkBtn('Nến', mode === 'candle', () => { if (mode !== 'candle') { mode = 'candle'; persist(); paint(); } }, { key: 'mode-candle' }),
        mkBtn('Rỗng', mode === 'hollow', () => { if (mode !== 'hollow') { mode = 'hollow'; persist(); paint(); } }, { key: 'mode-hollow' }),
        mkBtn('HA', mode === 'ha', () => { if (mode !== 'ha') { mode = 'ha'; persist(); paint(); } }, { key: 'mode-ha' }),
        mkBtn('Đường', mode === 'line', () => { if (mode !== 'line') { mode = 'line'; persist(); paint(); } }, { key: 'mode-line' })),
      mkBtn('Mốc & Kênh', showOv, () => { showOv = !showOv; persist(); paint(); }, { key: 'ov-toggle' }),
      inspectBtn,
      h('div', { class: 'ch-seg', role: 'group', 'aria-label': 'Khung phụ' },
        mkBtn('KL', sub === 'none', () => { if (sub !== 'none') { sub = 'none'; persist(); paint(); } }, { key: 'sub-none' }),
        mkBtn('MACD', sub === 'macd', () => { if (sub !== 'macd') { sub = 'macd'; persist(); paint(); } }, { key: 'sub-macd' }),
        mkBtn('RSI', sub === 'rsi', () => { if (sub !== 'rsi') { sub = 'rsi'; persist(); paint(); } }, { key: 'sub-rsi' }),
        mkBtn('Dòng tiền', sub === 'flow', () => { if (sub !== 'flow') { sub = 'flow'; persist(); paint(); } }, { key: 'sub-flow' })),
      zoomGroup,
      resetBtn,
    ].filter(Boolean));

    curChart = priceChart(series, {
      bars, mas, mode, sub, volMa: true, label: `${titlePrefix} ${ticker}`,
      dynamicOverlays: showOv,
      dynamicDivergence: true,
      hiddenMas,
      inspectMode,
      onToggleMa: (period, on) => {
        if (on) hiddenMas.delete(period); else hiddenMas.add(period);
        persist();
      },
      onViewportChange: (vp) => {
        updateHeading(vp.count);
        if (resetBtn) resetBtn.hidden = vp.isDefault;
        syncZoomHighlight(vp);
      },
    });
    syncZoomHighlight({ start: Math.max(0, total - Math.min(bars, total)), count: Math.min(bars, total), total, isFull: Math.min(bars, total) === total });
    chartSlot.replaceChildren(curChart);
  };

  paint();

  return h('section', { class: 'card ch-card' },
    heading,
    toolbar,
    chartSlot,
    ...middleEls.filter(Boolean),
    chartAssessBlock(ticker, assessment, { isIndex }),
    h('p', { class: 'foot' }, 'Bật "Soi nến" (hoặc nhấn giữ 0,25s) để rê mượt vạch đứng; tắt để vuốt ngang kéo lịch sử, 2 ngón co giãn, chạm đúp đặt lại. Tuỳ chọn nến/MA/khung phụ tự lưu. Phân kỳ: xanh dương = hội tụ tăng, hồng tím = phân kỳ giảm. Dòng tiền: hình thoi xanh chàm = phiên tiền lớn vào. Nhận định khách quan, không phải lời khuyên mua bán.'));
}
