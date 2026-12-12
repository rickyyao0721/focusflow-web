import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startTestEnv, SECRET } from './helpers.js';
import { config } from '../src/config.js';
import { providers } from '../src/providers/index.js';
import { count, row, del, set } from './db.js';

let env, teacher, s1, s2, s1Id, courseId, videoId;
before(async () => {
  env = await startTestEnv();
  teacher = await env.loginAs('teacher@test.com', 'teacher');
  s1 = await env.loginAs('student1@test.com', 'student');
  s2 = await env.loginAs('student2@test.com', 'student');
  s1Id = String(env.seeded['student1@test.com'].id);
  courseId = (await env.api('POST', '/api/courses', { token: teacher, body: { title: '程式設計', status: 'published' } })).body.data.course.id;
  await env.api('POST', `/api/courses/${courseId}/enrollments`, { token: teacher, body: { email: 'student1@test.com' } });
  videoId = (await env.api('POST', `/api/courses/${courseId}/videos/youtube`, { token: teacher, body: { url: 'https://youtu.be/qqqqqqqqqqq', title: '遞迴與排序' } })).body.data.video.id;
  const done = [
    { startSec: 0, endSec: 30, text: '遞迴是函式呼叫自己來解決問題，必須有結束條件。' },
    { startSec: 30, endSec: 60, text: '氣泡排序會重複比較相鄰元素並交換位置。' },
    { startSec: 60, endSec: 90, text: '二元搜尋樹的左子樹節點都比根節點小。' },
  ];
  await env.api('POST', `/api/internal/videos/${videoId}/start`, { headers: SECRET });
  await env.api('POST', `/api/internal/videos/${videoId}/complete`, { headers: SECRET, body: { durationSec: 90, segments: done } });
});
after(async () => { await env.stop(); });

const newConv = async (token = s1) => (await env.api('POST', `/api/courses/${courseId}/conversations`, { token, body: {} })).body.data.conversation.id;
const ask = (convId, content, token = s1) => env.api('POST', `/api/conversations/${convId}/messages`, { token, body: { content } });
const reset = async () => { await del('questions', {}); await del('faqs', {}); };

test('FR-13/14 問答：回覆含狀態與實際命中的來源片段（影片、文字、時間點），並記錄提問與使用事件', async () => {
  await reset();
  const c = await newConv();
  const r = await ask(c, '什麼是遞迴？');
  assert.equal(r.status, 201);
  const a = r.body.data.assistantMessage;
  assert.equal(a.status, 'completed');
  assert.equal(a.answerStatus, 'answered');
  assert.ok(a.content.includes('遞迴'));
  assert.equal(a.sources.length >= 1, true);
  assert.equal(a.sources[0].videoId, videoId);
  assert.equal(a.sources[0].videoTitle, '遞迴與排序');
  assert.equal(a.sources[0].startSec, 0);
  assert.ok(a.sources.every((s) => s.text && s.chunkId));
  assert.equal(r.body.data.usage.used, 1);
  assert.equal(await count('questions', { user_id: s1Id, status: 'answered' }), 1);
  assert.equal(await count('usage_logs', { user_id: s1Id, event: 'ask' }), 1);
  const get = await env.api('GET', `/api/conversations/${c}`, { token: s1 });
  assert.equal(get.body.data.messages.length, 2);
  assert.equal(get.body.data.conversation.title, '什麼是遞迴？');
});

test('FR-15 拒答：無相關片段回「資料不足以回答」、不虛構、不進 FAQ；課程尚無影片同樣拒答', async () => {
  await reset();
  const c = await newConv();
  const r = await ask(c, '量子力學的測不準原理是什麼');
  assert.equal(r.status, 201);
  assert.equal(r.body.data.assistantMessage.answerStatus, 'no_match');
  assert.match(r.body.data.assistantMessage.content, /資料不足以回答/);
  assert.deepEqual(r.body.data.assistantMessage.sources, []);
  assert.equal(await count('faqs'), 0);
  assert.equal(await count('questions', { status: 'no_match' }), 1);
  // 沒有任何可檢索片段的課程
  const empty = (await env.api('POST', '/api/courses', { token: teacher, body: { title: '空課', status: 'published' } })).body.data.course.id;
  await env.api('POST', `/api/courses/${empty}/enrollments`, { token: teacher, body: { email: 'student1@test.com' } });
  const ec = (await env.api('POST', `/api/courses/${empty}/conversations`, { token: s1, body: {} })).body.data.conversation.id;
  const er = await ask(ec, '什麼是遞迴？');
  assert.equal(er.body.data.assistantMessage.answerStatus, 'no_match');
});

