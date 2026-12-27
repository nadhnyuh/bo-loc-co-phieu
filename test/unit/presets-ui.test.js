import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  listPresets, savePreset, updatePreset, renamePreset, deletePreset, exportPresets, importPresets, validPreset, suggestName, restorePreset, readSyncData,
  shownBuiltins, pressedId, PRESET_GROUPS, groupPresets,
} from '../../src/ui/presets.js';
import { PRESETS, DEFAULT_BASE, validateCondition } from '../../src/screener/model.js';
import { parseState } from '../../src/ui/persist.js';

const memStore = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); }, m }; };
const stateOf = (i = 0, minValueBn = 2) => ({ base: { exchanges: ['HOSE'], minValueBn }, conditions: structuredClone(PRESETS[i].conditions) });
const strip = (p) => ({ name: p.name, base: p.base, conditions: p.conditions });

test('listPresets: built-ins first, then saved ones', () => {
  const s = memStore();
  const base = listPresets(s);
  assert.deepEqual(base.map((p) => p.id), PRESETS.map((p) => p.id));
  assert.ok(base.every((p) => p.builtIn === true));
  const id = savePreset(s, 'Bộ của tôi', stateOf());
  const all = listPresets(s);
  assert.equal(all.length, PRESETS.length + 1);
  const mine = all.at(-1);
  assert.deepEqual([mine.id, mine.name, mine.builtIn], [id, 'Bộ của tôi', false]);
  assert.deepEqual(mine.base, { exchanges: ['HOSE'], minValueBn: 2 });
});

test('built-in presets cannot be deleted', () => {
  const s = memStore();
  const id = PRESETS[0].id;
  assert.throws(() => deletePreset(s, id), { code: 'builtin' });
  assert.equal(listPresets(s).find((p) => p.id === id).name, PRESETS[0].name);
  assert.equal(s.m.size, 0); // nothing was written
});

test('đổi tên bộ có sẵn: chỉ tên đổi, điều kiện vẫn theo bản gốc; đặt lại tên gốc thì hết dấu vết', () => {
  const s = memStore();
  const { id, name } = PRESETS[0];
  const original = listPresets(s)[0];
  renamePreset(s, id, '  Tên của tôi ');
  const p = listPresets(s)[0];
  assert.deepEqual([p.id, p.name, p.builtIn, p.renamed, p.edited], [id, 'Tên của tôi', true, true, undefined]);
  assert.deepEqual([p.base, p.conditions], [original.base, original.conditions]);
  assert.equal(listPresets(s).length, PRESETS.length);
  assert.throws(() => renamePreset(s, id, '   '), { code: 'empty' });
  renamePreset(s, id, name);
  assert.deepEqual(listPresets(s)[0], original);
  assert.deepEqual(readSyncData(s).presets, []);
  assert.deepEqual(readSyncData(s).deleted.map((t) => t.id), [id]); // the other device drops the name too
});

test('đổi tên bộ có sẵn: không trùng tên bộ khác, kể cả tên đã đặt; bộ mới không lấy được tên đó', () => {
  const s = memStore();
  savePreset(s, 'Của tôi', stateOf());
  assert.throws(() => renamePreset(s, PRESETS[0].id, 'Của tôi'), { code: 'exists' });
  assert.throws(() => renamePreset(s, PRESETS[0].id, PRESETS[1].name), { code: 'exists' });
  renamePreset(s, PRESETS[0].id, 'Tên mới');
  assert.throws(() => savePreset(s, 'Tên mới', stateOf()), { code: 'exists' });
  assert.throws(() => renamePreset(s, PRESETS[1].id, 'Tên mới'), { code: 'exists' });
});

