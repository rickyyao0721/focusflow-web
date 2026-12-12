import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startTestEnv, SEED_PASSWORD } from './helpers.js';
import * as users from '../src/repositories/users.repo.js';
import * as enrollments from '../src/repositories/enrollments.repo.js';
import { count, set } from './db.js';
import { hashPassword } from '../src/services/auth.service.js';

let env, admin, teacher, s1, s2, teacher2;
let s1Id, s2Id, teacherId;
before(async () => {
  env = await startTestEnv();
  await users.insert({ name: '李老師', email: 'teacher2@test.com', role: 'teacher', passwordHash: await hashPassword(SEED_PASSWORD) });
  admin = await env.loginAs('admin@test.com', 'admin');
  teacher = await env.loginAs('teacher@test.com', 'teacher');
  teacher2 = await env.loginAs('teacher2@test.com', 'teacher');
  s1 = await env.loginAs('student1@test.com', 'student');
  s2 = await env.loginAs('student2@test.com', 'student');
  s1Id = String(env.seeded['student1@test.com'].id);
  s2Id = String(env.seeded['student2@test.com'].id);
  teacherId = String(env.seeded['teacher@test.com'].id);
});
after(async () => { await env.stop(); });

const mk = async (token, body = { title: '資料結構' }) => (await env.api('POST', '/api/courses', { token, body })).body.data.course;

test('FR-05 教師建立課程預設為 draft，並可修改名稱、說明、狀態', async () => {
  const r = await env.api('POST', '/api/courses', { token: teacher, body: { title: '  演算法  ', description: '入門' } });
  assert.equal(r.status, 201);
  const c = r.body.data.course;
  assert.equal(c.title, '演算法');
  assert.equal(c.status, 'draft');
  assert.equal(c.teacherId, teacherId);
  const up = await env.api('PATCH', `/api/courses/${c.id}`, { token: teacher, body: { title: '演算法 II', status: 'published' } });
  assert.equal(up.status, 200);
  assert.equal(up.body.data.course.status, 'published');
  assert.equal((await env.api('PATCH', `/api/courses/${c.id}`, { token: teacher, body: { status: 'bogus' } })).status, 400);
  assert.equal((await env.api('POST', '/api/courses', { token: teacher, body: { title: '   ' } })).status, 400);
});

test('FR-05 學生不能建立課程；非擁有者教師不能改或刪；管理員可跨課程管理', async () => {
  assert.equal((await env.api('POST', '/api/courses', { token: s1, body: { title: 'x' } })).status, 403);
  const c = await mk(teacher);
  assert.equal((await env.api('PATCH', `/api/courses/${c.id}`, { token: teacher2, body: { title: 'hack' } })).status, 403);
  assert.equal((await env.api('DELETE', `/api/courses/${c.id}`, { token: teacher2 })).status, 403);
  assert.equal((await env.api('GET', `/api/courses/${c.id}/enrollments`, { token: teacher2 })).status, 403);
  const adm = await env.api('PATCH', `/api/courses/${c.id}`, { token: admin, body: { title: '管理員改名' } });
  assert.equal(adm.status, 200);
  assert.equal(adm.body.data.course.teacherId, teacherId, '管理員操作不取代課程擁有者');
  assert.equal((await env.api('GET', '/api/courses/not-an-id', { token: teacher })).status, 404);
});

test('FR-05 管理員建立課程須指定啟用中的教師；只有管理員可換教師', async () => {
  assert.equal((await env.api('POST', '/api/courses', { token: admin, body: { title: 'A' } })).status, 400);
  assert.equal((await env.api('POST', '/api/courses', { token: admin, body: { title: 'A', teacherId: s1Id } })).status, 400);
  const c = (await env.api('POST', '/api/courses', { token: admin, body: { title: 'A', teacherId: teacherId } })).body.data.course;
  assert.equal(c.teacher.name, '王老師');
  const t = await env.api('GET', '/api/admin/teachers', { token: admin });
  assert.equal(t.status, 200);
  assert.ok(t.body.data.items.length >= 2);
  assert.equal((await env.api('GET', '/api/admin/teachers', { token: teacher })).status, 403);
  assert.equal((await env.api('PATCH', `/api/courses/${c.id}`, { token: teacher, body: { teacherId: String(env.seeded['teacher@test.com'].id) } })).status, 400);
});

