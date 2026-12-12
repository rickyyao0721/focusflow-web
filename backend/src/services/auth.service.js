import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import crypto from 'node:crypto';
import { config } from '../config.js';
import { ROLES } from '../constants/enums.js';
import * as users from '../repositories/users.repo.js';
import * as attempts from '../repositories/loginAttempts.repo.js';
import { toPublicUser } from '../dto/user.dto.js';
import { AppError, badRequest, forbidden, unauthorized } from '../utils/errors.js';
import { requireEmail, requireName, requirePassword, normalizeEmail, optionalText } from '../utils/validators.js';
import { isUniqueViolation } from '../db/sql.js';
import { logEvent } from './usageLog.service.js';
import { sendMail } from '../providers/mail.provider.js';

const BCRYPT_ROUNDS = process.env.NODE_ENV === 'test' ? 4 : 10;
const MIN = 60 * 1000;

export const hashPassword = (pw) => bcrypt.hash(pw, BCRYPT_ROUNDS);

export function signToken(user) {
  return jwt.sign({ sub: String(user.id), role: user.role }, config.jwtSecret, { expiresIn: config.jwtExpiresIn });
}

// FR-01：僅學生可自助註冊，註冊成功即取得登入憑證。
export async function registerStudent({ name, email, password, school, department }) {
  const cleanName = requireName(name);
  const cleanSchool = optionalText(school, 'school', '學校') ?? null;
  const cleanDepartment = optionalText(department, 'department', '科系') ?? null;
  const cleanEmail = requireEmail(email);
  const pw = requirePassword(password);
  if (await users.emailTaken(cleanEmail)) {
    throw new AppError(409, 'EMAIL_TAKEN', '此 Email 已被註冊');
  }
  let user;
  try {
    user = await users.insert({ name: cleanName, email: cleanEmail, passwordHash: await hashPassword(pw), role: ROLES.STUDENT, school: cleanSchool, department: cleanDepartment });
  } catch (e) {
    if (isUniqueViolation(e)) throw new AppError(409, 'EMAIL_TAKEN', '此 Email 已被註冊');
    throw e;
  }
  return { token: signToken(user), user: toPublicUser(user) };
}

async function assertNotLocked(email) {
  const rec = await attempts.find(email);
  if (rec?.lockedUntil && rec.lockedUntil > new Date()) {
    const retryAfterSec = Math.ceil((rec.lockedUntil - Date.now()) / 1000);
    throw new AppError(423, 'ACCOUNT_LOCKED', `登入失敗次數過多，請於 ${Math.ceil(retryAfterSec / 60)} 分鐘後再試`, { retryAfterSec });
  }
}

async function recordFailure(email) {
  const { maxFailures, windowMinutes, lockMinutes } = config.login;
  const now = new Date();
  const since = new Date(now.getTime() - windowMinutes * MIN);
  const rec = (await attempts.find(email)) ?? { email, failures: [], lockedUntil: null, lastResetRequestAt: null };
  rec.failures = [...rec.failures.filter((d) => d > since), now];
  let remaining = Math.max(0, maxFailures - rec.failures.length);
  if (rec.failures.length >= maxFailures) {
    rec.lockedUntil = new Date(now.getTime() + lockMinutes * MIN);
    rec.failures = [];
    remaining = 0;
  }
  await attempts.save(rec);
  return { remaining, locked: remaining === 0 };
}

const clearFailures = (email) => attempts.clearFailures(email);

