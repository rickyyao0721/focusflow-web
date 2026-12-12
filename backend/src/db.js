import { openDriver, closeDriver, getDriver, isConnected } from './db/driver.js';
import { migrate } from './db/migrate.js';
import { loadAiSettings } from './services/aiSettings.service.js';

let sweeper = null;

// 清除過期資料（登入失敗紀錄、LINE 綁定碼）；讀取端仍會自行判斷過期，這裡只是回收空間。
export async function sweepExpired() {
  const d = getDriver();
  await d.query('DELETE FROM login_attempts WHERE expire_at < now()');
  await d.query('DELETE FROM line_bind_tokens WHERE expires_at < now()');
}

// url：postgres://…（正式）或 pglite://memory（開發／測試）
export async function connectDb(url, opts = {}) {
  await openDriver(url, opts);
  const applied = await migrate();
  await loadAiSettings();
  await sweepExpired();
  clearInterval(sweeper);
  sweeper = setInterval(() => sweepExpired().catch((e) => console.error('[sweep]', e.message)), 5 * 60_000);
  sweeper.unref();
  return applied;
}
export async function disconnectDb() {
  clearInterval(sweeper);
  await closeDriver();
}
export const dbReady = () => isConnected();
export async function dbPing() {
  try {
    await getDriver().query('SELECT 1');
    return true;
  } catch {
    return false;
  }
}
// 僅供測試／開發重置：清空所有業務資料表（保留 schema_migrations）。
export async function resetDatabase() {
  const d = getDriver();
  const { rows } = await d.query(`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> 'schema_migrations'`);
  if (rows.length) await d.query(`TRUNCATE ${rows.map((r) => `"${r.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`);
}