test('FR-07 學生只看得到「有效修課且已發布」的課程；draft、封存、撤銷後都存取不到', async () => {
  const c = await mk(teacher, { title: '存取測試' });
  const path = `/api/courses/${c.id}`;
  assert.equal((await env.api('POST', `${path}/enrollments`, { token: teacher, body: { email: 'student1@test.com' } })).status, 201);
  // draft：已有名單但看不到
  assert.equal((await env.api('GET', path, { token: s1 })).status, 403);
  assert.ok(!(await env.api('GET', '/api/courses', { token: s1 })).body.data.items.some((x) => x.id === c.id));
  await env.api('PATCH', path, { token: teacher, body: { status: 'published' } });
  assert.equal((await env.api('GET', path, { token: s1 })).status, 200);
  assert.ok((await env.api('GET', '/api/courses', { token: s1 })).body.data.items.some((x) => x.id === c.id));
  // 未修課的學生
  assert.equal((await env.api('GET', path, { token: s2 })).status, 403);
  // 封存
  await env.api('PATCH', path, { token: teacher, body: { status: 'archived' } });
  assert.equal((await env.api('GET', path, { token: s1 })).status, 403);
  await env.api('PATCH', path, { token: teacher, body: { status: 'published' } });
  // 撤銷
  assert.equal((await env.api('DELETE', `${path}/enrollments/${s1Id}`, { token: teacher })).status, 200);
  assert.equal((await env.api('GET', path, { token: s1 })).status, 403);
  // 學生看不到修課名單
  assert.equal((await env.api('GET', `${path}/enrollments`, { token: s1 })).status, 403);
  assert.equal((await env.api('GET', path)).status, 401);
});

test('FR-06 單筆指派：重複指派不產生重複紀錄、撤銷後可恢復並保留進度；查無學生回 404', async () => {
  const c = await mk(teacher);
  const base = `/api/courses/${c.id}/enrollments`;
  assert.equal((await env.api('POST', base, { token: teacher, body: { email: 'nobody@x.com' } })).status, 404);
  assert.equal((await env.api('POST', base, { token: teacher, body: { email: 'teacher@test.com' } })).status, 404, '非學生帳號');
  assert.equal((await env.api('POST', base, { token: teacher, body: { email: 'bad-email' } })).status, 400);
  await env.api('POST', base, { token: teacher, body: { email: ' Student1@FocusFlow.test ' } });
  await env.api('POST', base, { token: teacher, body: { email: 'student1@test.com' } });
  assert.equal(await count('enrollments', { course_id: c.id }), 1);
  await set('enrollments', { course_id: c.id }, { progress: 60 });
  await env.api('DELETE', `${base}/${s1Id}`, { token: teacher });
  const list = (await env.api('GET', base, { token: teacher })).body.data;
  assert.equal(list.items[0].status, 'revoked');
  assert.equal(list.activeCount, 0);
  assert.ok(list.items[0].revokedAt);
  await env.api('POST', base, { token: teacher, body: { email: 'student1@test.com' } });
  const again = (await enrollments.listByCourse(c.id))[0];
  assert.equal(again.status, 'active');
  assert.equal(again.revokedAt, null);
  assert.equal(again.progress, 60, '恢復修課保留原進度');
});

test('FR-06 撤銷：沒有有效資格回 404；撤銷保留紀錄並清除該生 LINE 課程範圍', async () => {
  const c = await mk(teacher);
  const base = `/api/courses/${c.id}/enrollments`;
  assert.equal((await env.api('DELETE', `${base}/${s2Id}`, { token: teacher })).status, 404);
  assert.equal((await env.api('DELETE', `${base}/zzz`, { token: teacher })).status, 404);
  await env.api('POST', base, { token: teacher, body: { email: 'student2@test.com' } });
  await users.patch(s2Id, { activeCourseId: c.id, lineConversationState: 'chatting' });
  await users.setLineHistory(s2Id, [{ role: 'user', content: 'hi' }]);
  assert.equal((await env.api('DELETE', `${base}/${s2Id}`, { token: teacher })).status, 200);
  const u = await users.findById(s2Id);
  assert.equal(u.activeCourseId, null);
  assert.equal(u.lineConversationState, 'idle');
  assert.equal((await users.getLineHistory(s2Id)).length, 0);
  const e = await enrollments.find(s2Id, c.id);
  assert.equal(e.status, 'revoked');
  assert.ok(e.revokedBy);
  // 第二次撤銷 → 404
  assert.equal((await env.api('DELETE', `${base}/${s2Id}`, { token: teacher })).status, 404);
});

