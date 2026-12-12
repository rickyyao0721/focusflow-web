import { query, buildSet, isUniqueViolation } from '../db/sql.js';
import { uuidv7 } from '../db/uuid.js';

const SELECT = `SELECT e.id, e.student_id, e.course_id, e.enrolled_at, e.status, e.assigned_by, e.revoked_at, e.revoked_by,
  e.progress, e.line_notify, e.created_at, e.updated_at,
  ARRAY(SELECT w.video_id FROM enrollment_watched_videos w WHERE w.enrollment_id = e.id) AS watched_video_ids
  FROM enrollments e`;

export const mapEnrollment = (r) =>
  r && {
    id: r.id, studentId: r.student_id, courseId: r.course_id, enrolledAt: r.enrolled_at, status: r.status,
    assignedBy: r.assigned_by, revokedAt: r.revoked_at, revokedBy: r.revoked_by, progress: r.progress,
    watchedVideoIds: r.watched_video_ids ?? [], lineNotify: r.line_notify, createdAt: r.created_at, updatedAt: r.updated_at,
  };

const PATCH_COLS = { status: 'status', assignedBy: 'assigned_by', enrolledAt: 'enrolled_at', revokedAt: 'revoked_at', revokedBy: 'revoked_by', progress: 'progress', lineNotify: 'line_notify' };

export async function findById(id) {
  return mapEnrollment((await query(`${SELECT} WHERE e.id = $1`, [id])).rows[0]);
}
export async function find(studentId, courseId, { activeOnly = false } = {}) {
  return mapEnrollment((await query(`${SELECT} WHERE e.student_id = $1 AND e.course_id = $2 ${activeOnly ? "AND e.status = 'active'" : ''}`, [studentId, courseId])).rows[0]);
}
export async function listByCourse(courseId, { status } = {}) {
  return (await query(`${SELECT} WHERE e.course_id = $1 AND ($2::text IS NULL OR e.status = $2) ORDER BY e.id`, [courseId, status ?? null])).rows.map(mapEnrollment);
}
export async function listByStudent(studentId, { courseIds, status } = {}) {
  return (await query(
    `${SELECT} WHERE e.student_id = $1 AND ($2::uuid[] IS NULL OR e.course_id = ANY($2::uuid[])) AND ($3::text IS NULL OR e.status = $3) ORDER BY e.id`,
    [studentId, courseIds ?? null, status ?? null],
  )).rows.map(mapEnrollment);
}
export async function listActiveByCourses(courseIds) {
  if (!courseIds.length) return [];
  return (await query(`${SELECT} WHERE e.course_id = ANY($1::uuid[]) AND e.status = 'active'`, [courseIds])).rows.map(mapEnrollment);
}
export async function activeCourseIdsOfStudent(studentId) {
  return (await query("SELECT course_id FROM enrollments WHERE student_id = $1 AND status = 'active'", [studentId])).rows.map((r) => r.course_id);
}
export async function patch(id, changes) {
  const { set, params } = buildSet(PATCH_COLS, changes, 2);
  if (set) await query(`UPDATE enrollments SET ${set}, updated_at = now() WHERE id = $1`, [id, ...params]);
  return findById(id);
}
// 指派（冪等）：已有紀錄就恢復為有效並保留進度；併發撞到唯一約束時改走更新。
export async function assign(studentId, courseId, assignerId) {
  const now = new Date();
  for (let attempt = 0; attempt < 2; attempt++) {
    const upd = await query(
      `UPDATE enrollments SET status = 'active', assigned_by = $3, enrolled_at = $4, revoked_at = NULL, revoked_by = NULL, updated_at = now()
       WHERE student_id = $1 AND course_id = $2 RETURNING id`,
      [studentId, courseId, assignerId, now],
    );
    if (upd.rowCount) return findById(upd.rows[0].id);
    try {
      const id = uuidv7();
      await query('INSERT INTO enrollments (id, student_id, course_id, assigned_by, enrolled_at) VALUES ($1,$2,$3,$4,$5)', [id, studentId, courseId, assignerId, now]);
      return findById(id);
    } catch (e) {
      if (!isUniqueViolation(e)) throw e; // 併發：重試一次即落在同一筆
    }
  }
  throw new Error('assign enrollment failed');
}
// 回傳是否「第一次」標記為已觀看（原子，重複呼叫只有第一次為 true）。
export async function markWatched(enrollmentId, videoId) {
  const r = await query(
    'INSERT INTO enrollment_watched_videos (enrollment_id, video_id) VALUES ($1,$2) ON CONFLICT DO NOTHING RETURNING 1', [enrollmentId, videoId],
  );
  return r.rowCount > 0;
}
export const clearWatched = (videoId) => query('DELETE FROM enrollment_watched_videos WHERE video_id = $1', [videoId]);
export const removeByCourse = (courseId) => query('DELETE FROM enrollments WHERE course_id = $1', [courseId]);
export async function count({ status } = {}) {
  return (await query('SELECT count(*)::int AS n FROM enrollments WHERE ($1::text IS NULL OR status = $1)', [status ?? null])).rows[0].n;
}
export async function countsByCourse(courseIds) {
  if (!courseIds.length) return new Map();
  const r = await query("SELECT course_id, count(*)::int AS n, avg(progress)::float AS avg FROM enrollments WHERE course_id = ANY($1::uuid[]) AND status = 'active' GROUP BY course_id", [courseIds]);
  return new Map(r.rows.map((x) => [x.course_id, { n: x.n, avg: x.avg }]));
}
