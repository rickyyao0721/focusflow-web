import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startTestEnv, SECRET, SEED_PASSWORD } from './helpers.js';
import { config } from '../src/config.js';
import * as users from '../src/repositories/users.repo.js';
import { count, set } from './db.js';
import { hashPassword } from '../src/services/auth.service.js';

let env, admin, teacher, s1, s2, adminId, teacherId, s1Id, courseId;
before(async () => {
  env = await startTestEnv();
  admin = await env.loginAs('admin@test.com', 'admin');
  teacher = await env.loginAs('teacher@test.com', 'teacher');
  s1 = await env.loginAs('student1@test.com', 'student');
  s2 = await env.loginAs('student2@test.com', 'student');
  adminId = String(env.seeded['admin@test.com'].id);
  teacherId = String(env.seeded['teacher@test.com'].id);
  s1Id = String(env.seeded['student1@test.com'].id);
  courseId = (await env.api('POST', '/api/courses', { token: teacher, body: { title: '儀表板課', status: 'published' } })).body.data.course.id;
  await env.api('POST', `/api/courses/${courseId}/enrollments`, { token: teacher, body: { email: 'student1@test.com' } });
  const vid = (await env.api('POST', `/api/courses/${courseId}/videos/youtube`, { token: teacher, body: { url: 'https://youtu.be/hhhhhhhhhhh', title: '儀表板影片' } })).body.data.video.id;
  await env.api('POST', `/api/internal/videos/${vid}/start`, { headers: SECRET });
  await env.api('POST', `/api/internal/videos/${vid}/complete`, { headers: SECRET, body: { segments: [{ startSec: 0, text: '雜湊表使用雜湊函式把鍵對應到位置。' }] } });
  const cv = (await env.api('POST', `/api/courses/${courseId}/conversations`, { token: s1, body: {} })).body.data.conversation.id;
  await env.api('POST', `/api/conversations/${cv}/messages`, { token: s1, body: { content: '什麼是雜湊表' } });
  await env.api('POST', `/api/videos/${vid}/watch`, { token: s1, body: { courseId, percent: 95 } });
});
after(async () => { await env.stop(); });

test('FR-19 管理員總覽：全站統計、近期事件、系統服務狀態；非管理員 403、未登入 401', async () => {
  const st = (await env.api('GET', '/api/admin/stats', { token: admin })).body.data;
  assert.equal(st.users.admin, 1);
  assert.equal(st.users.student, 2);
  assert.equal(st.courses.published, 1);
  assert.equal(st.videos.completed, 1);
  assert.equal(st.questions.answered, 1);
  assert.equal(st.events.ask, 1);
  assert.equal(st.events.watch, 1);
  assert.ok(st.questionsLast7Days.length >= 1);
  const ev = (await env.api('GET', '/api/admin/events?limit=10', { token: admin })).body.data.items;
  assert.ok(ev.some((e) => e.event === 'ask' && e.user.name && e.course.title === '儀表板課'));
  const sys = (await env.api('GET', '/api/admin/system-status', { token: admin })).body.data;
  assert.equal(sys.services.database.status, 'ready');
  assert.equal(sys.services.aiQa.status, 'mock', 'mock 服務不得標示為正常（NFR-12）');
  assert.equal(sys.overall, 'incomplete');
  assert.equal(sys.services.lineBot.status, 'unconfigured');
  assert.ok(!JSON.stringify(sys).includes(config.video.processingSecret), '不洩漏密鑰');
  for (const p of ['/api/admin/stats', '/api/admin/events', '/api/admin/system-status', '/api/admin/users', '/api/admin/videos', '/api/admin/feedback']) {
    assert.equal((await env.api('GET', p, { token: teacher })).status, 403, p);
    assert.equal((await env.api('GET', p, { token: s1 })).status, 403, p);
    assert.equal((await env.api('GET', p)).status, 401, p);
  }
});

