import { query } from '../db/sql.js';
import { uuidv7 } from '../db/uuid.js';

export const mapAsset = (r) =>
  r && {
    id: r.id, courseId: r.course_id, sourceScriptId: r.source_script_id, sourceVersion: r.source_version, filePath: r.file_path,
    fileSize: r.file_size == null ? null : Number(r.file_size), fileHash: r.file_hash, title: r.title, description: r.description,
    disclosure: { aiGenerated: r.disclosure_ai_generated, consent: r.disclosure_consent, confirmedBy: r.disclosure_confirmed_by, confirmedAt: r.disclosure_confirmed_at },
    youtube: { status: r.yt_status, error: r.yt_error, attemptCount: r.yt_attempt_count, retrySafe: r.yt_retry_safe, uploadedAt: r.yt_uploaded_at },
    status: r.status, reviewStatus: r.review_status, reviewedBy: r.reviewed_by, reviewedAt: r.reviewed_at, reviewReasons: r.review_reasons,
    generationVersion: r.generation_version, reviewedGenerationVersion: r.reviewed_generation_version, reviewHistory: r.review_history,
    youtubeVideoId: r.youtube_video_id ?? undefined, youtubeUrl: r.youtube_url, youtubePrivacy: r.youtube_privacy, youtubeAvailability: r.youtube_availability,
    publishedAt: r.published_at, archivedAt: r.archived_at, archiveReason: r.archive_reason, statusBeforeArchive: r.status_before_archive,
    uploadedBy: r.uploaded_by, createdAt: r.created_at, updatedAt: r.updated_at,
  };

export async function create(d) {
  const id = uuidv7();
  await query(
    `INSERT INTO short_assets (id, course_id, source_script_id, source_version, file_path, file_size, file_hash, title, description,
       disclosure_ai_generated, disclosure_consent, disclosure_confirmed_by, disclosure_confirmed_at, uploaded_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
    [id, d.courseId, d.sourceScriptId, d.sourceVersion, d.filePath, d.fileSize, d.fileHash, d.title, d.description ?? '',
      d.disclosure.aiGenerated, d.disclosure.consent, d.disclosure.confirmedBy, d.disclosure.confirmedAt, d.uploadedBy],
  );
  return findById(id);
}
export const findById = async (id) => mapAsset((await query('SELECT * FROM short_assets WHERE id = $1', [id])).rows[0]);
export const findOpenByScript = async (scriptId) => mapAsset((await query("SELECT * FROM short_assets WHERE source_script_id = $1 AND status <> 'archived' ORDER BY id DESC LIMIT 1", [scriptId])).rows[0]);
export const listByCourse = async (courseId) => (await query("SELECT * FROM short_assets WHERE course_id = $1 AND status <> 'archived' ORDER BY id DESC", [courseId])).rows.map(mapAsset);

// 把成品物件的可變欄位一次寫回。
export async function save(a) {
  await query(
    `UPDATE short_assets SET source_version = $2, file_path = $3, file_size = $4, file_hash = $5, title = $6, description = $7,
       disclosure_ai_generated = $8, disclosure_consent = $9, disclosure_confirmed_by = $10, disclosure_confirmed_at = $11,
       yt_status = $12, yt_error = $13, yt_attempt_count = $14, yt_retry_safe = $15, yt_uploaded_at = $16,
       status = $17, review_status = $18, reviewed_by = $19, reviewed_at = $20, review_reasons = $21::jsonb,
       generation_version = $22, reviewed_generation_version = $23, review_history = $24::jsonb,
       youtube_video_id = $25, youtube_url = $26, youtube_privacy = $27, youtube_availability = $28,
       published_at = $29, archived_at = $30, archive_reason = $31, status_before_archive = $32, updated_at = now()
     WHERE id = $1`,
    [a.id, a.sourceVersion, a.filePath, a.fileSize, a.fileHash, a.title, a.description,
      a.disclosure.aiGenerated, a.disclosure.consent, a.disclosure.confirmedBy ?? null, a.disclosure.confirmedAt ?? null,
      a.youtube.status ?? null, a.youtube.error ?? null, a.youtube.attemptCount ?? 0, Boolean(a.youtube.retrySafe), a.youtube.uploadedAt ?? null,
      a.status, a.reviewStatus, a.reviewedBy ?? null, a.reviewedAt ?? null, JSON.stringify(a.reviewReasons ?? []),
      a.generationVersion, a.reviewedGenerationVersion ?? null, JSON.stringify(a.reviewHistory ?? []),
      a.youtubeVideoId ?? null, a.youtubeUrl ?? null, a.youtubePrivacy, a.youtubeAvailability,
      a.publishedAt ?? null, a.archivedAt ?? null, a.archiveReason ?? null, a.statusBeforeArchive ?? null],
  );
  return findById(a.id);
}
export async function listOfCourseNotArchived(courseId) {
  return (await query("SELECT * FROM short_assets WHERE course_id = $1 AND status <> 'archived'", [courseId])).rows.map(mapAsset);
}
// 學生短影音牆：keyset 分頁（發布時間新到舊，id 為次序）。
export async function wall(courseIds, cur, limit) {
  return (await query(
    `SELECT * FROM short_assets WHERE course_id = ANY($1::uuid[]) AND status = 'published' AND youtube_availability = 'available' AND published_at IS NOT NULL
       AND ($2::timestamptz IS NULL OR published_at < $2 OR (published_at = $2 AND id < $3::uuid))
     ORDER BY published_at DESC, id DESC LIMIT $4`,
    [courseIds, cur?.at ?? null, cur?.id ?? null, limit],
  )).rows.map(mapAsset);
}
export const count = async () => (await query('SELECT count(*)::int AS n FROM short_assets')).rows[0].n;
