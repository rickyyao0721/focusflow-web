import { badRequest } from './errors.js';
import { config } from '../config.js';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const normalizeEmail = (v) => String(v ?? '').trim().toLowerCase();

export function requireName(v) {
  const name = String(v ?? '').trim();
  if (!name) throw badRequest('INVALID_NAME', '請輸入姓名');
  if (name.length > 50) throw badRequest('INVALID_NAME', '姓名不可超過 50 字');
  return name;
}

export function requireEmail(v) {
  const email = normalizeEmail(v);
  if (!EMAIL_RE.test(email)) throw badRequest('INVALID_EMAIL', 'Email 格式不正確');
  return email;
}

export function requirePassword(v, field = 'password') {
  const pw = String(v ?? '');
  if (pw.length < config.passwordMinLength) {
    throw badRequest('WEAK_PASSWORD', `密碼至少需 ${config.passwordMinLength} 個字元`, { field });
  }
  if (pw.length > 128) throw badRequest('WEAK_PASSWORD', '密碼過長', { field });
  return pw;
}

// 選填的短文字欄位（學校、科系）：去除前後空白，空字串視為未填（null），超過上限回 400。
export function optionalText(value, field, label, max = 100) {
  if (value === undefined) return undefined;
  if (value === null) return null;
  const t = String(value).trim();
  if (!t) return null;
  if (t.length > max) throw badRequest('VALIDATION_ERROR', `${label}不可超過 ${max} 字`, { field });
  return t;
}
