import fs from 'node:fs';
import path from 'node:path';
import * as assetsRepo from '../repositories/shortAssets.repo.js';
import * as scripts from '../repositories/shortScripts.repo.js';
import * as courses from '../repositories/courses.repo.js';
import { REJECT_REASONS, SCRIPT_STATUS, ROLES } from '../constants/enums.js';
import { config } from '../config.js';
import { AppError, badRequest, forbidden, notFound } from '../utils/errors.js';
import { isId } from '../utils/ids.js';
import { providers } from '../providers/index.js';
import { requireManageableCourse, accessibleCourseIdsForStudent, canManageCourse, loadCourse, studentCanAccess } from './courseAccess.service.js';
import { createNotification } from './notification.service.js';
import { loadScript, assertTransition } from './shortScript.service.js';
import { logEvent } from './usageLog.service.js';

const dto = (a, extra = {}) => ({
  id: String(a.id), courseId: String(a.courseId), sourceScriptId: String(a.sourceScriptId), sourceVersion: a.sourceVersion,
  title: a.title, description: a.description, status: a.status, reviewStatus: a.reviewStatus,
  reviewReasons: a.reviewReasons, generationVersion: a.generationVersion, reviewedGenerationVersion: a.reviewedGenerationVersion,
  reviewedAt: a.reviewedAt, disclosure: { aiGenerated: a.disclosure.aiGenerated, consent: a.disclosure.consent, confirmedAt: a.disclosure.confirmedAt },
  youtube: { status: a.youtube.status, error: a.youtube.error, attemptCount: a.youtube.attemptCount, retrySafe: a.youtube.retrySafe },
  youtubeVideoId: a.youtubeVideoId ?? null, youtubeUrl: a.youtubeUrl, youtubePrivacy: a.youtubePrivacy, youtubeAvailability: a.youtubeAvailability,
  playbackUrl: a.filePath ? `/api/short-assets/${a.id}/file` : null,
  publishedAt: a.publishedAt, createdAt: a.createdAt, ...extra,
});

function sniffVideo(p) {
  try {
    const fd = fs.openSync(p, 'r'); const b = Buffer.alloc(16); fs.readSync(fd, b, 0, 16, 0); fs.closeSync(fd);
    return b.subarray(4, 8).toString('latin1') === 'ftyp' || (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3);
  } catch { return false; }
}
const truthy = (v) => v === true || ['true', '1', 'on', 'yes'].includes(String(v).toLowerCase());
const discard = (f) => { if (f?.path) fs.rm(f.path, { force: true }, () => {}); };

async function loadAsset(user, id) {
  if (!isId(String(id))) throw notFound('SHORT_ASSET_NOT_FOUND', '找不到成品');
  const a = await assetsRepo.findById(id);
  if (!a) throw notFound('SHORT_ASSET_NOT_FOUND', '找不到成品');
  if (!a.courseId) throw notFound('SHORT_ASSET_NOT_FOUND', '找不到成品');
  await requireManageableCourse(user, a.courseId);
  return a;
}

async function uploadToYoutube(asset) {
  asset.youtube.attemptCount += 1;
  asset.youtube.status = 'uploading';
  try {
    const r = await providers.youtube.uploadUnlisted({ title: asset.title, filePath: asset.filePath });
    Object.assign(asset, { youtubeVideoId: r.youtubeVideoId, youtubeUrl: r.url, youtubePrivacy: 'unlisted', youtubeAvailability: 'available' });
    Object.assign(asset.youtube, { status: 'uploaded', error: null, uploadedAt: new Date(), retrySafe: false });
  } catch (e) {
    // 可能已送出影片資料時不自動重試，須先人工確認 YouTube 頻道（避免重複影片）。
    Object.assign(asset.youtube, { status: 'failed', error: String(e?.message || '上傳失敗').slice(0, 300), retrySafe: Boolean(e?.retrySafe) });
    asset.youtubeAvailability = 'unavailable';
  }
}

