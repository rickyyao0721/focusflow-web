import * as enrollments from '../repositories/enrollments.repo.js';
import * as users from '../repositories/users.repo.js';
import { isUniqueViolation } from '../db/sql.js';
import { isId } from '../utils/ids.js';
import { IMPORT_MAX_ROWS, ROLES } from '../constants/enums.js';
import { config } from '../config.js';
import { badRequest, notFound } from '../utils/errors.js';
import { normalizeEmail, requireEmail, optionalText } from '../utils/validators.js';
import { requireManageableCourse } from './courseAccess.service.js';
import { hashPassword } from './auth.service.js';

const toDto = (e, student) => ({
  id: String(e.id),
  studentId: String(e.studentId),
  name: student?.name ?? null,
  email: student?.email ?? null,
  school: student?.school ?? null,
  department: student?.department ?? null,
  isActiveAccount: student ? student.isActive : null,
  status: e.status,
  enrolledAt: e.enrolledAt,
  revokedAt: e.revokedAt,
  progress: e.progress,
});

// 建立或重新啟用修課資格（冪等）：重複指派不產生第二筆，並保留原觀看進度。
const upsertActive = (courseId, studentId, assignerId) => enrollments.assign(studentId, courseId, assignerId);

export async function listEnrollments(user, courseId) {
  const course = await requireManageableCourse(user, courseId);
  const rows = await enrollments.listByCourse(course.id);
  const map = new Map((await users.findByIds(rows.map((r) => r.studentId))).map((s) => [s.id, s]));
  const items = rows.map((r) => toDto(r, map.get(r.studentId)));
  // 有效在前、已撤銷在後；同狀態依姓名排序
  items.sort((a, b) => (a.status === b.status ? String(a.name).localeCompare(String(b.name), 'zh-Hant') : a.status === 'active' ? -1 : 1));
  return { items, activeCount: items.filter((i) => i.status === 'active').length };
}

// FR-06：以學生完整 Email 指派（E2：找不到啟用中學生 → 404 STUDENT_NOT_FOUND）。
export async function assignByEmail(user, courseId, { email }) {
  const course = await requireManageableCourse(user, courseId);
  const clean = requireEmail(email);
  const student = await users.findByEmail(clean, { activeOnly: true });
  if (!student || student.role !== ROLES.STUDENT) throw notFound('STUDENT_NOT_FOUND', '找不到符合此 Email 的啟用中學生帳號');
  const enr = await upsertActive(course.id, student.id, user.id);
  return toDto(enr, student);
}

function validateRow(raw, seen) {
  const name = String(raw?.name ?? '').trim();
  const emailRaw = normalizeEmail(raw?.email);
  const studentNo = String(raw?.studentNo ?? '').trim();
  if (!name) return { reason: '姓名空白' };
  if (name.length > 50) return { reason: '姓名過長（上限 50 字）' };
  try {
    requireEmail(emailRaw);
  } catch {
    return { reason: 'Email 格式錯誤' };
  }
  if (studentNo.length < config.passwordMinLength) return { reason: `學號過短（至少 ${config.passwordMinLength} 碼）` };
  if (seen.has(emailRaw)) return { reason: '檔內 Email 重複' };
  let school; let department;
  try {
    school = optionalText(raw?.school, 'school', '學校') ?? null;
    department = optionalText(raw?.department, 'department', '科系') ?? null;
  } catch (e) {
    return { reason: e.message };
  }
  return { name, email: emailRaw, studentNo, school, department };
}

// FR-06：名單匯入。整份無效或超過上限 → 400；單列失敗只略過該列並記錄原因。
// 既有帳號只被加入修課，不改動密碼或角色；新帳號以學號作為初始密碼。
export async function importRoster(user, courseId, { rows } = {}) {
  const course = await requireManageableCourse(user, courseId);
  if (!Array.isArray(rows) || rows.length === 0) {
    throw badRequest('VALIDATION_ERROR', '名單格式不正確，需為包含姓名、Email、學號的陣列', { field: 'rows' });
  }
  if (rows.length > IMPORT_MAX_ROWS) {
    throw badRequest('VALIDATION_ERROR', `名單一次最多 ${IMPORT_MAX_ROWS} 筆（目前 ${rows.length} 筆）`, { field: 'rows' });
  }
  const created = [];
  const enrolled = [];
  const skipped = [];
  const seen = new Set();
  for (let i = 0; i < rows.length; i += 1) {
    const line = i + 1;
    const v = validateRow(rows[i], seen);
    const emailForReport = normalizeEmail(rows[i]?.email);
    if (v.reason) {
      skipped.push({ row: line, email: emailForReport, reason: v.reason });
      continue;
    }
    seen.add(v.email);
    let student = await users.findByEmail(v.email);
    if (student && (student.role !== ROLES.STUDENT || !student.isActive)) {
      skipped.push({ row: line, email: v.email, reason: student.role !== ROLES.STUDENT ? '帳號不是學生' : '帳號已停用' });
      continue;
    }
    let isNew = false;
    if (!student) {
      try {
        student = await users.insert({ name: v.name, email: v.email, role: ROLES.STUDENT, passwordHash: await hashPassword(v.studentNo), school: v.school, department: v.department });
        isNew = true;
      } catch (e) {
        if (!isUniqueViolation(e)) throw e;
        student = await users.findByEmail(v.email);
        if (!student || student.role !== ROLES.STUDENT || !student.isActive) {
          skipped.push({ row: line, email: v.email, reason: '帳號不是學生或已停用' });
          continue;
        }
      }
    }
    await upsertActive(course.id, student.id, user.id);
    if (isNew) created.push({ row: line, email: v.email });
    enrolled.push({ row: line, email: v.email });
  }
  return { created, enrolled, skipped };
}

// FR-06：撤銷保留紀錄；同時清除該學生以本課程作為 LINE 目前課程的設定與對話歷史。
export async function revokeEnrollment(user, courseId, studentId) {
  const course = await requireManageableCourse(user, courseId);
  const current = isId(String(studentId)) ? await enrollments.find(studentId, course.id, { activeOnly: true }) : null;
  if (!current) throw notFound('ENROLLMENT_NOT_FOUND', '找不到此學生的有效修課資格');
  const enr = await enrollments.patch(current.id, { status: 'revoked', revokedAt: new Date(), revokedBy: user.id });
  await users.clearLineScopeIf(studentId, course.id);
  const student = await users.findById(studentId);
  return toDto(enr, student);
}
