import { test } from 'node:test';
import assert from 'node:assert/strict';
import { quickAssessment, aiBriefText } from '../../src/dash/ticker.js';

const mkSeries = (n, base = 10000, step = 100, vol = 100000) => ({
  date: Array.from({ length: n }, (_, i) => {
    const dt = new Date(Date.UTC(2025, 0, 1 + i));
    return dt.toISOString().slice(0, 10);
  }),
  open: Array.from({ length: n }, (_, i) => base + i * step),
  high: Array.from({ length: n }, (_, i) => base + i * step + 200),
  low: Array.from({ length: n }, (_, i) => base + i * step - 200),
  close: Array.from({ length: n }, (_, i) => base + i * step),
  volume: Array.from({ length: n }, () => vol),
});

const mkPeers = (indId, ind, list) => list.map((f, i) => ({
  t: `P${i + 1}`,
  ex: 'HOSE',
  mc: 10e12,
  d: mkSeries(220, 20000, 30),
  f: { indId, ind, ...f },
}));

test('quickAssessment: tra null khi thieu ma; tong hop 4 lang kinh + chip + boi canh thi truong/nganh', () => {
  assert.equal(quickAssessment(null, null), null);
  assert.equal(quickAssessment({}, null), null);

  const stock = {
    t: 'FPT',
    ex: 'HOSE',
    mc: 150e12,
    d: mkSeries(220, 100000, 200, 500000),
    w: mkSeries(210, 60000, 400, 2500000),
    fgn: Array.from({ length: 25 }, (_, i) => [20260201 + i, 2.5]),
    f: {
      name: 'FPT Corp',
      ind: 'Công nghệ Thông tin',
      indId: '9500',
      pe: 18,
      pb: 4.2,
      roe: 25,
      roic: 21,
      grossMargin: 38,
      netMargin: 15,
      netDebtEq: -0.25,
      debtEq: 0.4,
      ebitInt: 14,
      cfo: 10500,
      fcf: 6200,
      cfoProfit: 1.15,
      coreShare: 92,
      stateOwn: 6,
      orgOwn: 34,
      foreign: 49,
      yr: { profit: [9000, 7800, 6500, 5400, 4500] },
      cagr: { profit: [15, 18, 20], revenue: [14, 16, 17] },
      divByYear: {
        2025: { cash: 20, stock: 15 },
        2024: { cash: 20, stock: 15 },
        2023: { cash: 20, stock: 15 },
      },
      gq: {
        last: [2026, 3],
        profit: [22, 20, 19, 18],
        revenue: [18, 17, 16, 15],
        roe: [25, 24.5, 24, 23.5],
        roic: [21, 20.5, 20, 19.5],
        gm: [39, 38, 37, 36, 35, 35.5, 35, 34],
        cfo: [10500, 9800, 9200, 8800],
      },
    },
  };
  const peers = mkPeers('9500', 'Công nghệ Thông tin', [
    { pe: 22, pb: 4.5, roe: 18 },
    { pe: 24, pb: 4.8, roe: 16 },
    { pe: 20, pb: 4.0, roe: 17 },
    { pe: 25, pb: 5.0, roe: 15 },
  ]);
  const ds = {
    session: { date: stock.d.date.at(-1), closed: true },
    market: { vnindex: mkSeries(220, 1200, 1.5), peHist: [{ d: stock.d.date.at(-1), v: 13.8 }] },
    stocks: [stock, ...peers],
  };
  const scores = {
    valuation: { score: 7.4, label: 'Khá', reasons: [{ ok: true, text: 'P/E 18,0 thấp hơn trung vị ngành' }] },
    quality: { score: 8.6, label: 'Tốt', reasons: [{ ok: true, text: 'ROE 25% và ROIC 21% bền bỉ' }, { ok: true, text: 'CFO vượt lợi nhuận' }] },
    technical: { score: 7.8, label: 'Tốt', reasons: [{ ok: true, text: 'Xu hướng tăng rõ trên MA50 và MA200' }] },
  };
  const history = { checked: 30, entries: [{ date: '2026-03-01', sets: ['Tăng trưởng sạch'] }] };

  const qa = quickAssessment(stock, ds, { scores, flags: [], history });
  assert.ok(qa);
  assert.equal(qa.flagCount, 0);
  assert.ok(Array.isArray(qa.chips) && qa.chips.length >= 3);
  assert.ok(qa.chips.some((c) => /Định giá/.test(c.text)));
  assert.ok(qa.chips.some((c) => /Chất lượng/.test(c.text)));
  assert.ok(qa.chips.some((c) => /Kỹ thuật/.test(c.text)));
  assert.match(qa.overview, /VN-Index/);
  assert.match(qa.overview, /Công nghệ Thông tin/);
  assert.ok(Array.isArray(qa.moat) && qa.moat.length >= 2);
  assert.ok(qa.moat.some((s) => /tiền mặt ròng|biên gộp|cổ tức/i.test(s)));
  assert.ok(Array.isArray(qa.valuation) && qa.valuation.length >= 1);
  assert.ok(qa.valuation.some((s) => /P\/E|trung vị ngành|MA200/i.test(s)));
  assert.ok(Array.isArray(qa.risks) && qa.risks.length >= 1);
  assert.ok(Array.isArray(qa.checks) && qa.checks.length >= 1 && qa.checks.length <= 3);

  // Backwards-compatible aliases
  assert.ok(qa.strengths.length >= 1 && qa.cautions.length >= 1);
  const full = [qa.overview, ...qa.moat, ...qa.valuation, ...qa.risks, ...qa.checks].join(' ');
  assert.doesNotMatch(full, /NaN|undefined|khuyến nghị mua|nên mua ngay|Buffett|Munger|Graham/i);
});

