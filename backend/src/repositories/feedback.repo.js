import { query, tx } from '../db/sql.js';
import { uuidv7 } from '../db/uuid.js';

const attachmentsOf = async (feedbackId) =>
  (await query('SELECT id, mime_type, size, original_name FROM feedback_attachments WHERE feedback_id = $1 ORDER BY id', [feedbackId])).rows
    .map((a) => ({ fileId: a.id, mimeType: a.mime_type, size: a.size, originalName: a.original_name }));
const map = async (r) =>
  r && { id: r.id, userId: r.user_id, role: r.role, category: r.category, severity: r.severity, description: r.description,
    pageContext: r.page_context, courseVideoName: r.course_video_name, status: r.status, adminNote: r.admin_note,
    attachments: await attachmentsOf(r.id), createdAt: r.created_at, updatedAt: r.updated_at };

export async function create(d, files = []) {
  const id = uuidv7();
  await tx(async (t) => {
    await t.query(
      `INSERT INTO feedback (id, user_id, role, category, severity, description, page_context, course_video_name) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [id, d.userId, d.role, d.category, d.severity, d.description, d.pageContext ?? null, d.courseVideoName ?? null],
    );
    for (const f of files) {
      await t.query('INSERT INTO feedback_attachments (id, feedback_id, mime_type, size, original_name, data) VALUES ($1,$2,$3,$4,$5,$6)',
        [uuidv7(), id, f.mimeType, f.size, f.originalName ?? '', f.data]);
    }
  });
  return findById(id);
}
export const findById = async (id) => map((await query('SELECT * FROM feedback WHERE id = $1', [id])).rows[0]);
export async function list({ status, cursor, limit }) {
  const rows = (await query(
    'SELECT * FROM feedback WHERE ($1::text IS NULL OR status = $1) AND ($2::uuid IS NULL OR id < $2) ORDER BY id DESC LIMIT $3', [status ?? null, cursor ?? null, limit],
  )).rows;
  return Promise.all(rows.map(map));
}
export async function update(id, { status, adminNote }) {
  await query('UPDATE feedback SET status = COALESCE($2, status), admin_note = CASE WHEN $3::boolean THEN $4 ELSE admin_note END, updated_at = now() WHERE id = $1',
    [id, status ?? null, adminNote !== undefined, adminNote ?? null]);
  return findById(id);
}
export async function findAttachment(feedbackId, attId) {
  const r = (await query('SELECT mime_type, size, data FROM feedback_attachments WHERE id = $1 AND feedback_id = $2', [attId, feedbackId])).rows[0];
  return r && { mimeType: r.mime_type, size: r.size, data: Buffer.from(r.data) };
}
export const count = async () => (await query('SELECT count(*)::int AS n FROM feedback')).rows[0].n;
