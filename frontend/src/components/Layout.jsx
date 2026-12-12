import { useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth.jsx';
import Avatar from './Avatar.jsx';
import NotificationPanel from './NotificationPanel.jsx';
import FeedbackModal from './FeedbackModal.jsx';

const NAV = {
  student: [['/app', '總覽', '🏠'], ['/app/courses', '我的課程', '📚'], ['/app/shorts', '短影音牆', '🎞️'], ['/app/line', 'LINE Bot', '💬']],
  teacher: [['/app', '總覽', '🏠'], ['/app/courses', '課程管理', '📚']],
  admin: [['/app', '總覽', '🏠'], ['/app/courses', '課程管理', '📚'], ['/app/admin/users', '使用者', '👥'], ['/app/admin/videos', '影片', '🎬'], ['/app/admin/ai', 'AI 模型', '🤖'], ['/app/admin/feedback', '問題回報', '🛟']],
};
const ROLE_LABEL = { student: '學生', teacher: '教師', admin: '管理員' };

export default function Layout() {
  const { user, logout, feedbackFormUrl } = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [fb, setFb] = useState(false);
  const doLogout = () => {
    const admin = user.role === 'admin';
    logout();
    navigate(admin ? '/admin' : '/login');
  };
  return (
    <div className="shell">
      <a className="skip" href="#main">跳到主要內容</a>
      <header className="topbar">
        <button className="icon-btn menu" aria-label="開啟選單" aria-expanded={open} onClick={() => setOpen((o) => !o)}>☰</button>
        <strong className="brand"><span aria-hidden="true">🎯 </span><span className="brand-t">FocusFlow</span></strong>
        <div className="spacer" />
        {user.role !== 'admin' && <button className="btn small-btn" onClick={() => setFb(true)}>問題回報</button>}
        <NotificationPanel />
        <NavLink to="/app/profile" className="icon-btn" aria-label="個人資料"><Avatar user={user} size={32} /></NavLink>
      </header>
      <nav className={`sidebar${open ? ' open' : ''}`} aria-label="主選單" onClick={() => setOpen(false)}>
        <ul>
          {NAV[user.role].map(([to, label, ico]) => (
            <li key={to}><NavLink end to={to}><span className="ico" aria-hidden="true">{ico}</span>{label}</NavLink></li>
          ))}
          <li><NavLink to="/app/profile"><span className="ico" aria-hidden="true">👤</span>個人資料</NavLink></li>
          {feedbackFormUrl && user.role !== 'admin' && <li><a href={feedbackFormUrl} target="_blank" rel="noreferrer"><span className="ico" aria-hidden="true">📝</span>意見回饋</a></li>}
        </ul>
        <div className="usercard">
          <Avatar user={user} size={36} />
          <div><strong>{user.name}</strong><span className="muted">{ROLE_LABEL[user.role]}</span></div>
          <button className="link" onClick={doLogout}>登出</button>
        </div>
      </nav>
      <main id="main" className="content"><Outlet /></main>
      {fb && <FeedbackModal onClose={() => setFb(false)} />}
    </div>
  );
}
