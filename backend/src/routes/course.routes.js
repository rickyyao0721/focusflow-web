import { createRouter } from '../utils/router.js';
import { wrap } from '../utils/http.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { ROLES } from '../constants/enums.js';
import * as c from '../controllers/course.controller.js';

const r = createRouter('/api/courses');
const staff = requireRole(ROLES.TEACHER, ROLES.ADMIN);
r.router.use(authenticate);
r.get('/', wrap(c.list));
r.post('/', staff, wrap(c.create));
r.get('/:courseId', wrap(c.get));
r.patch('/:courseId', staff, wrap(c.update));
r.delete('/:courseId', staff, wrap(c.remove));
r.get('/:courseId/enrollments', staff, wrap(c.listEnrollments));
r.post('/:courseId/enrollments', staff, wrap(c.assign));
r.post('/:courseId/enrollments/import', staff, wrap(c.importRoster));
r.delete('/:courseId/enrollments/:studentId', staff, wrap(c.revoke));
export default r.router;
