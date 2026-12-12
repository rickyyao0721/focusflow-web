import { createRouter } from '../utils/router.js';
import { wrap } from '../utils/http.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { videoUpload } from '../middleware/videoUpload.js';
import { ROLES } from '../constants/enums.js';
import { config } from '../config.js';
import { AppError } from '../utils/errors.js';
import * as c from '../controllers/short.controller.js';

const r = createRouter('/api');
const staff = requireRole(ROLES.TEACHER, ROLES.ADMIN);
// 手冊 7-4：功能未啟用時路由回 404。
const featureOn = (_req, _res, next) => (config.features.shortScript ? next() : next(new AppError(404, 'FEATURE_DISABLED', '短影音腳本功能未啟用')));
const tokenFromQuery = (req, _res, next) => {
  if (!req.headers.authorization && req.query.access_token) req.headers.authorization = `Bearer ${req.query.access_token}`;
  next();
};
const A = [authenticate, staff, featureOn];

r.get('/shorts', authenticate, requireRole(ROLES.STUDENT), wrap(c.wall));
r.post('/shorts/:assetId/view', authenticate, requireRole(ROLES.STUDENT), wrap(c.view));
r.get('/short-assets/:assetId/file', tokenFromQuery, authenticate, wrap(c.file));

r.get('/courses/:courseId/short-scripts/candidates', ...A, wrap(c.candidates));
r.get('/courses/:courseId/short-scripts', ...A, wrap(c.listScripts));
r.post('/courses/:courseId/short-scripts', ...A, wrap(c.createScript));
r.get('/courses/:courseId/short-assets', ...A, wrap(c.listAssets));
r.get('/short-scripts/:scriptId', ...A, wrap(c.getScript));
r.post('/short-scripts/:scriptId/generate', ...A, wrap(c.generate));
r.post('/short-scripts/:scriptId/review', ...A, wrap(c.reviewScript));
r.post('/short-scripts/:scriptId/assets', ...A, videoUpload.single('file'), wrap(c.uploadAsset));
r.get('/short-assets/:assetId', ...A, wrap(c.getAsset));
r.post('/short-assets/:assetId/review', ...A, wrap(c.reviewAsset));
r.post('/short-assets/:assetId/youtube-retry', ...A, wrap(c.retryUpload));
export default r.router;