test('FR-13 輸入檢查：空白、超過字數、非 UTF-8 皆 400 且不建立訊息、不扣次數', async () => {
  await reset();
  const c = await newConv();
  const before = await count('messages');
  assert.equal((await ask(c, '   ')).status, 400);
  const long = await ask(c, '遞'.repeat(config.qa.questionMaxLength + 1));
  assert.equal(long.status, 400);
  assert.equal(long.body.error.code, 'QUESTION_TOO_LONG');
  assert.equal((await ask(c, '壞掉�的字')).status, 400);
  assert.equal((await ask(c, '恰好'.padEnd(config.qa.questionMaxLength, '好'))).status, 201);
  assert.equal(await count('messages'), before + 2);
});

test('FR-13 每日提問上限（含快取命中）：超過回 429，不建立訊息；失敗的回答不扣次數', async () => {
  await reset();
  const c = await newConv();
  for (let i = 0; i < config.qa.dailyLimit; i += 1) assert.equal((await ask(i === 0 ? c : await newConv(), '什麼是遞迴？')).status, 201, `第 ${i + 1} 次`);
  assert.equal(await count('faqs'), 1);
  assert.equal(await count('questions', { from_cache: true }), config.qa.dailyLimit - 1, '快取命中也計入次數');
  const msgs = await count('messages');
  const over = await ask(c, '什麼是遞迴？');
  assert.equal(over.status, 429);
  assert.equal(over.body.error.code, 'QA_DAILY_LIMIT_EXCEEDED');
  assert.equal(await count('messages'), msgs);
  assert.equal((await env.api('GET', '/api/qa/usage', { token: s1 })).body.data.remaining, 0);
  // 另一個學生不受影響（次數是個人的）
  await env.api('POST', `/api/courses/${courseId}/enrollments`, { token: teacher, body: { email: 'student2@test.com' } });
  const c2 = await newConv(s2);
  assert.equal((await ask(c2, '什麼是遞迴？', s2)).status, 201);
  await env.api('DELETE', `/api/courses/${courseId}/enrollments/${env.seeded['student2@test.com'].id}`, { token: teacher });
});

test('FR-16 FAQ 快取：無歷史且相同問題直接回快取；追問不使用；手動清除後重新檢索', async () => {
  await reset();
  const c1 = await newConv();
  const first = await ask(c1, '什麼是遞迴？');
  assert.equal(first.body.data.assistantMessage.fromCache, false);
  assert.equal(await count('faqs'), 1);
  const c2 = await newConv();
  const second = await ask(c2, ' 什麼是遞迴？？ ');
  assert.equal(second.body.data.assistantMessage.fromCache, true, '正規化後相同即命中');
  assert.equal(second.body.data.assistantMessage.content, first.body.data.assistantMessage.content);
  assert.equal((await row('faqs')).hit_count, 1);
  // 同一對話的第二則（有歷史）→ 不使用快取
  const followUp = await ask(c1, '什麼是遞迴？');
  assert.equal(followUp.body.data.assistantMessage.fromCache, false);
  const list = await env.api('GET', `/api/courses/${courseId}/faqs`, { token: teacher });
  assert.equal(list.body.data.items.length, 1);
  assert.equal((await env.api('GET', `/api/courses/${courseId}/faqs`, { token: s1 })).status, 403);
  assert.equal((await env.api('DELETE', `/api/courses/${courseId}/faqs`, { token: s1 })).status, 403);
  assert.equal((await env.api('DELETE', `/api/courses/${courseId}/faqs`, { token: teacher })).body.data.cleared, 1);
  const c3 = await newConv();
  assert.equal((await ask(c3, '什麼是遞迴？')).body.data.assistantMessage.fromCache, false);
});

test('FR-13 多輪追問：沿用前一個問題補回主題進行檢索（standaloneQuestion）', async () => {
  await reset();
  const c = await newConv();
  await ask(c, '什麼是遞迴？');
  const r = await ask(c, '它需要什麼條件？');
  const a = r.body.data.assistantMessage;
  assert.equal(a.answerStatus, 'answered', '單看「它需要什麼條件」會查無資料，補回主題後才命中');
  assert.ok(a.sources.some((s) => s.text.includes('結束條件')));
});

