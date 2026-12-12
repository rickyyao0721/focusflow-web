import { query, buildSet } from '../db/sql.js';
import { uuidv7 } from '../db/uuid.js';

// video_ids 以子查詢帶出（依掛載順序），讓服務層仍可把課程當成「含影片清單」的物件使用。
const SELECT = `SELECT c.id, c.title, c.description, c.teacher_id, c.status, c.deleted_at, c.created_at, c.updated_at,
  ARRAY(SELECT cv.video_id FROM course_videos cv WHERE cv.course_id = c.id ORDER BY cv.position) AS video_ids
  FROM courses c`;

export const mapCourse = (r) =>
  r && {
    id: r.id, title: r.title, description: r.description, teacherId: r.teacher_id, status: r.status,
    videoIds: r.video_ids ?? [], deletedAt: r.deleted_at, createdAt: r.created_at, updatedAt: r.updated_at,
  };

const PATCH_COLS = { title: 'title', description: 'description', status: 'status', teacherId: 'teacher_id' };

export async function findById(id) {
  return mapCourse((await query(`${SELECT} WHERE c.id = $1`, [id])).rows[0]);
}
export async function findByIds(ids) {
  if (!ids.length) return [];
  return (await query(`${SELECT} WHERE c.id = ANY($1::uuid[]) ORDER BY c.id DESC`, [ids])).rows.map(mapCourse);
}
export async function findPublishedByIds(ids) {
  if (!ids.length) return [];
  return (await query(`${SELECT} WHERE c.id = ANY($1::uuid[]) AND c.status = 'published' ORDER BY c.id DESC`, [ids])).rows.map(mapCourse);
}
export async function list({ teacherId } = {}) {
  return (await query(`${SELECT} WHERE ($1::uuid IS NULL OR c.teacher_id = $1) ORDER BY c.id DESC`, [teacherId ?? null])).rows.map(mapCourse);
}
export async function insert({ title, description = '', teacherId, status = 'draft' }) {
  const id = uuidv7();
  await query('INSERT INTO courses (id, title, description, teacher_id, status) VALUES ($1,$2,$3,$4,$5)', [id, title, description, teacherId, status]);
  return findById(id);
}
export async function patch(id, changes) {
  const { set, params } = buildSet(PATCH_COLS, changes, 2);
  if (set) await query(`UPDATE courses SET ${set}, updated_at = now() WHERE id = $1`, [id, ...params]);
  return findById(id);
}
export const remove = (id) => query('DELETE FROM courses WHERE id = $1', [id]);
export async function teacherHasCourses(teacherId) {
  return (await query('SELECT 1 FROM courses WHERE teacher_id = $1 LIMIT 1', [teacherId])).rowCount > 0;
}
export async function countByStatus() {
  const r = await query('SELECT status, count(*)::int AS n FROM courses GROUP BY status');
  return Object.fromEntries(r.rows.map((x) => [x.status, x.n]));
}
export async function count() {
  return (await query('SELECT count(*)::int AS n FROM courses')).rows[0].n;
}

// ── 影片掛載（多對多）──
export const mountVideo = (courseId, videoId) =>
  query('INSERT INTO course_videos (course_id, video_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [courseId, videoId]);
export const unmountVideo = (courseId, videoId) => query('DELETE FROM course_videos WHERE course_id = $1 AND video_id = $2', [courseId, videoId]);
export const unmountVideoEverywhere = (videoId) => query('DELETE FROM course_videos WHERE video_id = $1', [videoId]);
// 掛載了某影片、且不是 exceptCourseId 的課程（取最早掛載者）。
export async function otherCoursesMounting(videoId, exceptCourseId) {
  return (await query(
    `SELECT course_id FROM course_videos WHERE video_id = $1 AND course_id <> $2 ORDER BY position`, [videoId, exceptCourseId],
  )).rows.map((r) => r.course_id);
}
export async function coursesMountingAny(videoIds) {
  if (!videoIds.length) return [];
  return (await query(
    `${SELECT} WHERE EXISTS (SELECT 1 FROM course_videos cv WHERE cv.course_id = c.id AND cv.video_id = ANY($1::uuid[]))`, [videoIds],
  )).rows.map(mapCourse);
}
export async function isMounted(courseId, videoId) {
  return (await query('SELECT 1 FROM course_videos WHERE course_id = $1 AND video_id = $2', [courseId, videoId])).rowCount > 0;
}
