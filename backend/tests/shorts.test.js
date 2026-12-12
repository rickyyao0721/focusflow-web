import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startTestEnv, SECRET, fakeMp4 } from './helpers.js';
import { config } from '../src/config.js';
import { providers } from '../src/providers/index.js';
import * as scripts from '../src/repositories/shortScripts.repo.js';
import * as assets from '../src/repositories/shortAssets.repo.js';
import * as usersRepo from '../src/repositories/users.repo.js';
import { count, row, set } from './db.js';

// 直接建立一筆已上架的成品（繞過上傳流程，測試牆與封存用）。
async function mkPublished(courseId, scriptId, { title, youtubeVideoId, publishedAt = new Date() }) {
  const a = await assets.create({
    courseId, sourceScriptId: scriptId, sourceVersion: 1, filePath: null, fileSize: null, fileHash: null, title,
    disclosure: { aiGenerated: true, consent: true, confirmedBy: teacherId, confirmedAt: new Date() }, uploadedBy: teacherId,
  });
  await set('short_assets', { id: a.id }, { status: 'published', review_status: 'approved', youtube_availability: 'available', youtube_video_id: youtubeVideoId, published_at: publishedAt });
  return a;
}
import { hashPassword } from '../src/services/auth.service.js';

let env, admin, teacher, other, s1, s2, courseId, teacherId, s1Id;
before(async () => {
  env = await startTestEnv();
  admin = await env.loginAs('admin@test.com', 'admin');
  teacher = await env.loginAs('teacher@test.com', 'teacher');
  s1 = await env.loginAs('student1@test.com', 'student');
  s2 = await env.loginAs('student2@test.com', 'student');
  s1Id = String(env.seeded['student1@test.com'].id);
  teacherId = String(env.seeded['teacher@test.com'].id);
  await usersRepo.insert({ name: '李老師', email: 'teacher2@test.com', role: 'teacher', passwordHash: await hashPassword('12345678') });
  other = await env.loginAs('teacher2@test.com', 'teacher');
  courseId = (await env.api('POST', '/api/courses', { token: teacher, body: { title: '短影音課', status: 'published' } })).body.data.course.id;
  for (const e of ['student1@test.com', 'student2@test.com']) await env.api('POST', `/api/courses/${courseId}/enrollments`, { token: teacher, body: { email: e } });
  const vid = (await env.api('POST', `/api/courses/${courseId}/videos/youtube`, { token: teacher, body: { url: 'https://youtu.be/sssssssssss', title: '資料結構' } })).body.data.video.id;
  await env.api('POST', `/api/internal/videos/${vid}/start`, { headers: SECRET });
  await env.api('POST', `/api/internal/videos/${vid}/complete`, { headers: SECRET, body: { segments: [
    { startSec: 0, endSec: 30, text: '遞迴是函式呼叫自己，每次問題都會縮小。' },
    { startSec: 30, endSec: 60, text: '遞迴一定要有結束條件，否則會無限呼叫。' },
    { startSec: 60, endSec: 90, text: '堆疊是後進先出的資料結構。' },
    { startSec: 90, endSec: 120, text: '佇列是先進先出的資料結構，只有一個片段提到佇列。' },
  ] } });
});
after(async () => { await env.stop(); });

async function askTwice(question) {
  for (const token of [s1, s2]) {
    const cv = (await env.api('POST', `/api/courses/${courseId}/conversations`, { token, body: {} })).body.data.conversation.id;
    assert.equal((await env.api('POST', `/api/conversations/${cv}/messages`, { token, body: { content: question } })).status, 201);
  }
}
const post = (path, token, body) => env.api('POST', path, { token, body });
function assetForm(extra = {}, data = fakeMp4('short'), name = 'short.mp4') {
  const f = new FormData();
  f.append('file', new Blob([data], { type: 'video/mp4' }), name);
  for (const [k, v] of Object.entries({ title: '遞迴 60 秒', aiDisclosure: 'true', consent: 'true', ...extra })) if (v !== null) f.append(k, v);
  return f;
}
const upload = (scriptId, token, form) => env.api('POST', `/api/short-scripts/${scriptId}/assets`, { token, form: form ?? assetForm() });
let script;

