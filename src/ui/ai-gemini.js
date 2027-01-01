// Client-side Gemini Interactions API helper (BYOK: key stored only in user's browser localStorage).
export const GEMINI_DEFAULT_MODEL = 'gemini-4-neon';
export const GEMINI_MODELS = [
  { id: 'gemini-4-neon', label: 'Gemini 4 Neon (mặc định)' },
  { id: 'gemini-helium', label: 'Gemini Helium (nhanh, tiết kiệm)' },
  { id: 'gemini-4-carbon', label: 'Gemini 4 Carbon (phân tích sâu)' },
];
export const GEMINI_ENDPOINT = 'https://generativelanguage.googleapis.com/v1/interactions';
export const GEMINI_KEY_STORAGE = 'bo-loc:gemini-key:v1';
export const GEMINI_MODEL_STORAGE = 'bo-loc:gemini-model:v1';

const MODEL_RE = /^[a-zA-Z0-9._-]{2,80}$/;

export function normalizeModel(raw) {
  const s = typeof raw === 'string' ? raw.trim() : '';
  return MODEL_RE.test(s) ? s : GEMINI_DEFAULT_MODEL;
}

export function extractInteractionText(json) {
  if (!json || typeof json !== 'object') return '';
  if (Array.isArray(json.steps)) {
    const parts = [];
    for (const step of json.steps) {
      if (step?.type !== 'model_output' || !Array.isArray(step.content)) continue;
      for (const item of step.content) {
        if (item?.type === 'text' && typeof item.text === 'string' && item.text.trim()) {
          parts.push(item.text.trim());
        }
      }
    }
    if (parts.length) return parts.join('\n');
  }
  if (typeof json.output_text === 'string' && json.output_text.trim()) return json.output_text.trim();
  if (Array.isArray(json.outputs)) {
    const parts = json.outputs
      .filter((o) => o?.type === 'text' && typeof o.text === 'string' && o.text.trim())
      .map((o) => o.text.trim());
    if (parts.length) return parts.join('\n');
  }
  return '';
}

export function parseGeminiError(status) {
  if (status === 401 || status === 403) return 'API key Gemini không hợp lệ hoặc chưa có quyền dùng model này.';
  if (status === 404) return 'Model không tồn tại hoặc đã đổi tên — bạn có thể đổi tên model trong phần Cài đặt Gemini.';
  if (status === 429) return 'Đã chạm hạn mức gọi miễn phí của Gemini. Đợi một lát hoặc đổi sang model nhẹ hơn (gemini-helium).';
  if (status >= 500) return 'Máy chủ Gemini đang bận, thử lại sau ít phút.';
  return `Gemini trả lỗi (mã ${status}). Thử lại sau hoặc kiểm tra tên model.`;
}

export async function askGemini({ apiKey, model = GEMINI_DEFAULT_MODEL, prompt, fetchImpl = fetch, timeoutMs = 60000 }) {
  const key = typeof apiKey === 'string' ? apiKey.trim() : '';
  if (!key) throw new Error('Chưa nhập API key Gemini. Mở phần Cài đặt Gemini để dán key miễn phí của bạn.');
  const input = typeof prompt === 'string' ? prompt.trim() : '';
  if (!input) throw new Error('Không có nội dung hồ sơ để gửi cho Gemini.');
  const usedModel = normalizeModel(model);

  const ctl = new AbortController();
  const timer = Number.isFinite(timeoutMs) && timeoutMs > 0 ? setTimeout(() => ctl.abort(), timeoutMs) : null;
  let res;
  try {
    res = await fetchImpl(GEMINI_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': key,
      },
      body: JSON.stringify({ model: usedModel, input, store: false }),
      signal: ctl.signal,
    });
  } catch (e) {
    if (e?.name === 'AbortError') throw new Error('Gemini phản hồi quá lâu (hết thời gian chờ). Thử lại hoặc chọn model nhanh hơn.');
    throw new Error('Không kết nối được tới Gemini (kiểm tra mạng hoặc thử lại).');
  } finally {
    if (timer) clearTimeout(timer);
  }

  if (!res.ok) throw new Error(parseGeminiError(res.status));
  let json;
  try {
    json = await res.json();
  } catch {
    throw new Error('Phản hồi từ Gemini không đọc được. Thử lại sau.');
  }
  const text = extractInteractionText(json);
  if (!text) throw new Error('Gemini không trả về nội dung phân tích. Thử lại sau.');
  return { text, model: usedModel };
}

const defaultStorage = () => (typeof localStorage !== 'undefined' ? localStorage : null);

export function loadGeminiConfig(storage = defaultStorage()) {
  try {
    const apiKey = String(storage?.getItem(GEMINI_KEY_STORAGE) ?? '').trim();
    const model = normalizeModel(storage?.getItem(GEMINI_MODEL_STORAGE));
    return { apiKey, model };
  } catch {
    return { apiKey: '', model: GEMINI_DEFAULT_MODEL };
  }
}

export function saveGeminiConfig({ apiKey, model }, storage = defaultStorage()) {
  try {
    if (typeof apiKey === 'string') {
      const k = apiKey.trim();
      if (k) storage?.setItem(GEMINI_KEY_STORAGE, k);
      else storage?.removeItem(GEMINI_KEY_STORAGE);
    }
    if (typeof model === 'string') {
      storage?.setItem(GEMINI_MODEL_STORAGE, normalizeModel(model));
    }
  } catch { /* storage blocked */ }
}

export function clearGeminiKey(storage = defaultStorage()) {
  try {
    storage?.removeItem(GEMINI_KEY_STORAGE);
  } catch { /* storage blocked */ }
}
