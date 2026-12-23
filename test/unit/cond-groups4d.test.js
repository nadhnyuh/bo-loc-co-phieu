// Buoc 4d: man dieu kien gom theo nhom (chi doi cach hien thi) va tieu de the la ten day du cua chi so.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { condGroupLabel, groupConds, condTitle, addTypeGroups, addTree, TYPE_LABELS, FUND_INFO } from '../../src/ui/view.js';
import { FUND_GROUPS, FUND_METRICS, PRESETS } from '../../src/screener/model.js';

const t = (type, id) => ({ id, on: true, type });
const f = (metric, id) => ({ id, on: true, type: 'fund', metric, min: 1, max: null });

test('nhan nhom trung nhan trong menu "Them dieu kien"', () => {
  const labels = new Set(addTypeGroups().map((g) => g.label));
  for (const g of FUND_GROUPS) assert.ok(labels.has(condGroupLabel(f(g.metrics[0], 'x'))), g.label);
  assert.equal(condGroupLabel(t('priceMa', 'a')), 'Kỹ thuật');
  assert.equal(condGroupLabel(t('vnindexMa', 'a')), 'Thị trường');
  assert.equal(condGroupLabel(f('pe', 'a')), 'Cơ bản · Định giá');
});

test('moi metric co nhom; metric an stockDiv3y vao nhom Co tuc; metric la vao "Cơ bản · Khác"', () => {
  for (const m of FUND_METRICS) assert.ok(condGroupLabel(f(m, 'x')), m);
  assert.equal(condGroupLabel(f('stockDiv3y', 'x')), 'Cơ bản · Cổ tức');
  assert.equal(condGroupLabel(f('khongco', 'x')), 'Cơ bản · Khác');
  assert.equal(condGroupLabel({ id: 'z', on: true, type: 'laLam' }), 'Khác');
});

test('groupConds: nhom theo thu tu co dinh, thu tu trong nhom giu nguyen, khong mat/khong nhan doi dieu kien', () => {
  const list = [t('vnindexMa', '1'), f('roe', '2'), t('priceMa', '3'), f('pe', '4'), t('rs', '5'), f('pb', '6'), f('roa', '7')];
  const g = groupConds(list);
  assert.deepEqual(g.map((x) => x.label), ['Kỹ thuật', 'Cơ bản · Định giá', 'Cơ bản · Hiệu quả', 'Thị trường']);
  assert.deepEqual(g.map((x) => x.conds.map((c) => c.id)), [['3', '5'], ['4', '6'], ['2', '7'], ['1']]);
  assert.deepEqual(g.flatMap((x) => x.conds).map((c) => c.id).sort(), ['1', '2', '3', '4', '5', '6', '7']);
  assert.equal(g.flatMap((x) => x.conds).every((c) => list.includes(c)), true, 'cung tham chieu, khong sao chep');
  assert.deepEqual(list.map((c) => c.id), ['1', '2', '3', '4', '5', '6', '7'], 'khong doi mang goc');
});

test('groupConds: rong -> rong; moi mau co san deu gom du', () => {
  assert.deepEqual(groupConds([]), []);
  for (const p of PRESETS) {
    const g = groupConds(p.conditions.map((c, i) => ({ ...c, id: `c${i}` })));
    assert.equal(g.reduce((n, x) => n + x.conds.length, 0), p.conditions.length, p.name);
  }
});

test('condTitle: chi so co ban lay ten day du, loai khac giu ten loai', () => {
  assert.equal(condTitle(f('stockDivYears', 'a')), FUND_INFO.stockDivYears.label);
  assert.equal(condTitle(f('khongco', 'a')), TYPE_LABELS.fund);
  assert.equal(condTitle(t('priceMa', 'a')), TYPE_LABELS.priceMa);
});

test('addTree: Kỹ thuật, Chỉ số cơ bản (thư mục con), Thị trường; không mất hay lặp điều kiện nào', () => {
  const tree = addTree();
  assert.deepEqual(tree.map((x) => x.label), ['Kỹ thuật', 'Chỉ số cơ bản', 'Thị trường']);
  assert.deepEqual(tree[1].groups.map((x) => x.label), FUND_GROUPS.map((x) => x.label));
  const leaves = tree.flatMap((x) => (x.groups ?? [x]).flatMap((y) => y.items));
  assert.deepEqual(leaves, addTypeGroups().flatMap((x) => x.items));
});
