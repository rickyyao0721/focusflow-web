import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import * as users from '../repositories/users.repo.js';
import { isId } from '../utils/ids.js';
import { forbidden, unauthorized } from '../utils/errors.js';

// NFR-01：每次請求都重新讀取使用者，角色與啟用狀態以資料庫為準，不信任 token 內的舊資料。
export async function authenticate(req, _res, next) {
  try {
    const header = req.headers.authorization || '';
    const [scheme, token] = header.split(' ');
    if (scheme !== 'Bearer' || !token) throw unauthorized('AUTH_REQUIRED', '請先登入');
    let payload;
    try {
      // 固定演算法，避免 alg 混淆攻擊
      payload = jwt.verify(token, config.jwtSecret, { algorithms: ['HS256'] });
    } catch {
      throw unauthorized('INVALID_TOKEN', '登入已過期，請重新登入');
    }
    const user = isId(payload.sub) ? await users.findById(payload.sub) : null;
    if (!user) throw unauthorized('INVALID_TOKEN', '登入已失效，請重新登入');
    if (!user.isActive) throw forbidden('ACCOUNT_DISABLED', '此帳號已停用，請聯絡管理員');
    req.user = user;
    next();
  } catch (e) {
    next(e);
  }
}

export const requireRole = (...roles) => (req, _res, next) =>
  roles.includes(req.user?.role) ? next() : next(forbidden('FORBIDDEN', '您沒有權限執行此操作'));
