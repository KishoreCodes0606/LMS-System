import { Router } from 'express';
import { db } from '../db.js';
import { asyncHandler, HttpError, intParam } from '../http.js';
import { authenticate } from '../middleware/auth.js';

export const notificationsRouter = Router();
notificationsRouter.use(authenticate);

/**
 * A user reads only their own notifications. The user id always comes from the
 * session, never from the request.
 */
notificationsRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 200);
    const rows = await db.all(
      `SELECT n.id, n.type, n.title, n.body, n.link, n.course_id, n.read_at, n.created_at,
              c.code AS course_code
         FROM notifications n LEFT JOIN courses c ON c.id = n.course_id
        WHERE n.user_id = ?
        ORDER BY n.created_at DESC LIMIT ?`,
      [req.user!.id, limit],
    );
    const unread = await db.one<{ n: number }>(
      'SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND read_at IS NULL',
      [req.user!.id],
    );
    res.json({ notifications: rows, unread: unread?.n ?? 0 });
  }),
);

/** Small payload for the header badge. */
notificationsRouter.get(
  '/summary',
  asyncHandler(async (req, res) => {
    const unread = await db.one<{ n: number }>(
      'SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND read_at IS NULL',
      [req.user!.id],
    );
    res.json({ unread: unread?.n ?? 0 });
  }),
);

notificationsRouter.post(
  '/read-all',
  asyncHandler(async (req, res) => {
    const changed = await db.exec(
      'UPDATE notifications SET read_at = now() WHERE user_id = ? AND read_at IS NULL',
      [req.user!.id],
    );
    res.json({ ok: true, changed });
  }),
);

notificationsRouter.post(
  '/:id/read',
  asyncHandler(async (req, res) => {
    const id = intParam(req.params.id);
    const changed = await db.exec(
      'UPDATE notifications SET read_at = COALESCE(read_at, now()) WHERE id = ? AND user_id = ?',
      [id, req.user!.id],
    );
    if (!changed) throw new HttpError(404, 'Notification not found');
    res.json({ ok: true });
  }),
);
