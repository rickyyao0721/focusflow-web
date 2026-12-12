import { createRouter } from '../utils/router.js';
import { wrap } from '../utils/http.js';
import * as c from '../controllers/auth.controller.js';

const r = createRouter('/api/auth');
r.post('/register', wrap(c.register));
r.post('/login', wrap(c.login));
r.post('/admin/login', wrap(c.adminLogin));
r.post('/forgot-password', wrap(c.forgotPassword));
r.post('/reset-password', wrap(c.resetPassword));
export default r.router;
