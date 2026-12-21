import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { screen } from '../../src/screener/evaluate.js';
import { PRESETS } from '../../src/screener/model.js';
import { ceilingOf } from '../../src/screener/comment.js';
import {
  loadTelegramConfig, formatPresetMessage, shouldSend, sendTelegram, resolveChatId, alertText,
} from '../../scanner/telegram.mjs';

const URL_ = 'https://example.test/app/';
const BASE = { exchanges: ['HOSE'], minValueBn: 0 };

// n bars, close = start + i, volume 1000 except the last bar (spike).
function series(start, n = 60, lastVol = 1800) {
  const close = Array.from({ length: n }, (_, i) => start + i);
  return {
    date: close.map((_, i) => `2026-01-${String(i + 1).padStart(2, '0')}`),
    open: close, high: close.map((c) => c + 1), low: close.map((c) => c - 1), close,
    volume: close.map((_, i) => (i === n - 1 ? lastVol : 1000)),
  };
}
const stock = (t, extra = {}) => ({ t, ex: 'HOSE', avgrs: 70, d: series(10000 + t.length), w: null, ...extra });
const names = (n) => Array.from({ length: n }, (_, i) => `AB${String.fromCharCode(65 + i)}`);
const rsiAll = [{ id: 'a', on: true, type: 'rsiRange', min: 0, max: 100 }];
const preset = (conditions = rsiAll, base = BASE) => ({ name: 'Thử', base, conditions });

test('20 matches: exactly 15 lines then "(+ 5 mã khác)", header and link', () => {
  const ds = { stocks: names(20).map((t) => stock(t)) };
  const result = screen(ds, rsiAll, BASE);
  const msg = formatPresetMessage({ preset: preset(), result, dataset: ds, session: '2026-12-16', pageUrl: URL_ });
  const lines = msg.split('\n');
  assert.equal(lines[0], '📊 Thử — 20 mã khớp (phiên 16/12/2026)');
  assert.equal(lines.length, 1 + 15 + 1 + 1);
  assert.equal(lines[16], '(+ 5 mã khác)');
  assert.equal(lines[17], `Mở bộ lọc: ${URL_}`);
  assert.equal(lines[1], 'ABA  10.062  0,0%  RSI 100  KL ×1,8');
});

test('row order is exactly screen().rows order', () => {
  const ds = { stocks: ['ZZZ', 'AAA', 'MMM'].map((t) => stock(t)) };
  const result = screen(ds, rsiAll, BASE);
  const msg = formatPresetMessage({ preset: preset(), result, dataset: ds, session: '2026-12-16', pageUrl: URL_ });
  const got = msg.split('\n').slice(1, 4).map((l) => l.split(' ')[0]);
  assert.deepEqual(got, result.rows.map((r) => r.t));
  assert.deepEqual(got, ['ZZZ', 'AAA', 'MMM']);
});

test('zero matches: one line, plus VN-Index note when vnindexMa empties it', () => {
  const ds = { stocks: [stock('AAA')], market: { vnindex: series(5000) } };
  const none = [{ id: 'a', on: true, type: 'rsiRange', min: 0, max: 1 }];
  const r0 = screen(ds, none, BASE);
  assert.equal(formatPresetMessage({ preset: preset(none), result: r0, dataset: ds, session: '2026-12-16', pageUrl: URL_ })
    .split('\n')[0], 'Thử — không có mã nào khớp');
  const vn = [{ id: 'v', on: true, type: 'vnindexMa', op: 'below', n: 50, unit: 'D' }];
  const r1 = screen(ds, vn, BASE);
  assert.equal(r1.rows.length, 0);
  const msg = formatPresetMessage({ preset: preset(vn), result: r1, dataset: ds, session: '2026-12-16', pageUrl: URL_ });
  assert.equal(msg.split('\n')[0], 'Thử — không có mã nào khớp — VN-Index trên MA50');
  const up = [{ id: 'v', on: true, type: 'vnindexMa', op: 'above', n: 50, unit: 'D' }];
  const down = { stocks: [stock('AAA')], market: { vnindex: { ...series(5000), close: series(5000).close.slice().reverse() } } };
  const r2 = screen(down, up, BASE);
  assert.equal(formatPresetMessage({ preset: preset(up), result: r2, dataset: down, session: '2026-12-16', pageUrl: URL_ })
    .split('\n')[0], 'Thử — không có mã nào khớp — VN-Index dưới MA50');
});

