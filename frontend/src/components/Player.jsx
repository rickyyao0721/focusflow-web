import { useEffect, useRef } from 'react';
import { authedUrl, post } from '../api/client.js';

// 本機影片：自動回報開啟與 80% 完成（同一影片只計一次，由後端去重）。
// YouTube 影片因跨站 iframe 無法取得播放進度，提供手動「已看完」按鈕。
export default function Player({ video, courseId, seek, onProgress, onTime: onTick }) {
  const ref = useRef(null);
  const reported = useRef(false);

  useEffect(() => {
    reported.current = false;
    post(`/api/videos/${video.id}/open`, { courseId }).catch(() => {});
  }, [video.id, courseId]);

  useEffect(() => {
    if (seek && ref.current) { ref.current.currentTime = seek.sec; ref.current.play?.().catch(() => {}); }
  }, [seek]);

  const report = async (percent) => {
    try { onProgress?.(await post(`/api/videos/${video.id}/watch`, { courseId, percent })); } catch { /* 下次再試 */ }
  };
  const onTime = (e) => {
    const v = e.currentTarget;
    onTick?.(v.currentTime);
    if (!reported.current && v.duration > 0 && v.currentTime / v.duration >= 0.8) { reported.current = true; report(Math.round((v.currentTime / v.duration) * 100)); }
  };

  if (video.sourceType === 'youtube') {
    const start = seek && seek.videoId === video.id ? Math.floor(seek.sec) : video.startSec || 0;
    return (
      <div>
        <div className="player">
          <iframe key={`${video.id}-${start}`} title={video.title} src={`https://www.youtube.com/embed/${video.youtubeVideoId}?start=${start}${seek ? '&autoplay=1' : ''}`} allow="autoplay; encrypted-media" allowFullScreen />
        </div>
        <div className="row">
          <button className="btn" onClick={() => report(100)}>我已看完這支影片</button>
          <a className="small" href={`https://www.youtube.com/watch?v=${video.youtubeVideoId}${start ? `&t=${start}s` : ''}`} target="_blank" rel="noreferrer">無法播放？在 YouTube 開啟 ↗</a>
        </div>
        <span className="muted small">　（YouTube 無法自動偵測進度，看完請按此鈕）</span>
      </div>
    );
  }
  return (
    <div className="player">
      <video ref={ref} key={video.id} controls preload="metadata" src={authedUrl(`/api/videos/${video.id}/stream`)} onTimeUpdate={onTime} onEnded={() => { if (!reported.current) { reported.current = true; report(100); } }}>
        您的瀏覽器不支援影片播放。
      </video>
    </div>
  );
}
