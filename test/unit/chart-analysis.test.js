import { test } from 'node:test';
import assert from 'node:assert/strict';
import { macd } from '../../src/indicators/indicators.js';
import {
  findPivots,
  horizontalLevels,
  trendLines,
  analyzePriceVolume,
  detectDivergence,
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

  // vnindexAssessment: tu dong gom nen tuan + do rong thi truong (% ma tren MA50)
  const vniRes = vnindexAssessment(ds);
  assert.ok(vniRes?.stock?.w?.close?.length >= 20);
  assert.ok(vniRes?.assessment?.momentum?.some((t) => /Độ rộng thị trường/i.test(t)));
});
