import { test } from 'node:test';
import assert from 'node:assert/strict';
import { quickAssessment } from '../../src/dash/ticker.js';
import {
  GEMINI_DEFAULT_MODEL, GEMINI_MODELS, GEMINI_ENDPOINT,
  normalizeModel, extractInteractionText, parseGeminiError,
  askGemini, loadGeminiConfig, saveGeminiConfig, clearGeminiKey,
} from '../../src/ui/ai-gemini.js';

const mkSeries = (n, base = 10000, step = 100) => ({
  date: Array.from({ length: n }, (_, i) => {
    const dt = new Date(Date.UTC(2026, 0, 1 + i));
    return dt.toISOString().slice(0, 10);
  }),
  open: Array.from({ length: n }, (_, i) => base + i * step),
  high: Array.from({ length: n }, (_, i) => base + i * step + 200),
  low: Array.from({ length: n }, (_, i) => base + i * step - 200),
  close: Array.from({ length: n }, (_, i) => base + i * step),
  volume: Array.from({ length: n }, () => 100000),
});

test('quickAssessment: tra null khi thieu ma; tong hop du 4 phan tu so lieu that', () => {
  assert.equal(quickAssessment(null, null), null);
  assert.equal(quickAssessment({}, null), null);

  const stock = {
    t: 'FPT',
    ex: 'HOSE',
    mc: 150e12,
    d: mkSeries(60, 100000, 300),
    fgn: Array.from({ length: 25 }, (_, i) => [20260201 + i, 2.5]),
    f: { name: 'FPT Corp', ind: 'Công nghệ Thông tin', indId: '9500', roe: 25, pe: 18 },
  };
  const ds = { session: { date: stock.d.date.at(-1), closed: true }, market: { vnindex: mkSeries(60, 1200, 1) } };
  const scores = {
    valuation: { score: 6.5, label: 'Khá', reasons: [{ ok: true, text: 'P/E thấp hơn ngành' }] },
    quality: { score: 8.4, label: 'Tốt', reasons: [{ ok: true, text: 'ROE 25% ổn định' }] },
    technical: { score: 7.2, label: 'Khá', reasons: [{ ok: false, text: 'Giá đã chạy xa MA20' }] },
  };
  const flags = [{ label: 'Phải thu tăng nhanh', text: 'Phải thu tăng mạnh hơn doanh thu.' }];
  const history = { checked: 30, entries: [{ date: '2026-03-01', sets: ['Tăng trưởng sạch'] }] };

  const qa = quickAssessment(stock, ds, { scores, flags, history });
  assert.ok(qa);
  assert.match(qa.overview, /Định giá/);
  assert.match(qa.overview, /Chất lượng/);
  assert.match(qa.overview, /1 cờ rủi ro/);
  assert.ok(qa.strengths.some((s) => /ROE 25%/.test(s)));
  assert.ok(qa.strengths.some((s) => /Khối ngoại.*20 phiên/.test(s)));
  assert.ok(qa.strengths.some((s) => /lọt bộ lọc/.test(s)));
  assert.ok(qa.cautions.some((s) => /Phải thu tăng nhanh/.test(s)));
  assert.ok(qa.cautions.some((s) => /Giá đã chạy xa MA20/.test(s)));
  assert.ok(qa.checks.length >= 1 && qa.checks.length <= 3);
  const full = [qa.overview, ...qa.strengths, ...qa.cautions, ...qa.checks].join(' ');
  assert.doesNotMatch(full, /NaN|undefined|khuyến nghị mua|nên mua ngay/i);
});

test('quickAssessment: ma thieu du lieu co ban van chay gon, co cau du phong', () => {
  const stock = { t: 'NEW', ex: 'UPCOM', d: mkSeries(5, 10000, 0) };
  const qa = quickAssessment(stock, { session: { date: '2026-12-31' } }, {});
  assert.ok(qa);
  assert.ok(qa.overview.length > 0);
  assert.ok(qa.strengths.length >= 1);
  assert.ok(qa.cautions.length >= 1);
  assert.ok(qa.checks.length >= 1);
  assert.ok(qa.checks.some((c) => /phiên mới|giao dịch/i.test(c)));
});

