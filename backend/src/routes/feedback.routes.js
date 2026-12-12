import multer from 'multer';
import { createRouter } from '../utils/router.js';
import { wrap, ok } from '../utils/http.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { ROLES } from '../constants/enums.js';
import { config } from '../config.js';
import { submitFeedback } from '../services/feedback.service.js';

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: config.feedback.maxAttachmentBytes, files: config.feedback.maxAttachments } });
const r = createRouter('/api/feedback');
r.post('/', authenticate, requireRole(ROLES.STUDENT, ROLES.TEACHER), upload.array('attachments', 3), wrap(async (req, res) => ok(res, { feedback: await submitFeedback(req.user, req.body, req.files ?? []) }, 201)));
export default r.router;
