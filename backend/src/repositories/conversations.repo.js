import { query } from '../db/sql.js';
import { uuidv7 } from '../db/uuid.js';

const mapConv = (r) => r && { id: r.id, userId: r.user_id, courseId: r.course_id, title: r.title, createdAt: r.created_at, updatedAt: r.updated_at };
const mapMsg = (r) =>
  r && { id: r.id, conversationId: r.conversation_id, role: r.role, content: r.content, status: r.status, replyToMessageId: r.reply_to_message_id,
    errorCode: r.error_code, answerStatus: r.answer_status, fromCache: r.from_cache, sources: r.sources ?? [], standaloneQuestion: r.standalone_question, createdAt: r.created_at };

export async function createConversation({ userId, courseId, title }) {
  const r = await query('INSERT INTO conversations (id, user_id, course_id, title) VALUES ($1,$2,$3,$4) RETURNING *', [uuidv7(), userId, courseId, title]);
  return mapConv(r.rows[0]);
}
export const findConversation = async (id) => mapConv((await query('SELECT * FROM conversations WHERE id = $1', [id])).rows[0]);
export const listConversations = async (userId, courseId, limit = 50) =>
  (await query('SELECT * FROM conversations WHERE user_id = $1 AND course_id = $2 ORDER BY updated_at DESC, id DESC LIMIT $3', [userId, courseId, limit])).rows.map(mapConv);
export const touchConversation = (id, title) =>
  query('UPDATE conversations SET updated_at = now(), title = COALESCE($2, title) WHERE id = $1', [id, title ?? null]);
export const countConversations = async (courseId) =>
  (await query('SELECT count(*)::int AS n FROM conversations WHERE ($1::uuid IS NULL OR course_id = $1)', [courseId ?? null])).rows[0].n;

export async function createMessage({ conversationId, role, content = '', status = 'completed', replyToMessageId = null }) {
  const r = await query(
    'INSERT INTO messages (id, conversation_id, role, content, status, reply_to_message_id) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *',
    [uuidv7(), conversationId, role, content, status, replyToMessageId],
  );
  return mapMsg(r.rows[0]);
}
export const findMessage = async (id) => mapMsg((await query('SELECT * FROM messages WHERE id = $1', [id])).rows[0]);
export const findMessageIn = async (conversationId, id) => mapMsg((await query('SELECT * FROM messages WHERE id = $1 AND conversation_id = $2', [id, conversationId])).rows[0]);
export const listMessages = async (conversationId) => (await query('SELECT * FROM messages WHERE conversation_id = $1 ORDER BY id', [conversationId])).rows.map(mapMsg);
export const latestMessage = async (conversationId) => mapMsg((await query('SELECT * FROM messages WHERE conversation_id = $1 ORDER BY id DESC LIMIT 1', [conversationId])).rows[0]);
export async function recentCompleted(conversationId, beforeId, limit) {
  return (await query(
    `SELECT * FROM messages WHERE conversation_id = $1 AND status = 'completed' AND ($2::uuid IS NULL OR id < $2) ORDER BY id DESC LIMIT $3`,
    [conversationId, beforeId ?? null, limit],
  )).rows.map(mapMsg).reverse();
}
export async function updateMessage(id, { content, status, errorCode, answerStatus, fromCache, sources, standaloneQuestion }) {
  const r = await query(
    `UPDATE messages SET content = COALESCE($2, content), status = COALESCE($3, status), error_code = $4, answer_status = $5,
       from_cache = COALESCE($6, from_cache), sources = COALESCE($7::jsonb, sources), standalone_question = $8, updated_at = now()
     WHERE id = $1 RETURNING *`,
    [id, content ?? null, status ?? null, errorCode ?? null, answerStatus ?? null, fromCache ?? null, sources ? JSON.stringify(sources) : null, standaloneQuestion ?? null],
  );
  return mapMsg(r.rows[0]);
}
export const countMessages = async (conversationId) =>
  (await query('SELECT count(*)::int AS n FROM messages WHERE ($1::uuid IS NULL OR conversation_id = $1)', [conversationId ?? null])).rows[0].n;
