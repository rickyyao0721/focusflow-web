import fs from 'node:fs';
import path from 'node:path';
import * as videos from '../repositories/videos.repo.js';
import * as courses from '../repositories/courses.repo.js';
import * as enrollments from '../repositories/enrollments.repo.js';
import { PROCESSING, ROLES, VIDEO_SOURCE, COURSE_STATUS } from '../constants/enums.js';
import { AppError, badRequest, forbidden, notFound } from '../utils/errors.js';
import { isId, sameId } from '../utils/ids.js';
import { providers } from '../providers/index.js';
import { canManageCourse, loadCourse, requireManageableCourse } from './courseAccess.service.js';
import { loadVideo, scheduleProcessing } from './videoProcessing.service.js';
import { clearFaqForCourses, clearFaqForVideo } from './faq.service.js';
import { deleteSegments, listTranscript } from './segment.service.js';
import { completedVideoIds, computeProgress, recomputeCourseProgress } from './progress.service.js';
import { logEvent } from './usageLog.service.js';

const YT_ID = /^[\w-]{11}$/;

export function parseYoutubeId(input) {
  let url;
  try { url = new URL(String(input ?? '').trim()); } catch { return null; }
  if (!['http:', 'https:'].includes(url.protocol)) return null;
  const host = url.hostname.replace(/^www\.|^m\./, '');
  let id = null;
  if (host === 'youtu.be') id = url.pathname.slice(1).split('/')[0];
  else if (host === 'youtube.com') {
    if (url.pathname === '/watch') id = url.searchParams.get('v');
    else { const m = /^\/(embed|shorts|live)\/([\w-]{11})/.exec(url.pathname); if (m) id = m[2]; }
  }
  return id && YT_ID.test(id) ? id : null;
}

// 支援 t=159、t=159s、t=2m39s、start=159。
export function parseStartSec(input) {
  let url;
  try { url = new URL(String(input ?? '').trim()); } catch { return 0; }
  const raw = url.searchParams.get('t') ?? url.searchParams.get('start');
  if (!raw) return 0;
  const m = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/.exec(raw);
  if (!m) return 0;
  const sec = Number(m[1] || 0) * 3600 + Number(m[2] || 0) * 60 + Number(m[3] || 0);
  return Number.isFinite(sec) && sec < 86_400 ? sec : 0;
}

export const toDto = (v, { manage = false, mountedIn } = {}) => ({
  id: String(v.id),
  courseId: String(v.courseId),
  title: v.title,
  sourceType: v.sourceType,
  durationSec: v.durationSec,
  startSec: v.startSec ?? 0,
  youtubeVideoId: v.youtubeVideoId,
  videoUrl: v.sourceType === VIDEO_SOURCE.YOUTUBE ? `https://www.youtube.com/watch?v=${v.youtubeVideoId}` : v.videoUrl,
  playable: v.sourceType === VIDEO_SOURCE.YOUTUBE || Boolean(v.filePath),
  status: v.processing.status,
  ...(manage ? {
    fileName: v.fileName,
    fileSize: v.fileSize,
    processing: {
      status: v.processing.status, errorMessage: v.processing.errorMessage, errorCode: v.processing.errorCode,
      queuedAt: v.processing.queuedAt, startedAt: v.processing.startedAt, completedAt: v.processing.completedAt,
      failedAt: v.processing.failedAt, attemptCount: v.processing.attemptCount,
    },
    youtubeUpload: v.youtubeUpload ? {
      status: v.youtubeUpload.status, error: v.youtubeUpload.error, attemptCount: v.youtubeUpload.attemptCount,
      retrySafe: v.youtubeUpload.retrySafe, uploadedAt: v.youtubeUpload.uploadedAt,
    } : null,
    uploadedBy: String(v.uploadedBy),
    mountedIn,
  } : {}),
  createdAt: v.createdAt,
});

// 新增影片紀錄並掛載到主課程（FAQ 快取需清除，因為課程可檢索內容變了）。
export async function createVideoRecord(course, user, data) {
  const video = await videos.insert({ courseId: course.id, uploadedBy: user.id, ...data });
  await courses.mountVideo(course.id, video.id);
  scheduleProcessing(video);
  return video;
}

