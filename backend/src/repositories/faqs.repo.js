import { query, isUniqueViolation } from '../db/sql.js';
import { uuidv7 } from '../db/uuid.js';

const map = (r) =>
  r && { id: r.id, courseId: r.course_id, question: r.question, normalized: r.normalized, answer: r.answer, matches: r.matches,
    questionEmbedding: r.question_embedding ?? [], hitCount: r.hit_count, lastHitAt: r.last_hit_at, createdAt: r.created_at, updatedAt: r.updated_at };

export const findExact = async (courseId, normalized) =>
  map((await query('SELECT * FROM faqs WHERE course_id = $1 AND normalized = $2', [courseId, normalized])).rows[0]);
export const listByCourse = async (courseId, limit = 200) =>
  (await query('SELECT * FROM faqs WHERE course_id = $1 ORDER BY hit_count DESC, updated_at DESC LIMIT $2', [courseId, limit])).rows.map(map);
export const hit = (id) => query('UPDATE faqs SET hit_count = hit_count + 1, last_hit_at = now(), updated_at = now() WHERE id = $1', [id]);
// 冪等寫入：同課程同正規化問題只保留第一筆（併發安全）。
export async function insertIfAbsent({ courseId, question, normalized, answer, matches, questionEmbedding }) {
  try {
    await query(
      `INSERT INTO faqs (id, course_id, question, normalized, answer, matches, question_embedding) VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7::real[])
       ON CONFLICT (course_id, normalized) DO NOTHING`,
      [uuidv7(), courseId, question, normalized, answer, JSON.stringify(matches ?? []), questionEmbedding ?? []],
    );
  } catch (e) {
    if (!isUniqueViolation(e)) throw e;
  }
}
export const deleteByCourses = async (courseIds) =>
  courseIds.length ? (await query('DELETE FROM faqs WHERE course_id = ANY($1::uuid[])', [courseIds])).rowCount : 0;
export const count = async (courseId) =>
  (await query('SELECT count(*)::int AS n FROM faqs WHERE ($1::uuid IS NULL OR course_id = $1)', [courseId ?? null])).rows[0].n;
