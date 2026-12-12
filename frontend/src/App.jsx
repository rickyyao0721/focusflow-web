import { Navigate, Route, Routes } from 'react-router-dom';
import { useAuth } from './hooks/useAuth.jsx';
import Layout from './components/Layout.jsx';
import { Loading } from './components/States.jsx';
import Landing from './pages/Landing.jsx';
import Login from './pages/Login.jsx';
import Register from './pages/Register.jsx';
import Dashboard from './pages/Dashboard.jsx';
import Profile from './pages/Profile.jsx';
import Courses from './pages/Courses.jsx';
import CourseStudent from './pages/CourseStudent.jsx';
import CourseChapter from './pages/CourseChapter.jsx';
import CourseManage from './pages/CourseManage.jsx';
import ShortStudio from './pages/ShortStudio.jsx';
import ShortsWall from './pages/ShortsWall.jsx';
import LineBot from './pages/LineBot.jsx';
import { AdminUsers, AdminVideos, AdminFeedback, AdminAi } from './pages/Admin.jsx';

// 前端路由守衛只改善體驗；實際授權一律由後端驗證（NFR-01）。
function Protected({ children }) {
  const { user, booting } = useAuth();
  if (booting) return <Loading label="恢復登入狀態…" />;
  return user ? children : <Navigate to="/login" replace />;
}

// 角色守衛只改善體驗；實際授權由後端驗證（NFR-01）。
function Role({ roles, children }) {
  const { user } = useAuth();
  return roles.includes(user.role) ? children : <Navigate to="/app" replace />;
}

export default function App() {
  const { booting } = useAuth();
  if (booting) return <Loading label="恢復登入狀態…" />;
  return (
    <Routes>
      <Route path="/" element={<Landing />} />
      <Route path="/login" element={<Login />} />
      <Route path="/register" element={<Register />} />
      <Route path="/admin" element={<Login admin />} />
      <Route path="/app" element={<Protected><Layout /></Protected>}>
        <Route index element={<Dashboard />} />
        <Route path="courses" element={<Courses />} />
        <Route path="courses/:courseId" element={<Role roles={['student']}><CourseStudent /></Role>} />
        <Route path="courses/:courseId/chapters/:videoId" element={<Role roles={['student']}><CourseChapter /></Role>} />
        <Route path="courses/:courseId/manage" element={<Role roles={['teacher', 'admin']}><CourseManage /></Role>} />
        <Route path="courses/:courseId/shorts" element={<Role roles={['teacher', 'admin']}><ShortStudio /></Role>} />
        <Route path="shorts" element={<Role roles={['student']}><ShortsWall /></Role>} />
        <Route path="line" element={<Role roles={['student']}><LineBot /></Role>} />
        <Route path="admin/users" element={<Role roles={['admin']}><AdminUsers /></Role>} />
        <Route path="admin/videos" element={<Role roles={['admin']}><AdminVideos /></Role>} />
        <Route path="admin/ai" element={<Role roles={['admin']}><AdminAi /></Role>} />
        <Route path="admin/feedback" element={<Role roles={['admin']}><AdminFeedback /></Role>} />
        <Route path="profile" element={<Profile />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
