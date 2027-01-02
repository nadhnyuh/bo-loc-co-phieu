import { test } from 'node:test';
import assert from 'node:assert/strict';
import { macd } from '../../src/indicators/indicators.js';
import {
  findPivots,
  horizontalLevels,
  trendLines,
  analyzePriceVolume,
  detectDivergence,
  detectDivergenceRange,
  detectMoneyFlowSignals,
  buildOverlaysRange,
  heikinAshiSeries,
  resampleMonthly,
  chartAssessment,
  vnindexAssessment,
} from '../../src/dash/chart-analysis.js';
import { aiBriefText } from '../../src/dash/ticker.js';

const mkDates = (n, stepDays = 1, start = Date.UTC(2025, 0, 1)) =>
  Array.from({ length: n }, (_, i) => new Date(start + i * stepDays * 86400000).toISOString().slice(0, 10));

function mkSeries(closes, { spread = 0.015, vol = 100000, stepDays = 1, opens, highs, lows, volumes } = {}) {
  const n = closes.length;
  const open = opens ?? closes.map((c, i) => (i === 0 ? c : closes[i - 1]));
  const high = highs ?? closes.map((c, i) => Math.max(c, open[i]) * (1 + spread));
  const low = lows ?? closes.map((c, i) => Math.min(c, open[i]) * (1 - spread));
  const volume = volumes ?? closes.map(() => vol);
  return { date: mkDates(n, stepDays), open, high, low, close: closes, volume };
}

test('macd: tra ve mang cung do dai, null o dau, duong trong xu huong tang va am trong xu huong giam', () => {
  const short = macd([10, 11, 12]);
  assert.equal(short.macd.length, 3);
  assert.ok(short.macd.every((v) => v === null));
  assert.ok(short.signal.every((v) => v === null));
  assert.ok(short.hist.every((v) => v === null));

  const up = Array.from({ length: 60 }, (_, i) => 100 + i * 2);
  const resUp = macd(up);
  assert.equal(resUp.macd.length, 60);
  assert.equal(resUp.macd[24], null);
  assert.ok(Number.isFinite(resUp.macd[25]) && resUp.macd[25] > 0);
  assert.equal(resUp.signal[32], null);
  assert.ok(Number.isFinite(resUp.signal[33]) && resUp.signal[33] > 0);
  assert.ok(Number.isFinite(resUp.hist[59]));

  const down = Array.from({ length: 60 }, (_, i) => 200 - i * 2);
  const resDown = macd(down);
  assert.ok(resDown.macd[59] < 0);
  assert.ok(resDown.signal[59] < 0);

  // NaN o giua khong lam crash, null phan sau
  const bad = [...up];
  bad[40] = NaN;
  const resBad = macd(bad);
  assert.equal(resBad.macd[40], null);
  assert.equal(resBad.macd[59], null);
});

test('findPivots: tim dinh va day chinh xac theo cua so k', () => {
  // Tao song sin co dinh va day ro rang
  const closes = Array.from({ length: 50 }, (_, i) => 100 + Math.sin(i / 3) * 10);
  const s = mkSeries(closes, { spread: 0.005 });
  const piv = findPivots(s, 3);
  assert.ok(piv.highs.length >= 2);
  assert.ok(piv.lows.length >= 2);
  for (const h of piv.highs) {
    assert.ok(h.i >= 3 && h.i <= 46);
    assert.ok(Number.isFinite(h.v));
  }
});

test('horizontalLevels: phan cap duong manh (vung tich luy day / nhieu lan cham) va duong phu', () => {
  // 40 phien tich luy quanh 21.3, sau do giam ve 19.5 va tao day nho 18.8
  const closes = [
    ...Array.from({ length: 30 }, (_, i) => 21.3 + (i % 3 - 1) * 0.12),
    21.0, 20.6, 20.2, 19.8, 19.0, 18.8, 19.1, 19.4, 19.6, 19.9,
    20.1, 20.3, 20.0, 19.7, 19.5, 19.4, 19.6, 19.5, 19.5, 19.5,
  ];
  const s = mkSeries(closes, { spread: 0.008 });
  const lvls = horizontalLevels(s, 50);
  assert.ok(lvls.resistances.length >= 1, 'phai tim duoc khang cu phia tren');
  const majorRes = lvls.resistances.find((r) => r.strength === 'major');
  assert.ok(majorRes, 'phai co it nhat 1 khang cu manh');
  assert.ok(Math.abs(majorRes.price - 21.3) < 0.5, `khang cu manh gan 21.3, thuc te ${majorRes.price}`);
  assert.ok(majorRes.bars >= 10, 'phai ghi nhan so phien luu lai');
});