test('đổi tên + sửa bộ có sẵn: sửa sau vẫn giữ tên, xuất file dùng tên đó, khôi phục thì mất cả hai', () => {
  const s = memStore();
  const id = PRESETS[0].id;
  renamePreset(s, id, 'Tên mới');
  updatePreset(s, id, stateOf(1, 7));
  let p = listPresets(s)[0];
  assert.deepEqual([p.name, p.renamed, p.edited, p.base.minValueBn], ['Tên mới', true, true, 7]);
  assert.deepEqual(JSON.parse(exportPresets(s)).presets.map((x) => x.name), ['Tên mới']);
  renamePreset(s, id, PRESETS[0].name); // only the name goes back
  p = listPresets(s)[0];
  assert.deepEqual([p.name, p.renamed, p.edited, p.base.minValueBn], [PRESETS[0].name, undefined, true, 7]);
  renamePreset(s, id, 'Tên mới');
  restorePreset(s, id);
  p = listPresets(s)[0];
  assert.deepEqual([p.name, p.renamed, p.edited], [PRESETS[0].name, undefined, undefined]);
});

test('save, rename, delete a saved preset; names are trimmed and unique', () => {
  const s = memStore();
  const a = savePreset(s, '  Bộ A  ', stateOf());
  assert.equal(listPresets(s).at(-1).name, 'Bộ A');
  assert.throws(() => savePreset(s, '', stateOf()), { code: 'empty' });
  assert.throws(() => savePreset(s, PRESETS[0].name, stateOf()), { code: 'exists' });
  const b = savePreset(s, 'Bộ B', stateOf(1));
  assert.throws(() => renamePreset(s, b, 'Bộ A'), { code: 'exists' });
  renamePreset(s, b, 'Bộ C');
  assert.deepEqual(listPresets(s).filter((p) => !p.builtIn).map((p) => p.name), ['Bộ A', 'Bộ C']);
  deletePreset(s, a);
  assert.deepEqual(listPresets(s).filter((p) => !p.builtIn).map((p) => p.name), ['Bộ C']);
  assert.throws(() => deletePreset(s, 'khong-co'), { code: 'notfound' });
});

test('saved preset reads back as the same state (parseState keeps its meaning)', () => {
  const s = memStore();
  const st = stateOf(2, 3.5);
  savePreset(s, 'Giữ nguyên', st);
  const p = listPresets(s).at(-1);
  assert.deepEqual(parseState({ base: p.base, conditions: p.conditions }), parseState(st));
});

test('a broken stored blob is ignored, built-ins still listed', () => {
  const s = memStore();
  s.setItem('bo-loc:presets:v1', '{not json');
  assert.equal(listPresets(s).length, PRESETS.length);
  s.setItem('bo-loc:presets:v1', JSON.stringify({ v: 1, presets: 'x' }));
  assert.equal(listPresets(s).length, PRESETS.length);
});

test('export then import gives back the same presets; exports only the user ones', () => {
  const a = memStore();
  savePreset(a, 'Bộ 1', stateOf(0));
  savePreset(a, 'Bộ 2', stateOf(3, 0.5));
  const text = exportPresets(a);
  const parsed = JSON.parse(text);
  assert.equal(parsed.v, 1);
  assert.deepEqual(parsed.presets.map((p) => p.name), ['Bộ 1', 'Bộ 2']);
  const b = memStore();
  assert.deepEqual(importPresets(b, text), { added: 2, dropped: 0 });
  assert.deepEqual(listPresets(b).filter((p) => !p.builtIn).map(strip), listPresets(a).filter((p) => !p.builtIn).map(strip));
  assert.equal(JSON.parse(exportPresets(memStore())).presets.length, 0);
});

test('import 3 presets with 1 broken -> added 2, dropped 1', () => {
  const good = (name, i) => ({ name, base: { exchanges: ['HOSE', 'HNX'], minValueBn: 1 }, conditions: structuredClone(PRESETS[i].conditions) });
  const bad = good('Hỏng', 0);
  bad.conditions[0] = { ...bad.conditions[0], n: -5, type: 'priceMa' };
  assert.notEqual(validateCondition(bad.conditions[0]), null);
  const s = memStore();
  const r = importPresets(s, JSON.stringify({ v: 1, presets: [good('Một', 0), bad, good('Hai', 1)] }));
  assert.deepEqual(r, { added: 2, dropped: 1 });
  assert.deepEqual(listPresets(s).filter((p) => !p.builtIn).map((p) => p.name), ['Một', 'Hai']);
});

