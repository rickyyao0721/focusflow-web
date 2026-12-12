import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { startTestEnv, fakeMp4, fakeMkv, videoForm, SECRET } from './helpers.js';
import { config } from '../src/config.js';
import * as videosRepo from '../src/repositories/videos.repo.js';
import * as coursesRepo from '../src/repositories/courses.repo.js';
import * as enrollmentsRepo from '../src/repositories/enrollments.repo.js';
import * as usersRepo from '../src/repositories/users.repo.js';
import { count, rows, row } from './db.js';
const addFaq = (courseId) => import('../src/repositories/faqs.repo.js').then((m) => m.insertIfAbsent({ courseId, question: 'q', normalized: 'q', answer: 'a', matches: [], questionEmbedding: [] }));

let env, admin, teacher, other, s1, s2;
let s1Id;
before(async () => {
  env = await startTestEnv();
  admin = await env.loginAs('admin@test.com', 'admin');
  teacher = await env.loginAs('teacher@test.com', 'teacher');
  s1 = await env.loginAs('student1@test.com', 'student');
  s2 = await env.loginAs('student2@test.com', 'student');
  s1Id = String(env.seeded['student1@test.com'].id);
  // 第二位教師
  const { hashPassword } = await import('../src/services/auth.service.js');
  await usersRepo.insert({ name: '李老師', email: 'teacher2@test.com', role: 'teacher', passwordHash: await hashPassword('12345678') });
  other = await env.loginAs('teacher2@test.com', 'teacher');
});
after(async () => { await env.stop(); });

const mkCourse = async (token = teacher, title = '影片測試課', status = 'published') =>
  (await env.api('POST', '/api/courses', { token, body: { title, status } })).body.data.course;
const enroll = (courseId, email = 'student1@test.com') => env.api('POST', `/api/courses/${courseId}/enrollments`, { token: teacher, body: { email } });
const upload = (courseId, entries, extra, token = teacher) => env.api('POST', `/api/courses/${courseId}/video-batches`, { token, form: videoForm(entries, extra) });
const internal = (videoId, action, body = {}) => env.api('POST', `/api/internal/videos/${videoId}/${action}`, { headers: SECRET, body });
const finish = async (videoId, segments, durationSec = 100) => {
  await internal(videoId, 'start');
  return internal(videoId, 'complete', { durationSec, segments });
};

test('FR-09 批次上傳：逐檔檢查，單項失敗（非影片、重複、損壞、副檔名）不影響其他影片', async () => {
  const c = await mkCourse();
  const r = await upload(c.id, [
    { name: '第一週.mp4', data: fakeMp4('one') },
    { name: '第二週.mov', data: fakeMp4('two') },
    { name: '第三週.mkv', data: fakeMkv('three') },
    { name: '重複.mp4', data: fakeMp4('one') },
    { name: '文件.pdf', data: Buffer.from('%PDF-1.4') },
    { name: '壞掉.mp4', data: Buffer.from('this is not a video at all') },
    { name: '空.mp4', data: Buffer.alloc(0) },
  ]);
  assert.equal(r.status, 201);
  const b = r.body.data.batch;
  assert.match(b.batchId, /^batch_\d{14}_[a-z0-9]{7}$/);
  assert.deepEqual(b.items.map((i) => i.uploadStatus), ['uploaded', 'uploaded', 'uploaded', 'duplicate', 'failed', 'failed', 'failed']);
  assert.equal(b.items[3].errorCode, 'DUPLICATE_VIDEO');
  assert.ok(b.items.slice(4).every((i) => i.errorCode === 'INVALID_VIDEO_FILE'));
  assert.equal(b.items[0].title, '第一週');
  assert.equal(b.items[0].processingStatus, 'queued');
  assert.equal(b.status, 'processing');
  const list = await env.api('GET', `/api/courses/${c.id}/videos`, { token: teacher });
  assert.equal(list.body.data.items.length, 3);
  // 跨批次重複也會擋下
  const again = await upload(c.id, [{ name: 'x.mp4', data: fakeMp4('one') }]);
  assert.equal(again.body.data.batch.items[0].uploadStatus, 'duplicate');
  assert.equal(again.body.data.batch.status, 'failed');
});

