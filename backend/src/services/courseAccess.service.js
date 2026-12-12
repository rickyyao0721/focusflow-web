import { isId } from '../utils/ids.js';
import * as courses from '../repositories/courses.repo.js';
import * as enrollments from '../repositories/enrollments.repo.js';
import { COURSE_STATUS, ROLES } from '../constants/enums.js';
import { forbidden, notFound } from '../utils/errors.js';

// 授權規則集中於此（手冊 6-2）：任何功能判斷「可存取／可管理課程」都呼叫同一組函式。

export async function loadCourse(courseId) {
  if (!isId(courseId)) throw notFound('COURSE_NOT_FOUND', '找不到課程');
  const course = await courses.findById(courseId);
  if (!course) throw notFound('COURSE_NOT_FOUND', '找不到課程');
  return course;
}

export const canManageCourse = (user, course) =>
  user.role === ROLES.ADMIN || (user.role === ROLES.TEACHER && String(course.teacherId) === String(user.id));

export async function requireManageableCourse(user, courseId) {
  const course = await loadCourse(courseId);
  if (!canManageCourse(user, course)) throw forbidden('FORBIDDEN', '您沒有權限管理此課程');
  return course;
}

export const findActiveEnrollment = (studentId, courseId) => enrollments.find(studentId, courseId, { activeOnly: true });

// FR-07：學生僅能存取「有效修課資格且課程已發布」的課程。
export async function studentCanAccess(user, course) {
  if (user.role !== ROLES.STUDENT || course.status !== COURSE_STATUS.PUBLISHED) return null;
  return findActiveEnrollment(user.id, course.id);
}

// 取得「使用者可存取的課程」：管理者可管理即可；學生須通過修課＋發布檢查。回傳 { course, enrollment }。
export async function requireAccessibleCourse(user, courseId) {
  const course = await loadCourse(courseId);
  if (canManageCourse(user, course)) return { course, enrollment: null };
  const enrollment = await studentCanAccess(user, course);
  if (!enrollment) throw forbidden('FORBIDDEN', '您沒有權限存取此課程');
  return { course, enrollment };
}

export async function accessibleCourseIdsForStudent(studentId) {
  const ids = await enrollments.activeCourseIdsOfStudent(studentId);
  return (await courses.findPublishedByIds(ids)).map((c) => c.id);
}
