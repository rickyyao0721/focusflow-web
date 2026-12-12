import * as scripts from '../repositories/shortScripts.repo.js';
import * as questions from '../repositories/questions.repo.js';
import * as courses from '../repositories/courses.repo.js';
import { ALLOWED_TRANSITIONS } from '../constants/shortScript.js';
import { SCRIPT_STATUS } from '../constants/enums.js';
import { config } from '../config.js';
import { AppError, badRequest, notFound } from '../utils/errors.js';
import { isId } from '../utils/ids.js';
import { providers } from '../providers/index.js';
import { normalizeText } from '../providers/embedding.provider.js';
import { requireManageableCourse } from './courseAccess.service.js';
import { retrieveSegments } from './qa.service.js';
import { logEvent } from './usageLog.service.js';
import { BEATS } from '../providers/script.provider.js';

export const dto = (s) => ({
  id: String(s.id), courseId: String(s.courseId), topic: s.topic, topicKey: s.topicKey, status: s.status,
  sourceQuestions: s.sourceQuestions, selectionReason: s.selectionReason,
  evidence: s.evidence, evidenceFrozenAt: s.evidenceFrozenAt,
  versions: s.versions, latestVersion: s.versions.at(-1) ?? null, dismissReason: s.dismissReason,
  createdBy: s.createdBy ? String(s.createdBy) : null, createdAt: s.createdAt, updatedAt: s.updatedAt,
});

export const assertTransition = (s, to) => {
  if (!ALLOWED_TRANSITIONS[s.status]?.includes(to)) {
    throw new AppError(409, 'SHORT_SCRIPT_STATE_INVALID', `腳本目前狀態（${s.status}）不可轉為 ${to}`);
  }
};

async function loadScript(user, id) {
  if (!isId(String(id))) throw notFound('SHORT_SCRIPT_NOT_FOUND', '找不到腳本');
  const s = await scripts.findById(id);
  if (!s) throw notFound('SHORT_SCRIPT_NOT_FOUND', '找不到腳本');
  await requireManageableCourse(user, s.courseId);
  return s;
}
export const getScript = async (user, id) => dto(await loadScript(user, id));
export { loadScript };

// 候選主題：由課程提問彙整（正規化後相同的已回答問題），需被問過至少 minAsks 次，且尚未建立過腳本（含已放棄者，不降低門檻）。
export async function listCandidates(user, courseId) {
  const course = await requireManageableCourse(user, courseId);
  const qs = await questions.listForCourse(course.id, { statuses: ['answered'] });
  const groups = new Map();
  for (const q of qs) {
    const key = normalizeText(q.question);
    const g = groups.get(key) ?? { topicKey: key, topic: q.question, askCount: 0, students: new Set() };
    g.askCount += 1; g.students.add(q.userId);
    groups.set(key, g);
  }
  const used = new Set(await scripts.topicKeysOfCourse(course.id));
  return [...groups.values()]
    .filter((g) => g.askCount >= config.shorts.minAsks && !used.has(g.topicKey))
    .map((g) => ({ topicKey: g.topicKey, topic: g.topic, askCount: g.askCount, studentCount: g.students.size }))
    .sort((a, b) => b.studentCount - a.studentCount || b.askCount - a.askCount);
}

// 以一或多個查詢檢索並合併（同一片段取最高分）。回饋文字只會「補充」證據，不會稀釋原主題的檢索結果。
async function freezeEvidence(course, queries) {
  const merged = new Map();
  for (const q of [].concat(queries).filter((x) => String(x ?? '').trim())) {
    for (const s of await retrieveSegments(course, q, await providers.embedding.embed(q))) {
      const cur = merged.get(s.chunkId);
      if (!cur || s.score > cur.score) merged.set(s.chunkId, s);
    }
  }
  const segs = [...merged.values()].sort((a, b) => b.score - a.score).slice(0, config.shorts.evidenceMax);
  if (segs.length < config.shorts.evidenceMin) {
    throw new AppError(422, 'SHORT_SCRIPT_EVIDENCE_EMPTY', `檢索不到足夠的課程片段作為證據（至少需要 ${config.shorts.evidenceMin} 段）`);
  }
  return segs.map((s, i) => ({ code: `E${i + 1}`, chunkId: s.chunkId, videoId: s.videoId, videoTitle: s.videoTitle, startSec: s.startSec, endSec: s.endSec, text: s.text, score: s.score }));
}

export async function createScript(user, courseId, { topicKey } = {}) {
  const course = await requireManageableCourse(user, courseId);
  const candidates = await listCandidates(user, courseId);
  const pick = topicKey ? candidates.find((c) => c.topicKey === normalizeText(topicKey)) : candidates[0];
  if (!pick) throw new AppError(422, 'SHORT_SCRIPT_NO_CANDIDATE', '沒有通過篩選的候選主題');
  const evidence = await freezeEvidence(course, [pick.topic]);
  const script = await scripts.create({
    courseId: course.id, topic: pick.topic, topicKey: pick.topicKey, createdBy: user.id,
    sourceQuestions: [{ question: pick.topic, askCount: pick.askCount, studentCount: pick.studentCount }],
    selectionReason: { askCount: pick.askCount, studentCount: pick.studentCount, rankedAmong: candidates.length },
    evidence, evidenceFrozenAt: new Date(),
  });
  return dto(script);
}

