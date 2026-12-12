import { query } from '../db/sql.js';
import { uuidv7 } from '../db/uuid.js';

const map = (r) =>
  r && { id: r.id, userId: r.user_id, courseId: r.course_id, event: r.event, durationSec: r.duration_sec, metadata: r.metadata, timestamp: r.occurred_at };

export async function insert({ userId, courseId = null, event, durationSec = null, metadata = {} }) {
  const r = await query(
    'INSERT INTO usage_logs (id, user_id, course_id, event, duration_sec, metadata) VALUES ($1,$2,$3,$4,$5,$6::jsonb) RETURNING *',
    [uuidv7(), userId, courseId, event, durationSec, JSON.stringify(metadata)],
  );
  return map(r.rows[0]);
}
export async function recentByUser(userId, limit = 10) {
  return (await query('SELECT * FROM usage_logs WHERE user_id = $1 ORDER BY id DESC LIMIT $2', [userId, limit])).rows.map(map);
}
export async function recent(limit = 20) {
  return (await query('SELECT * FROM usage_logs ORDER BY id DESC LIMIT $1', [limit])).rows.map(map);
}
export async function countByEvent() {
  const r = await query('SELECT event, count(*)::int AS n FROM usage_logs GROUP BY event');
  return Object.fromEntries(r.rows.map((x) => [x.event, x.n]));
}
export async function count({ userId, event, courseId } = {}) {
  const r = await query(
    'SELECT count(*)::int AS n FROM usage_logs WHERE ($1::uuid IS NULL OR user_id = $1) AND ($2::text IS NULL OR event = $2) AND ($3::uuid IS NULL OR course_id = $3)',
    [userId ?? null, event ?? null, courseId ?? null],
  );
  return r.rows[0].n;
}
