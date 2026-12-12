import { config } from './config.js';
import { connectDb } from './db.js';
import { createApp } from './app.js';
import { seedBase, seedDemo, SEED_PASSWORD } from './seed.js';

// 開發/展示模式：不需安裝資料庫，以 PGlite（程序內 PostgreSQL）啟動暫存資料庫並自動寫入種子資料。
await connectDb(process.env.DATABASE_URL || 'pglite://memory');
// 開發模式預設開啟短影音腳本功能（手冊預設關閉；正式環境請用環境變數控制）。
if (process.env.SHORT_SCRIPT_AUTOMATION_ENABLED === undefined) config.features.shortScript = true;
// 展示用：把每日提問上限放寬到 50 次，方便反覆試問（手冊預設 5 次；可用 QA_DAILY_LIMIT 覆寫）。
if (process.env.QA_DAILY_LIMIT === undefined) config.qa.dailyLimit = 50;
const created = await seedBase();
await seedDemo(created);
const server = createApp().listen(config.port, () => {
  console.log(`FocusFlow API (in-process PostgreSQL / PGlite) on http://localhost:${config.port}  docs: /api/docs`);
  console.log(`示範帳號（密碼 ${SEED_PASSWORD}）：admin@ / teacher@ / student1@ / student2@test.com`);
});
const stop = async () => {
  server.close();
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
