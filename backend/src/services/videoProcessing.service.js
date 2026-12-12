import fs from 'node:fs';
import * as videos from '../repositories/videos.repo.js';
import * as courses from '../repositories/courses.repo.js';
import * as enrollments from '../repositories/enrollments.repo.js';
import * as users from '../repositories/users.repo.js';
import { PROCESSING, ROLES, VIDEO_SOURCE } from '../constants/enums.js';
import { config } from '../config.js';
import { AppError, notFound } from '../utils/errors.js';
import { isId } from '../utils/ids.js';
import { providers } from '../providers/index.js';
import { createNotification } from './notification.service.js';
import { clearFaqForCourses } from './faq.service.js';
import { replaceSegments } from './segment.service.js';
import { recomputeCourseProgress } from './progress.service.js';
import { maybeAutoUpload } from './youtubeUpload.service.js';

const invalid = (from, to) =>
  new AppError(409, 'VIDEO_PROCESSING_TRANSITION_INVALID', `影片處理狀態不可由 ${from} 轉為 ${to}`);

export async function loadVideo(id) {
  if (!isId(String(id))) throw notFound('VIDEO_NOT_FOUND', '找不到影片');
  const v = await videos.findById(id, { withTranscript: true });
  if (!v) throw notFound('VIDEO_NOT_FOUND', '找不到影片');
  return v;
}

// 狀態轉換以「條件更新」實作，併發或重送時不會覆蓋較新的結果（NFR-04）。
const transition = (video, from, to, set) => videos.transition(video.id, from, to, set);

// queued → processing。重送（已在處理中或已完成）直接承認，不重寫紀錄。
export async function startProcessing(videoId) {
  const v = await loadVideo(videoId);
  const s = v.processing.status;
  if (s === PROCESSING.PROCESSING || s === PROCESSING.COMPLETED) return { video: v, replay: true };
  if (s !== PROCESSING.QUEUED) throw invalid(s, PROCESSING.PROCESSING);
  await transition(v, PROCESSING.QUEUED, PROCESSING.PROCESSING, { startedAt: new Date() });
  return { video: await loadVideo(videoId), replay: false };
}

// processing → completed。重送 complete 會重跑完成後的副作用（通知有去重，因此安全）。
export async function completeProcessing(videoId, { durationSec, segments } = {}) {
  const v = await loadVideo(videoId);
  const s = v.processing.status;
  if (s !== PROCESSING.PROCESSING && s !== PROCESSING.COMPLETED) throw invalid(s, PROCESSING.COMPLETED);
  if (Array.isArray(segments) && segments.length) await replaceSegments(v, segments);
  if (s === PROCESSING.PROCESSING) {
    const set = { completedAt: new Date(), processingErrorMessage: null, processingErrorCode: null };
    if (Number.isFinite(Number(durationSec)) && Number(durationSec) > 0) set.durationSec = Number(durationSec);
    await transition(v, PROCESSING.PROCESSING, PROCESSING.COMPLETED, set);
  }
  const done = await loadVideo(videoId);
  await afterCompleted(done);
  return { video: done, replay: s === PROCESSING.COMPLETED };
}

// processing → failed。重送 fail 直接承認；已完成的結果不得被覆蓋。
export async function failProcessing(videoId, { errorMessage, errorCode } = {}) {
  const v = await loadVideo(videoId);
  const s = v.processing.status;
  if (s === PROCESSING.FAILED) return { video: v, replay: true };
  if (s !== PROCESSING.PROCESSING) throw invalid(s, PROCESSING.FAILED);
  await transition(v, PROCESSING.PROCESSING, PROCESSING.FAILED, {
    failedAt: new Date(),
    processingErrorMessage: String(errorMessage || '處理失敗').slice(0, 500),
    processingErrorCode: errorCode ? String(errorCode).slice(0, 80) : 'PROCESSING_FAILED',
  });
  return { video: await loadVideo(videoId), replay: false };
}

