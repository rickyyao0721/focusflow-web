import { query, tx } from '../db/sql.js';
import { uuidv7 } from '../db/uuid.js';

const mapLeaf = (r) =>
  r && { id: r.id, courseId: r.course_id, chunkId: r.chunk_id, videoId: r.video_id, startSec: r.start_sec, endSec: r.end_sec, text: r.text, embedding: r.embedding ?? [] };
const mapParent = (r) =>
  r && { id: r.id, courseId: r.course_id, parentId: r.parent_id, videoId: r.video_id, childChunkIds: r.child_chunk_ids, startSec: r.start_sec,
    endSec: r.end_sec, text: r.text, embedding: r.embedding ?? [], generationVersion: r.generation_version, isActive: r.is_active };

// 冪等覆寫：同一支影片的 Leaf 整批取代（單一交易）。
export async function replaceLeaves(videoId, leaves) {
  await tx(async (t) => {
    await t.query('DELETE FROM video_segments WHERE video_id = $1', [videoId]);
    for (const l of leaves) {
      await t.query(
        `INSERT INTO video_segments (id, course_id, chunk_id, video_id, start_sec, end_sec, text, embedding, embedding_provider, embedding_model, embedding_dimension)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8::real[],$9,$10,$11)`,
        [uuidv7(), l.courseId, l.chunkId, videoId, l.startSec, l.endSec, l.text, l.embedding, l.embeddingProvider ?? null, l.embeddingModel ?? null, l.embedding?.length ?? null],
      );
    }
  });
}
export const listLeavesByVideos = async (videoIds) =>
  videoIds.length ? (await query('SELECT * FROM video_segments WHERE video_id = ANY($1::uuid[]) ORDER BY video_id, start_sec, chunk_id', [videoIds])).rows.map(mapLeaf) : [];
export const countLeaves = async (videoIds) =>
  videoIds.length ? (await query('SELECT count(*)::int AS n FROM video_segments WHERE video_id = ANY($1::uuid[])', [videoIds])).rows[0].n : 0;
export const countLeavesByChunk = async (chunkIds) =>
  chunkIds.length ? (await query('SELECT count(*)::int AS n FROM video_segments WHERE chunk_id = ANY($1::text[])', [chunkIds])).rows[0].n : 0;
export async function transcript(videoId) {
  return (await query('SELECT chunk_id, start_sec, end_sec, text FROM video_segments WHERE video_id = $1 ORDER BY start_sec, chunk_id', [videoId])).rows
    .map((r) => ({ id: r.chunk_id, startSec: r.start_sec ?? 0, endSec: r.end_sec ?? null, text: r.text }));
}

export async function latestParentGeneration(videoId) {
  return (await query('SELECT COALESCE(max(generation_version), 0)::int AS g FROM video_segments_parent WHERE video_id = $1', [videoId])).rows[0].g;
}
export const deactivateParents = (videoId) => query('UPDATE video_segments_parent SET is_active = false, updated_at = now() WHERE video_id = $1', [videoId]);
export const deleteParents = (videoId) => query('DELETE FROM video_segments_parent WHERE video_id = $1', [videoId]);
export const deleteOldParents = (videoId, keepGeneration) =>
  query('DELETE FROM video_segments_parent WHERE video_id = $1 AND generation_version <> $2', [videoId, keepGeneration]);
export async function insertParents(parents) {
  for (const p of parents) {
    await query(
      `INSERT INTO video_segments_parent (id, course_id, parent_id, video_id, child_chunk_ids, start_sec, end_sec, text, embedding, generation_version, is_active)
       VALUES ($1,$2,$3,$4,$5::text[],$6,$7,$8,$9::real[],$10,$11)`,
      [uuidv7(), p.courseId, p.parentId, p.videoId, p.childChunkIds, p.startSec, p.endSec, p.text, p.embedding, p.generationVersion, p.isActive],
    );
  }
}
export const listActiveParents = async (videoIds) =>
  videoIds.length ? (await query('SELECT * FROM video_segments_parent WHERE video_id = ANY($1::uuid[]) AND is_active', [videoIds])).rows.map(mapParent) : [];
export const listParentsOf = async (videoId) =>
  (await query('SELECT * FROM video_segments_parent WHERE video_id = $1 ORDER BY generation_version, parent_id', [videoId])).rows.map(mapParent);
export const countParents = async (videoId) =>
  (await query('SELECT count(*)::int AS n FROM video_segments_parent WHERE ($1::uuid IS NULL OR video_id = $1)', [videoId ?? null])).rows[0].n;
export const deleteForVideo = async (videoId) => {
  await deleteParents(videoId);
  await query('DELETE FROM video_segments WHERE video_id = $1', [videoId]);
};

// ---- 重建向量索引用 ----
export const listAllForReindex = async () => ({
  leaves: (await query('SELECT id, text FROM video_segments ORDER BY id')).rows,
  parents: (await query('SELECT id, text FROM video_segments_parent ORDER BY id')).rows,
});
export const setLeafEmbedding = (id, vec, provider, model) =>
  query('UPDATE video_segments SET embedding = $2::real[], embedding_provider = $3, embedding_model = $4, embedding_dimension = $5 WHERE id = $1', [id, vec, provider, model, vec.length]);
export const setParentEmbedding = (id, vec) => query('UPDATE video_segments_parent SET embedding = $2::real[], updated_at = now() WHERE id = $1', [id, vec]);
