import { createRouter } from '../utils/router.js';
import { wrap } from '../utils/http.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { videoUpload } from '../middleware/videoUpload.js';
import { internalProcessingAuth } from '../middleware/internalAuth.js';
import { ROLES } from '../constants/enums.js';
import * as c from '../controllers/video.controller.js';

const r = createRouter('/api');
const staff = requireRole(ROLES.TEACHER, ROLES.ADMIN);
// <video> 標籤無法帶 Authorization 標頭，串流端點另接受 ?access_token=。
const tokenFromQuery = (req, _res, next) => {
  if (!req.headers.authorization && req.query.access_token) req.headers.authorization = `Bearer ${req.query.access_token}`;
  next();
};

r.get('/videos/:videoId/stream', tokenFromQuery, authenticate, wrap(c.stream));
r.post('/internal/videos/:videoId/start', internalProcessingAuth, wrap(c.internalStart));
r.post('/internal/videos/:videoId/complete', internalProcessingAuth, wrap(c.internalComplete));
r.post('/internal/videos/:videoId/fail', internalProcessingAuth, wrap(c.internalFail));

r.get('/courses/:courseId/videos', authenticate, wrap(c.listVideos));
r.post('/courses/:courseId/videos/youtube', authenticate, staff, wrap(c.addYoutube));
r.get('/courses/:courseId/video-batches', authenticate, staff, wrap(c.listBatches));
r.post('/courses/:courseId/video-batches', authenticate, staff, videoUpload.array('files', 10), wrap(c.createBatch));
r.get('/video-batches/:batchId', authenticate, staff, wrap(c.getBatch));
r.post('/video-batches/:batchId/items/:itemId/retry', authenticate, staff, wrap(c.retryBatchItem));
r.get('/courses/:courseId/faqs', authenticate, staff, wrap(c.faqList));
r.delete('/courses/:courseId/faqs', authenticate, staff, wrap(c.faqClear));
r.delete('/courses/:courseId/videos/:videoId', authenticate, staff, wrap(c.unmount));
r.get('/videos/:videoId/transcript', authenticate, wrap(c.transcript));
r.get('/videos/:videoId', authenticate, wrap(c.getVideo));
r.delete('/videos/:videoId', authenticate, staff, wrap(c.remove));
r.post('/videos/:videoId/mount', authenticate, staff, wrap(c.mount));
r.post('/videos/:videoId/retry', authenticate, staff, wrap(c.retry));
r.post('/videos/:videoId/youtube-retry', authenticate, staff, wrap(c.retryYoutube));
r.post('/videos/:videoId/open', authenticate, requireRole(ROLES.STUDENT), wrap(c.open));
r.post('/videos/:videoId/watch', authenticate, requireRole(ROLES.STUDENT), wrap(c.watch));
export default r.router;
