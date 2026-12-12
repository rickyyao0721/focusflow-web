import crypto from 'node:crypto';
import * as users from '../repositories/users.repo.js';
import * as courses from '../repositories/courses.repo.js';
import * as enrollments from '../repositories/enrollments.repo.js';
import * as videos from '../repositories/videos.repo.js';
import * as bindTokens from '../repositories/lineBindTokens.repo.js';
import { COURSE_STATUS, ROLES } from '../constants/enums.js';
import { config } from '../config.js';
import { AppError, forbidden } from '../utils/errors.js';
import { isId } from '../utils/ids.js';
import { providers } from '../providers/index.js';
import { askQuestion } from './qa.service.js';
import { studentCanAccess } from './courseAccess.service.js';

const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // 去除易混淆字元
const newToken = () => Array.from(crypto.randomBytes(8), (b) => ALPHABET[b % ALPHABET.length]).join('');
const text = (t) => ({ type: 'text', text: t });

// FR-17：已登入學生取得一次性綁定碼（10 分鐘內有效）；帶 courseId 時等同課程頁 QR Code。
export async function generateBindToken(user, { courseId } = {}) {
  if (user.role !== ROLES.STUDENT) throw forbidden('FORBIDDEN', '只有學生可以綁定 LINE');
  if (courseId) {
    const course = isId(String(courseId)) ? await courses.findById(courseId) : null;
    if (!course || !(await studentCanAccess(user, course))) throw forbidden('COURSE_ACCESS_DENIED', '您沒有此課程的存取權限');
  }
  await bindTokens.removeForUser(user.id);
  const expiresAt = new Date(Date.now() + config.line.bindTtlMinutes * 60_000);
  const t = await bindTokens.create({ token: newToken(), userId: user.id, courseId: courseId || null, expiresAt });
  return { token: t.token, expiresAt, ttlMinutes: config.line.bindTtlMinutes, courseId: courseId || null };
}

export async function unbind(user) {
  await users.unbindLine(user.id);
  return { unbound: true };
}

async function selectableCourses(user) {
  const ids = await enrollments.activeCourseIdsOfStudent(user.id);
  return (await courses.findPublishedByIds(ids)).slice(0, config.line.maxCourses);
}

const hasVideos = async (course) => (await videos.countCompletedIn(course.videoIds)) > 0;

// 點選課程時才確認存取權（E4）與是否已有影片（E5），兩者通過才設為目前課程。
async function selectCourse(user, courseId) {
  const course = isId(String(courseId)) ? await courses.findById(courseId) : null;
  if (!course || !(await studentCanAccess(user, course))) return [text('您沒有這門課程的存取權限。')];
  if (!(await hasVideos(course))) return [text(`《${course.title}》目前還沒有可提問的影片，暫時無法提問。`)];
  await users.clearLineScope({ userId: user.id });
  await users.patch(user.id, { activeCourseId: course.id });
  return [text(`已切換到《${course.title}》，請直接輸入問題（${config.qa.questionMaxLength} 字內）。`)];
}

async function courseMenu(user) {
  const courses = await selectableCourses(user);
  if (!courses.length) return [text('目前沒有可切換的課程。請確認老師已將你加入名單且課程已發布。')];
  await users.patch(user.id, { lineConversationState: 'awaiting_course_selection' });
  const list = courses.map((c, i) => `${i + 1}. ${c.title}`).join('\n');
  return [{
    type: 'template',
    altText: `請選擇課程：\n${list}`,
    template: {
      type: 'buttons', text: '請選擇要提問的課程',
      actions: courses.map((c) => ({ type: 'postback', label: c.title.slice(0, 20), data: `action=select_course&courseId=${c.id}` })),
    },
  }, text(`或輸入數字選擇：\n${list}`)];
}

const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

function formatAnswer(r, videoMap) {
  let out = r.answer;
  const top = r.citations?.[0];
  if (top) {
    const v = videoMap.get(String(top.videoId));
    const link = v?.youtubeVideoId
      ? `https://www.youtube.com/watch?v=${v.youtubeVideoId}&t=${Math.floor(top.startSec)}s`
      : `${config.publicBaseUrl}/app/courses/${v?.courseId}?video=${top.videoId}&t=${Math.floor(top.startSec)}`;
    out += `\n\n📍 出處：《${top.videoTitle}》 ${mmss(top.startSec)}–${mmss(top.endSec)}\n${link}`;
  }
  return out.slice(0, 4900);
}

