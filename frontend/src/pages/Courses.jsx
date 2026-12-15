import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { del, get, patch, post } from '../api/client.js';
import { useAuth } from '../hooks/useAuth.jsx';
import { Empty, ErrorState, Loading } from '../components/States.jsx';
import EnrollmentManager from '../components/EnrollmentManager.jsx';

const STATUS_LABEL = { draft: '草稿', published: '已發布', archived: '封存' };

function StudentCourses({ items }) {
  if (items.length === 0) return <Empty title="目前沒有可存取的課程" hint="課程需由教師加入名單且已發布後才會出現在這裡。" />;
  return (
    <ul className="course-list">
      {items.map((c) => (
        <li key={c.id} className="card course">
          <h2><Link to={`/app/courses/${c.id}`}>{c.title}</Link></h2>
          <p className="muted">授課教師：{c.teacher?.name ?? '—'}</p>
          {c.description && <p>{c.description}</p>}
          <div className="progress" role="progressbar" aria-valuenow={c.progress} aria-valuemin={0} aria-valuemax={100} aria-label="觀看進度"><span style={{ width: `${c.progress}%` }} /></div>
          <p className="muted small">觀看進度 {c.progress}%</p>
          <Link className="btn primary" to={`/app/courses/${c.id}`}>進入課程</Link>
        </li>
      ))}
    </ul>
  );
}

function CourseForm({ isAdmin, teachers, onCreated }) {
  const [f, setF] = useState({ title: '', description: '', teacherId: '' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setErr(null);
    try {
      await post('/api/courses', { title: f.title, description: f.description, ...(isAdmin ? { teacherId: f.teacherId } : {}) });
      setF({ title: '', description: '', teacherId: f.teacherId });
      onCreated();
    } catch (e2) { setErr(e2.message); } finally { setBusy(false); }
  };
  return (
    <form className="card" onSubmit={submit}>
      <h2>建立課程</h2>
      <label>課程名稱<input required maxLength={100} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></label>
      <label>課程說明<textarea rows={2} maxLength={2000} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></label>
      {isAdmin && (
        <label>授課教師
          <select required value={f.teacherId} onChange={(e) => setF({ ...f, teacherId: e.target.value })}>
            <option value="">請選擇</option>
            {teachers.map((t) => <option key={t.id} value={t.id}>{t.name}（{t.email}）</option>)}
          </select>
        </label>
      )}
      {err && <p className="err-msg" role="alert">{err}</p>}
      <button className="btn primary" disabled={busy}>{busy ? '建立中…' : '建立（預設為草稿）'}</button>
    </form>
  );
}

function CourseRow({ course, isAdmin, teachers, onChange, onRoster }) {
  const [editing, setEditing] = useState(false);
  const [f, setF] = useState({ title: course.title, description: course.description, teacherId: String(course.teacherId) });
  const [err, setErr] = useState(null);
  const run = async (fn) => { setErr(null); try { await fn(); onChange(); } catch (e) { setErr(e.message); } };
  const save = (e) => { e.preventDefault(); run(async () => { await patch(`/api/courses/${course.id}`, { title: f.title, description: f.description, ...(isAdmin && f.teacherId !== String(course.teacherId) ? { teacherId: f.teacherId } : {}) }); setEditing(false); }); };
  const remove = () => {
    if (window.confirm(`確定刪除「${course.title}」？課程與全部修課紀錄將一併刪除，無法復原。`)) run(() => del(`/api/courses/${course.id}`));
  };
  return (
    <li className="card course">
      {editing ? (
        <form onSubmit={save}>
          <label>課程名稱<input required maxLength={100} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></label>
          <label>課程說明<textarea rows={2} maxLength={2000} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></label>
          {isAdmin && (
            <label>授課教師
              <select required value={f.teacherId} onChange={(e) => setF({ ...f, teacherId: e.target.value })}>
                {!teachers.some((t) => String(t.id) === f.teacherId) && <option value={f.teacherId}>{course.teacher?.name ?? '目前教師'}（非教師帳號，請改選）</option>}
                {teachers.map((t) => <option key={t.id} value={t.id}>{t.name}（{t.email}）</option>)}
              </select>
            </label>
          )}
          <div className="row"><button className="btn primary">儲存</button><button type="button" className="btn" onClick={() => setEditing(false)}>取消</button></div>
        </form>
      ) : (
        <>
          <div className="row between">
            <h2>{course.title}</h2>
            <span className={`pill ${course.status}`}>{STATUS_LABEL[course.status]}</span>
          </div>
          <p className="muted small">授課教師：{course.teacher?.name ?? '—'}　·　有效修課 {course.enrollmentCount} 人　·　影片 {course.videoCount} 支</p>
          {course.description && <p>{course.description}</p>}
          <div className="row">
            <label className="inline">狀態
              <select value={course.status} onChange={(e) => run(() => patch(`/api/courses/${course.id}`, { status: e.target.value }))}>
                {Object.entries(STATUS_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            </label>
            <Link className="btn" to={`/app/courses/${course.id}/manage`}>影片管理</Link>
            <button className="btn" onClick={() => onRoster(course)}>修課名單</button>
            <button className="btn" onClick={() => setEditing(true)}>編輯</button>
            <button className="btn danger" onClick={remove}>刪除</button>
          </div>
        </>
      )}
      {err && <p className="err-msg" role="alert">{err}</p>}
    </li>
  );
}

export default function Courses() {
  const { user } = useAuth();
  const isAdmin = user.role === 'admin';
  const isStaff = user.role !== 'student';
  const [items, setItems] = useState(null);
  const [teachers, setTeachers] = useState([]);
  const [error, setError] = useState(null);
  const [roster, setRoster] = useState(null);

  const load = useCallback(async () => {
    setError(null);
    try { setItems((await get('/api/courses')).items); } catch (e) { setError(e); }
  }, []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (isAdmin) get('/api/admin/teachers').then((d) => setTeachers(d.items)).catch(() => {}); }, [isAdmin]);

  return (
    <>
      <h1>{isStaff ? '課程管理' : '我的課程'}</h1>
      {isStaff && <CourseForm isAdmin={isAdmin} teachers={teachers} onCreated={load} />}
      {!items && !error && <Loading />}
      {error && <ErrorState error={error} onRetry={load} />}
      {items && (isStaff
        ? (items.length === 0 ? <Empty title="尚未建立課程" hint="建立課程、加入修課名單並發布後，學生才看得到。" />
          : <ul className="course-list">{items.map((c) => <CourseRow key={c.id} course={c} isAdmin={isAdmin} teachers={teachers} onChange={load} onRoster={setRoster} />)}</ul>)
        : <StudentCourses items={items} />)}
      {roster && <EnrollmentManager course={roster} onClose={() => setRoster(null)} onChanged={load} />}
    </>
  );
}
