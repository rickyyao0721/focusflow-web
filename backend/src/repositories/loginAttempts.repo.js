import { query } from '../db/sql.js';

const map = (r) =>
  r && { email: r.email, failures: r.failures ?? [], lockedUntil: r.locked_until, lastResetRequestAt: r.last_reset_request_at, expireAt: r.expire_at };

export async function find(email) {
  return map((await query('SELECT * FROM login_attempts WHERE email = $1 AND expire_at > now()', [email])).rows[0]);
}
export async function save({ email, failures, lockedUntil, lastResetRequestAt }) {
  await query(
    `INSERT INTO login_attempts (email, failures, locked_until, last_reset_request_at, expire_at)
     VALUES ($1, $2::timestamptz[], $3, $4, now() + interval '24 hours')
     ON CONFLICT (email) DO UPDATE SET failures = EXCLUDED.failures, locked_until = EXCLUDED.locked_until,
       last_reset_request_at = EXCLUDED.last_reset_request_at, expire_at = EXCLUDED.expire_at`,
    [email, failures ?? [], lockedUntil ?? null, lastResetRequestAt ?? null],
  );
}
export const clearFailures = (email) =>
  query('UPDATE login_attempts SET failures = \'{}\', locked_until = NULL WHERE email = $1', [email]);
export const remove = (email) => query('DELETE FROM login_attempts WHERE email = $1', [email]);
