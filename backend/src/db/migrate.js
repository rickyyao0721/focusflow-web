// 版本化 SQL migration：migrations/NNN_name.sql 依檔名順序執行，每支在單一交易內完成。
// schema_migrations 記錄 checksum；已套用的檔案若被改動，直接拒絕啟動（防止偷改歷史）。
import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getDriver } from './driver.js';

const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../migrations');
const LOCK_KEY = 727_274_001; // pg_advisory_lock：多個實例同時啟動時只讓一個執行 migration

export async function migrate() {
  const d = getDriver();
  await d.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
    version text PRIMARY KEY, checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())`);
  const files = fs.readdirSync(dir).filter((f) => /^\d+_.+\.sql$/.test(f)).sort();
  const applied = [];
  await d.query('SELECT pg_advisory_lock($1)', [LOCK_KEY]);
  try {
    const done = new Map((await d.query('SELECT version, checksum FROM schema_migrations')).rows.map((r) => [r.version, r.checksum]));
    for (const f of files) {
      const sql = fs.readFileSync(path.join(dir, f), 'utf8');
      const checksum = crypto.createHash('sha256').update(sql).digest('hex');
      if (done.has(f)) {
        if (done.get(f) !== checksum) throw new Error(`migration ${f} 已被修改（checksum 不符），請新增一支新的 migration，不要改舊的`);
        continue;
      }
      await d.tx(async (t) => {
        await t.query(sql);
        await t.query('INSERT INTO schema_migrations(version, checksum) VALUES ($1, $2)', [f, checksum]);
      });
      applied.push(f);
    }
  } finally {
    await d.query('SELECT pg_advisory_unlock($1)', [LOCK_KEY]);
  }
  return applied;
}
