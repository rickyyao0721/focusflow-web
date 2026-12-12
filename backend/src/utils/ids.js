import { isUuid } from '../db/uuid.js';

export const isId = (v) => isUuid(typeof v === 'string' ? v : String(v ?? ''));
export const sameId = (a, b) => String(a) === String(b);
