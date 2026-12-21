import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stateOwnership, normName, STATE_TICKERS, STATE_NAME_PARTS } from '../../src/shared/state-own.js';

const GAS = [
  { no: 1, ticker: 'PETROVN', name: 'Tập Đoàn Công Nghiệp – Năng Lượng Quốc Gia Việt Nam', ownPercent: 0.9576 },
  { no: 2, ticker: 'GAS', name: 'Nguyễn Văn A', ownPercent: 0.0001 },
  { no: 3, ticker: 'GAS', name: 'Khác', ownPercent: 0.0423 },
];
const FPT = [
  { no: 1, ticker: 'SCIC', name: 'Tổng Công ty Đầu Tư Và Kinh Doanh Vốn Nhà Nước - Công ty TNHH', ownPercent: 0.0567 },
  { no: 2, ticker: 'FPT', name: 'Trương Gia Bình', ownPercent: 0.0602 },
  { no: 3, ticker: 'FPT', name: 'Khác', ownPercent: 0.8 },
];
const BMP = [
  { no: 1, ticker: 'NAWA', name: 'Nan Yang Investment Pte', ownPercent: 0.2 },
  { no: 2, ticker: 'KWEBAG', name: 'Kwe Beteiligungen AG', ownPercent: 0.25 },
  { no: 3, ticker: 'BMP', name: 'Cá nhân B', ownPercent: 0.01 },
  { no: 4, ticker: 'BMP', name: 'Khác', ownPercent: 0.54 },
];

test('normName: bo dau (ca d), chu thuong, bo gach, gop khoang trang', () => {
  assert.equal(normName('  Tập Đoàn Công Nghiệp – Năng Lượng  Quốc Gia Việt Nam '), 'tap doan cong nghiep nang luong quoc gia viet nam');
  assert.equal(normName('Vốn Nhà Nước - Công ty TNHH'), 'von nha nuoc cong ty tnhh');
  assert.equal(normName(null), '');
});

test('GAS: PETROVN 95,76%', () => {
  assert.deepEqual(stateOwnership(GAS), { pct: 95.76, holders: [{ name: 'Tập Đoàn Công Nghiệp – Năng Lượng Quốc Gia Việt Nam', pct: 95.76 }] });
});

test('FPT: SCIC 5,67% theo ten (Von Nha Nuoc) va ma SCIC', () => {
  assert.deepEqual(stateOwnership(FPT), { pct: 5.67, holders: [{ name: 'Tổng Công ty Đầu Tư Và Kinh Doanh Vốn Nhà Nước - Công ty TNHH', pct: 5.67 }] });
});

test('BMP: co dong ngoai va ca nhan -> 0, khong ai khop', () => {
  assert.deepEqual(stateOwnership(BMP), { pct: 0, holders: [] });
});

test('khop theo ma to chuc du ten khong co tu khoa', () => {
  const r = stateOwnership([{ ticker: 'evn', name: 'Công ty ABC', ownPercent: 0.51 }, { ticker: 'XYZ', name: 'Ai đó', ownPercent: 0.1 }]);
  assert.deepEqual(r, { pct: 51, holders: [{ name: 'Công ty ABC', pct: 51 }] });
  for (const t of ['SCIC', 'PETROVN', 'EVN', 'VNPT', 'VIETTEL', 'VINACOMIN', 'TKV', 'VINACHEM', 'PLX_HOLD']) assert.ok(STATE_TICKERS.includes(t), t);
});

test('khop theo tu khoa trong ten (bo, UBND, quan doi...)', () => {
  for (const name of ['Bộ Tài Chính', 'Bộ Quốc Phòng', 'Bộ Công An', 'Bộ Công Thương', 'Bộ Giao thông Vận tải', 'Bộ Xây dựng', 'Bộ Nông nghiệp và PTNT', 'Uỷ ban Nhân dân TP X', 'UBND tỉnh Y', 'Quân đội', 'Vốn Nhà nước tại DN']) {
    assert.equal(stateOwnership([{ ticker: 'Z', name, ownPercent: 0.1 }]).pct, 10, name);
  }
  assert.ok(STATE_NAME_PARTS.includes('nha nuoc'));
});

test('tap doan / tong cong ty ... Viet Nam la nha nuoc; co phan / CP / JSC thi khong', () => {
  assert.equal(stateOwnership([{ ticker: 'Z', name: 'Tổng Công ty Điện lực Việt Nam', ownPercent: 0.3 }]).pct, 30);
  assert.equal(stateOwnership([{ ticker: 'Z', name: 'Tập đoàn Than Khoáng sản Việt Nam', ownPercent: 0.3 }]).pct, 30);
  // false positives
  assert.equal(stateOwnership([{ ticker: 'Z', name: 'Công ty Cổ phần Tập đoàn ABC Việt Nam', ownPercent: 0.3 }]).pct, 0);
  assert.equal(stateOwnership([{ ticker: 'Z', name: 'Tập đoàn ABC Cổ phần Việt Nam', ownPercent: 0.3 }]).pct, 0);
  assert.equal(stateOwnership([{ ticker: 'Z', name: 'Tổng Công ty CP Xây dựng Việt Nam', ownPercent: 0.3 }]).pct, 0);
  assert.equal(stateOwnership([{ ticker: 'Z', name: 'Tập đoàn XYZ JSC Việt Nam', ownPercent: 0.3 }]).pct, 0);
  assert.equal(stateOwnership([{ ticker: 'Z', name: 'Tập đoàn ABC Singapore', ownPercent: 0.3 }]).pct, 0); // khong ket thuc bang Viet Nam
});

test('cong don nhieu co dong nha nuoc, lam tron 2 chu so', () => {
  const r = stateOwnership([
    { ticker: 'SCIC', name: 'SCIC', ownPercent: 0.123456 },
    { ticker: 'Z', name: 'Bộ Tài chính', ownPercent: 0.1 },
    { ticker: 'Z', name: 'Cá nhân', ownPercent: 0.2 },
  ]);
  assert.equal(r.pct, 22.35);
  assert.equal(r.holders.length, 2);
  assert.equal(r.holders[0].pct, 12.35);
});

test('rong / khong hop le -> null; chi co "Khac" -> null; dong hong bi bo', () => {
  for (const x of [undefined, null, [], 'x', 5, {}, [{ name: 'Khác', ownPercent: 1 }], [null, 3, { name: 'A' }, { name: 'B', ownPercent: 'x' }, { name: 'C', ownPercent: NaN }]]) {
    assert.equal(stateOwnership(x), null, JSON.stringify(x));
  }
  assert.deepEqual(stateOwnership([{ name: 'Bộ Tài chính', ownPercent: 0.2 }, { name: 'B', ownPercent: 'x' }]), { pct: 20, holders: [{ name: 'Bộ Tài chính', pct: 20 }] });
});

test('"Khac" (khong dau, viet hoa kieu khac) bi bo qua du co ticker nha nuoc', () => {
  assert.deepEqual(stateOwnership([{ ticker: 'SCIC', name: ' KHÁC ', ownPercent: 0.5 }, { ticker: 'Z', name: 'Cá nhân', ownPercent: 0.1 }]), { pct: 0, holders: [] });
});
