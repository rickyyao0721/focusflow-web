import { ok } from '../utils/http.js';
import * as notifications from '../services/notification.service.js';
import * as admin from '../services/admin.service.js';
import * as feedback from '../services/feedback.service.js';
import { startReindex } from '../services/reindex.service.js';
import * as ai from '../services/aiSettings.service.js';
import { listTeachers } from '../services/course.service.js';

export const announce = async (req, res) => ok(res, await notifications.broadcastAnnouncement(req.user.id, req.body ?? {}), 201);
export const teachers = async (_req, res) => ok(res, { items: await listTeachers() });
export const stats = async (_req, res) => ok(res, await admin.getStats());
export const events = async (req, res) => ok(res, { items: await admin.recentEvents(req.query.limit) });
export const systemStatus = async (_req, res) => ok(res, admin.getSystemStatus());
export const users = async (req, res) => ok(res, await admin.listUsers(req.query));
export const updateUser = async (req, res) => ok(res, { user: await admin.updateUser(req.user, req.params.userId, req.body ?? {}) });
export const videos = async (req, res) => ok(res, { items: await admin.listAllVideos(req.query) });
export const feedbackList = async (req, res) => ok(res, await feedback.listFeedback(req.query));
export const feedbackGet = async (req, res) => ok(res, { feedback: await feedback.getFeedback(req.params.id) });
export const feedbackUpdate = async (req, res) => ok(res, { feedback: await feedback.updateFeedback(req.params.id, req.body ?? {}) });
export const feedbackAttachment = async (req, res) => {
  const a = await feedback.getAttachment(req.params.id, req.params.attId);
  res.set({ 'Content-Type': a.mimeType, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' });
  res.send(a.data);
};
export const aiGet = async (_req, res) => ok(res, await ai.getAiSettings());
export const aiUpdate = async (req, res) => ok(res, await ai.updateAiSettings(req.user, req.body ?? {}, req.ip));
export const aiModelsRefresh = async (_req, res) => ok(res, await ai.availableModels({ force: true }));
export const aiTest = async (_req, res) => ok(res, await ai.testAi());
export const aiReindex = async (req, res) => ok(res, await startReindex(req.user, req.ip), 202);
