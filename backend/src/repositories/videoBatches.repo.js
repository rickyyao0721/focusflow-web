import { query, tx } from '../db/sql.js';
import { uuidv7 } from '../db/uuid.js';

const mapItem = (r) => ({ itemId: r.item_id, originalName: r.original_name, title: r.title, videoId: r.video_id, uploadStatus: r.upload_status, errorCode: r.error_code, errorMessage: r.error_message });
const mapBatch = (r, items) =>
  r && { id: r.id, batchId: r.batch_id, courseId: r.course_id, createdBy: r.created_by, status: r.status, processingMode: r.processing_mode, createdAt: r.created_at, items };

async function withItems(row) {
  if (!row) return null;
  const items = (await query('SELECT * FROM video_batch_items WHERE batch_pk = $1 ORDER BY position', [row.id])).rows.map(mapItem);
  return mapBatch(row, items);
}

export async function create({ batchId, courseId, createdBy, status, items }) {
  const id = uuidv7();
  await tx(async (t) => {
    await t.query('INSERT INTO video_batches (id, batch_id, course_id, created_by, status) VALUES ($1,$2,$3,$4,$5)', [id, batchId, courseId, createdBy, status]);
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      await t.query(
        `INSERT INTO video_batch_items (batch_pk, position, item_id, original_name, title, video_id, upload_status, error_code, error_message)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [id, i, it.itemId, it.originalName, it.title, it.videoId ?? null, it.uploadStatus, it.errorCode ?? null, it.errorMessage ?? null],
      );
    }
  });
  return findById(id);
}
export const findById = async (id) => withItems((await query('SELECT * FROM video_batches WHERE id = $1', [id])).rows[0]);
export const findByBatchId = async (batchId) => withItems((await query('SELECT * FROM video_batches WHERE batch_id = $1', [batchId])).rows[0]);
export async function listByCourse(courseId, limit = 30) {
  const rows = (await query('SELECT * FROM video_batches WHERE course_id = $1 ORDER BY id DESC LIMIT $2', [courseId, limit])).rows;
  return Promise.all(rows.map(withItems));
}
export const setStatus = (id, status) => query('UPDATE video_batches SET status = $2, updated_at = now() WHERE id = $1', [id, status]);
