import * as segments from '../repositories/segments.repo.js';
import * as audit from '../repositories/audit.repo.js';
import { query } from '../db/sql.js';
import { providers } from '../providers/index.js';
import { badRequest } from '../utils/errors.js';

// 重建向量索引（背景執行）：用目前選定的向量模型重算所有逐字稿片段，並清除舊向量留下的 FAQ 快取。
let state = { running: false, done: 0, total: 0, startedAt: null, finishedAt: null, error: null, model: null };
export const reindexState = () => ({ ...state });

export async function startReindex(actor, ip = null) {
  if (state.running) throw badRequest('REINDEX_RUNNING', '索引重建進行中');
  const { leaves, parents } = await segments.listAllForReindex();
  state = { running: true, done: 0, total: leaves.length + parents.length, startedAt: new Date(), finishedAt: null, error: null, model: providers.embedding.model ?? providers.embedding.name };
  (async () => {
    try {
      for (let i = 0; i < leaves.length; i += 50) {
        const chunk = leaves.slice(i, i + 50);
        const vecs = await providers.embedding.embedMany(chunk.map((r) => r.text), 'document');
        for (let k = 0; k < chunk.length; k += 1) await segments.setLeafEmbedding(chunk[k].id, vecs[k], providers.embedding.name, providers.embedding.model ?? null);
        state.done += chunk.length;
      }
      for (let i = 0; i < parents.length; i += 50) {
        const chunk = parents.slice(i, i + 50);
        const vecs = await providers.embedding.embedMany(chunk.map((r) => r.text), 'document');
        for (let k = 0; k < chunk.length; k += 1) await segments.setParentEmbedding(chunk[k].id, vecs[k]);
        state.done += chunk.length;
      }
      await query('DELETE FROM faqs');
    } catch (e) {
      state.error = `${e.code ?? 'ERROR'}${e.status ? ` ${e.status}` : ''}：${String(e.message).slice(0, 120)}`;
    } finally {
      state.running = false; state.finishedAt = new Date();
      await audit.record({ actor, action: 'ai_reindex', targetType: 'video_segments', detail: { total: state.total, done: state.done, error: state.error, model: state.model }, ip });
    }
  })();
  return reindexState();
}
