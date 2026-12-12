import { createRouter } from '../utils/router.js';
import { wrap } from '../utils/http.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { ROLES } from '../constants/enums.js';
import * as c from '../controllers/qa.controller.js';

const r = createRouter('/api');
const student = [authenticate, requireRole(ROLES.STUDENT)];
r.get('/qa/usage', ...student, wrap(c.usage));
r.post('/courses/:courseId/conversations', ...student, wrap(c.createConversation));
r.get('/courses/:courseId/conversations', ...student, wrap(c.listConversations));
r.get('/conversations/:conversationId', ...student, wrap(c.getConversation));
r.post('/conversations/:conversationId/messages', ...student, wrap(c.sendMessage));
r.post('/conversations/:conversationId/messages/:messageId/retry', ...student, wrap(c.retryMessage));
export default r.router;
