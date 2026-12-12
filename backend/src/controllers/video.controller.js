import fs from 'node:fs';
import { ok } from '../utils/http.js';
import * as videos from '../services/video.service.js';
import * as batches from '../services/videoBatch.service.js';
import * as processing from '../services/videoProcessing.service.js';
import * as youtube from '../services/youtubeUpload.service.js';
import * as faq from '../services/faq.service.js';

export const createBatch = async (req, res) => ok(res, { batch: await batches.createBatch(req.user, req.params.courseId, req.files ?? [], req.body ?? {}) }, 201);
export const listBatches = async (req, res) => ok(res, { items: await batches.listBatches(req.user, req.params.courseId) });
export const getBatch = async (req, res) => ok(res, { batch: await batches.getBatch(req.user, req.params.batchId) });
export const retryBatchItem = async (req, res) => ok(res, { batch: await batches.retryItem(req.user, req.params.batchId, req.params.itemId) });

export const addYoutube = async (req, res) => ok(res, { video: await videos.addYoutubeVideo(req.user, req.params.courseId, req.body ?? {}) }, 201);
export const listVideos = async (req, res) => ok(res, { items: await videos.listCourseVideos(req.user, req.params.courseId) });
export const getVideo = async (req, res) => ok(res, { video: await videos.getVideo(req.user, req.params.videoId, { courseId: req.query.courseId }) });
export const transcript = async (req, res) => ok(res, { items: await videos.getTranscript(req.user, req.params.videoId, { courseId: req.query.courseId }) });
export const mount = async (req, res) => ok(res, { video: await videos.mountVideo(req.user, req.params.videoId, req.body?.courseId) });
export const unmount = async (req, res) => ok(res, await videos.unmountVideo(req.user, req.params.videoId, req.params.courseId));
export const remove = async (req, res) => ok(res, await videos.deleteVideo(req.user, req.params.videoId));
export const retry = async (req, res) => {
  await videos.requireVideoAccess(req.user, req.params.videoId);
  const v = await processing.retryProcessing(req.params.videoId);
  ok(res, { video: videos.toDto(v, { manage: true }) });
};
export const retryYoutube = async (req, res) => {
  const { video, manage } = await videos.requireVideoAccess(req.user, req.params.videoId);
  if (!manage) throw (await import('../utils/errors.js')).forbidden('FORBIDDEN', '您沒有權限管理此影片');
  await youtube.retryYoutubeUpload(video);
  ok(res, { video: videos.toDto(await processing.loadVideo(video.id), { manage: true }) });
};
export const open = async (req, res) => ok(res, await videos.recordOpen(req.user, req.params.videoId, req.body?.courseId));
export const watch = async (req, res) => ok(res, await videos.recordWatch(req.user, req.params.videoId, req.body ?? {}));

export const stream = async (req, res) => {
  const f = await videos.openStream(req.user, req.params.videoId);
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
  res.set({ 'Content-Type': f.type, 'Accept-Ranges': 'bytes', 'Cache-Control': 'private, no-store' });
  if (range) {
    let start = range[1] === '' ? f.size - Number(range[2]) : Number(range[1]);
    let end = range[1] !== '' && range[2] !== '' ? Number(range[2]) : f.size - 1;
    if (!(start >= 0) || start > end || start >= f.size) { res.status(416).set('Content-Range', `bytes */${f.size}`).end(); return; }
    end = Math.min(end, f.size - 1);
    start = Math.max(start, 0);
    res.status(206).set({ 'Content-Range': `bytes ${start}-${end}/${f.size}`, 'Content-Length': end - start + 1 });
    fs.createReadStream(f.path, { start, end }).pipe(res);
    return;
  }
  res.set('Content-Length', f.size);
  fs.createReadStream(f.path).pipe(res);
};

export const faqList = async (req, res) => ok(res, { items: await faq.listFaqs(req.user, req.params.courseId) });
export const faqClear = async (req, res) => ok(res, await faq.manualClear(req.user, req.params.courseId));

// ---- 影片處理回報（Pipeline → 後端，以共享密鑰驗證）----
const dto = (r) => ({ video: videos.toDto(r.video, { manage: true }), replay: r.replay });
export const internalStart = async (req, res) => ok(res, dto(await processing.startProcessing(req.params.videoId)));
export const internalComplete = async (req, res) => ok(res, dto(await processing.completeProcessing(req.params.videoId, req.body ?? {})));
export const internalFail = async (req, res) => ok(res, dto(await processing.failProcessing(req.params.videoId, req.body ?? {})));
