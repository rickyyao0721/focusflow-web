// 正式環境建立（或重設）管理員：密碼隨機產生，只顯示一次。用法：node src/create-admin.js <email> [姓名]
import crypto from 'node:crypto';
import { config } from './config.js';
import { connectDb, disconnectDb } from './db.js';
import * as users from './repositories/users.repo.js';
import { hashPassword } from './services/auth.service.js';

const [email, name = '系統管理員'] = process.argv.slice(2);
if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { console.error('用法：node src/create-admin.js <email> [姓名]'); process.exit(1); }
await connectDb(config.databaseUrl, { ssl: config.dbSsl });
const password = crypto.randomBytes(15).toString('base64url');
const passwordHash = await hashPassword(password);
const existing = await users.findByEmail(email.toLowerCase());
if (existing) {
  if (existing.role !== 'admin') { console.error('此 Email 已是非管理員帳號，拒絕升級。'); await disconnectDb(); process.exit(1); }
  await users.patch(existing.id, { passwordHash, isActive: true });
} else {
  await users.insert({ name, email: email.toLowerCase(), role: 'admin', passwordHash });
}
console.log(`管理員：${email.toLowerCase()}\n一次性密碼：${password}\n請登入後立即到個人資料修改密碼。`);
await disconnectDb();
