import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stateOwnership, orgOwnership, normName, STATE_TICKERS, STATE_NAME_PARTS, MAX_ORG_HOLDERS } from '../../src/shared/state-own.js';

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

test('orgOwnership: bao gom to chuc nha nuoc, nuoc ngoai, quy; bo "Khac"', () => {
  assert.equal(MAX_ORG_HOLDERS, 8);
  const list = [
    { ticker: 'SCIC', name: 'Tổng Công ty Đầu Tư Và Kinh Doanh Vốn Nhà Nước - Công ty TNHH', ownPercent: 0.0567 },
    { ticker: '', name: 'Dragon Capital Fund', ownPercent: 0.1 },
    { ticker: '', name: 'Quỹ ETF VFMVN30', ownPercent: 0.04 },
    { ticker: '', name: 'Ngân hàng TMCP Ngoại thương', ownPercent: 0.03 },
    { ticker: '', name: 'Kwe Beteiligungen AG', ownPercent: 0.25 },
    { ticker: '', name: 'Nguyễn Văn B', ownPercent: 0.02 },
    { ticker: 'XYZ', name: 'Ông Trần Văn C', ownPercent: 0.01 },
    { ticker: '', name: 'Khác', ownPercent: 0.4933 },
  ];
  const r = orgOwnership(list);
  assert.equal(r.pct, 47.67);
  assert.deepEqual(r.holders.map((h) => h.pct), [25, 10, 5.67, 4, 3]);
});

test('orgOwnership: loai tru ca nhan ro rang (ong/ba/mr/mrs/ms/dr) du co ticker', () => {
  const list = [
    { ticker: 'AAA', name: 'Ông Nguyễn Văn A', ownPercent: 0.05 },
    { ticker: 'AAA', name: 'Bà Lê Thị B', ownPercent: 0.04 },
    { ticker: 'AAA', name: 'Mr. John Doe', ownPercent: 0.03 },
    { ticker: 'AAA', name: 'Mrs Jane Doe', ownPercent: 0.02 },
    { ticker: 'AAA', name: 'Ms Mary', ownPercent: 0.01 },
    { ticker: 'AAA', name: 'Dr Smith', ownPercent: 0.01 },
  ];
  assert.deepEqual(orgOwnership(list), { pct: 0, holders: [] });
});

test('orgOwnership: sap giam dan, toi da 8, cat ten 100 ky tu; khong hop le -> null', () => {
  const list = Array.from({ length: 10 }, (_, i) => ({
    ticker: '',
    name: `Công ty CP Số ${i} ${'A'.repeat(120)}`,
    ownPercent: (i + 1) / 100,
  }));
  const r = orgOwnership(list);
  assert.equal(r.pct, 55);
  assert.equal(r.holders.length, 8);
  assert.deepEqual(r.holders.map((h) => h.pct), [10, 9, 8, 7, 6, 5, 4, 3]);
  assert.ok(r.holders.every((h) => h.name.length <= 100));

  for (const x of [undefined, null, [], 'x', [{ name: 'Khác', ownPercent: 1 }], [{ name: 'A', ownPercent: NaN }]]) {
    assert.equal(orgOwnership(x), null, JSON.stringify(x));
  }
});

test('orgOwnership: tu khoa ngan (ag, bo, co, quy) khong bat nham ten nguoi', () => {
  const list = [
    { ticker: '', name: 'Nguyễn Gia Bảo', ownPercent: 0.05 }, // chua "gia" (khong phai "ag")
    { ticker: '', name: 'Phạm Hoàng Minh', ownPercent: 0.04 },
    { ticker: '', name: 'Lê Quý Đôn', ownPercent: 0.03 }, // "quy " -> luu y: bo dau thanh "quy " -> match neu khong co quy dinh rieng
    { ticker: '', name: 'Eco Group', ownPercent: 0.02 }, // group
  ];
  const r = orgOwnership([list[0], list[1], list[3]]);
  assert.equal(r.pct, 2);
  assert.deepEqual(r.holders, [{ name: 'Eco Group', pct: 2 }]);
});

test('masked <SENSITIVE_ENTITY>: tat ca bi che -> null cho ca stateOwnership va orgOwnership; che 1 phan -> bo dong che', () => {
  const maskedAll = [
    { ticker: 'REE', name: '<SENSITIVE_ENTITY>', ownPercent: 0.4167 },
    { ticker: 'REE', name: '<SENSITIVE_ENTITY>', ownPercent: 0.1286 },
    { ticker: 'REE', name: 'Khác', ownPercent: 0.4547 },
  ];
  assert.equal(stateOwnership(maskedAll), null);
  assert.equal(orgOwnership(maskedAll, 'REE'), null);
  assert.equal(orgOwnership(maskedAll), null);

  const mixed = [
    { ticker: 'REE', name: '<SENSITIVE_ENTITY>', ownPercent: 0.4167 },
    { ticker: 'SCIC', name: 'SCIC', ownPercent: 0.0667 },
  ];
  assert.deepEqual(stateOwnership(mixed), { pct: 6.67, holders: [{ name: 'SCIC', pct: 6.67 }] });
  assert.deepEqual(orgOwnership(mixed, 'REE'), { pct: 6.67, holders: [{ name: 'SCIC', pct: 6.67 }] });
});

test('orgOwnership: bo qua ticker trung ma co phieu dang xem (ca nhan khong bi tinh nham la to chuc)', () => {
  const r = orgOwnership(FPT, 'FPT');
  assert.deepEqual(r, {
    pct: 5.67,
    holders: [{ name: 'Tổng Công ty Đầu Tư Và Kinh Doanh Vốn Nhà Nước - Công ty TNHH', pct: 5.67 }],
  });
  const b = orgOwnership(BMP, 'BMP');
  assert.equal(b.pct, 45);
  assert.deepEqual(b.holders.map((h) => h.name), ['Kwe Beteiligungen AG', 'Nan Yang Investment Pte']);
});


