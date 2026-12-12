import { query } from '../db/sql.js';

const map = (r) => r && { token: r.token, userId: r.user_id, courseId: r.course_id, expiresAt: r.expires_at, createdAt: r.created_at };

export const removeForUser = (userId) => query('DELETE FROM line_bind_tokens WHERE user_id = $1', [userId]);
export async function create({ token, userId, courseId, expiresAt }) {
  return map((await query('INSERT INTO line_bind_tokens (token, user_id, course_id, expires_at) VALUES ($1,$2,$3,$4) RETURNING *', [token, userId, courseId ?? null, expiresAt])).rows[0]);
}
export const find = async (token) => map((await query('SELECT * FROM line_bind_tokens WHERE token = $1', [token])).rows[0]);
export const exists = async (token) => (await query('SELECT 1 FROM line_bind_tokens WHERE token = $1', [token])).rowCount > 0;
export const remove = (token) => query('DELETE FROM line_bind_tokens WHERE token = $1', [token]);
