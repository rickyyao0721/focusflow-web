import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startTestEnv } from './helpers.js';

let env, teacher, admin;
before(async () => { env = await startTestEnv(); teacher = await env.loginAs('teacher@test.com', 'teacher'); admin = await env.loginAs('admin@test.com', 'admin'); });
after(async () => { await env.stop(); });

test('註冊可填學校與科系（選填、去除空白、過長 400）；登入與 /me 回傳', async () => {
  const ok = await env.api('POST', '/api/auth/register', { body: { name: '王小明', email: 'sch1@test.com', password: 'Passw0rd!x', school: ' 國立臺灣大學 ', department: '資訊工程學系' } });
  assert.equal(ok.status, 201);
  assert.equal(ok.body.data.user.school, '國立臺灣大學');
  assert.equal(ok.body.data.user.department, '資訊工程學系');
  const none = await env.api('POST', '/api/auth/register', { body: { name: '李小華', email: 'sch2@test.com', password: 'Passw0rd!x' } });
  assert.equal(none.body.data.user.school, null);
  const long = await env.api('POST', '/api/auth/register', { body: { name: 'x', email: 'sch3@test.com', password: 'Passw0rd!x', school: 'a'.repeat(101) } });
  assert.equal(long.status, 400);
  const me = await env.api('GET', '/api/me', { token: ok.body.data.token });
  assert.equal(me.body.data.user.department, '資訊工程學系');
});

test('個人資料可修改學校與科系，空字串清除；不需目前密碼', async () => {
  const t = (await env.api('POST', '/api/auth/register', { body: { name: '陳同學', email: 'sch4@test.com', password: 'Passw0rd!x' } })).body.data.token;
  const up = await env.api('PATCH', '/api/me', { token: t, body: { school: '成功大學', department: '電機系' } });
  assert.equal(up.status, 200);
  assert.equal(up.body.data.user.school, '成功大學');
  const clear = await env.api('PATCH', '/api/me', { token: t, body: { department: '' } });
  assert.equal(clear.body.data.user.department, null);
  assert.equal(clear.body.data.user.school, '成功大學');
});

test('名單匯入帶學校與科系：新帳號寫入；課程名單與後台使用者列表可看到並可搜尋', async () => {
  const c = (await env.api('POST', '/api/courses', { token: teacher, body: { title: '學校測試課', status: 'published' } })).body.data.course;
  const imp = await env.api('POST', `/api/courses/${c.id}/enrollments/import`, { token: teacher, body: { rows: [
    { name: '甲', email: 'imp1@school.edu', studentNo: '11246001', school: '政治大學', department: '資管系' },
    { name: '乙', email: 'imp2@school.edu', studentNo: '11246002' },
    { name: '丙', email: 'imp3@school.edu', studentNo: '11246003', school: 'x'.repeat(101) },
  ] } });
  assert.equal(imp.status, 200);
  assert.equal(imp.body.data.created.length, 2);
  assert.equal(imp.body.data.skipped.length, 1);
  const list = (await env.api('GET', `/api/courses/${c.id}/enrollments`, { token: teacher })).body.data.items;
  const a = list.find((i) => i.email === 'imp1@school.edu');
  assert.equal(a.school, '政治大學');
  assert.equal(a.department, '資管系');
  assert.equal(list.find((i) => i.email === 'imp2@school.edu').school, null);
  const found = (await env.api('GET', '/api/admin/users?query=' + encodeURIComponent('政治'), { token: admin })).body.data.items;
  assert.deepEqual(found.map((u) => u.email), ['imp1@school.edu']);
});

test('後台可修改使用者的學校與科系', async () => {
  const u = (await env.api('GET', '/api/admin/users?query=sch2', { token: admin })).body.data.items[0];
  const r = await env.api('PATCH', `/api/admin/users/${u.id}`, { token: admin, body: { school: '清華大學', department: '資工系' } });
  assert.equal(r.status, 200);
  assert.equal(r.body.data.user.school, '清華大學');
});