// FR-08：YouTube 連結；同一課程不得重複加入相同影片。
export async function addYoutubeVideo(user, courseId, { url, title, transcript } = {}) {
  const course = await requireManageableCourse(user, courseId);
  const id = parseYoutubeId(url);
  if (!id) throw badRequest('INVALID_YOUTUBE_URL', 'YouTube 網址無效', { field: 'url' });
  const dup = await videos.findDuplicateYoutube(course.id, id);
  if (dup) throw new AppError(409, 'DUPLICATE_VIDEO', '此課程已加入相同的 YouTube 影片');
  const cleanTitle = String(title ?? '').trim() || `YouTube 影片 ${id}`;
  if (cleanTitle.length > 100) throw badRequest('VALIDATION_ERROR', '影片標題不可超過 100 字', { field: 'title' });
  const video = await createVideoRecord(course, user, {
    title: cleanTitle,
    sourceType: VIDEO_SOURCE.YOUTUBE,
    sourceUrl: String(url).trim(),
    youtubeVideoId: id,
    startSec: parseStartSec(url),
    transcriptText: transcript ? String(transcript).slice(0, 200_000) : null,
  });
  return toDto(video, { manage: true });
}

const mountedCourses = (videoId) => courses.coursesMountingAny([videoId]);

// 影片的存取判斷：可管理任一掛載課程者，或對任一「已發布且有效修課」的掛載課程有存取權的學生（影片須已處理完成）。
export async function requireVideoAccess(user, videoId, { courseId } = {}) {
  const video = await loadVideo(videoId);
  let mounted = await mountedCourses(video.id);
  if (courseId) {
    if (!isId(String(courseId))) throw badRequest('VALIDATION_ERROR', 'courseId 格式不正確', { field: 'courseId' });
    mounted = mounted.filter((c) => sameId(c.id, courseId));
    if (!mounted.length) throw forbidden('FORBIDDEN', '影片不屬於此課程');
  }
  const manage = mounted.some((c) => canManageCourse(user, c));
  if (manage) return { video, courses: mounted, manage: true, course: mounted.find((c) => canManageCourse(user, c)) };
  if (user.role === ROLES.STUDENT && video.processing.status === PROCESSING.COMPLETED) {
    const pub = mounted.filter((c) => c.status === COURSE_STATUS.PUBLISHED);
    const enr = await enrollments.listByStudent(user.id, { courseIds: pub.map((c) => c.id), status: 'active' });
    const ok = pub.find((c) => enr.some((e) => sameId(e.courseId, c.id)));
    if (ok) return { video, courses: mounted, manage: false, course: ok };
  }
  throw forbidden('FORBIDDEN', '您沒有權限存取此影片');
}

export async function listCourseVideos(user, courseId) {
  const course = await loadCourse(courseId);
  const manage = canManageCourse(user, course);
  if (!manage) {
    const { studentCanAccess } = await import('./courseAccess.service.js');
    if (!(await studentCanAccess(user, course))) throw forbidden('FORBIDDEN', '您沒有權限存取此課程');
  }
  const rows = await videos.findMounted(course.id);
  const visible = manage ? rows : rows.filter((v) => v.processing.status === PROCESSING.COMPLETED);
  let mountMap = new Map();
  if (manage) {
    const cs = await courses.coursesMountingAny(visible.map((v) => v.id));
    for (const v of visible) mountMap.set(v.id, cs.filter((c) => c.videoIds.some((x) => sameId(x, v.id))).map((c) => ({ id: c.id, title: c.title })));
  }
  return visible.map((v) => toDto(v, { manage, mountedIn: mountMap.get(v.id) }));
}

export async function getVideo(user, videoId, opts) {
  const { video, manage, courses: mountedList } = await requireVideoAccess(user, videoId, opts);
  return toDto(video, { manage, mountedIn: manage ? mountedList.map((c) => ({ id: c.id, title: c.title })) : undefined });
}

// 逐字稿：權限與影片相同（教師可看自己課程的影片；學生需已修課、課程已發布且影片處理完成）。
export async function getTranscript(user, videoId, opts) {
  const { video } = await requireVideoAccess(user, videoId, opts);
  return listTranscript(video.id);
}

// FR-11：掛載至其他「可管理」的課程；呼叫者也必須能管理影片目前所屬的課程之一。
export async function mountVideo(user, videoId, courseId) {
  const { video } = await requireVideoAccess(user, videoId);
  const target = await requireManageableCourse(user, courseId);
  await courses.mountVideo(target.id, video.id);
  await clearFaqForCourses([target.id]);
  await recomputeCourseProgress(target.id);
  return getVideo(user, videoId);
}

