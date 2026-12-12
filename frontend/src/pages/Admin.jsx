import { useCallback, useEffect, useState } from 'react';
import { api, fetchBlobUrl, get, patch, post } from '../api/client.js';
import { useAuth } from '../hooks/useAuth.jsx';
import { Empty, ErrorState, Loading } from '../components/States.jsx';
import { PROC_LABEL, fmtDate, fmtSize } from '../utils-format.js';

const ROLE = { student: '學生', teacher: '教師', admin: '管理員' };
const SVC = { database: '資料庫', aiQa: 'AI 問答', lineBot: 'LINE Bot', sttPipeline: '語音轉文字 Pipeline', youtubeUpload: 'YouTube 自動上傳' };
const SVC_STATE = { ready: '正常', mock: '模擬（非正式）', unconfigured: '未設定', down: '異常', disabled: '未啟用' };
const EVENT = { login: '登入', watch: '看完影片', video_open: '開啟影片', ask: '提問', clip_view: '看短影音', short_script_generate: '生成腳本' };

export function AdminOverview({ stats, systemStatus }) {
  const [events, setEvents] = useState(null);
  useEffect(() => { get('/api/admin/events?limit=15').then((d) => setEvents(d.items)).catch(() => setEvents([])); }, []);
  const q = stats.questions;
  return (
    <>
      <section className="card wide">
        <h2>系統服務狀態 <span className={`pill ${systemStatus.overall}`}>{{ ready: '就緒', incomplete: '部分為模擬/未設定', degraded: '有服務異常' }[systemStatus.overall]}</span></h2>
        <table className="tbl"><tbody>
          {Object.entries(systemStatus.services).map(([k, s]) => <tr key={k}><td>{SVC[k]}</td><td><span className={`pill st-${s.status}`}>{SVC_STATE[s.status]}</span></td><td className="muted small">{s.detail}</td></tr>)}
        </tbody></table>
        <p className="muted small">模擬（mock）的測試結果不得視為正式驗收（NFR-12）。</p>
      </section>
      <section className="stat-grid">
        {[['學生（啟用）', stats.users.activeStudents], ['教師', stats.users.teacher], ['課程（已發布）', `${stats.courses.published}/${stats.courses.draft + stats.courses.published + stats.courses.archived}`],
          ['影片（完成）', `${stats.videos.completed}/${Object.values(stats.videos).reduce((a, b) => a + b, 0)}`], ['有效修課', stats.enrollments], ['提問總數', q.total], ['快取命中率', `${q.cacheHitRate}%`], ['資料不足', q.no_match]].map(([l, v]) => (
          <div key={l} className="stat"><strong>{v}</strong><span>{l}</span></div>
        ))}
      </section>
      <section className="card wide">
        <h2>近 7 天提問</h2>
        {stats.questionsLast7Days.length === 0 ? <Empty title="尚無資料" /> : (
          <div className="bars" role="img" aria-label="近 7 天每日提問數">
            {stats.questionsLast7Days.map((d) => <div key={d.date} className="bar" title={`${d.date}：${d.count}`}><span style={{ height: `${Math.max(8, (d.count / Math.max(...stats.questionsLast7Days.map((x) => x.count))) * 100)}%` }}>{d.count}</span><small>{d.date.slice(5)}</small></div>)}
          </div>
        )}
      </section>
      <section className="card wide">
        <h2>事件分布與近期事件</h2>
        <p className="small">{Object.entries(stats.events).map(([k, n]) => `${EVENT[k] ?? k} ${n}`).join('　·　') || '尚無事件'}</p>
        {!events ? <Loading /> : events.length === 0 ? <Empty title="尚無事件" /> : (
          <table className="tbl"><thead><tr><th>時間</th><th>事件</th><th>使用者</th><th>課程</th></tr></thead><tbody>
            {events.map((e) => <tr key={e.id}><td>{fmtDate(e.at)}</td><td>{EVENT[e.event] ?? e.event}</td><td>{e.user?.name ?? '—'}</td><td>{e.course?.title ?? '—'}</td></tr>)}
          </tbody></table>
        )}
      </section>
    </>
  );
}

