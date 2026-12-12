import * as settings from '../repositories/settings.repo.js';
import * as audit from '../repositories/audit.repo.js';
import { badRequest } from '../utils/errors.js';
import { reindexState } from './reindex.service.js';
import { hasKey, listModels, generateJson, MODEL_RE } from '../providers/gemini.client.js';

const KEY = 'ai';
const PROVIDERS = ['mock', 'gemini'];
const defaults = () => ({
  provider: process.env.AI_PROVIDER === 'gemini' ? 'gemini' : 'mock',
  answerModel: process.env.GEMINI_ANSWER_MODEL || 'gemini-3.5-flash-lite',
  scriptModel: process.env.GEMINI_SCRIPT_MODEL || 'gemini-3.5-flash-lite',
  transcribeModel: process.env.GEMINI_TRANSCRIBE_MODEL || 'gemini-3.5-flash-lite',
  embeddingModel: process.env.GEMINI_EMBEDDING_MODEL || 'gemini-embedding-001',
});

let current = defaults();
// 供 provider 同步讀取目前設定；資料庫連線後與每次更新時刷新。
export const getCurrent = () => current;
// 實際生效的供應商：選了 gemini 但沒有金鑰時退回 mock，不會讓問答整個壞掉。
export const effectiveProvider = () => (current.provider === 'gemini' && hasKey() ? 'gemini' : 'mock');

export async function loadAiSettings() {
  const saved = await settings.get(KEY);
  current = { ...defaults(), ...(saved ?? {}) };
  return current;
}

let modelCache = { at: 0, items: [] };
export async function availableModels({ force = false } = {}) {
  if (!hasKey()) return { items: [], error: '伺服器未設定 GEMINI_API_KEY' };
  if (!force && Date.now() - modelCache.at < 10 * 60_000 && modelCache.items.length) return { items: modelCache.items, error: null };
  try {
    const items = await listModels();
    modelCache = { at: Date.now(), items };
    return { items, error: null };
  } catch (e) {
    return { items: modelCache.items, error: `無法取得模型清單（${e.status ?? e.code ?? '錯誤'}）` };
  }
}

export async function getAiSettings() {
  const models = await availableModels();
  return { settings: current, effectiveProvider: effectiveProvider(), keyConfigured: hasKey(), reindex: reindexState(), providers: PROVIDERS, models: models.items, modelsError: models.error };
}

export async function updateAiSettings(actor, body = {}, ip = null) {
  const next = { ...current };
  if (body.provider !== undefined) {
    if (!PROVIDERS.includes(body.provider)) throw badRequest('VALIDATION_ERROR', '供應商不正確', { field: 'provider' });
    next.provider = body.provider;
  }
  for (const f of ['answerModel', 'scriptModel', 'transcribeModel', 'embeddingModel']) {
    if (body[f] === undefined) continue;
    if (typeof body[f] !== 'string' || !MODEL_RE.test(body[f])) throw badRequest('VALIDATION_ERROR', '模型名稱不正確', { field: f });
    next[f] = body[f];
  }
  if (next.provider === 'gemini') {
    if (!hasKey()) throw badRequest('AI_KEY_MISSING', '伺服器尚未設定 Gemini 金鑰，無法啟用', { field: 'provider' });
    const { items } = await availableModels();
    for (const f of ['answerModel', 'scriptModel', 'transcribeModel', 'embeddingModel']) {
      const want = f === 'embeddingModel' ? 'embed' : 'generate';
      if (items.length && next[f] !== current[f] && !items.some((m) => m.id === next[f] && m.kind === want)) throw badRequest('AI_MODEL_UNKNOWN', `模型 ${next[f]} 不在可用清單中`, { field: f });
    }
  }
  await settings.set(KEY, next, actor.id);
  const before = current;
  current = next;
  await audit.record({ actor, action: 'ai_settings.update', targetType: 'app_settings', targetId: KEY, detail: { before, after: next }, ip });
  return getAiSettings();
}

// 用目前選定的模型各發一個極短請求，確認金鑰與模型可用。
export async function testAi() {
  if (!hasKey()) throw badRequest('AI_KEY_MISSING', '伺服器尚未設定 Gemini 金鑰');
  const out = {};
  for (const [label, model] of [['answer', current.answerModel], ['script', current.scriptModel], ['transcribe', current.transcribeModel]]) {
    const t0 = Date.now();
    try {
      await generateJson({ model, system: '只輸出 JSON。', prompt: '回傳 {"ok": true}', temperature: 0 });
      out[label] = { model, ok: true, ms: Date.now() - t0 };
    } catch (e) {
      out[label] = { model, ok: false, ms: Date.now() - t0, error: `${e.code ?? 'ERROR'}${e.status ? ` ${e.status}` : ''}` };
    }
  }
  return out;
}