// 解除掛載不刪除影片；影片至少屬於一門課程，故最後一門不可解除。
export async function unmountVideo(user, videoId, courseId) {
  const video = await loadVideo(videoId);
  const course = await requireManageableCourse(user, courseId);
  if (!course.videoIds.some((id) => sameId(id, video.id))) throw notFound('VIDEO_NOT_MOUNTED', '此影片未掛載在該課程');
  const mounted = await mountedCourses(video.id);
  if (mounted.length <= 1) throw new AppError(409, 'VIDEO_LAST_COURSE', '影片至少需屬於一門課程，要移除請直接刪除影片');
  await courses.unmountVideo(course.id, video.id);
  if (sameId(video.courseId, course.id)) {
    const other = mounted.find((c) => !sameId(c.id, course.id));
    await videos.patch(video.id, { courseId: other.id });
  }
  await clearFaqForCourses([course.id]);
  await recomputeCourseProgress(course.id);
  return { unmounted: true };
}

// FR-11 / NFR-11：刪除影片 = 先清 FAQ 快取（失敗則不刪）→ 移除片段 → 移出課程 → 刪檔 → 刪紀錄。
export async function deleteVideo(user, videoId) {
  const video = await loadVideo(videoId);
  const main = await courses.findById(video.courseId);
  const isOwner = main ? canManageCourse(user, main) : user.role === ROLES.ADMIN;
  if (!isOwner) throw forbidden('FORBIDDEN', '只有影片主課程的教師或管理員可以刪除影片');
  const mounted = await mountedCourses(video.id);
  try {
    await clearFaqForVideo(video.id);
  } catch {
    throw new AppError(500, 'FAQ_CACHE_CLEAR_FAILED', '清除常見問題快取失敗，影片未刪除，可安全重試');
  }
  await deleteSegments(video.id);
  await courses.unmountVideoEverywhere(video.id);
  await enrollments.clearWatched(video.id);
  if (video.youtubeVideoId && video.youtubeUpload?.status === 'uploaded') {
    try { await providers.youtube.setPrivacy(video.youtubeVideoId, 'private'); } catch { /* 盡力而為 */ }
  }
  if (video.filePath) fs.rm(video.filePath, { force: true }, () => {});
  await videos.remove(video.id);
  await Promise.all(mounted.map((c) => recomputeCourseProgress(c.id)));
  return { deleted: true };
}

// FR-12：開啟事件與 80% 完成。
export async function recordOpen(user, videoId, courseId) {
  const { video, course } = await requireVideoAccess(user, videoId, { courseId });
  if (user.role !== ROLES.STUDENT) return { recorded: false };
  await logEvent({ userId: user.id, courseId: course.id, event: 'video_open', metadata: { videoId: String(video.id) } });
  return { recorded: true };
}

export async function recordWatch(user, videoId, { courseId, percent } = {}) {
  if (user.role !== ROLES.STUDENT) throw forbidden('FORBIDDEN', '只有學生會記錄觀看進度');
  const { video, course } = await requireVideoAccess(user, videoId, { courseId });
  const enr = await enrollments.find(user.id, course.id, { activeOnly: true });
  if (!enr) throw forbidden('FORBIDDEN', '您沒有此課程的有效修課資格');
  const pct = Number(percent);
  if (!Number.isFinite(pct) || pct < 0 || pct > 100) throw badRequest('VALIDATION_ERROR', 'percent 必須介於 0 到 100', { field: 'percent' });
  if (pct < 80) return { counted: false, progress: enr.progress };
  // 原子標記：重複或併發呼叫只有第一次回傳 true
  const first = await enrollments.markWatched(enr.id, video.id);
  if (first) await logEvent({ userId: user.id, courseId: course.id, event: 'watch', metadata: { videoId: String(video.id) } });
  const fresh = await enrollments.findById(enr.id);
  const progress = computeProgress(fresh.watchedVideoIds, await completedVideoIds(course));
  await enrollments.patch(enr.id, { progress });
  return { counted: first, progress };
}

// 本機影片串流（支援 Range）。
export async function openStream(user, videoId) {
  const { video } = await requireVideoAccess(user, videoId);
  if (video.sourceType !== VIDEO_SOURCE.UPLOAD || !video.filePath || !fs.existsSync(video.filePath)) {
    throw notFound('VIDEO_FILE_NOT_FOUND', '找不到影片檔');
  }
  const ext = path.extname(video.filePath).toLowerCase();
  const type = ext === '.mov' ? 'video/quicktime' : ext === '.mkv' ? 'video/x-matroska' : 'video/mp4';
  return { path: video.filePath, size: fs.statSync(video.filePath).size, type };
}
