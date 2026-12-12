import { isId } from '../utils/ids.js';
import * as notificationsRepo from '../repositories/notifications.repo.js';
import * as users from '../repositories/users.repo.js';
import { ROLES } from '../constants/enums.js';
import { badRequest, notFound } from '../utils/errors.js';

const toDto = (n) => ({
  id: String(n.id),
  source: n.source,
  title: n.title,
  content: n.content,
  urgent: n.urgent,
  read: Boolean(n.readAt),
  readAt: n.readAt,
  courseIds: n.courseIds.map(String),
  videoId: n.videoId ? String(n.videoId) : null,
  scriptId: n.scriptId ? String(n.scriptId) : null,
  createdAt: n.createdAt,
});

// 游標分頁：cursor 為上一頁最後一筆的 _id（新到舊）。
export async function listNotifications(userId, { cursor, limit = 20, unreadOnly = false } = {}) {
  const size = Math.min(Math.max(parseInt(limit, 10) || 20, 1), 50);
  if (cursor && !isId(cursor)) throw badRequest('INVALID_CURSOR', '分頁游標不正確');
  const rows = await notificationsRepo.list(userId, { cursor, limit: size + 1, unreadOnly });
  const hasMore = rows.length > size;
  const items = rows.slice(0, size).map(toDto);
  return { items, nextCursor: hasMore ? items[items.length - 1].id : null };
}

export const unreadCount = (userId) => notificationsRepo.unreadCount(userId);

export async function markRead(userId, id) {
  if (!isId(id)) throw notFound('NOTIFICATION_NOT_FOUND', '找不到通知');
  const n = await notificationsRepo.markRead(id, userId);
  if (!n) throw notFound('NOTIFICATION_NOT_FOUND', '找不到通知');
  return toDto(n);
}

export async function markAllRead(userId) {
  return { updated: await notificationsRepo.markAllRead(userId) };
}

// 供其他服務（影片處理完成、短影音退回）呼叫；dedupeKey 可擋下重複通知。
export const createNotification = (data) => notificationsRepo.insert(data);

// FR-18：管理員對所有啟用中的學生發送系統公告。
export async function broadcastAnnouncement(adminId, { title, content, urgent = false }) {
  if (!String(title ?? '').trim() || !String(content ?? '').trim()) {
    throw badRequest('INVALID_ANNOUNCEMENT', '請輸入公告標題與內容');
  }
  const students = (await users.list({ role: ROLES.STUDENT, limit: 100000 })).filter((u) => u.isActive);
  if (students.length === 0) return { recipients: 0 };
  await notificationsRepo.insertMany(
    students.map((s) => ({
      recipientId: s.id,
      source: 'system_maintenance',
      title: String(title).trim(),
      content: String(content).trim(),
      urgent: Boolean(urgent),
      createdBy: adminId,
    })),
  );
  return { recipients: students.length };
}
