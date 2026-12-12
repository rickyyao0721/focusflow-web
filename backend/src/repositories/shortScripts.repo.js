import { query, tx } from '../db/sql.js';
import { uuidv7 } from '../db/uuid.js';

const mapVersion = (r) => ({ version: r.version, payload: r.payload, generatedAt: r.generated_at, feedback: r.feedback, feedbackType: r.feedback_type, reviewedBy: r.reviewed_by, reviewedAt: r.reviewed_at });
async function map(r) {
  if (!r) return null;
  const versions = (await query('SELECT * FROM short_script_versions WHERE script_id = $1 ORDER BY version', [r.id])).rows.map(mapVersion);
  return { id: r.id, courseId: r.course_id, topic: r.topic, topicKey: r.topic_key, sourceQuestions: r.source_questions, selectionReason: r.selection_reason,
    evidence: r.evidence, evidenceFrozenAt: r.evidence_frozen_at, versions, status: r.status, dismissReason: r.dismiss_reason, createdBy: r.created_by,
    createdAt: r.created_at, updatedAt: r.updated_at };
}

export async function create(d) {
  const id = uuidv7();
  await query(
    `INSERT INTO short_scripts (id, course_id, topic, topic_key, source_questions, selection_reason, evidence, evidence_frozen_at, created_by)
     VALUES ($1,$2,$3,$4,$5::jsonb,$6::jsonb,$7::jsonb,$8,$9)`,
    [id, d.courseId, d.topic, d.topicKey, JSON.stringify(d.sourceQuestions ?? []), JSON.stringify(d.selectionReason ?? null), JSON.stringify(d.evidence ?? []), d.evidenceFrozenAt ?? null, d.createdBy ?? null],
  );
  return findById(id);
}
export const findById = async (id) => map((await query('SELECT * FROM short_scripts WHERE id = $1', [id])).rows[0]);
export const listByCourse = async (courseId) => Promise.all((await query('SELECT * FROM short_scripts WHERE course_id = $1 ORDER BY id DESC', [courseId])).rows.map(map));
export const topicKeysOfCourse = async (courseId) => (await query('SELECT topic_key FROM short_scripts WHERE course_id = $1', [courseId])).rows.map((r) => r.topic_key);

// 把腳本物件的可變欄位與版本一次寫回（單一交易）。
export async function save(s) {
  await tx(async (t) => {
    await t.query(
      `UPDATE short_scripts SET status = $2, evidence = $3::jsonb, evidence_frozen_at = $4, dismiss_reason = $5, updated_at = now() WHERE id = $1`,
      [s.id, s.status, JSON.stringify(s.evidence), s.evidenceFrozenAt, s.dismissReason ?? null],
    );
    for (const v of s.versions) {
      await t.query(
        `INSERT INTO short_script_versions (script_id, version, payload, generated_at, feedback, feedback_type, reviewed_by, reviewed_at)
         VALUES ($1,$2,$3::jsonb,$4,$5,$6,$7,$8)
         ON CONFLICT (script_id, version) DO UPDATE SET payload = EXCLUDED.payload, generated_at = EXCLUDED.generated_at,
           feedback = EXCLUDED.feedback, feedback_type = EXCLUDED.feedback_type, reviewed_by = EXCLUDED.reviewed_by, reviewed_at = EXCLUDED.reviewed_at`,
        [s.id, v.version, JSON.stringify(v.payload ?? null), v.generatedAt ?? null, v.feedback ?? null, v.feedbackType ?? null, v.reviewedBy ?? null, v.reviewedAt ?? null],
      );
    }
  });
  return findById(s.id);
}
export const removeByCourse = (courseId) => query('DELETE FROM short_scripts WHERE course_id = $1', [courseId]);
export const count = async () => (await query('SELECT count(*)::int AS n FROM short_scripts')).rows[0].n;