// failed → queued：只有失敗的影片可重新排入；本機來源檔不存在時拒絕（提示重新上傳）。
export async function retryProcessing(videoId) {
  const v = await loadVideo(videoId);
  if (v.processing.status !== PROCESSING.FAILED) throw invalid(v.processing.status, PROCESSING.QUEUED);
  if (v.sourceType === VIDEO_SOURCE.UPLOAD && (!v.filePath || !fs.existsSync(v.filePath))) {
    throw new AppError(409, 'VIDEO_SOURCE_MISSING', '本機來源檔已不存在，請重新上傳影片');
  }
  const ok = await transition(v, PROCESSING.FAILED, PROCESSING.QUEUED, { queuedAt: new Date(), processingErrorMessage: null, processingErrorCode: null });
  if (!ok) throw invalid(PROCESSING.FAILED, PROCESSING.QUEUED);
  await videos.incrementAttempt(v.id);
  const queued = await loadVideo(videoId);
  scheduleProcessing(queued);
  return queued;
}

// 完成後的三件事：清除相關課程 FAQ 快取、通知修課學生（每位學生只通知一次）、排程 YouTube 自動上傳。
async function afterCompleted(video) {
  const mounted = await courses.coursesMountingAny([video.id]);
  await clearFaqForCourses(mounted.map((c) => c.id));
  await Promise.all(mounted.map((c) => recomputeCourseProgress(c.id)));
  const rows = await enrollments.listActiveByCourses(mounted.map((c) => c.id));
  const studentIds = [...new Set(rows.map((e) => e.studentId))];
  const students = (await users.findByIds(studentIds)).filter((u) => u.role === ROLES.STUDENT && u.isActive);
  const publishedIds = new Set(mounted.filter((c) => c.status === 'published').map((c) => c.id));
  for (const s of students) {
    const mine = rows.filter((e) => e.studentId === s.id && publishedIds.has(e.courseId));
    if (!mine.length) continue;
    await createNotification({
      recipientId: s.id,
      source: 'video_completed',
      title: '新影片可觀看',
      content: `《${video.title}》已處理完成，現在可以觀看並提問。`,
      courseIds: mine.map((e) => e.courseId),
      videoId: video.id,
      dedupeKey: `video_completed:${video.id}`,
    });
  }
  // YouTube 上傳失敗不影響處理狀態（手冊 9-1-19）
  try { await maybeAutoUpload(video); } catch (e) { console.error('YouTube auto upload error', e.message); }
}

// ---- 內建 mock 處理器（processingMode = auto）：以 setTimeout 模擬 STT Pipeline，經同一組狀態機推進。 ----
export async function runMockPipeline(videoId) {
  try {
    const { video, replay } = await startProcessing(videoId);
    if (replay) return;
    if (video.sourceType === VIDEO_SOURCE.UPLOAD && (!video.filePath || !fs.existsSync(video.filePath))) {
      await failProcessing(videoId, { errorMessage: '找不到本機來源檔', errorCode: 'SOURCE_MISSING' });
      return;
    }
    const full = await loadVideo(videoId);
    if (providers.transcribe.real?.(full.transcriptText)) {
      // 真實語音轉錄（Gemini）：YouTube 直接給網址；本機檔走 Files API
      const r = await providers.transcribe.transcribeVideo({
        title: full.title, sourceType: full.sourceType, youtubeVideoId: full.youtubeVideoId, filePath: full.filePath, fileName: full.fileName,
      });
      await completeProcessing(videoId, { durationSec: full.durationSec || r.durationSec, segments: r.segments });
      return;
    }
    const durationSec = full.durationSec || Math.max(60, Math.round((full.fileSize || 0) / (250 * 1024)));
    const segments = await providers.transcribe.transcribe({ title: full.title, transcriptText: full.transcriptText, durationSec });
    await completeProcessing(videoId, { durationSec, segments });
  } catch (e) {
    try { await failProcessing(videoId, { errorMessage: e.message, errorCode: e.code === 'UNSUPPORTED_FORMAT' || e.code === 'EMPTY_TRANSCRIPT' ? e.code : 'PIPELINE_ERROR' }); } catch { /* 狀態已改變則忽略 */ }
  }
}

export function scheduleProcessing(video) {
  if (config.video.processingMode !== 'auto') return;
  const t = setTimeout(() => { runMockPipeline(video.id); }, config.video.processingDelayMs);
  t.unref?.();
}