test('FR-09 批次限制：未附檔 400、超過 10 支 400；單檔超過上限只標該項失敗；非管理者 403', async () => {
  const c = await mkCourse();
  const none = await env.api('POST', `/api/courses/${c.id}/video-batches`, { token: teacher, form: new FormData() });
  assert.equal(none.status, 400);
  assert.equal(none.body.error.code, 'VIDEO_BATCH_FILES_REQUIRED');
  const eleven = await upload(c.id, Array.from({ length: 11 }, (_, i) => ({ name: `v${i}.mp4`, data: fakeMp4(`e${i}`) })));
  assert.equal(eleven.status, 400);
  assert.equal(await count('videos', { course_id: c.id }), 0, '整批被拒不得建立任何影片');
  const ten = await upload(c.id, Array.from({ length: 10 }, (_, i) => ({ name: `t${i}.mp4`, data: fakeMp4(`t${i}`) })));
  assert.equal(ten.status, 201);
  const old = config.video.maxBytes;
  config.video.maxBytes = 200;
  const c2 = await mkCourse();
  const big = await upload(c2.id, [{ name: '小.mp4', data: fakeMp4('s') }, { name: '大.mp4', data: fakeMp4('b', 5000) }]);
  config.video.maxBytes = old;
  assert.equal(big.status, 201);
  assert.deepEqual(big.body.data.batch.items.map((i) => i.uploadStatus), ['uploaded', 'failed']);
  assert.equal(big.body.data.batch.items[1].errorCode, 'FILE_TOO_LARGE');
  assert.equal((await upload(c.id, [{ name: 'a.mp4', data: fakeMp4('z') }], {}, other)).status, 403);
  assert.equal((await upload(c.id, [{ name: 'a.mp4', data: fakeMp4('z') }], {}, s1)).status, 403);
});

test('FR-08 YouTube 連結：驗證網址、同課程不得重複；可附逐字稿', async () => {
  const c = await mkCourse();
  const add = (url, extra = {}) => env.api('POST', `/api/courses/${c.id}/videos/youtube`, { token: teacher, body: { url, ...extra } });
  assert.equal((await add('not a url')).status, 400);
  assert.equal((await add('https://example.com/watch?v=dQw4w9WgXcQ')).status, 400);
  assert.equal((await add('https://www.youtube.com/watch?v=short')).status, 400);
  const ok = await add('https://youtu.be/dQw4w9WgXcQ', { title: '範例' });
  assert.equal(ok.status, 201);
  assert.equal(ok.body.data.video.youtubeVideoId, 'dQw4w9WgXcQ');
  assert.equal(ok.body.data.video.status, 'queued');
  const dup = await add('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10');
  assert.equal(dup.status, 409);
  assert.equal(dup.body.error.code, 'DUPLICATE_VIDEO');
  // 另一門課可加入同一支 YouTube 影片
  const c2 = await mkCourse();
  assert.equal((await env.api('POST', `/api/courses/${c2.id}/videos/youtube`, { token: teacher, body: { url: 'https://youtu.be/dQw4w9WgXcQ' } })).status, 201);
  assert.equal((await add('https://youtu.be/aaaaaaaaaaa', { title: 'x' })).status, 201);
});