test('import drops: all-off conditions, empty exchanges, bad minValueBn, non-objects; unreadable text throws', () => {
  const c = structuredClone(PRESETS[0].conditions);
  const off = c.map((x) => ({ ...x, on: false }));
  const list = [
    { name: 'Tắt hết', base: DEFAULT_BASE, conditions: off },
    { name: 'Không sàn', base: { exchanges: [], minValueBn: 1 }, conditions: c },
    { name: 'GTGD âm', base: { exchanges: ['HOSE'], minValueBn: -1 }, conditions: c },
    { name: '', base: DEFAULT_BASE, conditions: c },
    'rác', null,
  ];
  const s = memStore();
  assert.deepEqual(importPresets(s, JSON.stringify({ v: 1, presets: list })), { added: 0, dropped: 6 });
  assert.throws(() => importPresets(s, 'không phải json'), { code: 'bad_format' });
  assert.throws(() => importPresets(s, JSON.stringify({ v: 2, presets: [] })), { code: 'bad_format' });
});

test('import never overwrites: a clashing name gets a suffix', () => {
  const s = memStore();
  savePreset(s, 'Bộ A', stateOf());
  const one = { name: 'Bộ A', base: { exchanges: ['HOSE'], minValueBn: 1 }, conditions: structuredClone(PRESETS[0].conditions) };
  const builtin = { ...one, name: PRESETS[0].name };
  assert.deepEqual(importPresets(s, JSON.stringify({ v: 1, presets: [one, builtin] })), { added: 2, dropped: 0 });
  const names = listPresets(s).filter((p) => !p.builtIn).map((p) => p.name);
  assert.equal(new Set(names).size, 3);
  assert.ok(names.includes('Bộ A') && names.includes('Bộ A (2)'));
});

test('savePreset refuses an invalid filter and caps the name at 60 characters', () => {
  const s = memStore();
  const badCond = stateOf(0); badCond.conditions[0] = { ...badCond.conditions[0], n: NaN };
  assert.throws(() => savePreset(s, 'Hỏng', badCond), { code: 'invalid' });
  const allOff = stateOf(0); allOff.conditions = allOff.conditions.map((c) => ({ ...c, on: false }));
  assert.throws(() => savePreset(s, 'Tắt hết', allOff), { code: 'invalid' });
  assert.throws(() => savePreset(s, 'Không sàn', { ...stateOf(0), base: { exchanges: [], minValueBn: 1 } }), { code: 'invalid' });
  assert.equal(s.m.size, 0);
  const id = savePreset(s, 'x'.repeat(100), stateOf(0));
  assert.equal(listPresets(s).find((p) => p.id === id).name.length, 60);
  const text = JSON.stringify({ v: 1, presets: [{ name: 'y'.repeat(90), base: { exchanges: ['HOSE'], minValueBn: 1 }, conditions: structuredClone(PRESETS[0].conditions) }] });
  assert.deepEqual(importPresets(s, text), { added: 1, dropped: 0 });
  assert.ok(listPresets(s).filter((p) => !p.builtIn).every((p) => p.name.length <= 60));
});

test('validPreset: a filter with every condition off is not valid', () => {
  const ok = { name: 'A', base: { exchanges: ['HOSE'], minValueBn: 1 }, conditions: structuredClone(PRESETS[0].conditions) };
  assert.equal(validPreset(ok), true);
  assert.equal(validPreset({ ...ok, conditions: ok.conditions.map((c) => ({ ...c, on: false })) }), false);
});

test('industries survive savePreset -> exportPresets', () => {
  const s = memStore();
  const st = stateOf();
  st.base.industries = ['8300', '9500'];
  const id = savePreset(s, 'Co nganh', st);
  const mine = listPresets(s).find((p) => p.id === id);
  assert.deepEqual(mine.base.industries, ['8300', '9500']);
  const cfg = JSON.parse(exportPresets(s));
  assert.deepEqual(cfg.presets[0].base.industries, ['8300', '9500']);
});

