import { query, tx, isUniqueViolation } from '../db/sql.js';
import { uuidv7 } from '../db/uuid.js';

const map = (r) =>
  r && { id: r.id, recipientId: r.recipient_id, source: r.source, title: r.title, content: r.content, urgent: r.urgent, readAt: r.read_at,
    createdBy: r.created_by, courseIds: r.course_ids ?? [], videoId: r.video_id, scriptId: r.script_id, dedupeKey: r.dedupe_key, createdAt: r.created_at };

// 重複的去重鍵（同事件同收件者）回傳 null，不視為錯誤。
export async function insert(d) {
  try {
    const r = await query(
      `INSERT INTO notifications (id, recipient_id, source, title, content, urgent, created_by, course_ids, video_id, script_id, dedupe_key)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8::uuid[],$9,$10,$11) RETURNING *`,
      [uuidv7(), d.recipientId, d.source, d.title, d.content, Boolean(d.urgent), d.createdBy ?? null, d.courseIds ?? [], d.videoId ?? null, d.scriptId ?? null, d.dedupeKey ?? null],
    );
    return map(r.rows[0]);
  } catch (e) {
    if (isUniqueViolation(e) && d.dedupeKey) return null;
    throw e;
  }
}
export async function insertMany(list) {
  await tx(async (t) => {
    for (const d of list) {
      await t.query(
        'INSERT INTO notifications (id, recipient_id, source, title, content, urgent, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7)',
        [uuidv7(), d.recipientId, d.source, d.title, d.content, Boolean(d.urgent), d.createdBy ?? null],
      );
    }
  });
}
export async function list(recipientId, { cursor, limit, unreadOnly }) {
  return (await query(
    `SELECT * FROM notifications WHERE recipient_id = $1 AND (NOT $2 OR read_at IS NULL) AND ($3::uuid IS NULL OR id < $3) ORDER BY id DESC LIMIT $4`,
    [recipientId, Boolean(unreadOnly), cursor ?? null, limit],
  )).rows.map(map);
}
export const unreadCount = async (recipientId) => (await query('SELECT count(*)::int AS n FROM notifications WHERE recipient_id = $1 AND read_at IS NULL', [recipientId])).rows[0].n;
export const findOwned = async (id, recipientId) => map((await query('SELECT * FROM notifications WHERE id = $1 AND recipient_id = $2', [id, recipientId])).rows[0]);
export const markRead = async (id, recipientId) =>
  map((await query('UPDATE notifications SET read_at = COALESCE(read_at, now()), updated_at = now() WHERE id = $1 AND recipient_id = $2 RETURNING *', [id, recipientId])).rows[0]);
export const markAllRead = async (recipientId) => (await query('UPDATE notifications SET read_at = now(), updated_at = now() WHERE recipient_id = $1 AND read_at IS NULL', [recipientId])).rowCount;
export const countAll = async ({ recipientId, source } = {}) =>
  (await query('SELECT count(*)::int AS n FROM notifications WHERE ($1::uuid IS NULL OR recipient_id = $1) AND ($2::text IS NULL OR source = $2)', [recipientId ?? null, source ?? null])).rows[0].n;
