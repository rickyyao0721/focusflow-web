import fs from 'node:fs';
import * as courses from '../repositories/courses.repo.js';
import * as enrollments from '../repositories/enrollments.repo.js';
import * as users from '../repositories/users.repo.js';
import * as videos from '../repositories/videos.repo.js';
import { COURSE_STATUS_LIST, ROLES } from '../constants/enums.js';
import { badRequest } from '../utils/errors.js';
import { isId } from '../utils/ids.js';
import { clearCourseFaq } from './faq.service.js';
import { archiveCourseAssets } from './shortAsset.service.js';
import { deleteSegments } from './segment.service.js';
import { accessibleCourseIdsForStudent, canManageCourse, requireAccessibleCourse, requireManageableCourse } from './courseAccess.service.js';

const MAX_TITLE = 100;
const MAX_DESC = 2000;

function cleanTitle(v) {
  const t = String(v ?? '').trim();
  if (!t) throw badRequest('VALIDATION_ERROR', '請輸入課程名稱', { field: 'title' });
  if (t.length > MAX_TITLE) throw badRequest('VALIDATION_ERROR', `課程名稱不可超過 ${MAX_TITLE} 字`, { field: 'title' });
  return t;
}
function cleanDescription(v) {
  const d = String(v ?? '').trim();
  if (d.length > MAX_DESC) throw badRequest('VALIDATION_ERROR', `課程說明不可超過 ${MAX_DESC} 字`, { field: 'description' });
  return d;
}
function cleanStatus(v) {
  if (!COURSE_STATUS_LIST.includes(v)) throw badRequest('VALIDATION_ERROR', '課程狀態不正確', { field: 'status' });
  return v;
}
async function requireTeacher(id) {
  const t = isId(String(id ?? '')) ? await users.findById(id) : null;
  if (!t || t.role !== ROLES.TEACHER || !t.isActive) throw badRequest('TEACHER_NOT_FOUND', '找不到啟用中的教師帳號', { field: 'teacherId' });
  return t;
}

const toDto = (c, { teacher, enrollmentCount, progress } = {}) => ({
  id: String(c.id),
  title: c.title,
  description: c.description,
  status: c.status,
  teacherId: String(c.teacherId),
  teacher: teacher ? { id: String(teacher.id), name: teacher.name } : undefined,
  videoCount: c.videoIds.length,
  enrollmentCount,
  progress,
  createdAt: c.createdAt,
  updatedAt: c.updatedAt,
});

async function decorate(list, { withCounts }) {
  const tMap = new Map((await users.findByIds([...new Set(list.map((c) => c.teacherId))])).map((t) => [t.id, t]));
  const counts = withCounts ? await enrollments.countsByCourse(list.map((c) => c.id)) : new Map();
  return (c, extra = {}) => toDto(c, { teacher: tMap.get(c.teacherId), enrollmentCount: withCounts ? counts.get(c.id)?.n ?? 0 : undefined, ...extra });
}

// FR-05 / FR-07：教師看自己的課、管理員看全部、學生只看「有效修課且已發布」的課。
export async function listCourses(user) {
  if (user.role === ROLES.STUDENT) {
    const ids = await accessibleCourseIdsForStudent(user.id);
    const list = await courses.findByIds(ids);
    const enr = await enrollments.listByStudent(user.id, { courseIds: ids });
    const prog = new Map(enr.map((e) => [e.courseId, e.progress]));
    const dto = await decorate(list, { withCounts: false });
    return list.map((c) => dto(c, { progress: prog.get(c.id) ?? 0 }));
  }
  const list = await courses.list(user.role === ROLES.ADMIN ? {} : { teacherId: user.id });
  const dto = await decorate(list, { withCounts: true });
  return list.map((c) => dto(c));
}

export async function createCourse(user, { title, description, status, teacherId }) {
  const data = { title: cleanTitle(title), description: cleanDescription(description), status: 'draft' };
  if (status !== undefined) data.status = cleanStatus(status);
  data.teacherId = user.role === ROLES.ADMIN ? (await requireTeacher(teacherId)).id : user.id;
  const course = await courses.insert(data);
  return (await decorate([course], { withCounts: true }))(course);
}

export async function getCourse(user, courseId) {
  const { course, enrollment } = await requireAccessibleCourse(user, courseId);
  const manage = canManageCourse(user, course);
  const dto = await decorate([course], { withCounts: manage });
  return dto(course, manage ? {} : { progress: enrollment?.progress ?? 0 });
}

export async function updateCourse(user, courseId, body = {}) {
  const course = await requireManageableCourse(user, courseId);
  const changes = {};
  if (body.title !== undefined) changes.title = cleanTitle(body.title);
  if (body.description !== undefined) changes.description = cleanDescription(body.description);
  if (body.status !== undefined) changes.status = cleanStatus(body.status);
  if (body.teacherId !== undefined) {
    // 只有管理員可更換授課教師
    if (user.role !== ROLES.ADMIN) throw badRequest('VALIDATION_ERROR', '只有管理員可以更換授課教師', { field: 'teacherId' });
    changes.teacherId = (await requireTeacher(body.teacherId)).id;
  }
  const updated = await courses.patch(course.id, changes);
  return (await decorate([updated], { withCounts: true }))(updated);
}

// 刪除為實體刪除；課程被刪除時，修課紀錄、FAQ、對話、腳本、片段由外鍵 CASCADE 一併刪除，
// 短影音成品先封存保留；LINE 目前課程清除；只屬於這門課的影片一併清除，也掛載在其他課程的影片只解除掛載。
export async function deleteCourse(user, courseId) {
  const course = await requireManageableCourse(user, courseId);
  await clearCourseFaq(course.id);
  await archiveCourseAssets(course, user);
  for (const vid of course.videoIds) {
    const others = await courses.otherCoursesMounting(vid, course.id);
    const v = await videos.findById(vid);
    if (others.length > 0) {
      if (v && String(v.courseId) === String(course.id)) await videos.patch(vid, { courseId: others[0] });
      continue;
    }
    await deleteSegments(vid);
    if (v?.filePath) fs.rm(v.filePath, { force: true }, () => {});
    await videos.remove(vid);
  }
  await users.clearLineScope({ courseId: course.id });
  await courses.remove(course.id);
  return { deleted: true };
}

export async function listTeachers() {
  const rows = await users.list({ role: ROLES.TEACHER, limit: 1000 });
  return rows.filter((t) => t.isActive).sort((a, b) => a.name.localeCompare(b.name, 'zh-Hant')).map((t) => ({ id: t.id, name: t.name, email: t.email }));
}
