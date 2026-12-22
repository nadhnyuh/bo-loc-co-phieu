import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergeData, canonical, TOMBSTONE_MS } from '../../src/ui/merge.js';
import { PRESETS } from '../../src/screener/model.js';

const DAY = 86400000;
const NOW = Date.UTC(2026, 11, 21);
const base = { exchanges: ['HOSE'], minValueBn: 2 };
const conds = (min = 70) => [{ id: 'c1', on: true, type: 'rs', min }];
const mk = (id, name, extra = {}) => ({ id, name, base: structuredClone(base), conditions: conds(extra.min), ...('updatedAt' in extra ? { updatedAt: extra.updatedAt } : {}) });
const T = NOW - 10 * DAY; // inside the tombstone window
const data = (presets = [], deleted = []) => ({ presets, deleted });
const merge = (l, r, now = NOW) => mergeData(l, r, { now });
const ids = (m) => m.presets.map((p) => p.id);

test('chỉ có ở một bên: giữ nguyên', () => {
  const m = merge(data([mk('a', 'A', { updatedAt: 1 })]), data([mk('b', 'B', { updatedAt: 2 })]));
  assert.deepEqual(ids(m).sort(), ['a', 'b']);
  assert.deepEqual(m.deleted, []);
});

test('hai bên giống nhau: không đổi, canonical bằng nhau', () => {
  const a = data([mk('a', 'A', { updatedAt: 5 })]);
  const m = merge(a, structuredClone(a));
  assert.equal(canonical(m), canonical(a));
});

test('xoá vs sửa: bia mộ mới hơn updatedAt thì thắng (bộ lọc bị xoá ở cả hai nơi)', () => {
  const local = data([], [{ id: 'a', deletedAt: T + 200 }]);
  const remote = data([mk('a', 'A', { updatedAt: T + 100 })]);
  const m = merge(local, remote);
  assert.deepEqual(m.presets, []);
  assert.deepEqual(m.deleted, [{ id: 'a', deletedAt: T + 200 }]);
  // đối xứng: bia mộ ở bên kia
  const m2 = merge(remote, local);
  assert.deepEqual(m2.presets, []);
});

test('xoá vs sửa: sửa sau khi xoá thì bộ lọc thắng, bia mộ bị bỏ', () => {
  const m = merge(data([], [{ id: 'a', deletedAt: T + 100 }]), data([mk('a', 'A', { updatedAt: T + 200 })]));
  assert.deepEqual(ids(m), ['a']);
  assert.deepEqual(m.deleted, []);
});

test('xoá vs bộ lọc cũ không có updatedAt: bia mộ thắng', () => {
  const m = merge(data([], [{ id: 'u1', deletedAt: T + 50 }]), data([mk('u1', 'Cũ')]));
  assert.deepEqual(m.presets, []);
});

test('hai bên cùng sửa: updatedAt mới hơn thắng, cả nội dung lẫn tên', () => {
  const l = data([mk('a', 'Tên cũ', { updatedAt: 100, min: 60 })]);
  const r = data([mk('a', 'Tên mới', { updatedAt: 300, min: 80 })]);
  for (const m of [merge(l, r), merge(r, l)]) {
    assert.equal(m.presets.length, 1);
    assert.equal(m.presets[0].name, 'Tên mới');
    assert.equal(m.presets[0].conditions[0].min, 80);
    assert.equal(m.presets[0].updatedAt, 300);
  }
});

test('cùng updatedAt, khác nội dung: chọn như nhau ở cả hai máy (không nhân bản)', () => {
  const l = data([mk('a', 'A1', { updatedAt: 100, min: 60 })]);
  const r = data([mk('a', 'A2', { updatedAt: 100, min: 80 })]);
  assert.equal(canonical(merge(l, r)), canonical(merge(r, l)));
  assert.equal(merge(l, r).presets.length, 1);
});

