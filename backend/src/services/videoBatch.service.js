import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import * as videoRepo from '../repositories/videos.repo.js';
import * as batchesRepo from '../repositories/videoBatches.repo.js';
import { PROCESSING, VIDEO_EXTENSIONS, VIDEO_SOURCE } from '../constants/enums.js';
import { config } from '../config.js';
import { AppError, badRequest, notFound } from '../utils/errors.js';
import { requireManageableCourse } from './courseAccess.service.js';
import { createVideoRecord } from './video.service.js';
import { retryProcessing } from './videoProcessing.service.js';

function sniffVideo(filePath, ext) {
  let head;
  try {
    const fd = fs.openSync(filePath, 'r');
    head = Buffer.alloc(16);
    fs.readSync(fd, head, 0, 16, 0);
    fs.closeSync(fd);
  } catch { return false; }
  if (ext === '.mkv') return head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3; // EBML
  return head.subarray(4, 8).toString('latin1') === 'ftyp'; // mp4 / mov
}

const pad = (n) => String(n).padStart(2, '0');
function newBatchId() {
  const d = new Date();
  const ts = `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}`;
  return `batch_${ts}_${crypto.randomBytes(4).toString('hex').slice(0, 7)}`;
}

const discard = (f) => { if (f?.path) fs.rm(f.path, { force: true }, () => {}); };
const parseJsonArray = (v) => { try { const a = JSON.parse(v); return Array.isArray(a) ? a : []; } catch { return []; } };

// 批次整體狀態由各項目與各影片的處理狀態推導，不另行維護，避免兩處矛盾。
export function deriveStatus(items, videoMap) {
  const uploaded = items.filter((i) => i.uploadStatus === 'uploaded');
  if (uploaded.length === 0) return 'failed';
  const states = uploaded.map((i) => videoMap.get(String(i.videoId))?.processing.status ?? PROCESSING.FAILED);
  if (states.some((s) => s === PROCESSING.QUEUED || s === PROCESSING.PROCESSING)) return 'processing';
  const okCount = states.filter((s) => s === PROCESSING.COMPLETED).length;
  if (okCount === items.length) return 'completed';
  return okCount === 0 ? 'failed' : 'partial';
}

async function toDto(batch) {
  const ids = batch.items.map((i) => i.videoId).filter(Boolean);
  const rows = await videoRepo.findByIds(ids);
  const map = new Map(rows.map((v) => [v.id, v]));
  const status = deriveStatus(batch.items, map);
  if (status !== batch.status) await batchesRepo.setStatus(batch.id, status);
  return {
    batchId: batch.batchId,
    courseId: String(batch.courseId),
    status,
    createdAt: batch.createdAt,
    items: batch.items.map((i) => {
      const v = i.videoId ? map.get(String(i.videoId)) : null;
      return {
        itemId: i.itemId, originalName: i.originalName, title: i.title,
        videoId: i.videoId ? String(i.videoId) : null,
        uploadStatus: i.uploadStatus, errorCode: i.errorCode, errorMessage: i.errorMessage,
        processingStatus: v ? v.processing.status : null,
        processingError: v?.processing.errorMessage ?? null,
        retryable: Boolean(v && v.processing.status === PROCESSING.FAILED),
      };
    }),
  };
}

