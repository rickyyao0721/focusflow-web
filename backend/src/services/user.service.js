import bcrypt from 'bcryptjs';
import { config } from '../config.js';
import { AVATAR_MIME } from '../constants/enums.js';
import * as users from '../repositories/users.repo.js';
import * as avatars from '../repositories/avatars.repo.js';
import { toPublicUser } from '../dto/user.dto.js';
import { AppError, badRequest, notFound, unauthorized } from '../utils/errors.js';
import { requireEmail, requireName, requirePassword, optionalText } from '../utils/validators.js';
import { isUniqueViolation } from '../db/sql.js';
import { hashPassword } from './auth.service.js';

// FR-03：修改姓名可直接送出；變更 Email 或密碼須輸入目前密碼。
export async function updateProfile(userId, { name, email, currentPassword, newPassword, school, department }) {
  const user = await users.findById(userId);
  if (!user) throw notFound('USER_NOT_FOUND', '找不到使用者');

  const wantsEmail = email !== undefined && String(email).trim().toLowerCase() !== user.email;
  const wantsPassword = newPassword !== undefined && newPassword !== '';
  if (wantsEmail || wantsPassword) {
    if (!currentPassword || !(await bcrypt.compare(String(currentPassword), user.passwordHash))) {
      throw unauthorized('WRONG_CURRENT_PASSWORD', '目前密碼不正確');
    }
  }
  const changes = {};
  if (name !== undefined) changes.name = requireName(name);
  if (school !== undefined) changes.school = optionalText(school, 'school', '學校');
  if (department !== undefined) changes.department = optionalText(department, 'department', '科系');
  if (wantsEmail) {
    const next = requireEmail(email);
    if (await users.emailTaken(next, user.id)) throw new AppError(409, 'EMAIL_TAKEN', '此 Email 已被使用');
    changes.email = next;
  }
  if (wantsPassword) changes.passwordHash = await hashPassword(requirePassword(newPassword, 'newPassword'));
  try {
    return toPublicUser(await users.patch(user.id, changes));
  } catch (e) {
    if (isUniqueViolation(e)) throw new AppError(409, 'EMAIL_TAKEN', '此 Email 已被使用');
    throw e;
  }
}

const MAGIC = {
  'image/jpeg': (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  'image/png': (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  'image/webp': (b) => b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WEBP',
};

export function assertImage(file, maxBytes, field = 'file') {
  if (!file) throw badRequest('FILE_REQUIRED', '請選擇圖片檔', { field });
  if (!AVATAR_MIME.includes(file.mimetype) || !MAGIC[file.mimetype](file.buffer)) {
    throw badRequest('INVALID_IMAGE_TYPE', '僅支援 JPEG、PNG 或 WebP 圖片', { field });
  }
  if (file.size > maxBytes) throw new AppError(413, 'IMAGE_TOO_LARGE', `圖片大小上限為 ${Math.round(maxBytes / 1024 / 1024)} MiB`);
}

export async function saveAvatar(userId, file) {
  assertImage(file, config.avatarMaxBytes, 'avatar');
  await avatars.upsert(userId, { data: file.buffer, mimeType: file.mimetype, size: file.size });
  return toPublicUser(await users.setAvatar(userId, file.mimetype));
}

// NFR-03：頭像僅本人登入後可讀取。
export async function getOwnAvatar(userId) {
  const avatar = await avatars.find(userId);
  if (!avatar) throw notFound('AVATAR_NOT_FOUND', '尚未設定頭像');
  return avatar;
}
