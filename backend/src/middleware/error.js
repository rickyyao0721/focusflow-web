import multer from 'multer';
import { AppError } from '../utils/errors.js';

export const notFoundHandler = (req, _res, next) => next(new AppError(404, 'NOT_FOUND', `找不到路徑 ${req.method} ${req.path}`));

// eslint-disable-next-line no-unused-vars
export function errorHandler(err, _req, res, _next) {
  if (err instanceof AppError) {
    return res.status(err.status).json({ success: false, error: { code: err.code, message: err.message, ...err.extra } });
  }
  if (err instanceof multer.MulterError) {
    const tooBig = err.code === 'LIMIT_FILE_SIZE';
    return res.status(tooBig ? 413 : 400).json({
      success: false,
      error: { code: tooBig ? 'IMAGE_TOO_LARGE' : 'UPLOAD_ERROR', message: tooBig ? '檔案大小超過上限' : '檔案上傳失敗' },
    });
  }
  if (err?.type === 'entity.parse.failed') {
    return res.status(400).json({ success: false, error: { code: 'INVALID_JSON', message: '請求內容不是有效的 JSON' } });
  }
  if (err?.name === 'ValidationError') {
    return res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: err.message } });
  }
  console.error(err);
  // NFR-06：失敗必須可判讀，不以成功訊息掩蓋；但不外洩內部細節。
  return res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: '系統發生錯誤，請稍後再試' } });
}
