import * as segments from '../repositories/segments.repo.js';
import { providers } from '../providers/index.js';
import { config } from '../config.js';

// 冪等覆寫：重跑同一支影片時整批取代舊片段。
export async function replaceSegments(video, list) {
  const videoId = String(video.id);
  const docs = [];
  const items = list.map((s, i) => ({ s, i, text: String(s.text ?? '').trim() })).filter((x) => x.text);
  const need = items.filter((x) => !x.s.embedding?.length);
  const vecs = need.length ? await providers.embedding.embedMany(need.map((x) => x.text), 'document') : [];
  const vecOf = new Map(need.map((x, k) => [x, vecs[k]]));
  for (const x of items) {
    const { s, i, text } = x;
    docs.push({
      courseId: video.courseId,
      chunkId: `${videoId}:${i}`,
      videoId,
      startSec: Number(s.startSec) || 0,
      endSec: Number(s.endSec) || (Number(s.startSec) || 0) + 20,
      text,
      embedding: s.embedding?.length ? s.embedding : vecOf.get(x),
      embeddingProvider: providers.embedding.name,
      embeddingModel: providers.embedding.model ?? null,
    });
  }
  await segments.replaceLeaves(videoId, docs);
  await rebuildParents(video, docs);
  return docs.length;
}

// 由 Leaf 決定性推導 Parent：依序每 parentSize 個 Leaf 聚合一個；順序即檢索契約，不排序、不去重。
// 功能旗標關閉時只清掉舊世代，不產生新的 Parent。
async function rebuildParents(video, leaves) {
  const videoId = String(video.id);
  const generationVersion = (await segments.latestParentGeneration(videoId)) + 1;
  await segments.deactivateParents(videoId);
  if (!config.qa.hierarchicalEnabled || !leaves.length) {
    await segments.deleteParents(videoId);
    return 0;
  }
  const size = Math.max(1, config.qa.parentSize);
  const docs = [];
  for (let i = 0; i < leaves.length; i += size) {
    const group = leaves.slice(i, i + size);
    const text = group.map((l) => l.text).join('\n');
    docs.push({
      courseId: video.courseId,
      parentId: `${videoId}:p${generationVersion}:${docs.length}`,
      videoId,
      childChunkIds: group.map((l) => l.chunkId),
      startSec: group[0].startSec,
      endSec: group[group.length - 1].endSec,
      text,
      embedding: await providers.embedding.embed(text, 'document'),
      generationVersion,
      isActive: true,
    });
  }
  await segments.insertParents(docs);
  await segments.deleteOldParents(videoId, generationVersion);
  return docs.length;
}

export const deleteSegments = (videoId) => segments.deleteForVideo(String(videoId));
export const countSegments = (videoIds) => segments.countLeaves(videoIds.map(String));

// 學生／教師閱讀用的逐字稿：只回傳顯示所需欄位（不含向量），依時間排序。
export const listTranscript = (videoId) => segments.transcript(String(videoId));
