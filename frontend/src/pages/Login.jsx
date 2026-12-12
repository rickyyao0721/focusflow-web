import { useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth.jsx';
import ForgotPasswordModal from '../components/ForgotPasswordModal.jsx';

export default function Login({ admin = false }) {
  const { user, authenticate } = useAuth();
  const navigate = useNavigate();
  const [role, setRole] = useState('student');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [forgot, setForgot] = useState(false);

  if (user) return <Navigate to="/app" replace />;

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setError(null);
    try {
      await authenticate(admin ? '/api/auth/admin/login' : '/api/auth/login', admin ? { email, password } : { email, password, role });
      navigate('/app', { replace: true });
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  };

  return (
    <main className="auth-page">
      <aside className="auth-brand" aria-hidden="true">
        <h2>🎯 FocusFlow AI</h2>
        <p>把長篇教學影片變成可搜尋、可提問、可回到原始時間點的學習資源。</p>
        <ul><li>回答附影片出處與時間點</li><li>課程授權，只看自己的內容</li><li>網頁與 LINE 都能提問</li></ul>
      </aside>
      <div className="auth-pane">
      <form className="card" onSubmit={submit}>
        <h1>{admin ? '管理員登入' : '登入 FocusFlow'}</h1>
        {!admin && (
          <fieldset className="seg" aria-label="身分">
            {[['student', '學生'], ['teacher', '教師']].map(([v, l]) => (
              <label key={v} className={role === v ? 'on' : ''}><input type="radio" name="role" value={v} checked={role === v} onChange={() => setRole(v)} />{l}</label>
            ))}
          </fieldset>
        )}
        <label>Email<input type="email" required autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} /></label>
        <label>密碼<input type="password" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} /></label>
        {error && <p className="err-msg" role="alert">{error}</p>}
        <button className="btn primary block" disabled={busy}>{busy ? '登入中…' : admin ? '登入管理後台' : '登入系統'}</button>
        {!admin && (
          <div className="row between">
            <button type="button" className="link" onClick={() => setForgot(true)}>忘記密碼？</button>
            <Link to="/register">立即註冊</Link>
          </div>
        )}
      </form>
      </div>
      {forgot && <ForgotPasswordModal onClose={() => setForgot(false)} />}
    </main>
  );
}