test('FR-19 使用者維護：改姓名、角色、啟用狀態；停用後 token 立即失效；保護自己與最後一位管理員', async () => {
  const list = (await env.api('GET', '/api/admin/users?query=student', { token: admin })).body.data;
  assert.equal(list.items.length, 2);
  assert.ok(list.items.every((u) => u.passwordHash === undefined && u.lineUserId === undefined));
  assert.equal((await env.api('GET', '/api/admin/users?role=bogus', { token: admin })).status, 400);
  assert.equal((await env.api('GET', '/api/admin/users?role=teacher', { token: admin })).body.data.items.length, 1);
  const patch = (id, body) => env.api('PATCH', `/api/admin/users/${id}`, { token: admin, body });
  const s2Id = String(env.seeded['student2@test.com'].id);
  assert.equal((await patch(s2Id, { name: '林大華' })).body.data.user.name, '林大華');
  assert.equal((await patch(s2Id, { name: '  ' })).status, 400);
  assert.equal((await patch(s2Id, { role: 'god' })).status, 400);
  assert.equal((await patch(s2Id, { isActive: 'no' })).status, 400);
  assert.equal((await patch('bad-id', { name: 'x' })).status, 400);
  assert.equal((await patch('00000000-0000-7000-8000-000000000000', { name: 'x' })).status, 404);
  assert.equal((await patch(s2Id, { isActive: false })).status, 200);
  assert.equal((await env.api('GET', '/api/me', { token: s2 })).status, 403, '停用後 token 立即失效');
  assert.equal((await env.api('POST', '/api/auth/login', { body: { email: 'student2@test.com', password: SEED_PASSWORD, role: 'student' } })).status, 403);
  await patch(s2Id, { isActive: true });
  // 保護
  assert.equal((await patch(adminId, { isActive: false })).body.error.code, 'CANNOT_MODIFY_SELF');
  assert.equal((await patch(adminId, { role: 'student' })).body.error.code, 'CANNOT_MODIFY_SELF');
  const admin2 = await users.insert({ name: '第二管理員', email: 'admin2@test.com', role: 'admin', passwordHash: await hashPassword(SEED_PASSWORD) });
  assert.equal((await patch(String(admin2.id), { isActive: false })).status, 200, '可停用其他管理員');
  assert.equal((await env.api('GET', '/api/admin/stats', { token: await (async () => { await set('users', { id: admin2.id }, { is_active: true }); return env.loginAs('admin2@test.com', 'admin'); })() })).status, 200);
  // 擁有課程的教師不可降級
  const tc = await patch(teacherId, { role: 'student' });
  assert.equal(tc.status, 409);
  assert.equal(tc.body.error.code, 'TEACHER_HAS_COURSES');
  // 學生升為教師後可建立課程
  assert.equal((await patch(s2Id, { role: 'teacher' })).status, 200);
  const s2Teacher = await env.loginAs('student2@test.com', 'teacher');
  assert.equal((await env.api('POST', '/api/courses', { token: s2Teacher, body: { title: '新教師的課' } })).status, 201);
  await patch(s2Id, { role: 'student' }).then(async (r) => { assert.equal(r.body.error?.code, 'TEACHER_HAS_COURSES'); });
});

test('FR-19 管理員影片清單可依課程與狀態過濾', async () => {
  const all = (await env.api('GET', '/api/admin/videos', { token: admin })).body.data.items;
  assert.equal(all[0].courseTitle, '儀表板課');
  assert.equal((await env.api('GET', '/api/admin/videos?status=failed', { token: admin })).body.data.items.length, 0);
  assert.equal((await env.api('GET', `/api/admin/videos?courseId=${courseId}&status=completed`, { token: admin })).body.data.items.length, 1);
  assert.equal((await env.api('GET', '/api/admin/videos?status=bogus', { token: admin })).status, 400);
});

test('FR-19 三種角色的儀表板內容各自相符', async () => {
  const sd = (await env.api('GET', '/api/me/dashboard', { token: s1 })).body.data;
  assert.equal(sd.role, 'student');
  assert.equal(sd.courses[0].progress, 100);
  assert.equal(sd.summary.questionsAsked, 1);
  assert.equal(sd.summary.watchableVideos, 1);
  assert.equal(sd.summary.qaUsage.used, 1);
  assert.ok(sd.recentActivity.some((a) => a.event === 'ask'));
  const td = (await env.api('GET', '/api/me/dashboard', { token: teacher })).body.data;
  assert.equal(td.role, 'teacher');
  assert.equal(td.courses.find((c) => c.id === courseId).enrollmentCount, 1);
  assert.equal(td.videoProcessing.completed, 1);
  assert.equal(td.hotQuestions[0].question, '什麼是雜湊表');
  const ad = (await env.api('GET', '/api/me/dashboard', { token: admin })).body.data;
  assert.equal(ad.role, 'admin');
  assert.ok(ad.stats.users && ad.systemStatus.services);
  assert.equal((await env.api('GET', '/api/me/dashboard')).status, 401);
});

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 1)]);
function fbForm(fields, files = []) {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.append(k, v);
  for (const x of files) f.append('attachments', new Blob([x.data], { type: x.type ?? 'image/png' }), x.name ?? 'shot.png');
  return f;
}
const good = { category: 'ai_qa', severity: 'partial', description: '回答一直顯示資料不足', pageContext: '/app/courses' };

