import express, { type NextFunction, type Request, type Response } from 'express';
import compression from 'compression';
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import { MulterError } from 'multer';
import { applySchema, db } from './db.js';
import { HttpError } from './http.js';
import { authRouter } from './routes/auth.routes.js';
import { catalogRouter } from './routes/catalog.routes.js';
import { usersRouter } from './routes/users.routes.js';
import { coursesRouter } from './routes/courses.routes.js';
import { attendanceRouter } from './routes/attendance.routes.js';
import { resourcesRouter } from './routes/resources.routes.js';
import { assignmentsRouter } from './routes/assignments.routes.js';
import { noticesRouter } from './routes/notices.routes.js';
import { aiRouter } from './routes/ai.routes.js';
import { dashboardRouter } from './routes/dashboard.routes.js';
import { reportsRouter } from './routes/reports.routes.js';
import { notificationsRouter } from './routes/notifications.routes.js';
import { resultsRouter } from './routes/results.routes.js';
import { insightsRouter } from './routes/insights.routes.js';
import { settingsRouter } from './routes/settings.routes.js';
import { quizzesRouter } from './routes/quizzes.routes.js';
import { qrAttendanceRouter } from './routes/qrAttendance.routes.js';
import { practiceRouter } from './routes/practice.routes.js';
import { pollsRouter } from './routes/polls.routes.js';
import { focusRouter } from './routes/focus.routes.js';
import { backfillPractice } from './services/practice.js';
import { studentRouter } from './routes/student.routes.js';
import { setupRouter } from './routes/setup.routes.js';
import { courseMapRouter } from './routes/courseMap.routes.js';
import { semesterRouter } from './routes/semester.routes.js';
import { searchRouter } from './routes/search.routes.js';
import { correctionsRouter } from './routes/corrections.routes.js';

export async function createApp() {
  await applySchema();
  await backfillPractice();
  const app = express();
  app.disable('x-powered-by');
  app.use(compression());
  // The web app and the API share one address, so no other site gets access to the API.
  app.use((_req, res, next) => {
    res.set({
      'content-security-policy':
        "default-src 'self'; img-src 'self' data: blob:; font-src 'self' data:; media-src 'self' blob:; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
      'x-content-type-options': 'nosniff',
      'x-frame-options': 'DENY',
      'referrer-policy': 'same-origin',
      'permissions-policy': 'camera=(self), microphone=(), geolocation=()',
    });
    next();
  });
  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: true }));

  app.get('/api/health', (_req, res, next) => {
    // The sign-in page offers the demo accounts only where the demo data is loaded.
    db.one("SELECT 1 AS ok FROM users WHERE email = 'student@smartlearn.edu'")
      .then((demo) => res.json({ status: 'ok', service: 'smartlearn-api', demo: Boolean(demo) }))
      .catch(next);
  });

  app.use('/api/auth', authRouter);
  app.use('/api', catalogRouter);
  app.use('/api/users', usersRouter);
  app.use('/api/courses', coursesRouter);
  app.use('/api', attendanceRouter);
  app.use('/api/resources', resourcesRouter);
  app.use('/api/assignments', assignmentsRouter);
  app.use('/api', noticesRouter);
  app.use('/api/ai', aiRouter);
  app.use('/api/dashboard', dashboardRouter);
  app.use('/api/reports', reportsRouter);
  app.use('/api/notifications', notificationsRouter);
  app.use('/api/results', resultsRouter);
  app.use('/api', insightsRouter);
  app.use('/api/settings', settingsRouter);
  app.use('/api', quizzesRouter);
  app.use('/api', qrAttendanceRouter);
  app.use('/api', studentRouter);
  app.use('/api', practiceRouter);
  app.use('/api', pollsRouter);
  app.use('/api', focusRouter);
  app.use('/api', setupRouter);
  app.use('/api', semesterRouter);
  app.use('/api', courseMapRouter);
  app.use('/api', correctionsRouter);
  app.use('/api', searchRouter);

  // After `npm run build` the API also serves the web app, so one address is enough.
  const index = path.join(config.webDir, 'index.html');
  if (fs.existsSync(index)) {
    app.use(
      express.static(config.webDir, {
        index: false,
        setHeaders: (res, file) => {
          // The build puts a hash in these names, so a changed file always has a new address.
          const hashed = /-[\w-]{8}\.(js|css|woff2)$/.test(file);
          res.setHeader('cache-control', hashed ? 'public, max-age=31536000, immutable' : 'no-cache');
        },
      }),
    );
    app.get(/^\/(?!api(\/|$)).*/, (_req, res) => {
      res.set('cache-control', 'no-cache').sendFile(index);
    });
  }

  app.use((_req, res) => {
    res.status(404).json({ error: 'Endpoint not found' });
  });

  app.use((err: unknown, req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof HttpError) {
      res.status(err.status).json({ error: err.message, details: err.details ?? null });
      return;
    }
    if (err instanceof MulterError) {
      // The profile photo has its own 2 MB limit; study material allows 10 MB.
      const limit = req.path.includes('/users/me/photo') ? '2 MB' : '10 MB';
      res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? `File is larger than ${limit}` : err.message });
      return;
    }
    // Rules the database itself keeps. SL001 is the lock on a finished semester.
    const code = (err as { code?: string })?.code;
    if (code === 'SL001') {
      res.status(409).json({ error: (err as Error).message });
      return;
    }
    if (code === '23505' || code === '23503') {
      console.error(err);
      res.status(409).json({ error: code === '23505' ? 'That already exists.' : 'Something this depends on was changed or removed. Reload the page and try again.' });
      return;
    }
    // Class 22: the database cannot store or compare this value, such as a number that is far too large.
    if (typeof code === 'string' && /^22/.test(code)) {
      res.status(400).json({ error: 'A value in this request is not valid' });
      return;
    }
    if (err instanceof SyntaxError) {
      res.status(400).json({ error: 'Malformed JSON body' });
      return;
    }
    console.error(err);
    res.status(500).json({ error: 'Unexpected server error' });
  });

  return app;
}
