export class AppError extends Error {
  constructor(status, code, message, extra = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}
export const badRequest = (code, message, extra) => new AppError(400, code, message, extra);
export const unauthorized = (code, message, extra) => new AppError(401, code, message, extra);
export const forbidden = (code, message, extra) => new AppError(403, code, message, extra);
export const notFound = (code, message) => new AppError(404, code, message);
export const conflict = (code, message) => new AppError(409, code, message);
