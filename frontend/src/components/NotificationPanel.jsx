import { useCallback, useEffect, useRef, useState } from 'react';
import { get, post } from '../api/client.js';
import { Empty, ErrorState, Loading } from './States.jsx';

export default function NotificationPanel() {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState([]);
  const [cursor, setCursor] = useState(null);
  const [unread, setUnread] = useState(0);
  const [status, setStatus] = useState('idle');
  const [error, setError] = useState(null);
  const ref = useRef(null);

  const load = useCallback(async (next) => {
    setStatus('loading');
    setError(null);
    try {
      const d = await get(`/api/me/notifications?limit=10${next ? `&cursor=${next}` : ''}`);
      setItems((prev) => (next ? [...prev, ...d.items] : d.items));
      setCursor(d.nextCursor);
      setUnread(d.unreadCount);
      setStatus('ready');
    } catch (e) {
      setError(e);
      setStatus('error');
    }
  }, []);

  useEffect(() => { get('/api/me/notifications?limit=1').then((d) => setUnread(d.unreadCount)).catch(() => {}); }, []);
  useEffect(() => { if (open) load(null); }, [open, load]);
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && setOpen(false);
    const onClick = (e) => ref.current && !ref.current.contains(e.target) && setOpen(false);
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onClick);
    return () => { document.removeEventListener('keydown', onKey); document.removeEventListener('mousedown', onClick); };
  }, []);

  const readOne = async (n) => {
    if (n.read) return;
    try {
      await post(`/api/me/notifications/${n.id}/read`);
      setItems((l) => l.map((x) => (x.id === n.id ? { ...x, read: true } : x)));
      setUnread((u) => Math.max(0, u - 1));
    } catch { /* 下次開啟時會重新同步 */ }
  };
  const readAll = async () => {
    try { await post('/api/me/notifications/read-all'); setItems((l) => l.map((x) => ({ ...x, read: true }))); setUnread(0); } catch (e) { setError(e); }
  };

  return (
    <div className="notif" ref={ref}>
      <button className="icon-btn" aria-label={`通知，${unread} 則未讀`} aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        🔔{unread > 0 && <span className="badge">{unread > 99 ? '99+' : unread}</span>}
      </button>
      {open && (
        <div className="panel" role="dialog" aria-label="通知">
          <div className="panel-head">
            <strong>通知</strong>
            <button className="link" onClick={readAll} disabled={unread === 0}>全部標為已讀</button>
          </div>
          <div className="panel-body">
            {status === 'loading' && items.length === 0 && <Loading />}
            {status === 'error' && <ErrorState error={error} onRetry={() => load(null)} />}
            {status === 'ready' && items.length === 0 && <Empty title="目前沒有通知" />}
            <ul className="notif-list">
              {items.map((n) => (
                <li key={n.id}>
                  <button className={`notif-item${n.read ? '' : ' unread'}`} onClick={() => readOne(n)}>
                    <span className="notif-title">{n.urgent && <em className="tag">緊急</em>}{n.title}</span>
                    <span className="notif-content">{n.content}</span>
                    <time className="muted">{new Date(n.createdAt).toLocaleString('zh-TW')}</time>
                  </button>
                </li>
              ))}
            </ul>
            {cursor && <button className="btn block" onClick={() => load(cursor)} disabled={status === 'loading'}>載入更多</button>}
          </div>
        </div>
      )}
    </div>
  );
}