test('updatePreset overwrites base and conditions, keeps id and name', () => {
  const store = memStore();
  const id = savePreset(store, 'MA50 của tui', stateOf());
  updatePreset(store, id, { ...stateOf(1), base: { exchanges: ['HNX'], minValueBn: 3, industries: ['8300'] } });
  const p = listPresets(store).find((x) => x.id === id);
  assert.equal(p.name, 'MA50 của tui');
  assert.deepEqual(p.base, { exchanges: ['HNX'], minValueBn: 3, industries: ['8300'] });
  assert.deepEqual(p.conditions, PRESETS[1].conditions);
});

test('savePreset/updatePreset store the normalised base (sorted industries, empty dropped)', () => {
  const store = memStore();
  const id = savePreset(store, 'A', { ...stateOf(), base: { exchanges: ['HOSE'], minValueBn: 2, industries: [] } });
  assert.deepEqual(listPresets(store).find((x) => x.id === id).base, { exchanges: ['HOSE'], minValueBn: 2 });
  updatePreset(store, id, { ...stateOf(), base: { exchanges: ['HOSE'], minValueBn: 2, industries: ['8300', '1000'] } });
  assert.deepEqual(listPresets(store).find((x) => x.id === id).base.industries, ['1000', '8300']);
});

test('updatePreset refuses unknown id and invalid state', () => {
  const store = memStore();
  const id = savePreset(store, 'X', stateOf());
  assert.throws(() => updatePreset(store, 'u999', stateOf()), { code: 'notfound' });
  assert.throws(() => updatePreset(store, id, { ...stateOf(), base: { exchanges: [], minValueBn: 0 } }), { code: 'invalid' });
  assert.throws(() => updatePreset(store, id, stateOf(0, NaN)), { code: 'invalid' });
  assert.deepEqual(listPresets(store).find((x) => x.id === id).base, { exchanges: ['HOSE'], minValueBn: 2 }); // untouched
});

test('stored preset without base.exchanges: export does not throw and omits it', () => {
  const s = memStore();
  const id = savePreset(s, 'Tốt', stateOf());
  const raw = JSON.parse(s.getItem('bo-loc:presets:v1'));
  raw.presets.push({ id: 'u9', name: 'Hỏng', base: { minValueBn: 1 }, conditions: structuredClone(PRESETS[0].conditions) });
  s.setItem('bo-loc:presets:v1', JSON.stringify(raw));
  assert.deepEqual(JSON.parse(exportPresets(s)).presets.map((p) => p.name), ['Tốt']);
  assert.deepEqual(listPresets(s).filter((p) => !p.builtIn).map((p) => p.id), [id]);
});

test('suggestName: tên trùng bộ có sẵn hoặc bộ đã lưu -> thêm (2), (3); tên trống chỗ giữ nguyên', () => {
  const s = memStore();
  assert.equal(suggestName(s, PRESETS[0].name), `${PRESETS[0].name} (2)`);
  assert.equal(suggestName(s, '  Bộ mới  '), 'Bộ mới');
  savePreset(s, `${PRESETS[0].name} (2)`, stateOf());
  assert.equal(suggestName(s, PRESETS[0].name), `${PRESETS[0].name} (3)`);
  savePreset(s, suggestName(s, PRESETS[0].name), stateOf()); // tên gợi ý luôn lưu được
  assert.equal(s.m.size, 1);
});

test('bo loc cu co dieu kien bp: nhap/doc deu bo dieu kien bp, cac dieu kien khac giu nguyen', () => {
  const bp = { id: 'b', on: true, type: 'bp', min: 55, max: 100 };
  const rs = { id: 'r', on: true, type: 'rs', min: 70 };
  const legacy = { name: 'Cu', base: { exchanges: ['HOSE'], minValueBn: 1 }, conditions: [rs, bp] };
  const s = memStore();
  const res = importPresets(s, JSON.stringify({ v: 1, presets: [legacy] }));
  assert.deepEqual([res.added, res.dropped, res.removed], [1, 0, 1]);
  assert.deepEqual(listPresets(s).find((p) => !p.builtIn).conditions, [rs]);
  // luu thang vao localStorage theo dinh dang cu
  const s2 = memStore();
  s2.setItem('bo-loc:presets:v1', JSON.stringify({ v: 1, presets: [{ id: 'u1', ...legacy }] }));
  assert.deepEqual(listPresets(s2).find((p) => !p.builtIn).conditions, [rs]);
});

