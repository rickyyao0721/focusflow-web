import { ok } from '../utils/http.js';
import { toPublicUser } from '../dto/user.dto.js';
import * as users from '../services/user.service.js';
import * as notifications from '../services/notification.service.js';
import { config } from '../config.js';
import { getDashboard } from '../services/dashboard.service.js';

export const getMe = async (req, res) => ok(res, { user: toPublicUser(req.user), feedbackFormUrl: config.feedbackFormUrl, lineBotBasicId: config.line.botBasicId });
export const updateMe = async (req, res) => ok(res, { user: await users.updateProfile(req.user.id, req.body ?? {}) });
export const uploadAvatar = async (req, res) => ok(res, { user: await users.saveAvatar(req.user.id, req.file) });
export const getAvatar = async (req, res) => {
  const avatar = await users.getOwnAvatar(req.user.id);
  res.set('Content-Type', avatar.mimeType);
  res.set('Cache-Control', 'private, no-store');
  res.send(avatar.data);
};

export const listNotifications = async (req, res) => {
  const { cursor, limit, unread } = req.query;
  const page = await notifications.listNotifications(req.user.id, { cursor, limit, unreadOnly: unread === 'true' });
  ok(res, { ...page, unreadCount: await notifications.unreadCount(req.user.id) });
};
export const readNotification = async (req, res) => ok(res, { notification: await notifications.markRead(req.user.id, req.params.id) });
export const readAllNotifications = async (req, res) => ok(res, await notifications.markAllRead(req.user.id));
export const dashboard = async (req, res) => ok(res, await getDashboard(req.user));
