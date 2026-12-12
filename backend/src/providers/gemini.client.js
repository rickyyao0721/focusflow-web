// Google Gemini（AI Studio）REST 用戶端。金鑰只讀環境變數，以標頭傳送（不放網址，避免進入日誌）。
const BASE = 'https://generativelanguage.googleapis.com/v1beta';
export const MODEL_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/;

export const hasKey = () => Boolean(process.env.GEMINI_API_KEY);

async function call(path, { method = 'GET', body, timeoutMs = 45_000 } = {}) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw Object.assign(new Error('未設定 GEMINI_API_KEY'), { code: 'GEMINI_NOT_CONFIGURED' });
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: { 'x-goog-api-key': key, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (res.status === 200 && method === 'DELETE') return {};
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw Object.assign(new Error(`Gemini API ${res.status}`), { code: 'GEMINI_HTTP_ERROR', status: res.status, detail: detail.slice(0, 300) });
  }
  return res.json();
}

// 可用於產生內容的模型清單（即時向 Google 查詢）。
export async function listModels() {
  const out = [];
  let token = '';
  for (let i = 0; i < 5; i += 1) {
    const r = await call(`/models?pageSize=200${token ? `&pageToken=${encodeURIComponent(token)}` : ''}`);
    for (const m of r.models ?? []) {
      const methods = m.supportedGenerationMethods ?? [];
      if (methods.includes('embedContent')) out.push({ id: String(m.name).replace(/^models\//, ''), displayName: m.displayName ?? m.name, description: m.description ?? '', kind: 'embed' });
      if (methods.includes('generateContent')) {
        out.push({ id: String(m.name).replace(/^models\//, ''), displayName: m.displayName ?? m.name, description: m.description ?? '', kind: 'generate' });
      }
    }
    token = r.nextPageToken;
    if (!token) break;
  }
  return out.sort((a, b) => a.id.localeCompare(b.id));
}

// 以 JSON 模式產生內容並解析；回傳物件。mediaParts 可帶入檔案或 YouTube 影片（file_data）。
export async function generateJson(args) {
  let lastErr;
  for (let i = 0; i < 3; i += 1) {
    try { return await generateJsonOnce(args); } catch (e) {
      lastErr = e;
      const retriable = e.status === 429 || e.status >= 500 || ['GEMINI_BAD_JSON', 'GEMINI_EMPTY'].includes(e.code) || e.name === 'TimeoutError';
      if (!retriable || i === 2) break;
      await new Promise((r) => setTimeout(r, 2500 * (i + 1)));
    }
  }
  throw lastErr;
}
async function generateJsonOnce({ model, system, prompt, temperature = 0.2, mediaParts = [], timeoutMs }) {
  if (!MODEL_RE.test(model)) throw new Error('模型名稱不正確');
  const r = await call(`/models/${encodeURIComponent(model)}:generateContent`, {
    method: 'POST',
    timeoutMs,
    body: {
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: 'user', parts: [...mediaParts, { text: prompt }] }],
      generationConfig: { temperature, responseMimeType: 'application/json' },
    },
  });
  const text = r.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
  if (!text) throw Object.assign(new Error('模型沒有回傳內容'), { code: 'GEMINI_EMPTY' });
  try { return JSON.parse(text); } catch { throw Object.assign(new Error('模型回傳不是有效 JSON'), { code: 'GEMINI_BAD_JSON' }); }
}

// ---- Files API：上傳本機影片（串流，不整檔讀進記憶體）→ 等待處理完成 → 使用後刪除 ----
const UPLOAD = 'https://generativelanguage.googleapis.com/upload/v1beta/files';
export async function uploadFile(filePath, mimeType, displayName = 'video') {
  const fs = await import('node:fs');
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw Object.assign(new Error('未設定 GEMINI_API_KEY'), { code: 'GEMINI_NOT_CONFIGURED' });
  const size = fs.statSync(filePath).size;
  const start = await fetch(UPLOAD, {
    method: 'POST',
    headers: {
      'x-goog-api-key': key, 'X-Goog-Upload-Protocol': 'resumable', 'X-Goog-Upload-Command': 'start',
      'X-Goog-Upload-Header-Content-Length': String(size), 'X-Goog-Upload-Header-Content-Type': mimeType, 'Content-Type': 'application/json',
    },
    body: JSON.stringify({ file: { display_name: String(displayName).slice(0, 100) } }),
    signal: AbortSignal.timeout(30_000),
  });
  const url = start.headers.get('x-goog-upload-url');
  if (!start.ok || !url) throw Object.assign(new Error(`Gemini 上傳啟動失敗 ${start.status}`), { code: 'GEMINI_UPLOAD_ERROR', status: start.status });
  const { Readable } = await import('node:stream');
  const up = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Length': String(size), 'X-Goog-Upload-Offset': '0', 'X-Goog-Upload-Command': 'upload, finalize' },
    body: Readable.toWeb(fs.createReadStream(filePath)),
    duplex: 'half',
    signal: AbortSignal.timeout(20 * 60_000),
  });
  if (!up.ok) throw Object.assign(new Error(`Gemini 上傳失敗 ${up.status}`), { code: 'GEMINI_UPLOAD_ERROR', status: up.status });
  let file = (await up.json()).file;
  for (let i = 0; i < 90 && file.state === 'PROCESSING'; i += 1) {
    await new Promise((r) => setTimeout(r, 4000));
    file = await call(`/${file.name}`);
  }
  if (file.state !== 'ACTIVE') throw Object.assign(new Error(`Gemini 檔案處理失敗（${file.state}）`), { code: 'GEMINI_FILE_NOT_ACTIVE' });
  return file; // { name, uri, mimeType, state }
}
export const deleteFile = (name) => call(`/${name}`, { method: 'DELETE' }).catch(() => {});

const normalize = (v) => { const n = Math.sqrt(v.reduce((a, x) => a + x * x, 0)) || 1; return v.map((x) => x / n); };
// 429/5xx 自動退避重試（免費方案每分鐘有請求數上限）。
async function withRetry(fn) {
  let lastErr;
  for (let i = 0; i < 5; i += 1) {
    try { return await fn(); } catch (e) {
      lastErr = e;
      if (e.status && e.status < 500 && e.status !== 429) break;
      await new Promise((r) => setTimeout(r, e.status === 429 ? 15_000 * (i + 1) : 800 * (i + 1)));
    }
  }
  throw lastErr;
}

// 文字向量。task：RETRIEVAL_QUERY（問題）或 RETRIEVAL_DOCUMENT（逐字稿片段）。統一截成 dim 維並正規化。
export async function embedText({ model, text, task, dim = 768 }) {
  return (await embedMany({ model, texts: [text], task, dim }))[0];
}

// 批次向量：一次請求最多 50 筆，大幅減少請求數。
export async function embedMany({ model, texts, task, dim = 768 }) {
  if (!MODEL_RE.test(model)) throw new Error('模型名稱不正確');
  const out = [];
  for (let i = 0; i < texts.length; i += 50) {
    const chunk = texts.slice(i, i + 50);
    const r = await withRetry(() => call(`/models/${encodeURIComponent(model)}:batchEmbedContents`, {
      method: 'POST',
      body: { requests: chunk.map((t) => ({ model: `models/${model}`, content: { parts: [{ text: String(t).slice(0, 8000) }] }, taskType: task, outputDimensionality: dim })) },
    }));
    const list = r.embeddings ?? [];
    if (list.length !== chunk.length || list.some((e) => !e.values?.length)) throw Object.assign(new Error('向量數量不符'), { code: 'GEMINI_EMPTY' });
    out.push(...list.map((e) => normalize(e.values)));
  }
  return out;
}
