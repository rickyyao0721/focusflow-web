import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { get } from '../api/client.js';
import { Empty, ErrorState, Loading } from '../components/States.jsx';
import { fmtTime } from '../utils-format.js';

// 課程頁＝章節目錄；每個章節是獨立頁面（CourseChapter）。新增章節只需在課程加入影片。
export default function CourseStudent() {
  const { courseId } = useParams();
  const [course, setCourse] = useState(null);
  const [videos, setVideos] = useState(null);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const [c, v] = await Promise.all([get(`/api/courses/${courseId}`), get(`/api/courses/${courseId}/videos`)]);
      setCourse(c.course); setVideos(v.items);
    } catch (e) { setError(e); }
  }, [courseId]);
  useEffect(() => { load(); }, [load]);

  if (error) return <ErrorState error={error} onRetry={load} />;
  if (!course || !videos) return <Loading />;
  return (
    <>
      <p><Link to="/app/courses">← 我的課程</Link></p>
      <h1>{course.title}</h1>
      <p className="muted">授課教師：{course.teacher?.name ?? '—'}　·　觀看進度 {course.progress ?? 0}%</p>
      <div className="progress" role="progressbar" aria-valuenow={course.progress ?? 0} aria-valuemin={0} aria-valuemax={100} aria-label="觀看進度"><span style={{ width: `${course.progress ?? 0}%` }} /></div>
      {course.description && <p>{course.description}</p>}
      {videos.length === 0 ? <Empty title="目前沒有可觀看的影片" hint="教師加入並處理完成的影片會出現在這裡，完成時會通知你。" /> : (
        <>
          <h2>章節</h2>
          <ol className="vlist" aria-label="章節清單">
            {videos.map((v, i) => (
              <li key={v.id}><Link className="vitem chapter-link" to={`/app/courses/${courseId}/chapters/${v.id}`}>第 {i + 1} 章　{v.title}{v.durationSec ? <span className="muted small">　{fmtTime(v.durationSec)}</span> : null}</Link></li>
            ))}
          </ol>
        </>
      )}
    </>
  );
}
