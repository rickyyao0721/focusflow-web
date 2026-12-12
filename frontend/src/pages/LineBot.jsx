import { useEffect, useState } from 'react';
import { del, post } from '../api/client.js';
import { useAuth } from '../hooks/useAuth.jsx';

export default function LineBot() {
  const { user, setUser } = useAuth();
  const [token, setToken] = useState(null);
  const [left, setLeft] = useState(0);
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!token) return undefined;
    const t = setInterval(() => setLeft(Math.max(0, Math.round((new Date(token.expiresAt) - Date.now()) / 1000))), 1000);
    return () => clearInterval(t);
  }, [token]);

  const gen = async () => {
    setBusy(true); setErr(null);
    try { const d = await post('/api/me/line/bind-token', {}); setToken(d); setLeft(d.ttlMinutes * 60); } catch (e) { setErr(e); } finally { setBusy(false); }
  };
  const unbind = async () => {
    if (!window.confirm('確定解除 LINE 綁定？')) return;
    try { await del('/api/me/line'); setUser({ ...user, lineBound: false }); setToken(null); } catch (e) { setErr(e); }
  };
  const mm = String(Math.floor(left / 60)).padStart(2, '0');
  const ss = String(left % 60).padStart(2, '0');
  return (
    <>
      <h1>LINE Bot</h1>
      <section className="card">
        <h2>綁定狀態</h2>
        <p>{user.lineBound ? '✅ 已綁定 LINE 帳號。' : '尚未綁定。'}</p>
        {user.lineBound && <button className="btn" onClick={unbind}>解除綁定</button>}
      </section>
      <section className="card">
        <h2>取得綁定碼</h2>
        <ol className="steps">
          <li>按下「取得綁定碼」。</li>
          <li>加入官方帳號好友，傳送 <code>綁定 綁定碼</code>。</li>
          <li>傳送「切換課程」，選擇要提問的課程後直接輸入問題。</li>
        </ol>
        <button className="btn primary" onClick={gen} disabled={busy}>{busy ? '產生中…' : '取得綁定碼'}</button>
        {err && <p className="err-msg" role="alert">{err.message}</p>}
        {token && (
          <div className="bindcode" role="status">
            <strong>{token.token}</strong>
            <span className="muted small">{left > 0 ? `剩餘 ${mm}:${ss}（一次性，用過即失效）` : '已過期，請重新取得'}</span>
          </div>
        )}
        <p className="muted small">LINE 與網頁的每日提問次數合併計算。修課資格被撤銷後，LINE 的課程範圍會立即失效。</p>
      </section>
    </>
  );
}