test('quickAssessment: phat hien mau thuan Co ban tot nhung gia duoi MA200 va dat cau hoi do ni dong giay', () => {
  const down = mkSeries(220, 60000, -120, 300000);
  const stock = {
    t: 'GOOD',
    ex: 'HOSE',
    mc: 20e12,
    d: down,
    f: { name: 'Good Co', ind: 'Bán lẻ', indId: '5300', roe: 22, roic: 18, pe: 11, pb: 2.1, stateOwn: 45 },
  };
  const ds = {
    session: { date: down.date.at(-1), closed: true },
    market: { vnindex: mkSeries(220, 1200, 1) },
    stocks: [stock],
  };
  const scores = {
    valuation: { score: 7.5, label: 'Khá', reasons: [{ ok: true, text: 'P/E hấp dẫn' }] },
    quality: { score: 8.1, label: 'Tốt', reasons: [{ ok: true, text: 'ROE 22% ổn định' }] },
    technical: { score: 2.5, label: 'Yếu', reasons: [{ ok: false, text: 'Giá dưới MA200' }] },
  };
  const qa = quickAssessment(stock, ds, { scores, flags: [] });
  assert.ok(qa.contradictions.some((c) => /MA200|xu hướng/i.test(c)));
  assert.ok(qa.risks.some((c) => /MA200|xu hướng/i.test(c)));
  assert.ok(qa.checks.some((c) => /tin tức|ĐHCĐ|giá chưa phản ánh/i.test(c)));
  assert.ok(qa.checks.some((c) => /nhà nước|thoái vốn|cổ tức/i.test(c)));
});

test('quickAssessment: phat hien gia keo cang + khoi ngoai xa, lai tang nhung CFO yeu, don bay cao tra lai mong', () => {
  // Sharp rally at the end so close is > 20% above MA20
  const rally = mkSeries(220, 20000, 0, 400000);
  for (let i = 215; i < 220; i++) {
    rally.close[i] = 28000;
    rally.high[i] = 28500;
    rally.low[i] = 27500;
    rally.open[i] = 27800;
  }
  const stock = {
    t: 'HOT',
    ex: 'HOSE',
    mc: 15e12,
    d: rally,
    fgn: Array.from({ length: 20 }, (_, i) => [20260201 + i, -2]), // -40 ti
    f: {
      name: 'Hot Co',
      ind: 'Công nghiệp',
      indId: '2700',
      pe: 20,
      pb: 3.0,
      roe: 16,
      debtEq: 2.1,
      ebitInt: 1.8,
      cfo: -200,
      cfoProfit: -0.3,
      gq: {
        last: [2026, 3],
        profit: [35, 20, 15, 10],
        gm: [18, 19, 20, 21, 23, 22, 22, 21],
      },
    },
  };
  const ds = { session: { date: rally.date.at(-1), closed: true }, market: { vnindex: mkSeries(220, 1200, 1) }, stocks: [stock] };
  const qa = quickAssessment(stock, ds, { scores: null, flags: [] });
  assert.ok(qa.contradictions.some((c) => /kéo căng|MA20/i.test(c)));
  assert.ok(qa.contradictions.some((c) => /dòng tiền|CFO/i.test(c)));
  assert.ok(qa.contradictions.some((c) => /trả lãi|EBIT/i.test(c)));
  assert.ok(qa.checks.some((c) => /lưu chuyển tiền tệ|vốn lưu động/i.test(c)));
});