test('một bên có updatedAt, bên kia (bộ lọc cũ) không có, nội dung khác: giữ cả hai, không bên nào mất', () => {
  const stamped = mk('u1', 'Mới', { updatedAt: 5000, min: 80 });
  const old = mk('u1', 'Cũ', { min: 60 });
  for (const m of [merge(data([old]), data([stamped])), merge(data([stamped]), data([old]))]) {
    assert.equal(m.presets.length, 2);
    assert.deepEqual(m.presets.map((p) => p.name).sort(), ['Cũ', 'Mới']);
    assert.equal(new Set(ids(m)).size, 2);
  }
});

test('mergeData không để lại bộ lọc nào thiếu updatedAt; bộ lọc cũ được gán 1', () => {
  const m = merge(data([mk('u1', 'Cũ A', { min: 60 }), mk('u2', 'Mới', { updatedAt: 9 })]), data([mk('u3', 'Cũ B', { min: 75 })]));
  assert.ok(m.presets.every((p) => Number.isFinite(p.updatedAt)));
  assert.equal(m.presets.find((p) => p.id === 'u1').updatedAt, 1);
  assert.equal(m.presets.find((p) => p.id === 'u3').updatedAt, 1);
  assert.equal(m.presets.find((p) => p.id === 'u2').updatedAt, 9);
});

test('cùng nội dung, một bên có dấu một bên không: chỉ một bộ lọc', () => {
  const a = mk('u1', 'Giống', { updatedAt: 5000 });
  const b = mk('u1', 'Giống');
  for (const m of [merge(data([a]), data([b])), merge(data([b]), data([a]))]) {
    assert.equal(m.presets.length, 1);
    assert.equal(m.presets[0].updatedAt, 5000);
  }
});

test('bộ lọc đóng dấu 1 vẫn bị bia mộ xoá', () => {
  const m = merge(data([], [{ id: 'u1', deletedAt: T }]), data([mk('u1', 'Cũ', { updatedAt: 1 })]));
  assert.deepEqual(m.presets, []);
});

test('planSync ổn định: có bộ lọc chưa đóng dấu thì báo đổi một lần, lần sau thì không', async () => {
  const { planSync } = await import('../../src/ui/merge.js');
  const local = data([mk('u1', 'Cũ', { min: 60 })]);
  const remote = data([mk('u1', 'Mới', { updatedAt: 5000, min: 80 })]);
  const p1 = planSync(local, remote, { now: NOW });
  assert.equal(p1.changedLocal, true);
  assert.equal(p1.push, true);
  assert.equal(p1.merged.presets.length, 2);
  const p2 = planSync(structuredClone(p1.merged), structuredClone(p1.merged), { now: NOW });
  assert.deepEqual([p2.changedLocal, p2.push], [false, false]);
});

test('lần đầu: cùng id, khác nội dung, cả hai không có updatedAt -> giữ cả hai, bản trên máy nhận id mới', () => {
  const local = data([mk('u1', 'Của máy này', { min: 60 })]);
  const remote = data([mk('u1', 'Của gist', { min: 80 })]);
  const m = merge(local, remote);
  assert.equal(m.presets.length, 2);
  const kept = m.presets.find((p) => p.id === 'u1');
  assert.equal(kept.name, 'Của gist');
  const moved = m.presets.find((p) => p.id !== 'u1');
  assert.equal(moved.name, 'Của máy này');
  assert.match(moved.id, /^u-[a-z0-9]{10}$/);
});

test('lần đầu: cùng id, cùng nội dung, không updatedAt -> gộp thành một', () => {
  const m = merge(data([mk('u1', 'Giống')]), data([mk('u1', 'Giống')]));
  assert.equal(m.presets.length, 1);
});

test('trùng tên giữa hai id khác nhau: bộ thắng sau thêm (2), (3)', () => {
  const l = data([mk('a', 'Chung', { updatedAt: 100 })]);
  const r = data([mk('b', 'Chung', { updatedAt: 200 }), mk('c', 'Chung', { updatedAt: 300 })]);
  const m = merge(l, r);
  const byId = Object.fromEntries(m.presets.map((p) => [p.id, p.name]));
  assert.deepEqual(byId, { a: 'Chung', b: 'Chung (2)', c: 'Chung (3)' });
  // chạy lại trên kết quả thì không đổi nữa
  assert.equal(canonical(merge(m, m)), canonical(m));
});