test('trendLines: ve kenh xien lon/nho va phat hien ho tro xien bi gay doi vai thanh khang cu', () => {
  // Kich ban giong CTS: xu huong tang co 2 day cao dan, roi phien cuoi gay thang xuong duoi duong noi day
  const closes = [];
  for (let i = 0; i < 60; i++) {
    if (i < 15) closes.push(20 - i * 0.2); // giam ve day 1 (~17.2) o i=14
    else if (i < 25) closes.push(17.2 + (i - 14) * 0.45); // tang len 21.7
    else if (i < 35) closes.push(21.7 - (i - 24) * 0.26); // chinh ve day 2 (~19.1) o i=34
    else if (i < 48) closes.push(19.1 + (i - 34) * 0.25); // tang len 22.3
    else if (i < 57) closes.push(22.3 - (i - 47) * 0.12); // di ngang tren ho tro xien
    else closes.push(20.6 - (i - 56) * 0.7); // 3 phien cuoi gay xuong 19.2 -> 18.5
  }
  const s = mkSeries(closes, { spread: 0.005 });
  const tl = trendLines(s, 60);
  assert.ok(Array.isArray(tl.lines));
  const broken = tl.lines.find((l) => l.role === 'broken_support');
  assert.ok(broken, 'phai phat hien duong ho tro xien bi gay doi vai thanh khang cu');
});

test('analyzePriceVolume: phan biet no vol xac nhan, keo ruon vol yeu, xa hang vol lon va can cung', () => {
  // 1. Tang manh + vol 2.2x MA20 + dong sat dinh
  const base = Array.from({ length: 25 }, () => 20);
  const cUp = [...base, 21.0];
  const sUp = mkSeries(cUp, {
    spread: 0.005,
    volumes: [...Array(25).fill(100000), 220000],
    opens: [...base, 20.1],
    highs: [...base.map((v) => v + 0.1), 21.05],
    lows: [...base.map((v) => v - 0.1), 20.0],
  });
  const pvUp = analyzePriceVolume(sUp);
  assert.equal(pvUp.signal, 'breakout_vol');
  assert.ok(pvUp.volRatio >= 2.0);
  assert.ok(pvUp.lines.some((t) => /khối lượng|cầu/i.test(t)));

  // 2. Giam manh + vol 2.0x MA20
  const cDn = [...base, 18.9];
  const sDn = mkSeries(cDn, {
    spread: 0.005,
    volumes: [...Array(25).fill(100000), 200000],
    opens: [...base, 19.9],
    highs: [...base.map((v) => v + 0.1), 20.0],
    lows: [...base.map((v) => v - 0.1), 18.85],
  });
  const pvDn = analyzePriceVolume(sDn);
  assert.equal(pvDn.signal, 'heavy_sell');

  // 3. Giam nhe + vol kiet (< 0.6x)
  const cDry = [...base, 19.85];
  const sDry = mkSeries(cDry, {
    spread: 0.005,
    volumes: [...Array(25).fill(100000), 45000],
  });
  const pvDry = analyzePriceVolume(sDry);
  assert.equal(pvDry.signal, 'dry_pullback');

  // 4. Tang + vol dot bien >= 3.5x nhung nen cut dau -> buying_climax
  const cClimaxBuy = [...base, 20.4];
  const sClimaxBuy = mkSeries(cClimaxBuy, {
    spread: 0.005,
    volumes: [...Array(25).fill(100000), 400000],
    opens: [...base, 20.1],
    highs: [...base.map((v) => v + 0.1), 21.4],
    lows: [...base.map((v) => v - 0.1), 20.05],
  });
  assert.equal(analyzePriceVolume(sClimaxBuy).signal, 'buying_climax');

  // 5. Giam + vol dot bien >= 3.5x nhung rut chan dai -> selling_climax
  const cClimaxSell = [...base, 19.6];
  const sClimaxSell = mkSeries(cClimaxSell, {
    spread: 0.005,
    volumes: [...Array(25).fill(100000), 420000],
    opens: [...base, 19.8],
    highs: [...base.map((v) => v + 0.1), 19.9],
    lows: [...base.map((v) => v - 0.1), 18.6],
  });
  assert.equal(analyzePriceVolume(sClimaxSell).signal, 'selling_climax');
});