test('quickAssessment: phat hien bay gia tri (P/E re nhung lai giam) va P/B dat hon ROE', () => {
  const stock = {
    t: 'TRAP',
    ex: 'HOSE',
    mc: 8e12,
    d: mkSeries(220, 15000, 10, 200000),
    f: {
      name: 'Trap Co',
      ind: 'Thép',
      indId: '1700',
      pe: 6.0,
      pb: 2.4,
      roe: 8.0,
      cagr: { profit: [-15, -12, -10] },
      gq: { last: [2026, 3], profit: [-28, -15, -10, -5] },
    },
  };
  const peers = mkPeers('1700', 'Thép', [
    { pe: 12, pb: 1.5, roe: 15 },
    { pe: 13, pb: 1.6, roe: 16 },
    { pe: 11, pb: 1.4, roe: 14 },
    { pe: 14, pb: 1.7, roe: 15 },
  ]);
  const ds = { session: { date: stock.d.date.at(-1), closed: true }, market: { vnindex: mkSeries(220, 1200, 1) }, stocks: [stock, ...peers] };
  const qa = quickAssessment(stock, ds, { scores: null, flags: [] });
  assert.ok(qa.contradictions.some((c) => /bẫy giá trị|P\/E thấp hơn ngành/i.test(c)));
  assert.ok(qa.contradictions.some((c) => /P\/B cao hơn.*ROE/i.test(c)));
});

test('quickAssessment: nhanh ngan hang soi tin dung nong + no xau/bao phu mong + LDR', () => {
  const stock = {
    t: 'BNK',
    ex: 'HOSE',
    mc: 80e12,
    d: mkSeries(220, 25000, 20, 1000000),
    f: {
      name: 'Demo Bank',
      ind: 'Ngân hàng',
      indId: '8300',
      pe: 8.5,
      pb: 1.4,
      roe: 19,
      nim: 3.6,
      cir: 33,
      ldr: 88,
      loanGrowth: 22,
      npl: 2.8,
      coverage: 68,
      provRate: 42,
      writeoff: 1.1,
      gq: { last: [2026, 3], npl: [2.8, 2.5, 2.2, 2.0], coverage: [68, 72, 78, 82], nim: [3.6, 3.7, 3.8, 3.9] },
    },
  };
  const ds = { session: { date: stock.d.date.at(-1), closed: true }, market: { vnindex: mkSeries(220, 1200, 1) }, stocks: [stock] };
  const qa = quickAssessment(stock, ds, { scores: null, flags: [] });
  assert.ok(qa.moat.some((m) => /CIR|NIM|bao phủ|tín dụng/i.test(m)));
  assert.ok(qa.contradictions.some((c) => /tín dụng nhanh|nợ xấu|bao phủ mỏng/i.test(c)));
  assert.ok(qa.checks.some((c) => /nợ nhóm 2|trái phiếu|LDR|huy động/i.test(c)));
});

test('quickAssessment: ma thieu du lieu co ban, thanh khoan mong va stale chay gon', () => {
  const stock = { t: 'NEW', ex: 'UPCOM', d: mkSeries(5, 10000, 0, 1000) };
  const qa = quickAssessment(stock, { session: { date: '2026-12-31' }, stocks: [stock] }, {});
  assert.ok(qa);
  assert.ok(qa.overview.length > 0);
  assert.ok(qa.moat.length >= 1);
  assert.ok(qa.valuation.length >= 1);
  assert.ok(qa.risks.some((r) => /thanh khoản/i.test(r)));
  assert.ok(qa.checks.some((c) => /phiên mới|giao dịch/i.test(c)));
});