test('trùng tên với bộ có sẵn: thêm (2)', () => {
  const m = merge(data([mk('a', PRESETS[0].name, { updatedAt: 1 })]), data());
  assert.equal(m.presets[0].name, `${PRESETS[0].name} (2)`);
});

test('tên dài 60 ký tự vẫn không vượt 60 sau khi thêm hậu tố', () => {
  const long = 'x'.repeat(60);
  const m = merge(data([mk('a', long, { updatedAt: 1 }), mk('b', long, { updatedAt: 2 })]), data());
  assert.ok(m.presets.every((p) => p.name.length <= 60));
  assert.equal(new Set(m.presets.map((p) => p.name)).size, 2);
});

test('bộ lỗi bị bỏ (đếm dropped), điều kiện loại đã gỡ bị bỏ riêng nó', () => {
  const bad = { ...mk('x', 'Hỏng', { updatedAt: 1 }), base: { exchanges: [], minValueBn: 1 } };
  const withBp = { ...mk('y', 'Có bp', { updatedAt: 1 }), conditions: [...conds(), { id: 'b', on: true, type: 'bp', min: 55, max: 100 }] };
  const m = merge(data([bad, 'rác', { id: 5 }]), data([withBp]));
  assert.deepEqual(ids(m), ['y']);
  assert.deepEqual(m.presets[0].conditions.map((c) => c.type), ['rs']);
  assert.equal(m.dropped, 3);
});

test('bia mộ quá 90 ngày bị dọn, mới hơn thì giữ; bia mộ hỏng bị bỏ', () => {
  const old = { id: 'old', deletedAt: NOW - TOMBSTONE_MS - 1 };
  const edge = { id: 'edge', deletedAt: NOW - TOMBSTONE_MS };
  const fresh = { id: 'fresh', deletedAt: NOW - DAY };
  const m = merge(data([], [old, fresh, { id: 'z' }, 'x']), data([], [edge]));
  assert.deepEqual(m.deleted.map((t) => t.id).sort(), ['edge', 'fresh']);
});

test('cùng id có hai bia mộ: giữ cái mới hơn', () => {
  const m = merge(data([], [{ id: 'a', deletedAt: 10 + NOW - DAY }]), data([], [{ id: 'a', deletedAt: 20 + NOW - DAY }]));
  assert.deepEqual(m.deleted, [{ id: 'a', deletedAt: 20 + NOW - DAY }]);
});

test('thứ tự: bộ của máy này trước, bộ chỉ có ở gist sau', () => {
  const m = merge(data([mk('b', 'B', { updatedAt: 1 }), mk('a', 'A', { updatedAt: 1 })]), data([mk('c', 'C', { updatedAt: 1 })]));
  assert.deepEqual(ids(m), ['b', 'a', 'c']);
});

test('remote = null (chưa kéo được): không có kế hoạch đẩy', async () => {
  const { planSync } = await import('../../src/ui/merge.js');
  const local = data([mk('a', 'A', { updatedAt: 1 })]);
  assert.deepEqual(planSync(local, null, { now: NOW }), { push: false, merged: null, changedLocal: false });
});

test('planSync: không bao giờ đẩy danh sách rỗng đè lên gist đang có bộ lọc', async () => {
  const { planSync } = await import('../../src/ui/merge.js');
  const remote = data([mk('a', 'A', { updatedAt: 1 })]);
  // máy trống chưa từng có gì: gộp ra đủ bộ của gist, không đẩy
  const p = planSync(data(), remote, { now: NOW });
  assert.equal(p.push, false);
  assert.equal(p.changedLocal, true);
  assert.deepEqual(ids(p.merged), ['a']);
});

