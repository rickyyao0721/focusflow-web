import { query } from '../db/sql.js';

export const get = async (key) => (await query('SELECT value FROM app_settings WHERE key = $1', [key])).rows[0]?.value ?? null;
export const set = (key, value, userId = null) =>
  query(
    `INSERT INTO app_settings (key, value, updated_by) VALUES ($1, $2::jsonb, $3)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = now()`,
    [key, JSON.stringify(value), userId],
  );
