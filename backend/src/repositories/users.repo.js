import { query, buildSet, isUniqueViolation } from '../db/sql.js';
import { uuidv7 } from '../db/uuid.js';

const COLS = `id, name, email, password_hash, role, is_active, avatar_mime, avatar_updated_at, school, department, line_user_id, line_bind_at,
  active_course_id, line_conversation_state, reset_code_hash, reset_expires_at, reset_attempts, reset_requested_at, created_at, updated_at`;

export const mapUser = (r) =>
  r && {
    id: r.id,
    name: r.name,
    email: r.email,
    passwordHash: r.password_hash,
    role: r.role,
    isActive: r.is_active,
    school: r.school,
    department: r.department,
    avatar: r.avatar_mime ? { mimeType: r.avatar_mime, updatedAt: r.avatar_updated_at } : null,
    lineUserId: r.line_user_id,
    lineBindAt: r.line_bind_at,
    activeCourseId: r.active_course_id,
    lineConversationState: r.line_conversation_state,
    passwordReset: r.reset_code_hash
      ? { codeHash: r.reset_code_hash, expiresAt: r.reset_expires_at, attempts: r.reset_attempts, requestedAt: r.reset_requested_at }
      : null,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };

const PATCH_COLS = {
  name: 'name', email: 'email', passwordHash: 'password_hash', role: 'role', isActive: 'is_active',
  school: 'school', department: 'department', avatarMime: 'avatar_mime', avatarUpdatedAt: 'avatar_updated_at', lineUserId: 'line_user_id', lineBindAt: 'line_bind_at',
  activeCourseId: 'active_course_id', lineConversationState: 'line_conversation_state',
  resetCodeHash: 'reset_code_hash', resetExpiresAt: 'reset_expires_at', resetAttempts: 'reset_attempts', resetRequestedAt: 'reset_requested_at',
};

export async function findById(id) {
  const r = await query(`SELECT ${COLS} FROM users WHERE id = $1`, [id]);
  return mapUser(r.rows[0]);
}
export async function findByIds(ids) {
  if (!ids.length) return [];
  const r = await query(`SELECT ${COLS} FROM users WHERE id = ANY($1::uuid[])`, [ids]);
  return r.rows.map(mapUser);
}
export async function findByEmail(email, { activeOnly = false } = {}) {
  const r = await query(`SELECT ${COLS} FROM users WHERE email = $1 ${activeOnly ? 'AND is_active' : ''}`, [email]);
  return mapUser(r.rows[0]);
}
export async function findByLineUserId(lineUserId) {
  const r = await query(`SELECT ${COLS} FROM users WHERE line_user_id = $1`, [lineUserId]);
  return mapUser(r.rows[0]);
}
export async function emailTaken(email, exceptId = null) {
  const r = await query('SELECT 1 FROM users WHERE email = $1 AND ($2::uuid IS NULL OR id <> $2) LIMIT 1', [email, exceptId]);
  return r.rowCount > 0;
}
export async function insert({ name, email, passwordHash, role = 'student', isActive = true, school = null, department = null }) {
  const r = await query(
    `INSERT INTO users (id, name, email, password_hash, role, is_active, school, department) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING ${COLS}`,
    [uuidv7(), name, email, passwordHash, role, isActive, school, department],
  );
  return mapUser(r.rows[0]);
}
// 以 Email 冪等建立（種子資料用）；已存在則原樣回傳。
export async function ensureByEmail(data) {
  const existing = await findByEmail(data.email);
  if (existing) return existing;
  try {
    return await insert(data);
  } catch (e) {
    if (isUniqueViolation(e)) return findByEmail(data.email);
    throw e;
  }
}
export async function patch(id, changes) {
  const { set, params } = buildSet(PATCH_COLS, changes, 2);
  if (!set) return findById(id);
  const r = await query(`UPDATE users SET ${set}, updated_at = now() WHERE id = $1 RETURNING ${COLS}`, [id, ...params]);
  return mapUser(r.rows[0]);
}
export async function setPasswordReset(id, reset) {
  return patch(id, {
    resetCodeHash: reset?.codeHash ?? null, resetExpiresAt: reset?.expiresAt ?? null,
    resetAttempts: reset?.attempts ?? 0, resetRequestedAt: reset?.requestedAt ?? null,
  });
}
export async function setAvatar(id, mimeType, at = new Date()) {
  return patch(id, { avatarMime: mimeType, avatarUpdatedAt: at });
}

