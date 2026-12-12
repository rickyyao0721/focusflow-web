import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { startTestEnv, SECRET } from './helpers.js';
import { config } from '../src/config.js';
import { outbox } from '../src/providers/line.provider.js';
import * as users from '../src/repositories/users.repo.js';
import { count, set, del } from './db.js';

let env, teacher, s1, s2, courseId, emptyCourseId, s1Id, s2Id;
before(async () => {
  env = await startTestEnv();
  config.line.channelSecret = 'test-secret';
  teacher = await env.loginAs('teacher@test.com', 'teacher');
  s1 = await env.loginAs('student1@test.com', 'student');
  s2 = await env.loginAs('student2@test.com', 'student');
  s1Id = String(env.seeded['student1@test.com'].id);
  s2Id = String(env.seeded['student2@test.com'].id);
  const mk = async (title) => (await env.api('POST', '/api/courses', { token: teacher, body: { title, status: 'published' } })).body.data.course.id;
  courseId = await mk('LINE 課程');
  emptyCourseId = await mk('沒有影片的課');
  for (const id of [courseId, emptyCourseId]) await env.api('POST', `/api/courses/${id}/enrollments`, { token: teacher, body: { email: 'student1@test.com' } });
  const vid = (await env.api('POST', `/api/courses/${courseId}/videos/youtube`, { token: teacher, body: { url: 'https://youtu.be/lllllllllll', title: '指標入門' } })).body.data.video.id;
  await env.api('POST', `/api/internal/videos/${vid}/start`, { headers: SECRET });
  await env.api('POST', `/api/internal/videos/${vid}/complete`, { headers: SECRET, body: { segments: [{ startSec: 65, endSec: 95, text: '指標是儲存記憶體位址的變數。' }] } });
});
after(async () => { config.line.channelSecret = ''; await env.stop(); });

const sign = (raw) => crypto.createHmac('sha256', config.line.channelSecret).update(raw).digest('base64');
let seq = 0;
async function webhook(events, { signature, raw } = {}) {
  const body = raw ?? JSON.stringify({ events });
  return env.api('POST', '/api/line/webhook', { body: JSON.parse(body), headers: { 'x-line-signature': signature ?? sign(body) } });
}
const msg = (userId, t) => ({ type: 'message', replyToken: `rt${++seq}`, source: { userId }, message: { type: 'text', text: t } });
const post = (userId, data) => ({ type: 'postback', replyToken: `rt${++seq}`, source: { userId }, postback: { data } });
const lastText = () => outbox.at(-1).messages.map((m) => m.text ?? m.altText).join('\n');
const say = async (userId, t) => { await webhook([msg(userId, t)]); return lastText(); };

test('NFR-02 Webhook 簽章：缺少 401、錯誤 401、未設定 Secret 500', async () => {
  const body = { events: [] };
  assert.equal((await env.api('POST', '/api/line/webhook', { body })).body.error.code, 'LINE_SIGNATURE_MISSING');
  const bad = await env.api('POST', '/api/line/webhook', { body, headers: { 'x-line-signature': 'AAAA' } });
  assert.equal(bad.status, 401);
  assert.equal(bad.body.error.code, 'LINE_SIGNATURE_INVALID');
  assert.equal((await webhook([])).status, 200);
  config.line.channelSecret = '';
  const none = await env.api('POST', '/api/line/webhook', { body, headers: { 'x-line-signature': 'x' } });
  config.line.channelSecret = 'test-secret';
  assert.equal(none.status, 500);
  assert.equal(none.body.error.code, 'LINE_NOT_CONFIGURED');
});

test('FR-17 綁定：取得一次性綁定碼（10 分鐘），綁定後作廢；無效/過期回覆錯誤；只有學生可取得', async () => {
  assert.equal((await env.api('POST', '/api/me/line/bind-token', { token: teacher, body: {} })).status, 403);
  assert.equal((await env.api('POST', '/api/me/line/bind-token', { body: {} })).status, 401);
  const t = (await env.api('POST', '/api/me/line/bind-token', { token: s1, body: {} })).body.data;
  assert.match(t.token, /^[A-Z0-9]{8}$/);
  assert.equal(t.ttlMinutes, 10);
  assert.ok(Math.abs(new Date(t.expiresAt) - Date.now() - 10 * 60_000) < 5000);
  assert.match(await say('Uaaa', '綁定 ZZZZZZZZ'), /無效或已過期/);
  assert.match(await say('Uaaa', `綁定 ${t.token}`), /綁定成功/);
  assert.equal((await users.findById(s1Id)).lineUserId, 'Uaaa');
  assert.match(await say('Ubbb', `綁定 ${t.token}`), /無效或已過期/, '綁定碼只能用一次');
  // 過期
  const t2 = (await env.api('POST', '/api/me/line/bind-token', { token: s1, body: {} })).body.data;
  await set('line_bind_tokens', { token: t2.token }, { expires_at: new Date(Date.now() - 1000) });
  assert.match(await say('Uaaa', `綁定 ${t2.token}`), /無效或已過期/);
  // 未綁定者提問
  assert.match(await say('Unobody', '什麼是指標'), /尚未綁定/);
});

test('FR-17 同一 LINE 帳號改綁其他帳號：原綁定改為新帳號；網頁可解除綁定', async () => {
  const t = (await env.api('POST', '/api/me/line/bind-token', { token: s2, body: {} })).body.data;
  assert.match(await say('Uaaa', `綁定 ${t.token}`), /綁定成功/);
  assert.equal((await users.findById(s2Id)).lineUserId, 'Uaaa');
  assert.equal((await users.findById(s1Id)).lineUserId ?? undefined, undefined, '原帳號已被解除');
  assert.equal((await env.api('GET', '/api/me', { token: s2 })).body.data.user.lineBound, true);
  assert.equal((await env.api('DELETE', '/api/me/line', { token: s2 })).status, 200);
  assert.equal((await env.api('GET', '/api/me', { token: s2 })).body.data.user.lineBound, false);
  const t1 = (await env.api('POST', '/api/me/line/bind-token', { token: s1, body: {} })).body.data;
  await say('Uaaa', `綁定 ${t1.token}`);
});