// 核准且 YouTube 上傳完成、已確認揭露，才標記為已發布並把腳本標為 approved。
async function maybePublish(asset) {
  if (asset.reviewStatus !== 'approved' || asset.youtube.status !== 'uploaded' || !asset.disclosure.aiGenerated || !asset.disclosure.consent) return false;
  if (asset.status === 'published') return true;
  asset.status = 'published';
  asset.publishedAt = new Date();
  const script = await scripts.findById(asset.sourceScriptId);
  if (script && script.status !== SCRIPT_STATUS.APPROVED && script.status !== SCRIPT_STATUS.DISMISSED) {
    assertTransition(script, SCRIPT_STATUS.APPROVED);
    script.status = SCRIPT_STATUS.APPROVED;
    await scripts.save(script);
  }
  return true;
}

// FR-22：教師上傳於系統外製作完成的成品；必須確認 AI 揭露與同意；以不公開方式上傳 YouTube 供預覽。
export async function uploadAsset(user, scriptId, file, body = {}) {
  try {
    const script = await loadScript(user, scriptId);
    if (!file) throw badRequest('FILE_REQUIRED', '請選擇成品影片檔', { field: 'file' });
    if (!truthy(body.aiDisclosure) || !truthy(body.consent)) throw badRequest('DISCLOSURE_REQUIRED', '請確認 AI 揭露與同意事項後再上傳', { field: 'aiDisclosure' });
    if (![SCRIPT_STATUS.GENERATED, SCRIPT_STATUS.APPROVED, SCRIPT_STATUS.CHANGES_REQUESTED].includes(script.status) || !script.versions.length) {
      throw new AppError(409, 'SHORT_SCRIPT_STATE_INVALID', '腳本尚未生成或已放棄，不能上傳成品');
    }
    if (file.oversize) throw new AppError(413, 'FILE_TOO_LARGE', `檔案超過 ${Math.round(config.video.maxBytes / 1024 / 1024)} MB 上限`);
    if (!['.mp4', '.mov', '.mkv'].includes(path.extname(file.originalname || '').toLowerCase()) || !file.size || !sniffVideo(file.path)) {
      throw badRequest('INVALID_VIDEO_FILE', '成品需為有效的 MP4、MOV 或 MKV 影片');
    }
    const title = String(body.title ?? '').trim().slice(0, 100) || script.topic;
    let asset = await assetsRepo.findOpenByScript(script.id);
    if (asset?.status === 'published') throw new AppError(409, 'SHORT_ASSET_ALREADY_PUBLISHED', '此腳本的成品已上架，不能重新上傳');
    const disclosure = { aiGenerated: true, consent: true, confirmedBy: user.id, confirmedAt: new Date() };
    if (asset) {
      // 重新上傳（尚未上架）：換代並清除審核結果。
      discard({ path: asset.filePath });
      Object.assign(asset, {
        filePath: file.path, fileSize: file.size, fileHash: file.hash, title, description: String(body.description ?? '').slice(0, 500), disclosure,
        generationVersion: asset.generationVersion + 1, reviewStatus: 'pending', reviewReasons: [], reviewedBy: null, reviewedAt: null, status: 'draft',
        sourceVersion: script.versions.length, youtubeVideoId: null, youtubeUrl: null, youtubePrivacy: 'unknown', youtubeAvailability: 'pending',
      });
      asset.youtube = { status: null, error: null, attemptCount: 0, retrySafe: false };
    } else {
      asset = await assetsRepo.create({
        courseId: script.courseId, sourceScriptId: script.id, sourceVersion: script.versions.length, filePath: file.path, fileSize: file.size, fileHash: file.hash,
        title, description: String(body.description ?? '').slice(0, 500), disclosure, uploadedBy: user.id,
      });
    }
    await uploadToYoutube(asset);
    return dto(await assetsRepo.save(asset));
  } catch (e) {
    if (e) discard(file);
    throw e;
  }
}

export async function listAssets(user, courseId) {
  const course = await requireManageableCourse(user, courseId);
  return (await assetsRepo.listByCourse(course.id)).map((a) => dto(a));
}
export async function getAsset(user, id) { return dto(await loadAsset(user, id)); }

