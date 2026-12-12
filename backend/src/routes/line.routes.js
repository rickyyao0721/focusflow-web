import { createRouter } from '../utils/router.js';
import { wrap } from '../utils/http.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { verifyLineSignature } from '../middleware/lineSignature.js';
import { ROLES } from '../constants/enums.js';
import * as c from '../controllers/line.controller.js';

const r = createRouter('/api');
r.post('/line/webhook', verifyLineSignature, wrap(c.webhook));
r.post('/me/line/bind-token', authenticate, requireRole(ROLES.STUDENT), wrap(c.bindToken));
r.delete('/me/line', authenticate, requireRole(ROLES.STUDENT), wrap(c.unbind));
export default r.router;