test('E1 功能未啟用：所有腳本/成品路由回 404；學生短影音牆不受影響', async () => {
  config.features.shortScript = false;
  try {
    for (const p of [`/api/courses/${courseId}/short-scripts`, `/api/courses/${courseId}/short-scripts/candidates`, `/api/courses/${courseId}/short-assets`]) {
      assert.equal((await env.api('GET', p, { token: teacher })).status, 404, p);
    }
    assert.equal((await post(`/api/courses/${courseId}/short-scripts`, teacher, {})).status, 404);
    assert.equal((await env.api('GET', '/api/shorts', { token: s1 })).status, 200);
  } finally { config.features.shortScript = true; }
});

test('FR-21 候選主題：由課程提問彙整、需達最低提問次數；沒有候選回 422 SHORT_SCRIPT_NO_CANDIDATE；僅課程管理者', async () => {
  const path = `/api/courses/${courseId}/short-scripts`;
  assert.deepEqual((await env.api('GET', `${path}/candidates`, { token: teacher })).body.data.items, []);
  const none = await post(path, teacher, {});
  assert.equal(none.status, 422);
  assert.equal(none.body.error.code, 'SHORT_SCRIPT_NO_CANDIDATE');
  await askTwice('什麼是遞迴？');
  const c = (await env.api('GET', `${path}/candidates`, { token: teacher })).body.data.items;
  assert.equal(c.length, 1);
  assert.deepEqual([c[0].askCount, c[0].studentCount], [2, 2]);
  assert.equal((await env.api('GET', `${path}/candidates`, { token: other })).status, 403);
  assert.equal((await env.api('GET', `${path}/candidates`, { token: s1 })).status, 403);
  assert.equal((await post(path, teacher, { topicKey: '不存在的主題' })).body.error.code, 'SHORT_SCRIPT_NO_CANDIDATE');
});

test('FR-21 建立腳本：凍結證據（需足夠片段）；證據不足回 422 SHORT_SCRIPT_EVIDENCE_EMPTY；同主題不會再成為候選', async () => {
  await askTwice('什麼是佇列？');
  const weak = await post(`/api/courses/${courseId}/short-scripts`, teacher, { topicKey: '什麼是佇列？' });
  assert.equal(weak.status, 422);
  assert.equal(weak.body.error.code, 'SHORT_SCRIPT_EVIDENCE_EMPTY', '佇列只有 1 段，不足以凍結證據');
  const r = await post(`/api/courses/${courseId}/short-scripts`, teacher, { topicKey: '什麼是遞迴？' });
  assert.equal(r.status, 201);
  script = r.body.data.script;
  assert.equal(script.status, 'evidence_ready');
  assert.ok(script.evidence.length >= 2);
  assert.deepEqual(script.evidence.map((e) => e.code), script.evidence.map((_, i) => `E${i + 1}`));
  assert.ok(script.evidence.every((e) => e.text && e.chunkId && e.videoTitle === '資料結構'));
  assert.ok(script.evidenceFrozenAt);
  const c = (await env.api('GET', `/api/courses/${courseId}/short-scripts/candidates`, { token: teacher })).body.data.items;
  assert.ok(!c.some((x) => x.topic.includes('遞迴')), '已建立腳本的主題不再是候選');
  assert.equal((await post(`/api/courses/${courseId}/short-scripts`, teacher, { topicKey: '什麼是遞迴？' })).status, 422);
});

