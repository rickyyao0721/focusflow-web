import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startTestEnv, SEED_PASSWORD } from './helpers.js';
import { set, del } from './db.js';
import { mailOutbox } from '../src/providers/mail.provider.js';
import { config } from '../src/config.js';

let env;
before(async () => { env = await startTestEnv(); });
after(async () => { await env.stop(); });

test('FR-01 學生可自助註冊並直接取得 token，回應不含密碼雜湊', async () => {
  const r = await env.api('POST', '/api/auth/register', { body: { name: '新同學', email: 'New@Test.com', password: 'abcd1234' } });
  assert.equal(r.status, 201);
  assert.ok(r.body.data.token);
  assert.equal(r.body.data.user.role, 'student');
  assert.equal(r.body.data.user.email, 'new@test.com');
  assert.ok(!JSON.stringify(r.body).includes('passwordHash'));
});

test('FR-01 重複 Email、密碼少於 8 字元會被拒絕', async () => {
  const dup = await env.api('POST', '/api/auth/register', { body: { name: 'x', email: 'new@test.com', password: 'abcd1234' } });
  assert.equal(dup.status, 409);
  assert.equal(dup.body.error.code, 'EMAIL_TAKEN');
  const weak = await env.api('POST', '/api/auth/register', { body: { name: 'y', email: 'weak@test.com', password: '1234567' } });
  assert.equal(weak.status, 400);
  assert.equal(weak.body.error.code, 'WEAK_PASSWORD');
});

test('FR-01 教師與管理員不開放自助註冊（註冊一律建立學生）', async () => {
  const r = await env.api('POST', '/api/auth/register', { body: { name: 'z', email: 'z@test.com', password: 'abcd1234', role: 'admin' } });
  assert.equal(r.status, 201);
  assert.equal(r.body.data.user.role, 'student');
});

test('FR-02 角色與帳號不符、使用 /admin 入口的非管理員都被拒絕', async () => {
  const mismatch = await env.api('POST', '/api/auth/login', { body: { email: 'teacher@test.com', password: SEED_PASSWORD, role: 'student' } });
  assert.equal(mismatch.status, 403);
  assert.equal(mismatch.body.error.code, 'ROLE_MISMATCH');
  const notAdmin = await env.api('POST', '/api/auth/admin/login', { body: { email: 'student1@test.com', password: SEED_PASSWORD } });
  assert.equal(notAdmin.status, 403);
  assert.equal(notAdmin.body.error.code, 'ADMIN_ONLY');
  const adminOnGeneral = await env.api('POST', '/api/auth/login', { body: { email: 'admin@test.com', password: SEED_PASSWORD, role: 'admin' } });
  assert.equal(adminOnGeneral.status, 400);
  const good = await env.api('POST', '/api/auth/admin/login', { body: { email: 'admin@test.com', password: SEED_PASSWORD } });
  assert.equal(good.status, 200);
});

test('FR-02 連續失敗 5 次鎖定，期間連正確密碼也被拒絕；未達門檻時提示剩餘次數', async () => {
  const body = { email: 'student2@test.com', password: 'wrong-password', role: 'student' };
  const first = await env.api('POST', '/api/auth/login', { body });
  assert.equal(first.status, 401);
  assert.equal(first.body.error.remainingAttempts, 4);
  for (let i = 0; i < 3; i++) await env.api('POST', '/api/auth/login', { body });
  const fifth = await env.api('POST', '/api/auth/login', { body });
  assert.equal(fifth.status, 423);
  assert.equal(fifth.body.error.code, 'ACCOUNT_LOCKED');
  const correct = await env.api('POST', '/api/auth/login', { body: { ...body, password: SEED_PASSWORD } });
  assert.equal(correct.status, 423);
  // 鎖定時間過後可再登入
  await set('login_attempts', { email: 'student2@test.com' }, { locked_until: new Date(Date.now() - 1000) });
  const later = await env.api('POST', '/api/auth/login', { body: { ...body, password: SEED_PASSWORD } });
  assert.equal(later.status, 200);
});

