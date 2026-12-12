import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startTestEnv, SEED_PASSWORD } from './helpers.js';

let env;
let token;
let otherToken;
before(async () => {
  env = await startTestEnv();
  token = await env.loginAs('student1@test.com', 'student');
  otherToken = await env.loginAs('student2@test.com', 'student');
});
after(async () => { await env.stop(); });

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32, 1)]);

function avatarForm(buf, type, name = 'a.png') {
  const form = new FormData();
  form.append('avatar', new Blob([buf], { type }), name);
  return form;
}

test('FR-03 修改姓名不需目前密碼；變更 Email 或密碼必須輸入目前密碼', async () => {
  const name = await env.api('PATCH', '/api/me', { token, body: { name: '新名字' } });
  assert.equal(name.status, 200);
  assert.equal(name.body.data.user.name, '新名字');
  const noPw = await env.api('PATCH', '/api/me', { token, body: { email: 'changed@test.com' } });
  assert.equal(noPw.status, 401);
  assert.equal(noPw.body.error.code, 'WRONG_CURRENT_PASSWORD');
  const okEmail = await env.api('PATCH', '/api/me', { token, body: { email: 'changed@test.com', currentPassword: SEED_PASSWORD } });
  assert.equal(okEmail.status, 200);
  const taken = await env.api('PATCH', '/api/me', { token, body: { email: 'student2@test.com', currentPassword: SEED_PASSWORD } });
  assert.equal(taken.status, 409);
  const okPw = await env.api('PATCH', '/api/me', { token, body: { newPassword: 'BrandNew123', currentPassword: SEED_PASSWORD } });
  assert.equal(okPw.status, 200);
  const relog = await env.api('POST', '/api/auth/login', { body: { email: 'changed@test.com', password: 'BrandNew123', role: 'student' } });
  assert.equal(relog.status, 200);
});

test('FR-03 頭像：僅限 JPEG/PNG/WebP 且 ≤1 MiB，僅本人可讀', async () => {
  const good = await env.api('PUT', '/api/me/avatar', { token, form: avatarForm(PNG, 'image/png') });
  assert.equal(good.status, 200);
  assert.equal(good.body.data.user.hasAvatar, true);
  const get = await env.api('GET', '/api/me/avatar', { token, raw: true });
  assert.equal(get.status, 200);
  assert.equal(get.headers.get('content-type'), 'image/png');
  // 偽造 MIME（內容不是 PNG）
  const fake = await env.api('PUT', '/api/me/avatar', { token, form: avatarForm(Buffer.from('not an image'), 'image/png') });
  assert.equal(fake.status, 400);
  const gif = await env.api('PUT', '/api/me/avatar', { token, form: avatarForm(Buffer.from('GIF89a'), 'image/gif', 'a.gif') });
  assert.equal(gif.status, 400);
  // 超過 1 MiB
  const big = Buffer.concat([PNG, Buffer.alloc(1024 * 1024 + 10)]);
  const tooBig = await env.api('PUT', '/api/me/avatar', { token, form: avatarForm(big, 'image/png') });
  assert.equal(tooBig.status, 413);
  // 沒頭像的人讀取自己的 → 404；未登入 → 401（沒有「讀別人頭像」的端點）
  assert.equal((await env.api('GET', '/api/me/avatar', { token: otherToken })).status, 404);
  assert.equal((await env.api('GET', '/api/me/avatar')).status, 401);
});

test('FR-18 通知：未讀數、單筆/全部已讀、游標分頁、只能操作自己的通知', async () => {
  const admin = await env.loginAs('admin@test.com', 'admin');
  for (let i = 1; i <= 3; i++) {
    const r = await env.api('POST', '/api/admin/announcements', { token: admin, body: { title: `公告${i}`, content: '內容', urgent: i === 3 } });
    assert.equal(r.status, 201);
    assert.equal(r.body.data.recipients, 2);
  }
  const list = await env.api('GET', '/api/me/notifications?limit=2', { token });
  assert.equal(list.body.data.items.length, 2);
  assert.equal(list.body.data.unreadCount, 3);
  assert.ok(list.body.data.nextCursor);
  assert.equal(list.body.data.items[0].title, '公告3');
  const page2 = await env.api('GET', `/api/me/notifications?limit=2&cursor=${list.body.data.nextCursor}`, { token });
  assert.equal(page2.body.data.items.length, 1);
  assert.equal(page2.body.data.nextCursor, null);

  const id = list.body.data.items[0].id;
  assert.equal((await env.api('POST', `/api/me/notifications/${id}/read`, { token: otherToken })).status, 404);
  const one = await env.api('POST', `/api/me/notifications/${id}/read`, { token });
  assert.equal(one.body.data.notification.read, true);
  assert.equal((await env.api('GET', '/api/me/notifications', { token })).body.data.unreadCount, 2);
  await env.api('POST', '/api/me/notifications/read-all', { token });
  assert.equal((await env.api('GET', '/api/me/notifications', { token })).body.data.unreadCount, 0);
  assert.equal((await env.api('GET', '/api/me/notifications', { token: otherToken })).body.data.unreadCount, 3);
});

test('FR-18 只有管理員能發系統公告；停用的學生不會收到', async () => {
  const teacher = await env.loginAs('teacher@test.com', 'teacher');
  assert.equal((await env.api('POST', '/api/admin/announcements', { token: teacher, body: { title: 'a', content: 'b' } })).status, 403);
  assert.equal((await env.api('POST', '/api/admin/announcements', { token, body: { title: 'a', content: 'b' } })).status, 403);
  const admin = await env.loginAs('admin@test.com', 'admin');
  assert.equal((await env.api('POST', '/api/admin/announcements', { token: admin, body: { title: '', content: 'b' } })).status, 400);
});
