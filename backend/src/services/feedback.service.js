import * as feedbackRepo from '../repositories/feedback.repo.js';
import * as users from '../repositories/users.repo.js';
import { FEEDBACK_CATEGORIES, FEEDBACK_SEVERITIES, FEEDBACK_STATUSES, ROLES } from '../constants/enums.js';
import { config } from '../config.js';
import { badRequest, forbidden, notFound } from '../utils/errors.js';
import { isId } from '../utils/ids.js';
import { assertImage } from './user.service.js';

const dto = (f, user) => ({
  id: String(f.id), userId: String(f.userId), role: f.role,
  user: user ? { id: String(user.id), name: user.name, email: user.email } : undefined,
  category: f.category, severity: f.severity, description: f.description, pageContext: f.pageContext,
  courseVideoName: f.courseVideoName, status: f.status, adminNote: f.adminNote,
  attachments: f.attachments.map((a) => ({ id: String(a.fileId), mimeType: a.mimeType, size: a.size, originalName: a.originalName })),
  createdAt: f.createdAt, updatedAt: f.updatedAt,
});

// FR-23：學生與教師可提交問題回報（最多 3 張 JPEG/PNG/WebP 截圖，每張 10 MiB 內）。
export async function submitFeedback(user, body = {}, files = []) {
  if (user.role === ROLES.ADMIN) throw forbidden('FORBIDDEN', '管理員不使用問題回報，請直接處理回報');
  const description = String(body.description ?? '').trim();
  if (!description) throw badRequest('VALIDATION_ERROR', '請描述遇到的問題', { field: 'description' });
  if (description.length > 2000) throw badRequest('VALIDATION_ERROR', '描述不可超過 2000 字', { field: 'description' });
  if (!FEEDBACK_CATEGORIES.includes(body.category)) throw badRequest('VALIDATION_ERROR', '請選擇問題分類', { field: 'category' });
  if (!FEEDBACK_SEVERITIES.includes(body.severity)) throw badRequest('VALIDATION_ERROR', '請選擇影響程度', { field: 'severity' });
  if (files.length > config.feedback.maxAttachments) throw badRequest('TOO_MANY_ATTACHMENTS', `截圖最多 ${config.feedback.maxAttachments} 張`);
  files.forEach((f) => assertImage(f, config.feedback.maxAttachmentBytes, 'attachments'));
  const fb = await feedbackRepo.create({
    userId: user.id, role: user.role, category: body.category, severity: body.severity, description,
    pageContext: body.pageContext ? String(body.pageContext).slice(0, 200) : null,
    courseVideoName: body.courseVideoName ? String(body.courseVideoName).slice(0, 200) : null,
  }, files.map((f) => ({
    mimeType: f.mimetype, size: f.size, data: f.buffer,
    originalName: Buffer.from(f.originalname || '', 'latin1').toString('utf8').slice(0, 100),
  })));
  return dto(fb);
}

export async function listFeedback({ status, limit = 30, cursor } = {}) {
  if (status && !FEEDBACK_STATUSES.includes(status)) throw badRequest('VALIDATION_ERROR', '狀態不正確', { field: 'status' });
  if (cursor && !isId(String(cursor))) throw badRequest('INVALID_CURSOR', '分頁游標不正確');
  const size = Math.min(Math.max(parseInt(limit, 10) || 30, 1), 100);
  const rows = await feedbackRepo.list({ status, cursor, limit: size + 1 });
  const page = rows.slice(0, size);
  const map = new Map((await users.findByIds([...new Set(page.map((r) => r.userId))])).map((u) => [u.id, u]));
  return { items: page.map((r) => dto(r, map.get(r.userId))), nextCursor: rows.length > size ? String(page.at(-1).id) : null };
}

async function load(id) {
  if (!isId(String(id))) throw badRequest('VALIDATION_ERROR', '識別碼格式不正確', { field: 'id' });
  const f = await feedbackRepo.findById(id);
  if (!f) throw notFound('FEEDBACK_NOT_FOUND', '找不到問題回報');
  return f;
}

export async function getFeedback(id) {
  const f = await load(id);
  return dto(f, await users.findById(f.userId));
}

export async function getAttachment(id, attId) {
  const f = await load(id);
  if (!f.attachments.some((a) => String(a.fileId) === String(attId))) throw notFound('ATTACHMENT_NOT_FOUND', '找不到附件');
  const a = isId(String(attId)) ? await feedbackRepo.findAttachment(f.id, attId) : null;
  if (!a) throw notFound('ATTACHMENT_NOT_FOUND', '找不到附件');
  return a;
}

export async function updateFeedback(id, { status, adminNote } = {}) {
  const f = await load(id);
  const changes = {};
  if (status !== undefined) {
    if (!FEEDBACK_STATUSES.includes(status)) throw badRequest('VALIDATION_ERROR', '處理狀態不正確', { field: 'status' });
    changes.status = status;
  }
  if (adminNote !== undefined) {
    const n = String(adminNote ?? '').trim();
    if (n.length > 1000) throw badRequest('VALIDATION_ERROR', '備註不可超過 1000 字', { field: 'adminNote' });
    changes.adminNote = n || null;
  }
  const updated = await feedbackRepo.update(f.id, changes);
  return dto(updated, await users.findById(updated.userId));
}
