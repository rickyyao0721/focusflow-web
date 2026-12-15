import * as questionsRepo from '../repositories/questions.repo.js';
import * as videosRepo from '../repositories/videos.repo.js';
import * as segmentsRepo from '../repositories/segments.repo.js';
import * as faqsRepo from '../repositories/faqs.repo.js';
import { PROCESSING, ROLES } from '../constants/enums.js';
import { config } from '../config.js';
import { AppError, badRequest, forbidden } from '../utils/errors.js';
import { providers } from '../providers/index.js';
import { scoreSegments, keywords, DIM } from '../providers/embedding.provider.js';
import { REFUSAL } from '../providers/answer.provider.js';
import { loadCourse, studentCanAccess } from './courseAccess.service.js';
import { findExact, findSimilar, normalizeQuestion } from './faq.service.js';
import { logEvent } from './usageLog.service.js';

const dayStart = () => {
  const off = config.tzOffsetMinutes * 60_000;
  return new Date(Math.floor((Date.now() + off) / 86_400_000) * 86_400_000 - off);
};
const monthStart = () => {
  const off = config.tzOffsetMinutes * 60_000;
  const d = new Date(Date.now() + off);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) - off);
};

// 失敗的回答不扣次數；網頁與 LINE 合併計算。
export const countToday = (userId) => questionsRepo.countAnswerable(userId, dayStart());

export async function usage(userId) {
  const used = await countToday(userId);
  return { dailyLimit: config.qa.dailyLimit, used, remaining: Math.max(0, config.qa.dailyLimit - used), questionMaxLength: config.qa.questionMaxLength };
}

export function cleanQuestion(raw) {
  const q = String(raw ?? '').trim();
  if (!q) throw badRequest('VALIDATION_ERROR', '請輸入問題', { field: 'question' });
  // 疑似非 UTF-8（出現取代字元或控制字元）
  // eslint-disable-next-line no-control-regex
  if (q.includes('�') || /[\u0000-\u0008\u000B\u000C\u000E-\u001F]/.test(q)) throw badRequest('VALIDATION_ERROR', '問題含有無法辨識的字元，請重新輸入', { field: 'question' });
  if ([...q].length > config.qa.questionMaxLength) {
    throw badRequest('QUESTION_TOO_LONG', `問題不可超過 ${config.qa.questionMaxLength} 字`, { field: 'question', max: config.qa.questionMaxLength });
  }
  return q;
}

// 送出當下重新確認課程存取權（修課撤銷、課程下架立即生效）。
export async function requireAskable(user, courseId) {
  if (user.role !== ROLES.STUDENT) throw forbidden('COURSE_ACCESS_DENIED', '只有修課學生可以提問');
  const course = await loadCourse(courseId);
  if (!(await studentCanAccess(user, course))) throw forbidden('COURSE_ACCESS_DENIED', '您沒有此課程的存取權限');
  return course;
}

// 進入快取判斷之前先檢查每日次數（快取命中的提問同樣計入）。
export async function assertDailyLimit(userId) {
  if ((await countToday(userId)) >= config.qa.dailyLimit) {
    throw new AppError(429, 'QA_DAILY_LIMIT_EXCEEDED', `今日提問次數已達上限（${config.qa.dailyLimit} 次）`, { limit: config.qa.dailyLimit });
  }
}

async function assertMonthlyQuota(userId) {
  const since = monthStart();
  const [global, mine] = await Promise.all([questionsRepo.countAiCalled(since), questionsRepo.countAiCalled(since, userId)]);
  if (global >= config.qa.monthlyGlobalQuota || mine >= config.qa.monthlyUserQuota) {
    throw new AppError(429, 'QA_QUOTA_EXCEEDED', '本月 AI 問答用量已達上限，請稍後再試或聯絡教師');
  }
}

// 引用只來自「本次實際檢索到的片段」；FAQ 命中前重新確認引用仍在課程範圍內。
async function citationsStillValid(course, matches) {
  if (!matches?.length) return false;
  const ok = new Set(await videosRepo.completedIdsInCourse(course.id));
  const segs = await segmentsRepo.countLeavesByChunk(matches.map((m) => m.chunkId));
  return matches.every((m) => ok.has(String(m.videoId))) && segs === matches.length;
}

// 只在課程授權的影片範圍內檢索；依相關度取前 topK 段（手冊：15 段交給回答生成，由它回報實際採用哪些）。
export async function retrieveSegments(course, query, qVec) {
  const completed = (await videosRepo.findMounted(course.id)).filter((v) => v.processing.status === PROCESSING.COMPLETED);
  if (!completed.length) return [];
  const titles = new Map(completed.map((v) => [v.id, v.title]));
  const allowed = [...titles.keys()];
  let segs = await segmentsRepo.listLeavesByVideos(allowed);
  if (config.qa.hierarchicalEnabled) segs = await narrowByParents(allowed, query, qVec, segs);
  return scoreSegments(query, qVec, segs)
    .filter((x) => x.score >= (qVec.length === DIM ? config.qa.retrievalMinScore : config.qa.semanticMinScore))
    .sort((a, b) => b.score - a.score || a.segment.startSec - b.segment.startSec)
    .slice(0, config.qa.topK)
    .map(({ segment: s, score }) => ({ videoId: s.videoId, chunkId: s.chunkId, videoTitle: titles.get(s.videoId), startSec: s.startSec, endSec: s.endSec, text: s.text, score: Math.round(score * 1000) / 1000 }));
}

