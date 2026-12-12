import { config } from './config.js';
import { connectDb, disconnectDb } from './db.js';
import { seedBase } from './seed.js';

if (!config.databaseUrl) throw new Error('請設定 DATABASE_URL');
await connectDb(config.databaseUrl);
await seedBase({ reset: process.argv.includes('--reset') });
await disconnectDb();
console.log('seed done');