test('FR-21 生成腳本：只引用凍結證據；引用越界或格式錯誤重試後 502 且狀態不變；八拍不適用 422', async () => {
  const id = script.id;
  const orig = providers.script.generate;
  providers.script.generate = async () => ({ beats: [{ beat: 'hook', caption: 'x', citations: ['E99'] }] });
  const bad = await post(`/api/short-scripts/${id}/generate`, teacher);
  assert.equal(bad.status, 502);
  assert.equal(bad.body.error.code, 'SHORT_SCRIPT_CITATION_INVALID');
  assert.equal((await scripts.findById(id)).status, 'evidence_ready', '失敗時狀態不變');
  let calls = 0;
  providers.script.generate = async (a) => { calls += 1; if (calls === 1) return { beats: [] }; return orig(a); };
  const retried = await post(`/api/short-scripts/${id}/generate`, teacher);
  assert.equal(retried.status, 200, '在重試上限內重新生成可成功');
  assert.equal(calls, 2);
  providers.script.generate = orig;
  const gen = retried.body.data.script;
  assert.equal(gen.status, 'generated');
  assert.equal(gen.versions.length, 1);
  const codes = new Set(gen.evidence.map((e) => e.code));
  assert.equal(gen.latestVersion.payload.beats.length, 8);
  assert.ok(gen.latestVersion.payload.beats.every((b) => b.citations.every((c) => codes.has(c))));
  assert.equal(await count('usage_logs', { event: 'short_script_generate' }), 1);
  assert.equal((await post(`/api/short-scripts/${id}/generate`, teacher)).status, 409, 'generated 不可再 generate');
  // ARC_NOT_APPLICABLE
  await askTwice('什麼是堆疊？');
  const s2s = (await post(`/api/courses/${courseId}/short-scripts`, teacher, { topicKey: '什麼是堆疊？' }));
  if (s2s.status === 201) {
    providers.script.generate = async () => { const e = new Error('x'); e.code = 'ARC_NOT_APPLICABLE'; throw e; };
    const arc = await post(`/api/short-scripts/${s2s.body.data.script.id}/generate`, teacher);
    providers.script.generate = orig;
    assert.equal(arc.status, 422);
    assert.equal(arc.body.error.code, 'SHORT_SCRIPT_ARC_NOT_APPLICABLE');
  }
});

test('FR-21 審核腳本：要求修改須指定類型與回饋；retrieval 重新凍結證據；放棄須有理由且為終態；教師端沒有「核准」', async () => {
  const id = script.id;
  const rv = (body, token = teacher) => post(`/api/short-scripts/${id}/review`, token, body);
  assert.equal((await rv({ decision: 'approve' })).status, 400, '核准只由成品上架觸發');
  assert.equal((await rv({ decision: 'request_changes', feedbackType: 'narrative' })).status, 400, '缺回饋');
  assert.equal((await rv({ decision: 'request_changes', feedbackType: 'bogus', feedback: 'x' })).status, 400);
  assert.equal((await rv({ decision: 'request_changes', feedbackType: 'narrative', feedback: 'x' }, other)).status, 403);
  const r = await rv({ decision: 'request_changes', feedbackType: 'narrative', feedback: '語氣再活潑一點' });
  assert.equal(r.body.data.script.status, 'changes_requested');
  assert.equal((await rv({ decision: 'request_changes', feedbackType: 'narrative', feedback: 'y' })).status, 409, 'changes_requested 不可再次要求修改');
  const frozenAt = (await scripts.findById(id)).evidenceFrozenAt;
  const g2 = await post(`/api/short-scripts/${id}/generate`, teacher);
  assert.equal(g2.body.data.script.versions.length, 2);
  assert.equal(String(g2.body.data.script.evidenceFrozenAt), String(frozenAt.toISOString()), 'narrative 沿用原證據');
  assert.match(g2.body.data.script.latestVersion.payload.note, /語氣再活潑/);
  await rv({ decision: 'request_changes', feedbackType: 'retrieval', feedback: '請多引用結束條件那段' });
  await new Promise((res) => setTimeout(res, 20));
  const g3 = await post(`/api/short-scripts/${id}/generate`, teacher);
  assert.ok(new Date(g3.body.data.script.evidenceFrozenAt) > frozenAt, 'retrieval 重新凍結證據');
  assert.equal(g3.body.data.script.versions.length, 3);
  // 放棄
  const mk = async (q) => { await askTwice(q); return (await post(`/api/courses/${courseId}/short-scripts`, teacher, { topicKey: q })); };
  await env.api('POST', `/api/courses/${courseId}/enrollments`, { token: teacher, body: { email: 'student1@test.com' } });
  const dis = await scripts.create({ courseId, topic: '待放棄', topicKey: '待放棄', createdBy: teacherId });
  assert.equal((await post(`/api/short-scripts/${dis.id}/review`, teacher, { decision: 'dismiss' })).status, 400, '缺理由');
  assert.equal((await post(`/api/short-scripts/${dis.id}/review`, teacher, { decision: 'dismiss', reason: '主題太冷門' })).body.data.script.status, 'dismissed');
  assert.equal((await post(`/api/short-scripts/${dis.id}/generate`, teacher)).body.error.code, 'SHORT_SCRIPT_STATE_INVALID');
  assert.equal((await post(`/api/short-scripts/${dis.id}/review`, teacher, { decision: 'dismiss', reason: '再次' })).status, 409, 'dismissed 為終態');
  void mk;
});

