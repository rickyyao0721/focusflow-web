import { query, buildSet } from '../db/sql.js';
import { uuidv7 } from '../db/uuid.js';

const COLS = `v.id, v.course_id, v.title, v.source_type, v.source_url, v.file_name, v.file_path, v.file_size, v.duration_sec, v.start_sec,
  v.video_url, v.youtube_video_id, v.file_hash, v.uploaded_by, v.processing_status, v.processing_error_message, v.processing_error_code,
  v.queued_at, v.started_at, v.completed_at, v.failed_at, v.attempt_count, v.yt_status, v.yt_error, v.yt_uploaded_at, v.yt_attempt_count,
  v.yt_last_attempt_at, v.yt_failed_at, v.yt_retry_safe, v.yt_next_retry_at, v.deleted_at, v.created_at, v.updated_at`;

export const mapVideo = (r) =>
  r && {
    id: r.id, courseId: r.course_id, title: r.title, sourceType: r.source_type, sourceUrl: r.source_url,
    fileName: r.file_name, filePath: r.file_path, fileSize: r.file_size == null ? null : Number(r.file_size),
    durationSec: r.duration_sec, startSec: r.start_sec, videoUrl: r.video_url, youtubeVideoId: r.youtube_video_id,
    fileHash: r.file_hash, uploadedBy: r.uploaded_by, transcriptText: r.transcript_text,
    processing: {
      status: r.processing_status, errorMessage: r.processing_error_message, errorCode: r.processing_error_code,
      queuedAt: r.queued_at, startedAt: r.started_at, completedAt: r.completed_at, failedAt: r.failed_at, attemptCount: r.attempt_count,
    },
    youtubeUpload: r.yt_status
      ? { status: r.yt_status, error: r.yt_error, uploadedAt: r.yt_uploaded_at, attemptCount: r.yt_attempt_count,
          lastAttemptAt: r.yt_last_attempt_at, failedAt: r.yt_failed_at, retrySafe: r.yt_retry_safe, nextRetryAt: r.yt_next_retry_at }
      : null,
    deletedAt: r.deleted_at, createdAt: r.created_at, updatedAt: r.updated_at,
  };

// 逐字稿原文體積大，只有明確要求才讀。
const sel = (withTranscript) => `SELECT ${COLS}${withTranscript ? ', v.transcript_text' : ''} FROM videos v`;

export async function findById(id, { withTranscript = false } = {}) {
  return mapVideo((await query(`${sel(withTranscript)} WHERE v.id = $1`, [id])).rows[0]);
}
export async function findByIds(ids) {
  if (!ids.length) return [];
  return (await query(`${sel(false)} WHERE v.id = ANY($1::uuid[])`, [ids])).rows.map(mapVideo);
}
// 課程掛載的影片（依掛載順序）
export async function findMounted(courseId) {
  return (await query(
    `${sel(false)} JOIN course_videos cv ON cv.video_id = v.id WHERE cv.course_id = $1 ORDER BY cv.position`, [courseId],
  )).rows.map(mapVideo);
}
export async function completedIdsInCourse(courseId) {
  return (await query(
    `SELECT v.id FROM videos v JOIN course_videos cv ON cv.video_id = v.id WHERE cv.course_id = $1 AND v.processing_status = 'completed'`, [courseId],
  )).rows.map((r) => r.id);
}
export async function countCompletedIn(videoIds) {
  if (!videoIds.length) return 0;
  return (await query("SELECT count(*)::int AS n FROM videos WHERE id = ANY($1::uuid[]) AND processing_status = 'completed'", [videoIds])).rows[0].n;
}
export async function findDuplicateYoutube(courseId, youtubeVideoId) {
  return mapVideo((await query(
    `${sel(false)} JOIN course_videos cv ON cv.video_id = v.id WHERE cv.course_id = $1 AND v.youtube_video_id = $2 LIMIT 1`, [courseId, youtubeVideoId],
  )).rows[0]);
}
export async function fileHashesInCourse(courseId) {
  return new Set((await query(
    `SELECT v.file_hash FROM videos v JOIN course_videos cv ON cv.video_id = v.id WHERE cv.course_id = $1 AND v.file_hash IS NOT NULL`, [courseId],
  )).rows.map((r) => r.file_hash));
}

