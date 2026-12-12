import { useEffect, useState } from 'react';
import { post } from '../api/client.js';

export default function ForgotPasswordModal({ onClose }) {
  const [step, setStep] = useState('request');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    if (cooldown <= 0) return undefined;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const send = async (e) => {
    e?.preventDefault();
    setBusy(true); setMsg(null);
    try {
      await post('/api/auth/forgot-password', { email });
      setStep('confirm'); setCooldown(60);
      setMsg({ ok: true, text: '若此 Email 已註冊，驗證碼已寄出（10 分鐘內有效）。找不到信請查看垃圾信件匣。' });
    } catch (err) {
      if (err.extra?.retryAfterSec) setCooldown(err.extra.retryAfterSec);
      setMsg({ ok: false, text: err.message });
    } finally { setBusy(false); }
  };
  const confirm = async (e) => {
    e.preventDefault();
    if (pw !== pw2) return setMsg({ ok: false, text: '兩次輸入的新密碼不一致' });
    setBusy(true); setMsg(null);
    try {
      await post('/api/auth/reset-password', { email, code, newPassword: pw });
      setStep('done');
    } catch (err) { setMsg({ ok: false, text: err.message }); } finally { setBusy(false); }
  };

  return (
    <div className="overlay" role="dialog" aria-modal="true" aria-labelledby="fp-title">
      <div className="modal">
        <h2 id="fp-title">忘記密碼</h2>
        {step === 'request' && (
          <form onSubmit={send}>
            <label>註冊時使用的 Email<input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoFocus /></label>
            {msg && <p className={msg.ok ? 'ok-msg' : 'err-msg'} role="alert">{msg.text}</p>}
            <div className="row"><button type="button" className="btn" onClick={onClose}>取消</button><button className="btn primary" disabled={busy}>{busy ? '寄送中…' : '寄送驗證碼'}</button></div>
          </form>
        )}
        {step === 'confirm' && (
          <form onSubmit={confirm}>
            <p className="muted">驗證碼已寄至 {email}</p>
            <label>6 位數驗證碼<input inputMode="numeric" pattern="\d{6}" maxLength={6} required value={code} onChange={(e) => setCode(e.target.value)} autoFocus /></label>
            <label>新密碼（至少 8 碼）<input type="password" minLength={8} required value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="new-password" /></label>
            <label>再次輸入新密碼<input type="password" minLength={8} required value={pw2} onChange={(e) => setPw2(e.target.value)} autoComplete="new-password" /></label>
            {msg && <p className={msg.ok ? 'ok-msg' : 'err-msg'} role="alert">{msg.text}</p>}
            <div className="row">
              <button type="button" className="btn" onClick={send} disabled={busy || cooldown > 0}>{cooldown > 0 ? `重新寄送（${cooldown}）` : '重新寄送'}</button>
              <button className="btn primary" disabled={busy}>{busy ? '處理中…' : '設定新密碼'}</button>
            </div>
          </form>
        )}
        {step === 'done' && (<><p className="ok-msg">密碼已重設，請使用新密碼登入。</p><button className="btn primary block" onClick={onClose}>回到登入</button></>)}
      </div>
    </div>
  );
}