test('FR-22 上傳成品：須確認 AI 揭露與同意、須為真正的影片；成功後以不公開方式上傳 YouTube（mock）並待審', async () => {
  const id = script.id;
  assert.equal((await upload(id, teacher, assetForm({ aiDisclosure: null }))).body.error.code, 'DISCLOSURE_REQUIRED');
  assert.equal((await upload(id, teacher, assetForm({ consent: 'false' }))).body.error.code, 'DISCLOSURE_REQUIRED');
  assert.equal((await upload(id, teacher, assetForm({}, Buffer.from('not a video')))).body.error.code, 'INVALID_VIDEO_FILE');
  assert.equal((await upload(id, teacher, assetForm({}, fakeMp4('x'), 'a.pdf'))).status, 400);
  assert.equal((await upload(id, other)).status, 403);
  assert.equal((await upload(id, s1)).status, 403);
  const r = await upload(id, teacher);
  assert.equal(r.status, 201);
  const a = r.body.data.asset;
  assert.deepEqual([a.status, a.reviewStatus, a.generationVersion], ['draft', 'pending', 1]);
  assert.equal(a.youtube.status, 'uploaded');
  assert.equal(a.youtubePrivacy, 'unlisted');
  assert.equal(a.disclosure.aiGenerated && a.disclosure.consent, true);
  assert.ok(a.disclosure.confirmedAt);
  const list = (await env.api('GET', `/api/courses/${courseId}/short-assets`, { token: teacher })).body.data.items;
  assert.equal(list.length, 1);
});

test('FR-22 審核：版本過期/重複審核 409；退回須附原因，並退回腳本、通知負責人、YouTube 轉私人；重傳換代後可核准上架', async () => {
  const aid = (await row('short_assets')).id;
  const rv = (body, token = teacher) => post(`/api/short-assets/${aid}/review`, token, body);
  assert.equal((await rv({ decision: 'maybe', generationVersion: 1 })).status, 400);
  assert.equal((await rv({ decision: 'approve', generationVersion: 7 })).body.error.code, 'SHORT_ASSET_REVIEW_STALE');
  assert.equal((await rv({ decision: 'reject', generationVersion: 1 })).body.error.code, 'REJECT_REASON_REQUIRED');
  assert.equal((await rv({ decision: 'reject', generationVersion: 1, reasons: [{ code: 'weird' }] })).status, 400);
  assert.equal((await rv({ decision: 'approve', generationVersion: 1 }, other)).status, 403);
  const rej = await rv({ decision: 'reject', generationVersion: 1, reasons: [{ code: 'content_error', note: '第二拍講錯' }] });
  assert.equal(rej.status, 200);
  assert.equal(rej.body.data.asset.reviewStatus, 'rejected');
  assert.equal(rej.body.data.asset.youtubePrivacy, 'private');
  const sc = await scripts.findById(script.id);
  assert.equal(sc.status, 'changes_requested');
  assert.equal(sc.versions.at(-1).feedbackType, 'retrieval', '「內容有誤」為 retrieval');
  const note = await row('notifications', { recipient_id: teacherId, source: 'short_asset_rejected' });
  assert.ok(note && note.script_id === script.id);
  assert.equal((await rv({ decision: 'approve', generationVersion: 1 })).body.error.code, 'SHORT_ASSET_REVIEW_CONFLICT', '同一版本只能審核一次');
  // 重傳 → 換代
  const re = await upload(script.id, teacher);
  assert.equal(re.body.data.asset.generationVersion, 2);
  assert.equal(re.body.data.asset.reviewStatus, 'pending');
  assert.equal(re.body.data.asset.reviewReasons.length, 0);
  assert.equal(await count('short_assets', { source_script_id: script.id }), 1, '同一腳本只有一筆成品');
  assert.equal((await rv({ decision: 'approve', generationVersion: 1 })).body.error.code, 'SHORT_ASSET_REVIEW_STALE', '舊版本的審核請求過期');
  // 學生此時還看不到
  assert.equal((await env.api('GET', '/api/shorts', { token: s1 })).body.data.items.length, 0);
  // 管理員也能核准 → 上架，腳本標為 approved
  const ok = await rv({ decision: 'approve', generationVersion: 2 }, admin);
  assert.equal(ok.status, 200);
  assert.equal(ok.body.data.asset.status, 'published');
  assert.ok(ok.body.data.asset.publishedAt);
  assert.equal((await scripts.findById(script.id)).status, 'approved');
  assert.equal((await upload(script.id, teacher)).body.error.code, 'SHORT_ASSET_ALREADY_PUBLISHED');
});