test('FR-10 處理狀態機：合法轉換、非法轉換 409、重送冪等、已完成不被覆蓋、失敗可重試', async () => {
  const c = await mkCourse();
  const vid = (await env.api('POST', `/api/courses/${c.id}/videos/youtube`, { token: teacher, body: { url: 'https://youtu.be/bbbbbbbbbbb', title: '狀態機' } })).body.data.video.id;
  assert.equal((await env.api('POST', `/api/internal/videos/${vid}/start`, { body: {} })).status, 401);
  assert.equal((await env.api('POST', `/api/internal/videos/${vid}/start`, { headers: { 'x-processing-secret': 'wrong' } })).status, 401);
  // queued 不能直接 complete / fail
  assert.equal((await internal(vid, 'complete')).status, 409);
  const bad = await internal(vid, 'fail', { errorMessage: 'x' });
  assert.equal(bad.status, 409);
  assert.equal(bad.body.error.code, 'VIDEO_PROCESSING_TRANSITION_INVALID');
  assert.equal((await internal(vid, 'start')).body.data.replay, false);
  assert.equal((await internal(vid, 'start')).body.data.replay, true, '重送 start 直接承認');
  assert.equal((await internal(vid, 'fail', { errorMessage: '轉錄失敗', errorCode: 'STT_ERROR' })).status, 200);
  assert.equal((await internal(vid, 'fail', { errorMessage: '重送' })).body.data.replay, true);
  const v = await videosRepo.findById(vid);
  assert.equal(v.processing.errorMessage, '轉錄失敗', '重送 fail 不重寫紀錄');
  assert.equal((await internal(vid, 'start')).status, 409, 'failed 不可直接 start');
  // 只有失敗可重試
  const retry = await env.api('POST', `/api/videos/${vid}/retry`, { token: teacher });
  assert.equal(retry.status, 200);
  assert.equal(retry.body.data.video.status, 'queued');
  assert.equal((await env.api('POST', `/api/videos/${vid}/retry`, { token: teacher })).status, 409);
  await internal(vid, 'start');
  const done = await internal(vid, 'complete', { durationSec: 90, segments: [{ startSec: 0, endSec: 30, text: '遞迴就是函式呼叫自己' }] });
  assert.equal(done.status, 200);
  assert.equal((await videosRepo.findById(vid)).durationSec, 90);
  assert.equal(await count('video_segments', { video_id: vid }), 1);
  // 已完成不能被 fail 覆蓋，重送 complete 冪等且片段不重複
  assert.equal((await internal(vid, 'fail', { errorMessage: '遲到的失敗' })).status, 409);
  assert.equal((await internal(vid, 'complete', { segments: [{ startSec: 0, text: '遞迴就是函式呼叫自己' }] })).body.data.replay, true);
  assert.equal(await count('video_segments', { video_id: vid }), 1);
  assert.equal((await videosRepo.findById(vid)).processing.status, 'completed');
  assert.equal((await env.api('POST', `/api/videos/${vid}/retry`, { token: teacher })).status, 409, 'completed 不可重試');
});

test('FR-10 完成時通知修課學生（只通知一次）、清除 FAQ 快取；撤銷/未發布者不通知', async () => {
  const c = await mkCourse();
  await enroll(c.id, 'student1@test.com');
  const draft = await mkCourse(teacher, '草稿課', 'draft');
  await env.api('POST', `/api/courses/${draft.id}/enrollments`, { token: teacher, body: { email: 'student2@test.com' } });
  await addFaq(c.id);
  const vid = (await env.api('POST', `/api/courses/${c.id}/videos/youtube`, { token: teacher, body: { url: 'https://youtu.be/ccccccccccc', title: '通知測試' } })).body.data.video.id;
  await env.api('POST', `/api/videos/${vid}/mount`, { token: teacher, body: { courseId: draft.id } });
  await finish(vid, [{ startSec: 0, text: '內容' }]);
  await internal(vid, 'complete'); // 重送
  const n1 = await rows('notifications', { recipient_id: s1Id, video_id: vid });
  assert.equal(n1.length, 1);
  assert.equal(n1[0].source, 'video_completed');
  assert.equal(await count('notifications', { video_id: vid, recipient_id: env.seeded['student2@test.com'].id }), 0, '草稿課的學生不通知');
  assert.equal(await count('faqs', { course_id: c.id }), 0);
});

