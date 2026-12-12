import { query } from '../db/sql.js';
import { uuidv7 } from '../db/uuid.js';
import { config } from '../config.js';

const map = (r) =>
  r && { id: r.id, userId: r.user_id, courseId: r.course_id, question: r.question, answer: r.answer, status: r.status, source: r.source,
    fromCache: r.from_cache, aiCalled: r.ai_called, matchCount: r.match_count, topSegmentId: r.top_segment_id, matches: r.matches,
    errorCode: r.error_code, askedAt: r.asked_at };

export async function insert(d) {
  const r = await query(
    `INSERT INTO questions (id, user_id, course_id, question, answer, status, source, from_cache, ai_called, match_count, top_segment_id, matches, error_code, question_embedding, asked_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb,$13,$14::real[],$15) RETURNING *`,
    [uuidv7(), d.userId, d.courseId, d.question, d.answer ?? '', d.status, d.source ?? 'api', Boolean(d.fromCache), Boolean(d.aiCalled),
      d.matchCount ?? 0, d.topSegmentId ?? null, JSON.stringify(d.matches ?? []), d.errorCode ?? null, d.questionEmbedding ?? [], d.askedAt ?? new Date()],
  );
  return map(r.rows[0]);
}
// 每日上限／統計：失敗的回答不計。
export async function countAnswerable(userId, since) {
  return (await query("SELECT count(*)::int AS n FROM questions WHERE user_id = $1 AND asked_at >= $2 AND status <> 'failed'", [userId, since])).rows[0].n;
}
export async function countAnsweredByUser(userId) {
  return (await query("SELECT count(*)::int AS n FROM questions WHERE user_id = $1 AND status <> 'failed'", [userId])).rows[0].n;
}
export async function countAiCalled(since, userId = null) {
  return (await query('SELECT count(*)::int AS n FROM questions WHERE ai_called AND asked_at >= $1 AND ($2::uuid IS NULL OR user_id = $2)', [since, userId])).rows[0].n;
}
export async function countAll({ fromCache, courseId } = {}) {
  return (await query(
    'SELECT count(*)::int AS n FROM questions WHERE ($1::boolean IS NULL OR from_cache = $1) AND ($2::uuid IS NULL OR course_id = $2)', [fromCache ?? null, courseId ?? null],
  )).rows[0].n;
}
export async function countByStatus({ courseIds, since, excludeFailed = false } = {}) {
  const r = await query(
    `SELECT status, count(*)::int AS n FROM questions
      WHERE ($1::uuid[] IS NULL OR course_id = ANY($1::uuid[])) AND ($2::timestamptz IS NULL OR asked_at >= $2) AND (NOT $3 OR status <> 'failed')
      GROUP BY status`,
    [courseIds ?? null, since ?? null, excludeFailed],
  );
  return Object.fromEntries(r.rows.map((x) => [x.status, x.n]));
}
export async function perDay(since) {
  const r = await query(
    `SELECT to_char(asked_at + make_interval(mins => $2), 'YYYY-MM-DD') AS d, count(*)::int AS n FROM questions WHERE asked_at >= $1 GROUP BY d ORDER BY d`,
    [since, config.tzOffsetMinutes],
  );
  return r.rows.map((x) => ({ date: x.d, count: x.n }));
}
export async function recentForCourses(courseIds, limit = 2000) {
  if (!courseIds.length) return [];
  return (await query("SELECT question, course_id, status FROM questions WHERE course_id = ANY($1::uuid[]) AND status <> 'failed' ORDER BY id DESC LIMIT $2", [courseIds, limit]))
    .rows.map((r) => ({ question: r.question, courseId: r.course_id, status: r.status }));
}
// 短影音候選主題用：某課程的提問彙整。
export async function listForCourse(courseId, { statuses, limit = 5000 } = {}) {
  return (await query('SELECT * FROM questions WHERE course_id = $1 AND ($2::text[] IS NULL OR status = ANY($2::text[])) ORDER BY id DESC LIMIT $3', [courseId, statuses ?? null, limit])).rows.map(map);
}
export const removeAllForTest = () => query('DELETE FROM questions');