test('sửa bộ có sẵn: lưu chồng giữ id, tên, vị trí; khôi phục trả đúng bản gốc và để lại dấu xoá', () => {
  const s = memStore();
  const id = PRESETS[3].id;
  const original = listPresets(s)[3];
  updatePreset(s, id, stateOf(1, 7));
  const p = listPresets(s)[3];
  assert.deepEqual([p.id, p.name, p.builtIn, p.edited, p.base.minValueBn], [id, PRESETS[3].name, true, true, 7]);
  assert.deepEqual(p.conditions, PRESETS[1].conditions);
  assert.equal(listPresets(s).length, PRESETS.length); // not listed a second time among the user's own
  updatePreset(s, id, stateOf(1, 9)); // a second save replaces the first
  assert.equal(readSyncData(s).presets.length, 1);
  assert.equal(listPresets(s)[3].base.minValueBn, 9);
  assert.throws(() => deletePreset(s, id), { code: 'builtin' });
  restorePreset(s, id);
  assert.deepEqual(listPresets(s)[3], original);
  assert.deepEqual(readSyncData(s).deleted.map((t) => t.id), [id]);
  assert.throws(() => restorePreset(s, id), { code: 'notfound' });
  assert.throws(() => restorePreset(s, 'u1'), { code: 'notfound' });
});

test('sửa bộ có sẵn: trạng thái lỗi không lưu; bản sửa hỏng trong máy thì dùng bản gốc', () => {
  const s = memStore();
  const id = PRESETS[0].id;
  assert.throws(() => updatePreset(s, id, stateOf(0, NaN)), { code: 'invalid' });
  assert.equal(s.m.size, 0);
  s.setItem('bo-loc:presets:v1', JSON.stringify({ v: 1, presets: [{ id, name: 'x', base: { exchanges: [], minValueBn: 1 }, conditions: [] }] }));
  assert.deepEqual(listPresets(s)[0].conditions, PRESETS[0].conditions);
  assert.equal(listPresets(s)[0].edited, undefined);
});

test('xuất bản sửa của bộ có sẵn dưới tên riêng, nhập lại thành bộ thường, không ghi đè', () => {
  const a = memStore();
  updatePreset(a, PRESETS[0].id, stateOf(1, 7));
  const text = exportPresets(a);
  assert.deepEqual(JSON.parse(text).presets.map((p) => p.name), [`${PRESETS[0].name} (bản sửa)`]);
  const b = memStore();
  importPresets(b, text);
  assert.equal(listPresets(b)[0].edited, undefined);
  assert.deepEqual([listPresets(b).at(-1).builtIn, listPresets(b).at(-1).name], [false, `${PRESETS[0].name} (bản sửa)`]);
});

test('PRESETS trong code không bị đổi khi sửa bộ có sẵn', () => {
  const before = JSON.stringify(PRESETS);
  const s = memStore();
  updatePreset(s, PRESETS[0].id, stateOf(1, 7));
  listPresets(s)[0].conditions[0].on = false;
  assert.equal(JSON.stringify(PRESETS), before);
});

test('the former display name of a built-in set stays reserved', () => {
  const store = memStore();
  assert.throws(() => savePreset(store, 'Minervini', { base: { exchanges: ['HOSE'], minValueBn: 1 }, conditions: PRESETS[0].conditions }), { code: 'exists' });
  assert.equal(suggestName(store, 'Minervini'), 'Minervini (2)');
});

test('the old name of the cash dividend set stays reserved, and an override stored under it still opens', () => {
  const store = memStore();
  assert.equal(suggestName(store, 'Cổ tức tiền mặt bền'), 'Cổ tức tiền mặt bền (2)');
  store.setItem('bo-loc:presets:v1', JSON.stringify({ v: 1, presets: [{ id: 'cashDividend', name: 'Cổ tức tiền mặt bền', ...stateOf(0), updatedAt: 1 }] }));
  const p = listPresets(store).find((x) => x.id === 'cashDividend');
  assert.deepEqual([p.name, p.edited, p.base.minValueBn], ['Cổ tức tiền mặt cao', true, 2]);
});