test('FR-12 學生只看得到處理完成的影片；開啟事件與 80% 完成只計一次並更新進度', async () => {
  const c = await mkCourse();
  await enroll(c.id);
  const mk = async (id, title) => (await env.api('POST', `/api/courses/${c.id}/videos/youtube`, { token: teacher, body: { url: `https://youtu.be/${id}`, title } })).body.data.video.id;
  const a = await mk('ddddddddddd', 'A');
  const b = await mk('eeeeeeeeeee', 'B');
  await finish(a, [{ startSec: 0, text: 'a' }]);
  const seen = (await env.api('GET', `/api/courses/${c.id}/videos`, { token: s1 })).body.data.items;
  assert.deepEqual(seen.map((v) => v.title), ['A']);
  assert.equal(seen[0].processing, undefined, '學生看不到處理細節');
  assert.equal((await env.api('GET', `/api/videos/${b}`, { token: s1 })).status, 403, '處理中的影片學生不可存取');
  assert.equal((await env.api('GET', `/api/videos/${a}`, { token: s1 })).status, 200);
  assert.equal((await env.api('GET', `/api/videos/${a}`, { token: s2 })).status, 403, '未修課');
  assert.equal((await env.api('POST', `/api/videos/${a}/open`, { token: s1, body: { courseId: c.id } })).status, 200);
  assert.equal(await count('usage_logs', { user_id: s1Id, event: 'video_open' }), 1);
  const w1 = await env.api('POST', `/api/videos/${a}/watch`, { token: s1, body: { courseId: c.id, percent: 79 } });
  assert.equal(w1.body.data.counted, false);
  const w2 = await env.api('POST', `/api/videos/${a}/watch`, { token: s1, body: { courseId: c.id, percent: 80 } });
  assert.deepEqual([w2.body.data.counted, w2.body.data.progress], [true, 100]);
  const w3 = await env.api('POST', `/api/videos/${a}/watch`, { token: s1, body: { courseId: c.id, percent: 100 } });
  assert.equal(w3.body.data.counted, false);
  assert.equal(await count('usage_logs', { user_id: s1Id, event: 'watch' }), 1, '同一影片只計一次');
  // 第二支完成後，進度重新以「可觀看影片」為分母
  await finish(b, [{ startSec: 0, text: 'b' }]);
  assert.equal((await enrollmentsRepo.find(s1Id, c.id)).progress, 50);
  assert.equal((await env.api('POST', `/api/videos/${a}/watch`, { token: s1, body: { courseId: c.id, percent: 'x' } })).status, 400);
  assert.equal((await env.api('POST', `/api/videos/${a}/watch`, { token: teacher, body: { courseId: c.id, percent: 90 } })).status, 403);
});

test('FR-11 掛載/解除掛載：需能管理目標課程；最後一門不可解除；解除不刪影片；清除 FAQ', async () => {
  const c1 = await mkCourse();
  const c2 = await mkCourse();
  const foreign = await mkCourse(other, '別人的課');
  const vid = (await env.api('POST', `/api/courses/${c1.id}/videos/youtube`, { token: teacher, body: { url: 'https://youtu.be/fffffffffff', title: '掛載' } })).body.data.video.id;
  assert.equal((await env.api('POST', `/api/videos/${vid}/mount`, { token: teacher, body: { courseId: foreign.id } })).status, 403);
  assert.equal((await env.api('POST', `/api/videos/${vid}/mount`, { token: other, body: { courseId: foreign.id } })).status, 403, '不能管理影片現有課程');
  await addFaq(c2.id);
  const m = await env.api('POST', `/api/videos/${vid}/mount`, { token: teacher, body: { courseId: c2.id } });
  assert.equal(m.status, 200);
  assert.equal(m.body.data.video.mountedIn.length, 2);
  assert.equal(await count('faqs', { course_id: c2.id }), 0, '掛載後清除該課程 FAQ');
  assert.equal((await env.api('POST', `/api/videos/${vid}/mount`, { token: teacher, body: { courseId: c2.id } })).status, 200, '重複掛載冪等');
  assert.equal((await coursesRepo.findById(c2.id)).videoIds.length, 1);
  assert.equal((await env.api('DELETE', `/api/courses/${c1.id}/videos/${vid}`, { token: teacher })).status, 200);
  assert.equal((await videosRepo.findById(vid)).courseId.toString(), c2.id, '主課程改指向仍掛載的課程');
  const last = await env.api('DELETE', `/api/courses/${c2.id}/videos/${vid}`, { token: teacher });
  assert.equal(last.status, 409);
  assert.equal(last.body.error.code, 'VIDEO_LAST_COURSE');
  assert.equal((await env.api('DELETE', `/api/courses/${c1.id}/videos/${vid}`, { token: teacher })).status, 404, '未掛載');
});