// ── LINE 對話狀態 ──
export async function getLineHistory(userId) {
  const r = await query('SELECT role, content FROM user_line_history WHERE user_id = $1 ORDER BY seq', [userId]);
  return r.rows;
}
export async function setLineHistory(userId, history) {
  await query('DELETE FROM user_line_history WHERE user_id = $1', [userId]);
  for (let i = 0; i < history.length; i++) {
    await query('INSERT INTO user_line_history(user_id, seq, role, content) VALUES ($1,$2,$3,$4)', [userId, i, history[i].role, history[i].content]);
  }
}
// 清除 LINE 目前課程範圍；userIds 或 courseId 擇一。
export async function clearLineScope({ userId, courseId, userIds }) {
  const where = userId ? 'id = $1' : courseId ? 'active_course_id = $1' : 'id = ANY($1::uuid[])';
  const arg = userId ?? courseId ?? userIds;
  const ids = (await query(`SELECT id FROM users WHERE ${where}`, [arg])).rows.map((r) => r.id);
  if (!ids.length) return 0;
  await query(`UPDATE users SET active_course_id = NULL, line_conversation_state = 'idle', updated_at = now() WHERE id = ANY($1::uuid[])`, [ids]);
  await query('DELETE FROM user_line_history WHERE user_id = ANY($1::uuid[])', [ids]);
  return ids.length;
}
// 只有目前 LINE 課程正好是 courseId 時才清除（撤銷修課用）。
export async function clearLineScopeIf(userId, courseId) {
  const hit = (await query('SELECT 1 FROM users WHERE id = $1 AND active_course_id = $2', [userId, courseId])).rowCount > 0;
  if (hit) await clearLineScope({ userId });
}
// 同一 LINE 帳號改綁其他帳號時，把原本綁定該 LINE 的其他使用者解除。
export async function unbindOthers(lineUserId, exceptUserId) {
  const ids = (await query('SELECT id FROM users WHERE line_user_id = $1 AND id <> $2', [lineUserId, exceptUserId])).rows.map((r) => r.id);
  for (const id of ids) await unbindLine(id);
}
export async function bindLine(userId, lineUserId) {
  await clearLineScope({ userId });
  return patch(userId, { lineUserId, lineBindAt: new Date() });
}
export async function unbindLine(userId) {
  await patch(userId, { lineUserId: null, lineBindAt: null });
  await clearLineScope({ userId });
}

// ── 管理 ──
export async function countBy({ role, isActive, exceptId } = {}) {
  const r = await query(
    `SELECT count(*)::int AS n FROM users WHERE ($1::text IS NULL OR role = $1) AND ($2::boolean IS NULL OR is_active = $2) AND ($3::uuid IS NULL OR id <> $3)`,
    [role ?? null, isActive ?? null, exceptId ?? null],
  );
  return r.rows[0].n;
}
export async function countByRole() {
  const r = await query('SELECT role, count(*)::int AS n FROM users GROUP BY role');
  return Object.fromEntries(r.rows.map((x) => [x.role, x.n]));
}
// keyset 分頁（新到舊）：cursor 為上一頁最後一筆的 id（UUIDv7，字典序＝時間序）。
export async function list({ q, role, cursor, limit }) {
  const like = q ? `%${q.replace(/[\\%_]/g, '\\$&')}%` : null;
  const r = await query(
    `SELECT ${COLS} FROM users
      WHERE ($1::text IS NULL OR role = $1)
        AND ($2::text IS NULL OR name ILIKE $2 OR email ILIKE $2 OR school ILIKE $2 OR department ILIKE $2)
        AND ($3::uuid IS NULL OR id < $3)
      ORDER BY id DESC LIMIT $4`,
    [role ?? null, like, cursor ?? null, limit],
  );
  return r.rows.map(mapUser);
}