export function AdminUsers() {
  const { user: me } = useAuth();
  const [q, setQ] = useState('');
  const [role, setRole] = useState('');
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [msg, setMsg] = useState(null);
  const load = useCallback(async () => {
    try { setData(await get(`/api/admin/users?limit=100&query=${encodeURIComponent(q)}${role ? `&role=${role}` : ''}`)); setError(null); } catch (e) { setError(e); }
  }, [q, role]);
  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t); }, [load]);
  const upd = async (u, body) => {
    setMsg(null);
    try { await patch(`/api/admin/users/${u.id}`, body); await load(); } catch (e) { setMsg(e.message); load(); }
  };
  return (
    <>
      <h1>使用者管理</h1>
      <div className="row"><input aria-label="搜尋姓名、Email、學校或科系" placeholder="搜尋姓名、Email、學校或科系" value={q} onChange={(e) => setQ(e.target.value)} /><select aria-label="角色" value={role} onChange={(e) => setRole(e.target.value)}><option value="">全部角色</option>{Object.entries(ROLE).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
      {msg && <p className="err-msg" role="alert">{msg}</p>}
      {error && <ErrorState error={error} onRetry={load} />}
      {!data && !error && <Loading />}
      {data && (data.items.length === 0 ? <Empty title="找不到使用者" /> : (
        <table className="tbl"><thead><tr><th>姓名</th><th>Email</th><th>學校</th><th>科系</th><th>角色</th><th>啟用</th></tr></thead><tbody>
          {data.items.map((u) => (
            <tr key={u.id}>
              <td><input aria-label={`${u.email} 姓名`} defaultValue={u.name} onBlur={(e) => e.target.value.trim() && e.target.value !== u.name && upd(u, { name: e.target.value })} /></td>
              <td>{u.email}</td>
              <td><input aria-label={`${u.email} 學校`} maxLength={100} defaultValue={u.school ?? ''} onBlur={(e) => e.target.value.trim() !== (u.school ?? '') && upd(u, { school: e.target.value })} /></td>
              <td><input aria-label={`${u.email} 科系`} maxLength={100} defaultValue={u.department ?? ''} onBlur={(e) => e.target.value.trim() !== (u.department ?? '') && upd(u, { department: e.target.value })} /></td>
              <td><select aria-label={`${u.email} 角色`} value={u.role} disabled={u.id === me.id} onChange={(e) => upd(u, { role: e.target.value })}>{Object.entries(ROLE).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></td>
              <td><label className="check"><input type="checkbox" checked={u.isActive} disabled={u.id === me.id} onChange={(e) => upd(u, { isActive: e.target.checked })} />{u.isActive ? '啟用' : '停用'}</label></td>
            </tr>
          ))}
        </tbody></table>
      ))}
    </>
  );
}

export function AdminVideos() {
  const [status, setStatus] = useState('');
  const [items, setItems] = useState(null);
  const [error, setError] = useState(null);
  const load = useCallback(async () => { try { setItems((await get(`/api/admin/videos${status ? `?status=${status}` : ''}`)).items); setError(null); } catch (e) { setError(e); } }, [status]);
  useEffect(() => { load(); }, [load]);
  const retry = async (v) => { try { await api('POST', `/api/videos/${v.id}/retry`); } catch (e) { window.alert(e.message); } load(); };
  const remove = async (v) => { if (window.confirm(`確定刪除「${v.title}」？`)) { try { await api('DELETE', `/api/videos/${v.id}`); } catch (e) { window.alert(e.message); } load(); } };
  return (
    <>
      <h1>影片管理</h1>
      <select aria-label="處理狀態" value={status} onChange={(e) => setStatus(e.target.value)}><option value="">全部狀態</option>{Object.entries(PROC_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
      {error && <ErrorState error={error} onRetry={load} />}
      {!items && !error && <Loading />}
      {items && (items.length === 0 ? <Empty title="沒有影片" /> : (
        <table className="tbl"><thead><tr><th>標題</th><th>課程</th><th>來源</th><th>狀態</th><th>大小</th><th /></tr></thead><tbody>
          {items.map((v) => <tr key={v.id}><td>{v.title}</td><td>{v.courseTitle}</td><td>{v.sourceType}</td><td>{PROC_LABEL[v.status]}{v.errorMessage ? `（${v.errorMessage}）` : ''}</td><td>{fmtSize(v.fileSize)}</td>
            <td>{v.status === 'failed' && <button className="link" onClick={() => retry(v)}>重試</button>}　<button className="link" onClick={() => remove(v)}>刪除</button></td></tr>)}
        </tbody></table>
      ))}
    </>
  );
}

const FB_STATUS = { open: '待處理', in_progress: '處理中', resolved: '已解決', closed: '已關閉' };
const SEVERITY = { blocking: '完全卡住', partial: '部分受影響', minor: '小問題' };

function Shot({ feedbackId, att }) {
  const [url, setUrl] = useState(null);
  useEffect(() => { let u; fetchBlobUrl(`/api/admin/feedback/${feedbackId}/attachments/${att.id}`).then((x) => { u = x; setUrl(x); }).catch(() => {}); return () => u && URL.revokeObjectURL(u); }, [feedbackId, att.id]);
  return url ? <a href={url} target="_blank" rel="noreferrer"><img className="shot" src={url} alt="使用者截圖" /></a> : <span className="muted small">載入截圖…</span>;
}

export function AdminFeedback() {
  const [status, setStatus] = useState('');
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [open, setOpen] = useState(null);
  const [note, setNote] = useState('');
  const load = useCallback(async () => { try { setData(await get(`/api/admin/feedback${status ? `?status=${status}` : ''}`)); setError(null); } catch (e) { setError(e); } }, [status]);
  useEffect(() => { load(); }, [load]);
  const save = async (f, body) => { try { const d = await patch(`/api/admin/feedback/${f.id}`, body); setOpen(d.feedback); await load(); } catch (e) { window.alert(e.message); } };
  return (
    <>
      <h1>問題回報</h1>
      <select aria-label="處理狀態" value={status} onChange={(e) => setStatus(e.target.value)}><option value="">全部</option>{Object.entries(FB_STATUS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
      {error && <ErrorState error={error} onRetry={load} />}
      {!data && !error && <Loading />}
      {data && (data.items.length === 0 ? <Empty title="沒有回報" /> : (
        <ul className="course-list">
          {data.items.map((f) => (
            <li key={f.id} className="card course wide">
              <div className="row between"><strong>{f.category}　·　{SEVERITY[f.severity]}</strong><span className="pill">{FB_STATUS[f.status]}</span></div>
              <p className="muted small">{f.user?.name}（{f.user?.email}，{ROLE[f.role]}）　·　{fmtDate(f.createdAt)}{f.courseVideoName ? `　·　${f.courseVideoName}` : ''}</p>
              <p>{f.description}</p>
              <button className="link" onClick={() => { setOpen(open?.id === f.id ? null : f); setNote(f.adminNote ?? ''); }}>{open?.id === f.id ? '收合' : '檢視／處理'}</button>
              {open?.id === f.id && (
                <div className="subcard">
                  {f.attachments.length > 0 && <div className="row">{f.attachments.map((a) => <Shot key={a.id} feedbackId={f.id} att={a} />)}</div>}
                  <label>處理狀態<select value={open.status} onChange={(e) => save(f, { status: e.target.value })}>{Object.entries(FB_STATUS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
                  <label>備註<textarea rows={2} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} /></label>
                  <button className="btn" onClick={() => save(f, { adminNote: note })}>儲存備註</button>
                </div>
              )}
            </li>
          ))}
        </ul>
      ))}
    </>
  );
}

const PROVIDER_LABEL = { mock: '模擬（不呼叫外部 AI，僅供測試）', gemini: 'Google Gemini' };

export function AdminAi() {
  const [data, setData] = useState(null);
  const [form, setForm] = useState(null);
  const [error, setError] = useState(null);
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);
  const [test, setTest] = useState(null);
  const load = useCallback(async () => {
    try { const d = await get('/api/admin/ai-settings'); setData(d); setForm(d.settings); setError(null); } catch (e) { setError(e); }
  }, []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (!data?.reindex?.running) return undefined;
    const t = setInterval(async () => { try { setData(await get('/api/admin/ai-settings')); } catch { /* 下次再試 */ } }, 3000);
    return () => clearInterval(t);
  }, [data?.reindex?.running]);
  const run = async (fn, ok) => {
    setBusy(true); setMsg(null); setError(null);
    try { await fn(); if (ok) setMsg(ok); } catch (e) { setError(e); } finally { setBusy(false); }
  };
  if (error && !data) return <ErrorState error={error} onRetry={load} />;
  if (!data) return <Loading />;
  const opts = (cur, kind = 'generate') => {
    const list = data.models.filter((m) => m.kind === kind);
    return list.some((m) => m.id === cur) || !cur ? list : [{ id: cur, displayName: cur }, ...list];
  };
  const save = () => run(async () => { const d = await api('PUT', '/api/admin/ai-settings', { body: form }); setData(d); setForm(d.settings); }, '已儲存，立即生效');
  return (
    <>
      <h1>AI 模型設定</h1>
      <p className="muted">在這裡切換問答與短影音腳本使用的模型。金鑰只存在伺服器環境變數，不會顯示或經過瀏覽器。</p>
      {error && <p className="error" role="alert">{error.message}</p>}
      {msg && <p className="ok" role="status">{msg}</p>}
      <div className="card">
        <p>目前實際使用：<strong>{data.effectiveProvider === 'gemini' ? 'Google Gemini' : '模擬'}</strong>　·　金鑰：{data.keyConfigured ? '已設定' : <span className="error">未設定</span>}</p>
        <label>供應商
          <select value={form.provider} onChange={(e) => setForm({ ...form, provider: e.target.value })}>
            {data.providers.map((p) => <option key={p} value={p}>{PROVIDER_LABEL[p]}</option>)}
          </select>
        </label>
        <label>問答模型（學生提問）
          <select value={form.answerModel} onChange={(e) => setForm({ ...form, answerModel: e.target.value })}>
            {opts(form.answerModel).map((m) => <option key={m.id} value={m.id}>{m.displayName === m.id ? m.id : `${m.displayName}（${m.id}）`}</option>)}
          </select>
        </label>
        <label>腳本模型（短影音腳本）
          <select value={form.scriptModel} onChange={(e) => setForm({ ...form, scriptModel: e.target.value })}>
            {opts(form.scriptModel).map((m) => <option key={m.id} value={m.id}>{m.displayName === m.id ? m.id : `${m.displayName}（${m.id}）`}</option>)}
          </select>
        </label>
        <label>轉錄模型（影片語音轉文字）
          <select value={form.transcribeModel} onChange={(e) => setForm({ ...form, transcribeModel: e.target.value })}>
            {opts(form.transcribeModel).map((m) => <option key={m.id} value={m.id}>{m.displayName === m.id ? m.id : `${m.displayName}（${m.id}）`}</option>)}
          </select>
        </label>
        <label>向量模型（問答語意檢索）
          <select value={form.embeddingModel} onChange={(e) => setForm({ ...form, embeddingModel: e.target.value })}>
            {opts(form.embeddingModel, 'embed').map((m) => <option key={m.id} value={m.id}>{m.displayName === m.id ? m.id : `${m.displayName}（${m.id}）`}</option>)}
          </select>
        </label>
        {data.modelsError && <p className="error small">{data.modelsError}</p>}
        <div className="row">
          <button className="btn" disabled={busy} onClick={save}>儲存並套用</button>
          <button className="link" disabled={busy || !data.keyConfigured} onClick={() => run(async () => { const r = await post('/api/admin/ai-settings/refresh-models'); setData({ ...data, models: r.items, modelsError: r.error }); }, '已更新模型清單')}>重新取得模型清單</button>
          <button className="link" disabled={busy || !data.keyConfigured} onClick={() => run(async () => setTest(await post('/api/admin/ai-settings/test')))}>測試目前設定</button>
        </div>
        <div className="subcard">
          <strong>向量索引</strong>
          <p className="muted small">更換向量模型或供應商後，既有影片的逐字稿向量需要重建，問答才會找得到內容（重建時也會清除舊的 FAQ 快取）。</p>
          {data.reindex?.running && <p role="status">重建中：{data.reindex.done} / {data.reindex.total}</p>}
          {!data.reindex?.running && data.reindex?.finishedAt && (data.reindex.error ? <p className="error small">上次重建失敗：{data.reindex.error}</p> : <p className="ok small">上次重建完成（{data.reindex.done} 段，{data.reindex.model}）</p>)}
          <button className="btn" disabled={busy || data.reindex?.running || !data.keyConfigured} onClick={() => run(async () => { await post('/api/admin/ai-settings/reindex'); await load(); }, '已開始重建')}>重建向量索引</button>
        </div>
        {test && (
          <table className="tbl"><tbody>
            {Object.entries(test).map(([k, t]) => <tr key={k}><td>{{ answer: '問答', script: '腳本', transcribe: '轉錄' }[k]}</td><td>{t.model}</td><td>{t.ok ? `正常（${t.ms} ms）` : `失敗：${t.error}`}</td></tr>)}
          </tbody></table>
        )}
      </div>
      <p className="muted small">可切換「生成回答」「生成腳本」「影片語音轉文字」與「語意向量」的模型。</p>
    </>
  );
}
