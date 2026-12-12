// 正式環境載入示範課程：歸在指定的管理員／教師帳號底下，不建立任何測試帳號。可重複執行。
// 用法：node src/seed-demo-prod.js <擁有者 email>
import { config } from './config.js';
import { connectDb, disconnectDb } from './db.js';
import * as users from './repositories/users.repo.js';
import { loadDemoCourses } from './seed.js';

const email = (process.argv[2] ?? '').toLowerCase();
if (!email) { console.error('用法：node src/seed-demo-prod.js <擁有者 email>'); process.exit(1); }
await connectDb(config.databaseUrl, { ssl: config.dbSsl });
const owner = await users.findByEmail(email);
if (!owner || !['admin', 'teacher'].includes(owner.role) || !owner.isActive) {
  console.error('找不到啟用中的管理員或教師帳號'); await disconnectDb(); process.exit(1);
}
const r = await loadDemoCourses(owner, []);
console.log(r ? '已載入 2 門示範課程（已發布）。' : '示範課程已存在，未重複建立。');
await disconnectDb();
