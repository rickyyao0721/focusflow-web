import { ok } from '../utils/http.js';
import * as courses from '../services/course.service.js';
import * as enrollments from '../services/enrollment.service.js';

export const list = async (req, res) => ok(res, { items: await courses.listCourses(req.user) });
export const create = async (req, res) => ok(res, { course: await courses.createCourse(req.user, req.body ?? {}) }, 201);
export const get = async (req, res) => ok(res, { course: await courses.getCourse(req.user, req.params.courseId) });
export const update = async (req, res) => ok(res, { course: await courses.updateCourse(req.user, req.params.courseId, req.body ?? {}) });
export const remove = async (req, res) => ok(res, await courses.deleteCourse(req.user, req.params.courseId));

export const listEnrollments = async (req, res) => ok(res, await enrollments.listEnrollments(req.user, req.params.courseId));
export const assign = async (req, res) => ok(res, { enrollment: await enrollments.assignByEmail(req.user, req.params.courseId, req.body ?? {}) }, 201);
export const importRoster = async (req, res) => ok(res, await enrollments.importRoster(req.user, req.params.courseId, req.body ?? {}));
export const revoke = async (req, res) => ok(res, { enrollment: await enrollments.revokeEnrollment(req.user, req.params.courseId, req.params.studentId) });