test('fund preset shows ROE 26,2% as the main metric', () => {
  const conds = [{ id: 'f', on: true, type: 'fund', metric: 'roe', min: 15, max: null }];
  const ds = { stocks: [stock('AAA', { f: { roe: 26.2 } })] };
  const result = screen(ds, conds, BASE);
  const msg = formatPresetMessage({ preset: preset(conds), result, dataset: ds, session: '2026-12-16', pageUrl: URL_ });
  assert.match(msg.split('\n')[1], / {2}ROE 26,2%$/);
});

test('stocks without f are not listed and are counted in the ⚠️ line (notLoaded + missing)', () => {
  const conds = [{ id: 'f', on: true, type: 'fund', metric: 'roe', min: 15, max: null }];
  const ds = { stocks: [stock('AAA', { f: { roe: 20 } }), stock('BBB'), stock('CCC')] };
  const result = screen(ds, conds, BASE);
  assert.equal(result.notLoaded, 2);
  const msg = formatPresetMessage({ preset: preset(conds), result, dataset: ds, session: '2026-12-16', pageUrl: URL_ });
  assert.ok(!msg.includes('BBB') && !msg.includes('CCC'));
  assert.ok(msg.includes('AAA'));
  assert.ok(msg.includes('⚠️ Thiếu dữ liệu 2/3 mã'));
  const full = formatPresetMessage({ preset: preset(), result: screen(ds, rsiAll, BASE), dataset: ds, session: '2026-12-16', pageUrl: URL_ });
  assert.ok(!full.includes('⚠️'));
});

test('missing or broken config gives the two defaults', () => {
  for (const t of [null, '{not json', '[]', '{"v":2,"presets":[]}']) {
    const { presets } = loadTelegramConfig(t);
    assert.deepEqual(presets.map((p) => p.name), ['Breakout T+', 'Tăng trưởng chất lượng']);
  }
  assert.deepEqual(loadTelegramConfig(null).warnings, []);
});

test('shipped config/telegram.json loads clean with the two defaults, in serializeState shape', () => {
  const { presets, warnings } = loadTelegramConfig(readFileSync(new URL('../../config/telegram.json', import.meta.url), 'utf8'));
  assert.deepEqual(warnings, []);
  assert.deepEqual(presets.map((p) => p.name), ['Breakout T+', 'Tăng trưởng chất lượng']);
  const bo = PRESETS.find((p) => p.id === 'breakoutT');
  assert.deepEqual(presets[0].conditions, bo.conditions);
  assert.deepEqual(presets[0].base, bo.base);
});

test('a bad preset is dropped; the warning names it but never leaks its conditions', () => {
  const good = { name: 'Tốt', base: BASE, conditions: rsiAll };
  const bad = { name: 'Hỏng', base: BASE, conditions: [{ id: 'x', on: true, type: 'rsiRange', min: 90, max: 10, secretMarker: 'XYZ-777' }] };
  const { presets, warnings } = loadTelegramConfig(JSON.stringify({ v: 1, presets: [bad, good] }));
  assert.deepEqual(presets.map((p) => p.name), ['Tốt']);
  assert.deepEqual(warnings, ['Bỏ qua bộ lọc «Hỏng»: cấu hình lỗi']);
  assert.ok(!warnings.join('').includes('XYZ-777') && !warnings.join('').includes('rsiRange'));
});

test('moi bo loc deu hong: quay ve hai bo mac dinh, kem canh bao', () => {
  const bad = { name: 'Hỏng', base: BASE, conditions: [{ id: 'x', on: true, type: 'rsiRange', min: 90, max: 10 }] };
  const { presets, warnings } = loadTelegramConfig(JSON.stringify({ v: 1, presets: [bad, { name: 'Hỏng 2' }] }));
  assert.deepEqual(presets.map((p) => p.name), ['Breakout T+', 'Tăng trưởng chất lượng']);
  assert.equal(warnings.length, 3);
  assert.match(warnings[2], /mặc định/);
  // Danh sach rong co chu y thi van la rong (khong ep mac dinh).
  assert.deepEqual(loadTelegramConfig(JSON.stringify({ v: 1, presets: [] })).presets, []);
});