// FR-09：一次最多 10 支；單項失敗不影響其他；已成功項目不回滾。
export async function createBatch(user, courseId, files = [], body = {}) {
  const course = await requireManageableCourse(user, courseId);
  if (!files.length) throw badRequest('VIDEO_BATCH_FILES_REQUIRED', '請至少選擇一支影片');
  if (files.length > config.video.batchMax) {
    files.forEach(discard);
    throw badRequest('VIDEO_BATCH_LIMIT_EXCEEDED', `一次最多上傳 ${config.video.batchMax} 支影片`);
  }
  const titles = parseJsonArray(body.titles);
  const transcripts = parseJsonArray(body.transcripts);
  const seen = await videoRepo.fileHashesInCourse(course.id);
  const items = [];
  for (let i = 0; i < files.length; i += 1) {
    const f = files[i];
    const name = Buffer.from(f.originalname || `video-${i + 1}`, 'latin1').toString('utf8');
    const ext = path.extname(name).toLowerCase();
    const title = String(titles[i] ?? '').trim().slice(0, 100) || path.basename(name, ext) || `影片 ${i + 1}`;
    const item = { itemId: `item_${i + 1}`, originalName: name, title, videoId: null };
    const fail = (code, msg, status = 'failed') => { discard(f); items.push({ ...item, uploadStatus: status, errorCode: code, errorMessage: msg }); };
    if (f.oversize) { fail('FILE_TOO_LARGE', `檔案超過 ${Math.round(config.video.maxBytes / 1024 / 1024)} MB 上限`); continue; }
    if (!VIDEO_EXTENSIONS.includes(ext)) { fail('INVALID_VIDEO_FILE', '僅支援 MP4、MOV、MKV 影片'); continue; }
    if (!f.size) { fail('INVALID_VIDEO_FILE', '檔案是空的'); continue; }
    if (!sniffVideo(f.path, ext)) { fail('INVALID_VIDEO_FILE', '檔案內容不是有效的影片格式或已損壞'); continue; }
    if (seen.has(f.hash)) { fail('DUPLICATE_VIDEO', '此課程已有相同的影片檔', 'duplicate'); continue; }
    seen.add(f.hash);
    const video = await createVideoRecord(course, user, {
      title, sourceType: VIDEO_SOURCE.UPLOAD, fileName: name, filePath: f.path, fileSize: f.size, fileHash: f.hash,
      transcriptText: transcripts[i] ? String(transcripts[i]).slice(0, 200_000) : null,
    });
    items.push({ ...item, videoId: video.id, uploadStatus: 'uploaded', errorCode: null, errorMessage: null });
  }
  const batch = await batchesRepo.create({ batchId: newBatchId(), courseId: course.id, createdBy: user.id, items, status: 'processing' });
  return toDto(batch);
}

export async function getBatch(user, batchId) {
  const batch = await batchesRepo.findByBatchId(String(batchId));
  if (!batch) throw notFound('VIDEO_BATCH_NOT_FOUND', '找不到批次');
  await requireManageableCourse(user, batch.courseId);
  return toDto(batch);
}

export async function listBatches(user, courseId) {
  const course = await requireManageableCourse(user, courseId);
  const rows = await batchesRepo.listByCourse(course.id, 30);
  return Promise.all(rows.map(toDto));
}

// 只有「已建立影片且處理失敗」的項目可重試；處理中回 409 VIDEO_BATCH_RETRY_IN_PROGRESS。
export async function retryItem(user, batchId, itemId) {
  const batch = await batchesRepo.findByBatchId(String(batchId));
  if (!batch) throw notFound('VIDEO_BATCH_NOT_FOUND', '找不到批次');
  await requireManageableCourse(user, batch.courseId);
  const item = batch.items.find((i) => i.itemId === itemId);
  if (!item) throw notFound('VIDEO_BATCH_ITEM_NOT_FOUND', '找不到批次項目');
  if (item.uploadStatus !== 'uploaded' || !item.videoId) {
    throw new AppError(409, 'VIDEO_BATCH_ITEM_NOT_RETRYABLE', '此項目沒有建立影片，請重新上傳該檔案');
  }
  const video = await videoRepo.findById(item.videoId);
  if (!video) throw notFound('VIDEO_NOT_FOUND', '影片已不存在');
  const s = video.processing.status;
  if (s === PROCESSING.QUEUED || s === PROCESSING.PROCESSING) throw new AppError(409, 'VIDEO_BATCH_RETRY_IN_PROGRESS', '此影片正在處理中');
  await retryProcessing(video.id);
  return toDto(await batchesRepo.findById(batch.id));
}

