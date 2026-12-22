import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sendTelegram, resolveChatId, alertText } from '../../scanner/telegram.mjs';

const URL_ = 'https://example.test/app/';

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
