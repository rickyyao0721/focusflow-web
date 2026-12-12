import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startTestEnv, SECRET } from './helpers.js';
import { config } from '../src/config.js';
import * as segmentsRepo from '../src/repositories/segments.repo.js';
import * as coursesRepo from '../src/repositories/courses.repo.js';
import { count } from './db.js';
import { retrieveSegments } from '../src/services/qa.service.js';
import { providers } from '../src/providers/index.js';

let env, teacher, courseId, videoId;
const segs = [
  { startSec: 0, endSec: 20, text: '遞迴是函式呼叫自己來解決問題。' },
  { startSec: 20, endSec: 40, text: '遞迴必須有結束條件否則無限迴圈。' },
  { startSec: 40, endSec: 60, text: '氣泡排序會重複比較相鄰元素。' },
  { startSec: 60, endSec: 80, text: '氣泡排序的時間複雜度是平方。' },
];
const complete = (body) => env.api('POST', `/api/internal/videos/${videoId}/complete`, { headers: SECRET, body });

before(async () => {
  env = await startTestEnv();
  teacher = await env.loginAs('teacher@test.com', 'teacher');
  courseId = (await env.api('POST', '/api/courses', { token: teacher, body: { title: '階層檢索', status: 'published' } })).body.data.course.id;
  videoId = (await env.api('POST', `/api/courses/${courseId}/videos/youtube`, { token: teacher, body: { url: 'https://youtu.be/hhhhhhhhhhh', title: '遞迴與排序' } })).body.data.video.id;
  await env.api('POST', `/api/internal/videos/${videoId}/start`, { headers: SECRET });
});
after(async () => { config.qa.hierarchicalEnabled = false; config.qa.parentSize = 4; await env.stop(); });

test('階層式檢索預設關閉：只有 Leaf，不產生 Parent', async () => {
  assert.equal(config.qa.hierarchicalEnabled, false);
  await complete({ durationSec: 80, segments: segs });
  assert.equal(await count('video_segments', { video_id: videoId }), 4);
  assert.equal(await count('video_segments_parent', { video_id: videoId }), 0);
});

test('開啟後重新處理：依序聚合 Parent、保留 childChunkIds 順序；重跑換世代且不混用舊世代', async () => {
  config.qa.hierarchicalEnabled = true;
  config.qa.parentSize = 2;
  await env.api('POST', `/api/videos/${videoId}/retry`, { token: teacher }).catch(() => {});
  await complete({ durationSec: 80, segments: segs });
  let ps = (await segmentsRepo.listParentsOf(videoId)).sort((a, b) => a.startSec - b.startSec);
  assert.equal(ps.length, 2);
  assert.deepEqual(ps[0].childChunkIds, [`${videoId}:0`, `${videoId}:1`]);
  assert.equal(ps[0].generationVersion, 1);
  assert.ok(ps.every((p) => p.isActive && p.embedding.length > 0));
  await complete({ durationSec: 80, segments: segs });
  ps = await segmentsRepo.listParentsOf(videoId);
  assert.equal(ps.length, 2);
  assert.ok(ps.every((p) => p.generationVersion === 2), '舊世代必須被清掉');
});

test('檢索：Parent 縮小範圍後回查 Leaf，引用仍是 Leaf；範圍外不會被撈到', async () => {
  const course = await coursesRepo.findById(courseId);
  const q = '遞迴的結束條件是什麼';
  const hits = await retrieveSegments(course, q, await providers.embedding.embed(q));
  assert.ok(hits.length > 0);
  assert.ok(hits.every((h) => /^.+:\d+$/.test(h.chunkId) && !h.chunkId.includes(':p')), '引用只能是 Leaf chunkId');
  assert.ok(hits.every((h) => h.text.includes('遞迴')));
  const other = (await env.api('POST', '/api/courses', { token: teacher, body: { title: '空課', status: 'published' } })).body.data.course.id;
  assert.deepEqual(await retrieveSegments(await coursesRepo.findById(other), q, await providers.embedding.embed(q)), []);
});

test('刪除影片一併移除 Parent 與 Leaf', async () => {
  const r = await env.api('DELETE', `/api/videos/${videoId}`, { token: teacher });
  assert.equal(r.status, 200);
  assert.equal(await count('video_segments_parent', { video_id: videoId }), 0);
  assert.equal(await count('video_segments', { video_id: videoId }), 0);
});

test('NFR-12：FORCE_HTTPS 時 HTTP 的 GET 轉址、寫入請求回 426，/health 例外，並附 HSTS', async () => {
  config.forceHttps = true;
  try {
    const base = (await env.api('GET', '/health', { raw: true })).url.replace(/\/health$/, '');
    const get = await fetch(`${base}/api/courses`, { redirect: 'manual' });
    assert.equal(get.status, 308);
    assert.match(get.headers.get('location'), /^https:\/\//);
    const post = await env.api('POST', '/api/auth/login', { body: {} });
    assert.equal(post.status, 426);
    assert.equal(post.body.error.code, 'HTTPS_REQUIRED');
    const health = await env.api('GET', '/health', { raw: true });
    assert.equal(health.status, 200);
    assert.ok(health.headers.get('strict-transport-security'));
    const viaProxy = await env.api('GET', '/health', { raw: true, headers: { 'X-Forwarded-Proto': 'https' } });
    assert.equal(viaProxy.status, 200);
  } finally { config.forceHttps = false; }
});
