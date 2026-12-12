import { query } from '../db/sql.js';

export async function upsert(userId, { data, mimeType, size }) {
  await query(
    `INSERT INTO avatars (user_id, data, mime_type, size, updated_at) VALUES ($1,$2,$3,$4, now())
     ON CONFLICT (user_id) DO UPDATE SET data = EXCLUDED.data, mime_type = EXCLUDED.mime_type, size = EXCLUDED.size, updated_at = now()`,
    [userId, data, mimeType, size],
  );
}
export async function find(userId) {
  const r = (await query('SELECT data, mime_type, size FROM avatars WHERE user_id = $1', [userId])).rows[0];
  return r && { data: Buffer.from(r.data), mimeType: r.mime_type, size: r.size };
}
