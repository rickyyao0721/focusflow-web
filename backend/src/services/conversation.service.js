import * as convRepo from '../repositories/conversations.repo.js';
import { AppError, forbidden, notFound } from '../utils/errors.js';
import { isId } from '../utils/ids.js';
import { config } from '../config.js';
import { askQuestion, assertDailyLimit, cleanQuestion, requireAskable, usage } from './qa.service.js';

const msgDto = (m) => ({
  id: String(m.id), conversationId: String(m.conversationId), role: m.role, content: m.content, status: m.status,
  replyToMessageId: m.replyToMessageId ? String(m.replyToMessageId) : null, errorCode: m.errorCode,
  answerStatus: m.answerStatus, fromCache: m.fromCache, sources: m.sources, createdAt: m.createdAt,
});
const convDto = (c) => ({ id: String(c.id), courseId: String(c.courseId), title: c.title, createdAt: c.createdAt, updatedAt: c.updatedAt });

async function ownConversation(user, id) {
  if (!isId(String(id))) throw notFound('CONVERSATION_NOT_FOUND', '找不到對話');
  const c = await convRepo.findConversation(id);
  if (!c) throw notFound('CONVERSATION_NOT_FOUND', '找不到對話');
  if (String(c.userId) !== String(user.id)) throw forbidden('CONVERSATION_ACCESS_DENIED', '這不是您的對話');
  return c;
}

export async function createConversation(user, courseId, { title } = {}) {
  const course = await requireAskable(user, courseId);
  const c = await convRepo.createConversation({ userId: user.id, courseId: course.id, title: String(title ?? '').trim().slice(0, 120) || '新對話' });
  return convDto(c);
}

export async function listConversations(user, courseId) {
  await requireAskable(user, courseId);
  const rows = await convRepo.listConversations(user.id, courseId, 50);
  return rows.map(convDto);
}

export async function getConversation(user, id) {
  const c = await ownConversation(user, id);
  const messages = await convRepo.listMessages(c.id);
  return { conversation: convDto(c), messages: messages.map(msgDto), usage: await usage(user.id) };
}

// 最近 N 輪已完成的訊息作為上下文；追問時把前一個問題併入檢索用問題。
async function buildContext(conversationId, beforeId) {
  const rows = await convRepo.recentCompleted(conversationId, beforeId, config.qa.maxConversationTurns * 2);
  const history = rows.map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', content: m.content }));
  const lastUser = [...rows].reverse().find((m) => m.role === 'user');
  return { history, lastUserQuestion: lastUser?.content ?? null };
}

async function runAnswer(user, conv, userMsg, assistantMsg) {
  const ctx = await buildContext(conv.id, userMsg.id);
  const standalone = ctx.lastUserQuestion ? `${ctx.lastUserQuestion} ${userMsg.content}` : userMsg.content;
  try {
    const r = await askQuestion({ user, courseId: conv.courseId, question: userMsg.content, history: ctx.history, source: 'api', retrievalQuestion: standalone });
    const saved = await convRepo.updateMessage(assistantMsg.id, {
      content: r.answer, status: 'completed', errorCode: null, answerStatus: r.status, fromCache: r.fromCache, sources: r.citations,
      standaloneQuestion: ctx.history.length ? standalone : null,
    });
    await convRepo.touchConversation(conv.id);
    return msgDto(saved);
  } catch (e) {
    // 任何失敗都把助理訊息標成 failed（可重試），不留下永遠 pending 的訊息。
    const failed = await convRepo.updateMessage(assistantMsg.id, {
      status: 'failed', errorCode: e.code || 'INTERNAL_ERROR', content: e instanceof AppError ? e.message : '回答失敗，請重試',
    });
    if (e instanceof AppError) {
      throw new AppError(e.status, e.code, e.message, { ...e.extra, userMessage: msgDto(userMsg), assistantMessage: msgDto(failed) });
    }
    throw e;
  }
}

// FR-13：送出前先做不建立任何訊息的檢查（存取權、字數、每日次數）。
export async function sendMessage(user, conversationId, { content } = {}) {
  const conv = await ownConversation(user, conversationId);
  await requireAskable(user, conv.courseId);
  const q = cleanQuestion(content);
  await assertDailyLimit(user.id);
  const userMsg = await convRepo.createMessage({ conversationId: conv.id, role: 'user', content: q, status: 'completed' });
  const assistantMsg = await convRepo.createMessage({ conversationId: conv.id, role: 'assistant', content: '', status: 'pending', replyToMessageId: userMsg.id });
  if (conv.title === '新對話') await convRepo.touchConversation(conv.id, [...q].slice(0, 30).join(''));
  const assistant = await runAnswer(user, conv, userMsg, assistantMsg);
  return { userMessage: msgDto(userMsg), assistantMessage: assistant, usage: await usage(user.id) };
}

// 失敗的訊息可重試；成功才計入每日次數（失敗不扣）。
export async function retryMessage(user, conversationId, messageId) {
  const conv = await ownConversation(user, conversationId);
  const msg = isId(String(messageId)) ? await convRepo.findMessageIn(conv.id, messageId) : null;
  if (!msg) throw notFound('MESSAGE_NOT_FOUND', '找不到訊息');
  if (msg.role !== 'assistant' || msg.status !== 'failed') throw new AppError(409, 'MESSAGE_RETRY_NOT_ALLOWED', '只有失敗的回答可以重新產生');
  const userMsg = msg.replyToMessageId ? await convRepo.findMessage(msg.replyToMessageId) : null;
  if (!userMsg) throw new AppError(409, 'MESSAGE_RETRY_NOT_ALLOWED', '找不到對應的提問');
  const latest = await convRepo.latestMessage(conv.id);
  if (String(latest.id) !== String(msg.id)) throw new AppError(409, 'MESSAGE_RETRY_NOT_ALLOWED', '只能重試最新一則失敗的回答');
  await requireAskable(user, conv.courseId);
  await assertDailyLimit(user.id);
  const pending = await convRepo.updateMessage(msg.id, { status: 'pending', errorCode: null });
  const assistant = await runAnswer(user, conv, userMsg, pending);
  return { userMessage: msgDto(userMsg), assistantMessage: assistant, usage: await usage(user.id) };
}