test('FR-23 問題回報：學生與教師可提交，驗證描述、分類、影響程度與截圖（最多 3 張、需為真正的圖片）', async () => {
  const send = (form, token = s1) => env.api('POST', '/api/feedback', { token, form });
  const ok1 = await send(fbForm(good, [{ data: PNG }, { data: PNG, name: 'b.png' }]));
  assert.equal(ok1.status, 201);
  assert.equal(ok1.body.data.feedback.status, 'open');
  assert.equal(ok1.body.data.feedback.role, 'student');
  assert.equal(ok1.body.data.feedback.attachments.length, 2);
  assert.equal((await send(fbForm(good), teacher)).status, 201);
  assert.equal((await send(fbForm(good), admin)).status, 403, '管理員不提交回報');
  assert.equal((await env.api('POST', '/api/feedback', { form: fbForm(good) })).status, 401);
  assert.equal((await send(fbForm({ ...good, description: '  ' }))).status, 400);
  assert.equal((await send(fbForm({ ...good, description: 'x'.repeat(2001) }))).status, 400);
  assert.equal((await send(fbForm({ ...good, category: 'nope' }))).status, 400);
  assert.equal((await send(fbForm({ ...good, severity: 'nope' }))).status, 400);
  const four = await send(fbForm(good, Array.from({ length: 4 }, () => ({ data: PNG }))));
  assert.equal(four.status, 400);
  const fake = await send(fbForm(good, [{ data: Buffer.from('not an image') }]));
  assert.equal(fake.status, 400);
  assert.equal(fake.body.error.code, 'INVALID_IMAGE_TYPE');
  assert.equal((await send(fbForm(good, [{ data: Buffer.from('GIF89a'), type: 'image/gif', name: 'a.gif' }]))).status, 400);
  const big = Buffer.concat([PNG, Buffer.alloc(config.feedback.maxAttachmentBytes + 10)]);
  assert.equal((await send(fbForm(good, [{ data: big }]))).status, 413);
  assert.equal(await count('feedback'), 2, '被拒絕的回報不得留下紀錄');
});

test('FR-23 管理員查看回報、讀取附件並更新處理狀態與備註；其他角色不可讀', async () => {
  const list = (await env.api('GET', '/api/admin/feedback', { token: admin })).body.data;
  assert.equal(list.items.length, 2);
  assert.equal(list.items[0].user.email.includes('@'), true);
  const withShots = list.items.find((f) => f.attachments.length === 2);
  const one = (await env.api('GET', `/api/admin/feedback/${withShots.id}`, { token: admin })).body.data.feedback;
  const att = await env.api('GET', `/api/admin/feedback/${withShots.id}/attachments/${one.attachments[0].id}`, { token: admin, raw: true });
  assert.equal(att.status, 200);
  assert.equal(att.headers.get('content-type'), 'image/png');
  assert.equal((await env.api('GET', `/api/admin/feedback/${withShots.id}/attachments/${one.attachments[0].id}`, { token: s1, raw: true })).status, 403, '提問者本人也不能經管理端點讀附件');
  assert.equal((await env.api('GET', `/api/admin/feedback/${withShots.id}/attachments/${'00000000-0000-7000-8000-000000000000'}`, { token: admin })).status, 404);
  const upd = await env.api('PATCH', `/api/admin/feedback/${withShots.id}`, { token: admin, body: { status: 'in_progress', adminNote: '已轉給開發' } });
  assert.equal(upd.body.data.feedback.status, 'in_progress');
  assert.equal(upd.body.data.feedback.adminNote, '已轉給開發');
  assert.equal((await env.api('PATCH', `/api/admin/feedback/${withShots.id}`, { token: admin, body: { status: 'bogus' } })).status, 400);
  assert.equal((await env.api('PATCH', `/api/admin/feedback/${withShots.id}`, { token: admin, body: { adminNote: 'x'.repeat(1001) } })).status, 400);
  assert.equal((await env.api('GET', '/api/admin/feedback?status=in_progress', { token: admin })).body.data.items.length, 1);
  assert.equal((await env.api('GET', '/api/admin/feedback?status=bogus', { token: admin })).status, 400);
  assert.equal((await env.api('GET', '/api/admin/feedback/zzz', { token: admin })).status, 400);
  assert.equal((await env.api('GET', `/api/admin/feedback/${'00000000-0000-7000-8000-000000000000'}`, { token: admin })).status, 404);
});
