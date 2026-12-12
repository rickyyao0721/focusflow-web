import { dbReady } from '../db.js';
import * as users from '../repositories/users.repo.js';
import * as courses from '../repositories/courses.repo.js';
import * as videos from '../repositories/videos.repo.js';
import * as enrollments from '../repositories/enrollments.repo.js';
import * as questions from '../repositories/questions.repo.js';
import * as usageLogs from '../repositories/usageLogs.repo.js';
import * as auditLog from '../repositories/audit.repo.js';
import { toPublicUser } from '../dto/user.dto.js';
import { ROLE_LIST, ROLES, PROCESSING_LIST } from '../constants/enums.js';
import { config } from '../config.js';
import { AppError, badRequest, notFound } from '../utils/errors.js';
import { isId } from '../utils/ids.js';
import { optionalText } from '../utils/validators.js';
import { providers } from '../providers/index.js';

const fill = (values, rows) => ({ ...Object.fromEntries(values.map((v) => [v, 0])), ...Object.fromEntries(Object.entries(rows).filter(([k]) => values.includes(k))) });
const sinceDays = (n) => new Date(Date.now() - n * 86_400_000);

// FR-19：全站使用統計。
export async function getStats() {
  const [userCounts, courseCounts, videoCounts, events, qStatus, activeStudents, enrollmentCount, cacheHits, qTotal, week] = await Promise.all([
    users.countByRole(),
    courses.countByStatus(),
    videos.countByStatus(),
    usageLogs.countByEvent(),
    questions.countByStatus(),
    users.countBy({ role: ROLES.STUDENT, isActive: true }),
    enrollments.count({ status: 'active' }),
    questions.countAll({ fromCache: true }),
    questions.countAll(),
    questions.perDay(sinceDays(7)),
  ]);
  return {
    users: { ...fill(ROLE_LIST, userCounts), activeStudents },
    courses: fill(['draft', 'published', 'archived'], courseCounts),
    videos: fill(PROCESSING_LIST, videoCounts),
    enrollments: enrollmentCount,
    questions: { total: qTotal, ...fill(['answered', 'no_match', 'failed'], qStatus), cacheHits, cacheHitRate: qTotal ? Math.round((cacheHits / qTotal) * 100) : 0 },
    events,
    questionsLast7Days: week,
  };
}

export async function recentEvents(limit = 50) {
  const rows = await usageLogs.recent(Math.min(Math.max(parseInt(limit, 10) || 50, 1), 200));
  const uMap = new Map((await users.findByIds([...new Set(rows.map((r) => r.userId))])).map((u) => [u.id, u]));
  const cMap = new Map((await courses.findByIds([...new Set(rows.map((r) => r.courseId).filter(Boolean))])).map((c) => [c.id, c]));
  return rows.map((r) => ({
    id: r.id, event: r.event, at: r.timestamp,
    user: uMap.get(r.userId) ? { id: r.userId, name: uMap.get(r.userId).name, role: uMap.get(r.userId).role } : null,
    course: r.courseId && cMap.get(r.courseId) ? { id: r.courseId, title: cMap.get(r.courseId).title } : null,
  }));
}

const isMock = (p) => String(p?.name ?? '').startsWith('mock');

// 系統服務狀態：只回報本程序可直接觀察的事實，不主動呼叫外部服務，也不回傳金鑰或連線字串。
// 模擬（mock）服務明確標示為 mock，不視為正常（NFR-12）。
export function getSystemStatus() {
  const state = (ok, mock) => (!ok ? 'down' : mock ? 'mock' : 'ready');
  const services = {
    database: { status: state(dbReady(), false), detail: dbReady() ? '已連線' : '未連線' },
    aiQa: { status: state(true, isMock(providers.answer) || isMock(providers.embedding)), detail: `回答：${providers.answer.name}；向量：${providers.embedding.name}` },
    lineBot: { status: config.line.channelSecret ? state(true, !config.line.channelAccessToken) : 'unconfigured', detail: config.line.channelSecret ? (config.line.channelAccessToken ? '已設定' : '已設定 Secret，未設定 Access Token（回覆僅記錄，不送出）') : '未設定 Channel Secret' },
    sttPipeline: { status: state(true, config.video.processingMode === 'auto' || isMock(providers.transcribe)), detail: config.video.processingMode === 'auto' ? '內建 mock 處理器（非真實語音辨識）' : '等待外部 Pipeline 回報' },
    youtubeUpload: { status: !config.video.youtubeUploadEnabled ? 'disabled' : isMock(providers.youtube) ? 'mock' : 'ready', detail: config.video.youtubeUploadEnabled ? providers.youtube.name : '未啟用' },
  };
  // degraded：有服務故障；incomplete：全部可運作但仍有 mock 或未設定的服務（不視為正式環境就緒）。
  const list = Object.values(services);
  const overall = list.some((s) => s.status === 'down') ? 'degraded' : list.some((s) => ['mock', 'unconfigured'].includes(s.status)) ? 'incomplete' : 'ready';
  return { overall, services, features: { shortScript: config.features.shortScript }, checkedAt: new Date() };
}