test('FR-13 對話中換主題：上一題無關時，本題不被稀釋仍可回答；真正的追問才併入前文', async () => {
  await reset();
  const c = await newConv();
  assert.equal((await ask(c, '今天天氣如何')).body.data.assistantMessage.answerStatus, 'no_match');
  const r = await ask(c, '什麼是遞迴？');
  assert.equal(r.body.data.assistantMessage.answerStatus, 'answered', '換主題後本題單獨檢索');
  assert.ok(r.body.data.assistantMessage.sources.length >= 1);
  // 真正的追問（自己沒有內容）才借用前文
  const follow = await ask(c, '它呢');
  assert.equal(follow.body.data.assistantMessage.answerStatus, 'answered');
  // 自己有完整內容、但與課程無關的問題：不可借用上一題的答案
  const off = await ask(c, '今天午餐要吃什麼');
  assert.equal(off.body.data.assistantMessage.answerStatus, 'no_match');
  assert.deepEqual(off.body.data.assistantMessage.sources, []);
});

test('FR-15 供應商失敗：標記該則訊息 failed、不扣次數，可重試；重試成功才計入', async () => {
  await reset();
  const orig = providers.answer.answer;
  const c = await newConv();
  providers.answer.answer = async () => { throw new Error('down'); };
  const bad = await ask(c, '什麼是遞迴？');
  providers.answer.answer = orig;
  assert.equal(bad.status, 502);
  assert.equal(bad.body.error.code, 'ANSWER_PROVIDER_ERROR');
  assert.equal(bad.body.error.assistantMessage.status, 'failed');
  assert.equal((await env.api('GET', '/api/qa/usage', { token: s1 })).body.data.used, 0, '失敗不扣次數');
  assert.equal(await count('questions', { status: 'failed' }), 1);
  const failedId = bad.body.error.assistantMessage.id;
  assert.equal((await env.api('POST', `/api/conversations/${c}/messages/${bad.body.error.userMessage.id}/retry`, { token: s1 })).status, 409, '只有失敗的助理訊息可重試');
  const retry = await env.api('POST', `/api/conversations/${c}/messages/${failedId}/retry`, { token: s1 });
  assert.equal(retry.status, 200);
  assert.equal(retry.body.data.assistantMessage.status, 'completed');
  assert.equal(retry.body.data.assistantMessage.id, failedId, '原地更新同一則訊息');
  assert.equal((await env.api('GET', '/api/qa/usage', { token: s1 })).body.data.used, 1);
  assert.equal((await env.api('POST', `/api/conversations/${c}/messages/${failedId}/retry`, { token: s1 })).status, 409);
  // embedding 失敗同理
  const oe = providers.embedding.embed;
  providers.embedding.embed = async () => { throw new Error('down'); };
  const emb = await ask(c, '什麼是氣泡排序？');
  providers.embedding.embed = oe;
  assert.equal(emb.body.error.code, 'EMBEDDING_PROVIDER_ERROR');
});

test('FR-13 月用量配額：個人或全站超過回 429 QA_QUOTA_EXCEEDED；快取命中不消耗配額', async () => {
  await reset();
  const old = config.qa.monthlyUserQuota;
  const c = await newConv();
  assert.equal((await ask(c, '什麼是遞迴？')).status, 201);
  config.qa.monthlyUserQuota = 1;
  const cached = await ask(await newConv(), '什麼是遞迴？');
  assert.equal(cached.status, 201, '快取命中不呼叫 AI，不受配額影響');
  const blocked = await ask(await newConv(), '什麼是氣泡排序？');
  config.qa.monthlyUserQuota = old;
  assert.equal(blocked.status, 429);
  assert.equal(blocked.body.error.code, 'QA_QUOTA_EXCEEDED');
  assert.equal(blocked.body.error.assistantMessage.status, 'failed');
});

test('FR-07/NFR-01 提問當下重新驗證存取權：撤銷修課、課程下架立即生效；非本人對話 403', async () => {
  await reset();
  const c = await newConv();
  // 他人對話
  assert.equal((await ask(c, '什麼是遞迴？', s2)).status, 403);
  assert.equal((await env.api('GET', `/api/conversations/${c}`, { token: s2 })).status, 403);
  assert.equal((await env.api('GET', '/api/conversations/not-an-id', { token: s1 })).status, 404);
  assert.equal((await env.api('POST', `/api/courses/${courseId}/conversations`, { token: teacher, body: {} })).status, 403, '教師不可提問');
  assert.equal((await env.api('GET', '/api/qa/usage')).status, 401);
  await env.api('PATCH', `/api/courses/${courseId}`, { token: teacher, body: { status: 'archived' } });
  const down = await ask(c, '什麼是遞迴？');
  assert.equal(down.status, 403);
  assert.equal(down.body.error.code, 'COURSE_ACCESS_DENIED');
  await env.api('PATCH', `/api/courses/${courseId}`, { token: teacher, body: { status: 'published' } });
  assert.equal((await ask(c, '什麼是遞迴？')).status, 201);
  await env.api('DELETE', `/api/courses/${courseId}/enrollments/${s1Id}`, { token: teacher });
  assert.equal((await ask(c, '什麼是遞迴？')).status, 403);
  await env.api('POST', `/api/courses/${courseId}/enrollments`, { token: teacher, body: { email: 'student1@test.com' } });
});