test('FR-20 短影音牆：只顯示有效修課且已發布課程中、已上架且可播放的成品；新到舊、游標分頁；撤銷修課立即消失', async () => {
  const wall = (token, q = '') => env.api('GET', `/api/shorts${q}`, { token });
  const first = (await wall(s1)).body.data;
  assert.equal(first.items.length, 1);
  assert.equal(first.items[0].courseTitle, '短影音課');
  assert.equal(first.nextToken, null);
  assert.equal((await wall(teacher)).status, 403);
  assert.equal((await env.api('GET', '/api/shorts')).status, 401);
  assert.equal((await wall(s1, '?cursor=garbage')).body.error.code, 'INVALID_PAGE_TOKEN');
  // 再建立第二、三支已發布成品測試分頁與排序
  const base = await row('short_assets');
  for (let i = 0; i < 2; i += 1) {
    const sc = await scripts.create({ courseId, topic: `額外${i}`, topicKey: `extra${i}`, createdBy: teacherId });
    await mkPublished(courseId, sc.id, { title: `額外短片${i}`, youtubeVideoId: `mockextra${i}`, publishedAt: new Date(Date.now() + (i + 1) * 1000) });
  }
  const p1 = (await wall(s1, '?limit=2')).body.data;
  assert.deepEqual(p1.items.map((x) => x.title), ['額外短片1', '額外短片0']);
  assert.ok(p1.nextToken);
  const p2 = (await wall(s1, `?limit=2&cursor=${p1.nextToken}`)).body.data;
  assert.deepEqual(p2.items.map((x) => x.id), [String(base.id)]);
  assert.equal(p2.nextToken, null);
  // 不可播放者不列入
  await set('short_assets', { youtube_video_id: 'mockextra1' }, { youtube_availability: 'unavailable' });
  assert.equal((await wall(s1, '?limit=10')).body.data.items.length, 2);
  // 撤銷修課 / 課程下架 → 立即看不到
  await env.api('DELETE', `/api/courses/${courseId}/enrollments/${s1Id}`, { token: teacher });
  assert.deepEqual((await wall(s1)).body.data.items, []);
  assert.equal((await wall(s2)).body.data.items.length >= 1, true);
  await env.api('PATCH', `/api/courses/${courseId}`, { token: teacher, body: { status: 'draft' } });
  assert.deepEqual((await wall(s2)).body.data.items, []);
  await env.api('PATCH', `/api/courses/${courseId}`, { token: teacher, body: { status: 'published' } });
  await env.api('POST', `/api/courses/${courseId}/enrollments`, { token: teacher, body: { email: 'student1@test.com' } });
});