test('hidden built-in sets: no button, still listed; edited or renamed they get one', () => {
  const s = memStore();
  const ids = () => shownBuiltins(listPresets(s)).map((p) => p.id);
  const hidden = ['cross50', 'rsiOversold', 'breakoutTA'];
  assert.deepEqual(ids(), PRESETS.map((p) => p.id).filter((id) => !hidden.includes(id)));
  savePreset(s, 'Của tôi', stateOf());
  assert.equal(ids().length, PRESETS.length - 3, 'the user\'s own sets are not built-ins');
  updatePreset(s, 'cross50', stateOf());
  renamePreset(s, 'rsiOversold', 'Bắt đáy');
  assert.deepEqual(hidden.map((id) => ids().includes(id)), [true, true, false]);
  restorePreset(s, 'cross50');
  assert.equal(ids().includes('cross50'), false);
});

test('pressedId: the strict Breakout set lights the Breakout T+ button unless it has its own', () => {
  const s = memStore();
  assert.equal(pressedId(shownBuiltins(listPresets(s)), 'breakoutTA'), 'breakoutT');
  assert.equal(pressedId(shownBuiltins(listPresets(s)), 'quality'), 'quality');
  assert.equal(pressedId(shownBuiltins(listPresets(s)), undefined), null);
  updatePreset(s, 'breakoutTA', stateOf());
  assert.equal(pressedId(shownBuiltins(listPresets(s)), 'breakoutTA'), 'breakoutTA');
});

test('PRESET_GROUPS covers all 19 built-in presets in 3 purpose groups without duplicates', () => {
  assert.deepEqual(PRESET_GROUPS.map((g) => g.label), [
    'Xu hướng & Ngắn hạn',
    'Tăng trưởng & Định giá',
    'Phòng thủ & Đặc thù',
  ]);
  assert.deepEqual(PRESET_GROUPS[0].ids, ['minervini', 'cross50', 'rsiOversold', 'breakoutT', 'breakoutTA', 'pullbackT', 'tightBase', 'vcp']);
  assert.deepEqual(PRESET_GROUPS[1].ids, ['quality', 'cleanGrowth', 'profitAccel', 'garp', 'assetValue']);
  assert.deepEqual(PRESET_GROUPS[2].ids, ['cashDividend', 'netCashDiv', 'bankQuality', 'cycleTurn', 'foreignBuy', 'weakMarket']);
  const allIds = PRESET_GROUPS.flatMap((g) => g.ids);
  assert.equal(allIds.length, 19);
  assert.equal(new Set(allIds).size, 19);
  assert.deepEqual([...allIds].sort(), PRESETS.map((p) => p.id).sort());
});

test('groupPresets groups built-ins by purpose and places user/unlisted sets last under Bộ lọc của bạn', () => {
  const s = memStore();
  savePreset(s, 'Bộ riêng', stateOf());
  const all = listPresets(s);
  const grouped = groupPresets(all);
  assert.deepEqual(grouped.map((g) => g.label), [
    'Xu hướng & Ngắn hạn',
    'Tăng trưởng & Định giá',
    'Phòng thủ & Đặc thù',
    'Bộ lọc của bạn',
  ]);
  assert.deepEqual(grouped[3].items.map((p) => p.name), ['Bộ riêng']);

  const shown = shownBuiltins(all);
  const gShown = groupPresets(shown);
  assert.deepEqual(gShown.map((g) => g.label), [
    'Xu hướng & Ngắn hạn',
    'Tăng trưởng & Định giá',
    'Phòng thủ & Đặc thù',
  ]);
  assert.equal(gShown.flatMap((g) => g.items).length, shown.length);

  // Unlisted built-in falls back to Bộ lọc của bạn
  const withUnknown = groupPresets([{ id: 'future', name: 'Mới', builtIn: true }]);
  assert.deepEqual(withUnknown.map((g) => [g.label, g.items.map((p) => p.id)]), [['Bộ lọc của bạn', ['future']]]);
});