test('detectDivergence: bat phan ky duong khi gia tao day thap hon nhung chi bao tao day cao hon', () => {
  // 2 day gia o i=15 (gia 18) va i=35 (gia 16), nhung chi bao tao day -2.0 va -0.8
  const closes = Array.from({ length: 45 }, (_, i) => {
    if (i < 15) return 24 - i * 0.4;
    if (i < 25) return 18 + (i - 15) * 0.35;
    if (i < 35) return 21.5 - (i - 25) * 0.55;
    return 16 + (i - 35) * 0.25;
  });
  const ind = Array.from({ length: 45 }, (_, i) => {
    if (i < 15) return 0 - i * 0.15;
    if (i < 25) return -2.25 + (i - 15) * 0.2;
    if (i < 35) return -0.25 - (i - 25) * 0.06;
    return -0.85 + (i - 35) * 0.1;
  });
  const s = mkSeries(closes, { spread: 0.003 });
  const div = detectDivergence(s, ind, { lookback: 45 });
  assert.equal(div?.type, 'bullish');
});

test('chartAssessment: tong hop day du da khung + VSA + RS + dong luong, an toan voi ma moi < 200 tuan va khong khuyen nghi mua ban', () => {
  assert.equal(chartAssessment(null, null), null);
  assert.equal(chartAssessment({ t: 'AAA' }, null), null);

  const dCloses = Array.from({ length: 240 }, (_, i) => 20000 + i * 50 + Math.sin(i / 5) * 400);
  const wCloses = Array.from({ length: 120 }, (_, i) => 15000 + i * 140 + Math.sin(i / 4) * 500); // < 200 tuan
  const ixCloses = Array.from({ length: 240 }, (_, i) => 1200 + i * 0.8);
  const stock = {
    t: 'ABC',
    ex: 'HOSE',
    d: mkSeries(dCloses, { vol: 500000 }),
    w: mkSeries(wCloses, { vol: 2500000, stepDays: 7 }),
  };
  const ds = {
    session: { date: stock.d.date.at(-1) },
    market: { vnindex: mkSeries(ixCloses, { vol: 1e8 }) },
    stocks: Array.from({ length: 12 }, (_, k) => ({
      t: `M${k}`,
      d: mkSeries(Array.from({ length: 60 }, (_, i) => (k < 9 ? 100 + i : 160 - i))),
    })),
  };
  const ca = chartAssessment(stock, ds);
  assert.ok(ca);
  assert.ok(ca.chips.length >= 2);
  assert.ok(ca.overview.length > 20);
  assert.ok(ca.priceVol.length >= 1);
  assert.ok(ca.trend.length >= 1);
  assert.ok(ca.structure.length >= 1);
  assert.ok(ca.momentum.some((t) => /VN-Index/i.test(t)), 'phai co RS so VN-Index');
  assert.ok(ca.overlays?.d && ca.overlays?.w);

  // Khong chua ngon tu khuyen nghi mua ban / gia muc tieu / xac suat
  const allText = [ca.overview, ...ca.priceVol, ...ca.trend, ...ca.structure, ...ca.momentum].join(' ');
  assert.doesNotMatch(allText, /khuyến nghị|mua ngay|bán ngay|giá mục tiêu|xác suất thắng|cá mập/i);

  // aiBriefText gom them muc Phan tich bieu do ky thuat
  const brief = aiBriefText(stock, ds);
  assert.match(brief, /## Phân tích biểu đồ kỹ thuật/);

  // vnindexAssessment: tu dong gom nen tuan/thang + do rong thi truong (% ma tren MA50)
  const vniRes = vnindexAssessment(ds);
  assert.ok(vniRes?.stock?.w?.close?.length >= 20);
  assert.ok(vniRes?.stock?.m?.close?.length >= 6);
  assert.ok(vniRes?.assessment?.momentum?.some((t) => /Độ rộng thị trường/i.test(t)));
});

test('heikinAshiSeries: tinh dung OHLC Heikin Ashi va khong sua mang goc', () => {
  const s = {
    date: ['2026-01-01', '2026-01-02', '2026-01-03'],
    open: [10, 12, 13],
    high: [14, 15, 16],
    low: [9, 11, 12],
    close: [12, 14, 15],
    volume: [100, 200, 300],
  };
  const ha = heikinAshiSeries(s);
  assert.equal(ha.close.length, 3);
  assert.equal(ha.open[0], 11); // (10+12)/2
  assert.equal(ha.close[0], 11.25); // (10+14+9+12)/4
  assert.equal(ha.high[0], 14);
  assert.equal(ha.low[0], 9);
  assert.equal(ha.open[1], 11.125); // (11+11.25)/2
  assert.equal(ha.close[1], 13); // (12+15+11+14)/4
  assert.deepEqual(s.open, [10, 12, 13]);
});

test('resampleMonthly: gom nen ngay theo thang va giu dung OHLCV', () => {
  const d = {
    date: ['2026-01-05', '2026-01-20', '2026-02-02', '2026-02-18'],
    open: [100, 105, 110, 108],
    high: [108, 112, 115, 120],
    low: [98, 102, 106, 105],
    close: [105, 110, 109, 118],
    volume: [10, 20, 30, 40],
  };
  const m = resampleMonthly(d);
  assert.equal(m.close.length, 2);
  assert.deepEqual(m.open, [100, 110]);
  assert.deepEqual(m.high, [112, 120]);
  assert.deepEqual(m.low, [98, 105]);
  assert.deepEqual(m.close, [110, 118]);
  assert.deepEqual(m.volume, [30, 70]);
});

test('detectDivergence: bat phan ky an (tiep dien) va tra ve toa do de ve duong noi', () => {
  // Hidden bullish: day gia sau cao hon (18 -> 19.5), nhung chi bao tao day sau thap hon (42 -> 32)
  const closes = Array.from({ length: 45 }, (_, i) => {
    if (i < 15) return 24 - i * 0.4;
    if (i < 25) return 18 + (i - 15) * 0.5;
    if (i < 35) return 23 - (i - 25) * 0.35;
    return 19.5 + (i - 35) * 0.3;
  });
  const ind = Array.from({ length: 45 }, (_, i) => {
    if (i < 15) return 60 - i * 1.2;
    if (i < 25) return 42 + (i - 15) * 1.5;
    if (i < 35) return 57 - (i - 25) * 2.5;
    return 32 + (i - 35) * 1.4;
  });
  const s = mkSeries(closes, { spread: 0.002 });
  const div = detectDivergence(s, ind, { lookback: 45 });
  assert.equal(div?.type, 'bullish');
  assert.equal(div?.kind, 'hidden');
  assert.ok(Number.isFinite(div.i1) && Number.isFinite(div.i2) && Number.isFinite(div.ind1) && Number.isFinite(div.ind2));
});

test('chartAssessment: co khung Thang, bao doc lap ca phan ky va vnindexAssessment uu tien vnindexW/vnindexM', () => {
  const dCloses = Array.from({ length: 240 }, (_, i) => 100 + i * 0.3);
  const wCloses = Array.from({ length: 120 }, (_, i) => 80 + i * 0.6);
  const mCloses = Array.from({ length: 60 }, (_, i) => 50 + i * 1.5);
  const stock = {
    t: 'FPT',
    d: mkSeries(dCloses),
    w: mkSeries(wCloses, { stepDays: 7 }),
    m: mkSeries(mCloses, { stepDays: 30 }),
  };
  const ds = {
    market: {
      vnindex: mkSeries(dCloses),
      vnindexW: mkSeries(wCloses, { stepDays: 7 }),
      vnindexM: mkSeries(mCloses, { stepDays: 30 }),
    },
    stocks: [],
  };
  const ca = chartAssessment(stock, ds);
  assert.ok(ca.trend.some((t) => /Khung tháng/i.test(t)), 'phai co nhan dinh khung thang');
  assert.ok(ca.divergences && 'd' in ca.divergences && 'w' in ca.divergences);

  const vni = vnindexAssessment(ds);
  assert.equal(vni.stock.w.close.length, 120);
  assert.equal(vni.stock.m.close.length, 60);
});

test('buildOverlaysRange: tinh lai S/R va duong xu huong theo dung vung dang keo/zoom, an toan khi < 15 nen', () => {
  // 200 nen: nua dau quanh vung gia 50, nua sau tang len vung gia 120
  const closes = Array.from({ length: 200 }, (_, i) => (i < 100
    ? 50 + Math.sin(i / 4) * 5
    : 120 + Math.sin(i / 4) * 8));
  const s = mkSeries(closes);
  const early = buildOverlaysRange(s, 0, 90);
  const late = buildOverlaysRange(s, 110, 90);
  assert.equal(early.start, 0);
  assert.equal(late.start, 110);
  const earlyPrices = [...early.supports, ...early.resistances].map((x) => x.price);
  const latePrices = [...late.supports, ...late.resistances].map((x) => x.price);
  assert.ok(earlyPrices.length > 0 && earlyPrices.every((p) => p < 80), 'vung cu phai nam quanh gia 50');
  assert.ok(latePrices.length > 0 && latePrices.every((p) => p > 90), 'vung moi phai nam quanh gia 120');

  // Vung qua hep (< 15 nen) tra rong an toan
  const tiny = buildOverlaysRange(s, 10, 10);
  assert.deepEqual(tiny.supports, []);
  assert.deepEqual(tiny.resistances, []);
  assert.deepEqual(tiny.trendlines, []);
});

test('detectDivergenceRange: bat phan ky theo dung vung dang xem va tra chi so tuyet doi', () => {
  // 100 nen: doan [10..55] co phan ky tang, doan [55..99] di ngang
  const closes = Array.from({ length: 100 }, (_, i) => {
    if (i < 10) return 25;
    const j = i - 10;
    if (j < 15) return 24 - j * 0.4;
    if (j < 25) return 18 + (j - 15) * 0.35;
    if (j < 35) return 21.5 - (j - 25) * 0.55;
    if (j < 45) return 16 + (j - 35) * 0.25;
    return 18.5;
  });
  const ind = Array.from({ length: 100 }, (_, i) => {
    if (i < 10) return 50;
    const j = i - 10;
    if (j < 15) return 0 - j * 0.15;
    if (j < 25) return -2.25 + (j - 15) * 0.2;
    if (j < 35) return -0.25 - (j - 25) * 0.06;
    if (j < 45) return -0.85 + (j - 35) * 0.1;
    return 0.1;
  });
  const s = mkSeries(closes, { spread: 0.003 });
  const divEarly = detectDivergenceRange(s, ind, 10, 45);
  assert.equal(divEarly?.type, 'bullish');
  assert.ok(divEarly.i1 >= 10 && divEarly.i2 < 55, 'chi so phai duoc dich ve chi so tuyet doi');
  assert.equal(detectDivergenceRange(s, ind, 0, 10), null);
});

test('detectDivergence: bat hoi tu RSI nhay (chenh 1.5 diem, lech 1 nen va day moi o ria phai)', () => {
  // Day 1 o i=18 (gia 1650, RSI ~28.0 tai i=19), day 2 o i=34 (gia 1585, RSI ~29.6 tai i=33), ria phai o i=36
  const closes = Array.from({ length: 37 }, (_, i) => {
    if (i <= 18) return 1850 - i * 11;
    if (i <= 26) return 1652 + (i - 18) * 14;
    if (i <= 34) return 1764 - (i - 26) * 22.3;
    return 1586 + (i - 34) * 18;
  });
  const rsi = Array.from({ length: 37 }, (_, i) => {
    if (i < 19) return 55 - i * 1.4;
    if (i === 19) return 28.0; // lech 1 nen so voi day gia i=18
    if (i <= 26) return 28.0 + (i - 19) * 2.5;
    if (i < 33) return 45.5 - (i - 26) * 2.1;
    if (i === 33) return 29.6; // chi cao hon 1.6 diem so voi 28.0, lech 1 nen so voi day gia i=34
    return 29.6 + (i - 33) * 3.0;
  });
  const s = mkSeries(closes, { spread: 0.002 });
  const div = detectDivergence(s, rsi, { lookback: 37 });
  assert.equal(div?.type, 'bullish');
  assert.equal(div?.kind, 'regular');
});

test('detectMoneyFlowSignals: phat hien Pocket Pivot, Breakout KL va tinh CMF/OBV dung', () => {
  const n = 35;
  const closes = Array.from({ length: n }, (_, i) => (i < 32 ? 20 + (i % 3 === 0 ? -0.2 : 0.1) : 20 + (i - 31) * 0.6));
  const opens = closes.map((c, i) => (i === 32 ? c - 0.5 : c - 0.05));
  const highs = closes.map((c, i) => (i === 32 ? c + 0.05 : c + 0.2));
  const lows = opens.map((o, i) => (i === 32 ? o - 0.05 : o - 0.2));
  const volumes = Array.from({ length: n }, (_, i) => (i === 32 ? 320000 : 100000));
  const s = mkSeries(closes, { opens, highs, lows, volumes });
  const mf = detectMoneyFlowSignals(s);
  assert.ok(mf.signals.some((x) => x.i === 32 && (x.kind === 'breakout' || x.kind === 'pocket')));
  assert.ok(Number.isFinite(mf.lastCmf) && mf.lastCmf > 0);
  assert.equal(mf.obvBreak20, true);
  assert.match(mf.summaryLine, /CMF\(20\)/);
});