test('shouldSend: threshold, catch-up and once per session', () => {
  const m = { telegramSentFor: null };
  assert.equal(shouldSend({ manifest: m, loaded: 98, universe: 100, catchUp: false, session: '2026-12-16' }), true);
  assert.equal(shouldSend({ manifest: m, loaded: 97, universe: 100, catchUp: false, session: '2026-12-16' }), false);
  assert.equal(shouldSend({ manifest: m, loaded: 50, universe: 100, catchUp: true, session: '2026-12-16' }), true);
  assert.equal(shouldSend({ manifest: { telegramSentFor: '2026-12-16' }, loaded: 100, universe: 100, catchUp: true, session: '2026-12-16' }), false);
  assert.equal(shouldSend({ manifest: { telegramSentFor: '2026-12-15' }, loaded: 100, universe: 100, catchUp: false, session: '2026-12-16' }), true);
  assert.equal(shouldSend({ manifest: {}, loaded: 0, universe: 0, catchUp: false, session: '2026-12-16' }), false);
});

test('sendTelegram posts to api.telegram.org and logs nothing sensitive on failure', async () => {
  const calls = [];
  const ok = async (url, init) => { calls.push({ url, init }); return { ok: true, json: async () => ({}) }; };
  assert.equal(await sendTelegram({ token: 'FAKE:tok', chatId: '123', text: 'xin chào', fetchImpl: ok }), true);
  assert.equal(calls[0].url, 'https://api.telegram.org/botFAKE:tok/sendMessage');
  assert.deepEqual(JSON.parse(calls[0].init.body).chat_id, '123');

  const logs = [];
  const orig = console.log;
  console.log = (...a) => logs.push(a.join(' '));
  try {
    const bad = async () => ({ ok: false, status: 400, text: async () => 'BODY-LEAK' });
    assert.equal(await sendTelegram({ token: 'FAKE:tok', chatId: '123', text: 'tin-bí-mật', fetchImpl: bad }), false);
    const boom = async () => { throw new Error('net FAKE:tok 123'); };
    assert.equal(await sendTelegram({ token: 'FAKE:tok', chatId: '123', text: 'tin-bí-mật', fetchImpl: boom }), false);
  } finally { console.log = orig; }
  assert.equal(logs.length, 2);
  for (const l of logs) {
    assert.match(l, /^::warning::/);
    assert.ok(!/FAKE|123|tin-bí-mật|BODY-LEAK/.test(l));
  }
});

test('resolveChatId reads the newest update and prints nothing', async () => {
  const logs = [];
  const orig = console.log;
  console.log = (...a) => logs.push(a.join(' '));
  try {
    const f = async (url) => {
      assert.equal(url, 'https://api.telegram.org/botFAKE:tok/getUpdates');
      return { ok: true, json: async () => ({ result: [{ message: { chat: { id: 1 } } }, { message: { chat: { id: -4242 } } }] }) };
    };
    assert.equal(await resolveChatId({ token: 'FAKE:tok', fetchImpl: f }), '-4242');
    assert.equal(await resolveChatId({ token: 'FAKE:tok', fetchImpl: async () => ({ ok: true, json: async () => ({ result: [] }) }) }), null);
    assert.equal(await resolveChatId({ token: 'FAKE:tok', fetchImpl: async () => { throw new Error('x'); } }), null);
  } finally { console.log = orig; }
  assert.deepEqual(logs, []);
});