// 階層式檢索（Gate 開啟時）：先在目前世代且啟用中的 Parent 找出最相關的上層脈絡，再依 childChunkIds 回查 Leaf。
// 只在授權影片範圍內；沒有可用的 Parent 時退回全部 Leaf，不會退到範圍外。
async function narrowByParents(allowedVideoIds, query, qVec, leaves) {
  const parents = await segmentsRepo.listActiveParents(allowedVideoIds);
  const current = new Map();
  for (const p of parents) current.set(p.videoId, Math.max(current.get(p.videoId) ?? 0, p.generationVersion));
  const usable = parents.filter((p) => p.generationVersion === current.get(p.videoId));
  if (!usable.length) return leaves;
  const top = scoreSegments(query, qVec, usable)
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, config.qa.parentTopK);
  if (!top.length) return leaves;
  const ids = new Set(top.flatMap((x) => x.segment.childChunkIds));
  return leaves.filter((l) => ids.has(l.chunkId));
}

async function record(user, course, question, source, data) {
  const q = await questionsRepo.insert({
    userId: user.id, courseId: course.id, question, source, askedAt: new Date(),
    answer: data.answer ?? '', status: data.status, fromCache: Boolean(data.fromCache), aiCalled: Boolean(data.aiCalled),
    errorCode: data.errorCode ?? null, questionEmbedding: data.vec ?? [],
    matchCount: data.citations?.length ?? 0, topSegmentId: data.citations?.[0]?.chunkId ?? null,
    matches: (data.citations ?? []).map((c) => ({ chunkId: c.chunkId, videoId: c.videoId, videoTitle: c.videoTitle, startSec: c.startSec, endSec: c.endSec, score: c.score })),
  });
  if (data.status !== 'failed') await logEvent({ userId: user.id, courseId: course.id, event: 'ask', metadata: { questionId: String(q.id), source, status: data.status, fromCache: Boolean(data.fromCache) } });
  return q;
}

// 問答主流程（網頁對話與 LINE 共用）。回傳 { status, answer, citations, fromCache }；
// 失敗時丟出 AppError（502 provider 錯誤／429 配額），並已寫入一筆 failed 提問紀錄。
export async function askQuestion({ user, courseId, question, history = [], source = 'api', retrievalQuestion }) {
  const course = await requireAskable(user, courseId);
  const q = cleanQuestion(question);
  await assertDailyLimit(user.id);
  const useCache = history.length === 0; // 追問依賴上下文，一律重新檢索
  const normalized = normalizeQuestion(q);

  if (useCache) {
    const hit = await findExact(course.id, normalized);
    if (hit && (await citationsStillValid(course, hit.matches))) {
      await faqsRepo.hit(hit.id);
      await record(user, course, q, source, { status: 'answered', answer: hit.answer, citations: hit.matches, fromCache: true });
      return { status: 'answered', answer: hit.answer, citations: hit.matches, fromCache: true };
    }
  }

  await assertMonthlyQuota(user.id);
  let vec;
  try {
    vec = await providers.embedding.embed(q);
  } catch (e) {
    console.error('[qa] embedding provider failed:', e?.code ?? e?.name, e?.status ?? '', String(e?.detail ?? e?.message ?? '').slice(0, 200));
    await record(user, course, q, source, { status: 'failed', aiCalled: true, errorCode: 'EMBEDDING_PROVIDER_ERROR' });
    throw new AppError(502, 'EMBEDDING_PROVIDER_ERROR', '向量服務暫時無法使用，請稍後重試');
  }

  if (useCache) {
    const hit = await findSimilar(course.id, vec);
    if (hit && (await citationsStillValid(course, hit.matches))) {
      await faqsRepo.hit(hit.id);
      await record(user, course, q, source, { status: 'answered', answer: hit.answer, citations: hit.matches, fromCache: true, aiCalled: true, vec });
      return { status: 'answered', answer: hit.answer, citations: hit.matches, fromCache: true };
    }
  }

  // 先以本題單獨檢索（使用者換主題時，不被上一題稀釋）。只有「自己幾乎沒有內容的追問」（如「它呢？」）
  // 才併入前文補回主題；自己帶了完整內容、只是與課程無關的問題，直接視為資料不足，不借用上一題的答案。
  let sources = await retrieveSegments(course, q, vec);
  if (!sources.length && retrievalQuestion && retrievalQuestion !== q && keywords(q).size <= 1) {
    sources = await retrieveSegments(course, retrievalQuestion, await providers.embedding.embed(retrievalQuestion));
  }
  if (!sources.length) {
    await record(user, course, q, source, { status: 'no_match', answer: REFUSAL, aiCalled: true, vec });
    return { status: 'no_match', answer: REFUSAL, citations: [], fromCache: false };
  }

  let result;
  try {
    result = await providers.answer.answer(q, sources, history);
  } catch (e) {
    console.error('[qa] answer provider failed:', e?.code ?? e?.name, e?.status ?? '', String(e?.detail ?? e?.message ?? '').slice(0, 200));
    await record(user, course, q, source, { status: 'failed', aiCalled: true, errorCode: 'ANSWER_PROVIDER_ERROR', vec });
    throw new AppError(502, 'ANSWER_PROVIDER_ERROR', '回答服務暫時無法使用，請稍後重試');
  }
  const used = (result.usedIndexes ?? []).map((i) => sources[i]).filter(Boolean);
  if (result.refused || !used.length) {
    await record(user, course, q, source, { status: 'no_match', answer: REFUSAL, aiCalled: true, vec });
    return { status: 'no_match', answer: REFUSAL, citations: [], fromCache: false };
  }
  await record(user, course, q, source, { status: 'answered', answer: result.answer, citations: used, aiCalled: true, vec });
  if (useCache) {
    await faqsRepo.insertIfAbsent({ courseId: course.id, normalized, question: q, answer: result.answer, matches: used, questionEmbedding: vec }).catch(() => {});
  }
  return { status: 'answered', answer: result.answer, citations: used, fromCache: false };
}

