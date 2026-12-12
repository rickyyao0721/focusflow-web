import { ok } from '../utils/http.js';
import * as conv from '../services/conversation.service.js';
import * as qa from '../services/qa.service.js';

export const createConversation = async (req, res) => ok(res, { conversation: await conv.createConversation(req.user, req.params.courseId, req.body ?? {}) }, 201);
export const listConversations = async (req, res) => ok(res, { items: await conv.listConversations(req.user, req.params.courseId) });
export const getConversation = async (req, res) => ok(res, await conv.getConversation(req.user, req.params.conversationId));
export const sendMessage = async (req, res) => ok(res, await conv.sendMessage(req.user, req.params.conversationId, req.body ?? {}), 201);
export const retryMessage = async (req, res) => ok(res, await conv.retryMessage(req.user, req.params.conversationId, req.params.messageId));
export const usage = async (req, res) => ok(res, await qa.usage(req.user.id));
