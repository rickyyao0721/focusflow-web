import { config } from './config.js';
import { connectDb } from './db.js';
import { createApp } from './app.js';

if (!/^postgres(ql)?:\/\//.test(config.databaseUrl)) {
  console.error('請設定環境變數 DATABASE_URL（postgres://…）。開發展示請改用 npm run dev（程序內 PostgreSQL）。');
  process.exit(1);
}
if (config.isProduction) {
  // NFR-02：金鑰不得使用內建預設值；正式環境缺少或沿用預設就拒絕啟動。
  const weak = [];
  if (!process.env.JWT_SECRET || config.jwtSecret === 'dev-only-change-me' || config.jwtSecret.length < 32) weak.push('JWT_SECRET（至少 32 字元）');
  if (!process.env.PROCESSING_SECRET || config.video.processingSecret === 'dev-processing-secret') weak.push('PROCESSING_SECRET');
  if (weak.length) {
    console.error(`正式環境必須設定：${weak.join('、')}`);
    process.exit(1);
  }
}
await connectDb(config.databaseUrl, { ssl: config.dbSsl });
createApp().listen(config.port, () => console.log(`FocusFlow API listening on :${config.port}`));
