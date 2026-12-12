import crypto from 'node:crypto';
import { config } from '../config.js';
import { AppError, unauthorized } from '../utils/errors.js';

// NFR-02：以 Channel Secret 對「原始 body」做 HMAC-SHA256 驗簽。
export function verifyLineSignature(req, _res, next) {
  const secret = config.line.channelSecret;
  if (!secret) return next(new AppError(500, 'LINE_NOT_CONFIGURED', 'LINE 尚未設定 Channel Secret'));
  const sig = req.headers['x-line-signature'];
  if (!sig) return next(unauthorized('LINE_SIGNATURE_MISSING', '缺少 LINE 簽章'));
  const want = crypto.createHmac('sha256', secret).update(req.rawBody ?? Buffer.alloc(0)).digest();
  let given;
  try { given = Buffer.from(String(sig), 'base64'); } catch { given = Buffer.alloc(0); }
  if (given.length !== want.length || !crypto.timingSafeEqual(given, want)) {
    return next(unauthorized('LINE_SIGNATURE_INVALID', 'LINE 簽章不正確'));
  }
  next();
}
