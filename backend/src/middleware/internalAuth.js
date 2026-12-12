import crypto from 'node:crypto';
import { config } from '../config.js';
import { unauthorized } from '../utils/errors.js';

// NFR-02：影片處理回報須驗證共享密鑰（常數時間比對）。
export function internalProcessingAuth(req, _res, next) {
  const given = Buffer.from(String(req.headers['x-processing-secret'] ?? ''));
  const want = Buffer.from(config.video.processingSecret);
  if (given.length !== want.length || !crypto.timingSafeEqual(given, want)) {
    return next(unauthorized('PROCESSING_SECRET_INVALID', '處理回報密鑰缺少或不正確'));
  }
  next();
}