test('alertText: all kinds, Vietnamese, renew_failed links login.html', () => {
  assert.match(alertText('renew_failed', { pageUrl: URL_ }), /Mất kết nối TCBS/);
  assert.ok(alertText('renew_failed', { pageUrl: URL_ }).endsWith(`${URL_}login.html`));
  assert.match(alertText('refresh_expiring', { pageUrl: URL_ }), /dưới 2 ngày/);
  assert.match(alertText('renew_rejected', { pageUrl: URL_, status: 502 }), /từ chối gia hạn mã \(HTTP 502\).*Chạy lại workflow/s);
  assert.ok(alertText('renew_rejected', { pageUrl: URL_, status: 502 }).endsWith(`${URL_}login.html`));
  assert.ok(!alertText('renew_rejected', {}).includes('HTTP'), 'khong co status thi khong ghi HTTP');
  assert.ok(!alertText('renew_rejected', {}).includes('undefined'));
  for (const kind of ['renew_failed', 'renew_rejected', 'refresh_expiring']) {
    const t = alertText(kind, { pageUrl: URL_ });
    for (const n of ['TCBS_CLIENT_ID', 'TCBS_CLIENT_SECRET', 'TCBS_REFRESH_TOKEN']) assert.ok(t.includes(n), `${kind} thiếu ${n}`);
    assert.match(t, /không đổi TOKEN_KEY/);
    assert.match(t, /login\.html/);
  }
  assert.match(alertText('missing_secret', { names: ['DATA_PASSPHRASE'] }), /DATA_PASSPHRASE/);
  assert.match(alertText('catchup_incomplete', { loaded: 400, universe: 452 }), /400\/452/);
  assert.match(alertText('pass_rotated'), /Mật khẩu/);
  assert.ok(!/theo dõi tín hiệu/.test(alertText('pass_rotated')));
  assert.match(alertText('measure_failed'), /Cảnh báo từ bộ quét/); // alert kind removed: falls to the default text
  assert.match(alertText('pass_mismatch'), /rotate_data/);
  assert.match(alertText('keepalive'), /đang chạy/);
});

test('loadTelegramConfig: base.industries accepted, invalid one dropped with the usual warning', () => {
  const good = { name: 'Y', base: { exchanges: ['HOSE'], minValueBn: 1 }, conditions: PRESETS[0].conditions };
  const mk = (industries) => JSON.stringify({ v: 1, presets: [{ name: 'X', base: { exchanges: ['HOSE'], minValueBn: 1, industries }, conditions: PRESETS[0].conditions }, good] });
  const ok = loadTelegramConfig(mk(['8300']));
  assert.deepEqual(ok.warnings, []);
  assert.deepEqual(ok.presets[0].base.industries, ['8300']);
  const bad = loadTelegramConfig(mk(['abc']));
  assert.deepEqual(bad.presets.map((p) => p.name), ['Y']);
  assert.deepEqual(bad.warnings, ['Bỏ qua bộ lọc «X»: cấu hình lỗi']);
});

test('⚠️ universe counts by inScope: other-industry stocks (even with d null) are not counted', () => {
  const conds = [{ id: 'f', on: true, type: 'fund', metric: 'roe', min: 15, max: null }];
  const base = { ...BASE, industries: ['8300'] };
  const ds = { stocks: [
    stock('AAA', { f: { roe: 20, indId: '8300' } }),
    stock('BBB', { f: { indId: '8300' } }),
    stock('CCC', { d: null, f: { indId: '9500' } }),
    stock('DDD', { f: { roe: 20, indId: '9500' } }),
  ] };
  const result = screen(ds, conds, base);
  const msg = formatPresetMessage({ preset: preset(conds, base), result, dataset: ds, session: '2026-12-16', pageUrl: URL_ });
  assert.ok(msg.includes('⚠️ Thiếu dữ liệu 1/2 mã'), msg);
});

// ---------- bước 5: nhận xét tự động ----------
const TRADE_PRESET = () => {
  const p = PRESETS.find((x) => x.id === 'breakoutT');
  return { name: p.name, base: { exchanges: ['HOSE'], minValueBn: 0 }, conditions: rsiAll };
};

test('comment: without the notes option the message is byte-identical to the old one', () => {
  const ds = { stocks: names(20).map((t) => stock(t)) };
  const result = screen(ds, rsiAll, BASE);
  const a = formatPresetMessage({ preset: preset(), result, dataset: ds, session: '2026-12-16', pageUrl: URL_ });
  const b = formatPresetMessage({ preset: preset(), result, dataset: ds, session: '2026-12-16', pageUrl: URL_, notes: false });
  assert.equal(a, b);
  assert.ok(!/Cắt lỗ|Kiểm định|Thanh khoản/.test(a));
});

// Last close at the ceiling: a note no preset condition or liquidity floor can suppress.
const atCeiling = (t) => { const s = stock(t); s.d.close[59] = ceilingOf(s.d.close[58], 'HOSE'); return s; };