test('FR-11 刪除影片：一併移除片段、FAQ、掛載與觀看紀錄並刪檔；非主課程擁有者不可刪', async () => {
  const c = await mkCourse();
  await enroll(c.id);
  const r = await upload(c.id, [{ name: '刪除.mp4', data: fakeMp4('del') }]);
  const vid = r.body.data.batch.items[0].videoId;
  const file = (await videosRepo.findById(vid)).filePath;
  assert.ok(fs.existsSync(file));
  await finish(vid, [{ startSec: 0, text: '要被刪的內容' }]);
  await env.api('POST', `/api/videos/${vid}/watch`, { token: s1, body: { courseId: c.id, percent: 90 } });
  await addFaq(c.id);
  assert.equal((await env.api('DELETE', `/api/videos/${vid}`, { token: other })).status, 403);
  assert.equal((await env.api('DELETE', `/api/videos/${vid}`, { token: s1 })).status, 403);
  assert.equal((await env.api('DELETE', `/api/videos/${vid}`, { token: teacher })).status, 200);
  assert.equal(await count('videos', { id: vid }), 0);
  assert.equal(await count('video_segments', { video_id: vid }), 0);
  assert.equal(await count('faqs', { course_id: c.id }), 0);
  assert.equal((await coursesRepo.findById(c.id)).videoIds.length, 0);
  assert.equal((await enrollmentsRepo.find(s1Id, c.id)).watchedVideoIds.length, 0);
  await new Promise((r2) => setTimeout(r2, 50));
  assert.ok(!fs.existsSync(file), '本機檔案已刪除');
  assert.equal((await env.api('DELETE', `/api/videos/${vid}`, { token: admin })).status, 404);
});

test('FR-09 批次狀態彙總與重試：partial、只有失敗項可重試、處理中 409、來源檔遺失 409', async () => {
  const c = await mkCourse();
  const r = await upload(c.id, [{ name: 'p1.mp4', data: fakeMp4('p1') }, { name: 'p2.mp4', data: fakeMp4('p2') }]);
  const b = r.body.data.batch;
  const [v1, v2] = b.items.map((i) => i.videoId);
  const batchPath = `/api/video-batches/${b.batchId}`;
  const retryPath = (item) => `${batchPath}/items/${item}/retry`;
  assert.equal((await env.api('POST', retryPath('item_1'), { token: teacher })).status, 409, 'queued 為處理中');
  await finish(v1, [{ startSec: 0, text: 'x' }]);
  await internal(v2, 'start');
  assert.equal((await env.api('GET', batchPath, { token: teacher })).body.data.batch.status, 'processing');
  await internal(v2, 'fail', { errorMessage: '轉錄失敗' });
  const got = (await env.api('GET', batchPath, { token: teacher })).body.data.batch;
  assert.equal(got.status, 'partial');
  assert.deepEqual(got.items.map((i) => i.retryable), [false, true]);
  assert.equal((await env.api('POST', retryPath('item_1'), { token: teacher })).status, 409);
  assert.equal((await env.api('POST', retryPath('item_9'), { token: teacher })).status, 404);
  assert.equal((await env.api('GET', batchPath, { token: other })).status, 403);
  // 來源檔遺失 → 拒絕重試並提示重新上傳
  const file = (await videosRepo.findById(v2)).filePath;
  fs.rmSync(file);
  const missing = await env.api('POST', retryPath('item_2'), { token: teacher });
  assert.equal(missing.status, 409);
  assert.equal(missing.body.error.code, 'VIDEO_SOURCE_MISSING');
  fs.writeFileSync(file, fakeMp4('p2'));
  assert.equal((await env.api('POST', retryPath('item_2'), { token: teacher })).status, 200);
  await internal(v2, 'start');
  await internal(v2, 'complete', {});
  assert.equal((await env.api('GET', batchPath, { token: teacher })).body.data.batch.status, 'completed');
  assert.equal((await env.api('GET', `/api/courses/${c.id}/video-batches`, { token: teacher })).body.data.items.length, 1);
});

