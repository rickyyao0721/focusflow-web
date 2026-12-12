import { useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth.jsx';

export default function Register() {
  const { user, authenticate } = useAuth();
  const navigate = useNavigate();
  const [f, setF] = useState({ name: '', email: '', password: '', password2: '', school: '', department: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  if (user) return <Navigate to="/app" replace />;
  const set = (k) => (e) => setF((s) => ({ ...s, [k]: e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    if (f.password !== f.password2) return setError('兩次輸入的密碼不一致');
    setBusy(true); setError(null);
    try {
      await authenticate('/api/auth/register', { name: f.name, email: f.email, password: f.password, school: f.school, department: f.department });
      navigate('/app', { replace: true });
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  };
  return (
    <main className="auth-page">
      <aside className="auth-brand" aria-hidden="true">
        <h2>🎯 FocusFlow AI</h2>
        <p>建立學生帳號後，等教師把你加入課程名單，就能開始看影片、提問與追蹤進度。</p>
        <ul><li>回答附影片出處與時間點</li><li>學習進度自動累計</li><li>網頁與 LINE 都能提問</li></ul>
      </aside>
      <div className="auth-pane">
      <form className="card" onSubmit={submit}>
        <h1>註冊學生帳號</h1>
        <label>姓名<input required maxLength={50} value={f.name} onChange={set('name')} autoComplete="name" /></label>
        <label>學校<input maxLength={100} value={f.school} onChange={set('school')} autoComplete="organization" placeholder="例如：國立臺灣大學" /></label>
        <label>科系<input maxLength={100} value={f.department} onChange={set('department')} placeholder="例如：資訊工程學系" /></label>
        <label>Email<input type="email" required value={f.email} onChange={set('email')} autoComplete="email" /></label>
        <label>密碼（至少 8 碼）<input type="password" required minLength={8} value={f.password} onChange={set('password')} autoComplete="new-password" /></label>
        <label>再次輸入密碼<input type="password" required minLength={8} value={f.password2} onChange={set('password2')} autoComplete="new-password" /></label>
        {error && <p className="err-msg" role="alert">{error}</p>}
        <button className="btn primary block" disabled={busy}>{busy ? '建立中…' : '建立帳號'}</button>
        <p className="muted small">教師與管理員帳號由系統管理員建立，不開放自行註冊。</p>
        <Link to="/login">返回登入</Link>
      </form>
      </div>
    </main>
  );
}