test('comment: notes follow the rows, indented, no filter line after the title', () => {
  const ds = { stocks: names(6).map((t) => atCeiling(t)) };
  const result = screen(ds, rsiAll, BASE);
  const bp = PRESETS.find((x) => x.id === 'breakoutT');
  const same = { name: bp.name, base: structuredClone(bp.base), conditions: structuredClone(bp.conditions) };
  const msg = formatPresetMessage({ preset: same, result, dataset: ds, session: '2026-12-16', pageUrl: URL_, notes: true });
  const lines = msg.split('\n');
  assert.match(lines[0], /^📊 Breakout T\+ — \d+ mã khớp/);
  assert.match(lines[1], /^ABA {2}/);
  assert.ok(!/Kiểm định|Theo dõi thật|Cảnh báo: kỳ vọng/.test(msg));
  const noteLines = lines.filter((l) => l.startsWith('  '));
  assert.ok(noteLines.length >= 1 && noteLines.length <= 6, String(noteLines.length));
  assert.ok(noteLines.every((l) => /^ {2}\S/.test(l)));
});

test('comment: notes appear for the first 3 rows only; each row has <= 2 note lines', () => {
  // These quiet stocks carry one note each (low liquidity); there is no stop-loss line any more.
  const ds = { stocks: names(8).map((t) => stock(t)) };
  const p = TRADE_PRESET();
  const result = screen(ds, rsiAll, p.base);
  const msg = formatPresetMessage({ preset: p, result, dataset: ds, session: '2026-12-16', pageUrl: URL_, notes: true });
  const lines = msg.split('\n');
  const rowIdx = lines.map((l, i) => (/^AB[A-Z] {2}/.test(l) ? i : -1)).filter((i) => i >= 0);
  assert.equal(rowIdx.length, 8);
  for (const [k, i] of rowIdx.entries()) {
    let c = 0; for (let j = i + 1; j < lines.length && lines[j].startsWith('  '); j++) c++;
    assert.equal(c, k < 3 ? 1 : 0, `row ${k}`);
  }
  assert.equal(lines.filter((l) => l.startsWith('  ')).length, 3);
  assert.ok(!/Cắt lỗ/.test(msg));
});

test('comment: notes appear for any preset name (no sample / edited distinction)', () => {
  const ds = { stocks: names(2).map((t) => stock(t)) };
  const p = TRADE_PRESET();
  const result = screen(ds, rsiAll, p.base);
  const m1 = formatPresetMessage({ preset: { ...p, name: 'Của tôi' }, result, dataset: ds, session: '2026-12-16', pageUrl: URL_, notes: true });
  assert.ok(!/Kiểm định|Bộ lọc đã sửa/.test(m1));
  assert.ok(/Thanh khoản thấp/.test(m1));
});

test('comment: message is cut to <= 4000 chars by dropping notes first, never the stock rows', () => {
  const ds = { stocks: names(15).map((t) => stock(t)) };
  const p = { ...TRADE_PRESET(), name: 'X'.repeat(3300) };
  const result = screen(ds, rsiAll, p.base);
  const plain = formatPresetMessage({ preset: p, result, dataset: ds, session: '2026-12-16', pageUrl: URL_ });
  const msg = formatPresetMessage({ preset: p, result, dataset: ds, session: '2026-12-16', pageUrl: URL_, notes: true });
  assert.ok(plain.length > 3600 && plain.length < 4000, String(plain.length));
  assert.ok(msg.length <= 4000, String(msg.length));
  for (const l of plain.split('\n')) assert.ok(msg.split('\n').includes(l), `row kept: ${l.slice(0, 20)}`);
  assert.ok(msg.split('\n').length < plain.split('\n').length + 6, 'some notes were dropped');
});

test('comment: result with no rows has no filter line', () => {
  const ds = { stocks: [] };
  const bp = PRESETS.find((x) => x.id === 'breakoutT');
  const same = { name: bp.name, base: structuredClone(bp.base), conditions: structuredClone(bp.conditions) };
  const msg = formatPresetMessage({ preset: same, result: { rows: [], missing: 0, notLoaded: 0 }, dataset: ds, session: '2026-12-16', pageUrl: URL_, notes: true });
  assert.ok(!/Kiểm định|chưa đủ mẫu/.test(msg));
  assert.match(msg.split('\n')[0], /không có mã nào khớp/);
});
