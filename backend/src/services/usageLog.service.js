import * as usageLogs from '../repositories/usageLogs.repo.js';

export const logEvent = (e) => usageLogs.insert(e);