test('FR-06 名單匯入：新帳號以學號為初始密碼、既有帳號不被改動、逐列列出略過原因', async () => {
  const c = await mk(teacher);
  const url = `/api/courses/${c.id}/enrollments/import`;
  await set('users', { email: 'student2@test.com' }, { is_active: false });
  const rows = [
    { name: '新生甲', email: 'new1@school.edu', studentNo: '11246001' },
    { name: '陳小明', email: 'student1@test.com', studentNo: '99999999' },
    { name: '', email: 'x@school.edu', studentNo: '11246002' },
    { name: '壞信箱', email: 'nope', studentNo: '11246003' },
    { name: '學號短', email: 'short@school.edu', studentNo: '123' },
    { name: '重複', email: 'NEW1@school.edu', studentNo: '11246004' },
    { name: '老師', email: 'teacher@test.com', studentNo: '11246005' },
    { name: '停用生', email: 'student2@test.com', studentNo: '11246006' },
  ];
  const r = await env.api('POST', url, { token: teacher, body: { rows } });
  assert.equal(r.status, 200);
  const d = r.body.data;
  assert.deepEqual(d.created.map((x) => x.email), ['new1@school.edu']);
  assert.deepEqual(d.enrolled.map((x) => x.email).sort(), ['new1@school.edu', 'student1@test.com']);
  assert.deepEqual(d.skipped.map((x) => x.row), [3, 4, 5, 6, 7, 8]);
  assert.ok(d.skipped.every((x) => x.reason));
  // 新帳號可用學號登入；既有帳號密碼不變
  assert.equal((await env.api('POST', '/api/auth/login', { body: { email: 'new1@school.edu', password: '11246001', role: 'student' } })).status, 200);
  assert.equal((await env.api('POST', '/api/auth/login', { body: { email: 'student1@test.com', password: '99999999', role: 'student' } })).status, 401);
  // 重複匯入冪等
  const again = await env.api('POST', url, { token: teacher, body: { rows: rows.slice(0, 2) } });
  assert.equal(again.body.data.created.length, 0);
  assert.equal(await count('enrollments', { course_id: c.id }), 2);
  await set('users', { email: 'student2@test.com' }, { is_active: true });
});

test('FR-06 名單匯入：非陣列、空陣列、超過 200 筆整份拒絕；恰好 200 筆可處理', async () => {
  const c = await mk(teacher);
  const url = `/api/courses/${c.id}/enrollments/import`;
  for (const rows of [undefined, 'abc', {}, []]) {
    assert.equal((await env.api('POST', url, { token: teacher, body: { rows } })).status, 400);
  }
  const mkRows = (n) => Array.from({ length: n }, (_, i) => ({ name: `生${i}`, email: `bulk${i}@school.edu`, studentNo: String(20000000 + i) }));
  const tooMany = await env.api('POST', url, { token: teacher, body: { rows: mkRows(201) } });
  assert.equal(tooMany.status, 400);
  assert.equal(tooMany.body.error.code, 'VALIDATION_ERROR');
  assert.equal(await count('enrollments', { course_id: c.id }), 0, '整份被拒時不得有任何異動');
  const exact = await env.api('POST', url, { token: teacher, body: { rows: mkRows(200) } });
  assert.equal(exact.status, 200);
  assert.equal(exact.body.data.enrolled.length, 200);
  // 學生與非擁有者不能匯入
  assert.equal((await env.api('POST', url, { token: s1, body: { rows: mkRows(1) } })).status, 403);
  assert.equal((await env.api('POST', url, { token: teacher2, body: { rows: mkRows(1) } })).status, 403);
});

test('FR-05 刪除課程會一併刪除修課紀錄並清除 LINE 目前課程', async () => {
  const c = await mk(teacher);
  await env.api('POST', `/api/courses/${c.id}/enrollments`, { token: teacher, body: { email: 'student1@test.com' } });
  await users.patch(s1Id, { activeCourseId: c.id });
  const del = await env.api('DELETE', `/api/courses/${c.id}`, { token: teacher });
  assert.equal(del.status, 200);
  assert.equal(await count('enrollments', { course_id: c.id }), 0);
  assert.equal((await users.findById(s1Id)).activeCourseId, null);
  assert.equal((await env.api('GET', `/api/courses/${c.id}`, { token: teacher })).status, 404);
});

test('FR-05 課程列表：教師只看自己的、管理員看全部並附授課教師與有效修課人數', async () => {
  const mine = await mk(teacher, { title: '老師的課' });
  const other = await mk(teacher2, { title: '李老師的課' });
  await env.api('POST', `/api/courses/${mine.id}/enrollments`, { token: teacher, body: { email: 'student1@test.com' } });
  const t1 = (await env.api('GET', '/api/courses', { token: teacher })).body.data.items;
  assert.ok(t1.some((x) => x.id === mine.id) && !t1.some((x) => x.id === other.id));
  assert.equal(t1.find((x) => x.id === mine.id).enrollmentCount, 1);
  const all = (await env.api('GET', '/api/courses', { token: admin })).body.data.items;
  assert.ok(all.some((x) => x.id === mine.id) && all.some((x) => x.id === other.id));
  assert.equal(all.find((x) => x.id === other.id).teacher.name, '李老師');
});
