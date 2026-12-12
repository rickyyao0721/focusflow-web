import * as courses from '../repositories/courses.repo.js';
import * as videos from '../repositories/videos.repo.js';
import * as enrollments from '../repositories/enrollments.repo.js';

// 修課進度 = 已看完的「可觀看（處理完成）影片」數 ÷ 課程可觀看影片總數。
export const completedVideoIds = (course) => videos.completedIdsInCourse(course.id);

export function computeProgress(watched, completedIds) {
  if (!completedIds.length) return 0;
  const w = new Set(watched.map(String));
  const n = completedIds.filter((id) => w.has(String(id))).length;
  return Math.min(100, Math.round((n / completedIds.length) * 100));
}

export async function recomputeCourseProgress(courseId) {
  const course = await courses.findById(courseId);
  if (!course) return;
  const ids = await completedVideoIds(course);
  for (const e of await enrollments.listByCourse(courseId)) {
    const progress = computeProgress(e.watchedVideoIds, ids);
    if (progress !== e.progress) await enrollments.patch(e.id, { progress });
  }
}
