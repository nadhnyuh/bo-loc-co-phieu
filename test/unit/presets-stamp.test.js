import { test } from 'node:test';
import assert from 'node:assert/strict';
import { listPresets, savePreset, updatePreset, renamePreset, deletePreset, exportPresets, importPresets, readSyncData, writeSyncData, PRESETS_KEY } from '../../src/ui/presets.js';
import { PRESETS } from '../../src/screener/model.js';

const memStore = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, m }; };
const stateOf = (i = 0) => ({ base: { exchanges: ['HOSE'], minValueBn: 2 }, conditions: structuredClone(PRESETS[i].conditions) });
const raw = (s) => JSON.parse(s.getItem(PRESETS_KEY));

test('id mới là ngẫu nhiên, không dùng lại sau khi xoá', () => {
  const s = memStore();
  const a = savePreset(s, 'A', stateOf());
  assert.match(a, /^u-[a-z0-9]{10}$/);
  deletePreset(s, a);
  const ids = new Set([a]);
  for (let i = 0; i < 20; i++) { const id = savePreset(s, `B${i}`, stateOf()); assert.ok(!ids.has(id)); ids.add(id); }
});

test('save / update / rename ghi updatedAt; delete ghi bia mộ và bỏ bộ lọc', () => {
  const s = memStore();
  const t0 = Date.now();
  const id = savePreset(s, 'A', stateOf());
  const saved = raw(s).presets[0];
  assert.ok(saved.updatedAt >= t0);
  s.setItem(PRESETS_KEY, JSON.stringify({ v: 1, presets: [{ ...saved, updatedAt: 1 }] }));
  updatePreset(s, id, stateOf(1));
  assert.ok(raw(s).presets[0].updatedAt >= t0);
  s.setItem(PRESETS_KEY, JSON.stringify({ v: 1, presets: [{ ...raw(s).presets[0], updatedAt: 1 }] }));
  renamePreset(s, id, 'A2');
  assert.ok(raw(s).presets[0].updatedAt >= t0);
  deletePreset(s, id);
  const o = raw(s);
  assert.deepEqual(o.presets, []);
  assert.equal(o.deleted.length, 1);
  assert.equal(o.deleted[0].id, id);
  assert.ok(o.deleted[0].deletedAt >= t0);
});

test('bia mộ cũ hơn 90 ngày bị dọn khi xoá một bộ khác', () => {
  const s = memStore();
  const id = savePreset(s, 'A', stateOf());
  const o = raw(s);
  o.deleted = [{ id: 'cu', deletedAt: Date.now() - 91 * 86400000 }, { id: 'moi', deletedAt: Date.now() - 86400000 }];
  s.setItem(PRESETS_KEY, JSON.stringify(o));
  deletePreset(s, id);
  assert.deepEqual(raw(s).deleted.map((t) => t.id).sort(), [id, 'moi'].sort());
});

test('định dạng cũ (không updatedAt, không deleted, id u1) vẫn đọc được và sửa được', () => {
  const s = memStore();
  const c = structuredClone(PRESETS[0].conditions);
  s.setItem(PRESETS_KEY, JSON.stringify({ v: 1, presets: [{ id: 'u1', name: 'Cũ', base: { exchanges: ['HOSE'], minValueBn: 1 }, conditions: c }] }));
  assert.deepEqual(listPresets(s).filter((p) => !p.builtIn).map((p) => [p.id, p.name]), [['u1', 'Cũ']]);
  assert.deepEqual(readSyncData(s).deleted, []);
  renamePreset(s, 'u1', 'Cũ 2');
  assert.equal(raw(s).presets[0].id, 'u1');
  assert.ok(raw(s).presets[0].updatedAt > 0);
  assert.ok(!('deleted' in raw(s)));
});

test('xuất không có id/updatedAt/bia mộ; tệp xuất cũ vẫn nhập được và bộ nhập có updatedAt', () => {
  const s = memStore();
  const a = savePreset(s, 'A', stateOf());
  deletePreset(s, savePreset(s, 'B', stateOf()));
  const text = exportPresets(s);
  assert.ok(!text.includes('updatedAt') && !text.includes('deleted') && !text.includes(a));
  const old = JSON.stringify({ v: 1, presets: [{ name: 'Tệp cũ', base: { exchanges: ['HOSE'], minValueBn: 1 }, conditions: PRESETS[0].conditions }] });
  const t = memStore();
  assert.deepEqual(importPresets(t, old), { added: 1, dropped: 0 });
  const p = raw(t).presets[0];
  assert.match(p.id, /^u-/);
  assert.ok(p.updatedAt > 0);
});

test('writeSyncData / readSyncData khép kín và dọn bia mộ quá hạn', () => {
  const s = memStore();
  const now = Date.now();
  const data = { presets: [{ id: 'a', name: 'A', base: { exchanges: ['HOSE'], minValueBn: 1 }, conditions: PRESETS[0].conditions, updatedAt: 7 }], deleted: [{ id: 'x', deletedAt: now - 1000 }, { id: 'y', deletedAt: now - 100 * 86400000 }] };
  writeSyncData(s, data, now);
  const back = readSyncData(s);
  assert.equal(back.presets[0].updatedAt, 7);
  assert.deepEqual(back.deleted, [{ id: 'x', deletedAt: now - 1000 }]);
});