// 審核：送出的版本必須等於目前版本，且該版本尚未審核；退回必須附原因。
export async function reviewAsset(user, id, { decision, generationVersion, reasons, note } = {}) {
  const a = await loadAsset(user, id);
  if (!['approve', 'reject'].includes(decision)) throw badRequest('VALIDATION_ERROR', 'decision 只能是 approve 或 reject', { field: 'decision' });
  if (Number(generationVersion) !== a.generationVersion) throw new AppError(409, 'SHORT_ASSET_REVIEW_STALE', '成品版本已變更，請重新載入後再審核');
  if (a.reviewedGenerationVersion === a.generationVersion) throw new AppError(409, 'SHORT_ASSET_REVIEW_CONFLICT', '此版本已審核過');
  const clean = (Array.isArray(reasons) ? reasons : []).map((r) => ({ code: r?.code, note: String(r?.note ?? '').slice(0, 300) }));
  if (decision === 'reject') {
    if (!clean.length) throw badRequest('REJECT_REASON_REQUIRED', '退回時必須至少選擇一項原因', { field: 'reasons' });
    if (clean.some((r) => !REJECT_REASONS.includes(r.code))) throw badRequest('VALIDATION_ERROR', '退回原因代碼不正確', { field: 'reasons' });
  }
  Object.assign(a, {
    reviewStatus: decision === 'approve' ? 'approved' : 'rejected', reviewedBy: user.id, reviewedAt: new Date(),
    reviewReasons: decision === 'reject' ? clean : [], reviewedGenerationVersion: a.generationVersion,
  });
  a.reviewHistory.push({ generationVersion: a.generationVersion, decision, reasons: clean, note: String(note ?? '').slice(0, 500), reviewedBy: user.id, reviewedAt: new Date() });
  if (decision === 'reject') {
    const script = a.sourceScriptId ? await scripts.findById(a.sourceScriptId) : null;
    if (script && script.status !== SCRIPT_STATUS.DISMISSED && script.status !== SCRIPT_STATUS.CHANGES_REQUESTED) {
      assertTransition(script, SCRIPT_STATUS.CHANGES_REQUESTED);
      script.status = SCRIPT_STATUS.CHANGES_REQUESTED;
      const v = script.versions.at(-1);
      if (v) Object.assign(v, { feedback: clean.map((r) => `${r.code}${r.note ? `：${r.note}` : ''}`).join('；'), feedbackType: clean.some((r) => r.code === 'content_error') ? 'retrieval' : 'narrative', reviewedBy: user.id, reviewedAt: new Date() });
      await scripts.save(script);
    }
    if (a.youtubeVideoId) { try { await providers.youtube.setPrivacy(a.youtubeVideoId, 'private'); a.youtubePrivacy = 'private'; } catch { /* 盡力而為 */ } }
    a.status = 'draft';
    if (script?.createdBy) {
      await createNotification({
        recipientId: script.createdBy, source: 'short_asset_rejected', title: '短影音成品被退回',
        content: `《${a.title}》已被退回：${clean.map((r) => r.code).join('、')}。請修改後重新上傳。`,
        courseIds: [a.courseId], scriptId: script.id, dedupeKey: `short_asset_rejected:${a.id}:${a.generationVersion}`,
      });
    }
  } else {
    await maybePublish(a);
  }
  return dto(await assetsRepo.save(a));
}

// YouTube 上傳失敗後的人工重試；僅在確定可安全重試時允許。完成後若已核准會補做上架。
export async function retryUpload(user, id) {
  const a = await loadAsset(user, id);
  if (a.youtube.status === 'uploaded') throw new AppError(409, 'YOUTUBE_UPLOAD_ALREADY_COMPLETED', '成品已上傳至 YouTube');
  if (a.youtube.status !== 'failed') throw new AppError(409, 'YOUTUBE_UPLOAD_RETRY_NOT_ALLOWED', '目前狀態不可重試上傳');
  if (!a.youtube.retrySafe) throw new AppError(409, 'YOUTUBE_UPLOAD_RETRY_UNSAFE', '影片可能已送出，請先到 YouTube 頻道確認後再處理，以免產生重複影片');
  if (!a.filePath || !fs.existsSync(a.filePath)) throw new AppError(409, 'SHORT_ASSET_FILE_MISSING', '成品檔已遺失，請重新上傳');
  await uploadToYoutube(a);
  await maybePublish(a);
  return dto(await assetsRepo.save(a));
}