test('ai-gemini: model mac dinh la gemini-4-neon va ho tro model tuy chinh trong tuong lai', () => {
  assert.equal(GEMINI_DEFAULT_MODEL, 'gemini-4-neon');
  assert.ok(GEMINI_MODELS.some((m) => m.id === 'gemini-4-neon'));
  assert.ok(GEMINI_MODELS.some((m) => m.id === 'gemini-helium'));
  assert.equal(normalizeModel(''), 'gemini-4-neon');
  assert.equal(normalizeModel('   '), 'gemini-4-neon');
  assert.equal(normalizeModel('gemini-5-ultra'), 'gemini-5-ultra');
  assert.equal(normalizeModel(' bad model! '), 'gemini-4-neon');
});

test('extractInteractionText: doc dung steps model_output, bo thought, co fallback output_text', () => {
  const payload = {
    id: 'int_1',
    status: 'completed',
    steps: [
      { type: 'user_input', content: [{ type: 'text', text: 'prompt' }] },
      { type: 'thought', summary: 'internal thinking' },
      {
        type: 'model_output',
        content: [
          { type: 'text', text: '1. Điểm sáng: ROE cao.' },
          { type: 'text', text: '2. Rủi ro: Nợ vay tăng.' },
        ],
      },
    ],
  };
  assert.equal(extractInteractionText(payload), '1. Điểm sáng: ROE cao.\n2. Rủi ro: Nợ vay tăng.');
  assert.equal(extractInteractionText({ output_text: 'Kết quả trực tiếp' }), 'Kết quả trực tiếp');
  assert.equal(extractInteractionText({ outputs: [{ type: 'text', text: 'Legacy output' }] }), 'Legacy output');
  assert.equal(extractInteractionText(null), '');
  assert.equal(extractInteractionText({}), '');
});

test('askGemini: goi dung REST Interactions API va khong lam lo API key khi loi', async () => {
  let captured = null;
  const okFetch = async (url, init) => {
    captured = { url, init };
    return {
      ok: true,
      status: 200,
      json: async () => ({
        steps: [{ type: 'model_output', content: [{ type: 'text', text: 'Bài phân tích phản biện.' }] }],
      }),
    };
  };
  const res = await askGemini({
    apiKey: '  AIza-secret-test-key  ',
    model: 'gemini-4-neon',
    prompt: 'Phân tích FPT',
    fetchImpl: okFetch,
  });
  assert.equal(captured.url, GEMINI_ENDPOINT);
  assert.equal(captured.init.method, 'POST');
  assert.equal(captured.init.headers['x-goog-api-key'], 'AIza-secret-test-key');
  assert.deepEqual(JSON.parse(captured.init.body), {
    model: 'gemini-4-neon',
    input: 'Phân tích FPT',
    store: false,
  });
  assert.deepEqual(res, { text: 'Bài phân tích phản biện.', model: 'gemini-4-neon' });

  // Error handling: never expose key, friendly messages
  await assert.rejects(() => askGemini({ apiKey: '', prompt: 'x', fetchImpl: okFetch }), /API key/i);
  const err404 = parseGeminiError(404, 'Model not found');
  assert.match(err404, /Model/i);
  const err429 = parseGeminiError(429, 'Quota exceeded');
  assert.match(err429, /hạn mức|miễn phí/i);

  const failFetch = async () => ({ ok: false, status: 401, text: async () => 'Invalid key AIza-secret-test-key' });
  await assert.rejects(
    () => askGemini({ apiKey: 'AIza-secret-test-key', prompt: 'x', fetchImpl: failFetch }),
    (err) => /không hợp lệ/i.test(err.message) && !err.message.includes('AIza-secret-test-key'),
  );
});

test('Gemini config storage: luu, doc, xoa an toan va khong loi khi storage chan', () => {
  const store = new Map();
  const mockStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  };
  assert.deepEqual(loadGeminiConfig(mockStorage), { apiKey: '', model: 'gemini-4-neon' });
  saveGeminiConfig({ apiKey: '  key123  ', model: 'gemini-5-next' }, mockStorage);
  assert.deepEqual(loadGeminiConfig(mockStorage), { apiKey: 'key123', model: 'gemini-5-next' });
  clearGeminiKey(mockStorage);
  assert.deepEqual(loadGeminiConfig(mockStorage), { apiKey: '', model: 'gemini-5-next' });

  const broken = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); }, removeItem() { throw new Error('blocked'); } };
  assert.deepEqual(loadGeminiConfig(broken), { apiKey: '', model: 'gemini-4-neon' });
  assert.doesNotThrow(() => saveGeminiConfig({ apiKey: 'x', model: 'y' }, broken));
  assert.doesNotThrow(() => clearGeminiKey(broken));
});