test('FR-20 觀看紀錄與成品檔串流：已上架才可由有權限的學生讀取；未上架只有課程管理者', async () => {
  const pub = await row('short_assets', { title: '遞迴 60 秒' });
  const view = await post(`/api/shorts/${pub.id}/view`, s1);
  assert.equal(view.status, 200);
  assert.equal(await count('usage_logs', { event: 'clip_view', user_id: s1Id }), 1);
  assert.equal((await env.api('GET', `/api/short-assets/${pub.id}/file`, { token: s1, raw: true })).status, 200);
  assert.equal((await env.api('GET', `/api/short-assets/${pub.id}/file`, { token: other, raw: true })).status, 403);
  assert.equal((await env.api('GET', `/api/short-assets/${pub.id}/file?access_token=${s1}`, { raw: true })).status, 200);
  assert.equal((await env.api('GET', `/api/short-assets/${pub.id}/file`, { raw: true })).status, 401);
  assert.equal((await post(`/api/shorts/${'00000000-0000-7000-8000-000000000000'}/view`, s1)).status, 404);
  await set('short_assets', { id: pub.id }, { status: 'draft' });
  assert.equal((await env.api('GET', `/api/short-assets/${pub.id}/file`, { token: s1, raw: true })).status, 403);
  assert.equal((await env.api('GET', `/api/short-assets/${pub.id}/file`, { token: teacher, raw: true })).status, 200);
  await set('short_assets', { id: pub.id }, { status: 'published' });
});

test('FR-22 YouTube 上傳失敗：標記失敗；可能已送出時不可重試，可安全重試者重試成功後補做上架', async () => {
  const sc0 = await scripts.create({ courseId, topic: '上傳失敗測試', topicKey: 'uf', createdBy: teacherId });
  sc0.status = 'generated'; sc0.versions.push({ version: 1, payload: {}, generatedAt: new Date() });
  const sc = await scripts.save(sc0);
  const orig = providers.youtube.uploadUnlisted;
  providers.youtube.uploadUnlisted = async () => { throw new Error('逾時，不確定是否已送出'); };
  const a1 = (await upload(sc.id, teacher)).body.data.asset;
  assert.equal(a1.youtube.status, 'failed');
  assert.equal(a1.youtubeAvailability, 'unavailable');
  providers.youtube.uploadUnlisted = orig;
  assert.equal((await post(`/api/short-assets/${a1.id}/youtube-retry`, teacher)).body.error.code, 'YOUTUBE_UPLOAD_RETRY_UNSAFE');
  // 核准早於上傳完成：不會上架
  assert.equal((await post(`/api/short-assets/${a1.id}/review`, teacher, { decision: 'approve', generationVersion: 1 })).body.data.asset.status, 'draft');
  // 安全重試
  await set('short_assets', { id: a1.id }, { yt_retry_safe: true });
  const r = await post(`/api/short-assets/${a1.id}/youtube-retry`, teacher);
  assert.equal(r.status, 200);
  assert.equal(r.body.data.asset.status, 'published', '審核比上傳早完成時，上傳完成後補做上架');
  assert.equal((await post(`/api/short-assets/${a1.id}/youtube-retry`, teacher)).body.error.code, 'YOUTUBE_UPLOAD_ALREADY_COMPLETED');
  assert.equal((await scripts.findById(sc.id)).status, 'approved');
});

test('課程刪除會封存該課程成品（保留封存前狀態）並刪除腳本', async () => {
  const c = (await env.api('POST', '/api/courses', { token: teacher, body: { title: '將刪除的短影音課', status: 'published' } })).body.data.course.id;
  const sc = await scripts.create({ courseId: c, topic: 't', topicKey: 't', createdBy: teacherId });
  const a = await mkPublished(c, sc.id, { title: 'x', youtubeVideoId: 'mockdel' });
  assert.equal((await env.api('DELETE', `/api/courses/${c}`, { token: teacher })).status, 200);
  const after = await assets.findById(a.id);
  assert.equal(after.status, 'archived');
  assert.equal(after.statusBeforeArchive, 'published');
  assert.equal(await count('short_scripts', { course_id: c }), 0);
});
