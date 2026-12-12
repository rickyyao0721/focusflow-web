import { useCallback, useEffect, useRef, useState } from 'react';
import { del, get, post } from '../api/client.js';
import { Empty, ErrorState, Loading } from './States.jsx';
import { parseRoster } from '../utils-roster.js';

const MAX = 200;

function ImportBox({ courseId, onDone }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const [result, setResult] = useState(null);
  const fileRef = useRef(null);
  const rows = parseRoster(text);

  const onFile = async (e) => {
    const f = e.target.files?.[0];
    if (f) setText(await f.text());
    e.target.value = '';
  };
  const submit = async () => {
    setBusy(true); setErr(null); setResult(null);
    try {
      const d = await post(`/api/courses/${courseId}/enrollments/import`, { rows });
      setResult(d);
      setText('');
      onDone();
    } catch (e) { setErr(e.message); } finally { setBusy(false); }
  };
  return (
    <section aria-label="匯入名單" className="subcard">
      <h3>匯入名單</h3>
      <p className="muted small">每行一位：<code>姓名,Email,學號,學校,科系</code>（學校、科系可省略；可貼上或選擇 CSV 檔，最多 {MAX} 筆）。尚無帳號者會自動建立學生帳號，<strong>初始密碼為學號</strong>，請提醒學生登入後修改。</p>
      <textarea rows={5} aria-label="名單內容" value={text} onChange={(e) => setText(e.target.value)} placeholder={'王小明,s001@school.edu,11246001,國立臺灣大學,資訊工程學系'} />
      <div className="row">
        <input ref={fileRef} type="file" accept=".csv,.txt,text/csv" onChange={onFile} hidden />
        <button type="button" className="btn" onClick={() => fileRef.current.click()}>選擇檔案</button>
        <button type="button" className="btn primary" disabled={busy || rows.length === 0 || rows.length > MAX} onClick={submit}>
          {busy ? '匯入中…' : `匯入 ${rows.length} 筆`}
        </button>
        {rows.length > MAX && <span className="err-msg">超過 {MAX} 筆，請分批匯入</span>}
      </div>
      {err && <p className="err-msg" role="alert">{err}</p>}
      {result && (
        <div role="status" className="import-result">
          <p className="ok-msg">已加入修課 {result.enrolled.length} 人（其中新建帳號 {result.created.length} 人），略過 {result.skipped.length} 列。</p>
          {result.skipped.length > 0 && (
            <table className="tbl"><thead><tr><th>列</th><th>Email</th><th>略過原因</th></tr></thead>
              <tbody>{result.skipped.map((s) => <tr key={s.row}><td>{s.row}</td><td>{s.email || '—'}</td><td>{s.reason}</td></tr>)}</tbody></table>
          )}
        </div>
      )}
    </section>
  );
}

export default function EnrollmentManager({ course, onClose, onChanged }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [email, setEmail] = useState('');
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try { setData(await get(`/api/courses/${course.id}/enrollments`)); } catch (e) { setError(e); }
  }, [course.id]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    const h = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [onClose]);

  const refresh = async () => { await load(); onChanged?.(); };
  const assign = async (e) => {
    e.preventDefault();
    setBusy(true); setMsg(null);
    try {
      await post(`/api/courses/${course.id}/enrollments`, { email });
      setEmail(''); setMsg({ ok: true, text: '已指派修課' });
      await refresh();
    } catch (err) { setMsg({ ok: false, text: err.message }); } finally { setBusy(false); }
  };
  const revoke = async (item) => {
    if (!window.confirm(`確定撤銷 ${item.name} 的修課資格？（紀錄會保留）`)) return;
    setMsg(null);
    try { await del(`/api/courses/${course.id}/enrollments/${item.studentId}`); await refresh(); } catch (err) { setMsg({ ok: false, text: err.message }); }
  };

  return (
    <div className="overlay" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal wide" role="dialog" aria-modal="true" aria-labelledby="enr-title">
        <div className="row between"><h2 id="enr-title">修課名單：{course.title}</h2><button className="btn" onClick={onClose}>關閉</button></div>
        <form className="row assign" onSubmit={assign}>
          <input type="email" required aria-label="學生完整 Email" placeholder="以學生完整 Email 指派" value={email} onChange={(e) => setEmail(e.target.value)} />
          <button className="btn primary" disabled={busy}>指派</button>
        </form>
        {msg && <p className={msg.ok ? 'ok-msg' : 'err-msg'} role="alert">{msg.text}</p>}
        {!data && !error && <Loading />}
        {error && <ErrorState error={error} onRetry={load} />}
        {data && (data.items.length === 0
          ? <Empty title="尚無修課學生" hint="可用 Email 指派，或在下方匯入名單" />
          : (
            <table className="tbl">
              <caption className="muted small">有效 {data.activeCount} 人，共 {data.items.length} 筆紀錄</caption>
              <thead><tr><th>姓名</th><th>Email</th><th>學校</th><th>科系</th><th>狀態</th><th>進度</th><th /></tr></thead>
              <tbody>
                {data.items.map((i) => (
                  <tr key={i.id} className={i.status === 'revoked' ? 'revoked' : ''}>
                    <td>{i.name}</td><td>{i.email}</td><td>{i.school ?? '—'}</td><td>{i.department ?? '—'}</td>
                    <td>{i.status === 'active' ? '有效' : '已撤銷'}{i.isActiveAccount === false && '（帳號停用）'}</td>
                    <td>{i.progress}%</td>
                    <td>{i.status === 'active' && <button className="link" onClick={() => revoke(i)}>撤銷</button>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ))}
        <ImportBox courseId={course.id} onDone={refresh} />
      </div>
    </div>
  );
}
