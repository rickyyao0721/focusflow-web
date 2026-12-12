import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import multer from 'multer';
import { config } from '../config.js';

const here = path.dirname(fileURLToPath(import.meta.url));
export const uploadRoot = () => config.video.uploadDir || path.resolve(here, '../../uploads');
export const videoDir = () => { const d = path.join(uploadRoot(), 'videos'); fs.mkdirSync(d, { recursive: true }); return d; };

// 自訂儲存引擎：串流寫入磁碟並同時計算 SHA-256；單檔超過上限時丟棄該檔並標記 oversize，
// 不讓整批請求失敗（手冊 UC-03 E3：單項失敗不影響其他影片）。
class VideoStorage {
  _handleFile(_req, file, cb) {
    const ext = path.extname(file.originalname || '').toLowerCase().slice(0, 8);
    const p = path.join(videoDir(), `${crypto.randomUUID()}${ext}`);
    const out = fs.createWriteStream(p);
    const hash = crypto.createHash('sha256');
    let size = 0;
    let over = false;
    let done = false;
    const finish = (err, info) => { if (!done) { done = true; cb(err, info); } };
    file.stream.on('data', (chunk) => {
      size += chunk.length;
      if (over) return;
      if (size > config.video.maxBytes) {
        over = true;
        file.stream.unpipe(out);
        file.stream.resume(); // unpipe 會暫停串流；不繼續讀完，請求永遠不會結束
        out.destroy();
        fs.rm(p, { force: true }, () => {});
        return;
      }
      hash.update(chunk);
    });
    file.stream.on('error', (e) => finish(e));
    out.on('error', (e) => { if (!over) finish(e); });
    file.stream.on('end', () => { if (over) finish(null, { path: null, size, oversize: true }); });
    out.on('finish', () => finish(null, { path: p, size, hash: hash.digest('hex'), oversize: false }));
    file.stream.pipe(out);
  }

  _removeFile(_req, file, cb) {
    if (file.path) fs.rm(file.path, { force: true }, () => cb(null)); else cb(null);
  }
}

const uploader = multer({ storage: new VideoStorage(), limits: { files: config.video.batchMax + 20 } });

// 超過檔數等上傳錯誤時，先把剩餘的請求本體讀完丟棄再交給錯誤處理，
// 否則用戶端還在送資料、伺服器已回應，連線會卡住不結束。
const guard = (run) => (req, res, next) => run(req, res, (err) => {
  if (!err) return next();
  const done = () => next(err);
  if (req.readableEnded || req.complete) return done();
  req.on('end', done).on('error', done);
  req.resume();
});
export const videoUpload = {
  // 實際檔數上限由服務層判斷並回 400（multer 在超限時中止解析，進行中的檔案串流會卡住）
  array: (field, max = config.video.batchMax + 20) => guard(uploader.array(field, max)),
  single: (field) => guard(uploader.single(field)),
};
