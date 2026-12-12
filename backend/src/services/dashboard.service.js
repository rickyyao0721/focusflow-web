import * as courses from '../repositories/courses.repo.js';
import * as enrollments from '../repositories/enrollments.repo.js';
import * as videos from '../repositories/videos.repo.js';
import * as questions from '../repositories/questions.repo.js';
import * as usageLogs from '../repositories/usageLogs.repo.js';
import * as notifications from '../repositories/notifications.repo.js';
import { ROLES } from '../constants/enums.js';
import { config } from '../config.js';
import { accessibleCourseIdsForStudent } from './courseAccess.service.js';
import { getStats, getSystemStatus } from './admin.service.js';
import { usage } from './qa.service.js';
import { normalizeText } from '../providers/embedding.provider.js';

async function student(user) {
  const ids = await accessibleCourseIdsForStudent(user.id);
  const list0 = await courses.findByIds(ids);
  const enr = await enrollments.listByStudent(user.id, { courseIds: ids });
  const prog = new Map(enr.map((e) => [e.courseId, e.progress]));
  const watchable = await videos.countCompletedIn([...new Set(list0.flatMap((c) => c.videoIds))]);
  const [asked, events, unread, u] = await Promise.all([
    questions.countAnsweredByUser(user.id),
    usageLogs.recentByUser(user.id, 10),
    notifications.unreadCount(user.id),
    usage(user.id),
  ]);
  const titles = new Map(list0.map((c) => [c.id, c.title]));
  const list = list0.map((c) => ({ id: c.id, title: c.title, progress: prog.get(c.id) ?? 0 }));
  return {
    role: 'student',
    courses: list,
    summary: {
      courseCount: list.length,
      averageProgress: list.length ? Math.round(list.reduce((s, c) => s + c.progress, 0) / list.length) : 0,
      watchableVideos: watchable,
      questionsAsked: asked, unreadNotifications: unread, qaUsage: u,
    },
    recentActivity: events.filter((e) => e.event !== 'login').map((e) => ({ event: e.event, at: e.timestamp, courseTitle: e.courseId ? titles.get(e.courseId) ?? null : null })),
  };
}

async function teacher(user) {
  const list = await courses.list({ teacherId: user.id });
  const ids = list.map((c) => c.id);
  const videoIds = [...new Set(list.flatMap((c) => c.videoIds))];
  const [eMap, vids, qs, top] = await Promise.all([
    enrollments.countsByCourse(ids),
    videos.findByIds(videoIds),
    questions.countByStatus({ courseIds: ids, since: new Date(Date.now() - 7 * 86_400_000), excludeFailed: true }),
    questions.recentForCourses(ids, 2000),
  ]);
  const processing = { queued: 0, processing: 0, completed: 0, failed: 0 };
  for (const v of vids) processing[v.processing.status] += 1;
  // 提問熱點：以正規化後相同的問題聚合
  const hot = new Map();
  for (const q of top) {
    const k = normalizeText(q.question);
    const cur = hot.get(k) ?? { question: q.question, count: 0, courseId: q.courseId, noMatch: 0 };
    cur.count += 1;
    if (q.status === 'no_match') cur.noMatch += 1;
    hot.set(k, cur);
  }
  const titles = new Map(list.map((c) => [c.id, c.title]));
  return {
    role: 'teacher',
    courses: list.map((c) => ({ id: c.id, title: c.title, status: c.status, videoCount: c.videoIds.length, enrollmentCount: eMap.get(c.id)?.n ?? 0, averageProgress: Math.round(eMap.get(c.id)?.avg ?? 0) })),
    videoProcessing: processing,
    questionsLast7Days: qs,
    hotQuestions: [...hot.values()].sort((a, b) => b.count - a.count).slice(0, 5).map((h) => ({ ...h, courseTitle: titles.get(h.courseId) })),
    features: { shortScript: config.features.shortScript },
  };
}

// FR-19：學生、教師、管理員各有相符的儀表板。
export async function getDashboard(user) {
  if (user.role === ROLES.STUDENT) return student(user);
  if (user.role === ROLES.TEACHER) return teacher(user);
  return { role: 'admin', stats: await getStats(), systemStatus: getSystemStatus() };
}
