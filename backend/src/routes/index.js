import auth from './auth.routes.js';
import me from './me.routes.js';
import admin from './admin.routes.js';
import courses from './course.routes.js';
import videos from './video.routes.js';
import qa from './qa.routes.js';
import line from './line.routes.js';
import feedback from './feedback.routes.js';
import shorts from './short.routes.js';

export const mountRoutes = (app) => {
  app.use('/api/auth', auth);
  app.use('/api/me', me);
  app.use('/api/admin', admin);
  app.use('/api/courses', courses);
  app.use('/api', videos);
  app.use('/api', qa);
  app.use('/api', line);
  app.use('/api/feedback', feedback);
  app.use('/api', shorts);
};
