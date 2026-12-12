import multer from 'multer';
import { createRouter } from '../utils/router.js';
import { wrap } from '../utils/http.js';
import { authenticate } from '../middleware/auth.js';
import { config } from '../config.js';
import * as c from '../controllers/me.controller.js';

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: config.avatarMaxBytes, files: 1 } });

const r = createRouter('/api/me');
r.router.use(authenticate);
r.get('/', wrap(c.getMe));
r.patch('/', wrap(c.updateMe));
r.put('/avatar', upload.single('avatar'), wrap(c.uploadAvatar));
r.get('/avatar', wrap(c.getAvatar));
r.get('/dashboard', wrap(c.dashboard));
r.get('/notifications', wrap(c.listNotifications));
r.post('/notifications/read-all', wrap(c.readAllNotifications));
r.post('/notifications/:id/read', wrap(c.readNotification));
export default r.router;
