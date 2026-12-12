import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, del, get, post } from '../api/client.js';
import { Empty, ErrorState, Loading } from '../components/States.jsx';
import { PROC_LABEL, fmtDate, fmtSize } from '../utils-format.js';

const MAX_FILES = 10;

function UploadBox({ courseId, onDone }) {
  const [files, setFiles] = useState([]);
  const [titles, setTitles] = useState([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const [batch, setBatch] = useState(null);
  const input = useRef(null);

  const pick = (e) => {
    const list = [...e.target.files].slice(0, MAX_FILES);
    setFiles(list); setTitles(list.map((f) => f.name.replace(/\.[^.]+$/, ''))); setBatch(null);
    if (e.target.files.length > MAX_FILES) setErr({ message: `一次最多 ${MAX_FILES} 支，已取前 ${MAX_FILES} 支` }); else setErr(null);
  };
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setErr(null);
    const form = new FormData();
    files.forEach((f) => form.append('files', f));
    form.append('titles', JSON.stringify(titles));
    try {
      const d = await api('POST', `/api/courses/${courseId}/video-batches`, { form });
      // NFR-07：檢查回傳筆數是否完整，不顯示假成功
      if (d.batch.items.length !== files.length) throw new Error('伺服器回傳的批次項目數量不符，請重新整理確認');
      setBatch(d.batch); setFiles([]); setTitles([]); input.current.value = ''; onDone();
    } catch (e2) { setErr(e2); } finally { setBusy(false); }
  };
  return (
    <form className="card" onSubmit={submit}>
      <h2>上傳本機影片</h2>
      <p className="muted small">MP4／MOV／MKV，單檔 500 MB 內，一次最多 {MAX_FILES} 支。單支失敗不影響其他影片。</p>
      <input ref={input} type="file" multiple accept=".mp4,.mov,.mkv,video/mp4,video/quicktime,video/x-matroska" onChange={pick} aria-label="選擇影片檔" />
      {files.length > 0 && (
        <table className="tbl"><thead><tr><th>檔案</th><th>大小</th><th>標題</th></tr></thead><tbody>
          {files.map((f, i) => (
            <tr key={f.name + i}><td>{f.name}</td><td>{fmtSize(f.size)}</td><td><input aria-label={`${f.name} 標題`} value={titles[i] ?? ''} maxLength={100} onChange={(e) => setTitles(titles.map((t, j) => (j === i ? e.target.value : t)))} /></td></tr>
          ))}
        </tbody></table>
      )}
      {err && <p className="err-msg" role="alert">{err.message}</p>}
      <button className="btn primary" disabled={busy || files.length === 0}>{busy ? '上傳中…' : files.length ? `上傳 ${files.length} 支` : '上傳'}</button>
      {batch && <BatchResult batch={batch} />}
    </form>
  );
}

function BatchResult({ batch }) {
  const bad = batch.items.filter((i) => i.uploadStatus !== 'uploaded');
  return (
    <div role="status" className="import-result">
      <p className={bad.length ? 'err-msg' : 'ok-msg'}>批次 {batch.batchId}：成功建立 {batch.items.length - bad.length} 支，{bad.length} 支未建立。</p>
      {bad.length > 0 && <ul>{bad.map((i) => <li key={i.itemId}>{i.originalName}：{i.errorMessage}</li>)}</ul>}
    </div>
  );
}

function YoutubeBox({ courseId, onDone }) {
  const [f, setF] = useState({ url: '', title: '', transcript: '' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const submit = async (e) => {
    e.preventDefault(); setBusy(true); setErr(null);
    try { await post(`/api/courses/${courseId}/videos/youtube`, f); setF({ url: '', title: '', transcript: '' }); onDone(); } catch (e2) { setErr(e2); } finally { setBusy(false); }
  };
  return (
    <form className="card" onSubmit={submit}>
      <h2>加入 YouTube 連結</h2>
      <label>網址<input required value={f.url} onChange={(e) => setF({ ...f, url: e.target.value })} placeholder="https://www.youtube.com/watch?v=…" /></label>
      <label>標題（選填）<input maxLength={100} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></label>
      <label><span>逐字稿（選填，每行一段，可用 <code>mm:ss 內容</code> 標時間）</span>
        <textarea rows={3} value={f.transcript} onChange={(e) => setF({ ...f, transcript: e.target.value })} />
      </label>
      <p className="muted small">目前語音轉錄為示範（mock）：有提供逐字稿時依其切分，供問答檢索；未提供則產生占位片段。</p>
      {err && <p className="err-msg" role="alert">{err.message}</p>}
      <button className="btn primary" disabled={busy}>{busy ? '加入中…' : '加入'}</button>
    </form>
  );
}

function VideoRow({ v, courses, courseId, onChange }) {
  const [err, setErr] = useState(null);
  const [target, setTarget] = useState('');
  const run = async (fn) => { setErr(null); try { await fn(); onChange(); } catch (e) { setErr(e.message); } };
  const others = courses.filter((c) => c.id !== courseId && !v.mountedIn?.some((m) => m.id === c.id));
  return (
    <li className="card course">
      <div className="row between">
        <h3>{v.title}</h3>
        <span className={`pill ${v.status}`}>{PROC_LABEL[v.status]}</span>
      </div>
      <p className="muted small">
        {v.sourceType === 'youtube' ? 'YouTube' : `本機檔案 ${fmtSize(v.fileSize)}`}　·　建立 {fmtDate(v.createdAt)}
        {v.mountedIn && <>　·　掛載於：{v.mountedIn.map((m) => m.title).join('、')}</>}
      </p>
      {v.status === 'failed' && <p className="err-msg">失敗原因：{v.processing?.errorMessage ?? '未知'}（{v.processing?.errorCode}）</p>}
      {v.youtubeUpload && <p className="muted small">YouTube 上傳：{v.youtubeUpload.status}{v.youtubeUpload.error ? `（${v.youtubeUpload.error}）` : ''}</p>}
      <div className="row">
        {v.status === 'failed' && <button className="btn" onClick={() => run(() => post(`/api/videos/${v.id}/retry`))}>重試處理</button>}
        {v.youtubeUpload?.status === 'failed' && <button className="btn" onClick={() => run(() => post(`/api/videos/${v.id}/youtube-retry`))}>重試 YouTube 上傳</button>}
        {others.length > 0 && (
          <>
            <select aria-label="掛載到其他課程" value={target} onChange={(e) => setTarget(e.target.value)}><option value="">掛載到其他課程…</option>{others.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}</select>
            <button className="btn" disabled={!target} onClick={() => run(async () => { await post(`/api/videos/${v.id}/mount`, { courseId: target }); setTarget(''); })}>掛載</button>
          </>
        )}
        {v.mountedIn?.length > 1 && <button className="btn" onClick={() => run(() => del(`/api/courses/${courseId}/videos/${v.id}`))}>從此課程解除掛載</button>}
        <button className="btn danger" onClick={() => window.confirm(`確定刪除「${v.title}」？片段、FAQ 快取與檔案會一併移除，無法復原。`) && run(() => del(`/api/videos/${v.id}`))}>刪除影片</button>
      </div>
      {err && <p className="err-msg" role="alert">{err}</p>}
    </li>
  );
}

function FaqPanel({ courseId }) {
  const [items, setItems] = useState(null);
  const [msg, setMsg] = useState(null);
  const load = useCallback(() => get(`/api/courses/${courseId}/faqs`).then((d) => setItems(d.items)).catch(() => setItems([])), [courseId]);
  useEffect(() => { load(); }, [load]);
  const clear = async () => { const d = await del(`/api/courses/${courseId}/faqs`); setMsg(`已清除 ${d.cleared} 筆`); load(); };
  return (
    <section className="card">
      <div className="row between"><h2>常見問題快取</h2><button className="btn" onClick={clear} disabled={!items?.length}>手動清除</button></div>
      <p className="muted small">無對話歷史且與既有問題相同的提問會直接回覆快取。影片刪除、重新處理完成、掛載或解除掛載時會自動清除。</p>
      {msg && <p className="ok-msg" role="status">{msg}</p>}
      {items && (items.length === 0 ? <Empty title="目前沒有快取" /> : (
        <table className="tbl"><thead><tr><th>問題</th><th>命中次數</th></tr></thead><tbody>{items.map((f) => <tr key={f.id}><td>{f.question}</td><td>{f.hitCount}</td></tr>)}</tbody></table>
      ))}
    </section>
  );
}

export default function CourseManage() {
  const { courseId } = useParams();
  const [course, setCourse] = useState(null);
  const [videos, setVideos] = useState(null);
  const [courses, setCourses] = useState([]);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    try {
      const [c, v, all] = await Promise.all([get(`/api/courses/${courseId}`), get(`/api/courses/${courseId}/videos`), get('/api/courses')]);
      setCourse(c.course); setVideos(v.items); setCourses(all.items); setError(null);
    } catch (e) { setError(e); }
  }, [courseId]);
  useEffect(() => { load(); }, [load]);
  // 處理中的影片每 3 秒重新整理（NFR-07：狀態可追蹤）
  const active = videos?.some((v) => v.status === 'queued' || v.status === 'processing');
  useEffect(() => {
    if (!active) return undefined;
    const t = setInterval(load, 3000);
    return () => clearInterval(t);
  }, [active, load]);

  if (error) return <ErrorState error={error} onRetry={load} />;
  if (!course || !videos) return <Loading />;
  return (
    <>
      <p><Link to="/app/courses">← 課程管理</Link></p>
      <h1>{course.title}：影片管理</h1>
      <p className="muted"><Link to={`/app/courses/${courseId}/shorts`}>短影音工作室</Link>　·　狀態：{course.status}</p>
      <div className="grid2"><UploadBox courseId={courseId} onDone={load} /><YoutubeBox courseId={courseId} onDone={load} /></div>
      <h2>影片（{videos.length}）{active && <span className="muted small">　自動更新中…</span>}</h2>
      {videos.length === 0 ? <Empty title="尚未加入影片" hint="上傳本機影片或加入 YouTube 連結。處理完成後學生會收到通知。" /> : <ul className="course-list">{videos.map((v) => <VideoRow key={v.id} v={v} courses={courses} courseId={courseId} onChange={load} />)}</ul>}
      <FaqPanel courseId={courseId} />
    </>
  );
}