export async function listUsers({ query, role, limit = 50, cursor } = {}) {
  if (role && !ROLE_LIST.includes(role)) throw badRequest('VALIDATION_ERROR', '角色不正確', { field: 'role' });
  if (cursor && !isId(String(cursor))) throw badRequest('INVALID_CURSOR', '分頁游標不正確');
  const q = query ? String(query).trim().slice(0, 50) : null; // 搜尋字串以參數傳入並跳脫 LIKE 萬用字元，不組成 SQL
  const size = Math.min(Math.max(parseInt(limit, 10) || 50, 1), 200);
  const rows = await users.list({ q, role, cursor, limit: size + 1 });
  const page = rows.slice(0, size);
  return { items: page.map(toPublicUser), nextCursor: rows.length > size ? String(page.at(-1).id) : null };
}

// UC-09：維護姓名、角色與啟用狀態。不能改自己，也不能讓系統失去最後一位啟用中的管理員。
export async function updateUser(actor, id, { name, role, isActive, school, department } = {}) {
  if (!isId(String(id))) throw badRequest('VALIDATION_ERROR', '識別碼格式不正確', { field: 'userId' });
  const u = await users.findById(id);
  if (!u) throw notFound('USER_NOT_FOUND', '找不到使用者');
  if (role !== undefined && !ROLE_LIST.includes(role)) throw badRequest('VALIDATION_ERROR', '角色不正確', { field: 'role' });
  if (isActive !== undefined && typeof isActive !== 'boolean') throw badRequest('VALIDATION_ERROR', 'isActive 必須是布林值', { field: 'isActive' });
  const roleChange = role !== undefined && role !== u.role;
  const disabling = isActive === false && u.isActive;
  if ((roleChange || disabling) && String(u.id) === String(actor.id)) throw new AppError(409, 'CANNOT_MODIFY_SELF', '不能變更自己的角色或停用自己的帳號');
  if ((roleChange && u.role === ROLES.ADMIN) || (disabling && u.role === ROLES.ADMIN)) {
    if ((await users.countBy({ role: ROLES.ADMIN, isActive: true, exceptId: u.id })) === 0) throw new AppError(409, 'LAST_ADMIN', '系統必須至少保留一位啟用中的管理員');
  }
  if (roleChange && u.role === ROLES.TEACHER && (await courses.teacherHasCourses(u.id))) {
    throw new AppError(409, 'TEACHER_HAS_COURSES', '這位教師仍擁有課程，請先在課程管理更換授課教師');
  }
  const changes = {};
  if (name !== undefined) {
    const n = String(name).trim();
    if (!n || n.length > 50) throw badRequest('INVALID_NAME', '姓名需為 1 到 50 字', { field: 'name' });
    changes.name = n;
  }
  if (school !== undefined) changes.school = optionalText(school, 'school', '學校');
  if (department !== undefined) changes.department = optionalText(department, 'department', '科系');
  if (roleChange) changes.role = role;
  if (isActive !== undefined) changes.isActive = isActive;
  const updated = await users.patch(u.id, changes);
  await auditLog.record({ actor, action: 'user.update', targetType: 'user', targetId: u.id, detail: { changes: Object.keys(changes), role: changes.role, isActive: changes.isActive } });
  return toPublicUser(updated);
}

export async function listAllVideos({ courseId, status } = {}) {
  if (courseId && !isId(String(courseId))) throw badRequest('VALIDATION_ERROR', 'courseId 格式不正確');
  if (status && !PROCESSING_LIST.includes(status)) throw badRequest('VALIDATION_ERROR', '狀態不正確');
  const rows = await videos.listAdmin({ courseId, status, limit: 200 });
  const cMap = new Map((await courses.findByIds([...new Set(rows.map((v) => v.courseId))])).map((c) => [c.id, c.title]));
  return rows.map((v) => ({
    id: v.id, title: v.title, courseId: v.courseId, courseTitle: cMap.get(v.courseId) ?? null,
    sourceType: v.sourceType, status: v.processing.status, errorMessage: v.processing.errorMessage, durationSec: v.durationSec,
    fileSize: v.fileSize, createdAt: v.createdAt,
  }));
}