test('aiBriefText: co du boi canh VN-Index, nganh, so huu, co tuc tung nam, chuoi 4 quy mo rong va prompt 4 muc', () => {
  const stock = {
    t: 'FPT',
    ex: 'HOSE',
    mc: 150e12,
    d: mkSeries(220, 100000, 200, 500000),
    f: {
      name: 'FPT Corp',
      ind: 'Công nghệ Thông tin',
      indId: '9500',
      pe: 18,
      pb: 4.2,
      roe: 25,
      roic: 21,
      ebitInt: 14,
      newCap: 2.5,
      revenue: 62000,
      foreign: 49,
      stateOwn: 6,
      orgOwn: 34,
      yr: { profit: [9000, 7800, 6500, 5400, 4500] },
      cagr: { profit: [15, 18, 20], revenue: [14, 16, 17] },
      divByYear: {
        2025: { cash: 20, stock: 15 },
        2024: { cash: 20, stock: 15 },
      },
      gq: {
        last: [2026, 3],
        profit: [22, 20, 19, 18],
        revenue: [18, 17, 16, 15],
        roe: [25, 24.5, 24, 23.5],
        roic: [21, 20.5, 20, 19.5],
        gm: [39, 38, 37, 36],
        nm: [15, 14.8, 14.5, 14.2],
        cfo: [10500, 9800, 9200, 8800],
        dInv: [22, 21, 20, 19],
        dRec: [65, 63, 62, 60],
      },
    },
  };
  const peers = mkPeers('9500', 'Công nghệ Thông tin', [
    { pe: 22, pb: 4.5, roe: 18 },
    { pe: 24, pb: 4.8, roe: 16 },
    { pe: 20, pb: 4.0, roe: 17 },
    { pe: 25, pb: 5.0, roe: 15 },
  ]);
  const ds = {
    session: { date: stock.d.date.at(-1), closed: true },
    market: { vnindex: mkSeries(220, 1200, 1.5), peHist: [{ d: stock.d.date.at(-1), v: 13.8 }] },
    stocks: [stock, ...peers],
  };

  const md = aiBriefText(stock, ds, {});
  assert.match(md, /Bối cảnh thị trường & ngành/i);
  assert.match(md, /VN-Index/);
  assert.match(md, /P\/E thị trường: 13,8/);
  assert.match(md, /EBIT\/lãi vay/);
  assert.match(md, /Cơ cấu sở hữu/);
  assert.match(md, /Cổ tức theo năm/);
  assert.match(md, /2025:/);
  assert.match(md, /ROIC \(mới → cũ\)/);
  assert.match(md, /CFO 4Q/);
  assert.match(md, /4\.\s+\*\*Phân tích các mâu thuẫn/);
  assert.doesNotMatch(md, /\bNaN\b|\bundefined\b|Buffett|Munger|Graham/i);
});

test('quickAssessment: chip RRG Tang nhiet (improve) dung tone accent (xanh ngoc) khac Dan song (good)', () => {
  // VN-Index di ngang; co phieu giam sau roi bat tang manh 12 phien cuoi -> RS-Ratio < 100, RS-Momentum >= 100 (improve)
  const n = 220;
  const vni = mkSeries(n, 1200, 0, 500000);
  const s = mkSeries(n, 50000, 0, 500000);
  for (let i = 0; i < n; i++) {
    const px = i < 140 ? 50000 : i < 215 ? 50000 - (i - 140) * 300 : 27500 + (i - 215) * 450;
    s.open[i] = px; s.high[i] = px + 200; s.low[i] = px - 200; s.close[i] = px;
  }
  const stock = { t: 'IMP', ex: 'HOSE', mc: 20e12, d: s, f: { name: 'Improve Co', ind: 'Ngân hàng', indId: '8300' } };
  const ds = { session: { date: s.date.at(-1), closed: true }, market: { vnindex: vni }, stocks: [stock] };
  const qa = quickAssessment(stock, ds, {});
  const rrgChip = qa.chips.find((c) => /^RRG ngày:/.test(c.text));
  assert.ok(rrgChip, 'phai co chip RRG ngay');
  assert.equal(rrgChip.text, 'RRG ngày: Tăng nhiệt');
  assert.equal(rrgChip.tone, 'accent');
});

