import { useEffect, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { get, post } from '../api/client.js';

// 課程頁「詢問助教」：產生帶課程資訊的一次性綁定碼，並以 QR Code 呈現。
// 已設定 LINE_BOT_BASIC_ID 時，QR 內容是「加好友並預填『綁定 代碼』訊息」的連結；未設定時為純文字（示範）。
export default function LineQR({ courseId }) {
  const [bound, setBound] = useState(false);
  const [botId, setBotId] = useState('');
  const [t, setT] = useState(null);
  const [left, setLeft] = useState(0);
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => { get('/api/me').then((d) => { setBound(d.user.lineBound); setBotId(d.lineBotBasicId || ''); }).catch(() => {}); }, []);
  useEffect(() => {
    if (!t) return undefined;
    const i = setInterval(() => setLeft(Math.max(0, Math.round((new Date(t.expiresAt) - Date.now()) / 1000))), 1000);
    return () => clearInterval(i);
  }, [t]);

  const gen = async () => {
    setBusy(true); setErr(null);
    try { const d = await post('/api/me/line/bind-token', { courseId }); setT(d); setLeft(d.ttlMinutes * 60); } catch (e) { setErr(e); } finally { setBusy(false); }
  };
  const payload = t ? (botId ? `https://line.me/R/oaMessage/${encodeURIComponent(botId)}/?${encodeURIComponent(`綁定 ${t.token}`)}` : `綁定 ${t.token}`) : '';
  return (
    <section className="card lineqr" aria-label="用 LINE 詢問助教">
      <h2>💬 用 LINE 詢問助教</h2>
      <p className="muted small">{bound ? '你已綁定 LINE，產生 QR Code 可直接切換到這門課程。' : '用 LINE 掃描 QR Code 綁定後，就能在手機上針對這門課提問。'}</p>
      {!t && <button className="btn" onClick={gen} disabled={busy}>{busy ? '產生中…' : bound ? '切換到這門課' : '產生綁定 QR Code'}</button>}
      {t && (
        <div className="qrbox" role="status">
          <QRCodeSVG value={payload} size={132} level="M" includeMargin />
          <div>
            <strong className="code">{t.token}</strong>
            <p className="muted small">{left > 0 ? `剩餘 ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}，一次性使用` : '已過期，請重新產生'}</p>
            {!botId && <p className="muted small">尚未設定官方帳號 ID（<code>LINE_BOT_BASIC_ID</code>），QR 內容僅為示範文字；也可直接傳送「綁定 {t.token}」。</p>}
            {left === 0 && <button className="link" onClick={gen}>重新產生</button>}
          </div>
        </div>
      )}
      {err && <p className="err-msg" role="alert">{err.message}</p>}
    </section>
  );
}
