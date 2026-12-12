import { useCallback, useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { get } from '../api/client.js';
import { ErrorState, Loading } from '../components/States.jsx';
import Player from '../components/Player.jsx';
import QAChat from '../components/QAChat.jsx';
import LineQR from '../components/LineQR.jsx';
import Transcript from '../components/Transcript.jsx';

// 單一章節的獨立頁面：左側影片 + 下方逐字稿，右側問答對話框。
export default function CourseChapter() {
  const { courseId, videoId } = useParams();
  const nav = useNavigate();
  const { state } = useLocation();
  const [course, setCourse] = useState(null);
  const [videos, setVideos] = useState(null);
  const [error, setError] = useState(null);
  const [seek, setSeek] = useState(state?.seek ?? null);
  const [time, setTime] = useState(0);
  const [cited, setCited] = useState(state?.cited ?? null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const [c, v] = await Promise.all([get(`/api/courses/${courseId}`), get(`/api/courses/${courseId}/videos`)]);
      setCourse(c.course); setVideos(v.items);
    } catch (e) { setError(e); }
  }, [courseId]);
  useEffect(() => { load(); }, [load]);

  // 切換章節（含從引用跳轉）時，各章節狀態獨立重置，或套用跳轉帶來的初始狀態
  useEffect(() => { setSeek(state?.seek ?? null); setCited(state?.cited ?? null); setTime(0); }, [videoId, state]);

  const base = `/app/courses/${courseId}`;
  const jump = (s, all = [s]) => {
    const c = { videoId: s.videoId, focus: s.chunkId, ids: all.filter((x) => x.videoId === s.videoId).map((x) => x.chunkId), n: Date.now() };
    const sk = { videoId: s.videoId, sec: s.startSec, n: Date.now() };
    if (s.videoId === videoId) { setCited(c); setSeek(sk); } else nav(`${base}/chapters/${s.videoId}`, { state: { cited: c, seek: sk } });
  };

  if (error) return <ErrorState error={error} onRetry={load} />;
  if (!course || !videos) return <Loading />;
  const idx = videos.findIndex((v) => v.id === videoId);
  const video = videos[idx];
  if (!video) return <ErrorState error={{ message: '找不到這個章節' }} onRetry={() => nav(base)} />;
  const prev = videos[idx - 1], next = videos[idx + 1];
  return (
    <>
      <p><Link to={base}>← 返回課程：{course.title}</Link></p>
      <h1>第 {idx + 1} 章　{video.title}</h1>
      <p className="muted">共 {videos.length} 章　·　整體觀看進度 {course.progress ?? 0}%</p>
      <div className="course-layout">
        <div>
          <Player key={video.id} video={video} courseId={courseId} seek={seek && seek.videoId === video.id ? seek : null} onTime={(t) => setTime(Math.floor(t))} onProgress={(p) => setCourse((c) => ({ ...c, progress: p.progress }))} />
          <Transcript key={video.id} video={video} courseId={courseId} time={time} cited={cited && cited.videoId === video.id ? cited : null} isYoutube={video.sourceType === 'youtube'} onSeek={(sec) => setSeek({ videoId: video.id, sec, n: Date.now() })} />
          <div className="row chapter-nav">
            {prev ? <Link className="btn" to={`${base}/chapters/${prev.id}`}>← 上一章：{prev.title}</Link> : <span />}
            {next ? <Link className="btn" to={`${base}/chapters/${next.id}`}>下一章：{next.title} →</Link> : null}
          </div>
        </div>
        <div><QAChat courseId={courseId} onJump={jump} /><LineQR courseId={courseId} /></div>
      </div>
    </>
  );
}