export async function openFile(user, id) {
  if (!isId(String(id))) throw notFound('SHORT_ASSET_NOT_FOUND', '找不到成品');
  const a = await assetsRepo.findById(id);
  if (!a || !a.courseId || !a.filePath || !fs.existsSync(a.filePath)) throw notFound('SHORT_ASSET_NOT_FOUND', '找不到成品檔');
  const course = await loadCourse(a.courseId);
  let allowed = canManageCourse(user, course);
  if (!allowed && user.role === ROLES.STUDENT && a.status === 'published' && a.youtubeAvailability === 'available') allowed = Boolean(await studentCanAccess(user, course));
  if (!allowed) throw forbidden('FORBIDDEN', '您沒有權限觀看此成品');
  return { path: a.filePath, size: fs.statSync(a.filePath).size, type: 'video/mp4' };
}

// FR-20：學生短影音牆：有效修課 × 課程已發布 × 成品已發布且 YouTube 可播放；依發布時間新到舊，游標分頁。
function decodeCursor(token) {
  if (!token) return null;
  const m = /^(\d{10,16})_([0-9a-f-]{36})$/.exec(Buffer.from(String(token), 'base64url').toString());
  if (!m) throw badRequest('INVALID_PAGE_TOKEN', '分頁游標格式不正確');
  return { at: new Date(Number(m[1])), id: m[2] };
}
export async function listStudentShorts(user, { cursor, limit = 10 } = {}) {
  const cur = decodeCursor(cursor);
  const size = Math.min(Math.max(parseInt(limit, 10) || 10, 1), 30);
  const ids = await accessibleCourseIdsForStudent(user.id);
  if (!ids.length) return { items: [], nextToken: null };
  const rows = await assetsRepo.wall(ids, cur, size + 1);
  const page = rows.slice(0, size);
  const cMap = new Map((await courses.findByIds([...new Set(page.map((r) => r.courseId))])).map((c) => [c.id, c.title]));
  const last = page.at(-1);
  return {
    items: page.map((a) => ({
      id: String(a.id), title: a.title, description: a.description, courseId: String(a.courseId), courseTitle: cMap.get(a.courseId) ?? null,
      youtubeVideoId: a.youtubeVideoId, youtubeUrl: a.youtubeUrl, playbackUrl: a.filePath ? `/api/short-assets/${a.id}/file` : null, publishedAt: a.publishedAt,
    })),
    nextToken: rows.length > size ? Buffer.from(`${last.publishedAt.getTime()}_${last.id}`).toString('base64url') : null,
  };
}

export async function recordView(user, id) {
  const a = isId(String(id)) ? await assetsRepo.findById(id) : null;
  if (!a || !a.courseId || a.status !== 'published') throw notFound('SHORT_ASSET_NOT_FOUND', '找不到短影音');
  const course = await loadCourse(a.courseId);
  if (!(await studentCanAccess(user, course))) throw forbidden('FORBIDDEN', '您沒有權限觀看此短影音');
  await logEvent({ userId: user.id, courseId: a.courseId, event: 'clip_view', metadata: { assetId: String(a.id) } });
  return { recorded: true };
}

// 課程刪除：該課程尚未封存的成品全部改為 archived 並保留封存前狀態與課程快照。
export async function archiveCourseAssets(course, user) {
  const rows = await assetsRepo.listOfCourseNotArchived(course.id);
  for (const a of rows) {
    a.statusBeforeArchive = a.status; a.status = 'archived'; a.archivedAt = new Date(); a.archiveReason = 'course_deleted';
    if (a.youtubeVideoId) { try { await providers.youtube.setPrivacy(a.youtubeVideoId, 'private'); a.youtubePrivacy = 'private'; } catch { /* 盡力 */ } }
    await assetsRepo.save(a);
  }
  void user;
  return rows.length;
}
