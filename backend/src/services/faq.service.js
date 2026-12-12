import * as faqs from '../repositories/faqs.repo.js';
import * as courses from '../repositories/courses.repo.js';
import { normalizeText, cosine, DIM } from '../providers/embedding.provider.js';
import { config } from '../config.js';
import { requireManageableCourse } from './courseAccess.service.js';

export const normalizeQuestion = (q) => normalizeText(q);

// FR-16：影片刪除、重新處理完成、掛載/解除掛載、課程刪除時自動清除；教師或管理員亦可手動清除。
export const clearCourseFaq = (courseId) => faqs.deleteByCourses([courseId]);
export const clearFaqForCourses = (courseIds) => faqs.deleteByCourses(courseIds);
export async function clearFaqForVideo(videoId) {
  const mounted = await courses.coursesMountingAny([videoId]);
  return clearFaqForCourses(mounted.map((c) => c.id));
}

export async function manualClear(user, courseId) {
  const course = await requireManageableCourse(user, courseId);
  return { cleared: await clearCourseFaq(course.id) };
}

export async function listFaqs(user, courseId) {
  const course = await requireManageableCourse(user, courseId);
  const rows = await faqs.listByCourse(course.id, 200);
  return rows.map((f) => ({ id: f.id, question: f.question, answer: f.answer, hitCount: f.hitCount, lastHitAt: f.lastHitAt, createdAt: f.createdAt }));
}

// 第一層：正規化後完全相同；第二層：向量相似度達門檻。
export const findExact = (courseId, normalized) => faqs.findExact(courseId, normalized);
export async function findSimilar(courseId, vec) {
  const rows = await faqs.listByCourse(courseId, 5000);
  let best = null;
  for (const f of rows) {
    const s = cosine(vec, f.questionEmbedding);
    if (s >= (vec.length === DIM ? config.qa.faqSimilarity : config.qa.faqSemanticSimilarity) && (!best || s > best.score)) best = { faq: f, score: s };
  }
  return best?.faq ?? null;
}
