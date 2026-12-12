import { embeddingProvider } from './embedding.provider.js';
import { answerProvider } from './answer.provider.js';
import { transcribeProvider } from './transcribe.provider.js';
import { youtubeProvider } from './youtube.provider.js';
import { lineProvider } from './line.provider.js';
import { scriptProvider } from './script.provider.js';
import { geminiTranscribe } from './geminiTranscribe.provider.js';
import { geminiEmbedding } from './geminiEmbedding.provider.js';
import { geminiAnswer, geminiScript } from './gemini.provider.js';
import { getCurrent, effectiveProvider } from '../services/aiSettings.service.js';

// 依後台設定在 mock 與 Gemini 之間切換；Gemini 的模型也由後台選擇。
const gAnswer = geminiAnswer(() => getCurrent().answerModel);
const gScript = geminiScript(() => getCurrent().scriptModel);
const gTranscribe = geminiTranscribe(() => getCurrent().transcribeModel);
const transcribeSwitch = {
  get name() { return effectiveProvider() === 'gemini' ? `gemini:${getCurrent().transcribeModel}` : transcribeProvider.name; },
  // 教師提供的逐字稿一律優先採用；否則 Gemini 啟用時做真實語音轉錄，否則回到 mock。
  real: (transcriptText) => effectiveProvider() === 'gemini' && !String(transcriptText ?? '').trim(),
  transcribeVideo: (v) => gTranscribe.transcribeVideo(v),
  transcribe: (a) => transcribeProvider.transcribe(a),
};
const gEmbed = geminiEmbedding(() => getCurrent().embeddingModel);
const embeddingSwitch = {
  get name() { return effectiveProvider() === 'gemini' ? gEmbed.name : embeddingProvider.name; },
  get model() { return effectiveProvider() === 'gemini' ? gEmbed.model : embeddingProvider.model; },
  embed: (text, kind) => (effectiveProvider() === 'gemini' ? gEmbed : embeddingProvider).embed(text, kind),
  embedMany: (texts, kind) => (effectiveProvider() === 'gemini' ? gEmbed : embeddingProvider).embedMany(texts, kind),
};
const answerSwitch = {
  get name() { return effectiveProvider() === 'gemini' ? `gemini:${getCurrent().answerModel}` : answerProvider.name; },
  answer: (...a) => (effectiveProvider() === 'gemini' ? gAnswer : answerProvider).answer(...a),
};
const scriptSwitch = {
  get name() { return effectiveProvider() === 'gemini' ? `gemini:${getCurrent().scriptModel}` : scriptProvider.name; },
  generate: (...a) => (effectiveProvider() === 'gemini' ? gScript : scriptProvider).generate(...a),
};

// 外部服務一律經由此註冊表取用；測試或正式環境可直接替換其中的實作（NFR-12：mock 結果不等於正式驗收）。
export const providers = {
  embedding: embeddingSwitch,
  answer: answerSwitch,
  transcribe: transcribeSwitch,
  youtube: youtubeProvider,
  line: lineProvider,
  script: scriptSwitch,
};
