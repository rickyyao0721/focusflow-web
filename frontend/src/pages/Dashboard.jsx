import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth.jsx';
import { get, post } from '../api/client.js';
import { Empty, ErrorState, Loading } from '../components/States.jsx';
import { AdminOverview } from './Admin.jsx';
import { fmtDate, PROC_LABEL } from '../utils-format.js';

function AnnouncementForm() {
  const [f, setF] = useState({ title: '', content: '', urgent: false });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setMsg(null);
    try {
      const d = await post('/api/admin/announcements', f);
      setMsg({ ok: true, text: `已發送給 ${d.recipients} 位學生` });
      setF({ title: '', content: '', urgent: false });
    } catch (err) { setMsg({ ok: false, text: err.message }); } finally { setBusy(false); }
  };
  return (
    <form className="card" onSubmit={submit}>
      <h2>系統公告</h2>
      <label>標題<input required maxLength={120} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></label>
      <label>內容<textarea required rows={4} maxLength={2000} value={f.content} onChange={(e) => setF({ ...f, content: e.target.value })} /></label>
      <label className="check"><input type="checkbox" checked={f.urgent} onChange={(e) => setF({ ...f, urgent: e.target.checked })} />標示為緊急</label>
      {msg && <p className={msg.ok ? 'ok-msg' : 'err-msg'} role="alert">{msg.text}</p>}
      <button className="btn primary" disabled={busy}>{busy ? '發送中…' : '發送給所有學生'}</button>
    </form>
  );
}

const Stat = ({ v, l }) => <div className="stat"><strong>{v}</strong><span>{l}</span></div>;
const EVENT = { login: '登入', watch: '看完影片', video_open: '開啟影片', ask: '提問', clip_view: '看短影音', short_script_generate: '生成腳本' };

function StudentBoard({ d }) {
  const s = d.summary;
  return (
    <>
      <section className="stat-grid">
        <Stat v={s.courseCount} l="修課中的課程" /><Stat v={`${s.averageProgress}%`} l="平均進度" /><Stat v={s.watchableVideos} l="可觀看影片" /><Stat v={s.questionsAsked} l="累計提問" />
        <Stat v={`${s.qaUsage.remaining}/${s.qaUsage.dailyLimit}`} l="今日剩餘提問" /><Stat v={s.unreadNotifications} l="未讀通知" />
      </section>
      <section className="card wide">
        <h2>我的課程</h2>
        {d.courses.length === 0 ? <Empty title="還沒有可存取的課程" hint="需由教師加入名單且課程已發布。" /> : (
          <ul className="plain">{d.courses.map((c) => (
            <li key={c.id}><Link to={`/app/courses/${c.id}`}>{c.title}</Link>
              <div className="progress" role="progressbar" aria-valuenow={c.progress} aria-valuemin={0} aria-valuemax={100} aria-label={`${c.title} 進度`}><span style={{ width: `${c.progress}%` }} /></div></li>
          ))}</ul>
        )}
      </section>
      <section className="card wide"><h2>近期活動</h2>
        {d.recentActivity.length === 0 ? <Empty title="還沒有活動" /> : <ul className="plain">{d.recentActivity.map((a, i) => <li key={i}>{fmtDate(a.at)}　{EVENT[a.event] ?? a.event}{a.courseTitle ? `　《${a.courseTitle}》` : ''}</li>)}</ul>}
      </section>
    </>
  );
}

function TeacherBoard({ d }) {
  const vp = d.videoProcessing;
  return (
    <>
      <section className="stat-grid">
        <Stat v={d.courses.length} l="我的課程" /><Stat v={vp.completed} l="處理完成影片" /><Stat v={vp.queued + vp.processing} l="處理中" /><Stat v={vp.failed} l="處理失敗" />
        <Stat v={d.questionsLast7Days.answered ?? 0} l="近 7 天已回答" /><Stat v={d.questionsLast7Days.no_match ?? 0} l="近 7 天資料不足" />
      </section>
      {vp.failed > 0 && <p className="err-msg" role="alert">有 {vp.failed} 支影片處理失敗，請到各課程的「影片管理」重試。</p>}
      <section className="card wide"><h2>課程</h2>
        {d.courses.length === 0 ? <Empty title="尚未建立課程" hint={<Link to="/app/courses">前往建立</Link>} /> : (
          <table className="tbl"><thead><tr><th>課程</th><th>狀態</th><th>影片</th><th>修課</th><th>平均進度</th><th /></tr></thead><tbody>
            {d.courses.map((c) => <tr key={c.id}><td>{c.title}</td><td>{c.status}</td><td>{c.videoCount}</td><td>{c.enrollmentCount}</td><td>{c.averageProgress}%</td><td><Link to={`/app/courses/${c.id}/manage`}>影片管理</Link></td></tr>)}
          </tbody></table>
        )}
      </section>
      <section className="card wide"><h2>學生提問熱點</h2>
        {d.hotQuestions.length === 0 ? <Empty title="還沒有提問" /> : (
          <table className="tbl"><thead><tr><th>問題</th><th>次數</th><th>資料不足</th><th>課程</th></tr></thead><tbody>
            {d.hotQuestions.map((h) => <tr key={h.question}><td>{h.question}</td><td>{h.count}</td><td>{h.noMatch}</td><td>{h.courseTitle}</td></tr>)}
          </tbody></table>
        )}
        <p className="muted small">「資料不足」偏高代表影片內容可能沒涵蓋這個問題，可考慮補充教材。</p>
      </section>
    </>
  );
}

export default function Dashboard() {
  const { user } = useAuth();
  const [d, setD] = useState(null);
  const [error, setError] = useState(null);
  const load = useCallback(async () => { setError(null); try { setD(await get('/api/me/dashboard')); } catch (e) { setError(e); } }, []);
  useEffect(() => { load(); }, [load]);
  return (
    <>
      <h1>你好，{user.name}</h1>
      {error && <ErrorState error={error} onRetry={load} />}
      {!d && !error && <Loading />}
      {d?.role === 'student' && <StudentBoard d={d} />}
      {d?.role === 'teacher' && <TeacherBoard d={d} />}
      {d?.role === 'admin' && <><AdminOverview stats={d.stats} systemStatus={d.systemStatus} /><AnnouncementForm /></>}
    </>
  );
}
void PROC_LABEL;
