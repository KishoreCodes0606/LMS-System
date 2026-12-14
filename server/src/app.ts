import express, { type NextFunction, type Request, type Response } from 'express';
import cors from 'cors';
import { MulterError } from 'multer';
import { applySchema } from './db.js';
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
import { studentRouter } from './routes/student.routes.js';

export async function createApp() {
  await applySchema();
  const app = express();
  app.disable('x-powered-by');
  app.use(cors());
  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: true }));

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'smartlearn-api' });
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
    if (err instanceof SyntaxError) {
      res.status(400).json({ error: 'Malformed JSON body' });
      return;
    }
    console.error(err);
    res.status(500).json({ error: 'Unexpected server error' });
  });

  return app;
}