test('FR-17 切換課程：只列有效修課且已發布的課程（最多 4）；選課時才確認有影片；選定後提問附出處與時間點', async () => {
  assert.match(await say('Uaaa', '什麼是指標'), /切換課程/, '尚未選課要先切換（E6）');
  await webhook([msg('Uaaa', '切換課程')]);
  const menu = outbox.at(-1).messages[0];
  assert.equal(menu.type, 'template');
  assert.equal(menu.template.actions.length, 2);
  assert.ok(menu.template.actions.every((a) => a.data.startsWith('action=select_course&courseId=')));
  assert.equal((await users.findById(s1Id)).lineConversationState, 'awaiting_course_selection');
  assert.match(await say('Uaaa', '什麼是指標'), /先點選課程/, '選課途中提問（E6）');
  // 沒有影片的課程（E5）
  await webhook([post('Uaaa', `action=select_course&courseId=${emptyCourseId}`)]);
  assert.match(lastText(), /暫時無法提問/);
  assert.equal((await users.findById(s1Id)).activeCourseId, null);
  // 有影片 → 設為目前課程
  await webhook([post('Uaaa', `action=select_course&courseId=${courseId}`)]);
  assert.match(lastText(), /已切換到《LINE 課程》/);
  assert.equal(String((await users.findById(s1Id)).activeCourseId), courseId);
  const ans = await say('Uaaa', '什麼是指標？');
  assert.match(ans, /指標是儲存記憶體位址的變數/);
  assert.match(ans, /出處：《指標入門》 1:05–1:35/);
  assert.match(ans, /youtube\.com\/watch\?v=lllllllllll&t=65s/);
  assert.equal(await count('questions', { user_id: s1Id, source: 'line' }), 1);
  assert.equal((await users.getLineHistory(s1Id)).length, 2);
  // 對話脈絡保留最近 N 輪
  for (let i = 0; i < 5; i += 1) await say('Uaaa', '什麼是指標？');
  assert.ok((await users.getLineHistory(s1Id)).length <= config.qa.maxConversationTurns * 2);
});

test('FR-13 LINE 與網頁共用每日上限；超過字數與上限都有明確提示（E8）', async () => {
  await del('questions', {});
  assert.match(await say('Uaaa', '指'.repeat(config.qa.questionMaxLength + 1)), /不可超過/);
  for (let i = 0; i < config.qa.dailyLimit; i += 1) assert.match(await say('Uaaa', '什麼是指標？'), /指標/);
  assert.match(await say('Uaaa', '什麼是指標？'), /今日提問次數已達上限/);
  assert.equal((await env.api('GET', '/api/qa/usage', { token: s1 })).body.data.remaining, 0, '網頁看到同一份用量');
});

test('FR-07 撤銷修課後 LINE 課程範圍立即清除；課程下架時提問會清除範圍並提示（E7）', async () => {
  await del('questions', {});
  await env.api('DELETE', `/api/courses/${courseId}/enrollments/${s1Id}`, { token: teacher });
  const u = await users.findById(s1Id);
  assert.equal(u.activeCourseId, null);
  assert.equal((await users.getLineHistory(s1Id)).length, 0);
  assert.match(await say('Uaaa', '什麼是指標？'), /切換課程/);
  await env.api('POST', `/api/courses/${courseId}/enrollments`, { token: teacher, body: { email: 'student1@test.com' } });
  await webhook([post('Uaaa', `action=select_course&courseId=${courseId}`)]);
  await env.api('PATCH', `/api/courses/${courseId}`, { token: teacher, body: { status: 'archived' } });
  assert.match(await say('Uaaa', '什麼是指標？'), /已不在你的修課範圍/);
  assert.equal((await users.findById(s1Id)).activeCourseId, null);
  await webhook([post('Uaaa', `action=select_course&courseId=${courseId}`)]);
  assert.match(lastText(), /沒有這門課程的存取權限/, '點選已下架課程（E4）');
  await env.api('PATCH', `/api/courses/${courseId}`, { token: teacher, body: { status: 'published' } });
});

test('FR-17 課程頁 QR 綁定：綁定後直接選定該課程（同樣確認存取與影片）', async () => {
  await env.api('DELETE', '/api/me/line', { token: s1 });
  const deny = await env.api('POST', '/api/me/line/bind-token', { token: s2, body: { courseId } });
  assert.equal(deny.status, 403, '未修課的學生不能產生該課程的 QR');
  const t = (await env.api('POST', '/api/me/line/bind-token', { token: s1, body: { courseId } })).body.data;
  await webhook([msg('Ucccc', `綁定 ${t.token}`)]);
  assert.match(lastText(), /綁定成功[\s\S]*已切換到《LINE 課程》/);
  assert.equal(String((await users.findById(s1Id)).activeCourseId), courseId);
});

test('Webhook 單一事件失敗不影響其他事件', async () => {
  const bad = { type: 'message', replyToken: 'rtX', source: { userId: 'Uccc' }, message: { type: 'text', text: null } };
  const r = await webhook([bad, msg('Unobody2', 'hello'), { type: 'follow' }]);
  assert.equal(r.status, 200);
  assert.match(lastText(), /尚未綁定/);
});
