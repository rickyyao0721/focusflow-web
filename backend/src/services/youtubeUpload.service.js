import fs from 'node:fs';
import * as videos from '../repositories/videos.repo.js';
import { config } from '../config.js';
import { VIDEO_SOURCE } from '../constants/enums.js';
import { AppError } from '../utils/errors.js';
import { providers } from '../providers/index.js';

// 手冊 7-4-9：以條件更新搶佔（null → uploading）避免重複上傳；retrySafe=false 時不自動重試。
const claim = async (video) =>
  (await videos.claimYoutubeUpload(video.id, { firstAttempt: true })) || (await videos.claimYoutubeUpload(video.id, { firstAttempt: false }));

async function doUpload(video) {
  try {
    const res = await providers.youtube.uploadUnlisted({ title: video.title, filePath: video.filePath });
    await videos.patch(video.id, { youtubeVideoId: res.youtubeVideoId, videoUrl: res.url, ytStatus: 'uploaded', ytUploadedAt: new Date(), ytError: null });
    return 'uploaded';
  } catch (e) {
    const fresh = await videos.findById(video.id);
    const attempts = fresh.youtubeUpload?.attemptCount ?? 1;
    const safe = Boolean(e?.retrySafe) && attempts < config.video.youtubeMaxAttempts;
    await videos.patch(video.id, {
      ytStatus: 'failed',
      ytError: String(e?.message || '上傳失敗').slice(0, 300),
      ytFailedAt: new Date(),
      ytRetrySafe: safe,
      ytNextRetryAt: safe ? new Date(Date.now() + 2 ** attempts * 60_000) : null,
    });
    return 'failed';
  }
}

export async function maybeAutoUpload(video) {
  if (!config.video.youtubeUploadEnabled) return null;
  if (video.sourceType !== VIDEO_SOURCE.UPLOAD || video.youtubeVideoId) return null;
  if (!video.filePath || !fs.existsSync(video.filePath)) return null;
  if (!(await claim(video))) return null;
  return doUpload(video);
}

// 手動重試：依序回 409 ALREADY_COMPLETED、RETRY_NOT_ALLOWED、RETRY_UNSAFE、RETRY_LIMIT_REACHED。
export async function retryYoutubeUpload(video) {
  const yt = video.youtubeUpload;
  if (video.youtubeVideoId || yt?.status === 'uploaded') throw new AppError(409, 'YOUTUBE_UPLOAD_ALREADY_COMPLETED', '此影片已上傳至 YouTube');
  if (!yt || yt.status !== 'failed') throw new AppError(409, 'YOUTUBE_UPLOAD_RETRY_NOT_ALLOWED', '目前狀態不可重試上傳');
  if (!yt.retrySafe) throw new AppError(409, 'YOUTUBE_UPLOAD_RETRY_UNSAFE', '影片可能已送出，請先到 YouTube Studio 確認後再處理，以免產生重複影片');
  if (yt.attemptCount >= config.video.youtubeMaxAttempts) throw new AppError(409, 'YOUTUBE_UPLOAD_RETRY_LIMIT_REACHED', '已達重試次數上限');
  if (!video.filePath || !fs.existsSync(video.filePath)) throw new AppError(409, 'VIDEO_SOURCE_MISSING', '本機來源檔已不存在，請重新上傳影片');
  if (!(await claim(video))) throw new AppError(409, 'YOUTUBE_UPLOAD_RETRY_NOT_ALLOWED', '目前狀態不可重試上傳');
  return doUpload(video);
}