export async function listScripts(user, courseId) {
  const course = await requireManageableCourse(user, courseId);
  return (await scripts.listByCourse(course.id)).map(dto);
}

// 引用只能來自凍結證據；八拍齊全、字幕不得過長。
export function validateScript(payload, evidence) {
  const codes = new Set(evidence.map((e) => e.code));
  if (!payload || !Array.isArray(payload.beats) || payload.beats.length !== BEATS.length) return '腳本格式不正確（需要八拍）';
  for (const [i, b] of payload.beats.entries()) {
    if (b.beat !== BEATS[i]) return `第 ${i + 1} 拍應為 ${BEATS[i]}`;
    if (!String(b.caption ?? '').trim() || String(b.caption).length > 40) return `第 ${i + 1} 拍字幕為空或超過 40 字`;
    if (!Array.isArray(b.citations) || !b.citations.length) return `第 ${i + 1} 拍沒有引用證據`;
    if (b.citations.some((c) => !codes.has(c))) return `第 ${i + 1} 拍引用了凍結證據以外的片段`;
  }
  return null;
}

export async function generateScript(user, id) {
  const s = await loadScript(user, id);
  assertTransition(s, SCRIPT_STATUS.GENERATED);
  const last = s.versions.at(-1);
  // retrieval 類回饋：先重新凍結證據；narrative 類沿用原證據改寫。
  if (s.status === SCRIPT_STATUS.CHANGES_REQUESTED && last?.feedbackType === 'retrieval') {
    const course = await courses.findById(s.courseId);
    s.evidence = await freezeEvidence(course, [s.topic, last.feedback]);
    s.evidenceFrozenAt = new Date();
  }
  const feedback = s.status === SCRIPT_STATUS.CHANGES_REQUESTED ? last?.feedback : null;
  let payload = null;
  let problem = null;
  for (let i = 0; i < config.shorts.maxGenerateAttempts; i += 1) {
    try {
      payload = await providers.script.generate({ topic: s.topic, evidence: s.evidence, feedback });
    } catch (e) {
      if (e?.code === 'ARC_NOT_APPLICABLE') throw new AppError(422, 'SHORT_SCRIPT_ARC_NOT_APPLICABLE', '這組證據不適用八拍敘事結構');
      throw new AppError(502, 'SHORT_SCRIPT_GENERATION_FAILED', '腳本生成服務暫時無法使用');
    }
    problem = validateScript(payload, s.evidence);
    if (!problem) break;
  }
  if (problem) throw new AppError(502, 'SHORT_SCRIPT_CITATION_INVALID', `腳本生成結果未通過檢查：${problem}`); // 狀態不變
  s.versions.push({ version: s.versions.length + 1, payload, generatedAt: new Date() });
  s.status = SCRIPT_STATUS.GENERATED;
  const saved = await scripts.save(s);
  await logEvent({ userId: user.id, courseId: s.courseId, event: 'short_script_generate', metadata: { scriptId: String(s.id), version: s.versions.length } });
  return dto(saved);
}

// 教師審核介面沒有「核准」：approved 只由成品上架觸發。
export async function reviewScript(user, id, { decision, feedbackType, feedback, reason } = {}) {
  const s = await loadScript(user, id);
  if (decision === 'request_changes') {
    assertTransition(s, SCRIPT_STATUS.CHANGES_REQUESTED);
    if (!['retrieval', 'narrative'].includes(feedbackType)) throw badRequest('VALIDATION_ERROR', '請指定回饋類型（retrieval 或 narrative）', { field: 'feedbackType' });
    const text = String(feedback ?? '').trim();
    if (!text) throw badRequest('VALIDATION_ERROR', '要求修改時必須填寫回饋', { field: 'feedback' });
    const v = s.versions.at(-1);
    if (v) Object.assign(v, { feedback: text.slice(0, 1000), feedbackType, reviewedBy: user.id, reviewedAt: new Date() });
    s.status = SCRIPT_STATUS.CHANGES_REQUESTED;
  } else if (decision === 'dismiss') {
    assertTransition(s, SCRIPT_STATUS.DISMISSED);
    const text = String(reason ?? '').trim();
    if (!text) throw badRequest('VALIDATION_ERROR', '放棄主題時必須填寫理由', { field: 'reason' });
    s.status = SCRIPT_STATUS.DISMISSED;
    s.dismissReason = text.slice(0, 500);
  } else throw badRequest('VALIDATION_ERROR', 'decision 只能是 request_changes 或 dismiss（核准只由成品上架觸發）', { field: 'decision' });
  return dto(await scripts.save(s));
}
