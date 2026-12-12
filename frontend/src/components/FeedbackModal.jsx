import { useEffect, useState } from 'react';
import { api } from '../api/client.js';

const CATS = { login_account: '登入與帳號', course_video: '課程與影片', ai_qa: 'AI 問答', line_bot: 'LINE Bot', shorts: '短影音', ui_operation: '介面操作', other: '其他' };
const SEV = { blocking: '完全卡住', partial: '部分受影響', minor: '小問題或建議' };

export default function FeedbackModal({ onClose }) {
  const [f, setF] = useState({ category: 'other', severity: 'partial', description: '', courseVideoName: '' });
  const [files, setFiles] = useState([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const [done, setDone] = useState(false);
  useEffect(() => { const h = (e) => e.key === 'Escape' && onClose(); window.addEventListener('keydown', h); return () => window.removeEventListener('keydown', h); }, [onClose]);

  const submit = async (e) => {
    e.preventDefault();
    if (files.length > 3) { setErr({ message: '截圖最多 3 張' }); return; }
    if (files.some((x) => x.size > 10 * 1024 * 1024)) { setErr({ message: '每張截圖需在 10 MiB 內' }); return; }
    setBusy(true); setErr(null);
    const form = new FormData();
    Object.entries({ ...f, pageContext: window.location.pathname }).forEach(([k, v]) => form.append(k, v));
    files.forEach((x) => form.append('attachments', x));
    try { await api('POST', '/api/feedback', { form }); setDone(true); } catch (e2) { setErr(e2); } finally { setBusy(false); }
  };
  return (
    <div className="overlay" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form className="modal" role="dialog" aria-modal="true" aria-labelledby="fb-title" onSubmit={submit}>
        <h2 id="fb-title">問題回報</h2>
        {done ? (
          <><p className="ok-msg" role="status">已送出，管理員會盡快處理。謝謝你的回報！</p><div className="row"><button type="button" className="btn primary" onClick={onClose}>關閉</button></div></>
        ) : (
          <>
            <label>分類<select value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>{Object.entries(CATS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
            <label>影響程度<select value={f.severity} onChange={(e) => setF({ ...f, severity: e.target.value })}>{Object.entries(SEV).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
            <label>相關課程或影片（選填）<input maxLength={200} value={f.courseVideoName} onChange={(e) => setF({ ...f, courseVideoName: e.target.value })} /></label>
            <label>問題描述<textarea required rows={4} maxLength={2000} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></label>
            <label>截圖（最多 3 張，JPEG／PNG／WebP）<input type="file" multiple accept="image/jpeg,image/png,image/webp" onChange={(e) => setFiles([...e.target.files])} /></label>
            {err && <p className="err-msg" role="alert">{err.message}</p>}
            <div className="row"><button type="button" className="btn" onClick={onClose}>取消</button><button className="btn primary" disabled={busy || !f.description.trim()}>{busy ? '送出中…' : '送出'}</button></div>
          </>
        )}
      </form>
    </div>
  );
}
