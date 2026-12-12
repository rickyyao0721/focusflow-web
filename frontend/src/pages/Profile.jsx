import { useRef, useState } from 'react';
import { api, patch } from '../api/client.js';
import { useAuth } from '../hooks/useAuth.jsx';
import Avatar from '../components/Avatar.jsx';

export default function Profile() {
  const { user, setUser } = useAuth();
  const [f, setF] = useState({ name: user.name, email: user.email, school: user.school ?? '', department: user.department ?? '', currentPassword: '', newPassword: '', newPassword2: '' });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const fileRef = useRef(null);
  const set = (k) => (e) => setF((s) => ({ ...s, [k]: e.target.value }));
  const sensitive = f.email.trim().toLowerCase() !== user.email || f.newPassword !== '';

  const save = async (e) => {
    e.preventDefault();
    if (f.newPassword !== f.newPassword2) return setMsg({ ok: false, text: '兩次輸入的新密碼不一致' });
    setBusy(true); setMsg(null);
    try {
      const body = { name: f.name, email: f.email, school: f.school, department: f.department };
      if (f.newPassword) body.newPassword = f.newPassword;
      if (sensitive) body.currentPassword = f.currentPassword;
      const d = await patch('/api/me', body);
      setUser(d.user);
      setF((s) => ({ ...s, currentPassword: '', newPassword: '', newPassword2: '' }));
      setMsg({ ok: true, text: '已儲存' });
    } catch (err) { setMsg({ ok: false, text: err.message }); } finally { setBusy(false); }
  };

  const upload = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setMsg(null);
    if (file.size > 1024 * 1024) return setMsg({ ok: false, text: '圖片大小上限為 1 MiB' });
    const form = new FormData();
    form.append('avatar', file);
    try {
      const d = await api('PUT', '/api/me/avatar', { form });
      setUser(d.user);
      setMsg({ ok: true, text: '頭像已更新' });
    } catch (err) { setMsg({ ok: false, text: err.message }); }
  };

  return (
    <>
      <h1>個人資料</h1>
      <form className="card" onSubmit={save}>
        <div className="row">
          <button type="button" className="avatar-btn" onClick={() => fileRef.current.click()} aria-label="更換頭像"><Avatar user={user} size={72} /></button>
          <span className="muted small">點擊頭像上傳新照片（JPEG、PNG、WebP，1 MiB 內）</span>
          <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={upload} />
        </div>
        <label>姓名<input required maxLength={50} value={f.name} onChange={set('name')} /></label>
        <label>學校<input maxLength={100} value={f.school} onChange={set('school')} /></label>
        <label>科系<input maxLength={100} value={f.department} onChange={set('department')} /></label>
        <label>Email<input type="email" required value={f.email} onChange={set('email')} /></label>
        <label>新密碼（不變更請留空）<input type="password" minLength={8} value={f.newPassword} onChange={set('newPassword')} autoComplete="new-password" /></label>
        {f.newPassword && <label>再次輸入新密碼<input type="password" minLength={8} value={f.newPassword2} onChange={set('newPassword2')} autoComplete="new-password" /></label>}
        {sensitive && <label>目前密碼（變更 Email 或密碼需驗證）<input type="password" required value={f.currentPassword} onChange={set('currentPassword')} autoComplete="current-password" /></label>}
        {msg && <p className={msg.ok ? 'ok-msg' : 'err-msg'} role="alert">{msg.text}</p>}
        <button className="btn primary" disabled={busy}>{busy ? '儲存中…' : '儲存'}</button>
      </form>
    </>
  );
}