const INSERT_COLS = {
  courseId: 'course_id', title: 'title', sourceType: 'source_type', sourceUrl: 'source_url', fileName: 'file_name', filePath: 'file_path',
  fileSize: 'file_size', durationSec: 'duration_sec', startSec: 'start_sec', videoUrl: 'video_url', youtubeVideoId: 'youtube_video_id',
  fileHash: 'file_hash', uploadedBy: 'uploaded_by', transcriptText: 'transcript_text',
};
export async function insert(data) {
  const id = uuidv7();
  const cols = ['id', 'processing_status', 'queued_at'];
  const params = [id, 'queued', new Date()];
  for (const [k, col] of Object.entries(INSERT_COLS)) {
    if (data[k] === undefined) continue;
    cols.push(col);
    params.push(data[k]);
  }
  await query(`INSERT INTO videos (${cols.join(',')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(',')})`, params);
  return findById(id);
}

const PATCH_COLS = {
  courseId: 'course_id', durationSec: 'duration_sec', videoUrl: 'video_url', youtubeVideoId: 'youtube_video_id',
  processingErrorMessage: 'processing_error_message', processingErrorCode: 'processing_error_code',
  queuedAt: 'queued_at', startedAt: 'started_at', completedAt: 'completed_at', failedAt: 'failed_at',
  ytStatus: 'yt_status', ytError: 'yt_error', ytUploadedAt: 'yt_uploaded_at', ytAttemptCount: 'yt_attempt_count',
  ytLastAttemptAt: 'yt_last_attempt_at', ytFailedAt: 'yt_failed_at', ytRetrySafe: 'yt_retry_safe', ytNextRetryAt: 'yt_next_retry_at',
};
export async function patch(id, changes) {
  const { set, params } = buildSet(PATCH_COLS, changes, 2);
  if (set) await query(`UPDATE videos SET ${set}, updated_at = now() WHERE id = $1`, [id, ...params]);
  return findById(id);
}
// 條件式狀態轉換（原子）：只有目前狀態等於 from 才會更新；回傳是否成功。
export async function transition(id, from, to, changes = {}) {
  const { set, params } = buildSet(PATCH_COLS, changes, 4);
  const r = await query(
    `UPDATE videos SET processing_status = $3${set ? `, ${set}` : ''}, updated_at = now() WHERE id = $1 AND processing_status = $2`,
    [id, from, to, ...params],
  );
  return r.rowCount === 1;
}
export const incrementAttempt = (id) => query('UPDATE videos SET attempt_count = attempt_count + 1 WHERE id = $1', [id]);
export const remove = (id) => query('DELETE FROM videos WHERE id = $1', [id]);

// 原子「搶佔」YouTube 上傳：status 為 null 或允許重試才可進入 uploading。
export async function claimYoutubeUpload(id, { firstAttempt }) {
  const r = await query(
    firstAttempt
      ? `UPDATE videos SET yt_status = 'uploading', yt_attempt_count = 1, yt_last_attempt_at = now(), yt_error = NULL, yt_retry_safe = false, updated_at = now()
         WHERE id = $1 AND youtube_video_id IS NULL AND yt_status IS NULL`
      : `UPDATE videos SET yt_status = 'uploading', yt_last_attempt_at = now(), yt_error = NULL, yt_attempt_count = yt_attempt_count + 1, updated_at = now()
         WHERE id = $1 AND youtube_video_id IS NULL AND yt_status = 'failed'`,
    [id],
  );
  return r.rowCount === 1;
}

// ── 統計與管理清單 ──
export async function countByStatus() {
  const r = await query('SELECT processing_status AS s, count(*)::int AS n FROM videos GROUP BY processing_status');
  return Object.fromEntries(r.rows.map((x) => [x.s, x.n]));
}
export async function listAdmin({ courseId, status, limit, cursor }) {
  return (await query(
    `${sel(false)} WHERE ($1::uuid IS NULL OR v.course_id = $1) AND ($2::text IS NULL OR v.processing_status = $2) AND ($3::uuid IS NULL OR v.id < $3)
     ORDER BY v.id DESC LIMIT $4`,
    [courseId ?? null, status ?? null, cursor ?? null, limit],
  )).rows.map(mapVideo);
}