// FR-02、FR-04：角色登入；adminPortal=true 代表 /admin 入口，只接受管理員。
export async function login({ email, password, role, adminPortal = false }) {
  const cleanEmail = normalizeEmail(email);
  if (!cleanEmail || !password) throw badRequest('MISSING_CREDENTIALS', '請輸入 Email 與密碼');
  if (!adminPortal && ![ROLES.STUDENT, ROLES.TEACHER].includes(role)) {
    throw badRequest('INVALID_ROLE', '請選擇身分：學生或教師');
  }
  await assertNotLocked(cleanEmail);

  const user = await users.findByEmail(cleanEmail);
  const passwordOk = user ? await bcrypt.compare(String(password), user.passwordHash) : false;
  if (!passwordOk) {
    const { remaining, locked } = await recordFailure(cleanEmail);
    if (locked) {
      throw new AppError(423, 'ACCOUNT_LOCKED', `登入失敗次數過多，帳號暫時鎖定 ${config.login.lockMinutes} 分鐘`, {
        retryAfterSec: config.login.lockMinutes * 60,
      });
    }
    throw unauthorized('INVALID_CREDENTIALS', `Email 或密碼錯誤，還可嘗試 ${remaining} 次`, { remainingAttempts: remaining });
  }
  if (!user.isActive) throw forbidden('ACCOUNT_DISABLED', '此帳號已停用，請聯絡管理員');
  if (adminPortal) {
    if (user.role !== ROLES.ADMIN) throw forbidden('ADMIN_ONLY', '此入口僅供管理員使用');
  } else if (user.role !== role) {
    throw forbidden('ROLE_MISMATCH', '所選身分與帳號不符，請改選正確身分後再登入');
  }
  await clearFailures(cleanEmail);
  await logEvent({ userId: user.id, event: 'login', metadata: { portal: adminPortal ? 'admin' : 'general' } });
  return { token: signToken(user), user: toPublicUser(user) };
}

// FR-03：忘記密碼。無論 Email 是否註冊都回覆相同結果，避免洩漏帳號存在與否。
export async function requestPasswordReset(emailRaw) {
  const email = requireEmail(emailRaw);
  const { resendSeconds, ttlMinutes } = config.passwordReset;
  const rec = (await attempts.find(email)) ?? { email, failures: [], lockedUntil: null, lastResetRequestAt: null };
  if (rec.lastResetRequestAt && Date.now() - rec.lastResetRequestAt.getTime() < resendSeconds * 1000) {
    const retryAfterSec = Math.ceil((resendSeconds * 1000 - (Date.now() - rec.lastResetRequestAt.getTime())) / 1000);
    throw new AppError(429, 'RESEND_TOO_SOON', `請於 ${retryAfterSec} 秒後再重新寄送`, { retryAfterSec });
  }
  rec.lastResetRequestAt = new Date();
  await attempts.save(rec);

  const user = await users.findByEmail(email, { activeOnly: true });
  if (user) {
    const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
    await users.setPasswordReset(user.id, {
      codeHash: await bcrypt.hash(code, BCRYPT_ROUNDS),
      expiresAt: new Date(Date.now() + ttlMinutes * MIN),
      attempts: 0,
      requestedAt: new Date(),
    });
    await sendMail({
      to: user.email,
      subject: 'FocusFlow 密碼重設驗證碼',
      text: `您的驗證碼為 ${code}，${ttlMinutes} 分鐘內有效。若非本人操作，請忽略此信。`,
    });
  }
  return { sent: true };
}

export async function confirmPasswordReset({ email: emailRaw, code, newPassword }) {
  const email = requireEmail(emailRaw);
  const pw = requirePassword(newPassword, 'newPassword');
  const invalid = () => badRequest('INVALID_CODE', '驗證碼錯誤或已過期，請重新確認或重新寄送');
  const user = await users.findByEmail(email);
  const reset = user?.passwordReset;
  if (!reset || reset.expiresAt < new Date() || reset.attempts >= config.passwordReset.maxAttempts) {
    if (user && reset) await users.setPasswordReset(user.id, null);
    throw invalid();
  }
  const match = await bcrypt.compare(String(code ?? ''), reset.codeHash);
  if (!match) {
    const attemptsNow = reset.attempts + 1;
    await users.setPasswordReset(user.id, attemptsNow >= config.passwordReset.maxAttempts ? null : { ...reset, attempts: attemptsNow });
    throw invalid();
  }
  await users.patch(user.id, { passwordHash: await hashPassword(pw) });
  await users.setPasswordReset(user.id, null);
  await clearFailures(email);
  return { reset: true };
}