test('本機影片串流：需授權、支援 Range；?access_token 可供 <video> 使用', async () => {
  const c = await mkCourse();
  await enroll(c.id);
  const data = fakeMp4('stream', 1000);
  const vid = (await upload(c.id, [{ name: 's.mp4', data }])).body.data.batch.items[0].videoId;
  assert.equal((await env.api('GET', `/api/videos/${vid}/stream`, { token: s1, raw: true })).status, 403, '處理完成前學生不可存取');
  await finish(vid, [{ startSec: 0, text: 's' }]);
  assert.equal((await env.api('GET', `/api/videos/${vid}/stream`, { raw: true })).status, 401);
  const full = await env.api('GET', `/api/videos/${vid}/stream`, { token: s1, raw: true });
  assert.equal(full.status, 200);
  assert.equal(Buffer.from(await full.arrayBuffer()).length, data.length);
  const part = await env.api('GET', `/api/videos/${vid}/stream`, { token: s1, raw: true, headers: { Range: 'bytes=0-9' } });
  assert.equal(part.status, 206);
  assert.equal(part.headers.get('content-range'), `bytes 0-9/${data.length}`);
  const viaQuery = await env.api('GET', `/api/videos/${vid}/stream?access_token=${s1}`, { raw: true });
  assert.equal(viaQuery.status, 200);
  assert.equal((await env.api('GET', `/api/videos/${vid}/stream`, { token: s2, raw: true })).status, 403);
});

test('YouTube 自動上傳：啟用時處理完成後以 mock 上傳；失敗標記 failed，不安全時不可重試', async () => {
  const { providers } = await import('../src/providers/index.js');
  const original = providers.youtube.uploadUnlisted;
  config.video.youtubeUploadEnabled = true;
  try {
    const c = await mkCourse();
    const v1 = (await upload(c.id, [{ name: 'y1.mp4', data: fakeMp4('y1') }])).body.data.batch.items[0].videoId;
    await finish(v1, [{ startSec: 0, text: 'y' }]);
    const ok = await videosRepo.findById(v1);
    assert.equal(ok.youtubeUpload.status, 'uploaded');
    assert.ok(ok.youtubeVideoId);
    assert.equal((await env.api('POST', `/api/videos/${v1}/youtube-retry`, { token: teacher })).body.error.code, 'YOUTUBE_UPLOAD_ALREADY_COMPLETED');
    // 可安全重試的失敗
    providers.youtube.uploadUnlisted = async () => { const e = new Error('網路中斷'); e.retrySafe = true; throw e; };
    const v2 = (await upload(c.id, [{ name: 'y2.mp4', data: fakeMp4('y2') }])).body.data.batch.items[0].videoId;
    await finish(v2, [{ startSec: 0, text: 'y' }]);
    assert.equal((await videosRepo.findById(v2)).youtubeUpload.status, 'failed');
    assert.equal((await videosRepo.findById(v2)).youtubeUpload.retrySafe, true);
    providers.youtube.uploadUnlisted = original;
    assert.equal((await env.api('POST', `/api/videos/${v2}/youtube-retry`, { token: teacher })).status, 200);
    assert.equal((await videosRepo.findById(v2)).youtubeUpload.status, 'uploaded');
    // 不安全的失敗（可能已送出）→ 不可重試
    providers.youtube.uploadUnlisted = async () => { throw new Error('逾時，不確定是否已送出'); };
    const v3 = (await upload(c.id, [{ name: 'y3.mp4', data: fakeMp4('y3') }])).body.data.batch.items[0].videoId;
    await finish(v3, [{ startSec: 0, text: 'y' }]);
    providers.youtube.uploadUnlisted = original;
    const unsafe = await env.api('POST', `/api/videos/${v3}/youtube-retry`, { token: teacher });
    assert.equal(unsafe.status, 409);
    assert.equal(unsafe.body.error.code, 'YOUTUBE_UPLOAD_RETRY_UNSAFE');
  } finally {
    providers.youtube.uploadUnlisted = original;
    config.video.youtubeUploadEnabled = false;
  }
});