test('FR-16 影片刪除/重新處理/掛載會清除 FAQ，且引用失效的快取不會被採用', async () => {
  await reset();
  await ask(await newConv(), '什麼是遞迴？');
  assert.equal(await count('faqs'), 1);
  // 引用的片段被移除 → 快取命中前重新確認，失效即改走正式檢索
  await del('video_segments', { video_id: videoId, start_sec: 0 });
  const r = await ask(await newConv(), '什麼是遞迴？');
  assert.equal(r.body.data.assistantMessage.fromCache, false);
  assert.notEqual(r.body.data.assistantMessage.answerStatus, 'answered', '遞迴片段已不存在，不可再從快取答出');
  // 重新處理完成會清除 FAQ
  await (await import('../src/repositories/faqs.repo.js')).insertIfAbsent({ courseId, question: 'q', normalized: 'q', answer: 'a', matches: [], questionEmbedding: [] });
  await set('videos', { id: videoId }, { processing_status: 'failed' });
  await env.api('POST', `/api/videos/${videoId}/retry`, { token: teacher });
  await env.api('POST', `/api/internal/videos/${videoId}/start`, { headers: SECRET });
  await env.api('POST', `/api/internal/videos/${videoId}/complete`, { headers: SECRET, body: { segments: [{ startSec: 0, text: '遞迴是函式呼叫自己來解決問題，必須有結束條件。' }] } });
  assert.equal(await count('faqs', { course_id: courseId }), 0);
});

test('課程刪除會一併清除 FAQ、對話與僅屬於該課的影片及片段', async () => {
  const c = (await env.api('POST', '/api/courses', { token: teacher, body: { title: '待刪課', status: 'published' } })).body.data.course.id;
  await env.api('POST', `/api/courses/${c}/enrollments`, { token: teacher, body: { email: 'student1@test.com' } });
  const v = (await env.api('POST', `/api/courses/${c}/videos/youtube`, { token: teacher, body: { url: 'https://youtu.be/zzzzzzzzzzz', title: '待刪影片' } })).body.data.video.id;
  await env.api('POST', `/api/internal/videos/${v}/start`, { headers: SECRET });
  await env.api('POST', `/api/internal/videos/${v}/complete`, { headers: SECRET, body: { segments: [{ startSec: 0, text: '待刪課的內容' }] } });
  const cv = (await env.api('POST', `/api/courses/${c}/conversations`, { token: s1, body: {} })).body.data.conversation.id;
  await env.api('POST', `/api/conversations/${cv}/messages`, { token: s1, body: { content: '待刪課的內容是什麼' } });
  assert.equal(await count('faqs', { course_id: c }), 1);
  assert.equal((await env.api('DELETE', `/api/courses/${c}`, { token: teacher })).status, 200);
  assert.equal(await count('faqs', { course_id: c }), 0);
  assert.equal(await count('videos', { id: v }), 0);
  assert.equal(await count('video_segments', { video_id: v }), 0);
  assert.equal(await count('messages', { conversation_id: cv }), 0);
});

test('FR-14 檢索穩健性：客套話與長問題、英文問法不被稀釋；完全無關才拒答；取最相關的多段（最多 15）', async () => {
  await reset();
  const cases = [
    ['請問可以幫我說明一下遞迴是做什麼用的嗎', 'answered'],
    ['What is 遞迴 and how does it work', 'answered'],
    ['遞迴', 'answered'],
    ['老師，我想知道遞迴到底是什麼意思呢？', 'answered'],
    ['今天午餐要吃什麼', 'no_match'],
    ['量子糾纏是什麼', 'no_match'],
    ['how do I cook pasta', 'no_match'],
  ];
  for (const [q, want] of cases) {
    await reset(); // 避免超過每日上限
    const r = await ask(await newConv(), q);
    assert.equal(r.body.data.assistantMessage.answerStatus, want, q);
  }
  assert.ok(config.qa.topK === 15);
});