test('planSync: đẩy khi máy có thay đổi, không đẩy khi giống hệt', async () => {
  const { planSync } = await import('../../src/ui/merge.js');
  const remote = data([mk('a', 'A', { updatedAt: 1 })]);
  const local = data([mk('a', 'A', { updatedAt: 1 }), mk('b', 'B', { updatedAt: 2 })]);
  const p = planSync(local, remote, { now: NOW });
  assert.equal(p.push, true);
  assert.equal(p.changedLocal, false);
  const same = planSync(remote, structuredClone(remote), { now: NOW });
  assert.deepEqual([same.push, same.changedLocal], [false, false]);
});

test('planSync: xoá hết ở máy này vẫn đẩy được (có bia mộ), không bị coi là rỗng', async () => {
  const { planSync } = await import('../../src/ui/merge.js');
  const remote = data([mk('a', 'A', { updatedAt: 1 })]);
  const local = data([], [{ id: 'a', deletedAt: NOW - 1000 }]);
  const p = planSync(local, remote, { now: NOW });
  assert.equal(p.push, true);
  assert.deepEqual(p.merged.presets, []);
  assert.deepEqual(p.merged.deleted.map((t) => t.id), ['a']);
});

test('hai máy đồng bộ lần lượt hội tụ về cùng một kết quả', () => {
  const A = data([mk('a', 'A', { updatedAt: 1 }), mk('b', 'B', { updatedAt: 1 })]);
  const B = structuredClone(A);
  A.presets[0] = mk('a', 'A sửa', { updatedAt: 500, min: 90 });
  B.presets = B.presets.filter((p) => p.id !== 'b');
  B.deleted.push({ id: 'b', deletedAt: 600 + NOW - DAY });
  const g1 = merge(A, data());
  const g2 = merge(B, g1);
  const a2 = merge(A, g2);
  assert.equal(canonical(a2), canonical(g2));
  assert.deepEqual(ids(g2), ['a']);
  assert.equal(g2.presets[0].name, 'A sửa');
});

test('tên đặt cho bộ có sẵn đi theo đồng bộ; trùng tên thì bộ của người dùng thêm (2)', () => {
  const { id, name } = PRESETS[0];
  const named = { ...mk(id, name, { updatedAt: T + 1 }), label: 'Tên mới' };
  for (const m of [merge(data([named]), data()), merge(data(), data([named]))]) assert.equal(m.presets[0].label, 'Tên mới');
  // an older page that does not know labels may send the same record back without it
  const bare = mk(id, name, { updatedAt: T + 1 });
  for (const m of [merge(data([named]), data([bare])), merge(data([bare]), data([named]))]) assert.equal(m.presets[0].label, 'Tên mới');
  assert.equal(merge(data([named]), data([{ ...bare, updatedAt: T + 2 }])).presets[0].label, undefined); // newer wins
  const clash = merge(data([mk('a', 'Tên mới', { updatedAt: T })]), data([named]));
  assert.deepEqual(clash.presets.map((p) => p.label ?? p.name).sort(), ['Tên mới', 'Tên mới (2)']);
  assert.equal(clash.presets.find((p) => p.id === id).label, 'Tên mới');
});

test('bản sửa của bộ có sẵn: giữ tên bộ có sẵn (không thêm (2)), mới hơn thắng, dấu xoá khôi phục ở máy kia', () => {
  const { id, name } = PRESETS[0];
  const m = merge(data([mk(id, 'Tên cũ', { updatedAt: T + 1, min: 60 })]), data([mk(id, name, { updatedAt: T + 2, min: 80 })]));
  assert.deepEqual(m.presets.map((p) => [p.id, p.name, p.conditions[0].min]), [[id, name, 80]]);
  const back = merge(m, data([], [{ id, deletedAt: T + 3 }]));
  assert.deepEqual([back.presets.length, back.deleted.length], [0, 1]);
  // a user's own set may not take the built-in's name even when an override exists
  const two = merge(data([mk(id, name, { updatedAt: T + 1 }), mk('a', name, { updatedAt: T })]), data());
  assert.deepEqual(two.presets.map((p) => p.name).sort(), [name, `${name} (2)`].sort());
});