async function handleQuestion(user, question) {
  if (user.lineConversationState === 'awaiting_course_selection') return [text('請先點選課程，或輸入「切換課程」重新選擇。')]; // E6
  if (!user.activeCourseId) return [text('請先輸入「切換課程」選擇要提問的課程。')]; // E6
  const course = await courses.findById(user.activeCourseId);
  if (!course || !(await studentCanAccess(user, course))) {
    await users.clearLineScope({ userId: user.id }); // E7
    return [text('這門課程已不在你的修課範圍內，已清除課程選擇。請確認修課資格後輸入「切換課程」。')];
  }
  const history = (await users.getLineHistory(user.id)).map((m) => ({ role: m.role, content: m.content }));
  const lastUser = [...history].reverse().find((m) => m.role === 'user');
  try {
    const r = await askQuestion({
      user, courseId: course.id, question, history, source: 'line',
      retrievalQuestion: lastUser ? `${lastUser.content} ${question}` : question,
    });
    const cited = await videos.findByIds([...new Set(r.citations.map((c) => c.videoId))]);
    const keep = config.qa.maxConversationTurns * 2;
    const next = [...history, { role: 'user', content: question }, { role: 'model', content: r.answer }].slice(-keep);
    await users.setLineHistory(user.id, next);
    return [text(formatAnswer(r, new Map(cited.map((v) => [v.id, v]))))];
  } catch (e) {
    if (e instanceof AppError) {
      if (e.code === 'QUESTION_TOO_LONG' || e.code === 'QA_DAILY_LIMIT_EXCEEDED' || e.code === 'VALIDATION_ERROR') return [text(e.message)]; // E8
      if (e.code === 'COURSE_ACCESS_DENIED') return [text('您已沒有這門課程的存取權限。')];
      return [text(`${e.message}（暫時無法回答，請稍後再試）`)]; // E9
    }
    throw e;
  }
}

async function handleBind(lineUserId, token) {
  const row = await bindTokens.find(token.toUpperCase());
  if (!row || row.expiresAt < new Date()) return [text('綁定碼無效或已過期，請回到網站重新取得綁定碼。')]; // E2
  const user = await users.findById(row.userId);
  if (!user || !user.isActive || user.role !== ROLES.STUDENT) return [text('綁定碼無效，請回到網站重新取得。')];
  // 同一 LINE 帳號改綁其他帳號時，原綁定改為新帳號
  await users.unbindOthers(lineUserId, user.id);
  const fresh = await users.bindLine(user.id, lineUserId);
  await bindTokens.remove(row.token); // 一次性：使用後作廢
  if (row.courseId) {
    const sel = await selectCourse(fresh, row.courseId);
    return [text(`綁定成功，${user.name} 你好！`), ...sel];
  }
  return [text(`綁定成功，${user.name} 你好！請輸入「切換課程」選擇要提問的課程。`)];
}

const BIND_RE = /^(?:綁定\s*)?([A-Za-z0-9]{8})$/;

// 「綁定 CODE」一律視為綁定嘗試；只傳 8 碼代碼時，只有代碼真的存在才視為綁定（避免把一般提問誤判）。
async function isBindAttempt(t) {
  const m = BIND_RE.exec(t);
  if (!m) return null;
  if (/^綁定/.test(t)) return m[1];
  return (await bindTokens.exists(m[1].toUpperCase())) ? m[1] : null;
}

async function handleEvent(ev) {
  const lineUserId = ev?.source?.userId;
  if (!lineUserId || !ev.replyToken) return;
  let messages;
  if (ev.type === 'message' && ev.message?.type === 'text') {
    const t = String(ev.message.text ?? '').trim();
    const code = await isBindAttempt(t);
    const user = await users.findByLineUserId(lineUserId);
    if (code) messages = await handleBind(lineUserId, code);
    else if (!user) messages = [text('尚未綁定帳號。請先登入網站「LINE Bot」頁取得綁定碼，再把綁定碼傳給我。')];
    else if (!user.isActive) messages = [text('此帳號已停用。')];
    else if (t === '切換課程') messages = await courseMenu(user);
    else if (user.lineConversationState === 'awaiting_course_selection' && /^[1-4]$/.test(t)) {
      const c = (await selectableCourses(user))[Number(t) - 1];
      messages = c ? await selectCourse(user, c.id) : [text('沒有這個選項，請重新輸入「切換課程」。')];
    } else messages = await handleQuestion(user, t);
  } else if (ev.type === 'postback') {
    const user = await users.findByLineUserId(lineUserId);
    const params = new URLSearchParams(String(ev.postback?.data ?? ''));
    messages = !user ? [text('尚未綁定帳號。')] : params.get('action') === 'select_course' ? await selectCourse(user, params.get('courseId')) : [text('無法辨識的操作。')];
  } else return;
  await providers.line.reply(ev.replyToken, messages);
}

// 單一事件失敗只記錄並繼續處理下一個，不讓整批 Webhook 失敗。
export async function processWebhookEvents(events = []) {
  let handled = 0;
  let failed = 0;
  for (const ev of Array.isArray(events) ? events : []) {
    try { await handleEvent(ev); handled += 1; } catch (e) { failed += 1; console.error('LINE event error:', e.message); }
  }
  return { handled, failed };
}
