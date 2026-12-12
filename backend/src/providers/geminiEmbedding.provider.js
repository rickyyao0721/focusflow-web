import { embedText, embedMany } from './gemini.client.js';

export const EMBED_DIM = 768;
export function geminiEmbedding(getModel) {
  return {
    get name() { return 'gemini-embedding'; },
    get model() { return getModel(); },
    // kind：'query'（問題）或 'document'（逐字稿片段）；兩者用不同 task type 以提升檢索品質。
    embed: (text, kind = 'query') => embedText({ model: getModel(), text, task: kind === 'document' ? 'RETRIEVAL_DOCUMENT' : 'RETRIEVAL_QUERY', dim: EMBED_DIM }),
    embedMany: (texts, kind = 'document') => embedMany({ model: getModel(), texts, task: kind === 'document' ? 'RETRIEVAL_DOCUMENT' : 'RETRIEVAL_QUERY', dim: EMBED_DIM }),
  };
}
