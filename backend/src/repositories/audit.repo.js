import { query } from '../db/sql.js';
import { uuidv7 } from '../db/uuid.js';

// 稽核紀錄：只新增、不修改、不刪除。失敗不應影響主流程，因此吞掉錯誤但留下 log。
export async function record({ actor, action, targetType = null, targetId = null, detail = {}, ip = null }) {
  try {
    await query(
      'INSERT INTO audit_log (id, actor_id, actor_email, action, target_type, target_id, detail, ip) VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8)',
      [uuidv7(), actor?.id ?? null, actor?.email ?? null, action, targetType, targetId ? String(targetId) : null, JSON.stringify(detail), ip],
    );
  } catch (e) {
    console.error('[audit] write failed', e.message);
  }
}
export async function list({ limit = 100, cursor } = {}) {
  return (await query('SELECT * FROM audit_log WHERE ($1::uuid IS NULL OR id < $1) ORDER BY id DESC LIMIT $2', [cursor ?? null, limit])).rows
    .map((r) => ({ id: r.id, actorId: r.actor_id, actorEmail: r.actor_email, action: r.action, targetType: r.target_type, targetId: r.target_id, detail: r.detail, ip: r.ip, at: r.occurred_at }));
}