test('FR-02 停用帳號無法登入，且已發出的 token 立即失效', async () => {
  const token = await env.loginAs('student1@test.com', 'student');
  assert.equal((await env.api('GET', '/api/me', { token })).status, 200);
  await set('users', { email: 'student1@test.com' }, { is_active: false });
  assert.equal((await env.api('GET', '/api/me', { token })).status, 403);
  const login = await env.api('POST', '/api/auth/login', { body: { email: 'student1@test.com', password: SEED_PASSWORD, role: 'student' } });
  assert.equal(login.status, 403);
  assert.equal(login.body.error.code, 'ACCOUNT_DISABLED');
  await set('users', { email: 'student1@test.com' }, { is_active: true });
});

test('NFR-01 未帶或帶錯 token 的受保護 API 一律 401', async () => {
  assert.equal((await env.api('GET', '/api/me')).status, 401);
  assert.equal((await env.api('GET', '/api/me', { token: 'bad.token.here' })).status, 401);
});

test('FR-03 忘記密碼：寄出 6 位數驗證碼、重寄節流、錯誤 5 次作廢、成功後可用新密碼登入', async () => {
  mailOutbox.length = 0;
  const email = 'teacher@test.com';
  assert.equal((await env.api('POST', '/api/auth/forgot-password', { body: { email } })).status, 200);
  assert.equal(mailOutbox.length, 1);
  const code = mailOutbox[0].text.match(/\d{6}/)[0];
  // 1 分鐘內重寄被擋
  assert.equal((await env.api('POST', '/api/auth/forgot-password', { body: { email } })).status, 429);
  // 不存在的 Email 也回覆成功且不寄信
  assert.equal((await env.api('POST', '/api/auth/forgot-password', { body: { email: 'nobody@test.com' } })).status, 200);
  assert.equal(mailOutbox.length, 1);
  // 錯誤碼
  const wrong = await env.api('POST', '/api/auth/reset-password', { body: { email, code: '000000' === code ? '111111' : '000000', newPassword: 'NewPassw0rd!' } });
  assert.equal(wrong.status, 400);
  const ok = await env.api('POST', '/api/auth/reset-password', { body: { email, code, newPassword: 'NewPassw0rd!' } });
  assert.equal(ok.status, 200);
  const login = await env.api('POST', '/api/auth/login', { body: { email, password: 'NewPassw0rd!', role: 'teacher' } });
  assert.equal(login.status, 200);
  // 驗證碼用過即失效
  const reuse = await env.api('POST', '/api/auth/reset-password', { body: { email, code, newPassword: 'Another1234' } });
  assert.equal(reuse.status, 400);
});

test('FR-03 驗證碼錯誤 5 次即作廢，之後正確碼也不能用', async () => {
  const email = 'admin@test.com';
  await del('login_attempts', { email });
  mailOutbox.length = 0;
  await env.api('POST', '/api/auth/forgot-password', { body: { email } });
  const code = mailOutbox[0].text.match(/\d{6}/)[0];
  const bad = code === '123456' ? '654321' : '123456';
  for (let i = 0; i < config.passwordReset.maxAttempts; i++) {
    await env.api('POST', '/api/auth/reset-password', { body: { email, code: bad, newPassword: 'NewPassw0rd!' } });
  }
  const r = await env.api('POST', '/api/auth/reset-password', { body: { email, code, newPassword: 'NewPassw0rd!' } });
  assert.equal(r.status, 400);
});

test('FR-03 驗證碼逾時失效', async () => {
  const email = 'student2@test.com';
  await del('login_attempts', { email });
  mailOutbox.length = 0;
  await env.api('POST', '/api/auth/forgot-password', { body: { email } });
  const code = mailOutbox[0].text.match(/\d{6}/)[0];
  await set('users', { email }, { reset_expires_at: new Date(Date.now() - 1000) });
  const r = await env.api('POST', '/api/auth/reset-password', { body: { email, code, newPassword: 'NewPassw0rd!' } });
  assert.equal(r.status, 400);
});