test('FR-08 YouTube 網址的起始時間（t=159s、t=2m39s、start=159）會保存，播放時從該處開始', async () => {
  const { parseStartSec } = await import('../src/services/video.service.js');
  assert.equal(parseStartSec('https://www.youtube.com/watch?v=G_zGBR0mQmE&t=159s'), 159);
  assert.equal(parseStartSec('https://youtu.be/G_zGBR0mQmE?t=159'), 159);
  assert.equal(parseStartSec('https://youtu.be/G_zGBR0mQmE?t=2m39s'), 159);
  assert.equal(parseStartSec('https://youtu.be/G_zGBR0mQmE?start=45'), 45);
  assert.equal(parseStartSec('https://youtu.be/G_zGBR0mQmE?t=abc'), 0);
  assert.equal(parseStartSec('https://youtu.be/G_zGBR0mQmE'), 0);
  const c = await mkCourse();
  const v = (await env.api('POST', `/api/courses/${c.id}/videos/youtube`, { token: teacher, body: { url: 'https://www.youtube.com/watch?v=G_zGBR0mQmE&t=159s', title: 'SQL' } })).body.data.video;
  assert.equal(v.startSec, 159);
  assert.equal(v.youtubeVideoId, 'G_zGBR0mQmE');
});

test('逐字稿：依時間排序、不含向量；處理完成後學生（已修課）可讀，未修課／未完成 403，未登入 401', async () => {
  const c = await mkCourse();
  await enroll(c.id);
  const vid = (await env.api('POST', `/api/courses/${c.id}/videos/youtube`, { token: teacher, body: { url: 'https://youtu.be/ttttttttttt', title: 'T' } })).body.data.video.id;
  assert.equal((await env.api('GET', `/api/videos/${vid}/transcript`, { token: s1 })).status, 403, '處理完成前學生不可讀');
  await finish(vid, [{ startSec: 30, endSec: 50, text: '第二段' }, { startSec: 0, endSec: 30, text: '第一段' }]);
  const r = await env.api('GET', `/api/videos/${vid}/transcript`, { token: s1 });
  assert.equal(r.status, 200);
  const items = r.body.data.items;
  assert.deepEqual(items.map((i) => [i.startSec, i.endSec, i.text]), [[0, 30, '第一段'], [30, 50, '第二段']]);
  assert.equal(items[0].embedding, undefined, '不回傳向量');
  assert.equal((await env.api('GET', `/api/videos/${vid}/transcript`, { token: teacher })).status, 200);
  assert.equal((await env.api('GET', `/api/videos/${vid}/transcript`, { token: s2 })).status, 403, '未修課');
  assert.equal((await env.api('GET', `/api/videos/${vid}/transcript`)).status, 401);
});

test('逐字稿細切：長段落依句讀切開、時間依字數推估且連續不重疊；短段落與時間標記原樣保留', async () => {
  const { splitSegment, parseTranscript, splitSegments } = await import('../src/providers/transcribe.provider.js');
  const long = { startSec: 0, endSec: 60, text: '第一句話在這裡，說明一個概念。第二句話接著補充，加上更多細節與例子，讓內容完整。第三句話收尾。' };
  const parts = splitSegment(long, 20);
  assert.ok(parts.length >= 3, `應切成多段，實際 ${parts.length}`);
  assert.equal(parts.map((p) => p.text).join(''), long.text, '文字不得遺失或改動');
  assert.equal(parts[0].startSec, 0);
  assert.equal(parts.at(-1).endSec, 60);
  for (let i = 1; i < parts.length; i += 1) assert.equal(parts[i].startSec, parts[i - 1].endSec, '時間連續');
  const short = { startSec: 5, endSec: 25, text: '很短的一句。' };
  assert.deepEqual(splitSegment(short, 20), [short]);
  const out = splitSegments(parseTranscript('0:00 短句。\n1:00 ' + long.text), 20);
  assert.equal(out[0].startSec, 0);
  assert.ok(out.slice(1).every((s) => s.startSec >= 60), '帶時間標記的第二行不會被切到別的時間');
});
